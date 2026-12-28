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
//   diving. Its double knock is its vanes snapping shut, then open, about a second apart, heard through the hull (it has no other call). Now the
//   user's Blender model (assets/fauna/knockbell/, src/fauna/); the procedural one is archived (fauna/archive/knockbell-procedural.js, ?knockbell=procedural).
//
// (Each kind's shape, from its sheet in assets/concepts/fauna/, is in its own file under fauna/.)
//
// (The Crush-Anchor, deeper still, is its own item.) Each aerostat keeps its own, a pure function of the world: a
// Vesper Ray pod just under it, at the band's top, and Aero-glint swarms round it. The rest roam: a few live groups
// kept round the ship (faunaPop, faunaStep), each kind only while you're in or near its band, each group somewhere in
// its band near your depth, moving on its own (the Vesper pods cruising, the Aero-glints and Keelhooks with the wind,
// the Knockbells rising and sinking). They're made beyond the haze's reach, upstream of you, so they come into sight
// as they drift and as you fly; once well behind and out of sight they're dropped. Their randomness is the session's
// own (not saved: after a load, new ones come). Each kind fades in out of the air over the last part of its reach
// (faunaFade), so nothing pops in or out. Only on a world with this life (Mavis 1102, for now). Pure: no DOM.
import { v3, rotate, latLon } from './world3d.js';
import { sampleAir, weatherOf, PA_PER_BAR, DEEP_KM } from './atmosphere.js';
import { aerostatsOf } from './aerostat.js';
import { hash, strHash } from '../render/gfx.js';
import { knockbellState, SLOT_S } from '../fauna/knockbell-motion.js';
import { posedPolys, restState } from '../fauna/knockbell-pose.js';
import { proceduralMembers } from './fauna/archive/knockbell-procedural.js';

/**
 * The developer's switch for the Knockbell: `?knockbell=procedural` in the address brings back the archived procedural one (src/flight/fauna/archive/knockbell-procedural.js:
 * its mesh, its motion, its double knock 0.26 s apart); otherwise it is the user's Blender model. A flag, not a setting: tests flip `KNOCKBELL.procedural`.
 */
export const KNOCKBELL = { procedural: /[?&]knockbell=procedural\b/.test((globalThis.location && globalThis.location.search) || '') };

/**
 * The kinds: name, size (m), bar (the band), group (how many in one), seenKm (how far they're listed from, for the
 * calls and the contacts), drawKm (how far the air lets them be seen: drawn from there, fading in over its last part),
 * glowKm (a Knockbell's: how far its green glow shows in the dark, farther than its body; listed out to there too),
 * label (for the target panel).
 */
export const SPECIES = {
  glint: { id: 'glint', name: 'Aero-glint spawn', size: 0.25, bar: [0.1, 0.5], group: [40, 90], seenKm: 2, drawKm: 1.6, label: 'hundreds, 15-30 cm at birth: few live' },
  glintAdult: { id: 'glintAdult', name: 'Aero-glint', size: 56, bar: [0.1, 0.5], seenKm: 12, drawKm: 12, label: '56 m across, an adult: its spawn round it' },
  vesper: { id: 'vesper', name: 'Vesper Ray', size: 9, bar: [0.6, 1.4], group: [3, 7], seenKm: 12, drawKm: 6, label: '9 m across' },
  keelhook: { id: 'keelhook', name: 'Keelhook', size: 3, bar: [3, 7], group: [4, 9], seenKm: 3, drawKm: 2, label: '3 m, storm fauna: grips hulls' },
  knockbell: { id: 'knockbell', name: 'Knockbell', size: 4, bar: [8, 18], group: [2, 5], seenKm: 4, drawKm: 3, glowKm: 6, label: '4 m, of the lower clouds' },
};
export const VESPER = { name: 'Vesper Ray', span: 9, bar: [0.6, 1.4] };
const SEEN_KM = 12;
/** The share of a kind's drawn reach it fades in over, coming out of the air (and out, going). */
export const FADE = 0.4;
/** How much of a creature shows at d km (0..1): all of it nearer than its reach's last part, none past its reach, smoothly between. */
export function faunaFade(sp, dKm) {
  const R = (SPECIES[sp] || SPECIES.vesper).drawKm, u = Math.max(0, Math.min(1, (R - dKm) / (R * FADE)));
  return u * u * (3 - 2 * u);
}
/**
 * How much of a kind's own light shows at d km (0..1), for the kinds that glow (glowKm: the Knockbell's green nodes,
 * seen in the dark farther than its body is): the same smooth ramp over its glow's reach. 0 for a kind that doesn't.
 */
export function faunaGlowFade(sp, dKm) {
  const R = (SPECIES[sp] || {}).glowKm;
  if (!R) return 0;
  const u = Math.max(0, Math.min(1, (R - dKm) / (R * FADE)));
  return u * u * (3 - 2 * u);
}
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

/**
 * A group: { id, sp (its kind), n (the unit up at its middle, body-fixed), altKm, size, seed }, and a roaming one's
 * way (roam: groupAt). A Vesper Ray pod under an aerostat, within a km or so of the point under it, just inside the
 * band's top (under Sagan Spire, some 6.5 km down: go down to the band's top under it and it's there).
 */
function podUnder(sp) {
  return cached(`${sp.body.id}:${sp.id}:${sp.P.join(',')}`, () => podUnder0(sp));
}
function podUnder0(sp) {
  const body = sp.body, h = strHash(`vesper:${sp.id}`), ax = body.axis || [0, 0, 1];
  const n0 = v3.norm(sp.P), B = enu(n0, ax), a = hash(h, 1) * Math.PI * 2, off = (0.4 + hash(h, 2)) / body.R;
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

/** The Vesper Ray pods near a body-fixed point: the one under each aerostat (the roaming ones are faunaPop's). */
export function vesperPodsNear(scene, body, pFixed, seed = 0) {
  if (!hasFauna(body)) return [];
  const out = [];
  for (const sp of aerostatsOf(scene)) if (sp.body === body || sp.body.id === body.id) out.push(podUnder(sp));
  return out;
}

/**
 * Every group near a body-fixed point, of every kind: those that live at the aerostats (a Vesper Ray pod under each,
 * Aero-glint swarms round it), and, given a population (faunaPop), the roaming ones round the ship on this world.
 */
export function faunaGroupsNear(scene, body, pFixed, seed = 0, mt = 0, pop = null) {
  if (!hasFauna(body)) return [];
  const out = vesperPodsNear(scene, body, pFixed, seed);
  for (const sp of aerostatsOf(scene)) if (sp.body === body || sp.body.id === body.id) out.push(...glintsAt(sp));
  if (pop && pop.body === body.id) out.push(...pop.groups);
  return out;
}

// ───────── the roaming groups ─────────
/**
 * The kinds that roam: how many groups of each are kept round you while you're in or near its band (live), how long
 * after one goes before another comes, about (wait, s), how fast a group's middle moves of its own (m/s), how wide round
 * the way they come from they're made (spread, rad either side), how far it is across (km, its members round its middle),
 * whether the wind carries it, whether it keeps to the storm, and how far it rises and sinks (km) and how slowly (s a
 * cycle).
 */
// (owner, 2026-12-28: "make them spawn a bit more often": about twice the groups, coming back about twice as fast, and
// met from farther above or below their bands; was live 2/2/2/1, wait 20/20/30/75 s, margin 1.4, most 16)
// (owner, 2026-12-28: "the fauna should move with the wind as well": every kind is carried by the air it lives in, its
// own flying on top, and swayed by the air's turbulence where it was met: see SWAY)
export const ROAM = {
  vesper: { live: 4, wait: 8, speed: [4, 8], spread: 0.6, across: 0.6, wind: true },
  glint: { live: 3, wait: 10, speed: [2, 4], spread: 0.6, across: 0.8, wind: true },
  keelhook: { live: 3, wait: 15, speed: [1, 3], spread: 0.6, across: 0.1, wind: true, storm: true },
  knockbell: { live: 2, wait: 35, speed: [1, 2.5], spread: 0.9, across: 0.2, bob: [0.1, 0.3], period: [400, 900], wind: true },
};
/**
 * The spawner's settings: how often it runs (s), how near a band counts (its pressures stretched by this factor each
 * way), how deep round your own height a group is put (a share of its kind's reach, either way), the contacts' reach
 * (km: none made inside it either), how far out a new group is made (shares of how far it's hidden from), past which
 * share it's dropped, and the most kept at once.
 */
export const SPAWN = { every: 0.5, margin: 2, depth: 0.5, listKm: 3, out: [1.03, 1.25], drop: 2.2, most: 24 };
/** A seeded random source (mulberry32): 0..1, the same run for the same seed. */
export function faunaRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A new population of roaming groups (none yet), drawing on rnd (a session's own; seeded, for a test). */
export const faunaPop = (rnd = Math.random) => ({ rnd, groups: [], next: 1, t: -Infinity, p: null, body: null, on: {} });
/** How far a group is seen from (km): its kind's reach (an Aero-glint's adult's, if it has one). */
const reachOf = (g) => (g.adult ? SPECIES.glintAdult.drawKm : Math.max(SPECIES[g.sp].drawKm, SPECIES[g.sp].glowKm || 0)); // (made out of sight of its glow too)
/**
 * How far out a group's out of sight and off the contacts (km, from its middle): past its reach and the contacts', and
 * its members' spread (an Aero-glint adult, seen from far, near its middle; its spawn, seen only near, all round it).
 */
export const hiddenKm = (g) => Math.max(reachOf(g) + (g.adult ? 0.2 : ROAM[g.sp].across), SPAWN.listKm + ROAM[g.sp].across);
/**
 * How the air's turbulence pushes a group about, on top of the wind carrying it: the most it's shoved each way across
 * (km, at full turbulence and in the storm), up and down (km), and the gusts' periods (s, slow swells and quicker
 * shoves). Each group sways on two horizontal and one vertical swell of its own, from where it was met.
 */
export const SWAY = { km: 0.03, stormKm: 0.03, upKm: 0.02, period: [[60, 110], [18, 30]] }; // (gusts of up to about 7 m/s through the air round them)
/** A group's sway from the turbulence (0..1) and storm (0..1) where it was met, the local east/north there, and a random source. */
export function swayOf(turb, storm, B, rnd) {
  const a = SWAY.km * turb + SWAY.stormKm * storm;
  if (a < 1e-4) return null;
  const P = (i) => (Math.PI * 2) / (SWAY.period[i][0] + rnd() * (SWAY.period[i][1] - SWAY.period[i][0]));
  return { E: B.east, N: B.north, a, up: SWAY.upKm * Math.min(1, turb + storm), w: [P(0), P(1), P(0), P(1), P(1)], ph: [0, 1, 2, 3, 4].map(() => rnd() * Math.PI * 2) };
}
/** Where a group's middle is at time t: { n, altKm } (one at an aerostat stays put; a roaming one goes its way, swayed by the air). */
export function groupAt(body, g, t) {
  const w = g.roam;
  if (!w) return g;
  const dt = t - w.t0, S = w.sway;
  let P = v3.add(w.P0, v3.mul(w.v, dt)), up = 0;
  if (S) {
    const s = (i) => Math.sin(S.w[i] * dt + S.ph[i]);
    P = v3.add(P, v3.add(v3.mul(S.E, S.a * (0.8 * s(0) + 0.2 * s(1))), v3.mul(S.N, S.a * (0.8 * s(2) + 0.2 * s(3)))));
    up = S.up * s(4);
  }
  return { n: v3.norm(P), altKm: w.alt0 + up + (w.bob ? w.bob.a * Math.sin(w.bob.w * dt + w.bob.ph) : 0) };
}
/** Whether a place is in the storm (its eye and its walls) at mission time mt. */
function inStorm(body, lat, lon, mt) {
  const St = weatherOf(body).storm;
  if (!St) return false;
  const slon = St.longitude + St.driftRadS * mt, dx = (Math.atan2(Math.sin(lon - slon), Math.cos(lon - slon)) * Math.cos(St.latitude)) / (St.width * 1.5), dy = (lat - St.latitude) / St.width;
  return dx * dx + dy * dy <= 1.6;
}
const barAt = (body, lat, lon, alt, mt) => sampleAir(weatherOf(body), body.g || 24, lat, lon, alt, mt).pressurePa / PA_PER_BAR;
/** Whether a kind's band is where you are, or near it (its pressures stretched by SPAWN.margin). */
export const bandNear = (sp, bar) => bar >= SPECIES[sp].bar[0] / SPAWN.margin && bar <= SPECIES[sp].bar[1] * SPAWN.margin;

/**
 * A step of the roaming groups round a ship at a body-fixed place (km) at time t (s; mission time mt): those well
 * behind dropped, new ones made where they're needed. Runs every SPAWN.every seconds at most (else it's left as it
 * is). keep: ids (a group's, or a member's: 'vesper:r4:2') never to drop: the one targeted, those on the hull.
 * Returns the population's groups.
 */
export function faunaStep(pop, scene, body, pFixed, t, mt = 0, keep = []) {
  if (!hasFauna(body)) return pop.groups;
  if (pop.body !== body.id) { pop.groups = []; pop.body = body.id; pop.p = null; pop.on = {}; }
  if (t - pop.t < SPAWN.every && t >= pop.t) return pop.groups;
  const dt = t - pop.t, R = body.R, ax = body.axis || [0, 0, 1], rnd = pop.rnd;
  // (your own way over the ground, from where you were the last step: after a jump or a load, none)
  const moved = pop.p ? v3.sub(pFixed, pop.p) : null, vShip = moved && dt > 0 && dt < 5 && v3.len(moved) < 50 ? v3.mul(moved, 1 / dt) : [0, 0, 0];
  pop.t = t; pop.p = pFixed.slice();
  const n0 = v3.norm(pFixed), B = enu(n0, ax), { lat, lon } = latLon(body, n0), alt = v3.len(pFixed) - R, bar = barAt(body, lat, lon, alt, mt);
  const kept = (g) => keep.some((k) => k === g.id || k.startsWith(`${g.id}:`));
  // where each is now; those out of sight and going away (or whose band you've left), or far behind, dropped; never
  // one kept
  const count = {};
  pop.groups = pop.groups.filter((g) => {
    const G = groupAt(body, g, t);
    g.n = G.n; g.altKm = G.altKm;
    const P = v3.mul(G.n, R + G.altKm), d = v3.len(v3.sub(P, pFixed)), hide = hiddenKm(g);
    if (!kept(g)) {
      const away = v3.dot(v3.sub(P, pFixed), v3.sub(g.roam.v, vShip)) > 0;
      if (d > hide * SPAWN.drop || (d > hide * 1.02 && (away || !bandNear(g.sp, bar)))) return false;
    }
    count[g.sp] = (count[g.sp] || 0) + 1;
    return true;
  });
  // new ones, for each kind whose band you're in or near: all at once when you've just come to it (anywhere out of
  // sight round you), else one now and then (about its wait apart), upstream of you (where they'll come from, as they
  // go and as you fly), at the edge of sight
  const vs = [v3.dot(vShip, B.east), v3.dot(vShip, B.north)];
  for (const sp of Object.keys(ROAM)) {
    const K = ROAM[sp], S = SPECIES[sp], on = bandNear(sp, bar) && (!K.storm || inStorm(body, lat, lon, mt));
    const fresh = on && !pop.on[sp];
    pop.on[sp] = on;
    if (!on || (count[sp] || 0) >= K.live || pop.groups.length >= SPAWN.most || (!fresh && rnd() > 1 - Math.exp(-Math.min(dt, 5) / K.wait))) continue;
    for (let k = fresh ? K.live - (count[sp] || 0) : 1; k > 0; k--) {
      const g = { id: `${sp}:r${pop.next++}`, sp, size: S.group[0] + Math.floor(rnd() * (S.group[1] - S.group[0] + 1)), seed: Math.floor(rnd() * 2147483647) };
      if (sp === 'glint') { g.adult = rnd() < 0.7; g.swarms = 2 + Math.floor(rnd() * 3); }
      // its depth: somewhere in its band near your own height (the nearest part of it, if you're over or under it),
      // clear of the band's edges by as far as it rises and sinks
      const hide = hiddenKm(g), vw = reachOf(g) * SPAWN.depth, A = K.bob ? K.bob[0] + rnd() * (K.bob[1] - K.bob[0]) : 0, inset = (S.bar[1] - S.bar[0]) * 0.03;
      const top = altForBar(body, S.bar[0] + inset, lat, lon) - A, foot = altForBar(body, S.bar[1] - inset, lat, lon) + A;
      let lo = Math.max(foot, alt - vw), hi = Math.min(top, alt + vw);
      if (lo > hi) [lo, hi] = alt > top ? [Math.max(foot, top - vw), top] : [foot, Math.min(top, foot + vw)];
      const altKm = lo + rnd() * (hi - lo);
      // its own way (and the wind's, where that carries it), and so where it comes from, as you go: upstream of you
      const hd = rnd() * Math.PI * 2, s = (K.speed[0] + rnd() * (K.speed[1] - K.speed[0])) / 1000;
      const air = sampleAir(weatherOf(body), body.g || 24, lat, lon, altKm, mt), wind = K.wind ? air.windENU : [0, 0, 0];
      const ve = Math.cos(hd) * s + wind[0] / 1000, vn = Math.sin(hd) * s + wind[1] / 1000, re = ve - vs[0], rn = vn - vs[1];
      const from = !fresh && Math.hypot(re, rn) > 0.0005 ? Math.atan2(-rn, -re) + (rnd() * 2 - 1) * K.spread : rnd() * Math.PI * 2;
      // out of sight: at the edge of it, or (just come to the band) anywhere out to where they'd be dropped
      const D = hide * (fresh ? SPAWN.out[0] + rnd() * (SPAWN.drop * 0.8 - SPAWN.out[0]) : SPAWN.out[0] + rnd() * (SPAWN.out[1] - SPAWN.out[0]));
      const dz = altKm - alt, rh = Math.max(Math.sqrt(Math.max(0, D * D - dz * dz)), D * 0.25);
      const P0 = v3.mul(v3.norm(v3.add(v3.mul(n0, R), v3.add(v3.mul(B.east, Math.cos(from) * rh), v3.mul(B.north, Math.sin(from) * rh)))), R), Bg = enu(v3.norm(P0), ax);
      g.roam = { P0, v: v3.add(v3.mul(Bg.east, ve), v3.mul(Bg.north, vn)), t0: t, alt0: altKm, bob: A ? { a: A, w: (Math.PI * 2) / (K.period[0] + rnd() * (K.period[1] - K.period[0])), ph: rnd() * Math.PI * 2 } : null };
      g.roam.sway = swayOf(K.wind ? air.turb || 0 : 0, air.storm || 0, Bg, rnd);
      const G = groupAt(body, g, t);
      g.n = G.n; g.altKm = G.altKm;
      if (K.storm) { const q = latLon(body, g.n); if (!inStorm(body, q.lat, q.lon, mt)) continue; } // (the storm's edge: none out of it)
      pop.groups.push(g);
    }
  }
  return pop.groups;
}

/**
 * Each ray in a pod at time t (s), body-fixed: { id, p (km from the world's middle), f, r, u, frame (its wingbeat,
 * 0..FLAP_FRAMES-1), calling }. They wheel round the pod's middle on circles of their own, each at its own speed
 * and height, banked into the turn, rising and falling a little with each beat.
 */
export function vesperRaysOf(body, pod, t) {
  const M = groupAt(body, pod, t), B = enu(M.n, body.axis || [0, 0, 1]), C = v3.mul(M.n, body.R + M.altKm), out = [];
  for (let k = 0; k < pod.size; k++) {
    const h = pod.seed + k * 977, rad = 140 + hash(h, 11) * 380, v = 6 + hash(h, 12) * 5, dir = hash(pod.seed, 13) > 0.5 ? 1 : -1;
    const a = hash(h, 14) * Math.PI * 2 + (dir * v * t) / rad, dz = (hash(h, 15) - 0.5) * 120 + Math.sin(t * 0.21 + k) * 18;
    const beat = 4 + hash(h, 16) * 2.5, ph = ((t / beat + hash(h, 17)) % 1 + 1) % 1;
    const radial = v3.add(v3.mul(B.east, Math.cos(a)), v3.mul(B.north, Math.sin(a))), fwd = v3.mul(v3.add(v3.mul(B.east, -Math.sin(a)), v3.mul(B.north, Math.cos(a))), dir);
    const p = v3.add(C, v3.mul(v3.add(v3.mul(radial, rad), v3.mul(B.up, dz)), 0.001));
    // (banked into the turn, the bank as the speed asks of the circle; nosing up a touch on the beat)
    const bank = Math.atan((v * v) / (rad * 9.8)) * 2.2, pitch = Math.sin(ph * Math.PI * 2) * 0.08;
    const f = v3.norm(v3.add(fwd, v3.mul(B.up, pitch)));
    const u0 = v3.norm(v3.add(v3.mul(B.up, Math.cos(bank)), v3.mul(radial, -Math.sin(bank)))), r = v3.norm(v3.cross(f, u0)), u = v3.cross(r, f); // (right-handed, r = f × u, as the flight's own frames: its starboard is on the right)
    out.push({ id: `${pod.id}:${k}`, sp: 'vesper', p, f, r, u, frame: Math.floor(ph * FLAP_FRAMES) % FLAP_FRAMES, calling: Math.floor(t / 11 + hash(h, 18) * 7) % 7 === 0 });
  }
  return out;
}

/** A frame turned about its up by a, and tipped by b about its new right. */
const turned = (B, a, b) => {
  const f0 = v3.add(v3.mul(B.east, Math.cos(a)), v3.mul(B.north, Math.sin(a))), f = v3.norm(v3.add(v3.mul(f0, Math.cos(b)), v3.mul(B.up, Math.sin(b))));
  const r = v3.norm(v3.cross(f, B.up)), u = v3.cross(r, f); // (right-handed, as craft.js's ortho)
  return { f, r, u };
};
/**
 * The members of any group at time t, body-fixed, as vesperRaysOf's: { id, sp, p, f, r, u, frame, calling, glint? }.
 * Aero-glint: each a speck milling in the swarm's cloud (some 25 m across), the cloud drifting round in slow loops;
 * glint is the moment it catches the light (0..1). Keelhook: hanging in the eddies, turning slowly, its limbs
 * opening and closing. Knockbell: rising and sinking as it knocks, drifting round its group's middle; its two
 * snaps (shut, open) are its knock, each creature on its own beat.
 */
export function membersOf(body, g, t) {
  if (g.sp === 'vesper') return vesperRaysOf(body, g, t);
  const M = groupAt(body, g, t), B = enu(M.n, body.axis || [0, 0, 1]), C = v3.mul(M.n, body.R + M.altKm), out = [];
  const at = (x, y, z) => v3.add(C, v3.mul(v3.add(v3.add(v3.mul(B.east, x), v3.mul(B.north, y)), v3.mul(B.up, z)), 0.001));
  if (g.sp === 'glint') {
    // the adult (if there is one) drifting round the group's middle, pulsing; its spawn in clouds round it, each cloud
    // drifting out and down from it and back, the specks milling in it; the farther a cloud from the adult, the thinner
    const da = t * 0.012 + hash(g.seed, 6) * 6.28, ax = Math.cos(da) * 150, ay = Math.sin(da) * 150, pulse = 18 + hash(g.seed, 8) * 6;
    const ph = ((t / pulse + hash(g.seed, 9)) % 1 + 1) % 1, az = Math.sin(ph * Math.PI * 2) * 6;
    if (g.adult) {
      const fr = turned(B, t * 0.01 + hash(g.seed, 10) * 6.28, 0), tilt = Math.sin(t * 0.07 + g.seed) * 0.08;
      const u = v3.norm(v3.add(fr.u, v3.mul(fr.f, tilt))), f = v3.norm(v3.cross(u, fr.r));
      out.push({ id: `${g.id}:adult`, sp: 'glintAdult', p: at(ax, ay, az), f, r: v3.cross(f, u), u, frame: Math.floor(ph * FLAP_FRAMES) % FLAP_FRAMES, calling: false });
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
    if (KNOCKBELL.procedural) return proceduralMembers(g, t, B, at, turned); // (the archived Knockbell: ?knockbell=procedural)
    // the Blender Knockbell (src/fauna/knockbell-motion.js): its vanes snap shut (jetting it up), it coasts, they snap open, it drifts open, sinking slowly,
    // sometimes repeating the pair. Each on its own beat, drifting tilted as it hangs in the slow air round its group's middle. `kb` is its pose's numbers
    // (the card poses it: gpu-models.js); calling is its snap's moment, for the sound: the double knock is the two snaps (no other call)
    for (let k = 0; k < g.size; k++) {
      const h = g.seed + k * 733, a = hash(h, 1) * 6.28 + t * 0.008, rad = 30 + hash(h, 2) * 120;
      const kb = knockbellState(h, t + hash(h, 8) * SLOT_S);
      const p = at(Math.cos(a) * rad, Math.sin(a) * rad, (hash(h, 5) - 0.5) * 60 + kb.z + Math.sin(t * 0.15 + k) * 2);
      const fr = turned(B, hash(h, 6) * 6.28 + t * 0.02, 0), tilt = 0.35 + Math.sin(t * 0.05 + k) * 0.15;
      const u = v3.norm(v3.add(v3.mul(fr.u, Math.cos(tilt)), v3.mul(fr.f, Math.sin(tilt)))), f = v3.norm(v3.cross(u, fr.r));
      out.push({ id: `${g.id}:${k}`, sp: 'knockbell', p, f, r: v3.cross(f, u), u, frame: Math.round(Math.min(1, Math.max(0, kb.open)) * (FLAP_FRAMES - 1)), open: kb.open, kb, calling: !!kb.knock, callAt: kb.knock ? kb.knock.key : 0, knock: kb.knock });
    }
    return out;
  }
  return out;
}

/**
 * The fauna to draw, from a craft's body-fixed place near a world with them, in the world (km): every member near
 * enough to see (each kind its own reach), as membersOf's with p, f, r, u turned with the world (fixed: body-fixed);
 * with a population (faunaPop), its roaming groups too, where they've gone by time t.
 */
export function faunaNear(scene, body, pFixed, t, seed = 0, mt = 0, pop = null) {
  const out = [], w = (q) => rotate(q, body.axis || [0, 0, 1], body.spin || 0);
  for (const g of faunaGroupsNear(scene, body, pFixed, seed, mt, pop)) {
    const S = SPECIES[g.sp], reach = g.adult ? SPECIES.glintAdult.seenKm : Math.max(S.seenKm, S.glowKm || 0), G = groupAt(body, g, t); // (a Knockbell's glow seen farther than it)
    if (v3.len(v3.sub(v3.mul(G.n, body.R + G.altKm), pFixed)) > reach + 1) continue;
    for (const m of membersOf(body, g, t)) {
      if (v3.len(v3.sub(m.p, pFixed)) > Math.max(SPECIES[m.sp].seenKm, SPECIES[m.sp].glowKm || 0)) continue;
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
export { knockbellMesh } from './fauna/archive/knockbell-procedural.js'; // (the archived procedural Knockbell)
// (and the shapes made before the sheets were found, kept for more fauna: a manta, a hooked beetle, a jellyfish-like
// drifting bell, a great ribbed bell)
export { mantaMesh } from './fauna/manta.js';
export { hookbeetleMesh } from './fauna/hookbeetle.js';
export { driftbellMesh } from './fauna/driftbell.js';
export { veilbellMesh } from './fauna/veilbell.js';
export { glintMesh, glintAdultMesh } from './fauna/glint.js';
import { vesperMesh } from './fauna/vesper.js';
import { keelhookMesh } from './fauna/keelhook.js';
import { knockbellMesh } from './fauna/archive/knockbell-procedural.js';
import { glintMesh, glintAdultMesh } from './fauna/glint.js';

const bellFrames = new Map();
/** The Blender Knockbell's polygons for the processor's raster (the legacy path, and the menus' holograms) at a frame of its opening: the light level, posed with its vanes that open. */
function knockbellFrame(frame) {
  const f = Math.max(0, Math.min(FLAP_FRAMES - 1, Math.round(frame)));
  if (!bellFrames.has(f)) bellFrames.set(f, posedPolys(1, restState(f / (FLAP_FRAMES - 1))));
  return bellFrames.get(f);
}
/** A kind's mesh at a frame (the Aero-glint spawn's, for its hologram). */
export function faunaMesh(sp, frame = 0) {
  return sp === 'keelhook' ? keelhookMesh(frame) : sp === 'knockbell' ? (KNOCKBELL.procedural ? knockbellMesh(frame) : knockbellFrame(frame)) : sp === 'glintAdult' ? glintAdultMesh(frame) : sp === 'glint' ? glintMesh() : vesperMesh(frame);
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
