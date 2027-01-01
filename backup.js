const backupKeys = ['nemo-logic.progress', 'nemo-logic.library'];

function snapshotStorage(store) {
  return backupKeys.map(key => store.getItem(key));
}

function validateLibrary(entries, verifyPictures = false) {
  const code = typeof module === 'undefined' ? puzzleCode : require('./puzzle-code.js');
  const logic = typeof module === 'undefined' ? window : require('./logic.js');
  if (!Array.isArray(entries)) throw new Error('보관함 형식이 잘못됐어요.');
  for (const entry of entries) {
    const item = code.puzzle(entry?.name, entry?.colors);
    if (typeof entry.received !== 'boolean' || typeof entry.draft !== 'boolean'
      || (entry.draft && (entry.received || 'progress' in entry))) {
      throw new Error('보관함의 퍼즐 상태를 확인할 수 없어요.');
    }
    if (verifyPictures && !entry.draft && (!item.picture.some(row => row.includes('#'))
      || !logic.solveByLogic(logic.getHints(logic.pictureToBoard(item.picture))))) {
      throw new Error('보관함에 풀이 검사를 통과하지 못한 그림이 있어요.');
    }
    if ('progress' in entry) {
      const id = item.picture.join('/');
      if (entry.progress?.id !== id || !logic.validSave({
        version: 1, current: id, games: [entry.progress], dark: false, auto: false,
      })) throw new Error('보관함의 플레이 기록을 확인할 수 없어요.');
    }
  }
}

function parseBackup(text) {
  const puzzles = typeof module === 'undefined' ? PUZZLES : require('./puzzles.js').PUZZLES;
  const check = typeof module === 'undefined' ? validSave : require('./logic.js').validSave;
  const data = JSON.parse(text);
  if (data?.format !== 'nemo-logic' || data.version !== 1) throw new Error('지원하지 않는 백업 형식이나 버전이에요.');
  const games = data.progress?.games;
  const ids = new Set(puzzles.map(p => p.picture.join('/')));
  // 퍼즐을 추가하기 전의 백업에는 새 퍼즐이 없다. 불러오면 그 퍼즐은 시작 전이 된다.
  if (!Array.isArray(games) || !data.progress.stats
    || games.some(game => !ids.has(game?.id) || !('hintCount' in game) || !('unassisted' in game))
    || !check(data.progress)) throw new Error('기본 퍼즐의 기록이 손상됐거나 이 게임에 없는 퍼즐이 들어 있어요.');
  validateLibrary(data.library, true);
  return data;
}

function restoreBackup(store, before, data) {
  const next = [JSON.stringify(data.progress), JSON.stringify(data.library)];
  if (snapshotStorage(store).some((value, i) => value !== before[i])) {
    throw new Error('확인 중 기록이 변경됐어요. 파일을 다시 선택하세요.');
  }
  // 용량이 줄어드는 쪽부터 기록해 두 번째 쓰기와 원상 복구에 필요한 공간을 확보한다.
  const delta = i => next[i].length - (before[i]?.length ?? 0);
  const first = delta(0) <= delta(1) ? 0 : 1;
  let written = false;
  try {
    store.setItem(backupKeys[first], next[first]);
    written = true;
    store.setItem(backupKeys[1 - first], next[1 - first]);
  } catch {
    if (written) {
      try {
        if (before[first] === null) store.removeItem(backupKeys[first]);
        else store.setItem(backupKeys[first], before[first]);
      } catch {
        throw new Error('원상 복구에도 실패했어요. 저장 권한과 여유 공간을 확인하고 백업을 다시 불러오세요.');
      }
    }
    throw new Error('복원에 실패했어요. 기존 기록은 유지됐어요. 저장 권한과 여유 공간을 확인하세요.');
  }
}

if (typeof module !== 'undefined') {
  module.exports = { parseBackup, restoreBackup, snapshotStorage };
} else {
  const file = document.getElementById('backup-file');
  const status = document.getElementById('backup-status');
  const confirmation = document.getElementById('restore-dialog');
  const settings = document.getElementById('settings');
  let pending = null;
  let reading = null;

  function cancelRead() {
    if (reading) status.textContent = '';
    reading = null;
  }
  document.querySelector('[data-dialog="settings"]').addEventListener('click', cancelRead);
  settings.addEventListener('close', () => {
    // 이전 창의 닫기 이벤트가 새 창에서 시작한 읽기까지 취소하지 않게 한다.
    if (!settings.open) cancelRead();
  });

  function report(error) {
    status.textContent = error instanceof SyntaxError ? '파일이나 저장 데이터가 올바른 JSON이 아니에요.'
      : error instanceof DOMException ? '파일 읽기와 브라우저 저장 권한을 확인해 주세요.' : error.message;
  }

  function summary(progress, library) {
    const completed = progress.games.filter(game => game.best !== null).length;
    const missing = PUZZLES.length - progress.games.length;
    return `완료 ${completed}개 · 보관함 ${library.length}개 · 누적 ${formatTime(progress.stats.time)}`
      + (missing ? ` · 기록이 없는 퍼즐 ${missing}개는 시작 전으로 표시` : '');
  }

  document.getElementById('export-backup').onclick = () => {
    try {
      if (saveBlocked || !warning.hidden || !document.getElementById('custom-warning').hidden) {
        throw new Error('저장 오류가 있어 최신 기록을 백업할 수 없어요. 저장 안내를 확인하세요.');
      }
      const [progress, library] = snapshotStorage(localStorage);
      if (progress !== savedText) throw new Error('저장된 기록이 바뀌었어요. 새로고침 후 다시 시도하세요.');
      const text = JSON.stringify({
        format: 'nemo-logic', version: 1, progress: JSON.parse(progress), library: JSON.parse(library ?? '[]'),
      });
      parseBackup(text);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      link.download = 'nemo-backup-' + Date.now() + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      status.textContent = '백업 다운로드를 요청했어요. 다운로드 목록에서 파일을 확인하세요.';
    } catch (error) {
      report(error);
    }
  };

  document.getElementById('import-backup').onclick = () => file.click();
  file.onchange = async () => {
    const selected = file.files[0];
    if (!selected) return;
    reading = selected;
    file.value = '';
    status.textContent = '기록과 그림을 검사하고 있어요.';
    try {
      if (selected.size > 20 * 1024 * 1024) throw new Error('20MB 이하의 백업 파일을 선택하세요.');
      const text = await selected.text();
      // 창을 닫거나 다른 파일을 선택한 뒤 도착한 결과는 복원 대상으로 쓰지 않는다.
      if (reading !== selected || !settings.open) return;
      const data = parseBackup(text);
      const before = snapshotStorage(localStorage);
      let current;
      try {
        const old = parseBackup(JSON.stringify({ format: 'nemo-logic', version: 1,
          progress: JSON.parse(before[0]), library: JSON.parse(before[1] ?? '[]') }));
        current = summary(old.progress, old.library);
      } catch {
        current = '현재 기록을 읽을 수 없어요. 복원하면 원본도 교체돼요.';
      }
      document.getElementById('current-summary').textContent = current;
      document.getElementById('backup-summary').textContent = summary(data.progress, data.library);
      pending = { before, data };
      confirmation.returnValue = '';
      confirmation.showModal();
    } catch (error) {
      if (reading === selected && settings.open) report(error);
    } finally {
      if (reading === selected) reading = null;
    }
  };
  confirmation.onclose = () => {
    const selection = pending;
    pending = null;
    if (confirmation.returnValue !== 'restore') {
      status.textContent = '복원을 취소했어요. 현재 기록을 유지해요.';
      return;
    }
    try {
      restoreBackup(localStorage, selection.before, selection.data);
      // 새로고침 직전 pagehide가 복원한 데이터를 이전 판으로 덮어쓰지 않게 한다.
      restoringBackup = true;
      location.reload();
    } catch (error) {
      report(error);
    }
  };
}
