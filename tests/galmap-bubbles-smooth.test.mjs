// The galaxy map's faction bubbles, smoothed and in their own colors (src/render/bubbles3d.js, the card's shader, the harness):
//  - one faction's overlapping bubbles join in a smooth union (a polynomial smooth minimum of their signed distances, BUBBLE_SMOOTH ly of
//    blend): no hard crease, the normals vary continuously across the seam, the silhouette bulges into the crease by the expected amount;
//    a blend of 0 is the hard union byte for byte; different factions are never smoothed (the wall stays on the radical plane);
//  - an enclosed faction (a foreign bubble inside a filled pocket) shows its own color, not the walls' pale mix;
//  - the work is deterministic, and the card's data and shader and the harness carry the same rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildScene, renderBubbles, hitsAt, smoothMin, blendedField, BUBBLE_SMOOTH, SMOOTH_REACH, SMOOTH_MAXG, bubbleSmooth, setBubbleSmooth, bubbleSmoothFrom, ENCLOSED_MIX } from '../src/render/bubbles3d.js';
import { computeFill } from '../src/render/bubblefill.js';
import { packScene, unpackSphere, unpackBlendTile, unpackWall, frameUniforms, TILE } from '../src/render/gpu/bubbles-pack.js';
import { BUBBLES_FS } from '../src/render/gpu/bubbles-glsl.js';

const W = 320, H = 180, size = { w: W, h: H }, view = { x0: 0, y0: 0, x1: W, y1: H };
const AMBER = [255, 205, 110], BLUE = [120, 200, 255], PURPLE = [200, 150, 255], COLS = [AMBER, BLUE, PURPLE];
const sub = (a, b) => a.map((v, i) => v - b[i]), norm = (a) => Math.hypot(...a);
function camAt(C, at, up = [0, 0, 1], foc = 184) {
  const d = sub(at, C), l = norm(d), f = d.map((v) => v / l);
  let r = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
  const rl = norm(r); r = r.map((v) => v / rl);
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { C, f, r, u, cx: 160, cy: 90, foc };
}
/** A shell of spheres on a Fibonacci sphere (the made-up pocket), as in the pocket tests. */
function shell({ R = 6, r = 3.6, n = 24, open = 0, fi = 1 } = {}) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const z = 1 - (2 * (i + 0.5)) / n, rho = Math.sqrt(1 - z * z), ph = i * Math.PI * (3 - Math.sqrt(5));
    if (Math.acos(z) < open) continue;
    out.push({ pos: [rho * Math.cos(ph) * R, rho * Math.sin(ph) * R, z * R], r, fi });
  }
  return out;
}
// fi: 0 amber, 1 blue, 2 purple. The scenes of the hard-union check: their pictures with a blend of 0 are those of the commit before the smooth unions
// (their hashes below were taken from it), except 'enclosed', whose enclosed faction is drawn in its own color now.
const SCENES = {
  merge: { S: [{ pos: [0, 0, 0], fi: 1, r: 4 }, { pos: [5, 0.5, 0], fi: 1, r: 3.4 }, { pos: [2.5, 4, 1], fi: 1, r: 3 }, { pos: [-4, -3, 0], fi: 1, r: 2.4 }, { pos: [12, -2, 1], fi: 0, r: 3 }], cam: camAt([8, -26, 12], [1, 1, 0]) },
  wall: { S: [{ pos: [0, 0, 0], fi: 1, r: 4.5 }, { pos: [6, 0, 0.5], fi: 0, r: 4 }, { pos: [3, 5, -0.5], fi: 2, r: 3.2 }], cam: camAt([10, -24, 14], [3, 1, 0]) },
  behind: { S: [{ pos: [0, 0, 0], fi: 1, r: 4.5 }, { pos: [3, 15, 1], fi: 0, r: 4 }, { pos: [-2.5, 22, -1], fi: 2, r: 3.6 }, { pos: [8, 9, 0], fi: 0, r: 2.6 }], cam: camAt([0, -30, 10], [0, 8, 0]) },
  wallmerge: { S: [{ pos: [0, 0, 0], fi: 1, r: 4 }, { pos: [5, 0.5, 0], fi: 1, r: 3.4 }, { pos: [4, 6, 0], fi: 0, r: 3.5 }, { pos: [-3, 5, 1], fi: 2, r: 3 }], cam: camAt([6, -26, 14], [2, 2, 0]) },
  sealed: { S: shell(), fill: true, cam: camAt([0, -40, 12], [0, 0, 0]) },
  tunnel: { S: shell({ R: 5, r: 2.2, n: 60, open: 0.5 }), fill: true, cam: camAt([4, 2, 24], [0, 0, 0], [0, 1, 0]) },
  enclosed: { S: [...shell(), { pos: [0.3, 0, 0.2], fi: 0, r: 2.4 }], fill: true, cam: camAt([0, -40, 12], [0, 0, 0]) },
};
const HARD = { merge: '05a929ae1265a0a7', wall: '54637b9d92e6307d', behind: '09289e097d9824fb', wallmerge: 'fea30601855ddf9c', sealed: '293f0275dd29eac7', tunnel: '267ed5e458f2a861' };
const fills = {}, fillOf = (name) => (SCENES[name].fill ? (fills[name] ||= computeFill(SCENES[name].S)) : undefined);
const hash = (a) => createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex').slice(0, 16);
function draw(name, smooth, t = 0.5, S = SCENES[name].S, cam = SCENES[name].cam) {
  const out = new Uint8ClampedArray(W * H * 4);
  renderBubbles(S, COLS, cam, size, view, t, out, { step: 1, max: 1e9, fill: SCENES[name] ? fillOf(name) : undefined, ...(smooth === undefined ? {} : { smooth }) });
  return out;
}

// ───────── the smooth minimum ─────────
test('smoothMin: one sphere is its own distance, two equal ones dip k / 4 at the crease, the order does not matter, far ones add nothing', () => {
  const k = 2;
  assert.equal(smoothMin([1.3], 1, k), 1.3);
  assert.ok(Math.abs(smoothMin([0, 0], 2, k) - -k / 4) < 1e-12, 'the classic polynomial dip');
  assert.ok(Math.abs(smoothMin([0.5, 0.2], 2, k) - smoothMin([0.2, 0.5], 2, k)) < 1e-15);
  const a = [0.4, 0.1, 0.9, 0.3];
  for (const perm of [[0, 1, 2, 3], [3, 2, 1, 0], [2, 0, 3, 1]]) assert.ok(Math.abs(smoothMin(perm.map((i) => a[i]), 4, k) - smoothMin(a, 4, k)) < 1e-12, 'any order, one value');
  assert.equal(smoothMin([0.2, 0.2 + k, 0.2 + 3 * k], 3, k), 0.2, 'a sphere k or more beyond the least adds nothing');
  assert.ok(smoothMin([0.3, 0.1, 0.2], 3, k) <= 0.1, 'never above the hard minimum');
  assert.ok(smoothMin([0.3, 0.1, 0.2], 3, k) >= 0.1 - (2 * k) / 4, 'and no more than (n - 1) k / 4 below it');
});
test('blendedField: the hard union at k = 0, the smooth one inside it, a unit gradient', () => {
  const S = [{ pos: [-2.2, 0, 0], r: 3 }, { pos: [2.2, 0, 0], r: 3 }];
  for (const p of [[0, 2.5, 0], [0, 2.9, 0.4], [1, 3, 0]]) {
    const hard = blendedField(S, 0, p), soft = blendedField(S, 2, p);
    assert.ok(soft.f <= hard.f + 1e-12);
    assert.ok(Math.abs(norm(soft.grad) - 1) < 1e-12);
  }
  assert.ok(Math.abs(blendedField(S, 2, [0, 2.2, 0]).f - (Math.hypot(2.2, 2.2) - 3 - 0.5)) < 1e-12, 'at the crease: the distance less k / 4');
});

// ───────── two overlapping bubbles: a peanut ─────────
const PEANUT = [{ pos: [-2.2, 0, 0], r: 3, fi: 1 }, { pos: [2.2, 0, 0], r: 3, fi: 1 }];
/** The surface point of the peanut's profile (plane y = 0, the upper side) above x: the field's zero by bisection. */
function profile(k, x) {
  let lo = 0.5, hi = 6;
  const f = (z) => blendedField(PEANUT, k, [x, 0, z]).f;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; }
  return [x, 0, (lo + hi) / 2];
}
const angle = (a, b) => (Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180) / Math.PI;
test('the seam: normals change continuously across it with the blend, and jump about 85 degrees without it', () => {
  const worst = (k) => {
    let w = 0, prev = null;
    for (let x = -1.5; x <= 1.5001; x += 0.02) { const p = profile(k, x), g = blendedField(PEANUT, k, p).grad; if (prev) w = Math.max(w, angle(prev, g)); prev = g; }
    return w;
  };
  assert.ok(worst(BUBBLE_SMOOTH) < 4, `with the blend the normal turns under 4 degrees between samples 0.02 ly apart (worst ${worst(BUBBLE_SMOOTH).toFixed(2)})`);
  assert.ok(worst(0) > 80, `the hard union's crease turns it by ${worst(0).toFixed(1)} degrees at once`);
});
test('the silhouette bulges into the crease by the smooth minimum\'s amount, found by the rays', () => {
  // seen from far along y with a long lens (px/ly the same everywhere), the crease column x = 0: the top edge of the union is its profile there
  const foc = 1840, cam = camAt([0, -400, 0], [0, 0, 0], [0, 0, 1], foc), pxPerLy = foc / 400;
  const topEdge = (smooth) => {
    const sc = buildScene(PEANUT, COLS, cam, size, view, { smooth, max: 1e9 });
    let row = -1;
    for (let y = 0; y < H; y++) if (hitsAt(sc, 160, y).length) { row = y; break; }
    return (cam.cy - row) / pxPerLy; // (the height of the topmost covered pixel row's top, ly)
  };
  const hard = topEdge(0), soft = topEdge(2), expect = (k) => profile(k, 0)[2];
  assert.ok(Math.abs(hard - expect(0)) < 0.3, `hard crease at ${expect(0).toFixed(2)} ly: ${hard.toFixed(2)}`);
  assert.ok(Math.abs(soft - expect(2)) < 0.3, `smooth crease at ${expect(2).toFixed(2)} ly: ${soft.toFixed(2)}`);
  assert.ok(soft - hard > 0.5, 'the bulge is there, about 0.68 ly here');
});
test('two bubbles a gap apart that is under half the blend join (a neck), wider ones do not', () => {
  const pair = (gap) => [{ pos: [-(3 + gap / 2), 0, 0], r: 3, fi: 1 }, { pos: [3 + gap / 2, 0, 0], r: 3, fi: 1 }];
  const camTop = camAt([0, -60, 0], [0, 0, 0]);
  const midHits = (S, k) => { const sc = buildScene(S, COLS, camTop, size, view, { smooth: k, max: 1e9 }); return hitsAt(sc, 160, 90).length; };
  // (the ray through the middle goes along y across the gap's midpoint: through the neck when joined, between the bubbles when not)
  assert.equal(midHits(pair(0.8), 2), 2, 'a gap of 0.8 with a blend of 2: bridged, the ray crosses the neck');
  assert.equal(midHits(pair(0.8), 0), 0, 'the same pair with no blend: nothing there');
  assert.equal(midHits(pair(1.2), 2), 0, 'a gap of 1.2: too wide');
});
test('a lone bubble is the analytic sphere: the same picture with and without a blend', () => {
  const S = [{ pos: [0, 0, 0], r: 3, fi: 1 }, { pos: [12, 0, 0], r: 3, fi: 0 }], cam = camAt([4, -26, 8], [4, 0, 0]);
  const draw1 = (smooth) => { const out = new Uint8ClampedArray(W * H * 4); renderBubbles(S, COLS, cam, size, view, 0.5, out, { step: 1, max: 1e9, smooth }); return hash(out); };
  assert.equal(draw1(2), draw1(0));
});

// ───────── k = 0 ─────────
test('a blend of 0 draws the hard union byte for byte, as before the smooth unions', () => {
  for (const [name, h] of Object.entries(HARD)) {
    assert.equal(hash(draw(name, 0)), h, `${name}: smooth 0`);
    setBubbleSmooth(0);
    try { const out = new Uint8ClampedArray(W * H * 4); renderBubbles(SCENES[name].S, COLS, SCENES[name].cam, size, view, 0.5, out, { step: 1, max: 1e9, fill: fillOf(name) }); assert.equal(hash(out), h, `${name}: the default set to 0`); } finally { setBubbleSmooth(BUBBLE_SMOOTH); }
  }
});
test('scenes without two bubbles of one faction in reach draw the same with the default blend (the lone bubbles keep their analytic hits)', () => {
  assert.equal(hash(draw('wall', undefined)), HARD.wall);
});
test('the blend is a setting: ?bubblesmooth=, clamped, 0 for the hard seams', () => {
  assert.equal(bubbleSmoothFrom('?bubblesmooth=0.8'), 0.8);
  assert.equal(bubbleSmoothFrom('?x=1&bubblesmooth=0'), 0);
  assert.equal(bubbleSmoothFrom('?bubblesmooth=99'), 4);
  assert.equal(bubbleSmoothFrom('?bubblesmooth=-3'), 0);
  assert.equal(bubbleSmoothFrom('?bubblesmooth=abc'), null);
  assert.equal(bubbleSmoothFrom(''), null);
  assert.equal(bubbleSmooth(), BUBBLE_SMOOTH);
  assert.ok(BUBBLE_SMOOTH > 0);
  setBubbleSmooth(1.25); assert.equal(bubbleSmooth(), 1.25); setBubbleSmooth('nope'); assert.equal(bubbleSmooth(), BUBBLE_SMOOTH);
  setBubbleSmooth(-1); assert.equal(bubbleSmooth(), 0); setBubbleSmooth(BUBBLE_SMOOTH);
});

// ───────── different factions ─────────
test('different factions are not smoothed: the picture is the same with any blend, and the wall stays on the radical plane', () => {
  const S = [{ pos: [-2.2, 0, 0], r: 3, fi: 1 }, { pos: [2.2, 0, 0], r: 3, fi: 0 }], cam = camAt([16, -12, 8], [0, 0, 0]);
  const sc = buildScene(S, COLS, cam, size, view, { smooth: 2, max: 1e9 });
  assert.equal(sc.nw, 1);
  assert.ok(!sc.gStart || sc.gList.length === 0, 'no blended sphere: nothing of these is a group');
  const out2 = new Uint8ClampedArray(W * H * 4), out0 = new Uint8ClampedArray(W * H * 4);
  renderBubbles(S, COLS, cam, size, view, 0.5, out2, { step: 1, max: 1e9, smooth: 2 }); renderBubbles(S, COLS, cam, size, view, 0.5, out0, { step: 1, max: 1e9, smooth: 0 });
  assert.equal(hash(out2), hash(out0));
  // the radical plane of two spheres: x = (d^2 + r1^2 - r2^2) / (2 d) from the first, here the middle (equal radii)
  let walls = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) for (const h of hitsAt(sc, x, y)) if (h.kind === 'wall') { walls++; assert.ok(Math.abs(h.p[0]) < 1e-9, `wall point ${h.p} on x = 0`); }
  assert.ok(walls > 50);
});
test('a peanut meeting another faction: the wall is on the radical plane with the lobe it meets, and the smoothing does not cross it', () => {
  const S = [{ pos: [-2.2, 0, 0], r: 3, fi: 1 }, { pos: [2.2, 0, 0], r: 3, fi: 1 }, { pos: [7.4, 0.5, 0], r: 3, fi: 0 }], cam = camAt([16, -14, 8], [3, 0, 0]);
  const sc = buildScene(S, COLS, cam, size, view, { smooth: 2, max: 1e9 });
  assert.equal(sc.nw, 1);
  const ow = (i) => S[i].pos, d = sub(ow(2), ow(1)), dl = norm(d), n = d.map((v) => v / dl), x0 = (dl * dl + S[1].r ** 2 - S[2].r ** 2) / (2 * dl), mid = ow(1).map((v, i) => v + n[i] * x0);
  let walls = 0, shells = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) for (const h of hitsAt(sc, x, y)) {
    if (h.kind === 'wall') { walls++; assert.ok(Math.abs(n[0] * (h.p[0] - mid[0]) + n[1] * (h.p[1] - mid[1]) + n[2] * (h.p[2] - mid[2])) < 1e-9, 'on the plane'); }
    else if (h.sphere !== 2) { shells++; assert.ok(sub(h.p, ow(2)).reduce((s, v) => s + v * v, 0) >= S[2].r ** 2 * (1 - 1e-9), 'the peanut\'s surface is never drawn inside the other faction\'s bubble'); }
  }
  assert.ok(walls > 20 && shells > 200);
});

// ───────── the marcher against the reference ─────────
test('the rays\' hits are on the smooth surface, with the reference\'s normal', () => {
  const S = [{ pos: [0, 0, 0], r: 4, fi: 1 }, { pos: [5, 0.5, 0], r: 3.4, fi: 1 }, { pos: [2.5, 4, 1], r: 3, fi: 1 }, { pos: [-4, -3, 0], r: 2.4, fi: 1 }], cam = SCENES.merge.cam;
  const sc = buildScene(S, COLS, cam, size, view, { smooth: 2, max: 1e9 });
  let n = 0, worstF = 0, worstCos = 0;
  for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) {
    const sx = (x + 0.5 - cam.cx) / cam.foc, sy = (y + 0.5 - cam.cy) / cam.foc, d = [0, 1, 2].map((i) => cam.f[i] + sx * cam.r[i] - sy * cam.u[i]), dl = norm(d);
    for (const h of hitsAt(sc, x, y)) {
      const ref = blendedField(S, 2, h.p);
      worstF = Math.max(worstF, Math.abs(ref.f));
      const c = (ref.grad[0] * d[0] + ref.grad[1] * d[1] + ref.grad[2] * d[2]) / dl;
      worstCos = Math.max(worstCos, Math.abs(c * c - h.cos2));
      n++;
    }
  }
  assert.ok(n > 600, String(n));
  assert.ok(worstF < 0.02, `every hit on the zero set of the field (worst |f| ${worstF.toExponential(2)} ly)`);
  assert.ok(worstCos < 1e-3, `the fresnel's cos^2 from the field's gradient (worst ${worstCos.toExponential(2)})`);
});
test('no pixel of a smooth union is left with an odd number of crossings (a missed edge)', () => {
  const sc = buildScene(PEANUT, COLS, camAt([4, -22, 8], [0, 0, 0]), size, view, { smooth: 2, max: 1e9 });
  let odd = 0, tot = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const h = hitsAt(sc, x, y).length; if (h) { tot++; if (h % 2) odd++; } }
  assert.ok(tot > 2000);
  assert.equal(odd, 0);
});
test('the clouds stay fixed to the world: a hit\'s cloud is the volume at its place, smooth or not', () => {
  const sc = buildScene(PEANUT, COLS, camAt([4, -22, 8], [0, 0, 0]), size, view, { smooth: 2, max: 1e9 });
  const hs = hitsAt(sc, 150, 90, 1.5), again = hitsAt(buildScene(PEANUT, COLS, camAt([4, -22, 8.0001], [0, 0, 0]), size, view, { smooth: 2, max: 1e9 }), 150, 90, 1.5);
  assert.ok(hs.length >= 2 && again.length === hs.length);
  for (const h of hs) { const q = hitsAt(sc, 150, 90, 1.5).find((v) => v.t === h.t); assert.equal(q.cloud, h.cloud); }
});

// ───────── an enclosed faction in its own color ─────────
const hue = ([r, g, b]) => { const M = Math.max(r, g, b), m = Math.min(r, g, b), c = M - m; if (!c) return 0; const h = M === r ? ((g - b) / c) % 6 : M === g ? (b - r) / c + 2 : (r - g) / c + 4; return (h * 60 + 360) % 360; };
const sat = ([r, g, b]) => { const M = Math.max(r, g, b), m = Math.min(r, g, b); return M ? (M - m) / M : 0; };
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
test('an enclosed faction shows its own color: its pixels carry its hue, saturated, nowhere near the walls\' pale mix', () => {
  const S = SCENES.enclosed.S, sc = buildScene(S, COLS, SCENES.enclosed.cam, size, view, { smooth: 0, max: 1e9, fill: fillOf('enclosed') });
  const out = draw('enclosed', 0), amber = hue(AMBER), blue = hue(BLUE), seen = [];
  let faces = 0, withShell = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const hs = hitsAt(sc, x, y), cut = hs.filter((h) => h.kind === 'wall' && S[h.sphere[0]].fi !== S[h.sphere[1]].fi && (S[h.sphere[0]].fi === 0 || S[h.sphere[1]].fi === 0));
    if (!cut.length) continue;
    // (a pixel whose ray meets a face of the enclosed bubble's cell: the amber bubble against a blue one)
    for (const w of cut) { faces++; if (hs.some((h) => h.kind === 'shell' && h.t === w.t && S[h.sphere].fi === 0)) withShell++; }
    const o = (y * W + x) * 4;
    if (out[o + 3] >= 20) seen.push([out[o], out[o + 1], out[o + 2]]);
  }
  assert.ok(seen.length > 300, `${seen.length} pixels over the enclosed bubble`);
  const nearAmber = seen.filter((p) => hueGap(hue(p), amber) < hueGap(hue(p), blue)).length;
  assert.equal(nearAmber, seen.length, 'every one nearer the enclosed faction\'s hue than the enclosing faction\'s');
  assert.ok(seen.reduce((a, p) => a + sat(p), 0) / seen.length > 0.2, 'saturated: not the walls\' pale mix of both');
  assert.ok(withShell === faces && faces > 200, `each face has the enclosed faction's own shell layer at its place (${withShell} of ${faces})`);
  let mx = 0, my = 0; for (const p of seen) { const h = (hue(p) * Math.PI) / 180; mx += Math.cos(h); my += Math.sin(h); }
  assert.ok(hueGap((Math.atan2(my, mx) * 180) / Math.PI + 360, amber) < 25, 'the mean hue is amber\'s');
  assert.ok(ENCLOSED_MIX > 0.5 && ENCLOSED_MIX < 1, 'the walls are mostly its color, a little the enclosing faction\'s');
});
test('the enclosed faction\'s walls carry which side it is: packed, and tinted by the shader\'s own rule', () => {
  const sc = buildScene(SCENES.enclosed.S, COLS, SCENES.enclosed.cam, size, view, { cell: TILE, max: 1e9, fill: fillOf('enclosed') }), P = packScene(sc);
  let inK = 0;
  for (let q = 0; q < P.nw; q++) {
    const w = unpackWall(P, q);
    if (!w.reg) continue;
    inK++;
    const fa = SCENES.enclosed.S[sc.orig[w.i]].fi, fb = SCENES.enclosed.S[sc.orig[w.j]].fi;
    assert.equal(w.enc, fa === 0 ? 1 : 2, 'the enclosed side (the amber one: faction 0)');
    assert.ok(fa !== fb);
  }
  assert.ok(inK > 5);
  for (let q = 0; q < P.nw; q++) { const w = unpackWall(P, q); if (!w.reg) assert.ok(w.pm < 0, 'a lens wall keeps its lens depth'); }
  for (const s of ['float ENC_MIX', 'float ENC_WALL_WHITE', 'enc > 0']) assert.ok(BUBBLES_FS.includes(s), s);
});

// ───────── determinism ─────────
test('the work is deterministic: the same picture twice, from a fresh scene each time', () => {
  for (const name of ['merge', 'wallmerge', 'enclosed']) assert.equal(hash(draw(name, 2)), hash(draw(name, 2)), name);
  const a = draw('merge', 2, 3.25), b = draw('merge', 2, 3.25);
  assert.deepEqual(Array.from(a.subarray(0, 4000)), Array.from(b.subarray(0, 4000)));
  assert.notEqual(hash(draw('merge', 2)), hash(draw('merge', 0)), 'and the blend does change a cluster');
  assert.notEqual(hash(draw('enclosed', 0)), '923f487a02cd9b35', 'the enclosed faction is not drawn as it was');
});

// ───────── the card and the harness ─────────
test('the card gets the groups: the blend, the groups of the spheres, the tiles\' blended lists, and the shader that marches them', () => {
  const S = SCENES.merge.S, cam = SCENES.merge.cam, sc = buildScene(S, COLS, cam, size, view, { cell: TILE, smooth: 2, max: 1e9 }), P = packScene(sc);
  assert.equal(P.k, 2);
  assert.equal(P.reach, 2 * SMOOTH_REACH);
  const grp = [0, 1, 2, 3, 4].map((i) => unpackSphere(P, i));
  assert.ok(grp[0].grp === grp[1].grp && grp[1].grp === grp[2].grp && grp[0].grp >= 0, 'the three that overlap: one group');
  assert.equal(grp[4].grp, -1, 'the amber one on its own: none');
  assert.equal(frameUniforms(sc, 0).k, 2);
  // every blended sphere whose reach covers a tile is listed in it
  let listed = 0;
  for (let ty = 0; ty < P.gh; ty++) for (let tx = 0; tx < P.gw; tx++) for (const i of unpackBlendTile(P, tx, ty)) { listed++; assert.ok(sc.grp[i] >= 0); }
  assert.ok(listed > 100);
  // none of them is in the analytic lists
  for (let c = 0; c < sc.gw * sc.gh; c++) for (let e = sc.sStart[c]; e < sc.sStart[c + 1]; e++) assert.equal(sc.grp[sc.sList[e]], -1);
  for (const s of ['uniform float uK, uReach', 'float groupField(', 'void marchGroup(', 'gCount > 0', `const int MAXG = ${SMOOTH_MAXG};`]) assert.ok(BUBBLES_FS.includes(s), s);
  // a blend of 0 packs none
  const P0 = packScene(buildScene(S, COLS, cam, size, view, { cell: TILE, smooth: 0, max: 1e9 }));
  assert.equal(P0.k, 0);
  assert.equal(unpackSphere(P0, 0).grp, -1);
  assert.equal(unpackBlendTile(P0, 5, 5).length, 0);
});
test('the harness: the parity page and the shots carry the smooth cases', () => {
  const root = new URL('..', import.meta.url), page = readFileSync(new URL('dev/gpu-parity.html', root), 'utf8'), cases = readFileSync(new URL('dev/galmap-cases.js', root), 'utf8');
  for (const n of ['smooth-peanut-a', 'smooth-peanut-b', 'smooth-cluster-a', 'smooth-cluster-b', 'smooth-contact', 'smooth-enclosed']) {
    assert.ok(page.includes(`'${n}'`), `${n} is a parity case`);
    assert.ok(cases.includes(`name: 'smooth-${n.split('-')[1]}`) || cases.includes('smooth-cluster-${k}'), `${n} is defined`);
  }
  assert.ok(readFileSync(new URL('dev/galmap-shot.js', root), 'utf8').includes('o.smooth'), 'the shooter takes smooth');
  assert.ok(readFileSync(new URL('src/main.js', root), 'utf8').includes('bubbleSmoothFrom'), '?bubblesmooth= is wired');
});
