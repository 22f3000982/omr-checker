// OMR Checker: share link for a test's Excel result
// POST /upload           body = .xlsx file, header X-Name = file name  ->  { url }
// GET  /r/<id>           downloads the Excel file
// POST /drive            body = file, headers X-Name (URI-encoded), X-Tag, X-Mime  ->  saved to the manager's Google Drive
// Files are kept for 180 days, then removed automatically.
// Needs a KV namespace bound as RESULTS (Worker -> Settings -> Bindings),
// and two secrets for Drive: DRIVE_URL (Apps Script web app URL) and DRIVE_KEY (its password).
// POST /log              anonymous problem report from the app (counts only; no photos, names or marks)
// POST /usage            per-day counts of sheets checked by one phone (kept permanently)
// GET  /usage?k=...      all phones together, for the manager view in the app (ADMIN_KEY)
// POST /photo            a failed sheet's photo, sent by the teacher on purpose (kept 30 days)
// GET  /stats?k=...      the maker's report page (secret ADMIN_KEY); /stats/photo/<key>?k=... shows a sent photo

const DAYS = 180, MAX = 3 * 1024 * 1024;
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
const normName = n => String(n).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 80);
const istDay = ms => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10);
const ALLOW = ['https://omr-checker-bzj.pages.dev', 'https://22f3000982.github.io'];

function cors(req) {
  const o = req.headers.get('Origin') || '';
  return { 'Access-Control-Allow-Origin': ALLOW.includes(o) ? o : ALLOW[0], 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Name, X-Tag, X-Mime, X-Info, X-Count', 'Vary': 'Origin' };
}
function b64(buf) {
  const b = new Uint8Array(buf); let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
async function statsPage(env, days) {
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
<p>Last ${days} days · <a href="?k=${encodeURIComponent(env.ADMIN_KEY)}&days=1">1 day</a> · <a href="?k=${encodeURIComponent(env.ADMIN_KEY)}&days=7">7 days</a> · <a href="?k=${encodeURIComponent(env.ADMIN_KEY)}&days=30">30 days</a> · <a href="?k=${encodeURIComponent(env.ADMIN_KEY)}&days=90">90 days</a></p>
<div class="cards"><div class="c"><b>${n}</b>sheets checked</div><div class="c"><b>${pct(fail, n)}</b>failed (${fail})</div><div class="c"><b>${pct(check, n)}</b>needed a check</div><div class="c"><b>${n ? (ms / n / 1000).toFixed(1) + ' s' : '-'}</b>per sheet (marks)</div><div class="c"><b>${ids.size}</b>phones</div></div>
<h2>Why sheets failed</h2>${fail ? tbl(errN, 'Problem', 'Sheets', n) : '<p>No failed sheets.</p>'}
<h2>Failed sheets: exact messages (latest 50)</h2>${fails.length ? '<table><tr><th>When</th><th>Message shown to the teacher</th><th>Found</th><th>Test</th><th>Saved designs</th><th>Tries · time</th><th>Phone · version</th></tr>' + fails.sort((a, b) => b.at - a.at).slice(0, 50).map(f => `<tr><td>${when(f.at)}</td><td>${esc(f.msg)}</td><td>${esc(f.found || '-')}</td><td>${f.q} Q · ${f.opts} options · ${esc(f.strict || '')}</td><td>${esc((f.designs || []).join(' | '))}</td><td>${f.tries || '-'} · ${f.ms ? (f.ms / 1000).toFixed(1) + ' s' : '-'}</td><td>${esc(f.dev)} · ${esc(f.v || '')}</td></tr>`).join('') + '</table>' : '<p>No failed sheets.</p>'}
<h2>Photos sent by teachers (kept 30 days)</h2>${photos.length ? '<table><tr><th>When</th><th>Photo</th><th>Message</th><th>Found</th><th>Test</th><th>Phone · version</th></tr>' + photos.sort((a, b) => b.key.localeCompare(a.key)).slice(0, 50).map(p => `<tr><td>${when(p.i.at || +p.key.split(':')[1])}</td><td><a href="/stats/photo/${p.key}?k=${encodeURIComponent(env.ADMIN_KEY)}" target="_blank">Open photo</a></td><td>${esc(p.i.err || '')}</td><td>${esc(p.i.found || '-')}</td><td>${p.i.q || '?'} Q · ${esc((p.i.designs || []).join(' | '))}</td><td>${esc((p.i.dev && (p.i.dev.model || p.i.dev.os)) || '')} · ${esc(p.i.v || '')}</td></tr>`).join('') + '</table>' : '<p>No photos sent.</p>'}
<h2>Sheets per day</h2>${tbl(byDay, 'Day', 'Sheets')}
<h2>App versions</h2>${tbl(ver, 'Version', 'Sheets')}
<h2>Phones</h2>${tbl(dev, 'Phone', 'Sheets')}
<h2>App errors (latest 30)</h2>${js.length ? '<table><tr><th>When</th><th>Error</th><th>Version</th><th>Phone</th></tr>' + js.sort((a, b) => b.at - a.at).slice(0, 30).map(e => `<tr><td>${new Date(e.at + 5.5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ')}</td><td>${esc(e.m)}</td><td>${esc(e.v || '')}</td><td>${esc(e.dev)}</td></tr>`).join('') + '</table>' : '<p>No app errors.</p>'}`;
}
const id = () => { const a = crypto.getRandomValues(new Uint8Array(12)); return [...a].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''); };

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });

    if (req.method === 'POST' && url.pathname === '/drive') {
      const o = req.headers.get('Origin') || '';
      if (!ALLOW.includes(o)) return new Response('Not allowed', { status: 403 });
      if (!env.DRIVE_URL || !env.DRIVE_KEY) return new Response('Drive not set up', { status: 503, headers: cors(req) });
      const buf = await req.arrayBuffer();
      if (buf.byteLength > 20 * 1024 * 1024) return new Response('Too big', { status: 413, headers: cors(req) });
      let name = 'Result'; try { name = decodeURIComponent(req.headers.get('X-Name') || 'Result'); } catch (e) { }
      name = name.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 120);
      const payload = JSON.stringify({ key: env.DRIVE_KEY, name, tag: (req.headers.get('X-Tag') || '').slice(0, 120), mime: req.headers.get('X-Mime') || 'application/octet-stream', data: b64(buf) });
      // keep the number of students of every Excel (same file name on the same day = the same test, so it is replaced, not added)
      const tag = req.headers.get('X-Tag') || '', cnt = Math.round(+req.headers.get('X-Count') || 0);
      if (/:xlsx$/.test(tag) && cnt > 0 && cnt < 100000) ctx.waitUntil(env.RESULTS.put(`drv:${istDay(Date.now())}:${normName(name)}`, String(cnt)));
      const send = fetch(env.DRIVE_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: payload, redirect: 'follow' }).then(r => r.text()).catch(() => '');
      ctx.waitUntil(send);
      return new Response('{"ok":true}', { headers: Object.assign({ 'Content-Type': 'application/json' }, cors(req)) });
    }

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

    if (req.method === 'POST' && url.pathname === '/log') {
      const o = req.headers.get('Origin') || '';
      if (!ALLOW.includes(o)) return new Response('Not allowed', { status: 403 });
      const txt = await req.text();
      if (txt.length > 20000) return new Response('Too big', { status: 413, headers: cors(req) });
      let d; try { d = JSON.parse(txt); } catch (e) { return new Response('Bad', { status: 400, headers: cors(req) }); }
      d.at = Date.now(); d.country = (req.cf && req.cf.country) || '';
      await env.RESULTS.put('log:' + Date.now() + ':' + id().slice(0, 6), JSON.stringify(d), { expirationTtl: 90 * 86400 });
      return new Response('{"ok":true}', { headers: Object.assign({ 'Content-Type': 'application/json' }, cors(req)) });
    }

    if (req.method === 'POST' && url.pathname === '/usage') {
      const o = req.headers.get('Origin') || '';
      if (!ALLOW.includes(o)) return new Response('Not allowed', { status: 403 });
      let d; try { d = JSON.parse(await req.text()); } catch (e) { return new Response('Bad', { status: 400, headers: cors(req) }); }
      const pid = String(d.id || '').replace(/[^a-z0-9]/g, '').slice(0, 40); if (!pid) return new Response('Bad', { status: 400, headers: cors(req) });
      const days = d.days || {}; let n = 0;
      for (const k in days) { if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || ++n > 400) continue; const v = Math.max(0, Math.min(100000, Math.round(+days[k] || 0))); await env.RESULTS.put(`use:${pid}:${k}`, String(v)); }
      const old = (await env.RESULTS.get('phone:' + pid, { type: 'json' })) || {};
      const dv = d.dev || {};
      await env.RESULTS.put('phone:' + pid, JSON.stringify({ id: pid, model: String(dv.model || '').slice(0, 40), os: String(dv.os || '').slice(0, 30), kind: String(dv.kind || '').slice(0, 20), app: String(dv.app || '').slice(0, 12), mem: +dv.mem || 0, coaching: String(d.coaching || '').slice(0, 60), tests: Math.round(+d.tests || 0), v: String(d.v || '').slice(0, 20), first: old.first || Math.min(+d.since || Date.now(), Date.now()), last: Date.now(), country: (req.cf && req.cf.country) || '' }));
      return new Response('{"ok":true}', { headers: Object.assign({ 'Content-Type': 'application/json' }, cors(req)) });
    }

    if (url.pathname === '/usage' && req.method === 'GET') {
      if (!env.ADMIN_KEY || url.searchParams.get('k') !== env.ADMIN_KEY) return new Response('Not allowed', { status: 403, headers: cors(req) });
      const days = {}, per = {}, phones = [];
      let cur;
      for (let p = 0; p < 20; p++) {
        const l = await env.RESULTS.list({ prefix: 'use:', cursor: cur, limit: 1000 });
        const vals = await Promise.all(l.keys.map(k => env.RESULTS.get(k.name)));
        l.keys.forEach((k, i) => { const [, pid, day] = k.name.split(':'); const v = +vals[i] || 0; days[day] = (days[day] || 0) + v; per[pid] = (per[pid] || 0) + v; });
        if (l.list_complete) break; cur = l.cursor;
      }
      const pl = await env.RESULTS.list({ prefix: 'phone:', limit: 1000 });
      const pv = await Promise.all(pl.keys.map(k => env.RESULTS.get(k.name, { type: 'json' })));
      for (const x of pv) if (x) phones.push(Object.assign(x, { total: per[x.id] || 0 }));
      const adj = +(await env.RESULTS.get('meta:adj')) || 0;
      const files = {};                                                // day:file -> students
      for (const [d, f, n] of DRIVE_BASE) files[`${d}:${normName(f)}`] = n;
      let dc;
      for (let p = 0; p < 10; p++) {
        const dl = await env.RESULTS.list({ prefix: 'drv:', cursor: dc, limit: 1000 });
        const dv2 = await Promise.all(dl.keys.map(k => env.RESULTS.get(k.name)));
        dl.keys.forEach((k, i) => { files[k.name.slice(4)] = +dv2[i] || 0; });
        if (dl.list_complete) break; dc = dl.cursor;
      }
      const drive = {}; for (const k in files) { const d = k.slice(0, 10); drive[d] = (drive[d] || 0) + files[k]; }
      const nl = await env.RESULTS.list({ prefix: 'name:', limit: 1000 });
      const nv = await Promise.all(nl.keys.map(k => env.RESULTS.get(k.name)));
      const names = {}; nl.keys.forEach((k, i) => { names[k.name.slice(5)] = nv[i] || ''; });
      for (const x of phones) x.nick = names[x.id] || '';
      return Response.json({ days, drive, phones, adj }, { headers: Object.assign({ 'Cache-Control': 'no-store' }, cors(req)) });
    }

    if (req.method === 'POST' && url.pathname === '/usage-name') {
      if (!env.ADMIN_KEY || url.searchParams.get('k') !== env.ADMIN_KEY) return new Response('Not allowed', { status: 403, headers: cors(req) });
      let d = {}; try { d = JSON.parse(await req.text()); } catch (e) { }
      const pid = String(d.id || '').replace(/[^a-z0-9]/g, '').slice(0, 40); if (!pid) return new Response('Bad', { status: 400, headers: cors(req) });
      const nm = String(d.name || '').trim().slice(0, 40);
      if (nm) await env.RESULTS.put('name:' + pid, nm); else await env.RESULTS.delete('name:' + pid);
      return new Response('{"ok":true}', { headers: Object.assign({ 'Content-Type': 'application/json' }, cors(req)) });
    }

    if (req.method === 'POST' && url.pathname === '/usage-adj') {
      if (!env.ADMIN_KEY || url.searchParams.get('k') !== env.ADMIN_KEY) return new Response('Not allowed', { status: 403, headers: cors(req) });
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
      if (!env.ADMIN_KEY || url.searchParams.get('k') !== env.ADMIN_KEY) return new Response('Not allowed', { status: 403 });
      const v = await env.RESULTS.get(pm[1], { type: 'arrayBuffer' });
      if (!v) return new Response('Photo expired', { status: 404 });
      return new Response(v, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' } });
    }

    if (req.method === 'GET' && url.pathname === '/stats') {
      if (!env.ADMIN_KEY || url.searchParams.get('k') !== env.ADMIN_KEY) return new Response('Not allowed', { status: 403 });
      return new Response(await statsPage(env, +url.searchParams.get('days') || 7), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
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
