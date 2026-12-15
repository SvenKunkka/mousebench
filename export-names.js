// Only display labels and the selected polling target enter a filename.
// The fixed MouseBench prefix also prevents Windows reserved basenames.
const exportNames = (() => {
  const utf8 = new TextEncoder();
  const size = (s) => utf8.encode(s).length;
  const limit = 180; // Leave room for the download folder and copy suffixes.
  function clean(value) {
    return String(value ?? '')
      .normalize('NFKC')
      .replace(/[\p{Cc}\p{Cf}\p{Cs}<>:"/\\|?*#%]+/gu, '-')
      .replace(/\.{2,}|[\s_-]+/gu, '-')
      .replace(/^[.-]+|[.-]+$/g, '');
  }
  function clip(value, budget) {
    let result = '';
    for (const ch of value) {
      if (size(result + ch) > budget) break;
      result += ch;
    }
    return result.replace(/[.-]+$/g, '');
  }
  function describe(d, model) {
    return {
      labels: [clean(d.meta.brand), clean(model) || clean(d.meta.product), clean(d.meta.connection)].filter(
        Boolean,
      ),
      rate: d.Target > 0 ? d.Target + 'Hz' : '',
      id: clean(d.id) || 'Device',
    };
  }
  function filename(group, kind, ext, model = '') {
    const entries = group.map((d) => describe(d, group.length === 1 ? model : ''));
    const q = group[0].Quality;
    const score = group.length > 1 ? '' : Number.isFinite(q) ? '-Q' + q.toFixed(2) : '-activity';
    const tail = score + '-' + clean(kind) + '.' + ext.toLowerCase();
    // Keep both opponents and their targets even when names are very long.
    // For larger groups, try all products before abbreviating the roster.
    const join = group.length === 2 ? '-vs-' : '__';
    for (let count = Math.min(8, entries.length); count >= Math.min(2, entries.length); count--) {
      const rest = count < entries.length ? '-plus' + (entries.length - count) : '';
      for (const budget of [128, 48, 32, 24, 16, 12, 8]) {
        const names = entries
          .slice(0, count)
          .map(({ labels, rate, id }) =>
            [...labels.map((s) => clip(s, budget)), rate, id].filter(Boolean).join('-'),
          );
        const result = 'MouseBench-v4-' + names.join(join) + rest + tail;
        if (size(result) <= limit) return result;
      }
    }
    // Defensive fallback for future unusually long chart names.
    return 'MouseBench-v4-' + clip(clean(kind), 80) + '.' + ext.toLowerCase();
  }
  function counter() {
    const used = new Set();
    return (name) => {
      const i = name.lastIndexOf('.');
      let result = name,
        copy = 1;
      while (used.has(result.toLowerCase())) result = name.slice(0, i) + '-' + ++copy + name.slice(i);
      used.add(result.toLowerCase());
      return result;
    };
  }
  return { filename, counter };
})();
if (typeof module !== 'undefined') module.exports = exportNames;
