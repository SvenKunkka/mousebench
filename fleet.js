// Local-only archive reader. Never load imported markup, paths or scripts.
const v4 = motionV4,
  decoder = new TextDecoder(),
  encoder = new TextEncoder();
const tones = ['#60c6ff', '#ff984e', '#4ad19c', '#de9bff', '#e5c94e', '#fb80ad', '#92a5ff', '#75dfdc'];
const fields = ['brand', 'product', 'connection', 'firmware', 'cpi'];
const from64 = (s) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
const crcTable = Uint32Array.from({ length: 256 }, (_, v) => {
  for (let i = 0; i < 8; i++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0);
  return v;
});
async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u16 = (i) => view.getUint16(i, true),
    u32 = (i) => view.getUint32(i, true);
  const end = bytes.length - 22;
  if (end < 0 || u32(end) !== 0x06054b50 || u16(end + 10) > 160) throw Error('Invalid archive');
  let k = u32(end + 16),
    files = new Map();
  for (let n = 0; n < u16(end + 10); n++) {
    if (u32(k) !== 0x02014b50) throw Error();
    const name = decoder.decode(bytes.subarray(k + 46, k + 46 + u16(k + 28))),
      i = u32(k + 42),
      method = u16(k + 10),
      size = u32(k + 24),
      length = u32(k + 20),
      crc = u32(k + 16);
    k += 46 + u16(k + 28) + u16(k + 30) + u16(k + 32);
    if (!['raw.csv', 'summary.json', 'analysis.json', 'source.json'].includes(name)) continue;
    if (
      files.has(name) ||
      u32(i) !== 0x04034b50 ||
      ![0, 8].includes(method) ||
      size > (name === 'raw.csv' ? 220e6 : 4e6)
    )
      throw Error();
    const start = i + 30 + u16(i + 26) + u16(i + 28);
    let b = bytes.subarray(start, start + length);
    if (method === 8) {
      const stream = new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      b = new Uint8Array(size);
      let offset = 0;
      for await (const chunk of stream) {
        b.set(chunk, offset);
        offset += chunk.length;
      }
      if (offset !== size) throw Error();
    }
    let hash = 0xffffffff;
    for (const byte of b) hash = (hash >>> 8) ^ crcTable[(hash ^ byte) & 255];
    if (b.length !== size || ~hash >>> 0 !== crc) throw Error('Corrupt recording');
    files.set(name, decoder.decode(b));
  }
  const csv = files.get('raw.csv'),
    source = JSON.parse(files.get('source.json') || files.get('summary.json'));
  const list = v4.parse(csv, source);
  const edits = JSON.parse(files.get('analysis.json') || '[]');
  const run = { csv, source, list };
  for (const d of list) {
    d.run = run;
    const saved = edits.find((x) => x.Device === d.Device);
    if (!saved) continue;
    if (Number.isFinite(saved.saved13)) d.saved13 = saved.saved13;
    if (source.Protocol === 'MB-MOTION-v3' && !saved.Integrity && Number.isFinite(saved.Quality))
      d.saved13 = saved.Quality;
    if (saved.Confirmed && Number.isInteger(saved.Target) && saved.Target > 0 && saved.Target <= 100000)
      v4.score(d, saved.Target);
    for (const f of fields) d.meta[f] = String(saved.meta?.[f] || '').slice(0, 48);
  }
  return run;
}
async function decodeReports(payload) {
  const result = [];
  for (const entry of Array.isArray(payload) ? payload : [payload]) {
    if (result.length >= 3) throw Error();
    result.push(await unzip(from64(entry.Export)));
  }
  if (!result.length) throw Error();
  return result;
}
const nativeRuns = await decodeReports(JSON.parse($('data').textContent)).catch((e) => {
  $('loading').textContent =
    'Cannot read this recording. Use current Edge or Chrome and reopen the original file.';
  throw e;
});
let runs = [...nativeRuns],
  devices = [];
function indexDevices() {
  devices = runs.flatMap((run, i) => {
    run.index = i;

    return run.list;
  });
  devices.forEach((d, i) => {
    d.color = tones[i % tones.length];
    d.index = i;
  });
}
indexDevices();
const deviceName = (d) =>
  (d.run.index >= nativeRuns.length
    ? 'H' + (d.run.index - nativeRuns.length + 1) + ' / '
    : nativeRuns.length > 1
      ? 'R' + (d.run.index + 1) + ' / '
      : '') +
  'D' +
  d.Device;
const qText = (d) => (d.Quality == null ? '—' : d.Quality.toFixed(2));
const nextDownloadName = exportNames.counter();
function exportFile(group, kind, ext, model) {
  return exportNames.filename(
    group.map((d) => ({
      id: deviceName(d),
      meta: d.meta,
      Target: d.Target,
      Quality: d.Quality,
    })),
    kind,
    ext,
    model,
  );
}
function cardGroup() {
  if ($('layout').selectedIndex === 0) return [r];
  return $('layout').selectedIndex === 2 ? devices : [r, devices[+$('rival').value]];
}
function cardFile(design, ext, bundle = false) {
  const layout = ['Solo', 'VS', 'Multi', 'Settings'][$('layout').selectedIndex];
  const art = layout === 'Solo' ? '-' + $('visual').value : '';
  const suffix = bundle ? 'All-' + ext : design;
  return exportFile(cardGroup(), 'Cards-' + layout + art + '-' + suffix, bundle ? 'zip' : ext);
}
const comparable = (d) => d.Status === 'Verified';
const cpi = (d) => (/^\d{1,6}$/.test(d.meta.cpi || '') ? Number(d.meta.cpi) : 0);
function exportRaw() {
  const { list, source, csv } = r.run;
  const analysis = list.map(
    ({
      Device,
      Target,
      Confirmed,
      Quality,
      Performance,
      Status,
      Confidence,
      Grade,
      Original,
      V13,
      saved13,
      Observed,
      Effective,
      integrity: Integrity,
      Legacy,
      Origin,
      Hz,
      Active,
      Motion,
      meta,
      terms,
    }) => ({
      Device,
      Target,
      Confirmed,
      Quality,
      Performance,
      Status,
      Confidence,
      Grade,
      Original,
      V13,
      saved13,
      Observed,
      Effective,
      Integrity,
      Legacy,
      Origin,
      Hz,
      Active,
      Motion,
      meta,
      terms,
    }),
  );
  const files = [],
    add = (name, value) =>
      files.push({
        name,
        bytes: encoder.encode(typeof value === 'string' ? value : JSON.stringify(value, null, 2)),
      });
  integrityFiles(list, add);
  add('raw.csv', csv);
  add('source.json', source);
  add('summary.json', {
    ...source,
    Protocol: v4.protocol,
    Devices: analysis,
    Preview: null,
    SourceProtocol: source.Protocol,
  });
  add('analysis.json', analysis);
  const safe = (v) =>
    '"' +
    String(v || '')
      .replace(/^[\s=+@-]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  add(
    'metadata.csv',
    [
      'device,brand,model,connection,firmware,cpi,target_hz,state',
      ...list.map((d) =>
        [
          'D' + d.Device,
          ...fields.map((f) => safe(d.meta[f])),
          d.Target,
          d.Confirmed ? 'Confirmed' : 'Estimated',
        ].join(','),
      ),
    ].join('\r\n') + '\r\n',
  );
  const grouped = new Map(list.map((d) => ['D' + d.Device, [csv.split(/\r?\n/, 1)[0]]]));
  const deviceColumn = csv.split(/\r?\n/, 1)[0].split(',').indexOf('device');
  for (const line of csv.split(/\r?\n/).slice(1))
    if (line) grouped.get(line.split(',', deviceColumn + 1)[deviceColumn]).push(line);
  for (const [key, lines] of grouped) add(key + '/raw.csv', lines.join('\r\n') + '\r\n');
  downloadBlob(imageZip(files), exportFile(list, 'Round-Raw', 'zip'));
  statusLine(
    'Saved the selected round with all device files, edits and original raw data. Keep this ZIP private.',
  );
}
function selectDevice(d) {
  const same = d.run === r.run;
  pauseReplay();
  stopSpin();
  r = d;
  anchors = [];
  anomaly = [];
  cameras.clear();
  player = same ? lo : 0;
  $('model').value = '';
  put('measure', 'Use ← / → to step through individual samples.');
  refreshSummary();
  rebuildSpeed();
  scale = main;
  if (!same) {
    $('zoom').value = '0';
    $('offset').value = 0;
  }
  setupControls();
  render();
  detectMedia();
}
function setupControls() {
  $('device').replaceChildren(
    ...devices.map((d) => new Option(deviceName(d) + (d.primary ? ' · Primary' : ''), d.index)),
  );
  $('device').value = r.index;
  $('target').value = r.Confirmed ? (v4.standard.includes(r.Target) ? String(r.Target) : 'Custom') : '0';
  $('custom').value = r.Target;
  $('custom').hidden = $('apply').hidden = $('target').value !== 'Custom';
  for (const f of fields) $(f).value = r.meta[f] || '';
  $('timeline').hidden = devices.length === 1;
  $('session').textContent =
    (['Quick Test', 'Multi-Mouse Test', 'Benchmark'].includes(r.run.source.Mode)
      ? r.run.source.Mode
      : 'Legacy replay') +
    ' · ' +
    deviceName(r) +
    ' · MB-MOTION-v4';
  $('original').textContent =
    (r.ident || 'VID / PID unavailable') +
    ' · Initial estimate ' +
    r.Original.Target +
    ' Hz · Initial v4 quality ' +
    (r.Original.Quality?.toFixed(2) ?? '—') +
    ' · 1.3 quality ' +
    oldQuality(r) +
    ' / Performance ' +
    (r.V13.Performance ?? 'N/A') +
    ' · Source ' +
    r.Origin +
    (r.Legacy == null ? '' : ' · Legacy score ' + r.Legacy + ' / 1000 (separate protocol)');
  const dips = r.Dips;
  $('diag').textContent =
    'P1 ' +
    r.P1.toFixed(1) +
    ' Hz · Worst 5% ' +
    r.Tail.toFixed(1) +
    ' Hz · ' +
    pct(r.Coverage) +
    ' coverage · ' +
    dips.length +
    ' dips · ' +
    (dips.length / Math.max(0.001, (r.main.Kept * r.MainMS) / 1000)).toFixed(2) +
    ' / active s · ' +
    (dips.length ? Math.max(...dips.map((x) => x.depth)) * 100 : 0).toFixed(1) +
    '% deepest';
  const weakest = r.main.Rates.map((v, i) => ({ v, i }))
    .filter((x) => !r.main.Omit[x.i])
    .sort((a, b) => a.v - b.v)
    .slice(0, 3);
  $('weak').textContent = scored
    ? 'Lowest retained windows · ' +
      weakest.map(({ v, i }) => ((i * r.MainMS) / 1000).toFixed(3) + ' s / ' + v + ' Hz').join(' · ')
    : 'Too little data for a reliable score.';
  $('losses').replaceChildren(
    ...r.terms.map(([name, w, f]) => {
      const el = document.createElement('span'),
        b = document.createElement('b');
      b.textContent = scored
        ? (w * f).toFixed(2) + ' / ' + w + '   (−' + (w * (1 - f)).toFixed(2) + ')'
        : '—';
      el.append(name, b);
      return el;
    }),
  );
  $('dips').replaceChildren(
    ...dips.map((x) => {
      const b = document.createElement('button');
      b.textContent =
        (x.start / 1000).toFixed(3) +
        ' s · −' +
        pct(x.depth) +
        ' · ' +
        (x.recovered ? x.ms + ' ms to recover' : 'unresolved');
      b.onclick = () => {
        setWindow((x.start - 100) / 1000, (x.ms + 200) / 1000);
        $('rate').scrollIntoView({ block: 'center' });
      };
      return b;
    }),
  );
  $('segments').replaceChildren(
    ...devices.map((d) => {
      const p = document.createElement('p');
      p.textContent =
        deviceName(d) +
        ' · ' +
        d.Motion +
        ' reports · ' +
        d.spans
          .map(
            (s) =>
              timeText(s.start) +
              (s.count === 1 ? ' s isolated' : ' – ' + timeText(s.end) + ' s') +
              ' (' +
              s.count +
              ')',
          )
          .join(' · ');
      return p;
    }),
  );
  const bench = nativeRuns.map((run) => run.list.find((d) => d.primary));
  $('bench').hidden = nativeRuns[0].source.Mode !== 'Benchmark';
  if (!$('bench').hidden) {
    const qs = v4.sorted(bench.filter((d) => d?.Quality != null).map((d) => d.Quality));
    const spread = qs[2] - qs[0];
    $('bench').textContent =
      qs.length !== 3
        ? 'Incomplete benchmark. Repeat three full rounds.'
        : 'Three rounds · Median ' +
          qs[1].toFixed(2) +
          ' · Range ' +
          spread.toFixed(2) +
          ' points · ' +
          (spread > 2 || bench.some((d) => !comparable(d) || d.Target !== bench[0].Target)
            ? 'Retest with consistent settings and motion.'
            : 'Consistent rounds.');
  }
  showIntegrity();
  paintCards();
}
function paintCards() {
  const root = $('cards');
  root.replaceChildren();
  for (const verified of [true, false]) {
    const list = devices.filter((d) => comparable(d) === verified);
    if (!list.length) continue;
    const field = $('sort').value;
    if (verified) list.sort((a, b) => b[field] - a[field]);
    const title = document.createElement('h3');
    title.textContent = verified ? 'Verified · ' + field : 'Other activity · Unranked';
    root.append(title);
    list.forEach((d, i) => {
      const button = document.createElement('button');
      button.style.setProperty('--tone', d.color);
      button.setAttribute('aria-pressed', d === r);
      const b = document.createElement('b'),
        small = document.createElement('small');
      b.textContent = qText(d) + ' ' + d.Grade;
      small.textContent = d.Status + ' · ' + d.Confidence + ' confidence';
      button.append(
        (verified ? '#' + (i + 1) + '  ' : '') + deviceName(d) + '  ' + (d.meta.product || ''),
        b,
        small,
      );
      for (const t of [
        'Zero ' + precise(d.integrity.fullZeroRate) + ' · 1.3 ' + oldQuality(d),
        'Observed ' + hzText(d.Observed) + ' · Effective ' + hzText(d.Effective),
        d.Motion + ' events · ' + (d.Active / 5).toFixed(1) + ' s active',
        d.Quality == null
          ? 'Activity only'
          : fmt(d.Hz) + ' Hz / ' + d.Target + ' ' + (d.Confirmed ? 'confirmed' : 'estimated'),
        d.Quality == null ? '' : pct(d.Stability) + ' stable · P5 ' + fmt(d.P5) + ' · Perf ' + d.Performance,
        d.Legacy == null ? '' : d.Origin + ' original ' + d.Legacy + ' (separate)',
      ]) {
        if (t) {
          const line = document.createElement('small');
          line.textContent = t;
          button.append(line);
        }
      }
      button.onclick = () => {
        selectDevice(d);
        $('switcher').scrollIntoView({ block: 'start' });
      };
      root.append(button);
    });
  }
}
function updateTarget(hz) {
  if (!Number.isInteger(hz) || hz < 0 || hz > 100000) {
    statusLine('Choose a whole target from 1 to 100000 Hz.');
    return;
  }
  v4.score(r, hz);
  if (r.primary && nativeRuns.includes(r.run) && r.run.source.Mode === 'Benchmark')
    for (const run of nativeRuns) {
      const d = run.list.find((x) => x.primary);
      if (d) v4.score(d, hz);
    }
  selectDevice(r);
}
function initFleet() {
  setupControls();
  $('sort').onchange = paintCards;
  $('device').onchange = () => selectDevice(devices[+$('device').value]);
  $('target').onchange = () => {
    const custom = $('target').value === 'Custom';
    $('custom').hidden = $('apply').hidden = !custom;
    if (custom) $('custom').focus();
    else updateTarget(+$('target').value);
  };
  $('apply').onclick = () => updateTarget(Number($('custom').value) || -1);
  for (const f of fields)
    $(f).oninput = () => {
      r.meta[f] = $(f).value;
      paintCards();
      drawOverlay();
    };
  $('choose').onclick = () => $('other').click();
  $('clear').onclick = () => {
    runs = [...nativeRuns];
    indexDevices();
    selectDevice(devices.find((d) => d.primary) || devices[0]);
    $('chosen').textContent = 'No report selected';
    $('comparison').textContent = 'Imported history cleared.';
  };
  $('other').onchange = async () => {
    const files = [...$('other').files];
    $('other').value = '';
    $('clear').disabled = $('choose').disabled = true;
    let count = 0;
    try {
      for (const file of files) {
        if (file.size > 250e6) throw Error();
        let incoming;
        if (/\.zip$/i.test(file.name)) incoming = [await unzip(new Uint8Array(await file.arrayBuffer()))];
        else {
          const text = await file.text(),
            tag = '<script type="application/json" id="data">',
            start = text.indexOf(tag);
          if (start < 0) throw Error();
          incoming = await decodeReports(
            JSON.parse(text.slice(start + tag.length, text.indexOf('</scr' + 'ipt>', start))),
          );
        }
        if (runs.length + incoming.length > 16) throw Error();
        runs.push(...incoming);
        count++;
      }
      $('comparison').textContent = 'Compared using MB-MOTION-v4 only. Earlier scores are shown separately.';
    } catch {
      $('comparison').textContent =
        'Import stopped. Choose a valid MouseBench ZIP or HTML with embedded raw data. Limit 16 rounds.';
    } finally {
      $('clear').disabled = $('choose').disabled = false;
      $('chosen').textContent = count + ' files added';
      indexDevices();
      setupControls();
      render();
    }
  };
  $('units').onchange = $('overlay').onchange = () => drawOverlay();
  document.addEventListener('fullscreenchange', () => {
    $('tFull').textContent = document.fullscreenElement === $('timeline') ? 'Exit fullscreen' : 'Fullscreen';
    schedule();
  });
  $('tPNG').onclick = () => hd('timeline');
  $('oPNG').onclick = () => hd('comparison');
  $('tFull').onclick = async () => {
    const el = $('timeline');
    if (document.fullscreenElement) return document.exitFullscreen();
    if (el.classList.contains('expanded')) el.classList.remove('expanded');
    else
      try {
        await el.requestFullscreen();
      } catch {
        el.classList.add('expanded');
      }
    schedule();
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      $('timeline').classList.remove('expanded');
      schedule();
    }
  });
  $('tPlay').onclick = () => {
    $('play').click();
    $('tPlay').textContent = $('play').textContent;
  };
  $('speed').onchange = () => ($('tSpeed').value = $('speed').value);
  $('tSpeed').onchange = () => ($('speed').value = $('tSpeed').value);
  $('tReset').onclick = () => setWindow(0, duration);
  bindLanes();
}

const timeText = (ns) => (ns / 1e9).toFixed(7).replace(/0+$/, '').replace(/\.$/, '');
let laneDrag = null,
  band = null;
const lanes = $('lanes');
function plotContext(cv, h, hd) {
  const w = hd ? 1600 : cv.clientWidth || 400,
    dpr = hd ? 2.4 : Math.min(2, devicePixelRatio);
  if (!hd) cv.style.height = h + 'px';
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const c = cv.getContext('2d');
  c.scale(dpr, dpr);
  c.fillStyle = colors.bg;
  c.fillRect(0, 0, w, h);
  c.font = (hd ? '18' : '12') + 'px Arial';
  c.textBaseline = 'middle';
  c.fillStyle = colors.fg;
  return { c, w, h };
}
function drawLanes(cv = lanes, hd = false) {
  if (!hd && $('timeline').hidden) return;
  const big = document.fullscreenElement === $('timeline') || $('timeline').classList.contains('expanded');
  const dy = hd ? 66 : big ? Math.max(46, (innerHeight * 0.64) / devices.length) : 34;
  const { c, w, h } = plotContext(cv, dy * devices.length + 46, hd),
    left = hd ? 135 : w < 520 ? 62 : 94,
    right = w - 14;
  const X = (t) => left + ((right - left) * (t - lo)) / (hi - lo);
  const ticks = Math.max(2, Math.floor((right - left) / 120));
  c.textAlign = 'center';
  for (let i = 0; i <= ticks; i++) {
    const t = lo + ((hi - lo) * i) / ticks;
    line(c, X(t), 4, X(t), h - 30, colors.grid);
    c.textAlign = i === ticks ? 'right' : !i ? 'left' : 'center';
    c.fillText(t.toFixed(hi - lo < 0.05 ? 5 : 3) + ' s', X(t), h - 14);
  }
  const edges = [];
  for (const d of devices) for (const s of d.spans) if (s.count > 1) edges.push([s.start, 1], [s.end, -1]);
  let last = 0,
    n = 0;
  for (const [ns, step] of edges.sort((a, b) => a[0] - b[0])) {
    if (n >= 2) {
      c.fillStyle = colors.fg;
      c.globalAlpha = 0.13;
      const x = clamp(X(last / 1e9), left, right);
      c.fillRect(x, 3, clamp(X(ns / 1e9), left, right) - x, h - 32);
      c.globalAlpha = 1;
    }
    n += step;
    last = ns;
  }
  devices.forEach((d, i) => {
    const y = 6 + dy * (i + 0.5);
    c.textAlign = 'left';
    c.fillStyle = colors.fg;
    c.fillText((d === r ? '▸ ' : '') + deviceName(d), 0, y, left - 3);
    line(c, left, y, right, y, colors.grid, 2);
    c.fillStyle = d.color;
    for (const s of d.spans) {
      if (s.end / 1e9 < lo || s.start / 1e9 > hi) continue;
      const x = Math.max(left, X(s.start / 1e9)),
        end = Math.min(right, X(s.end / 1e9));
      if (s.count === 1) dot(c, x, y, 5, d.color);
      else c.fillRect(x, y - dy * 0.21, Math.max(1, end - x), dy * 0.42);
    }
  });
  if (band) {
    c.fillStyle = colors.fg;
    c.globalAlpha = 0.18;
    c.fillRect(band[0], 0, band[1] - band[0], h - 29);
    c.globalAlpha = 1;
  }
  const head = running ? player : (cursor ?? player);
  if (head >= lo && head <= hi) line(c, X(head), 0, X(head), h - 30, colors.fg, 1.4);
  if (!hd) lanes.geometry = { left, right, dy };
}
function bindLanes() {
  function coords(e) {
    const { left, right, dy } = lanes.geometry,
      box = lanes.getBoundingClientRect(),
      x = clamp(e.clientX - box.left, left, right);
    const d = devices[Math.floor((e.clientY - box.top - 6) / dy)];
    const fraction = (x - left) / (right - left);
    return { x, d, fraction, t: lo + fraction * (hi - lo) };
  }
  lanes.onwheel = (e) => {
    e.preventDefault();
    const { t, fraction } = coords(e),
      span = clamp((hi - lo) * Math.exp(e.deltaY * 0.002), 0.001, duration);
    setWindow(t - span * fraction, span);
  };
  lanes.onpointerdown = (e) => {
    pauseReplay();
    lanes.setPointerCapture(e.pointerId);
    laneDrag = { ...coords(e), lo, span: hi - lo, pan: e.shiftKey || $('dragMode').value === 'Pan' };
  };
  lanes.onpointermove = (e) => {
    const { x, d, t, fraction } = coords(e);
    if (laneDrag) {
      if (laneDrag.pan)
        setWindow(laneDrag.lo + (laneDrag.fraction - fraction) * laneDrag.span, laneDrag.span);
      else {
        band = [laneDrag.x, x];
        drawLanes();
      }
      return;
    }
    if (!d) return;
    const s = d.spans.find((s) =>
      s.count === 1
        ? Math.abs(t - s.start / 1e9) < ((hi - lo) * 6) / lanes.clientWidth
        : s.start / 1e9 <= t && s.end / 1e9 >= t,
    );
    put(
      'readLane',
      deviceName(d) +
        ' · ' +
        t.toFixed(5) +
        ' s · ' +
        (s
          ? timeText(s.start) +
            (s.count === 1 ? ' s · isolated' : ' – ' + timeText(s.end) + ' s · ' + s.count + ' reports')
          : 'No motion'),
    );
    if (!running) atTime(t);
  };
  lanes.onpointerup = (e) => {
    if (!laneDrag) return;
    const { x, t } = coords(e),
      start = laneDrag;
    band = laneDrag = null;
    if (Math.abs(x - start.x) < 4 && start.d) {
      selectDevice(start.d);
      atTime(clamp(t, lo, hi));
    } else if (!start.pan) setWindow(Math.min(t, start.t), Math.abs(t - start.t));
  };
  lanes.onpointercancel = () => {
    laneDrag = band = null;
    drawLanes();
  };
}
function hd(which) {
  const cv = document.createElement('canvas');
  if (which === 'timeline') drawLanes(cv, true);
  else drawOverlay(cv, true);
  const metric = $('overlay').value;
  const units = metric === 'Trajectory' ? '-' + $('units').value : '';
  const kind = which === 'timeline' ? 'Timeline' : 'Compare-' + metric + units;
  const name = exportFile(devices, kind, 'png');
  cv.toBlob((blob) => downloadBlob(blob, name));
}
function drawOverlay(cv = $('overlayPlot'), hd = false) {
  if (!(cv instanceof HTMLCanvasElement)) cv = $('overlayPlot');
  const mode = $('overlay').selectedIndex,
    units = $('units').selectedIndex;
  $('units').hidden = mode !== 2;
  const rows = devices.map((d) => ({
    d,
    p:
      lo === 0 && hi >= d.duration / 1e9
        ? d.points
        : d.points.slice(upper(d.points, lo - 1e-10), upper(d.points, hi - 1e-10)),
  }));
  const { c, w, h } = plotContext(
    cv,
    mode === 0 ? Math.max(150, devices.length * 44 + 48) : hd ? 900 : 330,
    hd,
  );
  const left = hd ? 120 : 61,
    right = w - 20,
    top = hd ? 44 : 24,
    bottom = h - 30,
    width = right - left,
    height = bottom - top;
  const X = (t) => left + (width * (t - lo)) / (hi - lo);
  const labels = [
    'Full-run Polling Quality · No rank outside Verified',
    '50 ms bins · Hz',
    'Counts from first visible sample',
    'X above · Y below · counts per event',
    '0–4 ms · 0.1 ms bins, last includes overflow',
    'Full-run component retention · Recovery shown in breakdown',
  ];
  let note = labels[mode];
  function label(str, x, y, align = 'left', max = w) {
    c.textAlign = align;
    c.fillStyle = colors.fg;
    c.fillText(str, x, y, max);
  }
  function stroke(list, color) {
    c.beginPath();
    let open = false;
    for (const item of list) {
      if (!item) {
        open = false;
        continue;
      }
      if (!open || item[2]) c.moveTo(...item.slice(0, 2));
      else c.lineTo(...item.slice(0, 2));
      open = true;
    }
    c.strokeStyle = color;
    c.lineWidth = 1.6;
    c.stroke();
  }
  if (mode === 0) {
    rows.forEach(({ d }, i) => {
      const y = top + i * 44;
      label(deviceName(d), 0, y, 'left', left - 4);
      c.fillStyle = d.color;
      c.fillRect(left, y - 6, ((width - 58) * (d.Quality || 0)) / 100, 12);
      label(qText(d), right, y, 'right');
    });
  } else if (mode === 5) {
    const x = w / 2,
      y = h / 2,
      rad = Math.min(w * 0.265, h * 0.31);
    const point = (i, f) => [
      x + rad * f * Math.sin(i * Math.PI * 0.4),
      y - rad * f * Math.cos(i * Math.PI * 0.4),
    ];
    for (const f of [0.25, 0.5, 0.75, 1])
      stroke(
        Array.from({ length: 6 }, (_, i) => point(i, f)),
        colors.grid,
      );
    ['Target', 'Stability', 'P5', 'Tail', 'Consistency'].forEach((name, i) =>
      label(name, ...point(i, 1.29), 'center', w * 0.26),
    );
    for (const { d } of rows)
      if (d.Quality != null)
        stroke(
          [...d.terms.slice(0, 5), d.terms[0]].map((v, i) => point(i, v[2])),
          d.color,
        );
  } else if (mode === 2) {
    let extent = 1;
    note = [
      'Raw counts',
      'Normalized to each path’s largest excursion',
      'Estimated mm · Only confirmed CPI included',
    ][units];
    const traces = rows.map(({ d, p }) => {
      if (!p.length || (units === 2 && !cpi(d))) return [];
      let max = 1;
      const trace = p.map((q) => {
        const x = q[1] - p[0][1],
          y = q[2] - p[0][2];
        max = Math.max(max, Math.abs(x), Math.abs(y));
        return [x, y, q[6], q[0]];
      });
      const k = [1, 1 / max, 25.4 / cpi(d)][units];
      extent = Math.max(extent, max * k);
      return trace.map(([x, y, g, t]) => [x * k, y * k, g, t]);
    });
    const k = Math.min(width, height) / 2 / extent;
    line(c, w / 2, top, w / 2, bottom, colors.grid);
    line(c, 0, h / 2, w, h / 2, colors.grid);
    traces.forEach((trace, i) => {
      const list = trace.map(([x, y, g]) => [w / 2 + x * k, h / 2 + y * k, g]);
      stroke(list, rows[i].d.color);
      const j = upper(rows[i].p, player) - 1;
      if (list[j] && player - trace[j][3] / 1e9 < 0.05) dot(c, list[j][0], list[j][1], 4, rows[i].d.color);
    });
    label('±' + extent.toFixed(2), 5, 12);
  } else {
    let max = 1;
    for (const row of rows) {
      if (mode === 1) for (const v of row.d.Scales[1].Rates) max = Math.max(max, v);
      if (mode === 3) for (const p of row.p) max = Math.max(max, Math.abs(p[3]), Math.abs(p[4]));
      if (mode === 4) {
        row.hist = Array(40).fill(0);
        for (const p of row.p) if (p[5]) row.hist[Math.min(39, Math.floor(p[5] / 1e5))]++;
        max = Math.max(max, ...row.hist);
      }
    }
    for (let i = 0; i <= 4; i++) {
      const y = top + (height * i) / 4;
      line(c, left, y, right, y, colors.grid);
      label(String(fmt(mode === 3 ? max * [1, 0, -1, 0, -1][i] : max * (1 - i / 4))), left - 6, y, 'right');
    }
    label(mode === 4 ? '0 ms' : lo.toFixed(4) + ' s', left, h - 12);
    label(mode === 4 ? '4+ ms' : hi.toFixed(4) + ' s', right, h - 12, 'right');
    c.save();
    c.beginPath();
    c.rect(left, top, width, height);
    c.clip();
    for (const { d, p, hist } of rows) {
      if (mode === 1) {
        const a = d.Scales[1];
        stroke(
          a.Rates.flatMap((v, i) =>
            a.Omit[i]
              ? [null]
              : [
                  [X(i * 0.05), bottom - (height * v) / max],
                  [X((i + 1) * 0.05), bottom - (height * v) / max],
                ],
          ),
          d.color,
        );
      }
      if (mode === 3)
        for (let axis = 0; axis < 2; axis++)
          stroke(
            p.map((q) => [X(sec(q)), top + height * (0.25 + axis * 0.5 - (q[3 + axis] / max) * 0.24), q[6]]),
            d.color,
          );
      if (mode === 4)
        stroke(
          hist.map((v, i) => [left + (width * i) / 39, bottom - (height * v) / max]),
          d.color,
        );
    }
    if (mode !== 4) line(c, X(player), top, X(player), bottom, colors.fg);
    c.restore();
  }
  if (!hd)
    put(
      'overlayNote',
      note +
        ' · ' +
        rows
          .map(
            ({ d, p }) =>
              deviceName(d) +
              ' ' +
              p.length +
              ' events' +
              (mode === 2 && units === 2 && cpi(d)
                ? ' / ' + ((p.reduce((a, q) => a + distance(q), 0) * 25.4) / cpi(d)).toFixed(1) + ' mm'
                : ''),
          )
          .join(' · '),
    );
  else {
    label(note + ' · MB-MOTION-v4', w / 2, h - 12, 'center', width * 0.65);
    devices.forEach((d, i) => {
      const step = w / devices.length,
        x = i * step;
      c.fillStyle = d.color;
      c.fillRect(x, 4, step - 5, 4);
      label(deviceName(d) + ' · ' + d.Status + ' · ' + d.Confidence, x, 21, 'left', step - 6);
    });
  }
}
function refreshFleet() {
  drawLanes();
  drawOverlay();
}
let lastFrame = -100;
function replayFleet(t) {
  if (running && performance.now() - lastFrame < 45) return;
  lastFrame = performance.now();
  drawLanes();
  const box = $('overlayPlot').getBoundingClientRect();
  if (box.bottom > 0 && box.top < innerHeight && [1, 2, 3].includes($('overlay').selectedIndex))
    drawOverlay();
  moveHead(t);
  $('tPlay').textContent = running && t < hi ? 'Pause' : 'Play';
}

function prepareShare() {
  $('layout').value = 'Solo';
  $('showPerf').checked = $('showMeta').checked = false;
  $('rival').replaceChildren(
    ...devices.filter((d) => d !== r).map((d) => new Option(deviceName(d), d.index)),
  );
  for (const option of [...$('layout').options].slice(1))
    option.disabled = devices.length < 2 || (option.value === 'Multi-device' && devices.length > 8);
  $('rival').hidden = true;
  $('visual').disabled = false;
  $('shareOptions').onchange = () => {
    $('rival').hidden = ![1, 3].includes($('layout').selectedIndex);
    $('visual').disabled = $('layout').value !== 'Solo';
    if (isWide()) $('visual').value = 'integrity';
    refreshCards();
  };
}
function cardInfo(d) {
  return [
    deviceName(d),
    d.Target + ' Hz ' + (d.Confirmed ? 'confirmed' : 'estimated'),
    $('showPerf').checked && d.Performance != null ? 'Performance ' + d.Performance : '',
    $('showMeta').checked
      ? [d.meta.brand, d.meta.product, d.meta.connection, d.meta.firmware, cpi(d) ? cpi(d) + ' CPI' : '']
          .filter(Boolean)
          .join(' ')
      : '',
  ]
    .filter(Boolean)
    .join('  ·  ');
}
function comparisonCard(c, theme, t, palette) {
  const accent = theme === 'A' ? palette.fg : palette.a;
  const group = cardGroup();
  const step = 750 / group.length;
  function print(text, x, y, size, color, max = 636) {
    c.fillStyle = color;
    c.font = 'bold ' + size + 'px ' + (theme === 'C' ? 'Georgia' : 'Arial');
    c.fillText(text, x, y, max);
  }
  if (theme === 'B') {
    c.fillStyle = accent;
    for (let i = 0; i < 10; i++) c.fillRect(518 + 15 * i, 30 + 15 * (i % 2), 15, 15);
  }
  if (theme === 'C') {
    c.fillStyle = accent;
    c.fillRect(40, 76, 620, 3);
  }
  print('MouseBench   /   ' + $('layout').value, 40, 60, 30, accent, theme === 'B' ? 460 : 630);
  print('Polling Quality    /    MB-MOTION-v4    /    Uncalibrated', 40, 102, 21, palette.muted);
  group.forEach((d, i) => {
    const top = 134 + step * i;
    c.fillStyle = theme === 'C' ? accent : d.color;
    c.fillRect(40, top, 6, step - 12);
    print(qText(d), 60, top + step * 0.53, Math.min(126, step * 0.52), accent, 310);
    print(
      d.Status + '   /   ' + d.Confidence + ' confidence',
      390,
      top + step * (group.length <= 4 ? 0.41 : 0.25),
      18,
      palette.fg,
      290,
    );
    print(
      fmt(d.Hz) + ' Hz   ' + d.Grade,
      390,
      top + step * (group.length <= 4 ? 0.61 : 0.52),
      Math.min(32, step * 0.22),
      accent,
      275,
    );
    print(cardInfo(d), 60, top + step * 0.78, 18, palette.fg, 600);
    if (group.length <= 4 && d.points.length) {
      const path = d.points,
        proj = project(path, 252, step * 0.3, 1);
      c.save();
      c.translate(390, top + step * 0.055);
      c.strokeStyle = theme === 'C' ? accent : d.color;
      c.lineWidth = 1.3;
      c.beginPath();
      const end = upper(path, t),
        stride = Math.max(1, Math.floor(path.length / 2000));
      for (let j = 0; j < end; j += stride) {
        const p = path[j];
        if (!j || p[6] || p[0] - path[j - stride][0] >= 5e7) c.moveTo(proj.X(p), proj.Y(p));
        else c.lineTo(proj.X(p), proj.Y(p));
      }
      c.stroke();
      c.restore();
    }
    const x = upper(d.points, t) - 1;
    if (x >= 0 && t - sec(d.points[x]) < 0.05)
      dot(c, 60 + (605 * t) / Math.max(duration, 0.001), top + step * 0.85, 4, d.color);
  });
  print('Motion 1.4   /   ' + designs[theme] + '   /   Windows', 40, 930, 20, palette.muted);
}
