// Finding the storms in a giant (src/flight/storm-finder.js, src/flight/giant-mapface.js; 2026-12-31, the owner: "Is the planet map and the actual planet the
// same?"): the storms listed are the weather's own at the mission time (drifting, the great storm too), at the place where the flight's air is stormiest and its
// lightning comes; the map paints a giant from the flight's own clouds (giantflow.js) at the same clock, not its texture's fixed paint; the world view lists
// the storms to pick and target; the pilot resolves a storm target and lists the storms with the other places.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt, iceGiantAt } from '../src/space/authored.js';
import { systemScene, v3, toBody, latLon } from '../src/flight/world3d.js';
import { weatherOf, greatOf, airAt } from '../src/flight/atmosphere.js';
import { giantStorms, stormTarget, stormPlace, stormsIn, flashesPerMin, hasWeather } from '../src/flight/storm-finder.js';
import { giantMapFaceNow, weatherClock } from '../src/flight/giant-mapface.js';
import { giantField, flowFrame, unlitAt } from '../src/flight/giantflow.js';
import { stormCard } from '../src/flight/giant-storm.js'; // (the map's storms are the card's, 2026-12-31)
import { bodyTexture, TEX_W, TEX_H } from '../src/render/celestial.js';
import { drawWorldFocus, worldFocus } from '../src/flight/sysmap.js';
import { glideToFor } from '../src/flight/craft.js';

const sp = data.space, ICE = iceGiantAt(MW1_SEED, sp), MAVIS = mavisAt(MW1_SEED, sp);
const scene = (at, mt = 958022642) => { const sc = systemScene(MW1_SEED, at.systemId, sp, mt); return { sc, b: sc.byId[at.bodyId] }; };
const ang = (a, b) => Math.abs(((a - b + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);

test('the ice giant has its one dark storm, Mavis 1102 its storm and its great storm, each where the weather has it at the mission time', () => {
  const ice = scene(ICE), mv = scene(MAVIS);
  const si = giantStorms(ice.b, ice.sc.mt).filter((s) => !s.life), sm = giantStorms(mv.b, mv.sc.mt).filter((s) => !s.life); // (the lifecycle's storms come and go: tests/storm-life.test.mjs; 2027-01-02)
  assert.deepEqual(si.map((s) => s.which), ['storm']);
  assert.deepEqual(sm.map((s) => s.which), ['storm', 'great']);
  const W = weatherOf(mv.b), G = greatOf(W);
  assert.ok(ang(sm[0].lon, W.storm.longitude + W.storm.driftRadS * mv.sc.mt) < 1e-9 && sm[0].lat === W.storm.latitude);
  assert.ok(ang(sm[1].lon, G.longitude + G.driftRadS * mv.sc.mt) < 1e-9);
  // (drifting: a day of mission time later, Mavis 1102's storms have moved as their drift says; the ice giant's holds still, as its weather has it)
  const later = giantStorms(mv.b, mv.sc.mt + 86400);
  assert.ok(Math.abs(ang(later[0].lon, sm[0].lon) - Math.abs(W.storm.driftRadS * 86400)) < 1e-6);
  assert.ok(ang(giantStorms(ice.b, ice.sc.mt + 86400)[0].lon, si[0].lon) < 1e-9);
  // (the painted storm of Mavis 1102 sat at its weather's starting place: the storm has gone far from it by now, which is what the map showed)
  assert.ok(ang(sm[0].lon, W.storm.longitude) > 0.3, `${ang(sm[0].lon, W.storm.longitude)} rad from its paint`);
  for (const s of [...si, ...sm]) { assert.ok(s.perMin > 10 && s.strength > 0.5 && s.widthKm > 1000 && s.windMS > 50, JSON.stringify(s)); }
  assert.equal(giantStorms(ice.sc.byId[ice.sc.bodies.find((x) => !hasWeather(x) && x.kind !== 'star').id], 0).length, 0, 'a rocky world: none');
});

test('a storm target is where the flight\'s air is stormiest: at its cloud tops, turning with the world, its lightning many times the clear air\'s', () => {
  for (const at of [ICE, MAVIS]) {
    const { sc, b } = scene(at);
    for (const s of giantStorms(b, sc.mt).filter((x) => !x.life)) { // (the weather's own storms: a lifecycle storm's air is its life's, tests/storm-life.test.mjs; 2027-01-02)
      const ti = stormTarget(sc, s.id);
      assert.ok(ti && ti.kind === 'storm' && ti.name === s.name, s.id);
      assert.ok(Math.abs(v3.len(v3.sub(ti.p, b.c)) - b.R) < 1e-6, 'at the 1 bar level');
      const q = latLon(b, toBody(b, v3.norm(v3.sub(ti.p, b.c)))), aLat = s.aimLat ?? s.lat, aLon = s.aimLon ?? s.lon;
      assert.ok(Math.abs(q.lat - aLat) < 1e-9 && ang(q.lon, aLon) < 1e-9, 'turned with the world');
      if (s.which === 'great') { const G = greatOf(weatherOf(b)); assert.ok(Math.abs(aLat - s.lat) > G.eye * G.width, 'a great storm: aimed out of its clear eye, at its eyewall'); }
      // (the weather's own air there: as stormy as it gets, against the far side of the world)
      const pS = v3.mul(stormPlace(b, s, true).n, b.R - 20), away = v3.mul(stormPlace(b, { lat: -s.lat, lon: s.lon + Math.PI }).n, b.R - 20);
      const here = airAt(b, pS, sc.mt).storm, there = airAt(b, away, sc.mt).storm;
      assert.ok(here > 0.7 && here > there + 0.5, `${s.id}: storm ${here.toFixed(2)} in it, ${there.toFixed(2)} away`);
      assert.ok(flashesPerMin(weatherOf(b), here, s.lat) > 4 * flashesPerMin(weatherOf(b), there, -s.lat));
      // (a glide to it on the drop from gravity cruise, as to any place in a giant's air)
      const g = glideToFor(sc, { id: s.id, name: s.name, kind: ti.kind, p: ti.p });
      assert.ok(g && g.body === b.id && g.air, 'a glide to it');
    }
  }
  assert.equal(stormTarget(scene(ICE).sc, 'storm:nope:storm'), null);
  assert.equal(stormTarget(scene(ICE).sc, `storm:${ICE.bodyId}:great`), null, 'the ice giant has no great storm');
  const { sc } = scene(MAVIS);
  assert.deepEqual(stormsIn(sc).map((s) => s.id).sort(), stormsIn(sc, () => true).map((s) => s.id).sort());
  assert.equal(stormsIn(sc, () => false).length, 0, 'a world not found yet: its storms not listed');
});

test('the map\'s giant is the flight\'s own clouds at the same clock: the storm dark where the weather has it, Mavis 1102\'s great storm drawn where it has drifted to', () => {
  for (const at of [ICE, MAVIS]) {
    const { sc, b } = scene(at), wt = weatherClock(sc), F = giantMapFaceNow(b, sc.texSeed, wt, sc.mt);
    assert.ok(F && F.data.length === TEX_W * TEX_H * 3, at.bodyId);
    // (each texel the flight's own sampler at the same clock: giantflow.js unlitAt, as the face is drawn in flight)
    const tex = bodyTexture(b.b, sc.texSeed), GF = giantField(b, tex, sc.texSeed), FR = flowFrame(GF, wt, sc.mt, 1e5), q = [0, 0, 0, 0];
    const texel = (lat, lon) => { const fu = Math.floor(((((lon / (2 * Math.PI)) * TEX_W) % TEX_W) + TEX_W) % TEX_W), fv = Math.round((lat / Math.PI + 0.5) * (TEX_H - 1)); return (fv * TEX_W + fu) * 3; };
    for (const s of giantStorms(b, sc.mt)) {
      const i = texel(s.lat, s.lon), fv = Math.round((s.lat / Math.PI + 0.5) * (TEX_H - 1)), fu = Math.floor((((s.lon / (2 * Math.PI)) * TEX_W) % TEX_W + TEX_W) % TEX_W);
      const lat = (fv / (TEX_H - 1) - 0.5) * Math.PI, lon = ((fu + 0.5) / TEX_W) * Math.PI * 2, cl = Math.cos(lat);
      unlitAt(GF, FR, cl * Math.cos(lon), cl * Math.sin(lon), Math.sin(lat), Math.max(1, (2 * Math.PI * b.R * cl) / TEX_W), Math.max(1, (2 * Math.PI * b.R * cl) / TEX_W) * 16 * GF.cr[Math.round((lat / Math.PI + 0.5) * (GF.cr.length - 1))], q, stormCard); // (with the card's storms, as the map paints them: giant-storm.js, 2026-12-31)
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(F.data[i + k] - Math.min(255, Math.max(0, Math.round(q[k])))) <= 1, `${s.id} channel ${k}: ${F.data[i + k]} against ${q[k]}`);
      // (the storm stands out of its row: its eye darker, or its wall paler, than the row's mean by a clear step)
      let sum = 0;
      for (let u = 0; u < TEX_W; u++) { const j = (fv * TEX_W + u) * 3; sum += F.data[j] + F.data[j + 1] + F.data[j + 2]; }
      const mean = sum / TEX_W, near = [];
      for (let du = -3; du <= 3; du++) for (let dv = -2; dv <= 2; dv++) { const j = ((Math.min(TEX_H - 1, Math.max(0, fv + dv))) * TEX_W + ((fu + du + TEX_W) % TEX_W)) * 3; near.push(F.data[j] + F.data[j + 1] + F.data[j + 2]); }
      assert.ok(Math.max(...near.map((v) => Math.abs(v - mean))) > 25, `${s.id}: stands out (${Math.max(...near.map((v) => Math.abs(v - mean))).toFixed(0)} against its row's ${mean.toFixed(0)})`);
    }
  }
  // (the ice giant's painting has a dark spot at 41°N that the weather has no storm for: the map's face doesn't keep it as painted)
  const { sc, b } = scene(ICE), F = giantMapFaceNow(b, sc.texSeed, weatherClock(sc), sc.mt), tex = bodyTexture(b.b, sc.texSeed);
  let diff = 0;
  for (let i = 0; i < F.data.length; i += 3 * 97) diff += Math.abs(F.data[i] - tex.data[i]) + Math.abs(F.data[i + 1] - tex.data[i + 1]) + Math.abs(F.data[i + 2] - tex.data[i + 2]);
  assert.ok(diff > 0, 'not the texture');
});

// a 2D context that takes every call (as tests/sysmap-focus.test.mjs's)
const fakeCtx = () => new Proxy({}, { get(o, k) { if (k === 'createImageData') return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }); if (k === 'measureText') return () => ({ width: 1 }); if (k in o) return o[k]; return () => {}; }, set(o, k, v) { o[k] = v; return true; } });
globalThis.OffscreenCanvas = globalThis.OffscreenCanvas || class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return fakeCtx(); } };

test('the world view lists a giant\'s storms to pick (each a storm item, its storm\'s numbers on it), and a rocky world none', () => {
  const { sc, b } = scene(MAVIS), F = worldFocus(sc, b.id);
  const map = { scene: sc, texSeed: sc.texSeed, t: 0, marks: [], ship: null, bookmarked: new Set(), describe: (it) => [String(it.name || it.id)], charted: {} };
  const things = drawWorldFocus(fakeCtx(), map, { focus: F }, null, { w: 640, h: 360 });
  const storms = things.filter((th) => th.kind === 'storm');
  assert.deepEqual(storms.map((th) => th.id).filter((id) => !/:L[0-9a-z]+$/.test(id)).sort(), [`storm:${b.id}:great`, `storm:${b.id}:storm`]); // (and the lifecycle's storms alive then: storm-life.js; 2027-01-02)
  for (const th of storms) { assert.equal(th.item.kind, 'storm'); assert.equal(th.item.bodyId, b.id); assert.ok(th.item.storm.perMin > 0 && th.r >= 4); }
  // (picked: the pick holds, the panel says what it is)
  F.pick = storms[0].id;
  assert.equal(drawWorldFocus(fakeCtx(), map, { focus: F }, null, { w: 640, h: 360 }).length, things.length);
  assert.equal(F.pick, storms[0].id);
});

test('the pilot resolves a storm target, lists the found giants\' storms, and the map describes one', () => {
  const pilot = fs.readFileSync(new URL('../src/ui/pilot.js', import.meta.url), 'utf8');
  assert.match(pilot, /if \(id\.startsWith\('storm:'\)\) return stormTarget\(sc, id\);/);
  assert.match(pilot, /for \(const s of stormsIn\(sc, knownBody\)\) add\(s\.id, 'signal'\);/);
  const sm = fs.readFileSync(new URL('../src/ui/pilot/system-map.js', import.meta.url), 'utf8');
  assert.match(sm, /it\.kind === 'storm'/);
});
