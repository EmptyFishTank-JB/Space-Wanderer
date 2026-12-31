// Every shader the game exports compiles, under both of noUnroll's loop rules and both depth modes (docs/engine/d3d-shaders.md, round 3). Round 2 made the loops a program hides depend on the
// card's backend (frame.js setLoopRule: 'd3d' on Direct3D, 'gl' elsewhere), so a source can now be fine on one backend and broken on the other; and the giant cloud map's fragment shader called
// compose() with the arguments it took before the ripples work (one too few), which failed on every backend and left the air marched without its map ("ERROR: 0:450: 'compose' : no matching
// overloaded function found" on the owner's Direct3D 11 loading screen). glslangValidator (Khronos' reference compiler, the GLSL ES 3.00 front end) checks each source as built: the depth
// snippet put in (withZ's), the loops rewritten (noUnroll's), the near sea's programs cut to what main() reaches (seaSources). Skipped where glslangValidator is not installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { noUnroll, Z_PLACEHOLDER, zGlsl, setLoopRule } from '../src/render/gpu/frame.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = ['src/flight', 'src/render/gpu', 'src/walk'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => /glsl.*\.js$/.test(f)).map((f) => `${d}/${f}`));
let GLSLANG = null;
try { execFileSync('glslangValidator', ['--version'], { stdio: 'ignore' }); GLSLANG = 'glslangValidator'; } catch { GLSLANG = null; }
const isVertex = (s) => /\bgl_Position\b/.test(s);
const withZ = (src, mode) => src.split(Z_PLACEHOLDER).join(zGlsl(mode));

/** Compile many sources in one go: [{ name, src }] -> [{ name, log }] for the ones glslang rejects. */
function compileAll(items) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-glsl-')), bad = [];
  try {
    items.forEach((it, i) => fs.writeFileSync(path.join(dir, `${i}.${isVertex(it.src) ? 'vert' : 'frag'}`), it.src));
    for (let i = 0; i < items.length; i++) {
      const f = path.join(dir, `${i}.${isVertex(items[i].src) ? 'vert' : 'frag'}`);
      try { execFileSync(GLSLANG, [f], { stdio: 'pipe' }); } catch (e) { bad.push({ name: items[i].name, log: String((e.stdout || '') + (e.stderr || '')).split('\n').filter((l) => /ERROR/.test(l)).slice(0, 3).join(' | ') }); }
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  return bad;
}

async function exported() {
  const out = [];
  for (const f of FILES) {
    const M = await import(pathToFileURL(path.join(ROOT, f)).href);
    for (const [k, v] of Object.entries(M)) if (typeof v === 'string' && /void main\s*\(/.test(v) && /^#version 300 es/.test(v.trimStart())) out.push({ name: `${f} ${k}`, src: v });
  }
  return out;
}

test('every exported shader compiles under both loop rules and both depth modes (glslang)', { skip: !GLSLANG && 'no glslangValidator' }, async () => {
  const shaders = await exported();
  assert.ok(shaders.length > 60, `looked at ${shaders.length} shaders`);
  const items = [];
  for (const rule of ['d3d', 'gl']) for (const mode of ['float', 'bytes']) for (const s of shaders) items.push({ name: `${s.name} [${rule}, ${mode}]`, src: noUnroll(withZ(s.src, mode), rule) });
  const bad = compileAll(items);
  assert.deepEqual(bad, [], bad.map((b) => `${b.name}: ${b.log}`).join('\n'));
});

test('the near sea\'s programs as built compile under both loop rules (glslang)', { skip: !GLSLANG && 'no glslangValidator' }, async () => {
  const { seaSources } = await import('../src/flight/gpu-sea-draw.js');
  const items = [];
  for (const rule of ['ANGLE (NVIDIA, Direct3D11)', 'ANGLE (NVIDIA, OpenGL 4.5)']) {
    setLoopRule(rule); // (seaSources goes through withZLean, which reads the rule in force)
    seaSources().forEach((src, i) => items.push({ name: `sea program ${i >> 1} ${i & 1 ? 'fs' : 'vs'} [${rule}]`, src }));
  }
  setLoopRule(null);
  const bad = compileAll(items);
  assert.deepEqual(bad, [], bad.map((b) => `${b.name}: ${b.log}`).join('\n'));
});

test('the check catches a broken call: the cloud map\'s old compose() call is rejected', { skip: !GLSLANG && 'no glslangValidator' }, async () => {
  const { MAP_FS } = await import('../src/flight/gpu-cloudmap-glsl.js');
  const broken = MAP_FS.replace(/compose\(c, bv, fw, [^;]*;/, 'compose(c, bv, fw, texel, rgb, glow, ridge);');
  assert.notEqual(broken, MAP_FS, 'the call is where the test expects it');
  assert.equal(compileAll([{ name: 'map', src: noUnroll(withZ(MAP_FS, 'float'), 'd3d') }]).length, 0);
  assert.equal(compileAll([{ name: 'broken map', src: noUnroll(withZ(broken, 'float'), 'd3d') }]).length, 1);
});
