// Floating (src/flight/float.js) and the sea contact's water landing and wading (craft.js): a craft set down floats by its buoyancy at the draft its mass and the liquid's density say, rights itself,
// rides the swell (bob, pitch, roll), drifts with the current; a hull that can't float sinks; in methane they all sit deeper or sink. Ships hover over water by default. The Beetle wades the
// shallows and stops where it gets too deep.
import test from 'node:test';
import assert from 'node:assert/strict';
import { solScene } from '../tools/render-hash.mjs';
import { v3, rotate, wetAt, relief } from '../src/flight/world3d.js';
import { SPEC, makeCraft, ortho, waterDepthM } from '../src/flight/craft.js';
import { floatStep, newFloat, hullOf, draftOf, floats, seaCodeOf, driftOf } from '../src/flight/float.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';

const { scene } = solScene(), earth = scene.byId.earth;
const at = (lat, lon) => { const [e1, e2, ax] = earth.basis; const c = Math.cos(lat); return v3.norm(v3.add(v3.add(v3.mul(e1, c * Math.cos(lon)), v3.mul(e2, c * Math.sin(lon))), v3.mul(ax, Math.sin(lat)))); };
const D = Math.PI / 180;
const craftOn = (spec, n, tilt = 0) => {
  const east = v3.norm(v3.cross(earth.basis[2], n));
  let o = ortho(east, n);
  let f = o.f, r = o.r, u = o.u;
  if (tilt) { r = rotate(r, f, tilt); u = rotate(u, f, tilt); }
  return { kind: 'ship', spec, p: v3.mul(n, earth.R + 0.0001), v: [0, 0, 0], f, r, u, hull: 1 };
};
/** A dead flat sea at height 0 (stand-in for the sea), or a wave of the given height, length, period. */
const flat = () => ({ h: 0 });
const sine = (amp, len, per) => (body, n, t) => ({ h: amp * Math.sin((2 * Math.PI) * (v3.dot(n, v3.norm(v3.cross(body.basis[2], at(20 * D, -140 * D)))) * body.R * 1000 / len - t / per)) });
const run = (c, secs, o = {}, dt = 1 / 60) => { let out, t = 0; for (; t < secs; t += dt) out = floatStep(earth, c, dt, 1000 + t, { hs: 0, ...o }); return out; };
const heightM = (c) => (v3.len(c.p) - earth.R) * 1000;
const n0 = at(20 * D, -140 * D);

test('set down on flat water a ship settles level at the draft its mass and the water say (Archimedes)', () => {
  const c = craftOn(SPEC.ship, n0), h = hullOf(c);
  c.p = v3.mul(n0, earth.R + (-h.bottom) / 1000 + 0.002); // (2 m above its keel touching)
  const out = run(c, 120, { sea: flat });
  const draft = draftOf(h, 1025);
  assert.ok(Math.abs(draft - h.H / 1.4) < 1e-6, `reserve 0.4: draft ${draft} of ${h.H}`);
  assert.ok(Math.abs(-(heightM(c) + h.bottom * v3.dot(c.u, n0)) - draft) < 0.3, `sits ${-(heightM(c) + h.bottom)} m deep for ${draft}`);
  assert.ok(Math.abs(c.float.vu) < 0.02, `at rest: ${c.float.vu}`);
  assert.ok(v3.dot(c.u, n0) > 0.9999, 'level');
  assert.ok(Math.abs(out.wet - draft / h.H) < 0.05);
});

test('tipped, the water rights it; on a swell it bobs, pitches and rolls with it', () => {
  const c = craftOn(SHIP_TYPES.courser.spec, n0, 25 * D);
  c.p = v3.mul(n0, earth.R);
  run(c, 90, { sea: flat });
  assert.ok(Math.acos(v3.dot(c.u, n0)) < 3 * D, `righted to ${Math.acos(v3.dot(c.u, n0)) / D} degrees`);
  const hs = [], rolls = [];
  let t = 0;
  const sea = sine(1.2, 80, 8);
  for (; t < 60; t += 1 / 30) { floatStep(earth, c, 1 / 30, t, { sea, hs: 1 }); if (t > 20) { hs.push(heightM(c)); rolls.push(Math.acos(Math.min(1, v3.dot(c.u, v3.norm(c.p))))); } }
  assert.ok(Math.max(...hs) - Math.min(...hs) > 0.6, `it heaves: ${(Math.max(...hs) - Math.min(...hs)).toFixed(2)} m`);
  assert.ok(Math.max(...rolls) > 0.5 * D, `it rolls and pitches: ${(Math.max(...rolls) / D).toFixed(2)} degrees`);
  assert.ok(c.hull === 1 && c.float.flood < 0.5);
});

test('it drifts downwind with the current, not faster than the wind', () => {
  const c = craftOn(SHIP_TYPES.linnet.spec, n0);
  run(c, 200, { sea: flat });
  const { wind, current } = driftOf(earth, n0), v = v3.mul(c.v, 1000), along = v3.dot(v, v3.norm(wind));
  assert.ok(along > 0.5 * v3.len(current) && along < 0.1 * v3.len(wind), `${along.toFixed(2)} m/s; current ${v3.len(current).toFixed(2)}, wind ${v3.len(wind).toFixed(1)}`);
});

test('the Kestrel\'s armor sinks it; past its pressure it wears; a floating ship swamped by a heavy sea floods and goes under', () => {
  assert.equal(floats(craftOn(SHIP_TYPES.kestrel.spec, n0), earth), false);
  assert.equal(floats(craftOn(SHIP_TYPES.linnet.spec, n0), earth), true);
  const k = craftOn(SHIP_TYPES.kestrel.spec, n0);
  run(k, 400, { sea: flat });
  assert.ok(heightM(k) < -100, `sunk ${heightM(k).toFixed(0)} m`);
  assert.ok(k.hull < 1, 'the pressure gets through');
  const c = craftOn(SHIP_TYPES.courser.spec, n0);
  run(c, 600, { sea: flat, hs: 8 }); // (sea state 7, past its 5)
  assert.ok(c.float.flood > 0.9, `flooded ${c.float.flood}`);
});

test('in methane every ship sits deeper or sinks: the Linnet, afloat on water, sinks', () => {
  const methane = { ...earth, b: { ...earth.b, liquid: 'methane' } };
  assert.equal(floats(craftOn(SHIP_TYPES.linnet.spec, n0), methane), false);
  assert.equal(floats(craftOn(SPEC.ship, n0), methane), false);
  assert.equal(seaCodeOf(0), 0); assert.equal(seaCodeOf(0.3), 2); assert.equal(seaCodeOf(3), 5); assert.equal(seaCodeOf(20), 9);
});

test('the Beetle wades: deeper water slows it, and it stops where it gets deeper than it can wade', async () => {
  const { flyStep } = await import('../src/flight/craft.js');
  // a beach: a felt-coast point, the rover 40 m inland of it, heading out to sea
  let pt = null;
  for (let lat = -60; lat < 60 && !pt; lat += 1.3) for (let lon = -180; lon < 180 && !pt; lon += 0.7) {
    const a = at(lat * D, lon * D), b = at(lat * D, (lon + 0.01) * D);
    if (!wetAt(earth, a) && wetAt(earth, b)) {
      let lo = lon, hi = lon + 0.01;
      for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; (wetAt(earth, at(lat * D, m * D)) ? (hi = m) : (lo = m)); }
      pt = { lat: lat * D, lon: lo * D };
    }
  }
  assert.ok(pt, 'a shore found');
  const start = at(pt.lat, pt.lon - 40 / (earth.R * 1000) / Math.cos(pt.lat));
  const c = makeCraft('rover', v3.mul(start, earth.R + relief(earth, start)), v3.norm(v3.cross(earth.basis[2], start)), start, { kind: 'spin', id: 'earth' });
  assert.equal(waterDepthM(earth, start), 0);
  const sc = { ...scene, mt: 1000, bases: [], stations: [] };
  let t = 0, maxDeep = 0, msgs = new Set();
  c.throttle = 1;
  for (; t < 120; t += 1 / 30) {
    flyStep(sc, c, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0, brake: false }, 1 / 30);
    maxDeep = Math.max(maxDeep, waterDepthM(earth, v3.norm(c.p)));
    if (c.msg) msgs.add(c.msg.split(':')[0]);
  }
  assert.ok(maxDeep > 0.3, `it went in: ${maxDeep.toFixed(2)} m`);
  assert.ok(maxDeep <= SPEC.rover.water.wade + 0.25, `and no deeper than it wades: ${maxDeep.toFixed(2)} m`);
  assert.ok(msgs.has('Too deep'), [...msgs].join(', '));
});

test('over the open sea a ship holds its hover by default; with WATER LANDING allowed, the gear down and coming gently it sets down and floats, and a launch lifts it off', async () => {
  const { flyStep, seaUnder } = await import('../src/flight/craft.js');
  const sc = { ...scene, mt: 1000, bases: [], stations: [] }, I = { pitch: 0, yaw: 0, roll: 0, up: -0.3, side: 0, brake: false };
  const start = (allow) => {
    const c = makeCraft('ship', [0, 0, 0], v3.norm(v3.cross(earth.basis[2], n0)), n0, { kind: 'spin', id: 'earth' });
    c.spec = SHIP_TYPES.linnet.spec; c.gear = true; c.waterLanding = allow;
    const top = seaUnder(earth, { ...c, p: v3.mul(n0, earth.R) }, sc.mt).top;
    c.p = v3.mul(n0, earth.R + top + c.spec.clear + 0.004);
    return c;
  };
  const run2 = (c, secs, input) => { for (let t = 0; t < secs; t += 1 / 30) { sc.mt = 1000 + t; flyStep(sc, c, input, 1 / 30); } };
  const held = start(false); run2(held, 20, I);
  assert.ok(!held.afloat && held.mode === 'normal', 'held in the hover');
  const c = start(true); run2(c, 20, I);
  assert.ok(c.afloat && c.mode === 'landed', `afloat: ${c.mode} ${c.msg}`);
  run2(c, 5, { ...I, up: 0 });
  assert.ok(Number.isFinite(v3.len(c.p)) && c.float.flood < 0.5);
  flyStep(sc, c, { ...I, up: 0, launch: true }, 1 / 30);
  assert.ok(!c.afloat && c.mode === 'normal', 'off the water');
});
