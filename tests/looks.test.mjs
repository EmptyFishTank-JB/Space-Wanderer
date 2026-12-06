// The looks of worlds made by hand (src/render/looks.js): every look Sol's data names is there and paints; Mavis
// 1102, Damian 1020 and the generated worlds paint exactly as they did before the looks had a registry; Earth's map
// puts land and sea where they are; the giants fly in their real weather.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { LOOKS, lookOf, lookAir, dirAt } from '../src/render/looks.js';
import { bodyTexture, craterSpots, typePalette, airK, rimOf, skyOf, TEX_W, TEX_H } from '../src/render/celestial.js';
import { earthMap, earthAt, EARTH_W, EARTH_H, EARTH_CLASSES, EARTH_WATER } from '../src/render/earthmap.js';
import { weatherOf, MAVIS_WEATHER } from '../src/flight/atmosphere.js';
import { wetAt } from '../src/flight/world3d.js';

const SOL = JSON.parse(readFileSync(new URL('../data/sol.json', import.meta.url), 'utf8'));
const SOL_BODIES = [...SOL.planets, ...SOL.small, ...SOL.moons];
const hashOf = (a) => (a ? createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex').slice(0, 16) : null);
const simOf = (s) => ({ id: s.id, name: s.name, look: s.look, type: s.type, atmosphere: s.atmosphere || 'none', radiusKm: s.radiusKm });

test('every look Sol\'s data names is in the registry and paints a texture of its own', () => {
  const looks = [...new Set(SOL_BODIES.map((b) => b.look))];
  assert.ok(looks.length >= 30, `${looks.length} looks`);
  for (const name of looks) {
    const s = SOL_BODIES.find((b) => b.look === name), b = simOf(s), L = lookOf(b);
    assert.ok(L, `${name} is a look`);
    assert.equal(L, LOOKS[name]);
    const t = bodyTexture(b, 7);
    assert.equal(t.data.length, TEX_W * TEX_H * 3, name);
    // a face, not a flat color: the texels differ, and none is NaN (it would read as 0 in the array, so check the spread)
    let lo = 255, hi = 0;
    for (let i = 0; i < t.data.length; i += 37) { lo = Math.min(lo, t.data[i]); hi = Math.max(hi, t.data[i]); }
    assert.ok(hi - lo > 6, `${name} varies: ${lo}..${hi}`);
    const pal = typePalette(b);
    assert.ok(pal.a || pal.ocean || pal.base, `${name} has a color to be seen as a dot by`);
  }
  // the hazes and the clouds: Venus's and Titan's whole sky, Earth's weather; Earth's seas
  for (const name of ['venus', 'titan', 'earth']) assert.ok(bodyTexture(simOf(SOL_BODIES.find((b) => b.look === name)), 7).clouds, `${name} has clouds`);
  assert.deepEqual(bodyTexture({ id: 'venus', look: 'venus', type: 'rocky', atmosphere: 'crushing' }, 7).cloudC, LOOKS.venus.cloudC);
  assert.ok(bodyTexture({ id: 'earth', look: 'earth', type: 'earth_like', atmosphere: 'thick' }, 7).sea);
  // a look that isn't one: drawn from its type, as before
  assert.equal(lookOf({ id: 'x', look: 'nowhere', type: 'rocky' }), null);
  assert.equal(lookOf({ id: 'x', look: 'constructor', type: 'rocky' }), null);
});

test('a look\'s texture is the same in any system; a shared look is each body\'s own', () => {
  const jup = { id: 'jupiter', look: 'jupiter', type: 'gas_giant', atmosphere: 'giant' };
  assert.equal(bodyTexture(jup, 1), bodyTexture({ ...jup, id: 'p5' }, 99), 'keyed by the look, not the system or the id');
  const a = bodyTexture({ id: 'pallas', look: 'asteroid', type: 'rocky', atmosphere: 'none' }, 1), b = bodyTexture({ id: 'juno', look: 'asteroid', type: 'rocky', atmosphere: 'none' }, 1);
  assert.notEqual(hashOf(a.data), hashOf(b.data), 'two asteroids, two faces');
  assert.equal(hashOf(bodyTexture({ id: 'pallas', look: 'asteroid', type: 'rocky', atmosphere: 'none' }, 5).data), hashOf(a.data));
});

test('Mavis 1102, Damian 1020 and the generated worlds paint exactly as before the registry (byte for byte)', () => {
  // [data, clouds, glow, craters] hashes, taken from the code before looks.js
  const PINS = {
    mavis: ['cfddaac19e1ccf0e', null, '40c21f08e9ac6ae1', 'e3b0c44298fc1c14'],
    damian: ['903f8de18d5d97b9', 'cfff9c8478352847', null, 'e3b0c44298fc1c14'],
    rocky: ['e7be621c315b9246', null, null, '6c37a20cb439087c'],
    high_metal: ['7154419104cb7f6a', null, null, '2eb511f792e087f1'],
    metal_rich: ['193ba65a76f42ad0', null, null, 'ed8ba16667afbc64'],
    icy: ['66ec5e3693bdbf68', null, null, 'e3b0c44298fc1c14'],
    earth_like: ['270a64fc32d0ba70', '58bf744099b1cb62', null, 'e3b0c44298fc1c14'],
    water_world: ['b24452c5257b33c3', '37b953ef234c855b', null, 'e3b0c44298fc1c14'],
    ammonia: ['0de7c2fab3df9b37', '20c3205fa7387ee7', null, 'e3b0c44298fc1c14'],
    gas_giant: ['2d0b22198edb32ad', null, null, 'e3b0c44298fc1c14'],
    ice_giant: ['5e26d18990f85ffb', null, null, 'e3b0c44298fc1c14'],
  };
  const BODIES = [
    ['mavis', { id: 'pin-mavis', look: 'mavis', authored: 'mavis', type: 'gas_giant', atmosphere: 'giant', rings: true, hue: 0.3 }, 99],
    ['damian', { id: 'pin-damian', look: 'damian', authored: 'damian', type: 'water_world', atmosphere: 'thick' }, 1],
    ...['rocky', 'high_metal', 'metal_rich', 'icy', 'earth_like', 'water_world', 'ammonia', 'gas_giant', 'ice_giant'].map((type, k) => [type, { id: `pin-${type}`, type, atmosphere: ['earth_like', 'water_world', 'ammonia'].includes(type) ? 'thick' : ['gas_giant', 'ice_giant'].includes(type) ? 'giant' : k % 2 ? 'thin' : 'none', hue: 0.37 }, 4242]),
  ];
  for (const [name, b, seed] of BODIES) {
    const t = bodyTexture(b, seed);
    assert.deepEqual([hashOf(t.data), hashOf(t.clouds), hashOf(t.glow), hashOf(new Float64Array(craterSpots(b, seed).flatMap((q) => [...q.c, q.rad])))], PINS[name], name);
  }
  // and what's drawn round them: Mavis's weather the same object, its air and rim as they were; a generated world's air
  assert.equal(weatherOf({ id: 'p4', b: { authored: 'mavis' }, type: 'gas_giant' }), MAVIS_WEATHER);
  assert.equal(weatherOf({ id: 'p4', b: { look: 'mavis', authored: 'mavis' }, type: 'gas_giant' }), MAVIS_WEATHER);
  assert.deepEqual(rimOf({ look: 'mavis', type: 'gas_giant' }), [125, 96, 168]);
  assert.equal(airK({ type: 'rocky', atmosphere: 'crushing' }), 0, 'a generated crushing world, as it was');
  assert.equal(airK({ look: 'damian', type: 'water_world', atmosphere: 'thick' }), 0.8);
});

test('Earth\'s map: Africa is land, the middle of the Pacific is sea, and the seas you see are the seas you can\'t land on', () => {
  const g = earthMap(), wet = (c) => EARTH_WATER.includes(c);
  assert.equal(g.length, EARTH_W * EARTH_H);
  assert.ok(g.every((c) => c < EARTH_CLASSES.length));
  for (const [la, lo] of [[5, 20], [0, 25], [-15, 25], [20, 10], [-25, 25], [10, 40]]) assert.ok(!wet(earthAt(la, lo)), `Africa at ${la}, ${lo}: ${EARTH_CLASSES[earthAt(la, lo)]}`);
  for (const [la, lo] of [[0, 210], [10, 200], [-30, 220], [30, 180], [-10, 240]]) assert.ok(wet(earthAt(la, lo)), `the Pacific at ${la}, ${lo}: ${EARTH_CLASSES[earthAt(la, lo)]}`);
  // the texture's convention: row 0 the south pole (Antarctica's ice), column 0 Greenwich (London is land, the Gulf of Guinea sea)
  assert.equal(EARTH_CLASSES[g[0]], 'ice');
  assert.ok(!wet(earthAt(51.5, 0)) && wet(earthAt(0, 0)) && EARTH_CLASSES[earthAt(-80, 100)] === 'ice' && EARTH_CLASSES[earthAt(-89, 0)] === 'ice');
  assert.ok(EARTH_CLASSES[earthAt(23, 13)] === 'desert' && ['jungle', 'savanna'].includes(EARTH_CLASSES[earthAt(-3, -60 + 360)]), 'the Sahara, the Amazon');
  // wetAt reads the map's own sea mask (not the texture's blue), on a world turned any way
  const body = { id: 'earth', type: 'earth_like', seas: true, b: { id: 'earth', look: 'earth', type: 'earth_like', atmosphere: 'thick' }, texSeed: 3, basis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };
  const n = (la, lo) => { const d = dirAt(la, lo); return [d[0], d[2], d[1]]; }; // (the texture's frame has y up; the body's, z)
  for (const [la, lo] of [[5, 20], [-15, 25], [45, 100], [40, 260]]) assert.equal(wetAt(body, n(la, lo)), false, `dry at ${la}, ${lo}`);
  for (const [la, lo] of [[0, 210], [-30, 220], [0, 0], [-40, 60]]) assert.equal(wetAt(body, n(la, lo)), true, `wet at ${la}, ${lo}`);
  const t = bodyTexture(body.b, 3);
  let agree = 0, n2 = 0;
  for (let k = 0; k < TEX_W * TEX_H; k += 97) { n2++; const [r, gg, b] = [t.data[k * 3], t.data[k * 3 + 1], t.data[k * 3 + 2]]; if ((t.sea[k] === 1) === (b > r * 1.25 && b > gg)) agree++; }
  assert.ok(agree / n2 > 0.9, `the sea looks like sea: ${agree} of ${n2}`);
});

test('the giants fly in their real weather; Venus\'s crushing air glows; the craters stamped in the ground are the real ones', () => {
  const J = weatherOf({ id: 'jupiter', b: { look: 'jupiter' }, type: 'gas_giant' });
  assert.equal(J.id, 'jupiter');
  assert.ok(Math.abs(J.storm.latitude * 180 / Math.PI + 22.2) < 0.5 && J.storm.windMS > 0, 'the Great Red Spot at 22°S, an anticyclone (anticlockwise in the south)');
  assert.ok(J.jets.some((j) => Math.abs(j.latitude * 180 / Math.PI - 23.7) < 1 && j.eastMS > 140), 'the 24°N jet');
  assert.ok(weatherOf({ id: 'neptune', b: { look: 'neptune' }, type: 'ice_giant' }).jets.some((j) => j.latitude === 0 && j.eastMS < -300), 'Neptune\'s retrograde equator');
  assert.equal(lookAir({ look: 'venus', atmosphere: 'crushing' }), 1);
  assert.equal(airK({ look: 'venus', type: 'rocky', atmosphere: 'crushing' }), 1);
  assert.equal(lookAir({ look: 'eris', atmosphere: 'crushing' }), 1, 'any crushing air with a look');
  assert.equal(lookAir({ look: 'moon', atmosphere: 'none' }), null);
  assert.deepEqual(skyOf({ look: 'mars', type: 'rocky', atmosphere: 'thin' }), LOOKS.mars.sky);
  // the Moon's Tycho at 43.3°S 11.2°W; Mimas's Herschel a third of its width
  const near = (spots, la, lo, r) => spots.some(({ c, rad }) => { const d = dirAt(la, lo); return c[0] * d[0] + c[1] * d[1] + c[2] * d[2] > Math.cos(0.01) && Math.abs(rad * 180 / Math.PI - r) < 0.5; });
  assert.ok(near(craterSpots({ id: 'moon', look: 'moon', type: 'rocky' }, 1), -43.3, -11.2, 1.5), 'Tycho');
  assert.ok(near(craterSpots({ id: 'mimas', look: 'mimas', type: 'icy' }, 1), -1.4, 248.2, 20.1), 'Herschel');
  assert.equal(craterSpots({ id: 'earth', look: 'earth', type: 'earth_like' }, 1).length, 0);
  assert.equal(craterSpots({ id: 'pallas', look: 'asteroid', type: 'rocky' }, 1).length, 9);
});
