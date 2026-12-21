// Dead-code removal for a GLSL ES 3.00 shader that was put together from a shared library: the sea's eleven fragment programs each include the whole 80,000-character library
// (the far ocean's, the waves, the nodes, the pixel...) although each one calls only part of it, and on Windows (ANGLE's Direct3D 11, FXC) every character the compiler has to read and
// every function it has to translate is build time on the player's machine. stripGlsl keeps what main() reaches by name (functions, global consts and variables, structs), drops the rest,
// and drops the comments. The driver would drop the unused code itself, but only after reading, parsing and translating it; this is done once, in JS, in a few milliseconds.
//
// What it is NOT: a GLSL parser. The library is written in a plain style (top-level functions, consts, uniforms, no preprocessor beyond #version, no function-like macros), and the cut works on
// that: a top-level item ends at `;` or at the `}` that closes a function body (a struct's `};` ends at the `;`), and an item is needed when its name appears as an identifier in a needed
// item. A name that is only in a comment or string does not count (the comments go first). Anything it cannot place (a `#` line, precision, layout, in, out, a uniform block) is kept. If
// the library ever grows a macro this would keep too much, never too little: a macro's name is an identifier like any other, and the items it names stay.
// Importable in Node; nothing runs as it loads. tests/gpu-glsl-strip.test.mjs.

const IDENT = /[A-Za-z_]\w*/g;

/** The source without its comments (a // line, a block comment) and blank lines. A comment's place is kept as one space, so two tokens never join. */
export function stripComments(src) {
  let out = '', i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); out += ' '; i = e < 0 ? n : e + 2; continue; }
    out += c; i++;
  }
  return out.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim() !== '').join('\n');
}

/** The source cut into top-level items: { text, kind: 'directive' | 'function' | 'decl', names: [what it defines] }. */
export function splitItems(src) {
  const items = [];
  const n = src.length;
  let i = 0;
  while (i < n) {
    while (i < n && /\s/.test(src[i])) i++;
    if (i >= n) break;
    if (src[i] === '#') { const e = src.indexOf('\n', i); const end = e < 0 ? n : e; items.push({ text: src.slice(i, end), kind: 'directive', names: [] }); i = end; continue; }
    const start = i;
    let depth = 0, end = -1, sawBrace = false;
    for (; i < n; i++) {
      const c = src[i];
      if (c === '(' || c === '[' || c === '{') { depth++; if (c === '{') sawBrace = true; }
      else if (c === ')' || c === ']') depth--;
      else if (c === '}') {
        depth--;
        if (depth === 0) {
          // a function body ends the item; a struct's or a block's `}` is followed by `;` (or a name, then `;`)
          let j = i + 1;
          while (j < n && /\s/.test(src[j])) j++;
          const head = src.slice(start, src.indexOf('{', start));
          if (/^\s*(struct|uniform|layout|in|out|flat|buffer)\b/.test(head) || /=\s*$/.test(head) || src[j] === ';' || /^\w+\s*[;,\[]/.test(src.slice(j, j + 40))) continue;
          end = i + 1; i = end; break;
        }
      } else if (c === ';' && depth === 0) { end = i + 1; i = end; break; }
    }
    if (end < 0) { items.push({ text: src.slice(start), kind: 'decl', names: [] }); break; }
    const text = src.slice(start, end);
    items.push({ text, kind: sawBrace && /\)\s*\{/.test(text) && !/^\s*(struct|uniform|layout)\b/.test(text) ? 'function' : 'decl', names: [] });
  }
  for (const it of items) it.names = definedNames(it);
  return items;
}

/** What an item defines: a function's name, a struct's, or the names a declaration declares (`const float A = 1.0, B = 2.0;` defines A and B). */
function definedNames(it) {
  const t = it.text;
  if (it.kind === 'directive') return [];
  if (it.kind === 'function') { const m = /([A-Za-z_]\w*)\s*\(/.exec(t); return m ? [m[1]] : []; }
  const s = /^\s*struct\s+([A-Za-z_]\w*)/.exec(t);
  if (s) return [s[1]];
  // a declaration: split at the top-level commas, the first piece's name is the last identifier before its `=` or `[`
  const body = t.replace(/;\s*$/, '');
  const pieces = [];
  let depth = 0, cur = '';
  for (const c of body) {
    if (c === '(' || c === '[' || c === '{') depth++; else if (c === ')' || c === ']' || c === '}') depth--;
    if (c === ',' && depth === 0) { pieces.push(cur); cur = ''; } else cur += c;
  }
  pieces.push(cur);
  const names = [];
  pieces.forEach((p, k) => {
    let head = p;
    const eq = topLevelEq(p);
    if (eq >= 0) head = p.slice(0, eq);
    head = head.replace(/\[[^\]]*\]/g, ' ');
    const ids = head.match(IDENT) || [];
    if (!ids.length) return;
    names.push(k === 0 ? ids[ids.length - 1] : ids[0]);
  });
  return names;
}
function topLevelEq(p) {
  let depth = 0;
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '(' || c === '[' || c === '{') depth++; else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === '=' && depth === 0 && p[i + 1] !== '=') return i;
  }
  return -1;
}

/** Whether an item is always kept: a directive, precision, a layout, an in or out, a uniform block (its members are read through the block, never by name from the items). */
function isRoot(it) {
  if (it.kind === 'directive') return true;
  const t = it.text;
  if (/^\s*precision\b/.test(t)) return true;
  if (/^\s*(layout|flat|smooth|noperspective|centroid|in|out|inout)\b/.test(t)) return true;
  if (/^\s*uniform\s+[A-Za-z_]\w*\s*\{/.test(t)) return true; // (a uniform block: `uniform Sea { ... };`)
  if (it.kind === 'function' && it.names[0] === 'main') return true;
  return false;
}

/**
 * The source with the comments and everything main() does not reach removed. keep: extra names to keep (a uniform or function a caller looks up by name). Unused plain uniforms go too
 * (the driver drops them as inactive: the program is the same); returns the source unchanged if it could not be cut up sanely (no main, or nothing found).
 */
export function stripGlsl(src, keep = []) {
  const text = stripComments(src);
  const items = splitItems(text);
  if (!items.some((it) => it.kind === 'function' && it.names[0] === 'main')) return text;
  const byName = new Map();
  for (const it of items) for (const nm of it.names) { if (!byName.has(nm)) byName.set(nm, []); byName.get(nm).push(it); }
  const need = new Set();
  const queue = [];
  const take = (it) => { if (!need.has(it)) { need.add(it); queue.push(it); } };
  for (const it of items) if (isRoot(it)) take(it);
  for (const nm of keep) for (const it of byName.get(nm) || []) take(it);
  while (queue.length) {
    const it = queue.pop();
    const ids = it.text.match(IDENT) || [];
    for (const id of ids) { const list = byName.get(id); if (list) for (const d of list) take(d); }
  }
  return items.filter((it) => need.has(it)).map((it) => it.text).join('\n');
}

/** Sizes for a report: { before, after, saved } in characters. */
export const stripSizes = (src, stripped) => ({ before: src.length, after: stripped.length, saved: src.length - stripped.length });
