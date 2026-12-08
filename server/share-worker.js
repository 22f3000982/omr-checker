// OMR Checker: share link for a test's Excel result
// POST /upload           body = .xlsx file, header X-Name = file name  ->  { url }
// GET  /r/<id>           downloads the Excel file
// Files are kept for 180 days, then removed automatically.
// Needs a KV namespace bound as RESULTS (Worker -> Settings -> Bindings).

const DAYS = 180, MAX = 3 * 1024 * 1024;
const ALLOW = ['https://omr-checker-bzj.pages.dev', 'https://22f3000982.github.io'];

function cors(req) {
  const o = req.headers.get('Origin') || '';
  return { 'Access-Control-Allow-Origin': ALLOW.includes(o) ? o : ALLOW[0], 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Name', 'Vary': 'Origin' };
}
const id = () => { const a = crypto.getRandomValues(new Uint8Array(12)); return [...a].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''); };

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });

    if (req.method === 'POST' && url.pathname === '/upload') {
      const o = req.headers.get('Origin') || '';
      if (!ALLOW.includes(o)) return new Response('Not allowed', { status: 403 });
      const buf = await req.arrayBuffer();
      const b = new Uint8Array(buf);
      if (buf.byteLength > MAX || b[0] !== 0x50 || b[1] !== 0x4b) return new Response('Not an Excel file', { status: 400, headers: cors(req) });
      const name = (req.headers.get('X-Name') || 'Result.xlsx').replace(/[^\w .()\-]/g, '').slice(0, 80) || 'Result.xlsx';
      const key = id();
      await env.RESULTS.put(key, buf, { expirationTtl: DAYS * 86400, metadata: { name } });
      return Response.json({ url: `${url.origin}/r/${key}` }, { headers: cors(req) });
    }

    const m = url.pathname.match(/^\/r\/([a-z0-9]{8,20})$/);
    if (req.method === 'GET' && m) {
      const { value, metadata } = await env.RESULTS.getWithMetadata(m[1], { type: 'arrayBuffer' });
      if (!value) return new Response('This result link has expired or does not exist. Ask your teacher for a new one.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      const name = (metadata && metadata.name) || 'Result.xlsx';
      return new Response(value, { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, max-age=3600' } });
    }
    return new Response('OMR Checker share service', { headers: { 'Content-Type': 'text/plain' } });
  }
};
