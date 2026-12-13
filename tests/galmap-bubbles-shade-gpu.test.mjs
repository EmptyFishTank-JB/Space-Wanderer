// The card's 'shade' smooth mode (src/render/gpu/bubbles-glsl.js BUBBLES_FS_SHADE, bubbles-pack.js): the processor's cheap way with the smooth unions
// (bubbles3d.js shadeCos2) on the card: the packed blended-neighbor lists, the shader without the march, and the map following bubbleStats.smoothMode.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildScene } from '../src/render/bubbles3d.js';
import { packScene, unpackSphere, unpackShadeNeighbors, TILE } from '../src/render/gpu/bubbles-pack.js';
import { BUBBLES_FS, BUBBLES_FS_SHADE } from '../src/render/gpu/bubbles-glsl.js';

const W = 320, H = 180, size = { w: W, h: H }, view = { x0: 0, y0: 0, x1: W, y1: H }, COLS = [[255, 205, 110], [120, 200, 255]];
const cam = { C: [8, -26, 12], f: [0, 0, 0], r: [0, 0, 0], u: [0, 0, 0], cx: 160, cy: 90, foc: 184 };
{ // (a camera looking at the middle)
  const at = [1, 1, 0], d = at.map((v, i) => v - cam.C[i]), l = Math.hypot(...d); cam.f = d.map((v) => v / l);
  const r = [cam.f[1], -cam.f[0], 0], rl = Math.hypot(...r); cam.r = r.map((v) => v / rl);
  cam.u = [cam.r[1] * cam.f[2] - cam.r[2] * cam.f[1], cam.r[2] * cam.f[0] - cam.r[0] * cam.f[2], cam.r[0] * cam.f[1] - cam.r[1] * cam.f[0]];
}
const S = [{ pos: [0, 0, 0], fi: 1, r: 4 }, { pos: [5, 0.5, 0], fi: 1, r: 3.4 }, { pos: [2.5, 4, 1], fi: 1, r: 3 }, { pos: [-4, -3, 0], fi: 1, r: 2.4 }, { pos: [12, -2, 1], fi: 0, r: 3 }];
const scene = (smoothMode) => buildScene(S, COLS, cam, size, view, { cell: TILE, max: 6000, smoothMode });

test('shade: the packed scene carries each blended sphere\'s neighbors, and no marched groups', () => {
  const sc = scene('shade'), P = packScene(sc);
  assert.equal(P.shade, true);
  assert.equal(sc.gList, null, 'no group is marched');
  assert.ok(sc.snb.length > 0, 'the scene has blended spheres');
  for (let i = 0; i < sc.n; i++) {
    assert.deepEqual(unpackShadeNeighbors(P, i), Array.from(sc.snb.subarray(sc.snbS[i], sc.snbS[i + 1])), `sphere ${i}`);
    assert.equal(unpackSphere(P, i).grp, sc.grp[i], 'the sphere texels are the march layout\'s');
  }
  assert.ok(sc.grp.some((g) => g >= 0) && sc.grp.some((g) => g < 0), 'blended and plain spheres both');
});
test('march: the packed scene is as it was (two texels a sphere, no neighbor lists)', () => {
  const sc = scene('march'), P = packScene(sc);
  assert.equal(P.shade, false);
  assert.ok(P.spheres.h * P.spheres.w >= 2 * sc.n);
  assert.deepEqual(unpackShadeNeighbors(P, 0), []);
});
test('the shade shader has no march in it, the march shader has no shade; both share the layers, the clouds and the walls', () => {
  assert.ok(BUBBLES_FS_SHADE.startsWith('#version 300 es\n#define SHADE\n'));
  assert.ok(!BUBBLES_FS.includes('#define SHADE'));
  const body = (s) => s.replace('#define SHADE\n', '');
  assert.equal(body(BUBBLES_FS_SHADE), BUBBLES_FS, 'one source: the variant is a define');
  const live = (src, mode) => { // (what a preprocessor with SHADE defined or not keeps)
    let on = [true], out = [];
    for (const line of src.split('\n')) {
      if (/^#ifdef SHADE/.test(line)) on.push(on[on.length - 1] && mode === 'shade');
      else if (/^#ifndef SHADE/.test(line)) on.push(on[on.length - 1] && mode !== 'shade');
      else if (/^#endif/.test(line)) on.pop();
      else if (on[on.length - 1]) out.push(line);
    }
    return out.join('\n');
  };
  const sh = live(BUBBLES_FS, 'shade'), ma = live(BUBBLES_FS, 'march');
  for (const s of ['marchGroup(', 'groupField(', 'crossings(', 'gCount > 0']) { assert.ok(!sh.includes(s), `shade has no ${s}`); assert.ok(ma.includes(s), `march has ${s}`); }
  assert.ok(sh.includes('float shadeCos2(') && !ma.includes('shadeCos2('));
  for (const s of ['marchRegion(', 'hiddenByFill(', 'shellAlpha(', 'wallAlpha(', 'ENC_MIX']) assert.ok(sh.includes(s) && ma.includes(s), s);
  assert.match(sh, /B\.w >= 0\.0 \? shadeCos2\(i, A, p, d, a\) : h2 \/ A\.w/, 'a blended sphere\'s hit takes the blended normal, the others their own');
});
test('the shader\'s blended normal is bubbles3d.js shadeCos2, term for term', () => {
  const fn = BUBBLES_FS.slice(BUBBLES_FS.indexOf('float shadeCos2('));
  for (const s of ['w = uK - (l - sqrt(J.w))', 'if (w <= 0.0) continue;', 'g += (w / (2.0 * uK * l)) * e', '(1.0 - wo / (2.0 * uK)) / sqrt(A.w)', 'min(1.0, dn * dn / (g2 * a))']) assert.ok(fn.includes(s), s);
});
test('the map draws the card in the mode bubbleStats.smoothMode names, shade by default, as it does the processor', () => {
  const src = readFileSync(new URL('../src/flight/panels.js', import.meta.url), 'utf8');
  // (changed for the BUBBLE SMOOTHING row: the mode is now worked out once in drawBubbles (the harness's bubbleStats.smoothMode, else the setting's) and handed to both paths; galmap-tolerances.test.mjs covers its rules)
  assert.match(src, /renderBubblesGpu\([^\n]*smoothMode, step/);
  assert.match(src, /renderBubbles\([^\n]*fill: fillOn, smoothMode \}/);
  assert.match(src, /smoothMode = forcedMode \|\|/);
  const gl = readFileSync(new URL('../src/render/gpu/bubbles-gl.js', import.meta.url), 'utf8');
  assert.match(gl, /smoothMode: opts\.smoothMode/);
  assert.match(gl, /P\.shade \|\| !P\.k \? 'shade' : 'march'/);
});
