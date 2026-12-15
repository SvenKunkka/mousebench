const test = require('node:test');
const assert = require('node:assert/strict');
const { filename, counter } = require('./export-names.js');

function device(id = 'D1', product = 'M 7', Target = 2000) {
  return {
    id,
    Target,
    Quality: 98.9,
    meta: { brand: 'Example', product, connection: '2.4 GHz', firmware: 'private' },
  };
}
test('single, focus override, fallback and original metadata', () => {
  const d = device(),
    before = JSON.stringify(d);
  assert.equal(
    filename([d], 'Round-Raw', 'ZIP'),
    'MouseBench-v3-Example-M-7-2.4-GHz-2000Hz-D1-Q98.90-Round-Raw.zip',
  );
  assert.match(filename([d], 'Chart', 'png', 'Alt 5'), /Example-Alt-5-2.4-GHz-2000Hz/);
  assert.match(filename([d], 'Chart', 'png', '   '), /Example-M-7/);
  assert.equal(JSON.stringify(d), before);
  assert.equal(
    filename([{ id: 'R2 / D4', meta: {}, Quality: null }], 'Timeline', 'PNG'),
    'MouseBench-v3-R2-D4-activity-Timeline.png',
  );
});
test('names include selected opponents, rate and lane even for identical hardware', () => {
  const a = device(),
    b = device('H1 / D1', 'M 7', 8000);
  const name = filename([a, b], 'Cards-Settings-C-Print', 'MP4');
  assert.equal(
    name,
    'MouseBench-v3-Example-M-7-2.4-GHz-2000Hz-D1-vs-Example-M-7-2.4-GHz-8000Hz-H1-D1-Cards-Settings-C-Print.mp4',
  );
  assert(!name.includes('private'));
  assert.notEqual(name, filename([b, a], 'Cards-Settings-C-Print', 'mp4'));
});
test('normalize Windows-unsafe labels, path traversal and directional controls', () => {
  for (const label of [
    'CON',
    'aux.txt',
    'NUL.',
    'COM¹',
    'LPT2',
    '../..\\evil:*?"<>|.\u0000',
    '  ／：？ # % ',
    '\u202eexe.',
  ]) {
    const name = filename([device('D3', label)], 'Cards-Solo-A-Orbit', 'gif');
    assert.match(name, /^MouseBench-v3-.*-D3-Q98\.90-Cards-Solo-A-Orbit\.gif$/);
    assert.doesNotMatch(name, /[\p{Cc}\p{Cf}<>:"/\\|?*%#]|\.\./u);
  }
});
test('long international names retain both products, valid Unicode and the export suffix', () => {
  const group = Array.from({ length: 8 }, (_, i) =>
    device('H16 / D' + i, (i ? '北' : '南') + '鼠标🖱'.repeat(40), 8000),
  );
  for (const n of [1, 2, 4, 8]) {
    const name = filename(group.slice(0, n), 'Compare-Trajectory-Estimated-mm', 'png');
    assert(Buffer.byteLength(name) <= 180);
    assert(name.includes('南') && !name.includes('�'));
    if (n > 1) assert(name.includes('北'));
    assert(name.endsWith('-Compare-Trajectory-Estimated-mm.png'));
    if (n === 8) assert.match(name, /-plus\d/);
  }
});
test('repeat downloads and case-only collisions keep the extension', () => {
  const next = counter();
  assert.equal(next('M.png'), 'M.png');
  assert.equal(next('m.png'), 'm-2.png');
  assert.equal(next('M.png'), 'M-3.png');
  assert.equal(next('M.zip'), 'M.zip');
});
