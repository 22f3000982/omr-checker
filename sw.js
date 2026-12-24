// build: 4abc4da130
// OMR Checker service worker: newest version first; the copy on the phone when the internet is slow or off.
const CACHE = 'omr-checker-v2';
const CORE = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
// The Excel and PDF makers: kept on the phone for use without internet. They never change (a new version gets a new name).
const LIBS = ['./lib-excel.js', './lib-pdf.js', './lib-zip.js'];
// (a missing library must not stop the app from installing)
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE).then(() => Promise.all(LIBS.map(u => c.add(u).catch(() => { }))))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return; // ads, fonts, Gemini, Excel library: straight to the network
  if (/\/lib-[a-z]+\.js$/.test(req.url)) { e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; }))); return; }
  if (req.mode === 'navigate' && isApp(req.url)) { e.respondWith(openApp(e)); return; }
  e.respondWith(fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; }).catch(() => caches.match(req).then(r => r || (req.mode === 'navigate' ? caches.match(HOME) : Response.error()))));
});
// Opening the app: the newest page if it has fully arrived within 1.5 seconds, otherwise the copy on the phone.
// The newest page still comes in behind and is kept for the next opening (the app also shows "A new version is ready").
const HOME = new URL('./', self.location.href).href, WAIT_MS = 1500;
const isApp = u => { const x = new URL(u); return x.origin + x.pathname === HOME || x.origin + x.pathname === HOME + 'index.html'; };
async function openApp(e) {
  const c = await caches.open(CACHE), old = await c.match(HOME);
  if (!old) return fetch(e.request);
  const net = fetch(e.request).then(async res => {
    if (!res.ok) return res.status >= 400 ? null : res;                 // server trouble: the copy (a redirect goes through)
    const body = await res.blob(), type = res.headers.get('Content-Type') || 'text/html; charset=utf-8', mk = () => new Response(body, { headers: { 'Content-Type': type } });
    if (/text\/html/.test(type)) await c.put(HOME, mk()).catch(() => { });
    return mk();
  }).catch(() => null);
  e.waitUntil(net);
  return (await Promise.race([net, new Promise(r => setTimeout(r, WAIT_MS, null))])) || old;
}
