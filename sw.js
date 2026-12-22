// Always use the newest version when online; use the saved copy when there is no internet.
// Security: only this app's own files are ever saved or served.
const FILES = ['./', 'style.css', 'app.js', 'reader.js', 'icon.png', 'manifest.webmanifest'].map(f => new URL(f, self.registration.scope).href);

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open('bp-checker').then(c => c.addAll(FILES)));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const { origin, pathname } = new URL(e.request.url), file = origin + pathname;
  if (e.request.method !== 'GET' || !FILES.includes(file)) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok && r.type === 'basic' && !r.redirected) { const copy = r.clone(); e.waitUntil(caches.open('bp-checker').then(c => c.put(file, copy))); }
    return r;
  }).catch(() => caches.open('bp-checker').then(c => c.match(file))));
});
