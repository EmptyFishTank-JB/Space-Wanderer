// Pads come in three sizes, rectangles down every face of the hangar, and
// every ship has a size class: it's given the smallest pad it fits, a pad too
// small turns it away, and the traffic keeps to pads of its own size.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, stationFrame, v3, PADS, PAD_SIZES, GUEST, STATION, sizeOf, fitsPad } from '../src/flight/world3d.js'; // (PARKED is gone: no ship is parked for good, every pad is a guest pad)
import { makeCraft, flyStep, requestDocking, craftSize, placeOnPad } from '../src/flight/craft.js';
import { dockingStep } from '../src/flight/autopilot.js';
import { SHIP_TYPES, shipSize } from '../src/flight/shiptypes.js';
import { CLASSES, visitsAt } from '../src/flight/traffic.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const scene = () => {
  const s = fresh('pads-tests');
  const sys = [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 250, data.space)].find((c) => stationIn(s.space.galaxySeed, c.id, data.space));
  return systemScene(s.space.galaxySeed, sys.id, data.space, 3e6);
};

test('every face has a large, two medium and two small pads, rectangles that fit it and keep apart', () => {
  const faceW = 2 * STATION.hangar.A * Math.tan(Math.PI / 8);
  for (let k = 0; k < 8; k++) {
    const on = PADS.filter((p) => p.face === k);
    assert.deepEqual(on.map((p) => p.size).sort(), ['L', 'M', 'M', 'S', 'S']);
    for (const p of on) {
      assert.equal(p.len, PAD_SIZES[p.size].len); assert.equal(p.wid, PAD_SIZES[p.size].wid);
      assert.ok(p.wid < faceW - 20 && p.c[0] - p.len / 2 > STATION.hangar.x[0] && p.c[0] + p.len / 2 < STATION.hangar.x[1] - 200, `pad ${p.n} on its face, clear of the tunnel's mouth`);
      for (const o of on) if (o !== p) assert.ok(Math.abs(o.c[0] - p.c[0]) >= (o.len + p.len) / 2 + 10, `pads ${p.n} and ${o.n} keep apart`);
    }
  }
});

test('every ship has a size class, and the pads it fits', () => {
  assert.equal(shipSize(SHIP_TYPES.survey), 'L');
  assert.equal(shipSize(SHIP_TYPES.kestrel), 'M');
  assert.equal(shipSize(SHIP_TYPES.courser), 'M');
  assert.equal(shipSize(SHIP_TYPES.linnet), 'S');
  const S = PADS.find((p) => p.size === 'S'), L = PADS.find((p) => p.size === 'L');
  assert.ok(fitsPad('S', L) && !fitsPad('L', S));
  // and the traffic's: each size has pads of its own to use, kept apart from yours and the parked ships'
  for (const c of CLASSES) assert.ok(['S', 'M', 'L'].includes(sizeOf(c.len, c.wid)), c.id);
  const sc = scene(), seen = new Set();
  for (let k = 0; k < 200; k++) for (const v of visitsAt(sc.sys.id, k * 400)) {
    const pad = PADS.find((p) => p.n === v.pad);
    assert.ok(fitsPad(sizeOf(v.cls.len, v.cls.wid), pad), `${v.cls.id} on pad ${pad.n} (${pad.size})`);
    // (was: never your pads or a parked ship's: every pad is a guest pad now)
    seen.add(pad.size);
  }
  assert.deepEqual([...seen].sort(), ['L', 'M', 'S']);
});

test('you are given the smallest pad you fit, and a pad too small turns you away', () => {
  const sc = scene(), st = sc.station;
  for (const [id, want] of [['linnet', 'S'], ['kestrel', 'M'], ['survey', 'L']]) {
    const c = makeCraft('ship', v3.add(st.c, v3.mul(st.axis, 5)), v3.mul(st.axis, -1));
    c.type = id; c.spec = SHIP_TYPES[id].spec;
    assert.equal(craftSize(c), want);
    assert.match(requestDocking(sc, c), new RegExp(PAD_SIZES[want].name));
    assert.equal(PADS.find((p) => p.n === c.dock).size, want, `${id}: a ${PAD_SIZES[want].name} pad`);
  }
  // the survey ship, gear down and level, over a small pad that's been given to it: it doesn't set down
  const small = PADS.find((p) => p.size === 'S' && GUEST.includes(p.n));
  const c = makeCraft('ship', [0, 0, 0]);
  placeOnPad(sc, c, small.n);
  c.mode = 'normal'; c.dock = small.n; c.gear = true; c.v = v3.mul(small.up, -0.002);
  for (let i = 0; i < 20; i++) flyStep(sc, c, I, 0.05);
  assert.notEqual(c.mode, 'docked');
  assert.match(c.msg, /too small/);
});

test('the docking computer sets a Linnet down on its small pad', () => {
  const sc = scene(), st = sc.station, fr0 = stationFrame(st, 0);
  const c = makeCraft('ship', [0, 0, 0], v3.add(v3.mul(st.axis, -1), [0.2, 0.1, 0]), [0.3, 0.5, 0.8], { kind: 'body', id: st.host });
  c.type = 'linnet'; c.spec = SHIP_TYPES.linnet.spec;
  c.p = v3.sub(v3.add(st.c, v3.add(v3.mul(st.axis, 6), v3.mul(fr0.u, 0.3))), sc.byId[st.host].c);
  assert.match(requestDocking(sc, c), /small/);
  let hits = 0;
  for (let i = 0; i < 40000 && c.mode !== 'docked'; i++) { sc.t += 0.05; const ap = dockingStep(sc, c, 0.05); flyStep(sc, c, ap ? ap.input : I, 0.05); if (c.shake === 0.5) hits++; }
  assert.equal(c.mode, 'docked', c.msg);
  assert.equal(hits, 0);
});

test('a clearance for a pad the ship doesn\'t fit (kept from another ship, or from before the pads had sizes) is given up for one it fits', async () => {
  const { fitsOwnPad, padFor } = await import('../src/flight/craft.js');
  const sc = scene(), st = sc.station;
  const c = makeCraft('ship', v3.add(st.c, v3.mul(st.axis, 5)), v3.mul(st.axis, -1));
  c.type = 'kestrel'; c.spec = SHIP_TYPES.kestrel.spec;
  const small = PADS.find((p) => p.size === 'S' && GUEST.includes(p.n));
  c.dock = small.n;
  assert.equal(fitsOwnPad(c), false);
  assert.match(requestDocking(sc, c), /medium/);
  assert.equal(PADS.find((p) => p.n === c.dock).size, 'M');
  assert.ok(fitsOwnPad(c));
  // asked again with a pad it fits: kept
  const n = c.dock;
  assert.match(requestDocking(sc, c), /Already cleared/);
  assert.equal(c.dock, n);
  // the pad a station would give it
  assert.equal(padFor(sc, c).size, 'M');
  // over a small pad that isn't its own, it's told which is
  const d = makeCraft('ship', [0, 0, 0]);
  d.type = 'kestrel'; d.spec = SHIP_TYPES.kestrel.spec;
  placeOnPad(sc, d, small.n);
  d.mode = 'normal'; d.dock = n; d.gear = true; d.v = v3.mul(small.up, -0.002);
  for (let i = 0; i < 20; i++) flyStep(sc, d, I, 0.05);
  assert.match(d.msg, new RegExp(`yours is pad ${n}`));
});
