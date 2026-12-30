// 실행: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { PUZZLES } = require('./puzzles.js');
const {
  EMPTY, FILLED, MARKED,
  markCompletedLines, isMistake,
  getLineHint, getHints, isSameHint, isSolved, pictureToBoard, createEmptyBoard,
} = require('./logic.js');

// 힌트에 맞는 답의 개수를 센다. 하나뿐인지만 알면 되므로 2개를 찾으면 멈춘다.
function countSolutions(hints) {
  const size = hints.rows.length;
  const allLines = Array.from({ length: 2 ** size }, (_, bits) =>
    Array.from({ length: size }, (_, i) => ((bits >> i) & 1 ? FILLED : EMPTY)));
  const candidates = hints.rows.map((hint) =>
    allLines.filter((line) => isSameHint(getLineHint(line), hint)));
  const columnCandidates = hints.columns.map((hint) =>
    allLines.filter((line) => isSameHint(getLineHint(line), hint)));

  function search(row, columnsLeft) {
    if (row === size) return 1;
    let count = 0;
    for (const line of candidates[row]) {
      const next = columnsLeft.map((lines, column) =>
        lines.filter((candidate) => candidate[row] === line[column]));
      if (next.every((lines) => lines.length > 0)) count += search(row + 1, next);
      if (count >= 2) break;
    }
    return count;
  }
  return search(0, columnCandidates);
}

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
  assert.equal(countSolutions(getHints([[1, 0], [0, 1]])), 2);
});

for (const { name, picture } of PUZZLES) {
  test(`${name}: 정사각형이고 답이 하나뿐이다`, () => {
    assert.ok([5, 10].includes(picture.length));
    assert.ok(picture.every((row) => row.length === picture.length && /^[#.]+$/.test(row)));
    assert.equal(countSolutions(getHints(pictureToBoard(picture))), 1);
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
