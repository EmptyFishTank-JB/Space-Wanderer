#!/usr/bin/env node
// The Trailglass Beetle's baked light, packed for the game: reads what tools/blender/bake_beetle_light.py wrote (a float per channel for each corner of each face of the export, per level of detail)
// and writes src/vehicles/data/trailglass-beetle-bake.js, a corner for each corner of each face of the game's own levels (src/vehicles/data/trailglass-beetle.js: near, inside, lod1, lod2), found
// again by the order the importer (tools/beetle-import.mjs) walks the export in and the faces it keeps. The export is only read. Five bytes a corner: occlusion, sky, lamp bounce r, g, b
// (the sky and the bounce stored as square roots: more steps in the darks), planar and deflated.
//
//     node tools/beetle-bake.mjs --run [--bpy PATH/bpyenv/bin/python] [--dir WORKDIR]   bake with Blender (an hour of CPU at most), then pack
//     node tools/beetle-bake.mjs [--dir WORKDIR]                                         pack what is in WORKDIR (lod0-ao.f32, lod0-sky.f32, lod0-bounce.f32, lod0.json, lod1-..., lod2-...)
//     node tools/beetle-bake.mjs --check [--dir WORKDIR]                                 says whether the module is the one the bake in WORKDIR makes
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { keepFace, longestEdge } from './beetle-import.mjs';
import { decode } from '../src/vehicles/trailglass.js';
import { fingerprint } from '../src/vehicles/beetle-bake.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'assets/vehicles/trailglass-beetle'), OUT = path.join(root, 'src/vehicles/data/trailglass-beetle-bake.js');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const MATERIALS = JSON.parse(fs.readFileSync(path.join(SRC, 'materials.json'), 'utf8')).materials;
const DIR = path.resolve(opt('--dir', path.join(root, 'tmp-bake')));
const sha = (p) => crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');
const outsideGroups = new Set(['outside', 'wheels', 'springs', 'hooks']);
/** What each game level takes of an export: its LOD's geometry file, its python file's lod, the parts it picks and the faces it keeps (the importer's own rules). */
const LEVELS = {
  near: { file: 'geometry.json', lod: 0, pick: (p) => outsideGroups.has(p.group), keep: true },
  inside: { file: 'geometry.json', lod: 0, pick: (p) => p.group === 'inside' || p.group === 'frit', keep: true },
  lod1: { file: 'geometry-lod1.json', lod: 1, pick: (p) => outsideGroups.has(p.group), keep: false },
  lod2: { file: 'geometry-lod2.json', lod: 2, pick: (p) => outsideGroups.has(p.group), keep: false },
};
function areaOf(V, S, f) {
  let ax = 0, ay = 0, az = 0;
  const P = (i) => [V[f[i] * 3] / S, V[f[i] * 3 + 1] / S, V[f[i] * 3 + 2] / S], o = P(1);
  for (let i = 2; i < f.length - 1; i++) {
    const a = P(i), b = P(i + 1), u = [a[0] - o[0], a[1] - o[1], a[2] - o[2]], w = [b[0] - o[0], b[1] - o[1], b[2] - o[2]];
    ax += u[1] * w[2] - u[2] * w[1]; ay += u[2] * w[0] - u[0] * w[2]; az += u[0] * w[1] - u[1] * w[0];
  }
  return Math.hypot(ax, ay, az) / 2;
}
/** For a level: the python corner index of each corner of each game face, in the game stream's order. */
function mapLevel(geo, spec) {
  const V = geo.vertices, S = geo.scale, out = [];
  const glassIdx = new Set(Object.entries(MATERIALS).filter(([, m]) => m.alpha != null && m.alpha < 1).map(([n]) => n)); // (the importer's glass: a tile of it is not kept for a long edge)
  let corner = 0, parts = 0;
  for (const p of geo.parts) {
    if (p.group === 'readouts') continue; // (the bake script leaves the readouts' picture out)
    const take = spec.pick(p);
    let nf = 0;
    for (const list of [p.faces, p.sheets || []]) {
      for (const f of list) {
        const n = f.length - 1;
        if (take && (!spec.keep || keepFace(p.group, areaOf(V, S, f), longestEdge(V, S, f), glassIdx.has(geo.materials[f[0]])))) { for (let j = 0; j < n; j++) out.push(corner + j); nf++; }
        corner += n;
      }
    }
    if (take && nf) parts++;
  }
  return { map: Int32Array.from(out), parts, total: corner };
}

function packAll() {
  const ModuleURL = path.join(root, 'src/vehicles/data/trailglass-beetle.js');
  return import(ModuleURL).then(async (mod) => {
    const model = decode(mod.MANIFEST, mod.BIN);
    const geos = {}, F = {}, meta = {};
    for (const lod of [0, 1, 2]) {
      const mp = path.join(DIR, `lod${lod}.json`);
      if (!fs.existsSync(mp)) throw new Error(`no ${mp}: run the bake first (node tools/beetle-bake.mjs --run)`);
      meta[lod] = JSON.parse(fs.readFileSync(mp, 'utf8'));
      F[lod] = {};
      for (const k of ['ao', 'sky', 'bounce']) F[lod][k] = new Float32Array(fs.readFileSync(path.join(DIR, `lod${lod}-${k}.f32`)).buffer.slice(0));
      geos[lod] = JSON.parse(fs.readFileSync(path.join(SRC, meta[lod].geometry), 'utf8'));
    }
    // the bounce's scale: the 99th percentile of the lit corners' luma in the full model's levels, so the three LODs share it
    const lum = [];
    const levelData = {};
    for (const [name, spec] of Object.entries(LEVELS)) {
      const geo = geos[spec.lod], mp = mapLevel(geo, spec), ML = model.levels[name];
      if (mp.total * 3 !== F[spec.lod].ao.length) throw new Error(`${name}: the bake has ${F[spec.lod].ao.length / 3} values, the export's faces have ${mp.total} corners`);
      let want = 0;
      for (const p of ML.parts) { let at = p.start; for (let f = 0, n = p.nf + p.ns; f < n; f++) { want += ML.stream[at + 1]; at += 2 + ML.stream[at + 1]; } }
      if (want !== mp.map.length) throw new Error(`${name}: the game's level has ${want} corners, the importer's walk of the export ${mp.map.length}: tools/beetle-import.mjs has moved from this tool's copy of its rules`);
      levelData[name] = { mp, ML, spec };
      if (name === 'near' || name === 'inside') { const B = F[spec.lod].bounce; for (let i = 0; i < mp.map.length; i += 3) { const c = mp.map[i] * 3, l = 0.2126 * B[c] + 0.7152 * B[c + 1] + 0.0722 * B[c + 2]; if (l > 1e-4) lum.push(l); } }
    }
    lum.sort((a, b) => a - b);
    const bmax = lum[Math.floor(lum.length * 0.99)] || 1;
    const q = (v, k) => Math.max(0, Math.min(255, Math.round(255 * v * k)));
    const chunks = [], levels = {};
    let at = 0;
    const stats = {};
    for (const [name, { mp, ML, spec }] of Object.entries(levelData)) {
      const N = mp.map.length, f = F[spec.lod], planes = [new Uint8Array(N), new Uint8Array(N), new Uint8Array(N), new Uint8Array(N), new Uint8Array(N)];
      let aoSum = 0;
      for (let i = 0; i < N; i++) {
        const c = mp.map[i] * 3;
        const ao = Math.max(0, Math.min(1, f.ao[c])), sk = Math.max(0, Math.min(1, (f.sky[c] + f.sky[c + 1] + f.sky[c + 2]) / 3));
        planes[0][i] = q(ao, 1); planes[1][i] = q(Math.sqrt(sk), 1);
        for (let k = 0; k < 3; k++) planes[2 + k][i] = q(Math.sqrt(Math.max(0, Math.min(1, f.bounce[c + k] / bmax))), 1);
        aoSum += ao;
      }
      for (const pl of planes) chunks.push(Buffer.from(pl.buffer));
      levels[name] = { corners: N, at, fingerprint: fingerprint(ML), faces: ML.parts.reduce((n, p) => n + p.nf + p.ns, 0) };
      stats[name] = { meanAo: +(aoSum / N).toFixed(3) };
      at += N * 5;
    }
    const raw = Buffer.concat(chunks), packed = zlib.deflateRawSync(raw, { level: 9 });
    const manifest = {
      schema: 1, id: 'trailglass-beetle-bake', levels, bounceMax: bmax, rawBytes: raw.length, stats, encoding: 'planar bytes per level: ao, sqrt(sky), sqrt(bounce r), g, b; deflate-raw',
      fill: !!meta[0].fill, source: { 'beetle module (levels)': Object.fromEntries(Object.entries(levels).map(([k, v]) => [k, v.fingerprint])), 'geometry.json': sha(path.join(SRC, 'geometry.json')), 'layout.json': sha(path.join(SRC, 'layout.json')), 'materials.json': sha(path.join(SRC, 'materials.json')) },
    };
    const text = `// The Trailglass Beetle's baked light (tools/blender/bake_beetle_light.py, Cycles), packed by tools/beetle-bake.mjs: do not edit; bake and pack again when the exports move.\nexport const MANIFEST = ${JSON.stringify(manifest)};\nexport const BIN = '${packed.toString('base64')}';\n`;
    return { text, manifest, packed: packed.length };
  });
}

if (args.includes('--run')) {
  const bpy = opt('--bpy', process.env.BPY_PYTHON || 'python3');
  fs.mkdirSync(DIR, { recursive: true });
  for (const lod of [2, 1, 0]) {
    const r = spawnSync(bpy, [path.join(root, 'tools/blender/bake_beetle_light.py'), '--', '--lod', String(lod), '--out', DIR], { stdio: 'inherit' });
    if (r.status !== 0) { console.error(`the bake of lod ${lod} failed`); process.exit(1); }
  }
}
const { text, manifest, packed } = await packAll();
if (args.includes('--check')) {
  const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  console.log(now === text ? 'trailglass-beetle-bake.js is current' : 'trailglass-beetle-bake.js is OUT OF DATE: run node tools/beetle-bake.mjs');
  process.exit(now === text ? 0 : 1);
}
fs.writeFileSync(OUT, text);
for (const [n, L] of Object.entries(manifest.levels)) console.log(`${n}: ${L.faces} faces, ${L.corners} corners, mean ao ${manifest.stats[n].meanAo}`);
console.log(`bounce max ${manifest.bounceMax.toFixed(3)}; ${manifest.rawBytes} bytes raw, ${packed} deflated, module ${(text.length / 1e6).toFixed(2)} MB`);
