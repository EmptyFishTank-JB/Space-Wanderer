#!/usr/bin/env node
// A vehicle model from Blender (assets/models/<id>/: geometry.json, geometry-lod1.json, materials.json, in the handover
// format described in assets/models/README.md) brought into the game as a module the game can import anywhere, in the
// browser or in node: src/vehicles/data/<id>.js. The exports are never touched; run this again when they change.
//
//     node tools/model-import.mjs hover-racer hover-saucer     (named ones)
//     node tools/model-import.mjs                              (every folder of assets/models/)
//
// The module is the same data, packed: each LOD's corners welded to one list of integers (meters x 10000, checked to lose
// nothing), each polygon a material number and the indices of its corners, grouped by part. src/vehicles/model.js unpacks
// it into the polygon records again (the same ids, the same vertices, the same winding). `source` holds the SHA-1 of each
// export it was made from, so the tests can tell when the exports have moved on and this has not been run.
//
// A folder whose geometry.json says assetType "track" is a tube track (track.json, geometry.json, materials.json, textures/): it is checked and
// packed by tools/track-import.mjs as src/tracks/data/<id>.js instead (assets/models/README.md, "Tracks"; the README, "Importing a track").
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { importTrack } from './track-import.mjs';

export { importTrack };

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCALE = 10000;
const FILES = ['geometry.json', 'geometry-lod1.json', 'materials.json'];

/** The packed form of one geometry file: { lod, scale, vertices (flat ints), parts: [{ name, faces: [[material, ...corners]] }] }. */
export function packGeometry(geo, matNames, label) {
  if (geo.assetType !== 'vehicle') throw new Error(`${label}: assetType is ${JSON.stringify(geo.assetType)}, not "vehicle"`);
  const byId = new Map(geo.exterior.map((r) => [r.id, r]));
  if (byId.size !== geo.exterior.length) throw new Error(`${label}: duplicate face ids`);
  const index = new Map(), vertices = [], used = new Set(), parts = [];
  const corner = (v) => {
    const q = v.map((c) => Math.round(c * SCALE));
    if (q.some((c, i) => Math.abs(c / SCALE - v[i]) > 1e-9)) throw new Error(`${label}: a coordinate (${v}) has more than 4 decimals`);
    const key = q.join(',');
    let i = index.get(key);
    if (i === undefined) { i = vertices.length / 3; index.set(key, i); vertices.push(...q); }
    return i;
  };
  for (const part of geo.parts) {
    if (part.list !== 'exterior') throw new Error(`${label}: part ${part.name} is in the ${part.list} list (only exterior is brought in)`);
    const faces = [], ids = [];
    part.faces.forEach((id, k) => {
      const r = byId.get(id);
      if (!r) throw new Error(`${label}: part ${part.name} names a face ${id} that is not there`);
      if (used.has(id)) throw new Error(`${label}: face ${id} is in two parts`);
      used.add(id);
      const m = matNames.indexOf(r.material);
      if (m < 0) throw new Error(`${label}: face ${id} has material ${r.material}, not in materials.json`);
      if (r.vertices.length < 3) throw new Error(`${label}: face ${id} has fewer than 3 corners`);
      faces.push([m, ...r.vertices.map(corner)]);
      ids.push(id);
    });
    const plain = ids.every((id, k) => id === `${part.name}_${k}`);
    parts.push(plain ? { name: part.name, faces } : { name: part.name, faces, ids });
  }
  if (used.size !== geo.exterior.length) throw new Error(`${label}: ${geo.exterior.length - used.size} faces are in no part`);
  return { lod: geo.ship.lod ?? 0, scale: SCALE, vertices, parts };
}

const pivotParts = (ship) => new Set(ship.pivots.flatMap((p) => p.parts));
/**
 * ship.gear checked and returned: { seconds, ease, parts: [{ parts, point, axis, keys }] }. Its parts must be in both models (the full
 * and the light), each only once and none of them a steering pivot's; its keys run t = 0 (down) to 1 (stowed), [t, dx, dy, dz, degrees].
 */
export function checkGear(id, gear, partNames, lightParts, lightGear, pivoted = new Set()) {
  if (JSON.stringify(lightGear) !== JSON.stringify(gear)) throw new Error(`${id}: geometry-lod1.json has another ship.gear than geometry.json`);
  if (!(gear.seconds > 0)) throw new Error(`${id}: gear.seconds is missing`);
  if (gear.ease !== 'smoothstep' && gear.ease !== 'linear') throw new Error(`${id}: gear.ease ${JSON.stringify(gear.ease)} is not "smoothstep" or "linear"`);
  if (!Array.isArray(gear.parts) || !gear.parts.length) throw new Error(`${id}: gear.parts is empty`);
  const seen = new Set();
  gear.parts.forEach((g, k) => {
    if (!Array.isArray(g.parts) || !g.parts.length) throw new Error(`${id}: gear part ${k} names no parts`);
    for (const n of g.parts) {
      if (!partNames.has(n)) throw new Error(`${id}: gear moves a part ${n} that is not there`);
      if (!lightParts.has(n)) throw new Error(`${id}: gear moves a part ${n} that the light model (geometry-lod1.json) does not have`);
      if (seen.has(n)) throw new Error(`${id}: gear moves ${n} twice`);
      if (pivoted.has(n)) throw new Error(`${id}: ${n} is a steering pivot's part and gear's too`);
      seen.add(n);
    }
    for (const v of [g.point, g.axis]) if (!Array.isArray(v) || v.length !== 3 || v.some((c) => !Number.isFinite(c))) throw new Error(`${id}: gear part ${k} needs a point and an axis of three numbers`);
    if (!Array.isArray(g.keys) || g.keys.length < 2) throw new Error(`${id}: gear part ${k} has fewer than two keys`);
    g.keys.forEach((key, i) => {
      if (key.length !== 5 || key.some((c) => !Number.isFinite(c))) throw new Error(`${id}: gear part ${k} key ${i} is not [t, dx, dy, dz, degrees]`);
      if (i && !(key[0] > g.keys[i - 1][0])) throw new Error(`${id}: gear part ${k}'s keys do not run forward in t`);
    });
    if (g.keys[0][0] !== 0 || g.keys[g.keys.length - 1][0] !== 1) throw new Error(`${id}: gear part ${k}'s keys must run from t = 0 to t = 1`);
  });
  return gear;
}

/** The module's text for a folder of assets/models. */
export function importModel(id, dir = path.join(root, 'assets', 'models', id)) {
  const text = Object.fromEntries(FILES.map((f) => [f, fs.readFileSync(path.join(dir, f))]));
  const read = (f) => JSON.parse(text[f].toString('utf8'));
  const geo = read('geometry.json'), lod1 = read('geometry-lod1.json'), mats = read('materials.json');
  const ship = geo.ship;
  if (ship.id !== id) throw new Error(`${id}: the ship says it is ${ship.id}`);
  for (const k of ['landmarks', 'nozzles', 'pivots', 'bounds', 'dimensions']) if (!ship[k]) throw new Error(`${id}: ship.${k} is missing`);
  const L = ship.landmarks;
  for (const k of ['seat', 'cog', 'chase']) if (!Array.isArray(L[k]) || L[k].length !== 3) throw new Error(`${id}: landmarks.${k} is missing`);
  if (!L.hover || !(L.hover.clearance > 0)) throw new Error(`${id}: landmarks.hover.clearance is missing`);
  if (!L.collision || !L.collision.boxes.length) throw new Error(`${id}: landmarks.collision.boxes is missing`);
  const matNames = Object.keys(mats.materials);
  const materials = {};
  for (const [k, m] of Object.entries(mats.materials)) materials[k] = { label: m.label, color: m.color, ...(m.emissive ? { emissive: true } : {}), ...(m.alpha != null ? { alpha: m.alpha } : {}) };
  const partNames = new Set(geo.parts.map((p) => p.name));
  const lightParts = new Set(lod1.parts.map((p) => p.name));
  for (const p of ship.pivots) {
    for (const n of p.parts) if (!partNames.has(n)) throw new Error(`${id}: pivot ${p.id} turns a part ${n} that is not there`);
    for (const n of p.parts) if (!lightParts.has(n)) throw new Error(`${id}: pivot ${p.id} turns a part ${n} that the light model (geometry-lod1.json) does not have`);
    for (const n of p.nozzles) if (!ship.nozzles.some((z) => z.id === n)) throw new Error(`${id}: pivot ${p.id} turns a nozzle ${n} that is not there`);
  }
  // the retracting skids (ship.gear): the same in the light model, every part in both, every key list well formed (t from 0 to 1, five numbers a key)
  const gear = ship.gear ? checkGear(id, ship.gear, partNames, lightParts, lod1.ship.gear, pivotParts(ship)) : null;
  const model = {
    id: ship.id, name: ship.name, role: ship.role, sizeClass: ship.sizeClass, axes: ship.axes, units: ship.units, bounds: ship.bounds, dimensions: ship.dimensions,
    landmarks: L, nozzles: ship.nozzles, pivots: ship.pivots, ...(gear ? { gear } : {}), materials, matNames,
    lods: [packGeometry(geo, matNames, `${id}/geometry.json`), packGeometry(lod1, matNames, `${id}/geometry-lod1.json`)],
    source: Object.fromEntries(FILES.map((f) => [f, crypto.createHash('sha1').update(text[f]).digest('hex')])),
  };
  // (the light one carries the same landmarks, nozzles and pivots: say so if it does not)
  const l1 = lod1.ship;
  for (const k of ['landmarks', 'nozzles', 'pivots']) if (JSON.stringify(l1[k]) !== JSON.stringify(ship[k])) throw new Error(`${id}: geometry-lod1.json has other ${k} than geometry.json`);
  const src = [
    `// The ${ship.name}, as the Blender export assets/models/${id}/ has it: its geometry (full and light), its materials, its nozzles,`,
    `// its swivelling pivots and its landmarks. Generated by tools/model-import.mjs: change the export and run that again, not this.`,
    `// Unpacked into polygon records by src/vehicles/model.js. Pure data.`,
    `export const MODEL = ${JSON.stringify(model)};`,
    '',
  ].join('\n');
  return { src, model, geo, lod1 };
}

/** What kind of asset a folder of assets/models holds: its geometry.json's assetType ('vehicle' when it says none). */
export function assetTypeOf(dir) {
  // (a folder with only a track.json, no geometry.json, is a track too: its ride line only)
  const f = fs.existsSync(path.join(dir, 'geometry.json')) ? 'geometry.json' : 'track.json';
  return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).assetType || 'vehicle';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dirs = path.join(root, 'assets', 'models');
  const ids = process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync(dirs).filter((d) => fs.existsSync(path.join(dirs, d, 'geometry.json')) || fs.existsSync(path.join(dirs, d, 'track.json')));
  for (const id of ids) {
    const dir = path.join(dirs, id), kind = assetTypeOf(dir);
    if (kind === 'track') {
      const { src, track, warnings } = importTrack(id, dir);
      const out = path.join(root, 'src', 'tracks', 'data', `${id}.js`);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, src);
      console.log(path.relative(root, out), `${(fs.statSync(out).size / 1024).toFixed(0)} KB:`, `${track.line.points.length} ride-line points (${track.line.length.toFixed(0)} m), ${track.markers.length} markers, ${track.chunks.length} chunks (${track.chunks.reduce((n, c) => n + c.tris, 0)} triangles), ${track.matNames.length} materials`);
      for (const w of warnings) console.log('  warning:', w);
      continue;
    }
    fs.mkdirSync(path.join(root, 'src', 'vehicles', 'data'), { recursive: true });
    const { src, geo, lod1 } = importModel(id, dir);
    const out = path.join(root, 'src', 'vehicles', 'data', `${id}.js`);
    fs.writeFileSync(out, src);
    const tris = (g) => g.exterior.reduce((n, r) => n + r.vertices.length - 2, 0);
    console.log(path.relative(root, out), `${(fs.statSync(out).size / 1024).toFixed(0)} KB:`, `${geo.exterior.length} polygons (${tris(geo)} triangles), light ${lod1.exterior.length} (${tris(lod1)}),`, `${geo.ship.nozzles.length} nozzles, ${geo.ship.pivots.length} pivots${geo.ship.gear ? `, ${geo.ship.gear.parts.length} skid groups` : ''}`);
  }
}
