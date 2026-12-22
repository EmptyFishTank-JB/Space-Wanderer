// Points of interest in a system: the signal sources a pilot finds in gravitational cruise and drops out at. A survey satellite
// round a world; a debris field from a faction war, wrecks and their scattered materials; an escape pod with someone
// in it, to scoop and carry to a port; a distress call, a ship gone dark with its cargo drifting. Each anchored to a
// world (its place off it fixed while the world moves on), a few to a system, seeded: the same system, the same ones.
// Pure: no DOM.
import { v3 } from './world3d.js';
import { hash, strHash } from '../render/gfx.js';
import { relicPois } from './charon.js';

const KINDS = [['satellite', 0.3], ['debris', 0.25], ['pod', 0.2], ['sos', 0.25]];
const ADJ = ['Silent', 'Patient', 'Lucky', 'Late', 'Honest', 'Far', 'Brave', 'Gray', 'Wandering', 'Steady'];
const NOUN = ['Errand', 'Lantern', 'Harvest', 'Promise', 'Kettle', 'Compass', 'Sparrow', 'Remedy', 'Anchor', 'Tide'];
/** What each is, for the target panel. */
export const POI_LABELS = {
  satellite: 'a survey satellite, still reporting',
  debris: 'a debris field: wrecks from a faction war, materials to scoop',
  pod: 'an escape pod, its beacon on: someone inside, to carry to a port',
  sos: 'a distress call: a ship gone dark, its cargo drifting',
  relic: 'a signal set by hand: a derelict at rest (charon.js: its name, its beacon)',
};

/** The points of interest in a scene: [{ id, kind, name, body (its world's id), off (km, from its world), p (world km) }], and a relic's (kind 'relic': no world). */
export function poisIn(scene, seed) {
  const worlds = scene.bodies.filter((b) => (b.kind === 'planet' || b.kind === 'moon') && !(b.b && (b.b.minor || b.b.noPorts))); // (not a small body: Sol's moonlets, asteroids, comets; nor a frontier world set by hand, so the signals stay where they were)
  if (!worlds.length) return [];
  const h0 = strHash(`${seed}:${scene.sys.id}:poi`), n = 2 + Math.floor(hash(h0, 1) * 3), out = [];
  for (let k = 0; k < n; k++) {
    const h = h0 + k * 7919;
    let r = hash(h, 2), kind = KINDS[0][0];
    for (const [nm, w] of KINDS) { if (r < w) { kind = nm; break; } r -= w; }
    const b = worlds[Math.floor(hash(h, 3) * worlds.length)];
    // off its world: a satellite close in, the rest farther out, any way round
    const dist = b.R * (kind === 'satellite' ? 1.6 + hash(h, 4) * 1.4 : 3 + hash(h, 4) * 4);
    const az = hash(h, 5) * Math.PI * 2, el = (hash(h, 6) - 0.5) * 1.2, off = [Math.cos(el) * Math.cos(az) * dist, Math.cos(el) * Math.sin(az) * dist, Math.sin(el) * dist];
    const tag = `${ADJ[Math.floor(hash(h, 7) * ADJ.length)]} ${NOUN[Math.floor(hash(h, 8) * NOUN.length)]}`;
    const name = kind === 'satellite' ? `Satellite ${b.name} ${'ABCDEFGH'[k % 8]}` : kind === 'debris' ? `Debris field near ${b.name}` : kind === 'pod' ? 'Escape pod beacon' : `Distress call: the ${tag}`;
    out.push({ id: `poi:${k}`, kind, name, tag, body: b.id, off, p: v3.add(b.c, off), seed: h });
  }
  return out.concat(relicPois(scene)); // (and Sol's DSCF Charon: a fixed place, no world)
}

/** What's to scoop at one (when you first come near): [{ name, value, kind ('cargo' | 'material'), off (km, from the point) }]. */
export function poiLoot(poi) {
  const h = poi.seed, j = (i, s = 0.08) => [(hash(h, 40 + i) - 0.5) * s, (hash(h, 50 + i) - 0.5) * s, (hash(h, 60 + i) - 0.5) * s];
  if (poi.kind === 'pod') return [{ name: 'Occupied escape pod', value: 1800, kind: 'cargo', off: j(0, 0.02) }];
  if (poi.kind === 'debris') return Array.from({ length: 3 + Math.floor(hash(h, 9) * 3) }, (_, i) => ({ name: ['Salvaged alloys', 'Military grade alloys', 'Reactor parts', 'Hull scrap', 'Drive coils'][Math.floor(hash(h, 70 + i) * 5)], value: 200 + Math.round(hash(h, 80 + i) * 10) * 40, kind: 'material', off: j(i, 0.5) }));
  if (poi.kind === 'sos') return Array.from({ length: 2 + Math.floor(hash(h, 9) * 2) }, (_, i) => ({ name: ['Medical supplies', 'Personal effects', 'Survival rations', 'Data cores'][Math.floor(hash(h, 70 + i) * 4)], value: 250 + Math.round(hash(h, 80 + i) * 8) * 50, kind: 'cargo', off: j(i, 0.15) }));
  return [];
}

let satCache = null;
/** A survey satellite (m): a foil-wrapped body, two solar wings, a dish and a mast. */
export function satelliteMesh() {
  if (satCache) return satCache;
  const out = [], box = (x0, x1, y0, y1, z0, z1, c) => {
    const C = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    const F = [[[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]]];
    for (const pts of F) { const mid = pts.reduce((s, p) => v3.add(s, v3.mul(p, 0.25)), [0, 0, 0]); out.push({ pts, n: v3.norm(v3.sub(mid, C)), c, kind: 'ext' }); }
  };
  box(-1.5, 1.5, -1.5, 1.5, -2, 2, [196, 160, 70]); // (its body, in gold foil)
  for (const s of [-1, 1]) { box(-0.15, 0.15, s * 1.5, s * 2.4, -0.15, 0.15, [120, 120, 126]); box(-1.4, 1.4, s * 2.4, s * 12, -0.05, 0.05, [52, 70, 140]); }
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, b = ((k + 1) / 8) * Math.PI * 2; out.push({ pts: [[0, 0, 2.6], [Math.cos(a) * 1.8, Math.sin(a) * 1.8, 3.4], [Math.cos(b) * 1.8, Math.sin(b) * 1.8, 3.4]], n: null, c: [220, 220, 214], kind: 'ext' }); }
  out.push({ pts: [[0, -0.05, -2], [0, 0.05, -2], [0, 0.05, -6], [0, -0.05, -6]], n: null, c: [150, 150, 156], kind: 'ext' });
  out.push({ pts: [[-0.3, 0, -6.2], [0, -0.3, -6], [0.3, 0, -6.2], [0, 0.3, -6]], n: null, c: [255, 70, 50], kind: 'lamp', tag: 'beacon' });
  return (satCache = out);
}
