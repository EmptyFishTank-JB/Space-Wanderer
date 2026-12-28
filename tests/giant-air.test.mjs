// A giant's air close up as a medium (src/flight/haze.js, render.js giantAir and airOver): what's in it fogged by the
// air between, never cut by a layer; how far you see by how thick the air is; the gas drifting with the camera still;
// specks of it in cloud and none in clear air; the painted sphere from orbit, the air faded in under it lower down.
// And the layers and their weather (atmosphere.js): each band running into the next with no step, the turbulence where
// the winds shear and in the storm, the storm's clouds towering, and the flight's buffeting from the same field.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3, atLatLon, fromBody } from '../src/flight/world3d.js';
import { SpaceRenderer, CLOUD_KM } from '../src/flight/render.js';
import { weatherOf, cloudBands, layersAt, deepSigma, turbulenceAt, sampleAir } from '../src/flight/atmosphere.js';
import { buffetOf } from '../src/flight/craft.js';

const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
const W = weatherOf(b), g = b.g || 24, B = cloudBands(W, g);
// (the camera's place, 0.2 up from the star's side in the old galaxy's Mavis 1102; 0.2 down in the Milky Way's: there the deck is as thick as the tests were written for)
const sun = v3.norm(v3.mul(b.c, -1)), up0 = v3.norm(v3.add(sun, [0, 0, -0.2])), east0 = v3.norm(v3.cross(up0, [0, 0, 1]));
/** A camera alt km over the 1-bar level on the sunward side, looking east and `look` up (or down). */
function camAt(alt, look = 0) {
  const f = v3.norm(v3.add(east0, v3.mul(up0, look))), r = v3.norm(v3.cross(f, up0)), u = v3.cross(r, f);
  return { p: v3.add(b.c, v3.mul(up0, b.R + alt)), f, r, u };
}
/** A camera alt km over a place (lat, lon: the world's own), looking straight down. */
function camOver(lat, lon, alt) {
  const n = fromBody(b, atLatLon(b, lat, lon)), e = v3.norm(v3.cross(n, [0, 0, 1])), f = v3.mul(n, -1);
  return { p: v3.add(b.c, v3.mul(n, b.R + alt)), f, r: e, u: v3.cross(e, f) };
}

test('nothing in the air is cut by a layer: a mesh is fogged by the air before it, more the farther, with no step', () => {
  // straight down from 14 km, a mesh pixel (all white, then all black) at every distance: what of it gets through
  const cam = { p: v3.add(b.c, v3.mul(up0, b.R + 14)), f: v3.mul(up0, -1), r: east0, u: v3.cross(east0, v3.mul(up0, -1)) };
  const Rn = new SpaceRenderer(), R = Rn.R, o = { cam, scene, t: 0 };
  Rn.giantAir(b, o);
  const c = (R.h >> 1) * R.w + (R.w >> 1);
  const seen = (km, px) => { R.color.fill(px); R.depth.fill(0); R.depth[c] = 1 / (km * 1000); Rn.airOver(o); return (R.color[c] >>> 8) & 255; };
  const through = [];
  for (let km = 0.5; km <= 24; km += 0.05) through.push([km, (seen(km, 0xffffffff) - seen(km, 0xff000000)) / 255]);
  // just past where the old deck's shell was (10 km over the 1-bar level, 4 km down): seen, not swallowed
  const past = through.find(([km]) => km > 4.04)[1];
  assert.ok(past > 0.9, `a mesh just past the old deck's height is still seen: ${past}`);
  let partial = 0;
  for (let i = 1; i < through.length; i++) {
    assert.ok(through[i][1] <= through[i - 1][1] + 0.01, `never clearer farther in: ${through[i - 1]} → ${through[i]}`);
    assert.ok(through[i - 1][1] - through[i][1] < 0.12, `no cut: 50 m on, ${through[i - 1]} → ${through[i]}`);
    if (through[i][1] > 0.1 && through[i][1] < 0.9) partial++;
  }
  assert.ok(partial >= 5, `half hidden over a stretch, not at a line (${partial} samples between)`);
  assert.ok(through[through.length - 1][1] < 0.1, `deep in the deck, gone: ${through[through.length - 1]}`);
});

test('how far you see goes by how thick the air is: far in the high haze and the clear air, a few hundred m in a deck', () => {
  const rows = [];
  for (const alt of [B.haze.mid, 20, B.trough.mid, B.low.mid, B.deck.mid]) {
    const Rn = new SpaceRenderer();
    Rn.giantAir(b, { cam: camAt(alt, 0), scene, t: 0 });
    const A = Rn.medium, t4 = [0, 0, 0, 0], n = A.nbx * A.nby;
    let T = 0;
    for (let k = 0; k < n; k++) T += A.along(k, 0.5, t4)[3];
    rows.push({ alt, sig: A.eye.sig, T: T / n, vis: 3 / Math.max(1e-4, A.eye.sig) });
  }
  rows.sort((p, q) => p.sig - q.sig);
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].T <= rows[i - 1].T + 0.02, `thicker air, less seen through it: ${JSON.stringify(rows)}`);
  const at = (alt) => rows.find((r) => r.alt === alt);
  assert.ok(at(B.haze.mid).vis > 40, `tens of km through the high haze: ${at(B.haze.mid).vis}`);
  assert.ok(at(B.deck.mid).vis < 2.5 && at(B.deck.mid).vis > 0.2, `a few hundred m to a couple of km in the deck: ${at(B.deck.mid).vis}`);
  assert.ok(at(B.deck.mid).T < 0.5 && at(B.haze.mid).T > 0.95);
});

test('the gas drifts on with the camera still: the clouds 2 s apart are not the same', () => {
  const shot = (t) => { const Rn = new SpaceRenderer(), R = Rn.R; R.color.fill(0xff000000); R.depth.fill(0); Rn.giantClouds(b, { cam: camAt(10, -0.4), scene, t }); return R.color.slice(); };
  const a = shot(10), c = shot(12), a2 = shot(10);
  let d = 0;
  for (let k = 0; k < a.length; k++) d += Math.abs((a[k] & 255) - (c[k] & 255)) + Math.abs(((a[k] >>> 8) & 255) - ((c[k] >>> 8) & 255));
  assert.ok(d / a.length / 2 > 1, `the cloud has moved: ${d / a.length / 2}`);
  assert.deepEqual(a, a2, 'the same at the same time');
});

test('specks of the air go by in cloud, none in clear air', () => {
  const changed = (alt) => {
    const Rn = new SpaceRenderer(), R = Rn.R, o = { cam: camAt(alt, 0), scene, t: 3, craft: { mode: 'normal' }, vel: [0, 0, 0] };
    R.color.fill(0xff000000); R.depth.fill(0);
    Rn.giantClouds(b, o);
    const before = R.color.slice();
    Rn.dust(o);
    let n = 0;
    for (let k = 0; k < before.length; k++) if (before[k] !== R.color[k]) n++;
    return { n, sig: Rn.medium.eye.sig };
  };
  const cloud = changed(B.deck.mid), clear = changed(20);
  assert.ok(cloud.sig > 1 && cloud.n > 10, `in the deck: ${JSON.stringify(cloud)}`);
  assert.ok(clear.sig < 0.01 && clear.n === 0, `in the clear air over it: ${JSON.stringify(clear)}`);
});

test('from orbit the painted sphere as before; the air faded in under it from 180 km below where it begins', () => {
  const frame = (alt) => { const Rn = new SpaceRenderer(); Rn.render(null, { cam: camAt(alt, -0.5), scene, t: 0 }, 1); return Rn.airFrame; };
  assert.equal(frame(CLOUD_KM + 100), null, 'over it, no air marched: the sphere drawn as it was');
  assert.ok(frame(CLOUD_KM - 10).fade > 0.95, 'just under, the sphere still nearly all of it');
  const mid = frame(CLOUD_KM - 90).fade;
  assert.ok(mid > 0.2 && mid < 0.8, `half way, both: ${mid}`);
  assert.equal(frame(CLOUD_KM - 200).fade, 0, 'lower, the air alone');
});

test('the bands run into each other: thickness by height with no step, and no empty slab between the decks', () => {
  const sig = (h) => { const L = layersAt(B, h); return B.deck.sigma * L.deck + B.low.sigma * L.low + B.haze.sigma * L.haze + B.trough.sigma * L.trough + deepSigma(B.deep, h); };
  let peak = 0, step = 0, floor = Infinity;
  for (let h = -80; h <= 70; h += 0.01) {
    const a = sig(h), c = sig(h + 0.01);
    peak = Math.max(peak, a); step = Math.max(step, Math.abs(c - a));
    if (h > B.low.mid && h < B.deck.mid) floor = Math.min(floor, a);
  }
  assert.ok(step < peak * 0.005, `no step anywhere: ${step} a 10 m against a peak of ${peak}`);
  assert.ok(floor > 0.02, `the trough's haze between the decks: at least ${floor} a km`); // (0.05 to 0.02: deck layout 2 spaces the decks by pressure with thin haze between, the owner's direction: docs/giant-scale/)
  // the deck's middle densest, thinning above and below it
  assert.ok(sig(B.deck.mid) > sig(B.deck.mid + 5) && sig(B.deck.mid + 5) > sig(B.deck.mid + 9));
  assert.ok(sig(B.deck.mid) > sig(B.deck.mid - 7) && sig(B.deck.mid - 7) > sig(B.deck.mid - 12));
});

test('the cloud tops are ragged, and the storm\'s tower over everything else\'s round a clearer eye', () => {
  const tops = (lat, lon, alt = 70) => {
    const Rn = new SpaceRenderer();
    Rn.giantAir(b, { cam: camOver(lat, lon, alt), scene, t: 0 });
    const A = Rn.medium, hs = [];
    for (let j = Math.floor(A.nby / 3); j < (2 * A.nby) / 3; j++) for (let i = Math.floor(A.nbx / 3); i < (2 * A.nbx) / 3; i++) { const h = A.half[j * A.nbx + i]; if (h > 0) hs.push(alt - h); }
    hs.sort((x, y) => x - y);
    return { mean: hs.reduce((q, x) => q + x, 0) / hs.length, p10: hs[Math.floor(hs.length * 0.1)], p90: hs[Math.floor(hs.length * 0.9)] };
  };
  const S = W.storm, wall = tops(S.latitude - 0.71 * S.width, S.longitude), away = tops(S.latitude - 4 * S.width, S.longitude), eye = tops(S.latitude, S.longitude);
  assert.ok(away.p90 - away.p10 > 2, `higher here, lower there: ${JSON.stringify(away)}`);
  assert.ok(wall.mean > away.mean + 8, `the storm's clouds tower: ${JSON.stringify(wall)} against ${JSON.stringify(away)}`);
  assert.ok(wall.p90 > B.deck.mid + B.deck.up + 8, `toward the high haze: ${wall.p90}`);
  assert.ok(eye.mean < wall.mean - 10 && eye.mean < away.mean + 1, `the eye clearer than its wall: ${JSON.stringify(eye)}`);
});

test('turbulence where the winds shear: the decks\' tops and a jet\'s edges over its middle, a storm over calm air', () => {
  const j = W.jets[0], lon = 1, mid = B.deck.mid;
  const t = (lat, alt, mt = 0) => turbulenceAt(W, g, lat, lon, alt, mt).turb;
  assert.ok(t(j.latitude + j.width / Math.SQRT2, mid) > t(j.latitude, mid) + 0.2, 'a jet\'s edge rougher than its middle');
  assert.ok(t(j.latitude, mid + B.deck.up) > t(j.latitude, mid) + 0.3, 'the deck\'s top rougher than its body');
  const S = W.storm, sl = S.longitude;
  const wall = turbulenceAt(W, g, S.latitude - 0.71 * S.width, sl, mid, 0).turb, out = turbulenceAt(W, g, S.latitude - 4 * S.width, sl, mid, 0).turb;
  assert.ok(wall > 0.8 && wall > out + 0.5, `round the storm's eye: ${wall} against ${out}`);
  // pure: the same air, the same answer
  assert.deepEqual(turbulenceAt(W, g, 0.3, 2, -4, 100), turbulenceAt(W, g, 0.3, 2, -4, 100));
  assert.equal(sampleAir(W, g, 0.3, 2, -4, 100).turb, turbulenceAt(W, g, 0.3, 2, -4, 100).turb, 'the flight\'s air carries it');
});

test('the ship shakes where the air churns: more buffeting in a shear zone than in calm air at the same dynamic pressure', () => {
  const j = W.jets[0], S = W.storm, mid = B.deck.mid;
  const shear = sampleAir(W, g, j.latitude + j.width / Math.SQRT2, 1, mid, 0), calm = sampleAir(W, g, S.latitude - 4 * S.width, S.longitude, mid, 0);
  assert.ok(shear.turb > calm.turb + 0.4, `${shear.turb} against ${calm.turb}`);
  for (const q of [0, 2000, 15000]) assert.ok(buffetOf(shear, q) > buffetOf(calm, q) + 0.05, `at ${q} Pa: ${buffetOf(shear, q)} against ${buffetOf(calm, q)}`);
});
