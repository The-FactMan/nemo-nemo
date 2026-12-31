// 실행: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { PUZZLES, PALETTE } = require('./puzzles.js');
const {
  EMPTY, FILLED, MARKED,
  markCompletedLines, isMistake,
  formatTime, bestTime, validSave,
  completedGroups, lineCandidates, solveByLogic, countSolutions,
  analyzeBoard,
  localDay, dailyIndex, completeDay, currentStreak, getStats, achievements, randomUnfinished,
  getLineHint, getHints, isSameHint, isSolved, pictureToBoard, createEmptyBoard,
} = require('./logic.js');

test('취소선은 위치가 확정되고 전부 칠한 묶음에만 표시한다', () => {
  const groups = (line, hint) => completedGroups([...line].map(c =>
    c === '#' ? FILLED : c === 'X' ? MARKED : EMPTY), hint);
  assert.deepEqual(groups('..X####X..', [2, 4, 2]), [false, true, false]);
  assert.deepEqual(groups('..X###.X..', [2, 4, 2]), [false, false, false]);
  assert.deepEqual(groups('...##......', [2, 2, 2]), [false, false, false]);
  assert.deepEqual(groups('...##...XXX', [2, 2, 2]), [false, true, false]);
  assert.deepEqual(groups('###..', [2, 1]), [false, false]);
  assert.deepEqual(groups('##..#', [2, 1]), [true, true]);
  assert.deepEqual(groups('.....', [0]), [true]);
});

test('그림 60개의 색상과 원본 마스크가 일치한다', () => {
  for (const { colors, picture } of PUZZLES) {
    assert.deepEqual(colors.map(row => [...row].map(key => PALETTE[key] ? '#' : key).join('')), picture);
    assert.ok(colors.every(row => [...row].every(key => key === '.' || PALETTE[key])));
  }
});

test('현지 자정에 오늘의 퍼즐이 바뀌고 60일간 중복되지 않는다', () => {
  const day = localDay(new Date(2028, 1, 29, 23, 59));
  assert.equal(day + 1, localDay(new Date(2028, 2, 1)));
  assert.equal(day, localDay(new Date(2028, 1, 29)));
  assert.equal(new Set(Array.from({ length: 60 }, (_, i) => dailyIndex(day + i, 60))).size, 60);
});

test('같은 날 중복 완료와 연속 기록 중단, 최고 연속 기록 유지', () => {
  const stats = { last: null, streak: 0, longest: 0 };
  for (const day of [1, 1, 2, 3]) completeDay(stats, day);
  assert.equal(currentStreak(stats, 4), 3);
  assert.equal(currentStreak(stats, 5), 0);
  completeDay(stats, 5);
  assert.equal(stats.streak, 1);
  assert.equal(stats.longest, 3);
});

test('무작위 선택과 통계는 미완성과 0초 기록을 구분한다', () => {
  const records = PUZZLES.map(() => ({ best: 0, unassisted: true }));
  assert.equal(randomUnfinished(records), -1);
  assert.equal(achievements(records, PUZZLES, 7).filter(a => a.earned).length, 12);
  records[0] = { best: null };
  records[1].best = 59000;
  assert.equal(randomUnfinished(records), 0);
  assert.equal(getStats(records).average, 1000);
  assert.equal(getStats(records).fastest, 0);
  assert.equal(getStats([{ best: null }]).average, null);
});

test('기록이 없는 경우와 0초를 구분하고 분 단위로 표시한다', () => {
  assert.equal(formatTime(null), '–:–');
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(61999), '01:01');
  assert.equal(formatTime(3600000), '60:00');
});

test('처음 완성하거나 이전보다 빠른 경우에만 기록을 바꾼다', () => {
  assert.equal(bestTime(null, 8000), 8000);
  assert.equal(bestTime(8000, 6000), 6000);
  assert.equal(bestTime(8000, 9000), 8000);
});

test('저장된 판과 기록, 설정이 손상되면 복원을 거부한다', () => {
  const data = { version: 1, current: '#', dark: true, auto: false,
    games: [{ id: '#', board: [[1]], elapsed: 2000, best: 1500 }] };
  assert.equal(validSave(data), true);
  const stats = { time: 1000, last: 10, streak: 1, longest: 3 };
  assert.equal(validSave({ ...data, stats }), true);
  for (const change of [{ time: -1 }, { last: null }, { longest: 0 }, { streak: 1.5 }]) {
    assert.equal(validSave({ ...data, stats: { ...stats, ...change } }), false);
  }
  assert.equal(validSave({ ...data, games: [{ ...data.games[0], unassisted: 'false' }] }), false);
  for (const hintCount of [-1, 1.5, '1', null]) {
    assert.equal(validSave({ ...data, games: [{ ...data.games[0], hintCount }] }), false);
  }
  for (const change of [{ version: 2 }, { current: '?' }, { dark: 1 }, { games: [] }]) {
    assert.equal(validSave({ ...data, ...change }), false);
  }
  for (const change of [{ board: [[3]] }, { board: [[]] }, { best: -1 }, { elapsed: null }, { best: null }]) {
    assert.equal(validSave({ ...data, games: [{ ...data.games[0], ...change }] }), false);
  }
});

test('이어서 칠한 칸 수를 힌트로 만든다', () => {
  assert.deepEqual(getLineHint([1, 1, 0, 1]), [2, 1]);
  assert.deepEqual(getLineHint([0, 0, 0]), [0]);
  assert.deepEqual(getLineHint([1, 1, 1]), [3]);
});

test('X 표시는 칠한 칸으로 세지 않는다', () => {
  assert.deepEqual(getLineHint([FILLED, MARKED, FILLED]), [1, 1]);
});

test('완성한 행과 열의 빈칸만 자동으로 표시한다', () => {
  const board = [[1, 0, 0], [0, 0, 2], [0, 0, 0]];
  markCompletedLines(board, getHints([[1, 0, 0], [0, 1, 0], [0, 0, 1]]));
  assert.deepEqual(board, [[1, 2, 2], [2, 0, 2], [2, 0, 0]]);
});

test('오류 검사는 칠하기와 X를 검사하고 미입력 칸은 제외한다', () => {
  assert.equal(isMistake(EMPTY, FILLED), false);
  assert.equal(isMistake(MARKED, FILLED), true);
  assert.equal(isMistake(FILLED, EMPTY), true);
  assert.equal(isMistake(MARKED, EMPTY), false);
  assert.equal(isMistake(FILLED, FILLED), false);
});

test('답 개수 세기는 답이 여러 개인 퍼즐을 잡아낸다', () => {
  assert.equal(countSolutions(getHints([[1, 0], [0, 1]]), 0), null);
  assert.equal(countSolutions(getHints([[1, 0], [0, 1]])), 2);
  assert.equal(solveByLogic(getHints([[1, 0], [0, 1]])), null);
});

test('15칸의 모든 배치를 힌트별로 빠짐없이 생성한다', () => {
  const groups = new Map();
  for (let bits = 0; bits < 2 ** 15; bits++) {
    const line = Array.from({ length: 15 }, (_, i) => (bits >> i) & 1);
    const key = getLineHint(line).join();
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  for (const [key, count] of groups) {
    const hint = key.split(',').map(Number);
    const lines = lineCandidates(15, hint);
    assert.equal(new Set(lines.map(line => line.join())).size, count);
    assert.ok(lines.every(line => isSameHint(getLineHint(line), hint)));
  }
});

test('난이도마다 15개이며 그림과 이름이 중복되지 않는다', () => {
  assert.equal(PUZZLES.length, 60);
  assert.equal(new Set(PUZZLES.map(p => p.picture.join('/'))).size, 60);
  assert.equal(new Set(PUZZLES.map(p => p.name)).size, 60);
  for (const level of ['입문', '쉬움', '보통', '어려움']) {
    assert.equal(PUZZLES.filter(p => p.difficulty === level).length, 15);
  }
});

test('힌트는 겹치는 칸을 찾고 모순이 있으면 중단한다', () => {
  const board = createEmptyBoard(5);
  const hints = getHints(pictureToBoard(['.###.', '.....', '.....', '.....', '.....']));
  const { step } = analyzeBoard(board, hints);
  assert.deepEqual([step.row, step.column, step.value, step.count], [0, 2, FILLED, 3]);
  board[0][2] = MARKED;
  assert.deepEqual(analyzeBoard(board, hints), { step: null, conflicts: [0] });
  board[0][0] = FILLED;
  assert.deepEqual(analyzeBoard(board, hints).conflicts, [0, 5]);
  assert.equal(analyzeBoard(createEmptyBoard(2), getHints([[1, 0], [0, 1]])).step, null);
});

for (const { name, picture, difficulty, category } of PUZZLES) {
  test(`${name}: 한 칸 힌트만으로 정답까지 도달한다`, () => {
    const answer = pictureToBoard(picture);
    const hints = getHints(answer);
    const board = createEmptyBoard(picture.length);
    for (let i = 0; i < picture.length ** 2 && !isSolved(board, hints); i++) {
      const { step } = analyzeBoard(board, hints);
      assert.ok(step);
      const { row, column, value } = step;
      assert.equal(board[row][column], EMPTY);
      assert.equal(value, answer[row][column] === FILLED ? FILLED : MARKED);
      board[row][column] = value;
    }
    assert.ok(isSolved(board, hints));
  });
  test(`${name}: 정사각형이고 답이 하나뿐이다`, () => {
    assert.equal(picture.length, { 입문: 5, 쉬움: 10, 보통: 10, 어려움: 15 }[difficulty]);
    assert.ok(['동물', '음식', '자연', '탈것', '사물', '기타'].includes(category));
    assert.ok(picture.every((row) => row.length === picture.length && /^[#.]+$/.test(row)));
    const board = pictureToBoard(picture);
    const hints = getHints(board);
    const result = solveByLogic(hints);
    assert.deepEqual(result?.board, board);
    if (picture.length === 10) assert.equal(difficulty, result.rounds <= 2 ? '쉬움' : '보통');
    assert.equal(countSolutions(hints), 1);
  });

  test(`${name}: 정답만 완성으로 처리한다`, () => {
    const board = pictureToBoard(picture);
    const hints = getHints(board);
    assert.equal(isSolved(board, hints), true);
    assert.equal(isSolved(createEmptyBoard(board.length), hints), false);

    // 어느 칸이든 하나만 틀려도 완성이 아니어야 한다.
    for (const row of board) {
      for (let column = 0; column < row.length; column++) {
        const original = row[column];
        row[column] = original === FILLED ? EMPTY : FILLED;
        assert.equal(isSolved(board, hints), false);
        row[column] = original;
      }
    }
  });
}
