// The galaxy map on the card, stage 5 (docs/galaxy-map/gpu-stage5.md): the stars on the card's deck (render/gpu/mapstars.js: a slot a star, its
// static numbers written only when it comes or changes, one float a slot a frame, placed and drawn by the shader, the REALISTIC glint one
// instance), the processor's lean pass for where the stars are (the pick, the sight, the names: the same as stage 4's), the bubbles' set kept
// while it stands, a string's texels kept, the names' hysteresis, and the filled territory's worker falling back to the frames as the
// desktop build (Electron's app://) would meet it. Node has no card: the shader's rules are ported here and checked against stage 4's.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker as NodeWorker } from 'node:worker_threads';
import { StarDeck, SLOT, F_GLINT, F_HOLE, STARS_VS, STARS_FS, REBASE_LY } from '../src/render/gpu/mapstars.js';
import { GeoRec, KIND, STRIDE } from '../src/render/gpu/mapgeo-pack.js';
import { drawMwStars, starRpx } from '../src/flight/galmw.js';
import { mapView, microTier, lookPixels, starLook, screenRadius, systemRadius, GLINT, pickAt, bubbleSet, bubbleItems, bubbleSpheres, bubbleStars, setHash } from '../src/flight/galview.js';
import { FillCache, computeFill, setFillWorker, fillSignatures } from '../src/render/bubblefill.js';
import { text } from '../src/render/gfx.js';
import { buildFileList } from '../electron/build-files.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FOC = 184;

// ───────── a little map: a camera, its projection as panels.js drawGalaxy makes it, and stars ─────────
function scene({ realistic = false, n = 400, seed = 7, dist = 30 } = {}) {
  const cam = { focus: [0, 0, 0], yaw: -1.2, pitch: 0.45, dist, drop: 1, dropTo: 1 }, v = mapView(cam, { w: 320, h: 180 }), z0 = v.planeZ;
  const [C0, C1, C2] = v.C, [f0, f1, f2] = v.f, [r0, r1, r2] = v.r, [u0, u1, u2] = v.u, cx = v.cx, cy = v.cy;
  const projXYZ = (x, y, zz) => { const d0 = x - C0, d1 = y - C1, d2 = zz - C2, z = d0 * f0 + d1 * f1 + d2 * f2; if (z < 0.3) return null; return { x: cx + (FOC * (d0 * r0 + d1 * r1 + d2 * r2)) / z, y: cy - (FOC * (d0 * u0 + d1 * u1 + d2 * u2)) / z, z }; };
  const proj = (p) => projXYZ(p[0], p[1], p[2]);
  proj.xyz = projXYZ; proj.cam = { C0, C1, C2, f0, f1, f2, r0, r1, r2, u0, u1, u2, cx, cy, FOC };
  let h = seed;
  const rnd = () => { h = (Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return h / 4294967296; };
  const CLS = ['O', 'B', 'A', 'F', 'G', 'K', 'M', 'L', 'T', 'D', 'BH'], SPEC = ['G2V', 'K1III', 'M2Iab', 'A0V', 'B8Ia', ''], stars = [];
  for (let i = 0; i < n; i++) {
    const cls = CLS[i % CLS.length], spec = SPEC[i % SPEC.length];
    const inh = rnd() < 0.3;
    stars.push({ id: `s${i}`, pos: [(rnd() - 0.5) * 80, (rnd() - 0.5) * 80, (rnd() - 0.5) * 12], cls, color: [100 + (i % 150), 200, 120], reach: rnd() < 0.7, inhabited: inh, faction: inh ? ['meridian', 'lantern', 'cobalt'][i % 3] : null, pop: inh ? 10 ** (3 + rnd() * 7) : 0,
      raw: spec ? { real: { spec } } : {}, vis: rnd() < 0.1 ? 0.01 : 0.2 + rnd(), exempt: i === 5, hidden: i % 37 === 0, filtered: i % 37 === 0, mcolor: i % 23 === 0 ? [40, 220, 90] : null, name: null });
  }
  const gal = { stars, realistic, mw: { view: v, tier: microTier(dist), planeZ: z0, macro: 0, stems: 1, stemR: 0, markR: 0, marker: 'off', laneA: 0 }, here: { id: 'here', pos: [0, 0, 0], faction: 'meridian', pop: 1e6 }, t: 2 };
  return { gal, ui: { cam, sel: 9 }, proj, z0, v };
}
/** The stars' pass as stage 4 drew it on the card (the processor's instances) and as stage 5 does (the deck), each on its own copy of the stars. */
function bothWays(opts) {
  const A = scene(opts), B = scene(opts), deck = new StarDeck();
  const recA = new GeoRec(true), recB = new GeoRec(true);
  recA.smooth = recB.smooth = true;
  const ras = (S) => ({ x0: 0, y0: S.v.top, w: Math.round(S.v.MW), h: Math.round(S.v.bottom - S.v.top), smooth: true });
  drawMwStars({ gpu: recA, ...ras(A) }, A.gal, A.ui, null, A.proj, A.z0, []);
  drawMwStars({ gpu: recB, ...ras(B), deck }, B.gal, B.ui, null, B.proj, B.z0, []);
  return { A, B, deck, recA, recB };
}

// ───────── the shader's rules, ported (STARS_VS, STARS_FS) ─────────
const f32 = Math.fround;
function vertex(deck, i, u) {
  const o = i * SLOT, F = deck.f, O = deck.O;
  let k = deck.k[i];
  const keep = k < -0.5;
  if (keep) k = 1;
  if (k < 0.02) return null;
  const d = [F[o] - (u.C[0] - O[0]), F[o + 1] - (u.C[1] - O[1]), F[o + 2] - (u.C[2] - O[2])];
  const z = d[0] * u.f[0] + d[1] * u.f[1] + d[2] * u.f[2];
  if (z < 0.3) return null;
  const x = u.cx + (FOC * (d[0] * u.r[0] + d[1] * u.r[1] + d[2] * u.r[2])) / z, y = u.cy - (FOC * (d[0] * u.u[0] + d[1] * u.u[1] + d[2] * u.u[2])) / z;
  if (!(x > -4 && x < u.MW + 4 && y > 14 && y < u.H)) return null;
  const depth = keep ? 1 : Math.max(0.3, Math.min(1, (1.8 * u.dist) / z));
  let r = (F[o + 3] * FOC * u.sizeK) / Math.max(z, 0.05), dim = 1;
  if (r > 4) r = 4 + 5 * (1 - Math.exp(-(r - 4) / 5));
  if (r < 0.5) { dim = Math.max(0.4, r / 0.5); r = 0.5; }
  const glint = (F[o + 7] & F_GLINT) !== 0, a = Math.min(1, k * 1.15 * depth) * F[o + 11] * (keep ? 1 : dim);
  if (!(a > 0)) return null;
  return { x, y, r, a, sigma: F[o + 4] + 0.3 * Math.max(0, r - 0.5), auraA: F[o + 5], n: glint ? Math.max(0, F[o + 6] - (z > 30 ? 1 : 0) - (z > 90 ? 1 : 0)) : 0, glint, hole: (F[o + 7] & F_HOLE) !== 0, c: [F[o + 8], F[o + 9], F[o + 10]] };
}
function lookAt(dx, dy, rad, n, hole) {
  let w = 0;
  const R = Math.ceil(rad);
  if (Math.abs(dx) <= R && Math.abs(dy) <= R) { const dd = Math.sqrt(dx * dx + dy * dy); if (dd <= rad && !(hole && rad > 1 && dd < rad - 1)) w += dd > rad - 1 && rad > 1.2 ? 0.7 : 1; }
  if (rad < 1 && Math.abs(dx) + Math.abs(dy) === 1) w += 0.2;
  const e0 = Math.floor(rad);
  if (dy === 0 && Math.abs(dx) > e0 && Math.abs(dx) - e0 <= n) w += 0.62 * 0.55 ** (Math.abs(dx) - e0 - 1);
  if (dx === 0 && Math.abs(dy) > e0 && Math.abs(dy) - e0 <= n) w += 0.62 * 0.55 ** (Math.abs(dy) - e0 - 1);
  return w;
}
const uniforms = (S) => ({ C: S.v.C, f: S.v.f, r: S.v.r, u: S.v.u, cx: S.v.cx, cy: S.v.cy, dist: S.ui.cam.dist, MW: S.v.MW, H: S.v.H, sizeK: 1 });
const close = (a, b, e = 1e-4) => Math.abs(a - b) <= e * Math.max(1, Math.abs(a), Math.abs(b));

test('the shader\'s glint (STARS_FS lookAt, ported) is lookPixels pixel for pixel: the disc, its dimmer rim, a black hole\'s rim alone, a dot\'s soft neighbors, the cross flare', () => {
  for (let rad = 0.5; rad < 9; rad += 0.053) for (let n = 0; n <= 3; n++) for (const hole of [false, true]) {
    const m = new Map();
    for (const [dx, dy, k] of lookPixels({ rad, n, letter: hole ? 'BH' : 'G' })) m.set(`${dx},${dy}`, (m.get(`${dx},${dy}`) || 0) + k);
    for (let dy = -14; dy <= 14; dy++) for (let dx = -14; dx <= 14; dx++) assert.ok(Math.abs((m.get(`${dx},${dy}`) || 0) - lookAt(dx, dy, rad, n, hole)) < 1e-9, `rad ${rad} n ${n} hole ${hole} at ${dx},${dy}`);
  }
  // (the GLSL has the rules the port has, and looks at the four squares a pixel can overlap; the quad reaches past the flare and the aura)
  for (const s of ['float lookAt(', 'dd <= rad && !(hole && rad > 1.0 && dd < rad - 1.0)', '(dd > rad - 1.0 && rad > 1.2) ? 0.7 : 1.0', 'rad < 1.0 && abs(dx) + abs(dy) == 1.0', '0.62 * pow(0.55, abs(dx) - e0 - 1.0)', 'for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++)', 'w * 4.0 * overlap(vL, dd - 0.25, dd + 0.25)', 'P.x >= fR.z || P.y >= fR.w']) assert.ok(STARS_FS.includes(s), s);
  for (const s of ['max(ceil(r), floor(r) + n)', 'max(h, sigma * 3.0) + 1.5', 'if (r > 4.0) r = 4.0 + 5.0 * (1.0 - exp(-(r - 4.0) / 5.0));', 'max(0.3, min(1.0, 1.8 * uView.w / z))', 'x > -4.0 && x < uWin.x + 4.0 && y > 14.0 && y < uWin.y']) assert.ok(STARS_VS.includes(s), s);
});

for (const realistic of [false, true]) {
  test(`the deck draws stage 4's stars (${realistic ? 'REALISTIC: each glint one instance, not a box a pixel' : 'the standard view'}): each drawn star's place, radius, strength, color, aura and flare by the shader's rules`, () => {
    const { A, B, deck, recA, recB } = bothWays({ realistic });
    // (stage 4's: a STAR instance a star (the aura's, in REALISTIC), and in REALISTIC the glint's boxes; the deck's pass records none of them)
    const starsA = recA.list().filter((e) => e.kind === KIND.STAR);
    assert.ok(starsA.length > 50, `stars drawn (${starsA.length})`);
    assert.equal(recB.list().filter((e) => e.kind === KIND.STAR || e.kind === KIND.BOX).length, 0, 'nothing of the stars recorded by the processor');
    if (realistic) assert.ok(recA.list().filter((e) => e.kind === KIND.BOX).length > 2 * starsA.length, 'stage 4: a box a glint pixel');
    const u = uniforms(B), drawn = [];
    for (let i = 0; i < deck.n; i++) { const g = vertex(deck, i, u); if (g) drawn.push(g); }
    assert.equal(drawn.length, starsA.length, 'the same stars drawn');
    for (const e of starsA) {
      const g = drawn.find((d) => Math.abs(d.x - e.A[0]) < 1e-3 && Math.abs(d.y - e.A[1]) < 1e-3); // (stage 4's instance holds float32s)
      assert.ok(g, `a star at ${e.A[0]}, ${e.A[1]}`);
      if (!realistic) assert.ok(close(g.r, e.A[2]), 'its radius');
      assert.ok(close(g.sigma, e.A[3]) && close(g.auraA, e.B[0]), 'its aura');
      assert.ok(close(g.a, e.C[3]), `its strength ${g.a} ${e.C[3]}`);
      for (let c = 0; c < 3; c++) assert.ok(close(g.c[c], e.C[c], 1e-6), 'its color');
    }
    if (realistic) {
      // (each glint's pixels, as lookPixels' boxes laid them, from the deck's one instance)
      for (const s of A.gal.stars) {
        if (!s.at) continue;
        const sb = B.gal.stars[A.gal.stars.indexOf(s)], g = vertex(deck, deck.slotOf(sb), u), look = starLook(s, B.proj(s.pos).z);
        assert.equal(g.n, look.n, 'the flare a pixel shorter far off');
        assert.equal(g.hole, look.letter === 'BH');
        assert.ok(close(g.r, starRpx(sb)), 'its disc the radius the names are placed by');
      }
    }
  });
}

test('the processor\'s lean pass leaves what stage 4 left: each star\'s place and foot, the drawn and footed lists in order, its drawn radius when asked, the sight\'s pick', () => {
  for (const realistic of [false, true]) {
    const { A, B } = bothWays({ realistic });
    for (let i = 0; i < A.gal.stars.length; i++) {
      const a = A.gal.stars[i], b = B.gal.stars[i];
      assert.deepEqual(b.at, a.at, `${a.id}'s place`); assert.deepEqual(b.foot, a.foot, `${a.id}'s foot`);
      assert.equal(starRpx(b), a.rpx || 0, `${a.id}'s drawn radius`);
    }
    assert.deepEqual(B.gal.mwAt.map((s) => s.id), A.gal.mwAt.map((s) => s.id));
    assert.deepEqual(B.gal.mwFoot.map((s) => s.id), A.gal.mwFoot.map((s) => s.id));
    assert.deepEqual(B.gal.mwBub.map((s) => s.id), bubbleStars(B.gal, B.gal.mw).map((s) => s.id), 'the bubbles\' stars, bubbleStars\' rule and order');
    const [x, y] = B.gal.mwOverAt, over = pickAt(B.gal.mwFoot, x, y, 12);
    assert.equal(B.gal.mwOver, over, 'the sight\'s star: pickAt\'s');
  }
});

test('the deck: a slot a star, static numbers written only when a star comes or its record changes, its strength sent only when it changed, a frame with nothing new sends nothing', () => {
  const S = scene({ n: 1500 }), deck = new StarDeck(), rec = new GeoRec(true);
  rec.smooth = true;
  const frame = () => drawMwStars({ gpu: rec, x0: 0, y0: 18, w: 212, h: 144, smooth: true, deck }, S.gal, S.ui, null, S.proj, S.z0, []);
  const sent = () => { deck.lo = Infinity; deck.hi = -1; }; // (what the card's draw does once it has sent the written slots)
  frame(); sent();
  assert.equal(deck.n, S.gal.stars.length); assert.equal(deck.stats.wrote, S.gal.stars.length);
  const stamp = deck.stamp, epoch = deck.epoch;
  frame();
  assert.equal(deck.stats.wrote, 0, 'nothing written again'); assert.equal(deck.stamp, stamp, 'the same frame: the card keeps it'); assert.equal(deck.epoch, epoch);
  S.gal.stars[3].reach = !S.gal.stars[3].reach; S.gal.stars[4].vis = 0.77;
  frame();
  assert.equal(deck.stats.wrote, 1, 'only the changed record'); assert.notEqual(deck.stamp, stamp);
  assert.equal(deck.lo, deck.slotOf(S.gal.stars[3])); assert.equal(deck.hi, deck.slotOf(S.gal.stars[3]), 'its slot alone to send');
  // (stars leave: their slots let go, the rest kept; most gone and the slots move down, every one to be sent again)
  const keep = S.gal.stars.slice(0, 100), gone = S.gal.stars.slice(100);
  S.gal.stars = keep; frame();
  assert.ok(gone.every((s) => !deck.has(s)) && keep.every((s) => deck.has(s)));
  assert.equal(deck.n, 100, 'compacted'); assert.ok(keep.every((s, i) => deck.slotOf(s) === i && deck.recs[i] === s), 'in their order');
  assert.ok(keep.every((s, i) => deck.f[i * SLOT] === Math.fround(s.pos[0] - deck.O[0])), 'their numbers moved with them');
  // (the camera far from the origin: every slot written again round a new one; the view changed: likewise)
  S.v.C[0] += 2 * REBASE_LY; frame(); S.v.C[0] -= 2 * REBASE_LY;
  assert.ok(deck.stats.wrote === 0 && deck.lo === 0 && deck.hi === 99 && keep.every((s, i) => deck.f[i * SLOT] === Math.fround(s.pos[0] - deck.O[0]))); // (2026-12-27, galmap-hitch: the origin moved, the places moved in place, all sent, no record written again)
  S.gal.realistic = true; frame();
  assert.equal(deck.stats.wrote, 100);
  assert.ok(keep.every((s, i) => (deck.f[i * SLOT + 7] & F_GLINT) !== 0));
});

test('the deck on the card: its buffers sent where they changed (the strengths\' changed range, the written slots), one instanced draw, additive', () => {
  const calls = [], gl = new Proxy({ isContextLost: () => false, getShaderParameter: () => true, getProgramParameter: () => true, getUniformLocation: (p, n) => n, getAttribLocation: (p, n) => n,
    createProgram: () => ({}), createShader: () => ({}), createBuffer: () => ({}), createVertexArray: () => ({}),
    bufferData: (t, d) => calls.push(['data', d.byteLength]), bufferSubData: (t, o, d) => calls.push(['sub', o, d.byteLength]), drawArraysInstanced: (m, f, c, n) => calls.push(['draw', n]), blendFunc: (a, b) => calls.push(['blend', a, b]) },
  { get: (o, k) => (k in o ? o[k] : /^[A-Z_0-9]+$/.test(k) ? k : () => {}) });
  const S = scene(), deck = new StarDeck(), rec = new GeoRec(true), m = { gl, generation: 1 };
  const frame = () => drawMwStars({ gpu: rec, x0: 0, y0: 18, w: 212, h: 144, smooth: true, deck }, S.gal, S.ui, null, S.proj, S.z0, []);
  const u = { ...uniforms(S), foc: FOC, ras: [0, 18, 212, 144] };
  frame(); deck.draw(m, 320, 180, 1, u);
  assert.deepEqual(calls.filter((c) => c[0] === 'data').map((c) => c[1]), [deck.cap * SLOT * 4, deck.cap * 4], 'first: both buffers whole');
  assert.deepEqual(calls.find((c) => c[0] === 'draw'), ['draw', deck.n]); assert.deepEqual(calls.find((c) => c[0] === 'blend'), ['blend', 'ONE', 'ONE']);
  calls.length = 0; frame(); deck.draw(m, 320, 180, 1, u);
  assert.equal(calls.filter((c) => c[0] === 'data' || c[0] === 'sub').length, 0, 'nothing changed: nothing sent');
  calls.length = 0; S.gal.stars[10].vis = 0.5; S.gal.stars[20].vis = 0.4; frame(); deck.draw(m, 320, 180, 1, u);
  const i10 = deck.slotOf(S.gal.stars[10]), i20 = deck.slotOf(S.gal.stars[20]);
  assert.deepEqual(calls.filter((c) => c[0] === 'sub'), [['sub', Math.min(i10, i20) * 4, (Math.abs(i20 - i10) + 1) * 4]], 'the strengths that changed, one range');
});

// ───────── the bubbles' set, the text's texels, the names ─────────
test('the bubbles\' set is the last frame\'s very object while its stars stand (its hashes worked out once), a new one when a star, a population or where you are changes', () => {
  const S = scene(), stars = bubbleStars(S.gal, S.gal.mw);
  const a = bubbleSet(S.gal, S.gal.mw, stars, false), b = bubbleSet(S.gal, S.gal.mw, stars.slice(), false);
  assert.equal(a, b);
  const want = bubbleSpheres(bubbleItems(S.gal, S.gal.mw, stars));
  assert.deepEqual([...a.spheres], want.spheres, 'bubbleSpheres(bubbleItems(...))\'s spheres'); assert.deepEqual(a.facs, want.facs);
  assert.equal(setHash(a), setHash(b)); assert.equal(fillSignatures(a.spheres, 1.2), fillSignatures(b.spheres, 1.2), 'the fill\'s signatures kept');
  stars[0].pop *= 3;
  const c = bubbleSet(S.gal, S.gal.mw, stars, false);
  assert.notEqual(c, a); assert.notEqual(fillSignatures(c.spheres, 1.2)[0], fillSignatures(a.spheres, 1.2)[0]);
  assert.notEqual(bubbleSet(S.gal, S.gal.mw, stars.slice(1), false), c);
  assert.notEqual(bubbleSet(S.gal, S.gal.mw, stars, true), bubbleSet(S.gal, S.gal.mw, stars, false), 'where you are among the stars or not');
});

test('a string\'s texels are worked out once and laid again: the very boxes, in order, of drawing it afresh, at 1X and on finer UIs, at any place', () => {
  for (const k of [1, 2, 3, 6]) for (const [str, x, y] of [['GALAXY MAP · SOL', 4, 3], ['THAL 9258', 37.4, 81.6], ['1,000 / 100 LY', 120.5, 160.49], ['THAL 9258', 12.51, 9.5]]) {
    const fresh = new GeoRec(false), kept = new GeoRec(false);
    fresh.setK(k); kept.setK(k); fresh.merge = kept.merge = true;
    fresh.text = undefined; // (the recorder without stage 5's cache: gfx.js draws the string itself)
    const e0 = text(fresh, str, x, y, [110, 140, 125], 0.85);
    text(kept, 'WARM', 1, 1, [1, 2, 3], 1); kept.reset(); // (another string first: the cache holds more than one)
    const e1 = text(kept, str, x, y, [110, 140, 125], 0.85), e2 = text(kept, str, x, y, [110, 140, 125], 0.85);
    assert.equal(e1, e0); assert.equal(e2, e0);
    const half = kept.data().slice(0, kept.n * STRIDE / 2), want = fresh.data();
    assert.equal(kept.n, 2 * fresh.n, `${str} at k ${k}`);
    assert.deepEqual(Array.from(half), Array.from(want), `${str} at k ${k}: the same boxes`);
  }
});

test('names shown last frame hold their places a little longer (a still map names the same stars either way)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/flight/panels.js'), 'utf8');
  assert.match(src, /- \(NAMED\.has\(s\) \? NAME_HOLD : 0\)/);
  assert.match(src, /NAMED = namedNow;/);
});

// ───────── the filled territory's worker, as the desktop build meets it ─────────
const shell = () => { const out = []; for (let i = 0; i < 24; i++) { const z = 1 - (2 * (i + 0.5)) / 24, rho = Math.sqrt(1 - z * z), ph = i * Math.PI * (3 - Math.sqrt(5)); out.push({ pos: [rho * Math.cos(ph) * 6, rho * Math.sin(ph) * 6, z * 6], r: 3.6, fi: 0 }); } return out; };
async function fillWith(WorkerClass, frames = 400) {
  const had = globalThis.Worker;
  globalThis.Worker = WorkerClass;
  setFillWorker(true);
  try {
    const fc = new FillCache(4, 2), sp = shell();
    for (let i = 0; i < frames; i++) { const r = fc.request(sp, 1.2); if (r && !fc.active && r.regions) return { r, fc, i }; await new Promise((ok) => setTimeout(ok, 0)); }
    return { r: null, fc };
  } finally { globalThis.Worker = had; setFillWorker(true); }
}
test('a worker whose module will not load (Electron\'s app:// may serve none): the error turns it off and the fill is worked out in the frames, the same fill', async () => {
  let made = 0;
  class Fails { constructor(url, o) { made++; assert.equal(o.type, 'module'); assert.match(String(url), /bubblefill-worker\.js$/); this.l = []; setTimeout(() => this.onerror && this.onerror(new Event('error')), 0); } addEventListener(t, f) { this.l.push(f); } removeEventListener() {} postMessage() {} }
  const { r, i } = await fillWith(Fails);
  assert.equal(made, 1, 'tried once, not again');
  assert.ok(r, `the fill came (frame ${i})`);
  assert.deepEqual(r.regions.length, computeFill(shell(), { close: 1.2 }).regions.length);
});
test('a worker that loads but answers with an error, or will not take the job: the frames\' way, not posted again and again', async () => {
  let posts = 0;
  class Errs { constructor() { this.l = []; } addEventListener(t, f) { this.l.push(f); } removeEventListener(t, f) { this.l = this.l.filter((g) => g !== f); } postMessage(m) { posts++; setTimeout(() => { for (const f of this.l.slice()) f({ data: { id: m.id, error: 'no' } }); }, 0); } }
  const a = await fillWith(Errs);
  assert.ok(a.r, 'the fill came'); assert.equal(posts, 1);
  class Throws { constructor() { this.l = []; } addEventListener(t, f) { this.l.push(f); } removeEventListener(t, f) { this.l = this.l.filter((g) => g !== f); } postMessage() { throw new Error('DataCloneError'); } }
  const b = await fillWith(Throws);
  assert.ok(b.r, 'the fill came');
});
test('as Electron loads it: the worker\'s address (beside bubblefill.js under app://game/) is a file the desktop build carries and serves, and its module loads with no page round it and answers a job with computeFill\'s fill', async () => {
  const url = new URL('./bubblefill-worker.js', 'app://game/src/render/bubblefill.js'), rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  assert.equal(rel, 'src/render/bubblefill-worker.js');
  const files = buildFileList({ dev: false });
  assert.ok(files.includes(rel), 'packaged'); assert.ok(files.includes('src/render/bubblefill.js'));
  assert.doesNotMatch(rel, /(^|[\\/])(electron|\.git|node_modules)([\\/]|$)/, 'electron/main.js serve() does not refuse it');
  const main = fs.readFileSync(path.join(ROOT, 'electron/main.js'), 'utf8');
  assert.match(main, /scheme: 'app', privileges: \{ standard: true, secure: true/, 'app:// is a standard, secure scheme (a module worker needs both)');
  // (its imports: only what the build carries)
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  for (const m of src.matchAll(/from '([^']+)'/g)) assert.ok(files.includes(path.posix.join('src/render', m[1])), m[1]);
  // (the module in a thread with no document or window: a worker's own world)
  const boot = `import { parentPort } from 'node:worker_threads'; globalThis.self = { postMessage: (m, t) => parentPort.postMessage(m, t) }; parentPort.on('message', (m) => self.onmessage({ data: m })); await import(${JSON.stringify(pathToFileURL(path.join(ROOT, rel)).href)});`;
  const w = new NodeWorker(new URL(`data:text/javascript,${encodeURIComponent(boot)}`));
  try {
    const sp = shell(), res = await new Promise((ok, no) => { w.once('message', ok); w.once('error', no); w.postMessage({ id: 7, close: 1.2, spheres: sp }); });
    assert.equal(res.id, 7); assert.ok(!res.error, res.error);
    const want = computeFill(shell(), { close: 1.2 });
    assert.equal(res.res.regions.length, want.regions.length);
    assert.deepEqual(Array.from(res.res.atlas.data), Array.from(want.atlas.data), 'the same fill');
  } finally { await w.terminate(); }
});

test('the haze\'s count of the spheres that reach the picture stops once past the cap (all the card\'s path asks is whether it is under it), the same count under it', async () => {
  const { hazeCount } = await import('../src/render/haze.js');
  const S = scene({ n: 900 }), v = S.v, cam = { C: v.C, f: v.f, r: v.r, u: v.u, cx: v.cx, cy: v.cy, foc: FOC };
  const sp = S.gal.stars.map((s, i) => ({ pos: s.pos, r: 1 + (i % 5), fi: i % 3 })), size = { w: 320, h: 180 }, view = { x0: 0, y0: 18, x1: 212, y1: 162 };
  const all = hazeCount(sp, cam, size, view);
  assert.ok(all > 100 && all < sp.length, `some reach it (${all})`);
  assert.equal(hazeCount(sp, cam, size, view, null, all), all, 'at the cap: counted whole');
  assert.equal(hazeCount(sp, cam, size, view, null, 50), 51, 'past it: done at cap + 1');
});

test('the world update while panning: a sync whose regions stand writes only the walls added or dropped, the very texels the whole wall pass writes', async () => {
  const { BubbleWorld } = await import('../src/render/gpu/bubbles-world.js');
  const base = shell(), extra = [];
  for (let i = 0; i < 40; i++) extra.push({ pos: [12 + (i % 8) * 2.2, -6 + Math.floor(i / 8) * 2.4, (i % 3) - 1], r: 1.6 + (i % 4) * 0.3, fi: 1 + (i % 2) });
  const fill = computeFill(base, { close: 1.2 });
  fill.posOf = base.map((s) => s.pos);
  assert.ok(fill.regions.length > 0, 'the shell holds a pocket');
  const facs = ['meridian', 'lantern', 'cobalt'], cols = [[1, 2, 3], [4, 5, 6], [7, 8, 9]], A = new BubbleWorld(), B = new BubbleWorld();
  let shortcuts = 0;
  for (let f = 0; f < 12; f++) {
    const set = base.concat(extra.filter((_, i) => (i + f) % 5 !== 0 && i < 30 + f)); // (a few of the far spheres in and out each frame, as a pan brings them)
    const wasKey = A.regKey;
    A.sync(set, facs, cols, fill, { kS: 0.5, C: [0, 0, 30] });
    B.encBy = null; // (B: the whole wall pass every time)
    B.sync(set, facs, cols, fill, { kS: 0.5, C: [0, 0, 30] });
    if (f && A.regKey === wasKey) shortcuts++;
    assert.equal(A.wcap, B.wcap); assert.equal(A.nrw, B.nrw);
    assert.deepEqual(Array.from(A.tex.uWall.data.subarray(0, 8 * (A.wcap + A.nrw))), Array.from(B.tex.uWall.data.subarray(0, 8 * (B.wcap + B.nrw))), `frame ${f}: the same walls`);
  }
  assert.ok(shortcuts > 3, `the regions stood in most frames (${shortcuts})`);
});
