// A giant's clouds as one flowing field (src/flight/giantflow.js), drawn as its face from afar (render.js): the same
// picture for the same place and weather clock, at any time; no reset and no pulse as the field's two phases hand over;
// no streak finer than 2 pixels; the storm where the weather has it; each giant's own colors, carried along with the
// flow; and the air's paint coming down into it the face's own clouds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3, rotate } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { neighbors } from '../src/space/galaxy.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { bodyTexture, TEX_W, TEX_H } from '../src/render/celestial.js';
import { weatherOf, windShear } from '../src/flight/atmosphere.js';
import { giantField, flowFrame, unlitAt, streakAt, streakWeight, cornerAt, NG } from '../src/flight/giantflow.js';
import { solScene } from '../tools/render-hash.mjs';

const { scene: sol } = solScene();
const s0 = fresh('clouds-a'), gseed = s0.space.galaxySeed, at = mavisAt(gseed, data.space);
const mscene = systemScene(gseed, at.systemId, data.space, 0);
/** The first generated giant of a type in the systems near the galaxy's middle, and its scene. */
function generated(type) {
  for (const s of neighbors(gseed, [0, 0, 0], 60, data.space).sort((a, b) => a.dist - b.dist)) {
    if (s.real) continue;
    const scene = systemScene(gseed, s.id, data.space, 0), b = scene.bodies.find((q) => q.b && q.b.type === type && !q.b.authored && !q.b.look);
    if (b) return { scene, b };
  }
  return null;
}
const GIANTS = [
  { name: 'Mavis 1102', scene: mscene, b: mscene.byId[at.bodyId] },
  ...['jupiter', 'saturn', 'uranus', 'neptune'].map((id) => ({ name: id, scene: sol, b: sol.byId[id] })),
  { name: 'a generated gas giant', ...generated('gas_giant') },
  { name: 'a generated ice giant', ...generated('ice_giant') },
];
const fieldOf = (g) => giantField(g.b, bodyTexture(g.b.b, g.scene.texSeed), g.scene.texSeed);

/** From alt km over a point a little round from where the star stands overhead, looking at the world's middle. */
function view(b, alt, round = 0.35) {
  const Ld = v3.norm(v3.mul(b.c, -1)), side = v3.norm(v3.cross(Ld, b.basis[2])), n = v3.norm(v3.add(Ld, v3.mul(side, round)));
  const p = v3.add(b.c, v3.mul(n, b.R + alt));
  return { p, ...ortho(v3.norm(v3.sub(b.c, p)), b.basis[2]) };
}
const draw = (scene, cam, wt, scale = 1) => { const Rn = new SpaceRenderer(); Rn.render(null, { scene, cam, t: 40, wt, orbits: false }, scale); return Rn; };
const lumaOf = (R) => { const L = new Float32Array(R.color.length); for (let k = 0; k < L.length; k++) { const p = R.color[k]; L[k] = 0.3 * (p & 255) + 0.5 * ((p >>> 8) & 255) + 0.2 * ((p >>> 16) & 255); } return L; };
/** The fine detail of a picture: each pixel against the mean of the 5x5 round it, its spread over the middle of the frame. */
function detail(R) {
  const L = lumaOf(R), w = R.w, h = R.h;
  let s = 0, s2 = 0, n = 0;
  for (let y = Math.floor(h * 0.15); y < Math.floor(h * 0.85); y++) for (let x = Math.floor(w * 0.15); x < Math.floor(w * 0.85); x++) {
    let m = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) m += L[(y + j) * w + x + i];
    const d = L[y * w + x] - m / 25;
    s += d; s2 += d * d; n++;
  }
  return Math.sqrt(s2 / n - (s / n) ** 2);
}
const jupiter = GIANTS[1], JCAM = view(jupiter.b, 0.35 * jupiter.b.R);

test('the same place at the same weather clock is the same picture; a billion seconds on, as finely streaked', () => {
  const a = draw(sol, JCAM, 1e5), b = draw(sol, JCAM, 1e5);
  assert.deepEqual(Buffer.from(a.R.bytes), Buffer.from(b.R.bytes), 'drawn twice, the same bytes');
  const far = draw(sol, JCAM, 1e9), L = lumaOf(far.R);
  let mean = 0;
  for (const x of L) { assert.ok(Number.isFinite(x)); mean += x; }
  assert.ok(mean / L.length > 40, `the face lit at wt 1e9: mean luma ${(mean / L.length).toFixed(1)}`);
  // (the fine detail at twelve moments over a few phases' lives: as much of it at 1e9 as at 1e5; a single frame's
  // varies by 15% or so as the clouds come and go)
  const T = fieldOf(jupiter).T, over = (wt0) => Array.from({ length: 12 }, (_, i) => detail(draw(sol, JCAM, wt0 + i * T * 0.37).R)).reduce((s, x) => s + x, 0) / 12;
  const d0 = over(1e5), d1 = over(1e9);
  assert.ok(Math.abs(d1 - d0) <= 0.1 * d0, `the streaks as fine at 1e9 as at 1e5: ${d1.toFixed(2)} against ${d0.toFixed(2)}`);
});

test('no reset as the phases hand over: at 1200x and 30 frames a second, under 0.05 levels a frame across a wrap', () => {
  const GF = fieldOf(jupiter), T = GF.T, c = Math.ceil(1e6 / T);
  for (const wrap of [c * T, (c + 0.5) * T]) {
    const F = [-80, -40, 0, 40, 80].map((d) => lumaOf(draw(sol, JCAM, wrap + d).R));
    for (let i = 1; i < F.length; i++) {
      let s = 0;
      for (let k = 0; k < F[i].length; k++) s += Math.abs(F[i][k] - F[i - 1][k]);
      assert.ok(s / F[i].length < 0.05, `frame ${i} across the wrap at ${wrap}: ${(s / F[i].length).toFixed(4)} levels`);
    }
  }
});

test('no pulse: the picture\'s contrast steady through each phase cycle, and the fine detail as strong where one phase hands over as mid-way', () => {
  const GF = fieldOf(jupiter), T = GF.T;
  const spread = (R) => { const L = lumaOf(R); let s = 0, s2 = 0, n = 0; for (let k = 0; k < L.length; k++) { if (!(R.depth[k] > 0)) continue; s += L[k]; s2 += L[k] * L[k]; n++; } return Math.sqrt(s2 / n - (s / n) ** 2); };
  for (const c of [3, 11]) {
    const D = Array.from({ length: 8 }, (_, i) => spread(draw(sol, JCAM, (c + i / 8) * T).R)), m = D.reduce((s, x) => s + x, 0) / D.length;
    for (const d of D) assert.ok(Math.abs(d - m) <= 0.15 * m, `cycle ${c}: ${D.map((x) => x.toFixed(2))}`);
  }
  // (a phase just born and the other at its strongest, against the two half and half: the mean of eight cycles, each
  // handing over twice; measured, about 3%, and a frame's own coming and going about 2% over sixteen)
  let hand = 0, mid = 0;
  for (let c = 20; c < 28; c++) for (const h of [0, 0.5]) { hand += detail(draw(sol, JCAM, (c + h) * T).R) / 16; mid += detail(draw(sol, JCAM, (c + h + 0.25) * T).R) / 16; }
  assert.ok(Math.abs(hand - mid) <= 0.06 * mid, `the fine detail at the handover ${hand.toFixed(3)}, mid-way ${mid.toFixed(3)}`);
});

test('no streak finer than 2 pixels: none drawn under 2 pixels across, and a pixel on, the streaks change less than further on', () => {
  const GF = fieldOf(jupiter), k = GF.k;
  for (const fw of [0.7, 7.3, 55, 400]) {
    for (let q = 0; q < 24; q++) { const l = (6000 * k) / 2 ** q; if (l <= 2 * fw) assert.equal(streakWeight(l, fw), 0, `a ${l.toFixed(1)} km streak at ${fw} km a pixel`); }
    const S = [0, 0, 0], at = (x) => streakAt(GF, x, fw, 0.8, 0.8, S)[0];
    let d1 = 0, d8 = 0;
    for (let i = 0; i < 4000; i++) { const x = 1e4 + i * fw * 0.37, a = at(x); d1 += Math.abs(at(x + fw) - a); d8 += Math.abs(at(x + 8 * fw) - a); }
    assert.ok(d8 > 0 && d1 < 0.6 * d8, `${fw} km a pixel: a pixel on ${(d1 / 4000).toFixed(3)}, 8 on ${(d8 / 4000).toFixed(3)}`);
  }
});

test('the storm is where the weather has it: its eye within 0.3 of its widths of the weather\'s storm, an hour and a day on, darker than its wall', () => {
  const g = GIANTS[0], GF = fieldOf(g), W = weatherOf(g.b), S = W.storm, out = [0, 0, 0, 0], A = new Float64Array(NG), kmPx = 60;
  const lumAt = (FR, lat, lon) => { const cl = Math.cos(lat); unlitAt(GF, FR, cl * Math.cos(lon), cl * Math.sin(lon), Math.sin(lat), kmPx, kmPx * 2, out); return 0.3 * out[0] + 0.5 * out[1] + 0.2 * out[2]; };
  for (const mt of [0, 3600, 86400]) {
    const FR = flowFrame(GF, 1e5 + mt, mt, 30000), slon = S.longitude + S.driftRadS * mt;
    // (the field's eye over the storm's neighborhood: where it's deepest)
    const N = 41, la = (j) => S.latitude + ((j / (N - 1)) * 2 - 1) * 1.5 * S.width, lo = (i, lat) => slon + (((i / (N - 1)) * 2 - 1) * 1.5 * 1.5 * S.width) / Math.cos(lat);
    let best = -1, blat = 0, blon = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const lat = la(j), lon = lo(i, lat), cl = Math.cos(lat);
      cornerAt(GF, FR, cl * Math.cos(lon), cl * Math.sin(lon), Math.sin(lat), kmPx, A, 0);
      if (A[11] > best) { best = A[11]; blat = lat; blon = lon; }
    }
    const dx = (Math.atan2(Math.sin(blon - slon), Math.cos(blon - slon)) * Math.cos(blat)) / (1.5 * S.width), dy = (blat - S.latitude) / S.width;
    assert.ok(best > 0.5 && Math.hypot(dx, dy) <= 0.3, `mt ${mt}: the eye (${best.toFixed(2)}) ${Math.hypot(dx, dy).toFixed(2)} storm widths from the weather's`);
    assert.ok(windShear(W, blat, blon, mt).stormK > 0.9, 'and the weather\'s storm there');
    // (a pale wall round a dark eye: the eye darker than the ring 0.55 of its widths out, on average round it)
    let wall = 0;
    for (let q = 0; q < 24; q++) { const th = (q / 24) * Math.PI * 2, lat = S.latitude + 0.55 * Math.sin(th) * S.width; wall += lumAt(FR, lat, slon + (0.55 * Math.cos(th) * 1.5 * S.width) / Math.cos(lat)) / 24; }
    const eye = lumAt(FR, S.latitude, slon);
    assert.ok(eye < wall - 10, `mt ${mt}: the eye ${eye.toFixed(1)}, the wall ${wall.toFixed(1)}`);
  }
});

/** sRGB (0..255) to CIE Lab. */
function lab([r, g, b]) {
  const lin = (c) => { c /= 255; return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92; };
  const R = lin(r), G = lin(g), B = lin(b);
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const X = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), Y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), Z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}
const dE = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

test('each giant keeps its own colors: the face\'s mean over each belt of 6 degrees within delta E 12 of its painting\'s', () => {
  for (const g of GIANTS) {
    assert.ok(g.b, `${g.name} found`);
    const GF = fieldOf(g), FR = flowFrame(GF, 1e5, g.scene.mt ?? 0, 30000), tex = bodyTexture(g.b.b, g.scene.texSeed), out = [0, 0, 0, 0];
    let worst = 0, at = 0;
    // (a belt's rows, eight of them, each round the world: the streaks across them, light and dark, come to its mean)
    for (let d0 = -60; d0 < 60; d0 += 6) {
      const face = [0, 0, 0], paint = [0, 0, 0];
      for (let q = 0; q < 8; q++) {
        const lat = ((d0 + (q + 0.5) * 0.75) * Math.PI) / 180, cl = Math.cos(lat), N = 96;
        for (let i = 0; i < N; i++) {
          const lon = (i / N) * Math.PI * 2;
          unlitAt(GF, FR, cl * Math.cos(lon), cl * Math.sin(lon), Math.sin(lat), 200, 400, out);
          for (let c = 0; c < 3; c++) face[c] += out[c] / N / 8;
        }
        const j = Math.round((lat / Math.PI + 0.5) * (TEX_H - 1));
        for (let i = 0; i < TEX_W; i++) for (let c = 0; c < 3; c++) paint[c] += tex.data[(j * TEX_W + i) * 3 + c] / TEX_W / 8;
      }
      const d = dE(face, paint);
      if (d > worst) { worst = d; at = d0; }
    }
    assert.ok(worst <= 12, `${g.name}: delta E ${worst.toFixed(1)} over ${at} to ${at + 6} degrees`);
  }
});

test('Mavis 1102 lit from 0.35 of its radius out stays red', () => {
  const g = GIANTS[0], Rn = draw(g.scene, view(g.b, 0.35 * g.b.R), 1e5), C = Rn.R.color, m = [0, 0, 0];
  let n = 0;
  for (let k = 0; k < C.length; k++) { if (!(Rn.R.depth[k] > 0)) continue; const p = C[k]; m[0] += p & 255; m[1] += (p >>> 8) & 255; m[2] += (p >>> 16) & 255; n++; }
  const [r, gg] = m.map((x) => x / n);
  assert.ok(n > 40000 && r > gg + 30, `mean ${m.map((x) => Math.round(x / n))} over ${n} px`);
});

test('the colors move with the flow: along a band edge, its curls carried at the edge\'s own speed', () => {
  const GF = fieldOf(jupiter), c = GF.chains.slice().sort((a, b) => b.chiK - a.chiK)[0], dwt = 3e4, N = 2048, out = [0, 0, 0, 0];
  const lat = c.lat + 0.5 * c.del, cl = Math.cos(lat);
  const row = (wt) => {
    const FR = flowFrame(GF, wt, 0, 30000), L = new Float64Array(N);
    for (let i = 0; i < N; i++) { const lon = (i / N) * Math.PI * 2; unlitAt(GF, FR, cl * Math.cos(lon), cl * Math.sin(lon), Math.sin(lat), 40, 80, out); L[i] = 0.3 * out[0] + 0.5 * out[1] + 0.2 * out[2]; }
    const m = L.reduce((s, x) => s + x, 0) / N;
    return L.map((x) => x - m);
  };
  const a = row(2e5), b = row(2e5 + dwt);
  let best = -Infinity, shift = 0;
  for (let s = -N / 4; s < N / 4; s++) { let q = 0; for (let i = 0; i < N; i++) q += a[i] * b[(i + s + N) % N]; if (q > best) { best = q; shift = s; } }
  const moved = (shift / N) * Math.PI * 2, want = c.om * dwt;
  assert.ok(Math.abs(moved - want) <= 0.25 * Math.abs(want), `moved ${moved.toFixed(4)} rad, the edge's speed ${want.toFixed(4)}`);
});

test('the air\'s paint where it meets the deck is the face\'s own color there before it\'s lit', () => {
  const Rn = draw(sol, JCAM, 1e5), b = jupiter.b, face = Rn.face, P = face.P, R = Rn.R;
  const [e1, e2, ax] = b.basis, T0 = rotate(e1, ax, b.spin), T1 = rotate(e2, ax, b.spin), T2 = ax, cam = JCAM, ox = cam.p[0] - b.c[0], oy = cam.p[1] - b.c[1], oz = cam.p[2] - b.c[2];
  const out = [0, 0, 0, 0], px = [0, 0, 0, 0, 0];
  let n = 0;
  for (const [x, y] of [[80, 40], [160, 92], [200, 120], [120, 140], [240, 60]]) {
    const dx = (x + 0.5 - R.w / 2) / R.focal, dy = -(y + 0.5 - R.h / 2) / R.focal, a = 1 + dx * dx + dy * dy;
    const d = [cam.f[0] + cam.r[0] * dx + cam.u[0] * dy, cam.f[1] + cam.r[1] * dx + cam.u[1] * dy, cam.f[2] + cam.r[2] * dx + cam.u[2] * dy];
    const bq = ox * d[0] + oy * d[1] + oz * d[2], disc = bq * bq - a * (ox * ox + oy * oy + oz * oz - b.R * b.R);
    if (disc < 0) continue;
    const t = (-bq - Math.sqrt(disc)) / a, nx = (ox + d[0] * t) / b.R, ny = (oy + d[1] * t) / b.R, nz = (oz + d[2] * t) / b.R;
    const bx = nx * T0[0] + ny * T0[1] + nz * T0[2], by = nx * T1[0] + ny * T1[1] + nz * T1[2], bz = nx * T2[0] + ny * T2[1] + nz * T2[2];
    const mu = -(nx * d[0] + ny * d[1] + nz * d[2]) / Math.sqrt(a), FP = (t * Math.sqrt(a)) / R.focal / Math.sqrt(Math.max(0.05, mu));
    face.pixel(x, y, Float64Array.of(bx, by, bz, mu, 0.5, FP), px);
    unlitAt(P.GF, P.FR, bx, by, bz, FP, face.fw, out);
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(out[c] - face.C[c]) < 1e-6, `(${x}, ${y}): the paint ${out.slice(0, 3).map((v) => v.toFixed(2))}, the face ${[...face.C].slice(0, 3).map((v) => v.toFixed(2))}`);
    n++;
  }
  assert.ok(n >= 4, `${n} points on the face`);
});
