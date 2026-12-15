// Optional H.264 encoding via WebCodecs. GIF uses a bundled indexed-color encoder.
// Only the card canvas enters the encoders. No media capture or network APIs.
const avc = {
  codec: 'avc1.42001f',
  width: 720,
  height: 960,
  bitrate: 3500000,
  framerate: 24,
  latencyMode: 'realtime',
  avc: { format: 'avc' },
};
async function detectMedia() {
  const opts = $('format').options;
  opts[2].disabled = true;
  const gif =
    typeof Uint8ClampedArray === 'function' &&
    !!document.createElement('canvas').getContext('2d')?.getImageData;
  const motion = !!points.length && duration > 0;
  opts[1].disabled = !gif || !motion;
  let supported = false;
  try {
    supported = typeof VideoFrame === 'function' && (await VideoEncoder.isConfigSupported(avc)).supported;
  } catch {}
  opts[2].disabled = !supported || !motion;
  put(
    'compat',
    !motion
      ? 'No motion to animate. Choose PNG.'
      : (!supported ? 'MP4 needs an H.264 encoder. Use PNG or GIF. ' : '') +
          (!gif ? 'GIF unavailable. Choose PNG.' : ''),
  );
}
const ascii = (s) => new TextEncoder().encode(s);
const flatten = (...parts) => {
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    bytes.set(p, at);
    at += p.length;
  }
  return bytes;
};
// GIF89a global color table. Reserve exact brand inks and use a 6³ color cube.
function gifWriter(w, h) {
  const le = (n) => [n & 255, n >> 8];
  const chunks = [ascii('GIF89a'), new Uint8Array([...le(w), ...le(h), 247, 0, 0])];
  const table = new Uint8Array(768);
  let j = 0;
  for (let i = 0; i < 216; i++)
    table.set([Math.floor(i / 36) * 51, (Math.floor(i / 6) % 6) * 51, (i % 6) * 51], j++ * 3);
  for (const col of [
    '#060607',
    '#101418',
    '#fff9ed',
    '#d93217',
    '#d2fe31',
    '#241b19',
    '#f9f9f9',
    '#ff9266',
    '#b2bec8',
    '#b2b2b8',
    '#69564e',
    ...hues,
  ]) {
    const v = parseInt(col.slice(1), 16);
    table.set([v >> 16, v >> 8, v], j++ * 3);
  }
  const start = j;
  while (j < 256) {
    const g = fmt((255 * (j - start)) / (255 - start));
    table.set([g, g, g], j++ * 3);
  }
  chunks.push(
    table,
    new Uint8Array([33]),
    new Uint8Array([255, 11]),
    ascii('NETSCAPE2.0'),
    new Uint8Array([3, 1, 0, 0, 0]),
  );
  const cache = new Int16Array(65536).fill(-1);
  function index(r, g, b) {
    const k = (r >> 3) * 2048 + (g >> 2) * 32 + (b >> 3);
    if (cache[k] >= 0) return cache[k];
    let best = Infinity,
      idx = 0;
    for (let i = 0; i < 768; i += 3) {
      const d = (table[i] - r) ** 2 + (table[i + 1] - g) ** 2 + (table[i + 2] - b) ** 2;
      if (d < best) {
        idx = i / 3;
        best = d;
      }
    }
    return (cache[k] = idx);
  }
  function frame(cv, delay) {
    const pixels = cv.getContext('2d').getImageData(0, 0, w, h).data;
    chunks.push(
      new Uint8Array([33, 249, 4, 4, ...le(delay), 0, 0, 44, 0, 0, 0, 0, ...le(w), ...le(h), 0, 8]),
    );
    // GIF LZW writes least-significant bits first. Reset at 12-bit dictionary saturation.
    const packed = new Uint8Array(w * h * 2 + 16),
      dict = new Map();
    let width = 9,
      next = 258,
      buf = 0,
      bits = 0,
      n = 0;
    function emit(code) {
      buf |= code << bits;
      bits += width;
      while (bits >= 8) {
        packed[n++] = buf & 255;
        buf >>>= 8;
        bits -= 8;
      }
      if (next === 1 << width && width < 12) width++;
    }
    emit(256);
    let prefix = index(pixels[0], pixels[1], pixels[2]);
    for (let i = 4; i < pixels.length; i += 4) {
      const k = index(pixels[i], pixels[i + 1], pixels[i + 2]),
        key = prefix * 256 + k;
      const found = dict.get(key);
      if (found !== undefined) {
        prefix = found;
        continue;
      }
      emit(prefix);
      if (next < 4096) dict.set(key, next++);
      else {
        emit(256);
        next = 258;
        width = 9;
        dict.clear();
      }
      prefix = k;
    }
    emit(prefix);
    emit(257);
    if (bits) packed[n++] = buf;
    for (let i = 0; i < n; i += 255)
      chunks.push(new Uint8Array([Math.min(255, n - i)]), packed.slice(i, Math.min(n, i + 255)));
    chunks.push(new Uint8Array([0]));
  }
  return { frame, finish: () => new Blob([...chunks, new Uint8Array([59])], { type: 'image/gif' }) };
}
// Single-track ISO BMFF. One contiguous chunk, constant frame time, no audio or metadata.
function mp4File(samples, description) {
  const u16 = (n) => [n >>> 8, n & 255],
    u32 = (n) => [n >>> 24, (n >>> 16) & 255, ...u16(n & 65535)];
  const zeros = (n) => new Uint8Array(n);
  const box = (name, ...data) => {
    const b = flatten(ascii(name), ...data);
    return flatten(u32(4 + b.length), b);
  };
  const full = (name, ...data) => box(name, zeros(4), ...data);
  const n = samples.length,
    fps = avc.framerate;
  const matrix = flatten(u32(65536), zeros(12), u32(65536), zeros(12), u32(1 << 30));
  const ftyp = box('ftyp', ascii('isom'), u32(512), ascii('isomiso2avc1mp41'));
  const mvhd = full(
    'mvhd',
    zeros(8),
    u32(fps),
    u32(n),
    u32(65536),
    u16(256),
    zeros(10),
    matrix,
    zeros(24),
    u32(2),
  );
  const tkhd = box(
    'tkhd',
    u32(7),
    zeros(8),
    u32(1),
    zeros(4),
    u32(n),
    zeros(16),
    matrix,
    u32(avc.width << 16),
    u32(avc.height << 16),
  );
  const mdhd = full('mdhd', zeros(8), u32(fps), u32(n), u16(0x55c4), zeros(2));
  const hdlr = full('hdlr', zeros(4), ascii('vide'), zeros(12), ascii('VideoHandler\0'));
  const vmhd = box('vmhd', u32(1), zeros(8));
  const dinf = box('dinf', full('dref', u32(1), box('url ', u32(1))));
  const avc1 = box(
    'avc1',
    zeros(6),
    u16(1),
    zeros(16),
    u16(avc.width),
    u16(avc.height),
    u32(72 << 16),
    u32(72 << 16),
    zeros(4),
    u16(1),
    zeros(32),
    u16(24),
    u16(65535),
    box('avcC', description),
  );
  const keys = samples.flatMap((p, i) => (p.key ? [i + 1] : []));
  const stbl = box(
    'stbl',
    full('stsd', u32(1), avc1),
    full('stts', u32(1), u32(n), u32(1)),
    full('stss', u32(keys.length), ...keys.map(u32)),
    full('stsc', u32(1), u32(1), u32(n), u32(1)),
    full('stsz', zeros(4), u32(n), ...samples.map((p) => u32(p.bytes.length))),
    full('stco', u32(1), u32(ftyp.length + 8)),
  );
  const moov = box('moov', mvhd, box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', vmhd, dinf, stbl))));
  return new Blob([ftyp, box('mdat', ...samples.map((p) => p.bytes)), moov], { type: 'video/mp4' });
}
async function encodeMotion(thumb, format) {
  const gif = format === 'GIF',
    fps = gif ? 12 : avc.framerate,
    n = 4 * fps;
  const cv = document.createElement('canvas'),
    samples = [];
  let encoder, description, fail, writer;
  try {
    if (gif) {
      writer = isWide() ? gifWriter(640, 480) : gifWriter(480, 640);
      cv.getContext('2d', { willReadFrequently: true });
    } else {
      encoder = new VideoEncoder({
        output: (chunk, meta) => {
          if (meta?.decoderConfig?.description) description = new Uint8Array(meta.decoderConfig.description);
          const bytes = new Uint8Array(chunk.byteLength);
          chunk.copyTo(bytes);
          samples.push({ bytes, key: chunk.type === 'key', time: chunk.timestamp });
        },
        error: (e) => (fail = e),
      });
      Object.assign(avc, isWide() ? { width: 960, height: 720 } : { width: 720, height: 960 });
      encoder.configure(avc);
    }
    for (let i = 0; i < n; i++) {
      const t = duration * Math.min(1, (i + 1) / (3.5 * fps));
      cardCanvas(thumb, t, gif ? 480 : 720, cv);
      if (gif) writer.frame(cv, fmt(((i + 1) * 100) / fps) - fmt((i * 100) / fps));
      else {
        const frame = new VideoFrame(cv, { timestamp: fmt((1e6 * i) / fps) });
        try {
          encoder.encode(frame, { keyFrame: i % fps === 0 });
        } finally {
          frame.close();
        }
        if (encoder.encodeQueueSize > 6) await encoder.flush();
      }
      if (fail) throw fail;
      if (i % 3 === 0) {
        put('confirm', thumb.className + ' · ' + Math.floor((i * 100) / n) + '%');
        await new Promise((done) => setTimeout(done, 0));
      }
    }
    if (gif) return writer.finish();
    await encoder.flush();
    if (
      fail ||
      !description ||
      samples.length !== n ||
      !samples[0].key ||
      samples.some((s, i) => i && samples[i - 1].time >= s.time)
    )
      throw Error('Invalid H.264 output');
    return mp4File(samples, description);
  } finally {
    if (encoder && encoder.state !== 'closed') encoder.close();
  }
}
