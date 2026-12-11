// 앱 파일 캐시 → 오프라인 실행. 배포 시 VERSION을 올리면 새 버전으로 교체됨.
const VERSION = 'sm-v1';
const SHELL = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];
const CDN = 'https://cdn.jsdelivr.net/';
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  const same = url.origin === location.origin;
  if (!same && !req.url.startsWith(CDN)) return; // API(GitHub·AI) 요청은 캐시하지 않음
  // stale-while-revalidate: 캐시로 즉시 열고 뒤에서 갱신
  e.respondWith(caches.open(VERSION).then(async c => {
    const key = same && req.mode === 'navigate' ? 'index.html' : req;
    const hit = await c.match(key, { ignoreSearch: same });
    const net = fetch(req).then(r => { if (r.ok || r.type === 'opaque') c.put(key, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
