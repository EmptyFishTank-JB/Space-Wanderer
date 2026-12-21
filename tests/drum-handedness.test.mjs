// The drum hull's handedness (the mirror fix, 2026-12-21). The station's own frame (world3d.js stationFrame: f x r = u) is the MIRROR of a ship's (r = f x u), so a hull
// modeled with +Y starboard and drawn as it was came out as in a mirror: the stenciled HALCYON read backwards on the real build. The hull is now exported turned over in Y
// (tools/blender/hdlib.py, CONFIG paint mirror_y) with its winding kept outward; the hangar, the bays and the gameplay's own numbers (pads, lamps, the collision solid) are
// in the station's frame as ever. This pins: the winding, the slot's lenses on the sides of the game's lamps, the attach points with the triangles, and the name reading
// left to right on its face (seen from outside, the station's +X to the right).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadHdModel, hdModel } from '../src/models/index.js';
import { drumLamps } from '../src/flight/drumlamps.js';

await loadHdModel('drum');
const hull = hdModel('drum');
const mat = (n) => hull.materials.findIndex((m) => m.name === n);
const P = (L, i) => [L.pos[i * 3], L.pos[i * 3 + 1], L.pos[i * 3 + 2]];
const tri = (L, t) => [P(L, L.idx[t * 3]), P(L, L.idx[t * 3 + 1]), P(L, L.idx[t * 3 + 2])];

test('every LOD is wound outward: the signed volume of the shell is positive and the triangles of the front plate face +X', () => {
  for (const [k, L] of hull.lods.entries()) {
    let vol = 0, front = 0, frontOut = 0;
    for (let t = 0; t < L.tris; t++) {
      const [a, b, c] = tri(L, t);
      vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
      if (a[0] > 899 && b[0] > 899 && c[0] > 899 && Math.abs(a[0] - b[0]) < 1e-3 && Math.abs(b[0] - c[0]) < 1e-3) {
        front++;
        const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
        if (nx > 0) frontOut++;
      }
    }
    assert.ok(vol > 1e9, `lod${k}: signed volume ${vol.toExponential(2)} (outward winding is positive; turned over in Y without re-winding it would be negative)`);
    if (front > 20) assert.ok(frontOut / front > 0.95, `lod${k}: ${frontOut}/${front} front-plate triangles face +X`);
  }
});

test('the hull\'s green lenses are on the +Y side of the slot and the red on -Y, as the game\'s own lamps are', () => {
  const g = mat('lens_g'), r = mat('lens_r'), L = hull.lods[0], side = { g: [0, 0], r: [0, 0] };
  for (let t = 0; t < L.tris; t++) {
    const m = L.mat[t];
    if (m !== g && m !== r) continue;
    const [a, b, c] = tri(L, t), x = (a[0] + b[0] + c[0]) / 3, y = (a[1] + b[1] + c[1]) / 3;
    if (x < 890) continue; // the slot's end of the hull (the back plate's service port has lenses of both colors in a ring)
    side[m === g ? 'g' : 'r'][y > 0 ? 0 : 1]++;
  }
  assert.ok(side.g[0] > 10 && side.g[1] === 0, `green lenses at the slot: ${side.g} (+Y, -Y)`);
  assert.ok(side.r[1] > 10 && side.r[0] === 0, `red lenses at the slot: ${side.r}`);
  const lamps = drumLamps(null, 'outside');
  const sl = lamps.filter((p) => p.tag === 'slotL'), sr = lamps.filter((p) => p.tag === 'slotR');
  assert.ok(sl.length && sr.length, 'the game draws the slot lamps');
  const my = (ps) => ps.reduce((s, p) => s + p.pts.reduce((q, v) => q + v[1], 0) / p.pts.length, 0) / ps.length;
  assert.ok(my(sl) > 0 && my(sr) < 0, 'slotL (green) at +Y, slotR (red) at -Y');
});

test('the attach points went over with the triangles: the service port is at -Y of the back plate, the mast tips sit on the hull', () => {
  const sp = hull.attach.ports.find((a) => a.id === 'service');
  assert.ok(sp.p[1] < -200 && sp.p[2] > 300 && sp.p[0] < -900, `service port ${sp.p.map(Math.round)} (modeled at +Y +Z, 55 degrees round, turned over to -Y)`);
  const L = hull.lods[0];
  for (const b of hull.attach.beacons) {
    let best = 1e9;
    for (let i = 0; i < L.verts; i += 3) { const q = P(L, i); best = Math.min(best, Math.hypot(q[0] - b.p[0], q[1] - b.p[1], q[2] - b.p[2])); }
    assert.ok(best < 25, `beacon ${b.id} is ${best.toFixed(1)} m from the nearest vertex`);
  }
});

test('the stenciled name reads left to right: on the face it is on, the L of HALCYON has its bar on the low-x side', () => {
  const L = hull.lods[0], A = L.atlas, W = A.w, orange = (c) => { const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255; return r > 150 && g > 70 && g < 150 && b < 90 && r - b > 100; };
  const hits = [];
  for (let t = 0; t < L.tris; t++) {
    const [a, b, c] = tri(L, t);
    // the name's face: its normal is -Y now (it is down the model's +Y wall, which the mirror put on the station's -Y side), within the stencil's box
    if (!(a[1] < -895 && b[1] < -895 && c[1] < -895 && a[1] > -925 && Math.abs(a[1] - b[1]) < 1e-3 && Math.abs(b[1] - c[1]) < 1e-3)) continue;
    const cx = (a[0] + b[0] + c[0]) / 3, cz = (a[2] + b[2] + c[2]) / 3;
    if (Math.abs(cx) > 300 || Math.abs(cz) > 60) continue;
    const i0 = L.idx[t * 3], i1 = L.idx[t * 3 + 1], i2 = L.idx[t * 3 + 2];
    const uv = [i0, i1, i2].map((i) => [L.uv[i * 2] / 16, L.uv[i * 2 + 1] / 16]);
    const d = (uv[1][1] - uv[2][1]) * (uv[0][0] - uv[2][0]) + (uv[2][0] - uv[1][0]) * (uv[0][1] - uv[2][1]);
    if (Math.abs(d) < 1e-9) continue;
    const x0 = Math.floor(Math.min(uv[0][0], uv[1][0], uv[2][0])), x1 = Math.ceil(Math.max(uv[0][0], uv[1][0], uv[2][0])), y0 = Math.floor(Math.min(uv[0][1], uv[1][1], uv[2][1])), y1 = Math.ceil(Math.max(uv[0][1], uv[1][1], uv[2][1]));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((uv[1][1] - uv[2][1]) * (px - uv[2][0]) + (uv[2][0] - uv[1][0]) * (py - uv[2][1])) / d, w1 = ((uv[2][1] - uv[0][1]) * (px - uv[2][0]) + (uv[0][0] - uv[2][0]) * (py - uv[2][1])) / d, w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0 || !orange(A.data[y * W + x])) continue;
      hits.push([w0 * a[0] + w1 * b[0] + w2 * c[0], w0 * a[2] + w1 * b[2] + w2 * c[2]]);
    }
  }
  assert.ok(hits.length > 200, `${hits.length} orange texels of the name`);
  // the glyphs are 14 m a pixel, 84 m a letter from x = -294: the L (third) spans x -126..-56, its bar the first column, its foot the bottom row
  const inL = hits.filter(([x]) => x > -126 && x < -50), upper = inL.filter(([, z]) => z > -20), foot = inL.filter(([, z]) => z < -38);
  assert.ok(upper.length > 20 && foot.length > 20, `L: ${upper.length} upper, ${foot.length} foot texels`);
  const mean = (a) => a.reduce((s, [x]) => s + x, 0) / a.length;
  assert.ok(mean(upper) < -105, `the L's bar is at x ${mean(upper).toFixed(1)} (left, x < -105; a mirrored name has it near -70)`);
  assert.ok(mean(foot) > mean(upper) + 15, 'the L\'s foot runs out to the right of its bar');
  // and the whole word runs along +x: the H (first) is left of the N (last)
  const hx = mean(hits.filter(([x]) => x < -210)), nx = mean(hits.filter(([x]) => x > 210));
  assert.ok(hx < -200 && nx > 200 && hx > -294 && nx < 294, `H at ${hx.toFixed(0)}, N at ${nx.toFixed(0)}`);
});
