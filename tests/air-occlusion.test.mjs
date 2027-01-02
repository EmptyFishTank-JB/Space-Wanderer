// The effects and the far ships in a giant's air (docs/air-occlusion/README.md): what Node can check without a card. The card's effects (the beams, the plumes' discs, the lamps' halos, the trails)
// are held back while the air is marched and laid in after the air's pass, each dimmed by the air before it from the air's fog map (one draw, nothing read back), instead of before it, where the pass
// fogged them by the depth behind them and painted them out over the giant's disk; SpaceRenderer.oldAirFx brings the old order back. A ship in gravitational cruise is seen through as much of the
// air as lies between. The pictures: node tools/air-occlusion-shots.mjs [--realgpu].
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { SpaceRenderer, CLOUD_KM } from '../src/flight/render.js';
import { FOG, FOG_LR, fogSlice, fogDist, fogRays } from '../src/flight/gpu-air.js';
import { FOGMAP_FS, OVER_FS } from '../src/flight/gpu-air-glsl.js';
import { GpuAir, setGpuAirForTest } from '../src/flight/gpu-air-draw.js';
import { setGpuFxForTest, AIR_UNITS } from '../src/flight/gpu-fx-draw.js';
import { AIR_FOG, DISC_FS, LINE_FS, RIBBON_FS, RING_FS, SMOKE_FS } from '../src/flight/gpu-fx-glsl.js';
import { OverlayList } from '../src/flight/gpu-overlays.js';
import { STREAK_VS, STREAK_FS } from '../src/flight/gpu-overlays-glsl.js';
import { GpuFrame } from '../src/render/gpu/frame.js';
import { Raster } from '../src/walk/raster.js';

const s0 = fresh('air-occlusion'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
const sun = v3.norm(v3.mul(b.c, -1)), up0 = v3.norm(v3.add(sun, [0, 0, -0.2])), east0 = v3.norm(v3.cross(up0, [0, 0, 1]));
function camAt(alt, look = 0) {
  const f = v3.norm(v3.add(east0, v3.mul(up0, look))), r = v3.norm(v3.cross(f, up0)), u = v3.cross(r, f);
  return { p: v3.add(b.c, v3.mul(up0, b.R + alt)), f, r, u };
}

test('the fog map\'s distances: log spaced from 30 m to past the top of the air, a distance\'s place among them the inverse of the k-th', () => {
  assert.ok(Math.abs(fogDist(0) - FOG.s0) < 1e-12);
  assert.ok(Math.abs(fogDist(FOG.n - 1) - FOG.s1) < 1e-9 * FOG.s1);
  for (let k = 0; k < FOG.n; k++) assert.ok(Math.abs(fogSlice(fogDist(k)) - k) < 1e-9);
  assert.ok(fogSlice(0.01) < 0, 'nearer than the first: below 0 (the shader eases it toward no air)');
  assert.ok(FOG.s1 > CLOUD_KM * 2, 'the last distance is past the air, where a ray\'s end is its whole way');
  assert.ok(Math.abs(FOG_LR - Math.log(FOG.s1 / FOG.s0) / (FOG.n - 1)) < 1e-15);
  // (each step no more than about three times the one before: the light between two is a fair mix of theirs)
  assert.ok(Math.exp(FOG_LR) < 3.2);
});

test('the fog map\'s shader asks each ray what the over pass asks for a hull in the air: the march\'s steps up to the distance, the clear air\'s up to it, faded as the painted sphere takes over', () => {
  for (const k of ['alongRay(r, s)', 'tEndOf(r)', 'apWay(', 'U_FADE.x', 'layout(location = 1) out vec4 oT', 'U_GRID.z', `#define AP_N ${FOG.apSteps}`]) assert.ok(FOGMAP_FS.includes(k), k);
  // (the same pieces the over pass has for something drawn inside the air)
  assert.ok(OVER_FS.includes('Air a = alongRay(r, s)'));
  assert.ok(!/\b(320|180)\.0\b/.test(FOGMAP_FS), 'no picture size in it');
  assert.ok(FOGMAP_FS.includes(String(FOG.s0)), 'its first distance is gpu-air.js FOG\'s');
});

test('the discs, lines and trails read the fog map (the rings, the smoke\'s puffs do not: never in a giant\'s air); a beam mixed in gives back the air before it, added light is only dimmed', () => {
  for (const [n, fs] of [['disc', DISC_FS], ['line', LINE_FS], ['ribbon', RIBBON_FS]]) { assert.ok(fs.includes('bool airFog('), n); assert.ok(fs.includes('airFog('), n); }
  assert.ok(!RING_FS.includes('airFog(') && !SMOKE_FS.includes('airFog('));
  assert.ok(LINE_FS.includes('vC.rgb * aT + aL'), 'a mixed-in beam: its color dimmed and the air\'s light before it added');
  assert.ok(DISC_FS.includes('oColor.rgb *= aT'), 'a disc\'s light dimmed only: the air scattered before it is in the frame already');
  assert.ok(RIBBON_FS.includes('aT + aL / 255.0') && RIBBON_FS.includes('mix(uFog.rgb'), 'the smoke with the map, the old single reach without');
  assert.ok(!/\b(320|180)\.0\b/.test(AIR_FOG));
  assert.notEqual(AIR_UNITS.L, 0); assert.notEqual(AIR_UNITS.T, 0); assert.notEqual(AIR_UNITS.L, AIR_UNITS.T);
});

// ───────── the fog map on a stand-in card ─────────
const K = { COLOR_ATTACHMENT0: 2000, TEXTURE0: 1000, MAX_DRAW_BUFFERS: 100, MAX_ARRAY_TEXTURE_LAYERS: 101, NO_ERROR: 0, FRAMEBUFFER_COMPLETE: 5, NONE: 0, RGBA16F: 881 };
function standIn() {
  const calls = [];
  const gl = new Proxy({ ...K }, {
    get(t, k) {
      if (k in t) return t[k];
      if (/^COLOR_ATTACHMENT(\d+)$/.test(String(k))) return K.COLOR_ATTACHMENT0 + Number(String(k).slice(16));
      if (k === 'getParameter') return (p) => (p === K.MAX_DRAW_BUFFERS ? 8 : p === K.MAX_ARRAY_TEXTURE_LAYERS ? 2048 : 0);
      if (k === 'checkFramebufferStatus') return () => 5;
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return () => true;
      if (/^[A-Z0-9_]+$/.test(String(k))) return 7000 + String(k).length;
      return (...a) => { calls.push([String(k), a]); return {}; };
    },
  });
  return { gl, calls, names: () => calls.map((c) => c[0]) };
}
test('the fog map is one draw into two half-float textures, every other ray of the march at a dozen distances, after the march and the pass; nothing read back; none before a march', () => {
  const s = standIn(), GA = new GpuAir({ gl: s.gl, generation: 1, zMode: 'float', canvas: {}, lost: false });
  assert.equal(GA.fogMap(), null, 'no march yet');
  const Rn = new SpaceRenderer(); let A = null, Fm = null;
  Rn.airMarch = function (a, F) { a.prepare(F); A = a; Fm = F; };
  Rn.giantAir(b, { cam: camAt(70, -0.1), scene, t: 12 });
  GA.march(A, Fm, { w: Fm.w, h: Fm.h, focal: Fm.focal, cx: Fm.w / 2, cy: Fm.h / 2, cam: { f: Fm.f, r: Fm.r, u: Fm.u } }, 0);
  const F = new GpuFrame(s.gl, 'float'); F.size(320, 180); F.deferred = true; F.where = 'gpu'; F.resetCounts();
  GA.over(F);
  s.calls.length = 0;
  const M = GA.fogMap();
  assert.ok(M && M.tL && M.tT);
  const [nfx, nfy] = fogRays(A.nbx, A.nby);
  assert.deepEqual([M.nbx, M.nby, M.step, M.n], [nfx, nfy, A.step * FOG.stride, FOG.n]);
  assert.ok(nfx * FOG.stride >= A.nbx && (nfx - 1) * FOG.stride < A.nbx, 'every stride-th ray, the last one kept');
  // (the map's ray i is the march's ray stride i, whose middle is at (stride i + 0.5) step: the shader's (i + 0.5) map step - off)
  for (const i of [0, 3, nfx - 2]) assert.ok(Math.abs((i + 0.5) * M.step - M.off - (FOG.stride * i + 0.5) * A.step) < 1e-9);
  const stor = s.calls.filter(([n]) => n === 'texStorage2D');
  assert.equal(stor.length, 2, 'two targets the first time');
  for (const [, a] of stor) assert.deepEqual([a[2], a[3], a[4]], [K.RGBA16F, nfx * FOG.n, nfy]);
  assert.equal(s.calls.filter(([n]) => n === 'drawArrays').length, 1, 'one draw');
  assert.ok(s.calls.some(([n, a]) => n === 'viewport' && a[2] === nfx * FOG.n && a[3] === nfy));
  assert.ok(!s.names().includes('readPixels') && !s.names().includes('getBufferSubData'), 'nothing read back');
  s.calls.length = 0;
  GA.fogMap();
  assert.equal(s.calls.filter(([n]) => n === 'texStorage2D').length, 0, 'kept for the next frame of the same grid');
  assert.equal(F.counts.readbacks, 0);
});

// ───────── the renderer's order ─────────
function framed() {
  const r = new GraphicsRenderer(), R = new Raster(320, 180, 270), asked = [], fog = { tL: { t: 'L' }, tT: { t: 'T' }, nbx: 54, nby: 30, step: 6, off: 1.5, n: FOG.n, s0: FOG.s0, lr: FOG_LR };
  const F = { where: 'gpu', size() {}, upload() {}, needCpu() { F.where = 'cpu'; return true; }, counts: {}, recover: () => true, w: 320, h: 180 };
  const GA = { limits: { buffers: 8, layers: 2048 }, fails: 0, march() { asked.push('march'); return true; }, over() { asked.push('over'); return true; }, fogMap() { asked.push('fogMap'); return fog; }, bolts() { return true; }, ok() {}, failed(e) { asked.push(`failed ${e.message}`); } };
  setGpuAirForTest(GA);
  setGpuFxForTest({ particles(list) { asked.push(['particles', list.nd, list.air]); return true; }, last: { rings: 0, discs: 0, lines: 0, draws: 0, bytes: 0, smoke: 0, smokeBytes: 0 } });
  r.R = R; r.F = F; r.G = { X: {}, C: { blendList() {}, opaque() { return null; } }, F }; r.syncs = []; r.flashes = [];
  return { r, asked, fog };
}
const oFor = (cam = camAt(70, -0.1)) => ({ cam, scene, t: 12, post: { gpu: true, frame: true, overlays: true } });
const discAhead = (r, o) => r.inFx(() => r.FX.disc(v3.add(o.cam.p, v3.mul(o.cam.f, 0.05)), 2, [255, 90, 40], 0.5));

test('in a giant\'s air on the card the effects wait for the air\'s pass and go in after it, with the air\'s fog map; nothing read back or brought to the processor', () => {
  const { r, asked, fog } = framed(), o = oFor();
  try {
    r.o = o;
    r.giantAir(b, o);
    assert.ok(r.airCard && r.fxHold, 'marched on the card: the particles held');
    discAhead(r, o); // (a plume's disc, recorded before the air is laid: render.js plumes)
    r.flushLayers();
    assert.deepEqual(asked, ['march'], 'not laid in before the air');
    r.airOver(o);
    const i = asked.findIndex((a) => Array.isArray(a) && a[0] === 'particles');
    assert.ok(i > asked.indexOf('over') && asked.indexOf('fogMap') > asked.indexOf('over'), `after the pass and its fog map: ${JSON.stringify(asked)}`);
    assert.equal(asked[i][1], 1, 'the disc');
    assert.equal(asked[i][2], fog, 'with the fog map');
    assert.equal(r.fxHold, false);
    assert.deepEqual(r.syncs, []);
    assert.deepEqual(r.stats.airFog, { w: fog.nbx * FOG.n, h: fog.nby });
  } finally { setGpuAirForTest(undefined); setGpuFxForTest(undefined); }
});

test('SpaceRenderer.oldAirFx: the old order, the effects laid in before the air\'s pass (which fogged them by the depth behind them), no fog map', () => {
  const { r, asked } = framed(), o = oFor();
  SpaceRenderer.oldAirFx = true;
  try {
    r.o = o;
    r.giantAir(b, o);
    assert.equal(r.fxHold, false);
    discAhead(r, o);
    r.airOver(o);
    const i = asked.findIndex((a) => Array.isArray(a) && a[0] === 'particles');
    assert.ok(i >= 0 && i < asked.indexOf('over'), JSON.stringify(asked));
    assert.equal(asked[i][2], null);
    assert.ok(!asked.includes('fogMap'));
  } finally { SpaceRenderer.oldAirFx = false; setGpuAirForTest(undefined); setGpuFxForTest(undefined); }
});

test('out of a giant\'s air nothing is held: the effects go in at the next laying of the layers, without a fog map', () => {
  const { r, asked } = framed(), o = oFor(camAt(5000, 0));
  try {
    r.o = o;
    assert.equal(r.fxHold, false);
    discAhead(r, o);
    r.flushLayers();
    assert.deepEqual(asked, [['particles', 1, null]]);
  } finally { setGpuAirForTest(undefined); setGpuFxForTest(undefined); }
});

test('a ship in gravitational cruise is seen through as much of a giant\'s air as lies between (the card\'s record and the canvas\'s alpha); none of it behind air that lets nothing through', () => {
  const cam = camAt(70, 0.15), o = { ...oFor(cam), scShips: [{ p: v3.add(cam.p, v3.add(v3.mul(cam.f, 900), v3.mul(cam.u, 80))), dir: cam.r, speed: 3e6 }] };
  const run = (through, old = false) => {
    const r = new GraphicsRenderer(), L = new OverlayList();
    r.R = new Raster(320, 180, 270); r.flashes = []; r.starAt = null;
    r.airFrame = through == null ? null : { A: { through: () => through } };
    L.begin(cam, 320, 180, 270, 0); r.OV = L;
    SpaceRenderer.oldAirFx = old;
    try { r.overlays(null, null, null, o, true); } finally { SpaceRenderer.oldAirFx = false; }
    return L;
  };
  const clear = run(null), half = run(0.3), none = run(0.001), old = run(0.3, true);
  assert.equal(clear.ns, 1); assert.equal(clear.S[10], 0, 'out of the air: all of it');
  assert.equal(half.ns, 1); assert.ok(Math.abs(half.S[10] - 0.7) < 1e-9, 'seen through 0.3 of the air: 0.7 of it hidden');
  assert.equal(none.ns, 0, 'behind air that lets nothing through: none');
  assert.equal(old.S[10], 0, 'the old way: not dimmed');
  assert.ok(STREAK_VS.includes('vK = 1.0 - aC.z') && STREAK_FS.includes('* vK'), 'the card\'s streak takes the share');
});
