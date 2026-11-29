/* Local dev server: serves site/ as static files and runs site/api/copilot.js at /api/copilot,
 * exactly as Vercel would. No dependencies.
 *
 *   node tools/dev_server.js                 # offline analyst only (no key)
 *   GEMINI_API_KEY=xxx node tools/dev_server.js
 *   (PowerShell:  $env:GEMINI_API_KEY="xxx"; node tools/dev_server.js)
 *
 * Reads GEMINI_API_KEY from the environment or from a git-ignored .env file in the project root.
 */
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const PORT = +process.env.PORT || 5173;

// minimal .env loader (KEY=value lines), never overrides real env vars
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch (e) { /* no .env file */ }

const handler = require(path.join(SITE, 'api', 'copilot.js'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.ico': 'image/x-icon' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/api/copilot') return handler(req, res);
  let file = path.normalize(path.join(SITE, decodeURIComponent(url.pathname)));
  if (!file.startsWith(SITE)) { res.statusCode = 403; return res.end('Forbidden'); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (file.startsWith(path.join(SITE, 'api'))) { res.statusCode = 404; return res.end('Not found'); } // don't serve function source
  fs.readFile(file, (err, buf) => {
    if (err) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('Content-Type', TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(buf);
  });
}).listen(PORT, () => console.log(`Mayanagri dev server on http://localhost:${PORT}  ·  Gemini via server: ${process.env.GEMINI_API_KEY ? 'ON' : 'off (offline analyst)'}`));
