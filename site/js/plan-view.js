/* Plan & bets view: renders Strategy.model() and Strategy.guardrails(); all inputs persist and recompute. */
(function (global) {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = n => n == null ? '—' : '₹' + Math.round(n).toLocaleString('en-IN');
  const num = n => n == null ? '—' : Math.round(n).toLocaleString('en-IN');
  const pct = x => x == null ? '—' : (x * 100).toFixed(1) + '%';
  let open = 'B3';

  const COLORS = { channel: '#6e6b8a', B1: '#1d1a57', B2: '#0f8f89', B3: '#e0186f', B4: '#b26a00', B5: '#4a3fc4' };

  function input(path, value, opts = {}) {
    return `<input class="pin" type="number" data-plan="${path}" value="${value}" ${opts.step ? `step="${opts.step}"` : ''} ${opts.min != null ? `min="${opts.min}"` : ''} aria-label="${esc(opts.label || path)}">`;
  }
  const tag = k => `<span class="src ${k}">${k}</span>`;

  function render() {
    const m = Strategy.model(), p = m.plan, R = m.rates;
    const host = $('#view-plan');
    const scen = s => `<div class="scen ${s.label.startsWith('2025') ? 'past' : s.label.startsWith('Stretch') ? 'stretch' : 'base'}">
        <h3>${s.label}</h3><div class="big">${num(s.visitors)}</div><p class="lbl">verified unique visitors${s.growth ? ` · <b>${s.growth.toFixed(1)}×</b> 2025` : ''}</p>
        <dl><dt>Registrations</dt><dd>${num(s.regs)}</dd><dt>Spend</dt><dd>${inr(s.spend)}</dd><dt>₹ / visitor</dt><dd>${inr(s.cpv)}</dd></dl>
        ${s.capped ? `<p class="warn">Capped by venue capacity (${num(p.capacity)}); uncapped demand ${num(s.uncapped)}</p>` : ''}</div>`;

    // contribution bar (base case)
    const parts = m.channels.map(c => ({ k: 'channel', label: c.name, v: c.visitors }))
      .concat([{ k: 'channel', label: 'Walk-ins (unattributed)', v: R.walkins }])
      .concat(m.bets.map(b => ({ k: b.id, label: b.name, v: b.base2025 + b.expected })));
    const tot = parts.reduce((a, x) => a + x.v, 0) || 1;
    const bar = `<div class="contrib" role="img" aria-label="Base case visitors by source">${parts.map(x => `<span style="width:${x.v / tot * 100}%;background:${COLORS[x.k]}" data-tip="${esc(x.label)}|${num(x.v)} visitors (${pct(x.v / tot)})"></span>`).join('')}</div>
      <div class="legend">${[['channel', 'Carried-over channels + walk-ins']].concat(m.bets.map(b => [b.id, b.name])).map(([k, l]) => `<span><i style="background:${COLORS[k]}"></i>${esc(l)}</span>`).join('')}</div>`;

    // reverse funnel
    const fun = s => [['Impressions', s.impressions], ['Landing sessions', s.sessions], ['Identified people', s.people], ['Registrations', s.regs], ['Verified visitors', s.visitors]];
    const rateRows = [['impressions → sessions', R.imprToSess], ['sessions → identified', R.sessToPerson], ['identified → registered', R.regRate], ['registered → verified (blended, after B5)', m.blendedShow]];

    // ranked bets
    const betRows = m.ranked.map(b => `<tr class="bet-row ${open === b.id ? 'open' : ''}" data-bet="${b.id}" tabindex="0" aria-expanded="${open === b.id}">
        <td><span class="rank">${b.rank}</span></td><td><b>${esc(b.name)}</b><span class="sub">${esc(b.id)} · ${esc(b.weeks)}</span></td>
        <td>${num(b.expected)}<span class="sub">stretch ${num(b.incremental)}</span></td><td>${inr(b.spend)}</td><td>${inr(b.costPerInc)}</td><td>${Math.round(b.confidence * 100)}%</td><td><b>${b.score.toFixed(1)}</b></td></tr>
      ${open === b.id ? `<tr class="bet-detail"><td></td><td colspan="6">
        <div class="bd"><div><h4>Concept</h4><p>${esc(b.concept)}</p><h4>Why it could work</h4><p>${esc(b.why)}</p></div>
        <div><h4>How we test it</h4><p>${esc(b.test)}</p><h4>KPIs</h4><p>${esc(b.kpis)}</p><p class="sub">${esc(b.rateSrc)}</p></div>
        <div><h4>Drivers ${tag('assumption')}</h4><div class="drivers">${Object.entries(p.bets[b.id]).map(([k, v]) => `<label>${esc(k.replace(/([A-Z])/g, ' $1').toLowerCase())}${input(`bets.${b.id}.${k}`, v, { step: v < 1 ? 0.01 : 1, min: 0, label: b.name + ' ' + k })}</label>`).join('')}</div>
        <p class="sub">2026 visitors ${num(b.visitors)} − 2025 baseline ${num(b.base2025)} = incremental ${num(b.incremental)}; × confidence ${Math.round(b.confidence * 100)}% = expected ${num(b.expected)}</p></div></div></td></tr>` : ''}`).join('');

    // guardrails
    const G = Strategy.guardrails();
    const fmt = (g, v) => v == null ? '—' : g.unit === '%' ? pct(v) : g.unit === '₹' ? inr(v) : (+v).toLocaleString('en-IN');
    const gRows = G.map(g => `<tr><td><b>${esc(g.name)}</b><span class="sub">${esc(g.bet)} · ${esc(g.source)}</span></td>
        <td>${g.source === 'team input' ? `<input class="pin" type="number" step="any" data-reading="${g.key}" value="${(Strategy.plan().readings || {})[g.key] ?? ''}" placeholder="enter" aria-label="${esc(g.name)} reading">` : `<b>${fmt(g, g.value)}</b>`}</td>
        <td>${g.dir === 'higher' ? '≥' : '≤'} ${fmt(g, g.scale)}</td><td>${g.dir === 'higher' ? '≤' : '≥'} ${fmt(g, g.stop)}</td>
        <td><span class="verdict v-${g.status === 'no data' ? 'hold' : g.status}">${g.status}</span></td><td class="act">${esc(g.action)}</td></tr>`).join('');

    host.innerHTML = `
      <div class="view-head row"><div><h1>2026 plan &amp; bets</h1><p class="sub">How high we can aim, where we put the money, and how we'll know it's working. Rates tagged ${tag('data')} come live from the 2025 dataset, so editing the data changes the plan. Everything tagged ${tag('assumption')} is editable.</p></div>
        <button class="btn ghost" type="button" data-plan-reset>Reset plan</button></div>

      <article class="panel"><header class="panel-h"><h2>1 · How high can we aim?</h2><p>Base = carried-over channels + each bet's incremental visitors × its confidence. Stretch = every bet lands as planned. Both are capped by venue capacity.</p></header>
        <div class="scens">${scen(m.actual2025)}${scen(m.base)}${scen(m.stretch)}</div>
        <h3 class="mini-h">Where the base case comes from</h3>${bar}
        ${m.overBudget ? `<p class="warn">Plan spend ${inr(m.budgetUsed)} exceeds the ${inr(p.budget)} budget by ${inr(m.budgetUsed - p.budget)}. Trim a channel or a bet.</p>` : `<p class="ok">Plan spend ${inr(m.budgetUsed)} of the ${inr(p.budget)} budget · reserve ${inr(p.budget - m.budgetUsed)}</p>`}
      </article>

      <div class="grid-2">
        <article class="panel"><header class="panel-h"><h2>Reach → registrations → visitors</h2><p>Worked backwards from each target using 2025 conversion rates.</p></header>
          <table class="mini-t"><thead><tr><th>Stage</th><th>Base</th><th>Stretch</th></tr></thead><tbody>${fun(m.base).map((r, i) => `<tr><td>${r[0]}</td><td>${num(r[1])}</td><td>${num(fun(m.stretch)[i][1])}</td></tr>`).join('')}</tbody></table>
          <ul class="rates">${rateRows.map(([n, v]) => `<li>${n} <b>${pct(v)}</b> ${tag(n.includes('B5') ? 'assumption' : 'data')}</li>`).join('')}</ul>
        </article>
        <article class="panel"><header class="panel-h"><h2>Audiences &amp; constraints</h2><p>Who we target and what bounds the number.</p></header>
          <ul class="aud">
            <li><b>MMR college students</b> on the Western, Central and Harbour lines, within 90 min of Powai. Core audience, reached by ambassadors, crews and stations. ${tag('assumption')} size ~6–8 lakh: verify with AISHE.</li>
            <li><b>Competing teams and their crews</b>, Mumbai plus outstation colleges. The highest-intent visitors, since competitors must show up.</li>
            <li><b>Friends of registrants</b> (referrals). Cheapest in 2025 at ${inr(R.byId.C05 && R.byId.C05.cpv)}/visitor ${tag('data')}.</li>
            <li>Deprioritised: non-student young professionals (low intent, a capacity risk).</li>
          </ul>
          <div class="drivers wide">
            <label>Budget ₹ ${tag('assumption')}${input('budget', p.budget, { step: 1000, min: 0, label: 'Budget' })}</label>
            <label>Diminishing-returns elasticity ${tag('assumption')}${input('elasticity', p.elasticity, { step: 0.05, min: 0, label: 'Elasticity' })}</label>
            <label>Nightly gate capacity ${tag('assumption')}${input('nightlyCapacity', p.nightlyCapacity, { step: 250, min: 0, label: 'Nightly capacity' })}</label>
            <label>Unique-visitor cap = ${num(p.nightlyCapacity)} × ${p.nights} nights ÷ ${R.visitsPerVisitor.toFixed(2)} nights per visitor ${tag('data')}<b class="capv">${num(p.capacity)}</b></label>
            ${Object.entries(p.continuing).map(([id, v]) => `<label>${esc((Engine.campById[id] || { name: id }).name)} ₹ (2025: ${inr(R.byId[id] && R.byId[id].spend)})${input('continuing.' + id, v, { step: 1000, min: 0, label: id + ' spend' })}</label>`).join('')}
          </div>
        </article>
      </div>

      <article class="panel"><header class="panel-h"><h2>2 · Where we place our bets</h2><p>Ranked by <b>expected incremental verified visitors per ₹1,000</b> = (2026 visitors − 2025 baseline) × confidence ÷ cost. Click a bet for its concept, test and drivers.</p></header>
        <div class="table-wrap"><table class="score bets"><thead><tr><th>#</th><th>Bet</th><th>Expected +visitors</th><th>Cost</th><th>₹ / +visitor</th><th>Confidence</th><th>Score</th></tr></thead><tbody>${betRows}</tbody></table></div>
        <h3 class="mini-h">Double down: ${esc(m.ranked[0].name)} and ${esc(m.ranked[1].name)}. Gate behind a pilot: ${esc(m.ranked[m.ranked.length - 1].name)}.</h3>
        <p class="sub">Dependencies and overlap: B5 multiplies every other bet, so ship it first. B3 needs sponsor-funded prizes. B1 and B2 share registrants: a crew member's referrals count once, under B2.</p>
        <h3 class="mini-h">What we won't do</h3>
        <ul class="nodo">${m.notDoing.map(n => `<li><b>${esc(n.name)}</b>: ${esc(n.why)}</li>`).join('')}</ul>
      </article>

      <article class="panel"><header class="panel-h"><h2>3 · How we'll know it's working</h2><p>Leading indicators with explicit thresholds. Live rows recompute from the data and the timeline date. Team-input rows are entered weekly. The copilot reads this table.</p></header>
        <div class="table-wrap"><table class="score guard"><thead><tr><th>Indicator</th><th>Reading</th><th>Scale at</th><th>Stop at</th><th>Status</th><th>Next action</th></tr></thead><tbody>${gRows}</tbody></table></div>
      </article>`;
  }

  function setPath(obj, path, v) {
    const ks = path.split('.'); let o = obj;
    while (ks.length > 1) { const k = ks.shift(); o = o[k] = o[k] || {}; }
    o[ks[0]] = v;
  }
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.plan) { const v = parseFloat(el.value); if (isNaN(v) || v < 0) { el.setAttribute('aria-invalid', 'true'); return; } setPath(Strategy.plan(), el.dataset.plan, v); Engine.save(`Plan: ${el.dataset.plan} = ${v}`); }
    if (el.dataset.reading != null && el.dataset.reading !== undefined && el.matches('[data-reading]')) { const p = Strategy.plan(); p.readings = p.readings || {}; p.readings[el.dataset.reading] = el.value === '' ? null : parseFloat(el.value); Engine.save(`Guardrail reading: ${el.dataset.reading} = ${el.value || 'cleared'}`); }
  });
  document.addEventListener('click', e => {
    const row = e.target.closest('tr.bet-row');
    if (row) { open = open === row.dataset.bet ? null : row.dataset.bet; render(); return; }
    if (e.target.closest('[data-plan-reset]')) { if (confirm('Reset every plan driver and guardrail reading to the defaults?')) Strategy.reset(); }
  });
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr.bet-row')) { e.preventDefault(); e.target.click(); } });

  global.PlanView = { render };
})(window);
