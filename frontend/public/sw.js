// RF_16 / RNF_10: service worker de SantiApp (PWA).
// Guarda la aplicación completa al instalarse, para abrirla sin señal aunque se haya usado una sola vez.
// La API nunca se guarda en caché: los registros sin conexión van a la cola del dispositivo (IndexedDB), cifrados.
// Al compilar, vite.config.ts reemplaza estas dos líneas con los archivos y la versión de la entrega.
const ARCHIVOS = ['./', './manifest.webmanifest']
const VERSION = 'desarrollo'
const CACHE = `santiapp-${VERSION}`
// Tipografías: son de otro sitio, y se guardan la primera vez que se usan.
const FUENTES = 'santiapp-fuentes'
const SITIOS_FUENTES = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' })))))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('santiapp-') && k !== CACHE && k !== FUENTES).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()))
})

/** Primero lo guardado; si no está, la red. Para archivos que no cambian: llevan su versión en el nombre. */
async function guardadoPrimero(pedido, nombre) {
  const cache = await caches.open(nombre)
  const copia = await cache.match(pedido)
  if (copia) return copia
  const r = await fetch(pedido)
  if (r.ok || r.type === 'opaque') cache.put(pedido, r.clone())
  return r
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET') return
  if (SITIOS_FUENTES.includes(url.origin)) return e.respondWith(guardadoPrimero(e.request, FUENTES))
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  // La página siempre se pide primero a la red, para recibir la última versión.
  if (e.request.mode === 'navigate') return e.respondWith(fetch(e.request).then((r) => (r.status >= 500 ? caches.match('./').then((c) => c || r) : r)).catch(() => caches.match('./')))
  e.respondWith(guardadoPrimero(e.request, CACHE))
})
