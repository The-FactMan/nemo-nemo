const test = require('node:test');
const assert = require('node:assert/strict');
const { PUZZLES } = require('./puzzles.js');
const { puzzle, inspect, encode, decode } = require('./puzzle-code.js');

test('60개 그림을 공유해도 이름과 색상, 정답만 전달된다', () => {
  for (const { name, picture, colors } of PUZZLES) {
    const code = encode({ name, colors, best: 123, board: [], hintCount: 2 });
    assert.deepEqual(decode(code), { name, picture, colors });
    assert.equal(code, encode({ name, colors }));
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
