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
// A folder that also has cockpit.json and pilot-m.json / pilot-f.json (assetType "cockpit" and "pilot": the hover racer's cockpit and its seated
// pilots, each in three levels: <name>.json, <name>-lod1.json, <name>-lod2.json; assets/models/COCKPIT_HANDOVER.md) gets those packed too, as
// src/vehicles/data/<id>-cockpit.js and <id>-pilot-m.js, <id>-pilot-f.js (importCockpit, importPilot below).
//
// A folder whose geometry.json says assetType "track" is a tube track (track.json, geometry.json, materials.json, textures/): it is checked and
// packed by tools/track-import.mjs as src/tracks/data/<id>.js instead (assets/models/README.md, "Tracks"; the README, "Importing a track").
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { importTrack } from './track-import.mjs';
import { decodePng } from './png.mjs';
import { pack } from '../src/walk/raster.js';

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


// ───────── the cockpit and the pilots (COCKPIT_HANDOVER.md) ─────────
/** The most groups of moving parts a mesh may keep apart on the card (gpu-models.js GROUPS: the test checks they are the same number). */
export const MOVING_LIMIT = 24;
const POSE_NAMES = ['center', 'steer_l', 'steer_r', 'pedal_l', 'pedal_r', 'boost', 'look_l', 'look_r', 'look_up', 'look_down'];
/** The inputs a cockpit control may follow (what src/vehicles/cockpit.js reads off a racer). */
const MOVE_INPUTS = ['steer', 'throttle', 'boost_ready', 'skids_down', 'brake', 'drift'];

/**
 * One level of a cockpit or a pilot, packed as the vehicle's levels are (corners welded to one list of integers, each face a material number and corner indices,
 * grouped by part) with the faces' texture coordinates (uv: { face index: [[u, v]...] } a part, only where a face has them) and a pilot part's bone.
 */
export function packLevel(geo, matNames, label, kind) {
  if (geo.assetType !== kind) throw new Error(`${label}: assetType is ${JSON.stringify(geo.assetType)}, not "${kind}"`);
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
    if (kind === 'pilot' && !part.bone) throw new Error(`${label}: part ${part.name} has no bone`);
    const faces = [], ids = [], uv = {};
    part.faces.forEach((id, k) => {
      const r = byId.get(id);
      if (!r) throw new Error(`${label}: part ${part.name} names a face ${id} that is not there`);
      if (used.has(id)) throw new Error(`${label}: face ${id} is in two parts`);
      used.add(id);
      const m = matNames.indexOf(r.material);
      if (m < 0) throw new Error(`${label}: face ${id} has material ${r.material}, not in the materials file`);
      if (r.vertices.length < 3) throw new Error(`${label}: face ${id} has fewer than 3 corners`);
      faces.push([m, ...r.vertices.map(corner)]);
      ids.push(id);
      if (r.uv) {
        if (r.uv.length !== r.vertices.length || r.uv.some((t) => t.length !== 2 || t.some((c) => !Number.isFinite(c)))) throw new Error(`${label}: face ${id}: uv is not one [u, v] a corner`);
        uv[k] = r.uv.map((t) => t.map((c) => +c.toFixed(4)));
      }
    });
    const plain = ids.every((id, k) => id === `${part.name}_${k}`);
    parts.push({ name: part.name, ...(part.bone ? { bone: part.bone } : {}), faces, ...(plain ? {} : { ids }), ...(Object.keys(uv).length ? { uv } : {}) });
  }
  if (used.size !== geo.exterior.length) throw new Error(`${label}: ${geo.exterior.length - used.size} faces are in no part`);
  return { lod: geo.lod ?? 0, scale: SCALE, vertices, parts };
}

/** materials.json read as the vehicle's, and its textures (the 64 x 64 PNGs of the boards) as texels: { materials, matNames, textures: { file: { w, h, data } } }. */
function readMaterials(mj, dir, label, files) {
  const matNames = Object.keys(mj.materials), materials = {}, textures = {};
  for (const [k, m] of Object.entries(mj.materials)) {
    if (!/^#[0-9a-fA-F]{6}$/.test(m.color || '')) throw new Error(`${label}: ${k}.color must be a color like "#aabbcc"`);
    materials[k] = { label: m.label, color: m.color, ...(m.emissive ? { emissive: true } : {}), ...(m.alpha != null ? { alpha: m.alpha } : {}) };
    if (m.texture != null) {
      if (typeof m.texture !== 'string' || /[\\/]/.test(m.texture) || !m.texture.endsWith('.png')) throw new Error(`${label}: ${k}.texture must be a PNG file name in textures/`);
      const file = path.join(dir, 'textures', m.texture);
      if (!fs.existsSync(file)) throw new Error(`${label}: textures/${m.texture} is not there`);
      const buf = fs.readFileSync(file), png = decodePng(buf);
      if (png.w > 64 || png.h > 64) throw new Error(`${label}: textures/${m.texture} is ${png.w}x${png.h}, over 64x64`);
      const data = [];
      for (let i = 0; i < png.w * png.h; i++) data.push(pack([png.data[i * 4], png.data[i * 4 + 1], png.data[i * 4 + 2]], png.data[i * 4 + 3]) >>> 0);
      textures[m.texture] = { w: png.w, h: png.h, data, wrap: true };
      materials[k].texture = m.texture;
      files.push([`textures/${m.texture}`, buf]);
    }
  }
  return { materials, matNames, textures };
}
const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const vec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

/** The module's text for a folder's cockpit (cockpit.json, cockpit-lod1.json, cockpit-lod2.json, cockpit-materials.json, textures/). */
export function importCockpit(id, dir = path.join(root, 'assets', 'models', id)) {
  const names = ['cockpit.json', 'cockpit-lod1.json', 'cockpit-lod2.json', 'cockpit-materials.json'], files = [];
  const text = Object.fromEntries(names.map((f) => [f, fs.readFileSync(path.join(dir, f))]));
  for (const f of names) files.push([f, text[f]]);
  const read = (f) => JSON.parse(text[f].toString('utf8'));
  const levels = [read('cockpit.json'), read('cockpit-lod1.json'), read('cockpit-lod2.json')], { materials, matNames, textures } = readMaterials(read('cockpit-materials.json'), dir, `${id}/cockpit-materials.json`, files);
  const g0 = levels[0], lab = (k) => `${id}/${names[k]}`;
  if (g0.id !== id) throw new Error(`${id}: cockpit.json says it is for ${g0.id}`);
  levels.forEach((g, k) => { if (g.lod !== k) throw new Error(`${lab(k)}: lod is ${g.lod}, not ${k}`); });
  for (const k of [1, 2]) for (const f of ['markers', 'replaces', 'screens']) if (!same(levels[k][f], g0[f])) throw new Error(`${lab(k)}: has other ${f} than cockpit.json`);
  if (!same(levels[1].moves, g0.moves)) throw new Error(`${lab(1)}: has other moves than cockpit.json`);
  if (!same(levels[1].hideWhenSeated, g0.hideWhenSeated)) throw new Error(`${lab(1)}: has other hideWhenSeated than cockpit.json`);
  for (const k of ['eye', 'seat']) if (!vec3(g0.markers && g0.markers[k])) throw new Error(`${id}: markers.${k} is missing`);
  if (!Array.isArray(g0.replaces) || !g0.replaces.length) throw new Error(`${id}: replaces is empty`);
  const partSets = levels.map((g) => new Set(g.parts.map((p) => p.name)));
  const screens = Object.keys(g0.screens || {});
  if (screens.length !== 4) throw new Error(`${id}: expected four screens, got ${screens.length}`);
  for (const sname of screens) {
    if (!matNames.includes(sname)) throw new Error(`${id}: screen ${sname} has no material`);
    levels.forEach((g, k) => { const f = g.exterior.filter((r) => r.material === sname); if (f.length !== 1 || !f[0].uv || f[0].vertices.length !== 4) throw new Error(`${lab(k)}: screen ${sname} must be one quad with uv`); });
  }
  const moves = g0.moves.map((mv) => {
    for (const n of mv.parts) { if (!partSets[0].has(n)) throw new Error(`${id}: move ${mv.name} turns a part ${n} that is not there`); if (!partSets[1].has(n)) throw new Error(`${id}: move ${mv.name} turns a part ${n} that the light model does not have`); }
    if (!MOVE_INPUTS.includes(mv.input)) throw new Error(`${id}: move ${mv.name} follows an input ${mv.input} that the game does not know (${MOVE_INPUTS.join(', ')})`);
    if (!vec3(mv.point) || !vec3(mv.axis)) throw new Error(`${id}: move ${mv.name} needs a point and an axis of three numbers`);
    if (!(mv.max > mv.min)) throw new Error(`${id}: move ${mv.name} has no range`);
    const keys = Object.entries(mv.angle).map(([x, d]) => [+x, d]).sort((a, b) => a[0] - b[0]);
    if (keys.length < 2 || keys.some((q) => !q.every(Number.isFinite))) throw new Error(`${id}: move ${mv.name}'s angle needs at least two input: degrees keys`);
    return { name: mv.name, parts: mv.parts, point: mv.point, axis: mv.axis, min: mv.min, max: mv.max, rest: mv.rest, input: mv.input, angle: keys };
  });
  for (const n of [...g0.hideWhenSeated, ...g0.replaces.filter(() => false)]) if (!partSets[0].has(n)) throw new Error(`${id}: hideWhenSeated names a part ${n} that is not there`);
  const model = {
    id, name: g0.name, craft: id, units: g0.units, axes: g0.axes, bounds: g0.bounds, markers: g0.markers, replaces: g0.replaces, hideWhenSeated: g0.hideWhenSeated,
    screens: g0.screens, moves, labels: 'labels', materials, matNames, textures,
    lods: levels.map((g, k) => packLevel(g, matNames, lab(k), 'cockpit')),
    source: Object.fromEntries(files.map(([f, b]) => [f, sha1(b)])),
  };
  const src = [
    `// The ${g0.name}, as the Blender export assets/models/${id}/cockpit*.json has it: three levels (full, light, seen from outside), its eye and seat markers, its four screens, its seven`,
    `// controls (the turns they make for each input), its pixel boards as texels. Generated by tools/model-import.mjs: change the export and run that again, not this.`,
    `// Unpacked into polygon records by src/vehicles/cockpit.js. Pure data.`,
    `export const COCKPIT = ${JSON.stringify(model)};`,
    '',
  ].join('\n');
  return { src, model, levels };
}

/** Which bones turn in some pose (a bone with a pose of its own, or under one that has): the list (parents first) of bones whose parts move. */
export function movingBones(bones, poses) {
  const posed = new Set();
  for (const p of Object.values(poses)) for (const b of Object.keys(p)) posed.add(b);
  const by = new Map(bones.map((b) => [b.name, b]));
  return bones.filter((b) => { for (let q = b; q; q = q.parent ? by.get(q.parent) : null) if (posed.has(q.name)) return true; return false; }).map((b) => b.name);
}

/** The module's text for one pilot of a folder (pilot-m.json, pilot-m-lod1.json, pilot-m-lod2.json, pilot-materials.json). */
export function importPilot(id, who, dir = path.join(root, 'assets', 'models', id)) {
  const names = [`${who}.json`, `${who}-lod1.json`, `${who}-lod2.json`, 'pilot-materials.json'], files = [];
  const text = Object.fromEntries(names.map((f) => [f, fs.readFileSync(path.join(dir, f))]));
  for (const f of names) files.push([f, text[f]]);
  const read = (f) => JSON.parse(text[f].toString('utf8'));
  const levels = names.slice(0, 3).map(read), { materials, matNames } = readMaterials(read('pilot-materials.json'), dir, `${id}/pilot-materials.json`, files), g0 = levels[0], lab = (k) => `${id}/${names[k]}`;
  if (g0.id !== who) throw new Error(`${id}/${names[0]}: the pilot says it is ${g0.id}`);
  if (g0.craft !== id) throw new Error(`${lab(0)}: the pilot is for ${g0.craft}, not ${id}`);
  levels.forEach((g, k) => { if (g.lod !== k) throw new Error(`${lab(k)}: lod is ${g.lod}, not ${k}`); });
  for (const k of [1, 2]) for (const f of ['bones', 'poses', 'hideInCockpitView']) if (!same(levels[k][f], g0[f])) throw new Error(`${lab(k)}: has other ${f} than ${names[0]}`);
  const bones = g0.bones, seen = new Set();
  for (const b of bones) {
    if (!b.name || !vec3(b.head)) throw new Error(`${lab(0)}: a bone needs a name and a head of three numbers`);
    if (b.parent != null && !seen.has(b.parent)) throw new Error(`${lab(0)}: bone ${b.name}'s parent ${b.parent} is not listed before it`);
    if (seen.has(b.name)) throw new Error(`${lab(0)}: bone ${b.name} twice`);
    seen.add(b.name);
  }
  for (const [pn, pose] of Object.entries(g0.poses)) {
    if (!POSE_NAMES.includes(pn)) throw new Error(`${lab(0)}: a pose ${pn} that the game does not know (${POSE_NAMES.join(', ')})`);
    for (const [bn, t] of Object.entries(pose)) { if (!seen.has(bn)) throw new Error(`${lab(0)}: pose ${pn} turns a bone ${bn} that is not there`); if (!vec3(t.axis) || !Number.isFinite(t.deg)) throw new Error(`${lab(0)}: pose ${pn}, bone ${bn}: an axis and degrees`); }
  }
  for (const n of POSE_NAMES) if (!(n in g0.poses)) throw new Error(`${lab(0)}: pose ${n} is missing`);
  for (const n of g0.hideInCockpitView) if (!seen.has(n)) throw new Error(`${lab(0)}: hideInCockpitView names a bone ${n} that is not there`);
  levels.forEach((g, k) => { for (const p of g.parts) if (!seen.has(p.bone)) throw new Error(`${lab(k)}: part ${p.name} is on a bone ${p.bone} that is not there`); });
  const moving = movingBones(bones, g0.poses);
  if (moving.length > MOVING_LIMIT) throw new Error(`${id}/${who}: ${moving.length} bones move, over the ${MOVING_LIMIT} groups a mesh may keep apart on the card`);
  const model = {
    id: who, name: g0.name, craft: id, units: g0.units, axes: g0.axes, bounds: g0.bounds, hideInCockpitView: g0.hideInCockpitView, bones, poses: g0.poses, moving,
    materials, matNames, lods: levels.map((g, k) => packLevel(g, matNames, lab(k), 'pilot')),
    source: Object.fromEntries(files.map(([f, b]) => [f, sha1(b)])),
  };
  const src = [
    `// The ${g0.name}, seated in the ${id}, as the Blender export assets/models/${id}/${who}*.json has it: three levels (full, light, seen from outside), its bones, and the poses`,
    `// (steering, the pedals, the thumb, the look) the game blends by the racer's inputs. Generated by tools/model-import.mjs: change the export and run that again, not this.`,
    `// Unpacked into polygon records by src/vehicles/cockpit.js. Pure data.`,
    `export const PILOT = ${JSON.stringify(model)};`,
    '',
  ].join('\n');
  return { src, model, levels };
}

/** The cockpit and pilot files a folder has: { cockpit: bool, pilots: ['pilot-m', ...] }. */
export function occupantsOf(dir) {
  return { cockpit: fs.existsSync(path.join(dir, 'cockpit.json')), pilots: fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^pilot-[a-z0-9]+\.json$/.test(f) && f !== 'pilot-materials.json').map((f) => f.replace(/\.json$/, '')).sort() : [] };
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
    // (its cockpit and its pilots, where the folder has them)
    const occ = occupantsOf(dir), tri = (g) => g.exterior.reduce((n, r) => n + r.vertices.length - 2, 0);
    if (occ.cockpit) {
      const c = importCockpit(id, dir), o2 = path.join(root, 'src', 'vehicles', 'data', `${id}-cockpit.js`);
      fs.writeFileSync(o2, c.src);
      console.log(path.relative(root, o2), `${(fs.statSync(o2).size / 1024).toFixed(0)} KB:`, c.levels.map((g) => `${tri(g)}`).join(' / '), `triangles (full / light / outside), ${c.model.moves.length} controls, ${Object.keys(c.model.screens).length} screens`);
    }
    for (const who of occ.pilots) {
      const q = importPilot(id, who, dir), o3 = path.join(root, 'src', 'vehicles', 'data', `${id}-${who}.js`);
      fs.writeFileSync(o3, q.src);
      console.log(path.relative(root, o3), `${(fs.statSync(o3).size / 1024).toFixed(0)} KB:`, q.levels.map((g) => `${tri(g)}`).join(' / '), `triangles, ${q.model.bones.length} bones, ${q.model.moving.length} that move`);
    }
  }
}
