(() => {
  const byId = id => document.getElementById(id);
  const library = byId('library');
  const editor = byId('editor');
  const nameInput = byId('puzzle-name');
  const sizeInput = byId('edit-size');
  const drawing = byId('drawing');
  const drawingView = setupGridView(byId('drawing-view'));
  const validation = byId('validation');
  const tabs = byId('library-tabs').children;
  const storageKey = 'nemo-logic.library';
  let entries = [];
  let stored;
  let received = false;
  let original;
  let initial;
  let pixels;
  let color = 'r';
  let stroke = null;
  const undo = [];
  const redo = [];

  function confirmEdit(message) {
    const dialog = byId('edit-confirm');
    byId('confirm-text').textContent = message;
    dialog.returnValue = 'no';
    return new Promise(resolve => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true });
      dialog.showModal();
    });
  }

  function readLibrary() {
    const text = localStorage.getItem(storageKey);
    if (text === stored) return;
    if (activeGame.custom) throw new Error('다른 탭에서 보관함이 바뀌었어요. 새로고침해 주세요.');
    const data = text === null ? [] : JSON.parse(text);
    validateLibrary(data);
    entries = data;
    stored = text;
  }

  function writeLibrary(next) {
    if (localStorage.getItem(storageKey) !== stored) {
      throw new Error('다른 탭에서 보관함이 변경됐어요. 새로고침 후 확인하세요.');
    }
    const text = JSON.stringify(next);
    if (text !== stored) localStorage.setItem(storageKey, text);
    stored = text;
    entries = next;
  }

  function errorText(error) {
    if (error instanceof DOMException) return '저장소를 사용할 수 없어요. 브라우저 저장 권한과 여유 공간을 확인하세요.';
    if (error instanceof SyntaxError || error instanceof TypeError) return '보관함을 읽지 못했어요. 원본을 보존하고 저장을 중단했어요.';
    return error.message;
  }

  function playEntry(entry) {
    const item = puzzleCode.puzzle(entry.name, entry.colors);
    const problem = puzzleCode.inspect(item.colors);
    if (problem) {
      byId('library-message').textContent = problem;
      return;
    }
    const progress = entry.progress;
    const game = {
      custom: entry,
      puzzle: item,
      board: progress ? progress.board.map(row => row.slice()) : createEmptyBoard(item.colors.length),
      record: {
        id: item.picture.join('/'), elapsed: progress?.elapsed ?? null,
        best: progress?.best ?? null, hintCount: progress?.hintCount ?? 0,
      },
      history: { undo: [], redo: [] },
      save() {
        const previous = entry.progress;
        entry.progress = { ...game.record, board: game.board.map(row => row.slice()) };
        try {
          writeLibrary(entries);
          byId('custom-warning').hidden = true;
        } catch (error) {
          entry.progress = previous;
          byId('custom-warning').hidden = false;
          byId('custom-warning').textContent = '보관함 기록 저장 실패. ' + errorText(error);
        }
      },
    };
    library.close();
    openPuzzle(puzzleIndex, game);
  }

  async function removeEntry(entry, label) {
    if (!await confirmEdit('“' + label + '” 퍼즐과 플레이 기록을 삭제할까요?')) return;
    try {
      if (activeGame.custom === entry) openPuzzle(puzzleIndex);
      writeLibrary(entries.filter(item => item !== entry));
      renderLibrary('퍼즐을 삭제했어요.');
    } catch (error) {
      byId('library-message').textContent = errorText(error);
    }
  }

  function renderLibrary(message = '') {
    tabs[0].setAttribute('aria-pressed', String(!received));
    tabs[1].setAttribute('aria-pressed', String(received));
    const list = byId('library-list');
    list.replaceChildren();
    const items = entries.filter(entry => entry.received === received);
    byId('library-message').textContent = message || (items.length ? items.length + '개' : '아직 저장한 퍼즐이 없어요.');
    for (const entry of items) {
      const card = document.createElement('article');
      const title = document.createElement('strong');
      const done = entry.progress?.best != null;
      title.textContent = received && !done ? '받은 퍼즐 ' + (entries.indexOf(entry) + 1) : entry.name;
      const info = document.createElement('small');
      const size = entry.colors.length;
      const state = entry.draft ? '임시 저장' : done ? '최고 ' + formatTime(entry.progress.best)
        : entry.progress?.elapsed != null ? '진행 중' : '시작 전';
      info.textContent = size + '×' + size + ' · ' + state;
      const actions = document.createElement('div');
      actions.className = 'studio-actions';
      function add(label, handler) {
        const button = document.createElement('button');
        button.textContent = label;
        button.onclick = handler;
        actions.append(button);
      }
      if (!entry.draft) add('플레이', () => playEntry(entry));
      if (!received) add('수정', () => edit(entry));
      add('복제', async () => {
        if (received && !done && !await confirmEdit('복제하면 편집 화면에 정답이 보여요. 계속할까요?')) return;
        edit(entry, true);
      });
      if (!entry.draft) add('공유', () => transfer(entry));
      add('삭제', () => removeEntry(entry, title.textContent));
      card.append(title, info, actions);
      list.append(card);
    }
  }

  byId('library-button').onclick = () => {
    pauseGame();
    try {
      readLibrary();
      received = activeGame.custom?.received ?? false;
      renderLibrary();
      library.showModal();
    } catch (error) {
      announce(errorText(error));
      resumeClock();
    }
  };
  tabs[0].onclick = () => { received = false; renderLibrary(); };
  tabs[1].onclick = () => { received = true; renderLibrary(); };
  byId('create').onclick = () => edit();
  byId('import').onclick = () => transfer();

  function drawQR(canvas, link) {
    const grid = qrMatrix(link);
    // 네 면에 네 칸씩 여백을 두고 정수 배율로 그려 경계가 흐려지지 않게 한다.
    const scale = 8;
    canvas.width = canvas.height = (grid.length + 8) * scale;
    const context = canvas.getContext('2d');
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = 'black';
    grid.forEach((row, y) => row.forEach((dark, x) => {
      if (dark) context.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
    }));
  }

  function transfer(entry, incoming = '') {
    const dialog = byId('transfer');
    const field = byId('share-code');
    const message = byId('transfer-message');
    const action = byId('transfer-action');
    const options = byId('share-options');
    const canvas = byId('share-qr');
    options.hidden = !entry;
    canvas.hidden = true;
    field.hidden = false;
    field.readOnly = !!entry;
    field.setAttribute('aria-label', '공유 코드 또는 링크');
    field.value = incoming;
    byId('transfer-title').textContent = entry ? '퍼즐 공유' : '코드 입력';
    action.textContent = '검사 후 저장';
    message.textContent = '검사를 통과하면 받은 퍼즐에 저장해요.';
    try {
      if (entry) {
        const code = puzzleCode.encode(entry);
        const link = puzzleCode.shareLink(code, location.href);
        const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
        const buttons = [...options.children];
        buttons.forEach((button, index) => {
          button.onclick = () => {
            buttons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
            field.value = index === 2 ? code : link;
            field.hidden = index === 1;
            canvas.hidden = !field.hidden;
            action.textContent = index === 2 ? '코드 복사' : '링크 복사';
            message.textContent = '이름과 정답 그림이 포함돼요. 플레이 기록은 공유되지 않아요.';
            if (index !== 2 && local) message.textContent += ' 로컬 주소는 이 기기에서만 열려요.';
            if (index !== 2 && location.protocol === 'file:') message.textContent += ' 공개 사이트 주소로 열려요.';
            if (index === 1) {
              try {
                drawQR(canvas, link);
              } catch (error) {
                canvas.hidden = true;
                field.hidden = false;
                message.textContent = error.message;
              }
            }
          };
        });
        buttons[location.protocol === 'file:' ? 2 : 0].click();
      } else if (incoming) {
        const item = puzzleCode.decode(incoming);
        byId('transfer-title').textContent = '공유받은 퍼즐';
        message.textContent = `${item.name} · ${item.colors.length}×${item.colors.length} 퍼즐을 보관함에 저장할까요?`;
        field.readOnly = true;
        field.hidden = true;
      }
    } catch (error) {
      if (entry) {
        (editor.open ? validation : byId('library-message')).textContent = errorText(error);
        return;
      }
      message.textContent = errorText(error);
    }
    action.onclick = async () => {
      if (entry) {
        try {
          await navigator.clipboard.writeText(field.value);
          message.textContent = field.value.startsWith('NEMO1.') ? '코드를 복사했어요.' : '링크를 복사했어요.';
        } catch {
          field.hidden = false;
          field.select();
          message.textContent = '자동 복사가 막혔어요. 선택한 내용을 직접 복사하세요.';
        }
        return;
      }
      try {
        const { name, colors } = puzzleCode.readShare(field.value);
        const duplicate = entries.some(item => item.received && item.name === name && item.colors.join() === colors.join());
        if (!duplicate) writeLibrary([...entries, { name, colors, received: true, draft: false }]);
        received = true;
        renderLibrary(duplicate ? '이미 받은 퍼즐이에요. 기존 기록을 유지했어요.' : '받은 퍼즐에 저장했어요.');
        dialog.close();
      } catch (error) {
        message.textContent = errorText(error);
      }
    };
    dialog.showModal();
    if (!field.hidden) field.focus();
  }

  function rows() {
    return pixels.map(row => row.join(''));
  }

  function edit(entry, copy = false) {
    drawingView.reset();
    original = copy ? null : entry;
    nameInput.value = entry ? (copy ? '복사본 ' + entry.name : entry.name).slice(0, 32) : '';
    initial = { name: nameInput.value, colors: entry?.colors ?? Array(5).fill('.....') };
    byId('edit-title').textContent = original ? '퍼즐 수정' : '퍼즐 만들기';
    undo.length = redo.length = 0;
    chooseColor('r');
    draw(initial.colors);
    editor.showModal();
    editor.scrollTop = 0;
  }

  function draw(colors) {
    pixels = colors.map(row => [...row]);
    const size = colors.length;
    sizeInput.value = size;
    drawing.style.setProperty('--size', size);
    drawing.replaceChildren();
    pixels.forEach((line, r) => line.forEach((key, c) => {
      const cell = document.createElement('button');
      cell.className = 'paint-cell';
      cell.dataset.index = r * size + c;
      cell.setAttribute('aria-label', (r + 1) + '행 ' + (c + 1) + '열');
      cell.style.backgroundColor = PALETTE[key] || '';
      cell.onclick = event => {
        if (event.detail !== 0 || drawing.parentElement.classList.contains('moving')) return;
        begin(cell, color);
        endStroke();
      };
      drawing.append(cell);
    }));
    validate();
  }

  function validate() {
    const problem = puzzleCode.inspect(rows());
    validation.textContent = problem || '검사 통과 · 정답이 하나이고 추측 없이 풀 수 있어요.';
    byId('share').disabled = byId('save-play').disabled = !!problem;
    byId('edit-undo').disabled = !undo.length;
    byId('edit-redo').disabled = !redo.length;
    return problem;
  }

  function chooseColor(key) {
    color = key;
    for (const button of byId('palette').children) button.setAttribute('aria-pressed', String(button.dataset.key === key));
    byId('erase').setAttribute('aria-pressed', String(key === '.'));
  }

  const names = ['빨강', '분홍', '진홍', '주황', '노랑', '갈색', '황토', '하늘', '파랑', '남색',
    '연하늘', '초록', '짙은 초록', '연두', '크림', '보라', '회색', '먹색', '청록'];
  Object.entries(PALETTE).forEach(([key, value], i) => {
    const button = document.createElement('button');
    button.dataset.key = key;
    button.style.backgroundColor = value;
    button.setAttribute('aria-label', names[i]);
    button.title = names[i];
    button.onclick = () => chooseColor(key);
    byId('palette').append(button);
  });
  byId('erase').onclick = () => chooseColor('.');

  function paint(cell) {
    const size = pixels.length;
    const index = Number(cell.dataset.index);
    const row = Math.floor(index / size);
    const column = index % size;
    const steps = Math.max(1, Math.abs(row - stroke.row), Math.abs(column - stroke.column));
    for (let i = 1; i <= steps; i++) {
      const r = Math.round(stroke.row + (row - stroke.row) * i / steps);
      const c = Math.round(stroke.column + (column - stroke.column) * i / steps);
      pixels[r][c] = stroke.key;
      drawing.children[r * size + c].style.backgroundColor = PALETTE[stroke.key] || '';
    }
    stroke.row = row;
    stroke.column = column;
  }

  function begin(cell, key, pointerId) {
    const index = Number(cell.dataset.index);
    stroke = { before: rows(), key, pointerId, row: Math.floor(index / pixels.length), column: index % pixels.length };
    paint(cell);
  }

  function endStroke() {
    if (!stroke) return;
    if (stroke.before.join() !== rows().join()) {
      undo.push(stroke.before);
      redo.length = 0;
    }
    stroke = null;
    validate();
  }

  drawing.oncontextmenu = event => event.preventDefault();
  drawing.onpointerdown = event => {
    if (stroke || !event.target.matches('.paint-cell') || ![0, 2].includes(event.button)) return;
    drawing.setPointerCapture(event.pointerId);
    begin(event.target, event.button === 2 ? '.' : color, event.pointerId);
  };
  drawing.onpointermove = event => {
    if (!stroke || event.pointerId !== stroke.pointerId) return;
    const cell = document.elementFromPoint(event.clientX, event.clientY);
    if (cell?.matches('.paint-cell')) paint(cell);
  };
  drawing.onlostpointercapture = endStroke;
  window.addEventListener('blur', endStroke);
  byId('edit-undo').onclick = () => { redo.push(rows()); draw(undo.pop()); };
  byId('edit-redo').onclick = () => { undo.push(rows()); draw(redo.pop()); };
  byId('validate').onclick = validate;

  async function clearDrawing(size) {
    sizeInput.value = pixels.length;
    const empty = pixels.every(row => row.every(key => key === '.'));
    if (empty && size === pixels.length) return;
    if (!empty && !await confirmEdit('그림이 모두 지워집니다. 계속할까요?')) return;
    undo.push(rows());
    redo.length = 0;
    draw(Array(size).fill('.'.repeat(size)));
  }
  byId('clear').onclick = () => clearDrawing(pixels.length);
  sizeInput.onchange = () => clearDrawing(Number(sizeInput.value));
  function hasUnsavedEdit() {
    return nameInput.value !== initial.name || rows().join() !== initial.colors.join();
  }
  byId('leave-editor').onclick = async () => {
    if (!hasUnsavedEdit() || await confirmEdit('저장하지 않은 편집 내용을 버리고 닫을까요?')) editor.close();
  };
  editor.oncancel = event => {
    event.preventDefault();
    byId('leave-editor').click();
  };

  // 새로고침하거나 탭을 닫을 때도 그리던 그림을 잃지 않게 브라우저의 확인 창을 띄운다.
  window.addEventListener('beforeunload', event => {
    if (editor.open && hasUnsavedEdit()) event.preventDefault();
  });

  byId('preview').onclick = () => {
    const item = puzzleCode.puzzle('미리보기', rows());
    const hints = getHints(pictureToBoard(item.picture));
    const grid = byId('preview-grid');
    grid.style.setProperty('--size', pixels.length);
    grid.replaceChildren(document.createElement('div'), ...hints.columns.map(h => createHintElement(h, 'column')));
    hints.rows.forEach((hint, r) => {
      grid.append(createHintElement(hint, 'row'));
      pixels[r].forEach((_, c) => {
        const cell = createCellElement(r, c);
        cell.disabled = true;
        grid.append(cell);
      });
    });
    byId('preview-art').replaceChildren(pixelArt(item));
    byId('preview-dialog').showModal();
  };

  async function save(play) {
    try {
      const problem = validate();
      if (play && problem) return;
      const { name, colors, picture } = puzzleCode.puzzle(nameInput.value, rows());
      const entry = { name, colors, received: false, draft: !!problem };
      if (original) {
        const same = puzzleCode.puzzle(original.name, original.colors).picture.join() === picture.join();
        const question = same ? '기존 퍼즐을 덮어쓸까요? 플레이 기록은 유지돼요.'
          : '그림 모양이 바뀌었어요. 덮어쓰면 이 퍼즐의 진행 상황과 최고 기록이 초기화돼요. 계속할까요?';
        if (!await confirmEdit(question)) return;
        if (activeGame.custom === original) openPuzzle(puzzleIndex);
        if (same) entry.progress = original.progress;
      }
      writeLibrary(original ? entries.map(item => item === original ? entry : item) : [...entries, entry]);
      received = false;
      renderLibrary(problem ? '임시 저장했어요. 수정 후 다시 검사하세요.' : '퍼즐을 저장했어요.');
      editor.close();
      if (play) playEntry(entry);
    } catch (error) {
      validation.textContent = errorText(error);
    }
  }
  byId('save').onclick = () => save(false);
  byId('save-play').onclick = () => save(true);
  byId('share').onclick = () => transfer({ name: nameInput.value, colors: rows() });

  function openSharedPuzzle() {
    if (!location.hash.startsWith('#puzzle=')) return;
    if (document.querySelector('dialog[open]') || originalGame) {
      announce('열려 있는 창이나 가설을 마친 뒤 내 퍼즐에서 링크를 입력하세요.');
      return;
    }
    const code = location.hash.slice(8);
    byId('library-button').click();
    if (!library.open) return;
    transfer(null, code);
    history.replaceState(null, '', location.pathname + location.search);
  }
  window.addEventListener('hashchange', openSharedPuzzle);
  openSharedPuzzle();
})();
