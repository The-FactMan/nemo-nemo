const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// 실제 브라우저 저장소나 네트워크에 접근하지 않고 배포 하위 경로에서 검사한다.
const scope = 'https://example.invalid/nemo/';
function worker() {
  const handlers = {};
  const saved = new Set();
  const cache = {
    keys: async () => [...saved].map(url => ({ url })),
    addAll: async requests => {
      for (const request of requests) {
        assert.ok(request.url.startsWith(scope));
        assert.ok(fs.existsSync(path.join(__dirname, request.url.slice(scope.length))), request.url);
        saved.add(request.url);
      }
    },
    match: async key => saved.has(key) ? key : undefined,
  };
  const removed = [];
  const caches = {
    open: async () => cache,
    keys: async () => ['nemo-logic:' + scope + ':old', 'nemo-logic:https://example.invalid/other/:old'],
    delete: async key => removed.push(key),
  };
  const self = {
    registration: { scope },
    clients: { claim: async () => {} },
    addEventListener(type, handler) { handlers[type] = handler; },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8'), { self, caches, URL, Request });
  function dispatch(type, event = {}) {
    let result;
    const capture = promise => { result = promise; };
    handlers[type]({ ...event, waitUntil: capture, respondWith: capture });
    return result;
  }
  async function check() {
    let ready;
    await dispatch('message', { data: 'check-offline', ports: [{ postMessage(value) { ready = value; } }] });
    return ready;
  }
  return { dispatch, saved, cache, removed, check };
}

test('설치 목록에 실행 파일과 앱 아이콘이 있고 공유 주소도 오프라인에서 열린다', async () => {
  const { dispatch, saved, removed } = worker();
  await dispatch('install');
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.webmanifest'), 'utf8'));
  for (const [, file] of html.matchAll(/<(?:script|link) [^>]*(?:src|href)="([^"]+)"/g)) {
    assert.ok(saved.has(scope + file), file);
  }
  for (const icon of manifest.icons) assert.ok(saved.has(scope + icon.src));
  const request = new Request(new URL(manifest.start_url, scope).href + '?open=1#puzzle=test');
  assert.equal(await dispatch('fetch', { request }), scope + 'index.html');
  assert.equal(dispatch('fetch', { request: new Request(scope + 'backup.json') }), undefined);
  await dispatch('activate');
  assert.deepEqual(removed, ['nemo-logic:' + scope + ':old']);
});

test('오프라인 파일이 빠지면 복구를 시도하고 실패 시 완료로 표시하지 않는다', async () => {
  const { dispatch, cache, saved, check } = worker();
  await dispatch('install');
  saved.delete(scope + 'puzzles.js');
  const add = cache.addAll;
  cache.addAll = async () => { throw new Error('연결 끊김'); };
  assert.equal(await check(), false);
  cache.addAll = add;
  assert.equal(await check(), true);
  assert.ok(saved.has(scope + 'puzzles.js'));
});
