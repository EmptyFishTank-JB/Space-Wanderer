// The galaxy map's filled bubbles (src/render/bubblefill.js, drawn by render/bubbles3d.js and the card's shader): a pocket that
// a faction's union closes round is that faction's territory, with no inner surface; an opening or a gap narrower than the closing
// size is shut; a foreign faction inside keeps a share of the pocket cut by the power diagram, its walls on the radical planes.
// Scenes without a pocket draw byte for byte as they did; the work is deterministic; the card's data carries the same regions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildScene, renderBubbles, hitsAt } from '../src/render/bubbles3d.js';
import { computeFill, fillSteps, fillSignature, FillCache, BUBBLE_CLOSE, bubbleClose, setBubbleClose, bubbleCloseFrom, SDF_RANGE } from '../src/render/bubblefill.js';
import { packScene, unpackWall, unpackRegion, unpackRegionTile, unpackTile, TILE } from '../src/render/gpu/bubbles-pack.js';
import { BUBBLES_FS } from '../src/render/gpu/bubbles-glsl.js';
import { SAMPLERS, setGpuBubblesForTest } from '../src/render/gpu/bubbles-gl.js';
import { drawBubbles, bubbleStats } from '../src/flight/panels.js';
import { readFileSync } from 'node:fs';
import { setBubbleSmooth } from '../src/render/bubbles3d.js'; setBubbleSmooth(0); // (these tests are of the hard union: the smooth blend, on by default, has its own file, galmap-bubbles-smooth.test.mjs)

const W = 320, H = 180, size = { w: W, h: H }, view = { x0: 0, y0: 0, x1: W, y1: H };
const AMBER = [255, 205, 110], BLUE = [120, 200, 255], PURPLE = [200, 150, 255], COLS = [AMBER, BLUE, PURPLE];
const sub = (a, b) => a.map((v, i) => v - b[i]), norm = (a) => Math.hypot(...a);
function camAt(C, at, up = [0, 0, 1]) {
  const d = sub(at, C), l = norm(d), f = d.map((v) => v / l);
  let r = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
  const rl = norm(r); r = r.map((v) => v / rl);
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { C, f, r, u, cx: 160, cy: 90, foc: 184 };
}
/** A shell of spheres on a Fibonacci sphere of radius R (n of them, radius r), none within `open` radians of the pole: the made-up pocket. */
function shell({ R = 6, r = 3.6, n = 24, open = 0, fi = 0 } = {}) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const z = 1 - (2 * (i + 0.5)) / n, rho = Math.sqrt(1 - z * z), ph = i * Math.PI * (3 - Math.sqrt(5));
    if (Math.acos(z) < open) continue;
    out.push({ pos: [rho * Math.cos(ph) * R, rho * Math.sin(ph) * R, z * R], r, fi });
  }
  return out;
}
const TUNNEL = { R: 5, r: 2.2, n: 60, open: 0.5 }; // (an opening about 1.39 ly across: the least closing size that shuts it is 1.39)
const pow = (s, p) => (p[0] - s.pos[0]) ** 2 + (p[1] - s.pos[1]) ** 2 + (p[2] - s.pos[2]) ** 2 - s.r * s.r;
const sceneOf = (S, cam, fill, o = {}) => buildScene(S, COLS, cam, size, view, { fill, max: 1e9, ...o });
const allHits = (sc, step = 3) => { const out = []; for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) for (const h of hitsAt(sc, x, y)) out.push(h); return out; };
const render = (S, cam, fill, t = 0) => { const out = new Uint8ClampedArray(W * H * 4); renderBubbles(S, COLS, cam, size, view, t, out, { step: 1, max: 1e9, fill }); return out; };
const hash = (a) => createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');

test('a shell of one faction round an empty middle: the middle fills and no inner surface is drawn', () => {
  const S = shell(), fill = computeFill(S);
  assert.equal(fill.regions.length, 1);
  const rg = fill.regions[0];
  assert.ok(rg.pocket > 0 && rg.fi === 0);
  assert.equal(rg.nCand, 0, 'no foreign sphere inside: the faction owns it all');
  assert.equal(rg.pairs.length, 0);
  const cam = camAt([0, -40, 0], [0, 0, 0]);
  const plain = sceneOf(S, cam, null), filled = sceneOf(S, cam, fill);
  // through the middle: before, the front and back of the shell and its inner surface twice (four layers); after, only the shell's two
  const c0 = hitsAt(plain, 160, 90), c1 = hitsAt(filled, 160, 90);
  assert.equal(c0.length, 4);
  assert.equal(c1.length, 2);
  assert.ok(c0.some((h) => norm(h.p) < 3), 'the inner surface was there');
  assert.ok(c1.every((h) => norm(h.p) > 8 && h.kind === 'shell' && h.region === undefined), 'only the outer boundary now');
  // everywhere in the picture: nothing is left inside the shell's own radius
  let before = 1e9, after = 1e9, n = 0;
  for (const h of allHits(plain)) before = Math.min(before, norm(h.p));
  for (const h of allHits(filled)) { after = Math.min(after, norm(h.p)); n++; }
  assert.ok(before < 3, `the inner surface reaches ${before.toFixed(2)} ly from the middle`);
  assert.ok(after > 6.5, `after, the nearest surface is ${after.toFixed(2)} ly from the middle`);
  assert.ok(n > 800);
  // every hit still on the union's boundary: on its sphere, inside no other
  for (const h of allHits(filled)) { assert.ok(Math.abs(pow(S[h.sphere], h.p)) < 1e-6); for (let j = 0; j < S.length; j++) if (j !== h.sphere) assert.ok(pow(S[j], h.p) >= -1e-9); }
});

test('an opening narrower than the closing size shuts, one wider does not (the same shell, the size either side of the opening)', () => {
  const S = shell(TUNNEL);
  const wide = computeFill(S, { close: 1.3 }), narrow = computeFill(S, { close: 1.5 });
  assert.equal(wide.regions.length, 0, 'an opening 1.39 ly across is wider than 1.3: nothing is filled');
  assert.equal(narrow.regions.length, 1, 'and narrower than 1.5: the pocket fills, the opening shut');
  // looking down into the opening: open, the inner surfaces show; shut, none within the shell's radius
  const cam = camAt([0, -10, 30], [0, 0, 0]);
  const plain = allHits(sceneOf(S, cam, null)), open = allHits(sceneOf(S, cam, wide)), shut = allHits(sceneOf(S, cam, narrow));
  assert.equal(open.length, plain.length, 'not filled: the very same hits');
  const inner = (hs) => hs.filter((h) => norm(h.p) < 4.3).length;
  assert.ok(inner(plain) > 100 && inner(open) === inner(plain), 'the crater is drawn');
  assert.ok(inner(shut) < inner(plain) / 20, `shut: ${inner(shut)} hits left inside the shell (was ${inner(plain)})`);
  // the closing size that shuts it: bisected, it is the opening's width, and a wider opening needs more
  const seals = (spheres, c) => computeFill(spheres, { close: c }).stats.pocketVoxels > 0;
  const least = (spheres) => { let lo = 0.1, hi = 5; for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (seals(spheres, m)) hi = m; else lo = m; } return hi; };
  const a = least(shell({ ...TUNNEL, open: 0.45 })), b = least(shell(TUNNEL)), c = least(shell({ ...TUNNEL, open: 0.6 }));
  assert.ok(a < b && b < c, `${a.toFixed(2)} < ${b.toFixed(2)} < ${c.toFixed(2)}`);
  assert.ok(b > 1.3 && b < 1.5, `${b.toFixed(2)}`);
  // the default size shuts the narrower opening and not the wider
  assert.equal(BUBBLE_CLOSE, 1.2);
  assert.ok(seals(shell({ ...TUNNEL, open: 0.45 }), BUBBLE_CLOSE) && !seals(shell(TUNNEL), BUBBLE_CLOSE));
});

test('two spheres of one faction with a gap narrower than the closing size merge: the gap is bridged, no surface faces it', () => {
  const gap = (g) => [{ pos: [-(3 + g / 2), 0, 0], r: 3, fi: 0 }, { pos: [3 + g / 2, 0, 0], r: 3, fi: 0 }];
  const near = gap(0.5), far = gap(1.5);
  const fNear = computeFill(near), fFar = computeFill(far);
  assert.equal(fNear.regions.length, 1, 'a gap of 0.5 ly (the size is 1.2)');
  assert.equal(fFar.regions.length, 0, 'a gap of 1.5 ly is not bridged');
  assert.equal(fNear.regions[0].pocket, 0, 'a bridge, not a pocket');
  // along the axis through the gap: the plain picture has the spheres' two facing caps (four layers); bridged, the caps in the waist are gone (two)
  const axis = camAt([-40, 0, 0], [0, 0, 0]), plain = sceneOf(near, axis, null), bridged = sceneOf(near, axis, fNear);
  const at = (sc, off) => { const c = 160 + Math.round((off * 184) / 40); return hitsAt(sc, c, 90); }; // (off: ly from the axis, at the middle's distance)
  for (const off of [0, 0.5]) { assert.equal(at(plain, off).length, 4, `plain, ${off} ly off the axis`); assert.equal(at(bridged, off).length, 2, `bridged, ${off} ly off the axis: the facing caps are inside the waist`); }
  assert.equal(at(bridged, 2.4).length, 4, 'wide of the waist the caps are still there');
  // from the side: the waist is the territory's own surface, between the spheres
  const side = camAt([0, -30, 0], [0, 0, 0]), waist = sceneOf(near, side, fNear), hs = [];
  for (let y = 60; y < 120; y++) for (let x = 140; x < 180; x++) hs.push(...hitsAt(waist, x, y));
  assert.ok(hs.filter((h) => h.region === 0).length > 10, 'surface of the filled gap');
  assert.ok(hs.filter((h) => h.region === 0).every((h) => Math.abs(h.p[0]) < 1.6));
  const cam = side;
  // the same pair a gap wider than the size: byte for byte the plain picture
  assert.equal(hash(render(far, cam, fFar)), hash(render(far, cam, null)));
});

test('a foreign sphere inside a pocket owns a power-diagram region: a larger radius, a larger region, its walls on the power planes', () => {
  const inner = (r) => ({ pos: [0.3, 0, 0.2], r, fi: 1 });
  const cam = camAt([0, -40, 14], [0, 0, 0]);
  const cells = new Map();
  for (const r of [1.0, 1.6, 2.4]) {
    const S = [...shell(), inner(r)], fill = computeFill(S);
    assert.equal(fill.regions.length, 1);
    const rg = fill.regions[0];
    assert.ok(rg.nCand > 5 && rg.list.includes(S.length - 1), 'the foreign sphere is a candidate');
    assert.ok(rg.pairs.length > 5 && rg.pairs.every(([i, j]) => S[i].fi !== S[j].fi), 'walls between it and the faction\'s spheres only');
    const sc = sceneOf(S, cam, fill), hs = allHits(sc, 2), walls = hs.filter((h) => h.kind === 'wall' && h.region !== undefined);
    assert.ok(walls.length > 100, `${walls.length} wall hits in the pocket`);
    // every wall hit is on the radical plane of its pair, and no other candidate has a smaller power there: the power diagram's boundary
    for (const w of walls) {
      const [i, j] = w.sphere, pi = pow(S[i], w.p), pj = pow(S[j], w.p);
      assert.ok(Math.abs(pi - pj) < 1e-6 * (1 + Math.abs(pi)), `on the plane: ${pi} vs ${pj}`);
      assert.ok(pi >= -1e-9, 'not inside the spheres: this is territory the spheres do not cover');
      for (const k of rg.list) if (k !== i && k !== j) assert.ok(pow(S[k], w.p) >= pi - 1e-6, 'no third cell holds it');
      assert.ok(S[i].fi !== S[j].fi);
    }
    // the foreign cell's size: the walls' mean distance from its sphere's center, and it is larger than the sphere itself (it takes more than its own sphere)
    const c = S[S.length - 1].pos, mean = walls.reduce((s, w) => s + norm(sub(w.p, c)), 0) / walls.length;
    cells.set(r, mean);
    assert.ok(mean > r, `the cell (${mean.toFixed(2)}) reaches past the sphere (${r})`);
  }
  assert.ok(cells.get(1.0) < cells.get(1.6) && cells.get(1.6) < cells.get(2.4), `strong pushes out, weak is squeezed: ${[...cells.values()].map((v) => v.toFixed(2)).join(' < ')}`);
  // the plane between the strong one and a neighbor, by the formula: |x - c|^2 - r^2 equal. The wall nearest a neighbor sits at s = (d^2 + rg^2 - rf^2) / 2d from the foreign center
  const S = [...shell(), inner(2.4)], fill = computeFill(S), rg = fill.regions[0], g = S.length - 1;
  const [i, j] = rg.pairs.find(([a, b]) => a === g || b === g), f = i === g ? j : i, d = norm(sub(S[f].pos, S[g].pos));
  const s = (d * d + S[g].r ** 2 - S[f].r ** 2) / (2 * d);
  assert.ok(s > 0.9 * S[g].r && s < d, `the plane lies between the centers, about the foreign sphere's own surface or past it (${s.toFixed(2)})`);
});

test('a scene without a pocket or a narrow gap is byte for byte what it was', () => {
  // (the walls test's layout: contacts, a union, a far one) and a shell opened wider than the closing size
  const spheres = [
    { pos: [0, 0, 0], r: 4.5, fi: 1 }, { pos: [6, 0, 0.5], r: 4, fi: 0 }, { pos: [3, 5, -0.5], r: 3.2, fi: 2 },
    { pos: [-5, -4, 1], r: 3, fi: 1 }, { pos: [-8, -4, 1], r: 2.5, fi: 1 }, { pos: [14, 3, 2], r: 3, fi: 0 },
  ];
  for (const [S, cam] of [[spheres, camAt([4, -26, 12], [2, 0, 0])], [shell({ ...TUNNEL, open: 0.7 }), camAt([0, -10, 30], [0, 0, 0])], [shell({ n: 24, open: 1.4 }), camAt([0, -40, 8], [0, 0, 0])]]) {
    const fill = computeFill(S);
    assert.equal(fill.regions.length, 0);
    const sc = sceneOf(S, cam, fill);
    assert.equal(sc.nr, 0);
    assert.equal(hash(render(S, cam, fill, 1.5)), hash(render(S, cam, null, 1.5)));
  }
  // a fill with regions out of view changes nothing either: the picture is the plain one, the scene only gains the spheres the regions name
  const S = shell(), fill = computeFill(S), away = camAt([0, -40, 0], [0, -80, 0]); // (looking away: the shell is behind)
  assert.equal(sceneOf(S, away, fill).nr, 0);
});

test('deterministic: the same spheres give the same territory and the same picture, run twice', () => {
  const S = [...shell(), { pos: [0.3, 0, 0.2], r: 1.6, fi: 1 }], a = computeFill(S), b = computeFill(S);
  assert.equal(a.sig, b.sig);
  assert.equal(hash(a.atlas.data), hash(b.atlas.data));
  assert.deepEqual(a.regions.map((r) => [r.o, r.h, r.n, r.vox, r.list, r.pairs]), b.regions.map((r) => [r.o, r.h, r.n, r.vox, r.list, r.pairs]));
  const cam = camAt([0, -40, 14], [0, 0, 0]);
  assert.equal(hash(render(S, cam, a, 2)), hash(render(S, cam, b, 2)));
  // the job stepped by a cache (a few ms at a time) ends with the very same fill
  const cache = new FillCache(1);
  let got = null, calls = 0;
  while (!(got = cache.request(S, BUBBLE_CLOSE)) && calls < 100000) calls++;
  assert.ok(calls > 3, 'it took several frames');
  assert.equal(hash(got.atlas.data), hash(a.atlas.data));
  assert.strictEqual(cache.request(S, BUBBLE_CLOSE), got, 'cached by the sphere set');
  assert.notEqual(fillSignature(S, 1.2), fillSignature(S, 1.0), 'and the closing size');
});

test('the closing size: one constant, settable, and read from the address (?bubbleclose=1.2)', () => {
  assert.equal(bubbleClose(), BUBBLE_CLOSE);
  setBubbleClose(2); assert.equal(bubbleClose(), 2);
  setBubbleClose(0); assert.equal(computeFill(shell()).regions.length, 0, 'zero: no fill');
  setBubbleClose(BUBBLE_CLOSE);
  assert.equal(bubbleCloseFrom('?bubbleclose=1.7&x=1'), 1.7);
  assert.equal(bubbleCloseFrom('?bubbleclose=0'), 0);
  assert.equal(bubbleCloseFrom('?bubbleclose=abc'), null);
  assert.equal(bubbleCloseFrom('?a=1'), null);
  assert.equal(bubbleCloseFrom(''), null);
  // a bigger size shuts more
  const S = shell(TUNNEL);
  assert.equal(computeFill(S, { close: 1.3 }).regions.length, 0);
  assert.equal(computeFill(S, { close: 2 }).regions.length, 1);
});

test('the map: drawBubbles works the fill out (all at once when asked, else a few ms a frame once the spheres stand still) and hands it to the picture', () => {
  const S = [...shell(), { pos: [0.3, 0, 0.2], r: 1.6, fi: 1 }], bubbles = { spheres: S, facs: ['lantern', 'meridian'] };
  const cam = camAt([0, -40, 14], [0, 0, 0]), canvas = { drawImage() {} }; // (a recording stand-in for the 2D context, and for the card)
  const seen = [];
  setGpuBubblesForTest({ render: (spheres, cols, c, sz, v, t, opts) => { seen.push(opts.fill); return { canvas: {}, n: spheres.length, walls: 0 }; } });
  Object.assign(bubbleStats, { fillSync: true });
  try {
    drawBubbles(canvas, bubbles, cam, W, H, 2, view, { gpu: true });
    assert.equal(bubbleStats.fillRegions, 1);
    assert.ok(bubbleStats.fillMs > 0, 'timed');
    assert.equal(bubbleStats.fillBusy, false);
    assert.equal(seen.at(-1).regions.length, 1, 'the picture is given the fill');
    // (not all at once: the job runs a frame at a time, after the spheres have stood still a few frames, and the picture is drawn without the territory meanwhile)
    bubbleStats.fillSync = false;
    const more = { spheres: [...S, { pos: [30, 0, 0], r: 2, fi: 0 }, { pos: [32, 0, 0], r: 2, fi: 0 }], facs: bubbles.facs };
    drawBubbles(canvas, more, cam, W, H, 2, view, { gpu: true });
    assert.equal(bubbleStats.fillBusy, false, 'a view whose spheres keep changing starts no work');
    assert.equal(seen.at(-1), null);
    for (let i = 0; i < 14; i++) drawBubbles(canvas, more, cam, W, H, 2, view, { gpu: true });
    assert.equal(bubbleStats.fillBusy, true, 'then it works, a few ms a frame');
    assert.equal(bubbleStats.fillRegions, 0, 'and the picture has no territory until it is done');
  } finally { Object.assign(bubbleStats, { fillSync: false }); setGpuBubblesForTest(undefined); }
});

test('the card gets the regions: packed regions, candidate lists, region tiles, the atlas and the shader that reads them', () => {
  const S = [...shell(), { pos: [0.3, 0, 0.2], r: 1.6, fi: 1 }], fill = computeFill(S), cam = camAt([0, -40, 14], [0, 0, 0]);
  const sc = sceneOf(S, cam, fill, { cell: TILE }), P = packScene(sc);
  assert.equal(P.nr, 1);
  const r = unpackRegion(P, 0), rg = fill.regions[0];
  assert.ok(Math.abs(r.h - rg.h) < 1e-6); // (float32 on the card's texture)
  assert.deepEqual(r.n, rg.n);
  assert.equal(r.zoff, rg.zoff);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(r.o[k] - (rg.o[k] - cam.C[k])) < 1e-3, 'eye-relative origin');
  assert.equal(r.cands.length, rg.nCand);
  assert.deepEqual(r.cands.map((i) => sc.orig[i]), rg.list, 'the candidates, by scene number');
  assert.equal(P.atlas.key, fill.sig);
  assert.equal(P.atlas.data.length, 2 * P.atlas.nx * P.atlas.ny * P.atlas.nz);
  // walls: the lens walls as before (region 0) and the walls inside the territory (the region + 1)
  let inK = 0;
  for (let q = 0; q < P.nw; q++) { const w = unpackWall(P, q); if (w.reg) { inK++; assert.equal(w.reg, 1); assert.equal(w.pm, 0); assert.notEqual(S[sc.orig[w.i]].fi, S[sc.orig[w.j]].fi); } }
  assert.equal(inK, rg.pairs.length);
  // a tile that the region covers lists it, and the walls in it are binned to the same tiles
  const mid = unpackRegionTile(P, Math.floor(P.gw / 2), Math.floor(P.gh / 2));
  assert.deepEqual(mid, [0]);
  assert.ok(unpackTile(P, Math.floor(P.gw / 2), Math.floor(P.gh / 2)).walls.length > 0);
  // the shader reads them: the sampler, the march, the hiding and the walls in the territory, with the processor's constants
  assert.ok(SAMPLERS.uSdf !== undefined && SAMPLERS.uReg !== undefined && SAMPLERS.uRTile !== undefined);
  for (const s of ['uniform sampler3D uSdf', 'uniform sampler2D uReg', 'uniform sampler2D uRTile', 'void marchRegion(', 'bool hiddenByFill(', 'float sdfR(', `const float SDF_RANGE = ${SDF_RANGE}.0;`]) assert.ok(BUBBLES_FS.includes(s), s);
  // a scene with no fill packs empty regions and the same everything else
  const P0 = packScene(sceneOf(S, cam, null, { cell: TILE }));
  assert.equal(P0.nr, 0);
  assert.equal(P0.atlas, null);
});

test('the harness: the parity page and the shots carry the pocket cases', () => {
  const root = new URL('..', import.meta.url), page = readFileSync(new URL('dev/gpu-parity.html', root), 'utf8'), cases = readFileSync(new URL('dev/galmap-cases.js', root), 'utf8');
  for (const n of ['pocket-sealed-a', 'pocket-foreign-strong', 'pocket-foreign-weak', 'pocket-tunnel-below', 'pocket-tunnel-above', 'pocket-bridge', 'pocket-real-a']) {
    assert.ok(page.includes(`'${n}'`), `${n} is a parity case`);
    assert.ok(cases.includes(`name: '${n}'`), `${n} is defined`);
  }
});
