// A static look at a GLSL ES 3.00 shader for what makes Microsoft's FXC (the compiler under ANGLE's Direct3D 11 backend, Chrome's and Electron's default on Windows) slow:
// docs/engine/d3d-shaders.md. Pure: importable in Node, used by tools/shader-audit.mjs and tests/d3d-shader-budget.test.mjs.
//
// FXC has no real function calls (every call is inlined at its call site) and unrolls a loop whose count it can see. So the work it does grows with the code a shader becomes once every call is
// put in place and every countable loop written out, not with the source's length. auditGlsl estimates that:
//   - functions: each top-level function's body and the calls it makes; `inlined` is the size of main() with every call replaced by the callee's own inlined size (memoized; recursion is not GLSL);
//   - loops: every for/while/do, its nesting depth, and its count where FXC could see it: `for (int i = A; i < B; i++)` with A and B literals, consts or #defines (a bound with uNoUnroll, a
//     uniform, a variable is unknown: FXC keeps it a loop). `unrolled` is `inlined` with each countable loop's body counted count times (what FXC writes out if it unrolls everything);
//   - texture calls with an implicit derivative (texture, textureProj, texture with bias; not textureLod/texelFetch/textureGrad) inside loops: on D3D, ANGLE marks those loops [loop] and turns
//     the fetch into a level-0 one, and FXC's fallbacks there are slow;
//   - dynamic indexing: `name[expr]` with a non-constant index into a local array (FXC's indexable temporaries, the slowest kind of register) or a uniform array.
// The sizes are in characters of code with comments and runs of spaces taken out ("code characters"), a rough measure of instructions.

/** The source with comments taken out and runs of white space made one space (the preprocessor lines kept, each on its own line). */
export function codeOf(src) {
  return String(src).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

/** The #define NAME value and `const int NAME = value;` numbers of a source: { NAME: number }. */
export function constantsOf(code) {
  const c = {};
  for (const m of code.matchAll(/^#define\s+(\w+)\s+\(?\s*(-?\d+(?:\.\d*)?)\s*\)?\s*$/gm)) c[m[1]] = Number(m[2]);
  for (const m of code.matchAll(/\bconst\s+(?:highp\s+|mediump\s+|lowp\s+)?(?:int|uint|float)\s+(\w+)\s*=\s*(-?\d+(?:\.\d*)?)u?\s*;/g)) c[m[1]] = Number(m[2]);
  return c;
}

/** The index of the brace that closes the one at `open` (code[open] === '{'), or -1. */
function closeOf(code, open) {
  let d = 0;
  for (let i = open; i < code.length; i++) { const ch = code[i]; if (ch === '{') d++; else if (ch === '}') { d--; if (!d) return i; } }
  return -1;
}
/** The index of the parenthesis that closes the one at `open`, or -1. */
function closeParen(code, open) {
  let d = 0;
  for (let i = open; i < code.length; i++) { const ch = code[i]; if (ch === '(') d++; else if (ch === ')') { d--; if (!d) return i; } }
  return -1;
}
/** The end (exclusive) of the statement or block starting at i (after a loop's header). */
function statementEnd(code, i) {
  while (i < code.length && /\s/.test(code[i])) i++;
  if (code[i] === '{') return closeOf(code, i) + 1;
  // (a single statement: up to its `;` at depth 0; a nested loop or if is taken as its own statement)
  const m = /^(for|while|if)\s*\(/.exec(code.slice(i, i + 8));
  if (m) { const p = code.indexOf('(', i); const e = closeParen(code, p); let end = statementEnd(code, e + 1); if (m[1] === 'if') { const rest = code.slice(end).match(/^\s*else\b/); if (rest) end = statementEnd(code, end + rest[0].length); } return end; }
  if (code.slice(i, i + 2) === 'do') { const e = statementEnd(code, i + 2); const w = code.indexOf(';', e); return w + 1; }
  let d = 0;
  for (let j = i; j < code.length; j++) { const ch = code[j]; if (ch === '(' || ch === '{') d++; else if (ch === ')' || ch === '}') d--; else if (ch === ';' && d === 0) return j + 1; }
  return code.length;
}

const KEYWORDS = new Set(['if', 'for', 'while', 'do', 'return', 'switch', 'else', 'vec2', 'vec3', 'vec4', 'ivec2', 'ivec3', 'ivec4', 'uvec2', 'uvec3', 'uvec4', 'bvec2', 'bvec3', 'bvec4', 'mat2', 'mat3', 'mat4', 'float', 'int', 'uint', 'bool', 'layout']);

/** The top-level functions of the code: [{ name, start, bodyStart, end, body }] (an overloaded name keeps each; calls are matched by name). */
export function functionsOf(code) {
  const out = [];
  const re = /(?:^|[;}\n])\s*((?:(?:highp|mediump|lowp|flat|smooth)\s+)*\w+)\s+(\w+)\s*\(/g;
  let m;
  while ((m = re.exec(code))) {
    const name = m[2], type = m[1].split(/\s+/).pop();
    if (KEYWORDS.has(name) || type === 'return' || type === 'else' || type === 'uniform' || type === 'in' || type === 'out') continue;
    const p = code.indexOf('(', m.index + m[0].length - 1), e = closeParen(code, p);
    if (e < 0) continue;
    const after = code.slice(e + 1).match(/^\s*\{/);
    if (!after) continue; // (a prototype, or a call)
    // (only at depth 0: count braces before)
    let d = 0; for (let i = 0; i < m.index; i++) { if (code[i] === '{') d++; else if (code[i] === '}') d--; }
    if (d !== 0) continue;
    const bodyStart = e + 1 + after[0].length - 1, end = closeOf(code, bodyStart);
    if (end < 0) continue;
    out.push({ name, start: m.index, bodyStart, end: end + 1, body: code.slice(bodyStart, end + 1) });
    re.lastIndex = end + 1;
  }
  return out;
}

/** The loops in a stretch of code (a function's body): [{ at, end, header, bodyStart, kind, count (null: unknown to FXC), depth }]. */
export function loopsOf(body, consts = {}) {
  const loops = [];
  const val = (s) => { const t = s.trim().replace(/^\(|\)$/g, '').trim(); if (/^-?\d+(\.\d*)?u?$/.test(t)) return parseFloat(t); if (t in consts) return consts[t]; return null; };
  const re = /\b(for|while|do)\b\s*(\(|\{)/g;
  let m;
  while ((m = re.exec(body))) {
    const kind = m[1], at = m.index;
    let header = '', bodyStart, end;
    if (kind === 'do') { bodyStart = body.indexOf('{', at); end = closeOf(body, bodyStart) + 1; const w = /^\s*while\s*\(/.exec(body.slice(end)); if (w) { const p = end + w[0].length - 1; header = body.slice(p + 1, closeParen(body, p)); } }
    else { const p = body.indexOf('(', at), e = closeParen(body, p); header = body.slice(p + 1, e); bodyStart = e + 1; end = statementEnd(body, e + 1); }
    let count = null;
    if (kind === 'for') {
      // (a condition with && whose one side is the counter against a constant: FXC can count it too, and unroll the loop with the other side as a break: `i < 4 && ok`)
      const parts = header.split(';');
      if (parts.length === 3 && /&&/.test(parts[1]) && !/\|\|/.test(parts[1])) {
        const v = (/^\s*int\s+(\w+)/.exec(parts[0]) || [])[1];
        const side = v && parts[1].split('&&').map((x) => x.trim().replace(/^\(+|\)+$/g, '')).find((x) => new RegExp(`^${v}\\s*(<=|<|>=|>)\\s*[^<>=]+$`).test(x) && val(x.replace(new RegExp(`^${v}\\s*(<=|<|>=|>)`), '')) !== null);
        if (side) header = `${parts[0]}; ${side}; ${parts[2]}`;
      }
      const f = /^\s*int\s+(\w+)\s*=\s*([^;]+);\s*\1\s*(<=|<|>=|>)\s*([^;]+);\s*(\+\+\1|\1\+\+|--\1|\1--|\1\s*\+=\s*(\w+)|\1\s*-=\s*(\w+))\s*$/.exec(header);
      if (f) {
        const a = val(f[2]), b = val(f[4]);
        const step = f[6] ? val(f[6]) : f[7] ? val(f[7]) : 1;
        if (a !== null && b !== null && step) count = Math.max(0, Math.ceil((Math.abs(b - a) + (f[3].length === 2 ? 1 : 0)) / Math.abs(step)));
      }
    }
    loops.push({ at, end, header, bodyStart, kind, count });
  }
  for (const l of loops) l.depth = loops.filter((o) => o.at < l.at && o.end >= l.end).length + 1;
  return loops;
}

const DERIV_TEX = /\b(texture|textureProj|textureOffset|textureProjOffset)\s*\(/g;

/**
 * The audit of one shader source: { chars (code characters), functions, loops: [{ fn, kind, count, depth, header }], countable (loops FXC can count), maxCount (the biggest countable count), nestedCountable
 * (countable loops inside countable loops: their product), inlined, unrolled, texInLoops, dynIndex: [{ fn, name, local }], nestedBreak }.
 */
export function auditGlsl(src) {
  const code = codeOf(src), consts = constantsOf(code), fns = functionsOf(code);
  const byName = new Map();
  for (const f of fns) { if (!byName.has(f.name)) byName.set(f.name, []); byName.get(f.name).push(f); }
  const names = [...byName.keys()];
  const callRe = names.length ? new RegExp(`\\b(${names.map((n) => n.replace(/\W/g, '')).join('|')})\\s*\\(`, 'g') : null;
  const memoI = new Map(), memoU = new Map();
  const loops = [], texInLoops = [], dynIndex = [];
  let nestedBreak = false;
  // (each function's loops, once)
  const fnLoops = new Map();
  for (const f of fns) {
    const ls = loopsOf(f.body, consts);
    fnLoops.set(f, ls);
    for (const l of ls) {
      loops.push({ fn: f.name, kind: l.kind, count: l.count, depth: l.depth, header: l.header.slice(0, 80) });
      const lb = f.body.slice(l.bodyStart, l.end);
      for (const t of lb.matchAll(DERIV_TEX)) texInLoops.push({ fn: f.name, call: t[1] });
      // (a break straight in this loop, while it is inside another loop of the same function: ANGLE's ANGLE_USES_NESTED_BREAK)
      if (l.depth > 1 && /\bbreak\s*;/.test(lb)) nestedBreak = true;
    }
    // (dynamic indexing: name[ expr ] where expr is not a literal or a constant)
    const locals = new Set([...f.body.matchAll(/\b(?:float|int|uint|vec[234]|ivec[234]|uvec[234]|mat[234])\s+(\w+)\s*\[/g)].map((x) => x[1]));
    for (const ix of f.body.matchAll(/\b(\w+)\s*\[\s*([^\]\[]+?)\s*\]/g)) {
      const e = ix[2];
      if (/^\d+u?$/.test(e) || e in consts || /^[A-Z_][A-Z0-9_]*$/.test(e)) continue;
      if (/^(float|int|uint|vec[234]|ivec[234]|uvec[234]|mat[234])$/.test(ix[1])) continue; // (an array constructor's size)
      dynIndex.push({ fn: f.name, name: ix[1], local: locals.has(ix[1]) });
    }
  }
  /** The size of a function (by name: an overloaded name counts its biggest body) with its calls put in; unroll: each countable loop's body counted count times too. */
  const sizeOf = (name, unroll, stack = new Set()) => {
    const memo = unroll ? memoU : memoI;
    if (memo.has(name)) return memo.get(name);
    if (stack.has(name)) return 0; // (recursion is not GLSL: a name matched twice by accident)
    stack.add(name);
    let best = 0;
    for (const f of byName.get(name)) {
      const body = f.body, ls = unroll ? fnLoops.get(f).filter((l) => l.count) : [];
      const factorAt = (i) => { let k = 1; for (const l of ls) if (i >= l.bodyStart && i < l.end) k *= Math.max(1, l.count); return k; };
      // (the body's own characters, each counted by the loops around it; then each call, the callee's size by the loops around the call)
      let total = 0;
      if (ls.length) { for (let i = 0; i < body.length; i++) total += factorAt(i); } else total = body.length;
      if (callRe) {
        callRe.lastIndex = 0;
        for (const m of body.matchAll(callRe)) if (m.index > 0 && byName.has(m[1]) && m[1] !== name) total += sizeOf(m[1], unroll, stack) * factorAt(m.index);
      }
      best = Math.max(best, total);
    }
    stack.delete(name);
    memo.set(name, best);
    return best;
  };
  /** The deepest loop nesting a function reaches with its calls put in (FXC builds nested loops many times slower than one loop of the same work): { depth, chain: the functions down to it }. */
  const memoD = new Map();
  const depthOf = (name, stack = new Set()) => {
    if (memoD.has(name)) return memoD.get(name);
    if (stack.has(name)) return { depth: 0, chain: [] };
    stack.add(name);
    let best = { depth: 0, chain: [name] };
    for (const f of byName.get(name)) {
      const ls = fnLoops.get(f), at = (i) => ls.filter((l) => i >= l.bodyStart && i < l.end).length;
      for (const l of ls) if (l.depth > best.depth) best = { depth: l.depth, chain: [name] };
      if (callRe) {
        callRe.lastIndex = 0;
        for (const m of f.body.matchAll(callRe)) {
          if (!(m.index > 0 && byName.has(m[1]) && m[1] !== name)) continue;
          const d = depthOf(m[1], stack), k = at(m.index) + d.depth;
          if (d.depth > 0 && k > best.depth) best = { depth: k, chain: [name, ...d.chain] };
        }
      }
    }
    stack.delete(name);
    memoD.set(name, best);
    return best;
  };
  const main = (byName.get('main') || [])[0];
  const countable = loops.filter((l) => l.count !== null);
  return {
    chars: code.length,
    functions: fns.length,
    loops,
    countable: countable.length,
    maxCount: countable.reduce((m, l) => Math.max(m, l.count), 0),
    nestedCountable: countable.filter((l) => l.depth > 1).length,
    inlined: main ? sizeOf('main', false) : code.length,
    unrolled: main ? sizeOf('main', true) : code.length,
    loopDepth: main ? depthOf('main').depth : 0,
    loopChain: main ? depthOf('main').chain : [],
    texInLoops,
    dynIndex,
    nestedBreak,
  };
}
