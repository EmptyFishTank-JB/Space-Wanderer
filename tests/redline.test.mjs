// The Redline Burn (src/flight/redline.js; docs/redline/): the deep air in a gas giant, the danger zone, the burn and what it costs,
// the honest escape margin, the autopilot and the tumble, the vent, the cooldown, the parts' damage afterward, and saves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, v3, atLatLon } from '../src/flight/world3d.js';
import { makeCraft, ortho, flyStep, onCraftSay } from '../src/flight/craft.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { packCraft } from '../src/flight/savegame.js';
import {
  RL, SHIPS, burnSpec, deepAir, thrustShare, driveBar, escapeMargin, redlineView, hullPressureRate, hullFatigueRate, sealWearRate,
  cooldownFor, burnDraw, redlineRepairCost, redlineReset, partsOf,
} from '../src/flight/redline.js';

const at = mavisAt(MW1_SEED, data.space);
const scene = () => { const sc = systemScene(MW1_SEED, at.systemId, data.space, 1e6); sc.t = 0; sc.mt = 1000; return sc; };
const IDLE = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
/** A ship of a type, held still `depth` km under Mavis 1102's 1-bar level, nose level (at lat, lon). */
function shipAt(sc, type, depth, lat = 0.27, lon = 1.0) {
  const b = sc.byId[at.bodyId], c = makeCraft('ship', [0, 0, 0]);
  Object.assign(c, { type, spec: SHIP_TYPES[type].spec, ratedBar: SHIP_TYPES[type].ratedBar, hull: 1, fuel: 1, heat: 0.2, gear: false });
  const n = atLatLon(b, lat, lon), o = ortho(v3.cross(n, [0, 0, 1]), n);
  Object.assign(c, { fr: { kind: 'spin', id: b.id }, p: v3.mul(n, b.R - depth), f: o.f, r: o.r, u: o.u, v: [0, 0, 0], mode: 'normal', throttle: 0 });
  return { c, b };
}
/** Fly for secs at 30 steps a second; each step's stick from inputOf(c, t); events at times: { [t]: fn(c) }. Returns the lines said. */
function fly(sc, c, secs, inputOf = () => IDLE, at = {}) {
  const said = [], dt = 1 / 30, marks = Object.entries(at).map(([k, f]) => [+k, f]);
  onCraftSay((x, m) => { if (x === c && said[said.length - 1] !== m) said.push(m); });
  try {
    for (let i = 0; i < secs * 30; i++) {
      sc.t += dt;
      for (const m of marks) if (m[1] && sc.t >= m[0]) { m[1](c); m[1] = null; }
      flyStep(sc, c, inputOf(c, sc.t), dt);
      if ((c.hull ?? 1) <= 0) break;
    }
  } finally { onCraftSay(null); }
  return said;
}
const altOf = (c, b) => v3.len(c.p) - b.R;
const vsOf = (c) => v3.dot(c.v, v3.norm(c.p)) * 1000;

test('who has it: every ship type, the heavy survey ship weaker and shorter than a light hull; fuel 8 to 15 times the main drive; the heat to the damage line in the ship\'s duration', () => {
  for (const id of Object.keys(SHIP_TYPES)) assert.ok(SHIPS[id], id);
  for (const s of Object.values(SHIPS)) { assert.ok(s.fuelX >= 8 && s.fuelX <= 15); assert.ok(s.k > 1.5 && s.holdS > 10); }
  assert.ok(SHIPS.survey.k < SHIPS.linnet.k && SHIPS.survey.holdS < SHIPS.linnet.holdS);
  assert.equal(burnSpec(makeCraft('skiff', [0, 0, 0])), null);
  assert.equal(burnSpec(makeCraft('rover', [0, 0, 0])), null);
  const c = makeCraft('ship', [0, 0, 0]); c.type = 'survey';
  const s = burnSpec(c);
  assert.ok(Math.abs(0.2 + (s.heatIn - RL.COOL) * s.holdS - RL.HEAT_DAMAGE) < 1e-9);
  assert.ok(Math.abs(burnDraw(c) / RL.MAIN_DRAW - 15) < 1e-9);
});

test('the deep air: the drive holds as it always did up high (grip 1 in thin air, over 99% at the cloud tops), loses its grip deep, and the danger zone sits between that and the hull\'s rating', () => {
  for (const id of Object.keys(SHIP_TYPES)) {
    const c = makeCraft('ship', [0, 0, 0]); Object.assign(c, { type: id, spec: SHIP_TYPES[id].spec, ratedBar: SHIP_TYPES[id].ratedBar });
    assert.ok(deepAir(c, 0.01, 20.98).grip > 0.99999, id);
    assert.ok(deepAir(c, 1, 20.98).grip > 0.99, id);
    const rated = c.ratedBar, zoneAt = [...Array(400)].map((_, i) => i / 10).find((bar) => deepAir(c, bar, 20.98).zone);
    assert.ok(zoneAt > 2 && zoneAt < rated, `${id}: the zone from ${zoneAt} bar, under the hull's ${rated}`);
    assert.ok(!deepAir(c, zoneAt * 0.7, 20.98).zone);
  }
  assert.ok(Math.abs(thrustShare(5, 5) - 0.5) < 1e-12);
  // (the pressure's rate past the rating is the one craft.js always had)
  for (const o of [0, 0.2, 0.5, 1]) assert.equal(hullPressureRate(o), o > 0 ? 0.05 * o + 0.3 * o * o : 0);
});

test('in the danger zone the ship sinks with the drive flat out; above it, it holds', () => {
  const sc = scene();
  const deep = shipAt(sc, 'survey', 70), high = shipAt(sc, 'survey', 40);
  deep.c.throttle = 0; high.c.throttle = 0;
  fly(sc, deep.c, 20, () => ({ ...IDLE, up: 1 }));
  assert.ok(vsOf(deep.c) < -10, `sinking at ${vsOf(deep.c).toFixed(0)} m/s with the up thrusters held`);
  const sc2 = scene();
  const h = shipAt(sc2, 'survey', 40);
  fly(sc2, h.c, 20, () => IDLE);
  assert.ok(Math.abs(altOf(h.c, h.b) + 40) < 0.05, 'held at 40 km down');
  assert.ok(redlineView(h.c, sc2.t) === null, 'nothing on the HUD out of danger');
});

test('a clean burn from a green margin gets the survey ship out, the autopilot cuts it, a cooldown follows, and its fuel goes 15 times as fast', () => {
  const sc = scene(), { c, b } = shipAt(sc, 'survey', 70);
  fly(sc, c, 1);
  const m = c.redline.margin;
  assert.equal(m.level, 'green');
  const said = fly(sc, c, 60, () => IDLE, { 1.5: (x) => { x.rlAsk = 'toggle'; } });
  assert.ok(said.some((s) => /REDLINE BURN/.test(s)));
  assert.ok(said.some((s) => /Clear of the depths: burn cut/.test(s)), said.join(' | '));
  assert.equal(c.redline.on, false);
  assert.ok(altOf(c, b) > -62, `climbed to ${altOf(c, b).toFixed(1)} km`);
  assert.ok(Object.values(c.redline.parts).every((h) => h === 1), 'no part marked');
  const r = c.redline;
  assert.ok(r.t > m.t * 0.7 && r.t < m.t * 1.6, `burned ${r.t.toFixed(1)} s, the margin said ${m.t} s`);
  // the fuel: the burn's draw (15 times the main drive's for the survey ship), the scoop shut while it runs
  const sc4 = scene(), q = shipAt(sc4, 'survey', 70).c;
  fly(sc4, q, 1); q.rlAsk = 'toggle'; fly(sc4, q, 1 / 30);
  const f1 = q.fuel; fly(sc4, q, 5);
  assert.ok(q.redline.on && Math.abs(f1 - q.fuel - burnDraw(q) * 5) < burnDraw(q) * 0.05, `${(f1 - q.fuel).toFixed(5)} of the tank in 5 s`);
  // the cooldown: a light refused
  const c2 = shipAt(scene(), 'survey', 70).c;
  c2.redline = { cool: 12 }; c2.rlAsk = 'toggle';
  const sc3 = scene(); const said3 = fly(sc3, c2, 0.2);
  assert.ok(said3.some((s) => /Redline cooling/.test(s)) && !c2.redline.on);
  assert.ok(cooldownFor(20) > cooldownFor(5) && cooldownFor(1000) === RL.COOL_MAX);
});

test('the margin is honest: red where a clean burn burns out the drive, and the flight agrees (the coils fail short of safety)', () => {
  const sc = scene(), { c, b } = shipAt(sc, 'survey', 82);
  fly(sc, c, 1);
  assert.equal(c.redline.margin.level, 'red');
  assert.equal(c.redline.margin.why, 'coils');
  fly(sc, c, 70, () => IDLE, { 1.5: (x) => { x.rlAsk = 'toggle'; } });
  assert.ok(partsOf(c).coils < 0.1, `coils ${partsOf(c).coils.toFixed(2)}`);
  assert.ok(!c.redline.ctx || !c.redline.ctx.safe || altOf(c, b) < -55);
  // a light hull from the same depth: the margin green, and out clean
  const sc2 = scene(), k = shipAt(sc2, 'kestrel', 82).c;
  fly(sc2, k, 1);
  assert.equal(k.redline.margin.level, 'green');
});

test('only in real danger: refused high in the air, refused with the gear down', () => { // (since 2026-12-29 it lights at will anywhere in a giant's air: refused only out of it; tests/redline-atwill.test.mjs)
  const sc = scene(), { c } = shipAt(sc, 'survey', -500); // (out of the giant's air, 500 km over the 1-bar level: 30 km down it lights now)
  fly(sc, c, 0.2); c.rlAsk = 'toggle'; // (asked after a step, as in play)
  const said = fly(sc, c, 0.5);
  assert.ok(said.some((s) => /No redline burn here/.test(s)) && !(c.redline && c.redline.on));
  const sc2 = scene(), d = shipAt(sc2, 'survey', 70).c;
  d.gear = true;
  const s2 = fly(sc2, d, 1, () => IDLE, { 0.5: (x) => { x.rlAsk = 'toggle'; } });
  assert.ok(s2.some((s) => /gear/.test(s)) && !d.redline.on);
});

test('the emergency vent: the burn cut, heat dumped, the thrusters out for a few seconds (the ship drops at its full weight), the coils and hull marked', () => {
  const sc = scene(), { c } = shipAt(sc, 'survey', 70);
  fly(sc, c, 8, () => IDLE, { 0.5: (x) => { x.rlAsk = 'toggle'; } });
  assert.ok(c.redline.on);
  const heat = c.heat, hull = c.hull;
  c.rlAsk = 'abort';
  fly(sc, c, 1 / 30);
  assert.ok(!c.redline.on);
  assert.ok(Math.abs(c.heat - (heat - RL.VENT_HEAT)) < 0.01, `heat ${heat.toFixed(2)} -> ${c.heat.toFixed(2)}`);
  assert.ok(Math.abs(partsOf(c).coils - (1 - RL.VENT_COILS)) < 1e-9);
  assert.ok(c.hull < hull - RL.VENT_HULL + 0.005);
  const v0 = vsOf(c);
  fly(sc, c, 2);
  assert.ok(vsOf(c) < v0 - 20, `dropped from ${v0.toFixed(0)} to ${vsOf(c).toFixed(0)} m/s`);
  assert.ok(c.redline.cool > 0);
});

test('guidance failure: the pilot steering by hand on the vector cue gets out; a stick held off the vector tumbles the ship; cut and counter-steered, it recovers', () => {
  // by hand: steer to the cue
  const sc = scene(), { c, b } = shipAt(sc, 'survey', 68);
  const toCue = (x) => { const r = x.redline, e = r && r.ctx && r.ctx.e; if (!e || !r.on) return IDLE; return { ...IDLE, pitch: Math.max(-1, Math.min(1, 2 * Math.atan2(v3.dot(e, x.u), v3.dot(e, x.f)))), yaw: Math.max(-1, Math.min(1, 2 * Math.atan2(v3.dot(e, x.r), v3.dot(e, x.f)))) }; };
  const said = fly(sc, c, 50, (x) => { if (x.redline) x.redline.gfail = 5; return toCue(x); }, { 0.5: (x) => { x.rlAsk = 'toggle'; } });
  assert.ok(said.some((s) => /Clear of the depths/.test(s)), said.join(' | '));
  assert.ok(altOf(c, b) > -62);
  // held off it: a tumble
  const sc2 = scene(), t = shipAt(sc2, 'survey', 68).c;
  let cut = false;
  const s2 = fly(sc2, t, 12, (x) => { if (x.redline) x.redline.gfail = 5; if (x.redline && x.redline.tumble && !cut) { cut = true; x.rlAsk = 'toggle'; } if (cut && x.redline.tumble) { const w = x.redline.tumble.w; return { ...IDLE, pitch: -Math.sign(w[0]), yaw: -Math.sign(w[1]), roll: -Math.sign(w[2]) }; } return { ...IDLE, pitch: -1 }; }, { 0.5: (x) => { x.rlAsk = 'toggle'; } });
  assert.ok(s2.some((s) => /TUMBLING/.test(s)), s2.join(' | '));
  assert.ok(s2.some((s) => /Control back/.test(s)), s2.join(' | '));
  assert.equal(t.redline.tumble, null);
  assert.ok(t.hull > 0.9);
});

test('sustained neglect plus high heat tears the ship apart; neglect alone only overstresses the frame', () => {
  const sc = scene(), { c } = shipAt(sc, 'survey', 68);
  const said = fly(sc, c, 60, (x) => { if (x.redline) x.redline.gfail = 5; return { ...IDLE, pitch: -1 }; }, { 0.5: (x) => { x.rlAsk = 'toggle'; } });
  assert.ok(said.some((s) => /TUMBLING/.test(s)));
  assert.ok(said.some((s) => /STRUCTURAL FAILURE/.test(s)), said.join(' | '));
  assert.equal(c.hull, 0);
  // the same tumble with the heat kept low (heat sinks thrown): the frame overstressed, the ship whole
  const sc2 = scene(), d = shipAt(sc2, 'survey', 68).c;
  const s2 = fly(sc2, d, 30, (x) => { if (x.redline) x.redline.gfail = 5; x.heat = Math.min(x.heat, 0.5); return { ...IDLE, pitch: -1 }; }, { 0.5: (x) => { x.rlAsk = 'toggle'; } });
  assert.ok(s2.some((s) => /Frame overstressed/.test(s)), s2.join(' | '));
  assert.ok(d.hull > 0 && !s2.some((s) => /STRUCTURAL/.test(s)));
});

test('damage is said by name, and a damaged thruster pulls the ship to its side afterward', () => {
  const sc = scene(), { c } = shipAt(sc, 'survey', 82);
  const said = fly(sc, c, 40, () => IDLE, { 0.5: (x) => { x.rlAsk = 'toggle'; } });
  assert.ok(said.some((s) => /THRUSTER 2 OVERHEATING/.test(s)), 'the hotter thruster warns first by name');
  assert.ok(said.some((s) => /DAMAGED|FAILED/.test(s)));
  // a weak port thruster: flying ahead, the nose swings to port
  const sc2 = scene(), w = shipAt(sc2, 'survey', -200).c; // (high over the clouds: no deep air)
  w.redline = { parts: { t1: 0.3, t2: 1, plant: 1, coils: 1 } };
  const r0 = w.r.slice(), f0 = w.f.slice();
  fly(sc2, w, 3, () => IDLE, { 0: (x) => { x.throttle = 1; } });
  assert.ok(v3.dot(w.f, r0) < -0.05, `the nose went to port (${v3.dot(w.f, r0).toFixed(3)})`);
  assert.ok(v3.dot(w.f, f0) < 0.999);
  assert.ok(redlineRepairCost(w) > 0);
  redlineReset(w);
  assert.equal(redlineRepairCost(w), 0);
});

test('the depths\' pressure: the hull\'s fatigue and the seals\' wear past their onsets, none below; worse under the burn', () => {
  assert.equal(hullFatigueRate(0.7), 0);
  assert.equal(sealWearRate(0.5), 0);
  assert.ok(hullFatigueRate(0.9) > 0 && hullFatigueRate(0.9, true) === 2 * hullFatigueRate(0.9));
  assert.ok(sealWearRate(0.9, true) > sealWearRate(0.9));
  const sc = scene(), { c } = shipAt(sc, 'kestrel', 75); // (a hull rated 12 bar, at about 7: held up, the seals working)
  fly(sc, c, 60);
  assert.ok(c.redline.seals < 1 && c.redline.seals > 0.8, `seals ${c.redline.seals}`);
  const sc2 = scene(), h = shipAt(sc2, 'kestrel', 30).c;
  fly(sc2, h, 30);
  assert.ok(!h.redline || h.redline.seals === 1);
});

test('deterministic: the same burn twice is the same to the bit; saves stay valid (the state is plain data, an old ship without it flies)', () => {
  const run = () => { const sc = scene(), { c } = shipAt(sc, 'survey', 68, 0.272, 0.798); fly(sc, c, 25, () => IDLE, { 0.5: (x) => { x.rlAsk = 'toggle'; } }); return c; };
  const a = run(), b = run();
  assert.deepEqual(a.p, b.p); assert.deepEqual(a.redline.parts, b.redline.parts); assert.equal(a.heat, b.heat);
  const packed = packCraft(a);
  assert.deepEqual(JSON.parse(JSON.stringify(packed.redline)), packed.redline);
  // an old save's ship (no redline at all) in the danger zone: it flies, and the state is made when wanted
  const sc = scene(), { c } = shipAt(sc, 'survey', 70);
  delete c.redline;
  fly(sc, c, 2);
  assert.ok(c.redline && c.redline.parts.t1 === 1);
  // a garbled one is made whole
  const d = shipAt(scene(), 'survey', 70).c; d.redline = { parts: { t1: 0.5 }, tumble: { w: 'x' }, events: 3 };
  fly(scene(), d, 0.5);
  assert.equal(d.redline.tumble, null); assert.ok(Array.isArray(d.redline.events) || d.redline.events === undefined);
});

test('the HUD\'s data in danger: the margin, the escape vector straight up (leaned against a slip), the prompts\' states', () => {
  const sc = scene(), { c } = shipAt(sc, 'survey', 70);
  fly(sc, c, 1);
  const v = redlineView(c, sc.t);
  assert.ok(v && v.zone && v.margin && v.e);
  assert.ok(v3.dot(v.e, v3.norm(c.p)) > 0.9);
  assert.ok(v.warnings.some(([s]) => /SINKING/.test(s)));
  assert.equal(escapeMargin(makeCraft('skiff', [0, 0, 0]), sc.byId[at.bodyId]), null);
  assert.ok(driveBar(c) > 0);
});
