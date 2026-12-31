// 버전은 tools/bump-version.ps1이 app/version.js·index.html과 함께 올림.
// 이 줄이 바뀌어야 브라우저가 새 서비스워커(=새 버전)를 알아챔
const APP_VERSION = '13.4.0';
const V = 'viewer-' + APP_VERSION;
const SHARE = 'viewer-share';
const FONTS = 'viewer-fonts';   // 글꼴은 버전이 바뀌어도 유지
const LIBS = 'viewer-libs';     // pdf.js·JSZip(버전 고정)도 유지
const SHELL = ['./', './index.html', './version.js', './manifest.webmanifest?i=2', './icon.svg?i=2', './icon-192.png?i=2', './icon-512.png?i=2', './apple-touch-icon.png?i=2'];
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
// 새 버전: 뒤에서 앱 파일을 미리 받아 두고 바로 교체 → 다음에 앱을 열 때 새 버전으로 뜸
self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => ![V, SHARE, FONTS, LIBS].includes(k)).map(k => caches.delete(k)))));
  self.clients.claim();
});
const keep = (cache, req, r) => { if (r.ok || r.type === 'opaque') caches.open(cache).then(c => c.put(req, r.clone())); return r; };
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // 안드로이드 "공유하기"로 받은 파일: 임시 보관 후 업로드 화면으로 이동
  if (e.request.method === 'POST' && u.origin === location.origin && u.pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      try {
        const fd = await e.request.formData();
        const files = fd.getAll('files').filter(f => f && typeof f === 'object' && f.name);
        const c = await caches.open(SHARE);
        for (const k of await c.keys()) await c.delete(k);
        let n = 0;
        for (const f of files) await c.put(new Request('shared/' + (n++)), new Response(f, { headers: {
          'x-name': encodeURIComponent(f.name), 'content-type': f.type || 'application/octet-stream' } }));
      } catch (err) {}
      return Response.redirect(new URL('./#shared', self.registration.scope).href, 303);
    })());
    return;
  }
  if (e.request.method !== 'GET') return;
  // 보기 프로그램(PDF·EPUB 라이브러리): 한 번 받으면 기기에 보관
  if (u.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => keep(LIBS, e.request, r))));
    return;
  }
  // 글꼴 파일(주소가 바뀌지 않음): 기기 보관본 우선
  if (u.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => keep(FONTS, e.request, r))));
    return;
  }
  // 글꼴 목록(CSS): 보관본으로 바로 쓰고 뒤에서 새로 받아 둠
  if (u.hostname === 'fonts.googleapis.com') {
    e.respondWith(caches.match(e.request).then(hit => {
      const net = fetch(e.request).then(r => keep(FONTS, e.request, r));
      return hit || net;
    }));
    return;
  }
  if (u.origin !== location.origin) return;
  if (u.searchParams.has('nocache')) return;   // 새 버전 확인 요청은 보관하지 않음
  // 앱 파일: 기기 보관본으로 바로 열기(인터넷을 기다리지 않음). 없을 때만 받아서 보관
  const req = e.request.mode === 'navigate' ? './index.html' : e.request;
  e.respondWith(caches.open(V).then(c => c.match(req, { ignoreSearch: e.request.mode === 'navigate' })).then(hit =>
    hit || fetch(e.request).then(r => { if (r.ok && e.request.mode !== 'navigate') keep(V, e.request, r); return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }))));
});
