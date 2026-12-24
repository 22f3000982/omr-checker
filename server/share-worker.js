// OMR Checker: share link for a test's Excel result
// POST /upload           body = .xlsx file, header X-Name = file name  ->  { url }
// GET  /r/<id>           downloads the Excel file
// POST /drive            body = file, headers X-Name (URI-encoded), X-Tag, X-Mime  ->  saved to the manager's Google Drive
// Files are kept for 60 days, then removed automatically.
// Needs a KV namespace bound as RESULTS (Worker -> Settings -> Bindings),
// and two secrets for Drive: DRIVE_URL (Apps Script web app URL) and DRIVE_KEY (its password).
// POST /log              anonymous problem report from the app (counts only; no photos, names or marks)
// POST /usage            per-day counts of sheets checked by one phone (kept permanently)
// GET  /usage      all phones together, for the manager view in the app (ADMIN_KEY)
// POST /photo            a failed sheet's photo, sent by the teacher on purpose (kept 30 days)
// GET  /stats      the maker's report page (secret ADMIN_KEY); /stats/photo/<key> shows a sent photo
// Pro (paid) licences, one phone each. Secrets: RZP_KEY_SECRET (Razorpay key secret), optional RZP_WEBHOOK_SECRET.
// POST /pay/order        {id, plan, coupon, name} -> Razorpay order;  POST /pay/verify {id, order, payment, signature}
// POST /pay/hook         Razorpay webhook (payment.captured / order.paid), a backup when the app closed during payment
// GET  /pay/quote        ?plan=&code= -> price after coupon
// GET  /lic?id=          this phone's licence;  POST /lic/restore {id, payment} moves a paid licence to a new phone
// GET  /pro            manager: licences, payments, coupons;  POST /pro/grant, /pro/coupon, /pro/move (ADMIN_KEY)
// POST /ai?id=           read student names with the maker's Gemini keys (secret GEMINI_KEYS = key1,key2,…), Pro / Vidya Kunj phones only
// GET  /metrics        manager: storage, links, photos, reports, Gemini use per key
// GET  /designs?id=       OMR designs the maker gave this phone;  GET /designs/all   library + designs given to every phone
// POST /designs/lib     {name, blocks, opts, del}  the maker's design library;  POST /designs/give  {id, name, blocks, opts, del}
// POST /designs/mine      {id, name, blocks, opts}  a design a teacher saved on a phone that belongs to a coaching (shared with that coaching)
// Coachings (a name, its OMR designs, its phones and Gmail accounts, Vidya Kunj = free):
// GET /coach/all    POST /coach/save  {id?, name, vk}   /coach/del  {id}   /coach/phone  {cid, pid, del}
//     /coach/email  {cid, email, del}   /coach/design  {cid, name, blocks, opts, del}
// New coaching in one step: POST /coach/setup {name | cid, design, days, max} -> {code}   GET /coach/invite?code= (who joined)
//     POST /join {id, code, model}: the QR's code puts a phone into the coaching, with its designs and free days
// Optional Google sign-in (secret GOOGLE_CLIENT_SECRET): POST /acct/login {id, code}, /acct/token {id, email, sess}, /acct/logout
//     GET /acct/all    Backups go to the user's own Google Drive (hidden app folder), never to this Worker.
// Refer & earn: GET /ref?id=  POST /ref/join {id, code}  GET /ref/all       Backup: GET /backup   POST /backup/drive   POST /backup/restore?k=
// POST /pro/block  {id, block}   block a phone;   POST /ads  {link, free, per, sec}  rewarded ad for phones without Pro

const DAYS = 60, MAX = 3 * 1024 * 1024;
// Excel files already in Google Drive before this record started (counted on 12 Dec 2026): [day, file, students]
const DRIVE_BASE = [
  ['2026-12-11', 'Class 10th chemistry Test 11.12.2026 Result.xlsx', 7], ['2026-12-11', 'EM 11TH CHE 10.12.2026 Result.xlsx', 35],
  ['2026-12-11', 'EM 12TH CHE SOLUTION  10.12.2026 Result.xlsx', 37], ['2026-12-11', 'FEM-18 Class 10th ENGLISH Test 10.12.2026 Result.xlsx', 1],
  ['2026-12-11', 'FHM 10TH HINDI 11.12.26 Result.xlsx', 35], ['2026-12-11', 'FHM 10TH HINDI EX - 02 11.12.26 Result.xlsx', 36],
  ['2026-12-11', 'FHM 10TH HINDI EX - 03 11.12.26 Result.xlsx', 35], ['2026-12-11', 'FHM 10TH POL.SCI. 10.12.26 Result.xlsx', 29],
  ['2026-12-11', 'HM 12TH BIOLOGY EX -08 11.12.2026 Result.xlsx', 69], ['2026-12-11', 'HM SCI. 12TH CHE P-BLOCK Result.xlsx', 68],
  ['2026-12-11', 'HMA 12TH ARTS GEO 09.12.2026 Result.xlsx', 6], ['2026-12-11', 'Test 1 Result.xlsx', 7],
  ['2026-12-12', 'EM 12TH CHE 11.12.2026 Result.xlsx', 35], ['2026-12-12', 'HINDI PAD SET - 01 Result.xlsx', 22]
];
// ---------- Free plan guard ----------
// Cloudflare's free plan allows 1,000 storage writes a day (it starts again at 5:30 am IST). Writes are counted by sampling:
// one write in ten adds 10 to the day's counter, so counting itself costs little. The number is close, not exact.
// From 80% phone counts and problem reports wait; from 95% new Excel links wait too. The rest is kept for payments and Pro.
// On the paid plan set the Worker variable WRITE_LIMIT (for example 30000).
const W_STEP = 10, STORE_LIMIT = 1024 ** 3;
const guard = { day: '', n: 0, at: 0 };
const utcDay = ms => new Date(ms).toISOString().slice(0, 10);
const writeLimit = env => Math.max(100, +env.WRITE_LIMIT || 1000);
async function writesToday(env, fresh) {
  const day = utcDay(Date.now());
  if (guard.day !== day) { guard.day = day; guard.n = 0; guard.at = 0; }
  if (fresh || Date.now() - guard.at > 60000) { try { guard.n = Math.max(guard.n, +(await env.RESULTS.get('cnt:w:' + day)) || 0); guard.at = Date.now(); } catch (e) { } }
  return guard.n;
}
const overLimit = async (env, part) => (await writesToday(env)) >= writeLimit(env) * part;
const waitRes = req => new Response('{"later":true}', { status: 503, headers: Object.assign({ 'Content-Type': 'application/json' }, cors(req)) });
// a short mail to the maker through the Drive script (needs the new drive-apps-script.gs; the old one ignores it)
async function mailMaker(env, subject, text) {
  if (!env.DRIVE_URL || !env.DRIVE_KEY) return false;
  const r = await fetch(env.DRIVE_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, redirect: 'follow', body: JSON.stringify({ key: env.DRIVE_KEY, alert: { subject, text } }) }).catch(() => null);
  return !!(r && r.ok);
}
function withGuard(env, ctx) {
  const kv = env.RESULTS, later = p => { p = p.catch(() => { }); try { ctx && ctx.waitUntil && ctx.waitUntil(p); } catch (e) { } };
  const RESULTS = {
    get: (...a) => kv.get(...a), list: (...a) => kv.list(...a), delete: (...a) => kv.delete(...a), getWithMetadata: (...a) => kv.getWithMetadata(...a),
    async put(...a) {
      const r = await kv.put(...a);
      if (Math.random() < 1 / W_STEP) later((async () => {
        const day = utcDay(Date.now()), was = Math.max(+(await kv.get('cnt:w:' + day)) || 0, guard.day === day ? guard.n : 0), n = was + W_STEP, lim = writeLimit(env);
        guard.day = day; guard.n = n; guard.at = Date.now();
        await kv.put('cnt:w:' + day, String(n), { expirationTtl: 10 * 86400 });
        for (const pc of [90, 70]) if (was < lim * pc / 100 && n >= lim * pc / 100) {
          await mailMaker(env, `OMR Checker: ${pc}% of today's server writes used`, `About ${n} of ${lim} storage writes are used today. ${pc === 90 ? 'Phone counts and problem reports are paused so payments and Pro keep working. ' : ''}The count starts again at 5:30 am. If this mail comes often, take the Cloudflare Workers Paid plan.`);
          break;
        }
      })());
      return r;
    }
  };
  return Object.assign({}, env, { RESULTS });
}
const normName = n => String(n).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 80);
const istDay = ms => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10);
const ALLOW = ['https://omr-checker-bzj.pages.dev', 'https://22f3000982.github.io'];

function cors(req) {
  const o = req.headers.get('Origin') || '';
  return { 'Access-Control-Allow-Origin': ALLOW.includes(o) ? o : ALLOW[0], 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Name, X-Tag, X-Mime, X-Info, X-Count, Authorization', 'Access-Control-Max-Age': '7200', 'Vary': 'Origin' };
}
function b64(buf) {
  const b = new Uint8Array(buf); let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
async function statsPage(env, days, t) {
  const since = Date.now() - days * 86400e3, logs = [];
  let cursor;
  for (let p = 0; p < 10; p++) {
    const l = await env.RESULTS.list({ prefix: 'log:', cursor, limit: 1000 });
    const keys = l.keys.filter(k => +k.name.split(':')[1] >= since);
    const vals = await Promise.all(keys.map(k => env.RESULTS.get(k.name, { type: 'json' })));
    logs.push(...vals.filter(Boolean));
    if (l.list_complete) break; cursor = l.cursor;
  }
  const add = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
  let n = 0, ok = 0, check = 0, ms = 0; const err = {}, ver = {}, dev = {}, ids = new Set(), js = [], byDay = {}, fails = [];
  for (const d of logs) {
    ids.add(d.id);
    const s = d.sheets;
    if (s) {
      n += s.n; ok += s.ok; check += s.check || 0; ms += s.ms || 0;
      for (const k in s.err || {}) add(err, k, s.err[k]);
      for (const f of s.fails || []) fails.push(Object.assign({ v: d.v, dev: (d.dev && (d.dev.model || d.dev.os)) || '' }, f));
      add(ver, d.v || '?', s.n);
      const dv = d.dev || {}; add(dev, `${dv.model || dv.os || '?'} · ${dv.mem || '?'} GB · ${dv.lanes || 1} reader(s)`, s.n);
      const day = new Date(d.at + 5.5 * 3600e3).toISOString().slice(0, 10); add(byDay, day, s.n);
    }
    for (const e of d.js || []) js.push({ m: e.m, at: e.at, v: d.v, dev: (d.dev && (d.dev.model || d.dev.os)) || '' });
  }
  // photos sent on purpose by teachers
  const photos = []; let pc;
  for (let p = 0; p < 3; p++) {
    const l = await env.RESULTS.list({ prefix: 'photo:', cursor: pc, limit: 1000 });
    for (const k of l.keys) if (+k.name.split(':')[1] >= since) { let i = {}; try { i = JSON.parse((k.metadata && k.metadata.i) || '{}'); } catch (e) { } photos.push({ key: k.name, i }); }
    if (l.list_complete) break; pc = l.cursor;
  }
  const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : '-';
  const when = t => new Date(t + 5.5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
  const esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const tbl = (o, h1, h2, total) => `<table><tr><th>${h1}</th><th>${h2}</th>${total ? '<th>%</th>' : ''}</tr>` + Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td>${total ? `<td>${pct(v, total)}</td>` : ''}</tr>`).join('') + '</table>';
  const names = { bent: 'Bent / tilted sheet', design: "Doesn't match a saved design", too_few_q: 'Sheet has fewer questions than the test', no_bubbles: 'No bubbles found', crash_photo: 'Photo stopped the app twice', not_saved: 'Photo not saved before app closed', open_fail: 'Photo could not be opened', other: 'Other' };
  const errN = {}; for (const k in err) errN[names[k] || k] = err[k];
  const fail = n - ok;
  return `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>OMR Checker reports</title>
<style>body{font:15px system-ui,sans-serif;margin:16px;max-width:860px;color:#1d1b1c}h1{color:#9b1d43;font-size:22px}h2{font-size:17px;margin:22px 0 6px}
.cards{display:flex;flex-wrap:wrap;gap:10px}.c{background:#f7eef1;border-radius:12px;padding:10px 14px;min-width:120px}.c b{display:block;font-size:24px;color:#9b1d43}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #eee;padding:6px 8px;text-align:left;vertical-align:top}th{background:#9b1d43;color:#fff}a{color:#9b1d43}</style>
<h1>OMR Checker: problem reports</h1>
<p>Last ${days} days · <a href="?t=${encodeURIComponent(t)}&days=1">1 day</a> · <a href="?t=${encodeURIComponent(t)}&days=7">7 days</a> · <a href="?t=${encodeURIComponent(t)}&days=30">30 days</a> · <a href="?t=${encodeURIComponent(t)}&days=90">90 days</a></p>
<div class="cards"><div class="c"><b>${n}</b>sheets checked</div><div class="c"><b>${pct(fail, n)}</b>failed (${fail})</div><div class="c"><b>${pct(check, n)}</b>needed a check</div><div class="c"><b>${n ? (ms / n / 1000).toFixed(1) + ' s' : '-'}</b>per sheet (marks)</div><div class="c"><b>${ids.size}</b>phones</div></div>
<h2>Why sheets failed</h2>${fail ? tbl(errN, 'Problem', 'Sheets', n) : '<p>No failed sheets.</p>'}
<h2>Failed sheets: exact messages (latest 50)</h2>${fails.length ? '<table><tr><th>When</th><th>Message shown to the teacher</th><th>Found</th><th>Test</th><th>Saved designs</th><th>Tries · time</th><th>Phone · version</th></tr>' + fails.sort((a, b) => b.at - a.at).slice(0, 50).map(f => `<tr><td>${when(f.at)}</td><td>${esc(f.msg)}</td><td>${esc(f.found || '-')}</td><td>${f.q} Q · ${f.opts} options · ${esc(f.strict || '')}</td><td>${esc((f.designs || []).join(' | '))}</td><td>${f.tries || '-'} · ${f.ms ? (f.ms / 1000).toFixed(1) + ' s' : '-'}</td><td>${esc(f.dev)} · ${esc(f.v || '')}</td></tr>`).join('') + '</table>' : '<p>No failed sheets.</p>'}
<h2>Photos sent by teachers (kept 30 days)</h2>${photos.length ? '<table><tr><th>When</th><th>Photo</th><th>Message</th><th>Found</th><th>Test</th><th>Phone · version</th></tr>' + photos.sort((a, b) => b.key.localeCompare(a.key)).slice(0, 50).map(p => `<tr><td>${when(p.i.at || +p.key.split(':')[1])}</td><td><a href="/stats/photo/${p.key}?t=${encodeURIComponent(t)}" target="_blank">Open photo</a></td><td>${esc(p.i.err || '')}</td><td>${esc(p.i.found || '-')}</td><td>${p.i.q || '?'} Q · ${esc((p.i.designs || []).join(' | '))}</td><td>${esc((p.i.dev && (p.i.dev.model || p.i.dev.os)) || '')} · ${esc(p.i.v || '')}</td></tr>`).join('') + '</table>' : '<p>No photos sent.</p>'}
<h2>Sheets per day</h2>${tbl(byDay, 'Day', 'Sheets')}
<h2>App versions</h2>${tbl(ver, 'Version', 'Sheets')}
<h2>Phones</h2>${tbl(dev, 'Phone', 'Sheets')}
<h2>App errors (latest 30)</h2>${js.length ? '<table><tr><th>When</th><th>Error</th><th>Version</th><th>Phone</th></tr>' + js.sort((a, b) => b.at - a.at).slice(0, 30).map(e => `<tr><td>${new Date(e.at + 5.5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ')}</td><td>${esc(e.m)}</td><td>${esc(e.v || '')}</td><td>${esc(e.dev)}</td></tr>`).join('') + '</table>' : '<p>No app errors.</p>'}`;
}

// ---------- Admin sign-in ----------
// The password is sent once, in the body of POST /admin/login. The answer is a signed ticket (7 days) that the admin page
// sends in the Authorization header, so the password is never in a link, in the browser's history or on the phone.
// sec:adm = a random signing key. Changing ADMIN_KEY, or "Sign out everywhere", ends every ticket.
// /stats opens as a page of its own, so it takes a view-only ticket in its link, good for 30 minutes.
const adm = { sk: '', at: 0, mail: 0 };
async function admKey(env, make) {
  if (adm.sk && Date.now() - adm.at < 60000) return adm.sk;
  let k = await env.RESULTS.get('sec:adm');
  if (!k && make) { k = id() + id() + id(); await env.RESULTS.put('sec:adm', k); }
  adm.sk = k || ''; adm.at = Date.now(); return adm.sk;
}
async function admTicket(env, scope, ms) { const b = `${scope}.${Date.now() + ms}.${id()}`; return b + '.' + await hmacHex(await admKey(env, true), b + '|' + await sha(env.ADMIN_KEY)); }
async function admCheck(env, t) {
  if (!env.ADMIN_KEY || !t) return '';
  const m = /^([av])\.(\d{13})\.([a-z0-9]+)\.([0-9a-f]{64})$/.exec(t); if (!m || +m[2] < Date.now()) return '';
  const k = await admKey(env); if (!k) return '';
  return sameStr(m[4], await hmacHex(k, `${m[1]}.${m[2]}.${m[3]}|` + await sha(env.ADMIN_KEY))) ? m[1] : '';
}
async function adminRoutes(req, env, url, ctx) {
  if (req.method !== 'POST') return new Response('Not found', { status: 404, headers: cors(req) });
  const P = url.pathname;
  if (P === '/admin/login') {
    if (!ALLOW.includes(req.headers.get('Origin') || '')) return new Response('Not allowed', { status: 403 });
    if (!env.ADMIN_KEY) return jres(req, { error: 'Add the secret ADMIN_KEY in Cloudflare first.' }, 503);
    // 5 wrong passwords from one connection: 15 minutes' wait (also kept in storage, so every server sees it)
    const who = await ipTag(req), lockKey = 'sec:lock:' + who, now = Date.now(), wait = { error: 'Too many wrong passwords. Try again after 15 minutes.', wait: 15 };
    const b = rate.bad.get(who) || { n: 0, at: now }; if (now - b.at > 15 * 60000) { b.n = 0; b.at = now; }
    if (b.n >= 5 || (who && await env.RESULTS.get(lockKey))) return jres(req, wait, 429);
    let d = {}; try { d = JSON.parse(await req.text()); } catch (e) { }
    if (!sameStr(await sha(String(d.password || '')), await sha(env.ADMIN_KEY))) {
      b.n++; b.at = now; if (rate.bad.size > 5000) rate.bad.clear(); rate.bad.set(who, b);
      if (b.n >= 5) {
        if (who) await env.RESULTS.put(lockKey, '1', { expirationTtl: 900 }).catch(() => { });
        if (now - adm.mail > 3600e3) { adm.mail = now; ctx.waitUntil(mailMaker(env, 'OMR Checker: wrong admin passwords', 'Someone typed a wrong admin password 5 times, so that connection is stopped for 15 minutes. If it was not you, make ADMIN_KEY longer in Cloudflare (omr-share > Settings > Variables and Secrets).')); }
        return jres(req, wait, 429);
      }
      return jres(req, { error: `Wrong password. ${5 - b.n} tr${5 - b.n === 1 ? 'y' : 'ies'} left.` }, 403);
    }
    rate.bad.delete(who);
    return jres(req, { ticket: await admTicket(env, 'a', 7 * 864e5), weak: env.ADMIN_KEY.length < 12 });
  }
  if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
  if (P === '/admin/view') return jres(req, { ticket: await admTicket(env, 'v', 30 * 60000) });
  if (P === '/admin/logout-all') { adm.sk = ''; await env.RESULTS.put('sec:adm', id() + id() + id()); return jres(req, { ok: true }); }
  return new Response('Not found', { status: 404, headers: cors(req) });
}

// ---------- Limits per phone and per connection ----------
// Counted in this server's memory for one hour, so counting costs no storage. A connection that goes 3 times over its limit is
// stopped everywhere for an hour (one small record). Many phones can share one mobile connection, so its limits are wide.
// [path, method, per phone, per connection]
const LIMITS = [['/pay/order', 'POST', 10, 60], ['/pay/verify', 'POST', 20, 100], ['/pay/quote', 'GET', 40, 120], ['/lic/restore', 'POST', 8, 30], ['/ref/join', 'POST', 8, 40], ['/ref', 'GET', 60, 300],
  ['/acct/login', 'POST', 10, 60], ['/acct/token', 'POST', 30, 300], ['/designs/mine', 'POST', 30, 150], ['/usage', 'POST', 12, 200], ['/log', 'POST', 10, 150], ['/photo', 'POST', 15, 40], ['/upload', 'POST', 40, 200], ['/drive', 'POST', 80, 400], ['/ai', 'POST', 1000, 5000], ['/join', 'POST', 10, 60]];
const rate = { hits: new Map(), bad: new Map(), stop: new Map() };
async function ipTag(req) { const ip = req.headers.get('CF-Connecting-IP') || ''; return ip ? (await sha('omr|' + (ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip))).slice(0, 16) : ''; }
function hit(key, max) {
  const now = Date.now(); let h = rate.hits.get(key);
  if (!h || now > h.end) { if (rate.hits.size > 20000) rate.hits.clear(); h = { n: 0, end: now + 3600e3 }; rate.hits.set(key, h); }
  return ++h.n > max ? h.n : 0;
}
const busyRes = req => jres(req, { error: 'Too many tries from here. Please wait an hour, or message on WhatsApp.', limit: true, kind: 'minute' }, 429);
async function limited(req, env, url) {
  const L = LIMITS.find(l => l[0] === url.pathname && l[1] === req.method); if (!L) return null;
  const who = await ipTag(req);
  if (who) {
    const c = rate.stop.get(who);
    if (!c || Date.now() > c.at) { if (rate.stop.size > 5000) rate.stop.clear(); rate.stop.set(who, { on: !!(await env.RESULTS.get('sec:stop:' + who)), at: Date.now() + 300000 }); }
    if (rate.stop.get(who).on) return busyRes(req);
    const n = hit(who + L[0], L[3]);
    if (n === L[3] * 3) { rate.stop.set(who, { on: true, at: Date.now() + 3600e3 }); await env.RESULTS.put('sec:stop:' + who, '1', { expirationTtl: 3600 }).catch(() => { }); }
    if (n) return busyRes(req);
  }
  // the phone number comes in the link, or inside a small message
  let pid = pidOf(url.searchParams.get('id'));
  if (!pid && req.method === 'POST' && !['/upload', '/drive', '/photo', '/ai'].includes(L[0])) { try { pid = pidOf(JSON.parse(await req.clone().text()).id); } catch (e) { } }
  return pid && hit(pid + L[0], L[2]) ? busyRes(req) : null;
}
// Until this day the app's older version (which does not send the phone number) may still save to Drive and make links.
const OLD_APP_UNTIL = Date.parse('2027-01-01T00:00:00+05:30');

// ---------- Pro licences ----------
const RZP_KEY_ID = 'rzp_live_TwyNU2xqhwqTrt';                  // public key id (the secret is only in RZP_KEY_SECRET)
const PLANS = { m: { amt: 199900, days: 31, name: '1 month' }, h: { amt: 499900, days: 183, name: '6 months' }, y: { amt: 999900, days: 366, name: '12 months' } };
// Refer & earn: when a phone that joined with your code buys its first plan, your next purchase gets this much off
const REF_PCT = { m: 5, h: 10, y: 20 };
// Phones that already used the app before Pro started are Vidya Kunj phones: free for ever.
const VK_BEFORE = Date.parse('2026-12-14T00:00:00+05:30');
const MAX_MOVES = 3;
const pidOf = v => String(v || '').replace(/[^a-z0-9]/g, '').slice(0, 40);
const jres = (req, o, status) => Response.json(o, { status: status || 200, headers: Object.assign({ 'Cache-Control': 'no-store' }, cors(req)) });
const isAdmin = (env, url) => url.admin === 'a';      // set in fetch() from the signed admin ticket
async function hmacHex(secret, msg) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function sameStr(a, b) { a = String(a); b = String(b); if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
async function getLic(env, pid) {
  let lic = await env.RESULTS.get('lic:' + pid, { type: 'json' });
  if (!lic) {
    const ph = await env.RESULTS.get('phone:' + pid, { type: 'json' });
    const cut = +(await env.RESULTS.get('meta:vkbefore')) || VK_BEFORE;
    if (ph && ph.first && ph.first < cut) { lic = { kind: 'vk', since: Date.now(), auto: 1, name: ph.coaching || '' }; await env.RESULTS.put('lic:' + pid, JSON.stringify(lic)); }
  }
  return lic;
}
const GOOGLE_CLIENT_ID = '296950846848-dhb3a0u3jifr2oag4n2obj69tugg6kkj.apps.googleusercontent.com';   // public
// What a phone gets: its licence, plus free (Vidya Kunj) when its coaching is marked free, and blocked when the maker blocked it.
async function effView(env, pid, full) {
  const [lic, cid, blk, em] = await Promise.all([getLic(env, pid), env.RESULTS.get('pc:' + pid), env.RESULTS.get('blk:' + pid), full ? env.RESULTS.get('ac:' + pid) : null]);
  const v = licView(lic); let coach = null;
  if (cid) {
    const c = await env.RESULTS.get('coach:' + cid, { type: 'json' });
    if (c) { coach = { id: c.id, name: c.name, vk: !!c.vk }; if (c.vk && !v.active) { v.kind = 'vk'; v.active = true; v.name = v.name || c.name; } }
  }
  v.blocked = !!blk; if (blk) v.active = false;
  if (full) { v.coach = coach; v.email = em || ''; v.ads = (await env.RESULTS.get('meta:ads', { type: 'json' })) || null; }
  return v;
}
const licView = lic => { lic = lic || {}; const now = Date.now(); return { kind: lic.kind || 'none', plan: lic.plan || '', until: lic.until || 0, name: lic.name || '', active: lic.kind === 'vk' || (lic.kind === 'paid' && lic.until > now), now }; };
async function couponOf(env, code, plan) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20); if (!code) return { pct: 0, code: '' };
  const c = await env.RESULTS.get('coupon:' + code, { type: 'json' });
  if (!c || (c.until && c.until < Date.now()) || (c.max && (c.used || 0) >= c.max) || (c.plans && plan && !c.plans.includes(plan))) return { bad: true, code };
  return { pct: c.pct, code };
}
const priceOf = (plan, pct) => Math.max(100, Math.round(PLANS[plan].amt * (100 - (pct || 0)) / 100));
// Turn on (or extend) Pro after a verified payment. Safe to call twice for the same payment.
async function grantPaid(env, ord, payment) {
  const done = await env.RESULTS.get('paid:' + payment);
  if (done) return getLic(env, done);
  const pid = ord.pid, plan = PLANS[ord.plan] ? ord.plan : 'm', now = Date.now();
  const lic = (await env.RESULTS.get('lic:' + pid, { type: 'json' })) || {};
  const pays = (lic.pays || []).concat(payment).slice(-50);
  let nl;
  // (a second try after a half-finished save must not add the days twice)
  if ((lic.pays || []).includes(payment)) nl = lic;
  else if (lic.kind === 'vk') nl = Object.assign({}, lic, { pays });
  else { const base = lic.kind === 'paid' && lic.until > now ? lic.until : now; nl = { kind: 'paid', plan, until: base + PLANS[plan].days * 864e5, name: ord.name || lic.name || '', pays, moves: lic.moves || 0, since: lic.since || now }; }
  await env.RESULTS.put('lic:' + pid, JSON.stringify(nl));
  await env.RESULTS.put('paid:' + payment, pid);
  await env.RESULTS.put(`pay:${now}:${payment}`, JSON.stringify({ pid, plan, amt: ord.amt, coupon: ord.coupon || (ord.rew ? `REFER ${ord.rewPct}%` : ''), name: ord.name || '', order: ord.order, at: now }));
  // the referral reward used for this payment is spent
  if (ord.rew) { const l = (await getJ(env, 'rew:' + pid)) || [], k = l.filter(x => x.id !== ord.rew); if (k.length !== l.length) await (k.length ? putJ(env, 'rew:' + pid, k) : env.RESULTS.delete('rew:' + pid)); }
  // this phone joined with someone's referral code: its first purchase gives that phone a discount on its next purchase
  const rb = await getJ(env, 'rb:' + pid);
  if (rb && !rb.done && rb.by !== pid) {
    rb.done = now; await putJ(env, 'rb:' + pid, rb);
    const l = (await getJ(env, 'rew:' + rb.by)) || [];
    l.push({ id: pid + ':' + now, pct: REF_PCT[plan] || REF_PCT.m, from: pid, plan, name: ord.name || '', at: now });
    await putJ(env, 'rew:' + rb.by, l.slice(-50));
    const r = await getJ(env, 'rcp:' + rb.by); if (r) { r.bought = (r.bought || 0) + 1; await putJ(env, 'rcp:' + rb.by, r); }
  }
  if (ord.coupon) { const c = await env.RESULTS.get('coupon:' + ord.coupon, { type: 'json' }); if (c) { c.used = (c.used || 0) + 1; await env.RESULTS.put('coupon:' + ord.coupon, JSON.stringify(c)); } }
  // a signed-in phone: the Pro now belongs to that Gmail account and follows it to a new phone
  const em = await env.RESULTS.get('ac:' + pid);
  if (em) { const a = await env.RESULTS.get('acct:' + em, { type: 'json' }); if (a && a.lic !== pid) { a.lic = pid; await env.RESULTS.put('acct:' + em, JSON.stringify(a)); } }
  return nl;
}
async function listAll(env, prefix, max) {
  const out = []; let cur;
  for (let p = 0; p < 20; p++) {
    const l = await env.RESULTS.list({ prefix, cursor: cur, limit: 1000 });
    out.push(...l.keys.map(k => k.name)); if (l.list_complete || out.length >= (max || 1e9)) break; cur = l.cursor;
  }
  return out;
}
async function proRoutes(req, env, url, ctx) {
  const P = url.pathname, okOrigin = ALLOW.includes(req.headers.get('Origin') || '');
  const body = async () => { try { return JSON.parse(await req.text()); } catch (e) { return {}; } };

  if (P === '/lic' && req.method === 'GET') {
    const pid = pidOf(url.searchParams.get('id')); if (!pid) return jres(req, { error: 'bad id' }, 400);
    return jres(req, await effView(env, pid, true));
  }
  if (P === '/pay/quote' && req.method === 'GET') {
    const plan = url.searchParams.get('plan'); if (!PLANS[plan]) return jres(req, { error: 'bad plan' }, 400);
    const c = await couponOf(env, url.searchParams.get('code'), plan);
    if (c.bad) return jres(req, { error: 'This coupon is not valid or has expired.' }, 404);
    // a referral reward and a coupon don't add up: the bigger one is used
    const pid = pidOf(url.searchParams.get('id')), rw = pid ? await bestRew(env, pid) : null, useRef = !!(rw && rw.pct > c.pct);
    const pct = useRef ? rw.pct : c.pct;
    return jres(req, { plan, pct, code: useRef ? '' : c.code, ref: rw ? rw.pct : 0, viaRef: useRef, amount: priceOf(plan, pct), full: PLANS[plan].amt });
  }
  if (P === '/pay/order' && req.method === 'POST') {
    if (!okOrigin) return new Response('Not allowed', { status: 403 });
    if (!env.RZP_KEY_SECRET) return jres(req, { error: 'Payments are not set up yet. Please message on WhatsApp.' }, 503);
    const d = await body(), pid = pidOf(d.id), plan = d.plan;
    if (!pid || !PLANS[plan]) return jres(req, { error: 'bad request' }, 400);
    let c = await couponOf(env, d.coupon, plan); if (c.bad) return jres(req, { error: 'This coupon is not valid or has expired.' }, 400);
    const rw = await bestRew(env, pid), useRef = !!(rw && rw.pct > c.pct);
    if (useRef) c = { pct: rw.pct, code: '' };
    const amt = priceOf(plan, c.pct), name = String(d.name || '').trim().slice(0, 60);
    const keyId = env.RZP_KEY_ID || RZP_KEY_ID;
    const r = await fetch('https://api.razorpay.com/v1/orders', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + btoa(keyId + ':' + env.RZP_KEY_SECRET) },
      body: JSON.stringify({ amount: amt, currency: 'INR', receipt: ('omr_' + pid).slice(0, 40), notes: { pid, plan, coupon: c.code, coaching: name } }) });
    const o = await r.json().catch(() => ({}));
    if (!r.ok || !o.id) return jres(req, { error: 'Could not start the payment. Try again in a minute.' }, 502);
    try { await env.RESULTS.put('ord:' + o.id, JSON.stringify({ pid, plan, coupon: c.code, rew: useRef ? rw.id : '', rewPct: useRef ? rw.pct : 0, amt, name, order: o.id, at: Date.now() }), { expirationTtl: 30 * 86400 }); }
    catch (e) { return jres(req, { error: 'The server is full for today, so no payment was started and no money was taken. Please try after 5:30 am, or message on WhatsApp.' }, 503); }
    return jres(req, { order: o.id, amount: amt, key: keyId, plan: PLANS[plan].name });
  }
  if (P === '/pay/verify' && req.method === 'POST') {
    if (!okOrigin) return new Response('Not allowed', { status: 403 });
    if (!env.RZP_KEY_SECRET) return jres(req, { error: 'not set up' }, 503);
    const d = await body(), pid = pidOf(d.id), order = String(d.order || ''), payment = String(d.payment || '');
    const ord = await env.RESULTS.get('ord:' + order, { type: 'json' });
    if (!ord || ord.pid !== pid) return jres(req, { error: 'Unknown order' }, 400);
    const want = await hmacHex(env.RZP_KEY_SECRET, order + '|' + payment);
    if (!sameStr(want, String(d.signature || ''))) return jres(req, { error: 'Payment could not be confirmed' }, 400);
    try { return jres(req, licView(await grantPaid(env, ord, payment))); }
    catch (e) { return jres(req, { error: 'Payment received. Pro will start by itself soon.', paid: true }, 503); }
  }
  if (P === '/pay/hook' && req.method === 'POST') {
    if (!env.RZP_WEBHOOK_SECRET) return new Response('off', { status: 503 });
    const raw = await req.text();
    const want = await hmacHex(env.RZP_WEBHOOK_SECRET, raw);
    if (!sameStr(want, req.headers.get('X-Razorpay-Signature') || '')) return new Response('bad signature', { status: 400 });
    let e = {}; try { e = JSON.parse(raw); } catch (x) { }
    const pay = e.payload && e.payload.payment && e.payload.payment.entity;
    if (pay && pay.order_id && (e.event === 'payment.captured' || e.event === 'order.paid')) {
      const ord = await env.RESULTS.get('ord:' + pay.order_id, { type: 'json' });
      if (ord && pay.amount >= ord.amt) await grantPaid(env, ord, pay.id);
    }
    return new Response('ok');
  }
  if (P === '/lic/restore' && req.method === 'POST') {
    if (!okOrigin) return new Response('Not allowed', { status: 403 });
    const d = await body(), pid = pidOf(d.id), payment = String(d.payment || '').trim();
    if (!pid || !/^pay_[A-Za-z0-9]{6,30}$/.test(payment)) return jres(req, { error: 'Type the payment ID exactly as in the Razorpay message (it starts with pay_).' }, 400);
    const old = await env.RESULTS.get('paid:' + payment);
    if (!old) return jres(req, { error: 'This payment ID was not found.' }, 404);
    if (old === pid) return jres(req, licView(await getLic(env, pid)));
    const lic = await env.RESULTS.get('lic:' + old, { type: 'json' });
    if (!lic || lic.kind === 'none') return jres(req, { error: 'This licence was already moved. Please message on WhatsApp.' }, 409);
    if ((lic.moves || 0) >= MAX_MOVES) return jres(req, { error: 'This licence has been moved too many times. Please message on WhatsApp.' }, 409);
    return jres(req, licView(await moveLic(env, old, pid, lic)));
  }

  // ----- manager -----
  if (P === '/pro' && req.method === 'GET') {
    if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
    const lk = await listAll(env, 'lic:');
    const lv = await Promise.all(lk.map(k => env.RESULTS.get(k, { type: 'json' })));
    const lics = [];
    for (let i = 0; i < lk.length; i++) {
      const id = lk[i].slice(4), l = lv[i]; if (!l || l.kind === 'none') continue;
      const [ph, nick] = await Promise.all([env.RESULTS.get('phone:' + id, { type: 'json' }), env.RESULTS.get('name:' + id)]);
      lics.push(Object.assign(licView(l), { id, moves: l.moves || 0, since: l.since || 0, auto: !!l.auto, model: ph ? (ph.model || ph.os || '') : '', coaching: (ph && ph.coaching) || '', nick: nick || '', last: ph ? ph.last : 0 }));
    }
    const pk = (await listAll(env, 'pay:')).sort().reverse().slice(0, 300);
    const pays = (await Promise.all(pk.map(k => env.RESULTS.get(k, { type: 'json' })))).filter(Boolean).map((p, i) => Object.assign(p, { payment: pk[i].split(':')[2] }));
    const ck = await listAll(env, 'coupon:');
    const coupons = (await Promise.all(ck.map(k => env.RESULTS.get(k, { type: 'json' })))).map((c, i) => Object.assign(c || {}, { code: ck[i].slice(7) }));
    const blocked = (await listAll(env, 'blk:')).map(k => k.slice(4));
    const ads = (await env.RESULTS.get('meta:ads', { type: 'json' })) || null;
    const lastbk = (await env.RESULTS.get('meta:lastbk', { type: 'json' })) || null;
    return jres(req, { lics, pays, coupons, plans: PLANS, refPct: REF_PCT, payments: !!env.RZP_KEY_SECRET, hook: !!env.RZP_WEBHOOK_SECRET, blocked, ads, login: !!env.GOOGLE_CLIENT_SECRET, lastbk, drive: !!(env.DRIVE_URL && env.DRIVE_KEY) });
  }
  if (P === '/pro/grant' && req.method === 'POST') {
    if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
    const d = await body(), pid = pidOf(d.id); if (!pid) return jres(req, { error: 'bad id' }, 400);
    const lic = (await env.RESULTS.get('lic:' + pid, { type: 'json' })) || {}, now = Date.now();
    let nl;
    if (d.kind === 'vk') nl = Object.assign({}, lic, { kind: 'vk', since: lic.since || now, auto: 0 });
    else if (d.kind === 'none') nl = Object.assign({}, lic, { kind: 'none', until: 0 });
    else if (d.kind === 'days') { const n = Math.max(-400, Math.min(800, Math.round(+d.days || 0))); const base = lic.kind === 'paid' && lic.until > now ? lic.until : now; nl = Object.assign({}, lic, { kind: 'paid', plan: lic.plan || 'gift', until: base + n * 864e5, since: lic.since || now }); }
    else return jres(req, { error: 'bad kind' }, 400);
    if (d.name !== undefined) nl.name = String(d.name).slice(0, 60);
    await env.RESULTS.put('lic:' + pid, JSON.stringify(nl));
    return jres(req, licView(nl));
  }
  if (P === '/pro/move' && req.method === 'POST') {
    if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
    const d = await body(), from = pidOf(d.from), to = pidOf(d.to);
    if (!from || !to || from === to) return jres(req, { error: 'bad ids' }, 400);
    const lic = await env.RESULTS.get('lic:' + from, { type: 'json' }); if (!lic || lic.kind === 'none') return jres(req, { error: 'no licence' }, 404);
    return jres(req, licView(await moveLic(env, from, to, lic, true)));
  }
  if (P === '/pro/block' && req.method === 'POST') {
    if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
    const d = await body(), pid = pidOf(d.id); if (!pid) return jres(req, { error: 'bad id' }, 400);
    if (d.block) await env.RESULTS.put('blk:' + pid, JSON.stringify({ at: Date.now(), why: String(d.why || '').slice(0, 100) })); else await env.RESULTS.delete('blk:' + pid);
    aiMem.lic.delete(pid);
    return jres(req, { ok: true, blocked: !!d.block });
  }
  if (P === '/pro/coupon' && req.method === 'POST') {
    if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
    const d = await body(), code = String(d.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
    if (!code) return jres(req, { error: 'Give a coupon code' }, 400);
    if (d.del) { await env.RESULTS.delete('coupon:' + code); return jres(req, { ok: true }); }
    const pct = Math.round(+d.pct * 10) / 10; if (!(pct > 0 && pct < 100)) return jres(req, { error: 'Discount must be between 1 and 99 %' }, 400);
    const old = (await env.RESULTS.get('coupon:' + code, { type: 'json' })) || {};
    const c = { pct, max: Math.max(0, Math.round(+d.max || 0)), until: +d.until || 0, used: old.used || 0, at: old.at || Date.now() };
    if (Array.isArray(d.plans) && d.plans.length) c.plans = d.plans.filter(p => PLANS[p]);
    await env.RESULTS.put('coupon:' + code, JSON.stringify(c));
    return jres(req, Object.assign({ code }, c));
  }
  return null;
}

// ---------- Gemini names with the maker's keys ----------
// No KV write per request (the free plan allows 1,000 writes a day): use counts are kept in memory and
// written at most once in 15 minutes; licences are cached in memory for 5 minutes.
const AI_MODEL = 'gemini-flash-lite-latest';
const aiMem = { lic: new Map(), bad: new Map(), next: Math.floor(Math.random() * 16), cnt: {}, flushed: 0 };
const istDayAi = t => new Date(t + 5.5 * 3600e3).toISOString().slice(0, 10);
async function aiFlush(env, force) {
  const now = Date.now(); if (!force && now - aiMem.flushed < 15 * 60000) return; aiMem.flushed = now;
  const cnt = aiMem.cnt; aiMem.cnt = {};
  for (const k in cnt) { const old = +(await env.RESULTS.get(k)) || 0; await env.RESULTS.put(k, String(old + cnt[k]), { expirationTtl: 40 * 86400 }); }
}
const aiCount = (k, n) => { aiMem.cnt[k] = (aiMem.cnt[k] || 0) + (n || 1); };
async function aiRoutes(req, env, url, ctx) {
  if (url.pathname === '/metrics') {
    if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
    const now = Date.now(), today = istDayAi(now);
    let cur, links = 0, linkBytes = 0, linksToday = 0, photos = 0, logs = 0, other = 0, oldLinks = 0, oldest = now;
    for (let p = 0; p < 40; p++) {
      const l = await env.RESULTS.list({ cursor: cur, limit: 1000 });
      for (const k of l.keys) {
        if (k.name.startsWith('photo:')) photos++;
        else if (k.name.startsWith('log:')) logs++;
        else if (!k.name.includes(':')) {
          links++; const m = k.metadata || {};
          if (m.size) linkBytes += m.size; else { linkBytes += 90000; oldLinks++; }
          if (m.at) { if (istDayAi(m.at) === today) linksToday++; if (m.at < oldest) oldest = m.at; }
        } else other++;
      }
      if (l.list_complete) break; cur = l.cursor;
    }
    const keys = (env.GEMINI_KEYS || '').split(',').map(x => x.trim()).filter(Boolean);
    await aiFlush(env, true);
    const days = []; for (let d = 0; d < 7; d++) days.push(istDayAi(now - d * 864e5));
    const ai = [];
    for (let i = 0; i < keys.length; i++) {
      const row = { key: i + 1, ends: keys[i].slice(-4), days: {} };
      for (const d of days) row.days[d] = { ok: +(await env.RESULTS.get(`aik:${d}:${i}:ok`)) || 0, limit: +(await env.RESULTS.get(`aik:${d}:${i}:lim`)) || 0, bad: +(await env.RESULTS.get(`aik:${d}:${i}:bad`)) || 0 };
      ai.push(row);
    }
    const aiNone = {}; for (const d of days) aiNone[d] = +(await env.RESULTS.get(`aik:${d}:none`)) || 0;
    const writes = {}; for (let d = 0; d < 7; d++) { const k = utcDay(now - d * 864e5); writes[k] = d ? +(await env.RESULTS.get('cnt:w:' + k)) || 0 : await writesToday(env, true); }
    const photoBytes = photos * 250000;   // photos are about 0.25 MB each
    return jres(req, { at: now, links, linksToday, linkBytes, oldLinks, oldest, photos, photoBytes, logs, other, storage: linkBytes + photoBytes + (logs + other) * 1500, limit: STORE_LIMIT, writesPerDay: writeLimit(env), writes, linkDays: DAYS, keys: keys.length, ai, aiNone, days });
  }
  // POST /ai?id=<phone id>: the body is a ready Gemini request (contents + generationConfig); passed on as it is
  if (req.method !== 'POST') return new Response('Not found', { status: 404 });
  if (!ALLOW.includes(req.headers.get('Origin') || '')) return new Response('Not allowed', { status: 403 });
  const keys = (env.GEMINI_KEYS || '').split(',').map(x => x.trim()).filter(Boolean);
  if (!keys.length) return jres(req, { error: 'Name reading is not set up yet.', kind: 'off' }, 503);
  const pid = pidOf(url.searchParams.get('id')); if (!pid) return jres(req, { error: 'bad id' }, 400);
  let lc = aiMem.lic.get(pid);
  if (!lc || Date.now() - lc.at > 5 * 60000) { lc = { v: await effView(env, pid), at: Date.now() }; aiMem.lic.set(pid, lc); }
  if (!lc.v.active) return jres(req, { error: lc.v.blocked ? 'This phone is blocked.' : 'Automatic names need Pro on this phone.', kind: 'pro' }, 402);
  const body = await req.text();
  if (body.length > 4 * 1024 * 1024) return jres(req, { error: 'Too big' }, 413);
  const day = istDayAi(Date.now());
  let minuteFull = 0, dayFull = 0;
  for (let t = 0; t < keys.length; t++) {
    const i = (aiMem.next + t) % keys.length;
    const badUntil = aiMem.bad.get(i) || 0; if (badUntil > Date.now()) { dayFull++; continue; }
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${AI_MODEL}:generateContent?key=${encodeURIComponent(keys[i])}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    if (r.ok) {
      aiMem.next = (i + 1) % keys.length; aiCount(`aik:${day}:${i}:ok`); ctx.waitUntil(aiFlush(env));
      return new Response(r.body, { headers: Object.assign({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, cors(req)) });
    }
    const j = await r.json().catch(() => ({})), msg = (j.error && j.error.message) || '';
    if (r.status === 429 && /day/i.test(msg)) { aiMem.bad.set(i, Date.now() + 3 * 3600e3); aiCount(`aik:${day}:${i}:lim`); dayFull++; }
    else if (r.status === 429) { aiMem.bad.set(i, Date.now() + 30000); minuteFull++; }
    else if (r.status === 400 && !/API key/i.test(msg)) { ctx.waitUntil(aiFlush(env)); return jres(req, { error: msg || 'Bad request', kind: 'bad' }, 400); }   // the request itself is wrong
    else { aiMem.bad.set(i, Date.now() + 10 * 60000); aiCount(`aik:${day}:${i}:bad`); }
  }
  aiCount(`aik:${day}:none`); ctx.waitUntil(aiFlush(env));
  return minuteFull ? jres(req, { error: 'Busy, try again in a minute.', kind: 'minute' }, 429)
    : jres(req, { error: "Today's limit of the app's name reading is used up.", kind: 'day' }, 429);
}

// ---------- OMR designs given by the maker ----------
const cleanDesign = d => {
  const blocks = (Array.isArray(d.blocks) ? d.blocks : String(d.blocks || '').split('+')).map(n => Math.round(+n)).filter(n => n > 0 && n <= 200).slice(0, 20);
  const opts = [2, 3, 4, 5, 6].includes(+d.opts) ? +d.opts : 4;
  return blocks.length ? { name: String(d.name || 'Design').trim().slice(0, 40) || 'Design', blocks, opts, at: Date.now() } : null;
};
const sameD = (a, b) => a.opts === b.opts && a.blocks.join('+') === b.blocks.join('+');
async function designRoutes(req, env, url) {
  const P = url.pathname;
  if (P === '/designs' && req.method === 'GET') {
    // designs given to this phone + every design of its coaching. managed: the app may drop given designs that are no longer here.
    const pid = pidOf(url.searchParams.get('id')); if (!pid) return jres(req, { error: 'bad id' }, 400);
    const [own, cid] = await Promise.all([env.RESULTS.get('dsg:' + pid, { type: 'json' }), env.RESULTS.get('pc:' + pid)]);
    const list = (own || []).slice(); let coach = null;
    if (cid) { const c = await env.RESULTS.get('coach:' + cid, { type: 'json' }); if (c) { coach = c.name; for (const d of c.designs || []) if (!list.some(y => sameD(y, d))) list.push(Object.assign({ coach: 1 }, d)); } }
    return jres(req, { designs: list, coach, managed: true });
  }
  if (P === '/designs/mine' && req.method === 'POST') {
    if (!ALLOW.includes(req.headers.get('Origin') || '')) return new Response('Not allowed', { status: 403 });
    let d = {}; try { d = JSON.parse(await req.text()); } catch (e) { }
    const pid = pidOf(d.id), x = cleanDesign(d); if (!pid || !x) return jres(req, { error: 'bad request' }, 400);
    // a phone not in a coaching: the design is kept with its phone ID (the admin page shows it; it can be added to a coaching later)
    const cid = await env.RESULTS.get('pc:' + pid), c = cid ? await env.RESULTS.get('coach:' + cid, { type: 'json' }) : null;
    if (!c) {
      const l = (await env.RESULTS.get('own:' + pid, { type: 'json' })) || [];
      if (!l.some(y => sameD(y, x))) { l.push(Object.assign(x, { at: Date.now() })); await env.RESULTS.put('own:' + pid, JSON.stringify(l.slice(-30))); }
      return jres(req, { shared: false, saved: true });
    }
    c.designs = c.designs || [];
    if (!c.designs.some(y => sameD(y, x))) { if (c.designs.length >= 30) return jres(req, { shared: false, full: true }); c.designs.push(Object.assign(x, { by: pid })); await env.RESULTS.put('coach:' + cid, JSON.stringify(c)); }
    return jres(req, { shared: true, coach: c.name });
  }
  if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
  if (P === '/designs/all' && req.method === 'GET') {
    const lib = (await env.RESULTS.get('meta:dsglib', { type: 'json' })) || [];
    const keys = await listAll(env, 'dsg:'), vals = await Promise.all(keys.map(k => env.RESULTS.get(k, { type: 'json' })));
    const given = {}; keys.forEach((k, i) => { if (vals[i] && vals[i].length) given[k.slice(4)] = vals[i]; });
    const ok2 = await listAll(env, 'own:'), ov = await Promise.all(ok2.map(k => env.RESULTS.get(k, { type: 'json' })));
    const own = {}; ok2.forEach((k, i) => { if (ov[i] && ov[i].length) own[k.slice(4)] = ov[i]; });
    return jres(req, { lib, given, own });
  }
  let d = {}; try { d = JSON.parse(await req.text()); } catch (e) { }
  const x = cleanDesign(d); if (!x) return jres(req, { error: 'Give the design as block sizes, e.g. 10+10+10+10+10' }, 400);
  if (P === '/designs/lib' && req.method === 'POST') {
    let lib = (await env.RESULTS.get('meta:dsglib', { type: 'json' })) || [];
    lib = lib.filter(y => !sameD(y, x)); if (!d.del) lib.unshift(x);
    await env.RESULTS.put('meta:dsglib', JSON.stringify(lib.slice(0, 200)));
    return jres(req, { lib });
  }
  if (P === '/designs/give' && req.method === 'POST') {
    const pid = pidOf(d.id); if (!pid) return jres(req, { error: 'bad id' }, 400);
    let list = (await env.RESULTS.get('dsg:' + pid, { type: 'json' })) || [];
    list = list.filter(y => !sameD(y, x)); if (!d.del) list.unshift(x);
    if (list.length) await env.RESULTS.put('dsg:' + pid, JSON.stringify(list.slice(0, 50))); else await env.RESULTS.delete('dsg:' + pid);
    return jres(req, { designs: list });
  }
  return new Response('Not found', { status: 404, headers: cors(req) });
}
// ---------- Coachings: a name, its OMR designs, its phones and Gmail accounts ----------
const cleanEmail = e => { e = String(e || '').trim().toLowerCase().slice(0, 100); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : ''; };
const getJ = (env, k) => env.RESULTS.get(k, { type: 'json' });
const putJ = (env, k, v) => env.RESULTS.put(k, JSON.stringify(v));
// put a phone in a coaching (a phone is in one coaching at a time)
async function linkPhone(env, cid, pid, c) {
  const old = await env.RESULTS.get('pc:' + pid);
  if (old && old !== cid) { const o = await getJ(env, 'coach:' + old); if (o) { o.phones = (o.phones || []).filter(x => x !== pid); await putJ(env, 'coach:' + old, o); } }
  c = c || await getJ(env, 'coach:' + cid); if (!c) return null;
  // designs this phone saved before it joined go to the coaching
  const own = await getJ(env, 'own:' + pid); let ch = false;
  if (own && own.length) { c.designs = c.designs || []; for (const d of own) if (!c.designs.some(y => sameD(y, d)) && c.designs.length < 30) { c.designs.push(Object.assign({}, d, { by: pid })); ch = true; } await env.RESULTS.delete('own:' + pid); }
  if (!(c.phones || []).includes(pid)) { c.phones = (c.phones || []).concat(pid).slice(-200); ch = true; }
  if (ch) await putJ(env, 'coach:' + cid, c);
  if (old !== cid) await env.RESULTS.put('pc:' + pid, cid);
  aiMem.lic.delete(pid);
  return c;
}
// the account forgets a coaching it was taken out of (else its next sign-in would join it again)
async function dropCid(env, em, cid) { const a = await getJ(env, 'acct:' + em); if (a && a.cid === cid) { a.cid = ''; await putJ(env, 'acct:' + em, a); } }
// a QR for the phones of one coaching: works for 3 days and for as many phones as the maker chose
const invCode = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
const invNew = () => { let s = ''; while (s.length < 10) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && s.length < 10) s += 'ABCDEFGHJKLMNPQRSTUVWXYZ2345678'[b % 31]; return s; };
async function joinRoute(req, env) {
  if (!ALLOW.includes(req.headers.get('Origin') || '')) return new Response('Not allowed', { status: 403 });
  let d = {}; try { d = JSON.parse(await req.text()); } catch (e) { }
  const pid = pidOf(d.id), code = invCode(d.code); if (!pid || code.length !== 10) return jres(req, { error: 'This QR is not right.' }, 400);
  const v = await getJ(env, 'inv:' + code); if (!v || v.until < Date.now()) return jres(req, { error: 'This QR has ended. Ask for a new one.' }, 404);
  if (await env.RESULTS.get('blk:' + pid)) return jres(req, { error: 'This phone is blocked.' }, 403);
  const again = v.used.some(u => u.pid === pid);
  if (!again && v.used.length >= v.max) return jres(req, { error: `This QR was already used on ${v.max} phone${v.max === 1 ? '' : 's'}. Ask for a new one.` }, 409);
  let c = await getJ(env, 'coach:' + v.cid); if (!c) return jres(req, { error: 'This QR has ended. Ask for a new one.' }, 404);
  if (v.design && !(c.designs || []).some(y => sameD(y, v.design))) c.designs = [v.design].concat(c.designs || []).slice(0, 30);      // (this copy of the coaching may be a minute old)
  if (!again) { v.used.push({ pid, at: Date.now(), model: String(d.model || '').replace(/[<>&"]/g, '').slice(0, 40) }); await env.RESULTS.put('inv:' + code, JSON.stringify(v), { expirationTtl: Math.max(3600, Math.round((v.until - Date.now()) / 1000) + 86400) }); }
  c = await linkPhone(env, v.cid, pid, c);
  // free days: once for a phone, and never on top of a paid, free or earlier licence
  let lic = await getLic(env, pid);
  if (v.days && !again && (!lic || (lic.kind !== 'vk' && !lic.trial && !(lic.pays || []).length && !(lic.kind === 'paid' && lic.until > Date.now())))) {
    const now = Date.now(); lic = Object.assign({}, lic || {}, { kind: 'paid', plan: 'gift', until: now + v.days * 864e5, since: (lic && lic.since) || now, trial: now, name: (lic && lic.name) || c.name }); await env.RESULTS.put('lic:' + pid, JSON.stringify(lic));
  }
  aiMem.lic.delete(pid);
  const L = licView(lic); if (c.vk && !L.active) { L.kind = 'vk'; L.active = true; } L.coach = { id: c.id, name: c.name, vk: !!c.vk }; L.blocked = false;
  return jres(req, { coach: c.name, designs: c.designs || [], lic: L });
}
async function coachRoutes(req, env, url) {
  if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
  const P = url.pathname;
  if (P === '/coach/all' && req.method === 'GET') {
    const keys = await listAll(env, 'coach:');
    const coaches = (await Promise.all(keys.map(k => getJ(env, k)))).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    return jres(req, { coaches });
  }
  if (P === '/coach/invite' && req.method === 'GET') { const v = await getJ(env, 'inv:' + invCode(url.searchParams.get('code'))); return v ? jres(req, { used: v.used, max: v.max, until: v.until }) : jres(req, { error: 'This QR has ended' }, 404); }
  if (req.method !== 'POST') return new Response('Not found', { status: 404, headers: cors(req) });
  let d = {}; try { d = JSON.parse(await req.text()); } catch (e) { }
  // everything for a new coaching in one request (so nothing is read back before it was saved)
  if (P === '/coach/setup') {
    const old = d.cid ? await getJ(env, 'coach:' + String(d.cid).replace(/[^a-z0-9]/g, '').slice(0, 20)) : null, name = String(d.name || (old && old.name) || '').trim().slice(0, 60);
    if (d.cid && !old) return jres(req, { error: 'No such coaching' }, 404); if (!name) return jres(req, { error: 'Give the coaching a name' }, 400);
    const x = d.design ? cleanDesign(d.design) : null; if (d.design && !x) return jres(req, { error: 'Give the design as block sizes, e.g. 10+10+10+10+10' }, 400);
    const c = old || { id: id().slice(0, 10), name, designs: [], phones: [], emails: [], at: Date.now() };
    if (x) c.designs = [x].concat((c.designs || []).filter(y => !sameD(y, x))).slice(0, 30);
    if (!old || x) await putJ(env, 'coach:' + c.id, c);
    const days = Math.max(0, Math.min(31, Math.round(+d.days || 0))), max = Math.max(1, Math.min(20, Math.round(+d.max || 1))), until = Date.now() + 3 * 864e5, code = invNew();
    await env.RESULTS.put('inv:' + code, JSON.stringify({ cid: c.id, name: c.name, design: x, days, max, at: Date.now(), until, used: [] }), { expirationTtl: 4 * 86400 });
    return jres(req, { code, coach: c, days, max, until });
  }
  if (P === '/coach/save') {
    const name = String(d.name || '').trim().slice(0, 60); if (!name) return jres(req, { error: 'Give the coaching a name' }, 400);
    const cid = String(d.id || '').replace(/[^a-z0-9]/g, '').slice(0, 20) || id().slice(0, 10);
    const c = (await getJ(env, 'coach:' + cid)) || { id: cid, name, designs: [], phones: [], emails: [], at: Date.now() };
    c.name = name; if (d.vk !== undefined) c.vk = !!d.vk;
    await putJ(env, 'coach:' + cid, c);
    for (const p of c.phones || []) aiMem.lic.delete(p);
    return jres(req, c);
  }
  const cid = String(d.cid || d.id || '').replace(/[^a-z0-9]/g, '').slice(0, 20);
  const c = cid && await getJ(env, 'coach:' + cid); if (!c) return jres(req, { error: 'No such coaching' }, 404);
  if (P === '/coach/del') {
    for (const p of c.phones || []) if ((await env.RESULTS.get('pc:' + p)) === cid) await env.RESULTS.delete('pc:' + p);
    for (const e of c.emails || []) { if ((await env.RESULTS.get('ce:' + e)) === cid) await env.RESULTS.delete('ce:' + e); await dropCid(env, e, cid); }
    await env.RESULTS.delete('coach:' + cid);
    return jres(req, { ok: true });
  }
  if (P === '/coach/phone') {
    const pid = pidOf(d.pid); if (!pid) return jres(req, { error: 'bad phone' }, 400);
    if (d.del) { c.phones = (c.phones || []).filter(x => x !== pid); await putJ(env, 'coach:' + cid, c); if ((await env.RESULTS.get('pc:' + pid)) === cid) await env.RESULTS.delete('pc:' + pid); aiMem.lic.delete(pid); return jres(req, c); }
    return jres(req, await linkPhone(env, cid, pid, c));
  }
  if (P === '/coach/email') {
    const em = cleanEmail(d.email); if (!em) return jres(req, { error: 'Type a full Gmail address' }, 400);
    if (d.del) { c.emails = (c.emails || []).filter(x => x !== em); c.out = [em].concat((c.out || []).filter(x => x !== em)).slice(0, 50); await dropCid(env, em, cid); await putJ(env, 'coach:' + cid, c); if ((await env.RESULTS.get('ce:' + em)) === cid) await env.RESULTS.delete('ce:' + em); return jres(req, c); }
    if (!(c.emails || []).includes(em)) { c.emails = (c.emails || []).concat(em).slice(-50); c.out = (c.out || []).filter(x => x !== em); await putJ(env, 'coach:' + cid, c); }
    await env.RESULTS.put('ce:' + em, cid);
    // that account's phones join the coaching now
    const a = await getJ(env, 'acct:' + em);
    if (a) { a.cid = cid; await putJ(env, 'acct:' + em, a); let cc = await getJ(env, 'coach:' + cid); for (const p of a.pids || []) cc = await linkPhone(env, cid, p, cc); return jres(req, cc); }
    return jres(req, c);
  }
  if (P === '/coach/design') {
    const x = cleanDesign(d); if (!x) return jres(req, { error: 'Give the design as block sizes, e.g. 10+10+10+10+10' }, 400);
    c.designs = (c.designs || []).filter(y => !sameD(y, x)); if (!d.del) c.designs.unshift(x);
    await putJ(env, 'coach:' + cid, c);
    return jres(req, c);
  }
  return new Response('Not found', { status: 404, headers: cors(req) });
}

// ---------- Optional Google sign-in ----------
// The app gets a one-time code from Google; this Worker swaps it for tokens with the client secret (Worker secret
// GOOGLE_CLIENT_SECRET). The account keeps: name, Gmail, phones, coaching, which phone holds the Pro, and a refresh
// token that only allows the app's own hidden folder in that user's Drive (for daily backups). No backup is kept here.
const b64urlJson = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const bin = atob(s); return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)))); };
async function sha(s) { const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); }
async function googleToken(env, params) {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(Object.assign({ client_id: GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET }, params)) });
  const j = await r.json().catch(() => ({})); return { ok: r.ok, j };
}
async function acctRoutes(req, env, url) {
  const P = url.pathname;
  if (P === '/acct/all' && req.method === 'GET') {
    if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
    const keys = await listAll(env, 'acct:');
    const accts = (await Promise.all(keys.map(k => getJ(env, k)))).filter(Boolean).map(a => ({ email: a.email, name: a.name, pids: a.pids || [], cid: a.cid || '', lic: a.lic || '', since: a.since, last: a.last, drive: !!a.rt }));
    return jres(req, { accts });
  }
  if (req.method !== 'POST') return new Response('Not found', { status: 404, headers: cors(req) });
  if (!ALLOW.includes(req.headers.get('Origin') || '')) return new Response('Not allowed', { status: 403 });
  if (!env.GOOGLE_CLIENT_SECRET) return jres(req, { error: 'Google sign-in is not set up yet.' }, 503);
  let d = {}; try { d = JSON.parse(await req.text()); } catch (e) { }
  const pid = pidOf(d.id); if (!pid) return jres(req, { error: 'bad id' }, 400);
  if (await env.RESULTS.get('blk:' + pid)) return jres(req, { error: 'This phone is blocked.' }, 403);
  const now = Date.now();
  if (P === '/acct/login') {
    const { ok, j } = await googleToken(env, { code: String(d.code || ''), redirect_uri: 'postmessage', grant_type: 'authorization_code' });
    if (!ok || !j.id_token) return jres(req, { error: 'Google sign-in did not finish. Try again.' }, 400);
    let tk = {}; try { tk = b64urlJson(j.id_token.split('.')[1]); } catch (e) { }
    const email = cleanEmail(tk.email);
    if (tk.aud !== GOOGLE_CLIENT_ID || !email || tk.email_verified === false) return jres(req, { error: 'Google sign-in could not be checked.' }, 400);
    const a = (await getJ(env, 'acct:' + email)) || { email, since: now, pids: [], ph: {} };
    const sess = id() + id();
    a.name = String(tk.name || a.name || '').slice(0, 60); a.last = now; if (j.refresh_token) a.rt = j.refresh_token;
    a.pids = [pid].concat((a.pids || []).filter(x => x !== pid)).slice(0, 10);
    a.ph = a.ph || {}; a.ph[pid] = await sha(sess); for (const k in a.ph) if (!a.pids.includes(k)) delete a.ph[k];
    // coaching: the account's, or one that lists this Gmail, or the one this phone is already in
    // (a Gmail the maker took out of a coaching is not put back by itself)
    let joined = '';
    for (const cid of [a.cid, await env.RESULTS.get('ce:' + email), await env.RESULTS.get('pc:' + pid)]) {
      if (!cid || joined) continue;
      const c0 = await getJ(env, 'coach:' + cid); if (!c0 || (c0.out || []).includes(email)) continue;
      const c = await linkPhone(env, cid, pid, c0); if (!c) continue;
      joined = cid;
      if (!(c.emails || []).includes(email)) { c.emails = (c.emails || []).concat(email).slice(-50); await putJ(env, 'coach:' + cid, c); await env.RESULTS.put('ce:' + email, cid); }
    }
    a.cid = joined;
    // Pro follows the account: a paid licence on another phone of this account moves here
    const here = await getLic(env, pid), hereOn = !!(here && here.kind === 'paid' && here.until > now);
    if (a.lic && a.lic !== pid) {
      const L = await getJ(env, 'lic:' + a.lic);
      // (at most once a day, so one account can't keep two phones going by signing in turn by turn)
      if (L && L.kind === 'paid' && L.until > now) { if (now - (a.mv || 0) > 864e5) { await moveLic(env, a.lic, pid, L, true); a.lic = pid; a.mv = now; } }
      else if (hereOn) a.lic = pid;
    } else if (hereOn) a.lic = pid;
    await putJ(env, 'acct:' + email, a);
    if ((await env.RESULTS.get('ac:' + pid)) !== email) await env.RESULTS.put('ac:' + pid, email);
    aiMem.lic.delete(pid);
    return jres(req, { email, name: a.name, sess, token: j.access_token || '', exp: now + ((+j.expires_in || 3600) - 120) * 1000, drive: !!a.rt, lic: await effView(env, pid, true) });
  }
  const email = cleanEmail(d.email), a = email && await getJ(env, 'acct:' + email);
  if (!a || !a.ph || a.ph[pid] !== await sha(String(d.sess || ''))) return jres(req, { error: 'Please sign in again.', relogin: true }, 401);
  if (P === '/acct/token') {
    if (!a.rt) return jres(req, { error: 'Please sign in again to allow Drive backup.', relogin: true }, 409);
    const { ok, j } = await googleToken(env, { refresh_token: a.rt, grant_type: 'refresh_token' });
    if (!ok || !j.access_token) { if (j.error === 'invalid_grant') { delete a.rt; await putJ(env, 'acct:' + email, a); } return jres(req, { error: 'Please sign in again to allow Drive backup.', relogin: true }, 409); }
    return jres(req, { token: j.access_token, exp: now + ((+j.expires_in || 3600) - 120) * 1000 });
  }
  if (P === '/acct/logout') {
    delete a.ph[pid]; a.pids = (a.pids || []).filter(x => x !== pid);
    await putJ(env, 'acct:' + email, a);
    if ((await env.RESULTS.get('ac:' + pid)) === email) await env.RESULTS.delete('ac:' + pid);
    return jres(req, { ok: true });
  }
  return new Response('Not found', { status: 404, headers: cors(req) });
}
// rewarded ad for phones without Pro: { link (Adsterra Smartlink), free (sheets a day without an ad), per (sheets per ad), sec (seconds) }
async function adsRoute(req, env, url) {
  if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
  let d = {}; try { d = JSON.parse(await req.text()); } catch (e) { }
  const link = String(d.link || '').trim();
  if (link && !/^https:\/\/[^\s"'<>]+$/.test(link)) return jres(req, { error: 'The ad link must start with https://' }, 400);
  const n = (v, lo, hi, def) => { v = Math.round(+v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def; };
  const ads = { link: link.slice(0, 500), free: n(d.free, 0, 500, 0), per: n(d.per, 1, 100, 5), sec: n(d.sec, 10, 120, 30), at: Date.now() };
  await putJ(env, 'meta:ads', ads);
  return jres(req, ads);
}

// ---------- Refer & earn ----------
// rcp:<pid> {code, joined, bought}  rc:<CODE> = pid  rb:<pid> {by, at, done}  rew:<pid> [{id, pct, from, plan, at}]
const REF_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
async function refInfo(env, pid, make) {
  let r = await getJ(env, 'rcp:' + pid);
  if (!r && make) for (let i = 0; i < 5 && !r; i++) {
    let code = ''; for (const x of crypto.getRandomValues(new Uint8Array(6))) code += REF_ABC[x % 32];
    if (!(await env.RESULTS.get('rc:' + code))) { r = { code, joined: 0, bought: 0, at: Date.now() }; await env.RESULTS.put('rc:' + code, pid); await putJ(env, 'rcp:' + pid, r); }
  }
  return r;
}
async function bestRew(env, pid) { let b = null; for (const x of (await getJ(env, 'rew:' + pid)) || []) if (!b || x.pct > b.pct) b = x; return b; }
async function refRoutes(req, env, url) {
  const P = url.pathname;
  if (P === '/ref/all' && req.method === 'GET') {
    if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
    const [ck, bk, wk] = await Promise.all([listAll(env, 'rcp:'), listAll(env, 'rb:'), listAll(env, 'rew:')]);
    const codes = {}, by = {}, rew = {};
    await Promise.all(ck.map(async k => { codes[k.slice(4)] = await getJ(env, k); }));
    await Promise.all(bk.map(async k => { by[k.slice(3)] = await getJ(env, k); }));
    await Promise.all(wk.map(async k => { rew[k.slice(4)] = await getJ(env, k); }));
    return jres(req, { codes, by, rew, pct: REF_PCT });
  }
  if (P === '/ref' && req.method === 'GET') {
    const pid = pidOf(url.searchParams.get('id')); if (!pid) return jres(req, { error: 'bad id' }, 400);
    if (!ALLOW.includes(req.headers.get('Origin') || '')) return new Response('Not allowed', { status: 403 });
    const r = await refInfo(env, pid, true), rb = await getJ(env, 'rb:' + pid);
    return jres(req, { code: r ? r.code : '', joined: r ? r.joined || 0 : 0, bought: r ? r.bought || 0 : 0, rewards: (await getJ(env, 'rew:' + pid)) || [], pct: REF_PCT, joinedWith: !!rb });
  }
  if (P === '/ref/join' && req.method === 'POST') {
    if (!ALLOW.includes(req.headers.get('Origin') || '')) return new Response('Not allowed', { status: 403 });
    let d = {}; try { d = JSON.parse(await req.text()); } catch (e) { }
    const pid = pidOf(d.id), code = String(d.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    if (!pid || !code) return jres(req, { error: 'bad request' }, 400);
    if (await env.RESULTS.get('rb:' + pid)) return jres(req, { ok: true, already: true });
    const by = await env.RESULTS.get('rc:' + code); if (!by) return jres(req, { error: 'This referral code is not right.' }, 404);
    if (by === pid) return jres(req, { error: 'This is your own code. Share it with another coaching.' }, 400);
    // only a new phone: never paid, and first seen in the last 7 days
    const [lic, ph] = await Promise.all([getJ(env, 'lic:' + pid), getJ(env, 'phone:' + pid)]);
    if ((lic && (lic.pays || []).length) || (ph && ph.first && Date.now() - ph.first > 7 * 864e5)) return jres(req, { error: 'A referral code works only on a new phone.' }, 400);
    await putJ(env, 'rb:' + pid, { by, at: Date.now(), done: 0 });
    const r = await getJ(env, 'rcp:' + by); if (r) { r.joined = (r.joined || 0) + 1; await putJ(env, 'rcp:' + by, r); }
    return jres(req, { ok: true });
  }
  return new Response('Not found', { status: 404, headers: cors(req) });
}

// ---------- Server backup (licences, payments, coachings, accounts, referrals, designs, phones) ----------
// Free plan: at most 1,000 storage reads in one request, so the most important data comes first.
const BK_PREFIX = ['lic:', 'paid:', 'pay:', 'coupon:', 'coach:', 'pc:', 'ce:', 'acct:', 'ac:', 'blk:', 'rc:', 'rcp:', 'rb:', 'rew:', 'dsg:', 'meta:', 'name:', 'phone:'];
async function makeBackup(env) {
  let ops = 0, partial = false; const data = {};
  for (const pre of BK_PREFIX) {
    const keys = await listAll(env, pre); ops += 1 + Math.floor(keys.length / 1000);
    for (let i = 0; i < keys.length; i += 40) {
      if (ops + 40 > 950) { partial = true; break; }
      const part = keys.slice(i, i + 40); ops += part.length;
      const vals = await Promise.all(part.map(k => env.RESULTS.get(k)));
      part.forEach((k, j) => { let v = vals[j]; if (v === null) return; if (pre === 'acct:') { try { const a = JSON.parse(v); delete a.rt; delete a.ph; v = JSON.stringify(a); } catch (e) { } } data[k] = v; });
    }
    if (partial) break;
  }
  return { app: 'OMR Checker', kind: 'server-backup', made: new Date().toISOString(), partial, count: Object.keys(data).length, data };
}
async function backupToDrive(env) {
  if (!env.DRIVE_URL || !env.DRIVE_KEY) return { ok: false, why: 'Drive not set up' };
  const bk = await makeBackup(env), txt = JSON.stringify(bk), day = istDay(Date.now());
  const r = await fetch(env.DRIVE_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, redirect: 'follow',
    body: JSON.stringify({ key: env.DRIVE_KEY, name: `OMR Checker server backup ${day}.json`, tag: 'server-backup', mime: 'application/json', data: b64(new TextEncoder().encode(txt).buffer) }) }).catch(() => null);
  const ok = !!(r && r.ok);
  await putJ(env, 'meta:lastbk', { at: Date.now(), count: bk.count, partial: bk.partial, ok, kb: Math.round(txt.length / 1024) });
  return { ok, count: bk.count, partial: bk.partial };
}
// after the nightly backup: one mail when something needs the maker (Pro ending within 7 days, storage filling up)
async function dailyMail(env) {
  const now = Date.now(), lines = [];
  const keys = (await listAll(env, 'lic:')).slice(0, 400), soon = [];
  for (let i = 0; i < keys.length; i += 40) (await Promise.all(keys.slice(i, i + 40).map(k => getJ(env, k)))).forEach((l, j) => { if (l && l.kind === 'paid' && l.until > now && l.until - now < 7 * 864e5) soon.push([l, keys[i + j].slice(4)]); });
  soon.sort((a, b) => a[0].until - b[0].until);
  if (soon.length) lines.push(`Pro ends soon on ${soon.length} phone${soon.length === 1 ? '' : 's'}:`, ...soon.slice(0, 40).map(([l, id]) => `- ${l.name || 'Phone'} (${id.slice(-6).toUpperCase()}): ${new Date(l.until + 5.5 * 3600e3).toISOString().slice(0, 10)}`), 'Send the reminder from the admin page: Home > Pro ending soon.');
  let bytes = 0, cur;
  for (let p = 0; p < 40; p++) { const l = await env.RESULTS.list({ cursor: cur, limit: 1000 }); for (const k of l.keys) bytes += k.name.startsWith('photo:') ? 250000 : k.name.includes(':') ? 1500 : (k.metadata && k.metadata.size) || 90000; if (l.list_complete) break; cur = l.cursor; }
  if (bytes > STORE_LIMIT * 0.7) lines.push('', `Server storage is ${Math.round(bytes / STORE_LIMIT * 100)}% full.`);
  return lines.length ? mailMaker(env, 'OMR Checker: needs your attention', lines.join('\n')) : false;
}
async function backupRoutes(req, env, url) {
  if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
  const P = url.pathname;
  if (P === '/backup' && req.method === 'GET') {
    const bk = await makeBackup(env), day = istDay(Date.now());
    return new Response(JSON.stringify(bk), { headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="OMR Checker server backup ${day}.json"` }, cors(req)) });
  }
  if (P === '/backup/drive' && req.method === 'POST') return jres(req, await backupToDrive(env));
  if (P === '/backup/restore' && req.method === 'POST') {
    // puts back only keys that are missing now (nothing is overwritten), at most 900 a day (free plan: 1,000 writes a day)
    let d = {}; try { d = JSON.parse(await req.text()); } catch (e) { }
    if (!d || d.kind !== 'server-backup' || !d.data) return jres(req, { error: 'This is not an OMR Checker server backup.' }, 400);
    const keys = Object.keys(d.data).filter(k => BK_PREFIX.some(p => k.startsWith(p)) && typeof d.data[k] === 'string');
    let written = 0, skipped = 0, left = 0;
    for (let i = 0; i < keys.length; i += 40) {
      const part = keys.slice(i, i + 40), have = await Promise.all(part.map(k => env.RESULTS.get(k)));
      for (let j = 0; j < part.length; j++) {
        if (have[j] !== null) { skipped++; continue; }
        if (written >= 900) { left++; continue; }
        await env.RESULTS.put(part[j], d.data[part[j]]); written++;
      }
    }
    return jres(req, { written, skipped, left });
  }
  return new Response('Not found', { status: 404, headers: cors(req) });
}
async function moveLic(env, from, to, lic, byManager) {
  const target = (await env.RESULTS.get('lic:' + to, { type: 'json' })) || {};
  const now = Date.now(); let nl = Object.assign({}, lic, { moves: (lic.moves || 0) + (byManager ? 0 : 1), movedAt: now });
  // a phone that already has paid days left keeps them on top
  if (lic.kind === 'paid' && target.kind === 'paid' && target.until > now) nl.until = lic.until + (target.until - now);
  if (target.kind === 'vk') nl = target;
  await env.RESULTS.put('lic:' + to, JSON.stringify(nl));
  await env.RESULTS.put('lic:' + from, JSON.stringify({ kind: 'none', movedTo: to, at: now }));
  for (const p of lic.pays || []) await env.RESULTS.put('paid:' + p, to);
  return nl;
}
const id = () => { const a = crypto.getRandomValues(new Uint8Array(12)); return [...a].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''); };

// ---------- fewer reads: values that do not change are kept together in one record ----------
// Old use:/drv:/name: records carry no metadata, so each used to cost one read every time the admin page opened.
// Their values are copied once into fold:<prefix>; new records carry their value in metadata (free with the list).
// At most bud.left reads in one request (the free plan allows 1,000 operations per request); the rest next time.
async function foldVals(env, prefix, pages, bud) {
  const bk = 'fold:' + prefix, blob = (await env.RESULTS.get(bk, { type: 'json' }).catch(() => null)) || {}, out = {}, need = []; let cur;
  for (let p = 0; p < pages; p++) {
    const l = await env.RESULTS.list({ prefix, cursor: cur, limit: 1000 });
    for (const k of l.keys) { if (k.metadata && k.metadata.n !== undefined) out[k.name] = k.metadata.n; else if (k.name in blob) out[k.name] = blob[k.name]; else need.push(k.name); }
    if (l.list_complete) break; cur = l.cursor;
  }
  const now = need.slice(0, Math.max(0, bud.left)); bud.left -= now.length; if (now.length < need.length) bud.short = true;
  for (let i = 0; i < now.length; i += 50) { const part = now.slice(i, i + 50), vals = await Promise.all(part.map(k => env.RESULTS.get(k))); part.forEach((k, j) => { out[k] = vals[j]; blob[k] = vals[j]; }); }
  let gone = false; for (const k in blob) if (!(k in out) && !need.includes(k)) { delete blob[k]; gone = true; }   // expired or deleted records leave the copy
  if (now.length || gone) await env.RESULTS.put(bk, JSON.stringify(blob)).catch(() => { });
  return out;
}
// ---------- the admin page reads a ready summary ----------
// Each admin list (phones, Pro, designs, coachings, sign-ins, referrals, server use) is worked out at most once in 6 hours
// and kept as sum:<path>. "Refresh now" on the admin page (?fresh=1) works it out again. Any change made from the admin
// page, and every payment, throws the summaries away, so the next opening is up to date.
const SUM_PATHS = ['/usage', '/pro', '/designs/all', '/coach/all', '/acct/all', '/ref/all', '/metrics'], SUM_MS = 6 * 3600e3;
const sumRes = (req, body, at) => new Response(body, { headers: Object.assign({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Sum-At': String(at), 'Access-Control-Expose-Headers': 'X-Sum-At' }, cors(req)) });
const sumDrop = env => Promise.all(SUM_PATHS.map(p => env.RESULTS.delete('sum:' + p).catch(() => { })));
async function summed(req, env, ctx) {
  const url = new URL(req.url), P = url.pathname;
  if (req.method === 'OPTIONS') return app.fetch(req, env, ctx);
  const auth = /^Bearer (\S+)$/.exec(req.headers.get('Authorization') || ''), isA = !!auth && (await admCheck(env, auth[1])) === 'a';
  if (isA && req.method === 'GET' && SUM_PATHS.includes(P)) {
    const key = 'sum:' + P;
    if (!url.searchParams.has('fresh')) {
      const c = await env.RESULTS.get(key, { type: 'json' }).catch(() => null);
      if (c && Date.now() - c.at < SUM_MS) return sumRes(req, c.body, c.at);
    }
    const r = await app.fetch(req, env, ctx);
    if (!r.ok) return r;
    const body = await r.text(), at = Date.now();
    if (!r.headers.get('X-Partial')) ctx.waitUntil(withGuard(env, ctx).RESULTS.put(key, JSON.stringify({ at, body }), { expirationTtl: 7 * 86400 }).catch(() => { }));
    return sumRes(req, body, at);
  }
  const r = await app.fetch(req, env, ctx);
  if (req.method === 'POST' && r.ok && ((isA && !P.startsWith('/admin/')) || P === '/pay/verify' || P === '/pay/hook' || P === '/join')) await sumDrop(env);   // (before answering: the admin page reloads right after a change)
  return r;
}
export default { fetch: summed, scheduled: (event, env, ctx) => app.scheduled(event, env, ctx) };
const app = {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
    env = withGuard(env, ctx);
    const auth = /^Bearer (\S+)$/.exec(req.headers.get('Authorization') || '');
    url.admin = auth ? await admCheck(env, auth[1]) : '';
    if (url.admin === 'v') url.admin = '';
    if (!url.admin && req.method === 'GET' && /^\/stats(\/|$)/.test(url.pathname)) url.admin = await admCheck(env, url.searchParams.get('t'));
    if (url.pathname.startsWith('/admin/')) return adminRoutes(req, env, url, ctx);
    if (!url.admin) {
      // small messages must be small; only files may be big
      if (req.method === 'POST' && +(req.headers.get('Content-Length') || 0) > 65536 && !['/upload', '/drive', '/photo', '/ai'].includes(url.pathname)) return new Response('Too big', { status: 413, headers: cors(req) });
      const stop = await limited(req, env, url); if (stop) return stop;
    }
    if (/^\/(lic|pay|pro)(\/|$)/.test(url.pathname)) { const r = await proRoutes(req, env, url, ctx); if (r) return r; }
    if (url.pathname === '/ai' || url.pathname === '/metrics') return aiRoutes(req, env, url, ctx);
    if (/^\/designs(\/|$)/.test(url.pathname)) return designRoutes(req, env, url);
    if (url.pathname === '/join' && req.method === 'POST') return joinRoute(req, env);
    if (/^\/coach\//.test(url.pathname)) return coachRoutes(req, env, url);
    if (/^\/acct\//.test(url.pathname)) return acctRoutes(req, env, url);
    if (url.pathname === '/ads' && req.method === 'POST') return adsRoute(req, env, url);
    if (/^\/ref(\/|$)/.test(url.pathname)) return refRoutes(req, env, url);
    if (/^\/backup(\/|$)/.test(url.pathname)) return backupRoutes(req, env, url);

    if (req.method === 'POST' && url.pathname === '/drive') {
      const o = req.headers.get('Origin') || '';
      if (!ALLOW.includes(o)) return new Response('Not allowed', { status: 403 });
      if (!env.DRIVE_URL || !env.DRIVE_KEY) return new Response('Drive not set up', { status: 503, headers: cors(req) });
      // only Vidya Kunj (free) phones save to the manager's Drive
      const dpid = pidOf(url.searchParams.get('id'));
      if (dpid ? (await effView(env, dpid)).kind !== 'vk' : Date.now() > OLD_APP_UNTIL) return new Response('Not allowed', { status: 403, headers: cors(req) });
      if (/server-backup/.test(req.headers.get('X-Tag') || '')) return new Response('Not allowed', { status: 403, headers: cors(req) });
      const buf = await req.arrayBuffer();
      if (buf.byteLength > 20 * 1024 * 1024) return new Response('Too big', { status: 413, headers: cors(req) });
      let name = 'Result'; try { name = decodeURIComponent(req.headers.get('X-Name') || 'Result'); } catch (e) { }
      name = name.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 120);
      const payload = JSON.stringify({ key: env.DRIVE_KEY, name, tag: (req.headers.get('X-Tag') || '').slice(0, 120), mime: req.headers.get('X-Mime') || 'application/octet-stream', data: b64(buf) });
      // keep the number of students of every Excel (same file name on the same day = the same test, so it is replaced, not added)
      const tag = req.headers.get('X-Tag') || '', cnt = Math.round(+req.headers.get('X-Count') || 0);
      if (/:xlsx$/.test(tag) && cnt > 0 && cnt < 100000) ctx.waitUntil(env.RESULTS.put(`drv:${istDay(Date.now())}:${normName(name)}`, String(cnt), { expirationTtl: 400 * 86400, metadata: { n: cnt } }));   // (the count is also in the metadata: the admin page needs no read)
      const send = fetch(env.DRIVE_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: payload, redirect: 'follow' }).then(r => r.text()).catch(() => '');
      ctx.waitUntil(send);
      return new Response('{"ok":true}', { headers: Object.assign({ 'Content-Type': 'application/json' }, cors(req)) });
    }

    if (req.method === 'POST' && url.pathname === '/upload') {
      const o = req.headers.get('Origin') || '';
      if (!ALLOW.includes(o)) return new Response('Not allowed', { status: 403 });
      if (!pidOf(url.searchParams.get('id')) && Date.now() > OLD_APP_UNTIL) return new Response('Not allowed', { status: 403, headers: cors(req) });
      if (await overLimit(env, 0.95)) return waitRes(req);
      const buf = await req.arrayBuffer();
      const b = new Uint8Array(buf);
      if (buf.byteLength > MAX || b[0] !== 0x50 || b[1] !== 0x4b) return new Response('Not an Excel file', { status: 400, headers: cors(req) });
      const name = (req.headers.get('X-Name') || 'Result.xlsx').replace(/[^\w .()\-]/g, '').slice(0, 80) || 'Result.xlsx';
      const key = id();
      await env.RESULTS.put(key, buf, { expirationTtl: DAYS * 86400, metadata: { name, size: buf.byteLength, at: Date.now() } });
      return Response.json({ url: `${url.origin}/r/${key}` }, { headers: cors(req) });
    }

    if (req.method === 'POST' && url.pathname === '/log') {
      const o = req.headers.get('Origin') || '';
      if (!ALLOW.includes(o)) return new Response('Not allowed', { status: 403 });
      if (await overLimit(env, 0.8)) return waitRes(req);
      const txt = await req.text();
      if (txt.length > 20000) return new Response('Too big', { status: 413, headers: cors(req) });
      let d; try { d = JSON.parse(txt); } catch (e) { return new Response('Bad', { status: 400, headers: cors(req) }); }
      d.at = Date.now(); d.country = (req.cf && req.cf.country) || '';
      await env.RESULTS.put('log:' + Date.now() + ':' + id().slice(0, 6), JSON.stringify(d), { expirationTtl: 30 * 86400 });
      return new Response('{"ok":true}', { headers: Object.assign({ 'Content-Type': 'application/json' }, cors(req)) });
    }

    if (req.method === 'POST' && url.pathname === '/usage') {
      const o = req.headers.get('Origin') || '';
      if (!ALLOW.includes(o)) return new Response('Not allowed', { status: 403 });
      let d; try { d = JSON.parse(await req.text()); } catch (e) { return new Response('Bad', { status: 400, headers: cors(req) }); }
      const pid = String(d.id || '').replace(/[^a-z0-9]/g, '').slice(0, 40); if (!pid) return new Response('Bad', { status: 400, headers: cors(req) });
      if (await overLimit(env, 0.8)) return waitRes(req);
      // one write per phone (the per-day counts live inside the phone's record), and none when nothing changed today
      const days = d.days || {}; let n = 0;
      const old = (await env.RESULTS.get('phone:' + pid, { type: 'json' })) || {};
      const pd = Object.assign({}, old.days || {});
      for (const k in days) { if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || ++n > 400) continue; pd[k] = Math.max(0, Math.min(100000, Math.round(+days[k] || 0))); }
      const dk = Object.keys(pd).sort(); for (const k of dk.slice(0, Math.max(0, dk.length - 800))) delete pd[k];
      const dv = d.dev || {}, now = Date.now();
      const rec = { id: pid, model: String(dv.model || '').slice(0, 40), os: String(dv.os || '').slice(0, 30), kind: String(dv.kind || '').slice(0, 20), app: String(dv.app || '').slice(0, 12), mem: +dv.mem || 0, coaching: String(d.coaching || '').slice(0, 60), tests: Math.round(+d.tests || 0), v: String(d.v || '').slice(0, 20), wa: d.wa === undefined ? old.wa || '' : String(d.wa).replace(/\D/g, '').slice(0, 15), first: old.first || now, last: now, country: (req.cf && req.cf.country) || '', days: pd,
        perf: { ok: Math.max(0, Math.round(+(d.perf || {}).ok || 0)), fail: Math.max(0, Math.round(+(d.perf || {}).fail || 0)), avg: Math.max(0, Math.min(600000, Math.round(+(d.perf || {}).avg || 0))) } };
      const same = JSON.stringify(Object.assign({}, rec, { last: 0 })) === JSON.stringify(Object.assign({}, old, { last: 0 })) && istDay(old.last || 0) === istDay(now);
      if (!same) await env.RESULTS.put('phone:' + pid, JSON.stringify(rec));
      return new Response('{"ok":true}', { headers: Object.assign({ 'Content-Type': 'application/json' }, cors(req)) });
    }

    if (url.pathname === '/usage' && req.method === 'GET') {
      if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
      const days = {}, per = {}, phones = [], lp = {};
      const bud = { left: 500 }, uv = await foldVals(env, 'use:', 20, bud);
      for (const k in uv) { const [, pid, day] = k.split(':'); const v = +uv[k] || 0; days[day] = (days[day] || 0) + v; per[pid] = (per[pid] || 0) + v; (lp[pid] = lp[pid] || {})[day] = v; }
      const pl = await env.RESULTS.list({ prefix: 'phone:', limit: 1000 });
      const pv = await Promise.all(pl.keys.map(k => env.RESULTS.get(k.name, { type: 'json' })));
      // newer phones keep their per-day counts in their record; older counts are in use: keys (the record wins for the same day)
      for (const x of pv) if (x && x.days) for (const day in x.days) { const v = +x.days[day] || 0, was = (lp[x.id] || {})[day] || 0; days[day] = (days[day] || 0) - was + v; per[x.id] = (per[x.id] || 0) - was + v; }
      for (const x of pv) if (x) { delete x.days; phones.push(Object.assign(x, { total: per[x.id] || 0 })); }
      const adj = +(await env.RESULTS.get('meta:adj')) || 0;
      const files = {};                                                // day:file -> students
      for (const [d, f, n] of DRIVE_BASE) files[`${d}:${normName(f)}`] = n;
      const dv = await foldVals(env, 'drv:', 10, bud);
      for (const k in dv) files[k.slice(4)] = +dv[k] || 0;
      const drive = {}; for (const k in files) { const d = k.slice(0, 10); drive[d] = (drive[d] || 0) + files[k]; }
      const nv = await foldVals(env, 'name:', 2, bud);
      const names = {}; for (const k in nv) names[k.slice(5)] = nv[k] || '';
      for (const x of phones) x.nick = names[x.id] || '';
      // bud.short: some old records are still to be read (the next opening reads them); such an answer is not kept as the summary
      return Response.json({ days, drive, phones, adj }, { headers: Object.assign({ 'Cache-Control': 'no-store' }, bud.short ? { 'X-Partial': '1' } : {}, cors(req)) });
    }

    if (req.method === 'POST' && url.pathname === '/usage-name') {
      if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
      let d = {}; try { d = JSON.parse(await req.text()); } catch (e) { }
      const pid = String(d.id || '').replace(/[^a-z0-9]/g, '').slice(0, 40); if (!pid) return new Response('Bad', { status: 400, headers: cors(req) });
      const nm = String(d.name || '').trim().slice(0, 40);
      if (nm) await env.RESULTS.put('name:' + pid, nm, { metadata: { n: nm } }); else await env.RESULTS.delete('name:' + pid);
      return new Response('{"ok":true}', { headers: Object.assign({ 'Content-Type': 'application/json' }, cors(req)) });
    }

    if (req.method === 'POST' && url.pathname === '/usage-adj') {
      if (!isAdmin(env, url)) return new Response('Not allowed', { status: 403, headers: cors(req) });
      let d = {}; try { d = JSON.parse(await req.text()); } catch (e) { }
      await env.RESULTS.put('meta:adj', String(Math.max(0, Math.round(+d.adj || 0))));
      return new Response('{"ok":true}', { headers: Object.assign({ 'Content-Type': 'application/json' }, cors(req)) });
    }

    if (req.method === 'POST' && url.pathname === '/photo') {
      const o = req.headers.get('Origin') || '';
      if (!ALLOW.includes(o)) return new Response('Not allowed', { status: 403 });
      const buf = await req.arrayBuffer();
      if (buf.byteLength > 8 * 1024 * 1024) return new Response('Too big', { status: 413, headers: cors(req) });
      let info = {}; try { info = JSON.parse(decodeURIComponent(req.headers.get('X-Info') || '{}')); } catch (e) { }
      info.at = Date.now();
      const meta = JSON.stringify(info).slice(0, 900);   // KV metadata is limited to 1 KB
      await env.RESULTS.put('photo:' + Date.now() + ':' + id().slice(0, 6), buf, { expirationTtl: 30 * 86400, metadata: { i: meta } });
      return new Response('{"ok":true}', { headers: Object.assign({ 'Content-Type': 'application/json' }, cors(req)) });
    }

    const pm = url.pathname.match(/^\/stats\/photo\/(photo:[0-9]+:[a-z0-9]+)$/);
    if (req.method === 'GET' && pm) {
      if (!url.admin) return new Response('This page has closed. Open it again from the admin page: Problem reports.', { status: 403, headers: { 'Referrer-Policy': 'no-referrer' } });
      const v = await env.RESULTS.get(pm[1], { type: 'arrayBuffer' });
      if (!v) return new Response('Photo expired', { status: 404 });
      return new Response(v, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' } });
    }

    if (req.method === 'GET' && url.pathname === '/stats') {
      if (!url.admin) return new Response('This page has closed. Open it again from the admin page: Problem reports.', { status: 403, headers: { 'Referrer-Policy': 'no-referrer' } });
      return new Response(await statsPage(env, Math.max(1, Math.min(90, +url.searchParams.get('days') || 7)), url.searchParams.get('t') || ''), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
    }

    const m = url.pathname.match(/^\/r\/([a-z0-9]{8,20})$/);
    if (req.method === 'GET' && m) {
      const { value, metadata } = await env.RESULTS.getWithMetadata(m[1], { type: 'arrayBuffer' });
      if (!value) return new Response('This result link has expired or does not exist. Ask your teacher for a new one.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      const name = (metadata && metadata.name) || 'Result.xlsx';
      return new Response(value, { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, max-age=3600' } });
    }
    return new Response('OMR Checker share service', { headers: { 'Content-Type': 'text/plain' } });
  },
  // daily (Cloudflare → omr-share → Settings → Triggers → Cron: 30 21 * * *  = 3:00 am IST): server backup to your Drive
  async scheduled(event, env, ctx) { env = withGuard(env, ctx); ctx.waitUntil(backupToDrive(env).catch(() => { }).then(() => dailyMail(env))); }
};
