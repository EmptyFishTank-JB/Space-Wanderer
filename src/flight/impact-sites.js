// Where a world's craters and volcanoes are (terrain version 3 stage 4; the profiles are impacts.js). Sol's famous ones stand in their TRUE PLACES with real sizes (the Moon's basins, maria and big
// craters, Mars's Olympus Mons, Tharsis and Hellas, Earth's volcanoes and Meteor Crater, Mercury's Caloris, Venus's shields, Io's paterae, and every crater a world's look paints); Sol's worlds'
// own drama is only in the generated craters under them. A generated world's are placed by its geology: shields at the hotspots (Mars-scale where gravity is low), stratovolcanoes along the plates'
// ranges, cinder cone fields and calderas round them, lava plains in the low basins, big basins on an old airless world, and craters in cells everywhere (impacts.js), as dense as its air and
// surface age let them be. A world's record may weight it (body.b.landforms; docs/terrain/contract.md 3a): craters (the density, 0 none), craterAge (the surface's age, 0 young .. 1 old and
// saturated), volcanism (how many volcanoes, 0 none), maria (lava plains, 0 none). Pure.
import { hash } from '../render/gfx.js';
import { lookOf, MARIA } from '../render/looks.js';
import { craterSpots } from '../render/celestial.js';
import { IMP, makeFeat, craterParams, degradeOf, classCell, CR_K, CR_LMIN } from './impacts.js';
import { dirAtBody, eastNorth } from './dry-regions.js';
import { isSol } from './geology.js';

const D = Math.PI / 180, G0 = 9.81;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ordOf = (t) => Math.floor((1 - clamp01(t)) * 16777215);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A world's knobs over its defaults (the defaults from its record: geology.js). */
export function impactKnobs(body, G) {
  const own = (body.b && body.b.landforms) || body.landforms || {}, b = body.b || {}, sol = isSol(body);
  const thick = (b.atmosphere || body.atmosphere) === 'thick' || (b.atmosphere || body.atmosphere) === 'crushing';
  const age = G.airless ? (b.volcanism ? 0.25 : G.activity < 0.6 ? 0.92 : 0.6) : thick ? 0.35 : 0.7;
  // (active: many; a living world or one with plates: its arcs; a big rocky world: a few old extinct shields, as Mars has; a small or icy world with none: none)
  const type = b.type || body.type, living = type === 'earth_like';
  // (a world drawn from a look of its own, made by hand (Kelvaris, Nyxar), grows none until its record asks: its landforms are its own job)
  const own0 = sol || !!lookOf(b);
  const volc = own0 ? 0 : b.volcanism ? 0.8 : (b.tempK || 0) > 600 ? 0.6 : living ? 0.3 : type !== 'icy' && body.R > 2000 ? 0.12 : 0;
  const maria = own0 ? 0 : (b.type === 'rocky' || b.type === 'high_metal') && G.airless && body.R > 700 ? 0.5 : b.volcanism ? 0.4 : 0;
  const craters = own0 && !sol && !craterSpots(b, body.texSeed).length ? 0 : 1; // (and a hand-made world whose look paints no craters has none)
  return { craters, craterAge: age, volcanism: volc, maria, ...own };
}

/** The transition diameter (m) between simple and complex craters: about 3.2 km on Earth, inversely as gravity; ice is weaker. */
export const transitionM = (body) => (3200 * G0) / (body.g > 0 ? body.g : 1) * ((body.b && body.b.type === 'icy') || body.type === 'icy' ? 0.5 : 1);

/** The cell craters' numbers (impacts.js) for a world. sFine: its finest vertex spacing (m); rMax: the largest a cell crater may be (m), for a world with its own big ones. */
export function cellParams(body, G, kn, sFine, rMax = Infinity) {
  const b = body.b || {}, air = b.atmosphere || body.atmosphere, Rm = body.R * 1000, S = clamp01(kn.craterAge);
  const thick = air === 'thick' || air === 'crushing', living = (b.type || body.type) === 'earth_like';
  let base = G.airless ? 0.62 : thick ? 0.0003 : 0.45;
  if (living) base = 0; // (a living world's are its own: weathered away, buried, under the sea)
  if (b.volcanism && G.airless && !isSol(body)) base *= 0.3; // (a volcanic airless world is resurfaced)
  const drama = isSol(body) ? 1 : Math.min(1.3, G.drama / 1.6);
  let Lmin = CR_LMIN, Lmax = CR_LMIN;
  while (Lmin < 19 && 2 * CR_K * classCell(Rm, Lmin) > rMax) Lmin++;
  while (Lmax < 19 && 2 * CR_K * classCell(Rm, Lmax + 1) > 2 * sFine) Lmax++;
  return {
    Rm, seed: G.s128[3] % 1000003, keyD: G.s128[0] | 0, p: base * kn.craters * (0.15 + 0.85 * S) * drama, Dt: transitionM(body),
    Lmin, Lmax, ageMul: 0.3 + 0.7 * S, ageExp: G.airless ? 1 : thick ? 0.4 : 0.6, dm: isSol(body) ? (b.id === 'mars' ? 'mars' : 'flat') : 'noise', ax: body.basis[2].slice(),
    // (a thick air stops the small ones: nothing under 1.5 km across)
    rMin: thick ? 1500 : 0,
  };
}

// ───────── Sol's own: [latitude, east longitude (degrees), sizes in km unless said, t: relative age (1 the oldest), a: degradation (default t)] ─────────
const C = (name, la, lo, Dkm, t, o = {}) => ({ k: IMP.crater, name, la, lo, Dkm, t, ...o });
const MAR = (name, la, lo, rLa, rLo, t) => ({ k: IMP.mare, name, la, lo, rLa, rLo, t });
const SH = (name, la, lo, Hkm, Rkm, o = {}) => ({ k: IMP.shield, name, la, lo, Hkm, Rkm, t: 0.2, ...o });
const ST = (name, la, lo, Hkm, Rkm, o = {}) => ({ k: IMP.strato, name, la, lo, Hkm, Rkm, t: 0.05, ...o });
const CO = (name, la, lo, Rkm, lamKm, dens, Hm, o = {}) => ({ k: IMP.cones, name, la, lo, Rkm, lamKm, dens, Hm, t: 0.04, ...o });
const CA = (name, la, lo, Rkm, dcM, o = {}) => ({ k: IMP.caldera, name, la, lo, Rkm, dcM, t: 0.1, ...o });
const RI = (name, la, lo, Hkm, Rkm, o = {}) => ({ k: IMP.rise, name, la, lo, Hkm, Rkm, t: 0.9, ...o });

export const SOL_IMP = {
  luna: [
    // the basins (multi-ring, worn; South Pole-Aitken the oldest and biggest), then the maria that flooded them, then the craters
    C('South Pole-Aitken', -53, -169, 2500, 0.99, { a: 0.95, dKm: 7.5 }), C('Imbrium', 32.8, -15.6, 1145, 0.6, { a: 0.55 }), C('Serenitatis', 27, 18.4, 740, 0.7), C('Crisium', 17, 59.1, 1060, 0.7, { a: 0.6 }),
    C('Nectaris', -15.2, 34.6, 860, 0.75), C('Humorum', -24.4, -39.6, 425, 0.7), C('Nubium', -21, -16.6, 690, 0.88), C('Tranquillitatis', 8.5, 31.4, 800, 0.9), C('Fecunditatis', -7.8, 51.3, 690, 0.9),
    C('Smythii', -2, 87, 840, 0.86), C('Moscoviense', 26, 147, 445, 0.6), C('Orientale', -19.4, -92.8, 930, 0.45, { a: 0.4 }),
    C('Clavius', -58.4, -14.4, 225, 0.62), C('Grimaldi', -5.2, -68.6, 173, 0.66), C('Ptolemaeus', -9.3, -1.9, 154, 0.72), C('Petavius', -25.3, 60.4, 177, 0.45), C('Plato', 51.6, -9.4, 101, 0.5),
    C('Langrenus', -8.9, 61.1, 132, 0.3), C('Theophilus', -11.4, 26.4, 100, 0.25), C('Copernicus', 9.62, -20.08, 93, 0.08, { rays: 0.7 }), C('Tycho', -43.31, -11.36, 85, 0.03, { rays: 1 }),
    C('Aristarchus', 23.73, -47.49, 40, 0.04, { rays: 0.6 }), C('Kepler', 8.12, -38.01, 31, 0.07, { rays: 0.6 }), C('Proclus', 16.1, 46.8, 28, 0.06, { rays: 0.5 }), C('Giordano Bruno', 35.9, 102.8, 22, 0.01, { rays: 0.8 }),
    C('Eratosthenes', 14.47, -11.32, 58, 0.3), C('Archimedes', 29.7, -4, 83, 0.4), C('Alphonsus', -13.4, -2.8, 108, 0.7), C('Arzachel', -18.2, -1.9, 96, 0.5), C('Albategnius', -11.2, 4.1, 114, 0.75),
  ],
  mars: [
    RI('Tharsis', 2, 252, 7, 2200, { lobe: 0.18 }), RI('Elysium rise', 25, 147, 3, 900, { lobe: 0.15 }),
    C('Utopia', 49.7, 117.6, 3300, 0.99, { a: 0.97, dKm: 2 }), C('Hellas', -42.4, 70.5, 2300, 0.95, { a: 0.8, dKm: 7 }), C('Argyre', -49.7, 316, 1800, 0.93, { a: 0.85, dKm: 5 }), C('Isidis', 12.9, 87, 1500, 0.92, { a: 0.85, dKm: 3.5 }),
    C('Huygens', -14, 55.6, 470, 0.8, { a: 0.7 }), C('Schiaparelli', -2.7, 16.7, 460, 0.8, { a: 0.75 }), C('Holden', -26.4, 326.1, 154, 0.6), C('Gale', -5.4, 137.8, 154, 0.6, { a: 0.5 }), C('Lyot', 50.8, 29.3, 220, 0.3, { a: 0.25 }),
    C('Jezero', 18.4, 77.5, 45, 0.55, { a: 0.5 }), C('Mars crater 1', -14, 336, 300, 0.7), C('Mars crater 2', 21, 10, 230, 0.75), C('Mars crater 3', -36, 130, 350, 0.8),
    SH('Olympus Mons', 18.65, 226.2, 21.9, 300, { xc: 0.13, dcKm: 3, HsKm: 6, xs: 0.92, lobe: 0.06, ridges: 0.012, dark: 0.5, t: 0.1 }),
    SH('Ascraeus Mons', 11.92, 255.92, 11, 230, { xc: 0.12, dcKm: 3.4, lobe: 0.07, ridges: 0.01, dark: 0.5, t: 0.15 }), SH('Pavonis Mons', 1.48, 247.04, 8, 190, { xc: 0.12, dcKm: 4.5, lobe: 0.06, ridges: 0.01, dark: 0.5, t: 0.16 }),
    SH('Arsia Mons', -8.26, 239.91, 10, 220, { xc: 0.25, dcKm: 1.3, lobe: 0.08, ridges: 0.01, dark: 0.5, t: 0.14 }), SH('Alba Mons', 40.47, 250.4, 6.8, 800, { xc: 0.04, dcKm: 0.5, lobe: 0.15, t: 0.3 }),
    SH('Elysium Mons', 24.8, 146.9, 9, 120, { xc: 0.06, dcKm: 0.5, lobe: 0.06, t: 0.3 }), SH('Hecates Tholus', 32.1, 150.2, 4.8, 90, { xc: 0.06, dcKm: 0.4, t: 0.35 }), SH('Albor Tholus', 18.8, 150.4, 4.5, 80, { xc: 0.18, dcKm: 2, t: 0.35 }),
    SH('Tharsis Tholus', 13.4, 269.2, 5, 75, { xc: 0.3, dcKm: 1, t: 0.35 }), SH('Apollinaris Mons', -9.3, 174.4, 5, 95, { xc: 0.1, dcKm: 0.5, t: 0.5 }),
  ],
  earth: [
    // (the volcanoes' heights over the ground round their feet; Earth's ground here is not real elevation, so each stands on what is there)
    SH('Mauna Kea', 19.82, -155.47, 4.2, 40, { xc: 0, t: 0.1 }), SH('Mauna Loa', 19.475, -155.608, 4.17, 50, { xc: 0.06, dcKm: 0.18, lobe: 0.1, dark: 0.4, t: 0.02 }),
    ST('Kilimanjaro', -3.07, 37.35, 4.9, 30, { xk: 0.06, dkKm: 0.3, e: 1.5 }), ST('Fuji', 35.36, 138.73, 3.6, 17, { xk: 0.03, dkKm: 0.24, e: 1.9 }), ST('Etna', 37.75, 14.99, 3.2, 20, { xk: 0.02, dkKm: 0.2, e: 1.5, dark: 0.4 }),
    ST('Vesuvius', 40.82, 14.43, 1.2, 6, { xk: 0.08, dkKm: 0.2 }), ST('Rainier', 46.85, -121.76, 3, 14, { xk: 0.04, dkKm: 0.1 }), ST('Mount St Helens', 46.2, -122.18, 1.6, 8, { xk: 0.12, dkKm: 0.4, breach: 0, breachK: 0.3 }),
    ST('Teide', 28.27, -16.64, 3, 12, { xk: 0.03, dkKm: 0.05 }), ST('Erebus', -77.53, 167.15, 3.5, 15, { xk: 0.04, dkKm: 0.2 }), ST('Cotopaxi', -0.68, -78.44, 2.1, 11, { e: 1.9 }), ST('Chimborazo', -1.47, -78.82, 2.3, 12),
    ST('Popocatepetl', 19.02, -98.62, 3, 13), ST('Pico de Orizaba', 19.03, -97.27, 3.2, 14), ST('Ararat', 39.7, 44.3, 4, 20, { e: 1.6 }), ST('Elbrus', 43.35, 42.44, 3, 15), ST('Damavand', 35.95, 52.11, 3.4, 14),
    ST('Mayon', 13.26, 123.69, 2.4, 10, { e: 2.1 }), ST('Klyuchevskaya', 56.06, 160.64, 4, 15, { e: 1.9 }), ST('Shasta', 41.41, -122.19, 3, 15), ST('Hood', 45.37, -121.7, 2.3, 10), ST('Ruapehu', -39.28, 175.57, 2, 12, { xk: 0.06 }),
    ST('Taranaki', -39.3, 174.06, 2.3, 12, { e: 2 }),
    CA('Yellowstone', 44.43, -110.67, 30, 300, { dome: 0.4, rimM: 120 }), CA('Crater Lake', 42.94, -122.11, 5, 600, { rimM: 200 }), CA('Toba', 2.68, 98.88, 35, 500, { dome: 0.5 }), CA('Long Valley', 37.7, -118.87, 15, 300, { dome: 0.3 }),
    CA('Ngorongoro', -3.2, 35.5, 9.5, 600, { rimM: 300 }),
    CO('San Francisco field', 35.35, -111.55, 35, 3, 0.35, 250), CO('Michoacan-Guanajuato', 19.6, -101.8, 60, 4, 0.3, 220), CO('Chaine des Puys', 45.78, 2.96, 15, 2, 0.4, 200), CO('Auckland field', -36.9, 174.77, 12, 2.5, 0.3, 120),
    CO('Harrat Rahat', 23.2, 39.8, 50, 3.5, 0.35, 150),
    C('Meteor Crater', 35.027, -111.022, 1.186, 0.02, { a: 0.04, dKm: 0.17, hrKm: 0.045 }), C('Wolfe Creek', -19.17, 127.8, 0.88, 0.05, { a: 0.1, dKm: 0.06 }), C('Pingualuit', 61.28, -73.66, 3.44, 0.06, { a: 0.15, dKm: 0.4 }),
    C('Lonar', 19.98, 76.51, 1.83, 0.06, { a: 0.15, dKm: 0.15 }), C('Ries', 48.88, 10.57, 24, 0.5, { a: 0.85 }), C('Manicouagan', 51.38, -68.7, 100, 0.8, { a: 0.9 }), C('Gosses Bluff', -23.82, 132.31, 22, 0.6, { a: 0.9 }),
  ],
  mercury: [C('Caloris', 30.5, 170.2, 1550, 0.5, { a: 0.55 })],
  venus: [
    SH('Maat Mons', 0.5, 194.6, 5, 200, { xc: 0.06, dcKm: 0.3, lobe: 0.12, dark: 0.5 }), SH('Sapas Mons', 8.5, 188.3, 1.5, 200, { xc: 0.05, dcKm: 0.2, lobe: 0.15, dark: 0.5 }), SH('Sif Mons', 22, 352.4, 2, 150, { lobe: 0.12, dark: 0.4 }),
    SH('Gula Mons', 21.9, 359, 3, 150, { lobe: 0.12, dark: 0.4 }), SH('Theia Mons', 23, 280.4, 4, 110, { xc: 0.1, dcKm: 0.4, dark: 0.4 }),
    C('Mead', 12.5, 57.4, 280, 0.2), C('Isabella', -29.8, 204.2, 175, 0.2), C('Cleopatra', 65.9, 7, 105, 0.15),
  ],
};
/** Bodies whose look's craters are covered by the list above (the others' look craters are taken as they are painted). */
const OWN_LIST = new Set(['luna', 'mars', 'earth', 'mercury', 'venus']);
/** Io's paterae (looks.js IO_VOLCANOES, the same places): dark-floored calderas, lava round them. */
const IO_PATERAE = [[13, 51, 2.6], [-19, 105, 1.2], [-1.5, 207, 1.2], [63, 236, 1.1], [-9, 35, 1.1], [-28, 210, 1.4], [22, 115, 1], [-48, 340, 1.4], [10, 300, 1.3], [-55, 60, 1.6]];

/** One authored entry as a feature. */
function solFeat(body, e, Dt, Rm, i) {
  const n = dirAtBody(body, e.la * D, e.lo * D), [east] = eastNorth(body, n), seed = 7919 * (i + 1) + 101;
  if (e.k === IMP.crater) {
    const R = (e.Dkm / 2) * 1000, a = e.a ?? e.t, big = R > 20000;
    return makeFeat(IMP.crater, n, east, R, a, seed, ordOf(e.t), craterParams(R, a, Dt, { dM: e.dKm != null ? e.dKm * 1000 : undefined, hrM: e.hrKm != null ? e.hrKm * 1000 : undefined, xe: big ? 3.2 : 2.6, rays: e.rays }), Rm, e.name);
  }
  if (e.k === IMP.mare) return makeFeat(IMP.mare, n, east, e.rLo * D * Rm * 0.95, e.t, seed, ordOf(e.t), [0, e.rLa * D * Rm * 0.95, 120, 1], Rm, e.name);
  if (e.k === IMP.shield) return makeFeat(IMP.shield, n, east, e.Rkm * 1000, e.t, seed, ordOf(e.t), [e.Hkm * 1000, e.xc ?? 0.08, (e.dcKm ?? 0.3) * 1000, (e.HsKm ?? 0) * 1000, e.xs ?? 0.92, e.lobe ?? 0.08, e.ridges ?? 0.008, e.dark ?? 0.3], Rm, e.name);
  if (e.k === IMP.strato) { const b = e.breach != null ? (90 - e.breach) * D : -10; return makeFeat(IMP.strato, n, east, e.Rkm * 1000, e.t, seed, ordOf(e.t), [e.Hkm * 1000, e.xk ?? 0.04, (e.dkKm ?? 0.12) * 1000, e.gully ?? 0.08, b, e.breachK ?? 0, e.e ?? 1.8, e.dark ?? 0.2, Math.cos(b), Math.sin(b)], Rm, e.name); }
  if (e.k === IMP.cones) return makeFeat(IMP.cones, n, east, e.Rkm * 1000, e.t, seed, ordOf(e.t), [e.lamKm * 1000, e.dens, e.Hm, e.dark ?? 0.5], Rm, e.name);
  if (e.k === IMP.caldera) return makeFeat(IMP.caldera, n, east, e.Rkm * 1000, e.t, seed, ordOf(e.t), [e.dcM, e.wall ?? 0.08, e.dome ?? 0, e.rimM ?? 50, e.dark ?? 0], Rm, e.name);
  return makeFeat(IMP.rise, n, east, e.Rkm * 1000, e.t, seed, ordOf(e.t), [e.Hkm * 1000, e.lobe ?? 0.12], Rm, e.name);
}

/** A Sol body's features: its own list, its maria, and the craters its look paints (those not in its list). */
function solFeats(body, Dt, Rm) {
  const id = body.b.id, list = (SOL_IMP[id] || []).slice();
  if (id === 'luna') MARIA.forEach(([la, lo, rLa, rLo], i) => list.push(MAR(`mare ${i}`, la, lo, rLa, rLo, 0.36 + 0.04 * hash(i, 1, 71))));
  if (id === 'io') IO_PATERAE.forEach(([la, lo, r], i) => list.push(CA(`patera ${i}`, la, lo, r * D * body.R * 0.6, 250, { dark: 0.8, rimM: 30 })));
  const out = list.map((e, i) => solFeat(body, e, Dt, Rm, i));
  if (!OWN_LIST.has(id)) {
    const L = lookOf(body.b), objs = L && Array.isArray(L.craters) ? L.craters : [], [e1, e2, ax] = body.basis;
    craterSpots(body.b, body.texSeed).forEach(({ c, rad }, i) => {
      const o = objs[i] || {}, n = [0, 1, 2].map((k) => e1[k] * c[0] + e2[k] * c[2] + ax[k] * c[1]), l = Math.hypot(...n), nn = n.map((v) => v / l);
      const R = rad * Rm, t = o.fresh ? 0.08 * (1.2 - o.fresh) : o.peak ? 0.35 : 0.6, rays = o.rays ? Math.min(0.9, o.rays) : 0;
      out.push(makeFeat(IMP.crater, nn, eastNorth(body, nn)[0], R, t, 50021 + 31 * i, ordOf(t), craterParams(R, t, Dt, { xe: R > 20000 ? 3.2 : 2.6, rays }), Rm, `look crater ${i}`));
    });
  }
  return out;
}

// ───────── a generated world's ─────────
/**
 * A generated world's features. at(n): its broad ground { u (units of the relief), land, mount (the plates' ranges, 0..1) }; hot: its plates' hotspots (body-fixed unit directions) or [].
 */
function genFeats(body, G, kn, at, hot, Dt, Rm, plates) {
  const seed = G.s128[2] % 1000003, r = (i, k) => hash(i, k, seed), out = [], R = body.R, rr = Math.min(1, R / 4000), b = body.b || {};
  const V = Math.max(0, kn.volcanism) * (G.drama / 1.6) * (R < 800 ? 0.3 : 1), gK = (G0 / (body.g > 0 ? body.g : 1)) ** 0.3, icy = (b.type || body.type) === 'icy';
  const flats = body.flats || [];
  let k = 0;
  const pick = (i) => { const z = 1 - 2 * r(i, 1), a = 6.2831853 * r(i, 2), q = Math.sqrt(Math.max(0, 1 - z * z)); return [q * Math.cos(a), q * Math.sin(a), z]; };
  const clear = (n, rad) => !out.some((F) => dist(F.n, n) * Rm < 0.7 * (F.R + rad) && F.kind !== IMP.mare && F.kind !== IMP.crater) && !flats.some((fl) => dist(fl.n, n) * R * 1000 < rad + fl.r * 2200 + 10000);
  const east = (n) => eastNorth(body, n)[0];
  // big basins on an old airless world (past what the cells hold), by the craters' own law
  if (G.airless && !b.volcanism) {
    const P = { ageMul: 0.3 + 0.7 * kn.craterAge, ageExp: 1 }, nB = Math.round((2 + 14 * r(0, 3)) * kn.craters * kn.craterAge);
    for (let i = 0; i < nB; i++) {
      const n = pick(100 + i), Rb = Math.min(0.45 * Rm, 0.1 * Rm * (1 - 0.75 * r(100 + i, 3)) ** -0.5), t = 0.5 + 0.5 * r(100 + i, 4), a = degradeOf(P, t);
      out.push(makeFeat(IMP.crater, n, east(n), Rb, a, 3000 + i, ordOf(t), craterParams(Rb, a, Dt, { xe: 3.2 }), Rm, `basin ${i}`));
    }
  }
  if (V <= 0 && !(kn.maria > 0)) return out;
  // lava plains in the low ground (the maria of an airless world): the lowest of many samples
  const nM = Math.round(kn.maria * (3 + 8 * rr) * (0.6 + 0.8 * r(0, 4)));
  if (nM > 0) {
    const cand = [];
    for (let i = 0; i < 160; i++) { const n = pick(400 + i), g = at(n); if (g.land) cand.push({ n, u: g.u, i }); }
    cand.sort((p, q) => p.u - q.u);
    for (const c of cand) {
      if (out.filter((F) => F.kind === IMP.mare).length >= nM) break;
      const Ra = Math.min(0.25, 0.05 + 0.15 * r(c.i, 5)) * Rm, Rb = Ra * (0.6 + 0.4 * r(c.i, 6));
      if (out.some((F) => F.kind === IMP.mare && dist(F.n, c.n) * Rm < 0.9 * (F.R + Ra))) continue;
      const t = 0.3 + 0.2 * r(c.i, 7);
      out.push(makeFeat(IMP.mare, c.n, east(c.n), Ra, t, 5000 + c.i, ordOf(t), [0, Rb, 80 + 80 * r(c.i, 8), 0.8 + 0.2 * r(c.i, 9)], Rm, `lava plain ${c.i}`));
    }
  }
  if (V <= 0) return out;
  // shields: at the hotspots (the plates'), or where the world's own are; Mars-scale where gravity is low
  const nS = hot.length ? hot.length : Math.round(V * (1 + 5 * rr) * (0.5 + r(0, 5)));
  const ceilM = G.ceilingKm * 1000 * (icy ? 0.6 : 1);
  const shields = [];
  for (let i = 0; i < nS; i++) {
    const n = hot[i] || pick(600 + i), u = r(600 + i, 3), H = ceilM * (0.3 + 0.6 * u) * (b.type === 'earth_like' ? 0.5 : 1), Rv = Math.min(H * (13 + 9 * r(600 + i, 4)), 0.15 * Rm);
    if (!at(n).land || !clear(n, Rv)) continue;
    const scarp = !G.liquid || G.liquid === 'none' ? (r(600 + i, 5) < 0.35 ? 0.25 * H : 0) : 0, t = 0.05 + 0.4 * r(600 + i, 6);
    const F = makeFeat(IMP.shield, n, east(n), Rv, t, 6000 + i, ordOf(t), [H, 0.06 + 0.1 * r(600 + i, 7), H * (0.02 + 0.1 * r(600 + i, 8)), scarp, 0.9, 0.05 + 0.08 * r(600 + i, 9), 0.01, 0.4 + 0.4 * r(600 + i, 10)], Rm, `shield ${i}`);
    out.push(F); shields.push(F);
    if (r(600 + i, 11) < 0.35 * V && shields.length <= 2) { const Hr = 0.35 * H, Rr = Math.min(6 * Rv, 0.4 * Rm), tr = 0.8; out.push(makeFeat(IMP.rise, n, east(n), Rr, tr, 6500 + i, ordOf(tr), [Hr, 0.15], Rm, `rise ${i}`)); }
  }
  // stratovolcanoes: along the plates' ranges (their arcs), or clustered round the shields on a world with none
  const nT = Math.round(V * (4 + 26 * rr));
  let tries = 0;
  for (let i = 0; k < nT && tries < 1500; i++, tries++) {
    let n = pick(1000 + i);
    const g = at(n);
    if (plates) { if (!(g.land && g.mount > 0.15 && g.mount < 0.75)) continue; }
    else if (shields.length && r(1000 + i, 9) < 0.6) { const s = shields[i % shields.length], d = (s.R * (1.2 + 2 * r(1000 + i, 10))) / Rm, a = 6.2831853 * r(1000 + i, 11), e = s.e1, e2 = [s.n[1] * e[2] - s.n[2] * e[1], s.n[2] * e[0] - s.n[0] * e[2], s.n[0] * e[1] - s.n[1] * e[0]]; n = [0, 1, 2].map((c) => s.n[c] + (e[c] * Math.cos(a) + e2[c] * Math.sin(a)) * d); const l = Math.hypot(...n); n = n.map((v) => v / l); if (!at(n).land) continue; }
    else if (!g.land) continue;
    const H = Math.min(4500, ceilM * 0.3) * (0.4 + 0.6 * r(1000 + i, 3)) * Math.sqrt(G.drama / 1.6) * gK ** 0.5, Rv = H * (3.2 + 2 * r(1000 + i, 4));
    if (!clear(n, Rv)) continue;
    const t = 0.02 + 0.2 * r(1000 + i, 5), br = r(1000 + i, 6) < 0.15;
    const baz = br ? 6.2831853 * r(1000 + i, 8) : -10;
    out.push(makeFeat(IMP.strato, n, east(n), Rv, t, 7000 + i, ordOf(t), [H, 0.03 + 0.05 * r(1000 + i, 7), H * 0.08, 0.06 * Math.min(1.6, G.drama), baz, br ? 0.3 : 0, 1.6 + 0.6 * r(1000 + i, 12), 0.2, Math.cos(baz), Math.sin(baz)], Rm, `stratovolcano ${i}`));
    k++;
  }
  // cinder cone fields and calderas: round the volcanoes and on their own
  const nC = Math.round(V * (3 + 9 * rr)), nK = Math.round(V * (1 + 3 * rr));
  for (let i = 0, c = 0; c < nC && i < 200; i++) {
    const base = shields.length && r(2000 + i, 9) < 0.5 ? shields[i % shields.length] : null;
    let n = pick(2000 + i);
    if (base) { const d = (base.R * (0.6 + 1.2 * r(2000 + i, 10))) / Rm, a = 6.2831853 * r(2000 + i, 11), e = base.e1, e2 = [base.n[1] * e[2] - base.n[2] * e[1], base.n[2] * e[0] - base.n[0] * e[2], base.n[0] * e[1] - base.n[1] * e[0]]; n = [0, 1, 2].map((q) => base.n[q] + (e[q] * Math.cos(a) + e2[q] * Math.sin(a)) * d); const l = Math.hypot(...n); n = n.map((v) => v / l); }
    if (!at(n).land) continue;
    const Rf = (10 + 40 * r(2000 + i, 3)) * 1000 * Math.min(1, rr * 2 + 0.2);
    if (!clear(n, Rf)) continue;
    out.push(makeFeat(IMP.cones, n, east(n), Rf, 0.03, 8000 + i, ordOf(0.03 + 0.05 * r(2000 + i, 4)), [(1.5 + 2 * r(2000 + i, 5)) * 1000, 0.25 + 0.25 * r(2000 + i, 6), (120 + 180 * r(2000 + i, 7)) * gK, 0.5], Rm, `cone field ${i}`));
    c++;
  }
  for (let i = 0, c = 0; c < nK && i < 120; i++) {
    const n = pick(3000 + i);
    if (!at(n).land) continue;
    const Rc = (5 + 30 * r(3000 + i, 3)) * 1000;
    if (!clear(n, Rc)) continue;
    const t = 0.05 + 0.3 * r(3000 + i, 4);
    out.push(makeFeat(IMP.caldera, n, east(n), Rc, t, 9000 + i, ordOf(t), [200 + 1000 * r(3000 + i, 5), 0.08, 0.3 * r(3000 + i, 6), 30 + 120 * r(3000 + i, 7), 0.2], Rm, `caldera ${i}`));
    c++;
  }
  return out;
}

/**
 * A world's features and cells (terrain3.js impactsOf turns the maria's levels in): { Rm, feats (makeFeat's, the maria's level still 0), cells (impacts.js's numbers), kn, flat (how much of the ranges'
 * ridges give way over the whole world) }. at(n): the broad ground
 * ({ u, land, mount }); hot: the plates' hotspots (unit directions, body-fixed); sFine: the finest vertex spacing (m); plates: whether it has plates (their ranges place the stratovolcanoes).
 */
export function impactSites(body, G, at, hot, sFine, plates = false) {
  const kn = impactKnobs(body, G), Rm = body.R * 1000, Dt = transitionM(body), sol = isSol(body) && body.b;
  let feats = [];
  if (sol) feats = solFeats(body, Dt, Rm);
  else {
    feats = genFeats(body, G, kn, at, hot, Dt, Rm, plates);
    const L = lookOf(body.b), [e1, e2, ax] = body.basis;
    if (L) craterSpots(body.b, body.texSeed).forEach(({ c, rad }, i) => { // (a world drawn from a look: the craters it paints)
      const n = [0, 1, 2].map((q) => e1[q] * c[0] + e2[q] * c[2] + ax[q] * c[1]), l = Math.hypot(...n), nn = n.map((v) => v / l), R = rad * Rm, t = 0.5;
      feats.push(makeFeat(IMP.crater, nn, eastNorth(body, nn)[0], R, t, 50021 + 31 * i, ordOf(t), craterParams(R, t, Dt, { xe: 3.2 }), Rm, `look crater ${i}`));
    });
  }
  if (!(kn.craters > 0)) feats = feats.filter((F) => F.kind !== IMP.crater);
  const set = (body.b && body.b.landforms) || {}; // (Sol's own are kept unless the record turns them off by name)
  if (!(kn.volcanism > 0) && (!sol || set.volcanism === 0)) feats = feats.filter((F) => F.kind === IMP.crater || F.kind === IMP.mare);
  if (set.maria === 0) feats = feats.filter((F) => F.kind !== IMP.mare);
  const rMax = sol ? 0.012 * Rm : Infinity, cells = cellParams(body, G, kn, sFine, rMax);
  if (body.b && body.b.id === 'io') cells.p = 0; // (Io is resurfaced faster than anything strikes it)
  // (a cratered world's relief is its craters': the ranges' ridges give way over the whole of an old airless one, and much of a thin-air rocky one; their uplift stays)
  const b = body.b || {}, thin = (b.atmosphere || body.atmosphere) === 'thin';
  const flat = !(kn.craters > 0) || cells.p <= 0 ? 0 : G.airless && !b.volcanism ? 0.65 : thin && (b.type || body.type) !== 'icy' ? 0.35 : 0;
  return { Rm, feats, cells, kn, flat };
}
