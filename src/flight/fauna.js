// Mavis 1102's fauna, in its air, each kind at its own depth (the pressure band it lives in):
//
// - Aero-glint (0.1–0.5 bar, high over the clouds): the adults are huge, a bell 56 m across like a jellyfish's,
//   pale and glittering along its ribs, pulsing slowly, its filaments trailing far below. Its spawn are tiny at birth,
//   15–30 cm, released by the hundreds since so few will live: clouds of them drifting off round it, glittering like
//   dust in a beam as they turn to the sun. The spawn are seen as specks; the farther they've drifted, the fewer.
// - Vesper Ray (0.6–1.4 bar, the main cloud deck): a 9 m flyer, two crescent lift bladders curling round veined
//   sails, a spiny body between them, filter combs hanging under, rudder sails trailing. In pods of three to seven,
//   wheeling slow circles together, a wingbeat every five seconds or so and a long glide between; now and then one
//   gives its contact call, a low two-note moan.
// - Keelhook (3–7 bar, in the storm only): a 3 m armored body under golden wave fins, two great curved claws at
//   its head, rows of small hooked grappling feet, riding the storm's eddies in loose clusters. It grips hulls: fly slow near one and it latches on (pilot.js keeps those), a drag on the ship and
//   a slow scraping wear on the hull until a boost or a hard pull of speed shakes it off.
// - Knockbell (8–18 bar, the lower clouds, in the gloom): 4 m, tiers of wavy resonant vanes on a stem, a forked
//   crown, a balance weight hanging under it. Open it's a stack of mushroom caps, feeding; shut it's a green pinecone,
//   diving. It calls with a double knock, its vanes snapping shut twice, heard through the hull.
//
// (Each kind's shape, from its sheet in docs/concepts/fauna/, is in its own file under fauna/.)
//
// (The Crush-Anchor, deeper still, is its own item.) Where each is, is a pure function of the world and the time
// (nothing to step, nothing to save): groups scattered over the world in cells of their own size, some cells with
// one and most without, each at its own pressure in its band; a Vesper Ray pod a few km under each aerostat and
// Aero-glint swarms round each, where the air suits them; the Keelhooks in cells that ride along with the storm.
// Only on a world with this life (Mavis 1102, for now). Pure: no DOM.
import { v3, rotate, latLon, atLatLon } from './world3d.js';
import { sampleAir, weatherOf, PA_PER_BAR, DEEP_KM } from './atmosphere.js';
import { aerostatsOf } from './aerostat.js';
import { hash, strHash } from '../render/gfx.js';

/**
 * The kinds: name, size (m), bar (the band), cellKm (how wide a cell; a group to a cell at most), chance (a cell has a
 * group), group (how many in one), seenKm (how far they're drawn from), label (for the target panel).
 */
export const SPECIES = {
  glint: { id: 'glint', name: 'Aero-glint spawn', size: 0.25, bar: [0.1, 0.5], cellKm: 24, chance: 0.45, group: [40, 90], seenKm: 2, label: 'hundreds, 15-30 cm at birth: few live' },
  glintAdult: { id: 'glintAdult', name: 'Aero-glint', size: 56, bar: [0.1, 0.5], seenKm: 12, label: '56 m across, an adult: its spawn round it' },
  vesper: { id: 'vesper', name: 'Vesper Ray', size: 9, bar: [0.6, 1.4], cellKm: 30, chance: 0.35, group: [3, 7], seenKm: 12, label: '9 m across' },
  keelhook: { id: 'keelhook', name: 'Keelhook', size: 3, bar: [3, 7], cellKm: 18, chance: 0.55, group: [4, 9], seenKm: 3, label: '3 m, storm fauna: grips hulls' },
  knockbell: { id: 'knockbell', name: 'Knockbell', size: 4, bar: [8, 18], cellKm: 26, chance: 0.4, group: [2, 5], seenKm: 4, label: '4 m, of the lower clouds' },
};
export const VESPER = { name: 'Vesper Ray', span: 9, bar: [0.6, 1.4] };
const CELL_KM = 30, POD_CHANCE = 0.35, SEEN_KM = 12;
import { FLAP_FRAMES } from './fauna/shape.js';
export { FLAP_FRAMES };

/** Whether a world has this life: Mavis 1102. */
export const hasFauna = (body) => !!body && (body.b || body).authored === 'mavis';
export const hasVesperRays = hasFauna;

/** The height (km over the 1-bar level) where the air's at a pressure (bar), at a place on a world. */
export function altForBar(body, bar, lat = 0, lon = 0) {
  const W = weatherOf(body), g = body.g || 24;
  let lo = -DEEP_KM, hi = 150; // (the pressure falls as the height climbs; down to the model's floor)
  for (let k = 0; k < 48; k++) {
    const mid = (lo + hi) / 2;
    if (sampleAir(W, g, lat, lon, mid, 0).pressurePa / PA_PER_BAR > bar) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

const enu = (n, ax) => {
  const e0 = v3.cross(ax, n), east = v3.len(e0) > 1e-9 ? v3.norm(e0) : v3.norm(v3.cross([1, 0, 0], n));
  return { east, north: v3.cross(n, east), up: n };
};
const podCache = new Map();
const cached = (key, make) => { if (!podCache.has(key)) { if (podCache.size > 600) podCache.clear(); podCache.set(key, make()); } return podCache.get(key); };
const lerpBand = (S, k) => S.bar[0] + (S.bar[1] - S.bar[0]) * k;

/**
 * A group: { id, sp (its kind), n (the unit up at its middle, body-fixed), altKm, size, seed }. A Vesper Ray pod under
 * an aerostat, a little off to one side and down in the band's top; in a cell, anywhere in it, anywhere in the band.
 */
function podUnder(sp) {
  return cached(`${sp.body.id}:${sp.id}:${sp.P.join(',')}`, () => podUnder0(sp));
}
function podUnder0(sp) {
  const body = sp.body, h = strHash(`vesper:${sp.id}`), ax = body.axis || [0, 0, 1];
  const n0 = v3.norm(sp.P), B = enu(n0, ax), a = hash(h, 1) * Math.PI * 2, off = (2.5 + hash(h, 2) * 2) / body.R;
  const n = v3.norm(v3.add(n0, v3.add(v3.mul(B.east, Math.cos(a) * off), v3.mul(B.north, Math.sin(a) * off))));
  // (as high as they come: just inside the band's top, so from the aerostat you look down on them)
  const bar = VESPER.bar[0] + 0.03 + hash(h, 3) * 0.08;
  return { id: `vesper:${sp.id}`, sp: 'vesper', n, altKm: altForBar(body, bar, ...Object.values(latLon(body, n))), size: 5 + Math.floor(hash(h, 4) * 3), seed: h };
}
/** Aero-glint round an aerostat: two swarms within a km of it, at the band's pressure nearest its own height. */
function glintsAt(sp) {
  return cached(`glint:${sp.body.id}:${sp.id}:${sp.P.join(',')}`, () => {
    const body = sp.body, ax = body.axis || [0, 0, 1], n0 = v3.norm(sp.P), B = enu(n0, ax), out = [];
    const hereBar = sampleAir(weatherOf(body), body.g || 24, 0, 0, sp.altKm, 0).pressurePa / PA_PER_BAR;
    for (let k = 0; k < 2; k++) {
      const h = strHash(`glint:${sp.id}:${k}`), a = hash(h, 1) * Math.PI * 2, off = (0.35 + hash(h, 2) * 0.5) / body.R;
      const n = v3.norm(v3.add(n0, v3.add(v3.mul(B.east, Math.cos(a) * off), v3.mul(B.north, Math.sin(a) * off))));
      // (at the aerostat's own height where that's in their band or at its edge, so they mill round it; else up at the
      // band's foot, over it)
      const atEdge = hereBar <= SPECIES.glint.bar[1] * 1.1, altKm = atEdge ? sp.altKm + (hash(h, 3) - 0.5) * 0.3 : altForBar(body, SPECIES.glint.bar[1] - 0.02) + hash(h, 4) * 0.4;
      out.push({ id: `glint:${sp.id}:${k}`, sp: 'glint', n, altKm, size: 50 + Math.floor(hash(h, 5) * 40), seed: h, swarms: 1, adult: false });
    }
    // and an adult a couple of km off, its spawn drifting from it toward the aerostat
    const h = strHash(`glint:${sp.id}:adult`), a = hash(h, 1) * Math.PI * 2, off = (1.6 + hash(h, 2) * 0.8) / body.R;
    const n = v3.norm(v3.add(n0, v3.add(v3.mul(B.east, Math.cos(a) * off), v3.mul(B.north, Math.sin(a) * off))));
    const altKm = hereBar <= SPECIES.glint.bar[1] * 1.1 ? sp.altKm + 0.25 : altForBar(body, SPECIES.glint.bar[1] - 0.04);
    out.push({ id: `glint:${sp.id}:adult`, sp: 'glint', n, altKm, size: 70, seed: h, swarms: 3, adult: true });
    return out;
  });
}

function podsInCell(body, i, j, seed) {
  return cached(`${seed}:${body.id}:${body.R}:${i}:${j}`, () => podsInCell0(body, i, j, seed));
}
function podsInCell0(body, i, j, seed) {
  const h = strHash(`${seed}:${body.id}:vesper:${i}:${j}`);
  if (hash(h, 1) > POD_CHANCE) return [];
  const step = CELL_KM / body.R, lat = (i + hash(h, 2)) * step;
  if (Math.abs(lat) > 1.4) return [];
  const lon = ((j + hash(h, 3)) * step) / Math.max(0.15, Math.cos(lat));
  const bar = VESPER.bar[0] + 0.05 + hash(h, 4) * (VESPER.bar[1] - VESPER.bar[0] - 0.1);
  return [{ id: `vesper:${i}:${j}`, sp: 'vesper', n: atLatLon(body, lat, lon), altKm: altForBar(body, bar, lat, lon), size: 3 + Math.floor(hash(h, 5) * 5), seed: h }];
}
/** Another kind's group in a cell (i, j) of its own size: lat and lon of the cell's corner given, its middle seeded in it. */
function groupInCell(S, body, i, j, seed, lat0, lon0, step, lonStep) {
  const h = strHash(`${seed}:${body.id}:${S.id}:${i}:${j}`);
  if (hash(h, 1) > S.chance) return null;
  const lat = lat0 + hash(h, 2) * step, lon = lon0 + hash(h, 3) * lonStep, bar = lerpBand(S, 0.05 + hash(h, 4) * 0.9);
  return { sp: S.id, lat, lon, bar, size: S.group[0] + Math.floor(hash(h, 5) * (S.group[1] - S.group[0] + 1)), seed: h };
}

/** The Vesper Ray pods near a body-fixed point (km from the world's middle): under each aerostat, and in the cells round it. */
export function vesperPodsNear(scene, body, pFixed, seed = 0) {
  if (!hasFauna(body)) return [];
  const out = [];
  for (const sp of aerostatsOf(scene)) if (sp.body === body || sp.body.id === body.id) out.push(podUnder(sp));
  const { lat, lon } = latLon(body, v3.norm(pFixed));
  const step = CELL_KM / body.R, i0 = Math.floor(lat / step), j0 = Math.floor((lon * Math.max(0.15, Math.cos(lat))) / step);
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) out.push(...podsInCell(body, i, j, seed));
  return out;
}

/**
 * Every group near a body-fixed point, of every kind: the Vesper Rays' pods, the Aero-glint swarms (round the
 * aerostats and in their cells), the Knockbells in theirs, and the Keelhooks in cells that ride with the storm (its
 * middle drifting at mission time mt).
 */
export function faunaGroupsNear(scene, body, pFixed, seed = 0, mt = 0) {
  if (!hasFauna(body)) return [];
  const out = vesperPodsNear(scene, body, pFixed, seed);
  for (const sp of aerostatsOf(scene)) if (sp.body === body || sp.body.id === body.id) out.push(...glintsAt(sp));
  const { lat, lon } = latLon(body, v3.norm(pFixed));
  // (each row of cells as wide, east to west, as its own latitude makes it: the same cells whoever asks, from wherever)
  const rowCl = (i, step) => Math.max(0.15, Math.cos((i + 0.5) * step));
  for (const S of [SPECIES.glint, SPECIES.knockbell]) {
    const step = S.cellKm / body.R, i0 = Math.floor(lat / step);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = Math.floor((lon * rowCl(i, step)) / step) - 1, j1 = j + 2; j <= j1; j++) {
      const cl = rowCl(i, step);
      const g = cached(`${seed}:${body.id}:${body.R}:${S.id}:${i}:${j}`, () => {
        const q = groupInCell(S, body, i, j, seed, i * step, (j * step) / cl, step, step / cl);
        // (an Aero-glint group: most with an adult and two to four clouds of its spawn, some only spawn drifted far)
        return q && Math.abs(q.lat) < 1.4 ? { id: `${S.id}:${i}:${j}`, sp: S.id, n: atLatLon(body, q.lat, q.lon), altKm: altForBar(body, q.bar, q.lat, q.lon), size: q.size, seed: q.seed, ...(S.id === 'glint' ? { adult: hash(q.seed, 21) < 0.7, swarms: 2 + Math.floor(hash(q.seed, 22) * 3) } : {}) } : null;
      });
      if (g) out.push(g);
    }
  }
  // the Keelhooks: in cells of their own, fixed to the world like the rest, but only where the storm is now (it
  // drifts on, and they live in it: a cell it has left has none; one it comes over, some). Its middle at mission time mt
  const St = weatherOf(body).storm, S = SPECIES.keelhook;
  if (St) {
    const slat = St.latitude, slon = St.longitude + St.driftRadS * mt, near = (la, lo) => { const dx = (Math.atan2(Math.sin(lo - slon), Math.cos(lo - slon)) * Math.cos(slat)) / (St.width * 1.5), dy = (la - slat) / St.width; return dx * dx + dy * dy; };
    if (near(lat, lon) < 4) {
      const step = S.cellKm / body.R, i0 = Math.floor(lat / step);
      for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = Math.floor((lon * rowCl(i, step)) / step) - 1, j1 = j + 2; j <= j1; j++) {
        const cl = rowCl(i, step);
        const g = cached(`${seed}:${body.id}:${body.R}:keelhook:${i}:${j}`, () => {
          const q = groupInCell(S, body, i, j, seed, i * step, (j * step) / cl, step, step / cl);
          return q ? { id: `keelhook:${i}:${j}`, sp: 'keelhook', lat: q.lat, lon: q.lon, n: atLatLon(body, q.lat, q.lon), altKm: altForBar(body, q.bar), size: q.size, seed: q.seed } : null;
        });
        if (g && near(g.lat, g.lon) <= 1.6) out.push(g); // (only within the storm itself: its eye and its walls)
      }
    }
  }
  return out;
}

/**
 * Each ray in a pod at time t (s), body-fixed: { id, p (km from the world's middle), f, r, u, frame (its wingbeat,
 * 0..FLAP_FRAMES-1), calling }. They wheel round the pod's middle on circles of their own, each at its own speed
 * and height, banked into the turn, rising and falling a little with each beat.
 */
export function vesperRaysOf(body, pod, t) {
  const B = enu(pod.n, body.axis || [0, 0, 1]), C = v3.mul(pod.n, body.R + pod.altKm), out = [];
  for (let k = 0; k < pod.size; k++) {
    const h = pod.seed + k * 977, rad = 140 + hash(h, 11) * 380, v = 6 + hash(h, 12) * 5, dir = hash(pod.seed, 13) > 0.5 ? 1 : -1;
    const a = hash(h, 14) * Math.PI * 2 + (dir * v * t) / rad, dz = (hash(h, 15) - 0.5) * 120 + Math.sin(t * 0.21 + k) * 18;
    const beat = 4 + hash(h, 16) * 2.5, ph = ((t / beat + hash(h, 17)) % 1 + 1) % 1;
    const radial = v3.add(v3.mul(B.east, Math.cos(a)), v3.mul(B.north, Math.sin(a))), fwd = v3.mul(v3.add(v3.mul(B.east, -Math.sin(a)), v3.mul(B.north, Math.cos(a))), dir);
    const p = v3.add(C, v3.mul(v3.add(v3.mul(radial, rad), v3.mul(B.up, dz)), 0.001));
    // (banked into the turn, the bank as the speed asks of the circle; nosing up a touch on the beat)
    const bank = Math.atan((v * v) / (rad * 9.8)) * 2.2, pitch = Math.sin(ph * Math.PI * 2) * 0.08;
    const f = v3.norm(v3.add(fwd, v3.mul(B.up, pitch)));
    const u0 = v3.norm(v3.add(v3.mul(B.up, Math.cos(bank)), v3.mul(radial, -Math.sin(bank)))), r = v3.norm(v3.cross(u0, f)), u = v3.cross(f, r);
    out.push({ id: `${pod.id}:${k}`, sp: 'vesper', p, f, r, u, frame: Math.floor(ph * FLAP_FRAMES) % FLAP_FRAMES, calling: Math.floor(t / 11 + hash(h, 18) * 7) % 7 === 0 });
  }
  return out;
}

/**
 * How open a Knockbell is (0 shut, 1 open) q seconds into its knock cycle: snapped shut (the first knock, at 0.12 s),
 * opened a crack, snapped shut again (the second, at 0.38 s), then opening slowly over three seconds to feed, and
 * open the rest of the while, breathing a little.
 */
export function knockbellOpen(q, t = 0) {
  const ease = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  if (q < 0.12) return 1 - q / 0.12;
  if (q < 0.26) return 0.35 * ease((q - 0.12) / 0.14);
  if (q < 0.38) return 0.35 * (1 - (q - 0.26) / 0.12);
  if (q < 3.4) return ease((q - 0.38) / 3.02);
  return 0.93 + 0.07 * Math.sin(t * 0.7);
}
/** A frame turned about its up by a, and tipped by b about its new right. */
const turned = (B, a, b) => {
  const f0 = v3.add(v3.mul(B.east, Math.cos(a)), v3.mul(B.north, Math.sin(a))), f = v3.norm(v3.add(v3.mul(f0, Math.cos(b)), v3.mul(B.up, Math.sin(b))));
  const r = v3.norm(v3.cross(B.up, f)), u = v3.cross(f, r);
  return { f, r, u };
};
/**
 * The members of any group at time t, body-fixed, as vesperRaysOf's: { id, sp, p, f, r, u, frame, calling, glint? }.
 * Aero-glint: each a speck milling in the swarm's cloud (some 25 m across), the cloud drifting round in slow loops;
 * glint is the moment it catches the light (0..1). Keelhook: hanging in the eddies, turning slowly, its limbs
 * opening and closing. Knockbell: bobbing as it pulses, drifting round its group's middle; calling (a double knock)
 * every eight or nine seconds, each on its own beat.
 */
export function membersOf(body, g, t) {
  if (g.sp === 'vesper') return vesperRaysOf(body, g, t);
  const B = enu(g.n, body.axis || [0, 0, 1]), C = v3.mul(g.n, body.R + g.altKm), out = [];
  const at = (x, y, z) => v3.add(C, v3.mul(v3.add(v3.add(v3.mul(B.east, x), v3.mul(B.north, y)), v3.mul(B.up, z)), 0.001));
  if (g.sp === 'glint') {
    // the adult (if there is one) drifting round the group's middle, pulsing; its spawn in clouds round it, each cloud
    // drifting out and down from it and back, the specks milling in it; the farther a cloud from the adult, the thinner
    const da = t * 0.012 + hash(g.seed, 6) * 6.28, ax = Math.cos(da) * 150, ay = Math.sin(da) * 150, pulse = 18 + hash(g.seed, 8) * 6;
    const ph = ((t / pulse + hash(g.seed, 9)) % 1 + 1) % 1, az = Math.sin(ph * Math.PI * 2) * 6;
    if (g.adult) {
      const fr = turned(B, t * 0.01 + hash(g.seed, 10) * 6.28, 0), tilt = Math.sin(t * 0.07 + g.seed) * 0.08;
      const u = v3.norm(v3.add(fr.u, v3.mul(fr.f, tilt))), f = v3.norm(v3.cross(fr.r, u));
      out.push({ id: `${g.id}:adult`, sp: 'glintAdult', p: at(ax, ay, az), f, r: v3.cross(u, f), u, frame: Math.floor(ph * FLAP_FRAMES) % FLAP_FRAMES, calling: false });
    }
    const nS = g.swarms || 1;
    for (let s = 0; s < nS; s++) {
      const hs = g.seed + s * 4271, far = g.adult ? 90 + hash(hs, 1) * 450 + 60 * Math.sin(t * 0.01 + s) : 0, b = hash(hs, 2) * 6.28 + t * 0.006;
      const cx = (g.adult ? ax : Math.cos(da) * 60) + Math.cos(b) * far, cy = (g.adult ? ay : Math.sin(da) * 60) + Math.sin(b) * far, cz = g.adult ? -30 - hash(hs, 3) * 80 : 0;
      const count = Math.max(12, Math.round(g.size * (g.adult ? 1.6 - far / 700 : 1))); // (the near clouds thick, the far ones thinning)
      for (let k = 0; k < count; k++) {
        const h = hs + k * 613, rr = (10 + far * 0.04) * Math.cbrt(hash(h, 1)), th = hash(h, 2) * 6.28, pp = Math.acos(2 * hash(h, 3) - 1), w = 0.4 + hash(h, 4) * 0.6;
        const x = cx + rr * Math.sin(pp) * Math.cos(th) + Math.sin(t * w + k) * 3, y = cy + rr * Math.sin(pp) * Math.sin(th) + Math.cos(t * w * 0.8 + k * 1.7) * 3, z = cz + rr * Math.cos(pp) * 0.6 + Math.sin(t * w * 1.3 + k * 0.6) * 2;
        // (a flash as its wings turn to the sun: brief, now and then)
        const sn = Math.sin(t * (2.5 + hash(h, 5) * 3) + hash(h, 6) * 40), glint = sn > 0.93 ? (sn - 0.93) / 0.07 : 0;
        out.push({ id: `${g.id}:${s}:${k}`, sp: 'glint', swarm: `${g.id}:s${s}`, p: at(x, y, z), f: B.east, r: v3.mul(B.north, -1), u: B.up, frame: 0, glint });
      }
    }
    return out;
  }
  if (g.sp === 'keelhook') {
    for (let k = 0; k < g.size; k++) {
      const h = g.seed + k * 811, a0 = hash(h, 1) * 6.28, rad = 15 + hash(h, 2) * 55, dz = (hash(h, 3) - 0.5) * 40;
      const a = a0 + t * (0.02 + hash(h, 4) * 0.03) * (hash(g.seed, 7) > 0.5 ? 1 : -1);
      const p = at(Math.cos(a) * rad, Math.sin(a) * rad, dz + Math.sin(t * 0.4 + k) * 4);
      const fr = turned(B, a + 1.4 + Math.sin(t * 0.3 + k) * 0.6, Math.sin(t * 0.23 + k * 2) * 0.5);
      const ph = ((t / (2.6 + hash(h, 5)) + hash(h, 6)) % 1 + 1) % 1;
      out.push({ id: `${g.id}:${k}`, sp: 'keelhook', p, ...fr, frame: Math.floor(ph * FLAP_FRAMES) % FLAP_FRAMES, calling: false });
    }
    return out;
  }
  if (g.sp === 'knockbell') {
    // its vanes snap shut twice (the double knock: its call), then slowly open again to feed; it sinks a little on
    // its weight while it's shut and floats back up as it opens. Drifting tilted, as it hangs in the slow air
    for (let k = 0; k < g.size; k++) {
      const h = g.seed + k * 733, a = hash(h, 1) * 6.28 + t * 0.008, rad = 30 + hash(h, 2) * 120;
      const kn = 8 + hash(h, 7), q = ((t + hash(h, 8) * kn) % kn + kn) % kn, open = knockbellOpen(q, t + k);
      const p = at(Math.cos(a) * rad, Math.sin(a) * rad, (hash(h, 5) - 0.5) * 60 - (1 - open) * 3 + Math.sin(t * 0.15 + k) * 2);
      const fr = turned(B, hash(h, 6) * 6.28 + t * 0.02, 0), tilt = 0.35 + Math.sin(t * 0.05 + k) * 0.15;
      const u = v3.norm(v3.add(v3.mul(fr.u, Math.cos(tilt)), v3.mul(fr.f, Math.sin(tilt)))), f = v3.norm(v3.cross(fr.r, u));
      out.push({ id: `${g.id}:${k}`, sp: 'knockbell', p, f, r: v3.cross(u, f), u, frame: Math.round(open * (FLAP_FRAMES - 1)), open, calling: q < 1, callAt: Math.floor((t + hash(h, 8) * kn) / kn) });
    }
    return out;
  }
  return out;
}

/**
 * The fauna to draw, from a craft's body-fixed place near a world with them, in the world (km): every member near
 * enough to see (each kind its own reach), as membersOf's with p, f, r, u turned with the world (fixed: body-fixed).
 */
export function faunaNear(scene, body, pFixed, t, seed = 0, mt = 0) {
  const out = [], w = (q) => rotate(q, body.axis || [0, 0, 1], body.spin || 0);
  for (const g of faunaGroupsNear(scene, body, pFixed, seed, mt)) {
    const S = SPECIES[g.sp], reach = g.adult ? SPECIES.glintAdult.seenKm : S.seenKm;
    if (v3.len(v3.sub(v3.mul(g.n, body.R + g.altKm), pFixed)) > reach + 1) continue;
    for (const m of membersOf(body, g, t)) {
      if (v3.len(v3.sub(m.p, pFixed)) > SPECIES[m.sp].seenKm) continue;
      out.push({ ...m, group: g.id, fixed: m.p, p: v3.add(body.c, w(m.p)), f: w(m.f), r: w(m.r), u: w(m.u) });
    }
  }
  return out;
}

/** The rays to draw, from a craft's body-fixed place near a world with them, in the world (km): as vesperRaysOf's, with p, f, r, u turned with the world. */
export function vesperRaysNear(scene, body, pFixed, t, seed = 0) {
  const out = [], w = (q) => rotate(q, body.axis || [0, 0, 1], body.spin || 0);
  for (const pod of vesperPodsNear(scene, body, pFixed, seed)) {
    if (v3.len(v3.sub(v3.mul(pod.n, body.R + pod.altKm), pFixed)) > SEEN_KM + 1) continue;
    for (const ray of vesperRaysOf(body, pod, t)) {
      if (v3.len(v3.sub(ray.p, pFixed)) > SEEN_KM) continue;
      out.push({ ...ray, fixed: ray.p, p: v3.add(body.c, w(ray.p)), f: w(ray.f), r: w(ray.r), u: w(ray.u) });
    }
  }
  return out;
}

// ───────── their shapes (each in its own file under fauna/) ─────────
export { vesperMesh } from './fauna/vesper.js';
export { keelhookMesh } from './fauna/keelhook.js';
export { knockbellMesh } from './fauna/knockbell.js';
// (and the shapes made before the sheets were found, kept for more fauna: a manta, a hooked beetle, a jellyfish-like
// drifting bell, a great ribbed bell)
export { mantaMesh } from './fauna/manta.js';
export { hookbeetleMesh } from './fauna/hookbeetle.js';
export { driftbellMesh } from './fauna/driftbell.js';
export { veilbellMesh } from './fauna/veilbell.js';
export { glintMesh, glintAdultMesh } from './fauna/glint.js';
import { vesperMesh } from './fauna/vesper.js';
import { keelhookMesh } from './fauna/keelhook.js';
import { knockbellMesh } from './fauna/knockbell.js';
import { glintMesh, glintAdultMesh } from './fauna/glint.js';

/** A kind's mesh at a frame (the Aero-glint spawn's, for its hologram). */
export function faunaMesh(sp, frame = 0) {
  return sp === 'keelhook' ? keelhookMesh(frame) : sp === 'knockbell' ? knockbellMesh(frame) : sp === 'glintAdult' ? glintAdultMesh(frame) : sp === 'glint' ? glintMesh() : vesperMesh(frame);
}

// ───────── the Keelhook's grip ─────────
/**
 * How a Keelhook takes hold: within reachM of a ship going slower than maxAirMS through the air, about perSec of a
 * chance a second each; up to max on one hull. Each on it drags (a share of the ship's speed a second) and wears the
 * hull (a share of it a second). They let go all together at a boost; one a second tears off past tearMS; all drop
 * away once the air's thinner than letGoBar (they can't live up there).
 */
export const HOOK = { reachM: 30, maxAirMS: 140, tearMS: 260, perSec: 0.6, max: 6, wear: 0.0012, drag: 0.012, letGoBar: 2 };
/**
 * A step of the hooks on a ship's hull. hooks: [{ id, at (ship frame m), n (its normal there), t0 }]; wild: the
 * Keelhooks near ([{ id, d (m from the ship) }]); ship: { airMS, bar, boost (true the moment a boost kicks in) }; pick():
 * a hull point { at, n }; rnd(): 0..1. Returns { hooks, latched: [ids], shed: n, why ('boost' | 'speed' | 'thin' | null) }.
 */
export function gripStep(hooks, wild, ship, t, dt, pick, rnd = Math.random) {
  let out = hooks.slice(), shed = 0, why = null;
  const latched = [];
  if (out.length && ship.boost) { shed = out.length; out = []; why = 'boost'; }
  else if (out.length && ship.bar < HOOK.letGoBar) { shed = out.length; out = []; why = 'thin'; }
  else if (out.length && ship.airMS > HOOK.tearMS && rnd() < dt) { out.pop(); shed = 1; why = 'speed'; }
  if (!why && ship.airMS < HOOK.maxAirMS && ship.bar >= HOOK.letGoBar) {
    for (const w of wild) {
      if (out.length >= HOOK.max || w.d > HOOK.reachM || out.some((h) => h.id === w.id)) continue;
      if (rnd() < HOOK.perSec * dt) { const hp = pick(); out.push({ id: w.id, at: hp.at, n: hp.n, t0: t }); latched.push(w.id); }
    }
  }
  return { hooks: out, latched, shed, why };
}
