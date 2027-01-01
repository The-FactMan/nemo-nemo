// 공유 데이터는 이름과 색상만 담고, 정답과 검사 결과는 받는 쪽에서 다시 계산한다.
const puzzleCode = (() => {
  const palette = typeof module === 'undefined' ? PALETTE : require('./puzzles.js').PALETTE;
  const { getHints, pictureToBoard, solveByLogic, countSolutions } = typeof module === 'undefined'
    ? window : require('./logic.js');

  function puzzle(name, colors) {
    if (typeof name !== 'string' || !name.trim() || name.length > 32 || /[\x00-\x1f]/.test(name)) {
      throw new Error('퍼즐 이름을 1~32자로 입력해 주세요.');
    }
    if (!Array.isArray(colors) || ![5, 10, 15].includes(colors.length)
      || !colors.every(row => typeof row === 'string' && row.length === colors.length
        && [...row].every(key => key === '.' || Object.hasOwn(palette, key)))) {
      throw new Error('그림 크기나 색상 정보가 올바르지 않아요.');
    }
    return { name: name.trim(), colors, picture: colors.map(row => row.replace(/[^.]/g, '#')) };
  }

  function inspect(colors) {
    const { picture } = puzzle('검사', colors);
    if (!picture.some(row => row.includes('#'))) return '빈 그림이에요. 한 칸 이상 칠해 주세요.';
    const hints = getHints(pictureToBoard(picture));
    // 모든 칸이 후보들의 공통값으로 확정되면 다른 해가 있을 수 없다.
    if (solveByLogic(hints)) return '';
    const count = countSolutions(hints, performance.now() + 400);
    if (count === null) return '검사 시간 초과로 정답 수를 확인하지 못했어요. 그림을 단순하게 바꿔 보세요.';
    if (count > 1) return '정답이 여러 개예요. 칸을 추가하거나 지워서 다시 검사하세요.';
    return '정답은 하나지만 행과 열의 공통 칸만으로 풀리지 않아요. 그림을 수정해 주세요.';
  }

  function encode(item) {
    const { name, colors } = puzzle(item.name, item.colors);
    const problem = inspect(colors);
    if (problem) throw new Error(problem);
    const bytes = new TextEncoder().encode(JSON.stringify([name, colors]));
    return 'NEMO1.' + btoa(String.fromCharCode(...bytes));
  }

  function decode(input) {
    const code = input.trim();
    if (code.length > 1024 || !/^NEMO1\.[A-Za-z0-9+/]+={0,2}$/.test(code)) {
      throw new Error('NEMO1.으로 시작하는 공유 코드 전체를 입력해 주세요.');
    }
    let data;
    try {
      const bytes = Uint8Array.from(atob(code.slice(6)), char => char.charCodeAt(0));
      data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      throw new Error('코드를 읽지 못했어요. 원본을 다시 복사해 주세요.');
    }
    if (!Array.isArray(data) || data.length !== 2) throw new Error('공유 코드 형식이 잘못됐어요.');
    const item = puzzle(data[0], data[1]);
    if (encode(item) !== code) throw new Error('공유 코드가 변경됐어요. 원본을 확인해 주세요.');
    return item;
  }

  function shareLink(code, address) {
    const page = new URL(address);
    // 파일 경로에는 사용자 폴더명이 들어갈 수 있으므로 공개 주소로만 공유한다.
    const base = page.protocol === 'file:' ? 'https://the-factman.github.io/nemo-nemo/' : page.origin + page.pathname;
    return base + '#puzzle=' + code;
  }

  function readShare(input) {
    const value = input.trim();
    if (!/^https?:\/\//i.test(value)) return decode(value);
    if (!URL.canParse(value)) throw new Error('공유 링크 전체를 확인해 주세요.');
    const hash = new URL(value).hash;
    if (!hash.startsWith('#puzzle=')) throw new Error('퍼즐 정보가 없는 링크예요.');
    // 주소를 방문하지 않고 링크에 담긴 코드만 기존 검사로 확인한다.
    return decode(hash.slice(8));
  }

  return { puzzle, inspect, encode, decode, shareLink, readShare };
})();

if (typeof module !== 'undefined') module.exports = puzzleCode;
