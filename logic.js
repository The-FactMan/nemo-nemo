const EMPTY = 0;
const FILLED = 1;
const NOTE = '?';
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

// 물음표는 메모이므로 정답과 대조하거나 다음 칸을 추론할 때는 미입력으로 본다.
function isUndecided(cell) {
  return cell === EMPTY || cell === NOTE;
}

function markCompletedLines(board, answerHints) {
  const hints = getHints(board);
  const rows = hints.rows.map((hint, i) => isSameHint(hint, answerHints.rows[i]));
  const columns = hints.columns.map((hint, i) => isSameHint(hint, answerHints.columns[i]));
  board.forEach((line, r) => line.forEach((cell, c) => {
    if (isUndecided(cell) && (rows[r] || columns[c])) line[c] = MARKED;
  }));
}

function isMistake(cell, answer) {
  return !isUndecided(cell) && (cell === FILLED) !== (answer === FILLED);
}

// 묶음 사이에 빈칸 하나를 남기며 힌트에 맞는 배치만 만든다.
function lineCandidates(size, hint) {
  const lines = [];
  const line = Array(size).fill(EMPTY);
  function place(group, start) {
    if (group === hint.length || hint[0] === 0) {
      lines.push(line.slice());
      return;
    }
    const remaining = hint.slice(group).reduce((sum, length) => sum + length + 1, -1);
    for (let i = start; i <= size - remaining; i++) {
      const end = i + hint[group];
      line.fill(FILLED, i, end);
      place(group + 1, end + 1);
      line.fill(EMPTY, i, end);
    }
  }
  place(0, 0);
  return lines;
}

function matchingLines(cells, hint, candidates = lineCandidates(cells.length, hint)) {
  return candidates.filter(line =>
    cells.every((cell, i) => isUndecided(cell) || (cell === FILLED) === (line[i] === FILLED)));
}

function completedGroups(cells, hint) {
  if (isSameHint(getLineHint(cells), hint)) return hint.map(() => true);
  const done = hint.map(() => false);
  if (hint.length === 1 || !cells.includes(FILLED)) return done;

  // 같은 길이의 묶음도 구별하려면 가능한 모든 배치에서 순서와 시작점이 같아야 한다.
  const starts = [];
  matchingLines(cells, hint).forEach((line, index) => {
    let cursor = 0;
    hint.forEach((length, group) => {
      const start = line.indexOf(FILLED, cursor);
      if (index === 0) {
        starts[group] = start;
        done[group] = cells.slice(start, start + length).every(cell => cell === FILLED);
      } else if (starts[group] !== start) {
        done[group] = false;
      }
      cursor = start + length + 1;
    });
  });
  return done;
}

// 힌트에 맞는 답의 개수를 센다. 하나뿐인지만 알면 되므로 2개를 찾으면 멈춘다.
function countSolutions(hints, deadline = Infinity) {
  const size = hints.rows.length;
  const candidates = hints.rows.map(hint => lineCandidates(size, hint));
  const columnCandidates = hints.columns.map(hint => lineCandidates(size, hint));
  // 후보가 적은 행부터 골라 큰 판에서도 불가능한 조합을 일찍 거른다.
  const order = candidates.map((_, i) => i).sort((a, b) => candidates[a].length - candidates[b].length);

  function search(row, columnsLeft) {
    if (row === size) return 1;
    let count = 0;
    for (const line of candidates[order[row]]) {
      if (performance.now() >= deadline) return null;
      const next = columnsLeft.map((lines, column) =>
        lines.filter((candidate) => candidate[order[row]] === line[column]));
      if (next.some(lines => !lines.length)) continue;
      const found = search(row + 1, next);
      if (found === null) return null;
      count += found;
      if (count >= 2) break;
    }
    return count;
  }
  return search(0, columnCandidates);
}

// 모든 후보가 일치하는 칸만 확정한다. 더 진행할 수 없으면 추측하지 않는다.
function solveByLogic(hints) {
  const size = hints.rows.length;
  const board = Array.from({ length: size }, () => Array(size).fill(null));
  const lines = [...hints.rows, ...hints.columns].map(hint => lineCandidates(size, hint));
  let rounds = 0;
  let unknown = size * size;
  while (unknown) {
    const before = unknown;
    rounds++;
    for (let i = 0; i < lines.length; i++) {
      const row = i < size;
      const cells = row ? board[i] : board.map(line => line[i - size]);
      const candidates = lines[i].filter(line => cells.every((cell, j) => cell === null || cell === line[j]));
      if (!candidates.length) return null;
      lines[i] = candidates;
      for (let j = 0; j < size; j++) {
        const value = candidates[0][j];
        if (cells[j] !== null || !candidates.every(line => line[j] === value)) continue;
        if (row) board[i][j] = value;
        else board[j][i - size] = value;
        unknown--;
      }
    }
    if (unknown === before) return null;
  }
  return isSolved(board, hints) ? { board, rounds } : null;
}

// 실제 판에서는 미입력과 X가 다르다. 후보의 빈칸은 X에만 대응한다.
function analyzeBoard(board, hints) {
  return analyzeLines(board, hints);
}

function analyzeLines(board, hints, remaining) {
  const size = board.length;
  const conflicts = [];
  let step = null;
  [...hints.rows, ...hints.columns].forEach((hint, index) => {
    const horizontal = index < size;
    const cells = horizontal ? board[index] : board.map(row => row[index - size]);
    const candidates = matchingLines(cells, hint, remaining?.[index]);
    if (remaining) remaining[index] = candidates;
    if (!candidates.length) conflicts.push(index);
    if (step || conflicts.length) return;
    const offset = cells.findIndex((cell, i) => isUndecided(cell)
      && candidates.every(line => line[i] === candidates[0][i]));
    if (offset < 0) return;
    step = {
      row: horizontal ? index : offset,
      column: horizontal ? offset : index - size,
      value: candidates[0][offset] === FILLED ? FILLED : MARKED,
      horizontal, hint, count: candidates.length,
    };
  });
  return { step: conflicts.length ? null : step, conflicts };
}

function demoSteps(hints) {
  const board = createEmptyBoard(hints.rows.length);
  // 시연은 빈 판에서 한 방향으로만 진행하므로 탈락한 배치를 다시 만들 필요가 없다.
  const remaining = [];
  const steps = [];
  while (!isSolved(board, hints)) {
    const { step } = analyzeLines(board, hints, remaining);
    if (!step) return null;
    steps.push(step);
    board[step.row][step.column] = step.value;
  }
  return steps;
}

function formatTime(milliseconds) {
  if (milliseconds === null) return '–:–';
  const seconds = Math.floor(milliseconds / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
}

function bestTime(previous, elapsed) {
  return previous === null ? elapsed : Math.min(previous, elapsed);
}

// 현지 달력의 날짜를 일수로 바꿔 서머타임에도 다음 날 차이가 1이 되게 한다.
function localDay(date = new Date()) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

function dailyIndex(day, count) {
  // 17과 전체 개수가 서로소일 때 모든 퍼즐을 한 번씩 거치면서 난이도가 섞인다.
  return ((day * 17) % count + count) % count;
}

function dailyHistory(stats) {
  // 이전 저장에는 마지막 연속 구간만 남아 있어 최고 연속 기록의 날짜는 추정하지 않는다.
  return stats.days ?? Array.from({ length: stats.streak }, (_, i) => stats.last - stats.streak + 1 + i);
}

function completeDay(stats, day) {
  stats.days ??= dailyHistory(stats);
  if (stats.days.includes(day)) return;
  stats.days.push(day);
  stats.streak = stats.last === day - 1 ? stats.streak + 1 : 1;
  stats.last = day;
  stats.longest = Math.max(stats.longest, stats.streak);
}

function currentStreak(stats, day) {
  return stats.last === day || stats.last === day - 1 ? stats.streak : 0;
}

function randomUnfinished(records) {
  const choices = records.flatMap((record, index) => record.best === null ? [index] : []);
  return choices.length ? choices[Math.floor(Math.random() * choices.length)] : -1;
}

function getStats(records) {
  const times = records.filter(record => record.best !== null).map(record => record.best);
  return {
    completed: times.length,
    unassisted: records.filter(record => record.unassisted).length,
    fastest: times.length ? Math.min(...times) : null,
    average: times.length ? times.reduce((sum, time) => sum + time, 0) / times.length : null,
  };
}

function achievements(records, puzzles, longest) {
  const { completed, unassisted } = getStats(records);
  const result = [];
  function add(name, description, earned) {
    result.push({ name, description, earned });
  }
  const titles = ['첫걸음', '감 잡았어', '초보 탈출', '절반의 여정', '네모 마스터'];
  [1, 5, 10, 30, 60].forEach((goal, i) => add(titles[i], '퍼즐 ' + goal + '개 완성', completed >= goal));
  for (const [level, title] of [['입문', '입문 졸업'], ['보통', '실력자'], ['어려움', '전문가']]) {
    add(title, level + ' 전체 완성', puzzles.every((p, i) => p.difficulty !== level || records[i].best !== null));
  }
  add('나 혼자 해결', '무힌트 1개 완성', unassisted >= 1);
  add('논리의 달인', '무힌트 10개 완성', unassisted >= 10);
  add('꾸준한 도전', '오늘의 퍼즐 3일 연속', longest >= 3);
  add('일주일의 기적', '오늘의 퍼즐 7일 연속', longest >= 7);
  return result;
}

function validSave(data) {
  if (data?.version !== 1 || typeof data.dark !== 'boolean' || typeof data.auto !== 'boolean'
    || !Array.isArray(data.games)) return false;
  const ids = new Set();
  const validTime = time => time === null || (Number.isSafeInteger(time) && time >= 0);
  if ('stats' in data) {
    const stats = data.stats;
    if (!stats || ![stats.time, stats.streak, stats.longest].every(n => Number.isSafeInteger(n) && n >= 0)
      || stats.longest < stats.streak || (stats.last !== null && !Number.isSafeInteger(stats.last))
      || (stats.last === null) !== (stats.streak === 0)) return false;
    // 외부 백업의 잘못된 연속 일수로 복원 시 과도한 배열을 만들지 않는다.
    if (stats.streak > 100000) return false;
    if ('days' in stats || 'trackingFrom' in stats) {
      if (!Number.isSafeInteger(stats.trackingFrom) || !Array.isArray(stats.days)
        || !stats.days.every(Number.isSafeInteger) || new Set(stats.days).size !== stats.days.length
        || (stats.days.at(-1) ?? null) !== stats.last || stats.days.length < stats.streak) return false;
    }
  }
  for (const game of data.games) {
    if (typeof game?.id !== 'string' || ids.has(game.id)) return false;
    ids.add(game.id);
    const { board, elapsed, best } = game;
    if ('favorite' in game && typeof game.favorite !== 'boolean') return false;
    if ('unassisted' in game && (typeof game.unassisted !== 'boolean' || (game.unassisted && best === null))) return false;
    if ('hintCount' in game && (!Number.isSafeInteger(game.hintCount) || game.hintCount < 0)) return false;
    const picture = game.id.split('/');
    const size = picture.length;
    if (!validTime(elapsed) || !validTime(best)
      || !picture.every(row => row.length === size && /^[#.]+$/.test(row))
      || !Array.isArray(board) || board.length !== size
      || !board.every(row => Array.isArray(row) && row.length === size
        && row.every(cell => [EMPTY, FILLED, MARKED, NOTE].includes(cell)))) return false;
    if (elapsed === null && board.some(row => row.some(cell => cell !== EMPTY))) return false;
    if (isSolved(board, getHints(pictureToBoard(picture)))
      && (best === null || elapsed === null || best > elapsed)) return false;
  }
  return ids.has(data.current);
}

// 브라우저에는 module이 없다. Node로 테스트할 때만 내보낸다.
if (typeof module !== 'undefined') {
  module.exports = {
    EMPTY, FILLED, MARKED, NOTE,
    markCompletedLines, isMistake,
    formatTime, bestTime, validSave,
    completedGroups, lineCandidates, solveByLogic, countSolutions,
    analyzeBoard, demoSteps,
    localDay, dailyIndex, completeDay, currentStreak, dailyHistory, getStats, achievements, randomUnfinished,
    getLineHint, getHints, isSameHint, isSolved, pictureToBoard, createEmptyBoard,
  };
}
