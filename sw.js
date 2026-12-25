/* 牌譜復盤室 — offline cache */
const CACHE = 'riichi-review-v10';
const TILE_FILES = [
  'Man1','Man2','Man3','Man4','Man5','Man5-Dora','Man6','Man7','Man8','Man9',
  'Pin1','Pin2','Pin3','Pin4','Pin5','Pin5-Dora','Pin6','Pin7','Pin8','Pin9',
  'Sou1','Sou2','Sou3','Sou4','Sou5','Sou5-Dora','Sou6','Sou7','Sou8','Sou9',
  'Ton','Nan','Shaa','Pei','Haku','Hatsu','Chun','Back'
];
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './engine.js',
  './tiles.js',
  './sample.js',
  './app.js',
  './manifest.webmanifest',
  './icon.svg',
  './room.html',
  './room.css',
  './table-engine.js',
  './bot-engine.js',
  './analysis-engine.js',
  './room.js',
  './tiles/LICENSE.md',
  ...TILE_FILES.map(name => './tiles/' + name + '.svg')
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;      // 跨域 API 不交快取處理
  if (url.pathname.indexOf('/api/') >= 0) return;       // 即時房間 API 永遠由網絡回答
  event.respondWith(
    caches.match(event.request).then(hit => hit || fetch(event.request).then(resp => {
      if (resp && resp.ok) {
        const copy = resp.clone();
        caches.open(CACHE).then(cache => cache.put(event.request, copy));
      }
      return resp;
    }).catch(() => {
      if (event.request.mode === 'navigate') return caches.match('./index.html');
      return Response.error();
    }))
  );
});
