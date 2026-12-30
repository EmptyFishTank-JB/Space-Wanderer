// Loops the Windows shader compiler cannot unroll (src/render/gpu/frame.js noUnroll, withZ): every fragment shader's `for (int i = a; i < N; i++)` gets `+ uNoUnroll` (a uniform that is never set, so 0)
// on its bound, so FXC (ANGLE's Direct3D 11 path) keeps the loop a loop instead of unrolling the cloud march, the sea's 7 x 7 wave grid and its 120-step march into minutes of build time. The loop is
// the same loop; this checks the rewrite is exact, leaves what it must alone, and that no loop in any of the game's shaders has an implicit-derivative sample in it (a loop FXC could not keep as a
// loop: it would be forced to unroll and, left with a count it cannot see, would not build).
import test from 'node:test';
import assert from 'node:assert/strict';
import { noUnroll, withZ, NO_UNROLL_UNIFORM } from '../src/render/gpu/frame.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

test('a fragment shader\'s constant-bound loops get a bound the compiler cannot see; the rest is as written', () => {
  const src = '#version 300 es\nprecision highp float;\nvoid main() {\n  for (int j = -3; j <= 3; j++) { for (int i = 0; i < MAXA; i++) { if (i >= int(u.z + 0.5)) break; } }\n}\n';
  const out = noUnroll(src);
  assert.ok(out.startsWith('#version 300 es\n' + NO_UNROLL_UNIFORM + '\n'), 'the uniform right after #version');
  assert.ok(out.includes('for (int j = -3; j <= (3) + uNoUnroll; j++)'));
  assert.ok(out.includes('for (int i = 0; i < (MAXA) + uNoUnroll; i++)'));
  assert.ok(out.includes('if (i >= int(u.z + 0.5)) break;'), 'the body untouched');
  assert.equal(noUnroll(out), out, 'never twice');
});

test('what is not a plain counted loop is left alone: conditions with && or ||, down-counts, vertex shaders, shaders with no loop', () => {
  const frag = (body) => `#version 300 es\nprecision highp float;\nvoid main() { ${body} }`;
  const cond = frag('for (int i = 0; i < 4 && ok; i++) {}');
  assert.equal(noUnroll(cond), cond);
  const down = frag('for (int i = 8; i > 0; i--) {}');
  assert.ok(noUnroll(down).includes('for (int i = 8; i > (0) - uNoUnroll; i--)')); // (changed by the D3D work, docs/engine/d3d-shaders.md: a down-count's bound is hidden too)
  const vert = '#version 300 es\nvoid main() { for (int i = 0; i < 4; i++) {} gl_Position = vec4(0.0); }';
  assert.ok(noUnroll(vert).includes('i < (4) + uNoUnroll')); // (changed by the D3D work: vertex shaders' loops are hidden too; the near sea's had a 7 x 7 search FXC wrote out)
  const none = frag('float x = 1.0;');
  assert.equal(noUnroll(none), none);
});

test('withZ puts the loops through it and the depth snippet in; ?unroll=1 gives the source as written', () => {
  const src = '#version 300 es\nprecision highp float;\n/*Z_GLSL*/\nvoid main() { for (int i = 0; i < 6; i++) {} }';
  const a = withZ(src, 'float');
  assert.ok(a.includes('float zDecode') && a.includes('uNoUnroll'));
  globalThis.location = { search: '?unroll=1' };
  try { const b = withZ(src, 'float'); assert.ok(b.includes('float zDecode') && !b.includes('uNoUnroll')); } finally { delete globalThis.location; }
});

// ── every shader the game builds: no loop with an implicit-derivative sample in it (directly or through a function it calls) ──
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const GLSL_FILES = ['src/flight', 'src/render/gpu'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => /glsl.*\.js$/.test(f)).map((f) => `${d}/${f}`));

function functionsOf(src) {
  const out = {};
  for (const m of src.matchAll(/^[ \t]*(?:[a-z0-9_]+[ \t]+)+([A-Za-z_]\w*)[ \t]*\([^;{}]*\)[ \t]*\{/gm)) {
    if (['if', 'for', 'while', 'switch'].includes(m[1])) continue;
    let d = 1, j = m.index + m[0].length;
    while (j < src.length && d) { const c = src[j++]; if (c === '{') d++; else if (c === '}') d--; }
    out[m[1]] = src.slice(m.index + m[0].length, j - 1);
  }
  return out;
}
const GRAD = /\btexture(?:Offset|Proj)?\s*\(|\bdFd[xy]\s*\(|\bfwidth\s*\(/;
function loopsWithGradient(src) {
  const F = functionsOf(src), memo = {};
  const hasGrad = (body, seen = []) => {
    if (GRAD.test(body)) return true;
    for (const c of new Set([...body.matchAll(/\b([A-Za-z_]\w*)\s*\(/g)].map((m) => m[1]))) if (F[c] && !seen.includes(c)) { if (memo[c] === undefined) memo[c] = hasGrad(F[c], [...seen, c]); if (memo[c]) return true; }
    return false;
  };
  const bad = [];
  for (const m of src.matchAll(/\b(for|while)\s*\(/g)) {
    let j = m.index + m[0].length, d = 1;
    while (d && j < src.length) { const c = src[j++]; if (c === '(') d++; else if (c === ')') d--; }
    while (/\s/.test(src[j])) j++;
    let body;
    if (src[j] === '{') { let k = j + 1; d = 1; while (d && k < src.length) { const c = src[k++]; if (c === '{') d++; else if (c === '}') d--; } body = src.slice(j + 1, k - 1); } else body = src.slice(j, src.indexOf(';', j));
    if (hasGrad(body)) bad.push(src.slice(m.index, m.index + 60).replace(/\s+/g, ' '));
  }
  return bad;
}

test('no loop in any of the game\'s shader strings has a texture() or a derivative in it (so none is forced to unroll)', async () => {
  let loops = 0, strings = 0;
  for (const f of GLSL_FILES) {
    let M;
    try { M = await import(pathToFileURL(path.join(ROOT, f)).href); } catch { continue; }
    for (const [k, v] of Object.entries(M)) {
      if (typeof v !== 'string' || !/#version 300 es|precision |void main/.test(v)) continue;
      strings++; loops += (v.match(/\b(for|while)\s*\(/g) || []).length;
      assert.deepEqual(loopsWithGradient(v), [], `${f} ${k}`);
    }
  }
  assert.ok(strings > 20 && loops > 100, `looked at ${strings} shaders and ${loops} loops`);
});
