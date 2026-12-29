/* Aplicativo no celular: busca sempre a versão mais nova na internet e só usa a cópia guardada se estiver sem conexão.
   Guarda apenas os arquivos do próprio site. Dados da frota (Apps Script) nunca passam por aqui. */
const CACHE = 'frota-v1';
const BASE = ['./', './manifest.webmanifest', './icone-192.png', './icone-512.png', './logo-light.png', './logo-dark.png', './abertura.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => Promise.all(BASE.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  const chave = r.mode === 'navigate' ? './' : r;
  e.respondWith(fetch(r, r.mode === 'navigate' ? { cache: 'no-cache' } : undefined).then(x => {
    if (x.ok && x.type === 'basic' && !x.redirected) { const y = x.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(chave, y))); }
    return x;
  }).catch(() => caches.match(chave).then(x => x || Response.error())));
});
