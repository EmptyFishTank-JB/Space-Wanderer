// The sea (src/flight/sea.js, coast.js, sea-field.js, sea-draw.js): its waves as real water's are, with each world's own
// pull (the dispersion relation over depth, shoaling and breaking on Damian's reef, a swell and a wind sea the size of
// the wind, whitecaps from about Beaufort 4); one wave function that the picture and the flight both read; the picture
// with no step where Damian's ground becomes a mesh at 300 km and a glint that doesn't flicker as the camera turns;
// Damian's surveyed coast where its own map has its reef; contact riding the swell and climbing away from it; and all
// of it a function of the mission's clock alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, advance, v3, fromBody, toBody, wetAt, relief } from '../src/flight/world3d.js';
import { makeCraft, flyStep, ortho, SEA_HOLD, seaUnder } from '../src/flight/craft.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { bodyTexture, TEX_W, TEX_H } from '../src/render/celestial.js';
import { dispersionK, khOf, shoaling, windSea, whitecapCover, makeTrains, hsOf, seaState, seaSample, surfaceAt, anchorFor, coastWavesOf, WATER } from '../src/flight/sea.js';
import { SeaField } from '../src/flight/sea-field.js';
import { DAMIAN_COAST, coastFrame, coastToBody, bodyToCoast, coastBed } from '../src/flight/coast.js';

/** Damian 1020 in its system at mission time mt, with the sun low (15 degrees up over the coast) unless told otherwise. */
const LOW_SUN = 1058098.55;
function damian(mt = LOW_SUN) {
  const at = mavisAt(MW1_SEED, data.space), scene = systemScene(MW1_SEED, at.systemId, data.space, mt);
  advance(scene, mt);
  return { scene, b: scene.bodies.find((q) => q.b && q.b.authored === 'damian'), sky: null };
}
/** A camera h m over (x, y) m of the coast's frame, looking along rel rad from the sun's bearing, pitched by pitch. */
function camAt(b, x, y, h, rel = -0.56, pitch = -0.12) {
  const nB = coastToBody(b, x, y), F = coastFrame(b), up = nB;
  const east = v3.norm(v3.sub(F.e, v3.mul(up, v3.dot(F.e, up)))), north = v3.cross(up, east);
  const Lb = toBody(b, v3.norm(v3.mul(b.c, -1))); // (the sun, in the world's own frame)
  const az = Math.atan2(v3.dot(Lb, north), v3.dot(Lb, east)) + rel, hd = v3.add(v3.mul(east, Math.cos(az)), v3.mul(north, Math.sin(az)));
  const f = v3.norm(v3.add(v3.mul(hd, Math.cos(pitch)), v3.mul(up, Math.sin(pitch))));
  return { p: v3.add(b.c, fromBody(b, v3.mul(nB, b.R + h / 1000))), ...ortho(fromBody(b, f), fromBody(b, up)) };
}
const draw = (r, scene, cam, s = 1) => { r.render(null, { scene, sky: null, cam, t: 40, orbits: false }, s); return r.R; };
const luma = (R) => { const L = new Float32Array(R.w * R.h); for (let k = 0; k < L.length; k++) L[k] = 0.299 * R.bytes[k * 4] + 0.587 * R.bytes[k * 4 + 1] + 0.114 * R.bytes[k * 4 + 2]; return L; };

test('waves over depth: the dispersion relation with the world\'s own pull, deep water\'s limit, a wave never steeper than it can stand', () => {
  const g = 8.7398; // (Damian 1020's)
  for (const T of [4, 8, 11, 14]) {
    const w = (2 * Math.PI) / T;
    for (const h of [0.5, 2, 5, 20, 80, 400]) {
      const k = dispersionK(w, h, g);
      assert.ok(Math.abs(g * k * Math.tanh(k * h) - w * w) < 1e-9 * w * w, `ω² = g k tanh(k h): T ${T} s, h ${h} m`);
      assert.ok(Math.abs(khOf((w * w * h) / g) - k * h) < 1e-4 * Math.max(1, k * h), `the table's kh: T ${T}, h ${h}`);
    }
    const k0 = (w * w) / g;
    assert.equal(dispersionK(w, (8 * Math.PI) / k0, g), k0, 'deep water (h past half a wavelength twice over): k = ω²/g');
  }
  // the λ 168 m swell runs at 15.3 m/s on Damian and 16.2 on Earth (c = √(g λ / 2π)), its period 11.0 s and 10.4 s
  for (const [gg, c0, T0] of [[g, 15.3, 11.0], [9.81, 16.2, 10.4]]) {
    const k = (2 * Math.PI) / 168, c = Math.sqrt(gg / k);
    assert.ok(Math.abs(c - c0) < 0.05 && Math.abs(168 / c - T0) < 0.05, `g ${gg}: c ${c.toFixed(2)} T ${(168 / c).toFixed(2)}`);
  }
  // every train of every sea a world raises, Damian's coast and Blackwater's storm included: ak ≤ 0.44
  const { b } = damian();
  const A = anchorFor(b, coastToBody(b, 0, 0));
  for (const t of [...A.trains, ...(A.storm || [])]) {
    assert.ok(t.a * t.k <= 0.44, `${t.group} λ ${t.lam.toFixed(0)} m: ak ${(t.a * t.k).toFixed(3)}`);
    assert.ok(Math.abs(t.omega * t.omega - b.g * t.k) < 1e-9 * t.omega * t.omega, 'deep water\'s ω² = g k with the world\'s own g');
  }
});

test('the sea state: a wind sea the size of its wind (Pierson-Moskowitz, fetch-limited JONSWAP), whitecaps from about Beaufort 4', () => {
  for (const g of [8.7398, 9.81]) {
    for (const U of [7, 11, 20]) {
      const ws = windSea(U, 3000, g);
      assert.ok(Math.abs(ws.Hs / ((0.21 * U * U) / g) - 1) < 0.1, `fully developed Hs at ${U} m/s, g ${g}`);
      assert.ok(Math.abs(ws.Tp / ((2 * Math.PI * U) / (0.877 * g)) - 1) < 0.1, `its peak period`);
      const st = { U, dir: 0, whitecap: whitecapCover(U), wind: { ...ws, dir: 0 }, swell: { Hs: 0, Tp: 1, dir: 0 } };
      const wind = makeTrains(st, g, 7).filter((t) => t.group === 'wind');
      assert.ok(Math.abs(hsOf(wind) / ws.Hs - 1) < 0.1, `the trains carry it: ${hsOf(wind).toFixed(2)} m against ${ws.Hs.toFixed(2)}`);
    }
    // Blackwater's: 28 m/s over 70 km, fetch-limited (g Hs / U² = 1.6e-3 (g F / U²)^½)
    const U = 28, F = 70, ws = windSea(U, F, g), spm = (1.6e-3 * Math.sqrt((g * F * 1000) / (U * U)) * U * U) / g;
    assert.ok(Math.abs(ws.Hs / spm - 1) < 0.15, `fetch-limited: ${ws.Hs.toFixed(2)} m against ${spm.toFixed(2)}`);
  }
  // whitecaps: where a crest's downward pull passes 0.4 g, over a square kilometer for a minute, against Monahan's cover
  const share = (U) => {
    const g = 8.7398, st = { U, dir: 0.3, whitecap: whitecapCover(U), wind: { ...windSea(U, 3000, g), dir: 0.3 }, swell: { Hs: 0, Tp: 1, dir: 0 } };
    const T = makeTrains(st, g, 11);
    let n = 0, hit = 0;
    for (let s = 0; s < 60; s += 6) for (let y = 0; y < 1000; y += 7.3) for (let x = 0; x < 1000; x += 7.3) {
      let B = 0;
      for (const t of T) B += t.a * t.q * Math.sin(t.kx * x + t.ky * y - t.omega * s + t.phi);
      n++; if (B > WATER.breakB) hit++;
    }
    return hit / n;
  };
  for (const U of [8, 12, 20]) {
    const got = share(U), want = whitecapCover(U);
    assert.ok(got > want / 2 && got < want * 2, `U ${U} m/s: ${(got * 100).toFixed(2)}% white, Monahan ${(want * 100).toFixed(2)}%`);
  }
  assert.ok(share(4) < 0.002, 'a gentle breeze breaks almost nowhere');
  // Damian's trade winds over its coast: a Beaufort 4 sea with the westerlies' swell under it
  const { b } = damian(), st = seaState(b, coastToBody(b, 790, -690));
  assert.ok(st.U > 5 && st.U < 11 && st.beaufort >= 3 && st.beaufort <= 5, `the trades: ${st.U.toFixed(1)} m/s, Beaufort ${st.beaufort}`);
  assert.ok(st.swell.Hs > 1 && st.swell.Hs < 3.2 && st.swell.Tp > 10 && st.swell.Tp < 15, `the swell: ${st.swell.Hs.toFixed(2)} m, ${st.swell.Tp.toFixed(1)} s`);
});

test('over the reef: the swell shoals, steepens and breaks where it\'s taller than 0.78 of the depth', () => {
  const g = 8.7398, w = (2 * Math.PI) / 13;
  // H/H0 = √(cg0 / cg): a 13 s swell at 5 m and 3 m (1.21 and 1.36 from linear theory)
  const cg = (h) => { const k = dispersionK(w, h, g), kh = k * h; return (w / k) * 0.5 * (1 + (2 * kh) / Math.sinh(2 * kh)); }, cg0 = 0.5 * (g / w);
  for (const h of [5, 3, 1.5]) assert.ok(Math.abs(shoaling(w, h, g) / Math.sqrt(cg0 / cg(h)) - 1) < 0.01, `shoaling at ${h} m`);
  assert.ok(Math.abs(shoaling(w, 5, g) - 1.21) < 0.03 && Math.abs(shoaling(w, 3, g) - 1.36) < 0.03);
  // the coast's own grid: surf flagged on the reef flats (2 to 4 m of water), none out on the plateau
  const { b } = damian(), A = anchorFor(b, coastToBody(b, 0, 0)), G = coastWavesOf(b, A);
  assert.ok(A.coast && G, 'the coast is its cell\'s anchor');
  let flats = 0, surfing = 0, deep = 0, quiet = 0;
  for (let j = 0; j < G.n; j += 2) for (let i = 0; i < G.n; i += 2) {
    const o = j * G.n + i, d = -G.bed[o], x = G.x0 + i * G.s, y = G.x0 + j * G.s;
    if (Math.max(Math.abs(x), Math.abs(y)) > 1200) continue;
    if (d > 2 && d < 4) { flats++; if (G.surf[o] > 0) surfing++; }
    if (d > 16) { deep++; if (G.surf[o] === 0) quiet++; }
  }
  assert.ok(flats > 10 && surfing / flats > 0.5, `surf on the flats: ${surfing}/${flats}`);
  assert.ok(deep > 20 && quiet / deep > 0.9, `none over deeper water: ${quiet}/${deep}`);
  // and the sea there is never taller than the water can hold: the swell's amplitude under 0.78 of the depth on the flats
  for (const [x, y] of [[112, 85], [100, 60], [120, 120]]) {
    const nB = coastToBody(b, x, y), s = seaSample(b, nB, LOW_SUN, {});
    if (s.depth > 0.3) assert.ok(Math.abs(s.h) < 0.78 * s.depth + 0.3, `at (${x}, ${y}): ${s.h.toFixed(2)} m of wave over ${s.depth.toFixed(2)} m`);
  }
});

test('the coast where Damian\'s own map has its reef: the same reef from orbit and from low over it', () => {
  const { scene, b } = damian(), F = coastFrame(b), tex = bodyTexture(b.b, scene.texSeed);
  // its middle on the map: a reef or shelf color (turquoise: green and blue well over red), under a clear sky
  const [e1, e2, ax] = b.basis, lat = Math.asin(v3.dot(F.n0, ax)), lon = Math.atan2(v3.dot(F.n0, e2), v3.dot(F.n0, e1));
  const i = Math.floor((((lon / (2 * Math.PI)) * TEX_W) % TEX_W + TEX_W) % TEX_W), j = Math.round((lat / Math.PI + 0.5) * (TEX_H - 1)), k = (j * TEX_W + i) * 3;
  const [r, g, bl] = [tex.data[k], tex.data[k + 1], tex.data[k + 2]];
  assert.ok(g > 150 && bl > 150 && r < 110, `turquoise on the map there: ${r}, ${g}, ${bl}`);
  assert.equal(tex.clouds[j * TEX_W + i], 0, 'no cloud over it');
  assert.ok(Math.abs((lat * 180) / Math.PI - DAMIAN_COAST.lat) < 1e-9 && Math.abs((lon * 180) / Math.PI - DAMIAN_COAST.lon) < 1e-9);
  // every site to the world and back to a millimeter; the islets dry, the lagoon a few meters deep
  for (const [name, s] of Object.entries(DAMIAN_COAST.sites)) {
    if (name === 'orbit') continue;
    const back = bodyToCoast(b, coastToBody(b, s.x, s.y));
    assert.ok(Math.hypot(back[0] - s.x, back[1] - s.y) < 1e-3, name);
  }
  // the reef's highest point (an islet's top, Codex's floor's): dry ground the flight stands on, the land the mesh draws
  let top = { h: -1e9 };
  for (let y = -300; y <= 300; y += 4) for (let x = -300; x <= 300; x += 4) { const h = coastBed(x, y, 27); if (h > top.h) top = { x, y, h }; }
  const isle = coastToBody(b, top.x, top.y);
  assert.ok(top.h > 3 && !wetAt(b, isle) && Math.abs(relief(b, isle) * 1000 - top.h) < 1, `an islet ${top.h.toFixed(1)} m out of the sea at (${top.x}, ${top.y})`);
  assert.ok(coastBed(-75, 20, 27) < -2 && coastBed(-75, 20, 27) > -16, 'the lagoon');
  const lagoon = surfaceAt(b, coastToBody(b, -75, 20), LOW_SUN);
  assert.ok(lagoon.wet && lagoon.depthM > 2 && lagoon.depthM < 16, `the lagoon: ${lagoon.depthM.toFixed(1)} m deep`);
});

test('the one wave function: the picture\'s grids and the flight\'s contact read the same sea', () => {
  const { b } = damian();
  for (const [x, y] of [[790, -690], [0, -150], [4000, 9500]]) {
    const nE = coastToBody(b, x, y), f = new SeaField().build(b, nE, 30, LOW_SUN), L0 = f.levels[0], Hs = hsOf(f.A.trains);
    let worst = 0;
    for (let q = 0; q < 200; q++) {
      const px = L0.x0 + (0.1 + 0.8 * ((q * 0.618) % 1)) * L0.s * (L0.N - 1), py = L0.y0 + (0.1 + 0.8 * ((q * 0.377) % 1)) * L0.s * (L0.N - 1);
      const s = surfaceAt(b, bodyDirOn(f.A, px, py), LOW_SUN);
      worst = Math.max(worst, Math.abs(f.hAt(0, px, py) - s.waterM));
    }
    // (the finest grid's half-meter texels leave out only the shortest train, a couple of meters long, a few
    // centimeters high: its slopes are the roughness the picture counts instead)
    assert.ok(worst < 0.05 * Hs, `(${x}, ${y}): the grid against the flight's surface, at worst ${worst.toFixed(3)} m (Hs ${Hs.toFixed(2)} m)`); // (the wind's sea a spectrum now: the flight sums its biggest waves)
  }
});
/** The body-fixed direction at (x, y) on an anchor's plane (as sea-field.js lays its grids). */
function bodyDirOn(A, x, y) {
  const R = A.Rm, p = [A.n0[0] * R + A.e[0] * x + A.n[0] * y, A.n0[1] * R + A.e[1] * x + A.n[1] * y, A.n0[2] * R + A.e[2] * x + A.n[2] * y];
  return v3.norm(p);
}

test('the clock: the sea at a moment is that moment\'s alone, whatever was asked before; the same picture from a fresh renderer', () => {
  const { b } = damian(), n = coastToBody(b, 790, -690), mt0 = LOW_SUN;
  const a = surfaceAt(b, n, mt0 + 5).waterM;
  // (asked at other moments in between, by other steps: the trains' phases kept by the moment don't leak)
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) for (let i = 0; i < 20; i++) surfaceAt(b, coastToBody(b, 790 + i, -690), mt0 + 2 + i * dt);
  assert.equal(surfaceAt(b, n, mt0 + 5).waterM, a, 'the same moment, the same sea, to the bit');
  assert.notEqual(surfaceAt(b, n, mt0 + 5.5).waterM, a, 'and it moves');
  // a renderer that has drawn other moments, and a fresh one, at the same moment: the same pixels
  const { scene, b: d } = damian(mt0);
  const used = new SpaceRenderer();
  for (const dt of [0, 1.3, 2.9]) { advance(scene, mt0 + dt); draw(used, scene, camAt(d, 0, -150, 19)); }
  advance(scene, mt0 + 7);
  const cam = camAt(d, 0, -150, 19), A = draw(used, scene, cam).bytes.slice(), B = draw(new SpaceRenderer(), scene, cam).bytes;
  let diff = 0;
  for (let k = 0; k < A.length; k++) if (A[k] !== B[k]) diff++;
  assert.equal(diff, 0, 'the sea and its foam are the clock\'s alone');
});

test('Damian at 300.5 km and at 299.5 km (where its sea becomes a pass of its own): no step', () => {
  const { scene, b } = damian(), shots = [];
  for (const h of [300500, 299500]) shots.push(luma(draw(new SpaceRenderer(), scene, camAt(b, 0, 0, h, -0.4, -0.95))));
  const d = shots[0].map((v, k) => Math.abs(v - shots[1][k])).sort();
  const mean = d.reduce((s, v) => s + v, 0) / d.length, p99 = d[Math.floor(d.length * 0.99)];
  assert.ok(mean < 3 && p99 <= 16, `mean ${mean.toFixed(2)}, 99th percentile ${p99.toFixed(1)}`);
  // and on the way down, height by height (each a third lower), the glint's brightest (its brightest hundredth of the
  // picture) never jumps
  let prev = null;
  for (let h = 290000; h > 800; h /= 1.5) {
    const L = Array.from(luma(draw(new SpaceRenderer(), scene, camAt(b, 0, 0, h, 0, -1.2)))).sort((a, c) => c - a);
    const top = L.slice(0, L.length / 100).reduce((t, v) => t + v, 0) / (L.length / 100);
    if (prev !== null && (h > 4000 || h < 900)) assert.ok(Math.abs(top - prev) / Math.max(prev, 1) < 0.2, `the glint's brightest at ${(h / 1000).toFixed(1)} km: ${top.toFixed(0)} after ${prev.toFixed(0)}`); // (not through the cumulus 2 km up: its tops in view from over it, then over the eye)
    prev = top;
  }
});

test('the glint holds still as the camera turns: hardly a pixel flashes from one frame to the next', () => {
  const { scene, b } = damian();
  const r = new SpaceRenderer(), frames = [];
  for (let i = 0; i < 16; i++) {
    advance(scene, LOW_SUN + i / 30);
    frames.push(luma(draw(r, scene, camAt(b, 790, -690, 200, -0.2 + (i * 0.3 * Math.PI) / 180, -0.15))));
  }
  // a flash: a pixel that moves 24 or more one way and back the next frame
  let flash = 0, n = 0;
  for (let i = 1; i + 1 < frames.length; i++) for (let k = Math.floor(frames[i].length * 0.45); k < frames[i].length; k++) {
    const a = frames[i - 1][k], c = frames[i][k], e = frames[i + 1][k];
    n++; if ((c - a > 24 && c - e > 24) || (a - c > 24 && e - c > 24)) flash++;
  }
  assert.ok(flash / n < 0.003, `${((flash / n) * 100).toFixed(3)}% of the sea's pixels flash`);
});

test('a ship over open water: held off the swell by its own thrusters, climbing away with the stick, no landing, a hard knock coming in fast', () => {
  const { scene, b } = damian(), mt0 = LOW_SUN, n = coastToBody(b, 790, -690);
  const c = makeCraft('ship', [0, 0, 0]);
  const at = (h) => { c.fr = { kind: 'spin', id: b.id }; const s = surfaceAt(b, n, scene.mt); c.p = v3.mul(n, b.R + (s.waterM + h) / 1000 + c.spec.clear); c.v = [0, 0, 0]; const o = ortho(v3.cross(n, [0, 0, 1]), n); c.f = o.f; c.r = o.r; c.u = o.u; c.mode = 'normal'; };
  const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
  const over = () => (v3.len(c.p) - b.R - c.spec.clear - seaUnder(b, c, scene.mt).top) * 1000; // (over the water under its hull)
  // hands off for a minute at 30 Hz: two meters over the water under it, give or take half a meter
  advance(scene, mt0); at(2);
  let lo = Infinity, hi = -Infinity;
  for (let i = 1; i <= 1800; i++) {
    advance(scene, mt0 + i / 30); flyStep(scene, c, I, 1 / 30);
    if (i > 150) { const o = over(); lo = Math.min(lo, o); hi = Math.max(hi, o); }
  }
  assert.ok(lo > SEA_HOLD * 1000 - 0.5 && hi < SEA_HOLD * 1000 + 0.5, `riding the swell: ${lo.toFixed(2)} to ${hi.toFixed(2)} m over it`);
  assert.notEqual(c.mode, 'landed');
  assert.match(c.msg || '', /no landing on the sea/);
  // the stick up: it climbs away
  for (let i = 1; i <= 300; i++) { advance(scene, mt0 + 60 + i / 30); flyStep(scene, c, { ...I, up: 1 }, 1 / 30); }
  assert.ok(over() > 30, `climbed away: ${over().toFixed(0)} m up`);
  // gear down and settling: still no landing; diving into it at 150 m/s: a hard knock
  advance(scene, mt0 + 80); at(5); c.gear = true;
  for (let i = 1; i <= 300 && c.mode !== 'landed'; i++) { advance(scene, mt0 + 80 + i / 30); flyStep(scene, c, { ...I, up: -1 }, 1 / 30); }
  assert.notEqual(c.mode, 'landed', 'Damian is all sea: nowhere to set down');
  advance(scene, mt0 + 100); at(8); c.gear = false; c.impact = 0; c.v = v3.mul(n, -0.15);
  for (let i = 1; i <= 10; i++) { advance(scene, mt0 + 100 + i / 30); flyStep(scene, c, I, 1 / 30); }
  assert.ok(c.impact > 100, `the water at 150 m/s is a wall: impact ${c.impact.toFixed(0)}`);
});
