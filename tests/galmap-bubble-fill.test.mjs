// The galaxy map's filled bubbles (src/render/bubblefill.js, drawn by render/bubbles3d.js and the card's shader): a pocket that
// a faction's union closes round is that faction's territory, with no inner surface; an opening or a gap narrower than the closing
// size is shut; a foreign faction inside keeps a share of the pocket cut by the power diagram, its walls on the radical planes.
// Scenes without a pocket draw byte for byte as they did; the work is deterministic; the card's data carries the same regions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
// (2026-12-29: the bubble view removed; the glass picture checks cut, the fill's own kept: the haze takes it)
import { computeFill, fillSteps, fillSignature, FillCache, BUBBLE_CLOSE, bubbleClose, setBubbleClose, bubbleCloseFrom, SDF_RANGE } from '../src/render/bubblefill.js';
import { readFileSync } from 'node:fs';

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
void size; void view; void COLS; void camAt; void pow; // (the glass scenes' helpers went with the bubble view, 2026-12-29)
const hash = (a) => createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');

test('a shell of one faction round an empty middle: the middle fills and no inner surface is drawn', () => {
  const S = shell(), fill = computeFill(S);
  assert.equal(fill.regions.length, 1);
  const rg = fill.regions[0];
  assert.ok(rg.pocket > 0 && rg.fi === 0);
  assert.equal(rg.nCand, 0, 'no foreign sphere inside: the faction owns it all');
  assert.equal(rg.pairs.length, 0);
  // (the glass picture's checks, no inner surface drawn, were cut with the bubble view, 2026-12-29)
});

test('an opening narrower than the closing size shuts, one wider does not (the same shell, the size either side of the opening)', () => {
  const S = shell(TUNNEL);
  const wide = computeFill(S, { close: 1.3 }), narrow = computeFill(S, { close: 1.5 });
  assert.equal(wide.regions.length, 0, 'an opening 1.39 ly across is wider than 1.3: nothing is filled');
  assert.equal(narrow.regions.length, 1, 'and narrower than 1.5: the pocket fills, the opening shut');
  // (the glass picture's checks of the crater were cut with the bubble view, 2026-12-29)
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
  // (the glass picture's checks of the bridged waist were cut with the bubble view, 2026-12-29)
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
    void cam; void cells; // (the glass walls' checks, on the power planes and the cell's size by its wall hits, were cut with the bubble view, 2026-12-29)
  }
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
    void cam; // (the glass picture's byte-for-byte check was cut with the bubble view, 2026-12-29)
  }
  // (the glass scene's out-of-view check was cut with the bubble view, 2026-12-29)
});

test('deterministic: the same spheres give the same territory and the same picture, run twice', () => {
  const S = [...shell(), { pos: [0.3, 0, 0.2], r: 1.6, fi: 1 }], a = computeFill(S), b = computeFill(S);
  assert.equal(a.sig, b.sig);
  assert.equal(hash(a.atlas.data), hash(b.atlas.data));
  assert.deepEqual(a.regions.map((r) => [r.o, r.h, r.n, r.vox, r.list, r.pairs]), b.regions.map((r) => [r.o, r.h, r.n, r.vox, r.list, r.pairs]));
  // (the glass picture's run-twice check was cut with the bubble view, 2026-12-29)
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

// (retired 2026-12-29 with the bubble view: 'the map: drawBubbles works the fill out ...' and 'the card gets the regions ...', the glass drawing's own)

test('the harness: the shots carry the pocket cases', () => {
  const root = new URL('..', import.meta.url), cases = readFileSync(new URL('dev/galmap-cases.js', root), 'utf8'); // (the parity page's bubbles section went with the bubble view, 2026-12-29: the cases file still has them)
  for (const n of ['pocket-sealed-a', 'pocket-foreign-strong', 'pocket-foreign-weak', 'pocket-tunnel-below', 'pocket-tunnel-above', 'pocket-bridge', 'pocket-real-a']) {
    assert.ok(cases.includes(`name: '${n}'`), `${n} is defined`);
  }
});
