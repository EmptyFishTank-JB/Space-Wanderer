// The asteroid belts, as places to go. A belt is mostly empty space, its rock spread over a band hundreds of
// thousands of km wide; what a pilot drops out at are its clusters, a handful along each belt where the rock is
// thick: fields of tumbling rocks some tens of km across, ice or rock and metal as the belt is. Some clusters have a
// resource extraction site, miners working them and pirates after the miners, as in the rings.
//
// A cluster is laid out as a ring is (rings.js: a ring-like object, its own plane through its middle, a density
// falling off from its middle), so the rocks round you, knocking into them, mining them, the radar, dropping out of
// gravity drive into one and the sites in it all work as they do in a world's rings. Clusters sit still in the
// system's own plane (where the worlds go round), fixed for the system and its seed.
//
// Sol's belts are made by hand (sol.js: a belt's shape and its clusters by name): the main belt's clusters are its
// asteroid families, each at its own distance clear of the Kirkwood gaps and tilted as the family is; the Trojans and
// the Hildas sit where Jupiter puts them (60° ahead of it and behind, and the Hildas' triangle), the plutinos a
// quarter turn either side of Neptune, placed from where those worlds are when the system is loaded (and then still,
// as every cluster is, while you're there: a planet's 0.1° a day is nothing to a visit); the scattered disc's are steep;
// the Oort cloud's lie any way round, 2,000 to 5,000 AU out. Pure: no DOM.
import { v3, rotate } from './world3d.js';
import { KM_PER_LS, LS_PER_AU, bodyPos } from '../space/system.js';
import { hash, strHash } from '../render/gfx.js';

export const CLUSTER_KM = 28; // a cluster's radius, its rocks thinning out to it
const LETTERS = 'ABCDEFGH';
const SITE_KINDS = ['Low', 'Normal', 'High', 'Hazardous'];

/** The belts in a scene (from its system's bodies): [{ id, name, a (LS), ice }]. */
export const beltsOf = (scene) => ((scene.sys && scene.sys.bodies) || []).filter((b) => b.kind === 'belt');

/**
 * Its clusters: [{ id, name, belt, p (world km), ice, ring (ring-like, for rings.js), site? }]. Four to seven a belt,
 * spread round it, each a little off the plane; one or two with a resource extraction site.
 */
export function beltClusters(scene) {
  if (scene.beltClusters) return scene.beltClusters;
  const out = [];
  for (const belt of beltsOf(scene)) {
    if (belt.clusters) { out.push(...namedClusters(scene, belt)); continue; } // (Sol's, by name)
    const h = strHash(`${scene.sys.id}:${belt.id}:clusters`), n = 4 + Math.floor(hash(h, 1) * 4), R = belt.a * KM_PER_LS;
    for (let k = 0; k < n; k++) {
      const a = ((k + 0.25 + hash(h, 10 + k) * 0.5) / n) * Math.PI * 2, rr = R * (0.97 + hash(h, 20 + k) * 0.06), z = (hash(h, 30 + k) - 0.5) * R * 0.01;
      const p = [Math.cos(a) * rr, Math.sin(a) * rr, z], id = `belt:${belt.id}:${k}`, name = `${belt.name} cluster ${LETTERS[k]}`;
      const tint = belt.ice ? [176, 190, 208] : [128, 112, 96];
      const ring = {
        id, body: { id, c: p, R: 1 }, axis: [0, 0, 1], e1: [1, 0, 0], e2: [0, 1, 0], inner: 0, outer: CLUSTER_KM, tint, name, cluster: true, thick: 7,
        // (thick at its middle, thinning out to its edge)
        density: (r) => (r >= CLUSTER_KM ? 0 : Math.min(1, 1.1 * (1 - r / CLUSTER_KM) ** 1.4)),
      };
      const c = { id, name, belt, p, ice: !!belt.ice, ring };
      // a resource extraction site in the thick of one or two
      if (hash(h, 40 + k) < 0.28 || (k === 0 && hash(h, 2) < 0.6)) {
        const kind = SITE_KINDS[Math.floor(hash(h, 50 + k) * SITE_KINDS.length)], lab = kind === 'Normal' ? '' : ` [${kind}]`;
        const local = [(hash(h, 60 + k) - 0.5) * 8, (hash(h, 70 + k) - 0.5) * 8, 0];
        c.site = { id: `res:${id}`, name: `Resource Extraction Site${lab}`, intensity: kind, ring, local, p: v3.add(p, local) };
        ring.site = c.site; // (the field of rocks thickens round it: ring-field.js)
      }
      out.push(c);
    }
  }
  return (scene.beltClusters = out);
}

/** A cluster at a point: the ring-like object rings.js reads, and maybe a resource extraction site (h, k: its hash). */
function clusterRecord(belt, id, name, p, h, k) {
  const tint = belt.ice ? [176, 190, 208] : [128, 112, 96];
  const ring = {
    id, body: { id, c: p, R: 1 }, axis: [0, 0, 1], e1: [1, 0, 0], e2: [0, 1, 0], inner: 0, outer: CLUSTER_KM, tint, name, cluster: true, thick: 7,
    density: (r) => (r >= CLUSTER_KM ? 0 : Math.min(1, 1.1 * (1 - r / CLUSTER_KM) ** 1.4)),
  };
  const c = { id, name, belt, p, ice: !!belt.ice, ring };
  if (hash(h, 40 + k) < 0.28 || (k === 0 && hash(h, 2) < 0.6)) {
    const kind = SITE_KINDS[Math.floor(hash(h, 50 + k) * SITE_KINDS.length)], lab = kind === 'Normal' ? '' : ` [${kind}]`;
    const local = [(hash(h, 60 + k) - 0.5) * 8, (hash(h, 70 + k) - 0.5) * 8, 0];
    c.site = { id: `res:${id}`, name: `Resource Extraction Site${lab}`, intensity: kind, ring, local, p: v3.add(p, local) };
        ring.site = c.site; // (the field of rocks thickens round it: ring-field.js)
  }
  return c;
}

/**
 * A belt's clusters made by hand (Sol's: belt.clusters, [{ name, au?, lead? (degrees ahead of the world it follows),
 * follow?, inclDeg? }]), placed by the belt's shape: following a world (the Trojans, the Hildas, the plutinos), round
 * the system at a longitude of their own (a ring, a disc), or any way round (a shell, the Oort cloud).
 */
const FOLLOW_STEP = 30 * 86400; // (a swarm following a world is moved on with it a month at a time)
function namedClusters(scene, belt) {
  const h = strHash(`${scene.sys.id}:${belt.id}:clusters`), AU = LS_PER_AU * KM_PER_LS, out = [];
  belt.clusters.forEach((def, k) => {
    const host = def.follow && scene.byId[def.follow];
    // (where the world it follows was at the start of this month of mission time: the same each time the scene is
    // built, and following the world round its orbit over the years, never sweeping past a ship among the rocks)
    const at = host && bodyPos(scene.sys, host.id, Math.floor((scene.mt || 0) / FOLLOW_STEP) * FOLLOW_STEP), hc = at && [at.x * KM_PER_LS, at.y * KM_PER_LS, (at.z || 0) * KM_PER_LS];
    const r = def.au ? def.au * AU : host ? v3.len(hc) : belt.a * KM_PER_LS;
    const tilt = ((def.inclDeg || 0) * Math.PI) / 180 * (hash(h, 30 + k) < 0.5 ? -1 : 1);
    let p;
    if (belt.shape === 'shell') {
      // (a direction any way round, spread evenly over the sphere: each its own band of latitude)
      const z = ((k + hash(h, 10 + k)) / belt.clusters.length) * 2 - 1, az = hash(h, 20 + k) * Math.PI * 2, s = Math.sqrt(1 - z * z);
      p = [r * s * Math.cos(az), r * s * Math.sin(az), r * z];
    } else if (host) {
      // (where its world is now, turned on round the world's orbit by its lead, tipped off that orbit's plane)
      const n = host.orbit ? host.orbit.n : [0, 0, 1], d = rotate(v3.norm(hc), n, ((def.lead || 0) * Math.PI) / 180);
      p = v3.add(v3.mul(d, r * Math.cos(tilt)), v3.mul(n, r * Math.sin(tilt)));
    } else {
      const lon = ((k + 0.25 + hash(h, 10 + k) * 0.5) / belt.clusters.length) * Math.PI * 2;
      p = [r * Math.cos(tilt) * Math.cos(lon), r * Math.cos(tilt) * Math.sin(lon), r * Math.sin(tilt)];
    }
    out.push(clusterRecord(belt, `belt:${belt.id}:${k}`, def.name, p, h, k));
  });
  return out;
}

/** The resource extraction sites in the belts' clusters (as rings.js's sitesIn). */
export const beltSites = (scene) => beltClusters(scene).filter((c) => c.site).map((c) => c.site);

/** The cluster a point is in or near (within `slab` km of it), as ringAt's: { ring, x, y, z, rr }, or null. */
export function clusterAt(scene, W, slab = 30) {
  for (const c of beltClusters(scene)) {
    const d = v3.sub(W, c.p);
    if (Math.abs(d[2]) < slab && Math.hypot(d[0], d[1]) < CLUSTER_KM + 5) return { ring: c.ring, x: d[0], y: d[1], z: d[2], rr: Math.hypot(d[0], d[1]) };
  }
  return null;
}

/** The nearest cluster of a belt (by its id) to a point, or null. */
export function nearestCluster(scene, beltId, W) {
  let best = null, bd = Infinity;
  for (const c of beltClusters(scene)) { if (c.belt.id !== beltId) continue; const d = v3.len(v3.sub(c.p, W)); if (d < bd) { bd = d; best = c; } }
  return best;
}
