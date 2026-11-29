/* Mayanagri fest site interactions */
(function () {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* header state */
  const top = $('.top');
  const onScroll = () => top.classList.toggle('scrolled', scrollY > 40);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();

  /* title: spray-painted reveal */
  const title = $('.painted');
  if (!reduce) title.classList.add('spraying');

  /* spray glow follows the pointer across the wall */
  const wall = $('.wall'), spray = $('.spray');
  if (!reduce) {
    wall.addEventListener('pointermove', e => {
      const r = wall.getBoundingClientRect();
      spray.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      spray.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });
  }

  /* depth planes: the mural drifts slower than the flyer */
  const planes = $$('[data-depth]');
  let ticking = false;
  const parallax = () => {
    const y = scrollY;
    if (y < innerHeight * 1.3) planes.forEach(p => { p.style.transform = `translate3d(0, ${y * +p.dataset.depth}px, 0)` + (p.classList.contains('flyer') ? ' rotate(1.6deg)' : ''); });
    ticking = false;
  };
  if (!reduce && matchMedia('(min-width: 861px)').matches) addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(parallax); } }, { passive: true });

  /* reveal on scroll: content is visible by default; hidden only once JS confirms motion is OK */
  if (!reduce && 'IntersectionObserver' in window) {
    const els = $$('.sec-head, .poster, .stamp, .mini-ticket, .station-card');
    els.forEach(el => el.classList.add('pre'));
    const io = new IntersectionObserver(entries => entries.forEach(en => {
      if (!en.isIntersecting) return;
      const el = en.target;
      const sibs = [...el.parentElement.children].filter(c => c.classList.contains('pre') || c.classList.contains('in'));
      el.style.transitionDelay = (Math.max(0, sibs.indexOf(el)) * 90) + 'ms';
      el.classList.add('in'); el.classList.remove('pre');
      io.unobserve(el);
    }), { threshold: .15 });
    els.forEach(el => io.observe(el));
  }

  /* count-up stamps */
  const counters = $$('[data-count]');
  const countIO = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    const el = e.target, to = +el.dataset.count;
    countIO.unobserve(el);
    if (reduce) { el.textContent = to.toLocaleString('en-IN'); return; }
    const t0 = performance.now(), dur = 1600;
    const step = t => { const k = Math.min(1, (t - t0) / dur); const v = Math.round(to * (1 - Math.pow(2, -10 * k))); el.textContent = (k === 1 ? to : v).toLocaleString('en-IN'); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }), { threshold: .6 });
  counters.forEach(c => countIO.observe(c));

  /* ---------- the Mayanagri Line: a pinned scroll ride ---------- */
  const STATIONS = [
    { code: 'G2', name: 'Gate 2', t: .02, body: 'Scan your pass, show college ID. Crew passes take the fast lane on the left.', meta: 'Opens 3 pm daily' },
    { code: 'SM', name: 'Main Ground', t: .17, body: 'Sham-e-Mumbai: the nightly headline concert. Arrive by 7 for the front patch.', meta: 'Fri 18 headline night' },
    { code: 'NC', name: 'Nukkad Chowk', t: .33, body: 'Street theatre in the round. Shows start every 40 minutes; sit on the kerb.', meta: 'All day, all four days' },
    { code: 'GA', name: 'Gully Arena', t: .5, body: 'Cypher battles, crew dance-offs and dhol-tasha between rounds.', meta: 'Finals Sat 19, 8 pm' },
    { code: 'KG', name: 'Kala Gali', t: .64, body: 'A lane of live murals. Pick up a spray can and add to the wall; we repaint it every year.', meta: 'Bring your own sketch' },
    { code: 'KH', name: 'Khau Galli', t: .8, body: 'Vada pav, pav bhaji, Irani chai and bun maska: forty stalls, student prices.', meta: 'Open till midnight' },
    { code: 'TL', name: 'Tapri Lawn', t: .97, body: 'Open mic for poetry, stand-up and shayari, with chai on the house.', meta: 'Mon 21 finale' }
  ];
  const rail = document.getElementById('rail');
  const route = $('.route'), stationsEl = $('.stations'), card = $('.station-card'), bus = $('.bus');
  const travelled = $('.track .travelled');
  const svg = $('.track'), lineSec = $('#line');
  let len = rail.getTotalLength();
  // map a path parameter t (0..1) to px inside .route, honouring preserveAspectRatio="none"
  function pt(t) {
    const box = svg.getBoundingClientRect(), rb = route.getBoundingClientRect();
    const p = rail.getPointAtLength(len * Math.max(0, Math.min(1, t)));
    return { x: p.x * box.width / 1000 + box.left - rb.left, y: p.y * box.height / 120 + box.top - rb.top };
  }
  function place() {
    STATIONS.forEach((s, i) => { const p = pt(s.t), b = stationsEl.children[i]; b.style.left = p.x + 'px'; b.style.top = p.y + 'px'; });
    drawBus(busT);
  }
  STATIONS.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = 'station';
    b.setAttribute('role', 'tab');
    b.innerHTML = `<i aria-hidden="true"></i><span>${s.name}</span>`;
    b.addEventListener('click', () => jumpTo(i));
    b.addEventListener('keydown', e => {
      const n = e.key === 'ArrowRight' ? Math.min(i + 1, 6) : e.key === 'ArrowLeft' ? Math.max(i - 1, 0) : null;
      if (n != null) { e.preventDefault(); jumpTo(n); stationsEl.children[n].focus(); }
    });
    stationsEl.appendChild(b);
  });
  let busT = STATIONS[0].t, targetT = busT, raf = null, current = -1;
  function drawBus(t) {
    const a = pt(t), b = pt(t + .004);
    const ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    const w = bus.offsetWidth, h = bus.offsetHeight || w * .53;
    bus.style.transform = `translate(${a.x - w / 2}px, ${a.y - h + 4}px) rotate(${ang}deg)`;
    travelled.style.strokeDasharray = `${t} 1`;
  }
  function tick() {
    busT += (targetT - busT) * (reduce ? 1 : .14);
    drawBus(busT);
    raf = Math.abs(targetT - busT) > .0005 ? requestAnimationFrame(tick) : null;
  }
  function show(i) {
    if (i === current) return;
    current = i;
    $$('.station', stationsEl).forEach((b, j) => { b.setAttribute('aria-selected', String(i === j)); b.classList.toggle('passed', j < i); });
    const s = STATIONS[i];
    card.innerHTML = `<span class="code" aria-hidden="true">${s.code}</span><h3>${s.name}</h3><p>${s.body}</p><p class="meta">Stop ${i + 1} of 7 · ${s.meta}</p>`;
  }
  function setT(t) { targetT = t; if (!raf) raf = requestAnimationFrame(tick); }
  // scroll progress through the tall section drives the ride from Gate 2 to Tapri Lawn
  const pinned = () => matchMedia('(min-width: 861px)').matches;
  function onRide() {
    if (!pinned()) return;
    const r = lineSec.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, -r.top / (r.height - innerHeight)));
    const t0 = STATIONS[0].t, t1 = STATIONS[6].t, t = t0 + p * (t1 - t0);
    setT(t);
    // the card shows the stop the bus has most recently reached
    let i = 0; STATIONS.forEach((s, j) => { if (t >= s.t - .03) i = j; });
    show(i);
  }
  function jumpTo(i) {
    if (pinned()) {
      const t0 = STATIONS[0].t, t1 = STATIONS[6].t;
      const p = (STATIONS[i].t - t0) / (t1 - t0);
      const top = lineSec.getBoundingClientRect().top + scrollY + p * (lineSec.offsetHeight - innerHeight);
      scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
    } else { show(i); }
  }
  addEventListener('scroll', onRide, { passive: true });
  addEventListener('resize', () => { len = rail.getTotalLength(); place(); onRide(); });
  bus.addEventListener('load', place);
  place(); show(0); onRide();

  /* ---------- pass registration ---------- */
  const form = $('#pass'), err = $('.err', form), wrap = $('.ticket-wrap');
  const KEY = 'mayanagri.site.registrations';
  const utm = new URLSearchParams(location.search).get('utm_campaign');
  if (utm && form.source.querySelector(`option[value="${utm}"]`)) form.source.value = utm;

  form.addEventListener('submit', e => {
    e.preventDefault();
    const f = form.elements;
    const days = $$('input[name=day]:checked', form).map(x => x.value);
    const problems = [];
    [['name', 'Add your name'], ['college', 'Tell us your college'], ['email', 'Enter a valid email']].forEach(([k, msg]) => {
      const ok = f[k].checkValidity() && f[k].value.trim();
      f[k].setAttribute('aria-invalid', String(!ok));
      if (!ok) problems.push(msg);
    });
    if (!days.length) problems.push('Pick at least one night');
    if (problems.length) { err.hidden = false; err.textContent = problems.join(' · ') + '.'; (form.querySelector('[aria-invalid=true]') || form.querySelector('input[name=day]')).focus(); return; }
    err.hidden = true;
    const btn = form.querySelector('button'); btn.disabled = true; btn.textContent = 'Printing…';
    const all = JSON.parse(localStorage.getItem(KEY) || '[]');
    const rec = { id: 'MYN-' + String(1001 + all.length) + '-' + Math.random().toString(36).slice(2, 5).toUpperCase(), name: f.name.value.trim(), college: f.college.value.trim(), email: f.email.value.trim(), days, source: f.source.value, at: new Date().toISOString() };
    all.push(rec); localStorage.setItem(KEY, JSON.stringify(all));
    setTimeout(() => {
      $('[data-k=name]', wrap).textContent = rec.name;
      $('[data-k=college]', wrap).textContent = rec.college;
      $('[data-k=days]', wrap).textContent = days.map(d => d + ' Dec').join(', ');
      $('[data-k=id]', wrap).textContent = rec.id;
      drawQR($('.qr', wrap), rec.id);
      form.hidden = true; wrap.hidden = false;
      btn.disabled = false; btn.textContent = 'Print my pass';
      $('.ticket', wrap).focus?.();
    }, reduce ? 0 : 500);
  });
  $('[data-again]').addEventListener('click', () => { form.reset(); wrap.hidden = true; form.hidden = false; form.name.focus(); });

  // deterministic decorative QR-like pattern (demo only, not a scannable code)
  function drawQR(svgEl, seed) {
    let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const rnd = () => (h = (h * 1664525 + 1013904223) >>> 0) / 4294967296;
    let s = '';
    const finder = (x, y) => `<rect x="${x}" y="${y}" width="7" height="7" fill="#14121c"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#fff"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" fill="#14121c"/>`;
    for (let y = 0; y < 21; y++) for (let x = 0; x < 21; x++) {
      if ((x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12)) continue;
      if (rnd() > .52) s += `<rect x="${x}" y="${y}" width="1" height="1" fill="#14121c"/>`;
    }
    svgEl.innerHTML = s + finder(0, 0) + finder(14, 0) + finder(0, 14);
  }
})();
