// 공유 주소의 길이에 맞는 QR 바이트 모드 규격을 고른다. 오류 정정 수준은 L이다.
function qrMatrix(text) {
  const bytes = new TextEncoder().encode(text);
  const formats = [
    { version: 6, data: 136, parity: 18, blocks: 2, centers: [6, 34] },
    { version: 10, data: 274, parity: 18, blocks: 4, centers: [6, 28, 50] },
    { version: 15, data: 523, parity: 22, blocks: 6, centers: [6, 26, 48, 70] },
    { version: 20, data: 861, parity: 28, blocks: 8, centers: [6, 34, 62, 90] },
  ];
  const format = formats.find(f => bytes.length <= f.data - (f.version < 10 ? 2 : 3));
  if (!format) throw new Error('주소가 길어 QR 코드를 만들 수 없어요. 링크를 복사해 주세요.');
  const { version, data, parity, blocks, centers } = format;
  const bits = [];
  function append(value, length) {
    for (let i = length - 1; i >= 0; i--) bits.push(value >>> i & 1);
  }
  append(4, 4);
  append(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) append(byte, 8);
  append(0, 4);
  const words = [];
  for (let i = 0; i < bits.length; i += 8) {
    words.push(bits.slice(i, i + 8).reduce((a, b) => a * 2 + b, 0));
  }
  for (let i = 0; words.length < data; i++) words.push(i % 2 ? 0x11 : 0xec);

  // 리드 솔로몬 오류 정정 부호는 블록마다 계산한 뒤 같은 위치의 바이트끼리 섞는다.
  function multiply(a, b) {
    let value = 0;
    while (b) {
      if (b & 1) value ^= a;
      a = (a << 1) ^ (a & 128 ? 0x11d : 0);
      b >>>= 1;
    }
    return value;
  }
  const generator = [1];
  let root = 1;
  for (let i = 0; i < parity; i++) {
    generator.push(0);
    for (let j = i + 1; j > 0; j--) generator[j] ^= multiply(generator[j - 1], root);
    root = multiply(root, 2);
  }
  const parts = [];
  const checks = [];
  for (let i = 0; i < blocks; i++) {
    const length = Math.floor(data / blocks) + Number(i >= blocks - data % blocks);
    const part = words.splice(0, length);
    const remainder = Array(parity).fill(0);
    for (const byte of part) {
      const factor = byte ^ remainder.shift();
      remainder.push(0);
      for (let j = 0; j < parity; j++) remainder[j] ^= multiply(generator[j + 1], factor);
    }
    parts.push(part);
    checks.push(remainder);
  }
  bits.length = 0;
  for (const group of [parts, checks]) {
    for (let i = 0; i < group.at(-1).length; i++) {
      for (const part of group) if (i < part.length) append(part[i], 8);
    }
  }

  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => Array(size).fill(null));
  function marker(x, y, radius) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        if (grid[y + dy]?.[x + dx] === null) {
          grid[y + dy][x + dx] = radius === 4 ? distance !== 4 && distance !== 2 : distance !== 1;
        }
      }
    }
  }
  marker(3, 3, 4);
  marker(size - 4, 3, 4);
  marker(3, size - 4, 4);
  for (const x of centers) for (const y of centers) if (grid[y][x] === null) marker(x, y, 2);
  for (let i = 8; i < size - 8; i++) {
    grid[i][6] ??= i % 2 === 0;
    grid[6][i] ??= i % 2 === 0;
  }
  if (version >= 7) {
    let remainder = version << 12;
    for (let i = 17; i >= 12; i--) if (remainder & (1 << i)) remainder ^= 0x1f25 << (i - 12);
    for (let i = 0; i < 18; i++) {
      const x = size - 11 + i % 3;
      const y = Math.floor(i / 3);
      grid[y][x] = grid[x][y] = Boolean(((version << 12) | remainder) & (1 << i));
    }
  }
  // 정정 수준 L, 마스크 0에 해당하는 형식 정보를 가로와 세로에 두 번 기록한다.
  for (let i = 0; i < 15; i++) {
    const dark = Boolean(0x77c4 & (1 << i));
    grid[i < 6 ? i : i < 8 ? i + 1 : size - 15 + i][8] = dark;
    grid[8][i < 8 ? size - 1 - i : i === 8 ? 7 : 14 - i] = dark;
  }
  grid[size - 8][8] = true;
  let index = 0;
  let upward = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let row = 0; row < size; row++) {
      const y = upward ? size - 1 - row : row;
      for (const x of [right, right - 1]) {
        if (grid[y][x] === null) grid[y][x] = Boolean(bits[index++]) !== ((x + y) % 2 === 0);
      }
    }
    upward = !upward;
  }
  return grid;
}

if (typeof module !== 'undefined') module.exports = qrMatrix;
