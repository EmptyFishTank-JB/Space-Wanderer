// The rock pool's shapes as JSON for Blender (tools/blender/rock_pool_preview.py): every LOD's vertices and triangles of the 64 base shapes and a world's 32, exactly as the game makes them
// (src/flight/rock-pool.js), with each shape's kind, look and LOD errors.
//   node tools/rock-pool-export.mjs [--seed N] [--type rocky|icy|earth_like|...] [--air] [--out exports/rock-pool.json]
import fs from 'node:fs';
import path from 'node:path';
import { poolOf, shapeVerts, trisOf, LOD_N } from '../src/flight/rock-pool.js';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const body = { seed: +opt('--seed', 1234), b: { type: opt('--type', 'rocky') }, atmosphere: args.includes('--air') ? 'thin' : null };
const pool = poolOf(body), out = path.resolve(opt('--out', 'exports/rock-pool.json'));
const shapes = pool.shapes.map((S, i) => ({ i, kind: S.kind, look: S.look, err: S.err, zMin: S.zMin, zMax: S.zMax, lods: LOD_N.map((N, k) => ({ N, verts: shapeVerts(S, k).map((v) => v.map((x) => +x.toFixed(5))), tris: trisOf(k) })) }));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ note: 'rock-pool.js shapes at unit reach (x east, y north, z up); lods finest first', seed: body.seed, look: pool.look, shapes }));
console.log(`${shapes.length} shapes (${pool.look}) to ${out}`);
