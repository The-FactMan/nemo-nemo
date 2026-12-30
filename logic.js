const EMPTY = 0;
const FILLED = 1;
const MARKED = 2; // 빈칸이라고 적어 둔 X 표시. 정답 판정에서는 빈칸과 같다.

// 한 줄에서 이어서 칠한 칸의 개수를 센다. 칠한 칸이 없으면 [0]이다.
function getLineHint(line) {
  const hint = [];
  let count = 0;
  for (const cell of line) {
    if (cell === FILLED) {
      count++;
    } else if (count > 0) {
      hint.push(count);
      count = 0;
    }
  }
  if (count > 0) hint.push(count);
  return hint.length > 0 ? hint : [0];
}

function getHints(board) {
  return {
    rows: board.map(getLineHint),
    columns: board[0].map((_, column) => getLineHint(board.map((row) => row[column]))),
  };
}

function isSameHint(a, b) {
  return a.join() === b.join();
}

function isSolved(board, answerHints) {
  const hints = getHints(board);
  return (
    hints.rows.every((hint, i) => isSameHint(hint, answerHints.rows[i])) &&
    hints.columns.every((hint, i) => isSameHint(hint, answerHints.columns[i]))
  );
}

function pictureToBoard(picture) {
  return picture.map((row) => [...row].map((char) => (char === '#' ? FILLED : EMPTY)));
}

function createEmptyBoard(size) {
  return Array.from({ length: size }, () => Array(size).fill(EMPTY));
}

function markCompletedLines(board, answerHints) {
  const hints = getHints(board);
  const rows = hints.rows.map((hint, i) => isSameHint(hint, answerHints.rows[i]));
  const columns = hints.columns.map((hint, i) => isSameHint(hint, answerHints.columns[i]));
  board.forEach((line, r) => line.forEach((cell, c) => {
    if (cell === EMPTY && (rows[r] || columns[c])) line[c] = MARKED;
  }));
}

function isMistake(cell, answer) {
  return cell !== EMPTY && (cell === FILLED) !== (answer === FILLED);
}

// 브라우저에는 module이 없다. Node로 테스트할 때만 내보낸다.
if (typeof module !== 'undefined') {
  module.exports = {
    EMPTY, FILLED, MARKED,
    markCompletedLines, isMistake,
    getLineHint, getHints, isSameHint, isSolved, pictureToBoard, createEmptyBoard,
  };
}
