// A lamp hidden behind a hull shows no glare, and the float frame's glows saturate at white (docs/lamp-occlusion/README.md; src/flight/gpu-fx.js HALO_OCC, haloSeen, GLOW_HDR; gpu-fx-glsl.js
// DISC_VS; gpu-fx-draw.js; render.js modelMeshOf and halos): the occlusion test's arithmetic (seen, hidden, partly hidden and fading smoothly, behind the cockpit), the card's shader carrying the
// same numbers, the halo record asking for the test, the survey ship no longer throwing the marker's beacon halos, and the discs' screen blend on the float frame only.
// The card itself: node tools/lamp-occlusion-shots.mjs [--realgpu].
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HALO_OCC, haloSeen, HALO, GLOW_HDR, FxList, FX } from '../src/flight/gpu-fx.js';
import { DISC_VS, DISC_FS } from '../src/flight/gpu-fx-glsl.js';
import { modelMeshOf } from '../src/flight/render.js';

const W = 320, H = 180, FOCAL = 277;
/** A depth field (1 / z, m; 0: nothing) from a function of the pixel. */
const field = (f) => (x, y) => f(Math.min(W - 1, Math.max(0, x)), Math.min(H - 1, Math.max(0, y)));

test('a lamp with nothing in front of it is seen whole; with a hull nearer by more than twice the margin, not at all', () => {
  assert.equal(haloSeen(field(() => 0), 160.3, 90.7, 180, 0.5, FOCAL, 1), 1, 'open sky behind it');
  assert.equal(haloSeen(field(() => 1 / 180.2), 160.3, 90.7, 180, 0.5, FOCAL, 1), 1, 'its own polygon (or the hull round it) at its own depth');
  assert.equal(haloSeen(field(() => 1 / 2000), 160.3, 90.7, 180, 0.5, FOCAL, 1), 1, 'a station far behind it');
  assert.equal(haloSeen(field(() => 1 / 172), 160.3, 90.7, 180, 0.5, FOCAL, 1), 0, 'the hull 8 m nearer: hidden (the old test let 3% + 0.5 m, 5.9 m here, through)');
  // the margin grows with a game pixel's footprint at the lamp's distance, the same at any render scale
  const m = (z) => HALO_OCC.m0 + 0.5 * HALO_OCC.mSize + (HALO_OCC.px * z) / FOCAL;
  for (const s of [1, 2, 3]) {
    assert.equal(haloSeen(field(() => 1 / (180 - 2.05 * m(180))), 160.3 * s, 90.7 * s, 180, 0.5, FOCAL * s, s), 0, `scale ${s}: hidden past twice the margin`);
    assert.equal(haloSeen(field(() => 1 / (180 - 0.95 * m(180))), 160.3 * s, 90.7 * s, 180, 0.5, FOCAL * s, s), 1, `scale ${s}: seen within the margin`);
  }
});

test('behind the cockpit (its depth is 1000 over the nearest world depth) a lamp is hidden', () => {
  assert.equal(haloSeen(field(() => 1000 + 1 / 0.6), 100.5, 60.5, 40, 1, FOCAL, 1), 0);
});

test('a lamp sliding behind an edge fades smoothly, no popping', () => {
  const edge = 160; // (a hull over x >= 160, 10 m nearer)
  const D = field((x) => (x >= edge ? 1 / 90 : 0));
  let last = null, steps = 0;
  for (let cx = 156; cx <= 164; cx += 0.125) {
    const v = haloSeen(D, cx, 90.5, 100, 0.5, FOCAL, 1);
    if (last != null) { assert.ok(v <= last + 1e-12, 'never brighter as it goes in'); assert.ok(last - v <= 0.1, `a step of ${(last - v).toFixed(3)} at ${cx}`); if (last - v > 1e-9) steps++; }
    last = v;
  }
  assert.equal(last, 0); assert.ok(steps > 10, 'a fade over many steps');
  assert.equal(haloSeen(D, 156, 90.5, 100, 0.5, FOCAL, 1), 1);
});

test('the card\'s disc shader is the same test with the same numbers, and its halo record asks for it', () => {
  for (const s of ['float haloSeen(vec2 s, float z, float size)', 'zDecode(texelFetch(uBaseZ', `${HALO_OCC.m0}`, `${HALO_OCC.px}`, 'amp *= haloSeen(s, z, aA.w)', 'halo && aC.w > 0.5']) assert.ok(DISC_VS.includes(s), s);
  assert.ok(DISC_FS.includes('min(floor(vB.yzw * w) / 255.0, vec3(1.0))'), 'a disc\'s light at most white');
  const L = new FxList();
  L.begin({ p: [0, 0, 0], f: [1, 0, 0], r: [0, -1, 0], u: [0, 0, 1] }, W, H, FOCAL);
  const was = HALO_OCC.on;
  try {
    HALO_OCC.on = true; L.halo([0.05, 0, 0], 0.5, [90, 255, 140], 1);
    HALO_OCC.on = false; L.halo([0.05, 0, 0], 0.5, [90, 255, 140], 1);
  } finally { HALO_OCC.on = was; }
  assert.equal(L.D[11], 1, 'the test asked for'); assert.equal(L.D[FX.floats + 11], 0, 'as before');
  assert.ok(L.D[9] < 0 && L.D[10] === HALO.floor, 'still a halo record');
});

test('the survey ship throws no halos of the marker\'s beacon (its hull, hull3d.js shipModel, has no lamps)', () => {
  const lamps = (mesh) => mesh.filter((p) => p.kind === 'lamp' && (p.tag === 'beacon' || p.tag === 'nav')).length;
  const was = HALO_OCC.on;
  try {
    HALO_OCC.on = true; assert.equal(lamps(modelMeshOf({ mesh: 'ship' })), 0);
    HALO_OCC.on = false; assert.ok(lamps(modelMeshOf({ mesh: 'ship' })) > 0, 'before: the marker\'s green beacon cube, 14 to 16 m over the ship');
  } finally { HALO_OCC.on = was; }
  assert.ok(lamps(modelMeshOf({ mesh: 'canister' })) > 0, 'a canister keeps its beacon');
});

test('the discs saturate at white on the float frame only (screen), as before on the byte frame', () => {
  assert.equal(GLOW_HDR.screen, true);
  const src = fs.readFileSync(new URL('../src/flight/gpu-fx-draw.js', import.meta.url), 'utf8');
  assert.match(src, /const screen = Fr\.colorMode === 'hdr' && GLOW_HDR\.screen;/);
  assert.match(src, /if \(screen\) gl\.blendFuncSeparate\(gl\.ONE_MINUS_DST_COLOR, gl\.ONE, gl\.ZERO, gl\.ONE\);/);
  // what the blend does to a stack of a thruster stream's discs (gamma values): it nears white and stops; the plain sum went to several times it
  const screen = (d, s) => d + s * (1 - d);
  let a = 0.05, b = 0.05;
  for (let i = 0; i < 12; i++) { a = screen(a, 0.6); b += 0.6; }
  assert.ok(a <= 1 && a > 0.99); assert.ok(b > 7);
});
