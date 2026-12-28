// A giant's air, from its review: a hull in it is lit as the air round it is (haze.js GiantAir.lightAt, render.js
// model): the star's full light in the clear air over the decks, and under them only the light scattered round in
// the cloud, brighter from above, so it sits in the gloom rather than glowing in it, and still reads as a shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GiantAir } from '../src/flight/haze.js';

const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
const sun = v3.norm(v3.mul(b.c, -1)), up0 = v3.norm(v3.add(sun, [0, 0, 0.2])), east0 = v3.norm(v3.cross(up0, [0, 0, 1]));
const lum = (c) => 0.3 * c[0] + 0.5 * c[1] + 0.2 * c[2];

/** A ship alt km over the sunward side, flying east, seen from 70 m behind it and a little above: its pixels and the air's behind them. */
function hullAt(alt) {
  const p = v3.add(b.c, v3.mul(up0, b.R + alt)), f = east0, u = up0, r = v3.norm(v3.cross(f, u));
  const cam = { p: v3.add(p, v3.add(v3.mul(f, -0.07), v3.mul(u, 0.017))), f, r, u };
  const shot = (models) => { const Rn = new SpaceRenderer(); Rn.render(null, { scene, cam, t: 10, models, orbits: false }, 1); return Rn; };
  const A = shot([{ mesh: 'courser', p, f, r, u, fit: {} }]), B = shot([]);
  const hull = [], air = [];
  for (let k = 0; k < A.R.color.length; k++) {
    if (A.R.color[k] === B.R.color[k]) continue;
    const a = A.R.color[k], c = B.R.color[k];
    hull.push([a & 255, (a >>> 8) & 255, (a >>> 16) & 255]); air.push([c & 255, (c >>> 8) & 255, (c >>> 16) & 255]);
  }
  hull.sort((x, y) => lum(y) - lum(x));
  const mean = (a) => [0, 1, 2].map((i) => a.reduce((q, c) => q + c[i], 0) / a.length);
  return { n: hull.length, top: mean(hull.slice(0, hull.length >> 2)), low: mean(hull.slice(-(hull.length >> 2))), hull: mean(hull), air: mean(air), eye: A.medium.eye };
}

test('in the clear air over the decks the hull has the star\'s full light, as it would with no air round it', () => {
  const lit = hullAt(10), lightAt = GiantAir.prototype.lightAt;
  GiantAir.prototype.lightAt = () => ({ sig: 0, light: [0, 0, 0], sunT: 1 });
  let bare;
  try { bare = hullAt(10); } finally { GiantAir.prototype.lightAt = lightAt; }
  assert.ok(lit.n > 500, `the hull seen: ${lit.n} px`);
  for (let c = 0; c < 3; c++) assert.ok(Math.abs(lit.top[c] - bare.top[c]) <= 3, `its lit faces: ${lit.top.map(Math.round)} against ${bare.top.map(Math.round)}`);
});

test('under the decks the hull is lit by the gloom, not the star: dim as the air, and still a shape in it', () => {
  for (const alt of [-30, -56]) { // (-40 to -56: deck layout 2 (docs/giant-scale/) put the lower deck's base at -41 km; -56 is under it, as -40 was under layout 1's)
    const h = hullAt(alt), eyeL = lum(h.eye.light);
    assert.ok(h.eye.sunT < 0.01, `${alt} km: no starlight gets down here (${h.eye.sunT})`);
    // (lit by the full star, its faces were 2-3 times as bright as the air's own light: (150, 144, 126) at -40 km)
    assert.ok(lum(h.top) < 1.5 * eyeL + 10, `${alt} km: its brightest faces ${h.top.map(Math.round)} against the air's light ${h.eye.light.map(Math.round)}`);
    assert.ok(lum(h.top) > 0.4 * eyeL, `${alt} km: not black: ${h.top.map(Math.round)}`);
    // a shape: lit from above more than below, and apart from the air behind it
    assert.ok(lum(h.top) - lum(h.low) > 10, `${alt} km: top ${h.top.map(Math.round)}, underside ${h.low.map(Math.round)}`);
    assert.ok(Math.abs(lum(h.hull) - lum(h.air)) > 6 || lum(h.top) - lum(h.air) > 6, `${alt} km: the hull ${h.hull.map(Math.round)} against the air ${h.air.map(Math.round)}`);
  }
});
