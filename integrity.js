// Report integrity uses recording-relative nanoseconds, never reconstructed polling times.
const precise = (x) => (x == null ? 'N/A' : (x * 100).toFixed(4) + '%');
const hzText = (x) => (x == null ? 'N/A' : x.toFixed(2) + ' Hz');
const oldQuality = (d) => (d.saved13 ?? d.V13.Quality)?.toFixed(2) ?? 'N/A';
const isWide = () => $('layout').value === 'VS';
const bands = ['<0.5', '0.5–1.5', '1.5–2.5', '2.5–3.5', '3.5–4.5', '4.5–8.5', '≥8.5'];
const levelOf = (d, e) => d.windows[Math.floor(e.t / 2e8)];
function integrityFiles(list, add) {
  const info = (d) => ({
    device: d.Device,
    target: d.Target,
    confirmed: d.Confirmed,
    observed: d.Observed,
    effective: d.Effective,
    quality: d.Quality,
    performance: d.Performance,
    grade: d.Grade,
    status: d.Status,
    confidence: d.Confidence,
    reasons: d.Reasons,
    v13: d.V13,
    saved13: d.saved13 ?? null,
    ...d.integrity,
  });
  add('integrity.json', list.map(info));
  add(
    'Integrity-README.txt',
    [
      'MB-MOTION-v4 / Integrity 1.4. Uncalibrated Windows Raw Input measurements.',
      'The original raw.csv includes warm-up. Diagnostic t_ns starts after 1 s. Use seq to locate original events.',
      'Relative movement wins over button/wheel activity. Stream = nonzero + pure zero. Rates are fractions in JSON.',
      'Observed and Effective use identical retained windows. Effective counts only nonzero movement.',
      'Quality = min(nonzero-only quality at the same target, base x Effective/Observed, 100 x full nonzero share).',
      'Base uses observed attainment (25) and nonzero stability (25), P5 (20), tail (15), consistency (10) and recovery (5).',
      'Performance = round(10 x unrounded Quality x min(1,(Effective/8000)^0.25)). Only Verified results rank.',
      'Motion windows are 200 ms, density is counts/s. Layers use motion coverage, independent of score filtering.',
      'Span is first to last observed event. N/A indicates unavailable timing or context. Never interpolate a batch.',
      'Adjacent repeats exclude non-motion and gaps of 50 ms or more. Lag 1/2/4/8 matches are descriptive only.',
      'Interval bins are lower-inclusive multiples of the target period. Quantiles in JSON are median, P95, P99, P99.9, max.',
      'Long intervals do not prove packet loss. Repeated movement does not prove fabrication. Keep this archive private.',
    ].join('\r\n'),
  );
  for (const d of list) add('D' + d.Device + '/integrity.json', info(d));
  function csv(name, head, rows) {
    const lines = ['device,' + head];
    for (const d of list)
      for (const row of rows(d)) lines.push('D' + d.Device + ',' + row.map((x) => x ?? 'N/A').join(','));
    add(name + '.csv', lines.join('\r\n') + '\r\n');
  }
  csv('zero-reports', 'seq,t_ns,batch,direct,previous_dx,previous_dy,next_dx,next_dy,layer', function* (d) {
    for (const i of d.zeros) {
      const e = d.events[i],
        a = d.events[i - 1],
        b = d.events[i + 1];
      yield [e.seq, e.t, e.batch, e.direct, a?.dx, a?.dy, b?.dx, b?.dy, levelOf(d, e).level];
    }
  });
  for (const [file, key] of [
    ['zero-streaks', 'runs'],
    ['repeated-motion', 'repeats'],
  ])
    csv(file, 'first_seq,last_seq,start_ns,end_ns,count,span_ns,dx,dy', function* (d) {
      for (const x of d[key]) {
        const a = d.events[x.first],
          b = d.events[x.last];
        yield [
          a.seq,
          b.seq,
          a.t,
          b.t,
          x.count,
          key === 'runs' ? x.ns : a.direct && b.direct && b.t > a.t ? b.t - a.t : null,
          a.dx,
          a.dy,
        ];
      }
    });
  csv(
    'motion-windows',
    'start_ms,length_ms,kept_ms,layer,counts,counts_per_s,motion,zero,previous_layer,next_layer',
    function* (d) {
      for (const [i, w] of d.windows.entries())
        yield [
          w.start,
          w.ms,
          w.retained,
          w.level,
          w.counts,
          w.density,
          w.motion,
          w.zero,
          d.windows[i - 1]?.level,
          d.windows[i + 1]?.level,
        ];
    },
  );
  csv('interval-distribution', 'target_hz,from_multiple,until_multiple,count,coverage', function* (d) {
    const h = d.integrity.intervals;
    for (const [i, n] of h.bins.entries())
      yield [d.Target, h.edges[i - 1] ?? 0, h.edges[i] ?? 'inf', n, h.coverage];
  });
}
function summarizeBench(group) {
  if (group.length !== 3 || group.some((d) => !d || d.missingZero)) return;
  const sum = (f) => group.reduce((n, d) => n + f(d), 0);
  const ratio = (f) => sum((d) => d.integrity[f]);
  const full = ratio('full'),
    kept = ratio('sustained');
  const sorted = group.slice().sort((a, b) => a.Quality - b.Quality);
  const rates = group.map((d) => d.integrity.fullZeroRate).sort((a, b) => a - b);
  if (rates.every(Number.isFinite))
    $('bench').textContent +=
      '\nZero median ' + precise(rates[1]) + ' · Range ' + precise(rates[0]) + ' – ' + precise(rates[2]);
  const detail = group.map(
    (d, i) =>
      'R' +
      (i + 1) +
      '  ' +
      qText(d) +
      ' · ' +
      precise(d.integrity.fullZeroRate) +
      ' zero · ' +
      Math.round(d.integrity.countsPerSecond || 0) +
      ' counts/s · ' +
      precise(d.integrity.support) +
      ' supported · ' +
      d.Status,
  );
  const suspect = sorted.filter(
    (d) => !comparable(d) || Math.abs(d.Quality - sorted[1].Quality) > 2 || d.Target !== group[0].Target,
  );
  $('bench').textContent +=
    '\nWeighted zero · full ' +
    precise(full ? sum((d) => d.Zero) / full : null) +
    ' · sustained ' +
    precise(kept ? ratio('sustainedZero') / kept : null) +
    '\n' +
    detail.join('\n') +
    (suspect.length ? '\nInspect ' + suspect.map(deviceName).join(', ') : '');
  $('bench').append(document.createElement('br'));
  for (const [i, d] of group.entries()) {
    const b = document.createElement('button');
    b.textContent = 'Inspect R' + (i + 1);
    b.onclick = () => selectDevice(d);
    $('bench').append(b);
  }
}
let selectedZero = -1,
  selectedKind = 'zero',
  selection = null;
function showIntegrity() {
  const I = r.integrity,
    F = I.formula;
  selectedZero = -1;
  put('integrityVersion', 'Integrity 1.4 · Uncalibrated · 1.3 quality ' + oldQuality(r));
  put('observed', r.Observed?.toFixed(2) ?? 'N/A');
  put('zeroSustained', precise(I.sustainedZeroRate));
  put('oldScore', oldQuality(r));
  put('zeroRate', precise(I.fullZeroRate));
  put('zeroTotal', r.missingZero ? 'N/A' : r.Zero);
  put('longRun', r.missingZero ? 'N/A' : I.longest);
  put('zeroBoth', 'Full ' + precise(I.fullZeroRate) + '  ·  Sustained ' + precise(I.sustainedZeroRate));
  put(
    'streak',
    r.Zero +
      ' / ' +
      I.full +
      ' full · ' +
      I.sustainedZero +
      ' / ' +
      I.sustained +
      ' sustained · ' +
      I.isolated +
      ' isolated · ' +
      I.streaks +
      ' runs of 2+ · longest ' +
      I.longest +
      ' (span ' +
      (I.longestSpanNS == null ? 'N/A' : I.longestSpanNS / 1e6 + ' ms') +
      ').',
  );
  put(
    'support',
    ['2–3', '4–7', '8–15', '16+'].map((x, j) => x + ' × ' + I.distribution[j + 1]).join('   ·   ') +
      ' · Time kept ' +
      precise(I.coverage) +
      ' · Reports kept ' +
      precise(I.reportCoverage) +
      ' · Supported motion ' +
      precise(I.support),
  );
  put(
    'formula',
    r.Quality == null
      ? 'Insufficient motion for scoring.'
      : 'Integrity 1.4 · Base ' +
          F.base.toFixed(4) +
          ' × nonzero share ' +
          precise(F.share) +
          ' · Effective-only cap ' +
          F.effectiveCap.toFixed(4) +
          ' · Full-run cap ' +
          F.fullCap.toFixed(4) +
          ' · Final ' +
          qText(r) +
          ' · 1.3 quality ' +
          oldQuality(r),
  );
  if (r.missingZero) {
    put('streak', 'Zero counts unavailable. The raw recording lacks complete button fields.');
    put('support', 'Coverage ' + precise(I.coverage));
  }
  const types = Object.entries(r.types);
  $('categories').replaceChildren(
    ...types.map(([key, n], i) => {
      const b = document.createElement('button'),
        mark = document.createElement('i'),
        count = document.createElement('b');
      mark.style.background = tones[i];
      count.textContent = n;
      b.append(mark, key[0].toUpperCase() + key.slice(1), count);
      b.onclick = () => {
        selectedKind = key;
        drawRing();
      };
      return b;
    }),
  );
  $('layers').replaceChildren();
  for (const x of I.layers) {
    const row = $('layers').insertRow(),
      all = x.motion + x.zero;
    for (const t of [
      x.level,
      (x.ms / 1000).toFixed(2) + ' s',
      x.ms ? Math.round((x.counts * 1000) / x.ms) : 'N/A',
      x.zero + ' / ' + all,
      precise(all ? x.zero / all : null),
      precise(x.ms ? x.retained / x.ms : null),
    ])
      row.insertCell().textContent = t;
  }
  put(
    'repeat',
    I.repeats.lags
      .map(({ lag, rate }) => (lag === 1 ? 'Adjacent repeat' : 'Lag ' + lag) + ' ' + precise(rate))
      .join(' · ') +
      ' · Longest identical sequence ' +
      I.repeats.longest,
  );
  const h = I.intervals;
  put(
    'quantiles',
    h.count +
      ' / ' +
      h.opportunities +
      ' intervals · ' +
      precise(h.coverage) +
      ' coverage · ' +
      h.long +
      ' long · ' +
      h.quantilesNS
        .map(
          (x, i) =>
            ['Median', 'P95', 'P99', 'P99.9', 'Max'][i] +
            ' ' +
            (x == null ? 'N/A' : (x / 1e6).toFixed(4) + ' ms'),
        )
        .join(' · '),
  );
  $('zPrev').disabled = $('zNext').disabled = !r.Zero;
  put(
    'eventInfo',
    r.Zero ? 'Choose a zero to inspect adjacent reports.' : 'No pure zero reports in this recording.',
  );
  if (nativeRuns[0].source.Mode === 'Benchmark')
    summarizeBench(nativeRuns.map((run) => run.list.find((d) => d.primary)));
}
function drawRing() {
  const { c, w } = plotContext($('ring'), $('ring').clientWidth, false),
    mid = w / 2;
  const entries = Object.entries(r.types),
    n = r.events.length;
  let a = 0;
  $('ring').onclick = (e) => {
    const at = (Math.atan2(e.offsetY - mid, e.offsetX - mid) / Math.PI / 2 + 1.25) % 1;
    let t = 0;
    for (const [key, k] of entries) {
      t += k;
      if (at * n < t) {
        selectedKind = key;
        drawRing();
        break;
      }
    }
  };
  entries.forEach(([key, k], i) => {
    const on = key === selectedKind;
    $('categories').children[i].setAttribute('aria-pressed', on);
    if (!k) return;
    c.strokeStyle = tones[i];
    c.lineWidth = on ? 21 : 13;
    c.beginPath();
    c.arc(mid, mid, mid - 16, Math.PI * ((2 * a) / n - 0.5), Math.PI * ((2 * (a + k)) / n - 0.5));
    c.stroke();
    a += k;
  });
  const k = r.types[selectedKind];
  c.textAlign = 'center';
  c.font = 'bold 18px Arial';
  c.fillText(String(k), mid, mid - 17);
  c.font = '13px Arial';
  c.fillText(selectedKind, mid, mid + 3);
  c.fillText(precise(n ? k / n : null), mid, mid + 21);
}
function drawHist() {
  const { c, w, h } = plotContext($('hist'), 160, false),
    bins = r.integrity.intervals.bins,
    dx = w / bins.length;
  c.textAlign = 'center';
  bins.forEach((n, i) => {
    const size = n ? Math.max(2, (110 * n) / Math.max(1, ...bins)) : 0;
    c.fillStyle = i > 1 ? tones[1] : colors.a;
    c.fillRect(i * dx + 3, h - 26 - size, dx - 6, size);
    c.fillStyle = colors.fg;
    c.fillText(String(n), dx * (i + 0.5), h - 36 - size, dx - 2);
    c.fillText(bands[i] + '×', dx * (i + 0.5), h - 10, dx - 2);
  });
}
function eventBound(events, t) {
  let a = 0,
    b = events.length;
  while (a < b) {
    const mid = (a + b) >>> 1;
    if (events[mid].t < t * 1e9) a = mid + 1;
    else b = mid;
  }
  return a;
}
function selectionStats() {
  const group = r.run.list;
  const common = group.filter((d) => d.Motion > 0);
  const overlap = r.windows.filter(
    (w, i) =>
      w.start / 1000 >= lo && (w.start + w.ms) / 1000 <= hi && common.every((d) => d.windows[i].motion > 0),
  );
  const text = group.map((d) => {
    const start = eventBound(d.events, lo),
      end = eventBound(d.events, hi);
    let n = 0,
      z = 0;
    for (let i = start; i < end; i++) {
      const e = d.events[i];
      if (e.kind === 'motion') n++;
      else if (e.kind === 'zero') z++;
    }
    const shared = overlap.reduce(
      (s, w) => {
        const u = d.windows[w.start / 200];
        s[0] += u.motion;
        s[1] += u.zero;
        return s;
      },
      [0, 0],
    );
    const suffix =
      common.length > 1 && d.Motion
        ? ' · shared bins ' + precise(shared[0] + shared[1] ? shared[1] / (shared[0] + shared[1]) : null)
        : '';
    if (d.missingZero) return deviceName(d) + ' · Integrity N/A';
    return (
      deviceName(d) +
      ' · ' +
      z +
      ' / ' +
      (n + z) +
      ' zero (' +
      precise(n + z ? z / (n + z) : null) +
      ') · ' +
      hzText((n + z) / (hi - lo)) +
      ' observed · ' +
      hzText(n / (hi - lo)) +
      ' effective' +
      suffix
    );
  });
  put(
    'overlap',
    (common.length > 1 ? overlap.length + ' shared motion bins (200 ms) · ' : '') +
      'Selection ' +
      lo.toFixed(6) +
      ' – ' +
      hi.toFixed(6) +
      ' s · ' +
      text.join('   |   '),
  );
}
function drawTrace(cv = $('zeroPlot'), hd = false) {
  const large = document.fullscreenElement === $('explorer') || $('explorer').classList.contains('expanded');
  const { c, w, h } = plotContext(cv, hd ? 780 : large ? Math.max(280, innerHeight * 0.56) : 300, hd);
  const left = hd ? 120 : 54,
    right = w - 14,
    base = h - 30,
    dy = (base - 40) / 4,
    X = (t) => left + ((right - left) * (t - lo)) / (hi - lo);
  const start = eventBound(r.events, lo),
    end = eventBound(r.events, hi);
  let peak = 1;
  for (let i = start; i < end; i++) {
    const e = r.events[i];
    if (e.kind === 'motion') peak = Math.max(peak, Math.abs(e.dx), Math.abs(e.dy));
  }
  const rate = r.Scales[0],
    max = Math.max(1, ...rate.Rates);
  c.fillText(
    deviceName(r) +
      '   /   ' +
      (hd ? 'Zero-motion timeline   /   ' : '') +
      '10 ms Hz · peak ' +
      max +
      ' · ±' +
      peak +
      ' counts',
    2,
    15,
    w - 4,
  );
  const ticks = Math.max(2, Math.floor((right - left) / 112));
  for (let i = 0; i <= ticks; i++) {
    const t = lo + ((hi - lo) * i) / ticks;
    line(c, X(t), 32, X(t), base, colors.grid);
    c.textAlign = i === 0 ? 'left' : i === ticks ? 'right' : 'center';
    c.fillText(t.toFixed(hi - lo < 0.1 ? 5 : 3) + ' s', X(t), h - 12);
  }
  c.textAlign = 'left';
  const y = (i) => 40 + (i + 0.5) * dy;
  ['Zero', 'Hz', 'ΔX', 'ΔY'].forEach((s, i) => {
    c.fillText(s, 2, y(i));
    line(c, left, y(i), right, y(i), colors.grid);
  });
  c.save();
  c.beginPath();
  c.rect(left, 30, right - left, base - 30);
  c.clip();
  c.fillStyle = colors.fg;
  c.globalAlpha = 0.12;
  for (const [a, b] of gaps) c.fillRect(X(a), 30, X(b) - X(a), base - 30);
  if (selection) c.fillRect(X(selection[0]), 30, X(selection[1]) - X(selection[0]), base - 30);
  c.globalAlpha = 1;
  for (let i = 0; i < rate.Rates.length; i++)
    if (!rate.Omit[i]) {
      c.fillStyle = colors.a;
      const x = X(i / 100),
        v = (dy * 0.75 * rate.Rates[i]) / max;
      c.fillRect(x, y(1) + dy * 0.38 - v, Math.max(1, X((i + 1) / 100) - x), v);
    }
  for (let axis = 0; axis < 2; axis++) {
    c.beginPath();
    let prior;
    for (let i = start; i < end; i++) {
      const e = r.events[i],
        x = X(e.t / 1e9);
      if (e.kind !== 'motion' && e.kind !== 'zero') {
        prior = null;
        continue;
      }
      const v = y(axis + 2) - ((axis ? e.dy : e.dx) * dy * 0.44) / peak;
      if (prior && e.t - prior.t < 5e7) {
        c.lineTo(x, prior.v);
        c.lineTo(x, v);
      } else c.moveTo(x, v);
      prior = { t: e.t, v };
    }
    c.strokeStyle = tones[axis * 2];
    c.lineWidth = hd ? 2 : 1.1;
    c.stroke();
  }
  for (let i = start; i < end; i++) {
    const e = r.events[i];
    if (e.kind !== 'zero') continue;
    const x = X(e.t / 1e9);
    line(c, x, y(0) - dy * 0.3, x, y(0) + dy * 0.3, tones[1], hd ? 3 : 2);
  }
  if (selectedZero >= 0) {
    const x = X(r.events[r.zeros[selectedZero]].t / 1e9);
    line(c, x, 30, x, base, tones[1], 2);
    dot(c, x, y(0), 6, tones[1]);
  }
  c.restore();
  if (!hd) {
    cv.geometry = { left, right, X };
    moveHead(player);
  }
}
function moveHead(t) {
  const g = $('zeroPlot').geometry;
  if (!g) return;
  const head = $('zHead');
  head.hidden = t < lo || t > hi;
  head.style.left = g.X(t) + 'px';
}
function plotIntegrity() {
  drawRing();
  drawHist();
  drawTrace();
  selectionStats();
}
function chooseZero(j) {
  if (!r.Zero) return;
  pauseReplay();
  selectedZero = (j + r.Zero) % r.Zero;
  const i = r.zeros[selectedZero],
    E = r.events,
    e = E[i],
    t = e.t / 1e9;
  if (t < lo || t >= hi) setWindow(t - (hi - lo) / 2, hi - lo);
  const around = (q) => (q ? '#' + q.seq + ' ' + q.kind + ' (' + q.dx + ', ' + q.dy + ')' : 'N/A');
  const k = Math.floor(e.t / 2e8);
  put(
    'eventInfo',
    'Zero ' +
      (selectedZero + 1) +
      ' / ' +
      r.Zero +
      ' · ' +
      timeText(e.t) +
      ' s · ' +
      (e.direct ? 'direct' : 'shared or buffered time · batch ' + e.batch) +
      ' · ' +
      around(E[i - 1]) +
      ' → ' +
      around(e) +
      ' → ' +
      around(E[i + 1]) +
      ' · ' +
      [k - 1, k, k + 1].map((x) => r.windows[x]?.level ?? 'N/A').join(' / '),
  );
  atTime(t);
  drawTrace();
  // Put the marker at the actual zero delta while keeping the trajectory at its last position.
  for (const key of ['rate', 'delta']) {
    const f = frames[key],
      guide = f.cv.parentNode.querySelector('.guide');
    // Empty ranges and spatial XY views do not have a time-based Y scale.
    if (key === 'delta' && !f.Y) {
      guide.hidden = true;
      f.cv.parentNode.querySelector('.marker').hidden = true;
      continue;
    }
    guide.hidden = false;
    guide.style.left = f.X(t) + 'px';
    if (key === 'delta') {
      const mark = f.cv.parentNode.querySelector('.marker');
      mark.hidden = false;
      mark.style.left = f.X(t) + 'px';
      mark.style.top = f.Y(0, $('cx').checked ? 3 : 4) + 'px';
    }
  }
}
function initIntegrity() {
  const plot = $('zeroPlot'),
    box = $('explorer');
  $('zPrev').onclick = () => chooseZero(selectedZero < 0 ? r.Zero - 1 : selectedZero - 1);
  $('zNext').onclick = () => chooseZero(selectedZero + 1);
  for (const b of box.querySelectorAll('[data-span]'))
    b.onclick = () => {
      const s = +b.dataset.span,
        t = selectedZero >= 0 ? r.events[r.zeros[selectedZero]].t / 1e9 : (lo + hi) / 2;
      setWindow(s ? t - s / 2 : 0, s || duration);
      if (selectedZero >= 0) chooseZero(selectedZero);
    };
  const time = (e) => {
    const { left, right } = plot.geometry;
    return (
      lo + (hi - lo) * clamp((e.clientX - plot.getBoundingClientRect().left - left) / (right - left), 0, 1)
    );
  };
  plot.onpointerdown = (e) => {
    pauseReplay();
    plot.setPointerCapture(e.pointerId);
    selection = [time(e), time(e)];
  };
  plot.onpointermove = (e) => {
    if (selection) {
      selection[1] = time(e);
      drawTrace();
    }
  };
  plot.onpointercancel = () => {
    selection = null;
    drawTrace();
  };
  plot.onpointerup = (e) => {
    if (!selection) return;
    const a = selection[0],
      b = time(e);
    selection = null;
    if (Math.abs(a - b) > ((hi - lo) * 4) / plot.clientWidth) {
      selectedZero = -1;
      setWindow(Math.min(a, b), Math.abs(a - b));
      put('eventInfo', 'Selected range · full-run score unchanged.');
      return;
    }
    let j = -1,
      min = Infinity;
    for (let n = 0; n < r.Zero; n++) {
      const t = r.events[r.zeros[n]].t / 1e9;
      if (t >= lo && t < hi && Math.abs(b - t) < min) {
        j = n;
        min = Math.abs(b - t);
      }
    }
    if (j >= 0) chooseZero(j);
    else {
      atTime(b);
      drawTrace();
    }
  };
  $('zPNG').onclick = () => {
    const cv = document.createElement('canvas');
    drawTrace(cv, true);
    cv.toBlob((b) => downloadBlob(b, exportFile([r], 'Zero-Timeline', 'png')));
  };
  document.addEventListener('fullscreenchange', () => {
    $('zFull').textContent = document.fullscreenElement === box ? 'Exit fullscreen' : 'Fullscreen';
  });
  $('zFull').onclick = async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (box.classList.contains('expanded')) box.classList.remove('expanded');
    else
      try {
        await box.requestFullscreen();
      } catch {
        box.classList.add('expanded');
      }
    schedule();
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      box.classList.remove('expanded');
      schedule();
    }
  });
}
function integrityCard(cv, size, theme, pal, time) {
  const wide = isWide(),
    W = wide ? 960 : 720,
    H = wide ? 720 : 960;
  cv.width = (W * size) / 720;
  cv.height = (H * size) / 720;
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.scale(size / 720, size / 720);
  c.fillStyle = pal.bg;
  c.fillRect(0, 0, W, H);
  const print = (s, x, y, font, ink = pal.fg, max = W - 80) => {
    c.fillStyle = ink;
    c.font =
      (theme === 'C' ? 'italic bold ' : 'bold ') +
      font +
      'px ' +
      (theme === 'C' ? 'Georgia' : theme === 'B' ? '"Arial Black",Arial' : 'Arial');
    c.fillText(s, x, y, max);
  };
  print('MouseBench   /   ' + (wide ? 'VS' : 'Integrity'), 36, 60, 36, pal.a);
  print('Motion 1.4', W - 175, 56, 24, pal.muted);
  line(c, 36, 84, W - 36, 84, pal.a, theme === 'B' ? 8 : 2);
  for (const [i, d] of cardGroup().entries()) {
    const x = 36 + i * 472,
      b = wide ? 414 : 648,
      I = d.integrity,
      f = time / Math.max(duration, 0.001);
    const txt = (s, y, sz, ink = pal.fg) =>
      print(s, x, y * (wide ? 1 : 1.33), sz * (wide ? 1 : 1.28), ink, b);
    txt(cardInfo(d), 116, 17, pal.muted);
    txt('Polling Quality    ' + d.Grade, 168, 24);
    txt(qText(d), 285, 116, pal.a);
    txt(d.Status + '   /   ' + d.Confidence + ' confidence', 323, 21);
    txt('Observed ' + hzText(d.Observed) + '    Effective ' + hzText(d.Effective), 369, 20);
    txt(precise(I.fullZeroRate), 449, 62, pal.a);
    txt(
      d.missingZero
        ? 'Zero-motion   ·   N/A'
        : 'Zero-motion   ·   ' + d.Zero + ' / ' + I.full + '   ·   Longest ' + I.longest,
      483,
      20,
    );
    txt('Sustained ' + precise(I.sustainedZeroRate) + '   ·   ' + I.isolated + ' isolated', 520, 20);
    const y = wide ? 600 : 800,
      peak = Math.max(1, ...d.Scales[0].Rates);
    line(c, x, y, x + b, y, pal.grid, 2);
    d.Scales[0].Rates.forEach((v, k, a) => {
      if (k / a.length <= f)
        line(c, x + (b * k) / a.length, y, x + (b * k) / a.length, y - (v / peak) * 50, pal.a, 1.5);
    });
    for (const j of d.zeros) {
      const u = d.events[j].t / d.duration;
      if (u <= f) line(c, x + b * u, y - 54, x + b * u, y + 10, theme === 'C' ? pal.fg : tones[1], 2);
    }
    txt('10 ms Hz    /    zero markers    ·    ' + precise(I.coverage) + ' kept', 643, 17, pal.muted);
  }
  print('MB-MOTION-v4   /   Uncalibrated   /   ' + designs[theme], 36, H - 26, 19, pal.muted);
  return cv;
}
