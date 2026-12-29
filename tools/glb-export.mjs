// Test content for the .glb loader (src/models/glb/, docs/engine/glb-loader.md), written as Blender's exporter would write it (+Y up, meters,
// fore on +X before the turnover), quantized and meshopt-compressed as tools/glb-pack.mjs packs a Blender export:
//   drum    the drum station's outside (assets/stations/drum/geometry*.json) as exterior_near / _mid / _far.glb, its sheets double-sided;
//   ship    a hand-coded ship (src/flight/models.js shipTypeMesh) as one file;
//   stress  a synthetic spire: three exterior levels (the near one 1.2 million triangles, past the handover's budget on purpose), four zones of about
//           300,000 triangles (a hangar, two corridors, a hall) linked by doors, a kit of four pieces placed about 6,000 times (EXT_mesh_gpu_instancing
//           and linked duplicates both), col_* floors and walls, spawn / link / door / npc / light markers, a sliding door as a moving part.
// Each set goes to exports/glb-test/<set>/ with its manifest.json (src/models/glb/manifest.js), kept out of git (.gitignore): run this to make them.
//
//   node tools/glb-export.mjs [drum] [ship] [stress] [--out exports/glb-test] [--plain] [--scale 1]
//     --plain: no quantization or compression (bigger files, the reader's plain path); --scale: the stress set's triangle counts times this.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GlbWriter, GAME, meshoptEncoder, yawR } from './glb-write.mjs';
import { toLinear } from '../src/models/glb/gltf.js';
import { bakeGlb } from '../src/models/glb/asset.js';
import { buildManifest } from '../src/models/glb/manifest.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(ROOT, opt('--out', 'exports/glb-test')), PLAIN = args.includes('--plain'), SCALE = +opt('--scale', 1);
const SETS = args.filter((a) => !a.startsWith('--') && !/^[\d.]+$/.test(a) && a !== opt('--out', '\0'));
const UP = 'y';
const enc = PLAIN ? null : await meshoptEncoder();
const hexLin = (h) => { const n = parseInt(h.slice(1), 16); return [toLinear((n >> 16) & 255), toLinear((n >> 8) & 255), toLinear(n & 255)]; };
const lin3 = (c) => c.map(toLinear);

// ───── a primitive built in the game's axes: quads and grids, turned into the file's at the end ─────
export class Prim {
  constructor() { this.p = []; this.i = []; }
  v(x, y, z) { this.p.push(x, y, z); return this.p.length / 3 - 1; }
  /** A planar polygon, outward by the game's Newell rule (counterclockwise seen from outside in the game's frame). */
  poly(pts) { const b = this.p.length / 3; for (const q of pts) this.p.push(q[0], q[1], q[2]); for (let k = 1; k + 1 < pts.length; k++) this.i.push(b, b + k, b + k + 1); }
  /** A grid of nu x nv quads from o along u and v (its outward side: u x v by the game's cross product). */
  grid(o, u, v, nu, nv) {
    const b = this.p.length / 3;
    for (let j = 0; j <= nv; j++) for (let k = 0; k <= nu; k++) this.p.push(o[0] + (u[0] * k) / nu + (v[0] * j) / nv, o[1] + (u[1] * k) / nu + (v[1] * j) / nv, o[2] + (u[2] * k) / nu + (v[2] * j) / nv);
    for (let j = 0; j < nv; j++) for (let k = 0; k < nu; k++) { const a = b + j * (nu + 1) + k; this.i.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1); }
  }
  /** A box (c center, h half sizes), each face split n x n, outward. */
  box(c, h, n = 1) {
    const [x0, y0, z0] = [c[0] - h[0], c[1] - h[1], c[2] - h[2]], X = 2 * h[0], Y = 2 * h[1], Z = 2 * h[2];
    this.grid([x0 + X, y0, z0], [0, Y, 0], [0, 0, Z], n, n); this.grid([x0, y0, z0], [0, 0, Z], [0, Y, 0], n, n);
    this.grid([x0, y0 + Y, z0], [0, 0, Z], [X, 0, 0], n, n); this.grid([x0, y0, z0], [X, 0, 0], [0, 0, Z], n, n);
    this.grid([x0, y0, z0 + Z], [X, 0, 0], [0, Y, 0], n, n); this.grid([x0, y0, z0], [0, Y, 0], [X, 0, 0], n, n);
  }
  /** A cylinder about +Z (c: its foot's center), seg sides, rings bands, capped. */
  cyl(c, r, h, seg, rings = 1, caps = true) {
    const b = this.p.length / 3;
    for (let j = 0; j <= rings; j++) for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2; this.p.push(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), c[2] + (h * j) / rings); }
    for (let j = 0; j < rings; j++) for (let k = 0; k < seg; k++) { const a = b + j * seg + k, n = b + j * seg + ((k + 1) % seg); this.i.push(a, n, n + seg, a, n + seg, a + seg); }
    if (caps) { const top = [], bot = []; for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2; top.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), c[2] + h]); bot.unshift([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), c[2]]); } this.poly(top); this.poly(bot); }
  }
  /** A UV sphere. */
  sphere(c, r, seg, rings) {
    const b = this.p.length / 3;
    for (let j = 0; j <= rings; j++) { const e = -Math.PI / 2 + (Math.PI * j) / rings; for (let k = 0; k <= seg; k++) { const a = (k / seg) * Math.PI * 2; this.p.push(c[0] + r * Math.cos(e) * Math.cos(a), c[1] + r * Math.cos(e) * Math.sin(a), c[2] + r * Math.sin(e)); } }
    for (let j = 0; j < rings; j++) for (let k = 0; k < seg; k++) { const a = b + j * (seg + 1) + k; this.i.push(a, a + 1, a + seg + 2, a, a + seg + 2, a + seg + 1); }
  }
  get tris() { return this.i.length / 3; }
  /** The file's points and triangles (winding reversed where the axes mirror). */
  toFile(up = UP) {
    const n = this.p.length / 3, pos = new Float32Array(n * 3), idx = new Uint32Array(this.i.length), rev = GAME.mirrors(up);
    for (let v = 0; v < n; v++) pos.set(GAME.point(up, [this.p[v * 3], this.p[v * 3 + 1], this.p[v * 3 + 2]]), v * 3);
    for (let t = 0; t < this.i.length; t += 3) { idx[t] = this.i[t]; idx[t + 1] = rev ? this.i[t + 2] : this.i[t + 1]; idx[t + 2] = rev ? this.i[t + 1] : this.i[t + 2]; }
    return { pos, idx };
  }
}
const newell = (pts) => { const n = [0, 0, 0]; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); } return n; };

/** A game-frame placement (R rows, t) as a node's TRS in the file's axes. */
const placed = (R, t, s = 1) => ({ translation: GAME.point(UP, t), rotation: GAME.quat(UP, R), ...(s !== 1 ? { scale: [s, s, s] } : {}) });
async function writeSet(name, files, mopts) {
  const dir = path.join(OUT, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.glb')) fs.unlinkSync(path.join(dir, f));
  const baked = [];
  for (const [file, bytes] of files) {
    fs.writeFileSync(path.join(dir, file), bytes);
    const r = await bakeGlb(bytes);
    baked.push({ file, asset: r.asset });
    console.log(`  ${name}/${file}: ${(bytes.byteLength / 1024).toFixed(0)} KB, ${r.asset.stats.drawnTris} triangles drawn (${r.asset.stats.uniqueTris} stored, ${r.asset.stats.instances} instances), parse ${r.ms.parse} ms, bake ${r.ms.bake} ms`);
  }
  const { manifest, report, problems } = buildManifest(baked, { name, ...mopts });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1));
  for (const l of report) console.log('  ' + l);
  for (const l of problems) console.log('  ! ' + l);
  return manifest;
}

// ───── the drum ─────
async function drum() {
  const M = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/stations/drum/materials.json'), 'utf8')).materials;
  const files = [];
  for (const [file, src] of [['exterior_near.glb', 'geometry.json'], ['exterior_mid.glb', 'geometry-lod1.json'], ['exterior_far.glb', 'geometry-lod2.json']]) {
    const G = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/stations/drum', src), 'utf8')), V = G.vertices, sc = G.scale;
    const w = new GlbWriter({ meshopt: enc }), mat = new Map();
    const matOf = (mi, two) => {
      const key = `${mi}:${two}`;
      if (!mat.has(key)) { const nm = G.materials[mi], m = M[nm] || { color: '#c0c0c0' }; mat.set(key, w.material({ name: two ? `${nm} (2-sided)` : nm, base: [...hexLin(m.color), m.alpha ?? 1], ...(m.emissive ? { emissive: hexLin(m.color) } : {}), metallic: m.metallic ?? 0, roughness: m.roughness ?? 0.6, doubleSided: two, ...(m.alpha != null && m.alpha < 1 ? { alpha: 'BLEND' } : {}) })); }
      return mat.get(key);
    };
    const nodes = [];
    for (const part of G.parts) {
      const byMat = new Map();
      for (const [list, two] of [[part.faces || [], false], [part.sheets || [], true]]) for (const f of list) {
        const k = matOf(f[0], two);
        if (!byMat.has(k)) byMat.set(k, new Prim());
        byMat.get(k).poly(f.slice(1).map((i) => [V[i * 3] / sc, V[i * 3 + 1] / sc, V[i * 3 + 2] / sc]));
      }
      const prims = [...byMat].map(([m, P]) => ({ ...P.toFile(), mat: m }));
      if (prims.length) nodes.push(w.node({ name: part.name, mesh: w.mesh(part.name, prims, !PLAIN) }));
    }
    w.scene(nodes);
    files.push([file, w.toGlb()]);
  }
  // (switch sizes: the drum's own card LODs switch at 90 and 16 pixels across its 1.3 km: drumhd.js; as distances at the reference lens)
  return writeSet('drum', files, { up: 'y', lodM: [3200, 18000] });
}

// ───── a ship ─────
async function ship(id = 'courser') {
  const { shipTypeMesh } = await import('../src/flight/models.js');
  const polys = shipTypeMesh(id), w = new GlbWriter({ meshopt: enc }), mats = new Map(), byMat = new Map();
  for (const p of polys) {
    const glow = p.kind === 'lamp' || p.kind === 'window' || p.kind === 'nozzle', key = `${p.c.join(',')}:${p.kind}`;
    if (!mats.has(key)) mats.set(key, w.material({ name: `${p.kind === 'glass' ? 'glass' : p.kind}_${p.c.join('_')}`, base: [...lin3(p.c), 1], ...(glow ? { emissive: lin3(p.c) } : {}), doubleSided: !!p.noCull || !p.n }));
    const m = mats.get(key);
    let pts = p.pts;
    if (p.n) { const n = newell(pts); if (n[0] * p.n[0] + n[1] * p.n[1] + n[2] * p.n[2] < 0) pts = pts.slice().reverse(); }
    if (!byMat.has(m)) byMat.set(m, new Prim());
    byMat.get(m).poly(pts);
  }
  const mesh = w.mesh(id, [...byMat].map(([m, P]) => ({ ...P.toFile(), mat: m })), !PLAIN);
  w.scene([w.node({ name: id, mesh })]);
  return writeSet('ship', [[`${id}.glb`, w.toGlb()]], { up: 'y', lodM: [] });
}

// ───── the stress set ─────
const ZONES = [
  // name, box lo / hi (m, the set's frame), where its doors are
  { name: 'hangar_1', lo: [200, -40, -40], hi: [300, 40, -12] },
  { name: 'corridor_a', lo: [140, -4, -40], hi: [200, 4, -35] },
  { name: 'corridor_b', lo: [80, -4, -40], hi: [140, 4, -35] },
  { name: 'hall', lo: [-40, -50, -40], hi: [80, 50, -25] },
];
const LINKS = [['hangar_1', 'corridor_a', [200, 0, -38.5]], ['corridor_a', 'corridor_b', [140, 0, -38.5]], ['corridor_b', 'hall', [80, 0, -38.5]], ['hangar_1', 'outside', [250, 0, -12]]];
const N = (n) => Math.max(1, Math.round(n * Math.sqrt(SCALE)));

function kitPieces(w, mats) {
  const P = {};
  { const p = new Prim(); p.cyl([0, 0, 0], 0.04, 1.05, 8, 1); p.cyl([2, 0, 0], 0.04, 1.05, 8, 1); p.box([1, 0, 1.05], [1.02, 0.035, 0.035], 1); p.box([1, 0, 0.55], [1.02, 0.02, 0.02], 1); P.kit_railing_2m = [{ ...p.toFile(), mat: mats.steel }]; }
  { const p = new Prim(); p.box([0, 0, -0.06], [0.5, 0.15, 0.06], 1); const g = new Prim(); g.box([0, 0, -0.13], [0.45, 0.1, 0.012], 1); P.kit_light_ceiling = [{ ...p.toFile(), mat: mats.dark }, { ...g.toFile(), mat: mats.lamp }]; }
  { const p = new Prim(); p.box([0, 0, 0.5], [0.6, 0.5, 0.5], 3); P.kit_crate = [{ ...p.toFile(), mat: mats.crate }]; }
  { const p = new Prim(); p.box([0, 0, 0.45], [0.25, 0.25, 0.04], 2); p.box([-0.23, 0, 0.75], [0.03, 0.25, 0.3], 2); for (const [x, y] of [[-0.2, -0.2], [0.2, -0.2], [0.2, 0.2], [-0.2, 0.2]]) p.cyl([x, y, 0], 0.025, 0.42, 6, 1); P.kit_seat = [{ ...p.toFile(), mat: mats.seat }]; }
  return P;
}
function stressMats(w) {
  return {
    hull: w.material({ name: 'hull', base: [...hexLin('#b9bcc2'), 1], metallic: 0.4, roughness: 0.5 }), deck: w.material({ name: 'deck', base: [...hexLin('#6d7078'), 1] }),
    env: w.material({ name: 'envelope', base: [...hexLin('#e6dfcf'), 1], roughness: 0.8 }), pad: w.material({ name: 'pad', base: [...hexLin('#3a3d44'), 1] }), stripe: w.material({ name: 'pad_stripe', base: [...hexLin('#e8b62a'), 1] }),
    wall: w.material({ name: 'wall', base: [...hexLin('#c8c3b6'), 1] }), floor: w.material({ name: 'floor', base: [...hexLin('#5c5a57'), 1] }), ceil: w.material({ name: 'ceiling', base: [...hexLin('#8e897e'), 1] }),
    steel: w.material({ name: 'steel', base: [...hexLin('#8a9099'), 1], metallic: 0.8, roughness: 0.4 }), dark: w.material({ name: 'dark', base: [...hexLin('#2b2d31'), 1] }),
    lamp: w.material({ name: 'lamp', base: [1, 1, 1, 1], emissive: hexLin('#ffe2b0'), strength: 4 }), window: w.material({ name: 'window_lit', base: [0, 0, 0, 1], emissive: hexLin('#9fd8ff'), strength: 2 }),
    crate: w.material({ name: 'crate', base: [...hexLin('#a8743a'), 1] }), seat: w.material({ name: 'seat', base: [...hexLin('#4a6f8f'), 1] }), door: w.material({ name: 'door', base: [...hexLin('#d9a51e'), 1] }),
    col: w.material({ name: 'collision', base: [1, 0, 1, 1] }),
  };
}
/** The exterior at a level of detail k (1 coarse .. big fine): tower, deck, pads, envelope, windows. */
function exterior(k) {
  const w = new GlbWriter({ meshopt: enc }), m = stressMats(w), seg = Math.max(8, Math.round(24 * k)), rings = Math.max(1, Math.round(6 * k));
  const parts = [];
  const add = (name, prims) => parts.push(w.node({ name, mesh: w.mesh(name, prims.filter((p) => p.P.tris).map((p) => ({ ...p.P.toFile(), mat: p.mat })), !PLAIN) }));
  { const P = new Prim(); P.cyl([0, 0, -200], 60, 520, seg * 2, rings * 4); add('tower', [{ P, mat: m.hull }]); }
  { const P = new Prim(); P.cyl([0, 0, -12], 310, 12, seg * 4, Math.max(1, rings)); const D = new Prim(); D.grid([-300, -300, 0.05], [600, 0, 0], [0, 600, 0], N(Math.round(4 * k * k)), N(Math.round(4 * k * k))); add('deck', [{ P, mat: m.deck }, { P: D, mat: m.deck }]); }
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI / 4) + (i * Math.PI) / 2, c = [250 * Math.cos(a), 250 * Math.sin(a), 0.1], P = new Prim(), S = new Prim();
    P.cyl(c, 40, 0.6, seg * 2, 1); S.cyl([c[0], c[1], 0.75], 32, 0.05, seg * 2, 1);
    add(`pad_${i + 1}`, [{ P, mat: m.pad }, { P: S, mat: m.stripe }]);
  }
  { const P = new Prim(); P.sphere([0, 0, 520], 240, seg * 3, rings * 3); add('envelope', [{ P, mat: m.env }]); }
  { const P = new Prim(); for (let j = 0; j < Math.round(10 * k); j++) for (let i = 0; i < seg * 2; i++) { const a = (i / (seg * 2)) * Math.PI * 2, z = -150 + j * (300 / Math.max(1, Math.round(10 * k))); const c = [61 * Math.cos(a), 61 * Math.sin(a), z], t = [-Math.sin(a), Math.cos(a), 0]; P.poly([[c[0] - t[0] * 2, c[1] - t[1] * 2, z], [c[0] + t[0] * 2, c[1] + t[1] * 2, z], [c[0] + t[0] * 2, c[1] + t[1] * 2, z + 3], [c[0] - t[0] * 2, c[1] - t[1] * 2, z + 3]]); } add('windows', [{ P, mat: m.window }]); }
  // a dense band of detail round the deck's rim (the near level's bulk: the stress)
  if (k >= 4) { const P = new Prim(); const n = N(Math.round(k * 220)); for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; P.box([305 * Math.cos(a), 305 * Math.sin(a), -6], [1.2, 1.2, 4], Math.max(1, Math.round(k / 2))); } add('rim_greebles', [{ P, mat: m.steel }]); }
  // collision: the tower and the deck as boxes, the envelope as a box round its sphere
  const cb = (name, c, h) => { const P = new Prim(); P.box(c, h, 1); return w.node({ name, mesh: w.mesh(name, [{ ...P.toFile(), mat: m.col }]) }); };
  parts.push(cb('col_tower', [0, 0, 60], [60, 60, 260]), cb('col_deck', [0, 0, -6], [310, 310, 6]), cb('col_envelope', [0, 0, 520], [240, 240, 240]));
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; parts.push(w.node({ name: `land_${i + 1}`, ...placed(yawR(a + Math.PI), [250 * Math.cos(a), 250 * Math.sin(a), 0.8]) })); }
  w.scene(parts);
  return w.toGlb();
}
/** A zone: its room (floor, walls with doorways, ceiling: dense grids), its kit placed, its col_*, its markers, its doors. */
function zone(Z, kitMeshes) {
  const w = new GlbWriter({ meshopt: enc }), m = stressMats(w), nodes = [];
  const [x0, y0, z0] = Z.lo, [x1, y1, z1] = Z.hi, X = x1 - x0, Y = y1 - y0, H = z1 - z0;
  const area = X * Y, budget = 300000 * SCALE, perM2 = budget / (2 * area + 2 * H * (X + Y)) / 2, cell = 1 / Math.sqrt(Math.max(perM2, 1e-3));
  const nx = Math.max(2, Math.round(X / cell)), ny = Math.max(2, Math.round(Y / cell)), nz = Math.max(2, Math.round(H / cell));
  const room = (name, mat, fn) => { const P = new Prim(); fn(P); if (P.tris) nodes.push(w.node({ name, mesh: w.mesh(name, [{ ...P.toFile(), mat }], !PLAIN) })); };
  // the inside faces look in: the floor up, the ceiling down, the walls inward
  room(`${Z.name}_floor`, m.floor, (P) => P.grid([x0, y0, z0], [X, 0, 0], [0, Y, 0], nx, ny));
  room(`${Z.name}_ceiling`, m.ceil, (P) => P.grid([x0, y0, z1], [0, Y, 0], [X, 0, 0], ny, nx));
  const doorsHere = LINKS.filter(([a, b]) => a === Z.name || b === Z.name).map((L) => L[2]);
  const wallX = (x, inward) => room(`${Z.name}_wall_x${x === x0 ? 0 : 1}`, m.wall, (P) => {
    // a wall across x, with a doorway (2.4 m wide, 3 m high) where a link stands on it
    const d = doorsHere.find((p) => Math.abs(p[0] - x) < 0.5 && p[2] < z1 - 1);
    const segs = d ? [[y0, d[1] - 1.2], [d[1] + 1.2, y1]] : [[y0, y1]];
    for (const [ya, yb] of segs) if (yb - ya > 0.01) { const n = Math.max(1, Math.round((yb - ya) / cell)); if (inward > 0) P.grid([x, ya, z0], [0, 0, H], [0, yb - ya, 0], nz, n); else P.grid([x, ya, z0], [0, yb - ya, 0], [0, 0, H], n, nz); }
    if (d) { if (inward > 0) P.grid([x, d[1] - 1.2, z0 + 3], [0, 0, H - 3], [0, 2.4, 0], 2, 3); else P.grid([x, d[1] - 1.2, z0 + 3], [0, 2.4, 0], [0, 0, H - 3], 3, 2); }
  });
  wallX(x0, 1); wallX(x1, -1);
  room(`${Z.name}_wall_y0`, m.wall, (P) => P.grid([x0, y0, z0], [0, 0, H], [X, 0, 0], nz, nx)); // (u x v: +y, into the room)
  room(`${Z.name}_wall_y1`, m.wall, (P) => P.grid([x0, y1, z0], [X, 0, 0], [0, 0, H], nx, nz)); // (-y, into the room)
  // the kit: crates by EXT_mesh_gpu_instancing, lights and seats and railings as linked duplicates (nodes sharing a mesh)
  const kit = Object.fromEntries(Object.entries(kitMeshes).map(([k, prims]) => [k, w.mesh(k, prims)]));
  let h = 7;
  const rnd = () => ((h = (h * 16807) % 2147483647) / 2147483647);
  const nCrate = Math.round(area / 6), T = [], Rq = [];
  for (let i = 0; i < nCrate; i++) { const x = x0 + 2 + rnd() * (X - 4), y = y0 + 2 + rnd() * (Y - 4); if (Math.abs(y) < 3) continue; T.push(GAME.point(UP, [x, y, z0])); Rq.push(GAME.quat(UP, yawR(rnd() * 6.28))); }
  if (T.length) nodes.push(w.node({ name: `kit_crate_${Z.name}`, mesh: kit.kit_crate, instances: { t: T, r: Rq } }));
  for (let x = x0 + 2; x < x1 - 1; x += 4) for (let y = y0 + 2; y < y1 - 1; y += 4) nodes.push(w.node({ name: 'kit_light_ceiling', mesh: kit.kit_light_ceiling, ...placed(yawR(0), [x, y, z1]) }));
  for (let x = x0 + 1; x < x1 - 2.5; x += 2.2) for (const [y, a] of [[y0 + 0.6, 0], [y1 - 0.6, Math.PI]]) nodes.push(w.node({ name: 'kit_railing_2m', mesh: kit.kit_railing_2m, ...placed(yawR(a), a ? [x + 2, y, z0] : [x, y, z0]) }));
  if (Z.name === 'hall') for (let x = x0 + 6; x < x1 - 6; x += 1.5) for (let y = -20; y <= 20; y += 8) nodes.push(w.node({ name: 'kit_seat', mesh: kit.kit_seat, ...placed(yawR(Math.PI), [x, y, z0]) }));
  // collision: the floor slab, the walls as boxes (gaps at the doorways), the crates as one box each
  const colBox = (name, c, hh) => { const P = new Prim(); P.box(c, hh, 1); nodes.push(w.node({ name, mesh: w.mesh(name, [{ ...P.toFile(), mat: m.col }]) })); };
  colBox(`col_floor_${Z.name}`, [(x0 + x1) / 2, (y0 + y1) / 2, z0 - 0.25], [X / 2 + 0.6, Y / 2, 0.25]);
  colBox(`col_wall_${Z.name}_y0`, [(x0 + x1) / 2, y0 - 0.2, (z0 + z1) / 2], [X / 2, 0.2, H / 2]);
  colBox(`col_wall_${Z.name}_y1`, [(x0 + x1) / 2, y1 + 0.2, (z0 + z1) / 2], [X / 2, 0.2, H / 2]);
  for (const x of [x0, x1]) {
    const d = doorsHere.find((p) => Math.abs(p[0] - x) < 0.5 && p[2] < z1 - 1);
    const segs = d ? [[y0, d[1] - 1.2], [d[1] + 1.2, y1]] : [[y0, y1]];
    segs.forEach(([ya, yb], i) => { if (yb - ya > 0.01) colBox(`col_wall_${Z.name}_x${x === x0 ? 0 : 1}_${i}`, [x + (x === x0 ? -0.2 : 0.2), (ya + yb) / 2, (z0 + z1) / 2], [0.2, (yb - ya) / 2, H / 2]); });
  }
  for (let i = 0; i < T.length; i++) { const p = [T[i][0], T[i][2], T[i][1]]; colBox(`col_crate_${Z.name}_${i}`, [p[0], p[1], p[2] + 0.5], [0.75, 0.75, 0.5]); }
  // markers and doors
  nodes.push(w.node({ name: `spawn_${Z.name}`, ...placed(yawR(Math.PI), [(x0 + x1) / 2 + Math.min(X / 4, 10), 0, z0]) }));
  for (const [a, b, p] of LINKS) if (a === Z.name) {
    nodes.push(w.node({ name: `link_${a}_${b}`, ...placed(yawR(0), p) }));
    if (b !== 'outside') {
      const P = new Prim(); P.box([0, 0, 1.5], [0.08, 1.2, 1.5], 2); // (a sliding door, its origin on its track: posed by the game)
      nodes.push(w.node({ name: `door_${b}_1`, mesh: w.mesh(`door_${b}_1`, [{ ...P.toFile(), mat: m.door }]), ...placed(yawR(0), [p[0], p[1], z0]) }));
      colBox(`col_door_${b}_1`, [p[0], p[1], z0 + 1.5], [0.1, 1.2, 1.5]);
    }
  }
  nodes.push(w.node({ name: `npc_${Z.name}_clerk`, ...placed(yawR(Math.PI / 2), [x0 + 3, y0 + 3, z0]) }));
  nodes.push(w.node({ name: `light_${Z.name}_main`, ...placed(yawR(0), [(x0 + x1) / 2, 0, z1 - 0.5]), light: { type: 'point', color: [1, 0.9, 0.75], intensity: 800, range: 40 } }));
  w.scene(nodes);
  return w.toGlb();
}
async function stress() {
  const files = [];
  for (const [file, k] of [['exterior_far.glb', 0.6], ['exterior_mid.glb', 2.2], ['exterior_near.glb', 9]]) { const t0 = Date.now(); files.push([file, exterior(k)]); console.log(`  made ${file} in ${Date.now() - t0} ms`); }
  const kw = new GlbWriter({ meshopt: enc }), km = stressMats(kw), kitPrims = kitPieces(kw, km);
  // kit.glb: the originals (the zones carry their own copies, which the game swaps for these by name)
  kw.scene(Object.entries(kitPrims).map(([k, prims], i) => kw.node({ name: k, mesh: kw.mesh(k, prims), translation: [i * 3, 0, 0] })));
  files.push(['kit.glb', kw.toGlb()]);
  for (const Z of ZONES) {
    // (the kit's prims reference materials by index: stressMats makes them in the same order in every file, so they are the zone file's own)
    const t0 = Date.now(); files.push([`zone_${Z.name}.glb`, zone(Z, kitPieces(new GlbWriter(), stressMats(new GlbWriter())))]); console.log(`  made zone_${Z.name}.glb in ${Date.now() - t0} ms`);
  }
  return writeSet('stress', files, { up: 'y', lodM: [2000, 15000] });
}

const t0 = Date.now();
for (const s of SETS.length ? SETS : ['drum', 'ship', 'stress']) { console.log(`${s}:`); await ({ drum, ship, stress }[s])(); }
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s -> ${path.relative(ROOT, OUT)}`);
