// A giant's air, from its review: coming down from orbit, the painted sphere gives way to the air marched under it
// (render.js airOver, from 600 km to 420), and the air seen from over its haze has the sphere's colors (haze.js
// setRay: the decks' tops lit as the sphere is by the star's height, the high haze and the gas laid over them as the
// sphere has them), so the world doesn't drain to gray as it comes in: the same mean color at 421 km as at 610.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';

const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
const Ld = v3.norm(v3.mul(b.c, -1)), side = v3.norm(v3.cross(Ld, b.basis[2])), north = v3.norm(v3.cross(side, Ld));
/** alt km over where the star stands mu high (`off` round from the morning side), looking along the ground and 0.7 rad down. */
function cam(mu, alt, off) {
  const s = Math.sqrt(1 - mu * mu), n = v3.norm(v3.add(v3.add(v3.mul(Ld, mu), v3.mul(side, s * Math.cos(off))), v3.mul(north, s * Math.sin(off))));
  const toSun = v3.norm(v3.sub(Ld, v3.mul(n, v3.dot(Ld, n)))), fw = v3.norm(v3.cross(n, toSun));
  const f = v3.norm(v3.add(v3.mul(fw, Math.cos(0.7)), v3.mul(n, -Math.sin(0.7)))), r = v3.norm(v3.cross(f, n));
  return { p: v3.add(b.c, v3.mul(n, b.R + alt)), f, r, u: v3.cross(r, f) };
}
function meanAt(mu, alt, off) {
  const Rn = new SpaceRenderer();
  Rn.render(null, { scene, cam: cam(mu, alt, off), t: 40, orbits: false }, 1);
  const C = Rn.R.color, m = [0, 0, 0];
  for (let k = 0; k < C.length; k++) { const p = C[k]; m[0] += p & 255; m[1] += (p >>> 8) & 255; m[2] += (p >>> 16) & 255; }
  return { mean: m.map((x) => x / C.length), air: !!Rn.airFrame };
}

test('coming down from orbit the world keeps its colors: at 421 km the air marched comes to what the painted sphere was at 610', () => {
  for (const mu of [0.15, 0.4, 0.75, 0.95]) for (const off of [0, 0.5]) {
    const hi = meanAt(mu, 610, off), mid = meanAt(mu, 500, off), lo = meanAt(mu, 421, off);
    assert.ok(!hi.air && lo.air, 'the sphere alone at 610 km, the air at 421');
    // (the air's own colors over its decks drained the red by 20-37 levels: (155, 71, 65) to (135, 73, 69) at 0.75)
    for (let c = 0; c < 3; c++) {
      assert.ok(Math.abs(lo.mean[c] - hi.mean[c]) <= 6, `sun ${mu}, ${off}: 421 km ${lo.mean.map(Math.round)} against 610 km ${hi.mean.map(Math.round)}`);
      assert.ok(Math.abs(mid.mean[c] - hi.mean[c]) <= 6, `sun ${mu}, ${off}: on the way, 500 km ${mid.mean.map(Math.round)} against ${hi.mean.map(Math.round)}`);
    }
  }
});
