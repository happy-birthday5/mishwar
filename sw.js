/* مشوار — service worker بسيط: يخزّن واجهة التطبيق عشان يفتح أوفلاين */
var CACHE = 'mishwar-v19';
var ASSETS = [
  './',
  './index.html',
  './backend.js',
  './firebase-config.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
];

/* التحميل بيتعمل بـ cache:'reload' عشان نستنسخ آخر نسخة من السيرفر مش نسخة
   قديمة معلقة في كاش المتصفح — من غير كده ممكن يشتغل index.html جديد مع
   backend.js قديم بعد أي تحديث. */
self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE)
      .then(function (c) {
        return Promise.all(ASSETS.map(function (u) {
          return fetch(new Request(u, { cache: 'reload' }))
            .then(function (res) { if (res && res.status === 200) return c.put(u, res); })
            .catch(function () {});
        }));
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') { return; }
  var url = new URL(req.url);

  /* الخريطة والمسارات والبحث: دايمًا من النت، مش من الكاش */
  if (url.hostname !== location.hostname && url.hostname !== 'unpkg.com') { return; }

  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) { return hit; }
      return fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type !== 'opaque') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () {
        return caches.match('./index.html');
      });
    })
  );
});
