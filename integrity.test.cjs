const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { parse, score, protocol, columns } = require('./quality.js');
function record(hz, callback, n = 1) {
  const rows = [columns];
  for (let i = 0; i < hz * 8; i++)
    for (let id = 1; id <= n; id++) {
      const emit = (dx = 4, dy = 0, buttons = 0, flags = 0, source = 'direct', offset = 0, raw = 0) => {
        const k = rows.length;
        rows.push(
          [
            k,
            'D' + id,
            1e9 + (i * 1e9) / hz + offset,
            k,
            source === 'buffer' ? 2 : 1,
            dx,
            dy,
            0,
            0,
            0,
            flags,
            buttons,
            raw,
            'motion',
            '',
            '',
            'measure',
            source,
          ].join(','),
        );
      };
      callback(i, emit, id);
    }
  return parse(rows.join('\n'), {
    Rows: rows.length - 1,
    Protocol: protocol,
    Mode: 'Multi-Mouse Test',
    Status: 'Complete',
    Device: 1,
    ElapsedNS: 9e9,
  });
}
test('zero gradients, no automatic downshift, score / performance / ranking', () => {
  for (const percent of [0, 1, 10, 25, 50, 75, 90, 100]) {
    const [d] = record(8000, (i, emit) => emit((i * 37) % 100 < percent ? 0 : 12));
    console.log(
      '8K',
      percent + '%',
      d.Target,
      d.Observed,
      d.Effective,
      d.Quality,
      d.Performance,
      d.Grade,
      d.Status,
    );
    assert.equal(d.integrity.fullZeroRate, percent / 100);
    if (percent === 100) {
      assert.equal(d.Quality, null);
      assert.equal(d.Performance, null);
      assert.equal(d.Grade, '');
      continue;
    }
    assert.equal(d.Target, 8000);
    assert.equal(d.Effective, 80 * (100 - percent));
    assert(d.Quality <= 100 - percent);
    if (percent === 50) assert.equal(d.Grade, 'Needs Review');
  }
});
test('padding a variable nonzero trace never increases either score', () => {
  let q = 101,
    p = 1001;
  for (const level of [0, 1, 5, 25, 50, 100]) {
    const [d] = record(2000, (i, emit) => {
      if (i % 50 >= (i % 400 < 100 ? 10 : 0)) emit();
      if ((i * 37) % 100 < level) emit(0, 0, 0, 0, 'direct', 500);
    });
    score(d, 2000);
    assert(d.Quality <= q && d.Performance <= p);
    q = d.Quality;
    p = d.Performance;
    console.log('padding', level, q, p);
  }
});
test('classification, motion priority, independent devices and unknown batch span', () => {
  const [d, b] = record(
    1000,
    (i, emit, id) => {
      if (id === 2) return emit();
      if (i < 9)
        return emit(
          ...[
            [4, 1, 1],
            [0, 0, 2],
            [0, 0, 1024],
            [0, 0, 2049],
            [0, 0, 0, 4],
            [0, 0, 0, 0, 'direct', 0, 8],
            [0, 0, 0, 0, 'buffer'],
            [0],
            [0, 0, 0, 1],
          ][i],
        );
      emit();
    },
    2,
  );
  assert.deepEqual(d.types, {
    motion: 7992,
    button: 1,
    wheel: 1,
    combined: 1,
    special: 3,
    unknown: 0,
    zero: 2,
  });
  assert.equal(d.integrity.longestSpanNS, null);
  assert.equal(b.Quality, 100);
  assert.equal(b.integrity.intervals.count, 7999);
  assert.equal(b.integrity.repeats.longest, 8000);
});
test('zero streak classes, step periodicity and timestamp exclusions', () => {
  const [d] = record(1000, (i, e) => {
    const l = [1, 2, 4, 8, 16][Math.floor(i / 100)];
    if (i % 100 < l) e(0);
    else e((i % 2) + 1);
  });
  assert.deepEqual(d.integrity.distribution, [1, 1, 1, 1, 1]);
  assert.equal(d.integrity.longestSpanNS, 15e6);
  assert.equal(d.integrity.repeats.lags[1].rate, 1);
  const [b] = record(125, (i, e) => e(1, 0, 0, 0, 'buffer'));
  assert.equal(b.integrity.intervals.count, 0);
  assert.equal(b.integrity.intervals.quantilesNS[0], null);
});
test('slow motion, pauses, dense zeros crossing a pause and eight independent 8K lanes', () => {
  const [slow] = record(1000, (i, e) => (i % 10 === 0 ? e(1) : e(0)));
  assert.equal(slow.Confidence, 'Low');
  assert.equal(slow.Grade, '');
  const [pause] = record(1000, (i, e) => {
    if (i < 2000 || i >= 3000) e();
  });
  assert.equal(pause.Quality, 100);
  assert.notEqual(pause.Status, 'Verified');
  const [dense] = record(1000, (i, e) => e(i < 2000 || i >= 3000 ? 4 : 0));
  assert(dense.Quality <= 87.5);
  assert.equal(dense.Grade, '');
  const group = record(8000, (i, e, id) => e(i % 10 === id ? 0 : 4), 8);
  for (const d of group) {
    assert.equal(d.Zero, 6400);
    assert.equal(d.Quality, 90);
  }
});
test('same motion at 2000 and 8000 Hz', () => {
  const traces = [2000, 8000].map((hz) => record(hz, (_, e) => e(8000 / hz))[0]);
  assert.equal(traces[0].integrity.countsPerSecond, traces[1].integrity.countsPerSecond);
  assert.deepEqual(
    traces.map((d) => [d.Quality, d.Performance]),
    [
      [100, 707],
      [100, 1000],
    ],
  );
});
test('tied direct timestamps invalidate both neighbors, even with distinct batch IDs', () => {
  const [d] = record(125, (i, e) => {
    e();
    if (i === 20) e(0);
  });
  assert.equal(d.integrity.intervals.count, 997);
  assert.equal(d.integrity.longestSpanNS, null);
  assert.equal(d.Intervals, 997);
});
test('warmup and incomplete legacy diagnostics cannot create a score', () => {
  const csv = [
    columns,
    '1,D1,0,1,1,0,0,0,0,0,0,0,0,zero,,,warmup,direct',
    '2,D1,1000000000,2,1,0,0,0,0,0,0,,,zero,,,measure,direct',
  ].join('\n');
  const [d] = parse(csv, {
    Rows: 2,
    ElapsedNS: 9e9,
    Device: 1,
    Protocol: 'MB-MOTION-v3',
    Status: 'Complete',
  });
  assert.equal(d.events.length, 1);
  assert.equal(d.types.unknown, 1);
  assert.equal(d.integrity.fullZeroRate, null);
  assert.equal(d.Quality, null);
});
