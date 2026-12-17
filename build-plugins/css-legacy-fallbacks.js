// CSS min()/max()/clamp() need Chromium 79+. Older TV browsers (webOS 3-5,
// Tizen 2.4-5) drop those declarations, e.g. the 168px login logo became its
// natural 1024px and pushed the form off screen. For every declaration that
// uses them, emit the same declaration with the function replaced by its
// upper bound (max by its lower bound) right before it. Old engines skip the
// invalid original and keep the fallback; modern browsers apply the original
// that follows, so the modern look is unchanged.
const FUNCS = /\b(min|max|clamp)\(/;

function splitArgs(s) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function findCall(value) {
  const m = FUNCS.exec(value);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0;
  for (let i = open; i < value.length; i++) {
    if (value[i] === '(') depth++;
    else if (value[i] === ')') {
      depth--;
      if (depth === 0) return { name: m[1], start: m.index, end: i + 1, args: splitArgs(value.slice(open + 1, i)) };
    }
  }
  return null;
}

export function fallbackValue(value) {
  let v = value;
  for (let guard = 0; guard < 20; guard++) {
    const call = findCall(v);
    if (!call) break;
    let pick;
    if (call.name === 'clamp') pick = call.args[2] ?? call.args[0];
    else if (call.name === 'min') pick = call.args.find((a) => /^-?[\d.]+px$/.test(a)) ?? call.args[0];
    else pick = call.args.find((a) => /^-?[\d.]+px$/.test(a)) ?? call.args[0];
    v = v.slice(0, call.start) + pick + v.slice(call.end);
  }
  return v;
}

function processBlock(css) {
  // Walk top-level: copy text, and for each declaration with min/max/clamp add a fallback.
  let out = '';
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (ch === '{') {
      // find matching close
      let depth = 1;
      let j = i + 1;
      while (j < css.length && depth > 0) {
        if (css[j] === '{') depth++;
        else if (css[j] === '}') depth--;
        j++;
      }
      const header = out.slice(out.lastIndexOf('}') + 1).trim();
      const inner = css.slice(i + 1, j - 1);
      if (/^@(media|supports|layer|container)/.test(header) || inner.includes('{')) {
        out += '{' + processBlock(inner) + '}';
      } else {
        out += '{' + processDecls(inner) + '}';
      }
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function processDecls(block) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of block) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ';' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  const res = [];
  for (const decl of parts) {
    const idx = decl.indexOf(':');
    if (idx > 0 && FUNCS.test(decl.slice(idx + 1))) {
      const prop = decl.slice(0, idx);
      const val = decl.slice(idx + 1);
      const fb = fallbackValue(val);
      if (fb !== val) {
        const lead = /^\s*/.exec(prop)[0];
        res.push(`${lead}${prop.trim()}: ${fb.trim()}`);
      }
    }
    res.push(decl);
  }
  return res.join(';');
}

export default function cssLegacyFallbacks() {
  return {
    name: 'swiftstv-css-legacy-fallbacks',
    apply: 'build',
    enforce: 'post',
    generateBundle(_opts, bundle) {
      for (const file of Object.keys(bundle)) {
        const asset = bundle[file];
        if (asset.type !== 'asset' || !file.endsWith('.css')) continue;
        const css = typeof asset.source === 'string' ? asset.source : Buffer.from(asset.source).toString('utf8');
        const next = processBlock(css);
        asset.source = next;
        this.info(`${file}: added CSS fallbacks for min()/max()/clamp() (${css.length} -> ${next.length} bytes)`);
      }
    },
  };
}
