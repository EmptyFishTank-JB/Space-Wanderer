// The FIELD OF VIEW setting (src/render/fov.js): its storage, its steps and clamping, the default left exactly as the game was, and
// every view reading it: a world point lands on the same screen pixel through the renderer, the HUD's own projection and the picks
// at a lens that isn't the default; the racing views add their widening on top of it; the glass HUD's texels follow the lens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';

// (a browser's storage, in memory, before the module reads it)
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const F = await import('../src/render/fov.js');
const C = await import('../src/render/celestial.js');
const { mavisAt } = await import('../src/space/authored.js');
const { systemScene, v3 } = await import('../src/flight/world3d.js');
const { SpaceRenderer } = await import('../src/flight/render.js');
const { screenOf } = await import('../src/flight/hud.js');
const { newGlassHud, lensStep, lensK, texelsPerDeg, TEXELS_PER_DEG } = await import('../src/flight/glasshud.js');
const { tileTexels, TEXELS_PER_M1, DEFAULT_TILES } = await import('../src/vehicles/beetle-hud-layout.js');
const { fovOf, zoomOf } = await import('../src/flight/freecam.js');
const D2R = Math.PI / 180;

test('the default is the game\'s own lens, exactly, and nothing is stored for it', () => {
  assert.equal(F.fovRad(), 1.25);
  assert.equal(F.fovRad(), C.FOV_REF);
  assert.ok(Math.abs(F.fovDeg() - 71.6197) < 1e-3);
  assert.equal(F.fovOffset(), 0);
  assert.ok(F.fovIsDefault());
  assert.equal(C.FOCAL, C.FOCAL_REF); // (the lens of the frame, before any frame: the reference)
  assert.ok(Math.abs(C.FOCAL_REF - 160 / Math.tan(0.625)) < 1e-9);
  assert.equal(F.fovText(), '70 DEG (DEFAULT)'); // (shown as the nearest step, the exact value kept)
  assert.equal(store.size, 0);
});

test('the setting is clamped to 60..110, kept, and read back after a restart', async () => {
  assert.equal(F.setFovDeg(200), 110); assert.equal(F.setFovDeg(10), 60); assert.equal(F.setFovDeg(NaN), F.FOV_DEFAULT_DEG);
  assert.ok(F.fovIsDefault());
  assert.equal(F.setFovDeg(90), 90);
  assert.ok(Math.abs(F.fovRad() - 90 * D2R) < 1e-12);
  assert.ok(Math.abs(F.fovOffset() - (90 * D2R - 1.25)) < 1e-12);
  assert.equal(store.get('space-wanderer.fov'), '90');
  assert.equal(F.fovText(), '90 DEG');
  const again = await import('../src/render/fov.js?restart=1'); // (a new start: the module reads the storage)
  assert.equal(again.fovDeg(), 90);
  F.setFovDeg(F.FOV_DEFAULT_DEG + 0.01); // (within a twentieth of a degree of the default: the exact default, and storage cleared)
  assert.ok(F.fovIsDefault()); assert.equal(store.size, 0);
  store.set('space-wanderer.fov', '500'); // (a stored value out of range: ignored)
  assert.ok((await import('../src/render/fov.js?restart=2')).fovIsDefault());
  store.delete('space-wanderer.fov');
});

test('the steps: 5 degrees, from the default 70 and 75, to the ends', () => {
  F.setFovDeg(F.FOV_DEFAULT_DEG);
  assert.equal(F.stepFov(1), 75); assert.equal(F.stepFov(1), 80);
  assert.equal(F.stepFov(-1), 75); assert.equal(F.stepFov(-1), 70); assert.equal(F.stepFov(-1), 65);
  for (let i = 0; i < 20; i++) F.stepFov(-1);
  assert.equal(F.fovDeg(), 60);
  for (let i = 0; i < 20; i++) F.stepFov(1);
  assert.equal(F.fovDeg(), 110);
  F.setFovDeg(F.FOV_DEFAULT_DEG); assert.equal(F.stepFov(-1), 70); // (down from the default: the step below it)
  assert.equal(F.nearestStep(71.6), 70); assert.equal(F.nearestStep(73), 75);
  F.setFovDeg(F.FOV_DEFAULT_DEG);
});

// a frame in the Mavis system, a ship's length off a world
const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
const sun = v3.norm(v3.mul(b.c, -1)), up0 = v3.norm(v3.add(sun, [0, 0, -0.2])), east0 = v3.norm(v3.cross(up0, [0, 0, 1]));
const f0 = v3.norm(v3.add(east0, v3.mul(up0, 0.1))), r0 = v3.norm(v3.cross(f0, up0)), u0 = v3.cross(r0, f0);
const cam = { p: v3.add(b.c, v3.mul(up0, b.R + 30)), f: f0, r: r0, u: u0 };
const frame = (scale, o = {}) => { const Rn = new SpaceRenderer(); Rn.render(null, { scene, cam, t: 3, orbits: false, ...o }, scale); return Rn; };

test('the renderer, the HUD and the pick project a world point to the same pixel at 100 degrees (and at the default, and at 2x)', () => {
  const pts = [0, 0.4, -0.7, 1.0].flatMap((a) => [0, 0.25, -0.3].map((e) => v3.add(cam.p, v3.add(v3.mul(f0, 100), v3.add(v3.mul(r0, 100 * Math.tan(a)), v3.mul(u0, 100 * Math.tan(e)))))));
  let onScreen = 0;
  for (const deg of [F.FOV_DEFAULT_DEG, 100, 60, 110]) {
    F.setFovDeg(deg);
    for (const scale of [1, 2]) {
      const Rn = frame(scale), focal = 160 / Math.tan(F.fovRad() / 2);
      assert.ok(Math.abs(Rn.R.focal - focal * scale) < 1e-9, `the card's and the raster's focal length at ${deg} deg, x${scale}`);
      for (const p of pts) {
        const a = SpaceRenderer.project(cam, p), pic = SpaceRenderer.projectPicture(cam, p), hud = screenOf(cam, p); // (the HUD's own, in its units: UK 1 here)
        assert.ok(a && pic);
        assert.ok(Math.abs(a.x - 160 * scale - (pic.x - 160) * scale) < 1e-6 && Math.abs(a.y - 90 * scale - (pic.y - 90) * scale) < 1e-6, 'the picture\'s pixels and the raster\'s agree');
        if (hud.on) onScreen++;
        if (hud.on) assert.ok(Math.abs(hud.x - pic.x) < 1e-6 && Math.abs(hud.y - pic.y) < 1e-6, `the HUD marker is on the point at ${deg} deg: ${hud.x},${hud.y} vs ${pic.x},${pic.y}`);
      }
    }
  }
  assert.ok(onScreen >= 30, `enough of the points are on screen to mean something (${onScreen})`);
  // (at 100 degrees the edge of the view is where tan says: a point 50 degrees off the axis is at the picture's edge)
  F.setFovDeg(100); frame(1);
  const edge = v3.add(cam.p, v3.add(v3.mul(f0, 1), v3.mul(r0, Math.tan(50 * D2R))));
  assert.ok(Math.abs(SpaceRenderer.projectPicture(cam, edge).x - 320) < 1e-6);
  F.setFovDeg(F.FOV_DEFAULT_DEG);
});

test('a view\'s own lens: the frame\'s o.fov wins; none is the setting; the free camera starts from the setting', () => {
  F.setFovDeg(80);
  assert.ok(Math.abs(frame(1).R.focal - 160 / Math.tan(40 * D2R)) < 1e-9);
  assert.ok(Math.abs(C.FOV - 80 * D2R) < 1e-12 && Math.abs(C.FOCAL - 160 / Math.tan(40 * D2R)) < 1e-9, 'celestial.js holds the frame\'s lens for what projects after');
  assert.ok(Math.abs(frame(1, { fov: 1.0 }).R.focal - 160 / Math.tan(0.5)) < 1e-9);
  assert.ok(Math.abs(frame(1).R.focal - 160 / Math.tan(40 * D2R)) < 1e-9, 'and the next frame without one is the setting again');
  assert.ok(Math.abs(fovOf({}) - 80 * D2R) < 1e-12 && Math.abs(zoomOf({}) - 1) < 1e-12);
  F.setFovDeg(F.FOV_DEFAULT_DEG);
});

test('the speeder\'s widening with speed is an offset on the setting; at the default it is exactly what it was', async () => {
  const { RaceSession } = await import('../src/flight/racesession.js');
  const { TubeSession } = await import('../src/flight/tubesession.js');
  const { ports, board } = await import('../src/flight/missions.js');
  const { getSystem } = await import('../src/space/system.js');
  const { MW1_SEED } = await import('../src/space/world.js');
  const { trackFromSpec } = await import('../src/flight/racetrack.js');
  const sys = getSystem(MW1_SEED, 'real:sol', data.space), sc = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
  const base = sc.bases[0], body = sc.byId[base.bodyId], port = ports(sc).find((p) => p.id === base.id);
  const mission = board(sc, port, sys.startMt, null).find((x) => x.kind === 'race' && x.variant === 'circuit');
  const IDLE = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false }, NOLOOK = { x: 0, y: 0, behind: false };
  const mk = [
    () => new RaceSession({ lead: 0, scene: sc, body, track: trackFromSpec(sc, mission.track), name: 'You', rivals: 3, seed: 'fv', level: 1, camLag: 0, craft: 'hover-racer' }),
    () => new TubeSession({ lead: 0, scene: sc, body, track: trackFromSpec(sc, { kind: 'tube', seed: 't1', baseId: base.id }), craft: 'hover-racer', rivals: 3, seed: 'fv', camLag: 0 }),
  ];
  for (const make of mk) {
    const fov = (deg) => { F.setFovDeg(deg); const rs = make(); for (let i = 0; i < 30; i++) rs.step(1 / 60, IDLE, NOLOOK); const v = rs.view(); assert.ok(rs.eyeLocal && rs.cam && rs.fovRad === v.fov, 'the view still keeps the eye and the camera it culls by'); return v.fov; };
    const base0 = fov(F.FOV_DEFAULT_DEG), wide = fov(100);
    assert.ok(base0 > 1.0 && base0 < 2.0);
    assert.ok(Math.abs(wide - base0 - (100 * D2R - 1.25)) < 1e-9, 'the same widening, the setting\'s difference added');
    assert.ok(Math.abs(fov(60) - base0 - (60 * D2R - 1.25)) < 1e-9);
  }
  F.setFovDeg(F.FOV_DEFAULT_DEG);
});

test('the glass HUD\'s texels follow the lens: a texel to a picture pixel at any field of view', () => {
  assert.equal(lensStep(), 20); assert.equal(lensK(), 1); // (the default)
  const t = DEFAULT_TILES.nav;
  assert.deepEqual(tileTexels(t), [Math.round(t.width_at_1m * TEXELS_PER_M1), Math.round(t.height_at_1m * TEXELS_PER_M1)]); // (the default's sizes unchanged)
  const dflt = newGlassHud(), wide = newGlassHud(null, 'classic', lensK(110 * D2R)), narrow = newGlassHud(null, 'classic', lensK(60 * D2R));
  assert.equal(dflt.tpd, TEXELS_PER_DEG);
  assert.ok(wide.tex.nav.w < dflt.tex.nav.w && dflt.tex.nav.w < narrow.tex.nav.w, 'wider lens, fewer texels');
  assert.ok(wide.tex.hud_markers.w < dflt.tex.hud_markers.w && dflt.tex.hud_markers.w < narrow.tex.hud_markers.w);
  // (the tile at 1 m is focal-length wide in pixels: its texels are that, to a texel a pixel)
  const px1 = (rad) => 160 / Math.tan(rad / 2);
  for (const deg of [60, 100, 110]) assert.ok(Math.abs(tileTexels(t, lensK(deg * D2R))[0] - t.width_at_1m * px1(deg * D2R)) <= 1);
  assert.ok(Math.abs(texelsPerDeg(lensK(100 * D2R)) - TEXELS_PER_DEG * px1(100 * D2R) / px1(1.25)) < 1e-9);
});
