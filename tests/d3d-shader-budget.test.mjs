// The Direct3D 11 build budget (docs/engine/d3d-shaders.md): on Windows, Chrome and Electron build WebGL shaders through ANGLE and Microsoft's FXC, which puts a copy of a function in at every
// call it sees and writes out every loop whose count it can see; the warm-up took 241 s on the owner's RTX 3060 Ti (6 s on OpenGL) and the near sea was left on the processor. This keeps it from
// creeping back: every shader string the game exports (as built: through noUnroll, frame.js) and the near sea's programs as built (seaSources: cut to what main() reaches) are measured by
// tools/glsl-audit.mjs and held under caps a little over what they are now:
//   - no loop FXC can count over MAX_LOOP iterations (the counts of loops inside loops multiplied);
//   - no source over MAX_CODE code characters (comments and runs of spaces out);
//   - no fragment shader over MAX_INLINED, no vertex shader over MAX_INLINED_VS characters once every call is put in place (the sea's vertex shader was 147,000 with its six neighbor calls);
//   - the near sea's programs together under SEA_TOTAL.
// A cap that a change has to raise is a sign to fold the new calls into a loop with one call site (as the sea's swell trains and the cloud taps are), not a number to bump.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { auditGlsl } from '../tools/glsl-audit.mjs';
import { noUnroll } from '../src/render/gpu/frame.js';

const MAX_LOOP = 16, MAX_CODE = 100000, MAX_INLINED = 400000, MAX_INLINED_VS = 40000, SEA_TOTAL = 1600000;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = ['src/flight', 'src/render/gpu', 'src/walk'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => /glsl.*\.js$/.test(f)).map((f) => `${d}/${f}`));

/** The biggest count of a countable loop with the countable loops around it in the same function multiplied. */
function unrollCount(a) {
  let worst = 0;
  const byFn = {};
  for (const l of a.loops) (byFn[l.fn] = byFn[l.fn] || []).push(l);
  for (const ls of Object.values(byFn)) {
    // (depth tells nesting within a function; a loop's product is its own count times the counts of the countable loops at lower depth before it: an upper bound, which is all a cap needs)
    for (const l of ls) if (l.count !== null) { let k = l.count; for (const o of ls) if (o !== l && o.count !== null && o.depth < l.depth) k *= o.count; worst = Math.max(worst, k); }
  }
  return worst;
}
function check(name, src, isVs) {
  const a = auditGlsl(src), bad = [];
  const n = unrollCount(a);
  if (n > MAX_LOOP) bad.push(`a loop FXC can count runs ${n} times (${a.loops.filter((l) => l.count !== null).map((l) => `${l.fn}: ${l.header}`).join('; ')})`);
  if (a.chars > MAX_CODE) bad.push(`${a.chars} code characters (cap ${MAX_CODE})`);
  const cap = isVs ? MAX_INLINED_VS : MAX_INLINED;
  if (a.inlined > cap) bad.push(`${a.inlined} characters with its calls put in (cap ${cap})`);
  assert.deepEqual(bad, [], name);
  return a;
}
const isVertex = (s) => /\bgl_Position\b/.test(s);

test('every shader string the game exports, as built, is under the Direct3D budget', async () => {
  let n = 0;
  for (const f of FILES) {
    const M = await import(pathToFileURL(path.join(ROOT, f)).href);
    for (const [k, v] of Object.entries(M)) {
      if (typeof v !== 'string' || !/void main\s*\(/.test(v)) continue;
      check(`${f} ${k}`, noUnroll(v), isVertex(v));
      n++;
    }
  }
  assert.ok(n > 60, `looked at ${n} shaders`);
});

test('the near sea\'s programs as built are under the budget, together too', async () => {
  const { seaSources } = await import('../src/flight/gpu-sea-draw.js');
  const names = ['mesh', 'far', 'nodes', 'shade px', 'sky', 'top', 'cloud3d', 'cloud layers', 'cloud fog', 'cloud upsample', 'cockpit veil', 'cloud shadow', 'storm']; // (the fogs' pass: round 2, docs/engine/d3d-shaders.md)
  let total = 0;
  for (const name of names) {
    const [vs, fs_] = seaSources([name]);
    total += check(`sea ${name} vertex`, vs, true).inlined + check(`sea ${name} fragment`, fs_, false).inlined;
  }
  assert.ok(total <= SEA_TOTAL, `the sea's programs: ${total} characters with their calls put in (cap ${SEA_TOTAL})`);
});

test('the audit sees what it is for: a counted loop, a loop inside a loop, calls put in at each call site', () => {
  const a = auditGlsl('#version 300 es\nfloat f(float x) { return x * 2.0 + 1.0; }\nvoid main() { float s = 0.0; for (int j = 0; j < 4; j++) { for (int i = 0; i < 8; i++) s += f(s); } s += f(1.0) + f(2.0); }');
  assert.equal(unrollCount(a), 32);
  assert.equal(a.countable, 2);
  assert.ok(a.inlined > a.chars - 40, 'three calls of f put in');
  const b = auditGlsl(noUnroll('#version 300 es\nvoid main() { for (int i = 0; i < 64; i++) {} }'));
  assert.equal(unrollCount(b), 0, 'noUnroll\'s bound cannot be counted');
});
