// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// The glide (craft.js): dropping out of gravitational cruise at a world with the target on it, the ship glides on down toward
// it in its own steep, fast descent, the stick only steering, and comes out of it by itself near the target. A target
// anywhere else (a station, the world itself) or a heading away gets the drop it always had. Pulled up out of it, it
// breaks; it never goes through the ground; an aerostat in a giant's air is glided to the same way; and a flight saved
// mid-glide comes back gliding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3, rotate, relief } from '../src/flight/world3d.js';
import { makeCraft, flyStep, toWorld, worldOf, glideToFor, glideInfo, glideEnds, glideSpeed, GLIDE_BAND, GLIDE_GRACE, GLIDE_BREAK_S, GLIDE_BREAK_HULL } from '../src/flight/craft.js';
import { aerostatsOf, spireWorld } from '../src/flight/aerostat.js';
import { packSession, unpackSession, validSave } from '../src/flight/savegame.js';
import { drawHud } from '../src/flight/hud.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const D = Math.PI / 180;
const SOL = getSystem(MW1_SEED, 'real:sol', data.space);
const sol = () => systemScene(MW1_SEED, 'real:sol', data.space, SOL.startMt);
const spin = (id) => ({ kind: 'spin', id });
/** A settlement as the pilot's target, as the glide wants it (glideToFor), from where it is in the world now. */
const baseTarget = (sc, base) => glideToFor(sc, { id: base.id, name: base.name, kind: 'base', p: toWorld(sc, spin(base.bodyId), v3.mul(base.nb, sc.byId[base.bodyId].R + base.h)) });
/** How high a point in a world's turning frame is over its ground there (km). */
const overGround = (body, p) => v3.len(p) - body.R - relief(body, v3.norm(p));

/**
 * A ship in gravitational cruise over a world, coming down toward a point T on it (in its turning frame): `along` km over the
 * ground from it, `alt` km over the world's sphere, its way over the ground turned `aim` degrees off the bearing to T,
 * the nose a little below the horizon; glideTo: the target as the pilot hands it over.
 */
function approach(sc, body, T, glideTo, { along = 30, alt = 8, aim = 0 } = {}) {
  const nT = v3.norm(T), side = v3.norm(v3.cross(nT, Math.abs(nT[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const n = v3.norm(rotate(nT, side, along / body.R)), P = v3.mul(n, body.R + alt);
  let hd = v3.sub(T, P); hd = rotate(v3.norm(v3.sub(hd, v3.mul(n, v3.dot(hd, n)))), n, aim * D);
  const c = makeCraft('ship', P, v3.norm(v3.add(hd, v3.mul(n, -0.25))), n, spin(body.id));
  Object.assign(c, { mode: 'gravity', sc: 1.5, throttle: 0.3, gear: false, hull: 1, fuel: 1, glideTo });
  return c;
}
/** Fly a craft until `done` says so (or for `max` seconds), the stick as `input` has it; each step's craft goes to `each`. */
function fly(sc, c, { input = () => I, done = () => false, max = 300, dt = 0.05, each = () => {} } = {}) {
  let t = 0;
  for (; t < max; t += dt) {
    sc.t += dt;
    flyStep(sc, c, input(c, t), dt);
    each(c, t);
    if (done(c, t)) break;
  }
  return t;
}
const untilGliding = (sc, c) => fly(sc, c, { done: (k) => k.mode !== 'gravity', max: 60 });
const pitchOf = (c) => Math.asin(v3.dot(c.f, v3.norm(c.p))) / D;

test('a drop toward a settlement on a world starts a glide', () => {
  const sc = sol(), L = sc.byId.luna, base = sc.bases.find((b) => b.bodyId === 'luna'), to = baseTarget(sc, base);
  // the target, as the glide has it: on the Moon, where it is in the Moon's turning frame, on the ground
  assert.equal(to.body, 'luna'); assert.equal(to.air, false); assert.equal(to.name, 'Tranquility Base');
  assert.ok(v3.len(v3.sub(to.p, v3.mul(base.nb, L.R + base.h))) < 1e-6);
  const c = approach(sc, L, to.p, to);
  untilGliding(sc, c);
  assert.equal(c.mode, 'glide', c.msg);
  assert.match(c.msg, /Gliding down to Tranquility Base, [\d.]+ km off/);
  assert.deepEqual(c.fr, spin('luna'), 'in the Moon\'s turning frame');
  assert.equal(c.glide.to, base.id);
  // fast high up, slowing lower down: a few hundred m/s to about a km/s from the Moon's 6 km
  const sp = v3.len(c.v);
  assert.ok(sp > 0.4 && sp < 1.5, `${(sp * 1000).toFixed(0)} m/s`);
  assert.ok(glideSpeed(L, 6) > 3 * glideSpeed(L, 1.5) * 0.9 && glideSpeed(L, 1.5) > 0.15, 'slowing as it comes down, to a few hundred m/s');
  // the same at Mars, to Jezero
  const M = sc.byId.mars, jz = sc.bases.find((b) => b.bodyId === 'mars'), toJ = baseTarget(sc, jz);
  const cm = approach(sc, M, toJ.p, toJ, { along: 20 });
  untilGliding(sc, cm);
  assert.equal(cm.mode, 'glide', cm.msg);
  assert.match(cm.msg, /Jezero Settlement/);
});

test('no glide toward a station, the world itself, another world, or heading away', () => {
  const sc = sol(), L = sc.byId.luna, base = sc.bases.find((b) => b.bodyId === 'luna'), to = baseTarget(sc, base);
  // what isn't on or in a world is no glide's target
  const moonStation = sc.stations.find((s) => s.host === 'luna');
  assert.equal(glideToFor(sc, { id: moonStation.id, name: moonStation.name, kind: 'station', p: moonStation.c }), null, 'a station');
  assert.equal(glideToFor(sc, { id: 'x', name: 'Up in orbit', kind: 'signal', p: moonStation.c }), null, 'anything up in space');
  assert.equal(glideToFor(sc, { id: 'luna', name: 'Moon', kind: 'moon', p: L.c }), null, 'the world itself');
  assert.equal(glideToFor(sc, { id: 'mission:1', name: 'Survey the Moon', kind: 'mission', p: L.c }), null, 'the middle of a world');
  assert.equal(glideToFor(sc, { id: 'npc:1', name: 'A ship', kind: 'ship', p: toWorld(sc, spin('luna'), to.p) }), null, 'a ship, even down by the settlement');
  // a mission's mark on the ground is one
  const mark = glideToFor(sc, { id: 'mission:2', name: 'Core sample marker', kind: 'mission', p: toWorld(sc, spin('luna'), v3.mul(v3.norm(to.p), L.R + 0.3)) });
  assert.ok(mark && mark.body === 'luna');
  // no target, a target on another world, or heading away from it: the drop as it was
  for (const [why, glideTo, aim] of [['no target', null, 0], ['a target on Mars', baseTarget(sc, sc.bases.find((b) => b.bodyId === 'mars')), 0], ['heading away', to, 150], ['well off to one side', to, 80]]) {
    const c = approach(sc, L, to.p, glideTo, { aim });
    untilGliding(sc, c);
    assert.equal(c.mode, 'normal', why);
    assert.match(c.msg, /Dropped out over Moon/, why);
    assert.equal(c.glide, undefined, why);
  }
  // too far round the world to glide to
  const far = approach(sc, L, to.p, to, { along: 200 });
  untilGliding(sc, far);
  assert.equal(far.mode, 'normal');
});

test('pitching up past the band breaks the glide into normal flight; steeper than it is held at the limit', () => {
  const sc = sol(), L = sc.byId.luna, to = baseTarget(sc, sc.bases.find((b) => b.bodyId === 'luna'));
  const c = approach(sc, L, to.p, to);
  untilGliding(sc, c);
  const hull0 = c.hull;
  let crossed = null, warned = false;
  fly(sc, c, {
    input: (k) => (k.mode === 'glide' && k.glide.t > GLIDE_GRACE ? { ...I, pitch: 1 } : I),
    each: (k, t) => {
      if (k.mode !== 'glide') return;
      if (crossed == null && pitchOf(k) > -GLIDE_BAND[0]) crossed = t;
      const gi = glideInfo(sc, k);
      if (gi.breakIn != null) { warned = true; assert.ok(gi.room < 0, 'past the limit, no room left'); }
    },
    done: (k) => k.mode !== 'glide', max: 30,
  });
  assert.ok(crossed != null, 'the nose came up past the limit');
  assert.ok(warned, 'the instruments warned it was about to break');
  assert.equal(c.mode, 'normal');
  assert.match(c.msg, /Emergency drop/);
  assert.ok(Math.abs(c.hull - (hull0 - GLIDE_BREAK_HULL)) < 1e-9, 'a little of the hull');
  assert.ok(v3.len(c.v) <= 0.1 && v3.len(c.v) > 0, 'at a low speed');
  assert.ok(c.shake >= 0.9, 'a shake');
  assert.ok(c.warpCool > sc.t, 'the drive a moment to recover');
  // a moment past the limit is let go: back down in time, it carries on
  const c2 = approach(sc, L, to.p, to);
  untilGliding(sc, c2);
  fly(sc, c2, { input: (k) => (k.glide && k.glide.t > GLIDE_GRACE && k.glide.t < GLIDE_GRACE + 0.9 ? { ...I, pitch: 1 } : k.glide && k.glide.t < GLIDE_GRACE + 2 ? { ...I, pitch: -1 } : I), done: (k) => !k.glide || k.glide.t > GLIDE_GRACE + 2 + GLIDE_BREAK_S, max: 30 });
  assert.equal(c2.mode, 'glide', `still gliding: ${c2.msg}`);
  // pushed down hard: never steeper than the band
  const c3 = approach(sc, L, to.p, to);
  untilGliding(sc, c3);
  let steepest = 0;
  fly(sc, c3, { input: () => ({ ...I, pitch: -1 }), each: (k) => { if (k.mode === 'glide' && k.glide.t > GLIDE_GRACE) steepest = Math.min(steepest, pitchOf(k)); }, done: (k) => k.mode !== 'glide', max: 60 });
  assert.ok(steepest >= -GLIDE_BAND[1] - 0.5 && steepest < -GLIDE_BAND[1] + 2, `held at ${GLIDE_BAND[1]} degrees down (${steepest.toFixed(1)})`);
  assert.equal(c3.mode, 'normal');
  assert.equal(c3.hull, 1, 'ended, not broken');
});

test('left alone, a glide ends by itself in normal flight near the target, above the ground, at a sensible speed', () => {
  const sc = sol(), L = sc.byId.luna, to = baseTarget(sc, sc.bases.find((b) => b.bodyId === 'luna')), e = glideEnds(L);
  for (const [along, aim] of [[30, 0], [25, 25], [14, -15]]) {
    const c = approach(sc, L, to.p, to, { along, aim });
    untilGliding(sc, c);
    assert.equal(c.mode, 'glide', `${along} km, ${aim} degrees off: ${c.msg}`);
    const took = fly(sc, c, { done: (k) => k.mode !== 'glide', max: 200 });
    assert.equal(c.mode, 'normal', `${along} km: ended`);
    assert.ok(took > 5 && took < 120, `a glide's time: ${took.toFixed(1)} s`);
    assert.match(c.msg, /Glide complete: Tranquility Base [\d.]+ km ahead/);
    const d = v3.len(v3.sub(to.p, c.p)), h = overGround(L, c.p), sp = v3.len(c.v);
    assert.ok(d <= e.km + 0.2, `near it: ${d.toFixed(2)} km`);
    assert.ok(h >= e.alt * 0.8, `above the ground: ${h.toFixed(2)} km`);
    assert.ok(sp > 0.1 && sp < 0.26, `a modest speed: ${(sp * 1000).toFixed(0)} m/s`);
    assert.ok(Math.abs(c.throttle * c.spec.vmax * (0.85 + 0.0375 * 4) - sp) < 0.01, 'the throttle set to carry on at it');
    // toward the target, the nose no steeper than 20 degrees down
    const toT = v3.norm(v3.sub(to.p, c.p));
    assert.ok(v3.dot(c.f, toT) > Math.cos(45 * D), 'toward it');
    assert.ok(pitchOf(c) >= -Math.max(20, Math.asin(-v3.dot(toT, v3.norm(c.p))) / D) - 0.5, `nose ${pitchOf(c).toFixed(1)}: no steeper than 20 degrees or the line to the target`);
    // and it flies on in normal flight, the throttle holding the speed
    fly(sc, c, { max: 2 });
    assert.ok(Math.abs(v3.len(c.v) - sp) < 0.02, 'carries on');
  }
});

test('a glide ends gently when the target changes or goes', () => {
  const sc = sol(), L = sc.byId.luna, base = sc.bases.find((b) => b.bodyId === 'luna'), to = baseTarget(sc, base);
  for (const [why, next, msg] of [['changed', { ...to, id: 'mission:9', name: 'Core sample marker' }, /target changed/], ['gone', null, /no target on Moon/]]) {
    const c = approach(sc, L, to.p, to);
    untilGliding(sc, c);
    fly(sc, c, { max: 4 });
    assert.equal(c.mode, 'glide', why);
    c.glideTo = next;
    fly(sc, c, { max: 0.05 });
    assert.equal(c.mode, 'normal', why);
    assert.match(c.msg, msg);
    assert.equal(c.hull, 1, 'no harm done');
    assert.ok(v3.len(c.v) > 0.05 && v3.len(c.v) < 0.26, 'a modest speed');
  }
});

test('the glide never goes through the ground, over the Moon\'s and Mars\'s relief, however it\'s steered', () => {
  const sc = sol();
  let n = 0;
  for (const id of ['luna', 'mars']) {
    const body = sc.byId[id], e = glideEnds(body);
    // marks on the ground all round, steered every way: let alone, held steep, swerving
    for (let k = 0; k < 6; k++) {
      const dir = v3.norm([Math.cos(k * 1.9 + 0.3), Math.sin(k * 1.9 + 0.3), Math.sin(k * 0.7) * 0.8]);
      const P = v3.mul(dir, body.R + relief(body, dir)), to = glideToFor(sc, { id: `mission:${k}`, name: 'Core sample marker', kind: 'mission', p: toWorld(sc, spin(id), P) });
      for (const steer of [() => I, (c) => (c.mode === 'glide' && c.glide.t > GLIDE_GRACE ? { ...I, pitch: -1 } : I), (c, t) => ({ ...I, yaw: Math.sin(t * 0.7), pitch: Math.sin(t * 1.3) * 0.6 - 0.3 })]) {
        const c = approach(sc, body, to.p, to, { along: 10 + k * 3, aim: (k - 2) * 8 });
        untilGliding(sc, c);
        if (c.mode !== 'glide') continue;
        n++;
        let low = Infinity;
        fly(sc, c, { input: steer, each: (q) => { if (q.mode === 'glide') low = Math.min(low, overGround(body, q.p)); }, done: (q) => q.mode !== 'glide', max: 200 });
        assert.ok(low > e.alt * 0.7, `${id} ${k}: ${low.toFixed(2)} km over the ground at the lowest`);
        assert.ok(overGround(body, c.p) > e.alt * 0.7, `${id} ${k}: ended above the ground`);
      }
    }
  }
  assert.ok(n >= 20, `enough glides flown (${n})`);
});

test('a glide toward an aerostat in a giant\'s air: Mavis 1102\'s Sagan Spire', () => {
  const at = mavisAt(MW1_SEED, data.space), sc = systemScene(MW1_SEED, at.systemId, data.space, 0);
  const sp = aerostatsOf(sc).find((a) => a.id === 'sagan'), body = sp.body, e = glideEnds(body);
  const to = glideToFor(sc, { id: 'spire:sagan', name: sp.name, kind: 'base', p: spireWorld(sc, sp).p });
  assert.ok(to && to.air && to.body === body.id, 'in the giant\'s air');
  assert.ok(v3.len(v3.sub(to.p, sp.P)) < 1e-6, 'where it hangs, in its world\'s turning frame');
  const c = approach(sc, body, to.p, to, { along: 300, alt: 95 });
  untilGliding(sc, c);
  assert.equal(c.mode, 'glide', c.msg);
  assert.match(c.msg, /Gliding down to Sagan Spire/);
  const v0 = v3.len(c.v);
  assert.ok(v0 > 3, `a giant isn't a crawl: ${v0.toFixed(1)} km/s`);
  let low = Infinity, air = false;
  const took = fly(sc, c, { each: (k) => { if (k.mode === 'glide') { low = Math.min(low, v3.len(k.p) - v3.len(sp.P)); air = air || !!k.air; } }, done: (k) => k.mode !== 'glide', max: 200 });
  assert.equal(c.mode, 'normal');
  assert.ok(took < 120, `${took.toFixed(1)} s`);
  assert.ok(air, 'the giant\'s air read on the way down');
  assert.match(c.msg, /Glide complete: Sagan Spire [\d.]+ km ahead/);
  const d = v3.len(v3.sub(sp.P, c.p));
  assert.ok(d <= e.km + 0.2, `near it: ${d.toFixed(2)} km`);
  assert.ok(low >= e.alt * 0.8, `kept above its level: ${low.toFixed(2)} km at the lowest`);
  assert.ok(v3.len(c.v) < 0.26, 'at a modest speed');
});

test('a flight saved mid-glide comes back gliding, and one that can\'t glide on comes back in normal flight', () => {
  const sc = sol(), L = sc.byId.luna, to = baseTarget(sc, sc.bases.find((b) => b.bodyId === 'luna'));
  const ship = approach(sc, L, to.p, to);
  untilGliding(sc, ship);
  fly(sc, ship, { max: 3 });
  assert.equal(ship.mode, 'glide');
  // (the scene's clock as the flight's: its worlds where they stand at mt0 + t)
  const t = sc.t, s = { seed: MW1_SEED, scene: sc, systemId: 'real:sol', mt0: sc.mt - t, t, ship, skiff: null, rover: null, suit: null, target: to.id, views: {}, comms: [], traffic: [], fighters: [], diverted: new Set(), loot: [] };
  const o = JSON.parse(JSON.stringify(packSession(s, { flying: 'ship' })));
  assert.ok(validSave(o));
  const r = unpackSession(o, data.space), sh = r.ship;
  assert.equal(sh.mode, 'glide');
  assert.deepEqual(sh.glide, ship.glide);
  assert.deepEqual(worldOf(r.scene, sh).p, worldOf(sc, ship).p, 'where it was');
  // the target resolved again, as the pilot does every step: it glides on, and ends as it would have
  sh.glideTo = baseTarget(r.scene, r.scene.bases.find((b) => b.id === o.target));
  fly(r.scene, sh, { done: (k) => k.mode !== 'glide', max: 200 });
  assert.match(sh.msg, /Glide complete: Tranquility Base/);
  // a glide whose state is gone: put into normal flight, no faster than the ship's top speed
  const bad = JSON.parse(JSON.stringify(o));
  delete bad.ship.glide;
  const rb = unpackSession(bad, data.space).ship;
  assert.equal(rb.mode, 'normal');
  assert.ok(v3.len(rb.v) <= rb.spec.vmax + 1e-9);
  fly(r.scene, rb, { max: 1 });
  assert.equal(rb.mode, 'normal');
});

test('the HUD draws the glide: its mode, its band on the pitch ladder, its end on the altitude gauge, the warning', () => {
  const sc = sol(), L = sc.byId.luna, to = baseTarget(sc, sc.bases.find((b) => b.bodyId === 'luna'));
  const c = approach(sc, L, to.p, to);
  Object.assign(c, { shield: 1, pips: [4, 4, 4], heat: 0 });
  untilGliding(sc, c);
  fly(sc, c, { input: (k) => (k.glide.t > GLIDE_GRACE + 1 ? { ...I, pitch: 1 } : I), done: (k) => glideInfo(sc, k).breakIn != null, max: 10 });
  const gi = glideInfo(sc, c);
  assert.ok(gi && gi.breakIn > 0 && gi.breakIn <= GLIDE_BREAK_S && gi.room < 0);
  assert.equal(gi.name, 'Tranquility Base'); assert.deepEqual(gi.band, GLIDE_BAND); assert.equal(gi.endAlt, glideEnds(L).alt);
  const rects = [];
  let fill = '';
  const ctx = { set fillStyle(v) { fill = v; }, get fillStyle() { return fill; }, strokeStyle: '', lineWidth: 1, globalAlpha: 1, globalCompositeOperation: 'source-over', fillRect(x, y, w, h) { rects.push({ x, y, w, h, c: fill }); }, createLinearGradient: () => ({ addColorStop() {} }), save() {}, restore() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, ellipse() {}, arc() {}, fill() {}, stroke() {}, drawImage() {} };
  const w = worldOf(sc, c);
  const o = { scene: sc, craft: c, cam: w, nose: w, t: sc.t, craftWorld: w.p, target: null, prompts: [], blips: [], marks: [], comms: [], bodies: [], scBlips: [], glide: gi,
    horizon: { up: v3.norm(v3.sub(w.p, L.c)), body: L, glide: gi }, gauge: { body: L, alt: 5, min: 6.9, below: true, shown: gi.h, glideEnd: gi.endAlt } };
  drawHud(ctx, o);
  const red = rects.filter((r) => r.c.includes('255,110,90')).length;
  assert.ok(rects.length > 500 && red > 20, 'drawn, the limit and the warning in red');
});
