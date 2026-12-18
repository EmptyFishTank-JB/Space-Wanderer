// City conditions and weather (stage A3, src/city/conditions.js and what reads it): the struct is deterministic from the seed and the clock and changes smoothly (fronts roll in over minutes), the climate
// varies with the latitude and the star, the rain empties the streets' open places and puts umbrellas up, traffic slows and thins, sky traffic lowers in fog, the thunder is made from the picture's
// own lightning, the wet hook is set when it rains, and the extra work stays bounded. (The card's draw is checked by tools/city-shots.mjs: the weather shots, zero readbacks.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { climateOf, conditionsAt, conditionsNow, setConditionsOverride, PRESETS, lookOf, shelterOf, trafficOf, skyTrafficOf, outdoorShare, umbrellaIn, boltsBetween, flashAt, thunderBetween, SLOT } from '../src/city/conditions.js';
import { planCity } from '../src/city/gen.js';
import { CityLife, Traffic, safeSpeed, pedestrians } from '../src/city/life.js';
import { folkAt, streetFrame, FolkBoxes, rainStreaks } from '../src/city/people.js';
import { emitFigure, FIGURE_BOXES } from '../src/city/figure.js';
import { bedsOf, ratesOf } from '../src/audio/city-ear.js';

const PADS = [{ x: -180, y: 330, r: 90 }, { x: -180, y: 110, r: 90 }, { x: -180, y: -110, r: 90 }, { x: -180, y: -330, r: 90 }];
const plan = planCity({ pop: 3_800_000, economy: 0.92, seed: 'wx-a', peoples: ['selleth', 'oru'] }, { pads: PADS });
const FIELDS = ['rain', 'fog', 'wind', 'snow', 'dust', 'heat', 'storm', 'overcast', 'cloud', 'wet'];
const cl = climateOf({ seed: 'merrow:climate', lat: 38, star: { cls: 'M' } });
const hourAt = (t) => (t / 3600) % 24;
// a clock time with a rain front well inside it (found by scanning, so the test needs no luck)
const rainT = (() => { for (let t = 0; t < 86400 * 10; t += 30) if (conditionsAt(cl, t, hourAt(t)).rain > 0.6) return t; return null; })();

test('the conditions are a pure function of the seed and the clock', () => {
  const a = conditionsAt(cl, 12345.5, 14), b = conditionsAt(climateOf({ seed: 'merrow:climate', lat: 38, star: { cls: 'M' } }), 12345.5, 14);
  assert.deepEqual(a, b);
  const c = conditionsAt(climateOf({ seed: 'elsewhere', lat: 38, star: { cls: 'M' } }), 12345.5, 14);
  let differs = 0; for (let t = 0; t < 86400; t += 600) if (JSON.stringify(conditionsAt(cl, t, 1)) !== JSON.stringify(conditionsAt(climateOf({ seed: 'elsewhere', lat: 38, star: { cls: 'M' } }), t, 1))) differs++;
  assert.ok(differs > 50, 'another seed has other weather'); void c;
  for (const k of FIELDS) assert.ok(a[k] >= 0 && a[k] <= 1, `${k} in range`);
  assert.equal(a.hour, 14);
});
test('it changes smoothly: fronts roll in over minutes, never in a step', () => {
  let last = null, worst = 0, rainy = 0, n = 0;
  for (let t = 0; t < 86400 * 4; t += 10) {
    const c = conditionsAt(cl, t, hourAt(t)); n++; if (c.rain > 0.3) rainy++;
    if (last) for (const k of FIELDS) worst = Math.max(worst, Math.abs(c[k] - last[k]));
    last = c;
  }
  assert.ok(worst < 0.09, `no field moves more than 0.09 in ten seconds (${worst.toFixed(3)})`);
  assert.ok(rainy / n > 0.04 && rainy / n < 0.6, `some rain, not all the time (${(rainy / n).toFixed(2)})`);
  assert.ok(rainT != null, 'a rainy moment exists');
  // (a front takes at least several minutes to arrive)
  const t0 = rainT; let up = t0; while (conditionsAt(cl, up, 1).rain > 0.05 && up > t0 - SLOT) up -= 10;
  assert.ok(t0 - up >= 150, `rain arrives over ${t0 - up} s`);
});
test('the climate varies with the latitude and the star', () => {
  const at = (lat, cls = 'G') => climateOf({ seed: 's', lat, star: { cls } });
  assert.ok(at(5).p.storm > at(60).p.storm, 'storms in the tropics');
  assert.ok(at(26).p.dust > at(5).p.dust * 3 && at(26).p.dust > at(50).p.dust * 3, 'the dry belt is dusty');
  assert.ok(at(75).p.snow > at(5).p.snow + 0.1 && at(75).temp < 0 && at(5).temp > 20, 'the pole snows, the equator is warm');
  assert.ok(at(45).p.fog > at(5).p.fog, 'fog in the temperate band');
  assert.ok(at(40, 'M').cloudy > at(40, 'F').cloudy, 'a red dwarf sky is cloudier');
  assert.ok(at(40, 'M').windy > at(40, 'F').windy, 'and windier');
  assert.ok(at(40).p.rain >= 0 && climateOf({ seed: 's', lat: 40, atmosphere: 'none' }).p.rain === 0, 'no air, no weather');
});
test('the debug override lays presets over the climate', () => {
  try {
    setConditionsOverride('storm'); const c = conditionsNow(cl, 100, 12);
    assert.equal(c.rain, PRESETS.storm.rain); assert.equal(c.storm, PRESETS.storm.storm); assert.equal(c.hour, 12);
    setConditionsOverride({ fog: 0.7 }); assert.equal(conditionsNow(cl, 100, 12).fog, 0.7);
    setConditionsOverride(null); assert.deepEqual({ ...conditionsNow(cl, 100, 12), seed: 0, flash: 0 }, { ...conditionsAt(cl, 100, 12), seed: 0, flash: 0 });
  } finally { setConditionsOverride(null); }
});
test('the look: fog thickens, overcast dims, the low cloud swallows the towers', () => {
  const clear = lookOf(PRESETS.clear, 0.6), fog = lookOf(PRESETS.fog, 0.6), rain = lookOf(PRESETS.rain, 0.6);
  assert.ok(fog.dens > clear.dens * 50, 'fog is far denser than clear air');
  assert.ok(fog.base < 150 && clear.base > 5000 && rain.base < 400, 'the cloud base drops in fog and rain');
  assert.ok(rain.dim < clear.dim && rain.gray > clear.gray, 'rain: dimmer and grayer daylight');
  assert.ok(lookOf(PRESETS.rain, -0.5).col.every((v) => v < 0.12), 'a rainy night stays dark');
});

const rain1 = { ...PRESETS.rain, rain: 1 };
test('people shelter in the rain: fewer out, the rest under cover or with umbrellas', () => {
  const eye = [700, 100, 2], dry = folkAt(plan, 19, 100, eye), wet = folkAt(plan, 19, 100, eye, { rain: 0.9 });
  assert.ok(dry.figs.length > 10, `a busy dry street (${dry.figs.length})`);
  assert.ok(wet.figs.length < dry.figs.length * 0.8, `fewer out in the rain (${wet.figs.length} of ${dry.figs.length})`);
  const ids = new Set(dry.figs.map((f) => f.id)); assert.ok(wet.figs.every((f) => ids.has(f.id)), 'the same people, fewer of them');
  const rolesDry = (r) => dry.figs.filter((f) => f.role === r).length, rolesWet = (r) => wet.figs.filter((f) => f.role === r).length;
  for (const r of ['sit', 'lawn', 'jog']) assert.ok(rolesWet(r) <= rolesDry(r) * 0.4 + 1, `the ${r} ones go in`);
  for (const r of ['vendor', 'crew']) assert.equal(rolesWet(r), rolesDry(r), `the ${r}s stay at work`);
  assert.ok(wet.figs.some((f) => f.umbrella) && !dry.figs.some((f) => f.umbrella), 'umbrellas in the rain only');
  const share = wet.figs.filter((f) => f.moving && f.umbrella).length / Math.max(1, wet.figs.filter((f) => f.moving).length); assert.ok(share > 0.4 || wet.figs.filter((f) => f.moving).length < 3, `most walkers have one (${share.toFixed(2)})`);
  assert.deepEqual(folkAt(plan, 19, 100, eye, { rain: 0.9 }).figs.map((f) => f.id), wet.figs.map((f) => f.id), 'a replay is the same street');
  assert.ok(outdoorShare('sit', 1) < outdoorShare('queue', 1) && outdoorShare('queue', 1) < 1 && shelterOf(PRESETS.rain) > 0.8 && shelterOf(PRESETS.clear) === 0);
  assert.ok(!umbrellaIn('vendor', true, 1, 0) && umbrellaIn('walk', true, 1, 0.1) && !umbrellaIn('walk', true, 0.05, 0.1));
  const B = { n: 0, parts: 0, part() { this.parts++; this.n++; } }, base = emitFigure(B, { x: 0, y: 0, z: 0, yaw: 0, pose: 'walk', id: 7 });
  const withU = emitFigure({ ...B, n: 0, part() { this.n++; } }, { x: 0, y: 0, z: 0, yaw: 0, pose: 'walk', id: 7, umbrella: true });
  assert.ok(withU > base && withU <= FIGURE_BOXES, `an umbrella is a few boxes more (${base} -> ${withU})`);
  const peds0 = pedestrians(plan, 8.2, [700, 100, 2], [], 0), peds1 = pedestrians(plan, 8.2, [700, 100, 2], [], 0.9);
  assert.ok(peds1.length < peds0.length, 'the walkers of the first life thin out too');
});
test('the rain draws streaks near the eye and puddles, a bounded number', () => {
  const B = new FolkBoxes(9000), eye = [700, 100, 2];
  const dry = streetFrame(plan, 13, 100, eye, B, { wet: 0, rain: 0 }), nDry = dry.n;
  const wet = streetFrame(plan, 13, 100, eye, B, { wet: 0.9, rain: 1 }), nWet = wet.n;
  assert.ok(wet.counts.streaks > 150 && wet.counts.streaks < 800, `streaks ${wet.counts.streaks}`);
  assert.ok(nWet > nDry + 150 && nWet <= 9000, 'streaks and puddles are boxes in the same buffer');
  const b2 = new FolkBoxes(2000); const a = rainStreaks(b2, eye, 5, 1); b2.reset(); const c = rainStreaks(b2, eye, 5, 1); assert.equal(a, c, 'a function of the clock');
  const b3 = new FolkBoxes(2000), h = rainStreaks(b3, eye, 5.0, 1), z0 = b3.a[2]; b3.reset(); rainStreaks(b3, eye, 5.2, 1); assert.ok(b3.a[2] !== z0 && h > 0, 'they fall');
  assert.equal(rainStreaks(new FolkBoxes(10), eye, 1, 0), 0);
  const hi = new FolkBoxes(9000); assert.equal(streetFrame(plan, 13, 100, [700, 100, 400], hi, { rain: 1 }).counts.streaks, undefined, 'none from high above');
});
test('traffic slows and thins in rain and fog, with longer gaps', () => {
  const dry = trafficOf(PRESETS.clear), wet = trafficOf(rain1), fog = trafficOf(PRESETS.fog);
  assert.deepEqual(dry, { speed: 1, gap: 1, density: 1 });
  assert.ok(wet.speed < 0.8 && wet.gap > 1.4 && wet.density < 1, 'rain');
  assert.ok(fog.speed < 0.9 && fog.gap > 1.2, 'fog');
  assert.ok(safeSpeed(30, 8, 1.8) < safeSpeed(30, 8, 1), 'a longer headway means a lower safe speed at the same gap');
  assert.equal(safeSpeed(30, 8), safeSpeed(30, 8, 1), 'dry as before');
  const mean = (slow) => { const L = new CityLife(plan, 'wx'); const eye = [700, 100, 2]; let v = 0, n = 0, cars = 0;
    for (let t = 1000; t < 1090; t += 0.25) { L.traffic.update(t, eye, 8.2, null, slow); if (t > 1040 && Math.round((t - 1040) / 0.25) % 8 === 0) { cars += L.traffic.cars.length; for (const c of L.traffic.cars) { v += c.v; n++; } } }
    return { v: v / Math.max(1, n), cars }; };
  const d = mean(dry), w = mean(wet);
  assert.ok(w.v < d.v * 0.95, `cars crawl in the rain (${w.v.toFixed(2)} vs ${d.v.toFixed(2)} m/s)`);
  assert.ok(w.cars < d.cars, `and there are fewer (${w.cars} vs ${d.cars})`);
  const L = new CityLife(plan, 'wx2'); const f0 = L.frame(100, 12, [700, 100, 2], { cond: PRESETS.rain }); assert.ok(f0.n > 0 && L.rain === PRESETS.rain.rain);
});
test('sky traffic is lower and slower in fog, and shows less far', () => {
  const clear = skyTrafficOf(PRESETS.clear), fog = skyTrafficOf(PRESETS.fog);
  assert.deepEqual(clear, { drop: 0, speed: 1, reach: 6500 });
  assert.ok(fog.drop > 30 && fog.speed < 0.85 && fog.reach < 3000);
  const L = new CityLife(plan, 'wx3'), eye = [-100, 0, 130];
  L.frame(1000, 22, eye, { cond: PRESETS.clear }); const dryN = L.counts.airDrawn;
  const L2 = new CityLife(plan, 'wx3'); L2.frame(1000, 22, eye, { cond: PRESETS.fog }); assert.ok(L2.counts.airDrawn <= dryN, 'fewer flyers in fog');
  let t = 1000; for (let i = 0; i < 40; i++) { t += 0.5; L2.frame(t, 22, eye, { cond: PRESETS.fog }); }
  assert.ok(L2.airLag > 3, `the flyers' own clock lags (${L2.airLag.toFixed(1)} s in 20 s)`);
  const jump = new CityLife(plan, 'wx3'); jump.frame(1000, 22, eye, { cond: PRESETS.fog }); jump.frame(900000, 22, eye, { cond: PRESETS.fog }); assert.ok((jump.airLag || 0) < 0.01, 'a clock jump adds no lag');
});
test('lightning and thunder come from the same bolts', () => {
  assert.equal(boltsBetween(9, 0, 600, 0).length, 0, 'no bolts without a storm');
  const bolts = boltsBetween(9, 0, 900, 1); assert.ok(bolts.length > 20 && bolts.length <= 100, `bolts ${bolts.length}`);
  const b = bolts[3]; assert.ok(flashAt(9, b.at + 0.02, 1) > 0.15 && flashAt(9, b.at + 20, 1) === 0 || flashAt(9, b.at + 20, 1) < 0.05, 'a flash at the bolt, dark after');
  const th = thunderBetween(9, 0, 900, 1); assert.ok(th.every((q) => q.at > 0), 'thunder arrives');
  const m = th.find((q) => q.dist === b.dist); assert.ok(m && Math.abs(m.at - (b.at + b.dist / 343)) < 1e-9, 'late by the sound\'s travel');
  assert.deepEqual(boltsBetween(9, 0, 900, 1), bolts, 'deterministic');
});
test('the sound reads the weather: the wet hook sets the rain bed, wind and gusts, thunder rate', () => {
  const fr = (o) => ({ plan, hour: 15, e: [700, 100, 2], air: 1, ...o });
  const dry = bedsOf(fr({})), wet = bedsOf(fr({ rain: 0.8, wind: 0.6, storm: 0.7, gust: 0.9 }));
  assert.equal(dry.rain, 0); assert.ok(wet.rain > 0.2 && wet.wind > 0.15 && wet.storm > 0.3, 'the beds follow the weather');
  assert.ok(ratesOf(wet).splash > 0 && ratesOf(wet).gust > 0 && ratesOf(dry).splash === 0 && ratesOf(dry).drip === 0);
});
test('the hand carries the conditions and the wet hook is set when it rains (render-post)', async () => {
  const { readFileSync } = await import('node:fs');
  const post = readFileSync(new URL('../src/flight/render-post.js', import.meta.url), 'utf8'), site = readFileSync(new URL('../src/city/site.js', import.meta.url), 'utf8');
  assert.match(site, /cond, look: lookOf\(cond/, 'cityHand makes cond and look');
  assert.match(post, /o\.post\.wet = cond\.wet/, 'o.post.wet is set from the weather');
  assert.match(post, /rain: o\.post\.wet \|\| 0, storm: cond\.storm/, 'the ear gets the rain, storm and wind');
  assert.match(post, /cloudCoverOf\(body\)/, 'the lights are hidden under cloud');
});
test('the cost is bounded: the conditions are a few hashes, the streaks a few hundred boxes', () => {
  const t0 = performance.now(); for (let i = 0; i < 20000; i++) conditionsNow(cl, i * 7.3, 12);
  const per = (performance.now() - t0) / 20000; assert.ok(per < 0.05, `${per.toFixed(4)} ms a call`);
  const B = new FolkBoxes(9000); let worst = 0; for (let i = 0; i < 40; i++) { B.reset(); worst = Math.max(worst, rainStreaks(B, [700 + i * 3, 100, 2], i, 1)); }
  assert.ok(worst <= 700, `at most ${worst} streaks`);
});
