// Planetary rings to fly in: the ring's plane and band round its world, the
// rocks that make it up (placed cell by cell from the seed, so the same rocks
// are always in the same places, thicker in the ring's bright bands), and the
// resource extraction sites in it, where miners work the rocks, pirates hunt
// the miners, and a hazardous site has no police at all. Positions are in the
// world's non-spinning frame (its center, its axis), turned into the world's
// coordinates as it moves along its orbit. Pure: no DOM.
import { ringGeom, ringletK, ringProfile, ringRocks, ringBandAt, ringGapAt } from '../render/celestial.js';
import { hash, strHash } from '../render/gfx.js';
import { v3 } from './world3d.js';
import { clusterAt, beltSites, beltClusters } from './belts.js';
import { ringVersionOf, RING_V2 } from './ring-version.js';
import { fieldOf, fieldSolidsNear, structDensity } from './ring-field.js';

export const ROCK_CELL = 1.2; // km: the grid the rocks are laid out on
export const RING_THICK = 0.9; // km: how thick the ring is at its densest
/** A site's intensity: how many rocks, how often pirates come, and whether the police are there. */
export const INTENSITY = {
  Low: { label: 'Low', rocks: 1.6, pirates: 0.45, group: 1, police: true },
  Normal: { label: '', rocks: 2.2, pirates: 0.9, group: 1, police: true },
  High: { label: 'High', rocks: 2.8, pirates: 1.5, group: 2, police: true },
  Hazardous: { label: 'Hazardous', rocks: 3.4, pirates: 2.4, group: 3, police: false },
};
const KINDS = ['Low', 'Normal', 'Normal', 'High', 'Hazardous'];

/**
 * The ring round a world, if it has one: its axis and in-plane axes, inner and outer edge (km), tint. A world with real
 * rings (Sol's) names the band you're in: nameAt(rr).
 */
export function ringOf(scene, b) {
  if (!b || !b.rings || b.kind === 'star') return null;
  const g = ringGeom(b.b, scene.texSeed);
  const [e1, e2, axis] = b.basis;
  const ring = { scene, body: b, axis, e1, e2, inner: g.inner * b.R, outer: g.outer * b.R, tint: g.tint, ringlets: g.ringlets || 0, geom: g, name: g.bands ? `${b.name}'s rings` : `${b.name} A Ring` };
  if (g.bands) ring.nameAt = (rr) => { const x = rr / b.R, at = ringGapAt(g, x) || ringBandAt(g, x); return at ? (at.name.startsWith(b.name) ? at.name : `${b.name}'s ${at.name}`) : ring.name; };
  return ring;
}
/** How thick the ring's rocks are at a distance rr (km) from its world: its bands, its gap, thinning at the edges. Matches the ring as it's drawn. */
export function ringDensity(ring, rr) {
  if (ring.density) return ring.density(rr); // (an asteroid cluster in a belt: belts.js)
  if (ringVersionOf(ring) === RING_V2) return structDensity(ring, rr); // (ring version 2: the ring's structure as the card draws it, its gaps empty: ring-field.js)
  const x = rr / ring.body.R, inner = ring.inner / ring.body.R, outer = ring.outer / ring.body.R;
  if (x <= inner || x >= outer) return 0;
  // (real rings, Sol's: each band's own, none in a gap or a band of dust; celestial.js ringRocks)
  if (ring.geom.bands) return ringRocks(ring.geom, x) * ringletK(ring.geom, x);
  let k = ringProfile(ring.geom, x); // (the noise bands every generated ring has: celestial.js)
  k *= Math.min(1, (x - inner) / 0.04, (outer - x) / 0.04); // fading at the edges
  return k * ringletK(ring.geom, x); // (its ringlets, where it has a count of them: rocks thin in the gaps between)
}
/** Where a world point is in a ring: { x, y (in its plane), z (above it), rr (from the world's center) }. */
export function ringLocal(ring, W) {
  const d = v3.sub(W, ring.body.c);
  const x = v3.dot(d, ring.e1), y = v3.dot(d, ring.e2), z = v3.dot(d, ring.axis);
  return { x, y, z, rr: Math.hypot(x, y) };
}
const toWorld = (ring, x, y, z) => v3.add(ring.body.c, v3.add(v3.add(v3.mul(ring.e1, x), v3.mul(ring.e2, y)), v3.mul(ring.axis, z)));

/** A rock's (or anything's) place in the world now, from where it is in the ring: the world has moved on since. */
export const rockAt = (ring, l) => toWorld(ring, l[0], l[1], l[2]);
/** The ring a point is in or near (within `slab` km of its plane, between its edges), or null. */
export function ringAt(scene, W, slab = 30) {
  for (const b of scene.bodies) {
    const ring = ringOf(scene, b);
    if (!ring) continue;
    const L = ringLocal(ring, W);
    if (Math.abs(L.z) < slab && L.rr > ring.inner - 5 && L.rr < ring.outer + 5) return { ring, ...L };
  }
  return clusterAt(scene, W, slab); // (or a belt's cluster, laid out as a ring is)
}

/** The farthest a ring's field is drawn from its layer (km): at least its biggest shell's reach (ring-field.js reachKm of its largest size: 393 km; tests/ring-field.test.mjs). */
export const FIELD_KM = 400;
/**
 * The ring (or a belt's cluster) whose rocks the eye at world point W may see, the nearest, or null: { ring, x, y, z, rr } (rings.js ringLocal's), within
 * FIELD_KM of its layer and of its edges. For the card's field of rocks (ring-field.js), which reaches much farther than the solid rocks round a craft.
 */
export function ringFieldAt(scene, W) {
  let best = null;
  for (const b of scene.bodies) {
    if (!b.rings) continue;
    const ring = ringOf(scene, b);
    if (!ring) continue;
    const L = ringLocal(ring, W);
    if (Math.abs(L.z) < FIELD_KM && L.rr > ring.inner - FIELD_KM && L.rr < ring.outer + FIELD_KM && (!best || Math.abs(L.z) < Math.abs(best.z))) best = { ring, ...L };
  }
  if (best) return best;
  for (const c of beltClusters(scene)) {
    const d = v3.sub(W, c.p);
    if (Math.abs(d[2]) < FIELD_KM && Math.hypot(d[0], d[1]) < c.ring.outer + FIELD_KM) return { ring: c.ring, x: d[0], y: d[1], z: d[2], rr: Math.hypot(d[0], d[1]), cluster: c };
  }
  return null;
}
/** The resource sites in a ring the field thickens round: a world's (sitesIn), a cluster's own (belts.js: its ring's site). The same for the picture and the touch. */
export function fieldSites(scene, ring) {
  if (ring.cluster) return ring.site ? [ring.site] : [];
  return scene && scene.sys ? sitesIn(scene, ring.body) : [];
}

/** The resource extraction sites in a world's ring: [{ id, name, intensity, ring, local: [x, y, z], p (world) }]. */
export function sitesIn(scene, b) {
  const ring = ringOf(scene, b);
  if (!ring) return [];
  const h = strHash(`${scene.sys.id}:${b.id}:res`), n = 1 + Math.floor(hash(h, 1) * 2.4);
  const out = [];
  for (let i = 0; i < n; i++) {
    // in a dense band: a few tries for the place, the densest kept
    let best = null;
    for (let t = 0, tries = ringVersionOf(ring) === RING_V2 ? 24 : 6; t < tries; t++) { // (ring version 2: more tries, its rings' structure has narrow dense parts)
      const rr = ring.inner + (ring.outer - ring.inner) * (0.12 + 0.76 * hash(h, 10 + i * 13 + t * 2)), a = hash(h, 11 + i * 13 + t * 2) * Math.PI * 2;
      const k = ringDensity(ring, rr);
      if (!best || k > best.k) best = { rr, a, k };
    }
    const kind = KINDS[Math.floor(hash(h, 40 + i) * KINDS.length)];
    const local = [Math.cos(best.a) * best.rr, Math.sin(best.a) * best.rr, 0];
    const lab = INTENSITY[kind].label;
    out.push({ id: `res:${b.id}:${i}`, name: `Resource Extraction Site${lab ? ` [${lab}]` : ''}`, intensity: kind, ring, where: ring.nameAt ? ring.nameAt(best.rr) : ring.name, local, p: toWorld(ring, ...local) });
  }
  return out;
}
/** Every resource site in the system. */
export function sitesInSystem(scene) {
  return [...scene.bodies.flatMap((b) => sitesIn(scene, b)), ...beltSites(scene)];
}

/**
 * The rocks within `range` km of a world point in a ring: [{ id, p (world), l (in the ring), r (km), seed, ore, d }].
 * Thicker near a resource site (sites: from sitesIn). A rock's `ore` is how rich it is (0..1).
 */
export function rocksNear(ring, W, range, sites = []) {
  const L = ringLocal(ring, W), out = [];
  // (ring version 2: the field's own bodies, 20 m and up, are the solid rocks: what is drawn is what is there, ring-version.js)
  if (ringVersionOf(ring) === RING_V2) return fieldSolidsNear(ring, fieldOf(ring, ring.scene || null), L, W, range, (x, y, z) => toWorld(ring, x, y, z));
  const thick = ring.thick ?? RING_THICK;
  if (Math.abs(L.z) > range + thick) return out;
  const C = ROCK_CELL, i0 = Math.floor((L.x - range) / C), i1 = Math.floor((L.x + range) / C), j0 = Math.floor((L.y - range) / C), j1 = Math.floor((L.y + range) / C);
  const near = sites.filter((s) => s.ring === ring && Math.hypot(s.local[0] - L.x, s.local[1] - L.y) < 40);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const cx = (i + 0.5) * C, cy = (j + 0.5) * C, rr = Math.hypot(cx, cy);
    let dens = ringDensity(ring, rr);
    if (dens <= 0.02) continue;
    let boost = 1;
    for (const s of near) { const ds = Math.hypot(s.local[0] - cx, s.local[1] - cy); if (ds < 25) boost = Math.max(boost, 1 + INTENSITY[s.intensity].rocks * (1 - ds / 25)); }
    const h = strHash(`${ring.body.id}:rock:${i}:${j}`), n = Math.floor(dens * 6 * boost + hash(h, 0));
    for (let k = 0; k < n; k++) {
      const x = (i + hash(h, k * 7 + 1)) * C, y = (j + hash(h, k * 7 + 2)) * C, z = (hash(h, k * 7 + 3) - 0.5) * thick * (0.4 + 0.6 * dens);
      const p = toWorld(ring, x, y, z);
      const d = v3.len(v3.sub(p, W));
      if (d > range) continue;
      const r = 0.015 + 0.32 * hash(h, k * 7 + 4) ** 3.2; // mostly tens of meters, a few hundreds across
      out.push({ id: `rock:${ring.body.id}:${i}:${j}:${k}`, p, l: [x, y, z], r, seed: (h + k * 977) >>> 0, ore: hash(h, k * 7 + 5), d });
    }
  }
  return out;
}
