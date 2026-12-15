// All visual calculations use recorded motion points in the measurement period.
// Bins never create individual timestamps or contribute to the score.
const tau = Math.PI * 2,
  reduced = matchMedia('(prefers-reduced-motion: reduce)');
const speedBin = (p) => Math.floor(p[0] / 1e7);
const distance = (p) => Math.hypot(p[3], p[4]);
let intensity, peakSpeed;
function rebuildSpeed() {
  intensity = new Float64Array(Math.max(1, Math.ceil(duration * 100) + 1));
  for (const p of points) intensity[speedBin(p)] += distance(p);
  for (let i = 0; i < intensity.length; i++) {
    const span = Math.min(0.01, duration - i / 100);
    intensity[i] = span > 1e-9 ? intensity[i] / span : 0;
  }
  peakSpeed = Math.max(0, ...intensity);
}
const speedValue = (p) => intensity[speedBin(p)];
const hues = ['#4479f7', '#25bedf', '#28d4a3', '#b1e655', '#ffe154', '#ff863a', '#fb4059'];
const ramp = (v) => hues[Math.min(6, Math.floor(v * 7))];
let artMode = 'speed',
  artProjection,
  spinFrame,
  yaw = -0.64,
  pitch = 0.51,
  drag,
  rotationTime;
let cursorPoint = null,
  anchors = [],
  player = 0,
  running = false,
  playFrame,
  previousTime,
  particles = [];
const sectionAt = (p) => Math.floor(p[0] / (scale.MS * 1e6));
const channelColor = () => (style === 'A' ? '#75c6ff' : colors.b);
function dotSample(c, x, y, ink) {
  c.fillStyle = ink;
  c.fillRect(x - 1.7, y - 1.7, 3.4, 3.4);
}
function crosshair(y) {
  const cross = $('delta').parentNode.querySelector('.cross');
  if (!cross) return;
  cross.hidden = y == null;
  cross.style.top = y + 'px';
}
function pin(p) {
  if ($('pins').getAttribute('aria-pressed') !== 'true') return;
  if (anchors.length === 2) anchors = [];
  anchors.push(p);
  render();
  cursorPoint = p;
}
function measurementText() {
  if ($('pins').getAttribute('aria-pressed') !== 'true') return;
  put(
    'measure',
    !anchors.length
      ? 'Click two events or use the arrow keys and Enter.'
      : anchors.map((p, i) => (i ? 'B ' : 'A ') + sec(p).toFixed(6) + ' s').join(' · ') +
          (anchors.length === 2
            ? anchors[0][0] === anchors[1][0]
              ? ' · Δt unavailable (same observation)'
              : ' · Δt ' + Number((Math.abs(anchors[0][0] - anchors[1][0]) / 1e6).toFixed(6)) + ' ms'
            : ' · Choose B'),
  );
}
function xyPlot(f, max) {
  const { c, l, e, u, b, H, W } = f,
    k = Math.min(W, H) / (2 * max + 1);
  const { X, Y } = cameraProjection(
    { X: (p) => (l + e) / 2 + p[3] * k, Y: (p) => (b + u) / 2 + p[4] * k },
    f.w,
    f.h,
    'delta',
  );
  const zero = [0, 0, 0, 0, 0],
    ox = X(zero),
    oy = Y(zero);
  f.pos = { X, Y };
  line(c, l, oy, e, oy, colors.faint);
  line(c, ox, u, ox, b, colors.faint);
  text(c, '+X', e - 14, oy - 6, colors.muted);
  text(c, '+Y ↓', ox + 7, b, colors.muted);
  c.globalAlpha = 0.33;
  for (const p of visible) dotSample(c, X(p), Y(p), colors.a);
  c.globalAlpha = 1;
  measurementText();
  put('movement', num(visible.length) + ' events · ±' + num(max));
}
// Aggregate in pixel-sized cells on the log interval axis. Only known intervals enter.
function spectrum(c, rows, x, y, w, h, X, Y) {
  const nx = Math.ceil(w / 3),
    ny = Math.ceil(h / 3),
    bins = new Uint32Array(nx * ny);
  let peak = 0;
  for (const p of rows)
    if (p[5] > 0) {
      const j = Math.min(nx - 1, Math.max(0, Math.floor(((X(sec(p)) - x) * nx) / w)));
      const k = Math.min(ny - 1, Math.max(0, Math.floor(((Y(p[5] / 1e6) - y) * ny) / h)));
      peak = Math.max(peak, ++bins[j + k * nx]);
    }
  c.globalAlpha = 1;
  for (let i = 0; i < bins.length; i++)
    if (bins[i]) {
      const a = Math.log1p(bins[i]) / Math.log1p(peak);
      c.fillStyle = ramp(a);
      c.fillRect(x + ((i % nx) * w) / nx, y + (Math.floor(i / nx) * h) / ny, w / nx + 0.2, h / ny + 0.2);
    }
  return peak;
}
function project(rows, w, h, axis) {
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const p of rows) {
    minX = Math.min(minX, p[axis]);
    maxX = Math.max(maxX, p[axis]);
    minY = Math.min(minY, p[axis + 1]);
    maxY = Math.max(maxY, p[axis + 1]);
  }
  const scale = Math.min((w - 38) / Math.max(1, maxX - minX), (h - 38) / Math.max(1, maxY - minY));
  return {
    X: (p) => w / 2 + (p[axis] - (maxX + minX) / 2) * scale,
    Y: (p) => h / 2 + (p[axis + 1] - (maxY + minY) / 2) * scale,
    scale,
  };
}
function speedMap(c, rows, proj, card) {
  const { X, Y } = proj;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  for (let pass = 0; pass < 2; pass++) {
    c.globalAlpha = pass ? 1 : 0.19;
    c.lineWidth = pass ? (card ? 3 : 3.4) : 9;
    let prev = null,
      color = null;
    for (const p of rows) {
      const tone = ramp(speedValue(p) / Math.max(1, peakSpeed));
      if (!prev || tone !== color || p[6]) {
        if (prev) c.stroke();
        c.strokeStyle = tone;
        color = tone;
        c.beginPath();
        const start = prev && !p[6] ? prev : p;
        c.moveTo(X(start), Y(start));
      }
      c.lineTo(X(p), Y(p));
      prev = p;
    }
    c.stroke();
  }
  if (rows.length) {
    const p = rows.at(-1);
    dot(c, X(p), Y(p), 4, '#fff');
  }
}
// Pixel histogram with a short separable smoothing kernel for contour display.
function densityPlot(c, rows, proj, w, h, contour, ink) {
  const nx = Math.ceil(w / 3),
    ny = Math.ceil(h / 3),
    a = new Float32Array(nx * ny),
    b = new Float32Array(a.length);
  const { X, Y } = proj;
  for (const p of rows) {
    const x = X(p),
      y = Y(p);
    if (x >= 0 && x < w && y >= 0 && y < h) a[Math.floor(x / 3) + nx * Math.floor(y / 3)]++;
  }
  for (let pass = 0; pass < 4; pass++) {
    const stride = pass % 2 ? nx : 1;
    for (let i = 0; i < a.length; i++) {
      const left = stride === 1 && i % nx === 0 ? 0 : a[i - stride] || 0;
      const right = stride === 1 && i % nx === nx - 1 ? 0 : a[i + stride] || 0;
      b[i] = (left + 2 * a[i] + right) / 4;
    }
    a.set(b);
  }
  let peak = 0;
  for (const v of a) peak = Math.max(peak, v);
  if (!peak) return;
  if (contour) {
    const zero = [0, 0, 0, 0, 0];
    line(c, 8, Y(zero), w - 8, Y(zero), ink, 0.45);
    line(c, X(zero), 8, X(zero), h - 8, ink, 0.45);
    text(c, '+X', w - 10, Math.max(18, Y(zero) - 5), ink, 'right');
    text(c, '+Y ↓', Math.min(w - 45, X(zero) + 6), h - 5, ink);
  }
  const level = (n) => Math.ceil((8 * Math.log1p(n)) / Math.log1p(peak));
  for (let i = 0; i < a.length; i++)
    if (a[i]) {
      const v = level(a[i]),
        x = (i % nx) * 3,
        y = Math.floor(i / nx) * 3;
      c.fillStyle = ramp((v - 1) / 7);
      c.globalAlpha = contour ? 0.59 : 1;
      c.fillRect(x, y, 3.1, 3.1);
      if (contour) {
        c.globalAlpha = 1;
        if (level(a[i - 1]) < v) c.fillRect(x, y, 1.5, 3);
        if (level(a[i + 1]) < v) c.fillRect(x + 1.5, y, 1.5, 3);
        if (level(a[i - nx]) < v) c.fillRect(x, y, 3, 1.5);
        if (level(a[i + nx]) < v) c.fillRect(x, y + 1.5, 3, 1.5);
      }
    }
  c.globalAlpha = 1;
}
function radar(c, rows, w, h, ink, card) {
  const sectors = Array.from({ length: 36 }, () => [0, 0, 0]);
  for (const p of rows) {
    // Input dy grows down. Convert to a Cartesian bearing before mapping to canvas.
    const sector = (Math.round((Math.atan2(-p[4], p[3]) * 36) / tau) + 36) % 36;
    sectors[sector][Math.min(2, Math.floor((speedValue(p) * 3) / Math.max(1, peakSpeed)))] += distance(p);
  }
  const total = (s) => s[0] + s[1] + s[2],
    peak = Math.max(1, ...sectors.map(total));
  const rad = Math.min(w, h) / 2 - 22;
  c.save();
  const cam = camera(card ? null : 'radar');
  c.translate(w * (0.5 + cam.x), h * (0.5 + cam.y));
  c.scale(cam.z, cam.z);
  c.strokeStyle = ink;
  c.globalAlpha = 0.28;
  for (let i = 1; i <= 4; i++) {
    c.beginPath();
    c.arc(0, 0, (rad * i) / 4, 0, tau);
    c.stroke();
  }
  for (let j = 0; j < 12; j++)
    line(c, 0, 0, rad * Math.cos((j * tau) / 12), rad * Math.sin((j * tau) / 12), ink, 0.7);
  c.globalAlpha = 1;
  sectors.forEach((s, i) => {
    let a = (-i * tau) / 36,
      start = 0;
    s.forEach((v, j) => {
      if (!v) return;
      const end = start + (rad * v) / peak;
      c.fillStyle = hues[1 + j * 2];
      c.beginPath();
      c.arc(0, 0, end, a - 0.078, a + 0.078);
      c.arc(0, 0, start, a + 0.078, a - 0.078, true);
      c.fill();
      start = end;
    });
  });
  text(c, 'U', 0, -rad - 5, ink, 'center');
  text(c, 'D', 0, rad + 16, ink, 'center');
  text(c, 'L', -rad - 12, 5, ink, 'center');
  text(c, 'R', rad + 12, 5, ink, 'center');
  c.restore();
  if (!card) {
    put('readout', num(fmt(peak)) + ' counts');
    if (!paper) sectorData = sectors;
  }
}
function helix(c, rows, base, w, h, ink, card, time) {
  const { a, z, t, b } = bounds(base);
  const theta = card ? -0.64 : yaw,
    tilt = card ? 0.51 : pitch;
  const cos = Math.cos(theta),
    sin = Math.sin(theta),
    ct = Math.cos(tilt),
    st = Math.sin(tilt);
  const k = Math.min(h * 0.61, w * 0.53) * (card ? 1 : +$('magnify').value);
  const factor = k / Math.max(z - a, b - t, 1);
  const at = card ? 0 : lo,
    span = Math.max(0.001, card ? duration : hi - lo);
  const cam = camera(card ? null : 'helix');
  function xyz(x, y, s) {
    const u = (x - (z + a) / 2) * factor,
      v = (y - (b + t) / 2) * factor;
    return [
      w * (0.5 + cam.x) + cam.z * (cos * u - sin * v),
      h * (0.5 + cam.y) + cam.z * ((sin * u + cos * v) * st - (s - 0.5) * k * ct),
    ];
  }
  const pos = (p) => xyz(p[1], p[2], (sec(p) - at) / span);
  c.save();
  c.globalAlpha = 0.29;
  for (const level of [0, 0.25, 0.5, 0.75, 1]) {
    const ring = [
      [a, t],
      [z, t],
      [z, b],
      [a, b],
      [a, t],
    ].map(([x, y]) => xyz(x, y, level));
    for (let i = 1; i < 5; i++) line(c, ...ring[i - 1], ...ring[i], ink, 0.7);
  }
  for (const [x, y] of [
    [a, t],
    [z, t],
    [z, b],
    [a, b],
  ])
    line(c, ...xyz(x, y, 0), ...xyz(x, y, 1), ink, 0.8);
  c.globalAlpha = 1;
  c.lineWidth = card ? 2.4 : 1.9;
  c.lineJoin = 'round';
  let prev,
    level = -1;
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i],
      fraction = (sec(p) - at) / span,
      band = Math.floor(fraction * 64);
    const xy = pos(p);
    if (!prev || p[6] || band !== level) {
      if (prev) c.stroke();
      c.beginPath();
      c.moveTo(...(prev && !p[6] ? prev : xy));
      c.strokeStyle = ramp(fraction);
      level = band;
    }
    c.lineTo(...xy);
    prev = xy;
  }
  if (prev) {
    c.stroke();
    dot(c, ...prev, 4, ink);
  }
  c.restore();
  text(c, 'Z ↑ ' + (at + span).toFixed(5) + ' s', 8, 18, ink);
  text(c, at.toFixed(5) + ' s', 8, h - 6, ink);
  return { X: (p) => pos(p)[0], Y: (p) => pos(p)[1] };
}
function renderVisual(c, mode, w, h, theme, card = false, time = duration) {
  const base = card ? points : visible,
    rows = card && time < duration ? base.slice(0, upper(base, time)) : base;
  const ink = card ? '#fff9ed' : colors.fg;
  if (card && theme === 'C' && mode !== 'signature') {
    c.fillStyle = '#241b19';
    c.fillRect(0, 0, w, h);
  }
  c.font = (card ? '15' : '13') + 'px Arial';
  c.lineWidth = 1;
  if (!base.length) {
    text(c, 'No movement in range', w / 2, h / 2, ink, 'center');
    return;
  }
  if (!rows.length) return;
  if (mode === 'signature') return orbit(c, rows, 0, 0, w, h, theme, true, base);
  if (mode === 'helix') return helix(c, rows, base, w, h, ink, card, time);
  if (mode === 'radar') return radar(c, rows, w, h, ink, card);
  if (mode === 'spectrum') {
    const known = base.filter((p) => p[5] > 0);
    if (!known.length) return text(c, 'No usable intervals', w / 2, h / 2, ink, 'center');
    let min = 0.1,
      max = 1;
    for (const p of known) {
      min = Math.min(min, p[5] / 1e6);
      max = Math.max(max, p[5] / 1e6);
    }
    const X = (t) => 75 + (t * (w - 90)) / duration,
      Y = (ms) => h - 30 - ((h - 48) * Math.log(ms / min)) / (Math.log(max / min) || 1);
    for (const ms of [min, Math.sqrt(min * max), max]) {
      line(c, 75, Y(ms), w - 15, Y(ms), ink, 0.4);
      text(c, Number(ms.toPrecision(2)) + ' ms', 69, Y(ms) + 4, ink, 'right');
    }
    shadeGaps(c, X, 15, h - 27, 0, duration, ink);
    spectrum(c, rows, 75, 15, w - 90, h - 40, X, Y);
    text(c, '0 s', 75, h - 4, ink);
    text(c, duration.toFixed(2) + ' s', w - 15, h - 4, ink, 'right');
    return;
  }
  const delta = mode === 'density' && (card || $('space').value === 'delta'),
    proj = cameraProjection(project(base, w, h, delta ? 3 : 1), w, h, card ? null : currentArt());
  if (mode === 'speed') speedMap(c, rows, proj, card);
  else densityPlot(c, rows, proj, w, h, delta, ink);
  return proj;
}
function drawArt() {
  const cv = $('art'),
    c = cv.getContext('2d'),
    w = cv.clientWidth,
    h = cv.clientHeight;
  const d = Math.max(1.5, Math.min(2, devicePixelRatio));
  if (cv.width !== fmt(w * d) || cv.height !== fmt(h * d)) {
    cv.width = fmt(w * d);
    cv.height = fmt(h * d);
  }
  c.setTransform(d, 0, 0, d, 0, 0);
  c.clearRect(0, 0, w, h);
  c.save();
  artProjection = renderVisual(c, artMode, w, h, style);
  if (artProjection) highlights('art', { pos: artProjection, c, w, h });
  c.restore();
}
function labRender() {
  clearHover();
  const tabs = document.querySelectorAll('[data-art]');
  tabs.forEach((el) => el.setAttribute('aria-pressed', el.dataset.art === artMode));
  const speed = artMode === 'speed',
    density = artMode === 'density',
    radarView = artMode === 'radar',
    turn = artMode === 'helix';
  $('densityControls').hidden = !density;
  $('helixControls').hidden = !turn;
  $('art').style.touchAction = turn ? 'none' : 'pan-y';
  $('art').style.cursor = turn ? 'grab' : radarView ? 'default' : 'crosshair';
  const peak = num(fmt(peakSpeed));
  put(
    'kicker',
    speed
      ? 'Full-run peak'
      : density
        ? 'Motion samples'
        : radarView
          ? 'Peak sector distance'
          : 'Time on the Z axis',
  );
  put(
    'readout',
    !visible.length
      ? '—'
      : speed
        ? peak + ' counts/s'
        : density
          ? num(visible.length)
          : radarView
            ? '—'
            : lo.toFixed(2) + ' – ' + hi.toFixed(2) + ' s',
  );
  put(
    'explain',
    speed
      ? 'Travel per 10 ms, scaled to counts/s. Hover or touch the path to inspect time, movement and report rate.'
      : density
        ? $('space').value === 'delta'
          ? 'Contours show repeated ΔX and ΔY pairs. Positive Y points down.'
          : 'Equal-scale cumulative positions. Color shows sample density, smoothed for display.'
        : radarView
          ? '36 sectors of 10° each. Radius shows total travel. Colors split movement into thirds of the full-run peak speed.'
          : 'Drag to rotate or use the arrow keys. X and Y follow recorded positions. Time runs upward. Gaps stay open.',
  );
  $('legend').innerHTML = !visible.length
    ? ''
    : radarView
      ? [1, 3, 5]
          .map(
            (j, i) =>
              '<div><i style="background:' +
              hues[j] +
              '"></i>' +
              num(fmt((peakSpeed * i) / 3)) +
              ' – ' +
              num(fmt((peakSpeed * (i + 1)) / 3)) +
              ' counts/s</div>',
          )
          .join('')
      : '<span class="bar" style="background:linear-gradient(90deg,' +
        hues.join(',') +
        ')"></span>' +
        (speed ? '0 → ' + peak + ' counts/s' : density ? 'Sparse → Dense · log scale' : 'Start → End');
  put('speckey', $('spec').value === 'dots' ? 'Individual intervals' : 'Sparse → Dense · log count');
  $('speckey').style.borderImage =
    $('spec').value === 'density' ? 'linear-gradient(to right,' + hues.join(',') + ') 1' : 'none';
  $('speckey').style.borderBottom = $('spec').value === 'density' ? '4px solid transparent' : 'none';
  $('detailZoom').value = $('zoom').value;
  $('detailOffset').hidden = $('offset').hidden;
  $('detailOffset').value = $('offset').value;
  put('detailRange', lo.toFixed(3) + ' – ' + hi.toFixed(3) + ' s');
  $('seek').min = lo;
  $('seek').max = hi;
  if (player < lo || player > hi) player = lo;
  $('seek').value = player;
  put('clock', player.toFixed(5) + ' / ' + hi.toFixed(5) + ' s');
  if (active) $('art').style.touchAction = 'none';
  $('play').disabled = $('seek').disabled = !visible.length;
  if (!visible.length) {
    pauseReplay();
    put('live', 'No motion in range');
  } else if (!running) put('live', num(visible.length) + ' samples');
  if (!turn || !visible.length) stopSpin();
  $('spin').disabled = !visible.length;
  hideArt();
  drawArt();
}
function stopSpin() {
  cancelAnimationFrame(spinFrame);
  rotationTime = null;
  $('spin').setAttribute('aria-pressed', 'false');
  put('spin', 'Auto rotate');
}
function spin(now) {
  if (rotationTime) yaw += Math.min(0.1, (now - rotationTime) / 1000) * 0.58;
  rotationTime = now;
  const rect = $('art').getBoundingClientRect();
  if (rect.bottom > 0 && rect.top < innerHeight) {
    drawArt();
    if (cursorPoint) artMarker(cursorPoint);
  }
  spinFrame = requestAnimationFrame(spin);
}
function hideArt() {
  for (const e of $('art').parentElement.querySelectorAll('div')) e.hidden = true;
}
function artPointer(e) {
  if (drag) {
    yaw += (e.clientX - drag.x) * 0.012;
    pitch = Math.max(-1.5, Math.min(1.5, pitch + (e.clientY - drag.y) * 0.01));
    drag = { x: e.clientX, y: e.clientY };
    hideArt();
    drawArt();
    return;
  }
  if (!visible.length || running) return;
  if (artMode === 'radar') return inspectSector(e);
  if (!artProjection) return;
  const { X, Y } = artProjection;
  let near,
    best = Infinity;
  for (const p of visible) {
    const d = (X(p) - e.offsetX) ** 2 + (Y(p) - e.offsetY) ** 2;
    if (d < best) {
      best = d;
      near = p;
    }
  }
  inspect(near, 'art');
  showArtSample(near, e.offsetX, e.offsetY);
}
let sectorData = [];
function inspectSector(e) {
  const cam = camera('radar'),
    cv = $('art'),
    x = e.offsetX - cv.clientWidth * (0.5 + cam.x),
    y = e.offsetY - cv.clientHeight * (0.5 + cam.y);
  const i = (Math.round((Math.atan2(-y, x) * 36) / tau) + 36) % 36,
    s = sectorData[i];
  if (!s) return;
  const tip = cv.parentNode.querySelector('.tip');
  tip.textContent =
    i * 10 +
    '° ± 5° · ' +
    num(fmt(s[0] + s[1] + s[2])) +
    ' counts\nLow / mid / high  ' +
    s.map((v) => num(fmt(v))).join(' / ');
  tip.hidden = false;
  tip.style.left = clamp(e.offsetX + 10, 0, cv.clientWidth - tip.offsetWidth) + 'px';
  tip.style.top = clamp(e.offsetY - 62, 0, cv.clientHeight - tip.offsetHeight) + 'px';
}
function showArtSample(near, px, py) {
  const { X, Y } = artProjection;
  const i = sectionAt(near),
    hz = scale.Omit[i]
      ? 'Excluded window'
      : scale.Rates[i] == null
        ? 'Partial window'
        : num(scale.Rates[i]) + ' Hz';
  const [tip, mark] = $('art').parentElement.querySelectorAll('div');
  tip.textContent =
    sec(near).toFixed(5) +
    ' s · ' +
    hz +
    '\nΔX ' +
    near[3] +
    '   ΔY ' +
    near[4] +
    ' · ' +
    num(fmt(speedValue(near))) +
    ' counts/s';
  if (artMode === 'density') {
    let n = 0;
    for (const p of visible) if (Math.hypot(X(p) - px, Y(p) - py) <= 12) n++;
    tip.textContent += '\n' + num(n) + ' samples within 12 px';
  }
  mark.hidden = tip.hidden = false;
  mark.style.left = X(near) + 'px';
  mark.style.top = Y(near) + 'px';
  tip.style.left = Math.max(0, Math.min(px + 14, $('art').clientWidth - tip.offsetWidth)) + 'px';
  tip.style.top = Math.max(0, py - tip.offsetHeight - 12) + 'px';
}
function upper(rows, time) {
  let a = 0,
    b = rows.length;
  while (a < b) {
    const mid = (a + b) >> 1;
    if (sec(rows[mid]) <= time) a = mid + 1;
    else b = mid;
  }
  return a;
}
function clearTrail() {
  for (const item of particles) item.hidden = true;
}
function trail(p) {
  clearTrail();
  if (reduced.matches || !frames.path.pos || !+$('trailLength').value) return;
  const { X, Y } = frames.path.pos;
  let j = upper(visible, sec(p)) - 1;
  for (let i = 0; i < particles.length; i++) {
    const target = sec(p) - ((i + 1) * Number($('trailLength').value)) / 15000;
    while (j >= 0 && sec(visible[j]) > target) {
      if (visible[j][6]) return;
      j--;
    }
    if (j < 0) return;
    const el = particles[i];
    el.hidden = false;
    el.style.left = X(visible[j]) + 'px';
    el.style.top = Y(visible[j]) + 'px';
  }
}
function pauseReplay() {
  running = false;
  cancelAnimationFrame(playFrame);
  put('play', 'Play');
  put('tPlay', 'Play');
}
function atTime(t) {
  player = t;
  replayFleet(t);
  $('seek').value = t;
  put('clock', t.toFixed(5) + ' / ' + hi.toFixed(5) + ' s');
  const i = upper(visible, t) - 1,
    p = visible[i];
  if (t >= hi) {
    pauseReplay();
    clearHover();
    put('live', scored ? 'Quality ' + r.Quality.toFixed(2) + ' · ' + r.Confidence : 'Score withheld');
    return;
  }
  if (
    !p ||
    t - sec(p) >= 0.05 ||
    (visible[i + 1]?.[6] && t > sec(p)) ||
    gaps.some(([a, b]) => t > a && t < b)
  ) {
    clearHover();
    put('live', 'Gap · No interpolation');
    for (const id of ['rate', 'delta', 'interval']) {
      const f = frames[id];
      if (f.pos) continue;
      const line = f.cv.parentNode.querySelector('.guide');
      line.hidden = false;
      line.style.left = f.X(t) + 'px';
    }
    return;
  }
  inspect(p, 'replay');
  const k = sectionAt(p);
  put(
    'live',
    scale.Omit[k]
      ? 'Excluded window'
      : scale.Rates[k] == null
        ? 'Partial window'
        : num(scale.Rates[k]) + ' Hz · ' + num(fmt(speedValue(p))) + ' counts/s',
  );
}
function advance(now) {
  const dt = (now - previousTime) / 1000;
  previousTime = now;
  atTime(Math.min(hi, player + dt * parseFloat($('speed').value)));
  if (running) playFrame = requestAnimationFrame(advance);
}
function startLab() {
  const cv = $('art');
  for (const button of document.querySelectorAll('[data-art]'))
    button.onclick = () => {
      artMode = button.dataset.art;
      labRender();
    };
  $('space').onchange = labRender;
  $('spin').onclick = () => {
    hideArt();
    if ($('spin').getAttribute('aria-pressed') === 'true') return stopSpin();
    $('spin').setAttribute('aria-pressed', 'true');
    put('spin', 'Pause');
    spinFrame = requestAnimationFrame(spin);
  };
  $('magnify').oninput = () => {
    hideArt();
    drawArt();
  };
  $('home').onclick = () => {
    cameras.delete('helix');
    stopSpin();
    pitch = 0.51;
    yaw = -0.64;
    $('magnify').value = 1;
    drawArt();
  };
  cv.onpointerdown = (e) => {
    if (artMode === 'helix') {
      stopSpin();
      drag = { x: e.clientX, y: e.clientY };
      cv.setPointerCapture(e.pointerId);
    } else artPointer(e);
  };
  cv.onpointermove = artPointer;
  cv.onpointerup = cv.onpointercancel = cv.onlostpointercapture = () => (drag = null);
  cv.onpointerleave = (event) => {
    if (event.pointerType === 'touch' || running) return;
    hideArt();
    clearHover();
  };
  cv.onkeydown = (e) => {
    if (artProjection && e.key === 'Enter' && cursorPoint) {
      pin(cursorPoint);
      return;
    }
    if (
      artProjection &&
      ['ArrowLeft', 'ArrowRight'].includes(e.key) &&
      (artMode !== 'helix' || e.shiftKey)
    ) {
      e.preventDefault();
      const i = visible.indexOf(cursorPoint || nearest(visible, player));
      stepTo(visible[clamp(i + (e.key === 'ArrowLeft' ? -1 : 1), 0, visible.length - 1)], 'art');
      return;
    }
    if (artMode === 'helix' && e.key.startsWith('Arrow')) {
      e.preventDefault();
      stopSpin();
      yaw += e.key === 'ArrowLeft' ? -0.15 : e.key === 'ArrowRight' ? 0.15 : 0;
      pitch = Math.max(
        -1.5,
        Math.min(1.5, pitch + (e.key === 'ArrowUp' ? -0.1 : e.key === 'ArrowDown' ? 0.1 : 0)),
      );
      drawArt();
    }
  };
  $('detailZoom').innerHTML = $('zoom').innerHTML;
  $('detailZoom').onchange = () => {
    $('zoom').value = $('detailZoom').value;
    render();
  };
  $('detailOffset').oninput = () => {
    $('offset').value = $('detailOffset').value;
    schedule();
  };
  const cross = document.createElement('span');
  cross.className = 'cross';
  cross.hidden = true;
  $('delta').parentElement.append(cross);
  for (let i = 0; i < 15; i++) {
    const el = document.createElement('span');
    el.className = 'particle';
    el.hidden = true;
    el.style.opacity = 1 - i / 15;
    $('path').parentNode.append(el);
    particles.push(el);
  }
  $('scope').onchange = () => {
    const xy = $('scope').value === 'xy';
    $('cx').disabled = $('cy').disabled = xy;
    if (xy) $('cx').checked = $('cy').checked = true;
    put('yscale', xy ? 'Equal X / Y scale' : 'Symmetric asinh scale');
    clearHover();
    render();
  };
  for (const id of ['cx', 'cy'])
    $(id).onchange = () => {
      if (!$('cx').checked && !$('cy').checked) $(id === 'cx' ? 'cy' : 'cx').checked = true;
      clearHover();
      render();
    };
  $('pins').onclick = () => {
    const on = $('pins').getAttribute('aria-pressed') === 'true';
    $('pins').setAttribute('aria-pressed', !on);
    $('erase').click();
  };
  $('erase').onclick = () => {
    anchors = [];
    put('measure', 'Use ← / → to step through individual samples.');
    render();
  };
  $('spec').onchange = () => {
    clearHover();
    render();
  };
  $('seek').oninput = () => {
    pauseReplay();
    atTime(+$('seek').value);
  };
  $('play').onclick = () => {
    if (running) return pauseReplay();
    if (player >= hi) player = lo;
    running = true;
    previousTime = performance.now();
    put('play', 'Pause');
    playFrame = requestAnimationFrame(advance);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopSpin();
      pauseReplay();
    }
  });
  reduced.addEventListener('change', () => {
    if (reduced.matches) {
      stopSpin();
      clearTrail();
    }
  });
  detectMedia();
}
