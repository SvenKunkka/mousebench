// The overview and viewer share live chart nodes, data, transport and cursors.
// Moving a node keeps its event handlers and avoids copying low-resolution pixels.
const views = {
  path: 'Motion Signature',
  speed: 'Speed Map',
  heat: 'Position heatmap',
  contour: 'ΔX / ΔY contours',
  radar: 'Direction Radar',
  helix: '3D Motion Helix',
  rate: 'Report rate · Hz',
  delta: 'XY Oscilloscope',
  interval: 'Polling Spectrum',
};
const order = Object.keys(views);
const viewer = $('viewer'),
  studio = $('studio');
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const moved = [],
  cameras = new Map();
let active = null,
  originButton,
  scrollOrigin,
  anomaly = [],
  gestureState;
const currentArt = () =>
  artMode === 'density' ? ($('space').value === 'delta' ? 'contour' : 'heat') : artMode;
const canvasID = (key) => (ids.includes(key) ? key : 'art');
const spatial = (key) =>
  !['rate', 'interval', 'delta'].includes(key) || (key === 'delta' && $('scope').value === 'xy');
const camera = (key) => cameras.get(key) || { x: 0, y: 0, z: 1 };
function cameraProjection(proj, w, h, key) {
  if (!key) return proj;
  const { x, y, z } = camera(key);
  return {
    X: (p) => w * (0.5 + x) + (proj.X(p) - w / 2) * z,
    Y: (p) => h * (0.5 + y) + (proj.Y(p) - h / 2) * z,
    scale: (proj.scale || 1) * z,
  };
}
function artMarker(p) {
  if (!artProjection || !p) return;
  const el = $('art').parentNode.querySelector('.marker');
  el.hidden = false;
  el.style.left = artProjection.X(p) + 'px';
  el.style.top = artProjection.Y(p) + 'px';
}
function moveHere(node, target) {
  const place = document.createComment('Chart position');
  node.before(place);
  moved.push(() => place.replaceWith(node));
  $(target).append(node);
}
function restoreNodes() {
  while (moved.length) moved.pop()();
}
function showChart(key, from) {
  if (!active) {
    originButton = from || document.activeElement;
    scrollOrigin = [scrollX, scrollY];
    document.documentElement.style.overflow = 'hidden';
    document.querySelector('main').inert = document.querySelector('.directions').inert = true;
    viewer.hidden = false;
  }
  stopSpin();
  restoreNodes();
  active = key;
  const id = canvasID(key);
  if (id === 'art') {
    artMode = ['heat', 'contour'].includes(key) ? 'density' : key;
    if (artMode === 'density') $('space').value = key === 'heat' ? 'position' : 'delta';
  }
  $('viewport').dataset.id = id;
  $('chartTitle').value = key;
  put('posterTitle', views[key]);
  $('exportOptions').hidden = true;
  $('gesture').options[2].hidden = $('gesture').options[2].disabled = key !== 'helix';
  $('gesture').value = key === 'helix' ? 'rotate' : 'box';
  $('trailControl').hidden = key !== 'path';
  moveHere($(id).parentElement, 'viewport');
  moveHere(document.querySelector('.transport'), 'playback');
  moveHere(document.querySelector('.tools'), 'timeTools');
  if (id === 'rate') moveHere($('scale'), 'localTools');
  if (id === 'delta') {
    moveHere($('scope'), 'localTools');
    for (const k of ['cx', 'cy']) moveHere($(k).parentElement, 'localTools');
  }
  if (id === 'interval') moveHere($('spec'), 'localTools');
  if (key === 'helix') moveHere($('helixControls'), 'localTools');
  for (const k of ['pins', 'erase', 'measure']) moveHere($(k), 'timeTools');
  studio.scrollTop = 0;
  render();
  $(id).focus({ preventScroll: true });
}
function setClean(on) {
  studio.classList.toggle('clean', on);
  $('clean').setAttribute('aria-pressed', on);
  if (active) $(canvasID(active)).focus({ preventScroll: true });
  schedule();
}
function screenState() {
  put(
    'screen',
    document.fullscreenElement || viewer.classList.contains('max') ? 'Exit fullscreen' : 'Fullscreen',
  );
  schedule();
}
async function fullScreen() {
  if (document.fullscreenElement) {
    await document.exitFullscreen();
    return;
  }
  if (viewer.classList.contains('max')) viewer.classList.remove('max');
  else
    try {
      await viewer.requestFullscreen();
    } catch {
      if (active) viewer.classList.add('max');
    }
  screenState();
}
function closeViewer() {
  if (!active) return;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  viewer.classList.remove('max');
  studio.classList.remove('clean');
  $('clean').setAttribute('aria-pressed', false);
  stopSpin();
  restoreNodes();
  active = null;
  viewer.hidden = true;
  document.querySelector('main').inert = document.querySelector('.directions').inert = false;
  document.documentElement.style.overflow = '';
  render();
  screenState();
  originButton?.focus({ preventScroll: true });
  window.scrollTo(...scrollOrigin);
}
function refreshViewer() {
  if (!active) return;
  const canvas = $(canvasID(active));
  canvas.style.touchAction = 'none';
  canvas.style.cursor = $('gesture').value === 'box' ? 'crosshair' : 'grab';
  $('metrics').replaceChildren();
  for (const [label, val] of metricPairs()) {
    const span = document.createElement('span'),
      b = document.createElement('b');
    b.textContent = val;
    span.append(label + ' ', b);
    $('metrics').append(span);
  }
  put(
    'hints',
    active === 'radar'
      ? 'Point at a sector for travel and speed bands.'
      : active === 'helix'
        ? 'Drag to rotate · Shift-drag to pan · Wheel to zoom'
        : active === 'interval'
          ? 'Box an outlier to follow it in XY, rate and path.'
          : spatial(active)
            ? 'Wheel or box to zoom · Shift-drag to pan'
            : 'Wheel or box to zoom · Shift-drag to pan · Double-click axis to reset',
  );
  const selected = anomaly.filter((p) => sec(p) >= lo && sec(p) < hi);
  put(
    'selection',
    selected.length
      ? num(selected.length) + ' selected · ' + (selected[0][5] / 1e6).toFixed(4) + ' ms first'
      : '',
  );
  if (!running && player > lo && player < hi) atTime(player);
}
function metricPairs() {
  return [
    ['Quality', $('score').textContent + ' · ' + r.Status + ' · ' + r.Confidence + ' · v4'],
    ['Sustained', $('hz').textContent + ' Hz'],
    ['Stability', $('stable').textContent],
    ['Samples', num(visible.length)],
    ['Time', lo.toFixed(5) + ' – ' + hi.toFixed(5) + ' s'],
  ];
}
function stepTo(p, id) {
  if (!p) return;
  pauseReplay();
  atTime(sec(p));
  inspect(p, id);
  if (id === 'art') showArtSample(p, artProjection.X(p), artProjection.Y(p));
}
function setWindow(start, span) {
  if (!duration) return render();
  span = clamp(span, Math.min(0.001, duration), duration);
  const sel = $('zoom');
  sel.querySelector('[data-custom]')?.remove();
  const option = Array.from(sel.options).find((o) => Math.abs(Number(o.value) - span) < 1e-10);
  if (span >= duration) sel.value = '0';
  else if (option) sel.value = option.value;
  else {
    const opt = new Option(Number((span * 1000).toFixed(3)) + ' ms', String(span));
    opt.dataset.custom = '';
    sel.add(opt);
    sel.value = opt.value;
  }
  $('detailZoom').innerHTML = sel.innerHTML;
  $('offset').value = span >= duration ? 0 : 1000 * clamp(start / (duration - span), 0, 1);
  render();
}
function zoomAt(key, factor, x, y) {
  const id = canvasID(key),
    cv = $(id);
  if (spatial(key)) {
    const v = camera(key),
      z = clamp(v.z * factor, 0.25, 128),
      k = z / v.z;
    const a = x / cv.clientWidth - 0.5,
      b = y / cv.clientHeight - 0.5;
    cameras.set(key, { x: a + (v.x - a) * k, y: b + (v.y - b) * k, z });
    render();
  } else {
    const f = frames[id],
      pivot = clamp((x - f.l) / f.W, 0, 1);
    const span = clamp((hi - lo) / factor, 0.001, Math.max(0.001, duration));
    setWindow(lo + pivot * (hi - lo - span), span);
  }
}
function resetView(key) {
  cameras.delete(key);
  anomaly = [];
  if (key === 'helix') $('home').click();
  setWindow(0, duration);
}
function dragStart(e, key) {
  if (e.button !== 0 || !e.isPrimary) return;
  const cv = e.currentTarget;
  const mode = e.shiftKey ? 'pan' : active ? $('gesture').value : key === 'helix' ? 'rotate' : 'box';
  if (mode === 'rotate') return;
  if (key === 'helix') {
    stopSpin();
    e.stopImmediatePropagation();
  }
  pauseReplay();
  cv.focus({ preventScroll: true });
  const box = document.createElement('span');
  box.className = 'brush';
  box.hidden = true;
  cv.parentElement.append(box);
  gestureState = {
    key,
    cv,
    mode,
    box,
    x: e.offsetX,
    y: e.offsetY,
    v: camera(key),
    start: lo,
    span: hi - lo,
    pointer: e.pointerId,
  };
  cv.setPointerCapture(e.pointerId);
}
function dragMove(e) {
  const g = gestureState;
  if (!g || g.pointer !== e.pointerId) return;
  const dx = e.offsetX - g.x,
    dy = e.offsetY - g.y;
  if (!g.moved && Math.hypot(dx, dy) < 5) return;
  g.moved = true;
  e.stopImmediatePropagation();
  clearHover();
  if (g.mode === 'pan') {
    if (spatial(g.key)) {
      cameras.set(g.key, { ...g.v, x: g.v.x + dx / g.cv.clientWidth, y: g.v.y + dy / g.cv.clientHeight });
      schedule();
    } else setWindow(g.start - (dx * g.span) / frames[g.cv.id].W, g.span);
  } else {
    const both = spatial(g.key) || g.key === 'interval';
    g.box.hidden = false;
    Object.assign(g.box.style, {
      left: Math.min(g.x, e.offsetX) + 'px',
      top: both ? Math.min(g.y, e.offsetY) + 'px' : '0',
      width: Math.abs(dx) + 'px',
      height: both ? Math.abs(dy) + 'px' : '100%',
    });
  }
}
function dragEnd(e) {
  const g = gestureState;
  if (!g || g.pointer !== e.pointerId) return;
  gestureState = null;
  g.box.remove();
  if (e.type !== 'pointerup') return;
  if (!g.moved) {
    if (cursorPoint && g.key !== 'radar' && (active || g.key === 'delta')) pin(cursorPoint);
    return;
  }
  if (g.mode !== 'box') return;
  const x1 = Math.min(g.x, e.offsetX),
    x2 = Math.max(g.x, e.offsetX);
  const y1 = Math.min(g.y, e.offsetY),
    y2 = Math.max(g.y, e.offsetY);
  if (spatial(g.key)) {
    const w = g.cv.clientWidth,
      h = g.cv.clientHeight,
      v = g.v;
    const z = clamp(v.z / Math.max((x2 - x1) / w, (y2 - y1) / h), 0.25, 128);
    cameras.set(g.key, {
      x: ((v.x + 0.5 - (x1 + x2) / (2 * w)) * z) / v.z,
      y: ((v.y + 0.5 - (y1 + y2) / (2 * h)) * z) / v.z,
      z,
    });
    render();
    return;
  }
  const f = frames[g.key],
    time = (x) => g.start + g.span * clamp((x - f.l) / f.W, 0, 1);
  if (x2 - x1 < 4) return;
  const a = time(x1),
    b = time(x2);
  if (g.key === 'interval') {
    anomaly = valid.filter(
      (p) => sec(p) >= a && sec(p) < b && (y2 - y1 < 5 || (f.Y(p[5] / 1e6) >= y1 && f.Y(p[5] / 1e6) <= y2)),
    );
    if (anomaly.length) player = sec(anomaly[0]);
  }
  setWindow(a, b - a);
}
let lastTarget, repeated;
function bindChart(cv) {
  const key = () => (cv.id === 'art' ? currentArt() : cv.id);
  cv.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      zoomAt(
        key(),
        Math.exp(-clamp(e.deltaY * (e.deltaMode ? 16 : 1), -300, 300) * 0.003),
        e.offsetX,
        e.offsetY,
      );
    },
    { passive: false },
  );
  cv.addEventListener('dblclick', (e) => {
    if (!repeated) return;
    const f = frames[cv.id];
    if (!spatial(key()) && (e.offsetX <= f.l || e.offsetY >= f.b)) return resetView(key());
    if (studio.classList.contains('clean')) return setClean(false);
    if (!active) showChart(key(), cv);
    fullScreen();
  });
  cv.addEventListener('pointerdown', (e) => dragStart(e, key()), true);
  cv.addEventListener('pointermove', dragMove, true);
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    cv.addEventListener(event, dragEnd, true);
  const toolbar = document.createElement('span');
  toolbar.className = 'icons';
  const heading =
    cv.id === 'art'
      ? document.querySelector('#lab .heading')
      : cv.closest('section').querySelector('.heading');
  for (const [name, path] of [
    ['Download chart', 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5'],
    ['Expand chart', 'M4 10V4h6m4 0h6v6M4 14v6h6m4 0h6v-6'],
  ]) {
    const b = document.createElement('button');
    b.title = name;
    b.setAttribute('aria-label', name + ' · ' + heading.querySelector('h2').textContent);
    b.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
      path +
      '"/></svg>';
    b.onclick = () => {
      showChart(key(), b);
      if (name.startsWith('Download')) $('exportChart').click();
    };
    toolbar.append(b);
  }
  heading.append(toolbar);
}
function viewerKeys(e) {
  if (
    !active &&
    !$('share').open &&
    e.code === 'Space' &&
    !e.target.matches('button,input,select,summary')
  ) {
    e.preventDefault();
    if (!e.repeat) $('play').click();
    return;
  }
  if (!active) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (document.fullscreenElement || viewer.classList.contains('max')) fullScreen();
    else if (studio.classList.contains('clean')) setClean(false);
    else if (!$('exportOptions').hidden) $('exportOptions').hidden = true;
    else closeViewer();
    return;
  }
  if (e.key === 'Tab') {
    const items = [...studio.querySelectorAll('button,select,input,canvas')].filter(
      (el) => el.offsetWidth && !el.disabled,
    );
    const a = items[0],
      b = items.at(-1);
    if (e.shiftKey && e.target === a) {
      e.preventDefault();
      b.focus();
    }
    if (!e.shiftKey && e.target === b) {
      e.preventDefault();
      a.focus();
    }
  }
  if (e.target.matches('input:not([type=range]),select,button:not(#play)')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) $('play').click();
  }
  if (e.key === 'PageUp' || e.key === 'PageDown') {
    e.preventDefault();
    $(e.key === 'PageUp' ? 'previous' : 'next').click();
  }
}
function startViewer() {
  // Touch browsers can dispatch dblclick after two taps on different, scrolled charts.
  document.addEventListener(
    'pointerdown',
    (e) => {
      repeated = e.target === lastTarget;
      lastTarget = e.target;
    },
    true,
  );
  for (const id of [...ids, 'art']) bindChart($(id));
  for (const k of order) $('chartTitle').add(new Option(views[k], k));
  $('chartTitle').onchange = (e) => showChart(e.target.value);
  $('previous').onclick = () => showChart(order.at(order.indexOf(active) - 1));
  $('next').onclick = () => showChart(order[(order.indexOf(active) + 1) % order.length]);
  $('dismiss').onclick = closeViewer;
  viewer.onclick = (e) => {
    if (e.target === viewer) closeViewer();
  };
  $('model').oninput = (e) => put('modelName', e.target.value.trim());
  $('clean').title = 'Double-click the chart or press Esc to restore controls';
  $('clean').onclick = () => setClean(!studio.classList.contains('clean'));
  $('exportChart').onclick = () => {
    $('exportOptions').hidden = !$('exportOptions').hidden;
    put('imageState', '');
    schedule();
  };
  $('savePlot').onclick = exportPlot;
  $('screen').onclick = fullScreen;
  $('resetAll').onclick = () => {
    cameras.clear();
    resetView('helix');
  };
  $('resetView').onclick = () => resetView(active);
  $('gesture').onchange = refreshViewer;
  $('trailLength').onchange = () => {
    clearTrail();
    if (player >= lo) atTime(player);
  };
  for (const [k, factor] of [
    ['plus', 2],
    ['minus', 0.5],
  ])
    $(k).onclick = () => {
      const id = canvasID(active),
        cv = $(id);
      zoomAt(
        active,
        factor,
        spatial(active) ? cv.clientWidth / 2 : frames[id].l + frames[id].W / 2,
        cv.clientHeight / 2,
      );
    };
  document.addEventListener('fullscreenchange', screenState);
  document.addEventListener('keydown', viewerKeys);
  new ResizeObserver(schedule).observe($('viewport'));
}
// Mark the same recorded events on every linked plot, including omitted bins.
function highlights(id, f) {
  if (!f) return;
  const { c, pos, X, Y, u, b, w, h } = f;
  if (!visible.length || (!pos && !Y && id !== 'rate')) return;
  c.save();
  c.beginPath();
  c.rect(0, 0, w, h);
  c.clip();
  function mark(p, label) {
    if (sec(p) < lo || sec(p) >= hi) return;
    const x = pos ? pos.X(p) : X(sec(p)),
      index = sectionAt(p);
    const ys = pos
      ? [pos.Y(p)]
      : id === 'rate'
        ? [Y && !scale.Omit[index] && scale.Rates[index] != null ? Y(scale.Rates[index]) : b]
        : id === 'delta'
          ? [3, 4].filter((j) => $(j === 3 ? 'cx' : 'cy').checked).map((j) => Y(p[j], j))
          : p[5]
            ? [Y(p[5] / 1e6)]
            : [];
    const ink = style === 'C' && id !== 'path' ? '#174998' : '#ffae49';
    if (label && !pos) line(c, x, u, x, b, ink, 1.3);
    for (const y of ys) {
      c.strokeStyle = ink;
      c.lineWidth = 1.6;
      c.beginPath();
      c.arc(x, y, label ? 5 : 3, 0, tau);
      c.stroke();
      if (label) text(c, label, clamp(x + 6, 5, w - 14), clamp(y - 6, 14, h - 4), ink);
    }
  }
  for (const p of anomaly) mark(p);
  if ($('pins').getAttribute('aria-pressed') === 'true') anchors.forEach((p, i) => mark(p, i ? 'B' : 'A'));
  c.restore();
}
function plotImage() {
  const [width, height] = $('ratio').value.split('x').map(Number);
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = height;
  const c = cv.getContext('2d'),
    unit = width > height ? 3 : 2.5,
    W = width / unit,
    H = height / unit;
  c.scale(unit, unit);
  c.fillStyle = colors.bg;
  c.fillRect(0, 0, W, H);
  const pad = 42,
    wide = W > H;
  function label(s, x, y, size, ink = colors.fg, bold = 500, max = W - 2 * pad) {
    c.fillStyle = ink;
    c.font = bold + ' ' + size + 'px "Segoe UI", Arial, sans-serif';
    c.fillText(s, x, y, max);
  }
  label('MouseBench   /   Motion 1.4   /   ' + deviceName(r), pad, 53, 22, colors.muted, 600);
  const model = $('model').value.trim();
  if (model) {
    c.textAlign = 'right';
    label(model, W - pad, 53, 21, colors.fg, 600, W * 0.5);
    c.textAlign = 'left';
  }
  const title = views[active];
  c.font = style === 'C' ? 'italic bold 44px Georgia' : 'bold 42px "Segoe UI", Arial';
  c.fillStyle = colors.fg;
  c.fillText(title, pad, 116, W - 2 * pad);
  const pairs = metricPairs().slice(0, 4);
  pairs.forEach(([key, val], i) => {
    const x = pad + ((W - 2 * pad) * i) / 4;
    label(key, x, 158, 16, colors.muted);
    label(val, x, 191, wide ? 28 : 24, colors.fg, 650, (W - 2 * pad) / 4 - 5);
  });
  const w = W - pad * 2,
    h = H - 292;
  c.save();
  c.translate(pad, 216);
  c.beginPath();
  c.rect(0, 0, w, h);
  c.clip();
  c.fillStyle = style === 'C' && active === 'path' ? colors.a : colors.plate;
  c.fillRect(0, 0, w, h);
  paper = { w, h, c };
  try {
    const id = canvasID(active);
    if (id === 'art') {
      const pos = renderVisual(c, artMode, w, h, style);
      if (pos) paper.frame = { c, pos, w, h };
    } else ({ rate: wave, delta: movement, path: trajectory, interval: intervals })[id]();
    const f = paper.frame;
    highlights(id, f);
    if (
      active === 'path' &&
      f?.pos &&
      player > lo &&
      player < hi &&
      ![...gaps, ...short].some(([a, b]) => a < player && player < b)
    ) {
      const trail = +$('trailLength').value / 1000;
      const last = upper(visible, player) - 1;
      for (let j = last; trail && j >= 0; j--) {
        const p = visible[j],
          age = player - sec(p);
        if (age > trail || (j === last && age >= 0.05)) break;
        c.globalAlpha = 1 - age / trail;
        dot(c, f.pos.X(p), f.pos.Y(p), j === last ? 6 : 2.8, style === 'C' ? '#fff' : colors.a);
        if (p[6]) break;
      }
    }
  } finally {
    paper = null;
    c.restore();
  }
  const caption = {
    path: 'Equal X / Y scale · counts',
    speed: '0 – ' + num(fmt(peakSpeed)) + ' counts/s',
    heat: 'Position density · log scale',
    contour: 'ΔX / ΔY density · log scale',
    radar: '10° sectors · travel in counts',
    helix: 'Time on Z · position in counts',
    rate: scale.MS + ' ms windows',
    delta: $('scope').selectedOptions[0].text + ' · counts / event',
    interval: 'Individual intervals · ms · log scale',
  };
  label(caption[active], pad, H - 33, 17, colors.muted, 500, W * 0.46);
  c.textAlign = 'right';
  label(metricPairs().at(-1)[1], W - pad, H - 33, 17, colors.muted, 500, W * 0.4);
  return cv;
}
async function exportPlot() {
  const button = $('savePlot');
  button.disabled = true;
  put('imageState', 'Rendering…');
  try {
    const view = active === 'delta' ? $('scope').value : active === 'interval' ? $('spec').value : '';
    const kind = ['Chart', designs[style], active, view, $('ratio').value].filter(Boolean).join('-');
    const name = exportFile([r], kind, 'png', $('model').value);
    const canvas = plotImage();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error();
    downloadBlob(blob, name);
    put('imageState', 'PNG ready');
  } catch {
    put('imageState', 'PNG failed. Try again in Edge or Chrome.');
  } finally {
    button.disabled = false;
  }
}
