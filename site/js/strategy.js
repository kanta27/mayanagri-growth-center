/* Mayanagri 2026 growth plan: target model, five ranked bets, and live experiment guardrails.
 * Every rate marked `data` is read live from the 2025 dataset via Engine (so changed data changes the plan);
 * every other driver is an explicit, editable assumption persisted in Engine.state.plan.
 */
(function (global) {
  'use strict';
  const E = () => global.Engine;

  const DEFAULT_PLAN = {
    budget: 400000,            // assumption: 2026 marketing budget (₹4L, +33% on the 2025 revised budget)
    elasticity: 0.3,           // assumption: diminishing returns; 2× spend → 2^0.7 = 1.62× visitors
    nightlyCapacity: 4500,     // assumption: people the venue can admit per night
    nights: 4,                 // Mayanagri runs four nights
    continuing: { C01: 42000, C06: 14000, C07: 16000, C02: 40000, C03: 15000 }, // 2026 spend on carried-over channels
    bets: {
      B1: { colleges: 60, crews: 2, crewSize: 12, costPerMember: 40 },
      B2: { referrers: 1500, convertedInvites: 0.6, rewardPerReg: 50 },
      B3: { colleges: 40, comps: 2, teamSize: 10, supporters: 15, competitorShow: 0.95, supporterShow: 0.7, cost: 80000 },
      B4: { stations: 12, days: 25, regsPerDay: 3, show: 0.65, costPerStation: 5800 },
      B5: { targetShow: 0.8, costPerReg: 3 }
    },
    readings: {}               // manual leading-indicator readings entered by the team
  };

  const BET_META = {
    B1: { name: 'College Crew Passes', scales: 'C04', confidence: 0.8, weeks: 'D-60 → D-7',
      concept: 'One QR for a college crew of 10+, a fast lane at Gate 2 and a reserved patch at Sham-e-Mumbai, sold through fest committees and clubs.',
      why: 'College Partnerships had the best 2025 show rate and ₹81 per verified visitor: groups commit and travel together.',
      test: 'Pilot with 10 colleges for 2 weeks. Measure crew fill rate and confirmations, and compare against the ambassador-only colleges.',
      kpis: 'Colleges signed, crew fill %, confirmed %, show rate' },
    B2: { name: 'Dost Referral Ladder', scales: 'C05', confidence: 0.7, weeks: 'D-45 → D-3',
      concept: 'Every pass holder gets a personal link: 3 friends unlock the front patch, 10 unlock backstage at the cypher finals.',
      why: 'Student Referrals was the cheapest channel at ₹69 per verified visitor, with a 79% show rate. Friends who come together show up.',
      test: 'A/B test reward tiers (patch vs ₹50 food coupon) on alternating registrants for 10 days.',
      kpis: 'Invites per registrant, invite → registration %, ₹/registration' },
    B3: { name: 'Competition Magnets', scales: null, confidence: 0.6, weeks: 'D-75 → D-20',
      concept: 'Inter-college Gully Cypher and Nukkad Natak leagues. Each competing team brings its own supporters, including outstation colleges.',
      why: 'Competitors must show up, and each team pulls a committed crowd; this is the engine behind Asia\'s largest college fests. 2025 had no competition channel.',
      test: 'Open entries at 20 colleges first. Track teams per college and supporter registrations per team before scaling the outreach.',
      kpis: 'Team entries, supporters per team, outstation share' },
    B4: { name: 'Mayanagri Line station takeover', scales: null, confidence: 0.4, weeks: 'D-35 → D-5',
      concept: 'Painted posters with per-station QR codes at local-train stations near colleges, plus the train-ticket pass for sharing.',
      why: 'Mumbai students commute by local train. A per-station QR makes offline reach measurable down to cost per registration.',
      test: '3 stations × 2 weeks with unique QR codes. Scale to 12 stations only if ₹/registration stays at or below ₹120.',
      kpis: 'Scans per poster/day, scan → registration %, ₹/registration' },
    B5: { name: 'Show-up engine', scales: null, confidence: 0.7, weeks: 'D-21 → event day',
      concept: 'A confirm-to-attend WhatsApp flow (D-7, D-1, morning-of), a calendar pass and waitlist backfill for each cancellation.',
      why: 'In 2025, 27% of registrants never came, and 50% for Paid Social and Creators. Lifting show rate grows visitors without buying more reach.',
      test: 'Holdout test: 10% of registrants get no reminders, and the confirm-click and show rates are compared.',
      kpis: 'Confirm-click %, cancellation %, show rate' }
  };

  const NOT_DOING = [
    { name: 'Celebrity headliner', why: 'Costs ₹15–25L, 4–6× the whole budget. Venue capacity limits the upside, and it pulls non-student crowds who weren\'t registered. Revisit only if a sponsor pays for it.' },
    { name: 'Scaling broad Paid Social', why: 'It cost ₹274 per verified visitor in 2025, 2.8× the median, with a 50% show rate and 26% nurture opt-out. Cut to ₹40k of retargeting only.' },
    { name: 'Creator reach deals', why: 'Creator Partners cost ₹337 per verified visitor. Creators are kept only where they front the competition leagues (B3).' },
    { name: 'Register-to-win giveaways', why: 'They inflate registrations with low-intent sign-ups, which is exactly the show-rate leak that B5 fixes. They would also corrupt the funnel data we steer by.' }
  ];

  function plan() {
    const st = E().state;
    if (!st.plan) st.plan = JSON.parse(JSON.stringify(DEFAULT_PLAN));
    const p = st.plan;
    // merge defaults for forward compatibility
    for (const k of Object.keys(DEFAULT_PLAN)) if (p[k] == null) p[k] = JSON.parse(JSON.stringify(DEFAULT_PLAN[k]));
    for (const b of Object.keys(DEFAULT_PLAN.bets)) p.bets[b] = Object.assign({}, DEFAULT_PLAN.bets[b], p.bets[b]);
    return p;
  }

  /* data-derived rates (live from the 2025 snapshot at history end) */
  function rates() {
    const s = E().snapshot(E().src.event.history_end);
    const byId = Object.fromEntries(s.campaigns.map(r => [r.id, r]));
    const f = s.funnel;
    return {
      snap: s, byId,
      show: f.registered ? f.visitors / f.registered : 0.73,
      regRate: f.people ? f.registered / f.people : 0.77,
      sessToPerson: f.sessions ? (f.people - s.walkins) / f.sessions : 0.14,
      imprToSess: f.impressions ? f.sessions / f.impressions : 0.024,
      cpv2025: f.visitors ? s.spend / f.visitors : null,
      visitors2025: f.visitors, regs2025: f.registered, spend2025: s.spend, walkins: s.walkins,
      // DATA: average days attended per verified visitor in 2025 (sum of day-uniques ÷ unique visitors)
      visitsPerVisitor: (() => { const k = E().kpis(E().src.event.history_end); const d = Object.values(k.ops.by_day).reduce((a, x) => a + x, 0); return f.visitors ? d / f.visitors : 1.35; })()
    };
  }

  function model() {
    const p = plan(), R = rates(), e = p.elasticity;
    // capacity is derived, not assumed: nightly capacity × nights ÷ nights attended per visitor (2025 data)
    p.capacity = Math.round((p.nightlyCapacity || 4500) * (p.nights || 4) / Math.max(1, R.visitsPerVisitor));
    const rows = [];
    // carried-over channels with diminishing returns on 2025 actuals
    for (const [id, spend] of Object.entries(p.continuing)) {
      const c = R.byId[id];
      if (!c || !c.spend || !c.visitors) continue;
      const visitors = c.visitors * Math.pow(Math.max(spend, 0) / c.spend, 1 - e);
      rows.push({ id, name: c.name, kind: 'channel', spend, visitors, regs: visitors / (c.show_rate || R.show), base2025: c.visitors, confidence: 0.9 });
    }
    const b = p.bets;
    const c04 = R.byId.C04 || {}, c05 = R.byId.C05 || {};
    const bets = [];
    { const d = b.B1, regs = d.colleges * d.crews * d.crewSize, show = c04.show_rate || 0.86;
      bets.push({ id: 'B1', regs, visitors: regs * show, spend: regs * d.costPerMember, base2025: c04.visitors || 0, rateSrc: `show rate ${(show * 100).toFixed(1)}% (data, College Partnerships)` }); }
    { const d = b.B2, regs = d.referrers * d.convertedInvites, show = c05.show_rate || 0.79;
      bets.push({ id: 'B2', regs, visitors: regs * show, spend: regs * d.rewardPerReg, base2025: c05.visitors || 0, rateSrc: `show rate ${(show * 100).toFixed(1)}% (data, Student Referrals)` }); }
    { const d = b.B3, teams = d.colleges * d.comps, comp = teams * d.teamSize, sup = teams * d.supporters;
      bets.push({ id: 'B3', regs: comp + sup, visitors: comp * d.competitorShow + sup * d.supporterShow, spend: d.cost, base2025: 0, rateSrc: 'show rates are assumptions (no 2025 analogue)' }); }
    { const d = b.B4, regs = d.stations * d.days * d.regsPerDay;
      bets.push({ id: 'B4', regs, visitors: regs * d.show, spend: d.stations * d.costPerStation, base2025: 0, rateSrc: 'all drivers are assumptions; validate with a 3-station pilot' }); }
    // show-up engine lifts the show rate on every other registration
    const otherRegs = rows.reduce((a, r) => a + r.regs, 0) + bets.reduce((a, r) => a + r.regs, 0);
    const otherVis = rows.reduce((a, r) => a + r.visitors, 0) + bets.reduce((a, r) => a + r.visitors, 0);
    const blendedShow = otherRegs ? otherVis / otherRegs : R.show;
    { const d = b.B5, lift = Math.max(0, d.targetShow - blendedShow);
      bets.push({ id: 'B5', regs: 0, visitors: otherRegs * lift, spend: otherRegs * d.costPerReg, base2025: 0, rateSrc: `lifts blended show rate ${(blendedShow * 100).toFixed(1)}% → ${(d.targetShow * 100).toFixed(0)}%` }); }

    bets.forEach(x => {
      const m = BET_META[x.id];
      Object.assign(x, m);
      x.incremental = Math.max(0, x.visitors - x.base2025);
      x.expected = x.incremental * m.confidence;
      x.costPerInc = x.incremental ? x.spend / x.incremental : null;
      x.score = x.spend ? x.expected / (x.spend / 1000) : 0; // expected incremental visitors per ₹1k
    });
    const ranked = bets.slice().sort((a, c) => c.score - a.score).map((x, i) => Object.assign(x, { rank: i + 1 }));

    const chanVis = rows.reduce((a, r) => a + r.visitors, 0);
    const chanSpend = rows.reduce((a, r) => a + r.spend, 0);
    const betSpend = bets.reduce((a, r) => a + r.spend, 0);
    const baseFromBets = bets.reduce((a, x) => a + x.base2025 + x.expected, 0);
    const stretchFromBets = bets.reduce((a, x) => a + x.base2025 + x.incremental, 0);
    const walk = R.walkins;
    const scen = (vis, label) => {
      const capped = Math.min(vis, p.capacity);
      const spend = chanSpend + betSpend;
      const regs = capped / Math.max(blendedShow, 0.01);
      return { label, visitors: Math.round(capped), uncapped: Math.round(vis), capped: vis > p.capacity, spend, cpv: spend / capped,
        regs: Math.round(regs), people: Math.round(regs / R.regRate), sessions: Math.round(regs / R.regRate / R.sessToPerson),
        impressions: Math.round(regs / R.regRate / R.sessToPerson / R.imprToSess), growth: capped / R.visitors2025 };
    };
    const base = scen(chanVis + baseFromBets + walk, 'Base 2026');
    const stretch = scen(chanVis + stretchFromBets + walk, 'Stretch 2026');
    return { plan: p, rates: R, channels: rows, bets, ranked, base, stretch, blendedShow,
      budgetUsed: chanSpend + betSpend, overBudget: chanSpend + betSpend > p.budget, notDoing: NOT_DOING,
      actual2025: { label: '2025 actual', visitors: R.visitors2025, regs: R.regs2025, spend: R.spend2025, cpv: R.cpv2025 } };
  }

  /* What-if: move spend between carried-over 2025 channels using the same diminishing-returns curve */
  function simulate(changes) {
    const R = rates(), e = plan().elasticity, out = [];
    let dv = 0;
    for (const [id, delta] of Object.entries(changes)) {
      const c = R.byId[id];
      if (!c || !c.spend || !c.visitors) { out.push({ id, error: 'no 2025 spend/visitor history to model' }); continue; }
      const s1 = Math.max(0, c.spend + delta);
      const v1 = c.visitors * Math.pow(s1 / c.spend, 1 - e);
      dv += v1 - c.visitors;
      out.push({ id, name: c.name, spend_before: c.spend, spend_after: s1, visitors_before: c.visitors, visitors_after: Math.round(v1), change: Math.round(v1 - c.visitors) });
    }
    return { elasticity: e, rows: out, net_visitor_change: Math.round(dv), net_spend_change: Object.values(changes).reduce((a, x) => a + x, 0),
      note: `Diminishing-returns model: visitors ∝ spend^${(1 - e).toFixed(2)} on 2025 actuals (elasticity is an assumption). Attribution is not causal lift.` };
  }

  /* Guardrails: leading indicators with scale / change / stop thresholds. `live` reads the current app data. */
  function guardrails(date = E().state.asOf) {
    const s = E().snapshot(date), by = Object.fromEntries(s.campaigns.map(r => [r.id, r]));
    const f = s.funnel, rd = plan().readings || {};
    const pre = s.phase === 'pre-event';
    const G = [
      { bet: 'B5', key: 'confirmed_share', name: 'Confirmed share of registrations', dir: 'higher', scale: 0.85, stop: 0.7, unit: '%', live: () => f.registered ? f.confirmed / f.registered : null,
        actions: { scale: 'Hold the reminder cadence and reuse the copy for crews.', change: 'Move the D-1 reminder to the morning-of, add a calendar pass.', stop: 'Switch WhatsApp to SMS plus ambassador calls for unconfirmed registrants.' } },
      { bet: 'B5', key: 'cancel_rate', name: 'Cancellation rate', dir: 'lower', scale: 0.05, stop: 0.1, unit: '%', live: () => f.registered ? s.status.cancelled / f.registered : null,
        actions: { scale: 'Open more waitlist backfill slots.', change: 'Ask cancellers for a reason (1 tap) and fix the top one.', stop: 'Pause nurture email; it is likely pushing people to cancel.' } },
      { bet: 'B5', key: 'reminder_click', name: 'Reminder confirm-click rate', dir: 'higher', scale: 0.6, stop: 0.4, unit: '%', manual: true,
        actions: { scale: 'Roll out to 100% (end the holdout).', change: 'Test a shorter message with the pass QR inline.', stop: 'Stop WhatsApp; fall back to SMS and calendar.' } },
      { bet: 'B1', key: 'colleges_signed', name: 'Partner colleges signed by D-45', dir: 'higher', scale: 40, stop: 15, unit: '#', manual: true,
        actions: { scale: 'Add a second crew per college and a crew leaderboard.', change: 'Offer committees a co-branded stage slot.', stop: 'Redirect the budget to ambassadors in the signed colleges.' } },
      { bet: 'B1', key: 'c04_confirm', name: 'College-partner confirm rate', dir: 'higher', scale: 0.9, stop: 0.75, unit: '%', live: () => by.C04 ? by.C04.confirm_rate : null,
        actions: { scale: 'Raise crew caps.', change: 'Send crew leaders a roster-confirm link.', stop: 'Review crew quality: likely padding with no-shows.' } },
      { bet: 'B2', key: 'c05_cpr', name: 'Referral ₹ per registration', dir: 'lower', scale: 60, stop: 120, unit: '₹', live: () => by.C05 ? by.C05.cpr : null,
        actions: { scale: 'Add the 10-friend backstage tier.', change: 'Swap the reward to food coupons and test it.', stop: 'Freeze rewards, keep the organic share link.' } },
      { bet: 'B2', key: 'invites_per_reg', name: 'Invites sent per registrant', dir: 'higher', scale: 0.8, stop: 0.3, unit: '#', manual: true,
        actions: { scale: 'Feature top referrers on the wall.', change: 'Move the share prompt onto the ticket screen.', stop: 'Kill the ladder; it isn\'t being used.' } },
      { bet: 'B3', key: 'team_entries', name: 'Team entries by D-30', dir: 'higher', scale: 60, stop: 25, unit: '#', manual: true,
        actions: { scale: 'Open a second league (dance crews).', change: 'Extend the deadline and pitch outstation colleges.', stop: 'Fold the competitions into the main stage line-up.' } },
      { bet: 'B4', key: 'station_cpr', name: 'Pilot stations ₹ per registration', dir: 'lower', scale: 120, stop: 200, unit: '₹', manual: true,
        actions: { scale: 'Expand from 3 to 12 stations.', change: 'Move posters to the platform exits and change the creative.', stop: 'Stop; move the ₹ to crew passes.' } },
      { bet: 'C02', key: 'c02_unit', name: pre ? 'Paid Social ₹ per registration' : 'Paid Social ₹ per verified visitor', dir: 'lower', scale: pre ? 90 : 150, stop: pre ? 140 : 250, unit: '₹',
        live: () => by.C02 ? (pre ? by.C02.cpr : by.C02.cpv) : null,
        actions: { scale: 'Keep retargeting registrants\' friends.', change: 'Restrict to retargeting and cap spend at ₹1,500/day.', stop: 'Pause Paid Social and move the ₹ to the show-up engine.' } }
    ];
    return G.map(g => {
      let value = g.manual ? (rd[g.key] != null && rd[g.key] !== '' ? +rd[g.key] : null) : g.live();
      let status = 'no data';
      if (value != null && !isNaN(value)) {
        const good = g.dir === 'higher' ? value >= g.scale : value <= g.scale;
        const bad = g.dir === 'higher' ? value <= g.stop : value >= g.stop;
        status = good ? 'scale' : bad ? 'stop' : 'change';
      } else value = null;
      return { bet: g.bet, key: g.key, name: g.name, dir: g.dir, unit: g.unit, scale: g.scale, stop: g.stop, source: g.manual ? 'team input' : 'live data', value, status, action: g.actions[status] || 'Collect a reading before deciding.' };
    });
  }

  global.Strategy = { DEFAULT_PLAN, BET_META, NOT_DOING, plan, rates, model, simulate, guardrails,
    reset() { E().state.plan = JSON.parse(JSON.stringify(DEFAULT_PLAN)); E().save('Plan reset to defaults'); } };
})(window);
