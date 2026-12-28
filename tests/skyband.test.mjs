// The Milky Way in the sky: the band from the galaxy's light as seen from where you are, the core in its true
// direction, the real stars by their real brightness, a system's own frame turning all of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { MW, CATALOG, catalogStar, densityAt, galLonLat, absMagnitude } from '../src/space/milkyway.js';
import { neighbors, nearestStar } from '../src/space/galaxy.js';
import { getSystem } from '../src/space/system.js';
import { skyFor } from '../src/render/sky.js';
import { bandMap, bandLumAt, bandLum, bandPoints, bandLight, sightDensity, applyFrame } from '../src/render/skyband.js';

const S = MW1_SEED, space = data.space, D = 180 / Math.PI;
const sol = () => getSystem(S, 'real:sol', space);
/** The band's summed light over a patch of sky (longitudes and latitudes in deg). */
const patch = (map, l0, l1, b0, b1) => { let s = 0; for (let l = l0; l <= l1; l += 2) for (let b = b0; b <= b1; b += 1) s += bandLumAt(map, l, b); return s; };
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
const unit = (az, el) => [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];

test('from Sol the band is brightest toward Sagittarius, the core, and dimmer toward the anticenter', () => {
  const map = bandMap([0, 0, 0]);
  const core = patch(map, -20, 20, -20, 20), anti = patch(map, 160, 200, -20, 20);
  assert.ok(core > anti * 1.8, `core ${core.toFixed(0)}, anticenter ${anti.toFixed(0)}`);
  // a band: the plane brighter than the poles all the way round
  for (const l of [0, 60, 120, 180, 240, 300]) assert.ok(patch(map, l - 10, l + 10, -6, 6) > patch(map, l - 10, l + 10, 60, 80) * 2, `l ${l}`);
  // and the band's points crowd toward the core
  const pts = bandPoints(map), near = (d) => pts.filter((p) => angle(p.d, d) < 0.35).length;
  assert.ok(near([1, 0, 0]) > near([-1, 0, 0]) * 1.5, `${near([1, 0, 0])} points round the core, ${near([-1, 0, 0])} round the anticenter`);
});

test('a dark rift: the dust hides the plane toward the inner galaxy, the star clouds show above and below it', () => {
  const map = bandMap([0, 0, 0]);
  for (const l of [0, 10, 20, 30]) {
    const mid = bandLumAt(map, l, 0);
    assert.ok(mid < bandLumAt(map, l, 4) * 0.8 && mid < bandLumAt(map, l, -4) * 0.8, `l ${l}: plane ${mid.toFixed(0)}, b ±4 ${bandLumAt(map, l, 4).toFixed(0)} / ${bandLumAt(map, l, -4).toFixed(0)}`);
  }
});

test('the band map is the galaxy\'s own density summed, cached for each 250 ly, and different far away', () => {
  for (const p of [[0, 0, 0], [3000, -2000, 120], [20000, 300, -400], [-22000, 0, 0], [0, 0, 6000]]) {
    const a = sightDensity(p), b = densityAt(p, true).density;
    assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, b), `at ${p}: ${a} vs densityAt's ${b}`);
  }
  assert.equal(bandMap([10, -13, 3]), bandMap([0, 0, 0]), 'the start system shares Sol\'s map');
  const rim = bandMap([-22000, 0, 0]), inner = bandMap([20000, 0, 0]);
  assert.ok(bandLight(rim) < bandLight(bandMap([0, 0, 0])) && bandLight(inner) > bandLight(bandMap([0, 0, 0])), 'darker on the rim, brighter in the bulge');
  // out on the rim the galaxy is a glow over one side of the sky: the core's
  assert.ok(patch(rim, -30, 30, -15, 15) > patch(rim, 150, 210, -15, 15) * 20);
});

test('the catalog carries real magnitudes; absolute ones come from the distances', () => {
  for (const s of CATALOG) if (s.key !== 'sagittarius-a') assert.ok(Number.isFinite(s.absMag), `${s.key} has a magnitude`);
  assert.equal(catalogStar('sagittarius-a').absMag, null);
  assert.ok(Math.abs(catalogStar('sirius').absMag - 1.43) < 0.02);
  assert.ok(Math.abs(catalogStar('deneb').absMag - absMagnitude(1.25, 2615)) < 1e-12 && catalogStar('deneb').absMag < -8);
  assert.equal(catalogStar('sol').absMag, 4.83);
});

test('Sirius is the brightest star in Sol\'s sky, where it really is, and the real bright stars lead the list', () => {
  const sky = skyFor(S, { ...sol(), id: 'real:sol#galaxy', frame: null }, space); // (Sol's sky in the galaxy's frame, not its ecliptic's)
  const byMag = sky.stars.slice().sort((a, b) => a.m - b.m);
  assert.equal(byMag[0].name, 'Sirius');
  assert.ok(Math.abs(byMag[0].m - -1.46) < 0.01);
  assert.deepEqual(byMag.slice(0, 5).map((s) => s.name), ['Sirius', 'Canopus', 'Alpha Centauri', 'Arcturus', 'Vega']);
  // at its galactic longitude and latitude (Sol's sky in the galaxy's frame)
  const g = galLonLat(catalogStar('sirius').pos);
  assert.ok(Math.abs(((byMag[0].az * D + 360) % 360) - g.l) < 1e-6 && Math.abs(byMag[0].el * D - g.b) < 1e-6);
  // no made-up star near Sol is as bright from Sol as the real bright ones; Sol itself isn't in its own sky
  for (const s of sky.stars) if (!s.id.startsWith('real:')) assert.ok(s.m >= 2, `${s.id} at ${s.m.toFixed(2)}`);
  assert.ok(!sky.stars.some((s) => s.id === 'real:sol'));
  // Deneb, 2,615 ly off, is seen anyway
  assert.ok(sky.stars.some((s) => s.name === 'Deneb' && Math.abs(s.m - 1.25) < 0.01));
  // the core in its true direction
  assert.ok(Math.abs(sky.coreAz) < 1e-9 && Math.abs(sky.coreEl) < 1e-9);
});

test('the catalog stars by their brightness from wherever you are: the Sun from Alpha Centauri, Sirius fainter far off', () => {
  const ac = skyFor(S, getSystem(S, 'real:alpha-centauri', space), space);
  const sun = ac.stars.find((s) => s.name === 'Sol');
  assert.ok(sun && Math.abs(sun.m - 0.47) < 0.05, `the Sun from Alpha Centauri at ${sun && sun.m.toFixed(2)}`);
  const far = nearestStar(S, [600, 400, 0], space);
  const sky = skyFor(S, getSystem(S, far.id, space), space);
  assert.ok(!sky.stars.some((s) => s.name === 'Sirius'), 'Sirius too faint to see from 700 ly');
  assert.ok(sky.stars.some((s) => s.name === 'Deneb'), 'Deneb still bright');
  // the core's direction follows the system's place
  const dir = [MW.core[0] - far.pos[0], MW.core[1] - far.pos[1], MW.core[2] - far.pos[2]];
  assert.ok(Math.abs(sky.coreAz - Math.atan2(dir[1], dir[0])) < 1e-9 && Math.abs(sky.coreEl - Math.asin(dir[2] / Math.hypot(...dir))) < 1e-9);
});

test('a system\'s own frame turns every direction in its sky: the stars, the band and the core', () => {
  const base = { ...sol(), id: 'real:sol#galaxy', frame: null }; // (Sol's sky in the galaxy's frame, not its ecliptic's)
  // a rotation (any will do): the galaxy's x onto the system's y, its y and z tipped by 0.4 rad
  const c = Math.cos(0.4), s = Math.sin(0.4);
  const F = [[0, -c, s], [1, 0, 0], [0, s, c]];
  const plain = skyFor(S, base, space), turned = skyFor(S, { ...base, id: 'real:sol#turned', frame: F }, space);
  const sir = (sky) => sky.stars.find((x) => x.name === 'Sirius');
  const want = applyFrame(F, unit(sir(plain).az, sir(plain).el));
  assert.ok(angle(unit(sir(turned).az, sir(turned).el), want) < 1e-9, 'Sirius turned');
  assert.ok(angle(unit(turned.coreAz, turned.coreEl), applyFrame(F, [1, 0, 0])) < 1e-9, 'the core turned');
  assert.equal(turned.band.points.length, plain.band.points.length);
  for (const k of [0, 17, 999]) assert.ok(angle(turned.band.points[k].d, applyFrame(F, plain.band.points[k].d)) < 3e-8, `band point ${k}`); // (3e-8, was 1e-9: acos of a dot product one rounding below 1 is 1.5e-8, and the Milky Way map's version 2 moved which point is 999th; in v1 a quarter of all points were over 1e-9 too)
  // the same matrix given as nine numbers, row by row
  assert.deepEqual(applyFrame(F.flat(), [0.3, -0.2, 0.9]), applyFrame(F, [0.3, -0.2, 0.9]));
  assert.deepEqual(applyFrame(null, [1, 2, 3]), [1, 2, 3]);
});

test('band lookups agree with the map\'s own cells, and the map is the same from every system in its cell', () => {
  const map = bandMap([0, 0, 0]);
  assert.ok(Math.abs(bandLum(map, [1, 0, 0]) - bandLumAt(map, 0, 0)) < 1e-9);
  const a = skyFor(S, sol(), space), st = neighbors(S, [0, 0, 0], 20, space).find((x) => !x.real);
  const b = skyFor(S, getSystem(S, st.id, space), space);
  assert.equal(a.band.map, b.band.map);
  assert.equal(a.band.field, 1, 'the faint field as thick as it is from Sol');
});
