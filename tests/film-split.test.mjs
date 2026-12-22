// The film look as three settings (src/render/film.js): FILM GRAIN, COLOR FRINGES, DARK CORNERS, each off, subtle or
// strong on its own; a choice of the old single FILM LOOK carried into all three; the speeder never turning one back on.
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const F = await import('../src/render/film.js');
const G = await import('../src/render/graphics.js');
const { speedPost, clearSpeedPost } = await import('../src/render/speedpost.js');
const { drawGraphics, GRAPHICS_ROWS, VIDEO_ROWS, wrap } = await import('../src/flight/panels.js');
const { GpuPost } = await import('../src/render/gpu/post-gl.js');

const PARTS = ['grain', 'fringes', 'corners'];
const OF = { grain: 'grain', fringes: 'ca', corners: 'vignette' };
const only = (part, v) => ({ grain: 0, fringes: 0, corners: 0, [part]: v });
let visit = 0;
const load = async (saved) => {
  store.clear();
  for (const [k, v] of Object.entries(saved)) store.set(k, v);
  return import(`../src/render/film.js?split=${++visit}`);
};

test('a new player has all three subtle', async () => {
  const f = await load({});
  assert.deepEqual(f.filmSettings(), { grain: 1, fringes: 1, corners: 1 });
});

test('FILM LOOK = n before the split is all three at n; a part set since keeps its own', async () => {
  for (const n of [0, 1, 2]) {
    const f = await load({ 'space-wanderer.filmLook': String(n) });
    assert.deepEqual(f.filmSettings(), { grain: n, fringes: n, corners: n });
  }
  const f = await load({ 'space-wanderer.filmLook': '2', 'space-wanderer.darkCorners': '0' });
  assert.deepEqual(f.filmSettings(), { grain: 2, fringes: 2, corners: 0 });
  // one touched: the other two still as the old setting had them, at the next visit too
  f.setFilmPart('grain', 0);
  const g = await import(`../src/render/film.js?split=${++visit}`);
  assert.deepEqual(g.filmSettings(), { grain: 0, fringes: 2, corners: 0 });
  const junk = await load({ 'space-wanderer.filmLook': '7', 'space-wanderer.filmGrain': 'x' });
  assert.deepEqual(junk.filmSettings(), { grain: 1, fringes: 1, corners: 1 });
});

test('each effect alone, at the strengths the one setting had', () => {
  for (const part of PARTS) for (const v of [1, 2]) {
    const P = F.filmParams(only(part, v));
    for (const p of PARTS) assert.equal(P[OF[p]], p === part ? F.filmParams(v)[OF[p]] : 0, `${part} ${v}: ${p}`);
    assert.ok(F.filmPlan(320, 180, 1280, 720, only(part, v)), 'the pass is made');
  }
  assert.deepEqual(F.filmParams(1), { ca: 0.0028, grain: 0.07, vignette: 0.28 });
  assert.deepEqual(F.filmParams(2), { ca: 0.0055, grain: 0.13, vignette: 0.42 });
});

test('all three off: no film pass at all', () => {
  const off = { grain: 0, fringes: 0, corners: 0 };
  assert.equal(F.filmParams(off), null);
  assert.equal(F.filmPlan(320, 180, 1280, 720, off), null);
  const calls = [], ctx = { drawImage: (...a) => calls.push(a), set imageSmoothingEnabled(v) {} };
  const src = { width: 320, height: 180 };
  F.drawPicture(ctx, src, 1280, 720, 0, off, 'pixel');
  assert.deepEqual(calls, [[src, 0, 0, 1280, 720]], 'the picture as it is, in one draw');
});

test('the main menu still has its own look under it, all three at least subtle', () => {
  const P = F.filmPlan(320, 180, 1280, 720, { grain: 0, fringes: 2, corners: 0 }, 'pixel', F.MENU_FX).P;
  assert.deepEqual(P, { ca: F.filmParams(2).ca, grain: F.filmParams(1).grain, vignette: F.MENU_FX.vignette });
});

test('the speeder turns up what is on and brings nothing back', () => {
  clearSpeedPost();
  speedPost.caK = 3; speedPost.vig = 0.1;
  try {
    for (const part of PARTS) {
      const P = F.filmParams(only(part, 1));
      assert.equal(P.ca > 0, part === 'fringes', `${part}: ca`);
      assert.equal(P.grain > 0, part === 'grain', `${part}: grain`);
      assert.equal(P.vignette > 0, part === 'corners', `${part}: vignette`);
    }
    assert.ok(F.filmParams(only('fringes', 1)).ca > 0.0028 * 2.9);
    assert.ok(F.filmParams(only('corners', 1)).vignette > 0.33);
    assert.equal(F.filmParams({ grain: 0, fringes: 0, corners: 0 }), null);
  } finally { clearSpeedPost(); }
});

test('on the card: each effect alone goes to the shader with the others at 0, and nothing is read back', () => {
  const calls = [];
  const gl = new Proxy({ NO_ERROR: 0 }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return () => true;
      return (...a) => { calls.push([String(k), a]); return { name: a[1] }; };
    },
  });
  const X = new GpuPost({ gl, generation: 1, zMode: 'float', canvas: { width: 0, height: 0 } });
  for (const part of PARTS) {
    calls.length = 0;
    const plan = F.filmPlan(320, 180, 1280, 720, only(part, 2));
    X.filmLook({ width: 320, height: 180 }, { ...plan.P, mw: plan.mw, mh: plan.mh, filter: plan.filter, n: plan.n });
    const uP = calls.find(([n, a]) => n === 'uniform4f' && a[0] && a[0].name === 'uP');
    assert.ok(uP, 'uP set');
    assert.deepEqual(uP[1].slice(1), [plan.P.ca, plan.P.grain, plan.P.vignette, 0]);
    assert.ok(!calls.some(([n]) => n === 'readPixels' || n === 'getImageData'));
  }
});

test('the settings rows: one each, on the GRAPHICS and VIDEO screens, set on their own, no preset touching them', () => {
  const labels = { grain: 'FILM GRAIN', fringes: 'COLOR FRINGES', corners: 'DARK CORNERS' };
  assert.ok(!G.GFX.some((r) => r.id === 'film'));
  for (const id of PARTS) {
    const row = G.GFX.find((r) => r.id === id);
    assert.equal(row.label, labels[id]);
    assert.deepEqual(row.names, ['OFF', 'SUBTLE', 'STRONG']);
    assert.ok(wrap(row.note, 42).length <= 2);
    for (const rows of [GRAPHICS_ROWS, VIDEO_ROWS]) assert.equal(rows.filter((x) => x === id).length, 1);
    for (const p of Object.values(G.PRESETS)) assert.ok(!(id in p), 'a preset leaves it alone');
  }
  F.setFilmLook(1);
  G.setGfx('fringes', 0);
  assert.deepEqual(F.filmSettings(), { grain: 1, fringes: 0, corners: 1 });
  assert.equal(G.stepGfx('grain', 1), 2);
  assert.equal(store.get('space-wanderer.colorFringes'), '0');
  assert.equal(G.gfx('corners'), 1);
  // drawn, the rows are on the screen when picked
  const ctx = { fillStyle: '', fillRect() {}, save() {}, restore() {}, translate() {}, setTransform() {} };
  const rows = Object.fromEntries(G.GFX.map((r) => [r.id, { label: r.label, value: 'OFF', note: r.note }]));
  for (const id of PARTS) {
    const box = drawGraphics(ctx, { sel: GRAPHICS_ROWS.indexOf(id), rows }).find((b) => b.id === id);
    assert.ok(box[3] > 0 && box[1] >= 0 && box[1] + box[3] <= 180, `${id} in view`);
  }
});
