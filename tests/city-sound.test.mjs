// The city's sound (src/audio/city-ear.js: what is heard, from the sim; city-sound.js: the Web Audio graph, run here on a stand-in context; city-sound-metrics.js: the numbers the scenes are held to).
// The rendered scenes themselves (descent, market, core with a bus, club, yard, housing, rain) are made and measured by tools/city-sound-render.mjs in headless Chromium: docs/cities/sound/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planCity, DISTRICT } from '../src/city/gen.js';
import { lifeOf } from '../src/city/life.js';
import { busesNear, cellOf, lat } from '../src/city/streets.js';
import { EAR, CityEar, bedsOf, districtMix, canyonOf, canyonIR, assign, eventsBetween, ratesOf, clubClock, clubSteps, occlusion, doppler, distGain, absorbHz, duckOf, crowdAt, nightlife } from '../src/audio/city-ear.js';
import { CitySound, CITY_LEVELS } from '../src/audio/city-sound.js';
import { levels, spectrum, tonality, clicks, decimate, wavBytes, bandShare } from '../src/audio/city-sound-metrics.js';

const PADS = [{ x: -180, y: 330, r: 90 }, { x: -180, y: 110, r: 90 }, { x: -180, y: -110, r: 90 }, { x: -180, y: -330, r: 90 }];
const plan = planCity({ pop: 3_800_000, economy: 0.92, seed: 'port-merrow', peoples: ['selleth', 'oru'] }, { pads: PADS });
const life = lifeOf(plan);
const [cx, cy] = plan.center;

// the block map: the nearest block of a district to the city's middle, and a point on the street beside it
const blocks = new Map();
for (const r of plan.recs) { const k = `${Math.round(r.x / 96)},${Math.round(r.y / 96)}`, b = blocks.get(k); if (!b || r.dist < b.dist) blocks.set(k, { p: Math.round(r.x / 96), q: Math.round(r.y / 96), dist: r.dist }); }
const nearest = (d, n = 0) => [...blocks.values()].filter((b) => b.dist === d).sort((a, b) => Math.hypot(96 * a.p - cx, 96 * a.q - cy) - Math.hypot(96 * b.p - cx, 96 * b.q - cy))[n];
const street = (b) => [96 * b.p, lat(b.q) + 6.5];
const AXES = { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
const frameAt = (e, hour, t = 2000, extra = {}) => ({ t, hour, e, ...AXES, plan, life, air: 1, rain: 0, cabin: false, ...extra });

test('the district under the ear picks the beds: the core, the markets, the stacks and the yard each sound like themselves', () => {
  for (const [name, d, key] of [['core', DISTRICT.core, 'core'], ['markets', DISTRICT.mid, 'markets'], ['housing', DISTRICT.housing, 'housing'], ['yard', DISTRICT.industrial, 'yard']]) {
    const b = nearest(d, 1), m = districtMix(plan, 96 * b.p, 96 * b.q, 0), top = Object.entries(m).sort((x, y) => y[1] - x[1])[0];
    assert.equal(top[0], key, `${name}: the mix at its block is ${JSON.stringify(m)}`);
    assert.ok(Math.abs(Object.values(m).reduce((s, v) => s + v, 0) - 1) < 1e-9, 'weights sum to 1');
  }
  const yard = nearest(DISTRICT.industrial, 1), core = nearest(DISTRICT.core, 1), house = nearest(DISTRICT.housing, 30);
  const atY = bedsOf(frameAt([...street(yard), 1.7], 11)), atC = bedsOf(frameAt([...street(core), 1.7], 11)), atH = bedsOf(frameAt([...street(house), 1.7], 21.5));
  assert.ok(atY.yard > 3 * atC.yard, 'the yard bed is the yard\'s');
  assert.ok(atC.hum > atH.hum && atC.traffic > atH.traffic, 'the core hums and roars more than the stacks');
  assert.ok(atH.tv > atY.tv, 'a TV through the wall is the stacks\'');
  // a crossfade: walking from the core's block toward the yard, the yard bed rises step by step
  const a = street(core), b = street(yard); let prev = -1, mono = 0;
  for (let k = 0; k <= 10; k++) { const e = [a[0] + (b[0] - a[0]) * k / 10, a[1] + (b[1] - a[1]) * k / 10, 1.7], y = bedsOf(frameAt(e, 11)).yard; if (y >= prev - 0.05) mono++; prev = y; }
  assert.ok(mono >= 10, 'the yard bed rises (almost) steadily toward it');
});

test('the hour of the day shapes the beds: crowds at lunch and supper, clubs at night, the yard on its shifts, stalls open by day', () => {
  const mk = nearest(DISTRICT.mid, 1), e = [...street(mk), 1.7], core = [...street(nearest(DISTRICT.core, 1)), 1.7];
  assert.ok(crowdAt(12.8) > 2 * crowdAt(4) && crowdAt(19.4) > 2 * crowdAt(4));
  assert.ok(bedsOf(frameAt(e, 12.8)).crowd > 2.5 * bedsOf(frameAt(e, 4)).crowd, 'the market murmurs at lunch, not at four in the morning');
  assert.ok(bedsOf(frameAt(e, 12.8)).stalls > 0.2 && bedsOf(frameAt(e, 3)).stalls < 0.01, 'the stalls are open by day only');
  assert.ok(bedsOf(frameAt(core, 23.5)).bleed > 5 * bedsOf(frameAt(core, 12)).bleed, 'bass bleeds from the clubs at night');
  assert.ok(nightlife(23.5) > 0.8 && nightlife(12) < 0.1);
  const yard = [...street(nearest(DISTRICT.industrial, 1)), 1.7];
  assert.ok(bedsOf(frameAt(yard, 11)).yard > 1.5 * bedsOf(frameAt(yard, 2)).yard, 'the yard is louder on the day shift');
  assert.ok(bedsOf(frameAt(core, 8.2)).traffic > 2 * bedsOf(frameAt(core, 3)).traffic, 'rush hour is louder than the small hours');
  assert.ok(bedsOf(frameAt(e, 14, 2000, { rain: 1 })).rain > 0.3 && bedsOf(frameAt(e, 14)).rain === 0, 'the weather hook: rain on the surfaces only when it rains');
});

test('from orbit nothing, then a low roar fading in by altitude, then the street\'s detail near the ground', () => {
  const [x, y] = street(nearest(DISTRICT.core, 1)), at = (z) => bedsOf(frameAt([x, y, z], 13));
  assert.equal(at(60000).roar, 0, 'orbit is silent');
  assert.equal(at(14000).roar, 0, 'and 14 km up too');
  const r = [9000, 5000, 3000, 1500, 600].map((z) => at(z).roar);
  for (let i = 1; i < r.length; i++) assert.ok(r[i] >= r[i - 1] - 1e-9, `the roar grows as it descends: ${r}`);
  assert.ok(at(1.7).roar < at(600).roar, 'on the street the roar sinks under the street\'s own sounds');
  assert.ok(r[2] > 0 && at(3000).street === 0 && at(3000).crowd === 0 && at(3000).traffic === 0, 'at 3 km only the roar');
  assert.ok(at(1.7).street > 0.99 && at(1.7).crowd > 0, 'at the street, the detail');
  assert.ok(at(3000).roarHz < at(1.7).roarHz, 'the roar is darker from higher up (a lower filter)');
  assert.ok(bedsOf(frameAt([x, y, 3000], 13, 2000, { air: 0 })).roar === 0, 'no air, no sound');
  // far past the city's edge: nothing
  assert.ok(bedsOf(frameAt([cx + 30000, cy, 2], 13)).scene === 0);
  assert.equal(duckOf(at(3000)), 0, 'the music is not ducked from the sky');
  assert.ok(duckOf(bedsOf(frameAt([x, y, 1.7], 12.8))) > 0.05 && duckOf(bedsOf(frameAt([x, y, 1.7], 12.8))) <= 0.34, 'and a little in dense streets');
});

test('the street canyon: enclosed streets are wetter than the open, and the reverb impulse flutters at the wall spacing', () => {
  const core = nearest(DISTRICT.core, 1), house = nearest(DISTRICT.housing, 40);
  const cc = canyonOf(plan, ...street(core), 1.7), ch = canyonOf(plan, ...street(house), 1.7), up = canyonOf(plan, ...street(core), 900);
  assert.ok(cc.enclosure > ch.enclosure && cc.wet > ch.wet, 'tall walls make a wetter street');
  assert.ok(up.wet < cc.wet * 0.5, 'high above the roofs the street\'s reverb is gone');
  const ir = canyonIR(44100, { width: 18, height: 80, seconds: 1.2 }, (() => { let a = 5; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })());
  assert.equal(ir.L.length, Math.floor(44100 * 1.2)); assert.ok(ir.L.every(Number.isFinite) && ir.R.every(Number.isFinite));
  const first = Math.floor(44100 * 2 * 18 / EAR.C / 2); // (the first facade bounce, round about one wall spacing's flight)
  let pk = 0, at = 0; for (let i = Math.floor(44100 * 0.03); i < Math.floor(44100 * 0.2); i++) if (Math.abs(ir.L[i]) > pk) { pk = Math.abs(ir.L[i]); at = i; }
  assert.ok(Math.abs(at - first) < 44100 * 0.06 || Math.abs(at - 2 * first) < 44100 * 0.06, `an early facade echo near the wall spacing (${at})`);
  const e = (a, b) => { let s = 0; for (let i = Math.floor(44100 * a); i < Math.floor(44100 * b); i++) s += ir.L[i] ** 2 + ir.R[i] ** 2; return s; };
  assert.ok(e(0.0, 0.3) > 4 * e(0.9, 1.2), 'it decays');
});

test('point sources follow the sim: the cars, buses and people heard are the sim\'s own, the nearest first', () => {
  const [x, y] = street(nearest(DISTRICT.core, 1)), e = [x, y, 1.7], hour = 8.2, t = 3000;
  life.frame(t, hour, e, { rover: false });
  const ear = new CityEar(plan), r = ear.read(frameAt(e, hour, t));
  assert.ok(life.traffic.cars.length > 20 && r.cand.car.length > 10, `cars in the sim ${life.traffic.cars.length}, candidates ${r.cand.car.length}`);
  const ids = new Set(life.traffic.cars.map((c) => `c${c.id}`));
  for (const c of r.cand.car) {
    assert.ok(ids.has(c.id), 'a car candidate is a car of the sim');
    const sim = life.traffic.cars.find((q) => `c${q.id}` === c.id), [px, py] = life.traffic.pose(sim); assert.ok(Math.hypot(c.x - px, c.y - py) < 1e-9, 'at the sim\'s place'); assert.equal(c.v, sim.v, 'with the sim\'s speed');
  }
  for (let i = 1; i < r.cand.car.length; i++) assert.ok(r.cand.car[i - 1].s >= r.cand.car[i].s, 'loudest first');
  const near = r.cand.car[0], other = r.cand.car[r.cand.car.length - 1]; assert.ok(near.d <= other.d + 40);
  const buses = busesNear(plan, t, x, y, 340); assert.equal(r.cand.bus.length, buses.length, 'the buses heard are the timetable\'s');
  for (const b of r.cand.bus) assert.ok(buses.some((q) => `b${q.id}` === b.id));
  assert.equal(r.cand.club.length, 0, 'no clubs open at eight in the morning');
  // at night the clubs' doors are sources: stand 20 m from one
  let club = null; for (const bl of [...blocks.values()].filter((q) => q.dist <= DISTRICT.mid)) { for (const [i, j] of [[bl.p, bl.q], [bl.p - 1, bl.q], [bl.p, bl.q - 1]]) { const sl = cellOf(plan, i, j).slots.find((q) => q.k === 'door' && q.club); if (sl) { club = sl; break; } } if (club) break; }
  assert.ok(club, 'the city has a club');
  const door = [club.x - 20, club.y, 1.7], dayR = new CityEar(plan).read(frameAt(door, 11, t + 1)), nightR = new CityEar(plan).read(frameAt(door, 23.5, t + 1));
  assert.equal(dayR.cand.club.length, 0, 'closed by day'); assert.ok(nightR.cand.club.some((c) => c.id === `k${club.id}` && Math.abs(c.x - club.x) < 1e-9), 'the club\'s door is a source at night, where the sim has it');
  // from the sky: no street sources, the sky's own
  const sky = new CityEar(plan).read(frameAt([x, y, 2000], hour, t));
  assert.equal(sky.cand.car.length + sky.cand.ped.length + sky.cand.bus.length, 0, 'from 2 km the cars are the wash\'s, not voices');
});

test('the voice cap holds: never more than 24 point sources, each kind within its pool, and a voice keeps its car unless a clearly louder one comes', () => {
  assert.equal(Object.values(EAR.POOL).reduce((s, v) => s + v, 0), EAR.VOICES, 'the pools add up to the cap');
  const mk = (kind, n, base = 1) => Array.from({ length: n }, (_, i) => ({ id: `${kind}${i}`, kind, s: base / (1 + i), x: 0, y: 0, z: 0 }));
  const cand = Object.fromEntries(Object.keys(EAR.POOL).map((k) => [k, mk(k, 200)]));
  const { picks, total } = assign(cand, new Map());
  assert.ok(total <= EAR.VOICES && picks.length === total);
  for (const k of Object.keys(EAR.POOL)) assert.ok(picks.filter((p) => p.kind === k).length <= EAR.POOL[k]);
  assert.equal(assign(cand, new Map(), EAR.POOL, 10).total, 10, 'a lower cap is honored');
  // hysteresis: a newcomer 20% louder than the quietest kept one does not take its voice; one 3x louder does
  const prev = new Map(picks.map((p) => [`${p.kind}:${p.slot}`, p.cand.id])), lowest = picks.filter((p) => p.kind === 'car').sort((a, b) => a.cand.s - b.cand.s)[0];
  const c2 = { ...cand, car: [{ id: 'new', kind: 'car', s: lowest.cand.s * 1.2 }, ...cand.car] }; c2.car.sort((a, b) => b.s - a.s);
  const again = assign(c2, prev).picks.filter((p) => p.kind === 'car'); assert.ok(!again.some((p) => p.cand.id === 'new'), 'no flicker for a marginal newcomer');
  const c3 = { ...cand, car: [{ id: 'loud', kind: 'car', s: 50 }, ...cand.car] }; assert.ok(assign(c3, prev).picks.some((p) => p.cand.id === 'loud'), 'a much louder one comes in');
  // and the live graph
  const ctx = new FakeContext(), sound = new CitySound(ctx, ctx.destination, { rnd: seeded(3) }), [x, y] = street(nearest(DISTRICT.core, 1)), e = [x, y, 1.7];
  let most = 0;
  for (let k = 0; k < 60; k++) { const t = 4000 + k * 0.05; ctx.currentTime = k * 0.05; life.frame(t, 8.2, e, { rover: false }); sound.update(frameAt(e, 8.2, t), 0.05); most = Math.max(most, sound.info.voices); }
  assert.ok(most > 5 && most <= EAR.VOICES, `voices in use ${most}`);
  for (const [k, n] of Object.entries(sound.info.byKind)) assert.ok(n <= EAR.POOL[k], `${k} ${n}`);
});

test('the graph: silent and out of the audio graph from orbit and with no city near; a voice\'s panner is where the sim\'s car is', () => {
  const ctx = new FakeContext(), sound = new CitySound(ctx, ctx.destination, { rnd: seeded(9) }), [x, y] = street(nearest(DISTRICT.core, 1));
  const step = (k, fr) => { ctx.currentTime = k * 0.05; sound.update(fr, 0.05); };
  for (let k = 0; k < 10; k++) step(k, frameAt([x, y, 40000], 13, 5000 + k * 0.05));
  assert.equal(sound.connected, false, 'from orbit the city is not in the graph at all'); assert.equal(sound.info.active, false); assert.equal(sound.info.voices, 0);
  for (let k = 10; k < 30; k++) step(k, null);
  assert.equal(sound.connected, false);
  // down on the street
  const e = [x, y, 1.7]; life.frame(6000, 8.2, e, { rover: false });
  for (let k = 30; k < 50; k++) { ctx.currentTime = k * 0.05; life.frame(6000 + (k - 30) * 0.05, 8.2, e, { rover: false }); sound.update(frameAt(e, 8.2, 6000 + (k - 30) * 0.05), 0.05); }
  assert.equal(sound.connected, true); assert.ok(sound.info.active && sound.info.voices > 0);
  assert.ok(sound.root.gain.last > 0.9, 'faded in');
  const v = sound.byKind.car.find((q) => q.on && q.cand); assert.ok(v, 'a car voice is on');
  const sim = life.traffic.cars.find((c) => `c${c.id}` === v.cand.id), [px, py] = life.traffic.pose(sim);
  const rel = [(px - x) * AXES.r[0] + (py - y) * AXES.r[1] + (0.9 - 1.7) * AXES.r[2], (px - x) * AXES.u[0] + (py - y) * AXES.u[1] + (0.9 - 1.7) * AXES.u[2], -((px - x) * AXES.f[0] + (py - y) * AXES.f[1] + (0.9 - 1.7) * AXES.f[2])];
  assert.ok(Math.abs(v.pan.positionX.last - rel[0]) < 2 && Math.abs(v.pan.positionZ.last - rel[2]) < 2, `the panner (${v.pan.positionX.last.toFixed(1)}, ${v.pan.positionZ.last.toFixed(1)}) is where the car is (${rel[0].toFixed(1)}, ${rel[2].toFixed(1)}), in the ear's axes`);
  // the far ones are darker (air absorption) and quieter than the near ones
  const cars = sound.byKind.car.filter((q) => q.on && q.cand).sort((a, b) => a.cand.d - b.cand.d);
  if (cars.length > 1) { const a = cars[0], b = cars[cars.length - 1]; assert.ok(a.g.gain.last >= b.g.gain.last && a.lp.frequency.last >= b.lp.frequency.last); }
  // a cabin muffles the lot
  ctx.currentTime = 3; sound.update(frameAt(e, 8.2, 6001, { cabin: true }), 0.06); assert.ok(sound.cabin.frequency.last < 2000);
  // no frame again: it fades and leaves the graph
  for (let k = 0; k < 70; k++) { ctx.currentTime = 4 + k * 0.05; sound.update(null, 0.05); }
  assert.equal(sound.connected, false);
});

test('events come from the clock by hash: the same at any frame rate, scaled by the beds, and a club\'s clock keeps its own time', () => {
  const core = bedsOf(frameAt([...street(nearest(DISTRICT.core, 1)), 1.7], 12)), yard = bedsOf(frameAt([...street(nearest(DISTRICT.industrial, 1)), 1.7], 11));
  const rc = ratesOf(core), ry = ratesOf(yard);
  assert.ok(ry.press > 5 * rc.press && ry.clank > 5 * rc.clank, 'presses and clanks are the yard\'s'); assert.ok(rc.siren > ry.siren, 'sirens are the core\'s');
  const whole = eventsBetween(77, ry, 100, 160), split = [...eventsBetween(77, ry, 100, 130), ...eventsBetween(77, ry, 130, 160)];
  assert.deepEqual(whole, split, 'the same events however the time is cut');
  assert.deepEqual(eventsBetween(77, ry, 100, 160), whole, 'and every replay');
  assert.notDeepEqual(eventsBetween(78, ry, 100, 160), whole, 'a different seed, different events');
  const n = (rates, T = 600) => eventsBetween(5, rates, 0, T).filter((q) => q.stream === 'press').length;
  assert.ok(n(ry) > 40 && n({ ...ry, press: ry.press * 0.2 }) < n(ry) * 0.5, 'the rate scales the count');
  assert.equal(eventsBetween(5, { ...ry, press: 0 }, 0, 600).filter((q) => q.stream === 'press').length, 0);
  const a = clubClock('seed', 'club-a'), b = clubClock('seed', 'club-b'); assert.ok(a.bpm >= 118 && a.bpm <= 128);
  const sa = clubSteps(a, 10, 20), sb = clubSteps(b, 10, 20); assert.ok(sa.length > 40 && sa.every((q, i) => i === 0 || Math.abs(q.at - sa[i - 1].at - a.step) < 1e-9), 'steady steps');
  assert.ok(a.bpm !== b.bpm || a.phase !== b.phase, 'two doors never lock together'); void sb;
});

test('hearing a place: distance, the air\'s absorption, corners and the doppler shift behave', () => {
  assert.equal(distGain(2, 4), 1); assert.ok(distGain(40, 4) < distGain(10, 4) && Math.abs(distGain(8, 4) - 0.5) < 1e-9);
  assert.ok(absorbHz(10) > absorbHz(100) && absorbHz(100) > absorbHz(1000) && absorbHz(1) <= 19000 && absorbHz(1e6) >= 260);
  assert.equal(occlusion(0, lat(0) + 3, 1.7, 80, lat(0) + 3, 1.7), 0, 'along one street: clear');
  assert.equal(occlusion(lat(1) + 3, 0, 1.7, lat(1) + 3, 90, 1.7), 0);
  assert.equal(occlusion(0, 0, 1.7, 288, 288, 1.7), 1, 'across blocks: closed');
  assert.equal(occlusion(lat(0), 0, 1.7, 0, lat(0), 1.7), 0.65, 'round a corner');
  assert.equal(occlusion(0, 0, 400, 300, 300, 380, 30), 0, 'both above the roofs');
  const approach = doppler([100, 0, 0], [-20, 0, 0], [0, 0, 0], [0, 0, 0]), recede = doppler([100, 0, 0], [20, 0, 0], [0, 0, 0], [0, 0, 0]);
  assert.ok(approach > 1.04 && recede < 0.96 && Math.abs(doppler([100, 0, 0], [0, 20, 0], [0, 0, 0], [0, 0, 0]) - 1) < 0.01, 'rises approaching, falls receding, none across');
  assert.ok(CITY_LEVELS.master > 0 && CITY_LEVELS.car > 0);
});

test('the measures the rendered scenes are held to: levels, DC, tonality, clicks, the WAV and the downsample', () => {
  const sr = 22050, N = sr * 4, tone = new Float32Array(N), noise = new Float32Array(N); let a = 7;
  for (let i = 0; i < N; i++) { tone[i] = 0.3 * Math.sin((2 * Math.PI * 1000 * i) / sr); a = (a * 16807) % 2147483647; noise[i] = 0.1 * (a / 2147483647 * 2 - 1); }
  assert.ok(tonality(spectrum(tone), sr).db > 35, 'a pure tone is tonal'); assert.ok(tonality(spectrum(noise), sr).db < 20, 'noise is not');
  assert.ok(Math.abs(levels(tone).rmsDb - (20 * Math.log10(0.3 / Math.SQRT2))) < 0.05);
  const dc = noise.map((v) => v + 0.05); assert.ok(Math.abs(levels(dc).dc - 0.05) < 0.003);
  const loud = noise.map((v) => v * 12); assert.ok(levels(loud).clipped > 0 || levels(loud).peak > 0.999 || levels(loud).peak >= 1);
  assert.equal(clicks(noise).count, 0, 'noise has no clicks'); const hum = tone.map((v, i) => 0.6 * Math.sin((2 * Math.PI * 200 * i) / sr)), step = hum.slice(); for (let i = N / 2; i < N; i++) step[i] += 0.3; assert.equal(clicks(hum).count, 0); assert.ok(clicks(step).count >= 1, 'a step is a click');
  const sm = hum.map((v, i) => v + 0.3 * Math.min(1, i / 2000)); assert.equal(clicks(sm).count, 0, 'a ramp is not');
  assert.ok(bandShare(spectrum(tone), sr, 900, 1100) > 0.95);
  const d = decimate(tone, 2); assert.equal(d.length, N / 2); const w = wavBytes(d, sr / 2); assert.equal(w.length, 44 + d.length * 2); assert.equal(w.toString('ascii', 0, 4), 'RIFF');
});

// ───────── a stand-in for the Web Audio context: nodes, params that remember what they were last told ─────────
function seeded(n) { let a = n >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function param(v = 0) { return { value: v, last: v, setTargetAtTime(x) { this.last = x; }, setValueAtTime(x) { this.last = x; }, linearRampToValueAtTime(x) { this.last = x; }, exponentialRampToValueAtTime(x) { this.last = x; }, cancelScheduledValues() {}, connect() {} }; }
const PARAMS = /^(gain|frequency|Q|detune|playbackRate|pan|positionX|positionY|positionZ|threshold|knee|ratio|attack|release)$/;
class FakeNode {
  constructor(ctx, kind) { this.kind = kind; this.outs = new Set(); return new Proxy(this, { get(t, k) { if (k in t) return t[k]; if (typeof k === 'string' && PARAMS.test(k)) return (t[k] = param(1)); return undefined; }, set(t, k, v) { t[k] = v; return true; } }); }
  connect(d) { this.outs.add(d); return d; }
  disconnect() { this.outs.clear(); }
  start() {} stop() {}
}
class FakeContext {
  constructor() { this.currentTime = 0; this.sampleRate = 44100; this.destination = new FakeNode(this, 'destination'); this.nodes = 0; for (const k of ['Gain', 'BiquadFilter', 'Oscillator', 'BufferSource', 'Panner', 'StereoPanner', 'Convolver', 'WaveShaper', 'DynamicsCompressor']) this[`create${k}`] = () => { this.nodes++; return new FakeNode(this, k); }; }
  createBuffer(ch, n, sr) { const d = Array.from({ length: ch }, () => new Float32Array(n)); return { duration: n / sr, sampleRate: sr, length: n, getChannelData: (c) => d[c], copyToChannel: (a, c) => d[c].set(a) }; }
}
