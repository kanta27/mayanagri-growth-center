/* Funnel & KPIs view: every metric the source data supports, per campaign, as of the timeline date. */
(function (global) {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = n => n == null ? '—' : '₹' + Math.round(n).toLocaleString('en-IN');
  const num = n => n == null ? '—' : Math.round(n).toLocaleString('en-IN');
  const pct = x => x == null ? '—' : (x * 100).toFixed(1) + '%';
  const fmtDate = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  // stage KPIs: [key, label, source, higherIsBetter, definition]
  const STAGES = [
    ['ctr', 'Click-through', 'snap', true, 'clicks ÷ impressions (anonymous events)'],
    ['session_to_start', 'Session → form start', 'snap', true, 'form starts ÷ landing sessions (anonymous events)'],
    ['form_completion', 'Form completion', 'kpi', true, 'identified form-starters who registered ÷ identified form-starters'],
    ['reg_rate', 'Lead → registered', 'snap', true, 'registered ÷ identified people'],
    ['confirm_rate', 'Confirmed now', 'snap', true, 'latest status confirmed ÷ registered'],
    ['show_rate', 'Show-up', 'snap', true, 'verified visitors ÷ registered'],
    ['email_click_rate', 'Email click', 'kpi', true, 'nurture clicks ÷ nurture emails sent'],
    ['optout_rate', 'Email opt-out', 'kpi', false, 'opt-outs ÷ nurture emails sent']
  ];

  function heat(v, med, higher) {
    if (v == null || !med) return '';
    const r = higher ? v / med : med / v;            // >1 = better than median
    const k = Math.max(-1, Math.min(1, (r - 1) / 0.35));
    return k >= 0 ? `background: rgba(15,143,137,${(0.1 + 0.4 * k).toFixed(2)})` : `background: rgba(224,24,111,${(0.1 + 0.4 * -k).toFixed(2)})`;
  }
  const median = a => { const b = a.filter(x => x != null).sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : null; };

  function render() {
    const date = Engine.state.asOf, snap = Engine.snapshot(date), k = Engine.kpis(date);
    const kc = Object.fromEntries(k.campaigns.map(c => [c.id, c]));
    const rows = snap.campaigns.map(r => Object.assign({}, r, kc[r.id] || {}));
    const f = snap.funnel, tot = rows.reduce((a, r) => { ['impressions', 'clicks', 'sessions', 'reg_starts', 'page_visits', 'brochures', 'questions', 'form_starters', 'emails_sent'].forEach(x => a[x] = (a[x] || 0) + (r[x] || 0)); return a; }, {});
    const emailOpen = rows.reduce((a, r) => a + (r.emails_sent || 0) * (r.email_open_rate || 0), 0);
    const emailClick = rows.reduce((a, r) => a + (r.emails_sent || 0) * (r.email_click_rate || 0), 0);
    const emailOpt = rows.reduce((a, r) => a + (r.emails_sent || 0) * (r.optout_rate || 0), 0);
    const starters = rows.reduce((a, r) => a + (r.form_starters || 0), 0), completed = rows.reduce((a, r) => a + (r.form_starters || 0) * (r.form_completion || 0), 0);

    // KPI strip grouped by funnel stage
    const tile = (label, value, def) => `<div class="kt" title="${esc(def)}"><span>${label}</span><b>${value}</b></div>`;
    const strip = `<div class="kgroups">
      <div class="kgroup"><h3>Reach</h3>${tile('Impressions', num(f.impressions), 'anonymous impression events')}${tile('CTR', pct(f.clicks / f.impressions), 'clicks ÷ impressions')}${tile('Sessions', num(f.sessions), 'landing-page sessions')}${tile('₹ / session', inr(snap.spend / f.sessions), 'spend ÷ sessions')}</div>
      <div class="kgroup"><h3>Interest</h3>${tile('Identified people', num(f.people), 'distinct external people')}${tile('Brochure downloads', num(tot.brochures), 'identified programme downloads')}${tile('Questions asked', num(tot.questions), 'identified event questions')}${tile('Form completion', pct(starters ? completed / starters : null), 'identified starters who registered')}</div>
      <div class="kgroup"><h3>Registration</h3>${tile('Registered', num(f.registered), 'distinct external people')}${tile('Lead → reg', pct(f.registered / f.people), 'registered ÷ identified')}${tile('Median days to register', k.registration.median_days_to_register == null ? '—' : k.registration.median_days_to_register.toFixed(1), 'first seen → registered')}${tile('Cancelled now', pct(snap.status.cancelled / f.registered), 'latest status cancelled ÷ registered')}</div>
      <div class="kgroup"><h3>Nurture</h3>${tile('Emails sent', num(tot.emails_sent), 'nurture emails sent')}${tile('Open rate', pct(tot.emails_sent ? emailOpen / tot.emails_sent : null), 'opens ÷ sent')}${tile('Click rate', pct(tot.emails_sent ? emailClick / tot.emails_sent : null), 'clicks ÷ sent')}${tile('Opt-out', pct(tot.emails_sent ? emailOpt / tot.emails_sent : null), 'opt-outs ÷ sent')}</div>
      <div class="kgroup"><h3>Attendance</h3>${tile('Verified visitors', num(f.visitors), 'admitted + verified, distinct')}${tile('Show-up', f.visitors ? pct(f.visitors / f.registered) : '—', 'visitors ÷ registered')}${tile('Came both days', f.visitors ? pct(k.ops.both_days / f.visitors) : '—', 'visitors admitted on both days')}${tile('₹ / visitor', f.visitors ? inr(snap.spend / f.visitors) : '—', 'spend ÷ verified visitors')}</div>
    </div>`;

    // stage heatmap
    const meds = Object.fromEntries(STAGES.map(([key]) => [key, median(rows.map(r => r[key]))]));
    const heatmap = `<table class="heat"><thead><tr><th>Campaign</th>${STAGES.map(([, l, , , d]) => `<th title="${esc(d)}">${l}</th>`).join('')}</tr></thead><tbody>
      ${rows.map(r => `<tr><td><b>${esc(r.name)}</b></td>${STAGES.map(([key, , , hi]) => `<td style="${heat(r[key], meds[key], hi)}">${pct(r[key])}</td>`).join('')}</tr>`).join('')}
      <tr class="med"><td>Median campaign</td>${STAGES.map(([key]) => `<td>${pct(meds[key])}</td>`).join('')}</tr></tbody></table>`;

    // acquisition + engagement tables
    const acq = `<table class="score kt-table"><thead><tr><th>Campaign</th><th>Spend</th><th>Impressions</th><th>Clicks</th><th>CTR</th><th>Sessions</th><th>₹/session</th><th>Form starts</th><th>₹/reg</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><b>${esc(r.name)}</b></td><td>${inr(r.spend)}</td><td>${num(r.impressions)}</td><td>${num(r.clicks)}</td><td>${pct(r.ctr)}</td><td>${num(r.sessions)}</td><td>${r.sessions ? inr(r.spend / r.sessions) : '—'}</td><td>${num(r.reg_starts)}</td><td>${inr(r.cpr)}</td></tr>`).join('')}</tbody></table>`;
    const eng = `<table class="score kt-table"><thead><tr><th>Campaign</th><th>Page visits</th><th>Brochures</th><th>Questions</th><th>Form starters</th><th>Completion</th><th>Days to register</th><th>Emails</th><th>Open</th><th>Click</th><th>Opt-out</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><b>${esc(r.name)}</b></td><td>${num(r.page_visits)}</td><td>${num(r.brochures)}</td><td>${num(r.questions)}</td><td>${num(r.form_starters)}</td><td>${pct(r.form_completion)}</td><td>${r.median_days_to_register == null ? '—' : r.median_days_to_register.toFixed(1)}</td><td>${num(r.emails_sent)}</td><td>${pct(r.email_open_rate)}</td><td>${pct(r.email_click_rate)}</td><td class="${r.optout_rate > 0.15 ? 'bad' : ''}">${pct(r.optout_rate)}</td></tr>`).join('')}</tbody></table>`;

    // registration health
    const st = snap.status, stTot = Object.values(st).reduce((a, x) => a + x, 0) || 1;
    const stColors = { confirmed: '#0f8f89', interested: '#4a3fc4', waitlisted: '#b26a00', cancelled: '#e0186f' };
    const health = `<div class="stackbar" role="img" aria-label="Registration status mix">${Object.entries(st).map(([s, v]) => `<span style="width:${v / stTot * 100}%;background:${stColors[s]}" data-tip="${s}|${num(v)} (${pct(v / stTot)})"></span>`).join('')}</div>
      <div class="legend">${Object.entries(st).map(([s, v]) => `<span><i style="background:${stColors[s]}"></i>${s} ${num(v)}</span>`).join('')}</div>
      <dl class="facts"><div><dt>Ever cancelled</dt><dd>${num(k.registration.ever_cancelled)}</dd></div><div><dt>Re-confirmed after cancelling</dt><dd>${num(k.registration.reconfirmed_after_cancel)}</dd></div><div><dt>Waitlist → confirmed</dt><dd>${num(k.registration.waitlist_to_confirmed)}</dd></div><div><dt>Median days, first seen → registered</dt><dd>${k.registration.median_days_to_register == null ? '—' : k.registration.median_days_to_register.toFixed(1)}</dd></div></dl>`;

    // event-day operations
    const days = Object.keys(k.ops.hours).sort();
    let ops;
    if (!days.length) ops = `<p class="empty">No admissions exist on or before ${fmtDate(date)}. The fest opens on ${fmtDate(Engine.src.event.starts_at.slice(0, 10))}; move the timeline past it to see gate operations.</p>`;
    else {
      const W = 640, H = 170, P = { l: 34, r: 10, t: 10, b: 22 }, hs = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
      const max = Math.max(...days.flatMap(d => hs.map(h => k.ops.hours[d][h])), 1), bw = (W - P.l - P.r) / hs.length;
      const cols = ['#1d1a57', '#e0186f'];
      let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Admissions by hour">`;
      [0, .5, 1].forEach(t => { const y = H - P.b - t * (H - P.t - P.b); svg += `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${y}" y2="${y}"/><text class="axis" x="${P.l - 5}" y="${y + 4}" text-anchor="end">${Math.round(max * t)}</text>`; });
      hs.forEach((h, i) => {
        days.forEach((d, j) => { const v = k.ops.hours[d][h], bh = v / max * (H - P.t - P.b); svg += `<rect x="${P.l + i * bw + bw * (0.12 + j * 0.38)}" y="${H - P.b - bh}" width="${bw * 0.36}" height="${bh}" rx="2" fill="${cols[j % 2]}" data-tip="${fmtDate(d)}, ${h}:00|${v} admissions"/>`; });
        svg += `<text class="axis" x="${P.l + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${h}</text>`;
      });
      svg += '</svg>';
      ops = `<div class="chart ops-chart">${svg}</div><div class="legend">${days.map((d, j) => `<span><i style="background:${cols[j % 2]}"></i>${fmtDate(d)}: ${num(k.ops.by_day[d])} people</span>`).join('')}</div>
        <dl class="facts"><div><dt>Admitted on both days</dt><dd>${num(k.ops.both_days)}</dd></div><div><dt>Scanner-verified people</dt><dd>${num(k.ops.scanner_people)}</dd></div><div><dt>Manual-only people</dt><dd>${num(k.ops.manual_only_people)}</dd></div><div><dt>Walk-ins (no campaign)</dt><dd>${num(k.ops.walk_ins)}</dd></div><div><dt>Denied at gate</dt><dd>${num(k.ops.denied)}</dd></div><div><dt>Pending / unverified</dt><dd>${num(k.ops.pending_unverified)}</dd></div></dl>`;
    }

    // budget pacing
    const pc = k.pacing, series = Engine.series(date);
    let cum = 0; const pts = series.map(w => (cum += w.spend));
    const all = Engine.series(Engine.src.event.history_end);
    const W2 = 640, H2 = 170, P2 = { l: 44, r: 10, t: 10, b: 22 }, n = all.length;
    const ymax = Math.max(pc.budget, pc.projected_spend, cum) * 1.08;
    const x = i => P2.l + i / Math.max(1, n - 1) * (W2 - P2.l - P2.r), y = v => H2 - P2.b - v / ymax * (H2 - P2.t - P2.b);
    let ps = `<svg viewBox="0 0 ${W2} ${H2}" role="img" aria-label="Cumulative spend vs budget">`;
    ps += `<line x1="${P2.l}" x2="${W2 - P2.r}" y1="${y(pc.budget)}" y2="${y(pc.budget)}" stroke="#e0186f" stroke-dasharray="6 5" stroke-width="2"/><text class="axis" x="${W2 - P2.r}" y="${y(pc.budget) - 5}" text-anchor="end">budget ${inr(pc.budget)}</text>`;
    ps += `<line x1="${x(0)}" y1="${y(0)}" x2="${x(n - 1)}" y2="${y(pc.budget)}" stroke="#cfcce3" stroke-width="2"/>`;
    ps += `<polyline fill="none" stroke="#1d1a57" stroke-width="3" points="${pts.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>`;
    if (pc.days_left > 0) ps += `<line x1="${x(pts.length - 1)}" y1="${y(cum)}" x2="${x(n - 1)}" y2="${y(pc.projected_spend)}" stroke="#b26a00" stroke-width="2" stroke-dasharray="4 4"/>`;
    all.forEach((w, i) => { if (i % 3 === 0) ps += `<text class="axis" x="${x(i)}" y="${H2 - 6}" text-anchor="middle">${fmtDate(w.week)}</text>`; });
    ps += '</svg>';
    const pacing = `<div class="chart pace-chart">${ps}</div><div class="legend"><span><i style="background:#1d1a57"></i>cumulative spend</span><span><i style="background:#cfcce3"></i>even pacing</span>${pc.days_left > 0 ? '<span><i style="background:#b26a00"></i>projected at 14-day burn</span>' : ''}</div>
      <dl class="facts"><div><dt>Spent</dt><dd>${inr(pc.spend)} (${pct(pc.budget_used)})</dd></div><div><dt>Time elapsed</dt><dd>${pct(pc.time_elapsed)}</dd></div><div><dt>14-day burn</dt><dd>${inr(pc.burn_per_day_14d)}/day</dd></div><div><dt>Projected at event end</dt><dd class="${pc.projected_spend > pc.budget ? 'bad' : ''}">${inr(pc.projected_spend)}</dd></div></dl>`;

    // spend share vs outcome share
    const post = f.visitors > 0, outKey = post ? 'visitors' : 'registered';
    const outTot = rows.reduce((a, r) => a + (r[outKey] || 0), 0) || 1, spTot = rows.reduce((a, r) => a + (r.spend || 0), 0) || 1;
    const shareMax = Math.max(...rows.map(r => Math.max(r.spend / spTot, (r[outKey] || 0) / outTot)), 0.01);
    const shares = `<div class="shares">${rows.map(r => { const sp = r.spend / spTot, ou = (r[outKey] || 0) / outTot; return `<div class="sh"><span class="nm">${esc(r.name)}</span><div class="bars"><i class="sp" style="width:${sp / shareMax * 100}%" data-tip="${esc(r.name)}|spend share ${pct(sp)}"></i><i class="ou" style="width:${ou / shareMax * 100}%" data-tip="${esc(r.name)}|${post ? 'visitor' : 'registration'} share ${pct(ou)}"></i></div><b class="${sp > ou * 1.2 ? 'bad' : ''}">${pct(sp)} → ${pct(ou)}</b></div>`; }).join('')}</div>
      <div class="legend"><span><i style="background:#b26a00"></i>share of spend</span><span><i style="background:#0f8f89"></i>share of ${post ? 'attributed verified visitors' : 'registrations'}</span></div>`;
    // status mix + show-up per campaign
    const mix = `<div class="mixes">${rows.map(r => { const t = (r.confirmed + r.interested + r.waitlisted + r.cancelled) || 1; return `<div class="mx"><span class="nm">${esc(r.name)}</span><div class="stackbar thin">${['confirmed', 'interested', 'waitlisted', 'cancelled'].map(k => `<span style="width:${r[k] / t * 100}%;background:${stColors[k]}" data-tip="${esc(r.name)}|${k} ${num(r[k])} (${pct(r[k] / t)})"></span>`).join('')}</div><b>${post ? pct(r.show_rate) + ' show-up' : pct(r.confirm_rate) + ' confirmed'}</b></div>`; }).join('')}</div>`;

    $('#view-kpis').innerHTML = `
      <div class="view-head"><h1>Funnel &amp; KPIs</h1><p class="sub">Every metric the source data supports, as of <b>${fmtDate(date)}</b>. Hover any label for its definition. External people only; events are not people.</p></div>
      <article class="panel"><header class="panel-h"><h2>KPI scorecard by funnel stage</h2><p>Reach → interest → registration → nurture → attendance</p></header>${strip}</article>
      <article class="panel"><header class="panel-h"><h2>Where each campaign leaks</h2><p>Stage conversion per campaign. Green is better than the median campaign and pink is worse; deeper colour means further from the median.</p></header><div class="table-wrap">${heatmap}</div></article>
      <div class="grid-2">
        <article class="panel"><header class="panel-h"><h2>Budget pacing</h2><p>Cumulative spend vs the budget in force${snap.target.overridden ? ' (edited target)' : ''}</p></header>${pacing}</article>
        <article class="panel"><header class="panel-h"><h2>Registration health</h2><p>Latest status of every registration</p></header>${health}</article>
      </div>
      <div class="grid-2">
        <article class="panel"><header class="panel-h"><h2>Spend share vs ${post ? 'visitor' : 'registration'} share</h2><p>Where the spend bar is longer than the outcome bar, a campaign is buying results above the average price.</p></header>${shares}</article>
        <article class="panel"><header class="panel-h"><h2>Status mix by campaign</h2><p>Latest registration status at this date, with ${post ? 'show-up' : 'confirm'} rate</p></header>${mix}<div class="legend">${Object.keys(stColors).map(s => `<span><i style="background:${stColors[s]}"></i>${s}</span>`).join('')}</div></article>
      </div>
      <article class="panel"><header class="panel-h"><h2>Acquisition (anonymous platform events)</h2><p>Impressions, clicks and sessions are event counts, never unique people.</p></header><div class="table-wrap">${acq}</div></article>
      <article class="panel"><header class="panel-h"><h2>Engagement &amp; nurture (identified people)</h2><p>Opt-outs above 15% are flagged.</p></header><div class="table-wrap">${eng}</div></article>
      <article class="panel"><header class="panel-h"><h2>Event-day operations</h2><p>Admissions by hour, verified external people only</p></header>${ops}</article>`;
  }
  global.KpiView = { render };
})(window);
