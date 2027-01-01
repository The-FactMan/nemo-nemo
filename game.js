const boardElement = document.getElementById('board');
const messageElement = document.getElementById('message');
const stageList = document.getElementById('stage-list');
const resetButton = document.getElementById('reset-button');
const resetDialog = document.getElementById('reset-dialog');

const CELL_LABELS = { [EMPTY]: '빈칸', [FILLED]: '칠함', [MARKED]: 'X 표시', [NOTE]: '임시 표시' };

// 순서가 바뀌어도 같은 그림의 기록을 이어간다.
const boards = PUZZLES.map(({ picture }) => createEmptyBoard(picture.length));
const records = PUZZLES.map(({ picture }) => ({
  id: picture.join('/'), elapsed: null, best: null, hintCount: 0, unassisted: false, favorite: false,
}));
const stats = { time: 0, last: null, streak: 0, longest: 0, trackingFrom: localDay(), days: [] };
const todayButton = document.getElementById('today');
const notice = document.getElementById('notice');
let today = localDay();
const saveKey = 'nemo-logic.progress';
const warning = document.getElementById('save-warning');
const darkMode = document.getElementById('dark');
let saveBlocked = false;
let restoringBackup = false;
let savedText;
let startedAt = null;
let newRecord = false;

let puzzleIndex = 0;
let activeGame;
let originalGame = null;
let answerHints;
let cellElements;
let rowHintElements;
let columnHintElements;
let drag = null;
let pendingTap = null;
let tool = FILLED;
let answer;
let checking = false;
const histories = boards.map(() => ({ undo: [], redo: [] }));
const undoButton = document.getElementById('undo');
const redoButton = document.getElementById('redo');
const checkButton = document.getElementById('check');
const nextButton = document.getElementById('next');
const viewMosaic = document.getElementById('view-mosaic');
const pieces = PUZZLES.filter(puzzle => puzzle.category === '큰 그림');
const autoMark = document.getElementById('auto');
const hintPanel = document.getElementById('hint-panel');
const hintButton = document.getElementById('hint');
let suggestion = null;

function warnSave(message) {
  warning.textContent = message;
  warning.hidden = false;
}

function loadProgress() {
  try {
    savedText = localStorage.getItem(saveKey);
  } catch {
    saveBlocked = true;
    warnSave('저장소를 열 수 없어 이어하기와 저장이 중지됐어요. 브라우저 저장 권한을 확인하고 새로고침해 주세요.');
    return;
  }
  if (savedText === null) return;
  let data;
  try {
    data = JSON.parse(savedText);
  } catch {
    data = null;
  }
  if (!validSave(data) || data.games.some(game => !records.some(record => record.id === game.id))) {
    saveBlocked = true;
    warnSave('저장 형식이나 퍼즐이 맞지 않아 기존 기록을 보존하고 저장을 중단했어요. 이전 판본에서 기록을 확인해 주세요.');
    return;
  }
  for (const game of data.games) {
    const index = records.findIndex(record => record.id === game.id);
    boards[index] = game.board;
    records[index].elapsed = game.elapsed;
    records[index].best = game.best;
    records[index].favorite = game.favorite ?? false;
    records[index].hintCount = game.hintCount ?? 0;
    // 이전 기록은 현재 판이 완성 상태이며 힌트 횟수가 명시된 경우만 인정한다.
    records[index].unassisted = game.unassisted ?? (game.hintCount === 0 &&
      isSolved(game.board, getHints(pictureToBoard(PUZZLES[index].picture))));
    if (game.id === data.current) puzzleIndex = index;
  }
  if (data.stats) {
    stats.time = data.stats.time;
    stats.last = data.stats.last;
    stats.streak = data.stats.streak;
    stats.longest = data.stats.longest;
    stats.days = dailyHistory(data.stats);
    stats.trackingFrom = data.stats.trackingFrom ?? localDay();
  }
  darkMode.checked = data.dark;
  autoMark.checked = data.auto;
}

function saveProgress() {
  if (drag || restoringBackup) return;
  if (activeGame?.custom) activeGame.save();
  if (saveBlocked) return;
  const text = JSON.stringify({
    version: 1, current: records[puzzleIndex].id, dark: darkMode.checked, auto: autoMark.checked, stats,
    games: records.map((record, index) => ({ ...record, board: boards[index] })),
  });
  if (text === savedText) return;
  try {
    if (localStorage.getItem(saveKey) !== savedText) {
      saveBlocked = true;
      warnSave('다른 탭에서 기록이 변경되어 이 탭의 저장을 멈췄어요. 최신 기록을 보려면 새로고침해 주세요.');
      return;
    }
    localStorage.setItem(saveKey, text);
    savedText = text;
    warning.hidden = true;
  } catch {
    warnSave('저장하지 못했어요. 브라우저 저장 권한과 여유 공간을 확인한 뒤 다시 조작해 주세요.');
  }
}

function elapsedTime() {
  return (activeGame.record.elapsed ?? 0) + (startedAt === null ? 0 : Math.floor(performance.now() - startedAt));
}

function showTime() {
  document.getElementById('elapsed').textContent = formatTime(elapsedTime());
  document.getElementById('best').textContent = formatTime(activeGame.record.best);
}

function pauseClock() {
  if (startedAt !== null) {
    const elapsed = elapsedTime();
    if (!activeGame.custom) stats.time += elapsed - activeGame.record.elapsed;
    activeGame.record.elapsed = elapsed;
  }
  startedAt = null;
}

function resumeClock() {
  if (startedAt === null && activeGame.record.elapsed !== null && !document.hidden
    && !document.querySelector('dialog[open]') && (originalGame || !isSolved(activeGame.board, answerHints))) {
    startedAt = performance.now();
  }
  showTime();
}

function pauseGame() {
  finishDrag();
  pauseClock();
  saveProgress();
}

function finishAction(restoring = false) {
  clearHint();
  pauseClock();
  const record = activeGame.record;
  newRecord = false;
  notice.hidden = true;
  if (!originalGame && isSolved(activeGame.board, answerHints)) {
    const before = achievements(records, PUZZLES, stats.longest);
    newRecord = record.best !== null && record.elapsed < record.best;
    record.best = bestTime(record.best, record.elapsed);
    // 어제 끝낸 판을 오늘 다시 실행한 경우에는 새 도전으로 세지 않는다.
    if (!restoring && !activeGame.custom) {
      if (record.hintCount === 0) record.unassisted = true;
      today = localDay();
      const rewards = [];
      if (puzzleIndex === dailyIndex(today, PUZZLES.length) && !stats.days.includes(today)) {
        completeDay(stats, today);
        rewards.push('오늘의 퍼즐 완료 · ' + stats.streak + '일 연속');
      }
      const earned = achievements(records, PUZZLES, stats.longest)
        .filter((award, i) => award.earned && !before[i].earned);
      if (earned.length) rewards.push('업적 달성! ' + earned.map(a => a.name).join(', '));
      if (rewards.length) announce(rewards.join(' / '));
      updateDaily();
    }
  }
  checking = false;
  render();
  if (boardElement.classList.contains('solved')) resultArt.parentElement.scrollIntoView({ block: 'nearest' });
  resumeClock();
  saveProgress();
}

function snapshot() {
  return activeGame.board.map(line => line.slice());
}

const mainView = document.querySelector('main');
const trialBar = document.getElementById('trial-bar');
const trialButton = document.getElementById('start-trial');
const focusButton = document.getElementById('focus-mode');

trialButton.onclick = () => {
  finishDrag();
  if (originalGame || isSolved(activeGame.board, answerHints)) return;
  clearHint();
  checking = false;
  originalGame = activeGame;
  // 판과 실행 취소 내역만 분리한다. 저장 대상은 원래 판이고 시간과 힌트 횟수는 공유한다.
  activeGame = { ...originalGame, board: snapshot(), history: { undo: [], redo: [] } };
  mainView.classList.add('trying');
  trialBar.hidden = false;
  render();
  trialBar.scrollIntoView({ block: 'nearest' });
};

function endTrial(accept) {
  finishDrag();
  const draft = activeGame.board;
  activeGame = originalGame;
  originalGame = null;
  mainView.classList.remove('trying');
  trialBar.hidden = true;
  if (accept) {
    const before = snapshot();
    activeGame.board.splice(0, draft.length, ...draft);
    commit(before, false);
  } else {
    finishAction(true);
  }
  trialButton.focus({ preventScroll: true });
}

document.getElementById('accept-trial').onclick = () => endTrial(true);
document.getElementById('discard-trial').onclick = () => endTrial(false);

focusButton.onclick = () => {
  const focused = mainView.classList.toggle('focused');
  focusButton.setAttribute('aria-pressed', String(focused));
  focusButton.querySelector('span').textContent = focused ? '집중 해제' : '집중 모드';
  if (focused) document.querySelector('.toolbar').scrollIntoView({ block: 'start' });
};
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && mainView.classList.contains('focused')
    && !document.querySelector('dialog[open]')) focusButton.click();
});

function commit(before, painted, reset = false) {
  const board = activeGame.board;
  if (painted && autoMark.checked) markCompletedLines(board, answerHints);
  if (reset || board.some((line, r) => line.some((cell, c) => cell !== before[r][c]))) {
    const record = activeGame.record;
    activeGame.history.undo.push({ board: before, reset, elapsed: record.elapsed, hintCount: record.hintCount });
    activeGame.history.redo.length = 0;
    if (reset) {
      record.elapsed = null;
      record.hintCount = 0;
    } else record.elapsed ??= 0;
  }
  finishAction();
}

function restore(from, to) {
  const history = activeGame.history;
  if (drag || !history[from].length) return;
  pauseClock();
  const entry = history[from].pop();
  const record = activeGame.record;
  history[to].push({ board: snapshot(), reset: entry.reset, elapsed: record.elapsed, hintCount: record.hintCount });
  activeGame.board.splice(0, activeGame.board.length, ...entry.board);
  // 일반 실행 취소로 풀이 시간을 줄이지 않고, 다시 하기를 되돌릴 때만 이전 시간을 복원한다.
  if (entry.reset || record.elapsed === null) record.elapsed = entry.elapsed;
  if (entry.reset) record.hintCount = entry.hintCount;
  finishAction(true);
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

// 확대해도 판의 실제 칸 좌표는 유지한다. 이동 중에는 아래의 칠하기 입력을 받지 않는다.
function setupGridView(view) {
  const controls = document.createElement('div');
  controls.className = 'view-controls';
  const zoom = document.createElement('button');
  const move = document.createElement('button');
  move.textContent = '이동';
  controls.append(zoom, move);
  view.after(controls);
  let pan = null;
  function setMove(enabled) {
    pan = null;
    view.classList.toggle('moving', enabled);
    move.setAttribute('aria-pressed', String(enabled));
    move.textContent = enabled ? '이동 끄기' : '이동';
  }
  function setZoom(enabled) {
    setMove(false);
    view.classList.toggle('zoomed', enabled);
    zoom.textContent = enabled ? '축소' : '확대';
    move.hidden = !enabled;
    // 고정된 숫자 뒤에 키보드 포커스나 힌트 칸이 숨지 않도록 여백을 둔다.
    if (view.contains(boardElement)) {
      view.style.scrollPaddingLeft = enabled ? rowHintElements[0].offsetWidth + 'px' : '';
      view.style.scrollPaddingTop = enabled ? columnHintElements[0].offsetHeight + 4 + 'px' : '';
    }
    view.scrollTo(0, 0);
  }
  zoom.onclick = () => setZoom(!view.classList.contains('zoomed'));
  move.onclick = () => setMove(!view.classList.contains('moving'));
  view.addEventListener('pointerdown', event => {
    if (!view.classList.contains('moving')) return;
    event.stopPropagation();
    event.preventDefault();
    if (pan) return;
    view.setPointerCapture(event.pointerId);
    pan = { id: event.pointerId, x: event.clientX + view.scrollLeft, y: event.clientY + view.scrollTop };
  }, true);
  view.onpointermove = event => {
    if (pan?.id === event.pointerId) view.scrollTo(pan.x - event.clientX, pan.y - event.clientY);
  };
  view.onlostpointercapture = event => {
    if (pan?.id === event.pointerId) pan = null;
  };
  setZoom(false);
  return { reset: () => setZoom(false), stopMoving: () => setMove(false) };
}

const boardView = setupGridView(document.getElementById('board-view'));

function openPuzzle(index, customGame = null) {
  finishDrag();
  notice.hidden = true;
  clearHint();
  pauseClock();
  if (activeGame?.custom) activeGame.save();
  newRecord = false;
  checking = false;
  puzzleIndex = index;
  boardView.reset();
  activeGame = customGame ?? {
    puzzle: PUZZLES[index], board: boards[index], record: records[index], history: histories[index],
  };
  document.getElementById('stage').textContent = customGame
    ? '보관함 퍼즐' : '스테이지 ' + String(index + 1).padStart(2, '0');
  drag = null;
  const { picture, colors } = activeGame.puzzle;
  const size = picture.length;
  document.getElementById('size').textContent = size + '×' + size;
  const info = document.getElementById('pack-info');
  const pieceIndex = pieces.indexOf(activeGame.puzzle);
  info.hidden = pieceIndex < 0 && size <= 15;
  info.textContent = pieceIndex >= 0
    ? `새벽 비행 · ${pieceIndex + 1}번째 조각 / ${pieces.length}`
    : `${activeGame.puzzle.category} · ${activeGame.puzzle.difficulty} · 판 아래에서 확대할 수 있어요.`;
  answer = pictureToBoard(picture);
  answerHints = getHints(answer);

  rowHintElements = answerHints.rows.map((hint) => createHintElement(hint, 'row'));
  columnHintElements = answerHints.columns.map((hint) => createHintElement(hint, 'column'));
  // 칸에 초점을 옮길 때 해당 줄의 숫자도 함께 읽을 수 있게 연결한다.
  rowHintElements.forEach((element, i) => { element.id = 'row-clue-' + i; });
  columnHintElements.forEach((element, i) => { element.id = 'column-clue-' + i; });
  cellElements = picture.map((_, row) =>
    Array.from({ length: size }, (_, column) => {
      const cell = createCellElement(row, column);
      cell.setAttribute('aria-describedby', 'row-clue-' + row + ' column-clue-' + column);
      const color = PALETTE[colors[row][column]];
      if (color) cell.style.setProperty('--pixel', color);
      return cell;
    }));

  boardElement.style.setProperty('--size', size);
  boardElement.classList.toggle('large', size >= 15);
  boardElement.classList.toggle('giant', size > 15);
  boardElement.replaceChildren(
    document.createElement('div'), // 왼쪽 위 빈 모서리
    ...columnHintElements,
    ...cellElements.flatMap((cells, row) => [rowHintElements[row], ...cells]),
  );
  render();
  resumeClock();
  saveProgress();
}

const lineCount = document.getElementById('line-count');
const lineTotal = document.getElementById('line-total');
const resultArt = document.getElementById('result-art');
const resultRecord = document.getElementById('result-record');
const dragCount = document.getElementById('drag-count');

function updateHint(element, cells, hint) {
  if (!element.hasAttribute('role')) element.setAttribute('role', 'group');
  const groups = completedGroups(cells, hint);
  groups.forEach((done, i) =>
    element.children[i].classList.toggle('done', done));
  const direction = element.classList.contains('row') ? '가로' : '세로';
  const description = direction + ' ' + hint.map((n, i) => n + (groups[i] ? ' 완료' : '')).join(', ');
  if (element.getAttribute('aria-label') !== description) element.setAttribute('aria-label', description);
  return groups.every(Boolean);
}

function render() {
  const board = activeGame.board;
  const matches = isSolved(board, answerHints);
  const solved = !originalGame && matches;
  trialButton.disabled = solved;

  let errors = 0;
  board.forEach((cells, row) => cells.forEach((cell, column) => {
    const element = cellElements[row][column];
    const changed = !!originalGame && originalGame.board[row][column] !== cell;
    const error = checking && isMistake(cell, answer[row][column]);
    if (error) errors++;
    // 드래그 중에는 실제 표시가 바뀐 칸만 접근성 트리와 화면에 반영한다.
    if (element.renderedCell === cell && element.tentative === changed && element.invalid === error) return;
    element.renderedCell = cell;
    element.tentative = changed;
    element.invalid = error;
    element.classList.toggle('filled', cell === FILLED);
    element.classList.toggle('marked', cell === MARKED);
    element.classList.toggle('note', cell === NOTE);
    element.classList.toggle('tentative', changed);
    element.classList.toggle('error', error);
    element.setAttribute('aria-invalid', String(error));
    element.setAttribute('aria-label', `${row + 1}행 ${column + 1}열 ${CELL_LABELS[cell]}${changed ? ' 가설' : ''}`);
  }));
  let completed = 0;
  board.forEach((row, i) => {
    if (updateHint(rowHintElements[i], row, answerHints.rows[i])) completed++;
    if (updateHint(columnHintElements[i], board.map(line => line[i]), answerHints.columns[i])) completed++;
  });
  lineCount.max = board.length * 2;
  lineCount.value = completed;
  lineTotal.textContent = completed + ' / ' + lineCount.max;

  const history = activeGame.history;
  undoButton.disabled = !history.undo.length;
  redoButton.disabled = !history.redo.length;
  const { hintCount, elapsed } = activeGame.record;
  resetButton.disabled = elapsed === null && !hintCount;
  document.getElementById('hint-count').textContent = hintCount + '회';
  hintButton.disabled = matches || !!suggestion;
  checkButton.disabled = solved;
  nextButton.hidden = !!activeGame.custom || !solved || puzzleIndex === PUZZLES.length - 1;
  viewMosaic.hidden = !solved || !pieces.includes(activeGame.puzzle);
  boardElement.classList.toggle('solved', solved);
  messageElement.textContent = solved ? `완성! 그림은 "${activeGame.puzzle.name}"입니다.` : '';
  if (solved && newRecord) messageElement.textContent += ' 신기록!';
  if (originalGame && matches) messageElement.textContent = '모든 줄이 맞아요. 가설을 확정하면 완성돼요.';
  resultArt.replaceChildren();
  if (solved) resultArt.append(pixelArt(activeGame.puzzle));
  resultRecord.textContent = solved
    ? `시간 ${formatTime(elapsed)} · 최고 ${formatTime(activeGame.record.best)} · 힌트 ${hintCount}회` : '';
  if (checking) messageElement.textContent = errors ? '잘못 표시한 칸 ' + errors + '개' : '표시한 칸에 오류가 없어요.';
  const conflicts = checking ? analyzeBoard(board, answerHints).conflicts : [];
  [...rowHintElements, ...columnHintElements].forEach((element, i) => {
    element.classList.toggle('conflict', conflicts.includes(i));
  });
  if (conflicts.length) messageElement.textContent += ' · 모순 ' + conflicts.length + '줄';
}

// 누른 칸의 상태로 무엇을 할지 정한다. 같은 표시를 다시 누르면 지운다.
function getNextCell(cell, mark) {
  if (mark === NOTE && !isUndecided(cell)) return cell;
  return cell === mark ? EMPTY : mark;
}

function finishDrag() {
  pendingTap = null;
  if (!drag) return;
  const { before, to } = drag;
  drag = null;
  dragCount.hidden = true;
  commit(before, to === FILLED);
}

function applyDrag(row, column) {
  const board = activeGame.board;
  const dr = row - drag.row;
  const dc = column - drag.column;
  if (!drag.axis && (dr || dc)) drag.axis = Math.abs(dc) >= Math.abs(dr) ? 'column' : 'row';
  const horizontal = drag.axis === 'column';
  const endRow = horizontal ? drag.row : row;
  const endColumn = horizontal ? column : drag.column;
  if (drag.endRow === endRow && drag.endColumn === endColumn) return;
  drag.endRow = endRow;
  drag.endColumn = endColumn;
  drag.length = Math.abs(horizontal ? dc : dr) + 1;
  // 매번 시작 상태에서 다시 그려 뒤로 끌면 선택 범위도 줄어든다.
  for (let i = 0; i < board.length; i++) {
    const r = horizontal ? drag.row : i;
    const c = horizontal ? i : drag.column;
    const original = drag.before[r][c];
    const start = horizontal ? drag.column : drag.row;
    const end = horizontal ? column : row;
    const selected = i >= Math.min(start, end) && i <= Math.max(start, end);
    const same = original === drag.from || (isUndecided(original) && isUndecided(drag.from)
      && (drag.to === FILLED || drag.to === MARKED));
    board[r][c] = selected && (drag.erase || same) ? drag.to : original;
  }
  highlight(endRow, endColumn);
  dragCount.hidden = drag.length < 2;
  if (!dragCount.hidden) {
    const rect = cellElements[endRow][endColumn].getBoundingClientRect();
    dragCount.textContent = drag.length + '칸';
    dragCount.style.left = rect.left + rect.width / 2 + 'px';
    // 손가락 위에 표시하되 화면 위쪽에 공간이 없으면 아래로 옮긴다.
    dragCount.style.top = (rect.top >= 64 ? rect.top - 60 : rect.bottom + 32) + 'px';
  }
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

const continuousButton = document.getElementById('continuous');
continuousButton.onclick = () => {
  const enabled = boardElement.classList.toggle('continuous');
  continuousButton.setAttribute('aria-pressed', String(enabled));
  continuousButton.textContent = enabled ? '연속 칠하기 끄기' : '연속 칠하기 켜기';
  if (enabled) boardElement.parentElement.scrollIntoView({ block: 'nearest' });
};

boardElement.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary) {
    pendingTap = null;
    return;
  }
  const position = getCellPosition(event.target);
  if (!position || (event.button !== 0 && event.button !== 2)) return;
  if (!originalGame && isSolved(activeGame.board, answerHints)) return;
  if (drag) return;
  const mark = event.button === 2 ? MARKED : tool;
  // 스크롤인지 알기 전에 첫 칸을 바꾸면 기록과 자동 X까지 남을 수 있다.
  if (event.pointerType === 'touch' && !boardElement.classList.contains('continuous')) {
    pendingTap = { position, mark, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    return;
  }
  startDrag(position, mark, event.pointerId);
});

function startDrag({ row, column }, mark, pointerId) {
  const from = activeGame.board[row][column];
  if (mark === NOTE && !isUndecided(from)) return;
  clearHint();
  if (from !== getNextCell(from, mark)) {
    activeGame.record.elapsed ??= 0;
    resumeClock();
  }
  checking = false;
  drag = { row, column, from, to: getNextCell(from, mark), erase: mark === EMPTY,
    before: snapshot(), pointerId };
  applyDrag(row, column);
}

function movedFromTap(event) {
  return Math.hypot(event.clientX - pendingTap.x, event.clientY - pendingTap.y) > 8;
}

window.addEventListener('pointermove', event => {
  if (pendingTap?.pointerId === event.pointerId && movedFromTap(event)) pendingTap = null;
  if (!drag || drag.pointerId !== event.pointerId) return;
  if (!event.buttons) return finishDrag();
  const position = getCellPosition(document.elementFromPoint(event.clientX, event.clientY));
  if (position) applyDrag(position.row, position.column);
});

for (const type of ['pointerup', 'pointercancel']) {
  window.addEventListener(type, event => {
    if (pendingTap?.pointerId === event.pointerId) {
      const tap = pendingTap;
      if (type === 'pointerup' && !movedFromTap(event)) startDrag(tap.position, tap.mark, tap.pointerId);
      pendingTap = null;
    }
    if (drag?.pointerId === event.pointerId) finishDrag();
  });
}
window.addEventListener('blur', finishDrag);
boardElement.addEventListener('pointerover', event => {
  if (drag || event.pointerType === 'touch') return;
  const position = getCellPosition(event.target);
  highlight(position?.row, position?.column);
});
boardElement.addEventListener('pointerleave', event => {
  if (!drag && event.pointerType !== 'touch') highlight();
});
boardElement.addEventListener('focusin', event => {
  if (!drag && event.target.matches(':focus-visible')) {
    const position = getCellPosition(event.target);
    highlight(position?.row, position?.column);
  }
});
boardElement.addEventListener('focusout', event => {
  if (!drag && !boardElement.contains(event.relatedTarget) && !matchMedia('(pointer: coarse)').matches) highlight();
});

document.querySelectorAll('[data-tool]').forEach(button => {
  button.addEventListener('click', () => {
    tool = button.dataset.tool === NOTE ? NOTE : Number(button.dataset.tool);
    document.querySelectorAll('[data-tool]').forEach(item =>
      item.setAttribute('aria-pressed', String(item === button)));
  });
});
undoButton.onclick = () => restore('undo', 'redo');
redoButton.onclick = () => restore('redo', 'undo');
checkButton.onclick = () => { clearHint(); checking = true; render(); };
nextButton.onclick = () => {
  openPuzzle(puzzleIndex + 1);
  document.querySelector('.toolbar').scrollIntoView({ block: 'nearest' });
};
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]') || !(event.ctrlKey || event.metaKey) || event.altKey) return;
  if (event.code !== 'KeyZ' && event.code !== 'KeyY') return;
  event.preventDefault();
  if (event.code === 'KeyY' || event.shiftKey) redoButton.click();
  else undoButton.click();
});

boardElement.addEventListener('contextmenu', (event) => event.preventDefault());

// 포인터 입력은 이미 처리했으므로 보조기기의 별도 활성화만 받는다.
boardElement.addEventListener('click', event => {
  if (event.detail !== 0 || drag || boardElement.parentElement.classList.contains('moving')) return;
  const position = getCellPosition(event.target);
  if (!position || (!originalGame && isSolved(activeGame.board, answerHints))) return;
  startDrag(position, tool, event.pointerId);
  finishDrag();
});

boardElement.addEventListener('keydown', (event) => {
  if (boardElement.parentElement.classList.contains('moving')) return;
  const position = getCellPosition(event.target);
  if (!position || event.ctrlKey || event.metaKey || event.altKey) return;
  const { row, column } = position;
  const board = activeGame.board;
  const last = board.length - 1;

  // 한글 입력 상태에서도 X 키가 되도록 글자(event.key)가 아니라 키 위치(event.code)로 본다.
  switch (event.code) {
    case 'ArrowUp': focusCell(Math.max(row - 1, 0), column); break;
    case 'ArrowDown': focusCell(Math.min(row + 1, last), column); break;
    case 'ArrowLeft': focusCell(row, Math.max(column - 1, 0)); break;
    case 'ArrowRight': focusCell(row, Math.min(column + 1, last)); break;
    case 'Space':
    case 'Enter':
    case 'KeyQ':
    case 'KeyX':
      if (!drag && !event.repeat && (originalGame || !isSolved(board, answerHints))) {
        const before = snapshot();
        const mark = event.code === 'KeyQ' ? NOTE : event.code === 'KeyX' ? MARKED : FILLED;
        board[row][column] = getNextCell(board[row][column], mark);
        commit(before, mark === FILLED && board[row][column] === FILLED);
      }
      break;
    default: return;
  }
  event.preventDefault();
});

resetButton.addEventListener('click', () => {
  pauseGame();
  resetDialog.returnValue = ''; // Esc로 닫았을 때 지난번 선택이 남아 있지 않게 한다
  resetDialog.showModal();
});

resetDialog.addEventListener('close', () => {
  if (resetDialog.returnValue !== 'reset') return;
  const before = snapshot();
  activeGame.board.splice(0, before.length, ...createEmptyBoard(before.length));
  commit(before, false, true);
});

const difficultyFilter = document.getElementById('difficulty');
const categoryFilter = document.getElementById('category');
const favoritesOnly = document.getElementById('favorites-only');
const favoriteWarning = document.getElementById('favorite-warning');
favoritesOnly.onchange = renderStages;
const completionButtons = document.querySelectorAll('#stage-filters button');
let completionFilter = '';

for (const filter of [difficultyFilter, categoryFilter]) {
  const values = new Set(PUZZLES.map(puzzle => puzzle[filter.id]));
  values.forEach(value => filter.add(new Option(value, value)));
  filter.addEventListener('change', renderStages);
}
completionButtons.forEach(button => {
  button.onclick = () => {
    completionFilter = button.value;
    completionButtons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    renderStages();
  };
});

function clearHint() {
  if (suggestion) cellElements[suggestion.row][suggestion.column].classList.remove('target');
  suggestion = null;
  hintPanel.hidden = true;
}

function explainStep(step, size) {
  const { row, column, horizontal, hint, count, value } = step;
  const line = horizontal ? (row + 1) + '행' : (column + 1) + '열';
  const action = value === FILLED ? '칠해요' : '비워야 해서 X로 표시해요';
  const position = (row + 1) + '행 ' + (column + 1) + '열';
  const required = hint.reduce((sum, n) => sum + n, 0) + hint.length - 1;
  let reason = '가능한 배치 ' + count + '가지에서 이 칸은 항상 ' + (value === FILLED ? '칠해져요' : '비어 있어요');
  if (!hint[0]) reason = '숫자 0은 줄 전체가 비었다는 뜻이에요';
  else if (hint[0] === size) reason = '줄 길이와 숫자가 같아서 줄 전체를 칠해야 해요';
  else if (required === size) reason = '칠할 칸과 묶음 사이의 빈칸을 합치면 딱 ' + size + '칸이라 배치가 하나예요';
  else if (count === 1) reason = '이미 표시한 칸을 지키면 배치가 한 가지뿐이에요';
  return `${line}의 숫자 ${hint.join(' ')} · ${reason}. ${position}을 ${action}.`;
}

hintButton.onclick = () => {
  finishDrag();
  const board = activeGame.board;
  // 줄 하나로는 모순이 드러나지 않는 오답도 다음 추론의 근거로 쓰지 않는다.
  if (board.some((line, r) => line.some((cell, c) => isMistake(cell, answer[r][c])))) {
    checkButton.click();
    messageElement.textContent += ' · 먼저 고쳐 주세요.';
    return;
  }
  suggestion = analyzeBoard(board, answerHints).step;
  if (!suggestion) {
    messageElement.textContent = '지금 확정할 수 있는 칸이 없어요.';
    return;
  }
  checking = false;
  activeGame.record.hintCount++;
  const target = cellElements[suggestion.row][suggestion.column];
  target.classList.add('target');
  if (boardElement.parentElement.classList.contains('zoomed')) {
    boardView.stopMoving();
    target.scrollIntoView({ block: 'center', inline: 'center' });
  }
  document.getElementById('explanation').textContent = explainStep(suggestion, board.length);
  hintPanel.hidden = false;
  render();
  saveProgress();
  hintPanel.scrollIntoView({ block: 'nearest' });
};
document.getElementById('try-hint').onclick = () => {
  focusCell(suggestion.row, suggestion.column);
  clearHint();
  render();
};
document.getElementById('apply-hint').onclick = () => {
  const { row, column, value } = suggestion;
  const before = snapshot();
  activeGame.board[row][column] = value;
  commit(before, value === FILLED);
};

function renderStages() {
  favoriteWarning.hidden = warning.hidden;
  favoriteWarning.textContent = warning.textContent;
  // 다시 하거나 완성을 되돌려도 이전에 달성한 기록은 남는다.
  const completed = records.filter(record => record.best !== null).length;
  const progress = document.getElementById('stage-progress');
  progress.max = PUZZLES.length;
  progress.value = completed;
  document.getElementById('progress-text').textContent =
    `${completed} / ${PUZZLES.length} · ${Math.round(completed / PUZZLES.length * 100)}%`;
  stageList.replaceChildren();
  PUZZLES.forEach(({ picture, difficulty, category, name }, index) => {
    const done = records[index].best !== null;
    if (difficultyFilter.value && difficultyFilter.value !== difficulty) return;
    if (categoryFilter.value && categoryFilter.value !== category) return;
    if (favoritesOnly.checked && !records[index].favorite) return;
    if (completionFilter === 'completed' && !done || completionFilter === 'unfinished' && done) return;
    const board = boards[index];
    const solved = isSolved(board, getHints(pictureToBoard(picture)));
    // 실행 취소로 판을 모두 비워도 타이머는 남으므로 실제 표시를 확인한다.
    const playing = !solved && board.some(row => row.some(cell => cell !== EMPTY));
    if (completionFilter === 'playing' && !playing) return;
    const state = solved ? '완성' : playing ? '진행 중' : done ? '다시 풀기' : '시작 전';
    const card = document.createElement('div');
    const button = document.createElement('button');
    const label = document.createElement('strong');
    label.textContent = '스테이지 ' + String(index + 1).padStart(2, '0');
    const detail = document.createElement('span');
    detail.textContent = (done ? name : category) + ' · ' + picture.length + '×' + picture.length;
    const level = document.createElement('span');
    level.className = 'badge';
    level.textContent = difficulty;
    const status = document.createElement('strong');
    status.className = 'stage-state';
    status.textContent = state;
    button.append(label, level, detail, status);
    if (done) button.append('최고 ' + formatTime(records[index].best));
    if (records[index].unassisted) button.append(makeBadge());
    if (!activeGame.custom && index === puzzleIndex) button.setAttribute('aria-current', 'true');
    button.onclick = () => {
      document.getElementById('stages').close();
      openPuzzle(index);
    };
    const star = document.getElementById('favorite-template').content.firstElementChild.cloneNode(true);
    star.setAttribute('aria-label', label.textContent + ' 즐겨찾기');
    star.setAttribute('aria-pressed', String(records[index].favorite));
    star.onclick = () => {
      const record = records[index];
      record.favorite = !record.favorite;
      saveProgress();
      if (!warning.hidden) {
        record.favorite = !record.favorite;
        favoriteWarning.textContent = warning.textContent;
        favoriteWarning.hidden = false;
        return;
      }
      favoriteWarning.hidden = true;
      star.setAttribute('aria-pressed', String(record.favorite));
      if (favoritesOnly.checked) {
        const neighbor = card.nextElementSibling ?? card.previousElementSibling;
        card.remove();
        (neighbor?.querySelector('.favorite') ?? favoritesOnly).focus();
        updateStageCount();
      }
    };
    card.append(button, star);
    stageList.append(card);
  });
  updateStageCount();
  stageList.scrollTop = 0;
}

function updateStageCount() {
  const count = stageList.childElementCount;
  const empty = favoritesOnly.checked && !records.some(record => record.favorite)
    ? '즐겨찾기가 없어요. 전체 목록에서 별을 눌러 보세요.' : '조건에 맞는 퍼즐이 없어요. 필터를 바꿔 보세요.';
  document.getElementById('stage-count').textContent = count ? `퍼즐 ${count}개` : empty;
}

const packsDialog = document.getElementById('packs');

function renderPacks() {
  const sea = document.getElementById('sea-pack');
  const magic = document.getElementById('magic-pack');
  const mosaic = document.getElementById('mosaic');
  for (const group of [sea, magic, mosaic]) group.replaceChildren();
  let completed = 0;
  PUZZLES.forEach((puzzle, index) => {
    const piece = pieces.indexOf(puzzle);
    if (piece < 0 && puzzle.picture.length <= 15) return;
    const button = document.createElement('button');
    const done = records[index].best !== null;
    const started = boards[index].some(row => row.some(cell => cell !== EMPTY));
    const state = done ? '완료' : started ? '진행 중' : '시작 전';
    button.onclick = () => {
      packsDialog.close();
      openPuzzle(index);
      document.querySelector('.toolbar').scrollIntoView({ block: 'nearest' });
    };
    if (!activeGame.custom && puzzleIndex === index) button.setAttribute('aria-current', 'true');
    if (piece >= 0) {
      button.setAttribute('aria-label', `${piece + 1}번째 조각 · ${state}`);
      if (done) {
        completed++;
        button.append(pixelArt(puzzle));
      } else {
        button.textContent = piece + 1;
        if (started) button.append(' 진행 중');
      }
      mosaic.append(button);
    } else {
      const title = document.createElement('strong');
      title.textContent = done ? puzzle.name : '스테이지 ' + (index + 1);
      const size = puzzle.picture.length;
      const detail = document.createElement('span');
      detail.textContent = `${size}×${size} · ${puzzle.difficulty}` + (started || done ? ' · ' + state : '');
      button.append(title, detail);
      (puzzle.category === '바다 탐험' ? sea : magic).append(button);
    }
  });
  document.getElementById('piece-count').textContent = completed + ' / ' + pieces.length;
  document.getElementById('piece-guide').textContent = completed === pieces.length
    ? '새벽 비행 완성! 조각을 누르면 다시 볼 수 있어요.'
    : '원하는 5×5 조각부터 풀어 20×20 그림을 완성하세요.';
}

const more = document.getElementById('more');
document.addEventListener('click', event => {
  if (!more.contains(event.target)) more.open = false;
});
more.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    more.open = false;
    more.querySelector('summary').focus();
  }
});

document.querySelectorAll('[data-dialog]').forEach(button => {
  button.onclick = () => {
    if (more.open) {
      more.open = false;
      more.querySelector('summary').focus();
    }
    pauseGame();
    if (button.dataset.dialog === 'stages') renderStages();
    if (button.dataset.dialog === 'gallery') renderGallery();
    if (button.dataset.dialog === 'statistics') renderStatistics();
    if (button.dataset.dialog === 'calendar') renderCalendar(new Date());
    if (button.dataset.dialog === 'packs') renderPacks();
    document.getElementById(button.dataset.dialog).showModal();
    if (button.dataset.dialog === 'stages') {
      stageList.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
    }
  };
});

const lesson = document.getElementById('lesson');
const practice = document.getElementById('practice');
const instruction = document.getElementById('instruction');
const practiceTools = document.getElementById('practice-tools');
const previous = document.getElementById('previous');
const forward = document.getElementById('forward');
const play = document.getElementById('play');
const lessons = [
  { title: '이어 칠하기', hint: [5], goal: '#####', text: '숫자 5는 다섯 칸을 이어 칠하라는 뜻이에요. 한 칸씩 눌러 모두 칠해 보세요.' },
  { title: '빈칸 표시', hint: [3], start: '.###.', goal: 'x###x', text: '세 칸을 이미 칠했어요. X 표시 도구를 골라 양쪽 끝을 비워 두세요.' },
  { title: '묶음 나누기', hint: [2, 2], goal: '##x##', text: '두 칸씩 두 묶음을 칠하고 사이에 X를 넣으세요. 묶음 사이는 적어도 한 칸 띄워요.' },
  { title: '겹치는 칸', hint: [3], goal: '..#..', text: '세 칸을 왼쪽이나 오른쪽 끝에 붙여 보세요. 어느 경우에도 겹치는 가운데 한 칸만 칠하세요.' },
  { title: '가로와 세로', start: '...###...', goal: '.#x###.##', text: '가운데 열은 3이므로 위아래도 칠해요. 오른쪽 열은 2인데 첫 행은 이미 1을 채웠어요. 오른쪽 위에 X, 오른쪽 아래에 칠하기를 해 보세요.' },
  { title: '혼자 풀어 보기', goal: '..#...###.#####.###...#..', text: '가운데 행과 열의 5부터 시작해 보세요. 숫자에 맞게 그림을 완성하면 성공이에요. X는 선택이에요.' },
];
let demonstrating = false;
let stepIndex = 0;
let practiceBoard;
let practiceHints;
let practiceMark;
let playback = null;
let steps = [];

function stopPlayback() {
  clearInterval(playback);
  playback = null;
  play.textContent = '재생';
}

function chooseMark(mark) {
  practiceMark = mark;
  [...practiceTools.children].forEach((button, i) => button.setAttribute('aria-pressed', String(mark === i + 1)));
}
practiceTools.children[0].onclick = () => chooseMark(FILLED);
practiceTools.children[1].onclick = () => chooseMark(MARKED);

function updatePractice() {
  const cells = practice.querySelectorAll('.cell');
  const flat = practiceBoard.flat();
  const size = practiceBoard[0].length;
  const last = demonstrating && steps[stepIndex - 1];
  cells.forEach((cell, i) => {
    cell.classList.toggle('filled', flat[i] === FILLED);
    cell.classList.toggle('marked', flat[i] === MARKED);
    cell.classList.toggle('target', !!last && i === last.row * size + last.column);
    cell.setAttribute('aria-label', `${Math.floor(i / size) + 1}행 ${i % size + 1}열 ${CELL_LABELS[flat[i]]}`);
  });
  previous.disabled = stepIndex === 0;
  if (demonstrating) {
    document.getElementById('step-title').textContent = stepIndex + ' / ' + steps.length + '단계';
    instruction.textContent = last ? explainStep(last, size) : '재생을 누르거나 다음 버튼으로 한 칸씩 확인하세요.';
    play.disabled = forward.disabled = stepIndex === steps.length;
    if (play.disabled) {
      stopPlayback();
      instruction.textContent += ' 그림을 완성했어요!';
    }
    return;
  }
  const task = lessons[stepIndex];
  const final = stepIndex === lessons.length - 1;
  const success = final ? isSolved(practiceBoard, practiceHints)
    : flat.map(cell => '.#x'[cell]).join('') === task.goal;
  document.getElementById('step-title').textContent = `${stepIndex + 1} / ${lessons.length} · ${task.title}`;
  instruction.textContent = success ? (final ? '여섯 단계를 모두 마쳤어요!' : '맞았어요! 다음 단계로 넘어가세요.') : task.text;
  forward.disabled = !success;
  forward.textContent = final ? '마치기' : '다음';
}

function drawPractice() {
  const size = practiceBoard[0].length;
  practice.classList.toggle('giant', size > 15);
  practice.style.setProperty('--size', size);
  practice.replaceChildren();
  if (practiceHints.columns.length) practice.append(document.createElement('div'));
  for (const hint of practiceHints.columns) practice.append(createHintElement(hint, 'column'));
  practiceBoard.forEach((line, row) => {
    practice.append(createHintElement(practiceHints.rows[row], 'row'));
    line.forEach((_, column) => {
      const cell = createCellElement(row, column);
      cell.classList.toggle('last-column', column === size - 1);
      cell.classList.toggle('last-row', row === practiceBoard.length - 1);
      cell.disabled = demonstrating;
      if (!demonstrating) {
        cell.tabIndex = 0;
        cell.onclick = () => {
          line[column] = getNextCell(line[column], practiceMark);
          updatePractice();
        };
      }
      practice.append(cell);
    });
  });
  updatePractice();
}

function showLesson(index) {
  stepIndex = index;
  chooseMark(FILLED);
  const task = lessons[index];
  const size = task.hint ? 5 : Math.sqrt(task.goal.length);
  const rows = task.hint ? 1 : size;
  practiceBoard = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: size }, (_, c) => task.start?.[r * size + c] === '#' ? FILLED : EMPTY));
  const picture = practiceBoard.map((_, r) => task.goal.slice(r * size, (r + 1) * size));
  practiceHints = task.hint ? { rows: [task.hint], columns: [] } : getHints(pictureToBoard(picture));
  drawPractice();
}

function showDemo(index) {
  stepIndex = index;
  practiceBoard = createEmptyBoard(answer.length);
  for (const { row, column, value } of steps.slice(0, index)) practiceBoard[row][column] = value;
  if (index === 0) drawPractice();
  else updatePractice();
}

function openLesson(demo) {
  pauseGame();
  demonstrating = demo;
  document.getElementById('lesson-title').textContent = demo ? '풀이 시연' : '튜토리얼';
  practiceTools.hidden = demo;
  play.hidden = !demo;
  forward.textContent = '다음';
  if (demo) {
    practiceHints = answerHints;
    steps = demoSteps(practiceHints);
    if (!steps) {
      messageElement.textContent = '논리만으로 시연을 끝낼 수 없어요.';
      resumeClock();
      return;
    }
    showDemo(0);
  } else showLesson(0);
  lesson.showModal();
}

document.getElementById('demo').onclick = () => openLesson(true);
document.getElementById('tutorial').onclick = () => openLesson(false);
document.getElementById('restart').onclick = () => {
  stopPlayback();
  if (demonstrating) showDemo(0);
  else showLesson(0);
};
previous.onclick = () => {
  stopPlayback();
  if (demonstrating) showDemo(stepIndex - 1);
  else showLesson(stepIndex - 1);
};
forward.onclick = () => {
  stopPlayback();
  if (demonstrating) showDemo(stepIndex + 1);
  else if (stepIndex === lessons.length - 1) lesson.close();
  else showLesson(stepIndex + 1);
};
play.onclick = () => {
  if (playback !== null) return stopPlayback();
  play.textContent = '일시 정지';
  playback = setInterval(() => showDemo(stepIndex + 1), 1500);
};
lesson.addEventListener('close', stopPlayback);

function announce(text) {
  notice.textContent = text;
  notice.hidden = false;
}

function updateDaily() {
  today = localDay();
  todayButton.textContent = stats.days.includes(today) ? '오늘 완료' : '오늘의 퍼즐';
}

const calendar = document.getElementById('calendar');
const previousMonth = document.getElementById('prev-month');
const nextMonth = document.getElementById('next-month');
let calendarMonth;

function renderCalendar(date) {
  const year = date.getFullYear();
  const month = date.getMonth();
  calendarMonth = new Date(year, month, 1);
  const first = localDay(calendarMonth);
  const end = localDay(new Date(year, month + 1, 1));
  const now = localDay();
  const days = new Set(stats.days);
  const grid = document.getElementById('calendar-grid');
  document.getElementById('month-title').textContent = `${year}년 ${month + 1}월`;
  nextMonth.disabled = end > now;
  grid.replaceChildren();
  for (const weekday of '일월화수목금토') {
    const label = document.createElement('small');
    label.textContent = weekday;
    grid.append(label);
  }
  let completed = 0;
  for (let day = first; day < end; day++) {
    const cell = document.createElement('span');
    const number = day - first + 1;
    if (day === first) cell.style.gridColumnStart = calendarMonth.getDay() + 1;
    if (day === now) cell.setAttribute('aria-current', 'date');
    const done = days.has(day);
    if (done) completed++;
    const state = done ? '완료' : day > now ? '예정' : day < stats.trackingFrom ? '기록 없음' : '미완료';
    cell.dataset.state = state;
    cell.textContent = number;
    cell.title = number + '일 · ' + state;
    cell.setAttribute('role', 'img');
    cell.setAttribute('aria-label', cell.title);
    grid.append(cell);
  }
  document.getElementById('month-summary').textContent =
    `이달 완료 ${completed}일 · 현재 연속 ${currentStreak(stats, now)}일 · 최장 ${stats.longest}일`;
}

previousMonth.onclick = () => renderCalendar(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1));
nextMonth.onclick = () => renderCalendar(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1));
document.getElementById('play-today').onclick = () => {
  calendar.close();
  todayButton.click();
};

todayButton.onclick = () => {
  updateDaily();
  const index = dailyIndex(today, PUZZLES.length);
  openPuzzle(index);
  if (stats.days.includes(today)) announce('오늘의 퍼즐을 완성했어요. 내일 새 퍼즐이 열려요.');
  else if (isSolved(boards[index], answerHints)) announce('이미 완성한 판이에요. 다시 하기를 눌러 오늘의 기록에 도전하세요.');
  else announce('오늘의 퍼즐 · 스테이지 ' + (index + 1));
};

document.getElementById('random').onclick = () => {
  const index = randomUnfinished(records);
  if (index === -1) announce('모든 퍼즐을 완성했어요! 도감에서 그림을 확인하세요.');
  else openPuzzle(index);
};

function makeBadge() {
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = '무힌트';
  return badge;
}

function pixelArt(puzzle) {
  const art = document.createElement('div');
  art.className = 'pixel-art';
  art.setAttribute('aria-hidden', 'true');
  art.style.setProperty('--size', puzzle.picture.length);
  for (const key of puzzle.colors.join('')) {
    const pixel = document.createElement('span');
    if (key !== '.') pixel.style.backgroundColor = PALETTE[key];
    art.append(pixel);
  }
  return art;
}

function showArtwork(index) {
  const dialog = document.getElementById('artwork');
  const record = records[index];
  document.getElementById('art-title').textContent = PUZZLES[index].name;
  document.getElementById('art-preview').replaceChildren(pixelArt(PUZZLES[index]));
  const info = document.getElementById('art-record');
  info.textContent = '스테이지 ' + (index + 1) + ' · 최고 ' + formatTime(record.best);
  if (record.unassisted) info.append(' ', makeBadge());
  document.getElementById('visit').onclick = () => {
    dialog.close();
    document.getElementById('gallery').close();
    openPuzzle(index);
  };
  dialog.showModal();
}

function renderGallery(selected = '전체') {
  const categories = document.getElementById('categories');
  const collection = document.getElementById('collection');
  categories.replaceChildren();
  collection.replaceChildren();
  for (const category of ['전체', ...new Set(PUZZLES.map(p => p.category))]) {
    const indices = PUZZLES.flatMap((p, i) => category === '전체' || p.category === category ? [i] : []);
    const count = indices.filter(i => records[i].best !== null).length;
    const filter = document.createElement('button');
    filter.textContent = category + ' ' + count + '/' + indices.length;
    filter.setAttribute('aria-pressed', String(category === selected));
    filter.onclick = () => {
      renderGallery(category);
      categories.querySelector('[aria-pressed="true"]').focus();
    };
    categories.append(filter);
    if (category !== selected) continue;
    document.getElementById('collection-summary').textContent =
      `${category} 수집률 ${Math.round(count / indices.length * 100)}% · ${count} / ${indices.length}`;
    for (const index of indices) {
      const puzzle = PUZZLES[index];
      const card = document.createElement('button');
      if (records[index].best === null) {
        const cover = document.createElement('span');
        cover.className = 'cover';
        cover.textContent = '?';
        card.append(cover, '미발견 ' + (index + 1));
        card.disabled = true;
      } else {
        card.append(pixelArt(puzzle), puzzle.name);
        if (records[index].unassisted) card.append(makeBadge());
        card.onclick = () => showArtwork(index);
      }
      collection.append(card);
    }
  }
  collection.scrollTop = 0;
}

function renderStatistics() {
  const { completed, fastest, average, unassisted } = getStats(records);
  const summary = document.getElementById('summary');
  summary.replaceChildren();
  for (const [label, value] of [
    ['전체 완료율', Math.round(completed / records.length * 100) + '% · ' + completed + '/' + records.length],
    ['누적 플레이', formatTime(stats.time)], ['평균 완성', formatTime(average)],
    ['최단 완성', formatTime(fastest)], ['무힌트 완성', unassisted + '개'],
    ['연속 달성', currentStreak(stats, localDay()) + '일'],
  ]) {
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value;
    summary.append(term, detail);
  }
  const awards = achievements(records, PUZZLES, stats.longest);
  document.getElementById('award-count').textContent =
    '획득 업적 ' + awards.filter(a => a.earned).length + ' / ' + awards.length;
  const list = document.getElementById('awards');
  list.replaceChildren();
  for (const award of awards) {
    const item = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = award.name;
    const state = document.createElement('span');
    state.textContent = award.earned ? '획득' : '미획득';
    if (award.earned) state.className = 'badge';
    item.append(title, state, award.description);
    list.append(item);
  }
}

function applyTheme() {
  document.documentElement.classList.toggle('dark', darkMode.checked);
}
darkMode.addEventListener('change', applyTheme);
darkMode.addEventListener('change', saveProgress);
autoMark.addEventListener('change', saveProgress);
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('close', resumeClock));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseGame();
  else resumeClock();
});
window.addEventListener('pagehide', pauseGame);
window.addEventListener('pageshow', resumeClock);
setInterval(() => {
  if (startedAt !== null) showTime();
  if (today !== localDay()) {
    updateDaily();
    notice.hidden = true;
    if (document.getElementById('statistics').open) renderStatistics();
    if (calendar.open) renderCalendar(new Date());
  }
}, 250);
loadProgress();
updateDaily();
applyTheme();
openPuzzle(puzzleIndex);
