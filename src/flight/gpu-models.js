// The flight's 3D models on the graphics card (the RENDERER row's GPU: src/render/gpu/): what its shader reads. Pure, so
// it's tested in Node: the shader is gpu-models-glsl.js's, the WebGL2 calls gpu-models-draw.js's, and render-post.js hands
// the ships, the stations and the ring's rocks over in one pass (sceneOnCard) and draws what the card can't, as ever.
//
// The processor draws a model polygon by polygon, each lit in JavaScript (render.js model, station, rocks) and rasterized
// flat or with a texture. The card draws the same meshes (the same points, normals, colors, kinds and tags: models.js, the
// built hulls of src/ships/, the survey ship's triangles, the rocks' icosahedra), each polygon's numbers kept in a table
// (a poly record), each model's numbers (where the eye is in its frame, where the star is, the light, the thrust, the pad
// it's cleared to...) in an instance record. Both are uploaded once (a mesh) or each frame (instances only); the vertex
// shader lights each polygon exactly as the processor does, the fragment shader tests it against the picture drawn so far,
// and all the models go in ONE pass over the picture's box (the GPU frame: src/render/gpu/frame.js).
//
// Resolution: nothing here knows 320 x 180. The view is { W, H, FOCAL } from the raster (render scale 1x, 1.5x, 2x,
// and the higher output sizes to come); textures are read by the texel as the processor reads them (nearest: the look),
// with a switch for filtered sampling (GpuModels.filtered) for when textures come with more texels than the pixels
// they cover.
import { gcThrust } from './gc-fx.js';
import { SKY } from './skylight.js';
import { isSpeedMesh, speedMeshOf } from './speedermesh.js';
import { v3, rotate, stationFrame, STATION, inDrum } from './world3d.js';
import { oceanStationMesh } from './oceanmesh.js';
import { wpBeaconMesh } from './wpbeacon.js';
import { TEX_M, stationTextures } from './stationtex.js';
import { beetleStance } from './beetle-suspension.js';
import { hullOf, HULLS } from '../ships/index.js';
import { TrackStore, TRACK_MESHES, planTrack } from './gpu-track.js';
import { turnMatrix, turned, turnAbout, gearPose, gearPoint, gearDir } from '../vehicles/model.js';
import { posePoly, groupMoves } from '../vehicles/cockpit.js';
import { hullPosePoly, hullGroupMoves } from '../vehicles/boarding.js';
import { NEAR } from '../walk/raster.js';
import { faunaFade, SPECIES, KNOCKBELL } from './fauna.js';
import { skinEntry, gpuSkinEntry, skinLod, writeSkin, packSkin, skinAt, skinFloats, SKIN } from './gpu-skin.js';
import { beastMesh } from './gpu-last.js';
import { stationParts, preloadStation, stationPrefetchParts } from './drumhd.js';
import { beetleMeshOf, beetlePosed } from '../vehicles/trailglass-draw.js';
import { applyAffine, applyAffineN } from '../vehicles/trailglass.js'; // (the Trailglass Beetle, the user's Blender rover: its levels, its glass and cabin, its moving parts)
import { glbOfModel, glbFrame } from '../models/glb/view.js'; // (a set of .glb files: src/models/glb/, docs/engine/glb-loader.md)
import { hdMeshOf } from '../models/index.js'; // (the Blender-built models: ?models=hd, the default; the hand-coded meshes below stay as the fallback)

// ───────── what the processor and the card share ─────────
/**
 * The light and the thresholds model() and station() in render.js work by, and the shader's text is made from the same
 * numbers (gpu-models-glsl.js): one set, so they can't drift.
 */
export const LIGHT = {
  sunDark: 0.15, // a dark (derelict) model's share of the star's light, when it doesn't say
  ambSpace: 0.14, ambHangar: 0.42, // the light that's everywhere: in space, and in the hangar's floodlit air
  darkHull: 0.4, // a derelict's hull scorched to this share
  closeM: 450, // a built hull's texels from this near (m)
  glassBase: 0.5, glassSun: 0.5, // a hull's glass: what it gives back of the light and the surroundings
  stationFront: 0.34, stationSide: 0.14, stationFlood: 0.8, stationGlass: 0.6, // the drum's own faces: the front floodlit round the slot
  hangarWall: 0.82, hangarFloor: 1.05, hangarWallNx: 0.7, // the hangar's own floodlights: an end wall a shade darker
  rockAmb: 0.07, rockLit: 0.95, // a ring's rocks: the least light, and the star's share
  texMax: 2, // a station's texture shade, at most
  lightedFront: 1, // (the front face: its x beyond L/2 - 1)
  windowC: [255, 210, 150], // the survey ship's lit windows
  nozzleCold: 0.4, nozzleHot: [170, 200, 255], nozzleOn: 0.05,
  glassDark: [40, 70, 90], glassLit: [160, 200, 230],
  padOn: [90, 210, 255], padOff: [50, 130, 170], padLight: [120, 230, 255], padDim: [30, 70, 90],
  derelictBeacon: [150, 30, 20], derelictDead: [14, 14, 16],
};

/** The kinds of a polygon, as the table carries them. */
export const KIND = { ext: 0, int: 1, lamp: 2, glass: 3, shield: 4, window: 5, nozzle: 6, other: 7 };
/** The tags the lamps are animated by, as the table carries them (0: none). */
export const TAG = { nav: 1, beacon: 2, thrust: 3, glow: 4, sparkle: 5, padring: 6, padlight: 7, roverHeadlight: 8, slotL: 9, slotR: 10, chase: 11, approach: 12, screen: 13, btsw: 14 };
/** How an instance is lit: a model (models.js polygons), the survey ship's triangles, a station's drum, a ring's rock. */
export const MODE = { model: 0, ship: 1, station: 2, rock: 3, herd: 4 }; // (herd, GPU stage 5g: a grazing beast, its hide in the instance's tint, lit on either face by |n . L| as render.js detail's face())
/** A polygon's flags (bits of its record's flags). */
export const FLAG = { CULL: 1, HASN: 2, GEAR: 4, FINE: 8, FAR: 16, INNER: 32, BOTH: 64, EXTRA: 128, SPIN: 256, EXTTEX: 512, WHEEL: 1024, TWO: 2048, SKIN: 4096, SMOOTH: 8192, XF: 16384, GLB: 32768 }; // (GLB: a .glb's face, src/models/glb/record.js: its normal and plane from the vertex, one record a material) // (XF: a part of the Beetle, posed by the map in its instance's row of the xf table; SMOOTH: a built hull's face shaded by its vertex normals, in the record's last texels; TWO: the face is turned toward the eye before it is lit: a cockpit's panels and glass, GPU stage 5g)
/** Texels of a poly record, of an instance record; floats of a vertex; the row width of every table texture. */
export const PT = 11, IT = 13, VERT = 7, ROW = 1024; // (IT 13: the gravity drive's texel, gc-fx.js: its field shell, the collapse's ripple, the nozzles' heat, the hull's length)
/**
 * A posed creature's block in the skin texture (gpu-skin.js, the vertex shader's F_SKIN): texels of four floats; the bones' matrices (3 texels a bone, rows of the 3x3 and the offset, at most 16 bones),
 * the morph channels' weights from chanAt (up to 60 floats), the glow's brightness at glowAt.
 */
export const SKIN_BLOCK = { texels: 64, boneTexels: 48, chanAt: 48, glowAt: 63, maxBones: 16, maxChannels: 60 };
/** Most groups of moving parts a mesh keeps apart (their bit in an instance's mask), at most 24 (a float's bits). */
export const GROUPS = 24;

const KIND_OF = (k) => (k in KIND ? KIND[k] : KIND.other);
const TAU = Math.PI * 2;

/** The rows of the xf table: instances a picture whose moving parts the card poses (the Beetle's rigs and the herds' animals). */
export const XF_ROWS = 232;

// ───────── textures: one atlas, nearest ─────────
/**
 * Every texture the models use (their texels as the processor reads them: Uint32Array of RGBA bytes, wrap or clamp) in one
 * atlas texture, a rectangle each, found again by the index it was given; a station's levels of one texture are given
 * consecutive indices (the shader picks one by distance). `rects` is the table the shader reads (x, y, w, h; wrap).
 */
/** The side of the models' texture atlas (RGBA8: 256 MB of card memory at 8192; a card whose textures are smaller is not one for the built drum's 4096 hull atlas). */
export const ATLAS_SIZE = 8192;
/**
 * The atlas side for a card: ATLAS_SIZE, halved until the card's MAX_TEXTURE_SIZE holds it, and 4096 (64 MB) on a machine the browser says has 2 GB or less. (gpu-models-draw.js then halves it
 * again where the card cannot allocate it, GL_OUT_OF_MEMORY.) At 4096 the built drum's 4096 hull atlas and its mips cannot all fit: the textures that do not are left out and the drum
 * is drawn with its plain colors, never a freeze. ?atlas=2048|4096|8192 asks for one (a test).
 */
export function atlasSizeFor(maxTexture, memoryGB = 0, search = '') {
  const m = /[?&]atlas=(2048|4096|8192)\b/.exec(search || '');
  let n = m ? Number(m[1]) : ATLAS_SIZE;
  while (n > 2048 && n > (maxTexture || 0)) n >>= 1;
  if (!m && memoryGB > 0 && memoryGB <= 2 && n > 4096) n = 4096;
  return n;
}
/** Palettes the index atlas's table holds (a row each, 256 colors): textures past this many palettes go into the atlas as words. */
export const PAL_ROWS = 64;
export class TexAtlas {
  constructor(size = 2048) {
    this.size = size;
    this.entries = []; this.byTex = new Map();
    this.x = 0; this.y = 0; this.rowH = 0; // the shelf being filled
    this.pending = []; // entries not sent to the card yet
    this.full = false;
    // the index atlas (docs/engine/memory.md): a texture kept as palette indices (hdm.js indexedTexture: the built models' baked atlases) has its indices in a second
    // atlas of bytes, its palette a row of a table, the same colors read for a quarter of the memory. Off until the card's pass says it has them (gpu-models-draw.js).
    this.indexed = false;
    this.ix = { x: 0, y: 0, rowH: 0 }; this.pals = new Map(); this.palPending = [];
  }
  /** A shelf place w x h in the index atlas, or null where it is full. */
  allocIndex(w, h) {
    const S = this.ix;
    if (w > this.size) return null;
    if (S.x + w > this.size) { S.x = 0; S.y += S.rowH; S.rowH = 0; }
    if (S.y + h > this.size) return null;
    const at = [S.x, S.y]; S.x += w; S.rowH = Math.max(S.rowH, h);
    return at;
  }
  /** A palette's row in the table (added if new; the same array, the same row), or -1 where the table is full. */
  palRow(pal) {
    let r = this.pals.get(pal);
    if (r !== undefined) return r;
    if (this.pals.size >= PAL_ROWS) return -1;
    r = this.pals.size; this.pals.set(pal, r); this.palPending.push({ row: r, pal });
    return r;
  }
  /** A texture's index (added if new), or -1 where the atlas is full. */
  add(tex) {
    let i = this.byTex.get(tex);
    if (i !== undefined) return i;
    const { w, h } = tex;
    if (this.indexed && tex.idx && tex.pal && !tex.live) {
      // (kept as indices: its place in the index atlas and its palette's row; where either is full, it goes in as words below)
      const pr = this.palRow(tex.pal), at = pr >= 0 ? this.allocIndex(w, h) : null;
      if (at) {
        i = this.entries.length;
        const e = { x: at[0], y: at[1], w, h, wrap: tex.wrap ? 1 : 0, tex, rev: 0, indexed: true, pal: pr };
        this.entries.push(e); this.byTex.set(tex, i); this.pending.push(e);
        return i;
      }
    }
    if (this.x + w > this.size) { this.x = 0; this.y += this.rowH; this.rowH = 0; }
    if (this.y + h > this.size) { this.full = true; return -1; }
    i = this.entries.length;
    const e = { x: this.x, y: this.y, w, h, wrap: tex.wrap ? 1 : 0, tex, rev: tex.rev | 0 }; // (rev: a live texture's number when it was sent: a cockpit's screens, drawn again every frame, move it)
    this.entries.push(e); this.byTex.set(tex, i); this.pending.push(e);
    this.x += w; this.rowH = Math.max(this.rowH, h);
    return i;
  }
  /** A set of levels (a texture and its smaller copies): the first's index, the others' following. -1 if any didn't fit. */
  addSet(levels) {
    const had = this.byTex.get(levels);
    if (had !== undefined) return had;
    // (consecutive: the levels' entries are made one after another, so the shader's level is the first's index and more)
    const first = this.entries.length;
    for (const t of levels) if (this.add(t) < 0) return -1;
    this.byTex.set(levels, first);
    return first;
  }
  /** The rectangle table, two texels an entry: x, y, w, h; wrap. */
  rects() {
    const r = new Float32Array(this.entries.length * 8 || 8);
    this.entries.forEach((e, i) => { r.set([e.x, e.y, e.w, e.h, e.wrap, 0, e.indexed ? e.pal + 1 : 0, 0], i * 8); }); // (the second texel's z: an indexed entry's palette row, plus one; 0 for words in the atlas)
    return r;
  }
}

// ───────── meshes: baked once ─────────
const tmpN = (a, b, c) => {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
};
/** The survey ship's triangles (hull3d.js shipModel().tris), as polygons of a mesh. */
export function shipPolys(M) {
  return M.tris.map((t) => ({ pts: [t.a, t.b, t.c], n: t.n, c: t.color, kind: t.kind, cull: t.m, noCull: !!t.noCull, gear: t.kind === 'gear' }));
}
/** A ring rock's shape (render.js rockShapes: { v, f }) as polygons, each face's normal turned outward from the middle. */
export function rockPolys(sh) {
  return sh.f.map(([a, b, c]) => {
    const A = sh.v[a], B = sh.v[b], C = sh.v[c];
    let n = tmpN(A, B, C);
    if (n[0] * A[0] + n[1] * A[1] + n[2] * A[2] < 0) n = [-n[0], -n[1], -n[2]];
    return { pts: [A, B, C], n, c: [255, 255, 255], kind: 'ext' };
  });
}

/** writeRecord's numbers on their way into the record (doubles, as an array's were: out.set rounds them to float32 the same way). */
const REC = new Float64Array(44);
/** One polygon's poly record (PT texels of four floats), written into out at floats off. */
function writeRecord(p, o, out, off, group, noXf = false) {
  let fl = 0;
  const xf = p.xf && !noXf ? p.xf : 0; // (the Beetle's part number: the card poses the polygon by its map; a polygon posed by the processor does not carry it)
  if (xf) fl |= FLAG.XF;
  const n = p.n || [0, 0, 1], cull = p.cull || p.pts[0], tex = p.tex;
  const ext = p.kind === 'ext';
  if (p.n && !p.noCull) fl |= FLAG.CULL;
  if (p.n) fl |= FLAG.HASN;
  if (p.gear) fl |= FLAG.GEAR;
  if (p.fine) fl |= FLAG.FINE;
  if (p.tag === 'far') fl |= FLAG.FAR;
  if (p.inner) fl |= FLAG.INNER;
  if (p.both) fl |= FLAG.BOTH;
  if (p.extra) fl |= FLAG.EXTRA;
  if (p.spin) fl |= FLAG.SPIN;
  if (p.wheel) fl |= FLAG.WHEEL;
  if (p.two) fl |= FLAG.TWO;
  if (tex && ext && typeof tex === 'object') fl |= FLAG.EXTTEX;
  // the texture: a hull's own (one level), a station's by name (all its levels), the shield's lattice
  let texIdx = -1, levels = 1;
  const uv = p.uvs || p.uv;
  if (tex && uv) {
    if (typeof tex === 'string') { const L = o.stationTex[tex]; texIdx = o.atlas.addSet(L); levels = L.length; }
    else if ((ext || p.kind === 'int') && tex.mips && tex.mips.length > 1) { texIdx = o.atlas.addSet(tex.mips); levels = tex.mips.length; } // (a built hull's atlas and its smaller copies: the card picks the level per pixel)
    else if ((ext || p.kind === 'shield')) texIdx = o.atlas.add(tex);
  }
  const vn = p.vn;
  if (vn && p.pts.length === 3) fl |= FLAG.SMOOTH;
  const ln = p.ln || p.n || [0, 0, 1], sp = p.spin;
  const r = REC; // (one record's 44 numbers, written into a buffer kept for it: not an array made a polygon, docs/engine/cpu-frame.md)
  r[0] = n[0];
  r[1] = n[1];
  r[2] = n[2];
  r[3] = p.n ? 1 : 0;
  r[4] = cull[0];
  r[5] = cull[1];
  r[6] = cull[2];
  r[7] = KIND_OF(p.kind);
  r[8] = p.c[0];
  r[9] = p.c[1];
  r[10] = p.c[2];
  r[11] = p.tag && TAG[p.tag] ? TAG[p.tag] : 0;
  r[12] = ln[0];
  r[13] = ln[1];
  r[14] = ln[2];
  r[15] = p.sh || 1;
  r[16] = p.cen ? p.cen[0] : 0;
  r[17] = p.cen ? p.cen[1] : 0;
  r[18] = p.cen ? p.cen[2] : 0;
  r[19] = p.rad || 0;
  r[20] = sp ? sp.c[0] : 0;
  r[21] = sp ? sp.c[1] : 0;
  r[22] = sp ? sp.c[2] : 0;
  r[23] = sp ? sp.w : 0;
  r[24] = sp ? sp.ax[0] : 0;
  r[25] = sp ? sp.ax[1] : 0;
  r[26] = sp ? sp.ax[2] : 0;
  r[27] = fl;
  r[28] = texIdx;
  r[29] = levels;
  r[30] = p.tone || 0;
  r[31] = (p.i || 0) + 4096 * ((p.pad != null ? p.pad : -1) + 1);
  r[32] = typeof tex === 'string' ? TEX_M[tex] : (tex && tex.texM) || 0;
  r[33] = group;
  r[34] = xf || (texIdx >= 0 ? uv[0][0] : 0); // (an XF polygon has no texture: the texel origin's slot holds its part number) // (the texel origin: the polygon's first corner, so the shader interpolates small numbers and adds it back)
  r[35] = texIdx >= 0 ? uv[0][1] : 0;
  // a wheel (the rover's): its middle, how it's steered (1: the front axle's own angle, 2: from its place by wheelAngle), where
  r[36] = p.wheel ? p.wheel.center[0] : 0;
  r[37] = p.wheel ? p.wheel.center[1] : 0;
  r[38] = p.wheel ? p.wheel.center[2] : 0;
  r[39] = p.wheel ? (p.wheel.dx != null ? 2 : p.wheel.steer ? 1 : 0) + (p.wheel.nospin ? 4 : 0) : 0; // (+4: the part is steered but does not roll: the Beetle's knuckle)
  r[40] = p.wheel && p.wheel.dx != null ? p.wheel.dx : 0;
  r[41] = p.wheel ? p.wheel.side || 0 : 0;
  r[42] = p.wheel ? p.wheel.halfTrack ?? beetleStance.halfTrack : 0;
  r[43] = p.wheel ? p.wheel.L ?? beetleStance.axles[2] - beetleStance.axles[1] : 0;
  if (vn && p.pts.length === 3) {
    // (the vertex normals, octahedral, two floats each, in the texels a wheel and a posed creature use; a face with them is a triangle: its corners are the vertices 0, 1, 2 of its draw)
    const e = vn.map(octEncode);
    r[36] = e[0][0]; r[37] = e[0][1]; r[38] = e[1][0]; r[39] = e[1][1]; r[40] = e[2][0]; r[41] = e[2][1]; r[42] = 0; r[43] = 0;
  }
  out.set(r, off);
}
/** A unit vector as two numbers in -1..1 (octahedral), the shader's octDecode undoes it. */
export function octEncode(n) {
  const l = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]) || 1;
  let x = n[0] / l, y = n[1] / l;
  if (n[2] < 0) { const ox = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1), oy = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = ox; y = oy; }
  return [x, y];
}
/** A polygon's triangles, a fan from its first point: [[[x, y, z, u, v] x 3]...] (the processor's raster fans a polygon the same way). */
export function trianglesOf(p) {
  const uv = p.uvs || p.uv, bk = p.bk, out = [];
  // (bk: a baked-light polygon's three words a corner, src/vehicles/beetle-bake.js: carried as the vertex's 6th to 8th numbers, written by writeVerts of a static mesh only)
  const V = (j) => { const q = p.pts[j], t = uv ? uv[j] : null; return bk ? [q[0], q[1], q[2], t ? t[0] : 0, t ? t[1] : 0, bk[3 * j], bk[3 * j + 1], bk[3 * j + 2]] : [q[0], q[1], q[2], t ? t[0] : 0, t ? t[1] : 0]; };
  for (let i = 1; i + 1 < p.pts.length; i++) out.push([V(0), V(i), V(i + 1)]);
  return out;
}
/** A polygon's triangles into verts at floats off (VERT each: point, texel, poly, instance); returns floats written. */
function writeVerts(tris, poly, inst, out, off, baked = false) {
  let k = off;
  for (const t of tris) for (const v of t) {
    out[k++] = v[0]; out[k++] = v[1]; out[k++] = v[2];
    // a static mesh's baked-light corner (a Beetle's): its words ride in the texel (two) and the instance (one) of a vertex whose polygon has neither; the shader reads them back (gpu-models-glsl.js BK)
    if (baked && v.length > 5) { out[k++] = v[6]; out[k++] = v[7]; out[k++] = poly; out[k++] = v[5]; } else { out[k++] = v[3]; out[k++] = v[4]; out[k++] = poly; out[k++] = inst; }
  }
  return k - off;
}

/**
 * A mesh baked: { verts (Float32Array, VERT floats a vertex), table (poly records, PT texels of four floats a polygon, in
 * rows of ROW texels), nVerts, nPolys, tris, radius (m), groups (name -> id), byGroup (id -> polygon indices), polys }.
 * Moving parts (a built hull's groups, the rover's wheels) are in it as they stand at rest, each polygon knowing its
 * group; an instance whose group stands elsewhere leaves it out (its mask) and brings the polygons posed (dynamic).
 */
export function bakePolys(polys, env) {
  const job = bakePolysGen(polys, env, Infinity);
  for (;;) { const r = job.next(); if (r.done) return r.value; }
}
/** bakePolys as a job, handing the frame back every `slice` polygons (the Beetle's levels are baked ahead of the deploy, a millisecond or two a frame: beetle-warm.js). */
export function* bakePolysGen(polys, env, slice = 1200) {
  const cuts = new Array(polys.length);
  for (let i = 0; i < polys.length; i++) { if (i && i % (slice * 4) === 0) yield; cuts[i] = trianglesOf(polys[i]); } // (cut a slice at a time too: herd-warm.js bakes a herd animal's 12,000 ahead of its first sight)
  const nTri = cuts.reduce((n, t) => n + t.length, 0), nv = nTri * 3, rec = new Float32Array(Math.max(1, Math.ceil(polys.length / Math.floor(ROW / PT))) * ROW * 4);
  const verts = new Float32Array(nv * VERT), groups = new Map(), byGroup = new Map();
  let k = 0, radius = 1;
  for (let i = 0; i < polys.length; i++) {
    if (i && i % slice === 0) yield;
    const p = polys[i];
    let g = 0;
    const name = p.grp || null; // (a wheel is posed by the shader: its flag and numbers, no group)
    if (name) { if (!groups.has(name) && groups.size < GROUPS) groups.set(name, groups.size + 1); g = groups.get(name) || 0; if (g) { if (!byGroup.has(g)) byGroup.set(g, []); byGroup.get(g).push(i); } }
    writeRecord(p, env, rec, recordAt(i), g);
    k += writeVerts(cuts[i], i, 0, verts, k, true);
    for (const q of p.pts) radius = Math.max(radius, Math.hypot(q[0], q[1], q[2]));
  }
  return { verts, table: rec, nVerts: nv, nPolys: polys.length, tris: nTri, radius, groups, byGroup, polys };
}
/** Where a poly record starts in the table's floats. */
export const recordAt = (i) => { const per = Math.floor(ROW / PT); return (Math.floor(i / per) * ROW + (i % per) * PT) * 4; };

/**
 * The cache of baked meshes (one a card, made again when the card is): by mesh id (a label, or a label made unique by
 * the mesh's own identity) and version (it moves on when the mesh behind a label is another array, say the hull model
 * loaded again). A mesh is baked the first time it's wanted and not again; the draw layer uploads each (id, version) once.
 */
/**
 * The store's byte cap (docs/engine/memory.md): past this many bytes of baked arrays (vertices and poly tables), the least recently used meshes not used for
 * STORE_IDLE frames are let go (made again from their polygons if wanted again), as the count cap (288) lets go of the least recently used. The count alone let a few
 * big meshes (a built station's LOD is 20 MB and more) hold any amount.
 */
export const STORE_BYTES = 256 << 20, STORE_IDLE = 600;
export class ModelStore {
  constructor(cap = 288, atlasSize = ATLAS_SIZE) {
    this.atlas = new TexAtlas(atlasSize); this.meshes = new Map(); this.cap = cap; this.stamp = 0; // (8192: the built drum's hull atlas is 4096 square (drum3), its mips under it, the hangar's 2048 beside it and the racers' textures after)
    this.bakes = 0; this.ids = new WeakMap(); this.nextId = 1;
    this.env = { atlas: this.atlas, stationTex: null };
  }
  /** A fresh id for a mesh array (the same each time for the same array). */
  uid(polys) { let i = this.ids.get(polys); if (!i) { i = this.nextId++; this.ids.set(polys, i); } return i; }
  /** The baked mesh for a label and its polygons (an array of polygons; a survey ship's { tris }; a rock shape { v, f }); `kind` says which. */
  mesh(label, src, kind = 'poly') {
    const job = this.meshJob(label, src, kind, Infinity);
    for (;;) { const r = job.next(); if (r.done) return r.value; }
  }
  /** mesh() as a job: the baked mesh once it is made, the frame handed back every `slice` polygons on the way (beetle-warm.js). */
  *meshJob(label, src, kind = 'poly', slice = 1200) {
    let e = this.meshes.get(label);
    if (e && e.src === src) { e.used = this.stamp; return e; }
    const polys = kind === 'ship' ? shipPolys(src) : kind === 'rock' ? rockPolys(src) : src;
    if (!this.env.stationTex) this.env.stationTex = stationTextures();
    const b = yield* bakePolysGen(polys, this.env, slice);
    e = this.meshes.get(label); // (it may have been made, by a frame that wanted it, while this was handed back)
    if (e && e.src === src) { e.used = this.stamp; return e; }
    b.id = label; b.version = e ? e.version + 1 : 1; b.src = src; b.used = this.stamp; b.kind = kind; b.beetle = !!(src && src.beetle); // (the Trailglass Beetle's polygons: posed by its rig, src/vehicles/trailglass-draw.js)
    this.meshes.set(label, b); this.bakes++;
    if (this.bytesCap !== 0) this.trimBytes(label);
    if (this.meshes.size > this.cap) {
      // the least recently used goes (its card copy: the draw layer sees the id gone)
      let old = null;
      for (const [k, v] of this.meshes) if (k !== label && (!old || v.used < old[1].used)) old = [k, v];
      if (old) { this.meshes.delete(old[0]); this.evicted = (this.evicted || []).concat(old[0]); }
    }
    return b;
  }
  /** The baked arrays' bytes held. */
  bakedBytes() { let b = 0; for (const m of this.meshes.values()) b += (m.verts ? m.verts.byteLength : 0) + (m.table ? m.table.byteLength : 0); return b; }
  /** Past the byte cap: the least recently used meshes unused for STORE_IDLE frames let go (never `keep`, the one just made), until under it or none is idle. */
  trimBytes(keep) {
    const cap = this.bytesCap ?? STORE_BYTES;
    let over = this.bakedBytes() - cap;
    if (over <= 0) return 0;
    const idle = [...this.meshes].filter(([k, v]) => k !== keep && this.stamp - (v.used | 0) >= STORE_IDLE).sort((a, b) => a[1].used - b[1].used);
    let n = 0;
    for (const [k, v] of idle) { if (over <= 0) break; over -= (v.verts ? v.verts.byteLength : 0) + (v.table ? v.table.byteLength : 0); this.meshes.delete(k); this.evicted = (this.evicted || []).concat(k); n++; }
    this.trimmed = (this.trimmed || 0) + n;
    return n;
  }
  /** Start of a frame: meshes used since are the ones kept, if the cache is full. */
  frame() { this.stamp++; }
  /**
   * The race's track store (gpu-track.js), kept while the same track is raced (key: the track itself): its parts are baked once and never evicted, and they bake against this
   * store's atlas, so a card made again (a lost one) starts the track afresh with its own store. Another key lets the old track's parts go (their ids, for the card's copies, in `droppedTrack`).
   */
  trackFor(key) {
    if (this.track && this.track.key === key) return this.track;
    this.endTrack();
    return (this.track = new TrackStore(bakePolys, this.env, key));
  }
  /** The race is over (or the frame has no track): its parts are let go. */
  endTrack() {
    if (!this.track) return;
    this.droppedTrack = (this.droppedTrack || []).concat(this.track.ids());
    this.track = null;
  }
}

// ───────── a model's, a station's, a rock's instance ─────────
/** The mesh a model draws and its label, as model() chooses (hull3d's survey ship, models.js's, the built hulls'); null where it draws nothing. */
export function meshOf(m, M, v) {
  const mm = m.mesh;
  if (m.polys) return { label: m.polysLabel || 'polys', src: m.polys, kind: 'poly', unique: true }; // (a model that brings its own polygons: the pad lifts, hatches and bays, bays.js)
  if (m.polys) return { label: m.polysLabel || 'polys', src: m.polys, kind: 'poly', unique: true }; // (a model that brings its own polygons: the pad lifts, hatches and bays, bays.js)
  if (mm === 'rover' && m.bt) { const b = beetleMeshOf(m, v, M); if (b) return b; } // (the Trailglass Beetle's own model, once it has loaded and ?beetle=classic is not asked; else the hand-coded one below, which is also the processor's)
  const hd = hdMeshOf(m, v, M); // (a model built in Blender for this one, once loaded and with the gate on: src/models/; null draws the hand-coded one)
  if (hd) return hd;
  if (mm === 'ship') return M.shipModel() ? { label: 'ship', src: M.shipModel(), kind: 'ship' } : null;
  if (mm === 'speeder' && m.craft && m.lodPlan) { // (a racer on the card: its level by lod-plan.js, the next one crossfaded by a dither in the band before a switch)
    const p = m.lodPlan, a = speedMeshOf({ ...m, lod: p.lod }, true);
    if (a) return { label: 'speeder', src: a, kind: 'poly', unique: true, ...(p.other != null ? { blend: { t: p.t, label: 'speeder', src: speedMeshOf({ ...m, lod: p.other }, true), kind: 'poly', unique: true } } : {}) };
  }
  const src = isSpeedMesh(m) ? speedMeshOf(m, true) : mm === 'wpbeacon' ? wpBeaconMesh() : mm === 'skiff' ? M.skiffMesh() : mm === 'rover' ? M.beetleMesh(m.roverUtility, m.roverKit) : mm === 'npc' ? M.npcMesh(m.cls) : mm === 'base' ? M.baseMesh() : mm === 'oceanbase' ? oceanStationMesh(m.lod || 0) : mm === 'bastion' ? M.bastionMesh(m.doorK || 0, m.size || 'outpost', m.style || 'spire') : mm === 'satellite' ? M.satelliteMesh() : mm === 'charon' ? M.charonMesh() : mm === 'aerostat' ? M.AERO_KINDS[m.kind].mesh() : mm === 'aerotube' ? M.AERO_KINDS[m.kind].tube(m.padN, m.k) : mm === 'settler' ? M.settlerMesh(m.suit, m.frame) : mm === 'fauna' ? M.faunaMesh(m.sp, m.frame) : mm === 'canister' ? M.canisterMesh() : (M.shipTypeMesh(mm, m.fit) || M.markerMesh());
  return src ? { label: `${mm === 'npc' && m.cls ? `npc:${m.cls.id}` : mm === 'oceanbase' ? `oceanbase${m.lod || 0}` : mm}`, src, kind: 'poly', unique: true } : null;
}

/** loc(v): a world direction in a model's frame (f, r, u as x, y, z). */
const locOf = (fr) => (v) => [v3.dot(v, fr.f), v3.dot(v, fr.r), v3.dot(v, fr.u)];
/** Where the eye is in a frame (m) and its axes there: the raster's look(). */
function eyeIn(fr, cam, pKm) {
  const d = v3.mul(v3.sub(cam.p, pKm), 1000), loc = locOf(fr);
  return { q: loc(d), rows: [loc(cam.r), loc(cam.u), loc(cam.f)], loc, d, dm: v3.len(d) };
}

/**
 * A model's instance, as model() works it out: where the eye is in its frame, the star's direction there, the light (sun,
 * amb, top and the direction it comes from above, env), the gear, the thrust... Returns null where the model isn't the
 * card's (it's drawn as ever by model()). AF: the giant's air this frame (render.js airFrame), or null.
 */
export function modelInstance(m, o, g) {
  const { cam, t } = o, mm = m.mesh;
  if (mm === 'speck') return null;
  let fade = 0;
  if (mm === 'fauna') {
    // a creature's SHAPE (GPU stage 5e; g.fauna: the card takes them): none where it is lost in the haze past its reach, a dot (the processor's, a blend) while it is under four pixels across, and coming out
    // of the haze over its last part it is drawn whole and mixed in by the share that shows (fade: the card's alpha, the frame's depth left as it was). Its light (a Knockbell's nodes) is the processor's, recorded as blends.
    if (!g.fauna || !g.view || m.whole || !SPECIES[m.sp]) return null;
    const d = v3.mul(v3.sub(cam.p, m.p), 1000), dmm = v3.len(d), z = -v3.dot(d, cam.f), px = z > 0 ? (g.view.FOCAL * SPECIES[m.sp].size) / z : Infinity, a = faunaFade(m.sp, dmm / 1000);
    if (a <= 0 || px < 4) return null;
    if (a < 1) fade = a;
  }
  const e = eyeIn(m, cam, m.p), dm = e.dm;
  if (m.bt && m.bt.drop) e.q[2] += m.bt.drop; // (the Beetle kneeling: its body sits lower on its wheels, which stay on the ground)
  if (mm === 'settler' && dm > 1500) return null;
  if (dm > (mm === 'base' || mm === 'oceanbase' ? 150000 : mm === 'bastion' ? 400000 : mm === 'aerostat' || mm === 'glb' ? 600000 : 40000)) return null; // (a point of light: model() draws it)
  const inHangar = !!(m.fr && m.fr.kind === 'station');
  const L = inHangar ? e.loc(stationFrame(o.scene.station, t).u) : e.loc(v3.norm(v3.mul(m.p, -1)));
  const AF = !inHangar && g.AF;
  // (the sky light on, skylight.js: the space's flat ambient was its stand-in; the surroundings' own light is the shader's now, so what is left everywhere is SKY.amb: deep space dark on a shadowed side. Not in the hangar, nor in a giant's air, whose light is the air's)
  let sun = m.sun ?? (m.dark ? LIGHT.sunDark : 1), amb = m.amb != null ? m.amb : inHangar ? LIGHT.ambHangar : g.sky && !AF ? SKY.amb : LIGHT.ambSpace, top = 0, U = L, env = 1;
  // (GPU stage 5f: where the card lights a hull from the air pixel by pixel (g.airLight), it is handed what the model has before the air has its say: sun0, amb0, and whether the air gives it its ambient (bit 2), which
  // the vertex shader passes on for the faces lit plainly; the one sample below still lights what is not (the glass, the lamps), and is the instance's light where the shader has no per-pixel air)
  const sun0 = sun, amb0 = amb, air = AF && g.airLight ? (m.amb == null ? 3 : 1) : 0;
  // (a world's shadow (planetshine.js sunVisible, g.ps.ecl: the star's share the eye sees past the worlds): the star's light cut, not planetshine's, which takes sun0; out of a giant's air, whose own light has its shadow, and out of the hangar)
  if (g.ps && !inHangar && !AF) sun *= g.ps.ecl;
  if (AF) {
    const pc = v3.sub(m.p, AF.b.c), E = AF.A.lightAt(v3.dot(pc, AF.T0), v3.dot(pc, AF.T1), v3.dot(pc, AF.T2), dm / 1000);
    const sunF = Math.min(1, E.sunT / 0.8);
    sun *= sunF;
    if (m.amb == null) {
      const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
      const dif = Math.min(0.6, (0.3 * E.light[0] + 0.5 * E.light[1] + 0.2 * E.light[2]) / 160) * clamp01((E.sig - 0.002) / 0.02);
      amb = Math.max(amb * Math.max(0.5, sunF), 0.6 * dif); top = 0.5 * dif * (1 - sunF); U = e.loc(v3.norm(pc));
      env = Math.max(0.3, sunF, dif / 0.6);
    }
  }
  const gearDown = m.gearDown !== undefined ? !!m.gearDown : m.pose && m.pose.gear !== undefined ? !!m.pose.gear : !!((m.fr && m.fr.kind === 'station') || m.landed);
  return {
    mode: mm === 'ship' ? MODE.ship : MODE.model, m, q: e.q, rows: e.rows, L, U, sun, top, amb, env, sc: 1,
    thrust: m.gc ? gcThrust(m.gc, m.thrust) : m.thrust || 0, charge: m.charge || 0, dm, fineAt: mm === 'aerostat' ? 10000 : mm === 'bastion' ? 6000 : 4000, gear: gearDown ? 1 : 0, dark: m.dark ? 1 : 0,
    pad: m.pad != null ? m.pad : -1, lights: m.lights === false ? 0 : 1, excl: 0, inside: 0, front: 0, tint: [0, 0, 0], roll: m.wheelRoll || 0, steer: m.wheelSteer || 0, fade, air, sun0, amb0, noPs: inHangar ? 1 : 0, sw: m.bt ? m.bt.mask : 0, bake: g.baked && m.bt && !m.dark ? 1 : 0, // (bake: the Beetle's baked light on: the BAKED LIGHTING setting, o.post.baked)
    ...(m.gc ? { gcF: m.gc.field, gcR: m.gc.ripple, gcH: m.gc.heat, gcL: m.gc.len } : {}), // (the gravity drive's look: gc-fx.js)
  };
}
/** A station's instance (render.js station(): within 90 km, else it's a speck), or null. */
export function stationInstance(st, o) {
  const { cam, t } = o, fr = stationFrame(st, t), d = v3.sub(cam.p, fr.c), dist = v3.len(d);
  if (dist > 90) return null;
  const e = eyeIn(fr, cam, fr.c);
  return {
    mode: MODE.station, st, q: e.q, rows: e.rows, L: e.loc(v3.norm(v3.mul(fr.c, -1))), U: [0, 0, 0], sun: 1, top: 0, amb: 0, env: 1, sc: 1, thrust: 0, charge: 0,
    dm: dist * 1000, fineAt: 0, gear: 1, dark: 0, pad: o.pad != null ? o.pad : -1, lights: 1, excl: 0, inside: inDrum(e.q, 4) ? 1 : 0, front: e.q[0] > STATION.L / 2 ? 1 : 0, tint: [0, 0, 0],
  };
}
/** A ring's rock (render.js rocks()): its shape's number, its frame turned its own way and scaled (m), or null if it's a speck or behind. */
export function rockInstance(k, o, focal) {
  const { cam } = o, f = cam.f, dv = v3.sub(k.p, cam.p), z = v3.dot(dv, f);
  if (z < -k.r) return null;
  const pr = z > 0 ? (focal * k.r) / z : 99;
  if (pr < 1.2) return null;
  const ang = (k.seed % 6283) / 1000 + (k.spin || 0) * (o.t || 0), ax = v3.norm([Math.sin(k.seed), Math.cos(k.seed * 1.7), Math.sin(k.seed * 0.3) + 0.2]);
  const fr = { f: rotate([1, 0, 0], ax, ang), r: rotate([0, 1, 0], ax, ang), u: rotate([0, 0, 1], ax, ang) };
  const e = eyeIn(fr, cam, k.p), S = k.r * 1000;
  // the eye's place in the frame, in units of the shape (its points are the unit shape's, scaled by S)
  return {
    mode: MODE.rock, k, q: e.q, rows: e.rows, L: e.loc(v3.norm(v3.mul(k.p, -1))), U: [0, 0, 0], sun: 1, top: 0, amb: 0, env: 1, sc: S, thrust: 0, charge: 0,
    dm: e.dm, fineAt: 0, gear: 1, dark: 0, pad: -1, lights: 1, excl: 0, inside: 0, front: 0, tint: k.tint || [150, 140, 128], shape: k.seed,
  };
}
/** One instance's IT texels (four floats each) into out at float off. */
export function packInstance(I, out, off) {
  out.set([
    I.q[0], I.q[1], I.q[2], I.sc,
    I.rows[0][0], I.rows[0][1], I.rows[0][2], I.mode,
    I.rows[1][0], I.rows[1][1], I.rows[1][2], I.sw || 0, // (the Beetle's lamp mask: the bits of the switches that are on, SWITCHES in src/vehicles/beetle-switches.js)
    I.rows[2][0], I.rows[2][1], I.rows[2][2], I.bake || 0, // (the baked light's switch: 1 on)
    I.L[0], I.L[1], I.L[2], I.sun,
    I.U[0], I.U[1], I.U[2], I.top,
    I.amb, I.env, I.thrust, I.charge,
    I.dm, I.fineAt, I.gear, I.dark,
    I.pad, I.lights, I.excl, I.amb0 || 0, // (the ambient before the air's: the per-pixel air's)
    I.inside, I.front, I.fade || 0, I.dither || 0, // (the share of a LOD crossfade this instance shows by screen door: +t the Bayer cells under t, -t the rest; a creature coming out of the haze: the share of it that shows, the card blends it; 0: opaque)
    I.tint[0], I.tint[1], I.tint[2], I.xf || 0, // (the instance's row of the xf table + 1: the Beetle's parts posed by the card; 0: none)
    I.roll || 0, I.steer || 0, (I.air || 0) + (I.near ? 8 : 0), I.noPs ? -1 : I.sun0 || 0, // (-1: no planetshine, a ship in the hangar; whether the air lights it per pixel, bit 1; the air gives it its ambient, bit 2; the sun before the air's; bit 8: drawn in the cockpit's own depth range, in front of the world)
    I.gcF || 0, I.gcR || 0, I.gcH || 0, I.gcL || 0, // (the gravity drive, gc-fx.js: the field shell's strength, the collapse's band down the hull (0 none), the nozzles' leftover heat, the hull's length in m)
  ], off);
}
/** Where an instance's record starts in the instance table's floats (rows of ROW texels). */
export const instAt = (i) => { const per = Math.floor(ROW / IT); return (Math.floor(i / per) * ROW + (i % per) * IT) * 4; };
/** The floats an instance table needs for n instances. */
export const instFloats = (n) => Math.max(1, Math.ceil(n / Math.floor(ROW / IT))) * ROW * 4;

// ───────── the Beetle's moving parts, posed by the card ─────────
/** ?btxf=0: the Beetle's moving parts posed by the processor and streamed each frame, as they were (the card's own posing is the default; this is for comparing the two). */
export const BT = { xf: !/[?&]btxf=0\b/.test((typeof location !== 'undefined' && location.search) || '') };
/** Turn the card's posing of the Beetle's parts on or off (tests, the golden run's comparison). */
export function setBeetleXf(on) { BT.xf = !!on; }
const xfTables = new WeakMap();
/**
 * The table row of a rig's poses (the vertex shader's F_XF): per part number (1 up) three texels, the rows of its affine map: (m00 m01 m02 tx), (m10 m11 m12 ty), (m20 m21 m22 tz); an unmoved part the identity.
 * xf: { map (part name -> { m, t }), ids (part name -> number) }. One row of the xf table: ROW texels of four floats.
 */
export function xfRow(xf) {
  let r = xfTables.get(xf.map);
  if (r) return r;
  r = new Float32Array(ROW * 4);
  for (let k = 0; k < xf.ids.size; k++) { const o = k * 12; r[o] = 1; r[o + 5] = 1; r[o + 10] = 1; }
  for (const [name, A] of xf.map) {
    const id = xf.ids.get(name);
    if (!id) continue;
    const o = (id - 1) * 12;
    for (let i = 0; i < 3; i++) { r[o + i * 4] = A.m[i * 3]; r[o + i * 4 + 1] = A.m[i * 3 + 1]; r[o + i * 4 + 2] = A.m[i * 3 + 2]; r[o + i * 4 + 3] = A.t[i]; }
  }
  xfTables.set(xf.map, r);
  return r;
}

// ───────── the moving parts, posed for an instance ─────────
/**
 * A mesh's moving parts as an instance has them: the groups to leave out of the static draw (a mask: bit id-1) and the
 * polygons posed in their place (as model() poses them: a built hull's groups by its pose; the rover's wheels are the shader's), for the
 * dynamic stream. A mesh with no moving parts, or all of them at rest, is none of either.
 */
export function posedParts(entry, m) {
  if (!entry.groups.size) return { excl: 0, polys: [] };
  if (m.bt && entry.beetle) return beetlePosed(entry, m, BT.xf);
  const HB = hullOf(m.mesh === 'npc' && m.cls ? m.cls.id : m.mesh);
  let excl = 0;
  const out = [];
  const polys = entry.polys, poses = {};
  for (const [name, id] of entry.groups) {
    const idx = entry.byGroup.get(id) || [];
    if (!HB && m.rig && (name.startsWith('ck:') || name.startsWith('b:'))) {
      // a Blender-made cockpit's control or its pilot's bone (src/vehicles/cockpit.js): left out of the static draw while it stands anywhere but at rest, the posed polygons in its place (a hidden bone's: nothing, the pilot's head in the cockpit view)
      if (name.startsWith('b:') && m.rig.hide && m.rig.hide.has(name.slice(2))) { excl |= 1 << (id - 1); continue; }
      if (!groupMoves(name, m.rig)) continue;
      excl |= 1 << (id - 1);
      for (const i of idx) { const q = posePoly(polys[i], m.rig); if (q) out.push({ ...polys[i], pts: q.pts, n: q.n, grp: undefined, mvt: undefined }); }
      continue;
    }
    if (!HB && m.hrig && name.startsWith('hx:')) {
      // the orb's hull parts that board and burn (src/vehicles/boarding.js): left out of the static draw while they stand anywhere but as modeled, the posed polygons (a lit jet's throat) in their place
      if (!hullGroupMoves(name, m.hrig)) continue;
      excl |= 1 << (id - 1);
      for (const i of idx) { const q = hullPosePoly(polys[i], m.hrig); out.push({ ...polys[i], ...(q || {}), grp: undefined, xs: undefined, jet: undefined }); }
      continue;
    }
    if (!HB && m.skid > 0 && idx.length && polys[idx[0]].sk) {
      // a Blender-made craft's skids on their way (0 down .. 1 stowed; at 1 the mesh has them baked, at 0 they are the static draw's): posed at the state
      const T = gearPose(polys[idx[0]].sk, m.skid);
      excl |= 1 << (id - 1);
      for (const i of idx) { const p0 = polys[i]; out.push({ ...p0, pts: p0.pts.map((v) => gearPoint(T, v)), n: gearDir(T, p0.n), grp: undefined, sk: undefined }); }
      continue;
    }
    if (!HB && m.swivel) {
      // a Blender-made craft's swiveling thruster (its group is its pivot's id): turned about the pivot by the angle it stands at, left out of the static draw while it does
      const a = m.swivel[name];
      if (!a) continue;
      const R = turnMatrix(polys[idx[0]].pv.axis, a);
      excl |= 1 << (id - 1);
      for (const i of idx) { const p0 = polys[i]; out.push({ ...p0, pts: p0.pts.map((v) => turnAbout(v, p0.pv, a, R)), n: turned(R, p0.n), grp: undefined, pv: undefined }); }
      continue;
    }
    if (HB) {
      const gp = poses[name] !== undefined ? poses[name] : (poses[name] = HB.groupPose(name, m.pose || { gear: !!(m.fr && m.fr.kind === 'station') }));
      if (!gp) continue;
      excl |= 1 << (id - 1);
      for (const i of idx) {
        const p0 = polys[i];
        out.push({ ...p0, pts: (p0.apts || p0.pts).map((v) => (HB.fit ? HB.fit(HB.posed(v, gp)) : HB.posed(v, gp))), n: gp.turn || gp.pitch !== undefined ? null : p0.n, grp: undefined });
      }
    }
  }
  return { excl, polys: out };
}

const scratch = { verts: new Float32Array(0), table: new Float32Array(0) };
let skinScratch = new Float32Array(0);
/** A polygon's record as bakeDynamic writes it, kept by polygon (its colors, flags and texture do not change when it is posed; its normal, its first corner and its wheel's middle do). */
const restRecords = new WeakMap();
const tmpRec = new Float32Array(PT * 4);
function restRecord(p, env) {
  let r = restRecords.get(p);
  if (!r) { writeRecord(p, env, tmpRec, 0, 0, true); r = Float32Array.from(tmpRec); restRecords.set(p, r); }
  return r;
}
/** A polygon posed by a rig's map A (null: where it was), written as its record at floats off of rec and its fan's vertices at k of verts, for instance slot; returns the vertex floats written. */
function writePosed(x, slot, i, env, rec, off, verts, k) {
  const p = x.p, A = x.A, R0 = restRecord(p, env), n = p.pts.length;
  rec.set(R0, off);
  if (A) {
    const q = applyAffineN(A, p.n || [0, 0, 1]), c0 = p.cull || applyAffine(A, p.pts[0]); // (a cull point of its own stays where it was, as trailglass.js posePoly leaves it)
    rec[off] = q[0]; rec[off + 1] = q[1]; rec[off + 2] = q[2]; // (the normal)
    rec[off + 4] = c0[0]; rec[off + 5] = c0[1]; rec[off + 6] = c0[2]; // (the cull point)
    if (!p.ln) { rec[off + 12] = q[0]; rec[off + 13] = q[1]; rec[off + 14] = q[2]; } // (the light's normal, the polygon's own where it brings none)
    if (p.wheel) { const w = applyAffine(A, p.wheel.center); rec[off + 36] = w[0]; rec[off + 37] = w[1]; rec[off + 38] = w[2]; }
  }
  const px = new Float64Array(n * 3);
  for (let j = 0; j < n; j++) { const v = p.pts[j]; if (A) { const w = applyAffine(A, v); px[j * 3] = w[0]; px[j * 3 + 1] = w[1]; px[j * 3 + 2] = w[2]; } else { px[j * 3] = v[0]; px[j * 3 + 1] = v[1]; px[j * 3 + 2] = v[2]; } }
  let o = k;
  for (let t = 1; t + 1 < n; t++) for (const j of [0, t, t + 1]) { verts[o++] = px[j * 3]; verts[o++] = px[j * 3 + 1]; verts[o++] = px[j * 3 + 2]; verts[o++] = 0; verts[o++] = 0; verts[o++] = i; verts[o++] = slot; }
  return o - k;
}
const posedOk = (p) => !p.vn && !p.uv && !p.uvs && !p.tex; // (the polygons the posing can write without the general path: no texel coordinates or vertex normals of their own)
/**
 * A dynamic stream of posed polygons: { verts, table, nVerts, nPolys }, each polygon's vertices tagged with its instance's slot. The list's items are
 * { p, slot } (a polygon) or { skin: { entry, state }, slot } (a creature whose body bends, gpu-skin.js: its rest records copied and posed each frame, a
 * block of them at a multiple of a row's polygons). With creatures in it the arrays are kept between frames and grown, not made new (the stream is
 * megabytes), and are views of what was used.
 */
export function bakeDynamic(list, env, { scratch: keep = false } = {}) { // (scratch: the arrays kept between calls and grown, always, not only with creatures in the stream: the draw layer sends them up at once; a caller that holds two results leaves it off)
  const polys = list.filter((d) => d.p || d.xf), skins = list.filter((d) => d.skin), per = Math.floor(ROW / PT);
  // (a posed polygon (xf: its rest shape and the map that poses it) is written straight into the stream; one with texels or vertex normals, or any other, the long way)
  const cuts = polys.map((d) => (d.xf && posedOk(d.xf.p) ? null : trianglesOf(d.xf ? d.xf.p : d.p))), nvP = polys.reduce((n, d, i) => n + (cuts[i] ? cuts[i].length : d.xf.p.pts.length - 2), 0) * 3;
  let nPolys = polys.length;
  const bases = skins.map((d) => { nPolys = Math.ceil(nPolys / per) * per; const b = nPolys; nPolys += d.skin.entry.nPolys; return b; });
  const rows = Math.max(1, Math.ceil(nPolys / per)), nv = nvP + skins.reduce((n, d) => n + d.skin.entry.nVerts, 0);
  let rec, verts;
  if (skins.length || keep) {
    if (scratch.table.length < rows * ROW * 4) scratch.table = new Float32Array(Math.ceil(rows * 1.5) * ROW * 4);
    if (scratch.verts.length < nv * VERT) scratch.verts = new Float32Array(Math.ceil(nv * 1.5) * VERT);
    rec = scratch.table.subarray(0, rows * ROW * 4); verts = scratch.verts.subarray(0, nv * VERT);
    rec.fill(0, 0, skins.length ? Math.ceil(polys.length / per) * ROW * 4 : rec.length); // (zeros where a fresh array would have them: the polygons' rows, all of them with no creatures; a creature's block is written whole)
  } else { rec = new Float32Array(rows * ROW * 4); verts = new Float32Array(nv * VERT); }
  let k = 0;
  polys.forEach((d, i) => {
    if (d.xf && !cuts[i]) { k += writePosed(d.xf, d.slot, i, env, rec, recordAt(i), verts, k); return; }
    const p = d.xf ? posedGeneral(d.xf) : d.p;
    writeRecord(p, env, rec, recordAt(i), 0, true); k += writeVerts(d.xf ? trianglesOf(p) : cuts[i], i, d.slot, verts, k);
  });
  skins.forEach((d, i) => { k += writeSkin(d.skin.entry, d.skin.state, d.slot, bases[i], verts, k, rec); });
  return { verts, table: rec, nVerts: nv, nPolys };
}
/** A posed polygon made as an object (the general path: trailglass.js posePoly's, the same fields). */
function posedGeneral(x) {
  const p = x.p, A = x.A;
  if (!A) return { ...p, grp: undefined };
  const q = { ...p, pts: p.pts.map((v) => applyAffine(A, v)), n: applyAffineN(A, p.n), grp: undefined };
  if (p.wheel) q.wheel = { ...p.wheel, center: applyAffine(A, p.wheel.center) };
  return q;
}

// ───────── the scene: what goes in the card's one pass ─────────
/**
 * What a trip to the card costs against drawing on the processor (ms): fixed and by the pixels of the box sent up and
 * back; and what the processor spends by the polygons it'd draw and the pixels of the box. Sent when the processor's is
 * the larger by the margin (a software card's trip is dear: a handful of small ships stay the processor's there).
 */
export const COST = {
  card: { fixed: 0.5, perPx: 0.00004, perPoly: 0.0006, perBoxPx: 0.00003, margin: 1 },
  software: { fixed: 8, perPx: 0.0004, perPoly: 0.0006, perBoxPx: 0.00003, margin: 1 },
  always: { fixed: -1e9, perPx: 0, perPoly: 0, perBoxPx: 0, margin: 1 },
};
/** The depth the pass writes to the card's hardware depth buffer for a 1/z (the raster's depth): monotone, so the models sort among themselves as the processor's strictly-greater test does; the shader writes this as gl_FragDepth. */
export const depthKey = (iz) => iz / (1 + iz);
/** The processor's depth rule (Raster.tri: `if (iz <= depth[k]) continue`) and the card's: a pixel is drawn only where its 1/z is strictly more than the picture's there; at a tie the one drawn first stays. */
export const drawsOver = (iz, was) => iz > was;
/** Whether the scene is worth the trip: the processor's cost over the card's. */
export function worthSending(plan, cost) {
  const cpu = plan.polys * cost.perPoly + plan.px * cost.perBoxPx, gpu = cost.fixed + plan.px * cost.perPx;
  return cpu > gpu * cost.margin;
}

/** The screen box (x0, y0, x1, y1, whole pixels) a sphere at the origin of an instance's frame can cover, or null if it's behind the eye; the whole picture where the eye is inside it or it reaches past the near plane. */
export function boxOf(I, radius, view) {
  const { W, H, FOCAL } = view, r = radius * I.sc * 1.05 + 0.25; // (a little over: the posed parts and the wheels turned may stand a shade outside the mesh at rest)
  const v = [-(I.rows[0][0] * I.q[0] + I.rows[0][1] * I.q[1] + I.rows[0][2] * I.q[2]), -(I.rows[1][0] * I.q[0] + I.rows[1][1] * I.q[1] + I.rows[1][2] * I.q[2]), -(I.rows[2][0] * I.q[0] + I.rows[2][1] * I.q[1] + I.rows[2][2] * I.q[2])];
  if (v[2] < -r) return null;
  if (v[2] - r < NEAR * 4) return [0, 0, W - 1, H - 1];
  const pr = (FOCAL * r) / (v[2] - r) + 2, cx = W / 2 + (FOCAL * v[0]) / v[2], cy = H / 2 - (FOCAL * v[1]) / v[2];
  const b = [Math.max(0, Math.floor(cx - pr)), Math.max(0, Math.floor(cy - pr)), Math.min(W - 1, Math.ceil(cx + pr)), Math.min(H - 1, Math.ceil(cy + pr))];
  return b[0] > b[2] || b[1] > b[3] ? null : b;
}

/**
 * The scene for the card: the stations, models and rocks it can draw, instanced by mesh, and the ones left for the
 * processor. env: { view: { W, H, FOCAL }, AF (the giant's air or null), meshes: the mesh makers (models.js and the
 * rest: meshOf's M), rockShapes }. Returns
 *   { view, t, draws: [{ entry, first, count }], inst (Float32Array of the instance table), n (instances), dyn (the
 *     posed polygons: [{ p, slot }]), box, polys, px, cpu (the models for the processor), cpuStations (the specks),
 *     on (the models on the card), nRocks }
 * or null where nothing is for the card. With env.left (an object), a null plan still hands back what the processor draws in
 * its place: env.left gets { cpu, cpuStations, on, nRocks }, the same lists a plan has (the points of light too far to be shapes,
 * the far stations' specks, the models the card would have drawn but whose boxes are all off the picture, and the rocks among
 * them), so the caller draws only those and not every model again on the processor (docs/engine/models-card.md).
 */
/** How long a LOD that has just arrived on the card takes to crossfade in over the stand-in drawn while it was on its way (s). */
export const STREAM_FADE_S = 0.5;
const streams = new Map();
const streamNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
/**
 * A station's parts (drumhd.js stationParts) as the card can draw them now. The hull's wanted LOD (the crossfade's finer one, or the one LOD) not all on the card
 * (ready(label) false: still on its way through the upload queue, or not baked yet): asked for (want(part)) and, in its place, the finest coarser LOD that is ready
 * (the coarsest if none is: small, sent at once), drawn whole. Once it has arrived it crossfades in over STREAM_FADE_S (the models' screen-door dither), as a LOD
 * switch does: nothing pops in and no frame waits on a big LOD. lods: the station's meshes coarsest first (stationPrefetchParts), or null; key: the station's;
 * t: a clock (s). The hangar is left as it is (prefetched well before it is drawn, and finished at once if not). Returns the parts to draw.
 */
export function streamParts(parts, ready, want, lods, key, t) {
  const hull = parts.filter((q) => !q.interior), inner = parts.filter((q) => q.interior), F = hull.find((q) => q.fine) || (hull.length === 1 ? hull[0] : null);
  if (!F) return parts;
  if (!ready(F.label)) {
    want(F);
    const C = hull.find((q) => q.fine === false), order = (lods || []).filter((q) => !q.interior), at = order.findIndex((q) => q.label === F.label);
    let sub = C && ready(C.label) ? C : null;
    if (!sub && at > 0) { for (let i = at - 1; i >= 0 && !sub; i--) if (ready(order[i].label)) sub = order[i]; if (!sub) sub = order[0]; }
    if (!sub) return parts; // (the coarsest is wanted: drawn as it is, sent at once)
    streams.set(key, { from: sub, t0: null });
    return [{ label: sub.label, src: sub.src, kind: sub.kind }, ...inner];
  }
  const S = streams.get(key);
  if (!S) return parts;
  if (S.t0 == null) S.t0 = t;
  const r = (t - S.t0) / STREAM_FADE_S;
  if (r >= 1 || hull.length > 1 || S.from.label === F.label || !ready(S.from.label)) { streams.delete(key); return parts; }
  return [{ ...F, fine: true, t: Math.max(0, r) }, { label: S.from.label, src: S.from.src, kind: S.from.kind, fine: false, t: Math.max(0, r) }, ...inner];
}
/** The streams let go (tests). */
export const resetStreams = () => streams.clear();

export function planScene(store, o, env) {
  const { view } = env, items = [], cpu = [], on = [], cpuStations = [], skins = [];
  store.frame();
  const TS = o.track ? store.trackFor(o.track.key) : (store.endTrack(), null); // (a race's track: its pieces' meshes are the track store's, kept for the race)
  const card = store.card; // (the card's side, gpu-models-draw.js: what is on the card already, and the meshes to make ready ahead)
  for (const st of env.stations || []) {
    preloadStation(st, o.cam); // (a station within range has its built model loaded and its polygons made before it is near enough to draw: the hand-coded one is never seen to be swapped)
    if (card) card.prefetchStation(st); // (and, once they are made, its LODs and hangar baked and sent to the card a slice a frame, before they are drawn: no arrival frame waits on them)
    const I = stationInstance(st, o);
    if (!I) { cpuStations.push(st); continue; } // (a speck: drawn as ever)
    if (env.ps) I.sun = env.ps.ecl; // (a world's shadow: the floodlit sides' star light)
    // the built drum (Blender: src/models/hd/drum*.js, drumhd.js) in the LOD its size in the picture asks for, a dithered crossfade between two where it is changing, and the hangar near the slot;
    // until it has loaded (or with ?models=classic) the hand-coded one
    const parts = stationParts(st.type, I.dm, view.FOCAL, (st.id || st.type) + (env.lodTag || ''), I.front, I.inside); // (env.lodTag: a second view's own memory of the LODs it picks, the water's reflected view's: water-reflect-view.js)
    if (!parts) { items.push({ I, entry: store.mesh(`station:${st.type}`, env.M.stationMesh(st.type)) }); continue; }
    const use = card ? streamParts(parts, (l) => card.readyMesh(l), (q) => card.wantMesh(q), stationPrefetchParts(st.type), st.id || st.type, streamNow()) : parts; // (a LOD not on the card yet: a coarser one in its place, then crossfaded)
    for (const q of use) items.push({ I: q.t !== undefined ? { ...I, dither: q.fine ? q.t : -q.t } : I, entry: store.mesh(q.label, q.src, q.kind), blend: q.t !== undefined && !q.fine });
  }
  // the built hulls the station's traffic flies (made ahead by world-prep.js, ships/index.js hullsAhead): baked and sent a slice a frame too, under the label meshOf gives them
  if (card && env.stations && env.stations.length && env.M.npcMesh) for (const id of Object.keys(HULLS)) if (HULLS[id].hullMeshReady && HULLS[id].hullMeshReady()) card.wantMesh({ label: `npc:${id}`, src: env.M.npcMesh({ id }), kind: 'poly' });
  let gctx = null; // (the .glb sets' frame: their upload budget, preloads and numbers, src/models/glb/view.js)
  for (const m of env.models || []) {
    const I = modelInstance(m, o, env);
    if (!I) { cpu.push(m); continue; }
    const gs = glbOfModel(m, env.M); // (a set of .glb files: its chunks as instances of this pass; an aerostat kind's set only once it has something to show, else its own mesh below)
    if (gs) { gctx = gctx || glbFrame(store, view); if (gs.items(I, gctx, items, o.t) || m.mesh === 'glb') { on.push(m); continue; } }
    // the Blender Knockbell (src/fauna/, gpu-skin.js): its body bends, so it is posed each frame into the dynamic stream rather than drawn as a mesh as it stands
    if (m.mesh === 'fauna' && m.kb && m.sp === 'knockbell' && !KNOCKBELL.procedural) { skins.push({ I, m }); on.push(m); continue; }
    const s = meshOf(m, env.M, { dm: I.dm, focal: view.FOCAL, w: view.W, q: I.q, tag: env.lodTag });
    if (!s) { cpu.push(m); continue; }
    items.push({ I, m, entry: TS && TRACK_MESHES.has(m.mesh) ? TS.partOf(s.src) : store.mesh(s.unique ? `${s.label}#${store.uid(s.src)}` : s.label, s.src, s.kind) });
    if (s.blend) {
      // a LOD crossfade (src/models/hdm.js lodPlan): both LODs, each by its share of a screen-door dither (the finer one the pixels under t, the coarser the rest), so no LOD pops in
      const b = s.blend;
      I.dither = b.t; items.push({ I: { ...I, dither: -b.t }, m, entry: store.mesh(b.unique ? `${b.label}#${store.uid(b.src)}` : b.label, b.src, b.kind), blend: true });
    }
    // more meshes drawn with the same instance (the Beetle's glass, dithered, and its cabin): each its own item, the instance's numbers the same
    for (const x of s.also || []) items.push({ I: { ...I, dither: x.dither || 0 }, m, entry: store.mesh(`${x.label}#${store.uid(x.src)}`, x.src, 'poly'), blend: !!x.dither });
    on.push(m);
  }
  // the track's chunks (a tube's, a built deck's, a Blender track's): culled, leveled by distance and budgeted here, their meshes the track store's
  let track = null;
  if (TS && o.track.chunks && o.track.chunks.length) {
    const T = planTrack(o.track, o, { store: TS, instanceOf: (m) => modelInstance(m, o, env), view });
    for (const it of T.items) { items.push(it); on.push(it.m); }
    for (const m of T.cpu) cpu.push(m);
    track = T.stats;
  }
  const shapes = env.rockShapes;
  for (const k of o.rocks || []) {
    const I = shapes && rockInstance(k, o, view.FOCAL);
    if (!I) continue;
    if (env.ps) I.sun = env.ps.ecl; // (in the world's shadow: the rock's star light)
    const sh = shapes[k.seed % shapes.length];
    items.push({ I, entry: store.mesh(`rock:${k.seed % shapes.length}`, sh, 'rock') });
  }
  // the herds' beasts and a cockpit (GPU stage 5g): instances of meshes made once, handed over by the renderer (env.beasts: gpu-last.js herdBeasts; env.cockpit: [{ id, which, polys, I }])
  for (const b of env.beasts || []) items.push({ I: b.I, entry: store.mesh(`herd:${b.step}`, beastMesh(b.step)) });
  for (const h of env.herds || []) items.push({ I: h.I, entry: store.mesh(h.label, h.src) }); // (the herds by species, gpu-herds.js: posed by their rows of the xf table)
  for (const c of env.cockpit || []) items.push({ I: env.ps ? { ...c.I, sun0: c.I.sun, sun: c.I.sun * env.ps.ecl } : c.I, entry: store.mesh(`cockpit:${c.id}:${c.which}`, c.polys) }); // (a world's shadow on the cockpit too: its star light cut, the planetshine through the glass not)
  // the creatures that are posed (gpu-skin.js): the nearest tall ones at the full level, the rest the light one; drawn opaque (the haze's fade is for the shapes that are meshes)
  skins.sort((a, b) => a.I.dm - b.I.dm);
  skins.forEach((it, rank) => {
    const px = (view.FOCAL * SPECIES[it.m.sp].size) / Math.max(1, it.I.dm), lod = skinLod(px, rank);
    it.I.fade = 0;
    items.push({ I: it.I, m: it.m, entry: SKIN.gpu ? gpuSkinEntry(store, lod) : skinEntry(store, lod), skin: { state: it.m.kb } });
  });
  const leftOf = (nRocks) => { if (env.left) Object.assign(env.left, { cpu, cpuStations, on, nRocks }); return null; };
  if (!items.length) return leftOf(0);
  const nRocks = items.filter((it) => it.I.mode === MODE.rock).length;
  // instanced by mesh: the instances of one mesh together, their slots in order
  const by = new Map(), byF = new Map(); // (the faded creatures' own groups: drawn after, mixed in)
  // (the creatures the card poses are instanced like any mesh, after the others: their slots run on from one, the skin table's rows are indexed from it; the processor's posed ones are dynamic)
  const skinned = items.filter((it) => it.skin && !SKIN.gpu), bySk = new Map();
  for (const it of items) { if (it.skin && !SKIN.gpu) continue; const B = it.skin ? bySk : it.I.fade > 0 ? byF : by; if (!B.has(it.entry)) B.set(it.entry, []); B.get(it.entry).push(it); }
  const draws = [], dyn = [], inst = new Float32Array(instFloats(items.length)), skinList = [], xfRows = [];
  let skin0 = -1;
  let slot = 0, polys = 0, box = null;
  const join = (b) => { if (!b) return; box = box ? [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])] : b; };
  for (const [entry, list, faded] of [...[...by].map((e) => [...e, false]), ...[...byF].map((e) => [...e, true]), ...[...bySk].map((e) => [...e, false])]) {
    const first = slot;
    for (const it of list) {
      const I = it.I, b = it.box !== undefined ? it.box : boxOf(I, entry.radius, view); // (a track chunk's box is its own, conservative: gpu-track.js sphereBox)
      if (!b) continue; // (behind the eye)
      if (env.radii && it.m) env.radii.set(it.m, Math.max(env.radii.get(it.m) || 0, entry.radius * I.sc)); // (its radius, m: TAA follows the move of what is inside it, render-post.js taaThings)
      if (it.m && entry.groups.size) {
        const P = posedParts(entry, it.m);
        I.excl = P.excl;
        for (const p of P.polys) dyn.push(p.xf ? { xf: p, slot } : { p, slot });
        if (P.xf) { const r = xfRow(P.xf); let at = xfRows.indexOf(r); if (at < 0) at = xfRows.push(r) - 1; I.xf = at + 1; } // (the Beetle's parts posed by the card: its row of the xf table; the same rig's row is shared by its meshes)
      }
      if (I.row) { let at = xfRows.indexOf(I.row); if (at < 0 && xfRows.length < XF_ROWS) at = xfRows.push(I.row) - 1; I.xf = at + 1; } // (an animal's pose; past the table's rows it stands as modeled)
      packInstance(I, inst, instAt(slot));
      if (it.skin) { I.excl = 0; if (skin0 < 0) skin0 = slot; skinList.push({ entry, state: it.skin.state, slot }); }
      slot++; polys += entry.nPolys; join(b);
    }
    if (slot > first) draws.push({ entry, first, count: slot - first, faded, skin: !!entry.skin });
  }
  for (const it of skinned) {
    const b = boxOf(it.I, it.entry.radius, view);
    if (!b) continue; // (behind the eye)
    it.I.excl = 0;
    packInstance(it.I, inst, instAt(slot));
    dyn.push({ skin: { entry: it.entry, state: it.skin.state }, slot });
    slot++; polys += it.entry.nPolys; join(b);
  }
  if (!draws.length && !dyn.length) return leftOf(nRocks);
  // the creatures' blocks (gpu-skin.js packSkin), one a creature, into one table the card takes (kept between frames, and a view of what is used)
  let skin = null;
  if (skinList.length) {
    const need = skinFloats(skinList[skinList.length - 1].slot - skin0 + 1);
    if (skinScratch.length < need) skinScratch = new Float32Array(need);
    const data = skinScratch.subarray(0, need);
    for (const q of skinList) packSkin(q.entry, q.state, data, skinAt(q.slot - skin0));
    skin = { first: skin0, n: skinList.length, data, bytes: data.byteLength };
  }
  return { view, t: o.t || 0, draws, inst, n: slot, dyn, xf: xfRows.length ? xfRows : null, skin, box, polys, px: (box[2] - box[0] + 1) * (box[3] - box[1] + 1), cpu, cpuStations, on, nRocks, last: (env.beasts && env.beasts.length) || (env.herds && env.herds.length) || (env.cockpit && env.cockpit.length) ? { beasts: (env.beasts || []).length, herds: (env.herds || []).length, cockpit: (env.cockpit || []).length } : null, phases: phasesOf(o.t || 0), ps: env.ps ? env.ps.U : null, preload: gctx && gctx.preload.length ? gctx.preload : null, glb: gctx ? gctx.stats : null, track: TS ? { stats: track, parts: TS.parts.size, bytes: TS.bytes, tris: TS.tris, bakes: TS.bakes } : null };
}

/** The clock's phases, worked out in float64 here and handed over small (the card's float32 holds a big t too coarsely for a blink): the sines' angles and the chase lights' moduli. */
export function phasesOf(t) {
  return {
    ph: [(t * 1.1) % TAU, (t * 1.6) % TAU, (t * 1.7) % TAU, (t * 2.2) % TAU, (t * 2.3) % TAU, (t * 3) % TAU, (t * 4) % TAU, 0],
    mod: [(t * 6) % 10, (t * 6) % 12, (t * 8) % 16, 0],
    t: t % 4096,
  };
}

/**
 * The shader's projection, for the tests and the page: a point in an instance's frame to the clip space the vertex
 * shader makes of it (x, y, z, w) for a picture W x H at focal length FOCAL; the window position it lands on (the
 * raster's own: x right, y down from the top, the card's framebuffer row j being the raster's row j) and 1/z. A
 * right-handed view: +x of the eye's right is right on the picture; the clip's y is flipped (-v.y) because the
 * raster's rows run down.
 */
export function clipOf(I, p, view) {
  const { W, H, FOCAL } = view, d = [p[0] * I.sc - I.q[0], p[1] * I.sc - I.q[1], p[2] * I.sc - I.q[2]];
  const v = I.rows.map((r) => r[0] * d[0] + r[1] * d[1] + r[2] * d[2]);
  const clip = [(v[0] * 2 * FOCAL) / W, (-v[1] * 2 * FOCAL) / H, v[2] - 2 * NEAR, v[2]];
  const win = v[2] > 0 ? [((clip[0] / clip[3] + 1) / 2) * W, ((clip[1] / clip[3] + 1) / 2) * H] : null;
  return { v, clip, win, iz: v[2] > 0 ? 1 / v[2] : 0 };
}
