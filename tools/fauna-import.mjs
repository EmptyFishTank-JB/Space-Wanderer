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
import { decodePng } from './png.mjs';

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


// ───────── a herd animal: rigid parts, textured (assetType "fauna", fauna.rig "parts": tools/blender/frosthorn.py) ─────────
const RIGID_FILES = ['geometry.json', 'geometry-lod1.json', 'geometry-lod2.json', 'materials.json'];
/** The positions' units a meter (int16: ±8 m). */
export const RIGID_SCALE = 4000;

/** An RGB picture to at most `n` colors by median cut (on a 5-bit-a-channel histogram, so it is fast and deterministic): { palette (n x 3 bytes), index (a byte a pixel) }. */
export function quantize(rgb, n = 256) {
  const N = rgb.length / 4, hist = new Map();
  for (let i = 0; i < N; i++) {
    const k = ((rgb[i * 4] >> 3) << 10) | ((rgb[i * 4 + 1] >> 3) << 5) | (rgb[i * 4 + 2] >> 3);
    let e = hist.get(k);
    if (!e) hist.set(k, (e = [0, 0, 0, 0, k]));
    e[0] += rgb[i * 4]; e[1] += rgb[i * 4 + 1]; e[2] += rgb[i * 4 + 2]; e[3]++;
  }
  const colors = [...hist.values()].sort((a, b) => a[4] - b[4]).map((e) => ({ c: [e[0] / e[3], e[1] / e[3], e[2] / e[3]], w: e[3], k: e[4] }));
  const boxes = [colors];
  const spread = (box) => {
    let best = 0, axis = 0;
    for (let a = 0; a < 3; a++) { let lo = 255, hi = 0; for (const q of box) { lo = Math.min(lo, q.c[a]); hi = Math.max(hi, q.c[a]); } if (hi - lo > best) { best = hi - lo; axis = a; } }
    return [best, axis];
  };
  const info = [spread(colors)];
  while (boxes.length < n) {
    let at = -1, score = 0;
    boxes.forEach((b, i) => { if (b.length > 1) { const s = info[i][0] * Math.sqrt(b.reduce((t, q) => t + q.w, 0)); if (s > score) { score = s; at = i; } } });
    if (at < 0) break;
    const box = boxes[at], axis = info[at][1];
    box.sort((a, b) => a.c[axis] - b.c[axis] || a.k - b.k);
    const half = box.reduce((t, q) => t + q.w, 0) / 2;
    let cut = 1, sum = box[0].w;
    while (cut < box.length - 1 && sum < half) sum += box[cut++].w;
    boxes[at] = box.slice(0, cut); boxes.push(box.slice(cut));
    info[at] = spread(boxes[at]); info.push(spread(boxes[boxes.length - 1]));
  }
  const palette = new Uint8Array(boxes.length * 3), of = new Map();
  boxes.forEach((b, i) => {
    const w = b.reduce((t, q) => t + q.w, 0);
    for (let a = 0; a < 3; a++) palette[i * 3 + a] = Math.round(b.reduce((t, q) => t + q.c[a] * q.w, 0) / w);
    for (const q of b) of.set(q.k, i);
  });
  const index = new Uint8Array(N);
  for (let i = 0; i < N; i++) index[i] = of.get(((rgb[i * 4] >> 3) << 10) | ((rgb[i * 4 + 1] >> 3) << 5) | (rgb[i * 4 + 2] >> 3));
  return { palette, index };
}

/**
 * A masks picture (RGBA: the wild families' shade, stripes, spots and region, tools/blender/faunalib.py) to at most `n` entries by median cut over all four
 * channels (on a 5-bit-a-channel histogram, deterministic): { palette (n x 4 bytes), index (a byte a pixel) }. Recolored per species at load, entry by entry.
 */
export function quantize4(rgba, n = 256) {
  const N = rgba.length / 4, hist = new Map(), key = (i) => ((rgba[i] >> 3) << 15) | ((rgba[i + 1] >> 3) << 10) | ((rgba[i + 2] >> 3) << 5) | (rgba[i + 3] >> 3);
  for (let i = 0; i < N; i++) {
    const k = key(i * 4);
    let e = hist.get(k);
    if (!e) hist.set(k, (e = [0, 0, 0, 0, 0, k]));
    for (let a = 0; a < 4; a++) e[a] += rgba[i * 4 + a];
    e[4]++;
  }
  const colors = [...hist.values()].sort((a, b) => a[5] - b[5]).map((e) => ({ c: [e[0] / e[4], e[1] / e[4], e[2] / e[4], e[3] / e[4]], w: e[4], k: e[5] }));
  const spread = (box) => {
    let best = 0, axis = 0;
    for (let a = 0; a < 4; a++) { let lo = 255, hi = 0; for (const q of box) { lo = Math.min(lo, q.c[a]); hi = Math.max(hi, q.c[a]); } if (hi - lo > best) { best = hi - lo; axis = a; } }
    return [best, axis];
  };
  const boxes = [colors], info = [spread(colors)];
  while (boxes.length < n) {
    let at = -1, score = 0;
    boxes.forEach((b, i) => { if (b.length > 1) { const s = info[i][0] * Math.sqrt(b.reduce((t, q) => t + q.w, 0)); if (s > score) { score = s; at = i; } } });
    if (at < 0) break;
    const box = boxes[at], axis = info[at][1];
    box.sort((a, b) => a.c[axis] - b.c[axis] || a.k - b.k);
    const half = box.reduce((t, q) => t + q.w, 0) / 2;
    let cut = 1, sum = box[0].w;
    while (cut < box.length - 1 && sum < half) sum += box[cut++].w;
    boxes[at] = box.slice(0, cut); boxes.push(box.slice(cut));
    info[at] = spread(boxes[at]); info.push(spread(boxes[boxes.length - 1]));
  }
  const palette = new Uint8Array(boxes.length * 4), of = new Map();
  boxes.forEach((b, i) => {
    const w = b.reduce((t, q) => t + q.w, 0);
    for (let a = 0; a < 4; a++) palette[i * 4 + a] = Math.round(b.reduce((t, q) => t + q.c[a] * q.w, 0) / w);
    for (const q of b) of.set(q.k, i);
  });
  const index = new Uint8Array(N);
  for (let i = 0; i < N; i++) index[i] = of.get(key(i * 4));
  return { palette, index };
}

const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');

/** One level of a herd animal, triangles unwelded: pos int16 (1/RIGID_SCALE m), uv uint16 (of 65535), nrm int8, mat and part and flags (1: two-sided) a byte a triangle. */
export function packRigid(geo, matNames, partNames, label) {
  const byId = new Map(geo.exterior.map((r) => [r.id, r]));
  if (byId.size !== geo.exterior.length) throw new Error(`${label}: duplicate face ids`);
  const list = [], used = new Set();
  for (const part of geo.parts) {
    const p = partNames.indexOf(part.name);
    if (p < 0) throw new Error(`${label}: part ${part.name} is not a bone`);
    for (const id of part.faces) {
      const r = byId.get(id);
      if (!r) throw new Error(`${label}: part ${part.name} names a face ${id} that is not there`);
      if (used.has(id)) throw new Error(`${label}: face ${id} is in two parts`);
      used.add(id);
      const m = matNames.indexOf(r.material);
      if (m < 0) throw new Error(`${label}: face ${id} has material ${r.material}, not in materials.json`);
      if (r.vertices.length !== 3 || r.uv.length !== 3 || r.normals.length !== 3) throw new Error(`${label}: face ${id} must be a triangle with a uv and a normal a corner`);
      list.push({ r, p, m });
    }
  }
  if (used.size !== geo.exterior.length) throw new Error(`${label}: ${geo.exterior.length - used.size} faces are in no part`);
  const n = list.length, pos = new Int16Array(n * 9), uv = new Uint16Array(n * 6), nrm = new Int8Array(n * 9), mat = new Uint8Array(n), part = new Uint8Array(n), flags = new Uint8Array(n);
  list.forEach(({ r, p, m }, i) => {
    r.vertices.forEach((v, k) => v.forEach((c, a) => {
      const q = Math.round(c * RIGID_SCALE);
      if (!(Math.abs(q) <= 32767)) throw new Error(`${label}: a coordinate (${c}) is out of range`);
      pos[i * 9 + k * 3 + a] = q;
    }));
    r.uv.forEach((t, k) => t.forEach((c, a) => { uv[i * 6 + k * 2 + a] = Math.round(Math.min(1, Math.max(0, c)) * 65535); }));
    r.normals.forEach((v, k) => v.forEach((c, a) => { nrm[i * 9 + k * 3 + a] = Math.round(c * 127); }));
    mat[i] = m; part[i] = p; flags[i] = r.twoSided ? 1 : 0;
  });
  return { lod: geo.fauna.lod, tris: n, pos: b64(pos), uv: b64(uv), nrm: b64(nrm), mat: b64(mat), part: b64(part), flags: b64(flags) };
}

/** The module's text for a herd animal's folder (assets/fauna/<id>/). */
export function importRigid(id, dir) {
  const bytes = Object.fromEntries(RIGID_FILES.map((f) => [f, fs.readFileSync(path.join(dir, f))]));
  const read = (f) => JSON.parse(bytes[f].toString('utf8'));
  const levels = RIGID_FILES.slice(0, 3).map(read), mats = read('materials.json'), F = levels[0].fauna;
  if (!F || F.id !== id || F.rig !== 'parts') throw new Error(`${id}: the fauna header says it is ${F && F.id} (${F && F.rig})`);
  levels.forEach((g, k) => {
    if (g.assetType !== 'fauna' || g.fauna.lod !== k) throw new Error(`${id}: ${RIGID_FILES[k]} must be fauna.lod ${k}`);
    if (!same(g.fauna.bones, F.bones)) throw new Error(`${id}: ${RIGID_FILES[k]} has other bones than geometry.json`);
  });
  const names = new Set();
  for (const b of F.bones) {
    if (b.parent != null && !names.has(b.parent)) throw new Error(`${id}: bone ${b.name}'s parent ${b.parent} is not listed before it`);
    names.add(b.name);
  }
  const matNames = Object.keys(mats.materials), materials = {}, texFiles = new Set();
  for (const [k, m] of Object.entries(mats.materials)) {
    if (!hexOk(m.color)) throw new Error(`${id}/materials.json: ${k}.color must be a color like "#aabbcc"`);
    materials[k] = { label: m.label, color: m.color, ...(m.emissive ? { emissive: true } : {}), ...(m.texture ? { texture: true } : {}) };
    if (m.texture) texFiles.add(m.texture);
  }
  if (texFiles.size !== 1) throw new Error(`${id}: one texture, not ${texFiles.size}`);
  const texFile = [...texFiles][0], texBytes = fs.readFileSync(path.join(dir, 'textures', texFile)), png = decodePng(texBytes), masks = !!mats.masks, q = masks ? quantize4(png.data) : quantize(png.data);
  const sha = (b) => crypto.createHash('sha1').update(b).digest('hex');
  const model = {
    id: F.id, name: F.name, kind: F.kind, rig: F.rig, axes: F.axes, units: F.units, bounds: F.bounds, dimensions: F.dimensions, bones: F.bones,
    ...(F.family ? { family: F.family, size: F.size, options: F.options, optionParts: F.optionParts } : {}), // (a wild family's: src/fauna/wild-model.js)
    ...(F.landmarks ? { landmarks: F.landmarks } : {}), // (the muzzle, for the grazing pose: src/fauna/wild-rig.js)
    materials, matNames, scale: RIGID_SCALE,
    texture: { w: png.w, h: png.h, ...(masks ? { masks: true } : {}), palette: b64(q.palette), index: b64(q.index) }, // (masks: four bytes a palette entry, recolored at load)
    lods: levels.map((g, k) => packRigid(g, matNames, F.bones.map((b) => b.name), `${id}/${RIGID_FILES[k]}`)),
    source: { ...Object.fromEntries(RIGID_FILES.map((f) => [f, sha(bytes[f])])), [`textures/${texFile}`]: sha(texBytes) },
  };
  const src = [
    `// The ${F.name}, as the Blender export ${path.relative(root, dir).split(path.sep).join('/')}/ has it (tools/blender/${id}.py): its three levels, its bones and its texture.`,
    `// Generated by tools/fauna-import.mjs (tools/model-import.mjs calls it for assetType "fauna"): change the script or the export and run that again, not this.`,
    `// Unpacked by src/fauna/herd-model.js. Pure data.`,
    `export const MODEL = ${JSON.stringify(model)};`,
    '',
  ].join('\n');
  return { src, model, geo: levels[0], levels };
}

export function importFaunaTo(id, dir) {
  if (JSON.parse(fs.readFileSync(path.join(dir, 'geometry.json'), 'utf8')).fauna?.rig === 'parts') {
    const { src, model, levels } = importRigid(id, dir);
    const out = path.join(root, 'src', 'fauna', 'data', `${id}.js`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, src);
    console.log(path.relative(root, out), `${(fs.statSync(out).size / 1024).toFixed(0)} KB:`, levels.map(trianglesOf).join(' / '), `triangles, ${model.bones.length} bones, ${model.texture.w}x${model.texture.h} texture`);
    return model;
  }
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
