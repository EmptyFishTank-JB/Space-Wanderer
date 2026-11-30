// Fighting on foot in an infiltration site: rays stop at walls and shut doors,
// guards find their way room by room, see you in front of them and not behind,
// turn to a noise, call in the alarm; the weapons do what they say to shields
// and to what's under them; the job's steps; and the kit you carry comes back
// with what you used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { siteLayout, armSite } from '../src/walk/site.js';
import { buildWorld } from '../src/walk/world.js';
import { castRay, clearLine, route, makeFight, stepFight, fire, reload, hurt, noise, throwNade, doGoal, canLeave, endFight, newKit, loot, lockNeeds, unlock, ARMS } from '../src/walk/fight.js';

const port = { id: 'stn:7', name: 'Ibarra Station', faction: 'meridian', kind: 'station' };
function setup(op = 'data', seed = 3, kit = newKit()) {
  const L = siteLayout({ seed, port, op, level: 2, id: `f${seed}` });
  const w = buildWorld(L, data); armSite(w, L); w.npcs = L.npcs;
  return { L, w, f: makeFight(w, L, kit, 11) };
}
/** Stand somewhere, facing yaw: what the fight needs to know of you. */
const at = (w, room, x, y, o = {}) => ({ x, y, z: 0, eye: [x, y, o.crouch ? 1.0 : 1.62], room, crouch: false, moving: false, run: false, ...o });
const run = (f, secs, you, dt = 0.05) => { const ev = []; for (let t = 0; t < secs; t += dt) ev.push(...stepFight(f, dt, you)); return ev; };
/** Take every guard but one out of the way (down, out of sight), so a test sees one guard's mind. */
function only(f, g) { for (const o of f.guards) if (o !== g) { o.down = 'out'; o.found = true; o.x = -100; o.y = -100; } }

test('a ray goes down a corridor, stops at its wall, and at a shut door until it opens', () => {
  const { w, L } = setup();
  const S = w.rooms.st_south;
  assert.ok(Math.abs(castRay(w, [1, 1.5, 1.5], [1, 0, 0], 200) - (L.site.L - 1)) < 1e-6, 'to the far end');
  assert.ok(Math.abs(castRay(w, [5, 1.5, 1.5], [0, -1, 0], 50) - 1.5) < 1e-6 || S.doors.some((d) => Math.abs(d.at[0] - 5) < 0.5), 'the wall');
  assert.ok(Math.abs(castRay(w, [5, 1.5, 1.5], [0, 0, 1], 50) - (S.z[1] - 1.5)) < 1e-6, 'the ceiling');
  // a door off the corridor: shut it blocks the line, open it doesn't
  const d = S.doors.find((q) => Math.abs(q.at[1]) < 0.01);
  const into = [d.at[0], d.at[1] - 3, 1.5], from = [d.at[0], 1.5, 1.5];
  d.open = 0; assert.ok(!clearLine(w, from, into));
  d.open = 1; assert.ok(clearLine(w, from, into));
  // not past the door's top
  assert.ok(!clearLine(w, [d.at[0], 1.5, 2.9], [d.at[0], -3, 2.9]));
});

test('a guard finds the way room by room through the doors', () => {
  const { w, L } = setup('rescue');
  const goal = w.rooms[L.site.goal.room];
  const pts = route(w, { room: 'st_lock', x: -6, y: 9 }, { room: goal.id, x: (goal.x[0] + goal.x[1]) / 2, y: 22 });
  assert.ok(pts.length >= 7, 'lock, west, north and the goal: three doors at least');
  // every leg stays inside one room or crosses one door
  let prev = [-6, 9];
  for (const p of pts) {
    const mid = [(prev[0] + p[0]) / 2, (prev[1] + p[1]) / 2];
    for (const d of w.doors) d.open = 1;
    assert.ok(clearLine(w, [prev[0], prev[1], 1.2], [p[0], p[1], 1.2]), `leg ${prev} → ${p} goes through a wall (mid ${mid})`);
    prev = p;
  }
});

test('a guard sees you in front, not behind; crouched you\'re seen later; sure of you, they call it in', () => {
  const { f, w } = setup();
  const g = f.guards.find((q) => q.route.length && q.route.every((p) => p.room === 'st_south' || p.room.startsWith('st_')));
  only(f, g);
  g.route = []; g.post = { room: 'st_south', x: 10, y: 1.5, yaw: 0 }; g.x = 10; g.y = 1.5; g.room = 'st_south'; g.yaw = 0;
  // behind them: nothing
  run(f, 3, at(w, 'st_south', 4, 1.5));
  assert.equal(g.state, 'patrol'); assert.equal(f.alarm, false);
  // in front, standing, 8 m off: wary, then sure, then the alarm
  const ev = run(f, 6, at(w, 'st_south', 18, 1.5));
  assert.equal(g.state, 'alert');
  assert.ok(ev.some((e) => e.kind === 'bark'));
  assert.ok(f.alarm, 'called in');
  assert.ok(ev.some((e) => e.kind === 'shot' && e.by === g.id), 'shooting');
  // a second guard, crouched in front of: slower to be sure
  const t = (crouch) => {
    const s = setup(); const h = s.f.guards.find((q) => q.route.length); only(s.f, h);
    h.route = []; h.post = { room: 'st_south', x: 10, y: 1.5, yaw: 0 }; h.x = 10; h.y = 1.5; h.room = 'st_south'; h.yaw = 0;
    let n = 0; while (h.state !== 'alert' && n < 400) { stepFight(s.f, 0.05, at(s.w, 'st_south', 22, 1.5, { crouch })); n++; }
    return n;
  };
  assert.ok(t(true) > t(false) * 1.3, 'crouching buys time');
});

test('a shot nearby turns a guard to look; the needler is quiet, the carbine is not', () => {
  for (const [arm, heard] of [['tack', false], ['arc', true]]) {
    const { f } = setup();
    const g = f.guards.find((q) => q.route.length); only(f, g);
    g.route = []; g.post = { room: 'st_south', x: 10, y: 1.5, yaw: Math.PI }; g.x = 10; g.y = 1.5; g.room = 'st_south'; g.yaw = Math.PI;
    noise(f, [20, 1.5, 1.5], ARMS[arm].noise);
    assert.equal(g.state !== 'patrol', heard, arm);
  }
});

test('energy strips shields, slugs hurt more under them, the stunner puts people to sleep', () => {
  const e = { hp: 100, shield: 50 }, k = { hp: 100, shield: 50 };
  hurt(e, 20, 'energy'); hurt(k, 20, 'kinetic');
  assert.ok(e.shield < k.shield, 'energy on shields');
  const e2 = { hp: 100, shield: 0 }, k2 = { hp: 100, shield: 0 };
  hurt(e2, 20, 'energy'); hurt(k2, 20, 'kinetic');
  assert.ok(k2.hp < e2.hp, 'slugs on bodies');
  const { f } = setup();
  const g = f.guards.find((q) => q.route.length); only(f, g);
  g.shield = 0;
  f.me.arms = ['hush']; f.me.arm = 'hush'; f.me.mag.hush = 8; f.me.ammo.hush = 0;
  g.x = 12; g.y = 1.5; g.room = 'st_south'; g.route = []; g.post = { room: 'st_south', x: 12, y: 1.5, yaw: Math.PI }; g.yaw = Math.PI;
  stepFight(f, 0.01, at(null, 'st_south', 4, 1.5));
  for (let i = 0; i < 8 && !g.down; i++) { f.t += 1; fire(f, [1, 0, 0]); }
  assert.equal(g.down, 'out', 'asleep, not dead');
  assert.equal(f.kills, 0);
});

test('shooting empties the magazine and reloading fills it from what you carry', () => {
  const { f } = setup();
  const A = ARMS.tack;
  assert.equal(f.me.mag.tack, A.mag);
  stepFight(f, 0.01, at(null, 'st_south', 4, 1.5));
  for (let i = 0; i < 5; i++) { f.t += 1; fire(f, [0, 1, 0]); }
  assert.equal(f.me.mag.tack, A.mag - 5);
  f.t += 1; assert.ok(reload(f));
  assert.equal(f.me.mag.tack, A.mag); assert.equal(f.me.ammo.tack, A.mag * 2 - 5);
  const kit = endFight(f, newKit());
  assert.equal(kit.ammo.tack, A.mag * 3 - 5, 'what you used is gone from the kit');
});

test('a frag hurts the guards near it, and you if you\'re close', () => {
  const { f, w } = setup();
  const g = f.guards.find((q) => q.route.length); only(f, g);
  g.route = []; g.post = { room: 'st_south', x: 13, y: 1.5, yaw: Math.PI }; g.x = 13; g.y = 1.5; g.room = 'st_south';
  stepFight(f, 0.01, at(w, 'st_south', 4, 1.5));
  assert.ok(throwNade(f, [1, 0, 0.15]));
  const hp0 = g.hp + g.shield, ev = run(f, 3, at(w, 'st_south', 4, 1.5));
  assert.ok(ev.some((e) => e.kind === 'boom'));
  assert.ok(g.down || g.hp + g.shield < hp0 - 30, 'the guard is hurt');
  assert.ok(!ev.some((e) => e.kind === 'hurt' && e.src === 'blast'), 'you, nine meters off, are not');
  // close to it, you are
  const s2 = setup(); only(s2.f, s2.f.guards[1]);
  stepFight(s2.f, 0.01, at(s2.w, 'st_south', 4, 1.5));
  throwNade(s2.f, [0.3, 0, -0.95]);
  const ev2 = run(s2.f, 3, at(s2.w, 'st_south', 4, 1.5));
  assert.ok(ev2.some((e) => e.kind === 'hurt' && e.src === 'blast'));
});

test('the jobs: free the captive and they follow you to the lock; set the charge and it goes', () => {
  {
    const { f, w } = setup('rescue');
    for (const g of f.guards) { g.down = 'out'; g.found = true; }
    const goal = w.rooms[f.goal.room];
    f.captive.at = [(goal.x[0] + goal.x[1]) / 2, 21, 0];
    stepFight(f, 0.1, at(w, goal.id, f.captive.at[0], 20.2));
    doGoal(f);
    assert.ok(f.goal.follow);
    // walk from the goal room back to the lock, the captive behind
    const pts = route(w, { room: goal.id, x: f.captive.at[0], y: 21 }, { room: 'st_lock', x: -5, y: 9 });
    for (const d of w.doors) d.open = 1;
    let p = [f.captive.at[0], 20.2];
    for (const q of pts) {
      for (let k = 0; k < 40; k++) { p = [p[0] + (q[0] - p[0]) / (40 - k), p[1] + (q[1] - p[1]) / (40 - k)]; const r = Object.values(w.rooms).find((rr) => p[0] >= rr.x[0] && p[0] <= rr.x[1] && p[1] >= rr.y[0] && p[1] <= rr.y[1]); stepFight(f, 0.1, at(w, r.id, p[0], p[1], { moving: true })); }
    }
    run(f, 3, at(w, 'st_lock', -5, 9));
    assert.equal(f.captive.room, 'st_lock');
    assert.ok(canLeave(f));
  }
  {
    const { f, w } = setup('sabotage');
    for (const g of f.guards) { g.down = 'out'; g.found = true; }
    assert.ok(!canLeave(f));
    doGoal(f);
    const ev = run(f, 80, at(w, 'st_lock', -5, 9), 0.25);
    assert.ok(ev.some((e) => e.kind === 'boom' && e.big));
    assert.ok(f.goal.done && f.alarm);
    assert.ok(canLeave(f));
    assert.ok(f.me.hp > 0, 'well clear');
  }
});

test('keycards and the bypass: what a locked door needs, and a fallen guard\'s card', () => {
  const { f, w } = setup('steal');
  const d = w.doors.find((q) => q.lock === 2);
  assert.deepEqual(lockNeeds(f, d), { card: 2, have: false, pick: null });
  f.me.pick = true;
  assert.equal(lockNeeds(f, d).pick, 9);
  const officer = f.guards.find((g) => g.card === 2);
  officer.down = 'dead';
  assert.equal(loot(f, officer).card, 2);
  assert.deepEqual(lockNeeds(f, d), { card: 2, have: true });
  assert.ok(unlock(f, d));
  assert.equal(lockNeeds(f, d), null);
  assert.equal(loot(f, officer), null, 'searched once');
});
