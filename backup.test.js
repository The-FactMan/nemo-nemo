const test = require('node:test');
const assert = require('node:assert/strict');
const { PUZZLES } = require('./puzzles.js');
const { createEmptyBoard, pictureToBoard } = require('./logic.js');
const { parseBackup, restoreBackup, snapshotStorage } = require('./backup.js');

function sample() {
  const games = PUZZLES.map(({ picture }) => ({
    id: picture.join('/'), board: createEmptyBoard(picture.length),
    elapsed: null, best: null, hintCount: 0, unassisted: false,
  }));
  Object.assign(games[0], { board: pictureToBoard(PUZZLES[0].picture), best: 3200, elapsed: 3200, unassisted: true });
  const stats = { last: 20000, streak: 2, longest: 4, time: 6000 };
  return {
    format: 'nemo-logic', version: 1,
    progress: { version: 1, current: games[0].id, dark: true, auto: false, stats, games },
    library: [
      { name: '받은 그림', colors: PUZZLES[0].colors, received: true, draft: false, progress: games[0] },
      { name: '작업 중', colors: Array(5).fill('.....'), received: false, draft: true },
    ],
  };
}

function storage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
}

test('기본 기록과 설정, 받은 그림과 임시 저장을 그대로 복원한다', () => {
  const store = storage();
  const backup = sample();
  restoreBackup(store, snapshotStorage(store), backup);
  const [progress, library] = snapshotStorage(store);
  assert.deepEqual(JSON.parse(progress), backup.progress);
  assert.deepEqual(JSON.parse(library), backup.library);
});

test('즐겨찾기와 일일 달력의 완료 날짜를 함께 복원한다', () => {
  const backup = sample();
  backup.progress.games[2].favorite = true;
  Object.assign(backup.progress.stats, { trackingFrom: 19995, days: [19995, 19999, 20000] });
  const store = storage();
  restoreBackup(store, snapshotStorage(store), parseBackup(JSON.stringify(backup)));
  assert.deepEqual(JSON.parse(snapshotStorage(store)[0]), backup.progress);
});

test('퍼즐을 추가하기 전에 만든 백업도 복원한다', () => {
  const backup = sample();
  backup.progress.games.pop();
  assert.deepEqual(parseBackup(JSON.stringify(backup)), backup);
});

test('손상된 파일과 모르는 퍼즐, 유효하지 않은 보관함은 거부한다', () => {
  assert.throws(() => parseBackup('{'));
  for (const damage of [
    b => b.version++, b => b.progress.games = [], b => b.progress.games[2].id = 'x',
    b => b.progress.games[2].board[0][0] = 9, b => b.progress.stats.time = -1,
    b => b.library[0].colors = ['?'], b => b.library[0].progress.id = 'x',
    b => b.library[1].draft = false, b => b.library = null,
  ]) {
    const backup = sample();
    damage(backup);
    assert.throws(() => parseBackup(JSON.stringify(backup)));
  }
});

test('확인 도중 다른 탭에서 기록이 변경되면 덮어쓰지 않는다', () => {
  const store = storage();
  const before = snapshotStorage(store);
  store.setItem('nemo-logic.library', '[]');
  assert.throws(() => restoreBackup(store, before, sample()), /변경/);
  assert.deepEqual(snapshotStorage(store), [null, '[]']);
});

test('두 번째 쓰기가 실패하면 첫 번째 쓰기도 되돌린다', () => {
  for (const existing of [false, true]) {
    const store = storage();
    if (existing) {
      store.setItem('nemo-logic.progress', '이전 기록');
      store.setItem('nemo-logic.library', '[]');
    }
    const before = snapshotStorage(store);
    const write = store.setItem;
    let calls = 0;
    store.setItem = (key, value) => {
      if (++calls === 2) throw new Error('저장 공간 부족');
      write(key, value);
    };
    assert.throws(() => restoreBackup(store, before, sample()), /실패/);
    assert.deepEqual(snapshotStorage(store), before);
  }
});
