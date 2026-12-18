#!/usr/bin/env node
// A creature from Blender (assets/fauna/<id>/ or assets/models/<id>/: geometry.json, geometry-lod1.json, materials.json, "assetType": "fauna",
// the handover in KNOCKBELL_HANDOVER.md) brought into the game as src/fauna/data/<id>.js. It is the vehicles' handover format
// (tools/model-import.mjs packGeometry: corners welded to integers of 1/10000 m, a polygon a material number and corner indices, grouped by
// part) with the handover's three additions: BONES (the chain, each part one bone's), MORPHS (per face, per corner: stored as the change from
// the rest corner, in the same integers) and MOTION (the numbers of the user's decisions, kept as they are). The exports are never touched;
// `node tools/model-import.mjs knockbell` (or this file directly) runs it again when they change, and tests/knockbell-model.test.mjs tells when
// the module is behind (`source` holds the SHA-1 of each export).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCALE = 10000;
const FILES = ['geometry.json', 'geometry-lod1.json', 'materials.json'];
const q4 = (c, label) => { const q = Math.round(c * SCALE); if (Math.abs(q / SCALE - c) > 1e-9) throw new Error(`${label}: a coordinate (${c}) has more than 4 decimals`); return q; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** One LOD packed: { lod, scale, vertices, parts: [{ name, faces: [[material, ...corners]] }], morphs: [{ name, faces: [face index], deltas: [3 ints a corner, in the face's corner order] }] }. */
export function packFauna(geo, matNames, label) {
  if (geo.assetType !== 'fauna') throw new Error(`${label}: assetType is ${JSON.stringify(geo.assetType)}, not "fauna"`);
  const byId = new Map(geo.exterior.map((r) => [r.id, r]));
  if (byId.size !== geo.exterior.length) throw new Error(`${label}: duplicate face ids`);
  const index = new Map(), vertices = [], used = new Set(), parts = [], order = new Map(); // (order: face id -> its number, parts in turn)
  const corner = (v) => {
    const q = v.map((c) => q4(c, label)), key = q.join(',');
    let i = index.get(key);
    if (i === undefined) { i = vertices.length / 3; index.set(key, i); vertices.push(...q); }
    return i;
  };
  for (const part of geo.parts) {
    if (part.list !== 'exterior') throw new Error(`${label}: part ${part.name} is in the ${part.list} list (only exterior is brought in)`);
    const faces = [];
    for (const id of part.faces) {
      const r = byId.get(id);
      if (!r) throw new Error(`${label}: part ${part.name} names a face ${id} that is not there`);
      if (used.has(id)) throw new Error(`${label}: face ${id} is in two parts`);
      used.add(id);
      const m = matNames.indexOf(r.material);
      if (m < 0) throw new Error(`${label}: face ${id} has material ${r.material}, not in materials.json`);
      if (r.vertices.length < 3) throw new Error(`${label}: face ${id} has fewer than 3 corners`);
      order.set(id, order.size);
      faces.push([m, ...r.vertices.map(corner)]);
    }
    parts.push({ name: part.name, faces });
  }
  if (used.size !== geo.exterior.length) throw new Error(`${label}: ${geo.exterior.length - used.size} faces are in no part`);
  const morphs = geo.morphs.map((mo) => {
    const ids = Object.keys(mo.faces).sort((a, b) => order.get(a) - order.get(b)), faces = [], deltas = [];
    for (const id of ids) {
      const r = byId.get(id), to = mo.faces[id];
      if (!r) throw new Error(`${label}: morph ${mo.name} moves a face ${id} that is not there`);
      if (to.length !== r.vertices.length) throw new Error(`${label}: morph ${mo.name}, face ${id}: ${to.length} corners, the face has ${r.vertices.length}`);
      faces.push(order.get(id));
      to.forEach((v, k) => v.forEach((c, i) => deltas.push(q4(c, label) - q4(r.vertices[k][i], label))));
    }
    return { name: mo.name, faces, deltas };
  });
  return { lod: geo.fauna.lod ?? 0, scale: SCALE, vertices, parts, morphs };
}

const hexOk = (s) => /^#[0-9a-fA-F]{6}$/.test(s || '');
/** The module's text for a folder (assets/fauna/<id>/ or assets/models/<id>/). */
export function importFauna(id, dir) {
  const text = Object.fromEntries(FILES.map((f) => [f, fs.readFileSync(path.join(dir, f))]));
  const read = (f) => JSON.parse(text[f].toString('utf8'));
  const geo = read('geometry.json'), lod1 = read('geometry-lod1.json'), mats = read('materials.json'), F = geo.fauna;
  if (!F || F.id !== id) throw new Error(`${id}: the fauna header says it is ${F && F.id}`);
  for (const k of ['landmarks', 'bones', 'motion', 'bounds', 'dimensions']) if (!F[k]) throw new Error(`${id}: fauna.${k} is missing`);
  for (const k of ['landmarks', 'bones', 'motion', 'morphs']) if (!same(lod1.fauna[k], F[k])) throw new Error(`${id}: geometry-lod1.json has other ${k} than geometry.json`);
  if (F.lod !== 0 || lod1.fauna.lod !== 1) throw new Error(`${id}: geometry.json must be fauna.lod 0 and geometry-lod1.json lod 1`);
  // the bones: a chain, each one's head at its parent's tail (the pose relies on it), listed parents first; each part one bone's, in both levels
  const names = new Set();
  for (const b of F.bones) {
    if (b.parent != null && !names.has(b.parent)) throw new Error(`${id}: bone ${b.name}'s parent ${b.parent} is not listed before it`);
    const P = F.bones.find((p) => p.name === b.parent);
    if (P && P.tail.some((c, i) => Math.abs(c - b.head[i]) > 1e-3)) throw new Error(`${id}: bone ${b.name}'s head is not at ${P.name}'s tail`);
    for (const v of [b.head, b.tail]) if (!Array.isArray(v) || v.length !== 3 || v.some((c) => !Number.isFinite(c))) throw new Error(`${id}: bone ${b.name} needs a head and a tail of three numbers`);
    names.add(b.name);
  }
  for (const g of [geo, lod1]) {
    const p = g.parts.map((x) => x.name);
    if (p.length !== names.size || p.some((n) => !names.has(n))) throw new Error(`${id}: the parts of lod ${g.fauna.lod} are not the bones (each part is one bone's, with its name)`);
  }
  const matNames = Object.keys(mats.materials), materials = {};
  for (const [k, m] of Object.entries(mats.materials)) {
    if (!hexOk(m.color)) throw new Error(`${id}/materials.json: ${k}.color must be a color like "#aabbcc"`);
    materials[k] = { label: m.label, color: m.color, ...(m.emissive ? { emissive: true } : {}), ...(m.tag ? { tag: m.tag } : {}) };
  }
  const model = {
    id: F.id, name: F.name, kind: F.kind, axes: F.axes, units: F.units, bounds: F.bounds, dimensions: F.dimensions, landmarks: F.landmarks,
    bones: F.bones, motion: F.motion, materials, matNames,
    lods: [packFauna(geo, matNames, `${id}/geometry.json`), packFauna(lod1, matNames, `${id}/geometry-lod1.json`)],
    source: Object.fromEntries(FILES.map((f) => [f, crypto.createHash('sha1').update(text[f]).digest('hex')])),
  };
  const src = [
    `// The ${F.name}, as the Blender export ${path.relative(root, dir).split(path.sep).join('/')}/ has it: its geometry (full and light), its bones, its morphs, its motion, its materials and landmarks.`,
    `// Generated by tools/fauna-import.mjs (tools/model-import.mjs calls it for assetType "fauna"): change the export and run that again, not this.`,
    `// Unpacked and posed by src/fauna/knockbell-pose.js. Pure data.`,
    `export const MODEL = ${JSON.stringify(model)};`,
    '',
  ].join('\n');
  return { src, model, geo, lod1 };
}

/** The triangles a level draws (corners - 2 a face). */
export const trianglesOf = (g) => g.exterior.reduce((n, r) => n + r.vertices.length - 2, 0);

export function importFaunaTo(id, dir) {
  const { src, model, geo, lod1 } = importFauna(id, dir);
  const out = path.join(root, 'src', 'fauna', 'data', `${id}.js`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, src);
  console.log(path.relative(root, out), `${(fs.statSync(out).size / 1024).toFixed(0)} KB:`, `${geo.exterior.length} polygons (${trianglesOf(geo)} triangles), light ${lod1.exterior.length} (${trianglesOf(lod1)}),`, `${model.bones.length} bones, ${model.lods[0].morphs.length} morphs`);
  return model;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ids = process.argv.slice(2);
  for (const id of ids.length ? ids : fs.existsSync(path.join(root, 'assets', 'fauna')) ? fs.readdirSync(path.join(root, 'assets', 'fauna')) : []) {
    const dir = [path.join(root, 'assets', 'fauna', id), path.join(root, 'assets', 'models', id)].find((d) => fs.existsSync(path.join(d, 'geometry.json')));
    if (dir) importFaunaTo(id, dir);
  }
}
