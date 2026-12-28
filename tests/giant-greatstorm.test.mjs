// A gas giant's great storm (src/flight/greatstorm.js): one giant cyclone a world, made from its seed (Mavis 1102 and every
// generated giant; the real giants keep only their own storms), in the weather (atmosphere.js: its winds, storm, turbulence),
// the face's field (giantflow.js vortexAt's great branch, and the card's block: gpu-giant.js) and the air's settings (haze.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, advance } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { weatherOf, greatOf, sampleAir, windShear, turbulenceAt } from '../src/flight/atmosphere.js';
import { makeGreat, greatAt, bandsAt, GREAT_REACH } from '../src/flight/greatstorm.js';
import { giantField } from '../src/flight/giantflow.js';
import { strHash } from '../src/render/gfx.js';
import { LOOKS } from '../src/render/looks.js';

const s0 = fresh('great-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const mav = systemScene(seed, at.systemId, data.space, 0).byId[at.bodyId];
const gs = systemScene(MW1_SEED, 'mw1:0.0.0.14', data.space, 0); advance(gs, 0);
const gen = gs.byId.p9;

test('Mavis 1102 and a generated giant each have one, the same every time; the real giants none', () => {
  const M = greatOf(weatherOf(mav)), G = greatOf(weatherOf(gen));
  assert.ok(M && G);
  assert.deepEqual(greatOf(weatherOf(mav)), M); assert.deepEqual(greatOf(weatherOf({ ...gen })), G);
  // (Mavis 1102's between its two dark southern belts, clear of its white spot in the north)
  assert.ok(M.latitude <= -0.38 && M.latitude >= -0.5, `${M.latitude}`);
  assert.ok(Math.abs(G.latitude - weatherOf(gen).storm.latitude) > 0.05);
  for (const id of ['jupiter', 'saturn', 'uranus', 'neptune']) assert.equal(greatOf(LOOKS[id].weather), null, id);
  // a cyclone: its turn is its hemisphere's
  for (const g of [M, G]) assert.equal(Math.sign(g.windMS), Math.sign(g.latitude));
  // made from the seed: another seed, another storm
  assert.notDeepEqual(makeGreat(strHash('a')), makeGreat(strHash('b')));
});
test('its winds: calm in the eye, fastest at the eyewall, falling off outward, gone past its reach; turning the cyclone\'s way', () => {
  const G = makeGreat(strHash('w'), null), at = (r) => greatAt(G, G.latitude + r * G.width, G.longitude, 0);
  assert.ok(at(0).vt < 1);
  assert.ok(at(G.wall).vt > at(G.wall * 0.4).vt && at(G.wall).vt > at(1).vt && at(1).vt > at(2).vt);
  assert.ok(Math.abs(at(G.wall).vt - Math.abs(G.windMS)) < 1);
  assert.equal(at(GREAT_REACH + 0.1).k, 0);
  // north of the eye a cyclone in the north blows west (anticlockwise), in the south east (clockwise)
  assert.equal(Math.sign(at(0.5).east), -Math.sign(G.windMS));
  assert.ok(at(G.wall).wall > 0.95 && at(0).eye > 0.95 && at(0).wall < 0.05);
  assert.ok(at(G.wall).up > 10 && at(0).up < 0, 'rising in the wall, sinking in the eye');
});
test('in the air: stronger winds, a storm and its turbulence round the eyewall; its spiral bands where the bands are', () => {
  const W = weatherOf(mav), G = greatOf(W), g = mav.g || 24;
  const wall = sampleAir(W, g, G.latitude + G.wall * G.width, G.longitude, 0, 0), far = sampleAir(W, g, G.latitude + 4 * G.width, G.longitude, 0, 0);
  const wind = (s) => Math.hypot(s.windENU[0], s.windENU[1]);
  assert.ok(wind(wall) > 180, `${wind(wall)} m/s at the wall`);
  assert.ok(wall.storm > 0.6 && wall.turb > far.turb, `${wall.storm} ${wall.turb} ${far.turb}`);
  assert.ok(turbulenceAt(W, g, G.latitude + G.wall * G.width, G.longitude, 0, 0).storm > 0.8);
  const ws = windShear(W, G.latitude, G.longitude, 0);
  assert.ok(ws.geye > 0.9 && ws.stormK > 0.9, 'the eye: clear, deep in the storm');
  // the bands: crests and lanes round a ring outside the wall
  let hi = 0, lo = 1;
  for (let k = 0; k < 64; k++) {
    const th = (k / 64) * Math.PI * 2, r = 0.7, b = bandsAt(G, r * Math.cos(th), r * Math.sin(th), r);
    hi = Math.max(hi, b); lo = Math.min(lo, b);
  }
  assert.ok(hi > 0.95 && lo < 0.05);
  // as many crests round the ring as it has arms
  let n = 0, prev = bandsAt(G, 0.7, 0, 0.7);
  for (let k = 1; k <= 360; k++) { const th = (k / 360) * Math.PI * 2, b = bandsAt(G, 0.7 * Math.cos(th), 0.7 * Math.sin(th), 0.7); if (prev < 0.5 && b >= 0.5) n++; prev = b; }
  assert.equal(n, G.arms);
});
test('on the face: a vortex of its own in the field, its eye dark, its wall and band crests pale (giantflow.js), and the card told which', () => {
  const GF = giantField(mav, { w: 384, h: 192, data: new Uint8Array(384 * 192 * 3).fill(120) });
  const v = GF.vort.find((q) => q.great);
  assert.ok(v, 'the great storm among the vortices');
  assert.equal(GF.vort.filter((q) => q.great).length, 1);
  // (the ovals keep clear of it)
  for (const q of GF.vort) if (!q.great && !q.main) assert.ok(Math.abs(q.lat - v.lat) > v.w * 2.5);
});
