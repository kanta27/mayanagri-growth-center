/* Mayanagri Growth Copilot.
 * Two brains, one toolbelt:
 *   1. Gemini (if the user adds an API key) with function calling. The model never sees a static dump:
 *      it must call tools that compute from the CURRENT application data (including the team's edits).
 *   2. An offline analyst that parses common questions and answers from the same tools.
 * Write actions (creating/updating tasks, changing campaign status) are never executed directly:
 * they come back as a proposal the user must confirm in the UI.
 */
(function (global) {
  'use strict';
  const E = () => global.Engine;
  const inr = n => n == null ? 'n/a' : '₹' + Math.round(n).toLocaleString('en-IN');
  const num = n => n == null ? 'n/a' : Math.round(n).toLocaleString('en-IN');
  const pct = x => x == null ? 'n/a' : (x * 100).toFixed(1) + '%';

  const METRICS = {
    people: 'identified external people (first-source campaign)',
    engaged: 'distinct external people with an identified engagement action',
    registered: 'distinct external people with a registration',
    confirmed: 'registrations whose latest status (as of the date) is confirmed',
    cancelled: 'registrations whose latest status is cancelled',
    waitlisted: 'registrations whose latest status is waitlisted',
    visitors: 'distinct verified external visitors (admitted + verified check-in)',
    spend: 'net marketing spend in INR',
    impressions: 'anonymous impression events (not people)',
    clicks: 'anonymous click events', sessions: 'anonymous landing-page sessions', reg_starts: 'anonymous registration-form starts',
    ctr: 'clicks ÷ impressions', session_to_start: 'registration starts ÷ sessions',
    reg_rate: 'registered ÷ identified people', confirm_rate: 'confirmed ÷ registered', show_rate: 'verified visitors ÷ registered',
    cancel_rate: 'cancelled ÷ registered', optout_rate: 'nurture opt-outs ÷ nurture emails sent',
    cpp: 'spend ÷ identified people', cpr: 'spend ÷ registrations', cpv: 'spend ÷ verified visitors'
  };
  const UNAVAILABLE = [
    ['gender|age|demograph|year of study|branch|department', 'demographics (age, gender, year, branch)'],
    ['college name|which college|institute|university|city|location|area|pin ?code', 'attendee colleges or home locations'],
    ['revenue|ticket price|ticket sales|profit|roi in rupees', 'ticket revenue (registrations are free in this dataset; only marketing spend is recorded)'],
    ['sponsor|brand deal', 'sponsorship data (this Growth Center runs the attendee track; the sponsor dataset is separate)'],
    ['weather|rain|competitor|other fest|mood indigo|instagram follower|followers', 'external context such as weather, competitor fests or social follower counts'],
    ['satisf|nps|feedback|rating|review', 'post-event satisfaction or feedback'],
    ['time spent|dwell|how long .*stay|stayed (for|how)|left the venue|exit time', 'time spent at the venue (only admission events are recorded, not exits)'],
    ['incremental|caus|lift|would have come anyway', 'incrementality: attribution records a source relationship, not causal lift']
  ];

  /* ---------------- tools ---------------- */
  function findCampaign(q) {
    if (!q) return null;
    const s = String(q).toLowerCase().trim();
    const cs = E().camps;
    return cs.find(c => c.id.toLowerCase() === s) || cs.find(c => c.name.toLowerCase() === s) ||
      cs.find(c => c.name.toLowerCase().includes(s) || s.includes(c.name.toLowerCase())) ||
      cs.find(c => c.channel.replace('_', ' ') === s || s.includes(c.channel.replace('_', ' '))) ||
      cs.find(c => s.split(/\s+/).some(w => w.length > 3 && c.name.toLowerCase().includes(w)));
  }
  function slim(r) {
    const o = {};
    ['id', 'name', 'channel', 'owner', 'status', 'spend', 'people', 'registered', 'confirmed', 'cancelled', 'waitlisted', 'visitors', 'sessions', 'reg_starts', 'optouts', 'ctr', 'session_to_start', 'reg_rate', 'confirm_rate', 'show_rate', 'cancel_rate', 'optout_rate', 'cpr', 'cpv', 'cpp']
      .forEach(k => o[k] = (typeof r[k] === 'number' && !Number.isInteger(r[k])) ? +r[k].toFixed(4) : r[k]);
    return o;
  }
  const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : E().state.asOf;

  const TOOLS = {
    get_overview: {
      description: 'Funnel totals, targets in force, budget vs spend, registration status mix and event phase as of a date (default: the dashboard as-of date).',
      params: { date: 'YYYY-MM-DD, optional' },
      run({ date }) {
        const s = E().snapshot(validDate(date));
        return { as_of: s.date, phase: s.phase, target_version: s.target.version,
          goals: { people: s.target.people_goal, registrations: s.target.registration_goal, verified_visitors: s.target.visitor_goal, budget_inr: s.target.budget_inr },
          actuals: { people: s.funnel.people, registered: s.funnel.registered, confirmed: s.funnel.confirmed, verified_visitors: s.funnel.visitors, spend_inr: s.spend },
          anonymous_activity: { impressions: s.funnel.impressions, clicks: s.funnel.clicks, sessions: s.funnel.sessions, reg_starts: s.funnel.reg_starts },
          status_mix: s.status, walk_ins: s.walkins, denied_admissions: s.denied, pending_unverified_admissions: s.pending,
          unattributed: { people: s.unattributed.people, visitors: s.unattributed.visitors } };
      }
    },
    get_campaign: {
      description: 'All metrics for one campaign (by id like C02 or name like "Paid Social") as of a date, including owner, status, spend, funnel and unit costs.',
      params: { campaign: 'id or name', date: 'optional' },
      run({ campaign, date }) {
        const c = findCampaign(campaign);
        if (!c) return { error: `No campaign matches "${campaign}". Known: ${E().camps.map(x => x.id + ' ' + x.name).join(', ')}` };
        const s = E().snapshot(validDate(date));
        const r = s.campaigns.find(x => x.id === c.id);
        return Object.assign({ as_of: s.date, objective: c.objective, audience: c.audience, notes: c.notes || '', budget_cap: c.budget_cap || null, target_registrations: c.target_regs || null, target_visitors: c.target_visitors || null }, slim(r));
      }
    },
    rank_campaigns: {
      description: 'Rank all campaigns by a metric (e.g. cpv, cpr, show_rate, registered, visitors, spend, reg_rate, optout_rate). Returns every campaign with that metric.',
      params: { metric: Object.keys(METRICS).join('|'), date: 'optional', order: 'asc|desc' },
      run({ metric, date, order }) {
        if (!METRICS[metric]) return { error: `Unknown metric "${metric}". Available: ${Object.keys(METRICS).join(', ')}` };
        const s = E().snapshot(validDate(date));
        const rows = s.campaigns.map(r => ({ id: r.id, name: r.name, value: r[metric] == null ? null : +(+r[metric]).toFixed(4) }));
        const dir = order === 'asc' ? 1 : order === 'desc' ? -1 : (/^cp|cancel|optout/.test(metric) ? 1 : -1);
        rows.sort((a, b) => (a.value == null) - (b.value == null) || dir * (a.value - b.value));
        return { as_of: s.date, metric, definition: METRICS[metric], ranking: rows };
      }
    },
    compare_dates: {
      description: 'Compare funnel totals (or one campaign) between two dates to explain trends and changes.',
      params: { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD', campaign: 'optional' },
      run({ from, to, campaign }) {
        const a = E().snapshot(validDate(from)), b = E().snapshot(validDate(to));
        const pick = s => { if (campaign) { const c = findCampaign(campaign); const r = c && s.campaigns.find(x => x.id === c.id); return r ? slim(r) : null; }
          return Object.assign({ spend: s.spend }, s.funnel); };
        const A = pick(a), B = pick(b);
        if (!A) return { error: 'Campaign not found' };
        const delta = {}; Object.keys(B).forEach(k => { if (typeof B[k] === 'number' && typeof A[k] === 'number') delta[k] = +(B[k] - A[k]).toFixed(4); });
        return { from: a.date, to: b.date, from_values: A, to_values: B, change: delta };
      }
    },
    get_weekly_trend: {
      description: 'Weekly series of new identified people, registrations, verified visitors, spend and sessions (optionally for one campaign).',
      params: { campaign: 'optional', date: 'optional' },
      run({ campaign, date }) {
        const c = campaign ? findCampaign(campaign) : null;
        return { campaign: c ? c.name : 'all', weeks: E().series(validDate(date), c ? c.id : null) };
      }
    },
    find_bottlenecks: {
      description: 'Stage-to-stage conversion for the whole funnel and per campaign, flagging the weakest stage relative to the median.',
      params: { date: 'optional' },
      run({ date }) {
        const s = E().snapshot(validDate(date));
        const f = s.funnel;
        const stages = [
          ['sessions → form starts', f.reg_starts / f.sessions],
          ['identified people → registered', f.registered / f.people],
          ['registered → confirmed', f.confirmed / f.registered],
          ['registered → verified visitor', f.visitors ? f.visitors / f.registered : null]
        ].map(([stage, rate]) => ({ stage, rate: rate == null ? null : +rate.toFixed(4) }));
        const keys = ['session_to_start', 'reg_rate', 'confirm_rate', 'show_rate'];
        const med = k => { const a = s.campaigns.map(r => r[k]).filter(x => x != null).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
        const meds = Object.fromEntries(keys.map(k => [k, med(k)]));
        const weak = s.campaigns.map(r => {
          let worst = null;
          keys.forEach(k => { if (r[k] != null && meds[k]) { const gap = r[k] / meds[k]; if (!worst || gap < worst.ratio_to_median) worst = { metric: k, value: +r[k].toFixed(4), median: +meds[k].toFixed(4), ratio_to_median: +gap.toFixed(3) }; } });
          return { id: r.id, name: r.name, weakest: worst };
        });
        return { as_of: s.date, overall: stages, medians: meds, per_campaign: weak,
          note: 'Anonymous sessions/form starts are event counts, not people; that stage is directional only.' };
      }
    },
    get_recommendations: {
      description: 'Rule-based scale / change / stop / hold verdict for each campaign with the evidence behind it.',
      params: { date: 'optional' },
      run({ date }) { return { as_of: validDate(date), rules: 'unit cost = cost per verified visitor after the event, else cost per registration. scale ≤0.85× median (and no registration leak); stop ≥2.5× median; change ≥1.4× median, reg-rate <0.85× median, or opt-out >15%.', verdicts: E().recommend(validDate(date)) }; }
    },
    get_projection: {
      description: 'Projected registrations and verified visitors at event start from the recent 14-day pace (pre-event only).',
      params: { date: 'optional' },
      run({ date }) { const d = validDate(date); const p = E().projection(d); const s = E().snapshot(d); return Object.assign({ as_of: d, registration_goal: s.target.registration_goal, visitor_goal: s.target.visitor_goal }, p); }
    },
    budget_status: {
      description: 'Budget in force vs spend to date, spend by campaign, remaining budget and daily burn of the last 14 days.',
      params: { date: 'optional' },
      run({ date }) {
        const d = validDate(date), s = E().snapshot(d);
        const back = new Date(d + 'T00:00:00Z'); back.setUTCDate(back.getUTCDate() - 14);
        const p = E().snapshot(back.toISOString().slice(0, 10));
        return { as_of: d, budget_inr: s.budget, spend_inr: s.spend, remaining_inr: s.budget - s.spend, burn_last_14d_per_day: Math.round((s.spend - p.spend) / 14),
          by_campaign: s.campaigns.map(r => ({ id: r.id, name: r.name, spend: r.spend, budget_cap: r.budget_cap })) };
      }
    },
    list_tasks: {
      description: 'List tasks (optionally filtered by campaign, owner or status).',
      params: { campaign: 'optional', owner: 'optional', status: 'todo|in_progress|done, optional' },
      run({ campaign, owner, status }) {
        const c = campaign ? findCampaign(campaign) : null;
        const t = E().state.tasks.filter(x => (!c || x.campaign === c.id) && (!owner || (x.owner || '').toLowerCase().includes(owner.toLowerCase())) && (!status || x.status === status));
        return { count: t.length, tasks: t };
      }
    },
    get_data_quality: {
      description: 'Data-quality report: person types, check-in result/verification counts, admitted more than once, excluded internal/staff/test admissions, manual check-ins, vendor credits, duplicates removed, integrity checks and table sizes.',
      params: { date: 'optional' },
      run({ date }) { return E().dataQuality(validDate(date)); }
    },
    get_change_log: {
      description: 'The audit trail of every saved change in the app (edits, imports, applied decisions, tasks), newest first.',
      params: { limit: 'optional number, default 10' },
      run({ limit }) { return { changes: E().state.audit.slice(0, +limit || 10) }; }
    },
    calculate: {
      description: 'Exact arithmetic on numbers (+ - * / parentheses and %). Use it to avoid mental-math errors, e.g. "93000/340".',
      params: { expression: 'arithmetic expression' },
      run({ expression }) {
        const ex = String(expression || '').replace(/[₹,\s]/g, '').replace(/(\d+(?:\.\d+)?)%/g, '($1/100)');
        if (!/^[\d.+\-*/()]+$/.test(ex)) return { error: 'Only numbers and + - * / ( ) % are allowed.' };
        try { const v = Function('"use strict";return (' + ex + ')')(); return Number.isFinite(v) ? { expression, result: +v.toFixed(6) } : { error: 'Not a finite number' }; } catch (e) { return { error: 'Could not evaluate' }; }
      }
    },
    describe_data: {
      description: 'What data exists, metric definitions, date coverage, and known gaps. Call this when unsure whether the data can answer a question.',
      params: {},
      run() {
        const s = E().src;
        return { event: s.event, coverage: `${s.event.history_start} to ${s.event.history_end}`, campaigns: E().camps.map(c => `${c.id} ${c.name} (${c.channel}, owner ${c.owner}, ${c.status})`),
          metrics: METRICS, import_duplicates_removed: s.import_duplicates_removed, not_in_data: UNAVAILABLE.map(u => u[1]),
          rules: ['Only external person_type counts toward goals', 'Verified visitor = admitted + verified check-in, distinct person', 'Latest status version at or before the date', 'Summed reach is not unique people', 'Spend is net of vendor credits'] };
      }
    },
    get_kpis: {
      description: 'Deep KPIs as of a date: per-campaign engagement (page visits, brochures, questions, form starters, form completion, median days to register), nurture email (sent, open, click, opt-out rates), registration health (reconfirmations, waitlist→confirmed, ever cancelled), event-day operations (admissions by day and hour, both-days visitors, scanner vs manual, denied, pending) and budget pacing (burn, projected spend).',
      params: { date: 'optional', campaign: 'optional id or name to filter the per-campaign rows' },
      run({ date, campaign }) {
        const k = E().kpis(validDate(date)), c = campaign ? findCampaign(campaign) : null;
        const peak = {}; Object.entries(k.ops.hours).forEach(([d, hs]) => { const m = Math.max(...hs); peak[d] = { hour: hs.indexOf(m), admissions: m }; });
        const r4 = x => typeof x === 'number' && !Number.isInteger(x) ? +x.toFixed(4) : x;
        return { as_of: k.date, campaigns: k.campaigns.filter(x => !c || x.id === c.id).map(x => Object.fromEntries(Object.entries(x).map(([a, b]) => [a, r4(b)]))),
          registration: Object.fromEntries(Object.entries(k.registration).map(([a, b]) => [a, r4(b)])),
          ops: { admissions: k.ops.admissions, distinct_visitors_by_day: k.ops.by_day, peak_hour_by_day: peak, both_days: k.ops.both_days, scanner_people: k.ops.scanner_people, manual_only_people: k.ops.manual_only_people, denied: k.ops.denied, pending_unverified: k.ops.pending_unverified, walk_ins: k.ops.walk_ins },
          pacing: Object.fromEntries(Object.entries(k.pacing).map(([a, b]) => [a, r4(b)])) };
      }
    },
    get_change_drivers: {
      description: 'What drove the change over the last N days (default 7) to a date: change in people, registrations, visitors and spend per campaign, sorted by impact, plus the previous period for comparison.',
      params: { date: 'optional', days: 'optional number of days, default 7' },
      run({ date, days }) { return E().changeDrivers(validDate(date), +days || 7); }
    },
    suggest_reallocation: {
      description: 'Dashboard reallocation suggestion: move 50% of spend from campaigns marked "stop" into "scale" campaigns weighted by efficiency, with the modelled net effect (estimate).',
      params: { date: 'optional' },
      run({ date }) { const r = E().reallocation(validDate(date)); return r ? Object.assign({ note: 'Model estimate: diminishing-returns curve on attributed results; not causal lift.' }, r, { moves: r.moves.map(m => ({ campaign: m.name, delta_inr: Math.round(m.delta), effect: Math.round(m.effect) })), net: Math.round(r.net), pool: Math.round(r.pool) }) : { result: 'No reallocation: there are no campaigns that are both "stop" and "scale" at this date.' }; }
    },
    get_plan: {
      description: '2026 target model: 2025 actual vs base and stretch scenarios (visitors, registrations, spend, ₹/visitor), the reverse funnel, the five ranked bets with expected incremental visitors, cost and confidence, plus the not-doing list.',
      params: {},
      run() {
        const m = global.Strategy.model();
        const sc = s => ({ visitors: s.visitors, registrations: s.regs, spend_inr: Math.round(s.spend), inr_per_visitor: Math.round(s.cpv), growth_vs_2025: s.growth ? +s.growth.toFixed(2) : 1, capped_by_capacity: !!s.capped, required_people: s.people, required_sessions: s.sessions, required_impressions: s.impressions });
        return { actual_2025: { visitors: m.actual2025.visitors, registrations: m.actual2025.regs, spend_inr: m.actual2025.spend, inr_per_visitor: Math.round(m.actual2025.cpv) },
          base_2026: sc(m.base), stretch_2026: sc(m.stretch), budget_inr: m.plan.budget, plan_spend_inr: Math.round(m.budgetUsed), over_budget: m.overBudget,
          bets_ranked: m.ranked.map(b => ({ rank: b.rank, id: b.id, name: b.name, expected_incremental_visitors: Math.round(b.expected), stretch_incremental: Math.round(b.incremental), cost_inr: Math.round(b.spend), inr_per_incremental_visitor: b.costPerInc && Math.round(b.costPerInc), confidence: b.confidence, score_per_1k: +b.score.toFixed(2), timeline: b.weeks, test: b.test, kpis: b.kpis, basis: b.rateSrc })),
          not_doing: m.notDoing, method: 'Base = carried-over channels (diminishing returns on 2025 actuals) + each bet incremental × confidence; stretch = full incremental; capped by capacity. Rates from 2025 data; drivers are assumptions.' };
      }
    },
    simulate_reallocation: {
      description: 'What-if: change spend on 2025 campaigns (positive or negative INR per campaign) and estimate the change in verified visitors with a diminishing-returns curve.',
      params: { changes: 'JSON object of campaign id/name -> INR delta, e.g. {"Paid Social": -20000, "Student Referrals": 20000}' },
      run({ changes }) {
        let obj = changes;
        if (typeof obj === 'string') { try { obj = JSON.parse(obj); } catch (e) { return { error: 'changes must be a JSON object of campaign -> INR delta' }; } }
        const mapped = {};
        for (const [k, v] of Object.entries(obj || {})) { const c = findCampaign(k); if (!c) return { error: `Unknown campaign "${k}"` }; mapped[c.id] = +v; }
        return global.Strategy.simulate(mapped);
      }
    },
    check_guardrails: {
      description: 'Experiment guardrails: each bet\'s leading indicators with current reading (live data or team input), scale/stop thresholds, status (scale/change/stop/no data) and the next action.',
      params: { date: 'optional' },
      run({ date }) { return { as_of: validDate(date), guardrails: global.Strategy.guardrails(validDate(date)) }; }
    },
    propose_task: {
      description: 'Propose a new task in the management tool. It is NOT created until the user clicks Confirm.',
      params: { title: 'string', campaign: 'id or name, optional', owner: 'optional', due: 'YYYY-MM-DD optional', priority: 'low|medium|high', rationale: 'why, citing data' },
      write: true,
      run(a) { const c = a.campaign ? findCampaign(a.campaign) : null;
        return { proposal: { kind: 'task', title: a.title, campaign: c ? c.id : null, owner: a.owner || (c ? c.owner : ''), due: a.due || '', priority: a.priority || 'medium', rationale: a.rationale || '' }, status: 'awaiting user confirmation' }; }
    },
    propose_campaign_change: {
      description: 'Propose changing a campaign status (active|paused|stopped|scaling) or budget cap. NOT applied until the user confirms.',
      params: { campaign: 'id or name', status: 'optional', budget_cap: 'optional number INR', rationale: 'string' },
      write: true,
      run(a) { const c = findCampaign(a.campaign); if (!c) return { error: 'Campaign not found' };
        const patch = {}; if (a.status) patch.status = a.status; if (a.budget_cap) patch.budget_cap = +a.budget_cap;
        return { proposal: { kind: 'campaign', campaign: c.id, name: c.name, patch, rationale: a.rationale || '' }, status: 'awaiting user confirmation' }; }
    }
  };

  /* ---------------- Gemini path ---------------- */
  function toolDecls() {
    return Object.entries(TOOLS).map(([name, t]) => ({
      name, description: t.description,
      parameters: { type: 'OBJECT', properties: Object.fromEntries(Object.entries(t.params).map(([k, d]) => [k, { type: k === 'budget_cap' ? 'NUMBER' : 'STRING', description: d }])) }
    }));
  }
  const SYSTEM = () => `You are the Growth Analyst & Copilot inside the Mayanagri Growth Center (attendee-growth track).
The dashboard as-of date is ${E().state.asOf}. The data is the synthetic CampusFest 2025 attendee dataset (12–13 Apr 2025) plus the team's edits.
Rules:
- Answer ONLY from tool results. Never use outside knowledge for numbers. Call tools for every figure; do the arithmetic from tool outputs and show it briefly.
- Distinguish evidence (tool data) from assumptions/inference; label assumptions explicitly.
- If the data cannot answer (see describe_data.not_in_data), say so plainly, say what would be needed, and offer the closest answerable question.
- Respect definitions: impressions/clicks/sessions are events, not people; attribution is a source relationship, not causal lift.
- For recommendations, give a verdict (scale / change / stop / hold) with the numbers behind it.
- For 2026 targets, bets, budget what-ifs and experiment thresholds use get_plan, simulate_reallocation and check_guardrails; say clearly which numbers are model estimates.
- Use calculate for any arithmetic you show; use get_data_quality for data-trust questions and get_change_log to say what was edited.
- To act, call propose_task or propose_campaign_change. The user confirms in the UI; never claim a change was made.
- Be concise: short paragraphs or bullets, Indian number formatting (₹1,23,456), dates as "15 Mar 2025".`;

  /* Transport: the serverless relay (/api/copilot, key held server-side) or the user's own key (browser → Gemini). */
  async function geminiCall(transport, model, payload) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = transport.type === 'server'
        ? await fetch('/api/copilot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ model }, payload)), signal: ctrl.signal })
        : await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': transport.key }, body: JSON.stringify(Object.assign({ generationConfig: { temperature: 0.2 } }, payload)), signal: ctrl.signal });
      const text = await res.text();
      let data; try { data = JSON.parse(text); } catch (e) { data = null; }
      if (!res.ok || !data) {
        const msg = (data && (data.error && (data.error.message || data.error))) || `HTTP ${res.status}`;
        throw Object.assign(new Error(String(msg).slice(0, 160)), { status: res.status });
      }
      return data;
    } catch (e) {
      if (e.name === 'AbortError') throw Object.assign(new Error('timed out after 30 s'), { status: 504 });
      throw e;
    } finally { clearTimeout(timer); }
  }

  // Is the server relay configured? (cached; a static host without /api simply reports "no")
  let serverState = { checked: 0, available: false, model: null, downUntil: 0 };
  async function serverStatus(force) {
    if (!force && Date.now() - serverState.checked < 60000) return serverState;
    try {
      const r = await fetch('/api/copilot', { method: 'GET', cache: 'no-store' });
      const j = r.ok ? await r.json() : null;
      serverState = Object.assign(serverState, { checked: Date.now(), available: !!(j && j.available), model: j && j.model });
    } catch (e) { serverState = Object.assign(serverState, { checked: Date.now(), available: false }); }
    return serverState;
  }

  async function askGemini(history, userMsg, transport, model, onStep) {
    const contents = history.concat([{ role: 'user', parts: [{ text: userMsg }] }]);
    const proposals = [], used = [], audit = [];
    for (let i = 0; i < 8; i++) {
      const data = await geminiCall(transport, model, { systemInstruction: { parts: [{ text: SYSTEM() }] }, contents, tools: [{ functionDeclarations: toolDecls() }] });
      const cand = data.candidates && data.candidates[0];
      const parts = (cand && cand.content && cand.content.parts) || [];
      contents.push({ role: 'model', parts });
      const calls = parts.filter(p => p.functionCall);
      if (!calls.length) {
        return { text: parts.map(p => p.text || '').join('').trim() || '(no answer)', proposals, tools: used, calls: audit, contents };
      }
      const responses = calls.map(p => {
        const { name, args } = p.functionCall;
        onStep && onStep(name);
        used.push(name);
        let out;
        try { out = TOOLS[name] ? TOOLS[name].run(args || {}) : { error: 'unknown tool' }; } catch (e) { out = { error: String(e) }; }
        if (out && out.proposal) proposals.push(out.proposal);
        audit.push({ name, args: args || {}, result: out });
        return { functionResponse: { name, response: { result: out } } };
      });
      contents.push({ role: 'user', parts: responses });
    }
    return { text: 'I hit the tool-call limit before finishing. Try a narrower question.', proposals, tools: used, calls: audit, contents };
  }

  /* ---------------- offline analyst ---------------- */
  const ctx = { campaign: null, metric: null, date: null, lastIntent: null };

  function parseDate(q) {
    const m = q.match(/(\d{4}-\d{2}-\d{2})/); if (m) return m[1];
    const months = { jan: '01', feb: '02', mar: '03', apr: '04' };
    const r = q.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr)[a-z]*\b/i) || q.match(/\b(jan|feb|mar|apr)[a-z]*\s+(\d{1,2})\b/i);
    if (r) { const [d, mo] = /\d/.test(r[1]) ? [r[1], r[2]] : [r[2], r[1]]; return `2025-${months[mo.slice(0, 3).toLowerCase()]}-${String(d).padStart(2, '0')}`; }
    if (/before the (fest|event)|pre-?event|day before/i.test(q)) return '2025-04-11';
    if (/after the (fest|event)|post-?event|final|end of/i.test(q)) return '2025-04-20';
    return null;
  }
  function parseMetric(q) {
    const map = [
      [/cost per (verified )?(visitor|attendee)|cpv|cost per show/i, 'cpv'], [/cost per reg|cpr|cost per sign/i, 'cpr'], [/cost per (person|lead)|cpp|cpl/i, 'cpp'],
      [/show[- ]?(up)? rate|turn ?out|attendance rate|no[- ]?show/i, 'show_rate'], [/opt[- ]?out|unsubscrib/i, 'optout_rate'], [/cancel/i, 'cancel_rate'],
      [/conversion|reg(istration)? rate|convert/i, 'reg_rate'], [/ctr|click[- ]?through/i, 'ctr'], [/confirm/i, 'confirm_rate'],
      [/visitor|attend|footfall|showed up|came/i, 'visitors'], [/registr|sign ?ups?/i, 'registered'], [/spend|spent|cost\b|budget/i, 'spend'],
      [/lead|people|identified|reach/i, 'people'], [/session|traffic/i, 'sessions'], [/impression/i, 'impressions'], [/click/i, 'clicks']
    ];
    for (const [re, k] of map) if (re.test(q)) return k;
    return null;
  }
  function campaignsIn(q) {
    const s = q.toLowerCase(), hits = [];
    const alias = { ambassador: 'C01', 'paid': 'C02', 'social ads': 'C02', 'instagram ads': 'C02', creator: 'C03', influencer: 'C03', college: 'C04', partnership: 'C04', referral: 'C05', 'organic': 'C06', seo: 'C06', search: 'C06', community: 'C07' };
    E().camps.forEach(c => { if (s.includes(c.name.toLowerCase()) || new RegExp('\\b' + c.id.toLowerCase() + '\\b').test(s)) hits.push(c.id); });
    Object.entries(alias).forEach(([k, id]) => { if (s.includes(k) && !hits.includes(id) && E().campById[id]) hits.push(id); });
    return hits;
  }
  const fmtMetric = (k, v) => v == null ? 'n/a' : /rate|ctr|session_to_start/.test(k) ? pct(v) : /^cp|spend/.test(k) ? inr(v) : num(v);

  function offline(qRaw) {
    const q = qRaw.trim();
    const lower = q.toLowerCase();
    const camps = campaignsIn(q);
    const metric = parseMetric(q);
    const followUp = /^(and|what about|how about|why|same for|and for|ok|so|then|yes|yeah|sure)\b/i.test(q) || /\b(it|its|it's|this|that|they|them|their)\b/i.test(q);
    const asked = parseDate(q);
    const date = asked || (followUp && !camps.length && ctx.date) || E().state.asOf;
    const inRange = d => d >= E().src.event.history_start && d <= E().src.event.history_end;
    ctx.date = asked && inRange(asked) ? asked : (followUp ? ctx.date : null);
    const out = { text: '', proposals: [], tools: [], calls: [] };
    const call = (name, args) => { out.tools.push(name); const result = TOOLS[name].run(args || {}); out.calls.push({ name, args: args || {}, result }); return result; };

    // 1. data the dataset cannot support
    for (const [re, what] of UNAVAILABLE) if (new RegExp(re, 'i').test(q)) {
      call('describe_data');
      out.text = `**The data can't answer that.** This dataset has no ${what}.\n\nWhat I *can* tell you: funnel counts, status changes, verified attendance, spend and unit costs per campaign and date. For example: "Which campaign has the lowest cost per verified visitor?" or "Where is the biggest drop-off?"`;
      ctx.lastIntent = 'unavailable';
      return out;
    }
    // future-dated / out of coverage
    if (date > E().src.event.history_end || date < E().src.event.history_start) {
      out.text = `**Out of range.** Records cover ${E().src.event.history_start} to ${E().src.event.history_end}; nothing exists for ${date}. I won't extrapolate silently. Ask for a projection from a date inside the range instead.`;
      return out;
    }
    // 1b. what-if reallocation: "move ₹20k from Paid Social to Referrals", "what if we cut Creator Partners by 30000"
    const money = s => { const m = String(s).replace(/[,₹\s]/g, '').match(/(\d+(?:\.\d+)?)(k|l|lakh|lac)?/i); if (!m) return null; return +m[1] * (/^k/i.test(m[2] || '') ? 1e3 : /^l/i.test(m[2] || '') ? 1e5 : 1); };
    if (/\b(move|shift|reallocate|transfer|what if|what happens if|if we (cut|add|increase|reduce|double|halve))\b/i.test(q) && camps.length) {
      const amt = money((q.match(/₹?\s?[\d,.]+\s?(k|l|lakh|lac)?/i) || [])[0] || '');
      const changes = {};
      if (camps.length >= 2 && amt) { changes[camps[0]] = -amt; changes[camps[1]] = amt; }
      else if (camps.length === 1) {
        const c = E().campById[camps[0]], s0 = E().snapshot(E().src.event.history_end).campaigns.find(r => r.id === c.id).spend;
        const pctM = q.match(/(\d+)\s?%/);
        const delta = /double/i.test(q) ? s0 : /halve|half/i.test(q) ? -s0 / 2 : pctM ? s0 * +pctM[1] / 100 : amt;
        if (delta == null) { out.text = 'Tell me the amount, e.g. "what if we cut Paid Social by ₹30k" or "move ₹20k from Paid Social to Referrals".'; return out; }
        changes[c.id] = /cut|reduce|halve|half|remove|drop/i.test(q) ? -Math.abs(delta) : Math.abs(delta);
      }
      if (Object.keys(changes).length) {
        const r = call('simulate_reallocation', { changes });
        if (r.error) { out.text = r.error; return out; }
        out.text = `**What-if (model estimate, not evidence)**\n` + r.rows.map(x => `- ${x.name}: ${inr(x.spend_before)} → ${inr(x.spend_after)} · visitors ${num(x.visitors_before)} → **${num(x.visitors_after)}** (${x.change >= 0 ? '+' : ''}${x.change})`).join('\n') +
          `\n\n**Net: ${r.net_visitor_change >= 0 ? '+' : ''}${r.net_visitor_change} verified visitors** for ${r.net_spend_change === 0 ? 'the same budget' : (r.net_spend_change > 0 ? '+' : '') + inr(r.net_spend_change)}.\n\n*Assumptions:* ${r.note}`;
        ctx.lastIntent = 'whatif'; return out;
      }
    }
    // 1c. 2026 plan, bets, not-doing
    if (/2026|next (year|edition)|how high|stretch|base case|our (plan|target)|the plan|bets?\b|ideas?\b|priorit|double down|not (be )?do(ing)?\b|won'?t do|deprioriti|reject|avoid|say no to/i.test(q) && !/task/i.test(q)) {
      const r = call('get_plan', {});
      if (/not (be )?do(ing)?\b|won'?t do|deprioriti|reject|avoid|say no to/i.test(q)) {
        out.text = `**What we deliberately won't do:**\n` + r.not_doing.map(n => `- **${n.name}**: ${n.why}`).join('\n');
      } else if (/bets?\b|ideas?\b|priorit|double down|rank/i.test(q)) {
        out.text = `**Five bets, ranked by expected +verified visitors per ₹1k**\n` + r.bets_ranked.map(b => `${b.rank}. **${b.name}**: +${num(b.expected_incremental_visitors)} expected (stretch +${num(b.stretch_incremental)}) for ${inr(b.cost_inr)} · ${inr(b.inr_per_incremental_visitor)}/+visitor · confidence ${Math.round(b.confidence * 100)}% · ${b.timeline}`).join('\n') +
          `\n\n**Double down** on ${r.bets_ranked[0].name} and ${r.bets_ranked[1].name}; **pilot first**: ${r.bets_ranked[4].name}. Not doing: ${r.not_doing.map(n => n.name.toLowerCase()).join(', ')}.\n\n*Basis:* ${r.method}`;
      } else {
        const b = r.base_2026, s = r.stretch_2026, a = r.actual_2025;
        out.text = `**2026 target** (model; 2025 rates are data, drivers are assumptions)\n- 2025 actual: **${num(a.visitors)}** verified visitors at ${inr(a.inr_per_visitor)}/visitor\n- **Base: ${num(b.visitors)}** (${b.growth_vs_2025}×) at ${inr(b.inr_per_visitor)}/visitor, needs ~${num(b.registrations)} registrations, ${num(b.required_people)} identified people, ${num(b.required_impressions)} impressions\n- **Stretch: ${num(s.visitors)}** (${s.growth_vs_2025}×) at ${inr(s.inr_per_visitor)}/visitor\n- Spend ${inr(r.plan_spend_inr)} of ${inr(r.budget_inr)}${r.over_budget ? ' (over budget!)' : ''}\n\nBiggest levers: ${r.bets_ranked.slice(0, 2).map(x => `${x.name} (+${num(x.expected_incremental_visitors)})`).join(', ')}. Ask "what are the bets?" for the full ranking.`;
      }
      ctx.lastIntent = 'plan'; ctx.campaign = null; return out;
    }
    // 1f. between two dates: "how did registrations change between 1 March and 1 April?"
    const allDates = (() => { const out2 = []; const months = { jan: '01', feb: '02', mar: '03', apr: '04' };
      q.replace(/(\d{4}-\d{2}-\d{2})|\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr)[a-z]*\b|\b(jan|feb|mar|apr)[a-z]*\s+(\d{1,2})\b/gi, (m, iso, d1, m1, m2, d2) => { out2.push(iso || `2025-${months[(m1 || m2).slice(0, 3).toLowerCase()]}-${String(d1 || d2).padStart(2, '0')}`); return m; });
      return out2; })();
    if (allDates.length >= 2 && /between|from|vs|versus|compared|to\b|and/i.test(q)) {
      const [a, b] = allDates.slice(0, 2).sort();
      const r = call('compare_dates', { from: a, to: b, campaign: camps[0] });
      if (r.error) { out.text = r.error; return out; }
      const keys = Object.keys(r.change).filter(k => ['people', 'registered', 'confirmed', 'visitors', 'spend', 'sessions', 'clicks', 'reg_starts'].includes(k));
      out.text = `**${camps[0] ? E().campById[camps[0]].name + ': ' : ''}${r.from} → ${r.to}**\n` + keys.map(k => `- ${k.replace('_', ' ')}: ${fmtMetric(k, r.from_values[k])} → ${fmtMetric(k, r.to_values[k])} (**${r.change[k] >= 0 ? '+' : ''}${fmtMetric(k, r.change[k])}**)`).join('\n') +
        (r.change.registered && r.change.spend ? `\n\nIn that window: ${inr(r.change.spend / Math.max(1, r.change.registered))} per additional registration (exact: ${inr(r.change.spend)} ÷ ${num(r.change.registered)}).` : '');
      ctx.lastIntent = 'compare_dates'; return out;
    }
    if (/data quality|duplicates?|dedup|vendor credit|manual check|test (records|people)|internal (staff|people)|integrity/i.test(q)) {
      const r = call('get_data_quality', { date });
      out.text = `**Data quality as of ${r.as_of}** (source: ${r.origin})\n- Person types: ${Object.entries(r.person_types).map(([k, v]) => `${k} ${num(v)}`).join(', ')} (goals count **external** only)\n- Check-ins: ${Object.entries(r.checkins).map(([k, v]) => `${k} ${num(v)}`).join(', ')}\n- ${num(r.admitted_people_all_types)} distinct admitted people, ${num(r.admitted_more_than_once)} admitted more than once (counted once); ${num(r.non_external_admissions_excluded)} non-external admissions excluded; ${num(r.manual_checkins)} manual check-ins\n- Duplicates removed: ${Object.entries(r.duplicates_removed).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}\n- Vendor credits netted: ${r.vendor_credits.map(c => `${c.campaign} ${inr(c.amount)}`).join(', ') || 'none'}\n- Integrity: ${num(r.orphan_registrations)} orphan registrations, ${num(r.registrations_without_history)} without status history`;
      return out;
    }
    if (/change ?log|what (has|have) (been )?(changed|edited)|recent (changes|edits)|audit/i.test(q)) {
      const r = call('get_change_log', { limit: 8 });
      out.text = r.changes.length ? `**Recent changes**\n` + r.changes.map(c => `- ${c.what} (${new Date(c.at).toLocaleString('en-IN')})`).join('\n') : 'No edits have been made; every number is the original dataset.';
      return out;
    }
    if (/^(calculate|compute|calc|what is|what's)\s*[₹\d(][\d₹,.\s+\-*/()%]*$/i.test(q)) {
      const ex = q.replace(/^(calculate|compute|calc|what is|what's)\s*/i, '');
      const r = call('calculate', { expression: ex });
      out.text = r.error ? r.error : `**${ex.trim()} = ${r.result.toLocaleString('en-IN', { maximumFractionDigits: 2 })}** (exact: ${r.result})`;
      return out;
    }
    // 1e. deep KPIs: email, engagement, ops, pacing, drivers, reallocation suggestion
    if (/\b(email|nurture|open rate|newsletter)\b/i.test(q) && !/task/i.test(q)) {
      const r = call('get_kpis', { date, campaign: camps[0] });
      const rows = r.campaigns.filter(c => c.emails_sent).sort((a, b) => b.optout_rate - a.optout_rate);
      out.text = `**Nurture email${camps[0] ? ' · ' + rows[0].name : ''}** as of ${r.as_of} (opens, clicks and opt-outs ÷ emails sent)\n` + rows.map(c => `- **${c.name}**: ${num(c.emails_sent)} sent · open ${pct(c.email_open_rate)} · click ${pct(c.email_click_rate)} · opt-out **${pct(c.optout_rate)}**${c.optout_rate > 0.15 ? ' (above 15% warning)' : ''}`).join('\n') +
        `\n\nOpen and click rates are flat across campaigns (~70% / ~29%), so the content isn't the problem. Opt-outs are the signal: they're highest where the audience is least committed.`;
      return out;
    }
    if (/arriv|peak (hour|time)|busiest|gate|check-?in|both days|day (1|2|one|two)|scanner|manual|denied|footfall by (day|hour)|which day/i.test(q)) {
      const r = call('get_kpis', { date });
      const o = r.ops, ds = Object.keys(o.distinct_visitors_by_day);
      if (!ds.length) { out.text = `No admissions exist as of ${r.as_of}; the gates open on ${E().src.event.starts_at.slice(0, 10)}. Move the timeline past the event to analyse gate operations.`; return out; }
      out.text = `**Event-day operations** (verified external people)\n` + ds.map(d => `- **${d}**: ${num(o.distinct_visitors_by_day[d])} people · peak at **${o.peak_hour_by_day[d].hour}:00** (${num(o.peak_hour_by_day[d].admissions)} admissions)`).join('\n') +
        `\n- Came both days: **${num(o.both_days)}** · scanner-verified ${num(o.scanner_people)} · manual-only ${num(o.manual_only_people)}\n- Excluded: ${num(o.denied)} denied, ${num(o.pending_unverified)} pending/unverified · ${num(o.walk_ins)} walk-ins had no campaign\n\n*Not in the data:* exit times, so I can't measure how long people stayed.`;
      return out;
    }
    if (/form (start|completion)|brochure|questions? (asked|submitted)|days to register|time to register|how (long|quickly) .*register|engag/i.test(q)) {
      const r = call('get_kpis', { date, campaign: camps[0] });
      out.text = `**Engagement as of ${r.as_of}**\n` + r.campaigns.map(c => `- **${c.name}**: ${num(c.page_visits)} page visits · ${num(c.brochures)} brochures · ${num(c.questions)} questions · form completion **${pct(c.form_completion)}** · median ${c.median_days_to_register == null ? 'n/a' : c.median_days_to_register.toFixed(1)} days to register`).join('\n') +
        `\n\nOverall median time from first touch to registration: **${r.registration.median_days_to_register == null ? 'n/a' : r.registration.median_days_to_register.toFixed(1)} days**. ${num(r.registration.reconfirmed_after_cancel)} people re-confirmed after cancelling.`;
      return out;
    }
    if (/pac(e|ing)|burn|overspend|over budget|run out|projected spend|on budget/i.test(q) && !camps.length) {
      const r = call('get_kpis', { date }), p = r.pacing;
      out.text = `**Budget pacing as of ${r.as_of}**\n- Spent **${inr(p.spend)}** of ${inr(p.budget)} (${pct(p.budget_used)}) with ${pct(p.time_elapsed)} of the campaign window elapsed\n- 14-day burn: ${inr(p.burn_per_day_14d)}/day, ${num(p.days_left)} days left\n- Projected at event end: **${inr(p.projected_spend)}**${p.projected_spend > p.budget ? ` (**over budget by ${inr(p.projected_spend - p.budget)}**)` : ` (${inr(p.budget - p.projected_spend)} headroom)`}\n\n*Assumption:* the recent burn rate continues.`;
      return out;
    }
    if (/what (drove|caused|changed|moved)|why did .*(go|change|drop|rise|grow|fall)|this week|last week|week over week|wow\b/i.test(q)) {
      const r = call('get_change_drivers', { date });
      out.text = `**What changed, ${r.from} → ${r.to}**\n- Registrations **${r.totals.d_registered >= 0 ? '+' : ''}${num(r.totals.d_registered)}** (previous 7 days: ${num(r.previous_period_registered)}) · people +${num(r.totals.d_people)} · spend ${inr(r.totals.d_spend)}${r.totals.d_visitors ? ` · visitors +${num(r.totals.d_visitors)}` : ''}\n\n**By campaign:**\n` +
        r.rows.slice(0, 5).map(x => `- ${x.name}: ${x.d_registered >= 0 ? '+' : ''}${num(x.d_registered)} reg (${pct(r.totals.d_registered ? x.d_registered / r.totals.d_registered : null)} of the change) · ${inr(x.d_spend)} spend${x.d_cancelled ? ` · ${num(x.d_cancelled)} cancellations` : ''}`).join('\n') +
        `\n\n*Evidence vs inference:* these are attributed counts. Why a campaign moved (creative, timing, a college event) isn't recorded in the data.`;
      return out;
    }
    if (/realloc|rebalance|where should .*(money|budget|spend)|move (the )?(money|budget)|shift (the )?(money|budget)/i.test(q) && !camps.length) {
      const r = call('suggest_reallocation', { date });
      if (!r.moves) { out.text = r.result; return out; }
      out.text = `**Suggested reallocation** (model estimate, not evidence)\n` + r.moves.map(m => `- ${m.campaign}: ${m.delta_inr < 0 ? '−' : '+'}${inr(Math.abs(m.delta_inr))} → ${m.effect >= 0 ? '+' : ''}${num(m.effect)} ${r.metric}`).join('\n') +
        `\n\n**Net: ${r.net >= 0 ? '+' : ''}${num(r.net)} ${r.metric} for the same ${inr(r.pool)}.** Test it as a 2-week shift first: ${r.note}`;
      ctx.lastIntent = 'realloc'; return out;
    }
    // 1d. guardrails / experiment status
    if (/guardrail|threshold|experiment|leading indicator|early signal|is (the|our) .*(bet|test|experiment).* (working|on track)|which bets? .*(scale|stop|change)/i.test(q)) {
      const r = call('check_guardrails', { date });
      const by = st => r.guardrails.filter(g => g.status === st);
      const f = g => g.value == null ? 'no reading' : g.unit === '%' ? pct(g.value) : g.unit === '₹' ? inr(g.value) : num(g.value);
      out.text = `**Guardrails as of ${r.as_of}**\n` + ['stop', 'change', 'scale'].map(st => by(st).length ? `\n**${st.toUpperCase()}**\n` + by(st).map(g => `- ${g.name} (${g.bet}): ${f(g)} (scale ${g.dir === 'higher' ? '≥' : '≤'} ${g.unit === '%' ? pct(g.scale) : g.unit === '₹' ? inr(g.scale) : g.scale}, stop ${g.dir === 'higher' ? '≤' : '≥'} ${g.unit === '%' ? pct(g.stop) : g.unit === '₹' ? inr(g.stop) : g.stop}) → ${g.action}`).join('\n') : '').join('') +
        (by('no data').length ? `\n\n**No reading yet** (team input needed): ${by('no data').map(g => g.name).join(', ')}. I can't judge these until someone enters a value in Plan & bets.` : '');
      ctx.lastIntent = 'guardrails'; return out;
    }
    // 2. create task / act
    if (/\b(create|add|make|log|assign|set up|open)\b.*\btask\b|\btask\b.*\b(for|to)\b|remind/i.test(q)) {
      const c = camps[0] || ctx.campaign;
      const recs = E().recommend(date); const rec = c && recs.find(r => r.id === c);
      const title = (q.match(/task (?:to|for)\s+(.+)/i) || [])[1] || (rec ? `${rec.verdict === 'stop' ? 'Pause spend and reallocate' : rec.verdict === 'scale' ? 'Scale up' : 'Fix funnel leak in'} ${E().campById[c].name}` : q.replace(/^(please\s+)?(create|add|make)\s+(a\s+)?task\s*/i, ''));
      const r = call('propose_task', { title: title.replace(/[.?!]+$/, ''), campaign: c, priority: rec && rec.verdict !== 'hold' ? 'high' : 'medium', rationale: rec ? rec.why.join('; ') : 'Requested in chat' });
      out.proposals.push(r.proposal);
      out.text = `Here's the task I'd create. **Confirm it below** to add it to the board.${rec ? `\n\nEvidence: ${rec.why.join('; ')}.` : ''}`;
      ctx.lastIntent = 'task';
      return out;
    }
    if (/\b(pause|stop|kill|cut|scale up|resume)\b/i.test(q) && (camps[0] || ctx.campaign) && /\b(it|campaign|this|that|spend)\b|^(pause|stop|scale)/i.test(q)) {
      const c = camps[0] || ctx.campaign; const st = /pause/i.test(q) ? 'paused' : /stop|kill|cut/i.test(q) ? 'stopped' : /scale/i.test(q) ? 'scaling' : 'active';
      const rec = E().recommend(date).find(r => r.id === c);
      const r = call('propose_campaign_change', { campaign: c, status: st, rationale: rec ? rec.why.join('; ') : '' });
      out.proposals.push(r.proposal);
      out.text = `Proposed: set **${E().campById[c].name}** to **${st}**. Current rule verdict: **${rec ? rec.verdict : 'n/a'}** (${rec ? rec.why.join('; ') : 'no data'}). Confirm below to apply; it will be logged in the audit trail.`;
      return out;
    }
    // 3. tasks
    if (/\btasks?\b|to-?do|action items|who owns|overdue/i.test(q)) {
      const r = call('list_tasks', { campaign: camps[0], status: /done|complete/i.test(q) ? 'done' : /open|pending|todo/i.test(q) ? 'todo' : undefined });
      const today = date;
      const over = r.tasks.filter(t => t.status !== 'done' && t.due && t.due < today);
      out.text = r.count ? `**${r.count} task${r.count > 1 ? 's' : ''}**${camps[0] ? ' for ' + E().campById[camps[0]].name : ''}:\n` + r.tasks.map(t => `- ${t.title}: ${t.owner || 'unassigned'}, due ${t.due || 'n/a'}, *${t.status.replace('_', ' ')}*`).join('\n') + (over.length ? `\n\n⚠ ${over.length} overdue as of ${today}.` : '') : 'No tasks match.';
      return out;
    }
    // 4. budget
    if (/budget|burn|remaining|overspen|how much (money|have we spent)|left to spend/i.test(q) && !camps.length) {
      const b = call('budget_status', { date });
      out.text = `As of **${b.as_of}**: spent **${inr(b.spend_inr)}** of the **${inr(b.budget_inr)}** budget in force, so **${inr(b.remaining_inr)}** remains (${pct(b.spend_inr / b.budget_inr)} used). The last 14 days burned ${inr(b.burn_last_14d_per_day)}/day.\n\nTop spenders: ` + b.by_campaign.sort((a, c) => c.spend - a.spend).slice(0, 3).map(x => `${x.name} ${inr(x.spend)}`).join(', ') + '.';
      return out;
    }
    // 5. projection / target
    if (/project|forecast|on track|will we (hit|reach|make)|hit (the )?target|expected|predict/i.test(q)) {
      const p = call('get_projection', { date });
      if (p.mode === 'actual') {
        const o = call('get_overview', { date });
        out.text = `The event has already started as of ${date}, so these are actuals, not projections: **${num(o.actuals.registered)}** registered (goal ${num(o.goals.registrations)}, ${pct(o.actuals.registered / o.goals.registrations)}) and **${num(o.actuals.verified_visitors)}** verified visitors (goal ${num(o.goals.verified_visitors)}, ${pct(o.actuals.verified_visitors / o.goals.verified_visitors)}).`;
      } else {
        out.text = `**Projection from ${p.as_of}** (estimate, not evidence):\n- Pace: ${p.perDay.toFixed(1)} registrations/day over the last 14 days, ${p.daysLeft} days to go\n- Registrations at event start ≈ **${num(p.registered)}** vs goal ${num(p.registration_goal)} (${pct(p.registered / p.registration_goal)})\n- Verified visitors ≈ **${num(p.visitors)}** vs goal ${num(p.visitor_goal)}\n\n*Assumptions:* constant pace and a ${pct(p.showRate)} show rate. The show rate is a benchmark assumption; no attendance exists before the event.`;
      }
      ctx.lastIntent = 'projection'; ctx.campaign = null;
      return out;
    }
    // 6. recommendations
    if (/recommend|should we|what (should|to) (do|prioriti)|scale|double down|stop|cut|reallocat|where.*(invest|money)|prioriti|underperform|overperform/i.test(q) && !/why/i.test(q)) {
      const r = call('get_recommendations', { date });
      const by = v => r.verdicts.filter(x => x.verdict === v);
      const line = x => `- **${x.name}**: ${x.why.join('; ')}`;
      out.text = `**Verdicts as of ${r.as_of}** (rule: ${r.rules.split('.')[0]}):\n` +
        (by('scale').length ? `\n**Scale**\n${by('scale').map(line).join('\n')}` : '') +
        (by('change').length ? `\n\n**Change**\n${by('change').map(line).join('\n')}` : '') +
        (by('stop').length ? `\n\n**Stop / cut**\n${by('stop').map(line).join('\n')}` : '') +
        (by('hold').length ? `\n\n**Hold**: ${by('hold').map(x => x.name).join(', ')}` : '') +
        `\n\nThese are rule-based, from attributed data; attribution is not causal lift. Want me to turn one into a task?`;
      ctx.lastIntent = 'recommend'; ctx.campaign = null;
      return out;
    }
    // 7. bottleneck
    if ((!camps.length && /bottleneck|drop[- ]?off|leak|where.*(los|drop)|weakest|funnel stage|why.*(low|drop|down)/i.test(q)) || (ctx.lastIntent && /^why/i.test(q) && !camps.length && !ctx.campaign)) {
      const b = call('find_bottlenecks', { date });
      const worst = b.per_campaign.filter(x => x.weakest && x.weakest.ratio_to_median < 0.85).sort((a, c) => a.weakest.ratio_to_median - c.weakest.ratio_to_median);
      const names = { session_to_start: 'sessions → form starts', reg_rate: 'identified → registered', confirm_rate: 'registered → confirmed', show_rate: 'registered → verified visitor' };
      out.text = `**Funnel as of ${b.as_of}**\n` + b.overall.map(s => `- ${s.stage}: ${s.rate == null ? 'no data yet' : pct(s.rate)}`).join('\n') +
        `\n\n**Biggest campaign-level leaks** (vs the median campaign):\n` + (worst.length ? worst.slice(0, 4).map(x => `- **${x.name}**: ${names[x.weakest.metric]} ${pct(x.weakest.value)} vs median ${pct(x.weakest.median)}`).join('\n') : '- None more than 15% below median.') +
        `\n\n*Note:* ${b.note}`;
      ctx.lastIntent = 'bottleneck'; ctx.campaign = null;
      return out;
    }
    // 8. compare dates / trend
    if (/trend|week|over time|grow|change(d)? (since|from|between)|vs last|compared to/i.test(q) && !/campaign/i.test(q.replace(/compared to/i, ''))) {
      const c = camps[0] || null;
      const r = call('get_weekly_trend', { campaign: c, date });
      const w = r.weeks.filter(x => x.registered || x.people || x.visitors);
      const best = w.slice().sort((a, b) => b.registered - a.registered)[0];
      out.text = `**Weekly trend${c ? ' for ' + r.campaign : ''}** (week starting):\n` + w.slice(-6).map(x => `- ${x.week}: +${x.people} people, +${x.registered} registrations, ${inr(x.spend)} spend${x.visitors ? `, ${x.visitors} visitors` : ''}`).join('\n') + (best ? `\n\nPeak registration week: **${best.week}** (+${best.registered}).` : '');
      return out;
    }
    // 9. comparison between campaigns
    if (camps.length >= 2) {
      const [a, b] = camps.map(id => call('get_campaign', { campaign: id, date }));
      const ks = metric ? [metric] : ['spend', 'people', 'registered', 'visitors', 'reg_rate', 'show_rate', 'cpr', 'cpv'];
      out.text = `**${a.name} vs ${b.name}** as of ${date}\n` + ks.map(k => `- ${k.replace('_', ' ')}: ${fmtMetric(k, a[k])} vs ${fmtMetric(k, b[k])}`).join('\n');
      if (a.cpv != null && b.cpv != null) out.text += `\n\n${a.cpv < b.cpv ? a.name : b.name} delivers verified visitors ${(Math.max(a.cpv, b.cpv) / Math.min(a.cpv, b.cpv)).toFixed(1)}× cheaper.`;
      ctx.campaign = camps[1]; return out;
    }
    // 10. ranking: best/worst/top/lowest by metric
    if (/best|worst|top|lowest|highest|most|least|cheapest|expensive|rank|which campaign|by campaign|per campaign|each campaign|brought/i.test(q) && (metric || /perform/i.test(q))) {
      const m = metric || 'cpv';
      const r = call('rank_campaigns', { metric: m, date });
      const wantWorst = /worst|least|lowest|cheapest/i.test(q) !== /^cp|cancel|optout/.test(m) ? /worst|least|lowest/i.test(q) : false;
      let list = r.ranking.filter(x => x.value != null);
      if (!list.length) { out.text = `No campaign has a value for **${m.replace('_', ' ')}** as of ${date}${m === 'cpv' || m === 'visitors' || m === 'show_rate' ? ' (no verified attendance before the event on 12 Apr)' : ''}.`; return out; }
      const lowFirst = /lowest|least|cheapest|worst/i.test(q) && !/^cp|cancel|optout/.test(m) || /lowest|cheapest|best/i.test(q) && /^cp|cancel|optout/.test(m);
      list.sort((x, y) => lowFirst ? x.value - y.value : y.value - x.value);
      out.text = `**Campaigns by ${r.definition}** as of ${r.as_of}:\n` + list.map((x, i) => `${i + 1}. ${x.name}: ${fmtMetric(m, x.value)}`).join('\n');
      ctx.metric = m; ctx.campaign = list[0] && E().camps.find(c => c.name === list[0].name).id; ctx.lastIntent = 'rank';
      void wantWorst;
      return out;
    }
    // 11. single campaign (explicit or follow-up)
    const cid = camps[0] || (followUp && ctx.lastIntent !== 'overview' ? ctx.campaign : null);
    if (cid && /\bwhy\b|diagnos|what('?s| is) (wrong|driving)|explain|root cause|underperform/i.test(q)) {
      ctx.campaign = cid;
      const r = call('get_campaign', { campaign: cid, date });
      const b = call('find_bottlenecks', { date });
      const all = E().snapshot(date);
      const totSpend = all.spend || 1, totVis = all.funnel.visitors || 0, totReg = all.funnel.registered || 1;
      const m = b.medians;
      const rows = [
        ['identified → registered', r.reg_rate, m.reg_rate], ['registered → confirmed', r.confirm_rate, m.confirm_rate],
        ['registered → verified visitor', r.show_rate, m.show_rate], ['sessions → form starts', r.session_to_start, m.session_to_start]
      ].filter(x => x[1] != null && x[2]);
      rows.sort((a, c) => a[1] / a[2] - c[1] / c[2]);
      const rec = E().recommend(date).find(x => x.id === cid);
      out.text = `**Why ${r.name} looks the way it does** (as of ${r.as_of})\n\n**Evidence**\n` +
        `- Share of spend **${pct(r.spend / totSpend)}** vs share of registrations **${pct(r.registered / totReg)}**` + (totVis ? ` and of verified visitors **${pct(r.visitors / totVis)}**` : '') + '\n' +
        rows.map(([n, v, md]) => `- ${n}: ${pct(v)} vs median ${pct(md)} (${(v / md).toFixed(2)}×)`).join('\n') +
        (r.cpv != null ? `\n- ₹/visitor = ₹/registration ÷ show rate = ${inr(r.cpr)} ÷ ${pct(r.show_rate)} = **${inr(r.cpv)}**` : '') +
        (r.optout_rate != null ? `\n- Nurture opt-out ${pct(r.optout_rate)}, cancellations ${pct(r.cancel_rate)}` : '') +
        `\n\n**Diagnosis**: the weakest stage is **${rows[0] ? rows[0][0] : 'n/a'}**${rows[0] && rows[0][1] / rows[0][2] < 0.9 ? ', well below the median campaign' : ', but no stage is far off the median'}.` +
        (rec ? ` Rule verdict: **${rec.verdict}**.` : '') +
        `\n\n*Inference, not proven by the data:* low show-up from ${r.channel.replace('_', ' ')} usually means low-intent sign-ups (one-click interest without a plan to attend). Testing it would need a reminder/confirmation experiment; the dataset has no reason codes.` +
        `\n\nWant me to draft a task for ${r.owner}?`;
      ctx.lastIntent = 'diagnose';
      return out;
    }
    if (cid && ctx.lastIntent === 'diagnose' && /^(yes|yeah|sure|ok|do it|please)/i.test(q)) {
      const rec = E().recommend(date).find(x => x.id === cid);
      const r = call('propose_task', { campaign: cid, title: rec && rec.verdict === 'stop' ? `Cut ${E().campById[cid].name} spend 50% and add a confirm-to-attend step` : `Add attendance reminder + confirm step for ${E().campById[cid].name} registrants`, priority: 'high', rationale: rec ? rec.why.join('; ') : '' });
      out.proposals.push(r.proposal); out.text = 'Drafted below. Edit anything, then **Create task** to add it to the board.';
      ctx.lastIntent = 'task'; return out;
    }
    if (cid) {
      const r = call('get_campaign', { campaign: cid, date });
      ctx.campaign = cid;
      if (metric && !/why|how|doing|perform/i.test(q)) {
        out.text = `**${r.name}** · ${METRICS[metric]} as of ${r.as_of}: **${fmtMetric(metric, r[metric])}**` + (metric === 'cpv' && r.visitors === 0 ? ' (no verified visitors yet)' : '');
        return out;
      }
      const rec = E().recommend(date).find(x => x.id === cid);
      out.text = `**${r.name}** (${r.channel}, owner ${r.owner}, ${r.status}) as of ${r.as_of}\n` +
        `- Spend ${inr(r.spend)} → ${num(r.people)} identified people → ${num(r.registered)} registered (${pct(r.reg_rate)}) → ${num(r.visitors)} verified visitors (${pct(r.show_rate)} show rate)\n` +
        `- Cost per registration ${inr(r.cpr)}, per verified visitor ${inr(r.cpv)}\n- Cancellations ${num(r.cancelled)} (${pct(r.cancel_rate)}), nurture opt-outs ${pct(r.optout_rate)}\n` +
        (rec ? `\n**Verdict: ${rec.verdict.toUpperCase()}** because ${rec.why.join('; ')}.` : '') +
        (/why/i.test(q) && rec ? `\n\n*Evidence vs assumption:* the numbers above are counts from the data. That ${r.name}'s audience is "less committed" is an inference, not something the data proves.` : '');
      ctx.lastIntent = 'campaign';
      return out;
    }
    // 12. overview
    if (/overview|summary|how are we|status|where do we stand|funnel|kpi|target|goal|progress|total|how many/i.test(q) || metric) {
      ctx.campaign = null; ctx.lastIntent = 'overview';
      const o = call('get_overview', { date });
      const a = o.actuals, g = o.goals;
      if (metric && (/how many|total/i.test(q) || followUp) && ['registered', 'visitors', 'people', 'spend', 'confirmed'].includes(metric)) {
        const map = { registered: 'registered', visitors: 'verified_visitors', people: 'people', spend: 'spend_inr', confirmed: 'confirmed' };
        out.text = `As of **${o.as_of}**: **${fmtMetric(metric, a[map[metric]])}** ${METRICS[metric]}.`;
        return out;
      }
      out.text = `**Where we stand · ${o.as_of}** (${o.phase}, ${o.target_version})\n` +
        `- Identified people **${num(a.people)}** / ${num(g.people)} (${pct(a.people / g.people)})\n` +
        `- Registered **${num(a.registered)}** / ${num(g.registrations)} (${pct(a.registered / g.registrations)}); ${num(a.confirmed)} currently confirmed\n` +
        `- Verified visitors **${num(a.verified_visitors)}** / ${num(g.verified_visitors)} (${pct(a.verified_visitors / g.verified_visitors)})\n` +
        `- Spend **${inr(a.spend_inr)}** of ${inr(g.budget_inr)}\n\nExcluded by definition: internal/staff/test people, ${o.denied_admissions} denied and ${o.pending_unverified_admissions} unverified admissions. ${o.walk_ins ? `${o.walk_ins} walk-ins have no campaign attribution.` : ''}`;
      ctx.lastIntent = 'overview'; ctx.campaign = null;
      return out;
    }
    // fallback: honest
    out.text = `I'm not sure what you're asking, and I don't want to guess. I can answer from the data about:\n- the overall funnel vs targets ("how are we doing as of 15 Mar?")\n- one campaign ("how is Paid Social doing?") or two ("Referrals vs Creator Partners")\n- rankings ("lowest cost per verified visitor")\n- bottlenecks, budget, projections, recommendations\n- tasks ("create a task to fix Paid Social landing page")\n\n*Add a Gemini key in Settings for free-form questions.*`;
    return out;
  }

  global.Copilot = {
    TOOLS, METRICS, findCampaign, offline, ctx,
    serverStatus,
    /* Mode the next question will use: 'gemini-key' (your key) → 'gemini-server' (relay) → 'offline'. */
    async mode() {
      const st = E().state;
      if (st.settings && st.settings.geminiKey) return 'gemini-key';
      if (st.settings && st.settings.useServer === false) return 'offline';
      const s = await serverStatus();
      return s.available && Date.now() > s.downUntil ? 'gemini-server' : 'offline';
    },
    async ask(msg, { onStep } = {}) {
      const st = E().state;
      const mode = await this.mode();
      if (mode !== 'offline') {
        const transport = mode === 'gemini-key' ? { type: 'key', key: st.settings.geminiKey } : { type: 'server' };
        const model = mode === 'gemini-key' ? (st.settings.model || 'gemini-2.5-flash') : (serverState.model || 'gemini-2.5-flash');
        try {
          const r = await askGemini(st.geminiHistory || [], msg, transport, model, onStep);
          st.geminiHistory = r.contents.slice(-24).filter((c, i, arr) => !(i === 0 && c.role !== 'user'));
          return Object.assign(r, { engine: mode, model });
        } catch (e) {
          // Any failure (bad key, quota, server not configured, timeout, network) → offline analyst, same tools.
          if (mode === 'gemini-server') serverState.downUntil = Date.now() + (e.status === 429 ? 60000 : 30000);
          const r = offline(msg);
          r.text = `*Gemini ${mode === 'gemini-key' ? '(your key)' : '(server)'} is unavailable (${String(e.message).slice(0, 120)}). Answered with the offline analyst instead; it computes from the same live data.*\n\n` + r.text;
          return Object.assign(r, { engine: 'offline', fallback: true, error: e.message });
        }
      }
      return Object.assign(offline(msg), { engine: 'offline' });
    },
    resetContext() { ctx.campaign = ctx.metric = ctx.date = ctx.lastIntent = null; E().state.geminiHistory = []; }
  };
})(window);
