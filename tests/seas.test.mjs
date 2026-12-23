// The seas of an earth-like world: flat water at sea level that the ship can't
// land on, and the rover and the suit stop at the water's edge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, relief, wetAt, SEA_H } from '../src/flight/world3d.js';
import { makeCraft, flyStep, placeOnGround, waterDepthM } from '../src/flight/craft.js';
import { getSystem } from '../src/space/system.js';
import { TEX_W } from '../src/render/celestial.js';
import { neighbors } from '../src/space/galaxy.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
/** A system with a landable earth-like world, and that world. */
function seaWorld() {
  const s = fresh('seas-tests'), seed = s.space.galaxySeed;
  for (const c of [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 250, data.space)]) {
    const e = getSystem(seed, c.id, data.space).bodies.find((b) => b.type === 'earth_like' && b.landable);
    if (!e) continue;
    const sc = systemScene(seed, c.id, data.space, 3e6), b = sc.byId[e.id];
    if (b && b.seas) return { sc, b };
  }
  throw new Error('no earth-like world near');
}
/** Spots on it: wet ones and dry ones, and a shore (a dry spot with the water about 12 m on along `toward`). */
function spots(b) {
  const wet = [], dry = [];
  for (let k = 0; k < 4000 && (wet.length < 20 || dry.length < 20); k++) {
    const d = v3.norm([Math.sin(k * 1.7), Math.cos(k * 2.3), Math.sin(k * 0.7 + 1)]);
    (wetAt(b, d) ? wet : dry).push(d);
  }
  // from a wet spot, step away until the ground is dry: that's the shore
  let shore = null, toward = null;
  for (const w of wet) {
    const t = v3.norm(v3.cross(w, [0, 0, 1]));
    const at = (a) => v3.norm(v3.add(v3.mul(w, Math.cos(a)), v3.mul(t, Math.sin(a)))); // a (rad) on along t
    const coarse = (Math.PI * 2) / TEX_W / 4;
    let a = 0;
    while (a < Math.PI && wetAt(b, at(a))) a += coarse;
    if (a >= Math.PI) continue;
    // and the edge itself, to a meter or so
    let lo = a - coarse, hi = a;
    while ((hi - lo) * b.R > 0.001) { const m = (lo + hi) / 2; if (wetAt(b, at(m))) lo = m; else hi = m; }
    const s = hi + 0.012 / b.R;
    shore = at(s); toward = v3.sub(v3.mul(w, Math.sin(s)), v3.mul(t, Math.cos(s))); // back along the circle, to the water
    break;
  }
  return { wet, dry, shore, toward };
}

test('an earth-like world\'s seas lie flat at sea level, its land above them', () => {
  const { b } = seaWorld(), { wet, dry } = spots(b);
  assert.ok(wet.length > 5 && dry.length > 5, 'both water and land');
  const flat = (n) => !(b.flats || []).some((f) => Math.acos(Math.min(1, v3.dot(n, f.n))) * b.R < f.r * 2.4);
  for (const n of wet.filter(flat)) assert.equal(relief(b, n), SEA_H);
  for (const n of dry.filter(flat)) assert.ok(relief(b, n) >= SEA_H + 0.004 - 1e-12, 'the land stands above the water');
});

test('the ship comes down on land, never on the sea', () => {
  const { sc, b } = seaWorld(), { wet, dry } = spots(b);
  const down = (n) => {
    const c = makeCraft('ship', [0, 0, 0]);
    placeOnGround(sc, c, b.id, n, [0, 0, 1]);
    c.mode = 'normal'; c.gear = true; c.p = v3.mul(v3.norm(c.p), v3.len(c.p) + 0.05);
    for (let i = 0; i < 600 && c.mode !== 'landed'; i++) flyStep(sc, c, { ...I, up: -1 }, 0.05);
    return c;
  };
  const sea = down(wet[0]);
  assert.notEqual(sea.mode, 'landed');
  assert.match(sea.msg || '', /no landing on the sea/);
  assert.equal(down(dry.find((n) => relief(b, n) < 0.3) || dry[0]).mode, 'landed');
});

test('the rover and the suit stop at the water\'s edge', () => {
  const { sc, b } = seaWorld(), { shore, toward } = spots(b);
  assert.ok(shore, 'a shore');
  const rover = makeCraft('rover', [0, 0, 0]);
  placeOnGround(sc, rover, b.id, shore, toward);
  rover.throttle = 1;
  for (let i = 0; i < 400; i++) { flyStep(sc, rover, { ...I }, 0.05); assert.ok(waterDepthM(b, v3.norm(rover.p)) <= 1.45, 'never deeper than it wades'); } // (the Beetle wades the shallows now, 1.2 m, and stops there: it stopped at the edge before)
  assert.equal(rover.speedRover, 0, 'stopped');
  assert.match(rover.msg || '', /Too deep/); // (the message for the wade limit)
  const suit = makeCraft('suit', [0, 0, 0]);
  placeOnGround(sc, suit, b.id, shore, toward);
  for (let i = 0; i < 600; i++) { flyStep(sc, suit, { ...I, fwd: 1, run: true }, 0.02); assert.ok(!wetAt(b, v3.norm(suit.p)), 'no wading'); }
  assert.match(suit.msg || '', /too deep to wade/);
});
