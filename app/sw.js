// Offline support. Page files: network first, so edits show at once; the saved copy is used when offline.
// Big files in vendor/ and examples/ never change: saved copy first.
const CACHE = 'vet-bill-v19';
const SHELL = ['./', 'index.html', 'appeal.html', 'rescuer.html', 'home.js', 'messages.js', 'style.css', 'app.js', 'bill.js', 'appeals.js', 'text.js', 'store.js', 'card.js',
  'rescuer.js', 'maker.js', 'photo.js', 'reuse.js', 'billread.js', 'remote.js', 'appealcheck.js', 'examples/milo-bill.jpg', 'examples/photos/milo.webp', 'examples/photos/comel.webp', 'sam.js', 'media.js', 'redact.js', 'report.js', 'text.ms.js', 'manage.js', 'tabs.js', 'confirm.html', 'confirm.js', 'privacy.html', 'terms.html', 'examples/comel-bill.jpg', 'examples/bobo-bill.jpg', 'demo.js', 'demodata.js', 'ledger.js', 'judges.html', 'tokens.css', 'base.css', 'fonts/fonts.css', 'fonts/instrument-sans-400.woff2', 'fonts/schibsted-grotesk-700.woff2', 'fonts/dm-mono-400.woff2', 'fonts/dm-mono-500.woff2'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return; // never keep server data
  const keep = (res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return res; };
  if (/\/(vendor|examples)\//.test(url.pathname)) {
    e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request).then(keep)));
  } else {
    e.respondWith(fetch(e.request).then(keep).catch(() => caches.match(e.request, { ignoreSearch: true })));
  }
});
