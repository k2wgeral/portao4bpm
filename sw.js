const CACHE_NAME = 'portao-4bpm-v12';
const ASSETS = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png', './brasao_4bpm.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(ASSETS)));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
