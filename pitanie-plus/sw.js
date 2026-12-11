var CACHE_NAME = 'plan-pitaniya-plus-v12';
var ASSETS = [
  './',
  './index.html',
  './privacy.html',
  './styles.css?v=8',
  './data.js',
  './programs.js',
  './programs_plus.js',
  './programs_medical.js',
  './foods.js?v=9',
  './voice.js',
  './zbar-wasm.js',
  './zbar.wasm',
  './quagga.min.js',
  './zxing.min.js',
  './barcode_db.js?v=12',
  './barcode.js?v=12',
  './app.js?v=12',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(ASSETS);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (k) {
            return k !== CACHE_NAME;
          })
          .map(function (k) {
            return caches.delete(k);
          })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET') return;
  if (event.request.url.indexOf(self.location.origin) !== 0) return;
  event.respondWith(
    fetch(event.request, { cache: 'no-cache' })
      .then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(event.request, copy);
          });
        }
        return response;
      })
      .catch(function () {
        return caches.match(event.request);
      })
  );
});
