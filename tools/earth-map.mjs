// Earth's map for its look: a 384 × 192 equirectangular index map (each cell a class of ground or water), rasterized
// from Natural Earth's public-domain vectors and written as a small JS module, src/render/earthmap.js, run-length
// encoded, so node and the browser both have it with nothing fetched at run time.
//
//   node tools/earth-map.mjs <folder with the GeoJSON files> [out = src/render/earthmap.js]
//
// The files, from https://github.com/nvkelso/natural-earth-vector (its geojson/ folder; Natural Earth,
// naturalearthdata.com, is in the public domain):
//   ne_50m_land, ne_110m_lakes, ne_50m_glaciated_areas, ne_50m_antarctic_ice_shelves_polys (the land, the lakes, the ice)
//   ne_10m_bathymetry_K_200, ne_10m_bathymetry_H_3000 (the sea deeper than 200 m and than 3,000 m)
//   ne_50m_geography_regions_polys (the named deserts, steppes, basins, plateaus and mountain ranges)
// Land and water, the ice, the lakes and the sea's depths are Natural Earth's own. The kinds of ground (forest,
// steppe, desert...) are not in it: they're made here from the latitude (tundra, taiga, temperate, subtropical and
// tropical belts), a few rules for each continent's dry interiors and wet coasts, and the named regions (the Sahara is
// desert, the Amazon Basin jungle, the Himalayas peaks...). An approximation, close enough to read as Earth.
//
// The map's layout is the game's texture convention (celestial.js): row 0 is the south pole, row 191 the north pole
// (latitude = (row / 191 − 0.5) × 180°); column 0 is the prime meridian (Greenwich) and longitude grows east
// (longitude = column / 384 × 360°), so the texture's longitude 0, along the body's e1 axis at spin 0, is Greenwich.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const W = 384, H = 192, SS = 3; // (cells, and sub-samples a side in each: a cell's class is what covers most of it)
export const CLASSES = ['deep', 'ocean', 'shelf', 'lake', 'seaice', 'ice', 'tundra', 'taiga', 'forest', 'grass', 'desert', 'arid', 'savanna', 'jungle', 'mountain', 'peaks'];
const C = Object.fromEntries(CLASSES.map((k, i) => [k, i]));

const [dir, out = 'src/render/earthmap.js'] = process.argv.slice(2);
if (!dir) { console.error('usage: node tools/earth-map.mjs <folder with the Natural Earth GeoJSON files> [out]'); process.exit(1); }
const load = (name) => JSON.parse(readFileSync(join(dir, `${name}.geojson`), 'utf8')).features;

// the sub-samples' latitudes and longitudes (degrees), centered on the texture's own texel positions (kept half a degree
// off the poles: Natural Earth's polygons meet the poles along their edges, where a scanline finds nothing to cross)
const dLon = 360 / W, dLat = 180 / (H - 1);
const subLat = Array.from({ length: H * SS }, (_, r) => Math.max(-89.5, Math.min(89.5, ((Math.floor(r / SS) + ((r % SS) + 0.5) / SS - 0.5) * dLat) - 90)));
const subLon = Array.from({ length: W * SS }, (_, c) => { const l = (Math.floor(c / SS) + ((c % SS) + 0.5) / SS - 0.5) * dLon; return ((l + 540) % 360) - 180; });

/** How much of each cell (0..1) a feature's polygons cover: scanlines over the sub-samples, even-odd across its rings. */
function coverage(features, keep = () => true) {
  const cov = new Float32Array(W * H), hit = new Uint8Array(W * SS);
  for (const f of features) {
    if (!f.geometry || !keep(f)) continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
    // the edges, bucketed by the sub-rows they cross
    const rows = new Map();
    for (const poly of polys) for (const ring of poly) for (let k = 0; k < ring.length - 1; k++) {
      const [x0, y0] = ring[k], [x1, y1] = ring[k + 1];
      if (y0 === y1) continue;
      const lo = Math.min(y0, y1), hi = Math.max(y0, y1);
      for (let r = 0; r < H * SS; r++) {
        const la = subLat[r];
        if (la < lo || la >= hi) continue;
        let xs = rows.get(r);
        if (!xs) rows.set(r, (xs = []));
        xs.push(x0 + ((la - y0) * (x1 - x0)) / (y1 - y0));
      }
    }
    for (const [r, xs] of rows) {
      xs.sort((a, b) => a - b);
      hit.fill(0);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let c = 0; c < W * SS; c++) if (subLon[c] >= xs[k] && subLon[c] < xs[k + 1]) hit[c] = 1;
      const j = Math.floor(r / SS);
      for (let c = 0; c < W * SS; c++) if (hit[c]) cov[j * W + Math.floor(c / SS)] += 1 / (SS * SS);
    }
  }
  for (let i = 0; i < cov.length; i++) cov[i] = Math.min(1, cov[i]);
  return cov;
}

const land = coverage(load('ne_50m_land'));
const lakes = coverage(load('ne_110m_lakes'));
const ice = coverage([...load('ne_50m_glaciated_areas'), ...load('ne_50m_antarctic_ice_shelves_polys')]);
const shelfOff = coverage(load('ne_10m_bathymetry_K_200')); // (deeper than 200 m: off the shelf)
const deep = coverage(load('ne_10m_bathymetry_H_3000'));
const regions = load('ne_50m_geography_regions_polys');

// the named regions that decide the ground where they are, most particular last (so a desert inside a plateau wins)
const NAMED = [
  // the great plains, steppes and savannas
  [['KAZAKH STEPPE', 'PONTIC STEPPE', 'GREAT PLAINS', 'PAMPAS', 'MONGOLIAN PLATEAU', 'KAZAKH UPLAND', 'Iwembere Steppe', 'Loess Plateau', 'MURRAY-DARLING BASIN', 'PANTANAL', 'Entre Rios'], 'grass'],
  [['SAHEL', 'LLANOS', 'GRAN CHACO', 'CHACO BOREAL', 'CHACO AUSTRAL', 'DECCAN PLATEAU', 'BRAZILIAN HIGHLANDS', 'PLANALTO CENTRAL', 'PLANALTO DO MATO GROSSO', 'KATANGA PLATEAU', 'Bié Plateau', 'Huíla Plateau', 'Adamawa Plateau', 'GREAT ARTESIAN BASIN', 'KIMBERLEY PLATEAU', 'CAPE YORK PEN.', 'ARNHEM LAND', 'SUDD'], 'savanna'],
  [['AMAZON BASIN', 'CONGO BASIN', 'SELVAS', 'YUNGAS', 'GUIANA SHIELD', 'Amazon Delta'], 'jungle'],
  [['BARREN GROUNDS', 'Bol’shezemel’skaya Tundra', 'NORTH SLOPE', 'TAYMYR PENINSULA', 'YAMAL PENINSULA', 'GYDA PENINSULA', 'NORTH SIBERIAN LOWLAND', 'CHUKCHI PENINSULA', 'KOLYMA LOWLAND'], 'tundra'],
  // the dry lands
  [['KALAHARI DESERT', 'CAATINGAS', 'PUNJAB', 'GREAT BASIN', 'COLORADO PLATEAU', 'WESTERN PLATEAU', 'NULLARBOR PLAIN', 'Junggar Basin', 'Qaidam Basin', 'Ustyurt Plateau', 'TURAN LOWLAND', 'BAJA CALIFORNIA', 'SOMALI PENINSULA', 'Ogaden', 'BALUCHISTAN', 'PATAGONIA', 'ALTI-PLANICIE MEXICANA', 'Edwards Plateau', 'CASPIAN DEPRESSION', 'Mesopotamia', 'ANATOLIA', 'PLATEAU OF TIBET', 'ALTIPLANO'], 'arid'], // (the high plateaus: brown steppe, not snow)
  [['SAHARA', 'GOBI DESERT', 'RUB’ AL KHALI', 'NAMIB DESERT', 'WESTERN DESERT', 'NUBIAN DESERT', 'LIBYAN DESERT', 'GREAT SANDY DESERT', 'GREAT VICTORIA DESERT', 'Gibson Desert', 'THAR DESERT', 'SYRIAN DESERT', 'GARAGUM DESERT', 'QIZILQUM DESERT', 'DESIERTO DE ATACAMA', 'TAKLIMAKAN DESERT', 'TARIM BASIN', 'LUT DESERT', 'CHIHUAHUAN DESERT', 'SONORAN DESERT', 'Mu Us Desert', 'BETPAQDALA DESERT', 'Great Salt Lake Desert', 'ARABIAN PENINSULA'], 'desert'],
  // the mountains: the great ranges' snows, and the rest
  [['ROCKY MOUNTAINS', 'ATLAS MOUNTAINS', 'ZAGROS MOUNTAINS', 'ELBURZ MTS.', 'URAL MOUNTAINS', 'APPALACHIAN MTS.', 'GREAT DIVIDING RANGE', 'ETHIOPIAN HIGHLANDS', 'ALTAY MOUNTAINS', 'CARPATHIAN MOUNTAINS', 'KJØLEN MOUNTAINS', 'DRAKENSBERG', 'BROOKS RANGE', 'CASCADE RANGE', 'COAST MOUNTAINS', 'ALASKA RANGE', 'VERKHOYANSK RANGE', 'STANOVOY RANGE', 'EASTERN SAYAN MTS.', 'QUILIAN MOUNTAINS', 'ALTUN MTS.', 'HEJAZ MTS.', 'ASIR MTS.', 'TIBESTI MTS.', 'AHAGGAR MTS.', 'APPENNINI', 'Central Highlands'], 'mountain'],
  [['HIMALAYAS', 'KARAKORAM RA.', 'PAMIRS', 'HINDU KUSH', 'KUNLUN MOUNTAINS', 'TIAN SHAN', 'ALPS', 'CAUCASUS MTS.'], 'peaks'],
];
const named = NAMED.map(([names, cls]) => ({ cls: C[cls], cov: coverage(regions, (f) => names.includes(f.properties.NAME)) }));
const andes = coverage(regions, (f) => f.properties.NAME === 'ANDES');

const box = (la, lo, la0, la1, lo0, lo1) => la >= la0 && la < la1 && lo >= lo0 && lo < lo1;
/** The ground by climate where no named region says otherwise: latitude belts, each continent's dry and wet sides. */
function climate(la0, lo0) {
  // (the belts' edges wander a few degrees north and south along the longitude, as the tree line and the deserts' do,
  // and the regions' east and west edges wander along the latitude)
  const la = la0 + 2.5 * Math.sin(lo0 * 0.11 + 0.7) + 1.5 * Math.sin(lo0 * 0.29 + 2.1), a = Math.abs(la);
  const lo = lo0 + 4 * Math.sin(la0 * 0.23 + 1.3) + 2 * Math.sin(la0 * 0.61);
  if (la >= 66) return C.tundra;
  if (la >= 58) return box(la, lo, 58, 66, -95, -55) ? C.tundra : C.taiga; // (Hudson Bay to Labrador: tundra further south)
  if (la >= 48) {
    if (box(la, lo, 48, 58, -130, -60) || box(la, lo, 48, 58, 55, 145)) return C.taiga; // (Canada, Siberia)
    return C.forest;
  }
  if (a >= 30) {
    if (box(la, lo, 35, 48, 50, 120)) return C.grass; // (Central Asia's steppe)
    if (box(la, lo, 30, 48, -122, -100)) return C.arid; // (the American West)
    if (box(la, lo, 30, 37, -10, 60)) return C.arid; // (North Africa's north, the Middle East)
    if (box(la, lo, -40, -30, 115, 145)) return C.arid; // (southern Australia's interior)
    if (box(la, lo, -48, -30, -72, -62)) return C.arid; // (east of the Andes, south)
    if (box(la, lo, -35, -30, 17, 30)) return C.grass; // (the Karoo and the veld)
    return C.forest;
  }
  if (a >= 23) {
    if (box(la, lo, 23, 30, -100, -75) || box(la, lo, 23, 30, 100, 125) || box(la, lo, -30, -23, -56, -40) || box(la, lo, -30, -23, 146, 155) || box(la, lo, 23, 30, 85, 100)) return C.forest; // (the wet east sides)
    if (box(la, lo, -30, -23, 25, 33)) return C.grass;
    return C.arid;
  }
  if (a >= 10) {
    if (box(la, lo, 10, 23, 95, 125) || box(la, lo, 10, 20, -92, -77) || box(la, lo, 10, 16, 73, 77) || box(la, lo, -23, -10, -50, -40) || box(la, lo, -23, -12, 43, 51)) return C.jungle;
    if (box(la, lo, 10, 23, -20, 60) && la > 15) return C.arid; // (the Sahara's southern fringe, Arabia)
    if (box(la, lo, -23, -10, 115, 140)) return C.arid; // (northern Australia's interior)
    return C.savanna;
  }
  if (box(la, lo, -10, 10, 33, 52)) return C.savanna; // (East Africa's highlands and plains)
  if (box(la, lo, -10, -3, -45, -35)) return C.arid; // (the sertão)
  return C.jungle;
}

const map = new Uint8Array(W * H);
for (let j = 0; j < H; j++) {
  const la = (j / (H - 1) - 0.5) * 180;
  for (let i = 0; i < W; i++) {
    const k = j * W + i, lo = (((i / W) * 360 + 540) % 360) - 180;
    const isLand = land[k] - lakes[k] >= 0.5 || (ice[k] >= 0.5 && land[k] + ice[k] >= 0.5);
    if (!isLand) {
      if (lakes[k] >= 0.5 && land[k] >= 0.5) map[k] = C.lake;
      else if (la >= 79 || (la >= 71 && lo > -125 && lo < -60)) map[k] = C.seaice; // (the Arctic's pack ice, at its yearly mean)
      else map[k] = shelfOff[k] < 0.5 ? C.shelf : deep[k] >= 0.5 ? C.deep : C.ocean;
      continue;
    }
    if (ice[k] >= 0.5 || la < -60) { map[k] = C.ice; continue; }
    let cls = climate(la, lo);
    if (andes[k] >= 0.5) cls = Math.abs(la) < 35 && Math.abs(la) > 12 ? C.peaks : C.mountain;
    for (const n of named) if (n.cov[k] >= 0.5) cls = n.cls;
    map[k] = cls;
  }
}

// run-length coded, as bytes: a byte's high nibble the class, its low nibble the run (1..15), or 0 for a long run
// (its length less 16 in the next byte); in rows from the south pole, each row from the prime meridian east
const bytes = [];
for (let k = 0; k < map.length;) {
  let n = 1;
  while (k + n < map.length && map[k + n] === map[k] && n < 271) n++;
  if (n < 16) bytes.push((map[k] << 4) | n);
  else bytes.push(map[k] << 4, n - 16);
  k += n;
}
const b64 = Buffer.from(bytes).toString('base64');
const lines = b64.match(/.{1,116}/g).map((l) => `  '${l}'`).join(' +\n');
const counts = CLASSES.map((c, i) => `${c} ${((map.filter((v) => v === i).length / map.length) * 100).toFixed(1)}%`).join(', ');
writeFileSync(out, `// Earth's map: made by tools/earth-map.mjs from Natural Earth's public-domain vectors (naturalearthdata.com); not to
// be edited by hand, but made again with the tool. ${W} × ${H} cells, each a class of ground or water (EARTH_CLASSES), in the
// texture convention: row 0 the south pole, row ${H - 1} the north pole; column 0 the prime meridian (Greenwich), longitude
// growing east. Land, ice, lakes and the sea's depths are Natural Earth's; the kinds of ground are the tool's
// approximation (by latitude, each continent's dry interiors and wet coasts, and the named regions).
// ${counts}.
export const EARTH_W = ${W}, EARTH_H = ${H};
export const EARTH_CLASSES = [${CLASSES.map((c) => `'${c}'`).join(', ')}];
/** The classes that are water (sea, lake, the pack ice over the sea). */
export const EARTH_WATER = [${['deep', 'ocean', 'shelf', 'lake', 'seaice'].map((c) => C[c]).join(', ')}];
const RLE =
${lines};
let grid = null;
/** The map, decoded once: a Uint8Array of ${W} × ${H} class indices, row by row from the south pole. */
export function earthMap() {
  if (grid) return grid;
  const s = atob(RLE), g = new Uint8Array(EARTH_W * EARTH_H);
  for (let i = 0, k = 0; i < s.length; i++) {
    const b = s.charCodeAt(i), c = b >> 4;
    let n = b & 15;
    if (!n) n = 16 + s.charCodeAt(++i);
    g.fill(c, k, k + n); k += n;
  }
  return (grid = g);
}
/** The class at a latitude and an east longitude (degrees): the nearest cell's. */
export function earthAt(latDeg, lonDeg) {
  const j = Math.max(0, Math.min(EARTH_H - 1, Math.round((latDeg / 180 + 0.5) * (EARTH_H - 1))));
  const i = ((Math.round((lonDeg / 360) * EARTH_W) % EARTH_W) + EARTH_W) % EARTH_W;
  return earthMap()[j * EARTH_W + i];
}
`);
console.log(`${out}: ${bytes.length} bytes of runs, ${b64.length} characters; ${counts}`);
// a look at it in the terminal: every fourth cell, north up
const ch = '~=-o*#t^fgdasjMP';
for (let j = H - 1; j >= 0; j -= 6) { let s = ''; for (let i = 0; i < W; i += 3) s += ch[map[j * W + i]]; if (process.env.SHOW) console.log(s); }
