// Service worker: funciona sin internet y abre la app al tocar una notificación
const CACHE = 'vehix-v26';
const ARCHIVOS = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png', './logo.png', './logo-64.png', './config.js', './nube.js', './vehiculo3d.js', './lib/three.min.js', './terminos.html', './privacidad.html', './eliminar-cuenta.html'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS.map(u => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const propio = new URL(e.request.url).origin === location.origin;
  e.respondWith(
    // Archivos de la app: siempre pregunta al servidor si hay versión nueva (no usa la caché vieja del navegador)
    fetch(propio ? new Request(e.request, { cache: 'no-cache' }) : e.request).then(r => {
      if (propio && r.ok) {
        const copia = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copia));
      }
      return r;
    }).catch(() => caches.match(e.request))
  );
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    for (const w of ws) { if ('focus' in w) { w.navigate('./index.html#alertas'); return w.focus(); } }
    return self.clients.openWindow('./index.html#alertas');
  }));
});
