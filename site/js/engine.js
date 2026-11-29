/* Mayanagri Growth Center: data engine.
 * Pure functions over the deduplicated source data (data/attendee.json) plus the team's own
 * edits (campaign overrides, new campaigns, logged daily activity, tasks), all persisted in localStorage.
 * Every metric is computed "as of" the end of a selected IST day: no later outcome leaks into an earlier snapshot.
 */
(function (global) {
  'use strict';

  const STORE_KEY = 'mayanagri.growth.v1';
  const STATUS = ['interested', 'confirmed', 'waitlisted', 'cancelled'];

  const Engine = {
    src: null,      // raw source data (never mutated)
    state: null,    // user edits
    listeners: [],

    async load(url = 'data/attendee.json') {
      const res = await fetch(url);
      if (!res.ok) throw new Error('Could not load the dataset (' + res.status + ')');
      this.src = await res.json();
      this.src.origin = 'Attendee Dataset.xlsx (shipped)';
      // a whole uploaded workbook replaces the shipped dataset
      try { const wb = localStorage.getItem(STORE_KEY + '.src.workbook'); if (wb) { this.src = JSON.parse(wb); } } catch (e) { /* ignore corrupt import */ }
      // team-imported tables replace the shipped ones (persisted per table)
      for (const k of ['daily', 'registrations', 'history', 'checkins', 'people', 'targets']) {
        try { const v = localStorage.getItem(STORE_KEY + '.src.' + k); if (v) this.src[k] = JSON.parse(v); } catch (e) { /* ignore corrupt import */ }
      }
      this.state = this._readState();
      this._index();
      return this;
    },

    /* ---------- persistence ---------- */
    _defaultState() {
      return {
        asOf: this.src.event.history_end,
        campaignEdits: {},      // id -> {owner, status, budget_cap, notes}
        newCampaigns: [],       // team-created campaigns
        activityLog: [],        // [{id,date,campaign,impressions,clicks,sessions,reg_starts,spend,note}]
        tasks: this._seedTasks(),
        chat: [],
        settings: { geminiKey: '', model: 'gemini-2.5-flash' },
        // pre-event projection assumptions: deliberately NOT the 2025 outcome, to avoid leaking the future into replays
        assumptions: { showRate: 0.7, walkinShare: 0.06, runRateDays: 14 },
        dailyEdits: {},         // 'YYYY-MM-DD|C0x' -> {impressions, clicks, sessions, reg_starts, spend}
        targetOverrides: {},
        audit: []
      };
    },
    _readState() {
      try {
        const raw = localStorage.getItem(STORE_KEY);
        if (raw) { const st = Object.assign(this._defaultState(), JSON.parse(raw)); st.assumptions = Object.assign(this._defaultState().assumptions, st.assumptions); return st; }
      } catch (e) { console.warn('State reset', e); }
      return this._defaultState();
    },
    save(reason) {
      if (reason) this.state.audit.unshift({ at: new Date().toISOString(), what: reason });
      this.state.audit = this.state.audit.slice(0, 60);
      localStorage.setItem(STORE_KEY, JSON.stringify(this.state));
      this._index();
      this.listeners.forEach(fn => fn(reason));
    },
    onChange(fn) { this.listeners.push(fn); },
    reset() {
      const imported = ['daily', 'registrations', 'history', 'checkins', 'people', 'targets', 'workbook'].filter(k => localStorage.getItem(STORE_KEY + '.src.' + k));
      imported.forEach(k => localStorage.removeItem(STORE_KEY + '.src.' + k));
      localStorage.removeItem(STORE_KEY);
      if (imported.length) { location.reload(); return; }
      this.state = this._defaultState(); this.save('Reset all edits to the original dataset');
    },

    _seedTasks() {
      return [
        { id: 't1', title: 'Fix Paid Social landing page drop-off (sessions → form starts)', campaign: 'C02', owner: 'Arjun Verma', due: '2025-03-20', status: 'in_progress', priority: 'high', source: 'seed' },
        { id: 't2', title: 'Brief 20 new campus ambassadors in Navi Mumbai and Thane colleges', campaign: 'C01', owner: 'Meera Iyer', due: '2025-03-10', status: 'done', priority: 'medium', source: 'seed' },
        { id: 't3', title: 'Send group-pass reminder to college partner coordinators', campaign: 'C04', owner: 'Meera Iyer', due: '2025-04-05', status: 'todo', priority: 'high', source: 'seed' },
        { id: 't4', title: 'Audit nurture email frequency after opt-out spike', campaign: 'C07', owner: 'Nisha Rao', due: '2025-03-28', status: 'todo', priority: 'medium', source: 'seed' },
        { id: 't5', title: 'Referral reward: double invite credit for the final 10 days', campaign: 'C05', owner: 'Dev Malhotra', due: '2025-04-02', status: 'todo', priority: 'low', source: 'seed' }
      ];
    },

    /* ---------- indexes ---------- */
    _index() {
      const s = this.src;
      this.camps = this.campaigns();
      this.campById = Object.fromEntries(this.camps.map(c => [c.id, c]));
      this.personType = new Map(s.people.map(p => [p[0], p[1]]));
      // registration history grouped per registration, sorted by effective time
      const hist = new Map();
      for (const [rid, at, status] of s.history) {
        if (!hist.has(rid)) hist.set(rid, []);
        hist.get(rid).push([at, status]);
      }
      hist.forEach(v => v.sort((a, b) => a[0] < b[0] ? -1 : 1));
      this.hist = hist;
    },

    campaigns() {
      // Planned budget per campaign is SIMULATED (the dataset has none): 2025 spend rounded up to the next ₹5,000.
      const spendById = {};
      for (const r of this.src.daily) spendById[r[1]] = (spendById[r[1]] || 0) + r[7];
      const base = this.src.campaigns.map(c => Object.assign({ status: 'active', budget_cap: spendById[c.id] ? Math.ceil(spendById[c.id] / 5000) * 5000 : null, plan_simulated: true, notes: '', origin: 'source' }, c));
      const all = base.concat((this.state.newCampaigns || []).map(c => Object.assign({ origin: 'team' }, c)));
      return all.map(c => { const e = this.state.campaignEdits[c.id] || {}; return Object.assign({}, c, e, 'budget_cap' in e ? { plan_simulated: false } : {}); });
    },

    /* ---------- helpers ---------- */
    eod(date) { return date + 'T23:59:59'; },
    targetsAt(date) {
      const cut = this.eod(date);
      let t = null;
      for (const v of this.src.targets) if (v.effective_at <= cut) t = v;
      t = t || this.src.targets[0];
      const o = (this.state.targetOverrides || {})[t.version];
      return o ? Object.assign({}, t, o, { overridden: true }) : t;
    },
    statusAt(rid, cut) {
      const h = this.hist.get(rid);
      if (!h) return null;
      let st = null;
      for (const [at, status] of h) { if (at <= cut) st = status; else break; }
      return st;
    },
    dailyRows() {
      // source rows + team-logged activity, same shape
      const extra = (this.state.activityLog || []).map(a => [a.date, a.campaign, +a.impressions || 0, +a.clicks || 0, 0, +a.sessions || 0, +a.reg_starts || 0, +a.spend || 0]);
      const ed = this.state.dailyEdits || {};
      const src = Object.keys(ed).length ? this.src.daily.map(r => { const e = ed[r[0] + '|' + r[1]]; return e ? [r[0], r[1], e.impressions ?? r[2], e.clicks ?? r[3], r[4], e.sessions ?? r[5], e.reg_starts ?? r[6], e.spend ?? r[7]] : r; }) : this.src.daily;
      return src.concat(extra);
    },

    /* ---------- the core snapshot ---------- */
    snapshot(date = this.state.asOf) {
      const cut = this.eod(date);
      const s = this.src;
      const ext = id => this.personType.get(id) === 'external';
      const per = {};
      const blank = () => ({ impressions: 0, clicks: 0, reach: 0, sessions: 0, reg_starts: 0, spend: 0, people: 0, engaged: 0, registered: 0, confirmed: 0, cancelled: 0, waitlisted: 0, interested: 0, visitors: 0, optouts: 0, emails_sent: 0, email_clicks: 0 });
      this.camps.forEach(c => per[c.id] = blank());
      const unattributed = blank();
      const bucket = id => (id && per[id]) ? per[id] : unattributed;

      // anonymous daily activity (spend & platform counts)
      for (const r of this.dailyRows()) {
        if (r[0] > date) continue;
        const b = bucket(r[1]);
        b.impressions += r[2]; b.clicks += r[3]; b.reach += r[4]; b.sessions += r[5]; b.reg_starts += r[6]; b.spend += r[7];
      }
      // identified external people by fixed first-source campaign
      let people = 0, walkins = 0;
      for (const [id, type, seen, touch, camp] of s.people) {
        if (type !== 'external' || !seen || seen > cut) continue;
        people++;
        if (touch === 'walk_in') walkins++;
        bucket(camp).people++;
      }
      // engagement (identified actions)
      const engagedSets = {};
      for (const [pid, camp, at, type] of s.interactions) {
        if (at > cut || !ext(pid)) continue;
        const b = bucket(camp);
        if (type === 'opted_out') b.optouts++;
        if (type === 'nurture_email_sent') b.emails_sent++;
        if (type === 'nurture_email_clicked') b.email_clicks++;
        if (type === 'page_visit' || type === 'brochure_download' || type === 'registration_start' || type === 'event_question_submitted') {
          (engagedSets[camp] = engagedSets[camp] || new Set()).add(pid);
        }
      }
      Object.entries(engagedSets).forEach(([c, set]) => bucket(c).engaged = set.size);
      // registrations: distinct external people, status as of cut
      const regPeople = new Set();
      const statusCount = { interested: 0, confirmed: 0, waitlisted: 0, cancelled: 0 };
      for (const [rid, pid, camp, at] of s.registrations) {
        if (at > cut || !ext(pid)) continue;
        regPeople.add(pid);
        const b = bucket(camp);
        b.registered++;
        const st = this.statusAt(rid, cut) || 'interested';
        b[st]++; statusCount[st]++;
      }
      // verified attendance: admitted + verified + external, distinct people
      const visitors = new Set();
      const visitorCamp = new Map();
      let denied = 0, pending = 0, manualOnly = 0;
      const scanSeen = new Set();
      for (const [pid, rid, camp, at, result, ver, src] of s.checkins) {
        if (at > cut) continue;
        if (!ext(pid)) continue;
        if (result === 'denied') denied++;
        if (result === 'pending') pending++;
        if (result === 'admitted' && ver === 'verified') {
          visitors.add(pid);
          if (!visitorCamp.has(pid)) visitorCamp.set(pid, camp || null);
          if (src === 'scanner') scanSeen.add(pid);
        }
      }
      visitors.forEach(pid => { if (!scanSeen.has(pid)) manualOnly++; });
      visitorCamp.forEach(c => bucket(c).visitors++);

      const t = this.targetsAt(date);
      const totals = blank();
      Object.values(per).concat([unattributed]).forEach(b => Object.keys(totals).forEach(k => totals[k] += b[k]));

      const rows = this.camps.map(c => this._derive(c, per[c.id]));
      // Before any verified admission exists, attendance ratios are undefined, not zero.
      if (visitors.size === 0) rows.forEach(r => { r.show_rate = null; r.cpv = null; });
      return {
        date, target: t,
        funnel: {
          impressions: totals.impressions, clicks: totals.clicks, sessions: totals.sessions, reg_starts: totals.reg_starts,
          people, registered: regPeople.size, confirmed: statusCount.confirmed, visitors: visitors.size
        },
        status: statusCount, walkins, denied, pending, manualOnlyVisitors: manualOnly,
        spend: totals.spend, budget: t.budget_inr,
        campaigns: rows,
        unattributed: Object.assign({ id: null, name: 'Unattributed (walk-ins / no campaign)' }, unattributed),
        phase: this.phase(date)
      };
    },

    _derive(c, m) {
      const r = Object.assign({ id: c.id, name: c.name, channel: c.channel, owner: c.owner, status: c.status, origin: c.origin, budget_cap: c.budget_cap }, m);
      const div = (a, b) => b > 0 ? a / b : null;
      r.ctr = div(m.clicks, m.impressions);
      r.session_to_start = div(m.reg_starts, m.sessions);
      r.reg_rate = div(m.registered, m.people);              // identified person -> registered
      r.confirm_rate = div(m.confirmed, m.registered);
      r.show_rate = div(m.visitors, m.registered);           // registered -> verified visitor
      r.cancel_rate = div(m.cancelled, m.registered);
      r.optout_rate = div(m.optouts, m.emails_sent);
      r.cpp = div(m.spend, m.people);                        // cost per identified person
      r.cpr = div(m.spend, m.registered);                    // cost per registration
      r.cpv = div(m.spend, m.visitors);                      // cost per verified visitor
      return r;
    },

    phase(date) {
      const ev = this.src.event;
      if (date < ev.starts_at.slice(0, 10)) return 'pre-event';
      if (date <= ev.ends_at.slice(0, 10)) return 'live';
      return 'post-event';
    },

    /* weekly time series for charts */
    series(date = this.state.asOf, campaign = null) {
      const cut = this.eod(date);
      const s = this.src;
      const start = new Date(s.event.history_start + 'T00:00:00Z');
      const end = new Date(date + 'T00:00:00Z');
      const weeks = [];
      for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 7)) weeks.push(d.toISOString().slice(0, 10));
      const wk = iso => { const i = Math.floor((new Date(iso.slice(0, 10) + 'T00:00:00Z') - start) / 6048e5); return Math.max(0, Math.min(weeks.length - 1, i)); };
      const out = weeks.map(w => ({ week: w, people: 0, registered: 0, visitors: 0, spend: 0, sessions: 0, clicks: 0, cancellations: 0, optouts: 0 }));
      if (!weeks.length) return out;
      const ext = id => this.personType.get(id) === 'external';
      for (const p of s.people) if (p[1] === 'external' && p[2] && p[2] <= cut && (!campaign || p[4] === campaign)) out[wk(p[2])].people++;
      for (const r of s.registrations) if (r[3] <= cut && ext(r[1]) && (!campaign || r[2] === campaign)) out[wk(r[3])].registered++;
      for (const r of this.dailyRows()) if (r[0] <= date && (!campaign || r[1] === campaign)) { out[wk(r[0])].spend += r[7]; out[wk(r[0])].sessions += r[5]; out[wk(r[0])].clicks += r[3]; }
      const regCamp = new Map(s.registrations.map(r => [r[0], r[2]]));
      for (const h of s.history) if (h[2] === 'cancelled' && h[1] <= cut && (!campaign || regCamp.get(h[0]) === campaign)) out[wk(h[1])].cancellations++;
      for (const i of s.interactions) if (i[3] === 'opted_out' && i[2] <= cut && ext(i[0]) && (!campaign || i[1] === campaign)) out[wk(i[2])].optouts++;
      const seen = new Set();
      for (const c of s.checkins) if (c[3] <= cut && ext(c[0]) && c[4] === 'admitted' && c[5] === 'verified' && !seen.has(c[0]) && (!campaign || c[2] === campaign)) { seen.add(c[0]); out[wk(c[3])].visitors++; }
      return out;
    },

    /* Projection to event day: run-rate of the last 14 days, extended to the event start, x show rate. */
    projection(date = this.state.asOf) {
      const snap = this.snapshot(date);
      const evStart = this.src.event.starts_at.slice(0, 10);
      if (date >= evStart) return { mode: 'actual', registered: snap.funnel.registered, visitors: snap.funnel.visitors, note: 'Event has started; figures are actuals, not projections.' };
      const A = this.state.assumptions || { showRate: 0.7, walkinShare: 0.06, runRateDays: 14 };
      const win = Math.max(1, +A.runRateDays || 14);
      const back = new Date(date + 'T00:00:00Z'); back.setUTCDate(back.getUTCDate() - win);
      const prev = this.snapshot(back.toISOString().slice(0, 10) < this.src.event.history_start ? this.src.event.history_start : back.toISOString().slice(0, 10));
      const perDay = (snap.funnel.registered - prev.funnel.registered) / win;
      const daysLeft = Math.round((new Date(evStart + 'T00:00:00Z') - new Date(date + 'T00:00:00Z')) / 864e5);
      const projRegs = Math.round(snap.funnel.registered + perDay * daysLeft);
      // The show rate is an ASSUMPTION, deliberately not the 2025 outcome: using the real result would leak the future into replays.
      const showRate = +A.showRate, walk = +A.walkinShare;
      const fromRegs = projRegs * showRate;
      return { mode: 'projection', perDay, daysLeft, registered: projRegs, visitors: Math.round(fromRegs * (1 + walk)), showRate, walkinShare: walk, window: win,
               note: `Assumes the last-${win}-day pace (${perDay.toFixed(1)} regs/day) holds for ${daysLeft} days, a ${Math.round(showRate * 100)}% registered→verified show rate and walk-ins at ${Math.round(walk * 100)}% of registered visitors (assumptions, editable in Data & rules).` };
    },

    /* ---------- mutations (all persisted) ---------- */
    updateCampaign(id, patch) {
      const isNew = this.state.newCampaigns.find(c => c.id === id);
      if (isNew) Object.assign(isNew, patch);
      else this.state.campaignEdits[id] = Object.assign({}, this.state.campaignEdits[id] || {}, patch);
      this.save(`Updated campaign ${id}: ${Object.keys(patch).join(', ')}`);
    },
    addCampaign(c) {
      const id = 'N' + String(this.state.newCampaigns.length + 1).padStart(2, '0');
      this.state.newCampaigns.push(Object.assign({ id, status: 'planned', start: this.state.asOf + 'T09:00:00', end: this.src.event.ends_at }, c));
      this.save(`Created campaign ${id} (${c.name})`);
      return id;
    },
    logActivity(a) {
      a.id = 'L' + Date.now();
      this.state.activityLog.push(a);
      this.save(`Logged activity for ${a.campaign} on ${a.date} (spend ₹${a.spend})`);
    },
    addTask(t) {
      const task = Object.assign({ id: 't' + Date.now(), status: 'todo', priority: 'medium', source: 'manual' }, t);
      this.state.tasks.unshift(task);
      this.save(`Task created: ${task.title}`);
      return task;
    },
    updateTask(id, patch) {
      const t = this.state.tasks.find(x => x.id === id);
      if (!t) return null;
      Object.assign(t, patch);
      this.save(`Task updated: ${t.title} (${Object.keys(patch).join(', ')})`);
      return t;
    },
    deleteTask(id) {
      const t = this.state.tasks.find(x => x.id === id);
      this.state.tasks = this.state.tasks.filter(x => x.id !== id);
      this.save(`Task deleted: ${t ? t.title : id}`);
    },
    setAsOf(date) { this.state.asOf = date; this.save(); },

    /* ---------- record edits (overlay; the source is never mutated) ---------- */
    editDaily(date, campaign, patch) {
      const k = date + '|' + campaign, ed = this.state.dailyEdits = this.state.dailyEdits || {};
      ed[k] = Object.assign({}, ed[k] || {}, patch);
      this.save(`Edited daily record ${campaign} ${date}: ${Object.entries(patch).map(([a, b]) => a + '=' + b).join(', ')}`);
    },
    clearDailyEdit(date, campaign) { delete (this.state.dailyEdits || {})[date + '|' + campaign]; this.save(`Restored daily record ${campaign} ${date}`); },

    /* ---------- data quality report ---------- */
    dataQuality(date = this.state.asOf) {
      const cut = this.eod(date), s = this.src;
      const types = {}; s.people.forEach(p => { types[p[1]] = (types[p[1]] || 0) + 1; });
      const ck = {}; let manual = 0, nonExtAdmits = 0; const admittedAll = new Set(), admitCount = new Map();
      for (const [pid, rid, camp, at, result, ver, src] of s.checkins) {
        if (at > cut) continue;
        const key = result + '/' + ver; ck[key] = (ck[key] || 0) + 1;
        if (src === 'manual') manual++;
        if (result === 'admitted' && ver === 'verified') {
          admittedAll.add(pid); admitCount.set(pid, (admitCount.get(pid) || 0) + 1);
          if (this.personType.get(pid) !== 'external') nonExtAdmits++;
        }
      }
      const credits = this.dailyRows().filter(r => r[7] < 0 && r[0] <= date).map(r => ({ campaign: r[1], date: r[0], amount: r[7] }));
      const orphanRegs = s.registrations.filter(r => !this.personType.has(r[1])).length;
      const noHistory = s.registrations.filter(r => !this.hist.has(r[0])).length;
      return { as_of: date, origin: s.origin || 'shipped dataset', person_types: types, checkins: ck, admitted_people_all_types: admittedAll.size,
        admitted_more_than_once: [...admitCount.values()].filter(v => v > 1).length, non_external_admissions_excluded: nonExtAdmits, manual_checkins: manual,
        vendor_credits: credits, duplicates_removed: s.import_duplicates_removed || {}, orphan_registrations: orphanRegs, registrations_without_history: noHistory,
        edited_daily_records: Object.keys(this.state.dailyEdits || {}).length,
        table_sizes: { campaigns: s.campaigns.length, daily: s.daily.length, people: s.people.length, interactions: s.interactions.length, registrations: s.registrations.length, history: s.history.length, checkins: s.checkins.length } };
    },

    /* ---------- whole-workbook import (.xlsx, same rules as tools/export_data.py) ---------- */
    async importWorkbook(buffer, filename = 'workbook.xlsx') {
      const sheets = await readXlsx(buffer);
      const need = ['Event', 'Targets', 'Campaigns', 'Daily Marketing', 'People', 'Interest and Engagement', 'Registrations', 'Registration History', 'Check-ins'];
      const miss = need.filter(n => !sheets[n]);
      if (miss.length) throw new Error('Missing sheets: ' + miss.join(', ') + '. Is this the attendee workbook?');
      const rows = n => { const [h, ...b] = sheets[n]; return b.filter(r => r.some(v => v !== '' && v != null)).map(r => Object.fromEntries(h.map((k, i) => [String(k).trim(), r[i] === undefined ? '' : r[i]]))); };
      const dupes = {};
      const dedup = (arr, key, name) => { const m = new Map(); arr.forEach(r => { if (!m.has(r[key])) m.set(r[key], r); }); dupes[name] = arr.length - m.size; return [...m.values()]; };
      const ev = rows('Event')[0];
      const src = {
        origin: filename + ' (uploaded ' + new Date().toLocaleString('en-IN') + ')',
        event: { name: ev.event_name, history_start: ts(ev.history_start).slice(0, 10), history_end: ts(ev.history_end).slice(0, 10), starts_at: ts(ev.event_starts_at), ends_at: ts(ev.event_ends_at), currency: ev.currency || 'INR' },
        targets: rows('Targets').map(t => ({ effective_at: ts(t.effective_at), people_goal: +t.identified_external_people_goal, registration_goal: +t.registration_goal, visitor_goal: +t.unique_external_visitors_goal, budget_inr: +t.marketing_budget_inr, version: t.target_version })),
        campaigns: rows('Campaigns').map(c => ({ id: c.campaign_id, name: c.campaign_name, channel: c.channel, audience: c.target_audience, objective: c.objective, owner: c.owner_name, owner_id: c.owner_id, start: ts(c.planned_start_at), end: ts(c.planned_end_at) })),
        daily: dedup(rows('Daily Marketing'), 'activity_id', 'daily').map(r => [ts(r.activity_date).slice(0, 10), r.campaign_id, +r.impressions || 0, +r.clicks || 0, +r.reported_reach || 0, +r.landing_page_sessions || 0, +r.registration_starts || 0, +r.marketing_spend_inr || 0]),
        people: dedup(rows('People'), 'person_id', 'people').map(r => [r.person_id, r.person_type, ts(r.first_seen_at), r.first_touch_source, r.first_campaign_id || null]),
        interactions: dedup(rows('Interest and Engagement'), 'interaction_id', 'interactions').map(r => [r.person_id, r.campaign_id, ts(r.occurred_at), r.event_type]),
        registrations: dedup(rows('Registrations'), 'registration_id', 'registrations').map(r => [r.registration_id, r.person_id, r.campaign_id, ts(r.registered_at)]),
        history: dedup(rows('Registration History'), 'history_id', 'history').map(r => [r.registration_id, ts(r.effective_at), r.status, r.history_id]),
        checkins: dedup(rows('Check-ins'), 'event_id', 'checkins').map(r => [r.person_id, r.registration_id || null, r.campaign_id || null, ts(r.occurred_at), r.result, r.verification, r.source || 'scanner'])
      };
      src.import_duplicates_removed = dupes;
      this.src = src;
      let persisted = true;
      try { localStorage.setItem(STORE_KEY + '.src.workbook', JSON.stringify(src)); } catch (e) { persisted = false; }
      ['daily', 'registrations', 'history', 'checkins', 'people', 'targets'].forEach(k => localStorage.removeItem(STORE_KEY + '.src.' + k));
      this.state.imports = { workbook: { rows: src.people.length, duplicates_removed: Object.values(dupes).reduce((a, x) => a + x, 0), at: new Date().toISOString(), file: filename } };
      if (this.state.asOf > src.event.history_end || this.state.asOf < src.event.history_start) this.state.asOf = src.event.history_end;
      this.save(`Loaded workbook ${filename}: ${src.people.length} people, ${src.registrations.length} registrations, ${src.checkins.length} check-ins (${Object.values(dupes).reduce((a, x) => a + x, 0)} duplicates removed)`);
      return { persisted, dupes, counts: { people: src.people.length, registrations: src.registrations.length, checkins: src.checkins.length, daily: src.daily.length } };
    },

    /* ---------- full KPI library (everything the source data supports) ---------- */
    kpis(date = this.state.asOf) {
      const cut = this.eod(date), s = this.src;
      const ext = id => this.personType.get(id) === 'external';
      const ids = this.camps.map(c => c.id);
      const blank = () => ({ page_visit: 0, brochure_download: 0, registration_start: 0, event_question_submitted: 0, nurture_email_sent: 0, nurture_email_opened: 0, nurture_email_clicked: 0, opted_out: 0, starters: new Set(), engaged: new Set() });
      const eng = Object.fromEntries(ids.map(id => [id, blank()]));
      for (const [pid, camp, at, type] of s.interactions) {
        if (at > cut || !ext(pid) || !eng[camp]) continue;
        const e = eng[camp];
        if (e[type] != null) e[type]++;
        e.engaged.add(pid);
        if (type === 'registration_start') e.starters.add(pid);
      }
      // registrations, time-to-register, reconfirmations
      const firstSeen = new Map(s.people.map(p => [p[0], p[2]]));
      const regBy = new Map(), lags = [], lagByCamp = {};
      for (const [rid, pid, camp, at] of s.registrations) {
        if (at > cut || !ext(pid)) continue;
        regBy.set(pid, camp);
        const fs = firstSeen.get(pid);
        if (fs) { const d = (new Date(at) - new Date(fs)) / 864e5; if (d >= 0) { lags.push(d); (lagByCamp[camp] = lagByCamp[camp] || []).push(d); } }
      }
      let reconfirmed = 0, waitlistToConfirmed = 0, cancelledEver = 0;
      this.hist.forEach((h, rid) => {
        const v = h.filter(x => x[0] <= cut).map(x => x[1]);
        if (!v.length) return;
        if (v.includes('cancelled')) cancelledEver++;
        const ci = v.indexOf('cancelled'); if (ci >= 0 && v.slice(ci + 1).includes('confirmed')) reconfirmed++;
        const wi = v.indexOf('waitlisted'); if (wi >= 0 && v.slice(wi + 1).includes('confirmed')) waitlistToConfirmed++;
      });
      const median = a => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
      const campaigns = ids.map(id => {
        const e = eng[id];
        const regStarters = [...e.starters].filter(pid => regBy.has(pid)).length;
        return { id, name: this.campById[id].name,
          page_visits: e.page_visit, brochures: e.brochure_download, questions: e.event_question_submitted, engaged_people: e.engaged.size,
          form_starters: e.starters.size, form_completion: e.starters.size ? regStarters / e.starters.size : null,
          emails_sent: e.nurture_email_sent, email_open_rate: e.nurture_email_sent ? e.nurture_email_opened / e.nurture_email_sent : null,
          email_click_rate: e.nurture_email_sent ? e.nurture_email_clicked / e.nurture_email_sent : null,
          optout_rate: e.nurture_email_sent ? e.opted_out / e.nurture_email_sent : null,
          median_days_to_register: median(lagByCamp[id] || []) };
      });
      // event-day operations
      const days = {}, hours = {}, srcCount = { scanner: new Set(), manual: new Set() };
      let denied = 0, pending = 0, admits = 0;
      const perPersonDays = new Map();
      for (const [pid, rid, camp, at, result, ver, src] of s.checkins) {
        if (at > cut || !ext(pid)) continue;
        if (result === 'denied') { denied++; continue; }
        if (result !== 'admitted' || ver !== 'verified') { pending++; continue; }
        admits++;
        const d = at.slice(0, 10), h = +at.slice(11, 13);
        (days[d] = days[d] || new Set()).add(pid);
        hours[d] = hours[d] || Array(24).fill(0); hours[d][h]++;
        srcCount[src] && srcCount[src].add(pid);
        (perPersonDays.get(pid) || perPersonDays.set(pid, new Set()).get(pid)).add(d);
      }
      const both = [...perPersonDays.values()].filter(x => x.size > 1).length;
      const manualOnly = [...srcCount.manual].filter(p => !srcCount.scanner.has(p)).length;
      // budget pacing
      const t = this.targetsAt(date);
      const snap = this.snapshot(date);
      const back = new Date(date + 'T00:00:00Z'); back.setUTCDate(back.getUTCDate() - 14);
      const prevSpend = this.snapshot(back.toISOString().slice(0, 10)).spend;
      const burn = (snap.spend - prevSpend) / 14;
      const evEnd = s.event.ends_at.slice(0, 10);
      const daysLeft = Math.max(0, Math.round((new Date(evEnd + 'T00:00:00Z') - new Date(date + 'T00:00:00Z')) / 864e5));
      const totalDays = Math.round((new Date(evEnd + 'T00:00:00Z') - new Date(s.event.history_start + 'T00:00:00Z')) / 864e5);
      const elapsed = Math.min(1, (totalDays - daysLeft) / totalDays);
      return {
        date, campaigns,
        registration: { median_days_to_register: median(lags), reconfirmed_after_cancel: reconfirmed, waitlist_to_confirmed: waitlistToConfirmed, ever_cancelled: cancelledEver, status: snap.status },
        ops: { admissions: admits, by_day: Object.fromEntries(Object.entries(days).map(([d, set]) => [d, set.size])), hours, both_days: both, scanner_people: srcCount.scanner.size, manual_only_people: manualOnly, denied, pending_unverified: pending, walk_ins: snap.walkins },
        pacing: { budget: t.budget_inr, spend: snap.spend, burn_per_day_14d: burn, days_left: daysLeft, projected_spend: snap.spend + burn * daysLeft, time_elapsed: elapsed, budget_used: t.budget_inr ? snap.spend / t.budget_inr : null }
      };
    },

    /* what drove the change between two dates, by campaign */
    changeDrivers(date = this.state.asOf, days = 7) {
      const b = new Date(date + 'T00:00:00Z'); b.setUTCDate(b.getUTCDate() - days);
      const from = b.toISOString().slice(0, 10) < this.src.event.history_start ? this.src.event.history_start : b.toISOString().slice(0, 10);
      const A = this.snapshot(from), B = this.snapshot(date);
      const pa = Object.fromEntries(A.campaigns.map(r => [r.id, r]));
      const rows = B.campaigns.map(r => {
        const p = pa[r.id] || {};
        return { id: r.id, name: r.name, d_people: r.people - (p.people || 0), d_registered: r.registered - (p.registered || 0), d_visitors: r.visitors - (p.visitors || 0), d_spend: r.spend - (p.spend || 0), d_cancelled: r.cancelled - (p.cancelled || 0) };
      });
      const tot = k => rows.reduce((a, r) => a + r[k], 0);
      const prevB = new Date(from + 'T00:00:00Z'); prevB.setUTCDate(prevB.getUTCDate() - days);
      const P = this.snapshot(prevB.toISOString().slice(0, 10) < this.src.event.history_start ? this.src.event.history_start : prevB.toISOString().slice(0, 10));
      return { from, to: date, rows: rows.sort((x, y) => Math.abs(y.d_registered) - Math.abs(x.d_registered)),
        totals: { d_people: tot('d_people'), d_registered: tot('d_registered'), d_visitors: B.funnel.visitors - A.funnel.visitors, d_spend: B.spend - A.spend },
        previous_period_registered: A.funnel.registered - P.funnel.registered };
    },

    /* decision support: move part of the spend of "stop" campaigns into "scale" campaigns */
    reallocation(date = this.state.asOf, share = 0.5, elasticity = 0.3) {
      const recs = this.recommend(date), snap = this.snapshot(date);
      const by = Object.fromEntries(snap.campaigns.map(r => [r.id, r]));
      const from = recs.filter(r => r.verdict === 'stop' && by[r.id].spend > 0);
      const to = recs.filter(r => r.verdict === 'scale' && by[r.id].spend > 0 && r.unitValue);
      if (!from.length || !to.length) return null;
      const pool = from.reduce((a, r) => a + by[r.id].spend * share, 0);
      const w = to.map(r => 1 / r.unitValue), W = w.reduce((a, x) => a + x, 0);
      const out = by => (id, delta) => { const c = by[id]; const base = c.visitors || c.registered; const s1 = Math.max(0, c.spend + delta); return base * Math.pow(s1 / c.spend, 1 - elasticity) - base; };
      const f = out(by);
      const moves = from.map(r => ({ id: r.id, name: r.name, delta: -by[r.id].spend * share, effect: f(r.id, -by[r.id].spend * share) }))
        .concat(to.map((r, i) => ({ id: r.id, name: r.name, delta: pool * w[i] / W, effect: f(r.id, pool * w[i] / W) })));
      const metric = snap.funnel.visitors ? 'verified visitors' : 'registrations';
      return { pool, metric, moves, net: moves.reduce((a, m) => a + m.effect, 0), elasticity, share };
    },

    /* replace a source table from a CSV that uses the dataset's field names (dedup by stable ID) */
    importCSV(table, text) {
      const rows = parseCSV(text);
      if (rows.length < 2) throw new Error('The CSV has no data rows.');
      const h = rows[0].map(x => x.trim()), idx = n => h.indexOf(n);
      const need = (...ns) => { const miss = ns.filter(n => idx(n) < 0); if (miss.length) throw new Error('Missing columns: ' + miss.join(', ')); };
      const t = v => { v = (v || '').trim(); if (!v) return null; return v.replace(' ', 'T').replace(/([+-]\d{2}:?\d{2}|Z)$/, '').slice(0, 19); };
      const n = v => +(v || 0) || 0;
      const uniq = (arr, key) => { const m = new Map(); arr.forEach(r => { if (!m.has(key(r))) m.set(key(r), r); }); return [...m.values()]; };
      const body = rows.slice(1).filter(r => r.some(c => c && c.trim()));
      const g = (r, k) => r[idx(k)];
      let mapped;
      if (table === 'daily') { need('activity_date', 'campaign_id', 'marketing_spend_inr', 'activity_id');
        mapped = uniq(body, r => g(r, 'activity_id')).map(r => [t(g(r, 'activity_date')).slice(0, 10), g(r, 'campaign_id'), n(g(r, 'impressions')), n(g(r, 'clicks')), n(g(r, 'reported_reach')), n(g(r, 'landing_page_sessions')), n(g(r, 'registration_starts')), n(g(r, 'marketing_spend_inr'))]); }
      else if (table === 'registrations') { need('registration_id', 'person_id', 'campaign_id', 'registered_at');
        mapped = uniq(body, r => g(r, 'registration_id')).map(r => [g(r, 'registration_id'), g(r, 'person_id'), g(r, 'campaign_id'), t(g(r, 'registered_at'))]); }
      else if (table === 'history') { need('registration_id', 'effective_at', 'status', 'history_id');
        mapped = uniq(body, r => g(r, 'history_id')).map(r => [g(r, 'registration_id'), t(g(r, 'effective_at')), g(r, 'status'), g(r, 'history_id')]); }
      else if (table === 'checkins') { need('person_id', 'occurred_at', 'result', 'verification', 'event_id');
        mapped = uniq(body, r => g(r, 'event_id')).map(r => [g(r, 'person_id'), g(r, 'registration_id') || null, g(r, 'campaign_id') || null, t(g(r, 'occurred_at')), g(r, 'result'), g(r, 'verification'), idx('source') >= 0 ? g(r, 'source') : 'scanner']); }
      else if (table === 'people') { need('person_id', 'person_type', 'first_seen_at');
        mapped = uniq(body, r => g(r, 'person_id')).map(r => [g(r, 'person_id'), g(r, 'person_type'), t(g(r, 'first_seen_at')), idx('first_touch_source') >= 0 ? g(r, 'first_touch_source') : 'campaign', (idx('first_campaign_id') >= 0 && g(r, 'first_campaign_id')) || null]); }
      else if (table === 'targets') { need('effective_at', 'registration_goal', 'unique_external_visitors_goal', 'marketing_budget_inr', 'target_version');
        mapped = body.map(r => ({ effective_at: t(g(r, 'effective_at')), people_goal: n(g(r, 'identified_external_people_goal')), registration_goal: n(g(r, 'registration_goal')), visitor_goal: n(g(r, 'unique_external_visitors_goal')), budget_inr: n(g(r, 'marketing_budget_inr')), version: g(r, 'target_version') })); }
      else throw new Error('Unknown table ' + table);
      const key = { daily: 'daily', registrations: 'registrations', history: 'history', checkins: 'checkins', people: 'people', targets: 'targets' }[table];
      const removed = body.length - mapped.length;
      this.src[key] = mapped;
      try { localStorage.setItem(STORE_KEY + '.src.' + key, JSON.stringify(mapped)); this.src.import_note = null; }
      catch (e) { this.src.import_note = 'Imported for this session only (too large to persist in browser storage).'; }
      this.state.imports = Object.assign({}, this.state.imports, { [key]: { rows: mapped.length, duplicates_removed: removed, at: new Date().toISOString() } });
      this.save(`Imported ${key} from CSV: ${mapped.length} rows (${removed} duplicate IDs removed)`);
      return { rows: mapped.length, removed };
    },
    restoreSource(key) { localStorage.removeItem(STORE_KEY + '.src.' + key); const im = Object.assign({}, this.state.imports); delete im[key]; this.state.imports = im; location.reload(); },

    /* ---------- recommendations: rule-based scale / change / stop ---------- */
    recommend(date = this.state.asOf) {
      const snap = this.snapshot(date);
      const rows = snap.campaigns.filter(r => r.spend > 0 || r.registered > 0);
      const med = arr => { const a = arr.filter(x => x != null).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
      // Unit-cost metric: cost per verified visitor once attendance exists, otherwise cost per registration.
      const useCpv = snap.funnel.visitors > 0;
      const unit = r => useCpv ? r.cpv : r.cpr;
      const unitName = useCpv ? 'cost per verified visitor' : 'cost per registration';
      const mUnit = med(rows.map(unit)), mReg = med(rows.map(r => r.reg_rate));
      return rows.map(r => {
        const why = [];
        let verdict = 'hold';
        const u = unit(r);
        const ratio = (u != null && mUnit) ? u / mUnit : null;
        const leaky = r.reg_rate != null && mReg != null && r.reg_rate < mReg * 0.85;
        const optHigh = r.optout_rate != null && r.optout_rate > 0.15;
        if (ratio != null && ratio <= 0.85 && !leaky) { verdict = 'scale'; why.push(`${unitName} ₹${Math.round(u)} vs median ₹${Math.round(mUnit)} (${ratio.toFixed(2)}×)`); }
        else if (ratio != null && ratio >= 2.5) { verdict = 'stop'; why.push(`${unitName} ₹${Math.round(u)} is ${ratio.toFixed(1)}× the median ₹${Math.round(mUnit)}`); }
        else if (leaky || optHigh || (ratio != null && ratio >= 1.4)) { verdict = 'change'; if (ratio != null && ratio >= 1.4) why.push(`${unitName} ₹${Math.round(u)} is ${ratio.toFixed(1)}× the median`); }
        else why.push(`${unitName} ₹${u == null ? 'n/a' : Math.round(u)} is near the median ₹${Math.round(mUnit || 0)}`);
        if (leaky) why.push(`only ${pct(r.reg_rate)} of identified people register (median ${pct(mReg)})`);
        if (useCpv && r.show_rate != null) why.push(`show rate (registered → verified) ${pct(r.show_rate)}`);
        if (optHigh) why.push(`nurture-email opt-out rate ${pct(r.optout_rate)} (warning above 15%)`);
        // too little data to judge: test before deciding
        if (r.registered < 30) { verdict = 'test'; why.unshift(`only ${r.registered} registrations, too few to judge; keep testing`); }
        // efficiency score 0–100: 50 pts unit cost vs median, 30 pts show-up (confirm rate pre-event), 20 pts registration rate
        const clamp = x => Math.max(0, Math.min(1, x));
        const quality = useCpv ? r.show_rate : r.confirm_rate;
        const score = Math.round(50 * clamp(ratio == null ? 0.5 : (2.5 - ratio) / 2) + 30 * clamp(quality == null ? 0.5 : (quality - (useCpv ? 0.4 : 0.6)) / (useCpv ? 0.5 : 0.35)) + 20 * clamp(r.reg_rate == null ? 0.5 : (r.reg_rate - 0.5) / 0.45));
        const c = this.campById[r.id] || {}, plan = c.budget_cap || r.spend;
        const ACT = {
          scale: { text: 'Scale in +25% budget steps; stop scaling when its unit cost climbs to the median.', apply: { status: 'scaling', budget_cap: Math.round(plan * 1.25 / 500) * 500 } },
          change: { text: 'Fix before funding: narrow targeting to retargeting, add a confirm-to-attend step and WhatsApp reminders, cut email frequency.', apply: { status: 'testing', budget_cap: Math.round(plan * 0.9 / 500) * 500 } },
          stop: { text: 'Stop prospecting spend; keep only pay-per-result terms and move the freed budget to scale campaigns.', apply: { status: 'paused', budget_cap: Math.round(r.spend / 500) * 500 } },
          hold: { text: 'Hold the budget; watch unit cost and show-up weekly.', apply: null },
          test: { text: 'Run a 2-week test with a capped budget before deciding.', apply: { status: 'testing' } }
        };
        return { id: r.id, name: r.name, verdict, why, unit: unitName, unitValue: u, ratio, score, quality, cpr: r.cpr, cpv: r.cpv, show_rate: r.show_rate, reg_rate: r.reg_rate, spend: r.spend, plan, action: ACT[verdict].text, apply: ACT[verdict].apply };
      });
    }
  };

  function pct(x) { return x == null ? 'n/a' : (x * 100).toFixed(1) + '%'; }
  // RFC-4180-ish CSV parser (quoted fields, escaped quotes, CRLF)
  function parseCSV(text) {
    const rows = []; let row = [], f = '', q = false;
    text = String(text).replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows;
  }
  Engine.parseCSV = parseCSV;

  /* timestamps: Excel serials (days since 1899-12-30) or text → 'YYYY-MM-DDTHH:MM:SS' IST wall-clock */
  function ts(v) {
    if (v === '' || v == null) return null;
    if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v))) return new Date(Math.round((+v - 25569) * 86400) * 1000).toISOString().slice(0, 19);
    const s = String(v).trim().replace(' ', 'T').replace(/([+-]\d{2}:?\d{2}|Z)$/, '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s + 'T00:00:00';
    if (/T\d{2}:\d{2}$/.test(s)) return s + ':00';
    return s.slice(0, 19);
  }
  Engine.ts = ts;

  /* Minimal .xlsx reader: ZIP central directory + DecompressionStream('deflate-raw') + sheet XML. No libraries. */
  async function readXlsx(buffer) {
    const u8 = new Uint8Array(buffer), dv = new DataView(buffer);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Not a valid .xlsx file (no ZIP directory found).');
    const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let k = 0; k < n; k++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), loc = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
      files[name] = { method, csize, loc };
      p += 46 + nlen + xlen + clen;
    }
    const read = async name => {
      const f = files[name]; if (!f) return null;
      const start = f.loc + 30 + dv.getUint16(f.loc + 26, true) + dv.getUint16(f.loc + 28, true);
      const data = u8.subarray(start, start + f.csize);
      if (f.method === 0) return new TextDecoder().decode(data);
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return await new Response(stream).text();
    };
    const xml = t => new DOMParser().parseFromString(t, 'application/xml');
    const sstXml = await read('xl/sharedStrings.xml');
    const sst = sstXml ? [...xml(sstXml).getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent).join('')) : [];
    const wb = xml(await read('xl/workbook.xml')), rels = xml(await read('xl/_rels/workbook.xml.rels'));
    const relMap = Object.fromEntries([...rels.getElementsByTagName('Relationship')].map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
    const col = ref => { let c = 0; for (const ch of ref.replace(/\d+/g, '')) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };
    const out = {};
    for (const sh of wb.getElementsByTagName('sheet')) {
      const rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      let target = relMap[rid] || ''; target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
      const txt = await read(target); if (!txt) continue;
      const rows = [];
      for (const r of xml(txt).getElementsByTagName('row')) {
        const row = [];
        for (const c of r.getElementsByTagName('c')) {
          const t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0], is = c.getElementsByTagName('is')[0];
          let val = '';
          if (t === 's') val = sst[+v.textContent];
          else if (t === 'inlineStr') val = is ? is.textContent : '';
          else if (t === 'b') val = v && v.textContent === '1';
          else if (v) val = t === 'str' ? v.textContent : (isNaN(+v.textContent) ? v.textContent : +v.textContent);
          row[col(c.getAttribute('r'))] = val;
        }
        rows.push(Array.from(row, x => x === undefined ? '' : x));
      }
      out[sh.getAttribute('name')] = rows;
    }
    return out;
  }
  Engine.readXlsx = readXlsx;
  Engine.pct = pct;
  Engine.STATUS = STATUS;
  global.Engine = Engine;
})(window);
