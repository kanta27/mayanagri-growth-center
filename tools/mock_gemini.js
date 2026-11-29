/* Test helper: a fake Gemini generateContent endpoint, so the serverless relay and the browser tool loop
 * can be tested end-to-end without a real key.
 *   MOCK_MODE=ok      → 1st turn asks for get_campaign("Paid Social"); 2nd turn answers using the tool result
 *   MOCK_MODE=badkey  → 400 "API key not valid" (what Google returns for a wrong key)
 *   MOCK_MODE=quota   → 429 "Resource has been exhausted"
 * Logs whether the expected API key header arrived (never the key itself).
 */
const http = require('http');
const PORT = +process.env.MOCK_PORT || 5191, MODE = process.env.MOCK_MODE || 'ok', EXPECT = process.env.EXPECT_KEY || '';
http.createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    const keyOk = req.headers['x-goog-api-key'] === EXPECT;
    console.log(`${req.method} ${req.url} key-header-matches=${keyOk} bytes=${body.length}`);
    res.setHeader('Content-Type', 'application/json');
    if (MODE === 'badkey' || !keyOk) { res.statusCode = 400; return res.end(JSON.stringify({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } })); }
    if (MODE === 'quota') { res.statusCode = 429; return res.end(JSON.stringify({ error: { code: 429, message: 'Resource has been exhausted (e.g. check quota).' } })); }
    const j = JSON.parse(body || '{}');
    const last = j.contents[j.contents.length - 1];
    const fr = last.parts.find(p => p.functionResponse);
    if (!fr) return res.end(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'get_campaign', args: { campaign: 'Paid Social' } } }] } }] }));
    const r = fr.functionResponse.response.result;
    res.end(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: `[mock-gemini] ${r.name} spent ₹${r.spend} for ${r.visitors} verified visitors, so ₹${Math.round(r.cpv)} per visitor.` }] } }] }));
  });
}).listen(PORT, () => console.log(`mock Gemini (${MODE}) on ${PORT}`));
