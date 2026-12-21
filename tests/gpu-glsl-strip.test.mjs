// The GLSL dead-code strip (src/render/gpu/glsl-strip.js): the sea's eleven fragment programs are made of one 80,000-character library and each reaches only part of it. What main() does not
// reach is taken out before a program is built (build time on a Windows driver), and nothing it does reach may be: every name a stripped program uses is still defined in it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stripGlsl, stripComments, splitItems } from '../src/render/gpu/glsl-strip.js';
import { withZLean, withZ, Z_PLACEHOLDER } from '../src/render/gpu/frame.js';
import * as G from '../src/flight/gpu-sea-glsl.js';
import { SEA_FS_CLOUD3D } from '../src/flight/gpu-cloud3d-glsl.js';
import { SEA_FS_CLOUDL, SEA_FS_CLOUDL_UP, SEA_FS_SHADOW, SEA_FS_VEIL } from '../src/flight/gpu-cloud-layers-glsl.js';

const SRC = `#version 300 es
precision highp float;
// a comment with helper() and USED in it
const float USED = 1.0, ALSO = 2.0;   /* block with unused() */
const float DEAD = 3.0;
struct S { float a; vec2 b; };
struct Dead { float z; };
uniform sampler2D uTex;
uniform float uGone;
uniform Blk { vec4 uB[4]; };
out vec4 oColor;
float helper(float x) { return x * USED + deep(x); }
float deep(float x) { return x + ALSO; }
float unused(float x) { return x + DEAD; }
S make(float x) { S s; s.a = x; s.b = vec2(x); return s; }
void main() {
  S s = make(helper(1.0));
  oColor = vec4(s.a) * texture(uTex, s.b) + uB[0];
}`;

test('stripComments removes // and /* */ comments and blank lines, and keeps tokens apart', () => {
  const t = stripComments('a/*x*/b\n\n// gone\nc // tail\n');
  assert.equal(t, 'a b\nc');
});

test('stripGlsl keeps what main reaches, drops the rest, and keeps directives, precision, in/out and blocks', () => {
  const out = stripGlsl(SRC);
  for (const keep of ['#version 300 es', 'precision highp float;', 'helper', 'deep', 'USED', 'ALSO', 'struct S', 'make', 'uTex', 'oColor', 'uniform Blk', 'void main']) assert.ok(out.includes(keep), `kept: ${keep}`);
  for (const gone of ['unused', 'DEAD', 'struct Dead', 'uGone', 'comment', 'block with']) assert.ok(!out.includes(gone), `dropped: ${gone}`);
  assert.ok(out.length < SRC.length * 0.7);
});

test('a name asked for stays, and a source with no main is only cleaned of comments', () => {
  assert.ok(stripGlsl(SRC, ['unused']).includes('float unused('));
  assert.equal(stripGlsl('float f() { return 1.0; } // x'), 'float f() { return 1.0; }');
});

test('items split where a declaration or a function body ends, a struct with its semicolon', () => {
  const items = splitItems(stripComments(SRC));
  const names = items.flatMap((i) => i.names);
  for (const n of ['USED', 'ALSO', 'DEAD', 'S', 'Dead', 'uTex', 'oColor', 'helper', 'deep', 'unused', 'make', 'main']) assert.ok(names.includes(n), n);
  assert.equal(items.find((i) => i.names[0] === 'S').kind, 'decl');
  assert.equal(items.find((i) => i.names[0] === 'helper').kind, 'function');
});

const PROGRAMS = { mesh: G.SEA_FS_MESH, far: G.SEA_FS_FAR, nodes: G.SEA_FS_NODES, sky: G.SEA_FS_SKY, top: G.SEA_FS_TOP, storm: G.SEA_FS_STORM, cloud3d: SEA_FS_CLOUD3D, layers: SEA_FS_CLOUDL, up: SEA_FS_CLOUDL_UP, shadow: SEA_FS_SHADOW, veil: SEA_FS_VEIL };

test('every sea program is smaller stripped, and uses only names it defines (nothing main reaches was cut)', () => {
  let before = 0, after = 0;
  for (const [name, fs] of Object.entries(PROGRAMS)) {
    const lean = withZLean(fs, 'float');
    before += fs.length; after += lean.length;
    assert.ok(lean.length <= withZ(fs, 'float').length, name); // (against the same source with the depth snippet put in)
    // every function or const the ORIGINAL defines at top level and the stripped text still calls or reads must still be defined there
    const defined = new Set(splitItems(lean).flatMap((i) => i.names));
    for (const it of splitItems(stripComments(fs.split(Z_PLACEHOLDER).join('')))) {
      for (const nm of it.names) {
        if (defined.has(nm) || /^(main)$/.test(nm)) continue;
        // a dropped definition: it must not be mentioned by anything that was kept
        const re = new RegExp(`\\b${nm}\\b`);
        for (const kept of splitItems(lean)) assert.ok(!re.test(kept.text), `${name}: ${nm} was cut but ${kept.names[0]} uses it`);
      }
    }
    assert.ok(/void\s+main\s*\(/.test(lean), name);
    assert.ok(lean.startsWith('#version 300 es'), name);
  }
  assert.ok(after < before * 0.6, `the eleven fragment sources went from ${before} to ${after} characters`);
});

test('the sky, top and storm programs, which use a small part of the library, shrink to a fifth or less', () => {
  for (const name of ['sky', 'top', 'storm']) {
    const fs = PROGRAMS[name];
    assert.ok(withZLean(fs, 'float').length < fs.length * 0.25, name);
  }
});

test('withZLean puts the depth snippet in (before the cut, so zDecode survives), makes the loops un-unrollable and caches', () => {
  const fs = PROGRAMS.mesh;
  const lean = withZLean(fs, 'float');
  assert.ok(lean.includes('float zDecode('), 'the snippet is in');
  assert.ok(!lean.includes(Z_PLACEHOLDER));
  assert.ok(lean.includes('uNoUnroll'), 'the loops took the un-unroll bound');
  assert.equal(withZLean(fs, 'float'), lean, 'cached');
  assert.ok(withZLean(fs, 'bytes').includes('uintBitsToFloat'));
  assert.ok(withZ(fs, 'float').length > lean.length, 'withZ keeps the whole library');
});
