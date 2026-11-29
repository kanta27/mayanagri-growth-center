/* Copilot evaluation suite (offline analyst).
 * Run:  node tools/copilot_eval.js
 * Loads the real engine/strategy/copilot code, asks questions a reviewer would ask (incl. follow-ups,
 * changed data and unanswerable questions) and checks each answer against independently computed numbers.
 * Writes tools/copilot_eval_report.md.
 */
const fs = require('fs'), path = require('path');
const SITE = path.join(__dirname, '..', 'site');
global.window = global;
const store = {};
global.localStorage = { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } };
global.fetch = async u => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(SITE, u))) });
['engine.js', 'strategy.js', 'copilot.js'].forEach(f => require(path.join(SITE, 'js', f)));

const fmt = n => Math.round(n).toLocaleString('en-IN');
const results = [];
function check(name, q, test) {
  const r = Copilot.offline(q);
  let pass = false, why = '';
  try { const t = test(r.text, r); pass = t === true; why = t === true ? '' : String(t); } catch (e) { why = e.message; }
  results.push({ name, q, pass, why, answer: r.text.split('\n').slice(0, 3).join(' ').slice(0, 180), tools: r.tools.join(', ') });
}
const has = (...xs) => t => xs.every(x => t.includes(x)) || `missing one of: ${xs.join(' | ')}`;

(async () => {
  await Engine.load('data/attendee.json');
  const S = () => Engine.snapshot();
  const s = S(), byId = Object.fromEntries(s.campaigns.map(r => [r.id, r]));

  // ---- Ground truth: engine vs an independent Python recomputation from the .xlsx (tools/verify_metrics.py) ----
  const GT = JSON.parse(fs.readFileSync(path.join(__dirname, 'ground_truth.json'), 'utf8'));
  const metric = (name, got, want) => results.push({ name: 'Ground truth · ' + name, q: '(engine)', pass: got === want, why: got === want ? '' : `engine ${got} vs truth ${want}`, answer: '', tools: 'engine' });
  for (const [label, day] of [['final', '2025-04-20'], ['mar15', '2025-03-15'], ['apr11', '2025-04-11']]) {
    const e = Engine.snapshot(day), g = GT[label];
    metric(`${day} visitors`, e.funnel.visitors, g.visitors);
    metric(`${day} registered`, e.funnel.registered, g.registered);
    metric(`${day} identified people`, e.funnel.people, g.people);
    metric(`${day} spend`, e.spend, g.spend);
    metric(`${day} confirmed`, e.status.confirmed, g.status.confirmed || 0);
    metric(`${day} cancelled`, e.status.cancelled, g.status.cancelled || 0);
    for (const [cid, gc] of Object.entries(g.campaigns)) {
      const ec = e.campaigns.find(c => c.id === cid);
      metric(`${day} ${cid} registered/visitors/spend`, ec ? [ec.registered, ec.visitors, ec.spend].join('/') : 'missing', [gc.registered, gc.visitors, gc.spend].join('/'));
    }
  }
  const K0 = Engine.kpis('2025-04-20');
  metric('both-days visitors', K0.ops.both_days, GT.final.both_days);
  metric('day uniques', JSON.stringify(K0.ops.by_day), JSON.stringify(GT.final.by_day));
  metric('manual check-ins', Engine.dataQuality().manual_checkins, GT.manual_checkins);
  metric('person types', JSON.stringify(Object.fromEntries(Object.entries(Engine.dataQuality().person_types).sort())), JSON.stringify(GT.person_types));

  // Ground truth computed independently of the copilot text
  check('Overview vs targets', 'How are we doing vs targets?', has(fmt(s.funnel.people), fmt(s.funnel.registered), fmt(s.funnel.visitors), '3,600', '2,200'));
  check('Excludes non-external & unverified', 'How are we doing vs targets?', has(`${s.denied} denied`, `${s.pending} unverified`));
  check('Single metric', 'How many verified visitors did we get?', has(fmt(s.funnel.visitors)));
  check('Point-in-time snapshot', 'how many registrations as of 1 March?', has(fmt(Engine.snapshot('2025-03-01').funnel.registered)));
  check('Follow-up keeps the date', 'and visitors?', t => t.includes('2025-03-01') && t.includes('**0**') || 'should answer visitors as of 1 Mar = 0');
  Copilot.resetContext();
  check('Campaign detail', 'How is Paid Social doing?', has('₹93,000', '680', '340', '₹274'));
  check('Follow-up "why" diagnoses', 'why?', has('Evidence', '₹137 ÷ 50.0% = **₹274**', 'Inference'));
  check('Follow-up "yes" drafts a task', 'yes', (t, r) => r.proposals.length === 1 && r.proposals[0].campaign === 'C02' || 'no task proposal for C02');
  check('Compare two campaigns', 'Compare Paid Social vs Student Referrals', has('₹274', '₹69', '4.0×'));
  check('Ranking by unit cost', 'Which campaign has the lowest cost per verified visitor?', t => t.indexOf('Student Referrals') < t.indexOf('Creator Partners') && t.includes('1. Student Referrals') || 'wrong order');
  check('Ranking by show rate (lowest)', 'lowest show rate', t => /1\. (Paid Social|Creator Partners): 50\.0%/.test(t) || 'lowest should be 50.0%');
  check('Bottlenecks', 'Where is the biggest drop-off?', has('registered → verified visitor: 73.2%', 'Paid Social'));
  check('Recommendations', 'Which campaigns should we scale or stop?', has('**Scale**', 'Student Referrals', '**Stop / cut**', 'Paid Social', 'Creator Partners'));
  check('Budget', 'How much budget is left?', has('₹2,74,000', '₹3,00,000', '₹26,000'));
  check('Projection with assumptions (no leakage)', 'Will we hit the registration goal as of 15 Mar?', has('Projection from 2025-03-15', 'Assumptions', '70.0%'));
  check('Post-event projection says actuals', 'Will we hit the visitor goal?', has('actuals, not projections'));
  check('Task list + overdue', 'show me open tasks', has('overdue'));
  check('Create task with confirmation', 'Create a task to cut Paid Social retargeting spend', (t, r) => (r.proposals.length === 1 && /Confirm/i.test(t)) || 'should propose, not create');
  check('Campaign change needs confirmation', 'pause Paid Social', (t, r) => (r.proposals[0] && r.proposals[0].kind === 'campaign' && r.proposals[0].patch.status === 'paused') || 'no pause proposal');

  // Honest refusals
  check('Refuses: colleges', 'Which colleges did attendees come from?', has("can't answer"));
  check('Refuses: demographics', 'What is the gender split of attendees?', has("can't answer"));
  check('Refuses: revenue', 'How much ticket revenue did we make?', has("can't answer"));
  check('Refuses: causal lift', 'Did paid social cause incremental attendance?', has("can't answer", 'incrementality'));
  check('Refuses: out-of-range date', 'What happened on 2025-06-01?', has('Out of range'));
  check('Admits confusion', 'asdf qwerty', has("not sure what you're asking"));

  // Strategy layer
  const m = Strategy.model();
  check('2026 target', "What's our 2026 target?", has(fmt(m.base.visitors), fmt(m.stretch.visitors), fmt(m.actual2025.visitors)));
  check('Five bets ranked', 'Rank the five bets', t => m.ranked.every(b => t.includes(b.name)) && t.includes('1. **' + m.ranked[0].name) || 'ranking mismatch');
  check('Not doing', 'What will we not do?', has('Celebrity headliner', 'Paid Social'));
  const sim = Strategy.simulate({ C02: -20000, C05: 20000 });
  check('What-if reallocation', 'Move ₹20k from Paid Social to Student Referrals', has(`${sim.net_visitor_change >= 0 ? '+' : ''}${sim.net_visitor_change} verified visitors`, 'model estimate'));
  check('What-if single cut', 'What if we cut Creator Partners by 50%?', has('Creator Partners', '₹59,000 → ₹29,500'));
  check('Guardrails', 'Check the guardrails', has('**STOP**', 'Paid Social', 'No reading yet'));

  // Deep KPIs (Part 2: measure everything)
  const K = Engine.kpis();
  const c02k = K.campaigns.find(c => c.id === 'C02');
  check('Email opt-out by campaign', 'Which campaigns have the worst email opt-out?', has('Paid Social', (c02k.optout_rate * 100).toFixed(1) + '%', 'above 15% warning'));
  const d12 = K.ops.hours['2025-04-12'], peak12 = d12.indexOf(Math.max(...d12));
  check('Event-day peak hour', 'What was the peak arrival hour at the gate?', has(`peak at **${peak12}:00**`, fmt(K.ops.both_days)));
  check('Form completion', 'What is the form completion rate by campaign?', has('form completion', (K.campaigns[0].form_completion * 100).toFixed(1) + '%'));
  const P15 = Engine.kpis('2025-03-15').pacing;
  check('Budget pacing projection', 'Are we on budget pace as of 15 Mar?', has(fmt(P15.spend), 'Projected at event end', fmt(P15.projected_spend)));
  const D15 = Engine.changeDrivers('2025-03-15');
  check('What drove the change', 'What drove the change in registrations as of 15 Mar?', has(`+${fmt(D15.totals.d_registered)}`, D15.rows[0].name));
  const RA = Engine.reallocation();
  check('Reallocation suggestion', 'Where should we move the budget?', has(`+${fmt(RA.net)}`, 'model estimate'));
  check('Refuses: dwell time', 'How long did visitors stay at the fest?', has("can't answer", 'time spent'));

  // Reference-parity features: date-range comparison, data quality, calculator, decisions, change log
  const a1 = Engine.snapshot('2025-03-01'), a2 = Engine.snapshot('2025-04-01');
  check('Compare two dates', 'How did registrations change between 1 March and 1 April?', has(`+${fmt(a2.funnel.registered - a1.funnel.registered)}`, '2025-03-01 → 2025-04-01'));
  check('Data quality', 'Can I trust the data quality?', has('725 admitted more than once', 'external'));
  check('Calculator', 'calculate 93000/340', has('273.53'));
  check('Grounding records calls', 'How is Paid Social doing?', (t, r) => (r.calls.length >= 1 && r.calls[0].result && r.calls[0].result.spend === 93000) || 'no call audit recorded');
  const recs = Engine.recommend();
  check('Decision engine scores + test verdict', 'Which campaigns should we scale or stop?', () => (recs.every(r => r.score >= 0 && r.score <= 100) && recs.find(r => r.id === 'C04').score > recs.find(r => r.id === 'C02').score) || 'scores out of range or misordered');
  Engine.addCampaign({ name: 'Station posters pilot', channel: 'offline', owner: 'Meera Iyer' });
  Engine.logActivity({ date: '2025-04-01', campaign: 'N01', spend: 5000, impressions: 0, clicks: 0, sessions: 0, reg_starts: 0 });
  check('New campaign gets a test verdict', 'Which campaigns should we scale or stop?', () => (Engine.recommend().find(r => r.id === 'N01') || {}).verdict === 'test' || 'expected test verdict');
  Engine.editDaily('2025-04-11', 'C02', { spend: 50000 });
  { const base = Engine.src.daily.find(r => r[0] === '2025-04-11' && r[1] === 'C02')[7]; check('Inline record edit flows into answers', 'How is Paid Social doing?', has('₹' + fmt(93000 - base + 50000))); }
  check('Change log', 'What has been changed?', has('Edited daily record C02 2025-04-11'));
  Engine.clearDailyEdit('2025-04-11', 'C02');

  // Changed constraints and data: the reviewer edits targets and loads a CSV; answers must move
  Engine.state.targetOverrides = { 'Attendee revised plan': { people_goal: 3600, registration_goal: 3200, visitor_goal: 3000, budget_inr: 300000 } }; Engine.save();
  check('Changed target flows into answers', 'How are we doing vs targets?', has('/ 3,000', (2050 / 3000 * 100).toFixed(1) + '%'));
  Engine.state.targetOverrides = {}; Engine.save();
  const csv = ['activity_date,campaign_id,impressions,clicks,reported_reach,landing_page_sessions,registration_starts,marketing_spend_inr,activity_id']
    .concat(Engine.src.daily.map((r, i) => [r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[1] === 'C03' ? 0 : r[7], 'T' + i].join(','))).join('\n');
  Engine.importCSV('daily', csv);
  check('CSV import changes answers', 'How is Creator Partners doing?', has('Spend ₹0'));
  check('CSV import reranks verdicts', 'Which campaign has the lowest cost per verified visitor?', has('1. Creator Partners: ₹0'));

  // Changed data: the reviewer edits data; answers must move
  Engine.logActivity({ date: '2025-04-01', campaign: 'C05', spend: 10000, impressions: 0, clicks: 0, sessions: 0, reg_starts: 0 });
  const s2 = S(), c05 = s2.campaigns.find(r => r.id === 'C05');
  check('Changed data: spend flows into answers', 'How is Student Referrals doing?', has('₹29,000', `₹${Math.round(c05.cpv)}`));
  { const sp = S().spend; check('Changed data: budget updates', 'How much budget is left?', has('₹' + fmt(sp), '₹' + fmt(300000 - sp))); }
  Engine.updateCampaign('C02', { owner: 'Riya Kapoor' });
  check('Changed data: owner edit visible', 'How is Paid Social doing?', has('owner Riya Kapoor'));
  Engine.state.asOf = '2025-03-15'; Engine.save();
  check('Changed date: verdicts switch to ₹/registration', 'Which campaigns should we scale or stop?', has('cost per registration'));

  const passed = results.filter(r => r.pass).length;
  const md = [`# Copilot evaluation report`, ``, `Offline analyst, run with \`node tools/copilot_eval.js\`. **${passed}/${results.length} checks passed.**`, ``,
    `Each check asks the copilot a question and verifies the answer against numbers computed independently from the engine. The suite covers follow-ups, honest refusals, the 2026 plan layer, and answers after the data is changed.`, ``,
    `| # | Check | Question | Result | Tools used |`, `|---|---|---|---|---|`,
    ...results.map((r, i) => `| ${i + 1} | ${r.name} | ${r.q.replace(/\|/g, '/')} | ${r.pass ? 'pass' : 'FAIL: ' + r.why.replace(/\|/g, '/')} | ${r.tools} |`)].join('\n');
  fs.writeFileSync(path.join(__dirname, 'copilot_eval_report.md'), md + '\n');
  results.forEach((r, i) => console.log(`${r.pass ? 'PASS' : 'FAIL'} ${String(i + 1).padStart(2)} ${r.name}${r.pass ? '' : '  -> ' + r.why + '\n      ' + r.answer}`));
  console.log(`\n${passed}/${results.length} passed`);
  process.exitCode = passed === results.length ? 0 : 1;
})();
