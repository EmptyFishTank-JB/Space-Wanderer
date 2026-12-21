// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// The safe drop at a station: within DROP_KM and slow enough, you drop right where you are (never inside the
// station's structure), facing it; farther out it's an ordinary drop; and gravity drive won't carry you into it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep, toWorld, fromWorld, DROP_KM, SAFE_DROP_KMS, safeDropMin } from '../src/flight/craft.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
function stationSystem() {
  const s = fresh('safe-drop-tests');
  let id = s.space.systemId;
  if (!stationIn(s.space.galaxySeed, id, data.space)) for (const c of neighbors(s.space.galaxySeed, s.space.pos, 150, data.space)) if (stationIn(s.space.galaxySeed, c.id, data.space)) { id = c.id; break; }
  return systemScene(s.space.galaxySeed, id, data.space, 2e6);
}
// a ship in gravitational cruise `km` out from the station along `dir`, its nose on the station, at `kms`
function cruising(sc, km, dir, kms) {
  const st = sc.station, P = v3.add(st.c, v3.mul(dir, km));
  const c = makeCraft('ship', P, v3.mul(dir, -1));
  c.mode = 'gravity'; c.sc = kms; c.throttle = 0.5;
  return c;
}
const distTo = (sc, c) => v3.len(v3.sub(toWorld(sc, c.fr, c.p), sc.station.c));

test('a safe drop leaves you at the distance you dropped from, facing the station', () => {
  const sc = stationSystem(), st = sc.station;
  for (const [km, dir] of [[18, st.axis], [11, v3.mul(st.axis, -1)]]) {
    const c = cruising(sc, km, dir, 3);
    flyStep(sc, c, { ...I, sc: true }, 0.1);
    assert.equal(c.mode, 'normal');
    const d = distTo(sc, c);
    assert.ok(Math.abs(d - km) < 0.1, `${km} km out: dropped at ${d.toFixed(2)} km`);
    const toSt = v3.norm(v3.sub(st.c, toWorld(sc, c.fr, c.p))), nose = v3.norm(v3.sub(toWorld(sc, c.fr, v3.add(c.p, c.f)), toWorld(sc, c.fr, c.p)));
    assert.ok(v3.dot(toSt, nose) > 0.99, 'facing it');
    assert.match(c.msg, new RegExp(`${km}\\.0 km from`));
  }
  assert.ok(DROP_KM <= 30 && SAFE_DROP_KMS <= 20, 'the window is near the station, not hundreds of km out');
});

test('outside the window it is an ordinary drop, not a safe one', () => {
  const sc = stationSystem(), st = sc.station;
  const far = cruising(sc, DROP_KM * 4, st.axis, 5);
  flyStep(sc, far, { ...I, sc: true }, 0.1);
  assert.equal(far.mode, 'normal');
  assert.doesNotMatch(far.msg, /from /);
  const fast = cruising(sc, DROP_KM * 0.8, st.axis, SAFE_DROP_KMS * 3);
  flyStep(sc, fast, { ...I, sc: true }, 0.1);
  assert.doesNotMatch(fast.msg, /km from/);
});

test('gravity drive slows near the station and drops you clear of it rather than through it', () => {
  const sc = stationSystem(), st = sc.station;
  const c = cruising(sc, 60, st.axis, 20);
  c.throttle = 1;
  let minSc = Infinity, inWindow = 0;
  for (let i = 0; i < 3000 && c.mode === 'gravity'; i++) {
    // keep the nose on the station
    const W = toWorld(sc, c.fr, c.p), q = fromWorld(sc, c.fr, v3.add(W, v3.norm(v3.sub(st.c, W))));
    c.f = v3.norm(v3.sub(q, c.p));
    flyStep(sc, c, I, 0.1);
    const d = distTo(sc, c);
    if (c.mode === 'gravity' && d < DROP_KM && c.sc < SAFE_DROP_KMS) inWindow += 0.1;
    minSc = Math.min(minSc, c.sc || minSc);
  }
  assert.equal(c.mode, 'normal', 'dropped out on its own');
  const d = distTo(sc, c);
  assert.ok(d >= safeDropMin(st) - 0.05 && d < safeDropMin(st) + 1, `clear of the station (${d.toFixed(2)} km)`);
  assert.ok(inWindow > 2, `seconds in the window to press the drop (${inWindow.toFixed(1)} s)`);
});
