// The hull's voice heard in flight (2026-12-31, the owner: "I hadn't heard them"): the pilot's per-step hook (src/ui/pilot/redline.js redlineOps,
// redlineTick, which pilot.js's tick calls after every craft's flyStep) plays creaks and groans for the default ship flown in the ice giant beside
// Mavis 1102, with its rating set as pilot.js applyShip sets it; every ship has a rating; walking about aboard hears them too; and the sounds are loud
// enough against the engines (HULL_GAIN, measured by tools/hull-voice-levels.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { iceGiantAt } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, v3, atLatLon } from '../src/flight/world3d.js';
import { makeCraft, ortho, flyStep } from '../src/flight/craft.js';
import { SHIP_TYPES, fleetOf, activeShip } from '../src/flight/shiptypes.js';
import { airAt, PA_PER_BAR } from '../src/flight/atmosphere.js';
import { redlineOps } from '../src/ui/pilot/redline.js';
import { HULL_GAIN } from '../src/audio/flightsound.js';
import { loudOf } from '../src/audio/hull-voice.js';

const at = iceGiantAt(MW1_SEED, data.space);
const IDLE = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };

/** The default ship (a new profile's flown one), out flying `depth` km under the ice giant's datum, its rating as applyShip gives it. */
function flight(depth) {
  const sc = systemScene(MW1_SEED, at.systemId, data.space, 1e6); sc.t = 0; sc.mt = 1000;
  const b = sc.byId[at.bodyId], T = SHIP_TYPES[activeShip({}).type], c = makeCraft('ship', [0, 0, 0]);
  Object.assign(c, { type: T.id, spec: T.spec, hull: 1, fuel: 1, heat: 0.2, gear: false });
  c.ratedBar = (T.ratedBar ?? 8) * (c.pressureK ?? 1); // (pilot.js applyShip)
  const n = atLatLon(b, 0.27, 1.0), o = ortho(v3.cross(n, [0, 0, 1]), n);
  Object.assign(c, { fr: { kind: 'spin', id: b.id }, p: v3.mul(n, b.R - depth), f: o.f, r: o.r, u: o.u, v: [0, 0, 0], mode: 'normal', throttle: 0 });
  const played = [];
  // (only the hull voice's: they carry a pitch; the Redline Burn's own fatigue creaks, redline.js nag, play with none)
  const pl = { session: { scene: sc, ship: c, t: 0 }, flying: 'ship', sound: { play: (name, o2) => { if (o2 && o2.pitch !== undefined) played.push({ name, t: pl.session.t, ...o2 }); }, redline() {} }, say() {}, profile: {} };
  const ops = redlineOps(pl);
  /** secs of frames at 30 a second: every craft's step, then the hook, as pilot.js's tick. */
  const run = (secs) => { const dt = 1 / 30; for (let i = 0; i < secs * 30; i++) { sc.t += dt; pl.session.t += dt; flyStep(sc, c, IDLE, dt); ops.redlineTick(dt); } };
  return { sc, b, c, pl, played, run };
}
const barAt = (b, depth) => airAt(b, v3.mul(atLatLon(b, 0.27, 1.0), b.R - depth), 1000).pressurePa / PA_PER_BAR;

test('every ship has a pressure rating, and the default one is the survey ship\'s', () => {
  assert.equal(activeShip(Object.assign({}, { fleet: undefined })).type, 'survey');
  assert.ok(fleetOf({}).length === 1);
  for (const [id, T] of Object.entries(SHIP_TYPES)) assert.ok((T.ratedBar ?? 8) > 0, id);
});

test('the default ship deep in the ice giant: the pilot\'s hook creaks and groans in a real frame loop, at the pilot\'s loudness and pitch', () => {
  // (the depth of the water deck for this hull, about 0.7 of its rating: a creak every ~10 s and groans)
  const probe = flight(0), rated = probe.c.ratedBar, depth = [...Array(400)].map((_, i) => i).find((d) => barAt(probe.b, d) >= 0.75 * rated);
  const f = flight(depth);
  f.run(90);
  assert.ok(f.c.air && f.c.air.rated === rated, `in the air with the rating: ${JSON.stringify(f.c.air && { bar: f.c.air.bar, rated: f.c.air.rated })}`);
  const creaks = f.played.filter((e) => e.name === 'hullCreak'), groans = f.played.filter((e) => e.name === 'hullGroan');
  assert.ok(creaks.length >= 3, `creaks in 90 s at ${f.c.air.bar.toFixed(1)} bar of ${rated}: ${creaks.length}`);
  assert.ok(creaks.length + groans.length <= 40, `not a constant racket: ${creaks.length} creaks, ${groans.length} groans`);
  for (const e of [...creaks, ...groans]) { assert.ok(e.k >= 0.4 && e.k <= 1, `k ${e.k}`); assert.ok(e.pitch > 0.5 && e.pitch < 1.3, `pitch ${e.pitch}`); }
});

test('near the cloud tops: rare, still at a heard loudness; out of the air: none', () => {
  const f = flight(0);
  f.run(400);
  const creaks = f.played.filter((e) => e.name === 'hullCreak');
  assert.ok(creaks.length >= 1 && creaks.length <= 15, `${creaks.length} creaks in 400 s at ${f.c.air.bar.toFixed(2)} bar`);
  assert.ok(creaks.every((e) => e.k >= 0.45), 'loud enough to hear over the engines (the old 0.3 floor was a tenth of them)');
  const up = flight(-600); // (600 km over the datum: out of the air)
  up.run(60);
  assert.equal(up.played.length, 0);
});

test('walking about aboard (flying null) hears the hull too; under a menu (flying "pause") it is quiet', () => {
  const probe = flight(0), depth = [...Array(400)].map((_, i) => i).find((d) => barAt(probe.b, d) >= 0.9 * probe.c.ratedBar);
  const aboard = flight(depth); aboard.pl.flying = null; aboard.run(60);
  assert.ok(aboard.played.some((e) => e.name === 'hullCreak' || e.name === 'hullGroan'), 'aboard');
  const menu = flight(depth); menu.pl.flying = 'pause'; menu.run(60);
  assert.equal(menu.played.length, 0, 'under a menu');
});

test('pilot.js calls the hook each step; the recipes carry the measured gains (not the old whispers)', () => {
  const src = fs.readFileSync(new URL('../src/ui/pilot.js', import.meta.url), 'utf8');
  assert.match(src, /redlineTick\(dt\);/);
  assert.ok(HULL_GAIN.creak >= 1.2 && HULL_GAIN.pop >= 3 && HULL_GAIN.tick >= 6, JSON.stringify(HULL_GAIN));
  assert.ok(loudOf('hullCreak', 0.1) >= 0.5 && loudOf('hullCreak', 1) === 1);
  const fa = fs.readFileSync(new URL('../src/audio/flightsound.js', import.meta.url), 'utf8');
  for (const n of ['creak', 'groan', 'pop', 'tick']) assert.match(fa, new RegExp(`HULL_GAIN\\.${n}`), n);
});
