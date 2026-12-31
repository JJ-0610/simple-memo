// 앱 파일 캐시 → 오프라인 실행. 배포할 때마다 VERSION을 올린다 (app.js의 APP_VERSION과 같은 값).
// 새 버전은 설치만 해 두고 대기 → 앱이 'SKIP_WAITING'을 보내면(자동/수동 업데이트) 교체된다.
const VERSION = 'sm-2.3.0';
const SHELL = ['./', 'index.html', 'boot.js', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
const CDNS = ['https://cdn.jsdelivr.net/', 'https://fonts.googleapis.com/', 'https://fonts.gstatic.com/']; // OCR 엔진 · 글꼴
self.addEventListener('install', e => {
  // HTTP 캐시를 건너뛰고 서버의 최신 파일을 받는다
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  const same = url.origin === location.origin;
  if (!same && !CDNS.some(c => req.url.startsWith(c))) return; // API(GitHub·AI) 요청은 캐시하지 않음
  // 캐시 우선: 한 버전 안에서는 파일이 섞이지 않고, 새 파일은 새 VERSION으로만 들어온다
  e.respondWith(caches.open(VERSION).then(async c => {
    const key = same && req.mode === 'navigate' ? 'index.html' : req;
    const hit = await c.match(key, { ignoreSearch: same });
    if (hit) return hit;
    try {
      const r = await fetch(req);
      if (r.ok || r.type === 'opaque') c.put(key, r.clone());
      return r;
    } catch { return Response.error(); }
  }));
});
