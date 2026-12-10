/* Service worker do POTE DA RIQUEZA AI.
 * Guarda a "casca" da app para abrir sem rede. Os dados financeiros NUNCA são guardados pelo
 * service worker: os pedidos ao Google Apps Script vão sempre à rede. */
// Ao mudar a app: subir VERSAO aqui E o ?v= em index.html (styles.css e app.js).
const VERSAO = 'pote-v1.0.3';
const CASCA = ['./', './index.html', './styles.css?v=1.0.3', './app.js?v=1.0.3', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/logo.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(CASCA.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // API e externos: rede
  // Rede primeiro (para receberes atualizações), cache se estiveres offline.
  // cache: 'no-cache' obriga a confirmar com o servidor se há versão nova (pedido pequeno, com ETag).
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then((r) => {
      const copia = r.clone();
      caches.open(VERSAO).then((c) => c.put(e.request, copia));
      return r;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html')))
  );
});
