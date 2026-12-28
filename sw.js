// 改了任何檔案後，把版本號 +1，手機才會更新快取
const VERSION = 'v1';
// 快取名稱加上網址路徑，同一個 github.io 網域下的其他網站才不會互相清掉
const PREFIX = 'trip:' + new URL(self.registration.scope).pathname + ':';
const CACHE = PREFIX + VERSION;
const FILES = ['./', './index.html', './style.css', './config.js', './core.js', './merge.js', './trips.js', './settings.js', './start.js', './app.js', './manifest.json', './icons/icon-192.png', './icons/icon-512.png'];

// 安裝新版時一律向伺服器拿最新檔案（不用手機瀏覽器的舊快取）
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(u => new Request(u, { cache: 'reload' })))));
});

// App 上按「更新」才切換到新版
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// 先用快取（離線可用），同時背景向伺服器確認有沒有新版
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('./index.html') : null);
    const net = fetch(req.url, { cache: 'no-cache' }).then(res => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
    if (cached) { e.waitUntil(net); return cached; }
    return (await net) || new Response('離線中', { status: 503 });
  }));
});
