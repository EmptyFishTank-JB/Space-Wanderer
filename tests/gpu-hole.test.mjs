// A black hole on the graphics card (RENDERER: GPU), as far as Node can see it: what the shader is made of (its text, its
// numbers the same as accretion.js's and gpu-hole.js's, its block's size), what it is handed (gpu-hole.js planHole, packHole:
// the flares and the hot spot on the processor's own fixed schedules, the jets' curves as the processor draws them), and
// render-post.js's holeOnCard with a stand-in for the card: one that fails gives the processor's picture exactly, one that
// draws with the processor's own drawers gives it too. The card itself is tried in a browser (tools/gpu-parity.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { skyFor } from '../src/render/sky.js';
import { FOCAL } from '../src/render/celestial.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { SpaceRenderer } from '../src/flight/render.js';
import {
  holeGas, makeView, flaresAt, hotSpotAt, jetCurve, JET_S, DPHI, NPHI, B_CRIT, FL, GAS_TABLES, bendTable,
} from '../src/flight/accretion.js';
import { HOLE_FS, HOLE_VS, HOLE_FLOATS, HOLE_VEC4, MAX_FLARES, JET_POINTS, JET_CHUNK, JET_CHUNKS, HEAD } from '../src/flight/gpu-hole-glsl.js';
import { planHole, packHole, jetPolylines, AT, FLARE_FLOATS } from '../src/flight/gpu-hole.js';
import { SAMPLERS, setGpuHoleForTest } from '../src/flight/gpu-hole-draw.js';

const FEED = 'mw1:-1.-1.-1.32', SGRA = 'real:sagittarius-a';
/** A system's hole, its gas, and a view of it: the eye el degrees above the disk, the picture's axes square to it (render.js gasView). */
function holeAt(id, el = 20, t = 5, mod = null) {
  const sc = systemScene(MW1_SEED, id, data.space, 0);
  sc.wlead = 0; sc.stations = []; sc.station = null; sc.bases = [];
  const star = sc.star; sc.bodies = [star]; sc.byId = { star };
  if (mod) mod(star);
  const G = holeGas(star, sc), n = G ? G.n : [0, 0, 1], a = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], p1 = v3.norm(v3.cross(n, a)), e = (el * Math.PI) / 180;
  const c = v3.add(v3.mul(p1, Math.cos(e)), v3.mul(n, Math.sin(e))), f = v3.mul(c, -1), r = v3.norm(v3.cross(f, n)), u = v3.cross(r, f);
  const ex = v3.norm(v3.sub(r, v3.mul(c, v3.dot(r, c)))), ey = v3.cross(c, ex);
  return { sc, star, G, c, ex, ey, V: G ? makeView(G, c, ex, ey, t) : null, cam: { p: c, f, r, u } };
}
const plan = (V, t = 5, jets = true, L = 60) => planHole({ W: 320, H: 180, cx: 160, cy: 90, L, iz: 1e-6, izNear: 2e-6, t, V, jets });
const pack = (p, grid = false) => packHole(p, grid, new Float64Array(HOLE_FLOATS));
/** The block's vec4 k, as an array. */
const vec = (B, k) => [B[k * 4], B[k * 4 + 1], B[k * 4 + 2], B[k * 4 + 3]];

// ── the shader's text ──
test("the hole's shader: GLSL ES 3.00 in the worlds' own shape (one block, the samplers a unit each, two outputs, no discard, balanced)", () => {
  for (const src of [HOLE_VS, HOLE_FS]) assert.ok(src.startsWith('#version 300 es\n'), 'version first');
  for (const p of ['float', 'int', 'sampler2D']) assert.match(HOLE_FS, new RegExp(`^precision highp ${p};$`, 'm'), p);
  assert.doesNotMatch(HOLE_FS, /\bdiscard\b/);
  assert.equal([...HOLE_FS.matchAll(/uniform\s+Hole\s*\{/g)].length, 1);
  assert.match(HOLE_FS, /layout\(std140\) uniform Hole \{/);
  const samplers = [...HOLE_FS.matchAll(/^uniform\s+(?:highp\s+)?(sampler\w+)\s+(\w+);/gm)].map((m) => m[2]).sort();
  assert.deepEqual(samplers, Object.keys(SAMPLERS).sort());
  assert.equal(new Set(Object.values(SAMPLERS)).size, Object.keys(SAMPLERS).length, 'a unit each');
  assert.ok(Object.values(SAMPLERS).every((u) => u >= 8 && u < 16), 'away from the worlds drawer\'s units (0 to 3), inside the 16 a fragment shader is sure of');
  assert.equal([...HOLE_FS.matchAll(/^uniform\s/gm)].length, Object.keys(SAMPLERS).length, 'no loose uniforms but the samplers (the block is its own)');
  assert.match(HOLE_FS, /layout\(location = 0\) out vec4 oColor;/);
  assert.match(HOLE_FS, /layout\(location = 1\) out vec4 oDepth;/);
  // balanced, and every loop with a constant bound (a card's compiler may not take another)
  for (const [o, c] of ['()', '{}', '[]']) assert.equal(HOLE_FS.split(o).length, HOLE_FS.split(c).length, `${o}${c} balanced`);
  const loops = [...HOLE_FS.matchAll(/for \(int (\w+) = [^;]+; ([^;]+);/g)];
  assert.ok(loops.length >= 10, `${loops.length} loops`);
  for (const m of loops) assert.match(m[2], /^\w+ < (\d+|\w+|END|NPHI|MAXF|NCH|CH)$/, `a bounded loop on ${m[1]}: ${m[2]}`);
  // (every function the text calls is defined above or is a builtin: the cheap look for a typo a browser would report as a build error)
  const defined = new Set([...HOLE_FS.matchAll(/^(?:float|vec[234]|int|void|bool|vec3|ivec2)\s+(\w+)\(/gm)].map((m) => m[1]));
  const builtin = new Set(['for', 'if', 'vec2', 'vec3', 'vec4', 'ivec2', 'uvec4', 'float', 'int', 'uint', 'bool', 'min', 'max', 'abs', 'floor', 'ceil', 'fract', 'clamp', 'mix', 'exp', 'log', 'pow', 'sqrt', 'sin', 'cos', 'atan', 'length', 'dot', 'texelFetch', 'textureSize', 'round', 'floatBitsToUint', 'main', 'layout', 'while', 'return']);
  for (const m of HOLE_FS.matchAll(/\b([a-zA-Z_]\w*)\(/g)) assert.ok(defined.has(m[1]) || builtin.has(m[1]) || /^z(De|En)code$/.test(m[1]), `${m[1]} is defined or a builtin`); // (zDecode, zEncode: the shared frame's depth snippet, spliced in at build: frame.js)
});

test("the shader's numbers are accretion.js's and gpu-hole.js's: the paths' table, the angles, the flares, the jets' points", () => {
  const ints = Object.fromEntries([...HOLE_FS.matchAll(/const int (\w+) = (\d+);/g)].map((m) => [m[1], +m[2]]));
  const floats = Object.fromEntries([...HOLE_FS.matchAll(/const float (\w+) = ([\d.e+-]+);/g)].map((m) => [m[1], +m[2]]));
  assert.equal(ints.NPHI, NPHI); assert.equal(ints.END, NPHI - 3); assert.equal(floats.DPHI, DPHI);
  assert.ok(Math.abs(floats.B_CRIT - B_CRIT) < 1e-12);
  assert.equal(ints.RAD_N, GAS_TABLES.RAD_N); assert.equal(ints.LUT_N, GAS_TABLES.LUT_N); assert.equal(ints.PN_W, GAS_TABLES.PN_W); assert.equal(ints.PN_H, GAS_TABLES.PN_H);
  assert.equal(ints.MAXF, MAX_FLARES); assert.equal(ints.MAXP, JET_POINTS); assert.equal(ints.CH, JET_CHUNK); assert.equal(ints.NCH, JET_CHUNKS);
  assert.equal(JET_POINTS, JET_S.length);
  assert.equal(JET_CHUNKS, Math.ceil((JET_POINTS - 1) / JET_CHUNK), 'the chunks cover every stretch');
  // the table fits a texture every WebGL2 card has (2048 at least), and the block fits the 16384 bytes every one has
  const T = bendTable();
  assert.ok(NPHI <= 2048 && T.nb <= 2048);
  assert.ok(HOLE_FLOATS * 4 <= 16384, `the block is ${HOLE_FLOATS * 4} bytes`);
  // the block the shader declares: its vec4s add up to what packHole writes
  const head = [...HOLE_FS.matchAll(/^\s*vec4 (h\d+);/gm)].length;
  assert.equal(head, HEAD);
  const arrays = [...HOLE_FS.matchAll(/vec4 (\w+)\[([^\]]+)\];/g)].map((m) => [m[1], m[2].replace(/\bMAXF\b/g, MAX_FLARES).replace(/\bNCH\b/g, JET_CHUNKS).replace(/\bMAXP\b/g, JET_POINTS)]);
  assert.deepEqual(arrays.map((a) => a[0]), ['uFL', 'uPL', 'uPB', 'uCh', 'uPt', 'uCp']); // (uCp: the companion star's vec4s, added last)
  const sizes = arrays.map(([, e]) => Function(`return ${e}`)());
  assert.equal(HEAD + sizes.reduce((a, b) => a + b, 0), HOLE_VEC4);
  assert.equal(HOLE_VEC4 * 4, HOLE_FLOATS);
  assert.deepEqual([AT.flares, AT.hdr, AT.box, AT.chunks, AT.points], [HEAD, HEAD + sizes[0], HEAD + sizes[0] + 4, HEAD + sizes[0] + 8, HEAD + sizes[0] + 8 + sizes[3]]);
  assert.equal(AT.points + sizes[4], AT.comp, 'the jets points end where the companion part begins'); assert.equal(AT.comp + sizes[5], HOLE_VEC4, 'the last part ends the block'); // (the companion star's part added: the block's end moved)
});

// ── what the shader is handed ──
test('the flares in the block are the processor\'s schedule (flaresAt, from the hole\'s seed): the same flares at the same moments, at most MAX_FLARES', () => {
  const { G, c, ex, ey } = holeAt(FEED);
  let most = 0, seen = 0;
  for (let t = 0; t < 120; t += 0.37) {
    const V = makeView(G, c, ex, ey, t), fl = flaresAt(G.seed, t, V.P), B = pack(plan(V, t));
    assert.equal(V.nfl, fl.length); assert.equal(B[2], fl.length, 'the count in the head');
    assert.ok(fl.length <= MAX_FLARES, `${fl.length} at ${t}`);
    most = Math.max(most, fl.length);
    fl.forEach((f, i) => {
      seen++;
      const a = vec(B, AT.flares + i * 3), b = vec(B, AT.flares + i * 3 + 1), d = vec(B, AT.flares + i * 3 + 2);
      assert.ok(Math.abs(a[0] - Math.cos(f.ang)) < 1e-12 && Math.abs(a[1] - Math.sin(f.ang)) < 1e-12, 'its angle');
      assert.equal(a[2], f.R, 'its radius');
      assert.ok(Math.abs(b[3] - 3.0 * f.env * (f.loop ? 0.9 : 1)) < 1e-12, 'its brightness, from its envelope');
      assert.equal(d[0], f.loop ? 1 : 0, 'an arch or a plume');
      assert.ok(d[3] === 1 || d[3] === -1, 'a side of the plane');
      for (let k = 0; k < FLARE_FLOATS; k++) assert.equal(B[AT.flares * 4 + i * 12 + k], V.FA[i * FL + k], `float ${k} of flare ${i}: makeView's own`);
    });
  }
  assert.ok(seen > 100 && most >= 2, `flares seen ${seen}, most at once ${most}`);
  assert.equal(FLARE_FLOATS, FL);
  // the same time, the same block; another seed, another (the schedule is the seed's)
  const t = 33.3, V1 = makeView(G, c, ex, ey, t), V2 = makeView({ ...G, seed: G.seed + 1 }, c, ex, ey, t);
  assert.deepEqual([...pack(plan(V1, t))], [...pack(plan(makeView(G, c, ex, ey, t), t))]);
  assert.notDeepEqual([...pack(plan(V1, t))], [...pack(plan(V2, t))]);
});

test('the hot spot in the block is the processor\'s (hotSpotAt): on for its part of the cycle, circling at the innermost orbit', () => {
  const { G, c, ex, ey } = holeAt(SGRA, 25);
  assert.equal(G.style, 'observed');
  let on = 0, off = 0;
  for (let t = 0; t < 200; t += 0.9) {
    const V = makeView(G, c, ex, ey, t), B = pack(plan(V, t, false)), h = hotSpotAt(G.seed, t), a = vec(B, 13), b = vec(B, 14);
    assert.equal(b[2], h ? 1 : 0, `on at ${t}`);
    if (h) {
      on++;
      assert.ok(Math.abs(a[0] - h.R * Math.cos(h.ang)) < 1e-9 && Math.abs(a[1] - h.R * Math.sin(h.ang)) < 1e-9, 'its place on the ring');
      assert.ok(Math.abs(b[0] - 1.15 * h.env) < 1e-12, 'its strength');
    } else off++;
  }
  assert.ok(on > 30 && off > 30, `${on} on, ${off} off`);
  // no flares for the observed hole, and none in the head when the style has none
  assert.equal(pack(plan(makeView(G, c, ex, ey, 5), 5, false))[2], 0);
});

test("the jets in the block are the processor's curves (jetCurve: render.js jets draws the same): each jet's two images, the near one flagged, the hidden points marked, circles and boxes round them", () => {
  const { G, c, ex, ey } = holeAt(FEED, 15);
  assert.equal(G.jets, true);
  const t = 12.4, V = makeView(G, c, ex, ey, t), p = plan(V, t), B = pack(p), rsPx = (60 * 0.42) / B_CRIT;
  assert.equal(p.curves.length, 2);
  let nears = 0;
  [1, -1].forEach((sg, ji) => {
    const cu = jetCurve(V, 160, 90, rsPx, sg);
    assert.deepEqual(p.curves[ji].X, cu.X); assert.equal(p.curves[ji].near, cu.near);
    nears += cu.near ? 1 : 0;
    for (let w = 0; w < 2; w++) {
      const q = ji * 2 + w, h = vec(B, AT.hdr + q), X = w ? cu.X2 : cu.X, Y = w ? cu.Y2 : cu.Y, box = vec(B, AT.box + q);
      assert.equal(h[0], JET_POINTS); assert.equal(h[1], cu.near ? 1 : 0); assert.equal(h[2], cu.sinp); assert.ok(Math.abs(h[3] - Math.sin(cu.psi)) < 1e-15);
      let visible = 0;
      for (let i = 0; i < JET_POINTS; i++) {
        const pt = vec(B, AT.points + q * JET_POINTS + i);
        if (Number.isFinite(X[i]) && Number.isFinite(Y[i])) {
          visible++;
          assert.deepEqual([pt[0], pt[1], pt[2]], [X[i], Y[i], cu.S[i]]);
          assert.ok(pt[0] >= box[0] && pt[0] <= box[2] && pt[1] >= box[1] && pt[1] <= box[3], 'a point is in its curve\'s box');
          const ch = vec(B, AT.chunks + q * JET_CHUNKS + Math.min(JET_CHUNKS - 1, Math.floor(Math.min(i, JET_POINTS - 2) / JET_CHUNK))), r2 = (pt[0] - ch[0]) ** 2 + (pt[1] - ch[1]) ** 2;
          assert.ok(r2 <= ch[2] ** 2 + 1e-9, 'a point is in its chunk\'s circle');
        } else assert.ok(pt[0] < -1e8, 'a hidden point is marked');
      }
      assert.ok(visible > 20, `${visible} points of the ${w ? 'second' : 'direct'} image on the picture`);
    }
  });
  assert.equal(nears, 1, 'one jet toward us, one away');
  assert.deepEqual([B[15 * 4], B[15 * 4 + 1]], [1, 1], 'a jet before the lens and one after');
  // each chunk's circle holds every splat of its stretches: a point's reach (2.6 widths) round every point of the chunk is inside it
  const polys = jetPolylines(jetCurve(V, 160, 90, rsPx, 1), rsPx, t);
  for (const P of polys) P.chunks.forEach((ch, k) => { if (ch[0] < -1e8) return; for (let i = k * JET_CHUNK; i <= Math.min(JET_POINTS - 1, (k + 1) * JET_CHUNK); i++) if (P.pts[i][0] > -1e8) assert.ok(Math.hypot(P.pts[i][0] - ch[0], P.pts[i][1] - ch[1]) <= ch[2] - 2.6, 'room for the splats round it'); });
  // no jets: nothing in the headers, and the pass covers only the lens's box
  const none = plan(V, t, false), Bn = pack(none);
  assert.deepEqual(none.draw, none.box); assert.deepEqual([Bn[15 * 4], Bn[15 * 4 + 1]], [0, 0]);
  for (let q = 0; q < 4; q++) assert.equal(vec(Bn, AT.hdr + q)[0], 0);
  // the hole's head: where it is, how big, its depth
  const a = vec(B, 1), b = vec(B, 2);
  assert.deepEqual(a, [160, 90, 60, 192]); assert.ok(Math.abs(b[0] - 25.2) < 1e-9 && b[2] === 1e-6 && b[3] === 2e-6);
});

test('the pass covers the lens\'s box and the jets\' (cut to the picture); a hole nowhere on it has no plan; a lone hole has no gas in the block', () => {
  const { V } = holeAt(FEED, 15), p = plan(V), [x0, y0, x1, y1] = p.draw;
  assert.ok(x0 === 0 && y0 === 0 && x1 === 319 && y1 === 179, `the jets reach the picture's edges: ${p.draw}`);
  assert.deepEqual(p.box, [0, 0, 319, 179], 'the lens\'s box cut to the picture');
  assert.equal(planHole({ W: 320, H: 180, cx: 900, cy: 90, L: 60, iz: 1e-6, izNear: 2e-6, t: 1, V: null, jets: false }), null, 'far off the picture');
  const far = planHole({ W: 320, H: 180, cx: 400, cy: 90, L: 30, iz: 1e-6, izNear: 2e-6, t: 1, V: null, jets: false });
  assert.deepEqual(far.box.slice(0, 2), [304, 0], 'its box starts where the lens reaches the picture');
  const lone = pack(planHole({ W: 320, H: 180, cx: 160, cy: 90, L: 40, iz: 1e-6, izNear: 2e-6, t: 3, V: null, jets: false }));
  assert.equal(vec(lone, 8)[3], 0, 'no gas'); assert.equal(lone[2], 0, 'no flares'); assert.equal(vec(lone, 4)[0], (3 * 2) % (2 * Math.PI), 'the ring\'s flicker turn');
  // the style's own numbers reach the head: the observed hole's thin ring, the feeding one's exposure
  const o = holeAt(SGRA, 25), f = holeAt(FEED, 25);
  assert.equal(vec(pack(plan(o.V, 1, false)), 4)[2], o.V.P.ring); assert.equal(vec(pack(plan(f.V, 1)), 5)[3], f.V.P.beam);
  assert.equal(vec(pack(plan(f.V, 1)), 8)[1], 1, 'flares on for the feeding style'); assert.equal(vec(pack(plan(o.V, 1, false)), 8)[1], 0);
});

// ── the renderer with a stand-in for the card ──
function frame(R, h, post = { gpu: true }, t = 7.3) {
  const sky = skyFor(MW1_SEED, h.sc.sys, data.space), L = 50, dist = (2.95 * h.star.b.mass * 3000) / Math.tan(L / FOCAL);
  const o = { scene: h.sc, sky: { ...sky, stars: [], nebulae: [], asterisms: [], band: { points: [], field: 0 } }, cam: { p: v3.add(h.star.c, v3.mul(h.c, dist)), f: h.cam.f, r: h.cam.r, u: h.cam.u }, t, orbits: false, post: { fog: false, shafts: false, shadows: false, detail: true, dof: 0, ...post } };
  R.render(null, o, 1); R.render(null, o, 1);
  return { bytes: R.R.bytes.slice(), depth: R.R.depth.slice(), stats: { ...R.stats } };
}
const same = (a, b) => a.bytes.every((v, k) => v === b.bytes[k]) && a.depth.every((v, k) => Object.is(v, b.depth[k]));

test('with RENDERER on GPU a card that fails gives the processor\'s picture exactly; so does a card that draws with the processor\'s own drawers', () => {
  const h = holeAt(FEED, 18);
  const soft = frame(new SpaceRenderer(), h, {}), calls = [];
  try {
    // a card that fails: the same frame as the processor's, and it was asked
    setGpuHoleForTest({ drawHole(R, p) { calls.push(p); return false; } });
    const fail = frame(new GraphicsRenderer(), h);
    assert.ok(calls.length >= 2, 'asked each frame');
    assert.ok(same(soft, fail), 'the processor drew it, the raster as it was');
    assert.equal(fail.stats.gpuHole, null);
    // what it is asked for: the plan with the view's own numbers and both jets
    const p = calls[0];
    assert.equal(p.V.G.style, 'feeding'); assert.equal(p.curves.length, 2); assert.equal(p.W, 320); assert.equal(p.H, 180);
    assert.ok(p.iz > 0 && p.izNear > p.iz, 'the hole\'s depth and the nearest bent depth');
    // a card that draws it with the processor's own drawers (the two passes, in the same order): the same picture too
    const cpu = new GraphicsRenderer();
    setGpuHoleForTest({
      drawHole(R, p) {
        const iz = p.iz;
        if (p.curves.length) cpu.jets(cpu.o, p.V, false, iz);
        cpu.blackHole(p.cx, p.cy, p.L, p.t, iz, p.izNear, p.V);
        if (p.curves.length) cpu.jets(cpu.o, p.V, true, iz);
        return true;
      },
    });
    const stand = frame(cpu, h);
    assert.ok(same(soft, stand), 'drawn there by the same code: the same picture');
    // and a card that is lost (drawHole false) after drawing nothing: no black frame
    assert.ok(stand.bytes.some((v, k) => (k & 3) !== 3 && v > 40), 'not a black frame');
  } finally { setGpuHoleForTest(undefined); }
});

test('RENDERER on SOFTWARE (no post.gpu): the card is never asked; a lone hole (the lens and the shadow only) is the card\'s too', () => {
  const h = holeAt(FEED, 18);
  let asked = 0;
  try {
    setGpuHoleForTest({ drawHole() { asked++; return true; } });
    frame(new GraphicsRenderer(), h, { gpu: false });
    assert.equal(asked, 0, 'SOFTWARE: the processor\'s');
    // a lone hole (no gas) is asked for too: the lens and the shadow are the card's
    const lone = holeAt('mw1:0.0.2.29', 10);
    assert.equal(lone.G, null);
    frame(new GraphicsRenderer(), lone, { gpu: true });
    assert.ok(asked >= 2, 'a lone hole too');
  } finally { setGpuHoleForTest(undefined); }
});
