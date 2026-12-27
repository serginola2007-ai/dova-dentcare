/* DOVA — service worker.
   Hace que DOVA se pueda instalar como app (celular, tablet y compu) y que
   abra aunque no haya internet, mostrando la última versión guardada.
   Reglas:
   - La API (/api/…) NUNCA se guarda: los datos de pacientes siempre vienen
     frescos del servidor y no quedan en el dispositivo.
   - Páginas: primero la red (siempre la versión nueva); si no hay
     conexión, la copia guardada. Scripts y estilos llevan su versión en
     la dirección: una vez bajados no se vuelven a pedir hasta que cambian.
   - Lo que viene de otros sitios (fuentes de Google) no se intercepta. */
const VERSION = 'dova-v142';
// Los scripts y estilos no se listan: salen de la propia página (ver `install`).
const PRECARGA = [
  '/mecanico/',
  '/manifest.webmanifest', '/iconos/icono-192.png', '/iconos/icono-512.png', '/iconos/fondo-escritorio.svg', '/iconos/fondo-escritorio-oscuro.svg', '/iconos/logo-palabra-blanco.svg', '/iconos/logo.svg',
];

const SIN_CONEXION = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>DOVA — sin conexión</title><style>body{font-family:system-ui,sans-serif;background:#F2F3F1;color:#1E2224;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;text-align:center}
button{margin-top:16px;padding:10px 18px;border:0;border-radius:2px;background:#3E7C62;color:#fff;font:inherit;cursor:pointer}</style></head>
<body><div><h1>Sin conexión</h1><p>DOVA necesita internet para mostrar y guardar los datos de la clínica.</p><button onclick="location.reload()">Reintentar</button></div></body></html>`;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    // Las direcciones que usa la página, con su versión: así salen de lo que el navegador ya bajó y no se descargan dos veces.
    let propios = [];
    try {
      const html = await (await fetch('/mecanico/')).text();
      propios = [...html.matchAll(/(?:src|href)="(\/app\/[^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)].map((m) => m[1]);
    } catch (_err) { /* sin red: se completa al usar DOVA */ }
    await Promise.all([...PRECARGA, ...propios].map((u) => c.add(u).catch(() => null)));
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Datos: siempre de la red, nunca guardados.
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) return;
  if (url.origin !== location.origin) return;
  // Con versión en la dirección (?v=…) el contenido no cambia nunca: si está guardado, no se pregunta.
  const fijo = url.searchParams.has('v');
  // Pantallas y archivos: red primero, copia guardada si no hay internet.
  e.respondWith((async () => {
    if (fijo) { const g = await caches.match(req); if (g) return g; }
    try {
      const r = await fetch(req);
      if (r.ok && r.type === 'basic' && (!fijo || /immutable/.test(r.headers.get('Cache-Control') || ''))) { const c = await caches.open(VERSION); c.put(req, r.clone()); }
      return r;
    } catch (_err) {
      const guardado = await caches.match(req, { ignoreSearch: fijo || req.mode === 'navigate' });
      if (guardado) return guardado;
      if (req.mode === 'navigate') {
        return (await caches.match('/mecanico/')) || new Response(SIN_CONEXION, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
      return Response.error();
    }
  })());
});

// Avisos push: el servidor manda solo un título genérico y la ruta (sin datos de pacientes).
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_err) { d = {}; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'DOVA', {
    body: d.cuerpo || 'Abrí DOVA para ver el detalle.',
    icon: '/iconos/icono-192.png', badge: '/iconos/icono-192.png',
    tag: 'dova-aviso', renotify: true, data: { ruta: d.ruta || '' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const ruta = (e.notification.data && e.notification.data.ruta) || '';
  e.waitUntil((async () => {
    const abiertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (abiertas.length) { const c = abiertas[0]; await c.focus(); c.postMessage({ tipo: 'dova-ir', ruta }); return; }
    await self.clients.openWindow('/mecanico/');
  })());
});
