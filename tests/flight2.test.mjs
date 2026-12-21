// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// The lived-in system: traffic at the station, the settlement's pads, the
// missions board, your record, fuel and the hull.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, relief, PADS, GUEST, fromBody } from '../src/flight/world3d.js'; // (PARKED is gone: no ship is parked for good, every pad is a guest pad)
import { makeCraft, flyStep, requestDocking, placeOnGround, toWorld, FUEL_SC, baseNear } from '../src/flight/craft.js';
import { trafficAt, visitsAt, padsBusy, visit, SLOT_S } from '../src/flight/traffic.js';
import { padTime } from '../src/flight/padboard.js'; // (the pad board runs on mission time, so a loaded game finds the same ships on the same pads)
import { board, ports, check, goalPoint, nextStep } from '../src/flight/missions.js';
import { newProfile, rankOf, standingWord, pay, spend, fuelCost, repairCost, damageFor, adjustStanding } from '../src/flight/career.js';
import { stationIn, baseIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
function sceneWith(want) {
  const s = fresh('flight2-tests');
  for (const c of [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 250, data.space)]) {
    const st = stationIn(s.space.galaxySeed, c.id, data.space), b = baseIn(s.space.galaxySeed, c.id, data.space);
    if ((!want.station || st) && (!want.base || b)) return systemScene(s.space.galaxySeed, c.id, data.space, 3e6);
  }
  throw new Error('no such system nearby');
}

test('traffic comes and goes, and no two ships (nor you) share a pad', () => {
  const sc = sceneWith({ station: true });
  const phases = new Set();
  for (let t = 0; t < 3000; t += 7) {
    const now = trafficAt(sc, t);
    for (const n of now) { phases.add(n.phase); assert.ok(n.p.every(Number.isFinite), 'a real position'); }
    // on (or coming down to) a pad at the same moment: never the same pad twice, never yours, never a parked one
    const T = padTime(sc, t), onPad = visitsAt(sc.sys.id, T, sc.station.load).filter((v) => T > v.t.app + 0.8 * 150 && T < v.t.out + 0.2 * 80).map((v) => v.pad);
    assert.equal(new Set(onPad).size, onPad.length, `pads shared at t=${t}`);
    // (was: never one of yours or a parked ship's: every pad is a guest pad now, and the pad you hold is kept from traffic by `held`: tests/padboard.test.mjs)
  }
  for (const ph of ['in', 'approach', 'docked', 'out', 'charging', 'away']) assert.ok(phases.has(ph), `seen ${ph}`);
  // docked traffic sits in the hangar
  // (was visit(sys, 5): a visit is a pad's in a slot now, and a pad has a visit only some slots: take one that's under way)
  const v = visitsAt(sc.sys.id, padTime(sc, 1000), sc.station.load)[0], mid = (v.t.pad + v.t.out) / 2, n = trafficAt(sc, mid - padTime(sc, 0)).find((x) => x.id === v.id);
  assert.equal(n.phase, 'docked');
  assert.ok(v3.len(v3.sub(n.p, sc.station.c)) < 1, 'inside the station');
  // (was: none of your pads busy: every pad is a guest pad now)
  assert.ok(SLOT_S > 0);
});

test('the settlement levels its ground, gives you a pad, and you can land on it', () => {
  const sc = sceneWith({ base: true });
  const base = sc.bases[0], body = sc.byId[base.bodyId];
  for (const pad of base.pads) assert.ok(Math.abs(relief(body, pad.nb) - base.h) < 1e-9, 'the pads are level');
  const c = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sc, c, body.id, base.pads[1].nb, base.f);
  c.mode = 'normal'; c.gear = true; c.p = v3.mul(v3.norm(c.p), v3.len(c.p) + 0.4);
  assert.ok(baseNear(sc, c), 'near the settlement');
  assert.match(requestDocking(sc, c), /cleared for pad/);
  c.dockBase.pad = 2;
  for (let i = 0; i < 3000 && c.mode !== 'landed'; i++) flyStep(sc, c, { ...I, up: -1 }, 0.05);
  assert.equal(c.mode, 'landed', c.msg);
  assert.equal(c.atBase, base.id, 'down on the pad it gave you');
  c.throttle = 0.2;
  flyStep(sc, c, { ...I, launch: true }, 0.05); // (only a launch lifts it off)
  assert.equal(c.atBase, null, 'lifting off leaves the pad');
});

test('gravity drive burns fuel, and an empty tank drops you out', () => {
  const sc = sceneWith({ station: true });
  const c = makeCraft('ship', v3.add(sc.station.c, v3.mul(sc.station.axis, 30000)), sc.station.axis);
  c.fuel = FUEL_SC * 10; c.mode = 'gravity'; c.sc = 1000; c.throttle = 0.5; // (ten seconds' worth of fuel)
  for (let i = 0; i < 200 && c.mode === 'gravity'; i++) flyStep(sc, c, I, 0.1);
  assert.equal(c.mode, 'normal');
  assert.match(c.msg, /Fuel exhausted/);
  flyStep(sc, c, { ...I, sc: true }, 0.1);
  assert.equal(c.mode, 'normal', 'no charge without fuel');
  assert.ok(FUEL_SC > 0);
});

test('the boards: the same for the same hour, work of every kind, and each goal reachable', () => {
  const sc = sceneWith({ station: true, base: true });
  const [stn] = ports(sc);
  const a = board(sc, stn, 1e6), b = board(sc, stn, 1e6 + 60);
  assert.deepEqual(a.map((m) => m.id), b.map((m) => m.id), 'the same board within the hour');
  const kinds = new Set();
  for (let k = 0; k < 40; k++) for (const m of board(sc, stn, k * 4 * 3600)) {
    kinds.add(m.kind);
    assert.ok(m.reward > 0 && m.title && m.text && m.deadline > k * 4 * 3600);
    const ns = nextStep(sc, m, (id) => (id === sc.station.id ? sc.station.c : v3.add(sc.byId[sc.bases[0].bodyId].c, [1, 0, 0])));
    assert.ok(ns && ns.p && ns.p.every(Number.isFinite), `${m.kind} has a place to go`);
  }
  for (const k of ['courier', 'passenger', 'survey', 'salvage', 'sample']) assert.ok(kinds.has(k), `the boards offer ${k}`);
});

test('a survey: pass low, then hand it in where you took it', () => {
  const sc = sceneWith({ station: true });
  const stn = ports(sc)[0];
  const m = board(sc, stn, 0).concat(...Array.from({ length: 30 }, (_, k) => board(sc, stn, (k + 1) * 4 * 3600))).find((x) => x.kind === 'survey');
  const b = sc.byId[m.target.bodyId];
  const far = makeCraft('ship', v3.add(b.c, [b.R * 10, 0, 0]));
  assert.equal(check(sc, m, [{ c: far, w: far.p }], null, m.deadline - 1), null);
  const low = makeCraft('ship', v3.add(b.c, [b.R + m.target.within * 0.5, 0, 0]));
  assert.equal(check(sc, m, [{ c: low, w: low.p }], null, m.deadline - 1), 'surveyed');
  assert.equal(m.stage, 'return');
  assert.equal(check(sc, m, [], stn.id, m.deadline - 1), 'complete');
  assert.equal(check(sc, { ...m }, [], null, m.deadline + 1), 'expired');
  // done and waiting to be handed in: it doesn't run out
  assert.equal(check(sc, { ...m, ready: stn.id }, [], stn.id, m.deadline + 9999), null);
});

test('salvage and samples: the goal is where the board says, and you have to be slow and close', () => {
  const sc = sceneWith({ station: true, base: true });
  const stn = ports(sc)[0];
  const all = Array.from({ length: 40 }, (_, k) => board(sc, stn, k * 4 * 3600)).flat();
  for (const kind of ['salvage', 'sample']) {
    const m = all.find((x) => x.kind === kind);
    const g = goalPoint(sc, m);
    const fast = makeCraft('ship', g.slice());
    assert.equal(check(sc, { ...m }, [{ c: fast, w: g, v: 0.2 }], null, m.deadline - 1), null, `${kind}: too fast`);
    assert.equal(check(sc, m, [{ c: fast, w: g, v: 0.001 }], null, m.deadline - 1), 'collected', kind);
    if (kind === 'sample') {
      const b = sc.byId[m.target.bodyId];
      assert.ok(Math.abs(v3.len(v3.sub(g, b.c)) - b.R) < b.relief * 1.2 + 0.01, 'the marker is on the ground');
    }
  }
});

test('your record: pay, spend, ranks, standing, the price of fuel and repairs, knocks', () => {
  const p = newProfile();
  assert.equal(rankOf(0).name, 'Greenhand');
  pay(p, 25000);
  assert.equal(rankOf(p.earned).name, 'Pilot');
  assert.equal(spend(p, 1e9), false);
  assert.equal(spend(p, 500), true);
  assert.equal(p.credits, 1500 + 25000 - 500);
  adjustStanding(p, 'hale', 20);
  assert.equal(standingWord(p.standing.hale), 'Cordial');
  p.fuel = 0.5; p.hull = 0.75;
  assert.ok(fuelCost(p) > 0 && repairCost(p) > 0);
  assert.equal(damageFor(2), 0, 'a nudge does nothing');
  assert.ok(damageFor(30) > damageFor(10));
});

test('a salvage signal: drop out of gravitational cruise right beside it', () => {
  const sc = sceneWith({ station: true });
  const b = sc.bodies.find((x) => x.kind === 'planet');
  const sig = v3.add(b.c, [b.R * 3, 0, 0]);
  sc.signals = [{ p: sig, name: 'Canister signal' }];
  const c = makeCraft('ship', v3.add(sig, [1500, 300, 0]), [-1, 0, 0]);
  c.mode = 'gravity'; c.sc = 800;
  flyStep(sc, c, { ...I, sc: true }, 0.05);
  assert.equal(c.mode, 'normal');
  const d = v3.len(v3.sub(toWorld(sc, c.fr, c.p), sig));
  assert.ok(d > 1.5 && d < 2.5, `2 km off it (${d.toFixed(2)})`);
  assert.ok(fromBody);
});

test('a hyperspace jump: a target in range, the charge, the tunnel, the fuel it takes', async () => {
  const { JUMP_CHARGE_S, jumpFuel, JUMP_RANGE_LY } = await import('../src/flight/craft.js');
  const sc = sceneWith({ station: true });
  const c = makeCraft('ship', v3.add(sc.station.c, v3.mul(sc.station.axis, 30000)), sc.station.axis);
  c.fuel = 1;
  flyStep(sc, c, { ...I, jump: true }, 0.1);
  assert.match(c.msg, /No jump target/);
  c.jumpTo = { id: 'x', name: 'Elsewhere', d: 20, fuel: jumpFuel(20) };
  flyStep(sc, c, { ...I, jump: true }, 0.1);
  assert.ok(c.jcharge != null && c.jcharge < 0.2, 'charging');
  for (let t = 0; t < JUMP_CHARGE_S + 0.2; t += 0.1) flyStep(sc, c, I, 0.1);
  assert.equal(c.mode, 'hyper');
  assert.ok(Math.abs(c.fuel - (1 - jumpFuel(20))) < 1e-9, 'the jump took its fuel');
  assert.ok(jumpFuel(JUMP_RANGE_LY) * 64 > 7.9 && jumpFuel(JUMP_RANGE_LY) * 64 < 8.1, '8 t at full range');
  assert.ok(jumpFuel(10) < jumpFuel(30));
  // not with too little fuel, nor beside the station
  const d = makeCraft('ship', v3.add(sc.station.c, v3.mul(sc.station.axis, 30000)), sc.station.axis);
  d.fuel = 0.01; d.jumpTo = c.jumpTo;
  flyStep(sc, d, { ...I, jump: true }, 0.1);
  assert.match(d.msg, /Not enough fuel/);
  const e = makeCraft('ship', v3.add(sc.station.c, v3.mul(sc.station.axis, 2)), sc.station.axis);
  e.fuel = 1; e.jumpTo = c.jumpTo;
  flyStep(sc, e, { ...I, jump: true }, 0.1);
  assert.match(e.msg, /Mass locked/);
});

test('scooping: close to a scoopable star the tank fills, and the heat climbs', () => {
  const s = fresh('flight2-scoop');
  let sc = null;
  for (const c of [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 250, data.space)]) {
    const x = systemScene(s.space.galaxySeed, c.id, data.space, 1e6);
    if (x.star.scoopable) { sc = x; break; }
  }
  assert.ok(sc, 'a scoopable star nearby');
  const R = sc.star.R;
  const far = makeCraft('ship', [R * 8, 0, 0], [0, 1, 0]); far.fuel = 0.5; far.mode = 'gravity'; far.sc = 30;
  const near = makeCraft('ship', [R * 1.5, 0, 0], [0, 1, 0]); near.fuel = 0.5; near.mode = 'gravity'; near.sc = 30;
  for (let i = 0; i < 100; i++) { far.p = [R * 8, 0, 0]; near.p = [R * 1.5, 0, 0]; flyStep(sc, far, I, 0.1); flyStep(sc, near, I, 0.1); }
  assert.ok(far.fuel < 0.5, 'far out it only burns');
  assert.ok(near.fuel > 0.55, `close in it fills (${near.fuel.toFixed(3)})`);
  assert.ok(near.heat > far.heat, 'and it runs hot');
  assert.ok(near.scoop > 0.5);
});

test('gravity drive needs height over a world, and says how much', async () => {
  const { scCeiling, dropAltitude } = await import('../src/flight/craft.js');
  const sc = sceneWith({ station: true });
  const b = sc.bodies.find((x) => x.kind !== 'star' && x.relief > 0);
  const low = makeCraft('ship', v3.add(b.c, [b.R + dropAltitude(b) * 0.5, 0, 0]), [0, 1, 0]);
  const g = scCeiling(sc, toWorld(sc, low.fr, low.p));
  assert.equal(g.below, true);
  assert.ok(g.min > dropAltitude(b));
  flyStep(sc, low, { ...I, sc: true }, 0.1);
  assert.equal(low.mode, 'normal');
  assert.match(low.msg, /Too low for gravity drive/);
  const high = makeCraft('ship', v3.add(b.c, [b.R * 2, 0, 0]), [0, 1, 0]);
  flyStep(sc, high, { ...I, sc: true }, 0.1);
  assert.equal(high.mode, 'charging');
});

test('the docking computer takes you in from the drop point to your pad, and back out, without a scrape', async () => {
  const { dockingStep } = await import('../src/flight/autopilot.js');
  const { stationFrame } = await import('../src/flight/world3d.js');
  const sc = sceneWith({ station: true }), st = sc.station;
  const fr0 = stationFrame(st, 0);
  // where a safe drop leaves you: 6 km out on the axis, a little high, pointed roughly at it, rolled anyhow
  const c = makeCraft('ship', [0, 0, 0], v3.add(v3.mul(st.axis, -1), [0.2, 0.1, 0]), [0.3, 0.5, 0.8], { kind: 'body', id: st.host });
  c.p = v3.sub(v3.add(st.c, v3.add(v3.mul(st.axis, 6), v3.mul(fr0.u, 0.3))), sc.byId[st.host].c);
  c.dock = GUEST[1];
  let hits = 0, phases = new Set();
  for (let i = 0; i < 40000 && c.mode !== 'docked'; i++) {
    sc.t += 0.05;
    const ap = dockingStep(sc, c, 0.05);
    if (ap) phases.add(ap.phase);
    flyStep(sc, c, ap ? ap.input : I, 0.05);
    if (c.shake === 0.5) hits++;
  }
  assert.equal(c.mode, 'docked', `${c.msg} after ${[...phases].join(', ')}`);
  assert.equal(hits, 0, 'never touched the station');
  for (const p of ['APPROACH', 'LINING UP', 'INTO THE SLOT', 'THROUGH THE TUNNEL', 'SETTING DOWN']) assert.ok([...phases].some((x) => x.startsWith(p.split(' ')[0])), `went through ${p}`);
  // and out
  c.undock = true;
  let done = false;
  for (let i = 0; i < 20000 && !done; i++) {
    sc.t += 0.05;
    const ap = dockingStep(sc, c, 0.05);
    if (ap && ap.done) done = true;
    flyStep(sc, c, ap ? ap.input : I, 0.05);
    if (c.shake === 0.5) hits++;
  }
  assert.ok(done, 'flew out and handed back');
  assert.equal(hits, 0, 'cleanly out');
  assert.ok(v3.len(v3.sub(toWorld(sc, c.fr, c.p), st.c)) > 2.5, 'a few km clear');
});

test('on foot: walking over the ground, jumping higher in low gravity, the suit air running down', () => {
  const sc = sceneWith({ station: true });
  const worlds = sc.bodies.filter((b) => b.kind !== 'star' && b.relief > 0).sort((a, b) => a.g - b.g);
  const jumpOn = (b) => {
    const e = makeCraft('suit', [0, 0, 0]);
    placeOnGround(sc, e, b.id, [0.3, 0.5, 0.8], [0, 0, 1]);
    let top = 0;
    for (let i = 0; i < 400; i++) { flyStep(sc, e, { ...I, jump: i === 0 }, 0.02); top = Math.max(top, e.hz); }
    return { top, e };
  };
  const lo = jumpOn(worlds[0]), hi = jumpOn(worlds[worlds.length - 1]);
  assert.ok(lo.top > hi.top, 'higher where gravity is weaker');
  assert.equal(lo.e.hz, 0, 'and back down');
  const e = makeCraft('suit', [0, 0, 0]);
  placeOnGround(sc, e, worlds[1].id, [0.3, 0.5, 0.8], [0, 0, 1]);
  const p0 = e.p.slice();
  for (let i = 0; i < 500; i++) flyStep(sc, e, { ...I, fwd: 1, run: true }, 0.02);
  assert.ok(v3.len(v3.sub(e.p, p0)) * 1000 > 30, 'ran a good few meters');
  const n = v3.norm(e.p);
  assert.ok(Math.abs(v3.len(e.p) - (worlds[1].R + relief(worlds[1], n))) < 1e-6, 'boots on the ground');
  assert.ok(e.o2 < 1);
});

test('out through the slot the ship leaves the station\'s turning frame, and stops turning with it', async () => {
  const { dockingStep } = await import('../src/flight/autopilot.js');
  const { STATION } = await import('../src/flight/world3d.js');
  const { worldOf, inStation, placeOnPad } = await import('../src/flight/craft.js');
  const sc = sceneWith({ station: true });
  const turn = (c, secs, input) => {
    const u0 = worldOf(sc, c).u;
    for (let i = 0; i < secs * 20; i++) { sc.t += 0.05; flyStep(sc, c, input(c), 0.05); }
    return Math.acos(Math.min(1, v3.dot(u0, worldOf(sc, c).u))) / secs;
  };
  // by hand: drifting out along the axis from just inside the slot
  const c = makeCraft('ship', [0, 0, 0], [1, 0, 0], [0, 0, 1], { kind: 'station' });
  c.p = [(STATION.L / 2 - 30) / 1000, 0, 0]; c.v = [0.05, 0, 0]; c.throttle = 0.25;
  for (let i = 0; i < 400 && c.fr.kind === 'station'; i++) { sc.t += 0.05; flyStep(sc, c, I, 0.05); }
  assert.notEqual(c.fr.kind, 'station', 'out of the station\'s frame');
  assert.ok(turn(c, 2, () => I) < 1e-3, 'not turning');
  // the docking computer: it turns with the slot inside it, and not out past it
  const d = makeCraft('ship', [0, 0, 0]);
  placeOnPad(sc, d, GUEST[0]);
  d.undock = true;
  for (let i = 0; i < 4000 && inStation(sc, d).q[0] < STATION.L / 2 + 300; i++) { sc.t += 0.05; const ap = dockingStep(sc, d, 0.05); flyStep(sc, d, ap ? ap.input : I, 0.05); }
  assert.notEqual(d.fr.kind, 'station');
  assert.ok(turn(d, 2, (x) => { const ap = dockingStep(sc, x, 0.05); return ap ? ap.input : I; }) < 1e-3, 'the computer holds the roll out in the open');
});

test('a boost: a kick and full thrust forward whatever the throttle, for a few seconds, then a recharge', async () => {
  const { BOOST_S, BOOST_COOL } = await import('../src/flight/craft.js');
  const sc = sceneWith({ station: true });
  const c = makeCraft('ship', v3.mul([1, 0.2, 0], sc.star.R * 40), [0, 1, 0]);
  c.throttle = 0;
  flyStep(sc, c, { ...I, boost: true }, 0.05);
  assert.ok(v3.len(c.v) > 0.1, 'a kick at once, even at zero throttle');
  for (let i = 0; i < 20; i++) flyStep(sc, c, I, 0.05);
  const fast = v3.len(c.v);
  assert.ok(fast > c.spec.vmax, `past the ship's top speed (${(fast * 1000).toFixed(0)} m/s)`);
  // while it burns and recharges, another press does nothing
  const n = c.boosts;
  for (let i = 0; i < (BOOST_S + BOOST_COOL) * 20 - 30; i++) flyStep(sc, c, { ...I, boost: true }, 0.05);
  assert.equal(c.boosts, n, 'no boost while it recharges');
  assert.ok(v3.len(c.v) < fast, 'and the speed falls back after');
  for (let i = 0; i < 20; i++) flyStep(sc, c, I, 0.05);
  flyStep(sc, c, { ...I, boost: true }, 0.05);
  assert.equal(c.boosts, n + 1, 'ready again');
});

test('a jump needs the ship facing the star, with nothing in the way, and holding it through the charge', async () => {
  const { JUMP_CHARGE_S, jumpFuel, jumpBlock, JUMP_HOLD } = await import('../src/flight/craft.js');
  const { worldOf } = await import('../src/flight/craft.js');
  const sc = sceneWith({ station: true });
  const away = v3.norm(v3.cross(sc.station.axis, [0, 0, 1]));
  const P = v3.add(sc.station.c, v3.mul(sc.station.axis, 30000));
  const target = (dir) => ({ id: 'x', name: 'Elsewhere', d: 20, fuel: jumpFuel(20), dir });
  // facing away from the star: no charge
  const c = makeCraft('ship', P, v3.mul(away, -1));
  c.fuel = 1; c.jumpTo = target(away);
  flyStep(sc, c, { ...I, jump: true }, 0.1);
  assert.equal(c.jcharge ?? null, null);
  assert.match(c.msg, /Face Elsewhere/);
  // facing it: the charge starts; swing off it and the charge is lost
  const d = makeCraft('ship', P, away);
  d.fuel = 1; d.jumpTo = target(away);
  flyStep(sc, d, { ...I, jump: true }, 0.1);
  assert.ok(d.jcharge != null, 'charging');
  for (let i = 0; i < 40 && d.jcharge != null; i++) flyStep(sc, d, { ...I, yaw: 1 }, 0.1);
  assert.equal(d.jcharge, null);
  assert.match(d.msg, /Lost the line/);
  // a world between you and the star: fly round it first
  const b = sc.bodies.find((x) => x.kind !== 'star');
  const Q = v3.add(b.c, v3.mul(away, -(b.R + 50000)));
  const e = makeCraft('ship', Q, away);
  e.fuel = 1; e.jumpTo = target(away);
  assert.equal(jumpBlock(sc, worldOf(sc, e).p, away).id, b.id);
  flyStep(sc, e, { ...I, jump: true }, 0.1);
  assert.equal(e.jcharge ?? null, null);
  assert.match(e.msg, new RegExp(`${b.name} is in the way`));
  // held steady and clear: through to the tunnel
  const f = makeCraft('ship', P, away);
  f.fuel = 1; f.jumpTo = target(away);
  flyStep(sc, f, { ...I, jump: true }, 0.1);
  for (let t = 0; t < JUMP_CHARGE_S + 0.3; t += 0.1) flyStep(sc, f, I, 0.1);
  assert.equal(f.mode, 'hyper');
  assert.ok(JUMP_HOLD > 0.1);
});

test('undocking by hand: the ship levels itself inside the station, and slides along a wall instead of sticking to it', async () => {
  const { placeOnPad, inStation } = await import('../src/flight/craft.js');
  const sc = sceneWith({ station: true });
  // off the pad, climb to the tunnel's height and fly out, with the nose knocked 15 degrees up on the way
  const c = makeCraft('ship', [0, 0, 0]);
  placeOnPad(sc, c, GUEST[0]);
  c.throttle = 0.06;
  let out = false, hits = 0;
  for (let i = 0; i < 6000 && !out; i++) {
    sc.t += 0.05;
    const q = inStation(sc, c).q, inp = { ...I, launch: c.mode === 'docked' }; // (launched off the pad)
    if (c.mode === 'normal') {
      inp.up = Math.max(-1, Math.min(1, -q[2] * 0.02));
      inp.side = Math.max(-1, Math.min(1, -q[1] * 0.02 * Math.sign(c.r[1] || 1)));
      c.throttle = Math.abs(q[2]) < 10 && Math.abs(q[1]) < 20 ? 0.3 : 0;
      if (i === 100) { const a = 0.26; c.f = v3.norm([Math.cos(a), 0, Math.sin(a)]); c.u = v3.norm(v3.cross(v3.cross(c.f, [0, 0, 1]), c.f)); c.r = v3.cross(c.u, c.f); }
    }
    const sh = c.shake;
    flyStep(sc, c, inp, 0.05);
    if (c.shake === 0.5 && sh !== 0.5) hits++;
    out = c.fr.kind !== 'station';
  }
  assert.ok(out, 'out through the slot');
  assert.equal(hits, 0, 'without a scrape');
  // pressed into the side wall, flying on: it slides along it
  const d = makeCraft('ship', [0, 0, 0], [1, 0, 0], [0, 0, 1], { kind: 'station' });
  d.p = [-0.2, -0.29, 0]; d.throttle = 0.3;
  const x0 = inStation(sc, d).q[0];
  for (let i = 0; i < 80; i++) { sc.t += 0.05; flyStep(sc, d, { ...I, side: -1 }, 0.05); }
  assert.ok(inStation(sc, d).q[0] - x0 > 150, 'it got along the wall');
});
