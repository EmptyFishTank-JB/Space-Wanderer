// The rover's controls from Elite's SRV binds: its vertical thrusters, its power distributor and drive assist
// (craft.js drive), and the bindings themselves (controls.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, wetAt } from '../src/flight/world3d.js';
import { makeCraft, flyStep, placeOnGround, JET_S, roverEngK, roverSysK } from '../src/flight/craft.js';
import { getSystem } from '../src/space/system.js';
import { neighbors } from '../src/space/galaxy.js';
import { ACTIONS, KEY_DEFAULTS } from '../src/ui/controls.js';
import { BTN as B } from '../src/ui/gamepad.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
/** A landable world with some gravity, and a dry spot on it. */
function ground() {
  const s = fresh('rover-drive-tests'), seed = s.space.galaxySeed;
  for (const c of [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 250, data.space)]) {
    const e = getSystem(seed, c.id, data.space).bodies.find((b) => b.landable && b.gravity > 0.4); // (0.15 before the Milky Way's start: a world this heavy brings the rover down before the jets are full again)
    if (!e) continue;
    const sc = systemScene(seed, c.id, data.space, 3e6), b = sc.byId[e.id];
    if (!b) continue;
    for (let k = 0; k < 200; k++) {
      const n = v3.norm([Math.sin(k * 1.7), Math.cos(k * 2.3), Math.sin(k * 0.7 + 1)]);
      if (!wetAt(b, n)) return { sc, b, n };
    }
  }
  throw new Error('no landable world near');
}
const rover = ({ sc, b, n }) => { const r = makeCraft('rover', [0, 0, 0]); placeOnGround(sc, r, b.id, n, [0, 0, 1]); return r; };

test('the vertical thrusters lift the rover while held and charged; it comes down again and they recharge', () => {
  const G = ground(), r = rover(G);
  for (let i = 0; i < 10; i++) flyStep(G.sc, r, { ...I, up: 1 }, 0.05);
  assert.ok(r.hop > 0.5, `off the ground (${r.hop} m)`);
  assert.ok(r.jet < 1 && r.jet > 0, 'some charge used');
  // held on, the charge runs out within JET_S seconds of firing, and then it falls back
  let t = 0;
  while (r.jet > 0 && t < JET_S * 2) { flyStep(G.sc, r, { ...I, up: 1 }, 0.05); t += 0.05; }
  assert.equal(r.jet, 0, 'empty');
  for (let i = 0; i < 2000 && r.hop > 0; i++) flyStep(G.sc, r, { ...I }, 0.05);
  assert.equal(r.hop, 0, 'down again');
  const after = r.jet;
  for (let i = 0; i < 20; i++) flyStep(G.sc, r, { ...I }, 0.05);
  assert.ok(r.jet > after, 'recharging');
  // nothing held, it stays on the ground
  const q = rover(G);
  for (let i = 0; i < 20; i++) flyStep(G.sc, q, { ...I }, 0.05);
  assert.ok(!(q.hop > 0));
});

test('the rover\'s pips: engines set its top speed, systems the thrusters\' recharge', () => {
  assert.equal(roverEngK([4, 4, 4]), 1);
  assert.ok(roverEngK([2, 8, 2]) > 1 && roverEngK([6, 0, 6]) < 1);
  assert.ok(roverSysK([8, 2, 2]) > roverSysK([4, 4, 4]) && roverSysK([0, 6, 6]) < roverSysK([4, 4, 4]));
  const G = ground(), fast = rover(G), slow = rover(G);
  G.b.noRocks = true; // (a course clear of rocks: they slow the rover now, rockdrive.js, and this is about the pips)
  fast.pips = [2, 8, 2]; slow.pips = [6, 0, 6];
  fast.throttle = slow.throttle = 1;
  for (let i = 0; i < 200; i++) { flyStep(G.sc, fast, { ...I }, 0.05); flyStep(G.sc, slow, { ...I }, 0.05); }
  assert.ok(Math.abs(fast.speedRover) > Math.abs(slow.speedRover) * 1.2, `${fast.speedRover} > ${slow.speedRover}`);
});

test('drive assist on: the rover holds its speed with the throttle off, where with it off it slows to a stop', () => {
  const G = ground(), on = rover(G), off = rover(G);
  off.assist = true; // (on: it coasts; the swapped way round, as asked)
  on.throttle = off.throttle = 1;
  for (let i = 0; i < 160; i++) { flyStep(G.sc, on, { ...I }, 0.05); flyStep(G.sc, off, { ...I }, 0.05); }
  on.throttle = off.throttle = 0;
  for (let i = 0; i < 20; i++) { flyStep(G.sc, on, { ...I }, 0.05); flyStep(G.sc, off, { ...I }, 0.05); }
  assert.ok(Math.abs(off.speedRover) > Math.abs(on.speedRover) + 0.005, `coasting ${off.speedRover}, assisted ${on.speedRover}`);
  // the brake still stops it
  for (let i = 0; i < 100; i++) flyStep(G.sc, off, { ...I, brake: true }, 0.05);
  assert.ok(Math.abs(off.speedRover) < 0.001);
});

test('the SRV binds: Elite\'s buggy buttons on the rover, none twice', () => {
  const by = Object.fromEntries(ACTIONS.filter((a) => a.place === 'rover').map((a) => [a.id, a]));
  // [function, Elite's buttons: the modifiers, then the button]
  const elite = [['rover.brake', B.B], ['rover.ahead', B.A], ['rover.lights', B.B, B.LEFT], ['rover.look', B.RS], ['rover.nav', B.X, B.LEFT],
    ['rover.comms', B.X, B.UP], ['rover.role', B.X, B.DOWN], ['rover.right', B.X, B.RIGHT], ['rover.galaxy', B.Y, B.LEFT], ['rover.sysmap', B.Y, B.RIGHT],
    ['rover.pipSys', B.LEFT], ['rover.pipEng', B.UP], ['rover.pipWep', B.RIGHT], ['rover.pipReset', B.DOWN], ['rover.assist', B.B, B.LB], ['rover.thrust', B.LS],
    ['rover.stow', B.B, B.DOWN], ['rover.fire', B.RB], ['rover.fire2', B.LB], ['rover.turret', B.X], ['rover.groupNext', B.X, B.RB], ['rover.groupPrev', B.X, B.LB], ['rover.hudMode', B.Y, B.UP]];
  for (const [id, ...bs] of elite) assert.deepEqual(by[id] && by[id].def, { mods: bs.slice(0, -1), b: bs[bs.length - 1] }, id);
  assert.ok(by['rover.thrust'].hold, 'the thrusters are held');
  const seen = {};
  for (const a of Object.values(by)) {
    if (!a.def) continue;
    const key = JSON.stringify(a.def);
    assert.ok(!seen[key], `${a.id} and ${seen[key]} share a binding`);
    seen[key] = a.id;
  }
  const keys = {};
  for (const [id, ks] of Object.entries(KEY_DEFAULTS)) if (id.startsWith('rover.')) for (const k of ks) { assert.ok(!keys[k], `${id} and ${keys[k]} share ${k}`); keys[k] = id; }
});

test('drive assist on holds the speed it had when the throttle\'s let go, until the brake; off, it slows to a stop', () => {
  const G = ground(), on = rover(G), off = rover(G);
  G.b.noRocks = true; // (a course clear of rocks: they slow the rover now, rockdrive.js, and this is about holding the speed)
  on.assist = true;
  on.throttle = off.throttle = 0.6;
  for (let i = 0; i < 120; i++) { flyStep(G.sc, on, { ...I }, 0.05); flyStep(G.sc, off, { ...I }, 0.05); }
  const v0 = on.speedRover;
  assert.ok(v0 > 0.01, 'up to speed');
  on.throttle = off.throttle = 0;
  for (let i = 0; i < 100; i++) { flyStep(G.sc, on, { ...I }, 0.05); flyStep(G.sc, off, { ...I }, 0.05); }
  assert.ok(Math.abs(on.speedRover - v0) < 1e-9, 'held');
  assert.ok(Math.abs(off.speedRover) < 1e-9, 'stopped');
  for (let i = 0; i < 100; i++) flyStep(G.sc, on, { ...I, brake: true }, 0.05);
  assert.ok(Math.abs(on.speedRover) < 1e-9, 'the brake stops it');
});
