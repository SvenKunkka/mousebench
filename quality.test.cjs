// Run with node --test quality.test.cjs. Synthetic events only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, score, columns, grade, standard, protocol } = require('./quality.js');
function generate(
  hz,
  { n = 1, exclude = () => false, mode = 'Multi-Mouse Test', buffer = false, elapsed = 9 } = {},
) {
  const rows = [columns];
  let seq = 0;
  for (let i = 0; i < hz * (elapsed - 1); i++) {
    const t = i / hz;
    for (let j = 1; j <= n; j++) {
      if (exclude(t, j)) continue;
      rows.push(
        [
          ++seq,
          'D' + j,
          Math.round((1 + t) * 1e9),
          seq,
          buffer ? 2 : 1,
          2,
          0,
          i * 2,
          0,
          2,
          0,
          0,
          0,
          'motion',
          '',
          '',
          'measure',
          buffer ? 'buffer' : 'direct',
        ].join(','),
      );
    }
  }
  return parse(rows.join('\n'), {
    Protocol: protocol,
    ElapsedNS: elapsed * 1e9,
    Rows: seq,
    Status: 'Complete',
    Mode: mode,
    Device: 1,
  });
}
test('each perfect standard rate receives full quality and distinct performance', () => {
  let last = 0;
  for (const rate of standard) {
    const [d] = generate(rate);
    assert.equal(d.Status, 'Verified');
    assert.equal(d.Grade, 'S+');
    assert.equal(d.Quality, 100);
    assert.equal(d.Hz, rate);
    assert.equal(d.Performance, Math.round(1000 * (rate / 8000) ** 0.25));
    assert(d.Performance > last);
    last = d.Performance;
    score(d, rate * 2);
    assert.equal(d.Quality, 87.5);
    assert.equal(d.Original.Quality, 100);
    score(d, rate / 2);
    assert.equal(d.Quality, 100);
    assert.equal(d.terms.at(-1)[2], 1);
  }
});
test('grade edges and insufficient data', () => {
  assert.deepEqual([99, 97, 94, 90, 85, 80, 70, 69.99].map(grade), [
    'S+',
    'S',
    'A+',
    'A',
    'B',
    'C',
    'D',
    'Needs Review',
  ]);
  const [d] = generate(1000, { exclude: (t) => t > 0.001 });
  assert.equal(d.Status, 'Insufficient Data');
  assert.equal(d.Quality, null);
  assert.equal(d.Grade, '');
});
test('motion clocks retract long gap boundaries, retain shorter gaps and low bins', () => {
  const [short] = generate(1000, { exclude: (t) => t >= 2 && t < 2.15 });
  assert.equal(short.Coverage, 1);
  assert(short.Hz < 1000);
  assert(short.Quality < 100);
  assert.equal(short.Dips[0].ms, 150);
  const [long] = generate(1000, { elapsed: 11, exclude: (t) => t >= 2 && t < 3 });
  assert.equal(long.Hz, 1000);
  assert.equal(long.Quality, 100);
  assert(long.FullHz < 1000);
  assert.equal(long.Interruptions.length, 1);
  const [low] = generate(1000, { exclude: (t) => t >= 2 && t < 2.5 && Math.round(t * 1000) % 10 !== 0 });
  assert.equal(low.Coverage, 1);
  assert(low.P5 < 200);
  assert(low.Quality < 90);
});
test('multi, incidental and buffered input have independent outcomes', () => {
  const group = generate(1000, { n: 4 });
  for (const d of group) {
    assert.equal(d.Confidence, 'High');
    assert.equal(d.Intervals, 7999);
    assert.equal(d.Motion, 8000);
  }
  const [d, e] = generate(1000, { mode: 'Quick Test', n: 2, exclude: (t, j) => j === 2 && t >= 0.7 });
  assert.equal(d.Status, 'Reference');
  assert.equal(d.Confidence, 'Medium');
  assert.equal(d.Hz, 1000);
  assert.equal(e.Status, 'Provisional');
  assert.equal(e.Motion, 700);
  assert.equal(e.Grade, '');
  assert.equal(e.Quality, 100);
  const [queued] = generate(1000, { buffer: true });
  assert.equal(queued.Intervals, 0);
  assert.equal(queued.Grade, '');
  assert.equal(queued.Confidence, 'Low');
});
test('unknown protocols cannot be compared', () =>
  assert.throws(() => parse(columns, { Protocol: 'future' })));
