// A giant's air laid over the frame (haze.js GiantAir.over), from its review: the sky's way blended down a row of rays
// once for each row of pixels, not four rays a pixel, the same picture within a level; and where the air's too thick to
// see through, the depth it leaves is the view's (1/z along the view), not the distance along the slanting ray.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { hash } from '../src/render/gfx.js';

const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
const sun = v3.norm(v3.mul(b.c, -1)), up0 = v3.norm(v3.add(sun, [0, 0, 0.2])), east0 = v3.norm(v3.cross(up0, [0, 0, 1]));
function camAt(alt, look = 0) { const f = v3.norm(v3.add(east0, v3.mul(up0, look))), r = v3.norm(v3.cross(f, up0)), u = v3.cross(r, f); return { p: v3.add(b.c, v3.mul(up0, b.R + alt)), f, r, u }; }

/** The frame over() is given: a pattern of colors, a third of the pixels something drawn 50 m to 40 km off. */
function frame(w, h) {
  const color = new Uint32Array(w * h), depth = new Float32Array(w * h);
  for (let k = 0; k < w * h; k++) {
    color[k] = 0xff000000 | ((hash(k, 1, 7) * 255) << 16) | ((hash(k, 2, 7) * 255) << 8) | (hash(k, 3, 7) * 255);
    if (hash(k, 4, 7) < 0.33) depth[k] = 1 / ((0.05 + 40 * hash(k, 5, 7) ** 2) * 1000);
  }
  return { color, depth };
}
/** What each pixel should come to, worked out the long way: its four rays each asked, by their weights. */
function expected(A, color, depth) {
  const { w, h, step, nbx, nby, focal } = A, out = new Uint32Array(w * h), dOut = Float32Array.from(depth), t4 = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x;
    let gx = (x + 0.5) / step - 0.5; if (gx < 0) gx = 0; let i0 = Math.floor(gx); if (i0 > nbx - 1) i0 = nbx - 1;
    let gy = (y + 0.5) / step - 0.5; if (gy < 0) gy = 0; let j0 = Math.floor(gy); if (j0 > nby - 1) j0 = nby - 1;
    const i1 = Math.min(i0 + 1, nbx - 1), j1 = Math.min(j0 + 1, nby - 1), fx = Math.min(1, gx - i0), fy = Math.min(1, gy - j0);
    const rs = [j0 * nbx + i0, j0 * nbx + i1, j1 * nbx + i0, j1 * nbx + i1], ws = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
    const dx = (x + 0.5 - w / 2) / focal, dy = -(y + 0.5 - h / 2) / focal, slant = Math.sqrt(1 + dx * dx + dy * dy);
    let T = 0, L0 = 0, L1 = 0, L2 = 0, bgK = 0;
    if (depth[k] > 0) {
      const s = slant / (depth[k] * 1000);
      for (let q = 0; q < 4; q++) { if (ws[q] <= 0) continue; A.along(rs[q], s, t4); T += t4[3] * ws[q]; L0 += t4[0] * ws[q]; L1 += t4[1] * ws[q]; L2 += t4[2] * ws[q]; bgK += (s < A.tEnd[rs[q]] ? 1 : A.bg[rs[q]]) * ws[q]; }
    } else {
      for (let q = 0; q < 4; q++) { const r = rs[q]; T += A.endT[r] * ws[q]; L0 += A.endL[r * 3] * ws[q]; L1 += A.endL[r * 3 + 1] * ws[q]; L2 += A.endL[r * 3 + 2] * ws[q]; bgK += A.bg[r] * ws[q]; }
      if (T > 0.999 && bgK > 0.999 && L0 + L1 + L2 < 0.05) { out[k] = color[k]; continue; }
      if (T < 0.12) { const hf = A.half[(fy <= 0.5 ? j0 : j1) * nbx + (fx <= 0.5 ? i0 : i1)]; if (hf > 0) dOut[k] = 1 / ((hf / slant) * 1000); }
    }
    const p = color[k], Tb = T * bgK, c = [L0 + Tb * (p & 255), L1 + Tb * ((p >>> 8) & 255), L2 + Tb * ((p >>> 16) & 255)].map((v) => Math.max(0, Math.min(255, v | 0)));
    out[k] = 0xff000000 | (c[2] << 16) | (c[1] << 8) | c[0];
  }
  return { out, dOut };
}

test('the air laid over the frame row by row comes to what its four rays give each pixel, within a level', () => {
  for (const scale of [1, 2]) for (const [alt, look] of [[10, -0.25], [-20, 0.1], [60, -0.4]]) {
    const Rn = new SpaceRenderer();
    Rn.use(scale);
    Rn.giantAir(b, { cam: camAt(alt, look), scene, t: 30 });
    const A = Rn.medium, { color, depth } = frame(A.w, A.h), want = expected(A, color, depth);
    const got = color.slice(), gotD = depth.slice(), mask = new Uint8Array(A.w * A.h);
    A.over(got, gotD, mask);
    let worst = 0, hid = 0, worstD = 0;
    for (let k = 0; k < got.length; k++) {
      const p = got[k], q = want.out[k];
      worst = Math.max(worst, Math.abs((p & 255) - (q & 255)), Math.abs(((p >>> 8) & 255) - ((q >>> 8) & 255)), Math.abs(((p >>> 16) & 255) - ((q >>> 16) & 255)));
      if (mask[k]) { hid++; worstD = Math.max(worstD, Math.abs(gotD[k] / want.dOut[k] - 1)); }
      else assert.equal(gotD[k], depth[k], 'the depth of what was drawn kept');
    }
    assert.ok(worst <= 1, `scale ${scale}, ${alt} km: off by up to ${worst} levels`);
    assert.ok(worstD < 1e-5, `scale ${scale}, ${alt} km: where it's too thick to see through (${hid} px), the view's depth, off by ${worstD}`);
  }
});

test('where the air hides what\'s past it, the depth left is 1/z along the view: deeper toward the corners for the same way in', () => {
  const Rn = new SpaceRenderer();
  Rn.giantAir(b, { cam: camAt(-20, 0), scene, t: 30 });
  const A = Rn.medium, w = A.w, h = A.h, color = new Uint32Array(w * h).fill(0xff000000), depth = new Float32Array(w * h), mask = new Uint8Array(w * h);
  A.over(color, depth, mask);
  // a corner pixel and the middle one: each the half-depth of its ray, as 1/z
  let seen = 0;
  for (const [x, y] of [[0, 0], [w - 1, h - 1], [w >> 1, h >> 1], [0, h - 1], [w - 1, 0]]) {
    const k = y * w + x;
    if (!mask[k]) continue;
    seen++;
    const dx = (x + 0.5 - w / 2) / A.focal, dy = -(y + 0.5 - h / 2) / A.focal, i = Math.min(A.nbx - 1, Math.max(0, Math.round((x + 0.5) / A.step - 0.5))), j = Math.min(A.nby - 1, Math.max(0, Math.round((y + 0.5) / A.step - 0.5)));
    const hf = A.half[j * A.nbx + i], z = 1 / (depth[k] * 1000);
    assert.ok(Math.abs(z * Math.sqrt(1 + dx * dx + dy * dy) - hf) < hf * 1e-4, `(${x}, ${y}): z ${z.toFixed(3)} km, along its way ${hf.toFixed(3)} km`);
  }
  assert.ok(seen >= 3, `the air under the deck hides what's past it there: ${seen} of 5`);
});
