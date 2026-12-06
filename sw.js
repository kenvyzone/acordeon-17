// Guarda la app en el teléfono para que funcione sin internet.
const V = 'acd-v4';
const SND = 'acd-sonidos'; // notas grabadas: se guardan para siempre, no cambian
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/arrange.js', 'js/midi.js', 'js/musicxml.js', 'js/pitch.js', 'js/audio.js', 'js/sampler.js', 'js/songs.js', 'js/config.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== SND).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === location.origin;
  if (url.pathname.includes('midi-js-soundfonts')) {
    e.respondWith(caches.open(SND).then(async c => (await c.match(req)) || fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; })));
    return;
  }
  const font = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!same && !font) return;
  // Muestra lo guardado al instante y actualiza en segundo plano.
  e.respondWith(caches.open(V).then(async c => {
    const hit = await c.match(req, { ignoreSearch: same });
    const net = fetch(req).then(r => { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
