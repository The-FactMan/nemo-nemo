const test = require('node:test');
const assert = require('node:assert/strict');
const { PUZZLES } = require('./puzzles.js');
const { puzzle, inspect, encode, decode, shareLink, readShare } = require('./puzzle-code.js');
const qrMatrix = require('./qr.js');

test('공유 주소는 퍼즐만 전달하고 기존 코드와 같은 검사를 거친다', () => {
  const code = encode(PUZZLES[0]);
  const link = shareLink(code, 'https://example.org/game/?page=3#old');
  assert.equal(link, 'https://example.org/game/#puzzle=' + code);
  assert.deepEqual(readShare(link), decode(code));
  assert.deepEqual(readShare(code), decode(code));
  assert.equal(shareLink(code, 'file:///private/index.html').includes('private'), false);
  for (const invalid of ['https://', 'https://example.org/', link + '!', link.slice(0, -4)]) {
    assert.throws(() => readShare(invalid));
  }
});

test('QR 크기 경계와 오류 정정 블록에 따른 검은 칸 수가 기준값과 일치한다', () => {
  for (const [length, size, dark] of [[134, 41, 860], [271, 57, 1656], [520, 77, 3034], [858, 97, 4762]]) {
    const grid = qrMatrix('a'.repeat(length));
    assert.equal(grid.length, size);
    assert.ok(grid.every(row => row.length === size && row.every(cell => typeof cell === 'boolean')));
    assert.equal(grid.flat().filter(Boolean).length, dark);
  }
  assert.throws(() => qrMatrix('a'.repeat(859)), /링크를 복사/);
});

test('제작 가능한 크기는 이름과 색상, 정답만 공유하고 대형 판은 거부한다', () => {
  for (const { name, picture, colors } of PUZZLES) {
    if (colors.length > 15) {
      assert.throws(() => encode({ name, colors }), /그림 크기/);
      continue;
    }
    const code = encode({ name, colors, best: 123, board: [], hintCount: 2 });
    assert.deepEqual(decode(code), { name, picture, colors });
    assert.equal(code, encode({ name, colors }));
    const link = shareLink(code, 'https://example.org/game/');
    assert.deepEqual(readShare(link), { name, picture, colors });
    assert.ok(qrMatrix(link).length <= 97);
  }
});

test('빈 그림과 복수 정답, 추론이 막히는 그림을 구분한다', () => {
  assert.match(inspect(Array(5).fill('.....')), /빈 그림/);
  const colors = ['r....', '.r...', '.....', '.....', '.....'];
  assert.match(inspect(colors), /여러 개/);
  assert.throws(() => encode({ name: '대각선', colors }));
  assert.match(inspect(['...r.', 'r....', '...rr', '.rr.r', '.rr.r']), /하나지만/);
});

test('잘린 코드, 알 수 없는 버전과 잘못된 색상, 크기, 이름을 거부한다', () => {
  const code = encode(PUZZLES[0]);
  for (const value of ['', code.slice(0, -4), code.replace('NEMO1', 'NEMO2'), 'NEMO1.%%%%', 'a'.repeat(2000)]) {
    assert.throws(() => decode(value));
  }
  for (const rows of [[], null, ['r'], Array(5).fill('rrrr'), Array(5).fill('zzzzz')]) {
    assert.throws(() => puzzle('그림', rows));
  }
  for (const name of [' ', '가'.repeat(33), '가\n나']) assert.throws(() => puzzle(name, PUZZLES[0].colors));
});
