// Older TV browsers (Chromium < 67) cannot even PARSE BigInt literals such as
// `1n`, and terser keeps them. mediabunny (used only by the Player's embedded
// audio-track switching) contains a few. In the nomodule legacy chunks, rewrite
// `1n` to `BigInt(1)` so the bundle parses; BigInt is shimmed below when missing,
// so those code paths fail softly instead of leaving the whole app black.
import { parse } from '@babel/parser';

const BIGINT_SHIM =
  '(function(){if(typeof BigInt==="undefined"){try{window.BigInt=function(){throw new Error("BigInt no disponible en este navegador")};}catch(e){}}})();\n';

export default function legacyBigIntLiterals() {
  return {
    name: 'swiftstv-legacy-bigint-literals',
    apply: 'build',
    enforce: 'post',
    generateBundle(_opts, bundle) {
      for (const file of Object.keys(bundle)) {
        const chunk = bundle[file];
        if (chunk.type !== 'chunk' || !/-legacy-/.test(file)) continue;
        let code = chunk.code;
        const ast = parse(code, { sourceType: 'unambiguous' });
        const hits = [];
        (function walk(node) {
          if (!node || typeof node.type !== 'string') return;
          if (node.type === 'BigIntLiteral') hits.push(node);
          for (const key of Object.keys(node)) {
            if (key === 'loc') continue;
            const v = node[key];
            if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === 'string' && walk(c));
            else if (v && typeof v.type === 'string') walk(v);
          }
        })(ast.program);
        hits.sort((a, b) => b.start - a.start);
        for (const n of hits) {
          code = code.slice(0, n.start) + 'BigInt(' + JSON.stringify(String(n.value)) + ')' + code.slice(n.end);
        }
        if (/polyfills-legacy/.test(file)) code = BIGINT_SHIM + code;
        chunk.code = code;
        if (hits.length) this.info(`${file}: rewrote ${hits.length} BigInt literal(s)`);
      }
    },
  };
}
