// Pack a Blender .glb export for the game (docs/engine/glb-loader.md): its positions quantized (KHR_mesh_quantization: 16 bits over each mesh's box,
// where a mesh is used by one node with no children or instances) and every buffer meshopt-compressed (EXT_meshopt_compression, the vendored
// encoder), the nodes, their names, transforms and custom properties, the materials, the lights, the instancing and the scene's own properties
// (its `up`) kept. A moving part's mesh is not quantized: its node's origin must stay on its hinge. Blender's exporter offers Draco, not meshopt; the game reads no Draco (why: the doc), so export with compression off and pack here.
// A file is read as the game reads it (src/models/glb/gltf.js), so what this refuses the game would too.
//
//   node tools/glb-pack.mjs <in.glb> [out.glb] [--no-quantize] [--no-meshopt]       (out defaults to in, rewritten)
//   node tools/glb-pack.mjs <folder>                                                 (every .glb in it, in place)
import fs from 'node:fs';
import path from 'node:path';
import { readGlb, parseGltf, M4 } from '../src/models/glb/gltf.js';
import { meshoptDecoder, usesMeshopt } from '../src/models/glb/asset.js';
import { BAKE } from '../src/models/glb/bake.js';
import { GlbWriter, meshoptEncoder } from './glb-write.mjs';


function inv4(m) {
  const a = Array.from(m), inv = new Array(16);
  inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
  inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
  inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
  inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
  inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
  inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
  inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
  inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
  inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
  inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
  inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
  inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
  inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
  inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
  inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
  inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];
  const det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
  return inv.map((v) => v / (det || 1));
}

/** One file packed: { inBytes, outBytes, tris }. */
export async function packGlb(bytes, { quantize = true, meshopt = true } = {}) {
  const { json, bin } = readGlb(bytes);
  const doc = parseGltf(json, bin, { meshopt: usesMeshopt(json) ? await meshoptDecoder() : null });
  const w = new GlbWriter({ meshopt: meshopt ? await meshoptEncoder() : null });
  const mats = doc.materials.map((m) => w.material({ name: m.name, base: m.base, emissive: m.emissive.some((v) => v > 0) ? m.emissive.map((v) => Math.min(1, v)) : undefined, strength: Math.max(1, ...m.emissive), metallic: m.metallic, roughness: m.roughness, doubleSided: m.doubleSided, alpha: m.alphaMode !== 'OPAQUE' ? m.alphaMode : undefined, extras: m.extras || undefined }));
  const N = json.nodes || [], users = new Map();
  // (a mesh is quantized only where its one node can carry the scale back: no children, no instances, and not a moving part, whose node's origin is its hinge)
  for (const n of doc.nodes) if (n.mesh >= 0) users.set(n.mesh, (users.get(n.mesh) || 0) + (n.inst ? 2 : 1) + ((N[n.index].children || []).length ? 2 : 0) + (BAKE.moving.test(n.name.replace(/\.\d{3,}$/, '')) || (n.extras && n.extras.moving) ? 2 : 0));
  const meshIdx = doc.meshes.map((m, i) => w.mesh(m.name, m.prims.map((p) => ({ pos: p.pos, idx: p.idx, mat: p.mat >= 0 ? mats[p.mat] : -1, col: p.col || undefined })), quantize && users.get(i) === 1));
  const out = new Map(), byIndex = new Map(doc.nodes.map((n) => [n.index, n]));
  const lightOf = (n) => { const L = doc.lights[n.light]; return L ? { type: L.type, color: L.color, intensity: L.intensity, ...(L.range ? { range: L.range } : {}), ...(L.spot ? { spot: L.spot } : {}) } : undefined; };
  // children first (the writer wants their indices), each node's local transform as its parent's inverse times its world
  const emit = (n) => {
    if (out.has(n.index)) return out.get(n.index);
    const kids = (N[n.index].children || []).map((c) => byIndex.get(c)).filter(Boolean).map(emit);
    const parent = n.parent >= 0 ? byIndex.get(n.parent) : null, L = parent ? M4.mul(Float64Array.from(inv4(parent.world)), n.world) : n.world;
    const src = N[n.index], quant = quantize && n.mesh >= 0 && users.get(n.mesh) === 1;
    const tr = quant && !src.matrix ? { translation: src.translation, rotation: src.rotation, scale: src.scale } : { matrix: Array.from(L) };
    let inst;
    if (n.inst) {
      // the copies as instance transforms in the node's own space: the node's world inverse times each copy's world, decomposed
      const Wi = Float64Array.from(inv4(n.world)), t = [], r = [], s = [];
      for (const W of n.inst) {
        const l = M4.mul(Wi, W), sx = Math.hypot(l[0], l[1], l[2]), sy = Math.hypot(l[4], l[5], l[6]), sz = Math.hypot(l[8], l[9], l[10]);
        const R = [[l[0] / sx, l[4] / sy, l[8] / sz], [l[1] / sx, l[5] / sy, l[9] / sz], [l[2] / sx, l[6] / sy, l[10] / sz]];
        t.push([l[12], l[13], l[14]]); s.push([sx, sy, sz]); r.push(quatOfRows(R));
      }
      inst = { t, r, s };
    }
    const id = w.node({ name: n.name, ...(n.mesh >= 0 ? { mesh: meshIdx[n.mesh] } : {}), ...tr, ...(kids.length ? { children: kids } : {}), ...(n.extras ? { extras: n.extras } : {}), ...(n.light >= 0 ? { light: lightOf(n) } : {}), ...(inst ? { instances: inst } : {}) });
    out.set(n.index, id);
    return id;
  };
  const roots = doc.nodes.filter((n) => n.parent < 0).map(emit);
  const scene = (json.scenes || [])[json.scene ?? 0];
  w.scene(roots, scene && scene.extras);
  if (json.asset && json.asset.extras) w.json.asset.extras = json.asset.extras;
  const outBytes = w.toGlb();
  return { inBytes: bytes.byteLength, outBytes, tris: doc.stats.tris };
}
function quatOfRows(m) {
  const t = m[0][0] + m[1][1] + m[2][2];
  let x, y, z, ww;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; ww = s / 4; x = (m[2][1] - m[1][2]) / s; y = (m[0][2] - m[2][0]) / s; z = (m[1][0] - m[0][1]) / s; }
  else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) { const s = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2; ww = (m[2][1] - m[1][2]) / s; x = s / 4; y = (m[0][1] + m[1][0]) / s; z = (m[0][2] + m[2][0]) / s; }
  else if (m[1][1] > m[2][2]) { const s = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2; ww = (m[0][2] - m[2][0]) / s; x = (m[0][1] + m[1][0]) / s; y = s / 4; z = (m[1][2] + m[2][1]) / s; }
  else { const s = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2; ww = (m[1][0] - m[0][1]) / s; x = (m[0][2] + m[2][0]) / s; y = (m[1][2] + m[2][1]) / s; z = s / 4; }
  const l = Math.hypot(x, y, z, ww);
  return [x / l, y / l, z / l, ww / l];
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const args = process.argv.slice(2), flags = new Set(args.filter((a) => a.startsWith('--'))), paths = args.filter((a) => !a.startsWith('--'));
  if (!paths.length) { console.log('usage: node tools/glb-pack.mjs <in.glb | folder> [out.glb] [--no-quantize] [--no-meshopt]'); process.exit(1); }
  const opts = { quantize: !flags.has('--no-quantize'), meshopt: !flags.has('--no-meshopt') };
  const one = paths[0], list = fs.statSync(one).isDirectory() ? fs.readdirSync(one).filter((f) => f.endsWith('.glb')).map((f) => [path.join(one, f), path.join(one, f)]) : [[one, paths[1] || one]];
  for (const [src, dst] of list) {
    try {
      const r = await packGlb(fs.readFileSync(src), opts);
      fs.writeFileSync(dst, r.outBytes);
      console.log(`${path.basename(src)}: ${(r.inBytes / 1024).toFixed(0)} KB -> ${(r.outBytes.byteLength / 1024).toFixed(0)} KB, ${r.tris} triangles`);
    } catch (e) { console.log(`${path.basename(src)}: ${e.message}`); process.exitCode = 1; }
  }
}
