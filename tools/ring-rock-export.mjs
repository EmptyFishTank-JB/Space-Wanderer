// The rings' rock shapes as JSON for Blender (tools/blender/ring_rocks/ring_rocks_preview.py): every LOD's vertices, triangles and cavities of the pool's 64 shapes,
// exactly as the game makes them (src/flight/ring-rock-shapes.js), with each shape's kind and LOD errors, and the five materials (src/flight/ring-matter.js).
//   node tools/ring-rock-export.mjs [--out exports/ring-rocks.json] [--lods 0,1,2,3]
import fs from 'node:fs';
import path from 'node:path';
import { ringRockPool, shapeMesh, LOD_N } from '../src/flight/ring-rock-shapes.js';
import { MATERIALS } from '../src/flight/ring-matter.js';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const out = path.resolve(opt('--out', 'exports/ring-rocks.json')), lods = opt('--lods', LOD_N.map((_, k) => k).join(',')).split(',').map(Number);
const pool = ringRockPool(0);
const r5 = (x) => +x.toFixed(5);
const shapes = pool.shapes.map((S) => ({
  i: S.i, kind: S.kind, err: S.err.map(r5),
  lods: lods.map((k) => { const M = shapeMesh(S, k); return { lod: k, N: LOD_N[k], verts: Array.from({ length: M.verts.length / 3 }, (_, v) => [r5(M.verts[v * 3]), r5(M.verts[v * 3 + 1]), r5(M.verts[v * 3 + 2])]), tris: M.tris, cav: Array.from(M.cav, r5) }; }),
}));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ note: 'ring-rock-shapes.js shapes at unit reach; lods finest first; cav: how far a vertex lies under the body before its craters and lumps (0..1)', materials: MATERIALS.map((m) => ({ key: m.key, name: m.name, c: m.c, spec: m.spec, metal: m.metal })), shapes }));
console.log(`${shapes.length} shapes, LODs ${lods.join(',')}, to ${out}`);
