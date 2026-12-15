// MB-MOTION-v4. The same pure analysis runs on new captures and legacy raw data.
const motionV4 = (() => {
  const protocol = 'MB-MOTION-v4',
    standard = [125, 250, 500, 1000, 2000, 4000, 8000];
  const sorted = (v) => v.slice().sort((a, b) => a - b);
  const mean = (v) => v.reduce((s, n) => s + n, 0) / Math.max(1, v.length);
  function quant(v, p) {
    if (!v.length) return 0;
    const x = (v.length - 1) * p,
      i = Math.floor(x);
    return v[i] + (v[Math.min(i + 1, v.length - 1)] - v[i]) * (x - i);
  }
  function scale(d, MS) {
    const step = MS * 1e6,
      n = Math.floor(d.duration / step),
      Rates = Array(n).fill(0),
      Omit = Array(n).fill(false);
    for (const p of d.points) {
      const i = Math.floor(p[0] / step);
      if (i < n) Rates[i] += 1000 / MS;
    }
    for (const g of d.Interruptions)
      for (let i = Math.floor(g.StartNS / step); i < n && i * step < g.EndNS; i++) Omit[i] = true;
    const kept = sorted(Rates.filter((_, i) => !Omit[i])),
      Median = quant(kept, 0.5),
      Kept = kept.length;
    let low = 0,
      LongestLowMS = 0;
    Rates.forEach((v, i) => {
      low = !Omit[i] && (!v || v < 0.8 * Median) ? low + MS : 0;
      LongestLowMS = Math.max(LongestLowMS, low);
    });
    return {
      MS,
      Rates,
      Omit,
      Kept,
      Median,
      Mean: mean(kept),
      P5: quant(kept, 0.05),
      MAD: quant(sorted(kept.map((x) => Math.abs(x - Median))), 0.5),
      LongestLowMS,
      kept,
    };
  }
  const grade = (q) =>
    ['S+', 'S', 'A+', 'A', 'B', 'C', 'D', 'Needs Review'][
      [99, 97, 94, 90, 85, 80, 70, 0].findIndex((x) => q >= x)
    ];
  function baseline(d, target = 0) {
    const m = d.main,
      unit = 1000 / m.MS,
      med = m.Median,
      base = Math.max(med, 1);
    const hz = d.Hz;
    d.Target = target || d.Estimate;
    d.Confirmed = !!target;
    d.Achievement = hz / d.Target;
    // Soft, one-report dead band for deviation. Sustained bias is charged
    // against target only. Shape metrics compare with the observed plateau.
    const loss = (diff, quantum = unit) => Math.min(1, Math.max(0, diff - quantum) / base);
    const shape = (a) => 1 - mean(a.kept.map((v) => loss(Math.abs(v - med), 1000 / a.MS)));
    const long = d.Scales[3];
    d.Stability = shape(m);
    d.Consistency = long.Kept ? shape(long) : shape(d.Scales[2]);
    const dips = [];
    let open = null;
    m.Rates.forEach((v, i) => {
      if (m.Omit[i] || v + unit >= 0.9 * med) {
        if (open && !m.Omit[i]) open.recovered = true;
        open = null;
        return;
      }
      if (!open) {
        open = { start: i * m.MS, depth: 0, ms: 0, recovered: false };
        dips.push(open);
      }
      open.depth = Math.max(open.depth, 1 - v / base);
      open.ms += m.MS;
    });
    d.Dips = dips;
    d.P1 = quant(m.kept, 0.01);
    d.Tail = mean(m.kept.slice(0, Math.ceil(0.05 * m.Kept)));
    const recovery = mean(dips.map((x) => Math.min(1, (x.ms - m.MS + (x.recovered ? 0 : m.MS)) / 500)));
    d.terms = [
      ['Target attainment', 25, Math.min(1, d.Achievement)],
      ['Continuous stability', 25, d.Stability],
      ['P5 retention', 20, 1 - loss(med - m.P5)],
      ['Worst 5% retention', 15, 1 - loss(med - d.Tail)],
      ['Sustained consistency', 10, d.Consistency],
      ['Recovery', 5, 1 - recovery],
    ];
    const q = d.terms.reduce((sum, [, w, f]) => sum + w * f, 0);
    d.unrounded = q;
    d.Quality = d.Status === 'Insufficient Data' ? null : +q.toFixed(2);
    d.Performance =
      d.Quality == null ? null : Math.round((1000 * Math.min(1, Math.pow(hz / 8000, 0.25)) * q) / 100);
    d.Grade = d.Confidence === 'Low' ? '' : grade(d.Quality);
    return d;
  }
  function analyze(d, s, total, excluded) {
    const pts = d.points;
    // A single direct read can still share a coarse host timestamp.
    let motionIndex = 0;
    d.Intervals = 0;
    for (const [i, e] of d.events.entries()) {
      if (e.kind !== 'motion') continue;
      const point = pts[motionIndex++];
      if (independent(d.events[i - 1], e) && d.events[i - 1].kind === 'motion')
        point[5] = e.t - d.events[i - 1].t;
      if (point[5]) d.Intervals++;
    }
    d.Motion = pts.length;
    d.FullHz = d.duration ? (d.Motion * 1e9) / d.duration : 0;
    d.Other = total - d.Motion;
    d.Excluded = excluded;
    d.BatchRatio = d.Grouped / Math.max(1, d.Motion);
    d.Interruptions = [];
    d.Gaps = 0;
    d.spans = [];
    let last = 0,
      span;
    const gap = (t) => {
      if (t - last >= 3e8) d.Interruptions.push({ StartNS: last, EndNS: t });
    };
    const bins = Array.from({ length: Math.ceil(d.duration / 2e8) }, () => ({ dist: 0, n: 0, bits: 0 }));
    for (const p of pts) {
      const t = p[0];
      gap(t);
      if (!span || t - last >= 5e7) {
        if (span && t - last < 3e8) d.Gaps++;
        span = { start: t, end: t, count: 0 };
        d.spans.push(span);
      }
      span.end = t;
      span.count++;
      last = t;
      const b = bins[Math.floor(t / 2e8)];
      b.dist += Math.hypot(p[3], p[4]);
      b.n++;
      b.bits |= 1 << Math.floor(t / 5e7) % 4;
    }
    gap(d.duration);
    d.Scales = [10, 50, 200, 1000].map((ms) => scale(d, ms));
    const coarse = d.Scales[2],
      kept = bins.filter((b, i) => i < coarse.Rates.length && !coarse.Omit[i]);
    d.Active = kept.filter((b) => b.n >= 8 && b.dist >= 16 && [7, 11, 13, 14, 15].includes(b.bits)).length;
    const distances = sorted(kept.map((b) => b.dist));
    d.Intensity = Array.from({ length: 3 }, () => ({ Reports: 0, Distance: 0, Windows: 0 }));
    for (const b of kept) {
      const g = d.Intensity[+(b.dist > quant(distances, 1 / 3)) + +(b.dist > quant(distances, 2 / 3))];
      g.Windows++;
      g.Distance += b.dist;
      g.Reports += b.n;
    }
    const m = (d.main = coarse.Median < 400 ? coarse : d.Scales[1]);
    d.MainMS = m.MS;
    d.Hz = m.Mean;
    d.P5 = m.P5;
    d.Coverage = m.Kept / Math.max(1, m.Rates.length);
    d.Estimate = standard.reduce((a, b) =>
      Math.abs(Math.log(b / Math.max(m.Median, 1))) < Math.abs(Math.log(a / Math.max(m.Median, 1))) ? b : a,
    );
    d.Confidence = 'High';
    d.Reasons = [];
    function warn(msg, low = false) {
      d.Reasons.push(msg);
      if (low) d.Confidence = 'Low';
      else if (d.Confidence === 'High') d.Confidence = 'Medium';
    }
    if (s.ReadErrors) warn('Input read errors. Repeat under lighter load.', true);
    if (!['Complete', '\u5b8c\u6210'].includes(s.Status)) {
      const timeout = s.Status?.startsWith('Time limit');
      warn(
        timeout
          ? 'Time limit reached.'
          : s.Status === 'Window lost focus.'
            ? 'Window lost focus.'
            : 'Interrupted capture. Repeat.',
        !timeout || d.Active < 40,
      );
    }
    if (s.Notices?.length)
      warn(
        'Device list changed during capture. Check connections.',
        s.Notices.includes('D' + d.Device + ' disconnected.'),
      );
    if (excluded) warn('Unidentified or absolute events cannot be separated reliably.', true);
    if (s.Mode !== 'Multi-Mouse Test' && d.Other)
      warn('Concurrent movement in single-mouse mode. Repeat alone.');
    if (d.BatchRatio > 0.1 || d.Buffered > d.Motion * 0.25)
      warn('Queue load limits timing precision.', d.BatchRatio > 0.5 || d.Buffered > d.Motion * 0.75);

    if (d.Interruptions.length)
      warn('Long gaps detected. Keep moving to fill eight seconds.', d.Interruptions.length > 1);
    if (d.Gaps) warn('Short gaps retained in the score.', d.Gaps >= 4);
    if (d.Active < 40 || d.Coverage < 0.75 || d.Scales[3].Kept < 6)
      warn('Limited active time or coverage. Repeat for a grade.', true);

    if (d.Active < kept.length * 0.9) warn('Limited sustained movement.', d.Active < kept.length * 0.75);

    d.Status =
      !d.Device || d.Motion < 16 || m.MS * m.Kept < 200 || !m.Median
        ? 'Insufficient Data'
        : d.Active < 20
          ? 'Provisional'
          : d.Confidence === 'High'
            ? 'Verified'
            : 'Reference';
    d.Protocol = protocol;
    d.Replay = s.Protocol !== protocol;
    d.Origin = s.Protocol;
    d.Legacy = d.Replay && d.Device === s.Device && Number.isFinite(s.Preview) ? s.Preview : null;
    d.meta = {};
    baseline(d);
    d.V13 = { Target: d.Target, Quality: d.Quality, Performance: d.Performance };
    characterize(d, warn);
    if (!d.Reasons.length) d.Reasons.push('Sufficient motion. No timing warnings.');
    if (d.Confidence !== 'High' && d.Status === 'Verified') d.Status = 'Reference';
    score(d);
    d.Original = { Target: d.Target, Quality: d.Quality, Performance: d.Performance };
    return d;
  }
  // Event order is per device. The timestamp stays shared inside a batch.
  function classify(id, dx, dy, a) {
    if (!id) return 'unknown';
    if (+a[10] & 1) return 'special';
    if (dx || dy) return 'motion';
    if (![10, 11, 12].every((i) => /^\d+$/.test(a[i]) && +a[i] <= 0xffffffff)) return 'unknown';
    const flags = +a[11] & 65535,
      wheel = flags & 0xc00,
      button = flags & 0x3ff;
    if (+a[10] & ~8 || flags & ~0xfff) return 'special';
    if (button || wheel) return button && wheel ? 'combined' : wheel ? 'wheel' : 'button';
    return +a[11] || +a[12] ? 'special' : 'zero';
  }
  function independent(a, b) {
    return a && b && a.direct && b.direct && a.batch !== b.batch && b.t > a.t;
  }
  function characterize(d, warn) {
    const E = d.events,
      step = d.MainMS * 1e6,
      m = d.main;
    const W = Array.from({ length: Math.ceil(d.duration / 2e8) }, (_, i) => ({
      start: i * 200,
      ms: Math.min(200, d.duration / 1e6 - i * 200),
      motion: 0,
      zero: 0,
      counts: 0,
      quarters: 0,
      retained: 0,
      level: 'Insufficient',
    }));
    const bins = m.Rates.slice(),
      intervals = [],
      matches = [0, 0, 0, 0],
      pairs = [0, 0, 0, 0],
      lags = [1, 2, 4, 8];
    let retainedZero = 0,
      retainedMotion = 0,
      chain = 0,
      longest = 0,
      span = 0,
      open = null,
      repeat = null;
    const stream = (e) => e.kind === 'motion' || e.kind === 'zero';
    const equal = (a, b) => a.dx === b.dx && a.dy === b.dy;
    let opportunities = 0;
    for (let i = 0; i < E.length; i++) {
      const e = E[i],
        p = E[i - 1],
        w = W[Math.floor(e.t / 2e8)],
        k = Math.floor(e.t / step);
      const keep = k < bins.length && !m.Omit[k];
      if (e.kind === 'zero') {
        if (keep) {
          retainedZero++;
          bins[k] += 1000 / m.MS;
        }
        w.zero++;
        if (!open) {
          open = { first: i, last: i, count: 0, ns: e.direct ? 0 : null };
          d.runs.push(open);
        }
        open.last = i;
        open.count++;
        if (open.count > 1) open.ns = open.ns != null && independent(p, e) ? e.t - E[open.first].t : null;
      } else open = null;
      if (e.kind === 'motion') {
        if (keep) retainedMotion++;
        w.motion++;
        w.counts += Math.hypot(e.dx, e.dy);
        w.quarters |= 1 << Math.floor(e.t / 5e7) % 4;
        span = p && e.t - p.t < 5e7 ? span + 1 : 1;
        for (let j = 0; j < lags.length; j++)
          if (span > lags[j]) {
            pairs[j]++;
            if (equal(e, E[i - lags[j]])) matches[j]++;
          }
        chain = span > 1 && equal(e, p) ? chain + 1 : 1;
        if (chain === 2) {
          repeat = { first: i - 1, last: i, count: 2 };
          d.repeats.push(repeat);
        }
        if (chain > 2) {
          repeat.last = i;
          repeat.count++;
        }
        longest = Math.max(longest, chain);
      } else chain = span = 0;
      if (p && stream(p) && stream(e)) {
        opportunities++;
        if (independent(p, e)) intervals.push(e.t - p.t);
      }
    }
    for (let i = 0; i < m.Omit.length; i++) if (!m.Omit[i]) W[Math.floor((i * m.MS) / 200)].retained += m.MS;
    const seconds = (m.Kept * m.MS) / 1000;
    d.Observed = seconds ? (retainedMotion + retainedZero) / seconds : null;
    d.Effective = seconds ? retainedMotion / seconds : null;
    const median = quant(sorted(bins.filter((_, i) => !m.Omit[i])), 0.5);
    const estimated = standard.reduce((a, b) =>
      Math.abs(Math.log(b / Math.max(1, median))) < Math.abs(Math.log(a / Math.max(1, median))) ? b : a,
    );
    d.Estimate = Math.max(d.Estimate, estimated);
    const full = d.Motion + d.Zero,
      sustained = retainedMotion + retainedZero;
    const distribution = [0, 0, 0, 0, 0];
    let maxRun = null;
    for (const run of d.runs) {
      const n = run.count;
      distribution[n === 1 ? 0 : n < 4 ? 1 : n < 8 ? 2 : n < 16 ? 3 : 4]++;
      if (!maxRun || maxRun.count < n) maxRun = run;
    }
    const ratio = (a, b) => (b ? a / b : null);
    intervals.sort((a, b) => a - b);
    const I = (d.integrity = {
      protocol,
      types: d.types,
      full,
      fullZeroRate: d.missingZero ? null : ratio(d.Zero, full),
      sustained,
      sustainedZero: retainedZero,
      sustainedZeroRate: d.missingZero ? null : ratio(retainedZero, sustained),
      coverage: ratio(seconds * 1e9, d.duration),
      reportCoverage: ratio(sustained, full),
      isolated: distribution[0],
      streaks: d.runs.length - distribution[0],
      distribution,
      longest: maxRun?.count || 0,
      longestSpanNS: maxRun?.ns ?? null,
      repeats: {
        longest,
        lags: lags.map((lag, j) => ({
          lag,
          pairs: pairs[j],
          matches: matches[j],
          rate: ratio(matches[j], pairs[j]),
        })),
      },
      intervals: {
        opportunities,
        count: intervals.length,
        coverage: ratio(intervals.length, opportunities),
        quantilesNS: [0.5, 0.95, 0.99, 0.999, 1].map((x) => (intervals.length ? quant(intervals, x) : null)),
      },
    });
    d.timed = intervals;
    if (intervals.length < Math.max(2, opportunities * 0.05))
      warn(
        'Too few independently timed intervals. Shared timestamps and batches cannot resolve individual spacing.',
        true,
      );
    const levels = ['Still', 'Low', 'Medium', 'High', 'Insufficient'];
    I.layers = levels.map((level) => ({ level, ms: 0, motion: 0, zero: 0, counts: 0, retained: 0 }));
    let supported = 0;
    for (const w of W) {
      w.density = (w.counts * 1000) / w.ms;
      if (w.ms === 200) {
        if (!w.motion) w.level = 'Still';
        else if ([7, 11, 13, 14, 15].includes(w.quarters) && w.motion >= 8) {
          w.level =
            w.density < Math.max(100, median * 0.25) ? 'Low' : w.density < median * 2 ? 'Medium' : 'High';
          if (w.level !== 'Low') supported += w.retained;
        }
      }
      const layer = I.layers[levels.indexOf(w.level)];
      for (const key of ['ms', 'counts', 'motion', 'zero', 'retained']) layer[key] += w[key];
    }
    d.windows = W;
    I.support = ratio(supported, d.duration / 1e6);
    I.countsPerSecond = ratio(
      W.reduce((a, b) => a + b.counts, 0),
      d.duration / 1e9,
    );
    I.uncertainZeros = d.Zero - retainedZero;
    if (I.uncertainZeros)
      warn(
        'Zero reports outside retained windows. A pause or a long zero sequence is possible. Full-run cap applied.',
        true,
      );
    if (I.support < 0.6)
      warn('Low count density or sparse motion. Use larger circles for a reliable grade.', true);
    if (d.missingZero)
      warn('Legacy input lacks complete button fields. Zero rate and Integrity score unavailable.', true);
    if (d.types.unknown || d.types.special)
      warn('Special or unknown reports are excluded from motion metrics.', true);
    if (!d.Motion) warn('No relative movement. A score needs sustained motion.', true);
  }
  // Use observed attainment but lock the other five components to the
  // nonzero trace. Padding cannot repair a dip or increase any weighted term
  // after multiplication: share * min(1,O/T) = min(share,E/T).
  function score(d, target = 0) {
    baseline(d, target);
    const I = d.integrity,
      effectiveCap = d.unrounded,
      share = 1 - (I.sustainedZeroRate || 0);
    d.Achievement = (d.Observed || 0) / d.Target;
    d.terms[0][2] = Math.min(1, d.Achievement);
    const base = d.terms.reduce((s, [, w, f]) => s + w * f, 0);
    const cap = 100 * (1 - (I.fullZeroRate || 0));
    const q = Math.min(effectiveCap, base * share, cap);
    d.unrounded = d.Quality == null ? null : q;
    I.formula = {
      version: 'Integrity 1.4',
      base,
      share,
      effectiveCap,
      fullCap: cap,
      quality: d.Quality == null ? null : q,
    };
    if (d.Quality != null) {
      d.Quality = +q.toFixed(2);
      d.Performance = Math.round(10 * Math.min(1, (d.Hz / 8000) ** 0.25) * q);
    }
    if (d.missingZero) {
      d.Quality = d.Performance = d.Observed = null;
      d.Status = 'Insufficient Data';
      I.formula.quality = null;
    }
    d.Grade = d.Confidence === 'Low' || d.Quality == null ? '' : grade(d.Quality);
    const hist = I.intervals;
    hist.edges = [0.5, 1.5, 2.5, 3.5, 4.5, 8.5];
    hist.bins = Array(hist.edges.length + 1).fill(0);
    hist.long = 0;
    for (const ns of d.timed) {
      const x = (ns * d.Target) / 1e9;
      let j = 0;
      while (x >= hist.edges[j]) j++;
      hist.bins[j]++;
      if (x >= 1.5) hist.long++;
    }
    return d;
  }

  const columns =
    'seq,device,observed_ns,batch,batch_size,dx,dy,x,y,distance_counts,mouse_flags,buttons,raw_buttons,input,quality,interval_ns,phase,source';
  function parse(csv, s) {
    if (
      !['MB-MOTION-v1', 'MB-MOTION-v2', 'MB-MOTION-v3', protocol].includes(s.Protocol) ||
      !Number.isSafeInteger(s.ElapsedNS) ||
      s.ElapsedNS < 0 ||
      s.ElapsedNS > 20e9
    )
      throw Error('Unsupported protocol or duration');
    const devices = new Map(),
      duration = Math.max(0, s.ElapsedNS - 1e9);
    function device(id) {
      if (!devices.has(id)) {
        if (devices.size >= 64) throw Error('Too many inputs');
        devices.set(id, {
          Device: id,
          duration,
          ElapsedNS: s.ElapsedNS,
          Rows: s.Rows,
          ReadErrors: s.ReadErrors || 0,
          events: [],
          zeros: [],
          runs: [],
          repeats: [],
          types: { motion: 0, zero: 0, button: 0, wheel: 0, combined: 0, special: 0, unknown: 0 },
          points: [],
          Zero: 0,
          Grouped: 0,
          Buffered: 0,
          Intervals: 0,
          primary: id === s.Device,
          ident:
            String(s.Identifiers?.[id] || '')
              .match(/(?:VID|PID)_[A-F0-9]{4}/g)
              ?.join(' ') || '',
        });
      }
      return devices.get(id);
    }
    if (s.Device && (!Number.isInteger(s.Device) || s.Device < 1 || s.Device > 999999))
      throw Error('Invalid primary');
    if (s.Device) device(s.Device);
    let seq = 0,
      time = 0,
      total = 0,
      excluded = 0;
    const rows = csv.split(/\r?\n/);
    const keys = rows[0].split(','),
      expected = columns.split(',');
    // Older recordings may omit optional diagnostics. Never infer a zero
    // from a row that lacks button or wheel fields.
    const order = expected.map((k) => keys.indexOf(k));
    if (
      keys.some((k) => !expected.includes(k)) ||
      new Set(keys).size !== keys.length ||
      [0, 1, 2, 5, 6, 7, 8, 10].some((i) => order[i] < 0)
    )
      throw Error('Unsupported CSV layout');
    const layout = rows[0] === columns;
    for (let i = 1; i < rows.length; i++) {
      if (!rows[i]) continue;
      const fields = rows[i].split(',');
      if (fields.length !== keys.length) throw Error('Incomplete row');
      const a = layout ? fields : order.map((k) => fields[k] ?? ''),
        t = +a[2],
        dx = +a[5],
        dy = +a[6];
      if (
        [2, 5, 6, 7, 8, 10].some((k) => a[k] === '') ||
        +a[0] !== ++seq ||
        !/^D\d{1,6}$/.test(a[1]) ||
        !Number.isSafeInteger(t) ||
        t < time ||
        t >= s.ElapsedNS ||
        ![dx, dy, +a[7], +a[8], +a[10], +a[3], +a[4]].every(Number.isSafeInteger)
      )
        throw Error('Invalid event');
      time = t;
      const id = +a[1].slice(1),
        d = device(id);
      if (t < 1e9) continue;
      const kind = classify(id, dx, dy, a);
      if (id && kind === 'unknown') d.missingZero = true;
      const direct = a[17] === 'direct' && +a[4] === 1 && a[3] !== '';
      const index = d.events.length;
      const ev = { t: t - 1e9, seq, kind, dx, dy, batch: +a[3], direct };
      const prior = d.events.at(-1);
      if (prior?.t === ev.t || prior?.batch === ev.batch) {
        prior.direct = ev.direct = false;
      }
      d.events.push(ev);
      d.types[kind]++;
      if (kind === 'zero') d.zeros.push(index);

      if (!id || +a[10] & 1) {
        excluded++;
        continue;
      }
      if (!dx && !dy) {
        if (kind === 'zero') d.Zero++;
        continue;
      }
      const queued = a[17] === 'buffer',
        group = +a[4] > 1;
      if (group) d.Grouped++;
      if (queued) d.Buffered++;
      const p = d.points.at(-1);
      d.points.push([t - 1e9, +a[7], +a[8], dx, dy, 0, p && t - 1e9 - p[0] >= 5e7 ? 1 : 0]);
      total++;
    }
    if (seq !== s.Rows) throw Error('Incomplete recording');
    if (!devices.size) device(0);
    return [...devices.values()].map((d) => analyze(d, s, total, excluded));
  }
  return { parse, grade, score, protocol, standard, mean, quant, sorted, columns };
})();
if (typeof module !== 'undefined') module.exports = motionV4;
