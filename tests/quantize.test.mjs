// The picture in a palette, dithered or not (src/render/post.js quantizePass; the GRAPHICS screen's PALETTE and
// DITHER rows, src/render/graphics.js): every pixel one of the palette's colors, the nearest undithered; dithered, a
// shade between two colors made of a fixed pattern of both, the pattern the picture's own pixels' so a still picture
// comes out the same every frame; a dither with no palette a light one; both rows off to start, kept with the rest,
// left alone by the presets.
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { quantizePass, PALETTES } = await import('../src/render/post.js');
const G = await import('../src/render/graphics.js');

/** A w × h picture painted: color(x, y) → [r, g, b] (alpha 255, or 0 where it says so). */
function picture(w, h, color) {
  const b = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = color(x, y), i = (y * w + x) * 4; b[i] = c[0]; b[i + 1] = c[1]; b[i + 2] = c[2]; b[i + 3] = c[3] ?? 255; }
  return b;
}
/** Every color a palette can give. */
function colorsOf(id) {
  const P = PALETTES[id];
  if (P.set) return P.set;
  if (P.ramp) return P.ramp;
  const L = P.levels.map((n) => Array.from({ length: n }, (_, i) => Math.round((i * 255) / (n - 1))));
  return L[0].flatMap((r) => L[1].flatMap((g) => L[2].map((b) => [r, g, b])));
}
const key = (b, i) => `${b[i]},${b[i + 1]},${b[i + 2]}`;
const W = 64, H = 40, rainbow = (x, y) => [(x * 4) & 255, (y * 6 + x) & 255, (x * y) & 255];

test('every palette, dithered or not: each pixel one of its colors, alpha kept', () => {
  for (const id of Object.keys(PALETTES)) {
    const allowed = new Set(colorsOf(id).map((c) => c.join(',')));
    for (const dither of [0, 2, 4]) {
      const b = picture(W, H, (x, y) => [...rainbow(x, y), (x + y) % 7 ? 255 : 0]);
      quantizePass(b, W, H, { palette: id, dither }, {});
      for (let i = 0; i < b.length; i += 4) {
        assert.ok(allowed.has(key(b, i)), `${id}/${dither}: ${key(b, i)} is not in the palette`);
        assert.equal(b[i + 3], ((i / 4) % W + Math.floor(i / 4 / W)) % 7 ? 255 : 0, 'alpha kept');
      }
    }
  }
});

test('undithered, each pixel the palette\'s nearest; a color in the palette left as it is', () => {
  const b = picture(4, 1, (x) => [[0, 0, 0], [255, 255, 255], [150, 180, 220], [10, 30, 230]][x]);
  quantizePass(b, 4, 1, { palette: 'c16' }, {});
  assert.deepEqual(Array.from(b.subarray(0, 12)), [0, 0, 0, 255, 236, 240, 244, 255, 150, 180, 220, 255]);
  // the cube: 8 reds, 8 greens, 4 blues, to the nearest level
  const c = picture(1, 1, () => [100, 100, 100]);
  quantizePass(c, 1, 1, { palette: 'c256' }, {});
  assert.deepEqual(Array.from(c.subarray(0, 3)), [109, 109, 85]);
  // a ramp: by brightness
  const d = picture(2, 1, (x) => (x ? [255, 255, 255] : [0, 0, 0]));
  quantizePass(d, 2, 1, { palette: 'amber' }, {});
  assert.deepEqual(Array.from(d.subarray(0, 8)), [0, 0, 0, 255, 255, 214, 120, 255]);
});

test('dithered, a shade between two levels is a fixed pattern of both, finer at 4×4; undithered, one flat color', () => {
  // halfway between two of the 64-cube's levels (85 and 170)
  const flat = (dither) => { const b = picture(8, 8, () => [128, 128, 128]); quantizePass(b, 8, 8, { palette: 'c64', dither }, {}); return b; };
  const seen = (b) => { const s = new Map(); for (let i = 0; i < b.length; i += 4) s.set(b[i], (s.get(b[i]) || 0) + 1); return s; };
  assert.deepEqual([...seen(flat(0)).keys()], [170], 'undithered: all one');
  for (const n of [2, 4]) {
    const s = seen(flat(n));
    assert.deepEqual([...s.keys()].sort((a, c) => a - c), [85, 170], `${n}×${n}: both levels`);
    assert.ok(Math.abs(s.get(85) - s.get(170)) <= 64 / (n * n), `${n}×${n}: about half each`);
    // the pattern repeats every n pixels each way
    const b = flat(n);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) assert.equal(b[(y * 8 + x) * 4], b[((y % n) * 8 + (x % n)) * 4]);
  }
  // a dark gradient: dithered, more pixels change from one to the next level gradually (no hard band)
  const ramp = picture(64, 4, (x) => [x, x, x]);
  quantizePass(ramp, 64, 4, { palette: 'gray', dither: 4 }, {});
  let mixed = 0;
  for (let x = 0; x < 64; x++) { const col = new Set([0, 1, 2, 3].map((y) => ramp[(y * 64 + x) * 4])); if (col.size > 1) mixed++; }
  assert.ok(mixed > 20, `the step between two grays spread over many columns (${mixed})`);
});

test('a still picture comes out the same each frame: the pattern goes by the picture\'s own pixels', () => {
  const S = {};
  for (const [palette, dither] of [['c16', 4], ['c256', 2], ['green', 4], ['light', 4]]) {
    const a = picture(W, H, rainbow), b = picture(W, H, rainbow);
    quantizePass(a, W, H, { palette, dither }, S);
    quantizePass(b, W, H, { palette, dither }, {});
    assert.deepEqual(a, b, `${palette}/${dither}`);
  }
});

test('the settings: PALETTE and DITHER rows, off to start, kept, a matter of taste no preset sets', async () => {
  for (const id of ['palette', 'dither']) {
    const row = G.GFX.find((r) => r.id === id);
    assert.ok(row, id);
    assert.ok(!Object.values(G.PRESETS).some((p) => id in p), `${id} in no preset`);
  }
  assert.equal(G.gfx('palette'), 'off');
  assert.equal(G.gfx('dither'), 0);
  assert.equal(G.quantOf(), null, 'off: the picture as drawn');
  for (const v of G.GFX.find((r) => r.id === 'palette').values) if (v !== 'off') assert.ok(PALETTES[v], `${v} is a palette`);
  G.applyPreset('HIGH');
  G.setGfx('palette', 'amber'); G.setGfx('dither', 4);
  assert.equal(G.presetOf(), 'HIGH', 'a palette is not a preset matter');
  assert.deepEqual(G.quantOf(), { palette: 'amber', dither: 4 });
  G.applyPreset('LOW');
  assert.equal(G.gfx('palette'), 'amber', 'a preset leaves it alone');
  // a dither with no palette: a light one
  G.setGfx('palette', 'off');
  assert.deepEqual(G.quantOf(), { palette: 'light', dither: 4 });
  assert.equal(G.setGfx('dither', 3), 4, 'refused');
  // kept, and read back on a new visit
  G.setGfx('palette', 'c16');
  const kept = JSON.parse(store.get('space-wanderer.graphics'));
  assert.equal(kept.palette, 'c16'); assert.equal(kept.dither, 4);
  const G2 = await import('../src/render/graphics.js?visit=palette');
  assert.equal(G2.gfx('palette'), 'c16'); assert.equal(G2.gfx('dither'), 4);
  G.setGfx('palette', 'off'); G.setGfx('dither', 0);
});
