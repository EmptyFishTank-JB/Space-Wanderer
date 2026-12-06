// Sol's looks after review: every texture's north the pole on the ecliptic's north side (Pluto's heart and Charon's
// red cap turned over to it), Iapetus's poles bright, Tibet a brown plateau, Earth's pack ice sea, the giants' close
// mottling toned down by their weather, Mars's sky drawn, and the maps' textures built between frames.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LOOKS } from '../src/render/looks.js';
import { bodyTexture, bodyTextureLater, TEX_W, TEX_H } from '../src/render/celestial.js';
import { earthAt, EARTH_CLASSES } from '../src/render/earthmap.js';

/** A texel's color at a latitude and an east longitude (degrees). */
function at(tex, la, lo) {
  const fv = Math.max(0, Math.min(TEX_H - 1, Math.round((la / 180 + 0.5) * (TEX_H - 1))));
  const fu = ((Math.round((lo / 360) * TEX_W) % TEX_W) + TEX_W) % TEX_W, k = (fv * TEX_W + fu) * 3;
  return [tex.data[k], tex.data[k + 1], tex.data[k + 2]];
}
const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
/** The mean brightness of a patch round (la, lo), a few degrees across. */
const patchLum = (tex, la, lo, r = 4) => { let s = 0, n = 0; for (let a = -r; a <= r; a += 2) for (let o = -r; o <= r; o += 2) { s += lum(at(tex, la + a, lo + o)); n++; } return s / n; };

test("Pluto's heart and Charon's red cap lie south, as their texture's north is the pole on the ecliptic's north side", () => {
  const P = bodyTexture({ id: 'pluto', look: 'pluto', type: 'icy', atmosphere: 'thin' }, 7);
  // (Sputnik Planitia, at about 20°N 180°E by New Horizons' map: here 20°S 180°E, longitudes running the other way)
  assert.ok(patchLum(P, -18, 175) > patchLum(P, 18, 185) + 30, `the heart south: ${patchLum(P, -18, 175).toFixed(0)} against ${patchLum(P, 18, 185).toFixed(0)}`);
  assert.ok(patchLum(P, -18, 175) > 200);
  const C = bodyTexture({ id: 'charon', look: 'charon', type: 'icy' }, 7), red = (c) => c[0] - c[2];
  assert.ok(red(at(C, -80, 0)) > red(at(C, 80, 0)) + 25, 'Mordor Macula at the texture\'s south pole');
});

test("Iapetus's dark Cassini Regio stays at low and middle latitudes; both poles are bright", () => {
  const T = bodyTexture({ id: 'iapetus', look: 'iapetus', type: 'icy' }, 7);
  for (const la of [-82, 82]) assert.ok(patchLum(T, la, 270) > 150, `pole at ${la}°: ${patchLum(T, la, 270).toFixed(0)}`);
  assert.ok(patchLum(T, 0, 270) < 90, `the leading side dark: ${patchLum(T, 0, 270).toFixed(0)}`);
  assert.ok(patchLum(T, 0, 90) > 150, 'the trailing side bright');
});

test("Earth's map: Tibet and the Altiplano are high brown steppe, the Himalayas' snows still peaks; the Arctic pack ice is sea", () => {
  assert.equal(EARTH_CLASSES[earthAt(33, 88)], 'arid', 'the Plateau of Tibet');
  assert.equal(EARTH_CLASSES[earthAt(-18, -67.5 + 360)], 'arid', 'the Altiplano');
  const E = bodyTexture({ id: 'earth', look: 'earth', type: 'earth_like', atmosphere: 'thick' }, 7);
  const texel = (la, lo) => Math.max(0, Math.min(TEX_H - 1, Math.round((la / 180 + 0.5) * (TEX_H - 1)))) * TEX_W + (((Math.round((lo / 360) * TEX_W) % TEX_W) + TEX_W) % TEX_W);
  assert.equal(EARTH_CLASSES[earthAt(86, 0)], 'seaice');
  assert.equal(E.sea[texel(86, 0)], 1, 'the pack ice is sea: no rocks, plants or herds on it, no landing');
  assert.equal(E.sea[texel(10, 20)], 0, 'Africa is land');
});

test("the giants' close mottling is their weather's own: Uranus nearly featureless, Neptune and Saturn muted; Mars's sky drawn", () => {
  const W = (n) => LOOKS[n].weather;
  assert.ok(W('uranus').detailK <= 0.25 && W('neptune').detailK <= 0.6 && W('saturn').detailK <= 0.7);
  assert.ok(W('jupiter').detailK == null || W('jupiter').detailK >= 0.9, "Jupiter's storms keep their full detail");
  assert.ok(LOOKS.mars.skyK >= 0.6 && LOOKS.mars.air < LOOKS.mars.skyK);
});

test('a texture for the maps: built now without a browser, the same one the flight gets', () => {
  const b = { id: 'ganymede', look: 'ganymede', type: 'icy' };
  const t = bodyTextureLater(b, 7);
  assert.ok(t && t.data.length === TEX_W * TEX_H * 3);
  assert.equal(bodyTexture(b, 7), t);
});
