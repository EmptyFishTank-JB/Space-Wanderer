// The game's own 3D things, opened as designs: every mesh the game builds in code (the ships, the stations and what
// stands on the ground and in the air, the vehicles, the creatures, the loose objects), each brought into the editor as
// parts you can edit. A copy: editing it changes nothing in the game.
//
// The game keeps these as lists of polygons ({ pts, n (outward; null for a sheet seen both ways), c (color), kind
// ('ext', 'int', 'lamp', 'glass', 'shield'), tag, tex, ... }, in meters) in src/flight/models.js, aerostat.js,
// carrier.js, bastion.js, poi.js, cockpit.js, fauna/*.js, src/ships/latchwing.js and, for the survey ship, the triangles
// src/render/hull3d.js builds from data/ship3d.json. Every one of them is drawn in the same frame (x fore, y to
// starboard, z up: the game's renderer puts a mesh's y along its `r`, the right of its `f`), the frame of the
// proposals, so every point has its Y turned over and every face loop turned round (the editor's frame is right-handed,
// +Y to port): proposal.js's toEditor. A polygon with a normal is first wound to agree with it (the game doesn't always
// list the corners counterclockwise), so a closed shape comes out facing outward.
//
// What each polygon becomes: a face. Plain-colored ones get a plain-color finish (one pixel: the pack's own way), a lamp
// a glowing one (emissive), glass and the energy shield a see-through one; the textured ones keep their finishes (the
// station's plating, the Latchwing's own materials). The faces are gathered into parts by what they are (a tag, the
// kind, the part the game's list names) and by what touches, in groups; a name says what each is. Pure: no DOM.
import { createDesign, addObject, defaultFinishes, slug } from './design.js';
import { PALETTE_CHARS } from './textures.js';
import { validateMesh, meshSize, triangulateFace, faceNormal, faceArea, facePlanarity } from './mesh.js';
import { stationMesh, skiffMesh, beetleMesh, roverMesh, npcMesh, baseMesh, canisterMesh, markerMesh, settlerMesh, kestrelMesh, courserMesh, linnetMesh } from '../flight/models.js';
import { STATION_TYPES, STATION_TYPE_IDS } from '../flight/stationtypes.js';
import { stationTextures, TEX_M, TEX_BASE } from '../flight/stationtex.js';
import { spireMesh, tubeMesh } from '../flight/aerostat.js';
import { carrierMesh, carrierTubeMesh } from '../flight/carrier.js';
import { bastionMesh, BASTION_KINDS } from '../flight/bastion.js';
import { satelliteMesh } from '../flight/poi.js';
import { rockOf } from '../flight/rocks.js';
import { CLASSES } from '../flight/traffic.js';
import { cockpitMesh } from '../flight/cockpit.js';
import { hullOf } from '../ships/index.js';
import { vehicleMesh } from '../vehicles/model.js';
import { MATERIALS as LATCHWING_MATERIALS } from '../ships/data/latchwing.js';
import { vesperMesh } from '../flight/fauna/vesper.js';
import { keelhookMesh } from '../flight/fauna/keelhook.js';
import { knockbellMesh } from '../flight/fauna/knockbell.js';
import { mantaMesh } from '../flight/fauna/manta.js';
import { hookbeetleMesh } from '../flight/fauna/hookbeetle.js';
import { driftbellMesh } from '../flight/fauna/driftbell.js';
import { veilbellMesh } from '../flight/fauna/veilbell.js';
import { glintMesh, glintAdultMesh } from '../flight/fauna/glint.js';
import { setShipModel, shipModel } from '../render/hull3d.js';
import { hash } from '../render/gfx.js';

/** A point between the game's frame and the editor's: Y turned over. */
const flip = (p) => [p[0], -p[1], p[2]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const hex2 = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
const hexOf = (c) => `#${hex2(c[0])}${hex2(c[1])}${hex2(c[2])}`;
const niceName = (s) => { const t = String(s).replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim() || String(s); return t[0].toUpperCase() + t.slice(1); };

// ───── what a polygon is called ─────
const TAGS = {
  slotL: 'Slot lights', slotR: 'Slot lights', chase: 'Tunnel chaser lights', padring: 'Pad borders', padlight: 'Pad lights', approach: 'Approach beacons',
  beacon: 'Beacons', thrust: 'Thruster glow', nav: 'Navigation lights', glow: 'Glow lights', sparkle: 'Sparkle lights', roverTread: 'Tire tread', roverHub: 'Wheel hub',
  beetleArm: 'Suspension arm', beetleCanopy: 'Canopy and frame', roverScreen: 'Screens', roverHeadlight: 'Headlights', beetleKit: 'Payload kit',
};
const TEX_NAMES = { hull: 'Hull plating', face: 'Slot face', trim: 'Slot trim', tunnel: 'Tunnel walls', floor: 'Hangar floors', wall: 'Hangar walls', ceil: 'Ceiling' };
/** A color in a word, for naming lights. */
export function colorWord(c) {
  const [r, g, b] = c.map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (mx < 0.2) return 'dark';
  if (d < 0.12) return mx > 0.75 ? 'white' : 'gray';
  let h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return h < 18 || h >= 340 ? 'red' : h < 40 ? 'orange' : h < 62 ? 'amber' : h < 160 ? 'green' : h < 200 ? 'cyan' : h < 260 ? 'blue' : 'violet';
}
/** The default name of a polygon's part: { group (or null), name }. */
export function defaultLabel(p) {
  const c = p.c || [150, 150, 150];
  if (p.kind === 'lamp') return { group: null, name: `${p.tag === 'nav' ? 'Navigation light' : p.tag && TAGS[p.tag] ? TAGS[p.tag] : 'Lights'}, ${colorWord(c)}` };
  if (p.kind === 'glass') return { group: null, name: 'Glass' };
  if (p.kind === 'shield') return { group: null, name: 'Energy shield' };
  if (p.tag && TAGS[p.tag]) return { group: null, name: TAGS[p.tag] };
  if (p.tex && TEX_NAMES[p.tex]) return { group: null, name: TEX_NAMES[p.tex] };
  return { group: null, name: p.kind === 'int' ? 'Interior' : 'Hull' };
}

// ───── finishes ─────
/** A finish of one plain color (a one-pixel tile, as the pack's are), glowing (a lamp) or see-through (glass). */
function plainFinish(hex, { label, emissive = null, alpha = null } = {}) {
  const f = { label, tileMeters: 1, palette: { '.': hex }, tile: ['.'] };
  if (emissive !== null) f.emissive = emissive;
  if (alpha !== null) f.alpha = alpha;
  return f;
}
const STEPS = [1, 3, 5, 8, 12, 16, 24, 32, 48];
/** At most this many plain colors in a design (the colors rounded to the finest step that fits). */
const MAX_COLORS = 80;
const catOf = (p) => (p.kind === 'lamp' ? 'lamp' : p.kind === 'glass' ? 'glass' : p.kind === 'shield' ? 'shield' : 'color');
/** A texture's average of a block, as a 16×16 finish (≤ 24 colors), laid a tile at `tileMeters`, its colors times `tone`. */
function texFinish(tex, tone, label) {
  const levels = stationTextures()[tex], t = levels[0], N = 16, bw = t.w / N, bh = t.h / N, px = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { const v = t.data[(y * bh + j) * t.w + x * bw + i]; r += v & 255; g += (v >>> 8) & 255; b += (v >>> 16) & 255; n++; }
    px.push([r / n * tone, g / n * tone, b / n * tone]);
  }
  let step = 4, keys;
  for (; step <= 64; step += 4) { keys = new Set(px.map((c) => c.map((v) => Math.round(v / step)).join(','))); if (keys.size <= 24) break; }
  const pal = new Map(), palette = {}, tile = [];
  for (let y = 0; y < N; y++) {
    let row = '';
    for (let x = 0; x < N; x++) {
      const c = px[y * N + x].map((v) => Math.max(0, Math.min(255, Math.round(v / step) * step))), k = c.join(',');
      if (!pal.has(k)) { const ch = PALETTE_CHARS[pal.size]; pal.set(k, ch); palette[ch] = hexOf(c); }
      row += pal.get(k);
    }
    tile.push(row);
  }
  return { label, tileMeters: t.w * TEX_M[tex], palette, tile };
}
const luminance = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;

// ───── polygons to a design ─────
/**
 * A list of the game's polygons as a design: polysToDesign(polys, { name, id, finishes (finishes by id, for polygons
 * that name one: `finish`), labelOf (a polygon's { group, name }), maxParts (how many pieces of one name before they
 * are made one part) }) → { design, report }. Nothing is changed in `polys`.
 */
export function polysToDesign(polys, { name = 'Game asset', id = null, finishes = {}, labelOf = defaultLabel, maxParts = 12, texFinishOf = null } = {}) {
  const warn = [];
  // 1. the faces, in the editor's frame, wound outward
  const faces = [];
  let dropped = 0;
  for (const p of polys) {
    if (!p || !Array.isArray(p.pts)) { dropped++; continue; }
    let pts = p.pts.filter((q) => Array.isArray(q) && q.length === 3 && q.every(Number.isFinite));
    pts = pts.filter((q, i) => { const r = pts[(i + pts.length - 1) % pts.length]; return i === 0 || Math.abs(q[0] - r[0]) + Math.abs(q[1] - r[1]) + Math.abs(q[2] - r[2]) > 1e-9; });
    if (pts.length > 1 && Math.abs(pts[0][0] - pts[pts.length - 1][0]) + Math.abs(pts[0][1] - pts[pts.length - 1][1]) + Math.abs(pts[0][2] - pts[pts.length - 1][2]) <= 1e-9) pts.pop();
    if (pts.length < 3) { dropped++; continue; }
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
    if (Math.hypot(nx, ny, nz) < 1e-12) { dropped++; continue; }
    // the corners counterclockwise seen from outside (the game's frame is left-handed, but the same rule serves it)
    if (Array.isArray(p.n) && p.n.length === 3 && dot3([nx, ny, nz], p.n) < 0) pts = pts.slice().reverse();
    faces.push({ src: p, pts: pts.map(flip).reverse(), label: labelOf(p) });
  }
  // 2. the finishes
  const colors = new Set();
  const cats = (p) => `${catOf(p)}:${(p.c || [150, 150, 150]).map((v) => Math.round(v)).join(',')}`;
  const own = (p) => (p.finish && finishes[p.finish] ? p.finish : p.mat && finishes[p.mat] ? p.mat : null);
  const texOf = (p) => (texFinishOf ? texFinishOf(p) : null);
  for (const f of faces) if (!own(f.src) && !texOf(f.src)) colors.add(cats(f.src));
  let step = STEPS[STEPS.length - 1];
  for (const s of STEPS) { const set = new Set([...colors].map((k) => { const [cat, c] = k.split(':'); return cat + ':' + c.split(',').map((v) => Math.round(v / s)).join(','); })); if (set.size <= MAX_COLORS) { step = s; break; } }
  const out = {};
  const finishOf = (p) => {
    const o = own(p);
    if (o) { out[o] = finishes[o]; return o; }
    const t = texOf(p);
    if (t) { if (!out[t.id]) out[t.id] = t.finish; return t.id; }
    const cat = catOf(p), c = (p.c || [150, 150, 150]).map((v) => Math.max(0, Math.min(255, Math.round(Math.round(v / step) * step))));
    const key = `${cat}_${c.map(hex2).join('')}`;
    if (!out[key]) out[key] = cat === 'lamp' ? plainFinish(hexOf(c), { label: `Lamp ${hexOf(c)}`, emissive: 1 })
      : cat === 'glass' ? plainFinish(hexOf(c), { label: `Glass ${hexOf(c)}`, alpha: 0.3 })
        : cat === 'shield' ? plainFinish(hexOf(c), { label: `Energy shield ${hexOf(c)}`, emissive: 0.6, alpha: 0.35 })
          : plainFinish(hexOf(c), { label: `Color ${hexOf(c)}` });
    return key;
  };
  for (const f of faces) f.finish = finishOf(f.src);

  // 3. parts: the faces of one name, split by what touches
  const eps = 1e-4, keyOf = (q) => `${Math.round(q[0] / eps)},${Math.round(q[1] / eps)},${Math.round(q[2] / eps)}`;
  const byLabel = new Map();
  for (const f of faces) { const k = `${f.label.group ?? ''}\u0001${f.label.name}`; let a = byLabel.get(k); if (!a) byLabel.set(k, (a = { group: f.label.group ?? null, name: f.label.name, faces: [] })); a.faces.push(f); }
  const pieces = [];
  // faces too many and too small to be a part each: by where they are (a grid of 3 × 3 × 4 over their bounds), a part for each zone that has any (one part when there are few)
  const zones = (L, fs, nm) => {
    if (fs.length <= 150) return fs.length ? [{ group: L.group, name: nm, many: false, faces: fs }] : [];
    const mid = (f) => [0, 1, 2].map((k) => f.pts.reduce((t, q) => t + q[k], 0) / f.pts.length);
    const ms = fs.map(mid), lo = [0, 1, 2].map((k) => Math.min(...ms.map((m) => m[k]))), hi = [0, 1, 2].map((k) => Math.max(...ms.map((m) => m[k]))), N = [3, 3, 4];
    const cells = new Map();
    fs.forEach((f, i) => { const k = [0, 1, 2].map((a) => Math.min(N[a] - 1, Math.floor(((ms[i][a] - lo[a]) / ((hi[a] - lo[a]) || 1)) * N[a]))).join(','); let c = cells.get(k); if (!c) cells.set(k, (c = [])); c.push(f); });
    const list = [...cells.values()].sort((a2, b2) => b2.length - a2.length);
    return list.map((c, i) => ({ group: L.group, name: nm, many: list.length > 1, n: i + 1, of: list.length, faces: c }));
  };
  for (const L of byLabel.values()) {
    const up = L.faces.map((_, i) => i), find = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
    const seen = new Map();
    L.faces.forEach((f, i) => { for (const q of f.pts) { const k = keyOf(q), j = seen.get(k); if (j === undefined) seen.set(k, i); else { const a = find(i), b = find(j); if (a !== b) up[Math.max(a, b)] = Math.min(a, b); } } });
    const comps = new Map();
    L.faces.forEach((f, i) => { const r = find(i); let a = comps.get(r); if (!a) comps.set(r, (a = [])); a.push(f); });
    const list = [...comps.values()];
    if (list.length > maxParts) {
      // too many pieces to list: the big ones (a twentieth of the faces or more) stay parts, the small ones are made one
      const total = L.faces.length, big = list.filter((c) => c.length >= Math.max(8, total / 20)).sort((x, y) => y.length - x.length).slice(0, maxParts - 1), rest = list.filter((c) => !big.includes(c)).flat();
      if (big.length) {
        big.forEach((c, i) => pieces.push({ group: L.group, name: L.name, many: true, n: i + 1, of: big.length + 1, faces: c }));
        pieces.push(...zones(L, rest, `${L.name}, small parts`));
      } else pieces.push(...zones(L, L.faces, L.name));
    } else list.forEach((c, i) => pieces.push({ group: L.group, name: L.name, many: list.length > 1, n: i + 1, of: list.length, faces: c }));
  }

  // 4. into the design
  const design = createDesign({ name, id: id || slug(name) });
  design.finishes = { ...defaultFinishes(), ...out };
  const groups = new Map();
  const groupFor = (nm) => { if (!groups.has(nm)) groups.set(nm, addObject(design, { name: nm, solid: true })); return groups.get(nm); };
  let nParts = 0, nFaces = 0;
  for (const pc of pieces) {
    // the part's mesh: corners welded, a face that isn't flat split into triangles
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const f of pc.faces) for (const q of f.pts) for (let k = 0; k < 3; k++) { if (q[k] < lo[k]) lo[k] = q[k]; if (q[k] > hi[k]) hi[k] = q[k]; }
    const c = lo.map((v, k) => Math.round(((v + hi[k]) / 2) * 1e3) / 1e3), size = Math.max(1e-9, hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    const vertices = [], at = new Map(), meshFaces = [];
    const vert = (q) => { const k = keyOf(q); let i = at.get(k); if (i === undefined) { i = vertices.length; at.set(k, i); vertices.push([q[0] - c[0], q[1] - c[1], q[2] - c[2]]); } return i; };
    const own2 = (q) => vertices.push([q[0] - c[0], q[1] - c[1], q[2] - c[2]]) - 1;
    const flat = 5e-7 * size;
    for (const f of pc.faces) {
      const g = f.pts.map(vert);
      const loop = new Set(g).size === g.length ? g : f.pts.map(own2);
      if (faceArea(vertices, loop) <= (1e-6 * size) ** 2) { dropped++; continue; }
      const mk = (l) => ({ loop: l, finish: f.finish });
      if (loop.length === 3 || facePlanarity(vertices, loop) <= flat) meshFaces.push(mk(loop));
      else for (const t of triangulateFace(vertices, loop)) meshFaces.push(mk(t));
    }
    const mesh = { vertices, faces: meshFaces };
    // (a face that still isn't sound is left out, and counted)
    const v = validateMesh(mesh);
    if (!v.ok) {
      const bad = new Set(v.problems.map((s) => /^face (\d+)/.exec(s)).filter(Boolean).map((m) => +m[1]));
      mesh.faces = mesh.faces.filter((_, i) => !bad.has(i));
      dropped += bad.size;
    }
    if (!mesh.faces.length) continue;
    const nm = pc.many ? `${pc.name} ${pc.n}` : pc.name;
    const parent = pc.group ? groupFor(pc.group) : pc.many ? groupFor(pc.name) : null;
    addObject(design, { name: pc.group && pc.many ? `${pc.name} ${pc.n}` : pc.many ? `${pc.name} ${pc.n}` : nm, mesh, transform: { position: c }, parent, solid: !/^(Lights|Lamp|Thruster|Navigation|Beacon|Glow|Sparkle|Pad lights|Approach|Slot lights|Tunnel chaser)/.test(pc.name) });
    nParts++;
    nFaces += mesh.faces.length;
  }
  if (dropped) warn.push(`${dropped} polygon(s) too small or malformed to keep were left out`);
  return { design, report: { parts: nParts, groups: groups.size, faces: nFaces, rooms: 0, finishes: Object.keys(design.finishes).length, dropped, warnings: warn } };
}

// ───── the survey ship: the triangles hull3d.js builds, two to a quad put back together ─────
function surveyPolys(ship3d) {
  const was = shipModel();
  let model;
  try { setShipModel(ship3d); model = shipModel(); } finally { setShipModel(null); if (was) { /* (the page's own model is rebuilt from the same file: nothing to put back) */ } }
  const tris = model.tris, out = [];
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i], u = tris[i + 1];
    const kind = t.kind === 'window' ? 'glass' : t.kind === 'glass' ? 'glass' : t.kind === 'nozzle' ? 'nozzle' : 'ext';
    const base = { n: t.noCull ? null : t.n, c: t.color, kind: kind === 'nozzle' ? 'ext' : kind, part: t.part, role: t.kind, partInfo: model.parts[t.part] };
    // a quad was pushed as (a, b, c) then (a, c, d)
    if (u && u.part === t.part && u.kind === t.kind && u.a === t.a && u.b === t.c) { out.push({ ...base, pts: [t.a, t.b, t.c, u.c] }); i++; } else out.push({ ...base, pts: [t.a, t.b, t.c] });
  }
  return { polys: out, parts: model.parts };
}
const surveyLabel = (p) => {
  const info = p.partInfo || {}, id = String(p.part || ''), nm = info.name || niceName(id.replace(/^[a-z]+:/, ''));
  if (p.kind === 'glass') return { group: id.startsWith('win:') ? 'Windows' : 'Hull', name: id.startsWith('win:') ? nm : `${nm}, glass` };
  if (id.startsWith('hull:')) return { group: 'Hull', name: nm };
  if (p.role === 'nozzle') return { group: 'Drives', name: nm };
  if (p.role === 'radiator') return { group: 'Radiators', name: nm };
  if (p.role === 'gear') return { group: 'Landing gear', name: nm };
  return { group: 'Modules', name: nm };
};

// ───── the pieces drawn inline by the renderer (src/flight/render.js): rocks, boulders, plants, a grazing beast ─────
/** The six shapes of a ring's rocks (render.js rockShapes: an icosahedron pushed in and out), at radius `r` m. */
function rockPolys(shape, r) {
  const t = (1 + Math.sqrt(5)) / 2, nrm = (p) => { const l = Math.hypot(...p); return p.map((v) => v / l); };
  const V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(nrm);
  const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const P = V.map((p, i) => p.map((v) => v * (0.62 + 0.55 * hash(i, shape, 4242)))).map((p, i) => [p[0] * (1 + 0.4 * hash(shape, 9, i)) * r, p[1] * r, p[2] * (0.75 + 0.3 * hash(shape, 7, i)) * r]);
  return F.map(([a, b, c], i) => { const q = [P[a], P[b], P[c]]; return { pts: q, n: outward(q, [0, 0, 0]), c: [150, 140, 128].map((v) => v * (0.8 + 0.1 * (i % 3))), kind: 'ext' }; });
}
function outward(pts, from) {
  const a = pts[0], b = pts[1], c = pts[2], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(...n) || 1;
  n = n.map((x) => x / l);
  const m = [0, 1, 2].map((k) => pts.reduce((s, q) => s + q[k], 0) / pts.length - from[k]);
  return dot3(n, m) < 0 ? n.map((x) => -x) : n;
}
/** A faceted lump (src/flight/rocks.js: the boulder and stone render.js draws, and the wheels and the landing gear stand on), the near level of detail, of the cell `cell`'s seed. */
function boulderPolys(kind, cell) {
  const rk = rockOf(kind, cell, 7, 1234), V = rk.verts, out = rk.hi.map(([a, b, c], f) => {
    const q = [V[a], V[b], V[c]], t = rk.tint[f];
    return { pts: q, n: outward(q, [0, 0, rk.peak * 0.3]), c: [112 * t[0], 104 * t[1], 98 * t[2]], kind: 'ext' };
  });
  out.push({ pts: V.slice(0, rk.N).reverse(), n: [0, 0, -1], c: [90, 84, 78], kind: 'ext' });
  return out;
}
/** A tuft, a shrub or a small tree (render.js: two crossed blades, a crown on the biggest). */
function plantPolys(tree) {
  const s0 = tree ? 5 : 1.2, c = tree ? [70, 110, 60] : [96, 128, 64], out = [];
  for (const b of [0.6, 0.6 + Math.PI / 2]) out.push({ pts: [[Math.cos(b) * s0 * 0.4, Math.sin(b) * s0 * 0.4, 0], [-Math.cos(b) * s0 * 0.4, -Math.sin(b) * s0 * 0.4, 0], [0, 0, s0]], n: null, c, kind: 'ext', tag: 'blade' });
  if (tree) for (let k = 0; k < 3; k++) { const b = (k * 2 * Math.PI) / 3; out.push({ pts: [[0, 0, s0 * 1.3], [Math.cos(b) * s0 * 0.5, Math.sin(b) * s0 * 0.5, s0 * 0.75], [Math.cos(b + 2.1) * s0 * 0.5, Math.sin(b + 2.1) * s0 * 0.5, s0 * 0.75]], n: null, c: [58, 98, 52], kind: 'ext', tag: 'crown' }); }
  return out;
}
/** One beast of a grazing herd, standing, nose along +x (render.js: a body, a head, four legs). */
function beastPolys() {
  const hide = [120, 90, 60], L = 1.4, Wd = 0.55, Hb = 1.6, Ht = 0.8, out = [], dark = (k) => hide.map((v) => v * k);
  const P = (fx, fy, fz) => [fx, fy, fz], T = (pts, c, tag) => out.push({ pts, n: null, c, kind: 'ext', tag });
  T([P(-L, -Wd, Hb), P(L, -Wd, Hb), P(L, Wd, Hb)], hide, 'body'); T([P(-L, -Wd, Hb), P(L, Wd, Hb), P(-L, Wd, Hb)], hide, 'body');
  T([P(-L, -Wd, Ht), P(L, -Wd, Ht), P(L, -Wd, Hb)], dark(0.8), 'body'); T([P(-L, -Wd, Ht), P(L, -Wd, Hb), P(-L, -Wd, Hb)], dark(0.8), 'body');
  T([P(-L, Wd, Ht), P(L, Wd, Ht), P(L, Wd, Hb)], dark(0.8), 'body'); T([P(-L, Wd, Ht), P(L, Wd, Hb), P(-L, Wd, Hb)], dark(0.8), 'body');
  T([P(L, -0.18, Hb + 0.15), P(L + 0.55, 0, Hb), P(L, 0.18, Hb + 0.15)], dark(0.9), 'head'); T([P(L, -0.18, Hb - 0.2), P(L + 0.55, 0, Hb), P(L, 0.18, Hb - 0.2)], dark(0.7), 'head');
  for (const [lx, ly] of [[0.7, 0.25], [0.7, -0.25], [-0.7, 0.25], [-0.7, -0.25]]) T([P(lx, ly, Ht), P(lx + 0.1, ly, Ht), P(lx, ly, 0)], dark(0.6), 'leg');
  return out;
}

// ───── the list ─────
export const GROUPS = ['Ships', 'Stations', 'Vehicles', 'Creatures', 'Objects'];
const ENTRIES = [];
/** A family of assets: one name, the variants it comes in (each { id, label, build(ctx) → { polys, ... } }). */
function family(group, section, id, name, text, from, variants) { ENTRIES.push({ id, group, section, name, text, from, variants: variants.map((v) => ({ ...v, id: `${id}:${v.id}` })) }); }

// ships
family('Ships', 'The survey ship', 'survey', 'Survey ship', 'The long-range survey ship the voyage began in (138 m): its hull parts, windows, nozzles, tines, radiators and gear, as the hull cameras draw it from data/ship3d.json. (Its walked interior is not a mesh: the rooms are in that file as boxes.)', 'data/ship3d.json, src/render/hull3d.js',
  [{ id: 'hull', label: 'Hull and fittings', needs: 'ship3d', build: (ctx) => { const s = surveyPolys(ctx.ship3d); return { polys: s.polys, labelOf: surveyLabel, maxParts: 40 }; } }]);
family('Ships', 'The shipyard\'s ships', 'linnet', 'Linnet', 'The starter dart: swept wings, one engine, a bubble canopy (18 m).', 'src/flight/models.js linnetMesh', [{ id: 'hull', label: 'Hull', build: () => ({ polys: linnetMesh() }) }]);
family('Ships', 'The shipyard\'s ships', 'kestrel', 'Kestrel', 'The armored fighter: shoulder pods, two big cannons, twin engines (38 m).', 'src/flight/models.js kestrelMesh', [{ id: 'hull', label: 'Hull', build: () => ({ polys: kestrelMesh() }) }]);
family('Ships', 'The shipyard\'s ships', 'courser', 'Courser', 'The multi-role wedge: a wide low hull, three engines, four guns (28 m).', 'src/flight/models.js courserMesh', [{ id: 'hull', label: 'Hull', build: () => ({ polys: courserMesh() }) }]);
const latchwing = (fit) => () => {
  const polys = hullOf('latchwing').hullMesh(fit);
  // a part's name from its id ('jaw_lower_rail_3' → 'Jaw lower rail'); names that share a first word (Jaw, Glazing, Collar …) are gathered in a group of it
  const nameOf = (p) => niceName(String(p.src || 'hull').replace(/_\d+(?:_.*)?$/, ''));
  const first = new Map();
  for (const p of polys) { const n = nameOf(p), w = n.split(' ')[0]; if (!first.has(w)) first.set(w, new Set()); first.get(w).add(n); }
  const labelOf = (p) => { const n = nameOf(p), w = n.split(' ')[0]; return first.get(w).size >= 3 && n !== w ? { group: w, name: n } : { group: null, name: n }; };
  return { polys, finishes: LATCHWING_MATERIALS, labelOf, maxParts: 6 };
};
family('Ships', 'The shipyard\'s ships', 'latchwing', 'Latchwing', 'The recovery tender (17 m), its hull as it flies: the blister bridge, the recovery jaw, the two drives, gear down, and what the game adds (its two small lasers, its floodlight, the glow of its drives). The whole proposal, rooms and fittings inside it, is in the Catalog\'s Latchwing; this is the outside, on the game\'s own materials.', 'src/ships/latchwing.js hullMesh',
  [{ id: 'bare', label: 'Utility mounts bare', build: latchwing({}) },
    { id: 'launchers', label: 'Chaff and heat sink launchers', build: latchwing({ util1: 'chaff', util2: 'heatsink' }) },
    { id: 'cells', label: 'Shield cells and ECM', build: latchwing({ util1: 'cells', util2: 'ecm' }) }]);
for (const cls of CLASSES.filter((c) => !hullOf(c.id) && !['kestrel', 'courser', 'linnet'].includes(c.id))) {
  family('Ships', 'Other ships in traffic (the classes)', `npc-${cls.id}`, cls.name, `A ${cls.role}'s hull (${cls.len} m long, ${cls.wid} m wide): the lofted wedge every visiting ship of its class is built from, tinted ${hexOf(cls.tint)}, its thrust glow and its two navigation lights. Wrecks and derelict hulks are these, drawn dark.`, 'src/flight/models.js npcMesh, src/flight/traffic.js', [{ id: 'hull', label: 'Hull', build: () => ({ polys: npcMesh(cls) }) }]);
}
const COCKPIT = { screen: 'lamp', glow: 'lamp', panel: 'ext', frame: 'ext' };
for (const [id, nm] of [['linnet', 'Linnet'], ['kestrel', 'Kestrel'], ['courser', 'Courser'], ['latchwing', 'Latchwing']]) {
  family('Ships', 'Cockpits (the view from the seat; the origin is the pilot\'s eye)', `cockpit-${id}`, `${nm} cockpit`, `The ${nm}'s cockpit as the pilot sees it: canopy frame, console, screens, round the eye.`, 'src/flight/cockpit.js',
    [{ id: 'cockpit', label: 'Cockpit', build: () => ({ polys: cockpitMesh(id).map((p) => ({ ...p, kind: COCKPIT[p.kind] || p.kind })), finishes: id === 'latchwing' ? LATCHWING_MATERIALS : {} }) }]);
}

// stations
for (const type of STATION_TYPE_IDS) {
  const T = STATION_TYPES[type];
  const texCache = new Map();
  const finishFor = (p) => {
    if (!p.tex) return null;
    const tone = Math.max(0.4, Math.min(2, Math.round((luminance(p.c) / luminance(TEX_BASE[p.tex])) * 10) / 10)), id = `${p.tex}_${Math.round(tone * 10)}`;
    if (!texCache.has(id)) texCache.set(id, { id, finish: texFinish(p.tex, tone, `${TEX_NAMES[p.tex]} (tone ${tone})`) });
    return texCache.get(id);
  };
  const label = (p) => {
    if (p.extra) { const d = defaultLabel(p); return { group: 'Outer structure', name: d.name === 'Hull' || p.tex ? 'Structure' : d.name }; }
    if (p.tag === 'padring' || p.tag === 'padlight') return { group: 'Hangar pads', name: p.tag === 'padring' ? 'Pad borders' : 'Pad lights' };
    const d = defaultLabel(p);
    return p.inner || p.both ? { group: 'Slot, tunnel and hangar', name: d.name } : d;
  };
  family('Stations', 'Kinds of station (every one is the drum with its slot, tunnel and hangar, and what its kind builds round it)', `station-${type}`, T.name, `${T.text} The drum is 1,100 m long and 1,800 m across; what the kind builds round it reaches ${T.reach} km.${type === 'rock' ? ' The frontier\'s asteroid outposts are this kind (and the patchwork).' : type === 'patchwork' ? ' Frontier outposts are this kind (or the asteroid base).' : ''}`, 'src/flight/models.js stationMesh, stationtypes.js, stationtex.js',
    [{ id: 'station', label: T.name, build: () => ({ polys: stationMesh(type), texFinishOf: finishFor, labelOf: label, maxParts: 30 }) }]);
}
family('Stations', 'Aerostats (Mavis 1102\'s stations in its air)', 'spire', 'Sagan Spire', 'The aerostat over Mavis 1102: a ribbed oblate lifting envelope on cables, the banded tower with its ring deck and promenade, four round pads on trussed arms, a ring of gas tanks, the intake funnel (the pads about 290 m across; the whole thing 1.4 km wide and 3 km tall).', 'src/flight/aerostat.js spireMesh',
  [{ id: 'spire', label: 'The spire', build: () => ({ polys: spireMesh().filter((p) => p.tag !== 'far'), maxParts: 30 }) },
    { id: 'tube', label: 'Boarding tube, out to pad 1', build: () => ({ polys: tubeMesh(1, 1), maxParts: 30 }) }]);
family('Stations', 'Aerostats (Mavis 1102\'s stations in its air)', 'carrier', 'Huygens Carrier', 'The catamaran aerostat: a steel-truss flight deck slung between two armored lifting-gas envelopes, outrigger fan pods, five pads, the glassed bridge and the Keel Gallery underneath.', 'src/flight/carrier.js carrierMesh',
  [{ id: 'carrier', label: 'The carrier', build: () => ({ polys: carrierMesh().filter((p) => p.tag !== 'far'), maxParts: 30 }) },
    { id: 'tube', label: 'Boarding tube, out to pad 1', build: () => ({ polys: carrierTubeMesh(1, 1), maxParts: 30 }) }]);
const bastionVariants = [];
for (const size of Object.keys(BASTION_KINDS)) for (const style of ['spire', 'canopy']) for (const [dk, nm] of [[0, 'iris shut'], [1, 'iris open']]) {
  bastionVariants.push({ id: `${size}-${style}-${dk}`, label: `${size === 'base' ? 'Military base' : 'Outpost'}, ${style} tower, ${nm}`, build: () => ({ polys: bastionMesh(dk, size, style), labelOf: (p) => (p.kind === 'shield' ? { group: null, name: 'Energy shield' } : defaultLabel(p)), maxParts: 30 }) });
}
family('Stations', 'The octagon bastion (a fortified ground port)', 'bastion', 'Octagon bastion', 'An eight-sided barrier wall with corner towers and turrets, an energy shield rising in facets to an upper frame with a mechanical iris, and a watch tower. Two sizes (the outpost\'s bulb 300 m across, the base 2 km) and two tower styles, the iris shut or drawn back.', 'src/flight/bastion.js bastionMesh', bastionVariants);
family('Stations', 'Settlements', 'settlement', 'Settlement', 'A ground settlement: an apron with four numbered round pads, three eight-sided domes with lit windows, habitat blocks and tanks, and a control tower with a beacon (an apron 940 m across).', 'src/flight/models.js baseMesh', [{ id: 'base', label: 'Settlement', build: () => ({ polys: baseMesh(), maxParts: 30, byColor: true }) }]);

// vehicles
family('Vehicles', 'Small craft', 'skiff', 'Skiff', 'The survey ship\'s skiff: a flat wedge, a bubble canopy, two thrusters (9 m).', 'src/flight/models.js skiffMesh', [{ id: 'skiff', label: 'Skiff', build: () => ({ polys: skiffMesh(), byColor: true }) }]);
const WHEELS = {};
const beetleLabel = (p) => {
  if (p.wheel) {
    const k = `${p.wheel.center[0]}:${p.wheel.side}`;
    if (!(k in WHEELS)) WHEELS[k] = Object.keys(WHEELS).length + 1;
    return { group: `Wheel ${WHEELS[k]}`, name: p.tag === 'roverHub' ? 'Hub' : p.tag === 'roverTread' ? 'Tread' : 'Tire' };
  }
  if (p.tag === 'beetleArm') return { group: 'Suspension', name: 'Arm' };
  if (p.tag === 'beetleCanopy') return { group: null, name: p.kind === 'glass' ? 'Canopy glass' : 'Canopy and frame' };
  if (p.roverLamp) return { group: null, name: `Lamps, ${p.roverLamp}` };
  return defaultLabel(p);
};
const beetleVars = [];
for (const roof of ['survey', 'worklight']) for (const [kit, kn] of [['empty', 'bare deck'], ['cargo', 'cargo pallet'], ['passenger', 'passenger pod'], ['lab', 'xeno-biology lab']]) {
  beetleVars.push({ id: `${roof}-${kit}`, label: `${roof === 'survey' ? 'Survey mast' : 'Work light'}, ${kn}`, build: () => { Object.keys(WHEELS).forEach((k) => delete WHEELS[k]); return { polys: beetleMesh(roof, kit), labelOf: beetleLabel, maxParts: 8, byColor: true }; } });
}
// the Blender-made hover craft (assets/models/, brought in by tools/model-import.mjs): their polygons as the game draws them, by the part the artist named
const hoverLabel = (p) => { const n = niceName(p.part), m = /^(Thruster|Mount|Skid) (\w+)$/.exec(n); return m ? { group: `${m[1]}s`, name: n } : { group: null, name: n }; };
for (const [id, nm, text] of [['hover-racer', 'Hover racer', 'The twin-hull racer (10.9 m): two hulls and a fuselage between, a canopy, six swiveling thrusters, four skids.'], ['hover-saucer', 'Hover saucer', 'The saucer-hulled speeder (10.7 m): a disc with a canopy and a hub, two hatches, four swiveling thrusters, four skids.'], ['hover-sphere', 'Hover sphere', 'The sphere pod (3.8 m long, 5.8 m across its thrusters): a one-seat ball with a faceted canopy, nine swiveling thrusters, its skids.']]) {
  family('Vehicles', 'Hover craft (from Blender: assets/models)', id, nm, `${text} Drawn in the race; the thrusters swivel with the steering.`, `assets/models/${id}/ (src/vehicles/model.js)`,
    [{ id: 'full', label: 'Full model', build: () => ({ polys: vehicleMesh(id, 0), labelOf: hoverLabel, maxParts: 4 }) },
      { id: 'light', label: 'Light model (the rivals\')', build: () => ({ polys: vehicleMesh(id, 1), labelOf: hoverLabel, maxParts: 4 }) }]);
}
family('Vehicles', 'Rovers', 'beetle', 'Trailglass Beetle', 'The six-wheeled rover (about 7 m long): canopy with its hinge, roof hardpoint (a survey mast or a work light), six independent wheel stations with trailing arms, headlights and floods, the driver\'s bucket and controls, and a kit on the rear deck.', 'src/flight/models.js beetleMesh', beetleVars);
family('Vehicles', 'Rovers', 'rover', 'Trailglass rover, standard body', 'The earlier body of the same rover (kept in the code; the Beetle is the one the game drives).', 'src/flight/models.js roverMesh',
  ['survey', 'worklight'].map((u) => ({ id: u, label: u === 'survey' ? 'Survey mast' : 'Work light', build: () => { Object.keys(WHEELS).forEach((k) => delete WHEELS[k]); return { polys: roverMesh(u, 'standard'), labelOf: beetleLabel, maxParts: 8, byColor: true }; } })));

// creatures
const FRAMES = [[0, 'wings level'], [6, 'quarter beat'], [12, 'half beat'], [18, 'three-quarter beat']];
const cycle = (fn, frames = FRAMES) => frames.map(([f, nm]) => ({ id: `f${f}`, label: `${nm} (frame ${f})`, build: () => ({ polys: fn(f), maxParts: 24, byColor: true }) }));
family('Creatures', 'Mavis 1102\'s fauna', 'vesper', 'Vesper Ray', 'A 9 m flyer of the main cloud deck: two crescent lift bladders over veined sails, a spiny body, filter combs and rudder sails. In pods of three to seven.', 'src/flight/fauna/vesper.js', cycle(vesperMesh));
family('Creatures', 'Mavis 1102\'s fauna', 'keelhook', 'Keelhook', 'A 3 m armored swimmer of the storm: golden wave fins, two great curved claws, rows of hooked grappling feet. It grips hulls.', 'src/flight/fauna/keelhook.js', cycle(keelhookMesh, [[0, 'claws half open'], [6, 'claws most closed'], [12, 'claws half open, fins turned'], [18, 'claws widest']]));
family('Creatures', 'Mavis 1102\'s fauna', 'knockbell', 'Knockbell', 'A 4 m bell of the lower clouds: tiers of resonant vanes on a stem, a forked crown, a weight hanging under it. Shut it is a green pinecone; open, a stack of mushroom caps.', 'src/flight/fauna/knockbell.js', cycle(knockbellMesh, [[0, 'shut, diving'], [12, 'half open'], [23, 'open, feeding']]));
family('Creatures', 'Mavis 1102\'s fauna', 'glint-adult', 'Aero-glint (adult)', 'A bell 56 m across like a jellyfish\'s, pale and glittering along its ribs, pulsing slowly, its filaments trailing far below. The origin is in the cap.', 'src/flight/fauna/glint.js glintAdultMesh', cycle(glintAdultMesh));
family('Creatures', 'Mavis 1102\'s fauna', 'glint', 'Aero-glint spawn', 'A newborn speck: 15 to 30 cm, released by the hundreds. (The game draws them as points; this is the shape of the hologram.)', 'src/flight/fauna/glint.js glintMesh', [{ id: 'spawn', label: 'Spawn', build: () => ({ polys: glintMesh(), maxParts: 24, byColor: true }) }]);
family('Creatures', 'Shapes kept in the code for more fauna', 'manta', 'Manta-like flyer', 'A 9 m manta: a broad flat wing of a body, dusky violet above and pale beneath, cephalic lobes, a whip of a tail, rows of soft lights. Made before the Vesper Ray\'s sheet was found; kept.', 'src/flight/fauna/manta.js', cycle(mantaMesh));
family('Creatures', 'Shapes kept in the code for more fauna', 'hookbeetle', 'Hook beetle', 'A hooked beetle, its limbs opening and closing as it grips.', 'src/flight/fauna/hookbeetle.js', cycle(hookbeetleMesh, [[0, 'limbs half open'], [6, 'limbs open'], [12, 'limbs half open, returning'], [18, 'limbs closed']]));
family('Creatures', 'Shapes kept in the code for more fauna', 'driftbell', 'Drifting bell', 'A jellyfish-like bell 4 m across, its skirt drawing in as it pulses.', 'src/flight/fauna/driftbell.js', cycle(driftbellMesh, [[0, 'skirt half drawn'], [6, 'skirt drawn in'], [12, 'skirt half drawn, opening'], [18, 'skirt open']]));
family('Creatures', 'Shapes kept in the code for more fauna', 'veilbell', 'Great veil bell', 'A great ribbed bell with a veil of filaments, pulsing.', 'src/flight/fauna/veilbell.js', cycle(veilbellMesh, [[0, 'half drawn'], [6, 'drawn in'], [12, 'half drawn, opening'], [18, 'open']]));

// objects
family('Objects', 'Things drifting and standing about', 'canister', 'Cargo canister', 'The drifting cargo canister (also an escape pod and a salvage mission\'s goal): an orange box with bands and a blinking beacon.', 'src/flight/models.js canisterMesh', [{ id: 'canister', label: 'Canister', build: () => ({ polys: canisterMesh(), byColor: true }) }]);
family('Objects', 'Things drifting and standing about', 'marker', 'Core-sample marker', 'The marker for a sample site: a mast with a green beacon, a ring on the ground 60 m across.', 'src/flight/models.js markerMesh', [{ id: 'marker', label: 'Marker', build: () => ({ polys: markerMesh(), byColor: true }) }]);
family('Objects', 'Things drifting and standing about', 'satellite', 'Survey satellite', 'A foil-wrapped body, two solar wings, a dish and a mast (a point of interest round a world).', 'src/flight/poi.js satelliteMesh', [{ id: 'satellite', label: 'Satellite', build: () => ({ polys: satelliteMesh(), byColor: true }) }]);
family('Objects', 'Things drifting and standing about', 'settler', 'Settler in a suit', 'A suited figure out on a settlement\'s apron (1.85 m, a beacon on a whip), mid-stride.', 'src/flight/models.js settlerMesh',
  [[0, 'standing'], [1, 'a leg forward'], [2, 'together'], [3, 'the other leg']].map(([f, nm]) => ({ id: `f${f}`, label: nm, build: () => ({ polys: settlerMesh(undefined, f), byColor: true }) })));
family('Objects', 'Rocks, plants and animals on the ground', 'ring-rock', 'Ring rock', 'The six shapes of a ring\'s or a belt\'s rocks: an icosahedron pushed in and out. The game scales each to its own size (meters to kilometers); here 20 m across.', 'src/flight/render.js rockShapes',
  [0, 1, 2, 3, 4, 5].map((s) => ({ id: `s${s}`, label: `Shape ${s + 1}`, build: () => ({ polys: rockPolys(s, 10) }) })));
family('Objects', 'Rocks, plants and animals on the ground', 'boulder', 'Boulder and stone', 'A faceted lump of the ground detail, sunk a little, each its own shape from its place (src/flight/rocks.js: five to eight sides, a ring of shoulders, a crown; a boulder is 2 to 11 m across its foot, a stone 0.2 to 0.8 m). Three boulders and a stone, the near level of detail (from afar the game draws just the feet and the crown).', 'src/flight/rocks.js, render.js ground detail',
  [{ id: 'boulder', label: 'Boulder', build: () => ({ polys: boulderPolys('boulder', 2) }) }, { id: 'boulder2', label: 'Boulder 2', build: () => ({ polys: boulderPolys('boulder', 5) }) }, { id: 'boulder3', label: 'Boulder 3', build: () => ({ polys: boulderPolys('boulder', 9) }) }, { id: 'stone', label: 'Stone', build: () => ({ polys: boulderPolys('stone', 3) }) }]);
family('Objects', 'Rocks, plants and animals on the ground', 'plant', 'Plant', 'The ground detail of a living world: a tuft of two crossed blades, and a small tree with a crown.', 'src/flight/render.js ground detail',
  [{ id: 'tuft', label: 'Tuft', build: () => ({ polys: plantPolys(false) }) }, { id: 'tree', label: 'Tree', build: () => ({ polys: plantPolys(true) }) }]);
family('Objects', 'Rocks, plants and animals on the ground', 'beast', 'Grazing beast', 'One animal of a grazing herd (3 m long): a body, a head, four legs; the game walks them in circles.', 'src/flight/render.js ground detail', [{ id: 'beast', label: 'Beast', build: () => ({ polys: beastPolys(), byColor: true }) }]);

/** Every family, in order: [{ id, group, section, name, text, from, variants: [{ id, label, needs?, build }] }]. */
export const gameAssets = () => ENTRIES;
/** Every variant of every family, flat: [{ id, family, group, name (with the variant), ... }]. */
export function allVariants() {
  return ENTRIES.flatMap((e) => e.variants.map((v) => ({ ...v, family: e.id, group: e.group, section: e.section, name: e.variants.length > 1 ? `${e.name}: ${v.label}` : e.name, text: e.text, from: e.from })));
}
/**
 * One variant opened as a design: buildAsset(variant, ctx) → { ok, design, report } or { ok: false, reason }. ctx gives
 * what the game reads from files ({ ship3d: data/ship3d.json, parsed }).
 */
export function buildAsset(variant, ctx = {}) {
  try {
    if (variant.needs && !ctx[variant.needs]) return { ok: false, reason: `needs ${variant.needs === 'ship3d' ? 'data/ship3d.json' : variant.needs}` };
    const b = variant.build(ctx);
    const v = variant.name || variant.label;
    const base = b.labelOf || defaultLabel;
    // (a creature or a vehicle has no named pieces: its bodywork is split by color, so its fins, claws and trim are parts)
    const labelOf = b.byColor ? (p) => { const l = base(p); return l.name === 'Hull' && !l.group ? { group: null, name: `Body, ${colorWord(p.c || [150, 150, 150])}` } : l; } : base;
    const r = polysToDesign(b.polys, { name: v, id: slug(variant.id), finishes: b.finishes || {}, labelOf, maxParts: b.maxParts ?? 12, texFinishOf: b.texFinishOf || null });
    r.design.gameAsset = { id: variant.id, from: variant.from || null };
    if (!r.design.objects.some((o) => o.mesh)) return { ok: false, reason: 'it came out empty' };
    return { ok: true, design: r.design, report: r.report, source: b.polys };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}
