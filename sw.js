// 배포할 때 실행 파일이 바뀌면 버전도 올린다. 새 파일을 모두 받기 전까지 이전 판을 유지한다.
const prefix = 'nemo-logic:' + self.registration.scope + ':';
const current = prefix + '2';
const files = [
  'index.html', 'style.css', 'puzzles.js', 'logic.js', 'puzzle-code.js', 'game.js',
  'backup.js', 'editor.js', 'qr.js', 'app.js', 'manifest.webmanifest',
  'favicon.svg', 'icon-192.png', 'icon-512.png',
].map(file => new URL(file, self.registration.scope).href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(current).then(cache =>
    cache.addAll(files.map(url => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== current) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

// 브라우저가 파일을 정리해도 서비스 워커 등록은 남을 수 있다.
self.addEventListener('message', event => {
  if (event.data !== 'check-offline' || !event.ports[0]) return;
  event.waitUntil((async () => {
    const reply = event.ports[0];
    try {
      const cache = await caches.open(current);
      const saved = new Set((await cache.keys()).map(request => request.url));
      const missing = files.filter(url => !saved.has(url));
      if (missing.length) await cache.addAll(missing.map(url => new Request(url, { cache: 'reload' })));
      reply.postMessage(true);
    } catch {
      reply.postMessage(false);
    }
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.hash = '';
  url.search = '';
  const key = url.href === self.registration.scope ? files[0] : url.href;
  if (!files.includes(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(current);
    return await cache.match(key) || fetch(event.request);
  })());
});
