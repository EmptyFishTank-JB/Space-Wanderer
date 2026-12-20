// Every pad of the drum station is a guest pad: nothing parked for good and nothing kept for you. Visitors come and go
// on all forty (the pad board, padboard.js), you're cleared to the smallest free pad your size fits on any face, and
// when none is free you queue and are given the next that frees, automatically; a clearance you don't use lapses; the
// board is the same after a save and a load; and the docking computer takes you to a pad on any face.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import * as W from '../src/flight/world3d.js';
import { systemScene, v3, stationFrame, PADS, PAD_SIZES, fitsPad } from '../src/flight/world3d.js';
import { makeCraft, flyStep, requestDocking, padFor, padStep, padHeld, queueLine, placeOnPad, craftSize } from '../src/flight/craft.js';
import { dockingStep } from '../src/flight/autopilot.js';
import { padView } from '../src/flight/padview.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { trafficAt } from '../src/flight/traffic.js';
import { padKey, padLoadOf, padTime, visitsAt, visitOn, busyPads, occupied, fullness, queueStatus, setPadsFull, SLOT, HOLD_S, CLEAR_S, endOf } from '../src/flight/padboard.js';
import { packSession, unpackSession } from '../src/flight/savegame.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const MT = 2.4e6;
function scene(mt = MT) {
  const s = fresh('padboard-tests');
  const sys = [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 250, data.space)].find((c) => stationIn(s.space.galaxySeed, c.id, data.space));
  const sc = systemScene(s.space.galaxySeed, sys.id, data.space, mt);
  sc.t = 0;
  return sc;
}
const ship = (sc, id = 'kestrel') => {
  const st = sc.station, c = makeCraft('ship', v3.add(st.c, v3.mul(st.axis, 5)), v3.mul(st.axis, -1));
  c.type = id; c.spec = SHIP_TYPES[id].spec;
  return c;
};
const at = (sc, t) => { sc.t = t; sc.mt = MT + t; };

test('no ship is parked for good, and no pad is kept for you: PARKED and the guest-only rule are gone', () => {
  assert.equal(W.PARKED, undefined);
  const sc = scene(), key = padKey(sc), load = padLoadOf(sc.station);
  const seen = new Set(), empty = new Set();
  for (let T = MT; T < MT + 40 * SLOT; T += 90) {
    const on = new Set(occupied(key, load, T).map((o) => o.pad));
    for (const n of on) seen.add(n);
    for (const p of PADS) if (!on.has(p.n)) empty.add(p.n);
  }
  assert.equal(seen.size, 40, 'every pad has a ship on it some of the time');
  assert.equal(empty.size, 40, 'and none has one on it all the time');
});

test('every pad is assignable: a ship is cleared to any one of the forty when it is the only one free', () => {
  const sc = scene();
  for (const p of PADS) {
    const c = ship(sc, p.size === 'S' ? 'linnet' : p.size === 'M' ? 'kestrel' : 'survey');
    assert.ok(fitsPad(craftSize(c), p));
    const others = PADS.filter((q) => q.n !== p.n).map((q) => q.n);
    assert.equal(padFor(sc, c, others).n, p.n, `pad ${p.n} (face ${p.face}, ${p.size})`);
  }
  // and with all free it's the smallest it fits, deterministically
  const c = ship(sc, 'kestrel');
  assert.equal(padFor(sc, c).size, 'M');
  assert.equal(padFor(sc, c).n, padFor(sc, c).n);
  const faces = new Set();
  for (let t = 0; t < 3600; t += 60) { sc.t = t; faces.add(padFor(sc, c).face); }
  assert.ok(faces.size >= 2, 'the faces are shared out over the minutes');
});

test('the board is a pure function of the station and the time, and a busier station is fuller', () => {
  const sc = scene(), key = padKey(sc);
  const snap = (load) => [0, 77, 500, 2000, 9000].map((d) => visitsAt(key, load, MT + d).map((v) => `${v.pad}:${v.cls.id}:${v.t.app.toFixed(3)}`).join(','));
  const a = snap(0.6);
  setPadsFull(null); // (clears what's remembered)
  assert.deepEqual(snap(0.6), a, 'asked again, the same ships on the same pads');
  // another order of asking
  const b = [9000, 2000, 500, 77, 0].map((d) => visitsAt(key, 0.6, MT + d).map((v) => `${v.pad}:${v.cls.id}:${v.t.app.toFixed(3)}`).join(',')).reverse();
  assert.deepEqual(b, a);
  const mean = (load) => { let s = 0, n = 0; for (let T = MT; T < MT + 12 * SLOT; T += 100) { s += fullness(key, load, T); n++; } return s / n; };
  assert.ok(mean(0.9) > mean(0.5) && mean(0.5) > mean(0.2), `${mean(0.2).toFixed(2)} < ${mean(0.5).toFixed(2)} < ${mean(0.9).toFixed(2)}`);
  // the busy and the quiet stations of the galaxy differ
  assert.ok(sc.stations.every((s) => s.load >= 0.2 && s.load <= 0.92));
  // every visitor is on a pad its size fits, and no two share one at the same time
  for (let T = MT; T < MT + 8 * SLOT; T += 37) {
    const on = visitsAt(key, 0.9, T).filter((v) => T > v.t.app && T < endOf(v)).map((v) => v.pad);
    assert.equal(new Set(on).size, on.length);
    for (const v of visitsAt(key, 0.9, T)) assert.ok(fitsPad(W.sizeOf(v.cls.len, v.cls.wid), PADS[v.pad - 1]));
  }
});

test('visitors fly in through the slot, sit on their pads on every face, and fly out; they keep off the pad you hold', () => {
  const sc = scene(), st = sc.station, key = padKey(sc), faces = new Set(), phases = new Set();
  for (let t = 0; t < 6 * SLOT; t += 7) {
    at(sc, t);
    for (const n of trafficAt(sc, t)) { phases.add(n.phase); if (n.phase === 'docked') faces.add(PADS[n.pad - 1].face); assert.ok(n.p.every(Number.isFinite)); }
  }
  for (const p of ['in', 'approach', 'docked', 'out', 'charging', 'away']) assert.ok(phases.has(p), p);
  assert.ok(faces.size >= 6, `ships docked on ${faces.size} faces`);
  // a pad you hold: no visitor on it, however long you stay
  const v = visitsAt(key, padLoadOf(st), MT + 3000).find((x) => x.t.app > MT + 3000 - 50) || visitsAt(key, padLoadOf(st), MT + 3000)[0];
  const c = ship(sc, 'survey'); c.dock = v.pad; c.dockT = v.t.app - 5000; // (claimed long before it)
  for (let t = v.t.in - 20; t < v.t.gone + 20; t += 5) { at(sc, t - MT + MT); sc.t = t - MT; sc.mt = t; assert.ok(!trafficAt(sc, sc.t, padHeld(c)).some((n) => n.pad === v.pad), `pad ${v.pad} held at ${t}`); }
});

test('when no pad fits, the clearance is a place in the queue; the pad that frees is given to you, with a message', () => {
  const sc = scene();
  setPadsFull(MT);
  try {
    at(sc, 0);
    const key = padKey(sc), load = padLoadOf(sc.station);
    assert.equal(busyPads(key, load, MT, HOLD_S).length, 40, 'forced: every pad taken as you arrive');
    const c = ship(sc, 'kestrel');
    const r = requestDocking(sc, c);
    assert.match(r, /no pad free for a medium ship, you're number \d+ in the queue, hold outside the slot/);
    assert.equal(c.dock, null);
    assert.match(queueLine(c), /^QUEUE \d+ · MEDIUM PAD · EST\. WAIT \d+:\d\d$/);
    const n0 = c.queue.n;
    assert.ok(n0 >= 1);
    // asked again: still in the line, the same place, not a second entry
    assert.match(requestDocking(sc, c), /you're number/);
    // the line moves: never back, down to a grant
    let last = n0, granted = null, firstGrant = null;
    for (let t = 1; t < 1500 && !granted; t++) {
      at(sc, t);
      const g = padStep(sc, c);
      if (g) { assert.equal(g.kind, 'granted'); granted = g; firstGrant = t; }
      else { assert.ok(c.queue.n <= last && c.queue.n >= 1); last = c.queue.n; }
    }
    assert.ok(granted, 'a pad cleared and was given');
    assert.match(granted.text, /cleared for pad \d+, medium|cleared for pad \d+, large/);
    assert.equal(c.queue, null);
    const pad = PADS[c.dock - 1];
    assert.ok(fitsPad('M', pad));
    // the pad it was given is free, and stays free for you (no visitor takes it while you hold it)
    assert.ok(!occupied(key, load, MT + firstGrant, padHeld(c)).some((o) => o.pad === c.dock));
    // an estimate that came true to within a few seconds: asked again from a fresh ship at t = 0
    const d = ship(sc, 'kestrel'); at(sc, 0); requestDocking(sc, d);
    assert.ok(d.queue.wait != null);
    assert.ok(Math.abs(d.queue.wait - firstGrant) < 3, `estimated ${d.queue.wait} s, granted at ${firstGrant}`);
  } finally { setPadsFull(null); }
});

test('the queue order: a ship that joins later is behind; the estimate counts down to the grant', () => {
  const sc = scene();
  setPadsFull(MT);
  try {
    at(sc, 0);
    const key = padKey(sc), load = padLoadOf(sc.station), q = { size: 'M', since: MT, ahead: 2 };
    const s0 = queueStatus(key, load, q, MT);
    assert.equal(s0.n, 3);
    assert.ok(s0.wait > 0);
    const ev = [];
    let prev = s0;
    for (let T = MT; T < MT + 1500; T += 5) { const s = queueStatus(key, load, q, T); assert.ok(s.n <= prev.n); if (s.n !== prev.n) ev.push(s.n); prev = s; if (s.pad) break; }
    assert.equal(prev.n, 1);
    assert.ok(prev.pad, 'the third pad to free is yours');
    // someone further back (ahead 3) waits longer
    assert.ok(queueStatus(key, load, { ...q, ahead: 3 }, MT).wait > s0.wait);
  } finally { setPadsFull(null); }
});

test('a clearance you do not use lapses; one you dock on does not; a launch frees the pad', () => {
  const sc = scene();
  at(sc, 0);
  const c = ship(sc, 'kestrel');
  assert.match(requestDocking(sc, c), /cleared for pad/);
  const n = c.dock;
  assert.ok(c.clearUntil > padTime(sc) && c.clearUntil - padTime(sc) <= CLEAR_S + 1);
  at(sc, CLEAR_S - 5);
  assert.equal(padStep(sc, c), null, 'still yours');
  assert.equal(c.dock, n);
  at(sc, CLEAR_S + 2);
  const r = padStep(sc, c);
  assert.equal(r.kind, 'expired');
  assert.match(r.text, new RegExp(`pad ${n} has lapsed`));
  assert.equal(c.dock, null);
  // docked: it never lapses
  const d = ship(sc, 'kestrel'); at(sc, 0); requestDocking(sc, d);
  placeOnPad(sc, d, d.dock);
  at(sc, 5 * CLEAR_S);
  assert.equal(padStep(sc, d), null);
  assert.equal(d.mode, 'docked');
  assert.equal(d.dock != null, true);
  // launching frees it: the board remembers it was yours until then
  d.throttle = 0.1;
  flyStep(sc, d, { ...I, launch: true }, 0.05);
  assert.equal(d.dock, null);
  assert.ok(d.padRel && d.padRel.pad === PADS[d.padRel.pad - 1].n);
  assert.ok(padHeld(d).some((h) => h.pad === d.padRel.pad));
});

test('the station\'s pads hold across a save and a load: the same ships, the same clearance, the same queue', () => {
  const sc = scene(), c = ship(sc, 'kestrel');
  const mt0 = MT, t = 321.5;
  const sc1 = systemScene(sc.seed, sc.sys.id, data.space, mt0 + t); sc1.t = t;
  const before = trafficAt(sc1, t).map((n) => `${n.id}:${n.phase}:${n.pad}`).sort();
  assert.ok(before.length > 0);
  c.fr = { kind: 'station' }; c.p = [0, 0, 0.1];
  at(sc1, t);
  const mk = (ship2) => ({ seed: sc.seed, scene: sc1, systemId: sc.sys.id, mt0, t, ship: ship2, skiff: null, rover: null, suit: null, target: 'station', views: { ship: 'bridge' }, comms: [], traffic: [], phases: {}, at: null, fighters: [], beams: [], booms: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, loot: [], wlead: 0 });
  c.mode = 'normal'; c.dock = 6; c.dockT = mt0 + t; c.clearUntil = mt0 + t + CLEAR_S; c.queue = null;
  Object.assign(c, { fuel: 1, hull: 1, shield: 1, cap: 1, lastHit: -99 });
  const o = JSON.parse(JSON.stringify(packSession(mk(c))));
  setPadsFull(null);
  const s = unpackSession(o, data.space);
  const after = trafficAt(s.scene, s.t).map((n) => `${n.id}:${n.phase}:${n.pad}`).sort();
  assert.deepEqual(after, before, 'loading flips no pad');
  assert.equal(s.ship.dock, 6);
  assert.equal(s.ship.clearUntil, mt0 + t + CLEAR_S);
  assert.deepEqual(padHeld(s.ship), padHeld(c), 'the pad you held is still yours');
  // a docked ship's pad stays valid, and a visitor never takes it
  const docked = ship(sc, 'kestrel'); placeOnPad(sc1, docked, 9); Object.assign(docked, { fuel: 1, hull: 1, shield: 1, cap: 1, lastHit: -99 });
  const s2 = unpackSession(JSON.parse(JSON.stringify(packSession(mk(docked)))), data.space);
  assert.equal(s2.ship.mode, 'docked'); assert.equal(s2.ship.dock, 9);
  for (let dt = 0; dt < 3000; dt += 40) assert.ok(!trafficAt({ ...s2.scene, t: s2.t + dt, mt: mt0 + t + dt }, s2.t + dt, padHeld(s2.ship)).some((n) => n.pad === 9));
  // a save from before (a clearance with no timer, a GUEST pad): kept as it was
  const old = JSON.parse(JSON.stringify(o)); delete old.ship.clearUntil; delete old.ship.dockT;
  const s3 = unpackSession(old, data.space);
  assert.equal(s3.ship.dock, 6);
  assert.equal(padStep(s3.scene, s3.ship), null, 'no timer: it stays');
  // the queue state travels too
  const q = ship(sc, 'kestrel'); q.queue = { size: 'M', since: mt0 + t, ahead: 1, n: 2, wait: 99 };
  assert.deepEqual(unpackSession(JSON.parse(JSON.stringify(packSession(mk(Object.assign(q, { fuel: 1, hull: 1, shield: 1, cap: 1, lastHit: -99 }))))), data.space).ship.queue, q.queue);
});

for (let face = 0; face < 8; face++) {
  test(`the docking computer flies in to a pad on face ${face}${face === 2 ? ' (the ceiling)' : face === 6 ? ' (the floor)' : ''}, sets down on it, and the pad hologram shows it`, async () => {
    const sc = scene(), st = sc.station, fr0 = stationFrame(st, 0);
    const pad = PADS.find((p) => p.face === face && p.size === 'L'), key = padKey(sc);
    at(sc, 0);
    // the pad has to be free of visitors for the flight: a clearance given by the board
    const c = makeCraft('ship', [0, 0, 0], v3.add(v3.mul(st.axis, -1), [0.2, 0.1, 0]), [0.3, 0.5, 0.8], { kind: 'body', id: st.host });
    c.p = v3.sub(v3.add(st.c, v3.add(v3.mul(st.axis, 6), v3.mul(fr0.u, 0.3))), sc.byId[st.host].c);
    c.dock = pad.n; c.dockT = padTime(sc); c.clearUntil = c.dockT + CLEAR_S * 20;
    assert.ok(Math.abs(Math.hypot(pad.up[1], pad.up[2]) - 1) < 1e-9);
    let hits = 0, shown = false;
    for (let i = 0; i < 60000 && c.mode !== 'docked'; i++) {
      sc.t += 0.05; sc.mt = MT + sc.t;
      const ap = dockingStep(sc, c, 0.05);
      flyStep(sc, c, ap ? ap.input : I, 0.05);
      if (c.shake === 0.5) hits++;
      if (!shown && c.fr.kind === 'station') { const pv = padView(sc, c); if (pv && pv.n === pad.n && pv.dist < 500) shown = true; }
    }
    assert.equal(c.mode, 'docked', c.msg);
    assert.equal(c.dock, pad.n);
    assert.equal(hits, 0, 'never touched the station or a ship on its pad');
    assert.ok(shown, 'the pad was shown, held still in the radar\'s place, as you came to it');
    // docked: the roll to the pad's up (a ceiling's is down)
    assert.ok(v3.dot(c.u, pad.up) > 0.99, `up is the pad's up ${pad.up.map((x) => x.toFixed(2))}`);
    void key;
  });
}
