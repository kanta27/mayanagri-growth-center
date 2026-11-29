/* Decisions view: efficiency map, 0–100 scores, decision cards with one-click apply, and a reallocation what-if. */
(function (global) {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = n => n == null ? '—' : '₹' + Math.round(n).toLocaleString('en-IN');
  const num = n => n == null ? '—' : Math.round(n).toLocaleString('en-IN');
  const pct = x => x == null ? '—' : (x * 100).toFixed(1) + '%';
  const TONE = { scale: '#0f8f89', change: '#b26a00', stop: '#e0186f', hold: '#2a2575', test: '#6e6b8a' };
  let wi = { from: 'C03', to: 'C04', amount: 20000 };

  function map(recs) {
    const W = 520, H = 340, P = { l: 48, r: 14, t: 14, b: 42 };
    const pre = !recs.some(r => r.show_rate != null);
    const xs = recs.map(r => r.ratio || 1), xmax = Math.max(2.6, ...xs) * 1.05;
    const ymin = pre ? 0.6 : 0.3, ymax = 1;
    const sx = v => P.l + v / xmax * (W - P.l - P.r), sy = v => H - P.b - (Math.max(ymin, Math.min(ymax, v)) - ymin) / (ymax - ymin) * (H - P.t - P.b);
    const smax = Math.max(...recs.map(r => r.spend), 1);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Efficiency map: unit cost vs median against ${pre ? 'confirm rate' : 'show-up rate'}, bubble size is spend">`;
    // quadrant wash: top-left = scale, bottom-right = stop
    s += `<rect x="${P.l}" y="${P.t}" width="${sx(1) - P.l}" height="${sy((ymin + ymax) / 2) - P.t}" fill="#d8f5f3" opacity=".6"/><rect x="${sx(1)}" y="${sy((ymin + ymax) / 2)}" width="${W - P.r - sx(1)}" height="${H - P.b - sy((ymin + ymax) / 2)}" fill="#ffe1ee" opacity=".6"/>`;
    s += `<text class="axis" x="${P.l + 8}" y="${P.t + 16}" fill="#0f8f89" font-weight="700">cheap and committed: scale</text><text class="axis" x="${W - P.r - 8}" y="${H - P.b - 8}" text-anchor="end" fill="#e0186f" font-weight="700">costly and flaky: stop</text>`;
    [0.5, 1, 1.5, 2, 2.5].filter(v => v < xmax).forEach(v => { s += `<line class="grid" x1="${sx(v)}" x2="${sx(v)}" y1="${P.t}" y2="${H - P.b}"/><text class="axis" x="${sx(v)}" y="${H - P.b + 16}" text-anchor="middle">${v}×</text>`; });
    for (let v = ymin; v <= ymax + 1e-9; v += 0.1) s += `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${sy(v)}" y2="${sy(v)}"/><text class="axis" x="${P.l - 6}" y="${sy(v) + 4}" text-anchor="end">${Math.round(v * 100)}%</text>`;
    s += `<line x1="${sx(1)}" x2="${sx(1)}" y1="${P.t}" y2="${H - P.b}" stroke="#17152b" stroke-dasharray="4 4"/>`;
    s += `<text class="axis" x="${(P.l + W - P.r) / 2}" y="${H - 6}" text-anchor="middle">unit cost ÷ median campaign (${esc(recs[0] ? recs[0].unit : '')})</text>`;
    recs.slice().sort((a, b) => b.spend - a.spend).forEach(r => {
      const y = pre ? r.quality : r.show_rate;
      if (r.ratio == null || y == null) return;
      const rad = 8 + 22 * Math.sqrt(r.spend / smax), cx = sx(r.ratio), cy = sy(y);
      s += `<g data-tip="${esc(r.name)}|${r.ratio.toFixed(2)}× median · ${pct(y)} ${pre ? 'confirmed' : 'show-up'} · ${inr(r.spend)} spend"><circle cx="${cx}" cy="${cy}" r="${rad}" fill="${TONE[r.verdict]}" fill-opacity=".72" stroke="#fff" stroke-width="2"/><text x="${cx}" y="${cy - rad - 5}" text-anchor="middle" font-size="13" font-weight="700" fill="#17152b" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(r.name.split(' ')[0])}</text></g>`;
    });
    return s + '</svg>';
  }

  function render() {
    const recs = Engine.recommend(), snap = Engine.snapshot(), host = $('#view-decisions');
    const sorted = recs.slice().sort((a, b) => b.score - a.score);
    const blended = snap.funnel.visitors ? snap.spend / snap.funnel.visitors : (snap.funnel.registered ? snap.spend / snap.funnel.registered : null);
    const bars = `<div class="scores">${sorted.map(r => `<div class="sc"><span>${esc(r.name)}</span><span class="sc-bar"><i style="width:${r.score}%;background:${TONE[r.verdict]}"></i></span><b>${r.score}</b><span class="verdict v-${r.verdict === 'test' ? 'hold' : r.verdict}">${r.verdict}</span></div>`).join('')}</div>
      <p class="f-note">Score = 50 pts unit cost vs the median + 30 pts ${snap.funnel.visitors ? 'show-up rate' : 'confirm rate (no attendance yet)'} + 20 pts registration rate. The verdict comes from the threshold rules, and the score orders campaigns within a verdict.</p>`;
    const cards = sorted.map(r => {
      const c = Engine.campById[r.id] || {};
      const ap = r.apply ? Object.entries(r.apply).map(([k, v]) => `${k === 'budget_cap' ? 'plan' : k} → ${k === 'budget_cap' ? inr(v) : v}`).join(', ') : null;
      const done = r.apply && r.apply.status && c.status === r.apply.status; // applied once the campaign is in the target status (prevents compounding budget bumps)
      return `<article class="dcard tone-${r.verdict}">
        <header><div><h3>${esc(r.name)}</h3><span class="id">${esc(r.id)} · ${esc(c.owner || '')} · status ${esc(c.status || '')}</span></div><div class="dscore"><b>${r.score}</b><span>score</span></div><span class="badge">${r.verdict}</span></header>
        <ul>${r.why.map(w => `<li>${esc(w)}</li>`).join('')}<li>plan ${inr(r.plan)}${c.plan_simulated ? ' (simulated)' : ''} · spent ${inr(r.spend)}</li></ul>
        <p class="act"><b>Action:</b> ${esc(r.action)}</p>
        <div class="dbtns"><button class="btn small ghost" type="button" data-dtask="${r.id}">Create task</button>${ap ? `<button class="btn small ${done ? 'ghost' : 'yellow'}" type="button" data-dapply="${r.id}" ${done ? 'disabled' : ''}>${done ? 'Applied' : 'Apply: ' + esc(ap)}</button>` : ''}<button class="btn small ghost" type="button" data-dask="${r.id}">Explain with copilot</button></div>
      </article>`;
    }).join('');

    // reallocation what-if (live, same diminishing-returns model as the copilot)
    const opts = sel => Engine.camps.filter(c => recs.find(r => r.id === c.id)).map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    const sim = wi.from !== wi.to ? Strategy.simulate({ [wi.from]: -wi.amount, [wi.to]: +wi.amount }) : null;
    const lost = sim && sim.rows[0], gained = sim && sim.rows[1];
    const metric = snap.funnel.visitors ? 'verified visitors' : 'registrations';
    const whatif = `<form class="wi" data-wi>
        <label>Move budget from<select name="from">${opts(wi.from)}</select></label>
        <label>To<select name="to">${opts(wi.to)}</select></label>
        <label class="amt">Amount <output>${inr(wi.amount)}</output><input type="range" name="amount" min="0" max="${Math.max(5000, Math.round(((Engine.snapshot().campaigns.find(c => c.id === wi.from) || {}).spend || 50000) / 1000) * 1000)}" step="1000" value="${wi.amount}"></label>
      </form>
      ${sim ? `<div class="wi-out">
        <div><span>Lost at ${esc(lost.name)}</span><b class="down">${num(lost.change)}</b></div>
        <div><span>Gained at ${esc(gained.name)}</span><b class="up">+${num(gained.change)}</b></div>
        <div class="net"><span>Net ${esc(metric)}</span><b>${sim.net_visitor_change >= 0 ? '+' : ''}${num(sim.net_visitor_change)}</b></div>
        <div><span>Marginal ₹ per extra at ${esc(gained.name)}</span><b>${gained.change ? inr(wi.amount / gained.change) : '—'}</b></div>
      </div><p class="f-note">${esc(sim.note)} Losses use the same curve, so cutting a weak campaign may lose fewer than shown.</p>
      <button class="btn small yellow" type="button" data-wi-task>Create a task for this move</button>` : '<p class="empty">Pick two different campaigns.</p>'}`;

    host.innerHTML = `<div class="view-head"><h1>Scale · change · stop</h1><p class="sub">The decision engine, as of the timeline date. Unit cost is ${esc(recs[0] ? recs[0].unit : '')}; blended ${inr(blended)}. Verdicts: scale ≤ 0.85× the median with no registration leak · change ≥ 1.4×, leaky or opt-out > 15% · stop ≥ 2.5× · test &lt; 30 registrations.</p></div>
      <div class="grid-2">
        <article class="panel"><header class="panel-h"><h2>Efficiency map</h2><p>x = unit cost vs median · y = ${snap.funnel.visitors ? 'show-up rate' : 'confirm rate'} · bubble = spend. Top-left is efficient; bottom-right is wasting money.</p></header><div class="chart map-chart">${map(recs)}</div></article>
        <article class="panel"><header class="panel-h"><h2>Efficiency score (0–100)</h2><p>One number to rank campaigns</p></header>${bars}</article>
      </div>
      <div class="dcards">${cards}</div>
      <article class="panel"><header class="panel-h"><h2>Budget reallocation what-if</h2><p>Drag the amount. The model gives diminishing returns on 2025 actuals, so it's an estimate, not evidence.</p></header>${whatif}</article>`;
  }

  document.addEventListener('click', e => {
    const t = e.target;
    const ap = t.closest('[data-dapply]');
    if (ap) { const r = Engine.recommend().find(x => x.id === ap.dataset.dapply); Engine.updateCampaign(r.id, r.apply); return; }
    const tk = t.closest('[data-dtask]');
    if (tk) { const r = Engine.recommend().find(x => x.id === tk.dataset.dtask); const c = Engine.campById[r.id]; Engine.addTask({ title: `${r.verdict.toUpperCase()}: ${r.name}: ${r.action.split(';')[0].replace(/\.$/, '')}`, campaign: r.id, owner: c.owner, priority: r.verdict === 'scale' || r.verdict === 'stop' ? 'high' : 'medium', rationale: r.why.join('; '), source: 'decisions', _new: true }); global.__toast && global.__toast('Task created on the board'); return; }
    const ask = t.closest('[data-dask]');
    if (ask) { global.__askCopilot && global.__askCopilot(`Why is ${Engine.campById[ask.dataset.dask].name} rated ${Engine.recommend().find(x => x.id === ask.dataset.dask).verdict}?`); return; }
    if (t.closest('[data-wi-task]')) { const a = Engine.campById[wi.from], b = Engine.campById[wi.to]; const sim = Strategy.simulate({ [wi.from]: -wi.amount, [wi.to]: wi.amount }); Engine.addTask({ title: `Move ${inr(wi.amount)} from ${a.name} to ${b.name} (2-week test)`, campaign: wi.to, owner: b.owner, priority: 'high', rationale: `What-if: net ${sim.net_visitor_change >= 0 ? '+' : ''}${sim.net_visitor_change} (model estimate)`, source: 'decisions', _new: true }); global.__toast && global.__toast('Task created on the board'); }
  });
  document.addEventListener('input', e => {
    const f = e.target.closest('[data-wi]'); if (!f) return;
    wi = { from: f.from.value, to: f.to.value, amount: +f.amount.value };
    const keep = e.target.name; render(); const el = $(`[data-wi] [name=${keep}]`); el && el.focus();
  });
  global.DecisionsView = { render };
})(window);
