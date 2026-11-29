/* Mayanagri Growth Center: UI controller */
(async function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = n => n == null ? '—' : '₹' + Math.round(n).toLocaleString('en-IN');
  const num = n => n == null ? '—' : Math.round(n).toLocaleString('en-IN');
  const pct = x => x == null ? '—' : (x * 100).toFixed(1) + '%';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fmtDate = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

  try { await Engine.load('data/attendee.json'); }
  catch (e) { $('#main').innerHTML = `<div class="panel"><h2>Couldn't load the dataset</h2><p>${esc(e.message)}. Serve the folder over HTTP (e.g. <code>npx serve site</code>); browsers block fetch from file://.</p></div>`; return; }

  const ev = Engine.src.event;
  const DAYS = [];
  for (let d = new Date(ev.history_start + 'T00:00:00Z'); d <= new Date(ev.history_end + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) DAYS.push(d.toISOString().slice(0, 10));

  /* ---------- timeline scrubber ---------- */
  const slider = $('#asof'), label = $('.asof-label');
  slider.max = DAYS.length - 1;
  // one-click snapshot presets on the timeline
  const firstSpend = Engine.src.daily.reduce((a, r) => r[0] < a ? r[0] : a, '9999');
  const dayBefore = d => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };
  const mid = DAYS[Math.floor(DAYS.indexOf(dayBefore(ev.starts_at.slice(0, 10))) / 2)];
  const marks = [[firstSpend, 'Launch', ''], [mid, 'Mid-campaign', ''], ...Engine.src.targets.slice(1).map(t => [t.effective_at.slice(0, 10), 'Targets revised', 'rev']), [dayBefore(ev.starts_at.slice(0, 10)), 'Eve', 'ev'], [ev.history_end, 'Final', '']];
  $('.marks').innerHTML = marks.map(([d, t, c]) => { const i = DAYS.indexOf(d); return i < 0 ? '' : `<button type="button" class="${c}" data-jump="${d}" style="left:${i / (DAYS.length - 1) * 100}%" title="Jump to ${fmtDate(d)}">${t}</button>`; }).join('');
  $('.marks').addEventListener('click', e => { const b = e.target.closest('[data-jump]'); if (!b) return; Engine.state.asOf = b.dataset.jump; syncSlider(); Engine.save(); });
  function syncSlider() {
    const i = Math.max(0, DAYS.indexOf(Engine.state.asOf));
    slider.value = i; slider.style.setProperty('--p', (i / (DAYS.length - 1) * 100) + '%');
    label.textContent = fmtDate(Engine.state.asOf);
  }
  let scrubT;
  slider.addEventListener('input', () => {
    Engine.state.asOf = DAYS[+slider.value]; syncSlider();
    clearTimeout(scrubT); scrubT = setTimeout(() => { Engine.save(); }, 60);
  });
  let playing = null;
  $('.play').addEventListener('click', () => {
    if (playing) { clearInterval(playing); playing = null; return; }
    let i = 0; Engine.state.asOf = DAYS[0];
    playing = setInterval(() => { i += 2; if (i >= DAYS.length) { i = DAYS.length - 1; clearInterval(playing); playing = null; } Engine.state.asOf = DAYS[i]; syncSlider(); Engine.save(); }, reduce ? 10 : 70);
  });

  /* ---------- views ---------- */
  function route() {
    const v = (location.hash || '#overview').slice(1);
    const view = ['overview', 'kpis', 'decisions', 'plan', 'campaigns', 'tasks', 'data'].includes(v) ? v : 'overview';
    $$('.view').forEach(s => s.hidden = s.id !== 'view-' + view);
    $$('.rail a').forEach(a => a.toggleAttribute('aria-current', a.dataset.view === view) || a.setAttribute('aria-current', a.dataset.view === view ? 'page' : 'false'));
    $$('.rail a').forEach(a => { if (a.dataset.view !== view) a.removeAttribute('aria-current'); else a.setAttribute('aria-current', 'page'); });
    render();
  }
  addEventListener('hashchange', route);

  /* ---------- render ---------- */
  let trendMetric = 'registered';
  let sortKey = 'cpv', sortDir = 1;
  function render() {
    syncSlider();
    const snap = Engine.snapshot();
    $('[data-taskcount]').textContent = Engine.state.tasks.filter(t => t.status !== 'done').length || '';
    const view = (location.hash || '#overview').slice(1);
    if (view === 'kpis') KpiView.render();
    else if (view === 'decisions') DecisionsView.render();
    else if (view === 'plan') PlanView.render();
    else if (view === 'campaigns') renderCampaigns(snap);
    else if (view === 'tasks') renderTasks();
    else if (view === 'data') renderData();
    else renderOverview(snap);
    $$('[data-camp-select]').forEach(sel => {
      const keep = sel.value;
      sel.innerHTML = (sel.hasAttribute('data-allow-none') ? '<option value="">None</option>' : '') + Engine.camps.map(c => `<option value="${c.id}">${esc(c.id + ' · ' + c.name)}</option>`).join('');
      if (keep) sel.value = keep;
    });
    renderMode();
  }

  function renderOverview(snap) {
    const t = snap.target, f = snap.funnel;
    const proj = Engine.projection();
    $('[data-phase]').innerHTML = `Snapshot at the end of <b>${fmtDate(snap.date)}</b> (IST) · ${snap.phase === 'pre-event' ? `${Math.round((new Date(ev.starts_at.slice(0, 10)) - new Date(snap.date)) / 864e5)} days to the event` : snap.phase === 'live' ? 'event is live' : 'post-event'} · targets: <b>${esc(t.version)}</b>`;
    const kpi = (name, v, goal, opts = {}) => {
      const p = goal ? Math.min(1.15, v / goal) : 0;
      const pj = opts.proj != null && goal ? Math.min(1.15, opts.proj / goal) : null;
      return `<div class="kpi ${opts.over ? 'over' : ''}"><h3>${name}</h3><div class="v">${opts.money ? inr(v) : num(v)} <small>/ ${opts.money ? inr(goal) : num(goal)}</small></div>
        <div class="bullet" role="img" aria-label="${name}: ${pct(v / goal)} of goal${pj != null ? ', projected ' + pct(opts.proj / goal) : ''}"><div class="fill" style="width:${Math.min(100, p * 100 / 1.15 * 1.15)}%"></div>${pj != null ? `<div class="proj" style="left:${Math.min(100, pj * 100)}%" title="Projected"></div>` : ''}</div>
        <div class="meta"><span><b>${pct(v / goal)}</b> of goal</span><span>${opts.note || ''}</span></div></div>`;
    };
    const pre = proj.mode === 'projection';
    $('[data-kpis]').innerHTML =
      kpi('Identified people', f.people, t.people_goal, { note: 'external only' }) +
      kpi('Registered', f.registered, t.registration_goal, { proj: pre ? proj.registered : null, note: pre ? `proj. ${num(proj.registered)}` : `${num(f.confirmed)} confirmed` }) +
      kpi('Verified visitors', f.visitors, t.visitor_goal, { proj: pre ? proj.visitors : null, note: pre ? `proj. ${num(proj.visitors)}*` : `${snap.walkins} walk-ins` }) +
      kpi('Marketing spend', snap.spend, snap.budget, { money: true, over: snap.spend > snap.budget, note: `${inr(snap.budget - snap.spend)} left` });

    // funnel
    const steps = [
      ['Landing sessions', f.sessions, 'anonymous events', true],
      ['Form starts', f.reg_starts, 'anonymous events', true],
      ['Identified people', f.people, 'distinct, external'],
      ['Registered', f.registered, 'distinct people'],
      ['Confirmed now', f.confirmed, 'latest status'],
      ['Verified visitors', f.visitors, 'admitted + verified']
    ];
    const max = Math.max(...steps.map(s => s[1]), 1);
    const convs = [];
    let html = '<div class="funnel">';
    steps.forEach((s, i) => {
      const w = Math.max(.6, s[1] / max * 100);
      let conv = '';
      if (i > 0 && i !== 2 && steps[i - 1][1]) { const base = i === 5 ? f.registered : steps[i - 1][1]; const r = s[1] / base; convs.push([i, r]); conv = `<b>${pct(r)}</b>`; }
      if (i === 2) conv = '<span title="Anonymous events and identified people are different populations">—</span>';
      html += `<div class="f-step" data-i="${i}"><div class="lbl">${s[0]}<small>${s[2]}</small></div><div><div class="f-bar ${s[3] ? 'anon' : ''} ${w < 22 ? 'narrow' : ''}" style="width:${w}%"><span>${num(s[1])}</span></div></div><div class="f-conv">${conv}</div></div>`;
      if (i === 1) html += '<div class="f-gap" aria-hidden="true"></div>';
    });
    html += '</div>';
    const identified = convs.filter(c => c[0] >= 3 && c[1] > 0);
    const worst = identified.sort((a, b) => a[1] - b[1])[0];
    html += `<p class="f-note">Visitors ÷ registered = show rate. ${f.visitors ? '' : 'No verified admissions exist before the event opens on 12 Apr.'} Striped bars are anonymous event counts, so they are not comparable to people.</p>`;
    $('[data-funnel]').innerHTML = html;
    if (worst) { const el = $(`[data-funnel] .f-step[data-i="${worst[0]}"] .f-conv`); el && el.classList.add('worst'); }

    // last 7 days
    const back = new Date(snap.date + 'T00:00:00Z'); back.setUTCDate(back.getUTCDate() - 7);
    const prevDate = back.toISOString() < ev.history_start ? ev.history_start : back.toISOString().slice(0, 10);
    const prev = Engine.snapshot(prevDate);
    $('[data-delta-label]').textContent = `${fmtDate(prevDate)} → ${fmtDate(snap.date)}`;
    const d = (a, b, money) => { const x = a - b; return `<b class="${x > 0 ? 'up' : x < 0 ? 'down' : ''}">${x > 0 ? '+' : ''}${money ? inr(x) : num(x)}</b>`; };
    const recs = Engine.recommend();
    const top = recs.filter(r => r.verdict === 'stop' || r.verdict === 'change').sort((a, b) => (b.ratio || 0) - (a.ratio || 0))[0];
    const best = recs.filter(r => r.verdict === 'scale').sort((a, b) => (a.ratio || 9) - (b.ratio || 9))[0];
    $('[data-delta]').innerHTML = `<div class="deltas">
      <div class="delta"><span>New identified people</span>${d(f.people, prev.funnel.people)}</div>
      <div class="delta"><span>New registrations</span>${d(f.registered, prev.funnel.registered)}</div>
      <div class="delta"><span>Net change in confirmed</span>${d(f.confirmed, prev.funnel.confirmed)}</div>
      <div class="delta"><span>New verified visitors</span>${d(f.visitors, prev.funnel.visitors)}</div>
      <div class="delta"><span>Spend</span>${d(snap.spend, prev.spend, true)}</div></div>
      ${(() => {
        const dr = Engine.changeDrivers(snap.date, 7), movers = dr.rows.filter(r => r.d_registered || r.d_spend).slice(0, 3);
        if (!movers.length) return '';
        const pp = dr.previous_period_registered, cur = dr.totals.d_registered;
        return `<div class="drivers-box"><strong>What drove it</strong>${pp ? `<span class="wow ${cur >= pp ? 'up' : 'down'}">${cur >= pp ? 'Up' : 'Down'} ${num(Math.abs(cur - pp))} registrations vs the 7 days before (${num(pp)})</span>` : ''}
          ${movers.map(r => `<div class="mover"><span>${esc(r.name)}</span><span class="mv-bar"><i style="width:${Math.min(100, Math.abs(r.d_registered) / Math.max(1, Math.abs(movers[0].d_registered)) * 100)}%"></i></span><b>${r.d_registered >= 0 ? '+' : ''}${num(r.d_registered)} reg</b><em>${pct(cur ? r.d_registered / cur : null)} of change · ${inr(r.d_spend)}</em></div>`).join('')}</div>`;
      })()}
      ${top ? `<div class="callout"><strong>Biggest drag: ${esc(top.name)} (${top.verdict})</strong>${esc(top.why[0])}. <a href="#" data-ask-about="${top.id}">Ask the copilot why →</a></div>` : ''}
      ${best ? `<div class="callout" style="background:var(--teal-soft);border-color:#a9e3df"><strong>Best lever: ${esc(best.name)} (scale)</strong>${esc(best.why[0])}.</div>` : ''}
      ${pre ? `<p class="f-note">* ${esc(proj.note)}</p>` : ''}`;

    // trend
    renderTrend();

    // scorecard
    const recMap = Object.fromEntries(recs.map(r => [r.id, r]));
    const cols = [['name', 'Campaign'], ['status', 'Status'], ['spend', 'Spend'], ['people', 'People'], ['registered', 'Registered'], ['reg_rate', 'Reg. rate'], ['visitors', 'Visitors'], ['show_rate', 'Show rate'], ['cpr', '₹ / reg'], ['cpv', '₹ / visitor'], ['verdict', 'Verdict']];
    const rows = snap.campaigns.slice().sort((a, b) => {
      const va = sortKey === 'verdict' ? (recMap[a.id] || {}).verdict || '' : a[sortKey], vb = sortKey === 'verdict' ? (recMap[b.id] || {}).verdict || '' : b[sortKey];
      if (va == null) return 1; if (vb == null) return -1;
      return (va > vb ? 1 : va < vb ? -1 : 0) * sortDir;
    });
    const fmt = (k, r) => k === 'spend' || k === 'cpr' || k === 'cpv' ? inr(r[k]) : /rate/.test(k) ? pct(r[k]) : num(r[k]);
    $('[data-score]').innerHTML = `<thead><tr>${cols.map(([k, l]) => `<th scope="col" data-sort="${k}" ${k === sortKey ? `aria-sort="${sortDir > 0 ? 'ascending' : 'descending'}"` : ''} tabindex="0">${l}</th>`).join('')}</tr></thead><tbody>` +
      rows.map(r => { const rc = recMap[r.id]; return `<tr data-camp="${r.id}" tabindex="0" title="${rc ? esc(rc.why.join('; ')) : ''}"><td><span class="nm">${esc(r.name)}</span><span class="ow">${esc(r.id)} · ${esc(r.owner)}</span></td><td><span class="st ${r.status}">${r.status}</span></td>` +
        cols.slice(2, -1).map(([k]) => `<td>${fmt(k, r)}</td>`).join('') + `<td>${rc ? `<span class="verdict v-${rc.verdict}">${rc.verdict}</span>` : '—'}</td></tr>`; }).join('') +
      `<tr class="unattr"><td>Unattributed walk-ins</td><td></td><td>—</td><td>${num(snap.unattributed.people)}</td><td>${num(snap.unattributed.registered)}</td><td>—</td><td>${num(snap.unattributed.visitors)}</td><td>—</td><td>—</td><td>—</td><td></td></tr></tbody>`;

    renderRealloc();
    renderInsights(snap);
    renderRecent();
    renderLive();
  }

  function renderInsights(snap) {
    const host = $('[data-insights]'); if (!host) return;
    const f = snap.funnel, t = snap.target, recs = Engine.recommend(), proj = Engine.projection();
    const by = Object.fromEntries(snap.campaigns.map(r => [r.id, r]));
    const items = [];
    const post = f.visitors > 0;
    if (post) { const gap = f.visitors - t.visitor_goal; items.push({ tone: gap >= 0 ? 'good' : 'bad', title: gap >= 0 ? `Beat the visitor goal by ${num(gap)}` : `Missed the visitor goal by ${num(-gap)}`, body: `${num(f.visitors)} verified vs ${num(t.visitor_goal)} (${t.version}).`, q: 'How are we doing vs targets?' }); }
    else if (proj.mode === 'projection') { const gap = proj.registered - t.registration_goal; items.push({ tone: gap >= 0 ? 'good' : 'bad', title: gap >= 0 ? `On pace to beat the registration goal by ${num(gap)}` : `On pace to miss the registration goal by ${num(-gap)}`, body: `Projected ${num(proj.registered)} vs ${num(t.registration_goal)} at ${proj.perDay.toFixed(1)}/day (assumption-based).`, q: 'Will we hit the registration goal?' }); }
    const weak = recs.filter(r => r.verdict === 'stop' || r.verdict === 'change');
    if (weak.length) {
      const sp = weak.reduce((a, r) => a + by[r.id].spend, 0) / (snap.spend || 1);
      const out = weak.reduce((a, r) => a + (post ? by[r.id].visitors : by[r.id].registered), 0) / ((post ? f.visitors - snap.unattributed.visitors : f.registered) || 1);
      items.push({ tone: 'bad', title: `${weak.map(r => r.name).join(' & ')} ${weak.length > 1 ? 'need' : 'needs'} to change`, body: `${pct(sp)} of spend buys only ${pct(out)} of ${post ? 'attributed visitors' : 'registrations'}.`, q: `Why is ${weak[0].name} underperforming?` });
    }
    const scale = recs.filter(r => r.verdict === 'scale');
    if (scale.length) items.push({ tone: 'good', title: `Scale candidates: ${scale.map(r => r.name).join(', ')}`, body: 'Unit cost at or below 0.85x the median with no registration leak.', q: 'Which campaigns should we scale or stop?' });
    const cr = f.registered ? snap.status.cancelled / f.registered : 0;
    items.push({ tone: cr > 0.08 ? 'bad' : 'neutral', title: `Cancellations at ${pct(cr)} of registrations`, body: `${num(snap.status.cancelled)} currently cancelled, ${num(snap.status.waitlisted)} waitlisted.`, q: 'What is the cancellation rate by campaign?' });
    if (snap.walkins) items.push({ tone: 'neutral', title: `${num(snap.walkins)} walk-ins are unattributed`, body: 'Their acquisition cost is unknown, not zero, so they are excluded from campaign unit costs.', q: 'Which campaigns brought the verified visitors?' });
    const b = Engine.changeDrivers(snap.date, 7);
    if (b.rows[0] && b.rows[0].d_registered) items.push({ tone: 'neutral', title: `${b.rows[0].name} drove the last 7 days`, body: `+${num(b.rows[0].d_registered)} of +${num(b.totals.d_registered)} registrations since ${fmtDate(b.from)}.`, q: 'What drove the change in registrations this week?' });
    host.innerHTML = items.map(i => `<div class="ins ${i.tone}"><div><strong>${esc(i.title)}</strong><p>${esc(i.body)}</p></div><button class="btn small ghost" type="button" data-askq="${esc(i.q)}">Ask why</button></div>`).join('');
  }
  document.addEventListener('click', e => { const b = e.target.closest('[data-askq]'); if (b) { openCopilot(); ask(b.dataset.askq); } });
  function renderRecent() {
    const host = $('[data-recent]'); if (!host) return;
    const a = Engine.state.audit.slice(0, 5);
    host.innerHTML = a.length ? a.map(x => `<li>${esc(x.what)}<time>${new Date(x.at).toLocaleString('en-IN')}</time></li>`).join('') : '<li class="empty">No edits yet. Change a budget, apply a decision or confirm a copilot task, and it will show here and flow into every number.</li>';
  }

  function renderRealloc() {
    const host = $('[data-realloc]'); if (!host) return;
    const r = Engine.reallocation();
    if (!r) { host.innerHTML = '<p class="empty">No reallocation suggested: there is no campaign marked both "stop" and "scale" with spend at this date.</p>'; return; }
    const cuts = r.moves.filter(m => m.delta < 0), adds = r.moves.filter(m => m.delta > 0);
    const line = m => `<div class="rl"><span>${esc(m.name)}</span><b class="${m.delta < 0 ? 'down' : 'up'}">${m.delta < 0 ? '−' : '+'}${inr(Math.abs(m.delta))}</b><em>${m.effect >= 0 ? '+' : ''}${num(m.effect)} ${r.metric}</em></div>`;
    host.innerHTML = `<div class="rl-grid"><div><h3>Cut 50% from</h3>${cuts.map(line).join('')}</div><div class="rl-arrow" aria-hidden="true">→</div><div><h3>Into (weighted by efficiency)</h3>${adds.map(line).join('')}</div>
      <div class="rl-net"><span>Same budget, net effect</span><b>${r.net >= 0 ? '+' : ''}${num(r.net)}</b><em>${r.metric}</em><button class="btn yellow small" type="button" data-realloc-task>Create a task for this</button></div></div>
      <p class="f-note">Model estimate, not evidence: a diminishing-returns curve (elasticity ${r.elasticity}) on attributed results. Attribution is not causal lift, so test it with a two-week shift before moving everything.</p>`;
    host.querySelector('[data-realloc-task]').onclick = () => {
      Engine.addTask({ title: `Shift ${inr(r.pool)} from ${cuts.map(m => m.name).join(' & ')} into ${adds.map(m => m.name).join(', ')} (2-week test)`, priority: 'high', owner: Engine.campById[cuts[0].id].owner, campaign: cuts[0].id, rationale: `Model: ${r.net >= 0 ? '+' : ''}${num(r.net)} ${r.metric} for the same budget`, source: 'dashboard', _new: true });
      toast('Task created on the board');
    };
  }

  function renderTrend() {
    const cumul = !!($('[data-cumulative]') || {}).checked;
    const acc = arr => { const t = {}; return arr.map(w => { const o = Object.assign({}, w); ['people', 'registered', 'visitors', 'spend', 'sessions', 'clicks', 'cancellations', 'optouts'].forEach(k => { t[k] = (t[k] || 0) + (w[k] || 0); o[k] = t[k]; }); return o; }); };
    const series = cumul ? acc(Engine.series(Engine.state.asOf)) : Engine.series(Engine.state.asOf);
    const all = cumul ? acc(Engine.series(ev.history_end)) : Engine.series(ev.history_end);
    const W = 900, H = 240, P = { l: 44, r: 50, t: 14, b: 26 };
    const n = all.length, bw = (W - P.l - P.r) / n;
    const maxV = Math.max(...all.map(x => x[trendMetric]), 1), maxS = Math.max(...all.map(x => x.spend), 1);
    const y = v => H - P.b - v / maxV * (H - P.t - P.b), ys = v => H - P.b - v / maxS * (H - P.t - P.b);
    let s = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Weekly ${trendMetric} and spend">`;
    [0, .5, 1].forEach(k => { const yy = y(maxV * k); s += `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${yy}" y2="${yy}"/><text class="axis" x="${P.l - 6}" y="${yy + 4}" text-anchor="end">${num(maxV * k)}</text><text class="axis" x="${W - P.r + 6}" y="${ys(maxS * k) + 4}">${maxS * k >= 1000 ? '₹' + Math.round(maxS * k / 1000) + 'k' : '₹0'}</text>`; });
    all.forEach((w, i) => {
      const cur = series[i];
      const v = cur ? cur[trendMetric] : 0;
      const x = P.l + i * bw + bw * .15, h = H - P.b - y(v);
      s += `<rect class="bar-r" x="${x}" y="${y(v)}" width="${bw * .7}" height="${Math.max(0, h)}" rx="3" data-tip="Week of ${fmtDate(w.week)}|${num(v)} ${trendMetric}|${inr(cur ? cur.spend : 0)} spend"/>`;
      if (i % 2 === 0) s += `<text class="axis" x="${x + bw * .35}" y="${H - 8}" text-anchor="middle">${new Date(w.week + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</text>`;
    });
    const pts = series.map((w, i) => `${P.l + i * bw + bw / 2},${ys(w.spend)}`).join(' ');
    s += `<polyline class="spend" points="${pts}"/>`;
    const ei = all.findIndex(w => w.week > ev.starts_at.slice(0, 10)) - 1;
    if (ei > 0) { const x = P.l + ei * bw + bw * ((new Date(ev.starts_at.slice(0, 10)) - new Date(all[ei].week)) / 6048e5); s += `<line class="evline" x1="${x}" x2="${x}" y1="${P.t}" y2="${H - P.b}"/><text class="evlbl" x="${x + 5}" y="${P.t + 10}">Fest</text>`; }
    s += '</svg>';
    $('[data-trend-chart]').innerHTML = s;
    $('[data-trend-name]').textContent = (cumul ? 'cumulative ' : '') + ({ registered: 'registrations', people: 'identified people', visitors: 'verified visitors', clicks: 'clicks (events)', cancellations: 'cancellations', optouts: 'nurture opt-outs' }[trendMetric]);
  }

  function renderLive() {
    const regs = JSON.parse(localStorage.getItem('mayanagri.site.registrations') || '[]');
    if (!regs.length) { $('[data-live]').innerHTML = `<p class="empty">No 2026 passes issued in this browser yet. <a href="index.html#pass">Register on the fest site</a> and they'll appear here by source.</p>`; return; }
    const by = {}; regs.forEach(r => by[r.source] = (by[r.source] || 0) + 1);
    const max = Math.max(...Object.values(by));
    $('[data-live]').innerHTML = `<div class="live-grid"><div class="live-n">${regs.length}<small>passes issued</small></div><div class="hbars">${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="hbar"><span>${esc((Engine.campById[k] || { name: k }).name)}</span><i style="width:${v / max * 100}%"></i><b>${v}</b></div>`).join('')}</div></div>`;
  }

  function renderCampaigns(snap) {
    const recs = Object.fromEntries(Engine.recommend().map(r => [r.id, r]));
    const CH = { ambassadors: 'Ambassadors', paid_social: 'Paid social', creators: 'Creators', college_partners: 'College partners', referrals: 'Referrals', organic: 'Organic', community: 'Community', offline: 'Offline', other: 'Other' };
    // one short reason instead of the full rule trace (the full trace stays in the tooltip)
    const short = (rc, r) => {
      if (!rc) return 'No spend or registrations yet';
      if (rc.verdict === 'scale') return `Cheapest: ${rc.ratio.toFixed(2)}× median cost`;
      if (rc.verdict === 'stop') return `${rc.ratio.toFixed(1)}× median cost, ${pct(r.show_rate != null ? r.show_rate : r.reg_rate)} ${r.show_rate != null ? 'show up' : 'register'}`;
      if (rc.verdict === 'change') return r.optout_rate > 0.15 ? `Opt-outs at ${pct(r.optout_rate)}` : `Only ${pct(r.reg_rate)} of leads register`;
      return 'In line with the median campaign';
    };
    $('[data-camp-list]').innerHTML = snap.campaigns.map(r => {
      const c = Engine.campById[r.id], rc = recs[r.id];
      const v = rc ? rc.verdict : 'none';
      const unit = r.cpv != null ? r.cpv : r.cpr, unitLbl = r.cpv != null ? 'per verified visitor' : 'per registration';
      const ratio = rc && rc.ratio ? rc.ratio : null;
      return `<article class="camp tone-${v}" data-id="${r.id}" title="${rc ? esc(rc.why.join(' · ')) : ''}">
        <header class="camp-band">
          <div class="camp-name"><h3>${esc(r.name)}</h3><span class="id">${r.id} · ${esc(CH[c.channel] || c.channel)} · ${esc(c.owner)}</span></div>
          <span class="badge">${rc ? rc.verdict : 'new'}</span>
        </header>
        <div class="camp-hero">
          <div class="unit"><b>${inr(unit)}</b><span>${unitLbl}</span></div>
          ${ratio != null ? `<div class="vs" role="img" aria-label="${ratio.toFixed(2)} times the median"><div class="vs-track"><i style="width:${Math.min(100, ratio / 3 * 100)}%"></i><em style="left:${100 / 3}%"></em></div><span>${ratio.toFixed(2)}× median</span></div>` : ''}
        </div>
        <dl class="stats">
          <div><dt>Spend</dt><dd>${inr(r.spend)}</dd></div>
          <div><dt>Registered</dt><dd>${num(r.registered)}</dd></div>
          <div><dt>Visitors</dt><dd>${num(r.visitors)}</dd></div>
          <div><dt>Show-up</dt><dd>${pct(r.show_rate)}</dd></div>
        </dl>
        ${[['target_regs', 'registered', 'Registrations'], ['target_visitors', 'visitors', 'Visitors'], ['budget_cap', 'spend', c.plan_simulated ? 'Spend vs plan*' : 'Spend vs plan']].filter(([k]) => c[k]).map(([k, m, l]) => { const p = r[m] / c[k]; return `<div class="tgt"><span>${l}</span><span class="tgt-bar"><i class="${k === 'budget_cap' ? (p > 1 ? 'over' : '') : (p >= 1 ? 'hit' : '')}" style="width:${Math.min(100, p * 100)}%"></i></span><b>${k === 'budget_cap' ? inr(r[m]) + ' / ' + inr(c[k]) : num(r[m]) + ' / ' + num(c[k])}</b></div>`; }).join('')}
        <p class="why">${esc(short(rc, r))}</p>
        <footer class="camp-foot">
          <select data-f="status" aria-label="Status of ${esc(r.name)}" class="st-sel st-${c.status}">${['active', 'scaling', 'testing', 'paused', 'stopped', 'planned'].map(s => `<option ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
          <details class="camp-drill" data-drill="${r.id}"><summary>Funnel &amp; trend</summary><div class="drill-body"></div></details>
          <details class="camp-edit"><summary>Edit</summary>
            <div class="edit">
              <label>Owner<input data-f="owner" value="${esc(c.owner)}" list="owners"></label>
              <label>Planned budget ₹${c.plan_simulated ? ' (simulated)' : ''}<input data-f="budget_cap" type="number" min="0" value="${c.budget_cap || ''}" placeholder="none"></label>
              <label>Target registrations<input data-f="target_regs" type="number" min="0" value="${c.target_regs || ''}" placeholder="none"></label>
              <label>Target visitors<input data-f="target_visitors" type="number" min="0" value="${c.target_visitors || ''}" placeholder="none"></label>
              <label class="full">Notes<textarea data-f="notes" rows="2" placeholder="Context, learnings…">${esc(c.notes || '')}</textarea></label>
            </div>
          </details>
        </footer>
      </article>`;
    }).join('');
  }

  let taskFilter = { owner: '', campaign: '' };
  function renderTasks() {
    const cols = [['todo', 'To do'], ['in_progress', 'In progress'], ['blocked', 'Blocked'], ['done', 'Done']];
    const P = { high: 'P0', medium: 'P1', low: 'P2' };
    const today = Engine.state.asOf;
    const owners = [...new Set(Engine.state.tasks.map(t => t.owner).filter(Boolean).concat(Engine.camps.map(c => c.owner)))].sort();
    const all = Engine.state.tasks.filter(t => (!taskFilter.owner || t.owner === taskFilter.owner) && (!taskFilter.campaign || t.campaign === taskFilter.campaign));
    const aiCount = all.filter(t => t.source === 'copilot' || t.source === 'decisions' || t.source === 'dashboard').length;
    const over = all.filter(t => t.status !== 'done' && t.due && t.due < today).length;
    $('[data-task-filters]').innerHTML = `<label>Owner<select data-tf="owner"><option value="">All</option>${owners.map(o => `<option ${taskFilter.owner === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>
      <label>Campaign<select data-tf="campaign"><option value="">All</option>${Engine.camps.map(c => `<option value="${c.id}" ${taskFilter.campaign === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <p class="tf-sum"><b>${all.length}</b> tasks · <b>${aiCount}</b> from the copilot or decision engine · <b class="${over ? 'bad' : ''}">${over}</b> overdue as of ${fmtDate(today)}</p>`;
    $('[data-board]').innerHTML = cols.map(([k, l]) => {
      const ts = all.filter(t => t.status === k).sort((a, b) => (a.priority === 'high' ? 0 : a.priority === 'medium' ? 1 : 2) - (b.priority === 'high' ? 0 : b.priority === 'medium' ? 1 : 2));
      return `<div class="col" data-col="${k}"><h2>${l} <span>${ts.length}</span></h2>${ts.map(t => {
        const c = t.campaign && Engine.campById[t.campaign];
        const od = t.status !== 'done' && t.due && t.due < today;
        return `<div class="card ${t._new ? 'new' : ''}" draggable="true" data-task="${t.id}">
          <div class="t" data-edit-title title="Double-click to edit">${esc(t.title)}</div>
          <div class="tags"><span class="tag ${t.priority}">${P[t.priority] || t.priority}</span>${c ? `<span class="tag">${esc(c.name)}</span>` : ''}${t.owner ? `<span class="tag">${esc(t.owner)}</span>` : ''}${t.due ? `<span class="tag ${od ? 'overdue' : ''}">${od ? 'overdue · ' : 'due '}${fmtDate(t.due)}</span>` : ''}${t.source === 'copilot' ? '<span class="tag ai">from copilot</span>' : t.source === 'decisions' || t.source === 'dashboard' ? '<span class="tag ai">from decision engine</span>' : ''}</div>
          ${t.rationale ? `<p class="rat">${esc(t.rationale)}</p>` : ''}
          <div class="ctrl"><select data-status aria-label="Status">${cols.map(([v, n]) => `<option value="${v}" ${t.status === v ? 'selected' : ''}>${n}</option>`).join('')}</select><button type="button" data-del aria-label="Delete task">Delete</button></div>
        </div>`;
      }).join('') || '<p class="empty col-empty">Nothing here.</p>'}</div>`;
    }).join('');
    Engine.state.tasks.forEach(t => delete t._new);
  }
  document.addEventListener('change', e => { const f = e.target.closest('[data-tf]'); if (f) { taskFilter[f.dataset.tf] = f.value; renderTasks(); } });

  let deCamp = 'C02';
  function renderDataExtras() {
    const q = Engine.dataQuality();
    $('[data-dq-origin]').innerHTML = `Source: <b>${esc(q.origin)}</b> · as of ${fmtDate(q.as_of)}`;
    const types = Object.entries(q.person_types).map(([k, v]) => `${k} ${num(v)}`).join(' · ');
    const ck = Object.entries(q.checkins).map(([k, v]) => `${k} ${num(v)}`).join(' · ');
    const dup = Object.entries(q.duplicates_removed).filter(([, v]) => v).map(([k, v]) => `${k} −${v}`).join(' · ') || 'none';
    $('[data-dq]').innerHTML = `<dl class="facts dq">
        <div><dt>Person types</dt><dd>${types}</dd></div>
        <div><dt>Check-in records</dt><dd>${ck}</dd></div>
        <div><dt>Distinct admitted people (all types)</dt><dd>${num(q.admitted_people_all_types)}, of whom ${num(q.admitted_more_than_once)} were admitted more than once (counted once)</dd></div>
        <div><dt>Excluded admissions</dt><dd>${num(q.non_external_admissions_excluded)} internal / staff / test · ${num(q.manual_checkins)} manual check-ins kept when verified</dd></div>
        <div><dt>Import duplicates removed</dt><dd>${dup}</dd></div>
        <div><dt>Vendor credits (netted from spend)</dt><dd>${q.vendor_credits.map(c => `${c.campaign} ${inr(c.amount)} (${c.date})`).join(' · ') || 'none'}</dd></div>
        <div><dt>Integrity</dt><dd>${num(q.orphan_registrations)} orphan registrations · ${num(q.registrations_without_history)} registrations without status history · ${num(q.edited_daily_records)} edited daily records</dd></div>
        <div><dt>Table sizes</dt><dd>${Object.entries(q.table_sizes).map(([k, v]) => `${k} ${num(v)}`).join(' · ')}</dd></div>
      </dl>
      <ul class="rules-mini"><li>Impressions, clicks, reach and sessions are anonymous events: summing them never gives unique people.</li><li>Attribution is the recorded acquisition source, a relationship rather than proof of incremental lift.</li><li>Walk-ins have no campaign; their cost is unknown, not zero.</li></ul>`;
    const fa = $('[data-form="assumptions"]'), A = Engine.state.assumptions;
    ['showRate', 'walkinShare', 'runRateDays'].forEach(k => { if (document.activeElement !== fa[k]) fa[k].value = A[k]; });
    // daily record editor
    const sel = $('[data-de-camp]');
    sel.innerHTML = Engine.camps.filter(c => Engine.src.daily.some(r => r[1] === c.id)).map(c => `<option value="${c.id}" ${c.id === deCamp ? 'selected' : ''}>${esc(c.id + ' · ' + c.name)}</option>`).join('');
    const ed = Engine.state.dailyEdits || {};
    const rows = Engine.src.daily.filter(r => r[1] === deCamp && r[0] <= Engine.state.asOf).sort((a, b) => a[0] < b[0] ? 1 : -1).slice(0, 40);
    const F = [['impressions', 2], ['clicks', 3], ['sessions', 5], ['reg_starts', 6], ['spend', 7]];
    $('[data-de]').innerHTML = `<thead><tr><th>Date</th>${F.map(([k]) => `<th>${k === 'reg_starts' ? 'form starts' : k === 'spend' ? 'spend ₹' : k}</th>`).join('')}<th></th></tr></thead><tbody>${rows.map(r => {
      const e = ed[r[0] + '|' + r[1]] || {};
      return `<tr class="${Object.keys(e).length ? 'edited' : ''}"><td>${r[0]}</td>${F.map(([k, i]) => `<td><input class="pin" type="number" data-de-f="${k}" data-de-d="${r[0]}" value="${e[k] ?? r[i]}" aria-label="${k} on ${r[0]}" title="source value ${r[i]}"></td>`).join('')}<td>${Object.keys(e).length ? `<button class="btn ghost small" type="button" data-de-reset="${r[0]}">Revert</button>` : ''}</td></tr>`;
    }).join('') || '<tr><td colspan="7" class="empty">No records on or before this date.</td></tr>'}</tbody>`;
  }
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.matches('[data-de-camp]')) { deCamp = t.value; renderDataExtras(); return; }
    if (t.matches('[data-de-f]')) { const v = parseFloat(t.value); if (isNaN(v)) { t.setAttribute('aria-invalid', 'true'); return; } Engine.editDaily(t.dataset.deD, deCamp, { [t.dataset.deF]: v }); toast(`Saved ${t.dataset.deF} for ${deCamp} on ${t.dataset.deD}. Analytics updated.`); }
  });
  document.addEventListener('click', e => { const b = e.target.closest('[data-de-reset]'); if (b) Engine.clearDailyEdit(b.dataset.deReset, deCamp); });
  $('[data-form="assumptions"]').addEventListener('submit', e => {
    e.preventDefault(); const f = e.target;
    Engine.state.assumptions = { showRate: +f.showRate.value, walkinShare: +f.walkinShare.value, runRateDays: +f.runRateDays.value };
    Engine.save(`Projection assumptions: show-up ${f.showRate.value}, walk-ins ${f.walkinShare.value}, window ${f.runRateDays.value}d`);
    $('.form-msg', f).textContent = 'Saved. Pre-event projections now use these assumptions.';
  });

  function renderDataForms() {
    renderDataExtras();
    const t = Engine.targetsAt(Engine.state.asOf), f = $('[data-form="targets"]');
    $('[data-target-version]').innerHTML = `Editing <b>${esc(t.version)}</b> (in force on ${fmtDate(Engine.state.asOf)})${t.overridden ? ' · <span class="bad">edited</span>' : ''}. Goals and budget flow into the KPI bars, pacing, projections and the copilot.`;
    ['people_goal', 'registration_goal', 'visitor_goal', 'budget_inr'].forEach(k => { if (document.activeElement !== f[k]) f[k].value = t[k]; });
    const im = Engine.state.imports || {};
    $('[data-imports]').innerHTML = Object.keys(im).length ? Object.entries(im).map(([k, v]) => `<li><b>${esc(k)}</b> replaced: ${num(v.rows)} rows, ${num(v.duplicates_removed)} duplicates removed · ${new Date(v.at).toLocaleString('en-IN')} <button type="button" class="btn ghost small" data-restore="${esc(k)}">Restore original</button></li>`).join('') : '<li class="empty">All tables are the original dataset.</li>';
  }
  $('[data-form="targets"]').addEventListener('submit', e => {
    e.preventDefault(); const f = e.target, t = Engine.targetsAt(Engine.state.asOf);
    const o = {}; ['people_goal', 'registration_goal', 'visitor_goal', 'budget_inr'].forEach(k => o[k] = +f[k].value);
    Engine.state.targetOverrides = Object.assign({}, Engine.state.targetOverrides, { [t.version]: o });
    Engine.save(`Targets edited (${t.version}): people ${o.people_goal}, registrations ${o.registration_goal}, visitors ${o.visitor_goal}, budget ₹${o.budget_inr}`);
    $('.form-msg', f).textContent = 'Saved. Every view and the copilot now use these targets.';
  });
  $('[data-target-restore]').addEventListener('click', () => {
    const t = Engine.targetsAt(Engine.state.asOf), o = Object.assign({}, Engine.state.targetOverrides); delete o[t.version];
    Engine.state.targetOverrides = o; Engine.save(`Targets restored to source (${t.version})`);
  });
  $('[data-form="import"]').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, msg = $('.form-msg', f), file = f.file.files[0];
    if (!file) return;
    try {
      if (f.table.value === 'workbook' || /\.xlsx$/i.test(file.name)) {
        msg.className = 'form-msg'; msg.textContent = 'Reading the workbook… (a few seconds)';
        const r = await Engine.importWorkbook(await file.arrayBuffer(), file.name);
        msg.textContent = `Loaded ${file.name}: ${num(r.counts.people)} people, ${num(r.counts.registrations)} registrations, ${num(r.counts.checkins)} check-ins, ${num(r.counts.daily)} daily rows (duplicates removed: ${Object.entries(r.dupes).filter(([, v]) => v).map(([k, v]) => k + ' ' + v).join(', ') || 'none'}). ${r.persisted ? 'Saved in this browser.' : 'Too large to persist: session only.'}`;
        f.reset(); location.reload(); return;
      }
      const r = Engine.importCSV(f.table.value, await file.text());
      msg.className = 'form-msg'; msg.textContent = `Loaded ${num(r.rows)} rows (${num(r.removed)} duplicate IDs removed). ${Engine.src.import_note || 'Saved in this browser.'}`;
      f.reset();
    } catch (err) { msg.className = 'form-msg err'; msg.textContent = `Couldn't load it: ${err.message}`; }
  });
  document.addEventListener('click', e => { const b = e.target.closest('[data-restore]'); if (b && confirm(`Restore the original ${b.dataset.restore} table? The page will reload.`)) Engine.restoreSource(b.dataset.restore); });

  function renderData() {
    renderDataForms();
    const s = Engine.src, dup = s.import_duplicates_removed;
    $('[data-rules]').innerHTML = `
      <h2>Source</h2><p><span class="fact">Fact:</span> ${esc(s.event.name)} attendee dataset (synthetic), records ${s.history_start || s.event.history_start} → ${s.event.history_end}; event ${fmtDate(s.event.starts_at.slice(0, 10))}–${fmtDate(s.event.ends_at.slice(0, 10))}. In this prototype it stands in for Mayanagri's previous edition.</p>
      <h2>Cleaning</h2><ul><li>Import copies removed by stable ID: ${Object.entries(dup).map(([k, v]) => `${k} ${v}`).join(', ')}.</li><li>Goals count <b>external</b> people only; internal, staff and test identities are excluded.</li><li>Status = latest history version at or before the selected day's end (IST). Nothing later leaks into an earlier snapshot.</li><li>Verified visitor = distinct external person with an <b>admitted + verified</b> check-in (scanner or manual). Denied and pending/unverified are excluded.</li><li>Spend is net of vendor credits (negative rows) and sums by posting date.</li></ul>
      <h2>Definitions</h2><ul><li><b>Identified people</b>: by fixed first-source campaign; walk-ins are unattributed.</li><li><b>Registered</b>: attributed to the registration's recorded acquisition campaign.</li><li><b>Reg. rate</b> = registered ÷ identified people · <b>Show rate</b> = verified visitors ÷ registered · <b>₹/reg</b>, <b>₹/visitor</b> = spend ÷ count.</li><li>Impressions, clicks, sessions and form starts are anonymous events, never people; summed reach is not unique reach.</li></ul>
      <h2>Verdict rules (scale / change / stop)</h2><ul><li>Unit cost = ₹ per verified visitor after the event, otherwise ₹ per registration, compared with the median campaign.</li><li><b>Scale</b> ≤ 0.85× median with no registration leak · <b>Stop</b> ≥ 2.5× median · <b>Change</b> ≥ 1.4× median, reg. rate < 0.85× median, or opt-out > 15%.</li></ul>
      <h2>Assumptions</h2><ul><li><span class="assume">Assumption:</span> the pre-event projection uses the last 14 days' registration pace and a 73% registered → verified show rate (benchmark).</li><li><span class="assume">Assumption:</span> attribution is a source relationship, not causal lift; "scale" means "best observed efficiency", not guaranteed incremental visitors.</li><li>Team edits (logged activity, new campaigns, caps, statuses, tasks) are layered on top of the source and never overwrite it.</li></ul>`;
    $('[data-audit]').innerHTML = Engine.state.audit.length ? Engine.state.audit.map(a => `<li>${esc(a.what)}<time>${new Date(a.at).toLocaleString('en-IN')}</time></li>`).join('') : '<li class="empty">No changes yet.</li>';
  }

  /* ---------- interactions ---------- */
  document.addEventListener('click', e => {
    const t = e.target;
    const th = t.closest('th[data-sort]');
    if (th) { const k = th.dataset.sort; sortDir = sortKey === k ? -sortDir : 1; sortKey = k; render(); return; }
    const tr = t.closest('tr[data-camp]');
    if (tr) { location.hash = '#campaigns'; setTimeout(() => { const el = $(`.camp[data-id="${tr.dataset.camp}"]`); if (el) { el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }); el.classList.add('flash'); } }, 60); return; }
    if (t.matches && t.matches('[data-cumulative]')) { renderTrend(); return; }
    const seg = t.closest('[data-trend]');
    if (seg) { trendMetric = seg.dataset.trend; $$('[data-trend]').forEach(b => b.setAttribute('aria-checked', String(b === seg))); renderTrend(); return; }
    const about = t.closest('[data-ask-about]');
    if (about) { e.preventDefault(); openCopilot(); ask(`Why is ${Engine.campById[about.dataset.askAbout].name} underperforming and what should we do?`); return; }
    if (t.closest('[data-del]')) { const id = t.closest('[data-task]').dataset.task; const task = Engine.state.tasks.find(x => x.id === id); Engine.deleteTask(id); toast('Task deleted', () => { Engine.state.tasks.unshift(task); Engine.save('Restored task: ' + task.title); }); return; }
    if (t.closest('[data-export]')) { const blob = new Blob([JSON.stringify(Engine.state, null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'mayanagri-growth-state.json'; a.click(); return; }
    if (t.closest('[data-reset]')) { if (confirm('Reset every edit, task and chat back to the original dataset? This cannot be undone.')) { Engine.reset(); Copilot.resetContext(); $('[data-log]').innerHTML = ''; greet(); } return; }
    if (t.closest('[data-open]')) { const f = document.getElementById(t.closest('[data-open]').dataset.open); f.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); f.querySelector('input').focus(); return; }
  });
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('th[data-sort], tr[data-camp]')) { e.preventDefault(); e.target.click(); } });

  // per-campaign funnel & trend drill-down (rendered when opened)
  document.addEventListener('toggle', e => {
    const d = e.target; if (!d.matches || !d.matches('.camp-drill') || !d.open) return;
    const id = d.dataset.drill, r = Engine.snapshot().campaigns.find(x => x.id === id), ser = Engine.series(Engine.state.asOf, id);
    const steps = [['Sessions', r.sessions], ['Form starts', r.reg_starts], ['Identified', r.people], ['Registered', r.registered], ['Confirmed', r.confirmed], ['Visitors', r.visitors]];
    const mx = Math.max(...steps.map(x => x[1]), 1), my = Math.max(...ser.map(w => w.registered), 1);
    d.querySelector('.drill-body').innerHTML = `<div class="mini-funnel">${steps.map(([l, v], i) => `<div><span>${l}</span><i style="width:${Math.max(2, v / mx * 100)}%" class="${i < 2 ? 'anon' : ''}"></i><b>${num(v)}</b></div>`).join('')}</div>
      <div class="spark-bars" role="img" aria-label="Weekly registrations">${ser.map(w => `<i style="height:${w.registered / my * 100}%" data-tip="Week of ${fmtDate(w.week)}|${num(w.registered)} registrations · ${inr(w.spend)} spend"></i>`).join('')}</div>
      <p class="f-note">Weekly registrations to ${fmtDate(Engine.state.asOf)}. Striped stages are anonymous events.</p>`;
  }, true);

  // campaign inline edits
  $('[data-camp-list]').addEventListener('change', e => {
    const f = e.target.dataset.f; if (!f) return;
    const id = e.target.closest('.camp').dataset.id;
    let v = e.target.value; if (['budget_cap', 'target_regs', 'target_visitors'].includes(f)) v = v ? +v : null;
    Engine.updateCampaign(id, { [f]: v });
    toast(`Saved ${f.replace('_', ' ')} for ${id}`);
  });

  // forms
  $('[data-form="activity"]').addEventListener('submit', e => {
    e.preventDefault(); const f = e.target, msg = $('.form-msg', f);
    const a = Object.fromEntries(new FormData(f));
    if (!a.date || a.spend === '') { msg.className = 'form-msg err'; msg.textContent = 'Date and spend are required.'; return; }
    ['spend', 'impressions', 'clicks', 'sessions', 'reg_starts'].forEach(k => a[k] = +a[k] || 0);
    Engine.logActivity(a);
    msg.className = 'form-msg'; msg.textContent = `Logged ${inr(a.spend)} for ${a.campaign} on ${fmtDate(a.date)}. ${a.date > Engine.state.asOf ? 'It is after the as-of date, so it appears once you move the timeline past it.' : 'Analytics updated.'}`;
    f.reset();
  });
  $('[data-form="campaign"]').addEventListener('submit', e => {
    e.preventDefault(); const f = e.target;
    const c = Object.fromEntries(new FormData(f)); c.budget_cap = c.budget_cap ? +c.budget_cap : null;
    const id = Engine.addCampaign(c);
    $('.form-msg', f).textContent = `Created ${id}. It now appears in the scorecard, task menus and the copilot.`;
    f.reset();
  });
  $('[data-form="task"]').addEventListener('submit', e => {
    e.preventDefault(); const f = e.target;
    const t = Object.fromEntries(new FormData(f));
    const task = Engine.addTask(Object.assign(t, { _new: true })); void task;
    f.reset();
  });

  // tasks board: status select, drag & drop, title edit
  const board = $('[data-board]');
  board.addEventListener('change', e => { if (e.target.matches('[data-status]')) Engine.updateTask(e.target.closest('[data-task]').dataset.task, { status: e.target.value }); });
  board.addEventListener('dragstart', e => { const c = e.target.closest('[data-task]'); if (!c) return; c.classList.add('dragging'); e.dataTransfer.setData('text/plain', c.dataset.task); });
  board.addEventListener('dragend', e => { const c = e.target.closest('[data-task]'); c && c.classList.remove('dragging'); $$('.col', board).forEach(x => x.classList.remove('drop')); });
  board.addEventListener('dragover', e => { const col = e.target.closest('.col'); if (!col) return; e.preventDefault(); $$('.col', board).forEach(x => x.classList.toggle('drop', x === col)); });
  board.addEventListener('drop', e => { const col = e.target.closest('.col'); if (!col) return; e.preventDefault(); Engine.updateTask(e.dataTransfer.getData('text/plain'), { status: col.dataset.col }); });
  board.addEventListener('dblclick', e => {
    const el = e.target.closest('[data-edit-title]'); if (!el) return;
    el.contentEditable = 'true'; el.focus();
    const done = () => { el.contentEditable = 'false'; const id = el.closest('[data-task]').dataset.task; const v = el.textContent.trim(); if (v) Engine.updateTask(id, { title: v }); el.removeEventListener('blur', done); };
    el.addEventListener('blur', done);
    el.addEventListener('keydown', k => { if (k.key === 'Enter') { k.preventDefault(); el.blur(); } });
  });

  // tooltips for chart bars
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; document.body.appendChild(tip);
  document.addEventListener('pointermove', e => {
    const r = e.target.closest && e.target.closest('[data-tip]');
    if (!r) { tip.hidden = true; return; }
    tip.hidden = false; tip.innerHTML = r.dataset.tip.split('|').map((x, i) => i ? esc(x) : `<b>${esc(x)}</b>`).join('<br>');
    tip.style.left = (e.clientX + 14) + 'px'; tip.style.top = (e.clientY - 10) + 'px';
  });

  let toastT;
  function toast(text, undo) {
    const t = $('.toast'); t.hidden = false;
    t.innerHTML = esc(text) + (undo ? ' <button type="button">Undo</button>' : '');
    if (undo) t.querySelector('button').onclick = () => { undo(); t.hidden = true; };
    clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 4000);
  }

  /* ---------- copilot UI ---------- */
  const shell = $('.shell'), cpBtn = $('.btn-copilot'), log = $('[data-log]');
  function openCopilot() { shell.classList.remove('cp-closed'); cpBtn.setAttribute('aria-expanded', 'true'); }
  if (innerWidth <= 1060) { shell.classList.add('cp-closed'); cpBtn.setAttribute('aria-expanded', 'false'); }
  cpBtn.addEventListener('click', () => { const open = shell.classList.toggle('cp-closed'); cpBtn.setAttribute('aria-expanded', String(!open)); if (!open) $('#q').focus(); });
  $('[data-settings]').addEventListener('click', () => { const f = $('[data-settings-form]'); f.hidden = !f.hidden; f.key.value = Engine.state.settings.geminiKey || ''; f.model.value = Engine.state.settings.model || 'gemini-2.5-flash'; f.useServer.checked = Engine.state.settings.useServer !== false; Copilot.serverStatus(true).then(renderMode); });
  $('[data-settings-form]').addEventListener('submit', e => { e.preventDefault(); const f = e.target; Engine.state.settings = { geminiKey: f.key.value.trim(), model: f.model.value, useServer: f.useServer.checked }; Engine.save('Copilot settings updated'); f.hidden = true; renderMode().then(m => toast(m === 'offline' ? 'Using the offline analyst' : 'Gemini enabled')); });
  // live mode badge: which brain answers the next question
  async function renderMode() {
    const m = await Copilot.mode(), s = await Copilot.serverStatus();
    const el = $('[data-mode]'); if (!el) return m;
    el.innerHTML = m === 'gemini-server' ? `<b>Gemini</b> (server, ${esc(s.model || '')}) · live data tools · falls back to offline`
      : m === 'gemini-key' ? `<b>Gemini</b> (your key, ${esc(Engine.state.settings.model || 'gemini-2.5-flash')}) · live data tools · falls back to offline`
      : `<b>Offline analyst</b> · computed from live data${s.available ? '' : ' · server Gemini not configured'}`;
    el.dataset.engine = m;
    return m;
  }
  $('[data-clear-chat]').addEventListener('click', () => { Engine.state.chat = []; Copilot.resetContext(); Engine.save(); log.innerHTML = ''; greet(); });

  function md(s) {
    const lines = esc(s).split('\n'); let out = '', list = null;
    const inline = t => t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/`(.+?)`/g, '<code>$1</code>');
    for (const l of lines) {
      const hd = l.match(/^\s*#{1,4}\s+(.*)/);
      if (hd) { if (list) { out += `</${list}>`; list = null; } out += `<h4 class="md-h">${inline(hd[1])}</h4>`; continue; }
      const ul = l.match(/^\s*[-•*]\s+(.*)/), ol = l.match(/^\s*\d+\.\s+(.*)/);
      if (ul || ol) { const tag = ul ? 'ul' : 'ol'; if (list !== tag) { if (list) out += `</${list}>`; out += `<${tag}>`; list = tag; } out += `<li>${inline((ul || ol)[1])}</li>`; continue; }
      if (list) { out += `</${list}>`; list = null; }
      if (l.trim()) out += `<p>${inline(l)}</p>`;
    }
    if (list) out += `</${list}>`;
    return out;
  }
  function addMsg(role, text, extra = {}) {
    const el = document.createElement('div');
    el.className = 'msg ' + role;
    const calls = extra.calls || (extra.tools || []).map(n => ({ name: n }));
    const audit = calls.length ? `<details class="ground"><summary>Grounded in ${calls.length} data call${calls.length > 1 ? 's' : ''} · ${extra.engine === 'gemini-server' ? 'Gemini (server)' : extra.engine === 'gemini-key' ? 'Gemini (your key)' : extra.fallback ? 'offline analyst (fallback)' : 'offline analyst'} · as of ${fmtDate(extra.asOf || Engine.state.asOf)}</summary>${calls.map(c => `<div class="gc"><b>${esc(c.name)}</b>(${esc(JSON.stringify(c.args || {}))})${c.result !== undefined ? `<pre>${esc(JSON.stringify(c.result, null, 1).slice(0, 900))}${JSON.stringify(c.result).length > 900 ? '\n…' : ''}</pre>` : ''}</div>`).join('')}</details>` : '';
    el.innerHTML = role === 'user' ? esc(text) : md(text) + audit;
    log.appendChild(el);
    (extra.proposals || []).forEach(p => log.appendChild(proposalCard(p)));
    log.scrollTop = log.scrollHeight;
    return el;
  }
  function proposalCard(p) {
    const el = document.createElement('div'); el.className = 'proposal';
    if (p.kind === 'task') {
      el.innerHTML = `<h4>Proposed task · needs your OK</h4><input aria-label="Task title" data-p="title" value="${esc(p.title)}">
        <div class="pf"><input aria-label="Owner" data-p="owner" value="${esc(p.owner || '')}" placeholder="Owner" list="owners"><input aria-label="Due" type="date" data-p="due" value="${esc(p.due || '')}"><select aria-label="Priority" data-p="priority">${['high', 'medium', 'low'].map(x => `<option ${x === p.priority ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        ${p.rationale ? `<p class="rat" style="margin:0;font-size:.8rem;color:var(--ink-2)">${esc(p.rationale)}</p>` : ''}
        <div class="pb"><button class="btn small yellow" type="button" data-confirm>Create task</button><button class="btn small ghost" type="button" data-dismiss>Dismiss</button></div>`;
      el.querySelector('[data-confirm]').onclick = () => {
        const v = k => el.querySelector(`[data-p=${k}]`).value;
        const t = Engine.addTask({ title: v('title'), owner: v('owner'), due: v('due'), priority: v('priority'), campaign: p.campaign, rationale: p.rationale, source: 'copilot', _new: true });
        el.classList.add('done'); el.innerHTML = `<h4>Task created</h4><p class="pt">${esc(t.title)}</p><a href="#tasks">Open the board →</a>`;
        Engine.state.chat.push({ role: 'system', text: `User confirmed task: ${t.title}` }); Engine.save();
      };
    } else {
      el.innerHTML = `<h4>Proposed campaign change · needs your OK</h4><p class="pt">${esc(p.name)}: ${Object.entries(p.patch).map(([k, v]) => `${k} → ${esc(v)}`).join(', ')}</p>${p.rationale ? `<p style="margin:0;font-size:.8rem">${esc(p.rationale)}</p>` : ''}<div class="pb"><button class="btn small yellow" type="button" data-confirm>Apply</button><button class="btn small ghost" type="button" data-dismiss>Dismiss</button></div>`;
      el.querySelector('[data-confirm]').onclick = () => { Engine.updateCampaign(p.campaign, p.patch); el.classList.add('done'); el.innerHTML = `<h4>Applied</h4><p class="pt">${esc(p.name)} updated</p>`; };
    }
    el.querySelector('[data-dismiss]').onclick = () => { el.remove(); };
    return el;
  }
  let busy = false;
  async function ask(q) {
    if (busy || !q.trim()) return;
    busy = true; $('.send').disabled = true;
    addMsg('user', q);
    Engine.state.chat.push({ role: 'user', text: q });
    const think = document.createElement('div'); think.className = 'msg bot think'; think.textContent = 'Checking the data'; log.appendChild(think); log.scrollTop = log.scrollHeight;
    try {
      const r = await Copilot.ask(q, { onStep: name => { think.textContent = 'Running ' + name.replace(/_/g, ' '); } });
      think.remove();
      addMsg('bot', r.text, Object.assign({ asOf: Engine.state.asOf }, r));
      Engine.state.chat.push({ role: 'bot', text: r.text, tools: r.tools, calls: (r.calls || []).map(c => ({ name: c.name, args: c.args })), asOf: Engine.state.asOf, engine: r.engine, proposals: r.proposals });
      Engine.state.chat = Engine.state.chat.slice(-40);
      Engine.save();
    } catch (e) { think.remove(); addMsg('bot', 'Something went wrong: ' + e.message); }
    busy = false; $('.send').disabled = false;
  }
  $('[data-ask]').addEventListener('submit', e => { e.preventDefault(); const q = $('#q'); const v = q.value; q.value = ''; ask(v); });
  $('#q').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('[data-ask]').requestSubmit(); } });
  const CHIPS = ['How are we doing vs targets?', "What's our 2026 target?", 'Rank the five bets', 'Move ₹20k from Paid Social to Student Referrals', 'Check the guardrails', 'Where is the biggest drop-off?', 'Which campaigns should we scale or stop?', 'How is Paid Social doing?', 'Will we hit the registration goal? (as of 15 Mar)', 'Which colleges did attendees come from?'];
  $('[data-chips]').innerHTML = `<button type="button" class="demo" data-demo>Run the demo workflow</button>` + CHIPS.map(c => `<button type="button">${esc(c)}</button>`).join('');
  // guided demo: understand → diagnose → follow-up → recommend → what-if → act → honesty
  const DEMO = [
    ['Understand', 'How are we doing vs targets?'],
    ['Diagnose', 'Where is the biggest drop-off?'],
    ['Follow-up', 'How is Paid Social doing?'],
    ['Follow-up', 'why?'],
    ['Recommend', 'Which campaigns should we scale or stop?'],
    ['What-if', 'Move ₹20k from Paid Social to Student Referrals'],
    ['Act', 'Create a task to fix Paid Social show-up rate'],
    ['Honesty', 'Which colleges did attendees come from, and what was their average age?']
  ];
  let demoRunning = false;
  async function runDemo() {
    if (demoRunning) return; demoRunning = true;
    Copilot.resetContext();
    for (const [step, q] of DEMO) {
      const tag = document.createElement('div'); tag.className = 'demo-step'; tag.textContent = `Step: ${step}`; log.appendChild(tag);
      await ask(q);
      await new Promise(r => setTimeout(r, reduce ? 0 : 700));
    }
    demoRunning = false;
  }
  $('[data-chips]').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.hasAttribute('data-demo')) runDemo(); else ask(b.textContent); });

  function greet() {
    const s = Engine.snapshot();
    addMsg('bot', `Hi. I answer from the live dashboard data (as of **${fmtDate(s.date)}**): ${num(s.funnel.registered)} registered, ${num(s.funnel.visitors)} verified visitors, ${inr(s.spend)} spent.\n\nAsk me to compare campaigns, find bottlenecks or recommend what to scale or stop. I'll say so when the data can't answer.`);
  }
  // restore chat history
  if (Engine.state.chat.length) Engine.state.chat.forEach(m => { if (m.role === 'user') addMsg('user', m.text); else if (m.role === 'bot') addMsg('bot', m.text, { tools: m.tools, calls: m.calls, asOf: m.asOf, engine: m.engine }); });
  else greet();

  window.__toast = toast;
  window.__askCopilot = q => { openCopilot(); ask(q); };
  Engine.onChange(() => render());
  route();
})();
