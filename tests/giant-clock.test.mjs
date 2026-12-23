// A giant's weather clock (src/flight/giantflow.js): how far its clouds have flowed. It runs up to 1200 times faster
// than life seen from afar and at life's own pace low over the clouds, by the height over the nearest giant; the lead
// it gains on the mission's time is kept with the flight (src/ui/pilot.js), saved and loaded with it (an old save
// starting from none), carried through a jump, and handed to the renderer with the scene; a picture made with no clock
// at all goes by its own time at FLOW_SPEED, as the tools' and the tests' always have.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft, placeOnPad } from '../src/flight/craft.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';
import { packSession, unpackSession, validSave } from '../src/flight/savegame.js';
import { rateAt, giantHeight, leadAfter, FLOW_RATE_MAX, FLOW_RATE_KM } from '../src/flight/giantflow.js';
import { SpaceRenderer, FLOW_SPEED, weatherTime } from '../src/flight/render.js';
import { solScene, above } from '../tools/render-hash.mjs';

test('the rate by height: life\'s pace 20 km over the clouds and under, ten times at 200 km, 1200 times from 24,000 km out', () => {
  assert.equal(FLOW_RATE_MAX, 1200);
  assert.equal(FLOW_RATE_KM, 20);
  for (const [h, r] of [[-100, 1], [0, 1], [20, 1], [200, 10], [600, 30], [3000, 150], [24000, 1200], [1e6, 1200], [Infinity, 1200]]) assert.equal(rateAt(h), r, `${h} km`);
  // (the height over the nearest giant: Mavis 1102's 1-bar level; with no giant near, the most)
  const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space), scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
  const p = v3.add(b.c, v3.mul(v3.norm([0.3, -0.5, 0.8]), b.R + 500));
  assert.ok(Math.abs(giantHeight(scene, p) - 500) < 1e-6);
  assert.equal(giantHeight({ bodies: scene.bodies.filter((q) => q !== b && !(q.b && /giant/.test(q.b.type))) }, p), Infinity);
  // (the lead gained: a second at 500 km is 25 seconds of weather, 24 of them ahead of the mission's time)
  assert.equal(leadAfter(0, 1, 500), 24);
  assert.equal(leadAfter(100, 0.5, Infinity), 100 + 0.5 * 1199);
  assert.equal(leadAfter(undefined, 2, 10), 0);
});

/** A flight in a system with a station, docked (as tests/savegame.test.mjs makes one), its weather clock ahead by `wlead`. */
function session(wlead) {
  const s = fresh('giant-clock'), seed = s.space.galaxySeed;
  let id = s.space.systemId;
  if (!stationIn(seed, id, data.space)) for (const c of neighbors(seed, s.space.pos, 150, data.space)) if (stationIn(seed, c.id, data.space)) { id = c.id; break; }
  const mt0 = 2e6, t = 412.5, scene = systemScene(seed, id, data.space, mt0 + t);
  scene.t = t;
  const ship = makeCraft('ship', [0, 0, 0]);
  placeOnPad(scene, ship, 1);
  Object.assign(ship, { fuel: 1, hull: 1, shield: 1, cap: 1, lastHit: -99 });
  return { seed, scene, systemId: id, mt0, t, ship, skiff: null, rover: null, suit: null, target: 'station', views: { ship: 'bridge' }, comms: [], traffic: [], phases: {}, at: null, fighters: [], beams: [], booms: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, loot: [], wlead };
}

test('the clock\'s lead is saved and loaded with the flight; a save from before it loads with none', () => {
  const o = JSON.parse(JSON.stringify(packSession(session(8.25e6))));
  assert.equal(o.wlead, 8.25e6);
  const s = unpackSession(o, data.space);
  assert.equal(s.wlead, 8.25e6);
  assert.equal(s.scene.wlead, 8.25e6, 'and the scene carries it for the renderer');
  const old = { ...o };
  delete old.wlead;
  assert.ok(validSave(old), 'an old save still flies');
  const s2 = unpackSession(old, data.space);
  assert.equal(s2.wlead, 0);
  assert.equal(s2.scene.wlead, 0);
  assert.equal(unpackSession({ ...o, wlead: 'junk' }, data.space).wlead, 0);
});

test('the flight keeps the clock: each step gains its lead by the height over the nearest giant, and a jump carries it on', () => {
  const src = readFileSync(new URL('../src/ui/pilot.js', import.meta.url), 'utf8');
  // (a new flight starts with none; each step adds its share, from where the craft flown (or the ship) is, and hands
  // it to the scene; a jump's new scene is given it, and nothing sets it back)
  assert.match(src, /interdict: null, loot: \[\], wlead: 0 \};\n\s*scene\.wlead = 0;/);
  assert.match(src, /session\.wlead = c \? leadAfter\(session\.wlead, dt, giantHeight\(sc, W\(c\)\.p\)\) : session\.wlead \|\| 0; sc\.wlead = session\.wlead;/);
  const cont = readFileSync(new URL('../src/flight/continuum.js', import.meta.url), 'utf8'), arrive = cont.slice(cont.indexOf('export function commitArrival('), cont.indexOf('export function commitArrival(') + 2400); // (Continuum: the jump's switch moved from pilot.js arrive() to continuum.js commitArrival)
  assert.match(arrive, /scene\.wlead = session\.wlead \|\| 0;/);
  assert.ok(!/wlead\s*=\s*0/.test(arrive) && !/wlead:/.test(arrive), 'the jump does not set it back');
  assert.equal(src.match(/session\.wlead\s*=/g).length, 1, 'only the step changes it');
});

test('the renderer\'s clock: the frame\'s own, else the scene\'s mission time and lead, else the frame\'s time at FLOW_SPEED', () => {
  const { scene } = solScene(), cam = above(scene, 'jupiter', 35000);
  assert.equal(weatherTime({ t: 12.5 }), 12.5 * FLOW_SPEED);
  assert.equal(weatherTime({ t: 12.5, wt: 7 }), 7);
  assert.equal(weatherTime({ t: 12.5, scene: { mt: 1000, wlead: 50 } }), 1050);
  const draw = (o) => { const Rn = new SpaceRenderer(); Rn.render(null, { scene, cam, orbits: false, ...o }, 1); return Buffer.from(Rn.R.bytes); };
  const none = draw({ t: 12.5 }), given = draw({ t: 12.5, wt: 12.5 * FLOW_SPEED });
  assert.ok(none.equals(given), 'no clock: o.t at FLOW_SPEED');
  try {
    scene.wlead = 12.5 * FLOW_SPEED - scene.mt;
    assert.ok(draw({ t: 12.5 }).equals(given), 'the scene\'s clock');
    scene.wlead += 3e5;
    assert.ok(!draw({ t: 12.5 }).equals(given), 'the clouds move on with it');
  } finally { delete scene.wlead; }
});
