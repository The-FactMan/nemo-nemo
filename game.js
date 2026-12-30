const boardElement = document.getElementById('board');
const messageElement = document.getElementById('message');
const puzzleSelect = document.getElementById('puzzle-select');
const resetButton = document.getElementById('reset-button');
const resetDialog = document.getElementById('reset-dialog');

const CELL_LABELS = { [EMPTY]: '빈칸', [FILLED]: '칠함', [MARKED]: 'X 표시' };

// 다른 퍼즐에 다녀와도 풀던 내용이 남도록 퍼즐마다 판을 따로 둔다. 새로고침하면 사라진다.
const boards = PUZZLES.map(({ picture }) => createEmptyBoard(picture.length));

let puzzleIndex = 0;
let answerHints;
let cellElements;
let rowHintElements;
let columnHintElements;
let drag = null;
let tool = FILLED;
let answer;
let checking = false;
const histories = boards.map(() => ({ undo: [], redo: [] }));
const undoButton = document.getElementById('undo');
const redoButton = document.getElementById('redo');
const checkButton = document.getElementById('check');
const nextButton = document.getElementById('next');
const autoMark = document.getElementById('auto');

function snapshot() {
  return boards[puzzleIndex].map(line => line.slice());
}

function commit(before, painted) {
  const board = boards[puzzleIndex];
  if (painted && autoMark.checked) markCompletedLines(board, answerHints);
  if (board.some((line, r) => line.some((cell, c) => cell !== before[r][c]))) {
    histories[puzzleIndex].undo.push(before);
    histories[puzzleIndex].redo.length = 0;
  }
  checking = false;
  render();
}

function restore(from, to) {
  const history = histories[puzzleIndex];
  if (drag || !history[from].length) return;
  history[to].push(snapshot());
  boards[puzzleIndex] = history[from].pop();
  checking = false;
  render();
}

function highlight(row, column) {
  rowHintElements.forEach((hint, i) => hint.classList.toggle('active', i === row));
  columnHintElements.forEach((hint, i) => hint.classList.toggle('active', i === column));
  cellElements.forEach((line, r) => line.forEach((cell, c) =>
    cell.classList.toggle('active', r === row || c === column)));
}

function createHintElement(hint, direction) {
  const element = document.createElement('div');
  element.className = `hint ${direction}`;
  for (const number of hint) {
    const span = document.createElement('span');
    span.textContent = number;
    element.append(span);
  }
  return element;
}

function createCellElement(row, column) {
  const element = document.createElement('button');
  element.type = 'button';
  element.dataset.row = row;
  element.dataset.column = column;
  element.classList.add('cell');
  element.classList.toggle('first-row', row === 0);
  element.classList.toggle('first-column', column === 0);
  element.classList.toggle('thick-right', (column + 1) % 5 === 0);
  element.classList.toggle('thick-bottom', (row + 1) % 5 === 0);
  // Tab은 판에 한 번만 멈추고, 칸 사이는 방향키로 움직인다.
  element.tabIndex = row === 0 && column === 0 ? 0 : -1;
  return element;
}

function openPuzzle(index) {
  finishDrag();
  checking = false;
  puzzleIndex = index;
  puzzleSelect.value = index;
  drag = null;
  const { picture } = PUZZLES[index];
  const size = picture.length;
  answer = pictureToBoard(picture);
  answerHints = getHints(answer);

  rowHintElements = answerHints.rows.map((hint) => createHintElement(hint, 'row'));
  columnHintElements = answerHints.columns.map((hint) => createHintElement(hint, 'column'));
  cellElements = picture.map((_, row) =>
    Array.from({ length: size }, (_, column) => createCellElement(row, column)));

  boardElement.style.setProperty('--size', size);
  boardElement.replaceChildren(
    document.createElement('div'), // 왼쪽 위 빈 모서리
    ...columnHintElements,
    ...cellElements.flatMap((cells, row) => [rowHintElements[row], ...cells]),
  );
  render();
}

function render() {
  const board = boards[puzzleIndex];
  const hints = getHints(board);
  const solved = isSolved(board, answerHints);

  let errors = 0;
  board.forEach((cells, row) => cells.forEach((cell, column) => {
    const element = cellElements[row][column];
    element.classList.toggle('filled', cell === FILLED);
    element.classList.toggle('marked', cell === MARKED);
    const error = checking && isMistake(cell, answer[row][column]);
    if (error) errors++;
    element.classList.toggle('error', error);
    element.setAttribute('aria-invalid', String(error));
    element.setAttribute('aria-label', `${row + 1}행 ${column + 1}열 ${CELL_LABELS[cell]}`);
  }));
  rowHintElements.forEach((element, i) =>
    element.classList.toggle('done', isSameHint(hints.rows[i], answerHints.rows[i])));
  columnHintElements.forEach((element, i) =>
    element.classList.toggle('done', isSameHint(hints.columns[i], answerHints.columns[i])));

  const history = histories[puzzleIndex];
  undoButton.disabled = !history.undo.length;
  redoButton.disabled = !history.redo.length;
  resetButton.disabled = board.flat().every(cell => cell === EMPTY);
  checkButton.disabled = solved;
  nextButton.hidden = !solved || puzzleIndex === PUZZLES.length - 1;
  boardElement.classList.toggle('solved', solved);
  messageElement.textContent = solved ? `완성! 그림은 "${PUZZLES[puzzleIndex].name}"입니다.` : '';
  if (checking) messageElement.textContent = errors ? '잘못 표시한 칸 ' + errors + '개' : '표시한 칸에 오류가 없어요.';
  if (drag && !solved) messageElement.textContent = drag.length + '칸';
}

// 누른 칸의 상태로 무엇을 할지 정한다. 같은 표시를 다시 누르면 지운다.
function getNextCell(cell, mark) {
  return cell === mark ? EMPTY : mark;
}

function finishDrag() {
  if (!drag) return;
  const { before, to } = drag;
  drag = null;
  commit(before, to === FILLED);
}

function applyDrag(row, column) {
  const board = boards[puzzleIndex];
  const dr = row - drag.row;
  const dc = column - drag.column;
  if (!drag.axis && (dr || dc)) drag.axis = Math.abs(dc) >= Math.abs(dr) ? 'column' : 'row';
  const horizontal = drag.axis === 'column';
  drag.length = Math.abs(horizontal ? dc : dr) + 1;
  // 매번 시작 상태에서 다시 그려 뒤로 끌면 선택 범위도 줄어든다.
  for (let i = 0; i < board.length; i++) {
    const r = horizontal ? drag.row : i;
    const c = horizontal ? i : drag.column;
    const original = drag.before[r][c];
    const start = horizontal ? drag.column : drag.row;
    const end = horizontal ? column : row;
    const selected = i >= Math.min(start, end) && i <= Math.max(start, end);
    board[r][c] = selected && (drag.erase || original === drag.from) ? drag.to : original;
  }
  highlight(horizontal ? drag.row : row, horizontal ? column : drag.column);
  render();
  if (isSolved(board, answerHints)) finishDrag();
}

function getCellPosition(element) {
  const cell = element?.closest('.cell');
  return cell && { row: Number(cell.dataset.row), column: Number(cell.dataset.column) };
}

function focusCell(row, column) {
  boardElement.querySelector('.cell[tabindex="0"]').tabIndex = -1;
  cellElements[row][column].tabIndex = 0;
  cellElements[row][column].focus();
}

boardElement.addEventListener('pointerdown', (event) => {
  const position = getCellPosition(event.target);
  if (!position || (event.button !== 0 && event.button !== 2)) return;
  if (isSolved(boards[puzzleIndex], answerHints)) return;
  if (drag) return;
  const { row, column } = position;
  const from = boards[puzzleIndex][row][column];
  const mark = event.button === 2 ? MARKED : tool;
  checking = false;
  drag = { row, column, from, to: getNextCell(from, mark), erase: mark === EMPTY,
    before: snapshot(), pointerId: event.pointerId };
  applyDrag(row, column);
});

window.addEventListener('pointermove', event => {
  if (!drag || drag.pointerId !== event.pointerId) return;
  if (!event.buttons) return finishDrag();
  const position = getCellPosition(document.elementFromPoint(event.clientX, event.clientY));
  if (position) applyDrag(position.row, position.column);
});

for (const type of ['pointerup', 'pointercancel']) {
  window.addEventListener(type, event => {
    if (drag?.pointerId === event.pointerId) finishDrag();
    if (event.pointerType === 'touch') highlight();
  });
}
window.addEventListener('blur', finishDrag);
for (const type of ['pointerover', 'focusin']) {
  boardElement.addEventListener(type, event => {
    const position = getCellPosition(event.target);
    if (!drag) highlight(position?.row, position?.column);
  });
}
for (const type of ['pointerleave', 'focusout']) {
  boardElement.addEventListener(type, () => { if (!drag) highlight(); });
}

document.querySelectorAll('[data-tool]').forEach(button => {
  button.addEventListener('click', () => {
    tool = Number(button.dataset.tool);
    document.querySelectorAll('[data-tool]').forEach(item =>
      item.setAttribute('aria-pressed', String(item === button)));
  });
});
undoButton.onclick = () => restore('undo', 'redo');
redoButton.onclick = () => restore('redo', 'undo');
checkButton.onclick = () => { checking = true; render(); };
nextButton.onclick = () => openPuzzle(puzzleIndex + 1);
document.addEventListener('keydown', event => {
  if (resetDialog.open || !(event.ctrlKey || event.metaKey) || event.altKey) return;
  if (event.code !== 'KeyZ' && event.code !== 'KeyY') return;
  event.preventDefault();
  if (event.code === 'KeyY' || event.shiftKey) redoButton.click();
  else undoButton.click();
});

boardElement.addEventListener('contextmenu', (event) => event.preventDefault());

boardElement.addEventListener('keydown', (event) => {
  const position = getCellPosition(event.target);
  if (!position || event.ctrlKey || event.metaKey || event.altKey) return;
  const { row, column } = position;
  const board = boards[puzzleIndex];
  const last = board.length - 1;

  // 한글 입력 상태에서도 X 키가 되도록 글자(event.key)가 아니라 키 위치(event.code)로 본다.
  switch (event.code) {
    case 'ArrowUp': focusCell(Math.max(row - 1, 0), column); break;
    case 'ArrowDown': focusCell(Math.min(row + 1, last), column); break;
    case 'ArrowLeft': focusCell(row, Math.max(column - 1, 0)); break;
    case 'ArrowRight': focusCell(row, Math.min(column + 1, last)); break;
    case 'Space':
    case 'Enter':
    case 'KeyX':
      if (!drag && !event.repeat && !isSolved(board, answerHints)) {
        const before = snapshot();
        board[row][column] = getNextCell(board[row][column], event.code === 'KeyX' ? MARKED : FILLED);
        commit(before, board[row][column] === FILLED);
      }
      break;
    default: return;
  }
  event.preventDefault();
});

puzzleSelect.addEventListener('change', () => openPuzzle(Number(puzzleSelect.value)));

resetButton.addEventListener('click', () => {
  const isEmpty = boards[puzzleIndex].flat().every((cell) => cell === EMPTY);
  if (isEmpty) return;
  resetDialog.returnValue = ''; // Esc로 닫았을 때 지난번 선택이 남아 있지 않게 한다
  resetDialog.showModal();
});

resetDialog.addEventListener('close', () => {
  if (resetDialog.returnValue !== 'reset') return;
  const before = snapshot();
  boards[puzzleIndex] = createEmptyBoard(before.length);
  commit(before, false);
});

// 이름을 보여주면 답을 알게 되므로 번호와 크기만 적는다.
PUZZLES.forEach(({ picture }, i) => {
  puzzleSelect.add(new Option(`${i + 1}번 (${picture.length}×${picture.length})`, i));
});
// 새로고침하면 브라우저가 이전 선택을 되살려 판과 어긋날 수 있다.
puzzleSelect.value = 0;
openPuzzle(0);
