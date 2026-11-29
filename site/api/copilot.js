/* Mayanagri Growth Copilot: serverless Gemini relay (Vercel Node function → /api/copilot).
 *
 * The browser runs the 22 data tools (the data and the team's edits live there) and sends the conversation
 * here; this function adds the secret key and forwards it to Gemini. The key never reaches the browser.
 *
 *   GET  /api/copilot  → { available, model }   health check used by the UI to pick a mode
 *   POST /api/copilot  → body { contents, systemInstruction, tools, model } → Gemini generateContent JSON
 *
 * Env: GEMINI_API_KEY (required), GEMINI_MODEL (optional default), GEMINI_BASE_URL (tests only).
 * Guards: same-origin only, 300 KB body cap, model allowlist, capped output, best-effort per-IP rate limit.
 */
// Models get retired, blocked for new accounts, or overloaded, so the relay walks a fallback chain.
// Override with GEMINI_MODELS="model-a,model-b" (or GEMINI_MODEL for a single preferred one).
const DEFAULT_CHAIN = ['gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.5-flash', 'gemini-flash-latest', 'gemini-3.7-flash', 'gemini-3.8-flash']; // probed 29 Nov 2026: 2.5 models are closed to new users
const MODEL_RE = /^gemini-[a-z0-9.-]+$/i;            // only Gemini text models are relayed
const BLOCKED_RE = /(image|tts|transcribe|robotics|computer-use|embedding)/i;
const PER_MODEL_MS = 12_000, TOTAL_MS = 26_000;
let lastGood = null;                                 // per warm instance: start with the model that last worked
const MAX_BODY = 300 * 1024;
const RATE = { windowMs: 60_000, max: 30 };
const hits = new Map(); // per warm instance only; a shared store would be needed for a hard limit

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

function sameOrigin(req) {
  const origin = req.headers.origin || req.headers.referer || '';
  if (!origin) return false; // browsers always send Origin on POST fetches; scripts that omit it are refused
  try { return new URL(origin).host === req.headers.host; } catch (e) { return false; }
}

function rateLimited(req) {
  const ip = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || 'unknown').split(',')[0].trim();
  const now = Date.now(), list = (hits.get(ip) || []).filter(t => now - t < RATE.windowMs);
  list.push(now); hits.set(ip, list);
  return list.length > RATE.max;
}

async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body; // Vercel pre-parses JSON
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > MAX_BODY) throw Object.assign(new Error('Request too large'), { status: 413 }); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

module.exports = async function handler(req, res) {
  const key = process.env.GEMINI_API_KEY || '';
  const envChain = String(process.env.GEMINI_MODELS || process.env.GEMINI_MODEL || '').split(',').map(x => x.trim()).filter(m => MODEL_RE.test(m) && !BLOCKED_RE.test(m));
  const chain = [...new Set([...(envChain.length ? envChain : []), ...DEFAULT_CHAIN])];
  const defaultModel = lastGood || chain[0];

  if (req.method === 'GET') return send(res, 200, { available: !!key, model: defaultModel, chain });
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return send(res, 405, { error: 'Method not allowed' }); }
  if (!sameOrigin(req)) return send(res, 403, { error: 'Cross-origin requests are not allowed' });
  if (!key) return send(res, 503, { error: 'Gemini is not configured on the server (GEMINI_API_KEY missing)' });
  if (rateLimited(req)) return send(res, 429, { error: 'Too many requests, slow down' });

  let body;
  try { body = await readBody(req); } catch (e) { return send(res, e.status || 400, { error: e.status ? e.message : 'Invalid JSON' }); }
  if (JSON.stringify(body).length > MAX_BODY) return send(res, 413, { error: 'Request too large' });
  const { contents, systemInstruction, tools } = body || {};
  if (!Array.isArray(contents) || !contents.length || contents.length > 60) return send(res, 400, { error: 'contents must be a non-empty array (max 60 turns)' });
  // a client-requested model goes first if it is a valid Gemini text model; then last-good; then the chain
  const requested = MODEL_RE.test(body.model || '') && !BLOCKED_RE.test(body.model) ? [body.model] : [];
  const order = [...new Set([...(lastGood ? [lastGood] : []), ...requested, ...chain])];

  const base = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com';
  const started = Date.now(), tried = [];
  for (const model of order) {
    const left = TOTAL_MS - (Date.now() - started);
    if (left < 2000) break;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Math.min(PER_MODEL_MS, left));
    try {
      const upstream = await fetch(`${base}/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents, systemInstruction, tools, generationConfig: { temperature: 0.2, maxOutputTokens: 2048 } }),
        signal: ctrl.signal
      });
      const text = await upstream.text();
      let data; try { data = JSON.parse(text); } catch (e) { data = { error: { message: text.slice(0, 300) } }; }
      if (upstream.ok) { lastGood = model; return send(res, 200, Object.assign(data, { _model: model, _tried: tried })); }
      const msg = ((data && data.error && data.error.message) || `HTTP ${upstream.status}`).replace(/key=[^&\s]+/gi, 'key=***').slice(0, 160);
      // An invalid key or permission problem will fail on every model: stop early.
      if (upstream.status === 401 || upstream.status === 403 || /api key not valid|permission/i.test(msg)) return send(res, 502, { error: msg, upstream_status: upstream.status });
      if (lastGood === model) lastGood = null;
      tried.push({ model, status: upstream.status, error: msg });   // retired / not available to new users / overloaded / quota → next model
    } catch (e) {
      tried.push({ model, status: 504, error: e.name === 'AbortError' ? 'timed out' : 'unreachable' });
    } finally { clearTimeout(timer); }
  }
  const quota = tried.length && tried.every(t => t.status === 429);
  return send(res, quota ? 429 : 502, { error: `No Gemini model answered (${tried.map(t => `${t.model}: ${t.status}`).join(', ') || 'time budget exhausted'})`, tried });
};
