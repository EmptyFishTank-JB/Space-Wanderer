// The system in three dimensions, drawn the way the cameras draw: into the
// 320×180 framebuffer, a pixel at a time. The sky is this system's own (its
// neighbors by their real directions, the galaxy's band, the nebulae near
// enough to see); the star and every world are spheres at their true size and
// distance, traced per pixel and textured fixed to their own surfaces so they
// turn with the world, not with the eye: oceans and clouds, rings in the
// equator's plane with the world's shadow across them, atmospheres glowing at
// the limb and filling the sky once you're down in one; the ground near the
// eye a mesh with real relief; the station a turning drum with its slot, and
// the lit hangar seen through it; the craft. All of it shares one depth
// buffer in meters, so a moon passes behind its planet and the station
// behind its host.
import { floraShown } from './flora-collide.js';
import { isLakeWorld, lakeWet, iceMarginM } from './lakes.js';
import { W as W0, H as H0, mix, mul, hex, hash, noise3, clamp01, glow, rect, line, strHash } from '../render/gfx.js';
import { FOCAL as FOCAL0, FOCAL_REF, setLens, bodyTexture, ringGeom, ringletK, ringProfile, ringBandAt, ATMO, typePalette, TEX_W, TEX_H, makeCanvas, rimOf, skyOf, CLOUD_C } from '../render/celestial.js';
import { HALO_OCC, haloSeen } from './gpu-fx.js';
import { ringLight, ringShadeLit, bandDust, dustOfK, fwdBoost, hgRel, G as GSCAT, HAZE, dustOf, aureoleK, airBack, airTint, silverAt, hazeK } from '../render/scatter.js';
import { ringShadowSoft, planetShadow } from '../render/ringlight.js';
import { fovRad } from '../render/fov.js';
import { lookAir, lookOfAny } from '../render/looks.js';
import { Raster, pack } from '../walk/raster.js';
import { v3, rotate, stationFrame, STATION, solid, latLon, atLatLon, relief, rockFrame, wetAt, standOf, inDrum, groundUnder, occluder, orbitOffset } from './world3d.js';
import { KM_PER_LS, companionPos } from '../space/system.js';
import { AERO_KINDS } from './aerostat.js';
import { wheelAngle } from './beetle-suspension.js';
import { satelliteMesh } from './poi.js';
import { charonMesh } from './charon.js';
import { bastionMesh } from './bastion.js';
import { faunaMesh, faunaFade, faunaGlowFade, SPECIES } from './fauna.js';
import { Herds, herdSpeciesOf, threatsOf } from './herds.js';
import { boltStart, boltGrow, boltPhase, thunderOf, hiddenThunder } from './lightning.js';
import { lifeStorms, mainNow } from './storm-life.js';
import { newFlash, flashStep, eachLit, lightsOf, lineOf, thunderOf3d, nearestKm, kindOf as flashKind, KINDS as FLASH_KINDS, deepChance, superChance, deepDist, lightningOf, bgChance, bgDist, GAP_KM, spiderChance, spiderDist, cloudGlows, glowThunder, HEAR_KM, warmGrowWorker } from './lightning3d.js';
import { cloudOffOf } from './weather.js';
import { oceanStationMesh } from './oceanmesh.js';
import { stationMesh, skiffMesh, beetleMesh, npcMesh, baseMesh, settlerMesh, canisterMesh, markerMesh, shipTypeMesh } from './models.js';
import { isSpeedMesh, speedMeshOf } from './speedermesh.js';
import { isVehicle, exhausts as vehicleExhausts, shadowTriangles, turnMatrix, turned, turnAbout, gearPose, gearPoint, gearDir } from '../vehicles/model.js';
import { posePoly, hiddenBy } from '../vehicles/cockpit.js';
import { hullPosePoly, jetPuffs } from '../vehicles/boarding.js';
import { drawSpeedCues } from './speedcues.js';
import { stationTextures, TEX_M } from './stationtex.js';
import { groundGrids, CELLS, groundMemo, seaDistance, groundColor, cellTransform } from './ground.js';
import { giantGlareK } from './giantstar.js';
import { C_KMS, dropAltitude } from './craft.js';
import { tintOf, TINT } from './gpu-overlays.js';
import { boomRecords } from './gpu-last.js';
import { shipModel } from '../render/hull3d.js';
import { LIGHT } from './gpu-models.js';
import { wpBeaconMesh } from './wpbeacon.js';
import { hullOf } from '../ships/index.js';
import { grainFor, grainBroad, grainRock, GRAIN } from './grain.js';
import { rockOf, ROCK_NEAR } from './rocks.js';
import { dryRock } from './gpu-terrain-dry-look.js';
import { scatterWindow, scatterLayer, hasScatter } from './scatter.js';
import { versionOf, TERRAIN_V2 } from './terrain-version.js';
import { weatherOf, sampleAir, greatOf, cloudBands, windShear } from './atmosphere.js';
import { greatCenter, GREAT_ASPECT } from './greatstorm.js';
import { auroraOf } from './aurora.js';
import { GiantAir } from './haze.js';
import { SeaPass, seaFar, cloudSheet, seaFarCtx, hazeBeta, hazeOver } from './sea-draw.js';
const HZ3 = [0, 0, 0, 0];
import { wetFrac, seaKOf, seaMaskOf } from './sea.js';
import { coneFalloff, rangeFalloff, sunSoft, softOn, smoothstep, bayer, glassGloss } from './lighting.js';
import { giantField, flowFrame, unlitAt, GiantFace } from './giantflow.js';
import { TrailBank, contrailK, smokeStrength, boostOf, clusterExhausts } from './engine-trail.js';
import { gcBurn, heatColor, heatGlow } from './gc-fx.js';
import { sunVisible } from './planetshine.js';
import { holeGas, makeView, traceRay, photonRing, reachB, reachOf, COMPANION_C, B_CRIT, jetAt, jetCurve, JET_LEN, JET_R0 } from './accretion.js';

// The picture's size and lens, as drawn this time: 320×180 by default; a render scale (the canvas drawn into, wider)
// draws more pixels across the same view: every width, height and focal length here follows it (setScale)
let W = W0, H = H0, FOCAL = FOCAL0, SCALE = 1;
/** A black hole's gas grid while the view turns (SpaceRenderer.gasGrid): the turn of the picture's axes from the grid's (rad) above which its rows are traced in the grid's own axes and read through a rotation, and how far the eye's direction may move from the one the grid was made for (rad) before it is made afresh. */
export const ROLL_MIN = 1e-4, C_JUMP = 0.02;
/** How far a creature's shape reaches from its middle (m), at a frame of its motion: for the patch it can cover. */
const meshRadii = new Map();
function meshRadius(sp, frame) {
  const key = `${sp}:${frame}`;
  if (!meshRadii.has(key)) { let r = 0; for (const p of faunaMesh(sp, frame)) for (const q of p.pts) r = Math.max(r, Math.hypot(q[0], q[1], q[2])); meshRadii.set(key, r + 1); }
  return meshRadii.get(key);
}
/** A creature's color, all told (its faces' mean), for when it's only a dot. */
const meshColors = new Map();
function meshColor(sp) {
  if (!meshColors.has(sp)) { const c = [0, 0, 0]; let n = 0; for (const p of faunaMesh(sp, 0)) if (p.c) { for (let i = 0; i < 3; i++) c[i] += p.c[i]; n++; } meshColors.set(sp, n ? c.map((v) => v / n) : [150, 150, 150]); }
  return meshColors.get(sp);
}
function setScale(s) { SCALE = s; W = Math.round(W0 * s); H = Math.round(H0 * s); FOCAL = FOCAL0 * s; }
/** A glow, its reach kept the same on screen at any render scale. */
const glowS = (ctx, c, x, y, r, a) => glow(ctx, c, x, y, r * SCALE, a);
const TAU = Math.PI * 2;
/** ms since t0, to a tenth (the renderer's own timings, this.stats). */
const since = (t0) => +(performance.now() - t0).toFixed(1);
// (a companion star's light, by its class: accretion.js COMPANION_C, which a feeding hole's star is drawn in too)
/** How many times the cells a feeding hole's grid is given when it has a companion star out at the edge of it (the star's edge wants fine cells). */

let skyTab = null;
/** The sky's per-picture numbers: each column's and row's ray offset (dx, dy, in focal lengths) and each pixel's 1 / ray length, kept while the picture's size and focal length are the same. */
function skyTable() {
  if (skyTab && skyTab.W === W && skyTab.H === H && skyTab.F === FOCAL) return skyTab;
  const dx = new Float64Array(W), dy = new Float64Array(H), il = new Float64Array(W * H);
  for (let x = 0; x < W; x++) dx[x] = (x + 0.5 - W / 2) / FOCAL;
  for (let y = 0; y < H; y++) dy[y] = -(y + 0.5 - H / 2) / FOCAL;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) il[y * W + x] = 1 / Math.sqrt(1 + dx[x] * dx[x] + dy[y] * dy[y]);
  return (skyTab = { W, H, F: FOCAL, dx, dy, il });
}

/**
 * The cells of one of detail()'s layers that hold something, round the eye: rows i of the latitude bands, each with its longitude cells j (ascending) that have an item, gathered over
 * the scan's own square plus DETAIL_KEEP more cells every way (cell(i, j) -> the item or null, the layer's own rule). Kept on the detail cache while the eye is within DETAIL_KEEP cells
 * of where it was gathered (rows and each row's longitude cell), so a frame's scan walks the cells with items only; gathered again, once the eye has gone that far, from the cells already worked out.
 */
export const DETAIL_KEEP = 3;
export function detailWindow(dc, li, ll, dth, nCell, cell) {
  const i0 = Math.floor(ll.lat / dth), W0 = (dc.wins ??= [])[li];
  if (W0 && W0.nCell === nCell && Math.abs(i0 - W0.ic) <= DETAIL_KEEP) {
    let ok = true;
    for (let r = i0 - nCell; r <= i0 + nCell && ok; r++) { const row = W0.rows[r - W0.i0]; if (!row || Math.abs(Math.floor(ll.lon / row.dph) - row.jc) > DETAIL_KEEP) ok = false; }
    if (ok) return W0;
  }
  const keep = DETAIL_KEEP, rows = [], iLo = i0 - nCell - keep, iHi = i0 + nCell + keep;
  for (let i = iLo; i <= iHi; i++) {
    const lat = (i + 0.5) * dth, dph = dth / Math.max(0.15, Math.cos(lat)), jc = Math.floor(ll.lon / dph), m = Math.ceil(nCell * dth / dph) + 1, js = [], its = [];
    for (let j = jc - m - keep; j <= jc + m + keep; j++) { const it = cell(i, j); if (it) { js.push(j); its.push(it); } }
    rows.push({ i, dph, jc, js, its, start: (jlo) => { let a = 0, b = js.length; while (a < b) { const mid = (a + b) >> 1; if (js[mid] < jlo) a = mid + 1; else b = mid; } return a; } });
  }
  return (dc.wins[li] = { nCell, ic: i0, i0: iLo, rows });
}
/** The cells worked out ahead of a layer coming into reach (detail()): from DETAIL_WARM.k times its reach's height down, DETAIL_WARM.ms of a frame (all layers together). */
export const DETAIL_WARM = { k: 3, ms: 0.6 };
/**
 * A layer's window's cells (the ones detailWindow will gather where the eye is now) put through cell() a slice at a time, until the frame's time (dc.warmUntil) is spent: cell() keeps what it works out, so
 * the window gathered later is the same, only cheaper. Begun again where the eye has moved past DETAIL_KEEP cells. True when the window round the eye is all worked out.
 */
export function warmCells(dc, li, ll, dth, nCell, cell) {
  const ic = Math.floor(ll.lat / dth), jc = Math.floor(ll.lon / (dth / Math.max(0.15, Math.cos((ic + 0.5) * dth))));
  let W = (dc.warm ??= [])[li];
  if (!W || W.nCell !== nCell || Math.abs(ic - W.ic) > DETAIL_KEEP || Math.abs(jc - W.jc) > DETAIL_KEEP) dc.warm[li] = W = { ic, jc, nCell, gen: warmCellsGen(ll, dth, nCell, cell), done: false };
  while (!W.done && performance.now() < (dc.warmUntil || 0)) if (W.gen.next().done) W.done = true;
  return W.done;
}
function* warmCellsGen(ll, dth, nCell, cell) {
  const i0 = Math.floor(ll.lat / dth), keep = DETAIL_KEEP;
  for (let i = i0 - nCell - keep; i <= i0 + nCell + keep; i++) {
    const lat = (i + 0.5) * dth, dph = dth / Math.max(0.15, Math.cos(lat)), jc = Math.floor(ll.lon / dph), m = Math.ceil(nCell * dth / dph) + 1;
    for (let j = jc - m - keep, k = 0; j <= jc + m + keep; j++, k++) { cell(i, j); if ((k & 7) === 7) yield; }
    yield;
  }
}
const CELLS_COMP = 2.6;
const exCache = new WeakMap(), castCache = new WeakMap(), castVehicle = new Map();
/** A model's triangles (its own frame, m), to cast its shadow: { length, size (its reach, m) } as an array of [a, b, c]. */
export function castTris(m) {
  if (m.mesh === 'speeder' && m.craft && isVehicle(m.craft)) {
    // (a Blender-made craft: its collision boxes' triangles, 60 to 84, not all its thousands)
    // (with its skids stowed, without their boxes)
    const ck = m.skid >= 0.5 ? `${m.craft}:stowed` : m.craft;
    let t = castVehicle.get(ck);
    if (!t) { t = shadowTriangles(m.craft, m.skid >= 0.5); t.size = Math.max(5, ...t.flat().map((p) => Math.hypot(p[0], p[1], p[2]))); castVehicle.set(ck, t); }
    return t;
  }
  const mesh = m.polys ? m.polys : isSpeedMesh(m) ? speedMeshOf(m) : m.mesh === 'ship' ? shipModel() : m.mesh === 'skiff' ? skiffMesh() : m.mesh === 'rover' ? beetleMesh(m.roverUtility, m.roverKit) : m.mesh === 'npc' ? npcMesh(m.cls) : shipTypeMesh(m.mesh, m.fit);
  if (!mesh) return null;
  let t = castCache.get(mesh);
  if (t) return t;
  t = [];
  if (m.mesh === 'ship') for (const q of mesh.tris) { if (q.kind !== 'glass' && q.kind !== 'window') t.push([q.a, q.b, q.c]); }
  else for (const q of mesh) for (let i = 1; i + 1 < q.pts.length; i++) t.push([q.pts[0], q.pts[i], q.pts[i + 1]]);
  let size = 5;
  for (const tr of t) for (const p of tr) size = Math.max(size, Math.hypot(p[0], p[1], p[2]));
  t.size = size;
  // (the corners once each: shadowCasts works a corner out once, not once for every triangle that has it)
  // (found by x, then y, then z in maps of numbers, not by a string made for every corner: the same corners in the same order, -0 and 0 one as before,
  // ~10 times cheaper: a Latchwing's 4,736 triangles were ~23 ms the first frame one cast a shadow, docs/engine/hitches.md)
  const at = new Map(), vs = [], ti = new Uint32Array(t.length * 3);
  for (let i = 0; i < t.length; i++) {
    const tr = t[i];
    for (let k = 0; k < 3; k++) {
      const p = tr[k];
      let ay = at.get(p[0]); if (!ay) at.set(p[0], (ay = new Map()));
      let az = ay.get(p[1]); if (!az) ay.set(p[1], (az = new Map()));
      let j = az.get(p[2]);
      if (j === undefined) { j = vs.length / 3; az.set(p[2], j); vs.push(p[0], p[1], p[2]); }
      ti[i * 3 + k] = j;
    }
  }
  t.vi = Float64Array.from(vs); t.ti = ti;
  castCache.set(mesh, t);
  return t;
}
/**
 * Fill a cast triangle (screen x, y and 1/z each) into the shadow mask: only pixels whose drawn depth is the ground's
 * there (within a little of the plane it was cast onto; on the sea, sea: the sea pass's sunShare, within its waves'
 * reach of the mean level); the pixels marked go on `hit`.
 */
function fillShadow(a, b, c, dep, mask, hit, sea = null) {
  const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), maxX = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), maxY = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  if (minX > maxX || minY > maxY) return;
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(area) < 1e-6) return;
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const px = x + 0.5, py = y + 0.5;
    const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area, w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area, w2 = 1 - w0 - w1;
    if (w0 < 0 || w1 < 0 || w2 < 0) continue;
    const k = y * W + x;
    if (mask[k]) continue;
    const zs = 1 / (w0 * a[2] + w1 * b[2] + w2 * c[2]), zp = dep[k] > 0 ? 1 / dep[k] : Infinity;
    if (Math.abs(zp - zs) > 0.6 + zs * (sea && sea[k] < 255 ? 0.12 : 0.025)) continue; // not the ground it falls on: the ship itself, something nearer, the sky
    mask[k] = 1; hit.push(k);
  }
}
const TRAIL_S = 2.2; // how long a burn's trail hangs where it was left (s)
/**
 * Where a model's drives burn from (its own frame, m): [{ p, d (the way the burn streams, unit), r (m) }]. A built hull
 * says where (swiveled as its drives stand); the survey ship's are its nozzles; any other hull's are its thrust lamps.
 */
export function exhaustsOf(m) {
  if (m.mesh === 'speeder' && m.craft && isVehicle(m.craft)) return vehicleExhausts(m.craft, m.swivel || null); // (its nozzles, where its pivots have them now)
  const HB = hullOf(m.mesh === 'npc' && m.cls ? m.cls.id : m.mesh);
  if (HB && HB.exhausts) return HB.exhausts(m.pose || {});
  const mesh = m.polys ? m.polys : isSpeedMesh(m) ? speedMeshOf(m) : m.mesh === 'ship' ? shipModel() : m.mesh === 'skiff' ? skiffMesh() : m.mesh === 'rover' ? null : m.mesh === 'npc' ? npcMesh(m.cls) : shipTypeMesh(m.mesh);
  if (!mesh) return [];
  let ex = exCache.get(mesh);
  if (ex) return ex;
  ex = [];
  if (m.mesh === 'ship') {
    // the survey ship: each nozzle's aft face, by the triangles drawn of it
    const byPart = new Map();
    for (const tr of mesh.tris) if (tr.kind === 'nozzle') { const b = byPart.get(tr.part) || []; b.push(tr.a, tr.b, tr.c); byPart.set(tr.part, b); }
    for (const pts of byPart.values()) {
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), zs = pts.map((p) => p[2]);
      const y = (Math.min(...ys) + Math.max(...ys)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2, r = Math.min(Math.max(...ys) - Math.min(...ys), Math.max(...zs) - Math.min(...zs)) / 2;
      ex.push({ p: [Math.min(...xs), y, z], d: [-1, 0, 0], r: Math.max(0.5, r * 0.8) });
    }
  } else {
    for (const q of mesh) {
      if (q.tag !== 'thrust') continue;
      const c = q.pts.reduce((s, p) => [s[0] + p[0] / q.pts.length, s[1] + p[1] / q.pts.length, s[2] + p[2] / q.pts.length], [0, 0, 0]);
      const e1 = v3.sub(q.pts[1], q.pts[0]), e2 = v3.sub(q.pts[2], q.pts[1]);
      let n = v3.norm(v3.cross(e1, e2));
      if (n[0] > 0) n = v3.mul(n, -1); // (aft)
      ex.push({ p: c, d: n, r: Math.max(0.3, Math.min(v3.len(e1), v3.len(e2)) / 2) });
    }
  }
  exCache.set(mesh, ex);
  return ex;
}
/** How much air a world has, for its glow and its haze (0 for none): its look's own, else its kind's (render-post.js's haze too). */
/**
 * A station's lamp, lit as it is at t (s): the slot's lights green and red by turns, the tunnel's chase lights running
 * in, the beacons blinking, the approach corridor's lights running in toward the slot, a pad's lights flashing for the
 * pad you're cleared to (pad); the rest steady. Its color, dimmed where it's between flashes.
 */
export function lampColor(p, t, pad = null) {
  // (the blinks ease in and out, not on and off: lighting.js softOn; the GLSL has the same, gpu-models-glsl.js)
  if (p.tag === 'slotL' || p.tag === 'slotR') { const a = softOn(Math.sin(t * 4), -0.2, 0.2); return mul(p.c, 0.3 + 0.7 * (p.tag === 'slotL' ? a : 1 - a)); }
  if (p.tag === 'chase') return mul(p.c, ((t * 6 + p.i) % 10) < 1.5 ? 1 : 0.25);
  if (p.tag === 'beacon') return mul(p.c, 0.2 + 0.8 * softOn(Math.sin(t * 2.2), 0.55, 0.85));
  if (p.tag === 'approach') return mul(p.c, (((12 - p.i) - t * 6) % 12 + 12) % 12 < 1.6 ? 1 : 0.28); // running in toward the slot
  if (p.tag === 'padlight') return pad === p.pad ? (((t * 8 + p.i) % 16) < 4 ? LIGHT.padLight : LIGHT.padDim) : mul(p.c, 0.45);
  return p.c;
}
export const atmoOf = (b) => (b.kind === 'star' ? 0 : lookAir(b.b) ?? (ATMO[b.atmosphere] || (['gas_giant', 'ice_giant'].includes(b.type) ? ATMO.giant : 0)));
/** How deep a world's air is (km). */
// ───────── a giant's weather, moving ─────────
/** How much faster than life a giant's clouds are seen to move (at life's pace, from orbit, they'd seem still). */
export const FLOW_SPEED = 1200;
/** s: how long each of a giant's two drifting samples runs before it fades out and starts over (a flow map's period). */
const FLOW_P = 240;
const flowCache = new Map();
/** A giant's drift by texture row: how many texels a second its clouds run east, by its jets. */
export function flowOf(b) {
  const key = `${b.id}:${b.R}:${b.seed}`;
  let f = flowCache.get(key);
  if (f) return f;
  const Wx = weatherOf(b);
  f = new Float32Array(TEX_H);
  for (let j = 0; j < TEX_H; j++) {
    const lat = (j / (TEX_H - 1) - 0.5) * Math.PI;
    let east = 0;
    for (const jt of Wx.jets) east += jt.eastMS * Math.exp(-(((lat - jt.latitude) / jt.width) ** 2));
    f[j] = ((east * FLOW_SPEED * (Wx.flowK ?? 1)) / (b.R * 1000 * Math.max(0.15, Math.cos(lat)))) * (TEX_W / TAU); // (flowK: a giant whose winds are fast for its size seen drifting slower)
  }
  if (flowCache.size > 32) flowCache.delete(flowCache.keys().next().value);
  flowCache.set(key, f);
  return f;
}
/** A texture's color at (fu, fv) texels, smoothly between them, into out[0..2], and its glow (0..1) into out[3]. */
function texAt(tex, fu, fv, out) {
  fu %= TEX_W; if (fu < 0) fu += TEX_W;
  const i0 = fu | 0, j0 = fv | 0, i1 = (i0 + 1) % TEX_W, j1 = j0 + 1 < TEX_H ? j0 + 1 : j0, wu = fu - i0, wv = fv - j0;
  const D = tex.data, p00 = (j0 * TEX_W + i0) * 3, p10 = (j0 * TEX_W + i1) * 3, p01 = (j1 * TEX_W + i0) * 3, p11 = (j1 * TEX_W + i1) * 3;
  for (let q = 0; q < 3; q++) out[q] = (D[p00 + q] * (1 - wu) + D[p10 + q] * wu) * (1 - wv) + (D[p01 + q] * (1 - wu) + D[p11 + q] * wu) * wv;
  out[3] = tex.glow ? tex.glow[j0 * TEX_W + i0] / 255 : 0;
  return out;
}
const tA = [0, 0, 0, 0];
/**
 * A giant's color where its clouds are at time t (s), for (fu, fv) the texels fixed to the world: each band carried
 * east or west by its jet (two samples, each drifting a while then fading as the other takes over, so the drift goes
 * on without smearing the bands), and the bands' edges rippling as the weather passes. Into out[0..3] as texAt.
 */
export function giantAt(tex, flow, fu, fv, t, out) {
  const lat = (fv / (TEX_H - 1) - 0.5) * Math.PI, lon = (fu / TEX_W) * TAU, tw = t * 0.04;
  fv += 0.55 * Math.sin(lon * 6 + lat * 9 + tw * 1.3) + 0.3 * Math.sin(lon * 13 - lat * 21 - tw * 0.9);
  fu += 0.9 * Math.sin(lat * 17 + lon * 3 - tw * 0.7);
  fv = Math.max(0, Math.min(TEX_H - 1.001, fv));
  const r = flow[Math.round(fv)], ph = ((t % FLOW_P) + FLOW_P) % FLOW_P, ph2 = (ph + FLOW_P / 2) % FLOW_P;
  const a = 1 - Math.abs((ph * 2) / FLOW_P - 1);
  texAt(tex, fu - r * ph, fv, tA);
  texAt(tex, fu - r * ph2, fv, out);
  for (let q = 0; q < 4; q++) out[q] = tA[q] * a + out[q] * (1 - a);
  return out;
}

/**
 * The weather clock for a frame (giantflow.js): the frame's own (o.wt), else the game's (its scene's mission time and
 * the lead the clouds have gained on it, as the pilot keeps it), else the frame's time at FLOW_SPEED (the tools' and the
 * tests' pictures, the same as ever for the same o.t).
 */
export const weatherTime = (o) => (o.wt != null ? o.wt : o.scene && o.scene.wlead != null && o.scene.mt != null ? o.scene.mt + o.scene.wlead : (o.t || 0) * FLOW_SPEED);

/**
 * Lightning in a giant's storms this moment, as seen from above: [x, y, z (a body-fixed direction), reach (1 - cos of
 * its angular size), strength]. A few cells at a time in the storm's wall (where the weather has the storm at mission
 * time mt) and along the bands, each lit for a moment, a fresh draw each eighth of a second (of t).
 */
function stormFlashes(b, mt, t) {
  const Wx = weatherOf(b), tick = Math.floor(t * 8), out = [], seed = (b.seed || 1) % 997;
  // (the weather's storm as its life has it, and the lifecycle storms' lightning: a newborn outbreak a hotspot; storm-life.js, 2027-01-02)
  const M = mainNow(Wx, mt), mk = Math.min(1, Math.max(M.k, 1.2 * M.ob)), slon = M.lon, G = greatOf(Wx), LS = lifeStorms(Wx, mt);
  let actSum = 0;
  for (const L of LS) actSum += L.act;
  for (let k = 0; k < 10; k++) {
    const mainCell = k < 6 && !(G && k >= 4), jetCell = !mainCell && !(G && k >= 4 && k < 8);
    if (hash(tick, 60 + k, seed) > (G && k >= 4 && k < 8 ? 0.7 : mainCell ? 0.45 * mk : jetCell && actSum > 0 ? Math.min(0.85, 0.45 + 0.5 * actSum) : 0.45)) continue;
    let lat, lon;
    // (a jet's cell goes to a lifecycle storm, by how much lightning each has, as often as they have it)
    if (jetCell && actSum > 0 && hash(tick, 65 + k, seed) < Math.min(0.9, actSum)) {
      let pick = hash(tick, 85 + k, seed) * actSum, L = LS[0];
      for (const x of LS) { pick -= x.act; L = x; if (pick <= 0) break; }
      const r = 0.2 + 0.7 * hash(tick, 70 + k, seed), th = hash(tick, 80 + k, seed) * TAU;
      lat = L.lat + r * Math.sin(th) * L.w; lon = L.lon + (r * Math.cos(th) * 1.25 * L.w) / Math.max(0.1, Math.cos(lat));
      const cl = Math.cos(lat), size = 0.0012 + hash(tick, 90 + k, seed) * 0.0028;
      out.push([cl * Math.cos(lon), cl * Math.sin(lon), Math.sin(lat), (size * size) / 2, 0.35 + 0.5 * hash(tick, 95 + k, seed) * Math.min(1, 0.5 + L.act)]);
      continue;
    }
    if (G && k >= 4 && k < 8) {
      // (a great storm's: in its eyewall, or out along a spiral band's crest; greatstorm.js)
      const c = greatCenter(G, mt), wallK = hash(tick, 75 + k, seed) < 0.6, th = hash(tick, 80 + k, seed) * TAU;
      const r = wallK ? G.wall * (0.85 + 0.35 * hash(tick, 70 + k, seed)) : G.wall * 1.6 + 1.2 * hash(tick, 70 + k, seed);
      // (on a band: the angle whose band crest passes at this radius, cos(arms·θ + sgn·pitch·ln r) = 1)
      const ang = wallK ? th : (-Math.sign(G.windMS) * G.pitch * Math.log(r + 0.05) + TAU * Math.floor(th * G.arms / TAU)) / G.arms;
      lat = c.lat + r * Math.sin(ang) * G.width; lon = c.lon + (r * Math.cos(ang) * GREAT_ASPECT * G.width) / Math.max(0.1, Math.cos(lat));
    } else if (k < 6) {
      // (in the wall round the eye, 0.4 to 0.8 of its width out)
      const r = 0.4 + 0.4 * hash(tick, 70 + k, seed), th = hash(tick, 80 + k, seed) * TAU;
      lat = M.lat + r * Math.sin(th) * M.w; lon = slon + (r * Math.cos(th) * 1.5 * M.w) / Math.max(0.1, Math.cos(lat));
    } else {
      const jet = Wx.jets[k % Wx.jets.length];
      lat = jet.latitude + (hash(tick, 70 + k, seed) - 0.5) * jet.width; lon = hash(tick, 80 + k, seed) * TAU;
    }
    const cl = Math.cos(lat), size = 0.0012 + hash(tick, 90 + k, seed) * 0.0028;
    out.push([cl * Math.cos(lon), cl * Math.sin(lon), Math.sin(lat), (size * size) / 2, 0.35 + 0.5 * hash(tick, 95 + k, seed)]);
  }
  return out;
}

/** How near a giant's cloud tops (km) its air is drawn as a medium to fly in, in place of its painted sphere. */
export const CLOUD_KM = 600;
/** How many pixels across a block of a giant's air is, a ray to each (at the picture's own scale): smoothly between. */
const AIR_BLOCK = 4;
/** A giant you're near enough to that its clouds are drawn as layers to fly among. */
export const inClouds = (b, cam) => b.kind !== 'star' && !solid(b) && v3.len(v3.sub(cam.p, b.c)) - b.R < CLOUD_KM;
export const airDepth = (b) => Math.min(320, Math.max(40, b.R * 0.02)) * (b.atmosphere === 'thin' ? 0.6 : 1);
const rimColor = (b) => rimOf(b.b);
/** A world's sky from inside its air (and the haze over its ground): its look's own, or its limb's color. */
const skyColor = (b) => skyOf(b.b);
const baseColor = (b) => { const pal = typePalette(b.b); return pal.a || pal.ocean || pal.base || [180, 180, 180]; };
/**
 * A world too far to show a disc, as a speck: at (sx, sy) on the screen, pr its radius in pixels (under one), cz how
 * far ahead (km). Returns { kind: 'speck', b, x, y (its pixel), iz (its depth), star, c, a (its color and how bright:
 * a world's by its size and phase; a star's its glow's), sx, sy, pr }, or null off the screen. Reads nothing drawn.
 */
function speckOf(b, o, sx, sy, pr, cz) {
  const x = Math.floor(sx), y = Math.floor(sy);
  if (x < 0 || y < 0 || x >= W || y >= H) return null;
  const iz = 1 / (cz * 1000);
  if (b.kind === 'star') return { kind: 'speck', b, x, y, iz, star: true, c: hex(b.b.color || '#ffffff'), a: 0.7, sx, sy, pr };
  const toCam = v3.norm(v3.sub(o.cam.p, b.c)), Ld = v3.norm(v3.mul(b.c, -1));
  const phase = (1 + v3.dot(toCam, Ld)) / 2;
  const a = clamp01(0.1 + pr * 14) * (0.25 + 0.75 * phase);
  const c = mix(baseColor(b), [255, 255, 255], 0.35);
  return { kind: 'speck', b, x, y, iz, star: false, c, a, sx, sy, pr };
}
/**
 * A star's corona round its disc (sphereSetup's record; w the picture's width): the glow cloud() lays on the sky behind
 * anything solid, { x, y (its middle), rad, c, a }, or null for none (only where the star's middle really is ahead: never
 * a corner of the screen). The GPU's worlds draw it from here too (gpu-worlds.js).
 */
export function coronaOf(S, w) {
  if (!(S.star && S.cz > 0 && S.centered)) return null;
  const pr0 = S.prad === Infinity ? w : S.prad;
  return { x: S.sx, y: S.sy, rad: Math.min(400, pr0 * 2.4 + 10), c: hex(S.b.b.color || '#ffffff'), a: 0.55 };
}

/** The sky as world directions: the neighbors, the band, the nebulae. Cached per system. */
const skyCache = new Map();
export function skyPoints(sky, key) {
  let s = skyCache.get(key);
  if (s) return s;
  const dir = (az, el) => [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
  const stars = sky.stars.map((st) => ({ d: dir(st.az, st.el), c: st.c, a: clamp01(0.25 + (6.2 - st.m) / 5), big: st.m < 1.2, m: st.m }));
  // the band: its points as seen from this system (render/skyband.js)
  const band = sky.band.points.slice();
  // the faint field of distant stars (as thick as the galaxy's light round this system)
  const fieldK = sky.band.field;
  for (let i = 0; i < 900; i++) {
    const az = hash(i, 6, 404) * TAU, el = Math.asin(hash(i, 7, 404) * 2 - 1);
    band.push({ d: dir(az, el), a: (0.08 + hash(i, 8, 404) * 0.25) * fieldK, c: [200, 200, 220] });
  }
  const nebulae = sky.nebulae.filter((n) => !n.inside).map((n) => ({ d: dir(n.az, n.el), ang: n.ang, c: Array.isArray(n.color) ? n.color : hex(n.color || '#8866aa'), a: 0.35 * n.bright, seed: strHash(n.id) % 1000 }));
  // the constellations (sky.js's asterisms): each a short figure of bright stars, and its name
  const figures = (sky.asterisms || []).map((a) => ({ name: a.name, ds: a.stars.map((st) => dir(st.az, st.el)) }));
  s = { stars, band, nebulae, figures };
  if (skyCache.size > 8) skyCache.delete(skyCache.keys().next().value);
  skyCache.set(key, s);
  return s;
}

// (a creature's own light: its nodes how many times as bright as a lit surface of their color, and the smudge of light
// it sheds round it, at its brightest, as a share of that color)
const GLOW_GAIN = 2.5, SMUDGE = 0.7;
/** A kind's glowing parts at a frame of its mesh (the 'glow' lamps): each one's middle (m, in the mesh's own axes), color and pulse phase. Kept. */
const GLOW_NODES = new Map();
function glowNodes(sp, frame) {
  const key = `${sp}:${frame}`;
  if (!GLOW_NODES.has(key)) {
    const out = [], by = new Map(); // (by: the Blender Knockbell's glowing faces are a hundred; they are gathered into one light a tier, p.node)
    for (const p of faunaMesh(sp, frame)) if (p.tag === 'glow') {
      const n = p.pts.length, v = [0, 0, 0];
      for (const q of p.pts) { v[0] += q[0] / n; v[1] += q[1] / n; v[2] += q[2] / n; }
      if (p.node == null) { out.push({ v, c: p.c, i: p.i || 0 }); continue; }
      let g = by.get(p.node);
      if (!g) { g = { v: [0, 0, 0], c: p.c, i: p.node, n: 0 }; by.set(p.node, g); out.push(g); }
      g.n++; for (let a = 0; a < 3; a++) g.v[a] += v[a];
    }
    for (const g of by.values()) { for (let a = 0; a < 3; a++) g.v[a] /= g.n; }
    GLOW_NODES.set(key, out);
  }
  return GLOW_NODES.get(key);
}

/** The survey ship's lamp polygons for modelMeshOf: none (its hull is hull3d.js shipModel's triangles, drawn apart, which have no lamps; it once fell through to the marker's mesh and its halos drew the marker's green beacon 15 m over the ship, on no polygon: docs/lamp-occlusion/README.md). */
const SHIP_NO_POLYS = Object.freeze([]);
/** A model's mesh (the polygons of its kind, in its own axes). */
export function modelMeshOf(m) {
  return m.polys ? m.polys : m.mesh === 'ship' && HALO_OCC.on ? SHIP_NO_POLYS : isSpeedMesh(m) ? speedMeshOf(m) : m.mesh === 'wpbeacon' ? wpBeaconMesh() : m.mesh === 'skiff' ? skiffMesh() : m.mesh === 'rover' ? beetleMesh(m.roverUtility, m.roverKit) : m.mesh === 'npc' ? npcMesh(m.cls) : m.mesh === 'base' ? baseMesh() : m.mesh === 'oceanbase' ? oceanStationMesh(m.lod || 0) : m.mesh === 'bastion' ? bastionMesh(m.doorK || 0, m.size || 'outpost', m.style || 'spire') : m.mesh === 'satellite' ? satelliteMesh() : m.mesh === 'charon' ? charonMesh() : m.mesh === 'fauna' ? faunaMesh(m.sp, m.frame) : m.mesh === 'aerostat' ? AERO_KINDS[m.kind].mesh() : m.mesh === 'aerotube' ? AERO_KINDS[m.kind].tube(m.padN, m.k) : m.mesh === 'settler' ? settlerMesh(m.suit, m.frame) : m.mesh === 'canister' ? canisterMesh() : shipTypeMesh(m.mesh, m.fit) || markerMesh();
}
/** A model's lamp polygon, lit as it is at t (s): the thrust by the burn, a glow breathing, a sparkle, a nav light or beacon easing on and off (softOn), the rest steady. */
export function modelLamp(p, m, t) {
  if (p.tag === 'thrust') return mul(p.c, 0.25 + 0.75 * Math.max(m.thrust || 0, m.charge || 0));
  if (p.tag === 'glow') return mul(p.c, 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.6 - (p.i || 0))));
  if (p.tag === 'sparkle') return mul(p.c, 0.45 + 0.55 * Math.max(0, Math.sin(t * 2.3 + (p.i || 0))) ** 10);
  if (p.tag === 'beacon' || p.tag === 'nav') return mul(p.c, 0.3 + 0.7 * softOn(Math.sin(t * 3)));
  return p.c;
}
/**
 * An orbit's ring as the card takes it (gpu-fx.js ring): [centre, A, B] (world km) so that the line's points are centre + A cos a + B sin a. A Kepler orbit is an ellipse (its offset is affine in cos a and sin a: read at
 * 0, a quarter and a half turn), a moon's is a circle in its own tilted plane, any other flat.
 */
export function ringOf(g) {
  if (g.kep) {
    const P0 = orbitOffset(g.kep, 0, 0), P1 = orbitOffset(g.kep, 0, Math.PI / 2), P2 = orbitOffset(g.kep, 0, Math.PI), m = [(P0[0] + P2[0]) / 2, (P0[1] + P2[1]) / 2, (P0[2] + P2[2]) / 2];
    return [v3.add(g.c, m), v3.mul(v3.sub(P0, P2), 0.5), v3.sub(P1, m)];
  }
  if (g.e1) return [g.c, v3.mul(g.e1, g.rad), v3.mul(g.e2, g.rad)];
  return [[g.c[0], g.c[1], g.c[2] + g.z], [g.rad, 0, 0], [0, g.rad, 0]];
}
// ───────── points of light: the halo each lit lamp throws ─────────
/** The tags of the lamps that glow: nav lights, beacons, the slot's and the pads' lights, a post's lamp, the rover's headlamps, a hull's glow. */
const HALO_TAGS = new Set(['nav', 'beacon', 'slotL', 'slotR', 'padlight', 'approach', 'chase', 'post', 'roverHeadlight', 'glow']);
const LAMP_PTS = new WeakMap();
/** A mesh's glowing lamps (kept): [{ v: its middle, in the mesh's axes, p: the polygon, r: its half width (m) }]. */
function lampPoints(mesh) {
  let out = LAMP_PTS.get(mesh);
  if (out) return out;
  out = [];
  for (const p of mesh) {
    if (p.kind !== 'lamp' || !HALO_TAGS.has(p.tag) || !p.pts || p.gear) continue;
    const n = p.pts.length, v = [0, 0, 0];
    for (const q of p.pts) { v[0] += q[0] / n; v[1] += q[1] / n; v[2] += q[2] / n; }
    let r = 0;
    for (const q of p.pts) r = Math.max(r, Math.hypot(q[0] - v[0], q[1] - v[1], q[2] - v[2]));
    out.push({ v, p, r });
  }
  LAMP_PTS.set(mesh, out);
  return out;
}
/** How far off a lamp's halo is seen (m), and how it eases out to nothing there. */
const HALO_FAR0 = 1500, HALO_FAR1 = 6000, HALO_MAX = 56;

/** 0 to 1 smoothly over x in 0..1 (clamped). */
const smooth01 = (x) => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };
export class SpaceRenderer {
  /**
   * The processor's old fallbacks for the card's models pass, back (a switch for before/after pictures in one page, tools/models-card.mjs; false in the game): every
   * station and model drawn here where a black hole's lens bent any one of them, and where the card had none of them on the picture this frame.
   */
  static oldFallbacks = false;
  /** The drives' old trail of puffs on the card too (a switch for before/after pictures, tools/trail-shots.mjs; false in the game: the card draws engine-trail.js's ribbons). */
  static oldTrails = false;
  /**
   * The old order in a giant's air, back (a switch for before/after pictures, tools/air-occlusion-shots.mjs; false in the game): the card's effects (beams, the plumes' discs, the lamps' halos) laid into the
   * frame before the air's pass, which fogged them by the depth behind them and painted them out over the giant's disk; the trails fogged by one reach; the streaks of ships in gravitational cruise not
   * dimmed by the air. docs/air-occlusion/README.md
   */
  static oldAirFx = false;
  /**
   * The far ships in gravitational cruise in a giant's air as they were dimmed before 2027-01-02 (a switch for before/after pictures, tools/air-occlusion-shots.mjs; false in the game): on the card, each streak and
   * flash dimmed by one ray the processor marched through its pixel (render-post.js airProbe). That ray is the processor's air, not the card's march: in Mavis 1102's great storm it let 0.82 through to a ship
   * 300 km off where the card's air lets 0.15 (the HIGH preset, docs/air-occlusion/shots-gc/run.json), so the streak and its glare were drawn crisp over the decks. Now the card's shaders read the air's own fog map at each pixel. docs/air-occlusion/README.md
   */
  static oldGcAir = false;
  constructor() {
    this.bufs = {};
    this.use(1);
    this.stats = {};
  }
  /** The raster, its image and its layer for a render scale (made once each), and the module's sizes set to it. */
  use(s) {
    setScale(s);
    const key = `${s}:${W}`; // (the scale and the picture's width as it is now)
    let b = this.bufs[key];
    if (!b) {
      // (the raster's scale is the render scale, whatever lens the last frame left: worked out as it always was, at the reference lens)
      const R = new Raster(W, H, FOCAL, (FOCAL_REF * s) / FOCAL_REF), img = typeof ImageData !== 'undefined' ? new ImageData(R.bytes, W, H) : null;
      b = this.bufs[key] = { R, img, layer: img ? makeCanvas(W, H) : null };
    }
    this.R = b.R; this.img = b.img; this.layer = b.layer; this.scale = s;
  }

  /**
   * Draw the scene. o: { scene, sky, cam: { p (world km), f, r, u }, t,
   * craft (the one flown, for the dust and the effects), models: [{ mesh:
   * 'ship' | 'skiff' | 'rover', p, f, r, u, thrust }], pad (assigned pad) }.
   * With `into` (a Raster already holding an interior), only what's outside is drawn behind it.
   */
  render(ctx, o, scale = null) {
    // the render scale: the canvas drawn into, as wide as the picture's 320 or wider (drawn in its own pixels, compose)
    const cw = ctx && ctx.canvas && ctx.canvas.width, sc = cw && cw > W0 ? Math.round((cw / W0) * 2) / 2 : 1;
    this.use(scale ?? sc);
    // (the frame's lens, in radians across: o.fov where the view has its own (the speeder's widens with its speed, the free camera's zoom: each already
    // the FIELD OF VIEW setting plus its own), else the setting itself, src/render/fov.js. Put in celestial.js too (setLens), for what projects after: the HUD, the picks)
    setLens(o.fov > 0.3 && o.fov < 2.6 ? o.fov : fovRad());
    FOCAL = FOCAL0 * SCALE; this.R.focal = FOCAL; // (the celestial.js lens times the render scale: setScale's own, to the bit)
    this.lens = null; // (a black hole's lens, this frame: set once the worlds are drawn)
    const R = this.R, { scene, cam } = o;
    R.beginBasis([0, 0, 0], cam.f, cam.r, cam.u);
    this.o = o;
    this.flashes = [];
    this.airFrame = null; // (a giant's air this frame, once marched: giantAir)
    this.seaSun = null; // (the sea's sunlit share by pixel, once its pass has drawn it: a shadow on water takes only that)
    const air = this.skyFill(o);
    this.airNow = air; this.psNow = null; // (the trails' light: the sky's, and the worlds' once the models' pass has worked it out: render-post.js)
    this.drawSky(o, air);
    // the worlds, farthest first
    const near = this.groundBody(o);
    const list = scene.bodies.map((b) => ({ b, d: v3.len(v3.sub(b.c, cam.p)) })).sort((a, b) => b.d - a.d);
    const tm = (k, t0) => { this.stats[k] = since(t0); };
    let t0 = performance.now();
    this.worlds(o, air, list, near);
    tm('worlds', t0); t0 = performance.now();
    if (o.orbits !== false && !o.jump && !(air && air.k > 0.15) && !list.some(({ b }) => inClouds(b, cam))) { this.orbits(o); this.wells(o); } // (none in the air, nor down in a giant's clouds, day or night; nor in Continuum's jump, where the picture is stretched past the frame: the lines would smear into walls)
    // a black hole bends the light from behind it: drawn now, over the sky, the worlds and their orbits, and the ships
    // out in its field or beyond it; then the station and the ships between it and you, whose light never passes near it
    this.lens = this.lensFor(o);
    const bent = [], rest = [];
    for (const m of o.models || []) (this.lensBends(o, m.p, m) ? bent : rest).push(m);
    for (const m of bent) this.model(m, o);
    this.exotic(o);
    const stations = scene.stations || (scene.station ? [scene.station] : []);
    this.rocksDone = false; this.stats.gpuScene = null; this.stats.gpuModels = null; this.stats.gpuProps = null; this.stats.gpuCity = null; this.stats.gpuCityLife = null; this.stats.gpuCityLife = null;
    // (the graphics card, where it's chosen, draws all the stations, ships and rocks in one pass: render-post.js sceneOnCard. The ones a black hole's lens bends were drawn
    // here, above, before the lens; the rest are the card's as anywhere: drawn after the lens either way, so the order is the processor's. They all stayed here once:
    // SpaceRenderer.oldFallbacks, docs/engine/models-card.md)
    this.ringField = this.ringRocksPlan(o); // (a ring's or a belt's field of rocks the card draws (render-post.js ringRocksOnCard): then the models' pass leaves the ring's rocks to it)
    if ((bent.length && SpaceRenderer.oldFallbacks) || !this.sceneOnCard(o, stations, rest)) {
      for (const st of stations) this.station(o, st); // (each of the system's: the near one in full, the rest specks)
      // (a race's track handed over for the card (o.track: src/flight/gpu-track.js) that the card did not draw: the processor's own version of it, at the processor's budgets;
      // drawn at the place in the models' order the session would have put it (o.track.slot), so coplanar polygons (the hazards' strips on the deck) fall as they do without a hand-off)
      const tk = this.trackModels(o), slot = tk.length ? (o.models || []).slice(0, Math.max(o.track.slot | 0, 0)).filter((m) => !bent.includes(m)).length : -1; // (o.track.slot: how many of the models come before it)
      rest.forEach((m, i) => { if (i === slot) for (const t of tk) this.model(t, o); this.model(m, o); });
      if (slot === rest.length) for (const t of tk) this.model(t, o);
    }
    if (o.props) this.propsOnCard(o); // (a course from a file's trackside pieces: the card's alone, GPU-first; the processor draws none)
    this.cityOnCard(o, near); // (a settled world's city, near it: the card's alone, GPU-first; the processor draws none)
    if (this.ringField) this.ringRocksOnCard(o); // (the ring's rocks, pebbles to mountains, and the solid ones among them: the card's alone, docs/ring-rocks/README.md)
    this.cloudFadeOnCard(o); // (what was drawn after the clouds fades into them)
    this.lightsOnCard(o); // (the settled worlds' night lights and the haze over their cities, from orbit to the ground: the card's alone)
    this.gradeOnCard(o); // (the light's grade on Kelvaris and Nyxar: the card's alone)
    this.shadows(o);
    this.plumes(o);
    if (o.rocks && o.rocks.length) { if (!(this.ringField && this.ringField.drawn)) this.rocks(o); this.beltHaze(o); }
    tm('things', t0);
    if (o.spots && o.spots.length) { t0 = performance.now(); this.spotlight(o); tm('lights', t0); }
    t0 = performance.now(); this.halos(o); tm('halos', t0);
    this.underOver(o, near); // (an eye under a world's sea: the water between it and what is drawn, the card's alone, gpu-under.js)
    if (this.airFrame) {
      // in a giant's air: everything drawn so far (the ships, the aerostats, the fauna, your own hull) fogged by the air
      // between it and the eye, then the cockpit you look out of
      this.beams(o);
      t0 = performance.now(); this.airOver(o); tm('airOver', t0);
      this.trailsLate(o);
      if (o.cockpit) this.cockpit(o);
    } else {
      if (o.cockpit) this.cockpit(o);
      this.beams(o);
    }
    this.dust(o);
    if (o.speedCues) this.speedCues(o);
    this.splashes(o);
    this.compose(ctx, o, air);
  }

  /** The speeder's cues (the wakes' lines, the spray's puffs, the streaks): depth-tested into the raster, or noted for the card's frame to lay in (BL, render-post.js). */
  speedCues(o) { drawSpeedCues(o, { R: this.R, BL: this.BL, FX: this.FX, W, H, FOCAL, pack, hash }); }
  /** The spray where the craft's hull meets water (splash.js): the card's alone, nothing here. */
  splashes() {}
  /** The grade of a world's light (gpu-alien-air.js): the card's alone, nothing here. */
  gradeOnCard() {}

  // ───────── the sky ─────────
  /** Inside a world's air: how much of the sky it fills, and its color. */
  skyFill(o) {
    const { scene, cam } = o;
    let best = null;
    for (const b of scene.bodies) {
      const a = atmoOf(b);
      if (!a) continue;
      const D = airDepth(b), alt = v3.len(v3.sub(cam.p, b.c)) - b.R;
      if (alt > D) continue;
      const up = v3.norm(v3.sub(cam.p, b.c)), L = v3.norm(v3.mul(cam.p, -1));
      const sun = clamp01(v3.dot(up, L) * 2.5 + 0.3);
      const L0 = lookOfAny(b.b), k = (L0 && L0.skyK != null ? L0.skyK : a) * Math.min(1, 1.3 * (1 - Math.max(0, alt) / D)) * sun; // (skyK: a look's sky drawn stronger than its thin air, Mars's)
      if (!best || k > best.k) best = { b, k, up, L, c: skyColor(b), fs: solid(b) ? dustOf(b.b) : 0 };
    }
    return best;
  }

  drawSky(o, air) {
    const R = this.R, col = R.color, { cam } = o;
    const f = cam.f, r = cam.r, u = cam.u;
    if (air && air.k > 0.02) {
      const { up, L, c, k, fs } = air; // (fs: its dust, the glow it scatters forward round the star: scatter.js)
      // (a pixel's direction is f + r dx + u dy, so its dots with the up and star directions are linear in dx and dy: worked out from the row's and the column's own, with the 1/length of each pixel's ray kept per picture size)
      // (a view that has not moved since the last frame (parked, the star where it was): the same sky, copied from the last one's, not worked out again)
      const KV = this.skyKey || (this.skyKey = new Float64Array(24)), kv = [f[0], f[1], f[2], r[0], r[1], r[2], u[0], u[1], u[2], up[0], up[1], up[2], L[0], L[1], L[2], k, c[0], c[1], c[2], fs, W, H, FOCAL, 0];
      let same = !!this.skyKept && this.skyKept.length === col.length;
      for (let i = 0; i < 24 && same; i++) if (Math.abs(kv[i] - KV[i]) > 1e-7) same = false;
      if (same) col.set(this.skyKept);
      else {
      const T = skyTable(), fu = f[0] * up[0] + f[1] * up[1] + f[2] * up[2], ru = r[0] * up[0] + r[1] * up[1] + r[2] * up[2], uu = u[0] * up[0] + u[1] * up[1] + u[2] * up[2];
      const fL = f[0] * L[0] + f[1] * L[1] + f[2] * L[2], rL = r[0] * L[0] + r[1] * L[1] + r[2] * L[2], uL = u[0] * L[0] + u[1] * L[1] + u[2] * L[2], k08 = k * 0.8;
      const c0 = c[0], c1 = c[1], c2 = c[2], w = W, hh = H, dxT = T.dx, dyT = T.dy, ilT = T.il; // (the picture's size and the tables in locals: module variables are read again each time round)
      for (let y = 0; y < hh; y++) {
        const dy = dyT[y], a0 = fu + uu * dy, b0 = fL + uL * dy, row = y * w;
        for (let x = 0; x < w; x++) {
          const dx = dxT[x], il = ilT[row + x], zu = (a0 + ru * dx) * il, sc = (b0 + rL * dx) * il, h = 1 - (zu > 0 ? zu : 0), s = sc > 0 ? sc : 0;
          const s2 = s * s, s4 = s2 * s2, kk = k * (0.4 + 0.6 * h * h) + k08 * s4 * s4 * s2 * s2 + (fs > 0 ? k * aureoleK(fs, sc) : 0); // (s^12: s4 * s4 * s4 as it was)
          // (pack's own sums, without an array a pixel)
          const r0 = (3 + c0 * kk) | 0, g0 = (4 + c1 * kk) | 0, b0c = (9 + c2 * kk) | 0;
          col[row + x] = (255 << 24) | ((b0c < 0 ? 0 : b0c > 255 ? 255 : b0c) << 16) | ((g0 < 0 ? 0 : g0 > 255 ? 255 : g0) << 8) | (r0 < 0 ? 0 : r0 > 255 ? 255 : r0);
        }
      }
      KV.set(kv); (this.skyKept && this.skyKept.length === col.length ? this.skyKept : (this.skyKept = new col.constructor(col.length))).set(col);
      }
    } else col.fill(pack([2, 3, 8]));
    const sk = o.sky ? skyPoints(o.sky, o.scene.sys.id) : null;
    if (!sk) return;
    const dim = air ? clamp01(1 - air.k * 1.8) : 1;
    if (dim <= 0.01) return;
    const put = (d, c, a, big) => {
      const z = d[0] * f[0] + d[1] * f[1] + d[2] * f[2];
      if (z < 0.05) return;
      const x = Math.floor(W / 2 + (FOCAL * (d[0] * r[0] + d[1] * r[1] + d[2] * r[2])) / z), y = Math.floor(H / 2 - (FOCAL * (d[0] * u[0] + d[1] * u[1] + d[2] * u[2])) / z);
      this.add(x, y, c, a * dim);
      if (big) { this.add(x + 1, y, c, a * dim * 0.4); this.add(x - 1, y, c, a * dim * 0.4); this.add(x, y + 1, c, a * dim * 0.4); this.add(x, y - 1, c, a * dim * 0.4); }
    };
    for (const n of sk.nebulae) {
      const z = v3.dot(n.d, f);
      if (z < 0.1) continue;
      const sx = W / 2 + (FOCAL * v3.dot(n.d, r)) / z, sy = H / 2 - (FOCAL * v3.dot(n.d, u)) / z, rad = FOCAL * Math.tan(Math.min(n.ang, 1.2)) / z;
      this.cloud(sx, sy, Math.max(4, rad), n.c, n.a * dim, n.seed);
    }
    for (const b of sk.band) put(b.d, b.c, b.a, false);
    this.figureLines(o, sk, dim, f, r, u, (x, y, c, a) => this.add(x, y, c, a));
    for (const s of sk.stars) {
      put(s.d, s.c, s.a, s.big);
      // (the Milky Way's sky: the brightest by how bright they are, a soft halo growing past magnitude 1.2, Sirius's the
      // biggest of Earth's; a blazing neighbor's capped)
      if (sk.band && s.m < 1.2) {
        const z = s.d[0] * f[0] + s.d[1] * f[1] + s.d[2] * f[2];
        if (z < 0.05) continue;
        const x = Math.floor(W / 2 + (FOCAL * (s.d[0] * r[0] + s.d[1] * r[1] + s.d[2] * r[2])) / z), y = Math.floor(H / 2 - (FOCAL * (s.d[0] * u[0] + s.d[1] * u[1] + s.d[2] * u[2])) / z);
        const k = Math.min(1, (1.2 - s.m) / 3) * dim * s.a;
        for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) this.add(x + dx, y + dy, s.c, 0.22 * k);
        for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) this.add(x + dx, y + dy, s.c, 0.16 * k);
      }
    }
    this.companionLight(o, dim, f, r, u, put, (x, y, c, a) => this.add(x, y, c, a));
  }

  /**
   * The constellations' faint lines, pixel by pixel (plot), and where each's name goes (figureLabels, for the HUD). Shared with the card's sky (render-post.js drawSky, gpu-sky.js).
   */
  figureLines(o, sk, dim, f, r, u, plot) {
    // the constellations, faint lines between their stars (under the stars, behind everything else), and where each's
    // name goes, for the HUD (in the picture's own pixels: the middle of the figure, a little below)
    this.figureLabels = [];
    if (o.figures !== false) {
      const scr = (d) => { const z = d[0] * f[0] + d[1] * f[1] + d[2] * f[2]; return z < 0.08 ? null : [W / 2 + (FOCAL * (d[0] * r[0] + d[1] * r[1] + d[2] * r[2])) / z, H / 2 - (FOCAL * (d[0] * u[0] + d[1] * u[1] + d[2] * u[2])) / z]; };
      for (const fg of sk.figures) {
        const pts = fg.ds.map(scr);
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i];
          if (!a || !b) continue;
          // (from a little off each star, so the stars stand clear of their lines)
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.min(400, Math.ceil(L));
          for (let k = 0; k <= n; k++) { const t2 = k / n; if (t2 * L < 3 * SCALE || (1 - t2) * L < 3 * SCALE) continue; plot(Math.floor(a[0] + (b[0] - a[0]) * t2), Math.floor(a[1] + (b[1] - a[1]) * t2), [120, 150, 200], 0.13 * dim); }
        }
        const seen = pts.filter(Boolean);
        if (seen.length >= 2) {
          const mx = seen.reduce((s2, p) => s2 + p[0], 0) / seen.length, my = Math.max(...seen.map((p) => p[1]));
          if (mx > 0 && mx < W && my > 0 && my < H) this.figureLabels.push({ name: fg.name, x: mx / SCALE, y: (my + 6 * SCALE) / SCALE, a: dim });
        }
      }
    }
  }

  /** The wide companion star: its point (put) and a small cross of light (plot). Shared with the card's sky. */
  companionLight(o, dim, f, r, u, put, plot) {
    const { cam } = o;
    // a wide companion star: hundreds of AU out in the system's plane, the brightest point in the sky, a small cross of light
    const comp = o.scene.sys.star && o.scene.sys.star.companion;
    // (a black hole that has it as its feeding star draws it at the hole instead, by the hole's gas: accretion.js companionView)
    const eaten = comp && o.scene.star && o.scene.star.b && o.scene.star.b.cls === 'BH' && (holeGas(o.scene.star, o.scene) || {}).comp;
    if (comp && !eaten) {
      const P = companionPos(o.scene.sys, o.scene.mt ?? o.t ?? 0).map((v) => v * C_KMS), d = v3.norm(v3.sub(P, cam.p)); // (a real binary's companion on its orbit)
      const c = COMPANION_C[comp.cls] || [255, 220, 190];
      put(d, c, 1, true);
      const z = v3.dot(d, f);
      if (z > 0.05) {
        const x = Math.floor(W / 2 + (FOCAL * v3.dot(d, r)) / z), y = Math.floor(H / 2 - (FOCAL * v3.dot(d, u)) / z);
        for (let k = 2; k <= 3 + SCALE; k++) for (const [dx, dy] of [[k, 0], [-k, 0], [0, k], [0, -k]]) plot(x + dx, y + dy, c, dim * (0.5 - k * 0.1));
      }
    }
  }

  // ───────── the exotic stars: a black hole bending the light round it, a neutron star's jets ─────────
  /**
   * A black hole ahead: where its lens is on the screen (cx, cy; L its scale, reach and shadow in pixels), and how near
   * a thing can be (forward, km: nearZ) and still be bent, being out in the hole's field or beyond it. Null otherwise.
   */
  lensFor(o) {
    const st = o.scene.star;
    if (!st || !st.b || st.b.cls !== 'BH') return null;
    const { cam } = o, d = v3.sub(st.c, cam.p), dist = v3.len(d), z = v3.dot(d, cam.f);
    if (z <= 0) return null;
    // the lens's reach on screen (an Einstein ring, writ large: a few thousand times the horizon, so it reads), and the
    // field round the hole it stands for
    const rs = 2.95 * (st.b.mass || 10), L = Math.max(4, Math.min(H * 0.9, FOCAL * Math.atan((rs * 3000) / dist))), fieldKm = rs * 3000 * 3.2;
    return { cx: W / 2 + (FOCAL * v3.dot(d, cam.r)) / z, cy: H / 2 - (FOCAL * v3.dot(d, cam.u)) / z, L, reach: L * 3.2, shadow: L * 0.42, z, nearZ: Math.max(z * 0.5, z - fieldKm) };
  }
  /** Whether a thing at p (world, km) is bent by the lens: out in the hole's field or beyond it, and not your own craft. */
  lensBends(o, p, m = null) {
    if (!this.lens || !p || (m && (m.id === 'ship' || m.id === 'skiff' || m.id === 'rover'))) return false;
    return v3.dot(v3.sub(p, o.cam.p), o.cam.f) >= this.lens.nearZ;
  }
  /**
   * Where a point on the screen (x, y) is seen through the lens: [[x, y, brightness]], the bright image outside and, past
   * the shadow, a faint one mirrored on the far side (a point mass's two images); as it is, outside the lens's reach.
   */
  lensed(x, y) {
    const Ls = this.lens;
    if (!Ls) return [[x, y, 1]];
    const dx = x - Ls.cx, dy = y - Ls.cy, sd = Math.hypot(dx, dy);
    if (sd > Ls.reach) return [[x, y, 1]];
    const ux = sd > 1e-6 ? dx / sd : 1, uy = sd > 1e-6 ? dy / sd : 0, root = Math.sqrt(sd * sd + 4 * Ls.L * Ls.L), out = [];
    const d1 = (sd + root) / 2, d2 = (sd - root) / 2; // (the inverse of the lens: a pixel at d shows what's at d − L²/d)
    if (d1 > Ls.shadow) out.push([Ls.cx + ux * d1, Ls.cy + uy * d1, 1]);
    if (-d2 > Ls.shadow * 1.05) out.push([Ls.cx + ux * d2, Ls.cy + uy * d2, 0.45]);
    return out;
  }
  /**
   * A black hole drawn on the graphics card (render-post.js, with RENDERER on GPU): true once it's in the raster. Here, never:
   * the processor's blackHole and jets draw it.
   */
  holeOnCard() { return false; }
  /** The Trailglass Beetle made ready ahead of its deploy (beetle-warm.js): nothing to make here (the processor draws the hand-coded one's polygons as they come). */
  warmBeetle() { return true; }
  /** The stations, models and rocks on the graphics card in one pass (render-post.js): false here, and where the card isn't chosen or can't draw them: the caller draws them. */
  sceneOnCard() { return false; }
  propsOnCard() { return false; }
  ringRocksPlan() { return null; }
  ringRocksOnCard() { return false; }
  cityOnCard() { return false; }
  cloudFadeOnCard() {}
  lightsOnCard() { return false; }
  exotic(o) {
    const st = o.scene.star, cls = st && st.b && st.b.cls;
    if (cls !== 'BH' && cls !== 'N') return;
    const { cam } = o, d = v3.sub(st.c, cam.p), z = v3.dot(d, cam.f);
    if (cls === 'BH') {
      const Ls = this.lens;
      if (!Ls) return;
      // (its gas, if it has any: traced through the bent light as the lens is drawn; the menu's painted disk stands in for it where a stage sets one)
      const gas = st.disk ? null : holeGas(st, o.scene);
      const V = gas ? this.gasView(o, gas, st) : null;
      const jets = !!(V && gas.jets), iz = 1 / (Ls.z * 1000), izNear = 1 / (Ls.nearZ * 1000);
      // (on the graphics card, where it's chosen and can run: the whole hole in one pass, the gas traced for every pixel; else here)
      if (!this.holeOnCard(o, Ls, V, jets, iz, izNear)) {
        if (jets) this.jets(o, V, false, iz); // (the jet that points away, before the lens: it is behind the hole)
        this.blackHole(Ls.cx, Ls.cy, Ls.L, o.t, iz, izNear, V);
        if (jets) this.jets(o, V, true, iz); // (and the one that points to us, over it)
      }
      this.starAt = null;
      return;
    }
    // a neutron star: a hard blue-white point, and two jets out along its magnetic axis, sweeping round as it turns
    // (on the graphics card, where it's chosen and can run: the jets and the glow in one pass, render-post.js; else here)
    const N = this.neutronOf(o);
    if (!this.neutronOnCard(o, N)) this.neutronDraw(N);
    if (N.star) this.starAt = { x: N.star.sx, y: N.star.sy, r: 1, c: [190, 215, 255], k: -1, iz: 0 };
  }
  /**
   * A neutron star's picture this frame, the same for the processor's drawing and the card's: the jets' clouds (each a soft disc: its middle, radius, strength and the
   * depth it shows through: [{ px, py, rad, a, iz }], the far end of a jet first), their color, and the star: its glow and the pixel that is a hard white point (null
   * where it is behind you).
   */
  neutronOf(o) {
    const st = o.scene.star, { cam } = o, d = v3.sub(st.c, cam.p), z = v3.dot(d, cam.f);
    const spin = st.axis || [0, 0, 1], tilt = 0.42, w = st.b.spinS ? Math.min(3, TAU / Math.max(0.5, st.b.spinS * 6)) : 0.7;
    const e1 = v3.norm(v3.cross(spin, Math.abs(spin[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), e2 = v3.cross(spin, e1), a = o.t * w;
    const m = v3.norm(v3.add(v3.mul(spin, Math.cos(tilt)), v3.mul(v3.add(v3.mul(e1, Math.cos(a)), v3.mul(e2, Math.sin(a))), Math.sin(tilt))));
    const len = 4e6, half = 0.16, c = [150, 190, 255], N = 46, discs = [];
    for (const sg of [1, -1]) {
      for (let i = N; i >= 1; i--) {
        const k = i / N, P = v3.add(st.c, v3.mul(m, sg * len * k * k)), q = v3.sub(P, cam.p), zq = v3.dot(q, cam.f);
        if (zq <= 1) continue;
        const px = W / 2 + (FOCAL * v3.dot(q, cam.r)) / zq, py = H / 2 - (FOCAL * v3.dot(q, cam.u)) / zq;
        const rad = Math.min(H * 0.6, Math.max(1.2, (FOCAL * len * k * k * half) / zq));
        if (px + rad < 0 || px - rad > W || py + rad < 0 || py - rad > H) continue;
        discs.push({ px, py, rad, a: (0.5 - 0.42 * k) * (1 - Math.max(0, (rad - 60) / 200)), iz: 1 / (zq * 1000) });
      }
    }
    let star = null;
    if (z > 0) { const sx = W / 2 + (FOCAL * v3.dot(d, cam.r)) / z, sy = H / 2 - (FOCAL * v3.dot(d, cam.u)) / z; star = { sx, sy, x: Math.floor(sx), y: Math.floor(sy), rad: 10 * SCALE, c: [200, 220, 255], a: 0.9 }; }
    return { discs, c, star };
  }
  /** A neutron star's jets, glow and hard point on the processor (neutronOf's numbers). */
  neutronDraw(N) {
    for (const d of N.discs) this.cloud(d.px, d.py, d.rad, N.c, d.a, 0, d.iz);
    const s = N.star;
    if (!s) return;
    this.cloud(s.sx, s.sy, s.rad, s.c, s.a);
    if (s.x >= 0 && s.y >= 0 && s.x < W && s.y < H) { const k = s.y * W + s.x; this.R.color[k] = pack([255, 255, 255]); }
  }
  /** A neutron star on the graphics card (render-post.js, with RENDERER on GPU and the one GPU frame): true once it's in the frame. Here, never: neutronDraw draws it. */
  neutronOnCard() { return false; }
  /**
   * A black hole at (cx, cy), its lens reaching L px: the picture round it bent as a point mass bends light (each pixel
   * shows what lies L²/d nearer the middle: inside the ring, the far side mirrored), a black shadow in the middle and a
   * thin ring of light round the shadow's edge. iz: the hole's depth (as the depth buffer keeps it, 1/m); izNear: the
   * nearest depth that's bent (what's out in its field, or beyond it); anything nearer is in front of the lens, left as it is.
   */
  /**
   * The gas's view this frame (accretion.js makeView): the eye's direction from the hole, the picture's right and up
   * made square to it (the rays are taken as parallel: the lens is drawn far larger than the hole is).
   */
  gasView(o, gas, st) {
    const cam = o.cam, c = v3.norm(v3.sub(cam.p, st.c));
    const ex = v3.norm(v3.sub(cam.r, v3.mul(c, v3.dot(cam.r, c)))), ey = v3.cross(c, ex);
    return makeView(gas, c, ex, ey, o.t || 0);
  }
  /**
   * The gas traced into a grid round the hole (accretion.js traceRay), kept between frames and refreshed a few rows at a
   * time so a big disk never costs a whole frame: the grid is the hole's own (a cell every `s` pixels, from the hole's
   * middle, so the hole may move about the picture without it), each frame re-tracing every K-th row (K from the time
   * the rows take against this.gasBudget ms; a new grid, or a new hole's, is traced whole). Cells off the picture
   * are left. Light (r, g, b: 0..inf) and what shows through (0..1) in each. cx, cy: the hole's place; rsPx: its radius.
   *
   * While the view turned, those staggered rows were the trouble: each was traced in the picture's axes of its own frame
   * (accretion.js makeView's ex, ey), and when the view rolled the rows not yet re-traced showed the disk as it was before
   * it turned, bands of old and new smearing across it. Now the grid keeps one orientation, the picture's axes of the frame it
   * was begun in (C.ref: ex, ey, and the eye's direction c): every row is traced in them (makeView again, for those axes),
   * so rows of any age agree, and the picture's turn is only a rotation m of where the cells are read (C.m: the picture's
   * point (right, up) is the grid's m times it; blackHole reads the cells there, bilinear, once, so nothing is resampled again
   * and again and the cells stay sharp). A turn of the camera in place leaves c alone, so this is exact for it (the lens takes
   * rays as parallel); when c itself moves on by C_JUMP (flying round the hole) the gas is seen from another side and the grid
   * is made afresh. this.followTurns = false switches it off: every row in the axes of its own frame, as it was.
   */
  gasGrid(V, cx, cy, rsPx) {
    const rb = reachOf(V) * rsPx, Rq = Math.max(16, Math.ceil(rb / 16) * 16), area = (4 * Rq * Rq) / (V.cp ? CELLS_COMP : 1), g = this.gasScale || 1, s = Math.max(V.P.cell || 1, area <= 32000 * g ? 1 : area <= 128000 * g ? 2 : 3, V.P.cells ? Math.sqrt(area / (V.P.cells * g)) : 1); // (a hole with a companion: its star's reach makes the grid wider, so it is let more cells, as if its area were CELLS_COMP times smaller)
    const hw = Math.ceil(Rq / s), N = 2 * hw + 1, key = `${hw}|${s}|${V.G.activity}|${V.G.style}|${V.G.spin}|${V.G.seed}`, follow = this.followTurns !== false;
    let C = this.gasC;
    const turn = this.gasTurn(V, C && C.key === key ? C.ref : null), fresh = !C || C.key !== key || (follow && turn.jump);
    if (fresh) {
      C = this.gasC = { key, hw, N, s, buf: new Float32Array(N * N * 4), K: 1, perRow: 0, frame: 0, inside: null, ref: null, m: [1, 0, 0, 1] };
      if (s > 1.2) { // (on a coarse grid, which cells lie in the shadow, so the shadow's edge stays round: blackHole keeps the two sides apart)
        const ins = C.inside = new Uint8Array(N * N), lim = rsPx * B_CRIT * 0.995;
        for (let iy = 0; iy < N; iy++) for (let ix = 0; ix < N; ix++) ins[iy * N + ix] = Math.hypot((ix - hw) * s, (hw - iy) * s) < lim ? 1 : 0;
      }
      for (let i = 3; i < C.buf.length; i += 4) C.buf[i] = 1;
    }
    // (the axes the rows are traced in: those the grid was begun in, and the picture's turn from them; the picture's own with no turning)
    if (fresh || !follow) { C.ref = { c: V.c, ex: V.ex, ey: V.ey }; C.m = [1, 0, 0, 1]; C.V = V; }
    else {
      C.m = turn.m;
      if (turn.angle > ROLL_MIN) C.V = makeView(V.G, C.ref.c, C.ref.ex, C.ref.ey, V.t); else C.V = V;
    }
    const Vt = C.V, m = C.m;
    this.stats.gasTurn = +turn.angle.toFixed(5);
    const t0 = performance.now(), buf = C.buf, out = [0, 0, 0, 1], K = fresh ? (V.P.cells ? 3 : 1) : C.K, ph = C.frame++ % K; // (a new grid of a dear style: every third row now, the rows between copied, the rest in the next frames: no one long frame)
    let rows = 0;
    for (let iy = fresh ? 0 : ph; iy < N; iy += K) {
      let any = false;
      for (let ix = 0; ix < N; ix++) {
        const dx = (ix - hw) * s, dy = (hw - iy) * s;
        // (where on the picture this cell is seen: the grid's point (dx, dy) is m's inverse (its transpose) times the picture's)
        const px = cx + m[0] * dx + m[2] * dy, py = cy - (m[1] * dx + m[3] * dy);
        if (px < -s || px > W + s || py < -s || py > H + s) continue;
        any = true;
        const d = Math.hypot(dx, dy), b = d / rsPx, o4 = (iy * N + ix) * 4;
        if (b > rb / rsPx || d < 1e-6) { buf[o4] = buf[o4 + 1] = buf[o4 + 2] = 0; buf[o4 + 3] = 1; continue; }
        traceRay(Vt, b, dx / d, dy / d, out);
        buf[o4] = out[0]; buf[o4 + 1] = out[1]; buf[o4 + 2] = out[2]; buf[o4 + 3] = out[3];
      }
      if (any) rows++;
    }
    if (fresh && K > 1) for (let iy = 0; iy < N; iy++) if (iy % K) buf.copyWithin(iy * N * 4, (iy - (iy % K)) * N * 4, (iy - (iy % K) + 1) * N * 4);
    const ms = performance.now() - t0;
    if (rows) { const pr = ms / rows; C.perRow = C.perRow ? C.perRow * 0.7 + pr * 0.3 : pr; }
    // (how many frames a whole pass may take: the rows' cost, each frame's share of the budget)
    C.K = Math.max(1, Math.min(8, Math.ceil((C.perRow * N) / (this.gasBudget || 5))));
    this.stats.gas = +ms.toFixed(1); this.stats.gasK = C.K; this.stats.gasCells = N * N; this.stats.gasMode = fresh ? 'new' : follow && turn.angle > ROLL_MIN ? 'turned' : 'rows';
    return C;
  }
  /**
   * How the picture's axes now stand to the grid's reference (ref: { c, ex, ey }, or none): the matrix m (the grid's point =
   * m times the picture's, both (right, up) from the hole's middle) = [ex_ref · ex, ex_ref · ey, ey_ref · ex, ey_ref · ey]
   * (a rotation when c is the same), its angle, and whether c itself has moved on past C_JUMP rad (another view of the hole).
   */
  gasTurn(V, ref) {
    const d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    if (!ref) return { angle: 0, jump: false, m: [1, 0, 0, 1] };
    const m = [d(ref.ex, V.ex), d(ref.ex, V.ey), d(ref.ey, V.ex), d(ref.ey, V.ey)];
    return { angle: Math.abs(Math.atan2(m[2] - m[1], m[0] + m[3])), jump: Math.acos(Math.max(-1, Math.min(1, d(ref.c, V.c)))) > C_JUMP, m };
  }
  /**
   * A feeding hole's two jets (accretion.js jetAt, jetImages): narrow beams along the spin axis, blue-white at the base and
   * fading out, knots running outward. Each is a curve on the picture: a point s rs out along it is seen where the photon
   * paths put it (the direct image, and the faint one that went round the other side of the shadow), so near the hole the
   * far jet is bent over the shadow's rim as the gas is, and far from it the curve is straight. near: the jet that points
   * toward us (drawn after the lens, over the shadow), else the one that points away (before it, so the lens bends it too).
   */
  jets(o, V, near, iz) {
    const Ls = this.lens, rsPx = (Ls.L * 0.42) / B_CRIT, col = this.R.color, dep = this.R.depth, t = o.t || 0;
    const acc = this.jetAcc && this.jetAcc.length === W * H * 3 ? this.jetAcc : (this.jetAcc = new Float32Array(W * H * 3));
    let ax0 = W, ax1 = -1, ay0 = H, ay1 = -1; // (the box the splats reached)
    for (const sg of [1, -1]) {
      if ((sg * V.cn > 0) !== near) continue;
      // the curve on a coarse grid of s (fine where the paths bend, longer out), each point's two images
      const { psi, sinp, S, X, Y, X2, Y2, B1 } = jetCurve(V, Ls.cx, Ls.cy, rsPx, sg);
      const dark = this.R.depth;
      for (let w = 0; w < 2; w++) {
        const XX = w ? X2 : X, YY = w ? Y2 : Y;
        for (let i = 0; i + 1 < S.length; i++) {
          const x0 = XX[i], y0 = YY[i], x1 = XX[i + 1], y1 = YY[i + 1];
          if (!(x0 === x0 && y0 === y0 && x1 === x1 && y1 === y1)) continue;
          const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(len / 0.5)), dS = S[i + 1] - S[i];
          for (let k = 0; k < n; k++) {
            const f = (k + 0.5) / n, s = S[i] + dS * f, cx = x0 + (x1 - x0) * f, cy = y0 + (y1 - y0) * f;
            const J = jetAt(s, t, near), b = B1[i] + (B1[i + 1] - B1[i]) * f, mt = Math.max(0.8, Math.min(2.6, b / Math.max(0.3, s * Math.sin(psi)))) ;
            const wpx = Math.max(0.8, J.width * rsPx * (w ? 1 : mt)), I = J.fade * J.knot * (w ? 0.3 : 1) * Math.min(2.2, 1 / sinp) * (0.2 / wpx) * 2.0 * Math.min(1, len / n / 0.5);
            if (I < 0.004) continue;
            const r = Math.ceil(wpx * 2.6), xa = Math.floor(cx - r), xb = Math.ceil(cx + r), ya = Math.floor(cy - r), yb = Math.ceil(cy + r);
            for (let y = Math.max(0, ya); y <= Math.min(H - 1, yb); y++) {
              for (let x = Math.max(0, xa); x <= Math.min(W - 1, xb); x++) {
                const kk = y * W + x, d2 = ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) / (wpx * wpx);
                if (d2 > 6.8) continue;
                if (near ? dark[kk] > iz * 1.05 : dark[kk] > 0) continue;
                const g = Math.exp(-0.5 * d2), v = I * g, core = g * g, a3 = kk * 3;
                acc[a3] += (95 + 150 * core) * v; acc[a3 + 1] += (140 + 105 * core) * v; acc[a3 + 2] += 255 * v;
                if (y < ay0) ay0 = y; if (y > ay1) ay1 = y; if (x < ax0) ax0 = x; if (x > ax1) ax1 = x;
              }
            }
          }
        }
      }
    }
    // (laid on the picture once, the sum of every splat: each one added to the 8-bit pixel as it came would lose all it gives under a level, and the wide faint glow of a jet with it)
    for (let y = ay0; y <= ay1; y++) for (let x = ax0; x <= ax1; x++) {
      const kk = y * W + x, a3 = kk * 3;
      if (acc[a3] === 0 && acc[a3 + 1] === 0 && acc[a3 + 2] === 0) continue;
      const p = col[kk];
      col[kk] = pack([(p & 255) + acc[a3], ((p >>> 8) & 255) + acc[a3 + 1], ((p >>> 16) & 255) + acc[a3 + 2]]);
      acc[a3] = acc[a3 + 1] = acc[a3 + 2] = 0;
    }
  }
  blackHole(cx, cy, L, t, iz = 0, izNear = iz * 1.25, V = null) {
    // (the lens reaches L * 3.2; a hole's gas reaches farther where it has a companion star out at the edge of it: there, past the lens, the picture is as it was, with the gas over it)
    const col = this.R.color, dep = this.R.depth, lensReach = L * 3.2, reach = V && V.cp ? Math.max(lensReach, reachOf(V) * ((L * 0.42) / B_CRIT)) : lensReach;
    const x0 = Math.max(0, Math.floor(cx - reach)), x1 = Math.min(W - 1, Math.ceil(cx + reach)), y0 = Math.max(0, Math.floor(cy - reach)), y1 = Math.min(H - 1, Math.ceil(cy + reach));
    if (x0 > x1 || y0 > y1) return;
    const bw = x1 - x0 + 1, src = new Uint32Array(bw * (y1 - y0 + 1));
    for (let y = y0; y <= y1; y++) src.set(col.subarray(y * W + x0, y * W + x1 + 1), (y - y0) * bw);
    const front = (k) => iz > 0 && dep[k] > izNear;
    const shadow = L * 0.42, ringW = Math.max(1, L * 0.05);
    const G = V ? this.gasGrid(V, cx, cy, shadow / B_CRIT) : null, xp = V ? V.P.expo : 2.2;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy, dd = Math.hypot(dx, dy), k = y * W + x;
        if (dd > reach || front(k)) continue;
        let p = 0;
        if (dd < shadow) { p = pack([0, 0, 0]); dep[k] = Math.max(dep[k], iz || 1e-9); }
        else if (dd > lensReach) p = src[(y - y0) * bw + (x - x0)];
        else {
          // where the light came from: L²/d nearer the middle (past it, inside the ring: the other side)
          const sd = dd - (L * L) / dd, sxp = Math.round(cx + (dx / dd) * sd), syp = Math.round(cy + (dy / dd) * sd);
          const xi = Math.max(x0, Math.min(x1, sxp)), yi = Math.max(y0, Math.min(y1, syp));
          if (front(yi * W + xi)) continue; // (the light it would show is hidden behind something in front: left as it is)
          p = src[(yi - y0) * bw + (xi - x0)];
          // the photon ring, a hair outside the shadow, flickering a little (the gas's own ring stands in for it)
          const rr = Math.abs(dd - shadow * 1.08);
          if (!G && rr < ringW) { const g = (1 - rr / ringW) * (0.75 + 0.25 * Math.sin(t * 2 + Math.atan2(dy, dx) * 3)); p = pack([(p & 255) + 255 * g * 0.9, ((p >>> 8) & 255) + 200 * g * 0.9, ((p >>> 16) & 255) + 150 * g * 0.9]); }
        }
        if (G && dd > shadow * 0.9 && dd < shadow * 1.4) {
          // the thin photon ring hugging the shadow, too thin for the traced rays to show: laid pixel by pixel (never thinner than a pixel), the side coming toward us stronger
          const rsPx = shadow / B_CRIT, bb = dd / rsPx, side = Math.max(-1, Math.min(1, ((dx * V.sx - dy * V.sy) / dd) * V.sk * V.sw)), rg = photonRing(V.P, bb, side, 1 / rsPx);
          if (rg > 0.004) p = pack([(p & 255) + 255 * Math.min(1, rg), ((p >>> 8) & 255) + 215 * Math.min(1, rg), ((p >>> 16) & 255) + 150 * Math.min(1, rg)]);
        }
        if (G) {
          // the traced gas here (bilinear between the grid's cells), over what's behind it
          const gm = G.m, gx = gm[0] * dx - gm[1] * dy, gy = gm[2] * dx - gm[3] * dy, fx = gx / G.s + G.hw, fy = G.hw - gy / G.s; // (the grid's own axes: the picture's point (right dx, up -dy) turned by m)
          if (fx >= 0 && fy >= 0 && fx < G.N - 1 && fy < G.N - 1) {
            const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
            const B = G.buf, a = (iy * G.N + ix) * 4, b = a + 4, c = a + G.N * 4, d = c + 4;
            let w0 = (1 - tx) * (1 - ty), w1 = tx * (1 - ty), w2 = (1 - tx) * ty, w3 = tx * ty;
            if (G.inside && dd < shadow * 1.3 && dd > shadow * 0.7) {
              // (a coarse grid: only the cells on this pixel's side of the shadow's edge count, so the edge isn't smeared into blocks)
              const I = G.inside, me = dd < shadow ? 1 : 0, ia = iy * G.N + ix, m0 = I[ia] === me, m1 = I[ia + 1] === me, m2 = I[ia + G.N] === me, m3 = I[ia + G.N + 1] === me;
              const tw = (m0 ? w0 : 0) + (m1 ? w1 : 0) + (m2 ? w2 : 0) + (m3 ? w3 : 0);
              if (tw > 1e-6) { w0 = m0 ? w0 / tw : 0; w1 = m1 ? w1 / tw : 0; w2 = m2 ? w2 / tw : 0; w3 = m3 ? w3 / tw : 0; }
            }
            const tr = B[a + 3] * w0 + B[b + 3] * w1 + B[c + 3] * w2 + B[d + 3] * w3;
            const e0 = B[a] * w0 + B[b] * w1 + B[c] * w2 + B[d] * w3, e1 = B[a + 1] * w0 + B[b + 1] * w1 + B[c + 1] * w2 + B[d + 1] * w3, e2 = B[a + 2] * w0 + B[b + 2] * w1 + B[c + 2] * w2 + B[d + 2] * w3;
            // (the light tone-mapped: bright gas goes white)
            if (tr < 0.999 || e0 + e1 + e2 > 0.002) p = pack([(p & 255) * tr + 255 * (1 - Math.exp(-e0 * xp)), ((p >>> 8) & 255) * tr + 255 * (1 - Math.exp(-e1 * xp)), ((p >>> 16) & 255) * tr + 255 * (1 - Math.exp(-e2 * xp))]);
          }
        }
        col[k] = p;
      }
    }
  }

  /** Blend a color into a pixel, additively, only where nothing solid has been drawn. */
  add(x, y, c, a) {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const k = y * W + x;
    if (this.R.depth[k] > 0) return;
    const p = this.R.color[k];
    this.R.color[k] = pack([(p & 255) + c[0] * a, ((p >>> 8) & 255) + c[1] * a, ((p >>> 16) & 255) + c[2] * a]);
  }
  /** A soft glow on the sky (a nebula, a corona), behind anything solid. */
  cloud(cx, cy, rad, c, a, seed = 0, solidK = 0) {
    const x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(W - 1, Math.ceil(cx + rad)), y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(H - 1, Math.ceil(cy + rad));
    const col = this.R.color, dep = this.R.depth;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rad, dy = (y - cy) / rad, q = dx * dx + dy * dy;
      if (q >= 1) continue;
      const k = y * W + x;
      if (dep[k] > solidK) continue;
      let w = (1 - q) * (1 - q) * a;
      if (seed) w *= 0.4 + 0.9 * noise3(dx * 3 + seed, dy * 3, seed * 0.1, 7);
      const p = col[k];
      col[k] = pack([(p & 255) + c[0] * w, ((p >>> 8) & 255) + c[1] * w, ((p >>> 16) & 255) + c[2] * w]);
    }
  }

  // ───────── the worlds ─────────
  /** The world whose ground is near enough to draw as a mesh. */
  groundBody(o) {
    const { scene, cam } = o;
    let best = null;
    for (const b of scene.bodies) {
      if (!solid(b) || !b.relief) continue;
      const alt = v3.len(v3.sub(cam.p, b.c)) - b.R;
      if (alt < Math.min(300, b.R * 0.08) && (!best || alt < best.alt)) best = { body: b, alt };
    }
    return best;
  }

  /**
   * A giant's air near it, to fly in (haze.js): its layers a medium, marched a ray to a block of pixels, then laid over
   * the frame. As one pass, for a frame with nothing else in the air (the tests'); render() marches it here and lays it
   * over once the ships and the rest are drawn, so they're fogged by it.
   */
  giantClouds(b, o) {
    this.giantAir(b, o);
    this.airOver(o);
  }
  /**
   * March a giant's air for this frame (haze.js GiantAir): the high haze, the main deck in the painting's colors, the
   * trough's haze, the lower deck and the murk under them, each thick at its middle and thinning above and below,
   * drifting on the winds and churning where they shear; lit by the star, dimmer and redder the deeper. A storm's
   * lightning now and then, lighting the cloud round you from inside. Nothing's drawn yet: airOver lays it on.
   */
  giantAir(b, o) {
    const { cam, scene } = o, t = o.t || 0, mt = scene.mt ?? t;
    const O = v3.sub(cam.p, b.c), dist = v3.len(O), alt = dist - b.R;
    const Wx = weatherOf(b), Ld = v3.norm(v3.mul(b.c, -1));
    const [e1, e2, ax] = b.basis, T0 = rotate(e1, ax, b.spin), T1 = rotate(e2, ax, b.spin), T2 = ax;
    const tex = bodyTexture(b.b, scene.texSeed), q4 = [0, 0, 0, 0], { GF, FR } = this.flowFor(b, o, alt);
    // the face's own clouds where the air meets its deck (giantflow.js), before they're lit: the same field the face
    // is drawn from, its streaks and billows no finer than the air's settings are taken (every 16 pixels) can hold
    const sk = 16 * SCALE, bk = 2 * SCALE;
    const paint = (nx, ny, nz, foot) => {
      const lat = Math.asin(Math.max(-1, Math.min(1, nz))), cr = GF.cr[Math.round((lat / Math.PI + 0.5) * (GF.cr.length - 1))];
      return unlitAt(GF, FR, nx, ny, nz, foot * bk, foot * sk * cr, q4);
    };
    // a storm's lightning near you: a flash now and then (more often deeper in the storm), lighting the cloud round you,
    // and the bolt itself where it struck
    const ub = [v3.dot(O, T0) / dist, v3.dot(O, T1) / dist, v3.dot(O, T2) / dist];
    const here = sampleAir(Wx, b.g || 24, Math.asin(Math.max(-1, Math.min(1, ub[2]))), Math.atan2(ub[1], ub[0]), alt, mt);
    const flashI = this.storm(b, o, here, alt); // (the bolts growing, striking and flickering: how much they light the cloud)
    const A = this.medium || (this.medium = new GiantAir());
    // (and how its painted sphere is edged, for the air seen from over it: its limb's own color, its air's at the rim)
    const atmo = atmoOf(b), limb = typePalette(b.b).limb || null;
    // (fade: how much of the painted sphere is left, high up: all of it at CLOUD_KM, none 180 km lower)
    const fx = clamp01((alt - (CLOUD_KM - 180)) / 180), fade = fx * fx * (3 - 2 * fx);
    this.airMarch(A, { w: W, h: H, focal: FOCAL, step: Math.max(2, Math.round(AIR_BLOCK * SCALE)), f: cam.f, r: cam.r, u: cam.u, O, T0, T1, T2, R: b.R, W: Wx, g: b.g || 24, mt, t, Ld, paint, flash: flashI, glowC: tex.glowC, limb, rim: atmo ? rimColor(b) : null, atmo, face: GF.look, fade, storms: () => stormFlashes(b, mt, t), stormsAt: (w) => stormFlashes(b, mt, w / 8), bolts: () => this.bolts, flow: { GF, FR, tex }, aurora: auroraOf(b), key: `${b.id}:${b.seed}` }, b);
    this.airFrame = { b, A, O, T0, T1, T2, alt, fade, cam };
    if (this.airDots) this.airDots.length = 0; else this.airDots = []; // (the specks drawn in it this frame: model, then airOver)
    if (this.airGlows) this.airGlows.length = 0; // (and the glows shed round the creatures with lights of their own)
  }
  /** The air's rays marched (haze.js GiantAir.march); a renderer that marches it elsewhere (the graphics card: render-post.js) overrides this. F: the frame's settings, b: the giant. */
  airMarch(A, F, b) { delete A.through; delete A.fog; delete A.hides; A.march(F); }
  /**
   * Lay the giant's air marched this frame over what's drawn (haze.js GiantAir.over): each pixel fogged by the air
   * between it and the eye, by its own depth; the sky and the worlds beyond through all of it. Then the lightning,
   * seen through the cloud it's in.
   */
  airOver(o) {
    const F = this.airFrame;
    if (!F) return;
    this.airLay(o, F);
    this.airOverlays(o, F);
  }
  /** The air laid over what's drawn (and, high up, crossfaded with the painted sphere): airOver's first half. */
  airLay(o, F) {
    const R = this.R;
    if (!this.airMask || this.airMask.length !== R.depth.length) this.airMask = new Uint8Array(R.depth.length); else this.airMask.fill(0);
    const fade = F.fade, keep = fade > 0 ? (this.airKeep && this.airKeep.length === R.color.length ? this.airKeep : (this.airKeep = new Uint32Array(R.color.length))) : null;
    if (keep) {
      keep.set(R.color);
      // (the painted sphere is the decks seen from afar, not something in front of them or behind: where it's drawn the
      // air's laid on as where nothing is, the whole of it, and the two crossfaded below; so the frame goes over to the
      // air alone with nothing changing but how much of each)
      const D = R.depth, { cam } = o, ox = cam.p[0] - F.b.c[0], oy = cam.p[1] - F.b.c[1], oz = cam.p[2] - F.b.c[2];
      const ocf = ox * cam.f[0] + oy * cam.f[1] + oz * cam.f[2], ocr = ox * cam.r[0] + oy * cam.r[1] + oz * cam.r[2], ocu = ox * cam.u[0] + oy * cam.u[1] + oz * cam.u[2];
      const c2 = ox * ox + oy * oy + oz * oz - F.b.R * F.b.R;
      for (let y = 0, k = 0; y < H; y++) {
        const dy = -(y + 0.5 - H / 2) / FOCAL;
        for (let x = 0; x < W; x++, k++) {
          if (!(D[k] > 0)) continue;
          const dx = (x + 0.5 - W / 2) / FOCAL, a = 1 + dx * dx + dy * dy, bq = ocf + ocr * dx + ocu * dy, disc = bq * bq - a * c2;
          if (disc < 0) continue;
          const t = (-bq - Math.sqrt(disc)) / a;
          if (t > 0 && D[k] * t * 1000 < 1 + 1e-4) D[k] = 0; // (the sphere's own: nothing nearer than it drawn there)
        }
      }
    }
    F.A.over(R.color, R.depth, this.airMask);
    if (keep) {
      // high up, the air laid over the painted sphere only in part: the sphere as from orbit, the air coming in under it
      const C = R.color, a = fade, b0 = 1 - fade;
      for (let k = 0; k < C.length; k++) {
        const p = C[k], q = keep[k];
        if (p === q) continue;
        C[k] = 0xff000000 | ((((p >>> 16) & 255) * b0 + ((q >>> 16) & 255) * a) << 16) | ((((p >>> 8) & 255) * b0 + ((q >>> 8) & 255) * a) << 8) | (((p & 255) * b0 + (q & 255) * a) | 0);
      }
    }
  }
  /** What's laid on once the air is: the specks in it, the glows round creatures, the lightning (airOver's second half). */
  airOverlays(o, F) {
    const R = this.R;
    // the specks in the air (model: the Aero-glints), each over what's seen past it by its own share, fogged by the air
    // before it as anything drawn there would be; not where something nearer was drawn over it after
    const dots = this.airDots;
    if (dots && dots.length) {
      const C = R.color, D = R.depth, mask = this.airMask, f4 = this.fog4 || (this.fog4 = [0, 0, 0, 0]);
      for (const d of dots) {
        const iz = 1 / d.z;
        if (D[d.k] > iz && !mask[d.k]) continue;
        const dx = (d.x + 0.5 - W / 2) / FOCAL, dy = -(d.y + 0.5 - H / 2) / FOCAL;
        F.A.fog(d.x, d.y, (d.z / 1000) * Math.sqrt(1 + dx * dx + dy * dy), f4);
        const p = C[d.k], was = [p & 255, (p >>> 8) & 255, (p >>> 16) & 255];
        C[d.k] = pack(mix(was, [f4[0] + f4[3] * d.c[0], f4[1] + f4[3] * d.c[1], f4[2] + f4[3] * d.c[2]], d.a));
        if (iz > D[d.k]) D[d.k] = iz;
      }
      dots.length = 0;
    }
    // the glows shed round creatures with lights of their own, through the air before them
    const glows = this.airGlows;
    if (glows && glows.length) {
      const f4 = this.fog4 || (this.fog4 = [0, 0, 0, 0]);
      for (const g of glows) {
        const x = Math.max(0, Math.min(W - 1, Math.floor(g.x))), y = Math.max(0, Math.min(H - 1, Math.floor(g.y))), dx = (x + 0.5 - W / 2) / FOCAL, dy = -(y + 0.5 - H / 2) / FOCAL;
        F.A.fog(x, y, (g.z / 1000) * Math.sqrt(1 + dx * dx + dy * dy), f4);
        this.glowSmudge(g, f4[3]);
      }
      glows.length = 0;
    }
    this.drawBolts(o.t || 0, F.A);
  }

  /**
   * A new bolt in the storm round you (seeded by its moment), grown by the dielectric breakdown model (lightning.js): a
   * bolt reaching down through the cloud, or a crawler webbing out across it, each its own shape (its η); or now and
   * then only a flash, the channel hidden in the cloud. It's placed on the view, a stretch of it its own.
   */
  spawnBolt(tick, seed, t) {
    this.bolts = (this.bolts || []).filter((q) => !q.over);
    if (this.bolts.length >= (this.boltEye ? 3 : 2)) return; // (three at once in a giant's storm: its flashes last a second, crawlers more)
    const h = (k) => hash(tick, 300 + k, seed % 977), kind = h(0);
    // (where it is in the air round you, for its thunder: how far, how long, how turned)
    const snd = { distKm: 1.5 + 11 * h(6) ** 1.5, turn: (h(7) - 0.5) * 2.6, seed: tick * 7 + (seed % 977) };
    this.thunder = this.thunder || [];
    if (this.thunder.length > 8) this.thunder.splice(0, this.thunder.length - 8); // (nobody listening: not kept)
    // (in a giant's air, where the eye's place is known (storm: this.boltEye), a flash placed in the storm itself: lightning3d.js, docs/lightning/)
    const E = this.boltEye;
    if (E) { this.bolts.push({ ...newFlash({ seed: (tick * 131 + seed) >>> 0, kind: flashKind(h(9), true), OB: E.OB, R: E.R, B: E.B, Ld: E.Ld }), doneAt: null }); return; }
    if (kind < 0.15) { this.bolts.push({ sheet: true, doneAt: t }); this.thunder.push(hiddenThunder(snd.seed, snd.distKm + 4)); return; }
    const crawl = kind < 0.45;
    const st = boltStart(crawl ? { w: 56, h: 24, eta: 1.0 + 0.8 * h(1), mode: 'crawl', seed: tick * 131 + seed, maxSteps: 260 } : { w: 32, h: 48, eta: 1.0 + 1.5 * h(1), mode: 'down', seed: tick * 131 + seed, maxSteps: 420 });
    const rw = crawl ? W * (0.6 + 0.3 * h(2)) : W * (0.2 + 0.22 * h(2)), rh = crawl ? H * (0.3 + 0.2 * h(3)) : H * (0.75 + 0.3 * h(3));
    const rx = (W - rw) * h(4), ry = crawl ? H * (0.05 + 0.4 * h(5)) : -H * 0.05;
    this.bolts.push({ st, rx, ry, cw: rw / st.w, ch: rh / st.h, doneAt: null, snd: { ...snd, spanKm: crawl ? 6 + 9 * h(8) : 3 + 5 * h(8) } });
  }
  /**
   * A storm's lightning round you, rolled each eighth of a second: a strike now and then, more often the deeper in the
   * storm (here: the air sampled where you are, alt: km over the cloud tops), and the bolts grown. How much they light
   * the cloud now. giantAir runs it as it marches the air; stormTick when nothing's drawn.
   */
  storm(b, o, here, alt) {
    const t = o.t || 0, tick = Math.floor(t * 8), stormy = Math.max(here.storm, here.clouds * 0.35);
    const strike = stormy > 0.15 && alt < 80 && hash(tick, 17, b.seed % 1000) < 0.05 * stormy;
    this.boltEye = this.eyeInGiant(b, o.cam);
    warmGrowWorker(); // (the flashes' growth worker started before the first flash: lightning3d.js)
    if (strike && this.boltTick !== tick) { this.boltTick = tick; this.spawnBolt(tick, b.seed, t); }
    // (and on a roll of its own, a tenth as often, a deep flash in the water deck: a big glow far under you, too far to hear: the storm's background, not a bolt near you;
    // seen from high over the decks too, as Galileo saw them, out toward the horizon: lightning3d.js deepDist)
    const deep = hash(tick, 23, b.seed % 1000) < deepChance(stormy);
    if (deep && this.boltEye && this.deepTick !== tick) { this.deepTick = tick; this.spawnDeep(tick, b.seed, alt); }
    // (far rarer, on a roll of its own: a superbolt in the water deck under a strong storm, more toward the poles; it and the strongest deep flashes set off sprites and
    // elves high over the tops: lightning3d.js superChance, tle3d.js, docs/lightning/RESEARCH.md sections 5-6)
    const E = this.boltEye, lat = E ? Math.asin(Math.max(-1, Math.min(1, E.OB[2] / (Math.hypot(E.OB[0], E.OB[1], E.OB[2]) || 1)))) : 0;
    if (E && this.superTick !== tick && hash(tick, 31, b.seed % 1000) < superChance(here.storm, lat)) { this.superTick = tick; this.spawnDeep(tick, b.seed, alt, 'super'); }
    // (each giant's own, lightning3d.js GIANT_LIGHTNING: the ice giants' deep flashes far below under any sky, now and then near enough to show a channel crossing the gap
    // between the lower decks, rarely a superbolt; and walking flashes (spider lightning, rarely a megaflash) along the decks, in a storm and in the giant's background)
    const LG = E ? lightningOf(weatherOf(b)) : null;
    if (LG && this.bgTick !== tick && hash(tick, 41, b.seed % 1000) < bgChance(LG, lat, here.storm)) {
      this.bgTick = tick;
      const u = hash(tick, 43, b.seed % 977), d = bgDist(u), r = hash(tick, 47, b.seed % 977);
      this.spawnDeep(tick, b.seed, alt, r < LG.superK ? 'super' : d < GAP_KM && r < LG.superK + LG.gapK ? 'gap' : 'deep', d);
    }
    if (LG && this.spiderTick !== tick && hash(tick, 53, b.seed % 1000) < spiderChance(LG, stormy, lat)) {
      this.spiderTick = tick;
      const kind = hash(tick, 59, b.seed % 977) < LG.megaK ? 'mega' : 'spider';
      this.spawnDeep(tick, b.seed, alt, kind, spiderDist(kind, hash(tick, 61, b.seed % 977)));
    }
    // (the deck's hidden flashes near enough to hear: their thunder as each strikes, lightning3d.js cloudGlows; their light is the card's, gpu-air.js flashSources)
    if (E) {
      this.thunder = this.thunder || [];
      if (this.thunder.length > 8) this.thunder.splice(0, this.thunder.length - 8); // (nobody listening: not kept)
      const Wx = weatherOf(b), mt = o.scene ? o.scene.mt ?? t : t;
      const gl = cloudGlows({ OB: E.OB, R: E.R, B: E.B, t, storm: here.storm, stormAt: (a, lo) => windShear(Wx, a, lo, mt).storm, within: HEAR_KM }, this.glowNear || (this.glowNear = []));
      const t0 = this.glowT ?? t;
      for (const G of gl) if (G.strikeAt > t0 && G.strikeAt <= t) { const th = glowThunder(G, E.OB); if (th) this.thunder.push(th); }
      this.glowT = t;
    }
    const fl = this.stepBolts(t);
    this.placeFlashes();
    return fl;
  }
  /**
   * A deep flash in the water deck under you (lightning3d.js 'deep'), or a superbolt (kind 'super'): drawn and lit as the others, a deep flash's thunder lost on the way up (a
   * superbolt's heard if you're down near it). alt: km over the 1 bar level (high up, it's put out toward the horizon). A superbolt may make a fourth.
   */
  spawnDeep(tick, seed, alt = 0, kind = 'deep', dist = null) {
    const E = this.boltEye;
    this.bolts = (this.bolts || []).filter((q) => !q.over);
    if (!E || this.bolts.length >= (kind === 'super' || kind === 'mega' ? 4 : 3)) return;
    const sk = { super: 1201, gap: 1301, spider: 1409, mega: 1511 }[kind] || 977, u = kind === 'super' ? hash(tick, 37, seed % 977) : hash(tick, 29, seed % 977);
    // (dist: km, level, as the roll put it (a background flash, a walking one); else a deep flash's or a superbolt's own placing)
    this.bolts.push({ ...newFlash({ seed: (tick * sk + seed) >>> 0, kind, OB: E.OB, R: E.R, B: E.B, dist: dist ?? deepDist(alt, u), Ld: E.Ld }), doneAt: null, deep: kind !== 'spider' && kind !== 'mega' });
  }
  /** The eye's place in a giant's air for its flashes (lightning3d.js): { OB (body-fixed km), R, B (its decks), f, r, u (the camera's axes, body-fixed), Ld (the way to the star) }. */
  eyeInGiant(b, cam) {
    const [e1, e2, ax] = b.basis, T0 = rotate(e1, ax, b.spin), T1 = rotate(e2, ax, b.spin), T2 = ax, O = v3.sub(cam.p, b.c);
    const body = (v) => [v3.dot(v, T0), v3.dot(v, T1), v3.dot(v, T2)];
    return { OB: body(O), R: b.R, B: cloudBands(weatherOf(b), b.g || 24), f: body(cam.f), r: body(cam.r), u: body(cam.u), Ld: body(v3.norm(v3.mul(b.c, -1))) };
  }
  /** Each 3D flash's lights this frame: q.lightsB (body-fixed, for the march) and q.line (its struck path's ends in the camera's axes, km: the models' light). */
  placeFlashes() {
    const E = this.boltEye;
    if (!E) return;
    const cam = (p) => { const d = [p[0] - E.OB[0], p[1] - E.OB[1], p[2] - E.OB[2]]; return [v3.dot(d, E.r), v3.dot(d, E.u), v3.dot(d, E.f)]; };
    for (const q of this.bolts || []) {
      if (!q.b3) continue;
      if (!q.ph) { q.lightsB = null; q.line = null; continue; }
      q.lightsB = lightsOf(q);
      const [a, c] = lineOf(q);
      q.line = [cam(a), cam(c)];
    }
  }
  /**
   * The storm going on with nothing drawn (walking where no window shows, a kept picture behind the galaxy map): its
   * strikes rolled and its bolts grown as render would, so the thunder still comes through the hull. o: { scene, cam, t }.
   */
  stormTick(o) {
    const { cam, scene } = o;
    for (const b of scene.bodies) {
      if (!inClouds(b, cam)) continue;
      const O = v3.sub(cam.p, b.c), dist = v3.len(O), alt = dist - b.R, up = v3.mul(O, 1 / dist);
      const [e1, e2, ax] = b.basis, T0 = rotate(e1, ax, b.spin), T1 = rotate(e2, ax, b.spin), T2 = ax;
      const ub = [v3.dot(up, T0), v3.dot(up, T1), v3.dot(up, T2)];
      const here = sampleAir(weatherOf(b), b.g || 24, Math.asin(Math.max(-1, Math.min(1, ub[2]))), Math.atan2(ub[1], ub[0]), alt, scene.mt ?? o.t ?? 0); // (as giantAir samples it)
      this.storm(b, o, here, alt);
    }
  }
  /** Grow the bolts a little, each frame (their leaders stepping out), and how much they light the cloud now. */
  stepBolts(t) {
    let flash = 0;
    for (const q of this.bolts || []) {
      if (q.b3) {
        // (a 3D flash: its leader and strokes by the clock; its thunder sent as its first stroke lands, from its channel's true distances)
        const ph = flashStep(q, t);
        if (!ph) continue;
        if (ph.struck) {
          q.doneAt = t;
          const E = this.boltEye;
          if (E) { q.near = nearestKm(q, E.OB); const th = thunderOf3d(q, E.OB); if (th) this.thunder.push(th); }
        }
        // (how much it lights the air round you: by how near its channel is)
        const near = q.near ?? (this.boltEye ? nearestKm(q, this.boltEye.OB) : 10);
        flash = Math.max(flash, ph.flash * FLASH_KINDS[q.kind].bright * Math.max(near > 60 ? 0 : 0.06, Math.min(1, 5 / (near + 1)))); // (one far out toward the horizon, seen from high up, lights nothing round you)
        continue;
      }
      if (q.st && !q.st.done) { boltGrow(q.st, 10); if (q.st.done) { q.doneAt = t; this.thunder.push(thunderOf(q.st, q.snd)); } q.ph = { leader: 0.32, stroke: 0, flash: 0.05 }; }
      else { q.ph = boltPhase(t - q.doneAt, { leader: 0, stroke: q.sheet ? 0.1 : 0.08, after: q.sheet ? 0.35 : 0.5 }); if (!q.ph) q.over = true; }
      if (q.ph) flash = Math.max(flash, q.ph.flash);
    }
    return flash;
  }
  /**
   * The bolts on the view: the leader's channels faint as they grow, the struck path blinding in the return stroke;
   * with the air (A: haze.js GiantAir), each dimmed by the cloud between you and it, a bolt deep in the deck a glow.
   */
  drawBolts(t, A = null) {
    const col = this.R.color, dep = this.R.depth, mask = A ? this.airMask : null;
    let far = 0;
    const plot = (x, y, a) => {
      x = Math.round(x); y = Math.round(y);
      if (a <= 0.01 || x < 0 || y < 0 || x >= W || y >= H) return;
      const k = y * W + x;
      if (dep[k] > 5e-4 && !(mask && mask[k])) return; // (behind anything within 2 km: a ship, the station; not the cloud it lights)
      if (A) a *= 0.25 + 0.75 * A.through(x, y, far);
      const p = col[k];
      col[k] = pack([(p & 255) + (238 - (p & 255)) * a, ((p >>> 8) & 255) + (230 - ((p >>> 8) & 255)) * a, ((p >>> 16) & 255) + (255 - ((p >>> 16) & 255)) * a]);
    };
    const AF = this.airFrame, E = this.boltEye;
    for (const q of this.bolts || []) {
      if (q.b3) { if (q.ph && AF && E) this.drawFlash3d(q, E, A, mask); continue; }
      if (!q.st || !q.ph) continue;
      far = q.snd ? q.snd.distKm : 5;
      const { cells, main } = q.st, ph = q.ph;
      for (let i = 1; i < cells.length; i++) {
        const c = cells[i], p = cells[c.parent], onMain = main && main.has(i);
        const a = onMain && ph.stroke > 0 ? ph.stroke : ph.leader * (main ? 0.6 : 1);
        if (a <= 0.01) continue;
        const x0 = q.rx + (p.ox + 0.5) * q.cw, y0 = q.ry + (p.oy + 0.5) * q.ch, x1 = q.rx + (c.ox + 0.5) * q.cw, y1 = q.ry + (c.oy + 0.5) * q.ch;
        const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1));
        const wide = onMain && ph.stroke > 0.4;
        for (let s = 0; s <= n; s++) {
          const x = x0 + ((x1 - x0) * s) / n, y = y0 + ((y1 - y0) * s) / n;
          plot(x, y, a);
          if (wide) { plot(x + 1, y, a * 0.6); plot(x - 1, y, a * 0.4); plot(x + 2, y, a * 0.15); plot(x - 2, y, a * 0.15); }
        }
      }
    }
  }

  /**
   * A 3D flash on the processor's frame (lightning3d.js): each lit stretch projected and plotted a pixel wide, the struck path's stroke wider, hidden behind anything solid drawn
   * nearer and dimmed by the cloud before it (A.through at its distance). E: the eye's place (eyeInGiant).
   */
  drawFlash3d(q, E, A, mask) {
    const col = this.R.color, dep = this.R.depth, S = q.segs, d0 = [q.C[0] - E.OB[0], q.C[1] - E.OB[1], q.C[2] - E.OB[2]];
    const cam = (v) => [v3.dot(v, E.r), v3.dot(v, E.u), v3.dot(v, E.f)], c0 = cam(d0), ce = cam(q.e), cs = cam(q.s), cn = cam(q.n);
    const at = (o) => [0, 1, 2].map((i) => c0[i] + ce[i] * S[o] + cs[i] * S[o + 1] + cn[i] * S[o + 2]);
    const plot = (x, y, a, zm, dk) => {
      x = Math.round(x); y = Math.round(y);
      if (a <= 0.01 || x < 0 || y < 0 || x >= W || y >= H) return;
      const k = y * W + x;
      if (dep[k] * zm > 1.0005 && !(mask && mask[k])) return;
      if (A) a *= A.through(x, y, dk);
      if (a > 1) a = 1;
      const p = col[k];
      col[k] = pack([(p & 255) + (238 - (p & 255)) * a, ((p >>> 8) & 255) + (230 - ((p >>> 8) & 255)) * a, ((p >>> 16) & 255) + (255 - ((p >>> 16) & 255)) * a]);
    };
    eachLit(q, (o, L, hw) => {
      const a = at(o), b = at(o + 3);
      if (a[2] < 0.002 || b[2] < 0.002) return;
      const x0 = W / 2 + (FOCAL * a[0]) / a[2], y0 = H / 2 - (FOCAL * a[1]) / a[2], x1 = W / 2 + (FOCAL * b[0]) / b[2], y1 = H / 2 - (FOCAL * b[1]) / b[2];
      const n = Math.min(400, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1))), wide = hw > 4 && L > 0.5;
      const zm = (a[2] + b[2]) * 500, dk = Math.hypot((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      for (let s = 0; s <= n; s++) {
        const x = x0 + ((x1 - x0) * s) / n, y = y0 + ((y1 - y0) * s) / n;
        plot(x, y, L, zm, dk);
        if (wide) { plot(x + 1, y, L * 0.5, zm, dk); plot(x - 1, y, L * 0.35, zm, dk); }
      }
    });
  }

  /**
   * A giant's clouds this frame (giantflow.js): its field (built once and kept), and the frame's settings for it at
   * the weather clock (weatherTime), mission time and alt km over it; one record a giant, kept between frames.
   */
  flowFor(b, o, alt) {
    const { scene } = o, GF = giantField(b, bodyTexture(b.b, scene.texSeed), scene.texSeed);
    const frs = this.flowFrames || (this.flowFrames = new Map());
    let F = frs.get(b.id);
    if (!F || F.GF !== GF) { F = { GF, FR: null }; frs.set(b.id, F); }
    F.FR = flowFrame(GF, weatherTime(o), scene.mt ?? o.t ?? 0, alt, F.FR);
    return F;
  }
  /**
   * A world as a ball, its rings and its air's glow; ringsOnly: the rings alone (a giant whose clouds are drawn). In
   * parts, each one a renderer can take over: what it is from here (sphereSetup: nothing, a speck or a disc), the
   * speck (speckDraw) or the disc's pixels (sphereFill), then the star's corona and its place for the glare (sphereAfter).
   */
  sphere(b, o, meshed, air, ringsOnly = false) {
    const S = this.sphereSetup(b, o, meshed, air, ringsOnly);
    if (!S) return;
    if (S.kind === 'speck') { this.speckDraw(S); return; }
    this.sphereFill(S, o);
    this.sphereAfter(S, o);
  }
  /**
   * A world as it is from here, before a pixel is drawn: null for nothing to draw (behind you, off the screen, under
   * you, a black hole or a neutron star), a speck (speckOf's), or a disc: { kind: 'disc', b, and everything its
   * pixels need: where it is from the eye (ox, oy, oz; ocf, ocr, ocu along the view's axes; cz ahead), its size (rad,
   * dist, hgt, c2 = hgt(2 rad + hgt), oo = dist²), the box it's drawn in (x0, y0, x1, y1), where its middle is on the
   * screen (sx, sy, centered) and how big (prad: Infinity close up), the light (Ld), its turned axes (T0, T1, T2), its
   * texture, clouds, colors, flow and storms, its rings (ring, ringA, ocA, fA, rA, uA), and halo: its air's glow
   * drawn round it (not the air you're in, nor with the rings alone) }. Reads nothing drawn: it can be set up ahead.
   */
  sphereSetup(b, o, meshed, air, ringsOnly = false) {
    const { cam, scene } = o;
    const f = cam.f, r = cam.r, u = cam.u;
    const ox = cam.p[0] - b.c[0], oy = cam.p[1] - b.c[1], oz = cam.p[2] - b.c[2];
    // a world drawn with its ground as a mesh: its sphere sits at the lowest the ground goes, behind the mesh everywhere
    const rad = meshed ? b.R - standOf(b) * 1.15 : b.R, dist = Math.hypot(ox, oy, oz), hgt = dist - rad;
    if (hgt <= 0 && !ringsOnly) return null;
    if (ringsOnly && !b.rings) return null;
    const star = b.kind === 'star';
    if (star && b.b && (b.b.cls === 'BH' || b.b.cls === 'N')) return null; // (drawn their own way: exotic)
    const ring = b.rings ? ringGeom(b.b, scene.texSeed) : null;
    const atmo = atmoOf(b), aD = atmo ? airDepth(b) : 0;
    const ext = rad * (ring ? ring.outer : 1) + aD;
    const ocf = ox * f[0] + oy * f[1] + oz * f[2], ocr = ox * r[0] + oy * r[1] + oz * r[2], ocu = ox * u[0] + oy * u[1] + oz * u[2];
    const cz = -ocf;
    if (cz < -ext) return null; // all of it behind
    let x0 = 0, x1 = W - 1, y0 = 0, y1 = H - 1, prad = Infinity, sx = 0, sy = 0, centered = false;
    if (cz > ext * 1.02) {
      centered = true;
      sx = W / 2 + (FOCAL * -ocr) / cz; sy = H / 2 - (FOCAL * -ocu) / cz;
      prad = (FOCAL * ext) / Math.sqrt(cz * cz - ext * ext);
      const stretch = 1 + (ocr * ocr + ocu * ocu) / (cz * cz);
      const pr = prad * stretch + 2;
      // (and out to where it really reaches: off to the side of the view it's drawn wider than that, the far side most,
      // so the box takes in every pixel whose ray passes within ext of its middle too, between the planes through the
      // eye that touch it)
      const e2 = cz * cz - ext * ext, reach = (c) => { const q = ext * Math.sqrt(c * c + e2); return [(c * cz - q) / e2, (c * cz + q) / e2]; };
      const [xa, xb] = reach(-ocr), [ya, yb] = reach(-ocu);
      x0 = Math.max(0, Math.min(Math.floor(sx - pr), Math.floor(W / 2 + FOCAL * xa - 0.5) - 1)); x1 = Math.min(W - 1, Math.max(Math.ceil(sx + pr), Math.ceil(W / 2 + FOCAL * xb - 0.5) + 1));
      y0 = Math.max(0, Math.min(Math.floor(sy - pr), Math.floor(H / 2 - FOCAL * yb - 0.5) - 1)); y1 = Math.min(H - 1, Math.max(Math.ceil(sy + pr), Math.ceil(H / 2 - FOCAL * ya - 0.5) + 1));
      if (x0 > x1 || y0 > y1) return null;
      const pr0 = (FOCAL * rad) / Math.sqrt(cz * cz - rad * rad);
      if (pr0 < 1.2 && !ring) return speckOf(b, o, sx, sy, pr0, cz);
    } else if (cz > 0.2 * dist) {
      // close enough that it fills the view round you: its middle still ahead, so its glow centers there
      sx = W / 2 + (FOCAL * -ocr) / cz; sy = H / 2 - (FOCAL * -ocu) / cz; centered = true;
    }
    // the light: from the star, the same across the world
    const Ld = star ? [0, 0, 1] : v3.norm(v3.mul(b.c, -1));
    // the world's own axes, turned with it: texture longitude and latitude stick to the ground
    const [e1, e2, ax] = b.basis;
    const T0 = rotate(e1, ax, b.spin), T1 = rotate(e2, ax, b.spin), T2 = ax;
    const tex = star ? null : bodyTexture(b.b, scene.texSeed);
    const cloudOff = cloudOffOf(b, scene.mt ?? o.t ?? 0), CC = (tex && tex.cloudC) || CLOUD_C; // (the clouds' color: white, or a haze's own)
    const rimC = atmo ? rimColor(b) : null;
    const pal = star ? null : typePalette(b.b), limbW = pal && pal.limb;
    // a giant: its clouds' field (giantflow.js) and the frame's settings for it, and its storms' lightning
    const flow = !star && !solid(b) ? this.flowFor(b, o, hgt) : null;
    const storms = flow ? stormFlashes(b, scene.mt ?? o.t ?? 0, o.t || 0) : [];
    const edgeC = flow ? weatherOf(b).edge : null, dK = flow ? weatherOf(b).detailK ?? 1 : 1; // (a world whose limb burns a color of its own: Mavis 1102's)
    const hot = star ? mix(hex(b.b.color || '#ffffff'), [255, 250, 235], 0.35) : null;
    const limbC = star ? mix(hex(b.b.color || '#ffffff'), [255, 100, 25], 0.55) : null;
    const tt = o.t * 0.04;
    const c2 = hgt * (2 * rad + hgt), oo = dist * dist;
    const detail = !star && solid(b);
    const seedD = b.seed % 977;
    // (the star's angular radius over this world: the edge of the rings' shadow is as soft as the star's disc is wide, ringlight.js)
    const sunTan = ring && scene.star && !star ? scene.star.R / Math.max(1, Math.hypot(b.c[0] - scene.star.c[0], b.c[1] - scene.star.c[1], b.c[2] - scene.star.c[2])) : 0;
    const ringA = ring ? ax : null, ocA = ring ? ox * ax[0] + oy * ax[1] + oz * ax[2] : 0;
    const fA = ring ? f[0] * ax[0] + f[1] * ax[1] + f[2] * ax[2] : 0, rA = ring ? r[0] * ax[0] + r[1] * ax[1] + r[2] * ax[2] : 0, uA = ring ? u[0] * ax[0] + u[1] * ax[1] + u[2] * ax[2] : 0;
    // a world with seas: its water lit as the sea's own pass lights it (sea-draw.js seaFar), its clouds a sheet over it
    const sea = !star && !flow && !!b.seas && !!tex, L0 = sea ? lookOfAny(b.b) : null;
    const seaS = sea ? { LdT: [v3.dot(Ld, T0), v3.dot(Ld, T1), v3.dot(Ld, T2)], X: seaFarCtx(b, tex, cloudOff, CC, seaKOf(b), skyColor(b), atmo ? (L0 && L0.skyK != null ? L0.skyK : atmo) : 0), mask: seaMaskOf(b) } : null;
    if (seaS) { seaS.clouds = !!(seaS.X.K.C || seaS.X.K.cu || seaS.X.K.storm); seaS.beta = atmo ? hazeBeta(atmo) : 0; }
    return { kind: 'disc', b, meshed, ringsOnly, star, ox, oy, oz, rad, dist, hgt, ring, sunTan, atmo, aD, ocf, ocr, ocu, cz, x0, y0, x1, y1, prad, sx, sy, centered, Ld, T0, T1, T2, tex, cloudOff, CC, rimC, limbW, flow, storms, edgeC, dK, hot, limbC, tt, c2, oo, detail, seedD, ringA, ocA, fA, rA, uA, seaS, halo: !!atmo && !ringsOnly && !(air && air.b === b), fs: atmo && solid(b) ? dustOf(b.b) : 0, rimB: rimC ? airTint(rimC) : null };
  }
  /** A disc's pixels (sphereSetup's record): the ball, its rings and its air's glow, each behind anything nearer. */
  sphereFill(S, o) {
    const { b, ringsOnly, star, ox, oy, oz, rad, ring, sunTan, atmo, aD, ocf, ocr, ocu, x0, y0, x1, y1, prad, Ld, T0, T1, T2, tex, cloudOff, CC, rimC, limbW, flow, storms, edgeC, dK, hot, limbC, tt, c2, oo, detail, seedD, ringA, ocA, fA, rA, uA, seaS, halo, fs, rimB } = S;
    // (a world's water from afar, worked out once a block of two by two of the picture's cells, as the sea's own pass does
    // past its near sea: the first wet pixel of a block works it out, the rest of the block take it)
    const seaO = [0, 0, 0], BS = this.seaRef ? 1 : Math.max(1, Math.round(2 * SCALE)), nB = Math.ceil(W / BS); // (seaRef: every pixel its own, for the card's parity checks, as giantRef)
    const seaC = seaS ? (this.seaBlkC && this.seaBlkC.length >= nB * 3 ? this.seaBlkC : (this.seaBlkC = new Float64Array(nB * 3))) : null;
    const seaAt = seaS ? (this.seaBlkAt && this.seaBlkAt.length >= nB ? this.seaBlkAt : (this.seaBlkAt = new Int32Array(nB))) : null;
    if (seaAt) seaAt.fill(-1);
    // (the haze over it, once a block too: it changes as slowly)
    const hzC = seaS ? (this.seaHzC && this.seaHzC.length >= nB * 4 ? this.seaHzC : (this.seaHzC = new Float64Array(nB * 4))) : null;
    const hzAt = seaS ? (this.seaHzAt && this.seaHzAt.length >= nB ? this.seaHzAt : (this.seaHzAt = new Int32Array(nB))) : null;
    if (hzAt) hzAt.fill(-1);
    const R = this.R, col = R.color, dep = R.depth, { cam } = o;
    const f = cam.f, r = cam.r, u = cam.u;
    const t0 = performance.now(), zK = 1000, px4 = [0, 0, 0, 0], RL = { shade: 0, glow: 0 };
    // a giant's face (giantflow.js): its field worked out on a grid over the disc first, then each pixel from it
    let face = null;
    if (flow && !ringsOnly) {
      face = this.face || (this.face = new GiantFace());
      face.begin({ GF: flow.GF, FR: flow.FR, w: W, h: H, focal: FOCAL, scale: SCALE, f, r, u, ox, oy, oz, ocf, ocr, ocu, c2, R: rad, T0, T1, T2, Ld, x0, y0, x1, y1, limb: limbW, ref: !!this.giantRef }); // (giantRef: the face worked out at every pixel, for the card's parity checks)
    }
    const pxF = this.pxF || (this.pxF = new Float64Array(5)), pxI = this.pxI || (this.pxI = new Float64Array(6));
    // (the rows its storms' lightning cells can light, this moment: only there each pixel looks for them)
    let flashRows = null;
    if (face && storms.length) {
      flashRows = this.flashRows && this.flashRows.length === H ? this.flashRows.fill(0) : (this.flashRows = new Uint8Array(H));
      for (const L2 of storms) {
        const nx = L2[0] * T0[0] + L2[1] * T1[0] + L2[2] * T2[0], ny = L2[0] * T0[1] + L2[1] * T1[1] + L2[2] * T2[1], nz = L2[0] * T0[2] + L2[1] * T1[2] + L2[2] * T2[2];
        const vx = nx * rad - ox, vy = ny * rad - oy, vz = nz * rad - oz, z = vx * f[0] + vy * f[1] + vz * f[2];
        if (z <= 0) continue;
        const sy = H / 2 - (FOCAL * (vx * u[0] + vy * u[1] + vz * u[2])) / z, sr = (FOCAL * Math.sqrt(2 * L2[3]) * rad) / z + 2;
        for (let y = Math.max(0, Math.floor(sy - sr)); y <= Math.min(H - 1, Math.ceil(sy + sr)); y++) flashRows[y] = 1;
      }
    }
    // (in a giant's own air, its rings drawn alone: where the air hides them every way it's laid over, not shaded)
    const airA = ringsOnly && ring && this.airFrame && this.airFrame.b === b ? this.airFrame.A : null;
    for (let y = y0; y <= y1; y++) {
      const dy = -(y + 0.5 - H / 2) / FOCAL;
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5 - W / 2) / FOCAL;
        const a = 1 + dx * dx + dy * dy;
        const bq = ocf + ocr * dx + ocu * dy;
        const disc = bq * bq - a * c2;
        const k = y * W + x;
        let hitT = -1, cr = 0, cg = 0, cb = 0, alpha = 0;
        if (disc >= 0 && !ringsOnly) {
          const t = (-bq - Math.sqrt(disc)) / a;
          if (t > 0) {
            const iz = 1 / (t * zK);
            if (iz > dep[k]) {
              hitT = t;
              const d0 = f[0] + r[0] * dx + u[0] * dy, d1 = f[1] + r[1] * dx + u[1] * dy, d2 = f[2] + r[2] * dx + u[2] * dy;
              const nx = (ox + d0 * t) / rad, ny = (oy + d1 * t) / rad, nz = (oz + d2 * t) / rad;
              const bx = nx * T0[0] + ny * T0[1] + nz * T0[2], by = nx * T1[0] + ny * T1[1] + nz * T1[2], bz = nx * T2[0] + ny * T2[1] + nz * T2[2];
              const mu = -(nx * d0 + ny * d1 + nz * d2) / Math.sqrt(a);
              if (star) {
                const F = 16;
                const n1 = noise3(bx * F + tt, by * F, bz * F, 9), n2 = noise3(bx * F * 0.23 - tt, by * F * 0.23, bz * F * 0.23, 12);
                const n3 = prad > 90 ? noise3(bx * F * 4, by * F * 4 + tt, bz * F * 4, 13) : 0.5;
                const lane = Math.abs(n1 - 0.5) < 0.035 ? 0.9 : 1;
                const gran = (0.84 + 0.18 * n1 + 0.1 * (n2 - 0.5) + 0.08 * (n3 - 0.5)) * lane;
                const kk = (0.5 + 0.5 * mu) * gran;
                const m7 = Math.pow(Math.max(0, mu), 0.7);
                cr = Math.min(255, (limbC[0] + (hot[0] - limbC[0]) * m7) * kk + 20); cg = Math.min(255, (limbC[1] + (hot[1] - limbC[1]) * m7) * kk + 10); cb = Math.min(255, (limbC[2] + (hot[2] - limbC[2]) * m7) * kk);
              } else if (face) {
                // a giant: its clouds from the field, lit (giantflow.js GiantFace)
                const lam = nx * Ld[0] + ny * Ld[1] + nz * Ld[2];
                pxI[0] = bx; pxI[1] = by; pxI[2] = bz; pxI[3] = mu; pxI[4] = lam; pxI[5] = (t * Math.sqrt(a)) / FOCAL / Math.sqrt(mu > 0.05 ? mu : 0.05);
                face.pixel(x, y, pxI, pxF);
                cr = pxF[0]; cg = pxF[1]; cb = pxF[2];
                // lightning in its storms, seen from above: a cell lit from inside for a moment, brightest at night
                let flashK = 0;
                if (flashRows && flashRows[y]) {
                  for (let q = 0; q < storms.length; q++) {
                    const L2 = storms[q], dd = 1 - (bx * L2[0] + by * L2[1] + bz * L2[2]);
                    if (dd < L2[3]) flashK += (1 - dd / L2[3]) ** 2 * L2[4];
                  }
                }
                if (flashK) { cr += 225 * flashK; cg += 215 * flashK; cb += 255 * flashK; }
                // the thin haze at its limb, the star behind it: the grains throw the light on toward the eye (scatter.js hgRel; the card's giant pass has the same)
                const cT = (Ld[0] * d0 + Ld[1] * d1 + Ld[2] * d2) / Math.sqrt(a);
                if (cT > 0) { const rm = flow.GF.look.rim, lk = (1 - Math.exp(-0.035 / (mu > 0.01 ? mu : 0.01))) * HAZE.GIANT_LIMB_K * Math.max(0, hgRel(GSCAT.GIANT_HAZE, cT) - 1); cr += rm[0] * lk; cg += rm[1] * lk; cb += rm[2] * lk; }
                // what glows of its own (Mavis 1102's band near its south pole), on the night side as on the day
                const gl = pxF[3];
                if (gl > 0 && tex.glowC) { const G = tex.glowC, gk = gl * (0.6 + 0.6 * (1 - clamp01(pxF[4]))); cr += G[0] * gk; cg += G[1] * gk; cb += G[2] * gk; }
              } else {
                const lat = Math.asin(Math.max(-1, Math.min(1, bz))), lon = Math.atan2(by, bx);
                let fu = ((lon / TAU) * TEX_W) % TEX_W; if (fu < 0) fu += TEX_W;
                const fv = Math.max(0, Math.min(TEX_H - 1.001, (lat / Math.PI + 0.5) * (TEX_H - 1)));
                const i0 = fu | 0, j0 = fv | 0;
                texAt(tex, fu, fv, px4);
                cr = px4[0]; cg = px4[1]; cb = px4[2];
                let lam;
                if (seaS) {
                  // a world with seas: its land as ever (detail), its water as the sea's pass shades it from afar, mixed by
                  // how much of the map round the point is water; one sheet of clouds over both (cloudSheet)
                  const il = 1 / Math.sqrt(a), wx = (d0 * T0[0] + d1 * T0[1] + d2 * T0[2]) * il, wy = (d0 * T1[0] + d1 * T1[1] + d2 * T1[2]) * il, wz = (d0 * T2[0] + d1 * T2[1] + d2 * T2[2]) * il;
                  const foot = (t * 1000 * Math.sqrt(a)) / FOCAL, wf = wetFrac(b, fu, fv, seaS.mask);
                  const hit = wf >= 1 && seaAt[(x / BS) | 0] === ((y / BS) | 0); // (all water, its block worked out: no clouds to find again)
                  const ca = seaS.clouds && !hit ? cloudSheet(seaS.X, bx, by, bz, fu, fv, wx, wy, wz, foot) : 0;
                  lam = nx * Ld[0] + ny * Ld[1] + nz * Ld[2];
                  const sh = 0.03 + sunSoft(lam); // (the same soft terminator as a plain world's, lighting.js)
                  if (wf < 1) {
                    if (detail) {
                      let dk = 0;
                      for (let q = 0, F = 96; q < 6; q++, F *= 4) {
                        const cell = rad / F, w = cell / ((t / FOCAL) * 1.5) - 1;
                        if (w <= 0) break;
                        dk += Math.min(1, w) * 0.15 * (noise3(bx * F, by * F, bz * F, seedD + q) - 0.5);
                      }
                      cr *= 1 + dk; cg *= 1 + dk; cb *= 1 + dk;
                    }
                    if (ca > 0) { cr += (CC[0] - cr) * ca; cg += (CC[1] - cg) * ca; cb += (CC[2] - cb) * ca; }
                    cr *= sh; cg *= sh; cb *= sh;
                    if (ca > 0) {
                      // (a cloud lit from behind has a silver lining, looking toward the star: scatter.js)
                      const sv = silverAt((d0 * Ld[0] + d1 * Ld[1] + d2 * Ld[2]) * il, lam) * ca;
                      cr += CC[0] * sv; cg += CC[1] * sv; cb += CC[2] * sv;
                    }
                  }
                  if (wf > 0) {
                    const L = seaS.LdT, bi = (x / BS) | 0, br = (y / BS) | 0;
                    if (seaAt[bi] === br) { seaO[0] = seaC[bi * 3]; seaO[1] = seaC[bi * 3 + 1]; seaO[2] = seaC[bi * 3 + 2]; }
                    else {
                      seaFar(seaS.X, bx, by, bz, fu, fv, wx, wy, wz, L[0], L[1], L[2], foot, seaO, ca);
                      seaAt[bi] = br; seaC[bi * 3] = seaO[0]; seaC[bi * 3 + 1] = seaO[1]; seaC[bi * 3 + 2] = seaO[2];
                    }
                    cr += (seaO[0] - cr) * wf; cg += (seaO[1] - cg) * wf; cb += (seaO[2] - cb) * wf;
                  }
                } else {
                // finer and finer detail as you come in, fixed to the ground
                if (detail) {
                  const foot = t / FOCAL;
                  let dk = 0;
                  for (let q = 0, F = 96; q < 6; q++, F *= 4) {
                    const cell = rad / F, w = cell / (foot * 1.5) - 1;
                    if (w <= 0) break;
                    dk += Math.min(1, w) * 0.15 * (noise3(bx * F, by * F, bz * F, seedD + q) - 0.5);
                  }
                  cr *= 1 + dk; cg *= 1 + dk; cb *= 1 + dk;
                }
                let ca = 0;
                if (tex.clouds) {
                  let cu = Math.floor(fu + cloudOff) % TEX_W; if (cu < 0) cu += TEX_W; // (in the row, a world turning backward too)
                  ca = tex.clouds[j0 * TEX_W + cu] / 255;
                  if (ca > 0) { cr += (CC[0] - cr) * ca; cg += (CC[1] - cg) * ca; cb += (CC[2] - cb) * ca; }
                }
                lam = nx * Ld[0] + ny * Ld[1] + nz * Ld[2];
                const sh = 0.03 + sunSoft(lam);
                cr *= sh; cg *= sh; cb *= sh;
                if (ca > 0) {
                  // (a cloud lit from behind has a silver lining, looking toward the star: scatter.js)
                  const sv = silverAt((d0 * Ld[0] + d1 * Ld[1] + d2 * Ld[2]) / Math.sqrt(a), lam) * ca;
                  cr += CC[0] * sv; cg += CC[1] * sv; cb += CC[2] * sv;
                }
                }
                const sh = 0.03 + sunSoft(lam);
                if (seaS && seaS.beta) {
                  // a world with seas: the haze in its air seen down through it (the same the sea's own pass has near), toward
                  // the sky's own color at its horizon there (sea-draw.js hazeOver)
                  const hb = (x / BS) | 0, hr = (y / BS) | 0;
                  if (hzAt[hb] !== hr) { hazeOver(seaS.beta, mu, nx, ny, nz, d0, d1, d2, Ld, seaS.X.skyC, seaS.X.skyA, HZ3); hzAt[hb] = hr; for (let q = 0; q < 4; q++) hzC[hb * 4 + q] = HZ3[q]; }
                  const k = hzC[hb * 4 + 3];
                  cr += (hzC[hb * 4] - cr) * k; cg += (hzC[hb * 4 + 1] - cg) * k; cb += (hzC[hb * 4 + 2] - cb) * k;
                }
                if (limbW) {
                  const lw = (1 - mu) ** 1.25 * 0.85 * clamp01(lam * 1.3 + 0.45);
                  cr += (limbW[0] - cr) * lw; cg += (limbW[1] - cg) * lw; cb += (limbW[2] - cb) * lw;
                }
                if (tex.glow) {
                  // what glows of its own, on the night side as on the day
                  const gl = px4[3];
                  if (gl > 0) { const G = tex.glowC, gk = gl * (0.6 + 0.6 * (1 - clamp01(sh))); cr += G[0] * gk; cg += G[1] * gk; cb += G[2] * gk; }
                }
                if (atmo) {
                  const rim = (1 - mu) ** 3 * atmo * clamp01(lam + 0.35);
                  cr += (rimC[0] - cr) * rim; cg += (rimC[1] - cg) * rim; cb += (rimC[2] - cb) * rim;
                  // the air over the limb lit from behind, looking toward the star (scatter.js): the ring round the night side
                  const wb = airBack(fs, (d0 * Ld[0] + d1 * Ld[1] + d2 * Ld[2]) / Math.sqrt(a), (1 - mu) ** 3, lam);
                  if (wb > 0) { cr += rimB[0] * wb; cg += rimB[1] * wb; cb += rimB[2] * wb; }
                }
              }
              // the rings' shadow on the ball, banded by their opacity along the sun's ray (ringlight.js; the card's ring pass has the same)
              if (ring) {
                const iva = 1 / Math.sqrt(a), sh = ringShadowSoft(ring, nx, ny, nz, d0 * iva, d1 * iva, d2 * iva, Ld, ringA, r, u, t / (FOCAL * rad), sunTan);
                if (sh > 0) { cr *= 1 - sh; cg *= 1 - sh; cb *= 1 - sh; }
              }
              alpha = 1;
              dep[k] = iz;
            }
          }
        }
        // the rings alone over a ball drawn already (the card's, or the processor's before this): their shadow on it, found from the depth the
        // ball left (a pixel whose depth is the ball's own: where a ship or the sea's own pass is nearer, none); the card's ring pass does the same
        if (ring && ringsOnly && dep[k] > 0 && hitT < 0) {
          const tB = 1 / (dep[k] * zK), d0 = f[0] + r[0] * dx + u[0] * dy, d1 = f[1] + r[1] * dx + u[1] * dy, d2 = f[2] + r[2] * dx + u[2] * dy;
          const nx = (ox + d0 * tB) / rad, ny = (oy + d1 * tB) / rad, nz = (oz + d2 * tB) / rad, nl = Math.hypot(nx, ny, nz);
          if (Math.abs(nl - 1) < 0.003) {
            const iva = 1 / Math.sqrt(a), sh = ringShadowSoft(ring, nx / nl, ny / nl, nz / nl, d0 * iva, d1 * iva, d2 * iva, Ld, ringA, r, u, tB / (FOCAL * rad), sunTan);
            if (sh > 0) { const p = col[k]; col[k] = pack([(p & 255) * (1 - sh), ((p >>> 8) & 255) * (1 - sh), ((p >>> 16) & 255) * (1 - sh)]); }
          }
        }
        // the rings, in the equator's plane, the world's shadow laid across them
        if (ring) {
          const dA = fA + rA * dx + uA * dy;
          const tr = -ocA / dA;
          if (tr > 0 && (hitT < 0 || tr < hitT) && 1 / (tr * 1000) > dep[k] * (hitT > 0 ? 0 : 1) && !(airA && airA.hides(x, y, tr * Math.sqrt(a)))) {
            const d0 = f[0] + r[0] * dx + u[0] * dy, d1 = f[1] + r[1] * dx + u[1] * dy, d2 = f[2] + r[2] * dx + u[2] * dy;
            const px = ox + d0 * tr, py = oy + d1 * tr, pz = oz + d2 * tr, rr = Math.hypot(px, py, pz) / rad;
            if (rr > ring.inner && rr < ring.outer) {
              // its bands (celestial.js ringProfile: the same for every view of it), as sharp as the pixel can show; in
              // among it, the sheet thins to a haze near you, so its rocks show instead (see rocks())
              const pp = tr / (FOCAL * rad * Math.max(0.1, Math.abs(dA))); // (how many radii a pixel spans there)
              const ra = ringProfile(ring, rr, pp) * 0.9 * clamp01((tr - 6) / 90) * ringletK(ring, rr, pp);
              const aL = Ld[0] * ringA[0] + Ld[1] * ringA[1] + Ld[2] * ringA[2];
              // (the world's shadow, its edge as soft as the star's disc seen from there and the pixel make it: ringlight.js planetShadow)
              const sc = planetShadow(px / rad, py / rad, pz / rad, Ld, pp, sunTan);
              let lit = 0.5 + 0.5 * Math.abs(aL), gl = 0;
              const bd = ring.bands ? ringBandAt(ring, rr) : null, rc = bd ? bd.tint : ring.tint;
              if (ra > 0) {
                // the light on the sheet (scatter.js ringLight): a lit face and an unlit one, forward scatter toward the sun (gpu-rings-glsl.js has the same steps)
                const kE = ra / 0.9, cT = (Ld[0] * d0 + Ld[1] * d1 + Ld[2] * d2) / Math.sqrt(a), df = ring.bands ? bandDust(bd) : dustOfK(kE), same = ocA * aL >= 0;
                ringLight(kE, df, lit, Math.abs(aL), same, cT, RL);
                // (in the shadow, the floor alone: ringShadeLit, never lighter than the sun's own light through the sheet)
                lit = RL.shade + (ringShadeLit(df, same) - RL.shade) * sc; gl = RL.glow * (1 - sc);
              }
              if (alpha === 0) { const p = col[k]; cr = p & 255; cg = (p >>> 8) & 255; cb = (p >>> 16) & 255; }
              cr += (rc[0] * lit - cr) * ra + rc[0] * gl; cg += (rc[1] * lit - cg) * ra + rc[1] * gl; cb += (rc[2] * lit - cb) * ra + rc[2] * gl;
              alpha = 1;
              if (ra > 0.5) dep[k] = Math.max(dep[k], 1 / (tr * 1000));
            }
          }
        }
        // the air: a glow round the limb, lit on the day side
        if (halo && hitT < 0) {
          const tc = -bq / a;
          if (tc > 0 && dep[k] < 1 / (tc * 1000)) {
            const q2 = oo - (bq * bq) / a, hmin = Math.sqrt(Math.max(0, q2)) - rad;
            if (hmin < aD && hmin > 0) {
              const d0 = f[0] + r[0] * dx + u[0] * dy, d1 = f[1] + r[1] * dx + u[1] * dy, d2 = f[2] + r[2] * dx + u[2] * dy;
              const qx = ox + d0 * tc, qy = oy + d1 * tc, qz = oz + d2 * tc, ql = Math.hypot(qx, qy, qz) || 1;
              const lit = clamp01((qx * Ld[0] + qy * Ld[1] + qz * Ld[2]) / ql + 0.3);
              // (a giant's thin haze, the star behind it: its grains forward-scatter the light on toward the eye, scatter.js; planets' air is as it was)
              const fb = face ? fwdBoost(GSCAT.GIANT_HAZE, HAZE.GIANT_K, (Ld[0] * d0 + Ld[1] * d1 + Ld[2] * d2) / Math.sqrt(a)) : 1;
              const w = (1 - hmin / aD) ** 2 * atmo * 0.85 * lit * fb;
              // (and a solid world's air lit from behind, the star's light scattered forward along the limb: the thin ring of an eclipse, scatter.js airBack)
              const kb = 1 - hmin / aD, wb = airBack(fs, (d0 * Ld[0] + d1 * Ld[1] + d2 * Ld[2]) / Math.sqrt(a), kb * kb, (qx * Ld[0] + qy * Ld[1] + qz * Ld[2]) / ql);
              if (w > 0.004 || wb > 0.004) {
                if (alpha === 0) { const p = col[k]; cr = p & 255; cg = (p >>> 8) & 255; cb = (p >>> 16) & 255; }
                cr += rimC[0] * w + rimB[0] * wb; cg += rimC[1] * w + rimB[1] * wb; cb += rimC[2] * w + rimB[2] * wb; alpha = 1;
              }
            }
          }
        }
        if (alpha) col[k] = pack([cr, cg, cb]);
      }
    }
    this.stats[b.id] = since(t0);
  }
  /** After a disc: a star's corona, behind anything nearer, and its place for the glare (starAt). */
  sphereAfter(S, o) {
    const C = coronaOf(S, W);
    if (!C) return;
    this.cloud(C.x, C.y, C.rad, C.c, C.a, 0, 0);
    const xi = Math.floor(S.sx), yi = Math.floor(S.sy), k = xi >= 0 && yi >= 0 && xi < W && yi < H ? yi * W + xi : -1;
    this.starAt = this.starMark(S, k >= 0 ? this.R.depth[k] : 0);
  }
  /**
   * A star's place for the glare (compose): where its middle is, how big, its color, its pixel (-1 off the screen) and
   * iz, the depth there (the glare shows when nothing nearer is drawn over it). S: sphereSetup's record, a disc or a speck.
   */
  starMark(S, iz) {
    const xi = Math.floor(S.sx), yi = Math.floor(S.sy);
    return { x: S.sx, y: S.sy, r: S.kind === 'speck' ? S.pr : S.prad === Infinity ? W : S.prad, c: hex(S.b.b.color || '#ffffff'), k: xi >= 0 && yi >= 0 && xi < W && yi < H ? yi * W + xi : -1, iz };
  }
  /**
   * The worlds, farthest first (list: { b, d }, sorted so; near: groundBody's, the world whose ground is a mesh), all
   * drawn here, a step a world (drawSteps). A renderer that draws some of them another way sets those up first
   * (sphereSetup) and hands the rest back to drawSteps, in the same order.
   */
  worlds(o, air, list, near) {
    const steps = list.map(({ b }) => ({ b, cpu: true }));
    this.drawSteps(steps, 0, steps.length, o, air, near);
  }
  /**
   * Steps i up to j of a worlds list, drawn: { b, cpu: true }, a world as the worlds have always been drawn (its ground
   * first when it's the near one, a giant you're down in its air and its rings); { b, S }, one set up already
   * (sphereSetup's record, or null for nothing to draw): its speck, or its disc and then the star's corona.
   */
  drawSteps(steps, i, j, o, air, near) {
    for (let n = i; n < j; n++) {
      const { b, cpu, S } = steps[n];
      if (cpu) {
        // the ground near the eye first, so its world's sphere shades only what the mesh doesn't cover (the graphics card, drawing the ground into the frame by depth, has the ball drawn first:
        // it sits behind the mesh everywhere, so it is the same picture, and the frame needn't come back to the processor after the ground: GraphicsRenderer.groundLate)
        const gnd = near && near.body === b, late = gnd && this.groundLate(near, o, air);
        if (gnd && !late) { const t1 = performance.now(); this.ground(near, o, air); this.stats.ground = since(t1); }
        // a giant near enough to fly in: its air marched (laid over everything once the rest is drawn: airOver), and its
        // rings, seen through it
        // (high over it, the painted sphere as well, the air faded in over it as you come down: airOver)
        if (inClouds(b, o.cam)) { const t1 = performance.now(); this.giantAir(b, o); this.stats.air = since(t1); this.sphere(b, o, false, air, !(this.airFrame.fade > 0)); }
        else this.sphere(b, o, near && near.body === b, air);
        if (late) { const t1 = performance.now(); this.ground(near, o, air); this.stats.ground = since(t1); }
      } else if (S) {
        if (S.kind === 'speck') this.speckDraw(S);
        else { this.sphereFill(S, o); this.sphereAfter(S, o); }
      }
    }
  }

  /**
   * Orbit lines: each planet's path round the star, each moon's round its
   * planet, the station's round its host. Faint, behind any world in front of
   * them, only for the orbits big enough on screen to read, and not for the
   * world you're right beside (its line would cut straight across the view).
   * The target's is brighter. An orbit of Sol's is the ellipse it is, tilted as
   * it is (world3d.js orbitOffset); a small body's (b.minor) is drawn only when
   * it's the target.
   */
  orbits(o) {
    const { scene, cam } = o, R = this.R, col = R.color, dep = R.depth;
    const f = cam.f, r = cam.r, u = cam.u;
    const rings = [];
    for (const b of scene.bodies) {
      if (b.kind === 'star' || !b.b) continue;
      if (b.b.minor && b.id !== o.target) continue;
      const par = b.b.parent && scene.byId[b.b.parent] && b.b.parent !== 'star' ? scene.byId[b.b.parent] : scene.star;
      const off = v3.sub(b.c, par.c);
      // (a moon's in its own tilted plane: world3d.js b.orbit; a Kepler orbit's (Sol's), its ellipse round its focus)
      const kep = b.orbit && b.orbit.kepler ? b : null;
      rings.push({ id: b.id, c: par.c, rad: kep ? kep.orbit.kepler.a * KM_PER_LS : b.orbit ? v3.len(off) : Math.hypot(off[0], off[1]), z: 0, e1: b.orbit ? b.orbit.e1 : null, e2: b.orbit ? b.orbit.e2 : null, kep, body: b, col: par === scene.star ? [80, 110, 140] : [96, 120, 128], a: par === scene.star ? 0.5 : 0.42 });
    }
    for (const st of scene.stations || (scene.station ? [scene.station] : [])) rings.push({ id: st === scene.station ? 'station' : st.id, c: scene.byId[st.host].c, rad: Math.hypot(st.off[0], st.off[1]), z: st.off[2], body: null, near: st.c, col: [110, 160, 120], a: 0.5 });
    const N = 180;
    for (const g of rings) {
      const dc = v3.len(v3.sub(cam.p, g.c)), ang = g.rad / Math.max(dc, 1e-6);
      if (ang < 0.004) continue; // too small to read from here
      // right beside the thing on this orbit: leave its line off
      const at = g.body ? g.body.c : g.near, nearR = g.body ? g.body.R * 30 : 300;
      if (v3.len(v3.sub(cam.p, at)) < nearR) continue;
      const k = clamp01((ang - 0.004) / 0.03) * (g.id === o.target ? 1.6 : 1) * g.a;
      const c = g.id === o.target ? [220, 190, 120] : g.col;
      if (this.FX) { this.FX.ring(...ringOf(g), c, k, N); continue; } // (the card makes the points itself, from the ring's centre and two vectors: gpu-fx.js ring)
      let prev = null;
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * TAU, ca = Math.cos(a) * g.rad, sa = Math.sin(a) * g.rad;
        const w = g.kep ? orbitOffset(g.kep, 0, a) : g.e1 ? [g.e1[0] * ca + g.e2[0] * sa, g.e1[1] * ca + g.e2[1] * sa, g.e1[2] * ca + g.e2[2] * sa] : [ca, sa, g.z];
        const dx = g.c[0] + w[0] - cam.p[0], dy = g.c[1] + w[1] - cam.p[1], dz = g.c[2] + w[2] - cam.p[2];
        const P = [dx * r[0] + dy * r[1] + dz * r[2], dx * u[0] + dy * u[1] + dz * u[2], dx * f[0] + dy * f[1] + dz * f[2]];
        if (prev) this.orbitSeg(prev, P, c, k, col, dep);
        prev = P;
      }
    }
  }
  /**
   * Gravity well lines: round each world and the star, rings at the heights
   * where its well holds gravity drive to the speed of light and to a tenth of
   * it (the well caps it at a quarter of your height a second), and, dashed,
   * the lowest gravity drive holds before it drops you. Rings you're inside
   * aren't drawn; the target's are brighter. In a system with classes of body
   * (Sol's), only the star's, the planets', the dwarf planets', the big
   * moons' (1,000 km and more: they hold a ship back as a dwarf planet does)
   * and the target's: the many small moons' would crowd round a giant.
   */
  wells(o) {
    const { scene, cam } = o, R = this.R, col = R.color, dep = R.depth;
    const f = cam.f, r = cam.r, u = cam.u, N = 96;
    for (const b of scene.bodies) {
      if (b.b && b.b.class && b.b.class !== 'planet' && b.b.class !== 'dwarf' && !(b.R >= 1000) && b.id !== o.target) continue;
      const toB = v3.sub(b.c, cam.p), dc = v3.len(toB);
      if (dc < 1e-6) continue;
      const n = v3.mul(toB, 1 / dc), e1 = v3.norm(Math.abs(n[2]) < 0.9 ? v3.cross(n, [0, 0, 1]) : v3.cross(n, [1, 0, 0])), e2 = v3.cross(n, e1);
      const hot = b.id === o.target || (b.kind === 'star' && o.target === 'star');
      for (const [h, c, a, dash] of [[4 * C_KMS, [100, 84, 160], 0.3, false], [0.4 * C_KMS, [130, 104, 196], 0.45, false], [dropAltitude(b) * 1.15, [190, 150, 255], 0.7, true]]) {
        const rad = b.R + h;
        if (dc <= rad) continue; // inside this one: it's all round you
        const ang = rad / dc;
        if (ang < 0.003 || (dash && dc > rad * 60)) continue;
        // the ring as you see it: where the shell's edge is, from here
        const rr = rad * Math.sqrt(1 - ang * ang), back = rad * ang;
        const C = v3.sub(b.c, v3.mul(n, back));
        const k = clamp01((ang - 0.003) / 0.02) * a * (hot ? 1.6 : 1);
        if (this.FX) { this.FX.ring(C, v3.mul(e1, rr), v3.mul(e2, rr), hot ? mix(c, [230, 210, 160], 0.35) : c, k, N, dash); continue; }
        let prev = null;
        for (let i = 0; i <= N; i++) {
          const t = (i / N) * TAU, d = v3.sub(v3.add(C, v3.add(v3.mul(e1, rr * Math.cos(t)), v3.mul(e2, rr * Math.sin(t)))), cam.p);
          const P = [v3.dot(d, r), v3.dot(d, u), v3.dot(d, f)];
          if (prev && !(dash && i % 4 >= 2)) this.orbitSeg(prev, P, hot ? mix(c, [230, 210, 160], 0.35) : c, k, col, dep);
          prev = P;
        }
      }
    }
  }
  /** One piece of an orbit line, view space (km), cut at the near plane, behind whatever is nearer. */
  orbitSeg(A, B, c, a, col, dep) {
    const NZ = 1e-4;
    if (A[2] < NZ && B[2] < NZ) return;
    if (A[2] < NZ || B[2] < NZ) { const s = (NZ - A[2]) / (B[2] - A[2]), X = [A[0] + (B[0] - A[0]) * s, A[1] + (B[1] - A[1]) * s, NZ]; if (A[2] < NZ) A = X; else B = X; }
    let ax = W / 2 + (FOCAL * A[0]) / A[2], ay = H / 2 - (FOCAL * A[1]) / A[2], bx = W / 2 + (FOCAL * B[0]) / B[2], by = H / 2 - (FOCAL * B[1]) / B[2];
    if ((ax < 0 && bx < 0) || (ay < 0 && by < 0) || (ax >= W && bx >= W) || (ay >= H && by >= H)) return;
    let iza = 1 / (A[2] * 1000), izb = 1 / (B[2] * 1000);
    // cut to the screen first (Liang-Barsky): a line from behind the camera (a shot at you from behind) projects its
    // near end thousands of pixels off, and sampled whole it would leave only a few scattered pixels on screen
    {
      let t0 = 0, t1 = 1;
      const dx = bx - ax, dy = by - ay;
      for (const [p, q] of [[-dx, ax], [dx, W - 1 - ax], [-dy, ay], [dy, H - 1 - ay]]) {
        if (p === 0) { if (q < 0) return; continue; }
        const r = q / p;
        if (p < 0) { if (r > t1) return; if (r > t0) t0 = r; } else { if (r < t0) return; if (r < t1) t1 = r; }
      }
      const za = iza, zb = izb;
      [ax, ay, bx, by] = [ax + dx * t0, ay + dy * t0, ax + dx * t1, ay + dy * t1];
      [iza, izb] = [za + (zb - za) * t0, za + (zb - za) * t1]; // (1/z runs straight across the screen)
    }
    const n = Math.min(1400, Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)))));
    for (let s = 0; s <= n; s++) {
      const t2 = s / n, x = Math.floor(ax + (bx - ax) * t2), y = Math.floor(ay + (by - ay) * t2);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const k = y * W + x, iz = iza + (izb - iza) * t2;
      if (this.BL) { this.BL.lerp(x, y, iz, c, a); continue; } // (recorded for the card's frame to replay, depth-tested there: render-post.js)
      if (dep[k] > iz) continue; // something nearer is in the way
      const p = col[k];
      col[k] = pack([(p & 255) + (c[0] - (p & 255)) * a, ((p >>> 8) & 255) + (c[1] - ((p >>> 8) & 255)) * a, ((p >>> 16) & 255) + (c[2] - ((p >>> 16) & 255)) * a]);
    }
  }

  /** A world too far to show a disc: a point of light, brighter for bigger, waxing with its phase. */
  speck(b, o, sx, sy, pr, cz) {
    const S = speckOf(b, o, sx, sy, pr, cz);
    if (S) this.speckDraw(S);
  }
  /** A speck (speckOf's record) drawn, behind anything nearer: a star's a white point in its glow, and its glare's place. */
  speckDraw(S) {
    const { x, y, iz } = S, k = y * W + x, R = this.R;
    if (iz <= R.depth[k]) return;
    if (S.star) {
      R.color[k] = pack([255, 255, 255]);
      R.depth[k] = iz;
      this.cloud(S.sx, S.sy, 7, S.c, S.a);
      this.starAt = this.starMark(S, iz);
      return;
    }
    this.add(x, y, S.c, S.a);
    R.depth[k] = Math.max(R.depth[k], S.a > 0.4 ? iz : 0);
  }

  // ───────── the ground, near ─────────
  ground(near, o, air) {
    const uni = this.unifiedGround(near, o, air); // (?terrain=unified: the card's one surface is the ground, gpu-terrain.js, so no rings are worked out or drawn; false here and wherever the flag is off)
    const { body } = near, { cam } = o, R = this.R;
    const rel = v3.sub(cam.p, body.c);
    const eyeB = rotate(rel, body.axis, -body.spin);
    const nb = v3.norm(eyeB);
    // (the mesh's fineness by the height over the GROUND under the eye, not over the sphere: over high ground (a plateau, a range) the sphere is kilometers
    // down, and the grids would be a hundred meters a cell, the ground drawn well off the relief the wheels and the speeder float on)
    const grids = uni ? [] : groundGrids(body, nb, Math.max(0.0005, near.alt - relief(body, nb)));
    const Lb = rotate(v3.norm(v3.mul(body.c, -1)), body.axis, -body.spin);
    const tex = bodyTexture(body.b, this.o.scene.texSeed);
    const [e1, e2, ax] = body.basis;
    const pal = typePalette(body.b);
    const rock = pal.dark || mul(pal.land || pal.base || [120, 110, 100], 0.7);
    const atmo = atmoOf(body), hazeC = atmo ? skyColor(body) : null, dust = atmo ? dustOf(body.b) : 0;
    const hor = Math.sqrt(2 * body.R * Math.max(0.05, near.alt) + 1);
    // into camera space: the camera's axes in the world's own frame, so the vertices needn't turn
    const fB = rotate(cam.f, body.axis, -body.spin), rB = rotate(cam.r, body.axis, -body.spin), uB = rotate(cam.u, body.axis, -body.spin);
    R.look([0, 0, 0], fB, rB, uB);
    // headlights and landing lights, in the same eye-relative meters
    const lamps = (o.lamps || []).map((l) => ({ p: v3.mul(v3.sub(rotate(v3.sub(l.p, body.c), body.axis, -body.spin), eyeB), 1000), d: rotate(l.d, body.axis, -body.spin), range: l.range, k: l.k }));
    let tris = 0;
    // (the graphics card may draw the mesh, the rocks and the plants instead: GraphicsRenderer.groundOnCard, gpu-ground.js; here never)
    const overG = Math.max(0, near.alt - relief(body, nb));
    // (the ball's own aerial perspective, for the card's mesh to meet it at the handoff, aerial-glsl.js: its haze only where its ball has one, a world with seas and air (sphereSetup's seaS); the limb and the air's rim on every world that has them)
    const L0 = atmo ? lookOfAny(body.b) : null, aer = { beta: atmo && body.seas ? hazeBeta(atmo) : 0, skyC: atmo ? skyColor(body) : null, skyA: atmo ? (L0 && L0.skyK != null ? L0.skyK : atmo) : 0, atmo, limb: pal.limb || null, rimC: atmo ? rimColor(body) : null, zE: near.alt * 1000, zG: Math.max(0, relief(body, nb)) * 1000 };
    const gc = uni ? { tris: 0 } : this.groundOnCard({ near, o, air, body, grids, eyeB, nb, fB, rB, uB, Lb, tex, pal, rock, atmo, hazeC, dust, hor, lamps, overG, aer, detail: (mode) => this.detail(body, eyeB, Lb, pal, o, overG, tex, mode) });
    // the ground's grain, close up: laid by the grids' own face coordinates (m), a tile every four cells of each ring, so
    // each nearer, finer ring shows finer grain; all from one origin, snapped to the coarsest tile, so the tiles line up
    // (each triangle takes the tile that puts about two pixels to a texel where it is, so close up, to your feet, the
    // grain keeps getting finer: powers of two meters, from half a meter to its ring's own)
    const grain = grainFor(body.b.type), broad = grainBroad(body.b.type), Rm = body.R * 1000, pow2 = (v) => 2 ** Math.round(Math.log2(v));
    const Tmax = uni ? 1 : pow2(grids[grids.length - 1].g * 4000), u0 = uni ? 0 : Math.floor((grids[0].cu * Rm) / Tmax) * Tmax, w0 = uni ? 0 : Math.floor((grids[0].cv * Rm) / Tmax) * Tmax;
    for (const g of gc ? [] : grids) {
      const n = g.n, P = g.pos;
      const step = g.g / body.R, ringTile = pow2(g.g * 4000), half = CELLS / 2;
      // each cell lays the grain its own way (turned or mirrored by quarter turns, shifted), by the cell's place on the world, so the tile's
      // repeat doesn't line up cell on cell; and a second, broader grain over it, at a scale (3.7 of the tile's) and a turn that fit no whole
      // number of the first's, a different turn for each cell too
      const uvAt = (i, tile, tf) => {
        let u = ((g.cu + ((i % n) - half) * step) * Rm - u0) / tile * GRAIN, v = ((g.cv + (((i / n) | 0) - half) * step) * Rm - w0) / tile * GRAIN;
        if (tf.sw) { const t = u; u = v; v = t; }
        if (tf.fu) u = -u;
        if (tf.fv) v = -v;
        return [u + tf.ou, v + tf.ov];
      };
      const cellTf = (ci, cj) => cellTransform(body, g, ci, cj);
      const vx = new Float64Array(n * n * 3);
      // (the sea, the rivers and the colors of a grid are the same each frame, by how near the eye is (the near rings take more noise): kept with the grid, ground.js groundMemo)
      const M = groundMemo(body, g, near.alt), sea = M.sea, river = M.river;
      for (let i = 0; i < n * n; i++) { vx[i * 3] = (P[i * 3] - eyeB[0]) * 1000; vx[i * 3 + 1] = (P[i * 3 + 1] - eyeB[1]) * 1000; vx[i * 3 + 2] = (P[i * 3 + 2] - eyeB[2]) * 1000; }
      const colorAt = (i) => groundColor(body, tex, g, M, near.alt, i);
      const [hi0, hi1, hj0, hj1] = g.hole || [-1, -1, -1, -1];
      for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
        if (i >= hi0 && i < hi1 && j >= hj0 && j < hj1) continue;
        const a = j * n + i, b = a + 1, c = a + n + 1, d = a + n;
        let tf = null;
        if (sea[a] && sea[b] && sea[c] && sea[d]) continue; // (all water: neither triangle drawn here, no arrays made for them)
        for (const [p, q, s] of [[a, b, c], [a, c, d]]) {
          if (sea[p] && sea[q] && sea[s]) continue; // (all water: the sea's pass draws it)
          const A = [vx[p * 3], vx[p * 3 + 1], vx[p * 3 + 2]], B = [vx[q * 3], vx[q * 3 + 1], vx[q * 3 + 2]], C = [vx[s * 3], vx[s * 3 + 1], vx[s * 3 + 2]];
          if (sea[p] || sea[q] || sea[s]) {
            // the shore: its water's side sunk below the lowest trough, as deep as its dry side stands (so the water
            // meets the land about halfway across)
            const sink = Math.max(6, (Math.max(sea[p] ? 0 : g.h[p], sea[q] ? 0 : g.h[q], sea[s] ? 0 : g.h[s]) || 0) * 1000);
            for (const [V, w] of [[A, p], [B, q], [C, s]]) if (sea[w]) { V[0] -= g.dir[w * 3] * sink; V[1] -= g.dir[w * 3 + 1] * sink; V[2] -= g.dir[w * 3 + 2] * sink; }
          }
          let nn = v3.cross(v3.sub(B, A), v3.sub(C, A));
          const nl = v3.len(nn) || 1;
          nn = v3.mul(nn, 1 / nl);
          if (v3.dot(nn, [g.dir[p * 3], g.dir[p * 3 + 1], g.dir[p * 3 + 2]]) < 0) nn = v3.mul(nn, -1);
          if (v3.dot(nn, A) > 0) continue; // facing away from the eye (the eye is at the origin)
          const lam = v3.dot(nn, Lb);
          const slope = v3.dot(nn, [g.dir[p * 3], g.dir[p * 3 + 1], g.dir[p * 3 + 2]]);
          let cc = mix(mix(colorAt(p), colorAt(q), 0.5), colorAt(s), 0.33);
          if (slope < 0.82) cc = mix(cc, rock, clamp01((0.82 - slope) * 3));
          // scree on the slopes: where it steepens (before the bare rock), loose stones of every tone, each facet its own shade
          if (slope < 0.95 && slope >= 0.82) { tf ??= cellTf(i, j); cc = mul(mix(cc, rock, 0.3), 0.8 + 0.4 * (((tf.ou / 64) + (q === b ? 0 : 0.37)) % 1)); }
          let lit = 0.06 + sunSoft((lam * 1.2 - 0.09) / 1.05); // starlight on the night side (the same ramp as before, eased in at its ends: no corner at the terminator)
          for (const l of lamps) {
            const vx2 = A[0] - l.p[0], vy2 = A[1] - l.p[1], vz2 = A[2] - l.p[2], dl = Math.hypot(vx2, vy2, vz2);
            if (dl > l.range || dl < 0.01) continue;
            const cone = coneFalloff((vx2 * l.d[0] + vy2 * l.d[1] + vz2 * l.d[2]) / dl, 0.3125, 0.9375), face = clamp01(-(vx2 * nn[0] + vy2 * nn[1] + vz2 * nn[2]) / dl + 0.3);
            lit += l.k * rangeFalloff(dl, l.range) * cone * face;
          }
          cc = mul(cc, lit);
          let hz = 0;
          if (atmo) {
            const dist = Math.hypot(A[0], A[1], A[2]) / 1000;
            hz = clamp01(dist / (hor * 1.2)) ** 1.6 * atmo * 0.8 * (air && air.b === body ? Math.max(0.15, air.k / atmo) : 0.4);
            // (the haze glows toward the star where the air scatters its light forward: scatter.js)
            const dA = Math.hypot(A[0], A[1], A[2]) || 1, hk = hazeK(dust, (A[0] * Lb[0] + A[1] * Lb[1] + A[2] * Lb[2]) / dA);
            cc = mix(cc, mul(hazeC, (air && air.b === body ? air.k : 0.5) * hk), hz);
          }
          if (hz < 0.6 && !river[p]) {
            const dm = Math.min(Math.hypot(A[0], A[1], A[2]), Math.hypot(B[0], B[1], B[2]), Math.hypot(C[0], C[1], C[2]));
            const tile = Math.max(0.5, Math.min(ringTile, pow2((2 * GRAIN * Math.max(0.5, dm)) / FOCAL)));
            tf ??= cellTf(i, j);
            R.poly([A, B, C], [uvAt(p, tile, tf), uvAt(q, tile, tf), uvAt(s, tile, tf)], { detail: grain, tint: cc, detail2: broad, d2m: tf.m });
          }
          else R.poly([A, B, C], null, { color: pack(cc) });
          tris++;
        }
      }
    }
    this.stats.groundTris = gc ? gc.tris : tris;
    // (close detail by the height over the ground under the eye: over high ground the sphere is kilometers further down; where the card drew the rocks and the plants, the herds alone)
    // (the unified surface has no rings for the card's ground to draw its rocks and plants with: they go to it on their own, render-post.js scatterOnCard)
    if (uni && overG < 3) this.scatterOnCard({ near, o, air, body, eyeB, nb, fB, rB, uB, Lb, tex, pal, atmo, hazeC, dust, hor, lamps, overG, aer, detail: (mode) => this.detail(body, eyeB, Lb, pal, o, overG, tex, mode) });
    if (overG < 3) this.detail(body, eyeB, Lb, pal, o, overG, tex, gc ? { herds: true } : undefined);
    R.look([0, 0, 0], cam.f, cam.r, cam.u);
    // Nyxar's lakes and Kelvaris's sea ice and leads: the card's own pass over the ground (gpu-lakes.js), before anything stands on it; here never
    if (isLakeWorld(body)) this.lakesOnCard(R, { body, eyeB, fB, rB, uB, Lb, mt: this.o.scene.mt ?? o.t ?? 0, sky: atmo ? skyColor(body) : null, hazeC, hor, atmo }, o);
    // the sea, wherever the land's mesh left the water to it (sea-draw.js)
    if (body.seas || this.cloudWorld(body, tex, atmo, o)) {
      const t1 = performance.now(), c = o.craft, L0 = lookOfAny(body.b);
      const vel = c && c.fr && c.fr.kind === 'spin' && c.fr.id === body.id && c.v ? v3.len(c.v) * 1000 : 0;
      this.seaPass ??= new SeaPass();
      const sf = {
        body, eyeB, fB, rB, uB, Lb, mt: this.o.scene.mt ?? o.t ?? 0, tex, atmo, hazeC, hor, air, vel, ax,
        skyC: skyColor(body), skyA: atmo ? (L0 && L0.skyK != null ? L0.skyK : atmo) : 0, airD: atmo ? airDepth(body) : 100,
        lamps, limb: pal.limb, rimC: atmo ? rimColor(body) : null, cloudOff: cloudOffOf(body, this.o.scene.mt ?? o.t ?? 0), CC: tex.cloudC || CLOUD_C, seed: body.seed % 977, seaK: seaKOf(body),
        seaD: !uni && grids.length > 0 ? seaDistance(body, grids, eyeB, near.alt) : 0, // (how far the nearest sea is (km): the card's wind sea is worked out less often for far water, gpu-sea-draw.js)
      };
      // (a world with clouds and air and no sea: the card's cloud volume alone, gpu-cloud3d.js; nothing to draw here)
      if (!body.seas) this.cloudsOnCard(R, sf, o);
      // (the graphics card may draw it instead: GraphicsRenderer.seaOnCard, gpu-sea.js; here never)
      else if (this.seaOnCard(R, sf, o)) this.stats.sea = since(t1);
      else { this.seaBefore(); this.seaPass.draw(R, sf); this.stats.sea = since(t1); this.stats.seaPass = this.seaPass.stats; this.seaSun = this.seaPass.sunShare; }
    }
  }
  /** What the processor's sea pass is about to read (the picture drawn so far): nothing to do here; the card's frame is brought back first in render-post.js. */
  seaBefore() {}
  /** Whether the graphics card draws the near ground this frame, after the world's ball instead of before it (gpu-ground.js): false here. */
  groundLate() { return false; }
  /** The card's unified terrain (gpu-terrain.js, ?terrain=unified) drew this world's surface, ball and ground in one: false here, so ground() draws as ever. */
  unifiedGround() { return false; }
  /** The rocks and plants on the unified surface, drawn by the card: nothing here (render-post.js). */
  scatterOnCard() {}
  /** The near ground on the graphics card (its rings, rocks and plants: gpu-ground.js): false here (the processor's ground() draws it); render-post.js's renderer draws it there where it can, and returns { tris }. */
  groundOnCard() { return false; }
  /** Whether a world with no sea has clouds in an air for the card's cloud volume to draw (gpu-cloud3d.js): false here (the processor draws no clouds below the ball's handoff). */
  cloudWorld() { return false; }
  /** The card's cloud volume over a world with no sea: false here; render-post.js's renderer draws it there where it can. */
  cloudsOnCard() { return false; }
  /** The lakes and leads of the hand-made cold worlds (gpu-lakes.js): the card's alone, nothing here. */
  lakesOnCard() { return false; }
  /** The near sea on the graphics card: false here (the processor's SeaPass draws it); render-post.js's renderer draws it there where it can. */
  seaOnCard() { return false; }
  /** The underwater view (gpu-under.js): the card's alone, nothing here. */
  underOver() {}

  /**
   * Close to the ground: boulders and stones, and on a living world plants and grazing herds, scattered on
   * the real relief, fixed to the world, so how near you are and how fast you move reads. On a latitude and
   * longitude grid from the world's seed, each cell's things found once and kept.
   */
  detail(body, eyeB, Lb, pal, o, alt, tex, mode) {
    // (mode: undefined, the processor draws it all; { sink }, the rocks and plants are only noted, for the card to draw (gpu-ground.js), the herds left; { herds: true }, the herds alone)
    const sink = mode && mode.sink;
    // the world's own map, to keep things off its seas
    const [e1, e2, ax] = body.basis;
    const wet = (d) => {
      if (isLakeWorld(body)) return lakeWet(body, d) || iceMarginM(body, d) < Infinity; // (nothing stands in a lake or a lead, nor grows on the sea ice)
      if (body.b.type === 'water_world') return true; // (one ocean: no rocks, plants or herds on it)
      if (body.b.type !== 'earth_like' || !tex) return false;
      const lat = Math.asin(Math.max(-1, Math.min(1, v3.dot(d, ax)))), lon = Math.atan2(v3.dot(d, e2), v3.dot(d, e1));
      let fu = ((lon / TAU) * TEX_W) % TEX_W; if (fu < 0) fu += TEX_W;
      const fv = Math.max(0, Math.min(TEX_H - 1, Math.round((lat / Math.PI + 0.5) * (TEX_H - 1)))), k = (fv * TEX_W + (fu | 0)) * 3;
      if (tex.sea) return tex.sea[k / 3] === 1; // (a map's own sea mask, as wetAt reads it: Earth's pack ice is sea)
      return tex.data[k + 2] > tex.data[k] * 1.6 && tex.data[k + 2] > tex.data[k + 1] * 1.08;
    };
    const R = this.R, R0 = body.R, eyeN = v3.norm(eyeB), ll = latLon(body, eyeN), t = o.t || 0;
    const type = body.b.type, life = type === 'earth_like' || !!(body.b.signals && body.b.signals.bio > 0 && body.atmosphere);
    const stony = { rocky: 1, high_metal: 1, metal_rich: 1.1, icy: 0.6, ammonia: 0.5, earth_like: 0.35 }[type] ?? 0.7;
    const rockC = mix(pal.dark || mul(pal.land || pal.base || [120, 110, 100], 0.75), [62, 56, 50], 0.45), plantC = [[38, 84, 36], [58, 98, 34], [34, 70, 48], [92, 110, 40]];
    const layers = [['boulder', 40, 700, 0.32 * stony], ['stone', 7, 70, 0.45 * stony]];
    if (life) layers.push(['plant', 7, 170, 0.6], ['herd', 110, 520, 0.22]);
    // (a world with animals of its own, herds.js, is not a garden: no green trees on Kelvaris's ice. Nor on Nyxar, 92 K under methane: none there until it has native forms)
    if (life && (herdSpeciesOf(body).length || body.b.authored === 'nyxar')) { const pi = layers.findIndex((l) => l[0] === 'plant'); if (pi >= 0) layers.splice(pi, 1); }
    const rockGrain = grainRock(type);
    const v2 = versionOf(body) >= TERRAIN_V2;
    if (v2) { layers.push(['outcrop', 60, 1500, 0]); if (sink) layers.push(['pebble', 2.5, 32, 0]); } // (stage 3, scatter.js: outcrops on steep ground, felt, so the processor draws them too; pebbles the card's only)
    const bodyKey = `${(this.o && this.o.scene && this.o.scene.sys.id) || ''}:${body.id}${v2 ? ':v2' : ''}`;
    if (!this.detailCache || this.detailCache.body !== bodyKey) this.detailCache = { body: bodyKey, cells: new Map(), wins: [], scatter: {} };
    const cache = this.detailCache.cells, seed = body.seed || 1;
    this.detailCache.warmUntil = performance.now() + DETAIL_WARM.ms; // (the frame's time for the cells worked out ahead, all layers together: warmCells)
    const face = (pts, c) => { const nn = v3.norm(v3.cross(v3.sub(pts[1], pts[0]), v3.sub(pts[2], pts[0]))); const lam = Math.abs(v3.dot(nn, Lb)); R.poly(pts, null, { color: pack(mul(c, 0.12 + 0.95 * lam)) }); };
    let drawn = 0;
    const cityFlats = (body.flats || []).filter((fl) => fl.city);
    if (this.herdSink && !this.herdSink.frame) { const o2 = (v) => rotate(v, body.axis, -body.spin), cm = o.cam; this.herdSink.frame = { f: o2(cm.f), r: o2(cm.r), u: o2(cm.u), L: Lb }; this.herdSink.t = t; } // (the camera's axes and the star's direction in the ground's frame, which the herds' places are in)
    // (the herds by species, herds.js: the card's alone, where it takes the herds; such a world has none of the plain beasts there)
    const kin = this.herdSink && !sink && herdSpeciesOf(body).length > 0;
    if (kin) this.herdSink.kin = (this.herds || (this.herds = new Herds())).frame(body, eyeB, t, threatsOf(body, o, eyeB), bodyKey), this.herdSink.eye = eyeB;
    layers.forEach(([kind, cellM, reach, dens], li) => {
      if (mode && ((mode.herds && kind !== 'herd') || (sink && kind === 'herd'))) return;
      if (kind === 'herd' && kin) return;
      if (kind === 'plant' && !sink) floraShown(false); // (the processor's blades and cones: nothing of the flora is solid, flora-collide.js)
      const dth = cellM / 1000 / R0, nCell = Math.ceil(reach / cellM);
      // (the layer's cells: what stands in each, worked out once and kept; version 1's grid)
      const cellOf = (i, j) => {
        // (the cell's dice first: most cells hold nothing, and that needs no key or lookup; only a cell that holds something is kept, the same items as before)
        if (!(hash(i, j, seed + li * 977) < dens)) return null;
        const key = `${li}:${i}:${j}`;
        let it = cache.get(key);
        if (it === undefined) {
          const la = (i + hash(i, j, seed + 11)) * dth, lo = (j + hash(i, j, seed + 12)) * (dth / Math.max(0.15, Math.cos((i + 0.5) * dth))), nn = atLatLon(body, la, lo);
          if (wet(nn)) { cache.set(key, null); return null; } // nothing stands in the sea
          if (cityFlats.some((fl) => Math.acos(Math.min(1, v3.dot(nn, fl.n))) * R0 < fl.r)) { cache.set(key, null); return null; } // nor in a city (its streets and blocks)
          const G = v3.mul(nn, R0 + relief(body, nn));
          const { east, north } = rockFrame(body, nn); // (the touch's own frame, pole-safe: world3d.js rockFrame)
          it = { G, nn, east, north, h1: hash(i, j, seed + 13), h2: hash(i, j, seed + 14), h3: hash(i, j, seed + 15) };
          cache.set(key, it);
          if (cache.size > 12000) cache.delete(cache.keys().next().value);
        }
        return it;
      };
      if (alt * 1000 > reach * 1.4) { // too high up to see these
        // (coming down toward them: the window's cells worked out ahead, a slice a frame, so the frame the layer comes into reach finds them made, not a thousand of the ground's heights at once)
        if (!v2 && alt * 1000 < reach * 1.4 * DETAIL_WARM.k) warmCells(this.detailCache, li, ll, dth, nCell, cellOf);
        return;
      }
      // (one thing of the layer, drawn or noted: a rock, a plant, a herd; i, j its cell on version 1's grid)
      const one = (it, i, j) => {
      const rel = v3.mul(v3.sub(it.G, eyeB), 1000), dist = v3.len(rel);
      if (dist > reach) return;
      // (drawn by the processor, a thing under half a pixel across would put nothing in the picture (its triangles cover no pixel's middle): left out, which is most of a small picture's tufts and stones)
      if (!sink && kind !== 'herd' && FOCAL * (kind === 'plant' ? (it.h2 > 0.8 ? 3 + it.h1 * 5 : 0.5 + it.h1 * 1.6) : it.rock && it.rock.lift !== undefined ? 2 * it.rock.s0 : kind === 'boulder' ? 2 * (2 + it.h1 * it.h1 * 9) : 2 * (0.2 + it.h1 * 0.6)) < dist * 0.45) return;
      const at = (a, b, c) => v3.add(rel, v3.add(v3.add(v3.mul(it.east, a), v3.mul(it.north, b)), v3.mul(it.nn, c)));
      drawn++;
      if (kind === 'boulder' || kind === 'stone' || kind === 'outcrop' || kind === 'pebble') { // (outcrop, pebble: stage 3's, scatter.js)
        // a faceted lump (rocks.js: the same facets the wheels and the landing gear stand on): its feet sunk, its shoulders near, its crown;
        // each facet shaded by the light on it and tinted its own way, a grain of rock laid on near ones; from afar, just the feet and the crown
        const rk0 = it.rock || (it.rock = rockOf(kind, i, j, seed)), rk = sink ? rk0 : rk0.cpu || rk0, near = dist < (ROCK_NEAR[kind] ?? 200), tris = near ? rk.hi : rk.lo, off = near ? 0 : rk.hi.length; // (a stage 3 pool rock: the processor keeps a few facets, rk0.cpu; the card draws the pool's own)
        const dryC = dryRock(body, it), base = mix(mix(rockC, dryC || mul(pal.land || pal.base || [120, 110, 100], 0.95), dryC ? 0.9 : 0.75), it.h3 > 0.5 ? [92, 76, 64] : [70, 74, 82], 0.1 + 0.2 * it.h1), c0 = mul(base, 0.85 + it.h2 * 0.5);
        // (the card's seamless look: a rock grows out of the ground over the last quarter of its reach instead of standing there at once, and its shape morphs to the far one over the last third of its near range)
        if (sink) { const sm = o.post && o.post.seamless, sc = sm ? 1 - smooth01((dist / reach - 0.75) / 0.25) : 1, w = sm ? 1 - smooth01((dist / ROCK_NEAR[kind] - 0.65) / 0.35) : near ? 1 : 0; sink.rocks.push({ key: it._sk ??= (it.id ? `${seed}:${it.id}` : `${kind}:${seed}:${i}:${j}`), it, rk, rel, near: near && w > 0, w, sc, c0, tile: Math.min(3, Math.max(0.5, rk.s0 * 0.4)) }); return; }
        const L = rk.verts, V = new Array(L.length), vt = (q) => V[q] || (V[q] = at(L[q][0], L[q][1], L[q][2])), tile = Math.min(3, Math.max(0.5, rk.s0 * 0.4));
        const mid = at(0, 0, rk.peak * 0.3), landC = mul(pal.land || pal.base || [120, 110, 100], 0.9);
        for (let f = 0; f < tris.length; f++) {
          const [a, b, c] = tris[f], A = vt(a), B = vt(b), C = vt(c);
          let nx = (B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]), nz = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
          const il = 1 / (Math.hypot(nx, ny, nz) || 1);
          nx *= il; ny *= il; nz *= il;
          // outward: away from the rock's middle
          if (nx * ((A[0] + B[0] + C[0]) / 3 - mid[0]) + ny * ((A[1] + B[1] + C[1]) / 3 - mid[1]) + nz * ((A[2] + B[2] + C[2]) / 3 - mid[2]) < 0) { nx = -nx; ny = -ny; nz = -nz; }
          if (nx * A[0] + ny * A[1] + nz * A[2] > 0) continue; // (turned from the eye: the eye is at the origin)
          const lam = nx * Lb[0] + ny * Lb[1] + nz * Lb[2], up = nx * it.nn[0] + ny * it.nn[1] + nz * it.nn[2], tn = rk.tint[off + f];
          // (dust settled on what faces up)
          const cf = mix([c0[0] * tn[0], c0[1] * tn[1], c0[2] * tn[2]], landC, clamp01(up - 0.35) * 0.35);
          const col = mul(cf, 0.18 + 0.95 * sunSoft((lam * 1.2 - 0.09) / 1.05) + 0.1 * clamp01(up));
          if (near) {
            // the facet's own grain: laid by the two axes its plane lies nearest, a tile to the rock's size
            const lx = nx * it.east[0] + ny * it.east[1] + nz * it.east[2], ly = nx * it.north[0] + ny * it.north[1] + nz * it.north[2], ax = Math.abs(lx), ay = Math.abs(ly), az = Math.abs(up);
            const d = ax > ay ? (ax > az ? 0 : 2) : (ay > az ? 1 : 2), pa = d === 0 ? 1 : 0, pb = d === 2 ? 1 : 2, S = GRAIN / tile, o1 = it.h2 * 64, o2 = it.h1 * 64;
            R.poly([A, B, C], [[L[a][pa] * S + o1, L[a][pb] * S + o2], [L[b][pa] * S + o1, L[b][pb] * S + o2], [L[c][pa] * S + o1, L[c][pb] * S + o2]], { detail: rockGrain, tint: col });
          } else R.poly([A, B, C], null, { color: pack(col) });
        }
      } else if (kind === 'plant') {
        // a tuft, a shrub or a small tree: two crossed blades, a crown on the biggest
        const tree = it.h2 > 0.8, s0 = tree ? 3 + it.h1 * 5 : 0.5 + it.h1 * 1.6, c = plantC[Math.floor(it.h3 * plantC.length)], a = it.h2 * 3;
        if (sink) { sink.plants.push({ rel, east: it.east, north: it.north, nn: it.nn, s0: o.post && o.post.seamless ? s0 * (1 - smooth01((dist / reach - 0.75) / 0.25)) : s0, c, tree, a, it, dist }); return; } // (seamless: grown out of the ground at the last of its reach; it and dist: the flora's, gpu-flora.js)
        for (const b of [a, a + Math.PI / 2]) face([at(Math.cos(b) * s0 * 0.4, Math.sin(b) * s0 * 0.4, 0), at(-Math.cos(b) * s0 * 0.4, -Math.sin(b) * s0 * 0.4, 0), at(0, 0, s0)], c);
        if (tree) for (let k = 0; k < 3; k++) { const b = (k * 2 * Math.PI) / 3; face([at(0, 0, s0 * 1.3), at(Math.cos(b) * s0 * 0.5, Math.sin(b) * s0 * 0.5, s0 * 0.75), at(Math.cos(b + 2.1) * s0 * 0.5, Math.sin(b + 2.1) * s0 * 0.5, s0 * 0.75)], mul(c, 0.8)); }
      } else {
        // (GPU stage 5g: the card draws the beasts, each an instance of the models' pass: the herd's place and frame are noted for it (render-post.js herdsOnCard), the rest is its)
        if (this.herdSink) { this.herdSink.herds.push({ rel, east: it.east, north: it.north, nn: it.nn, h1: it.h1, h2: it.h2, h3: it.h3 }); return; }
        // a herd grazing, each beast wandering slowly round the herd's ground, legs going
        const n = 3 + Math.floor(it.h1 * 5), hide = [[120, 90, 60], [150, 140, 120], [80, 70, 60], [170, 120, 70]][Math.floor(it.h2 * 4)];
        for (let b = 0; b < n; b++) {
          const ph = t * 0.04 + b * 1.7 + it.h3 * 6, r0 = 6 + b * 3, cx = Math.cos(ph) * r0, cy = Math.sin(ph) * r0, hd = ph + Math.PI / 2, ca = Math.cos(hd), sa = Math.sin(hd);
          const P = (fx, fy, fz) => at(cx + ca * fx - sa * fy, cy + sa * fx + ca * fy, fz);
          const L = 1.4, Wd = 0.55, Hb = 1.6, Ht = 0.8;
          // the body: its top and sides; the head ahead of it; four legs swinging
          face([P(-L, -Wd, Hb), P(L, -Wd, Hb), P(L, Wd, Hb)], hide); face([P(-L, -Wd, Hb), P(L, Wd, Hb), P(-L, Wd, Hb)], hide);
          face([P(-L, -Wd, Ht), P(L, -Wd, Ht), P(L, -Wd, Hb)], mul(hide, 0.8)); face([P(-L, -Wd, Ht), P(L, -Wd, Hb), P(-L, -Wd, Hb)], mul(hide, 0.8));
          face([P(-L, Wd, Ht), P(L, Wd, Ht), P(L, Wd, Hb)], mul(hide, 0.8)); face([P(-L, Wd, Ht), P(L, Wd, Hb), P(-L, Wd, Hb)], mul(hide, 0.8));
          face([P(L, -0.18, Hb + 0.15), P(L + 0.55, 0, Hb), P(L, 0.18, Hb + 0.15)], mul(hide, 0.9)); face([P(L, -0.18, Hb - 0.2), P(L + 0.55, 0, Hb), P(L, 0.18, Hb - 0.2)], mul(hide, 0.7));
          const sw = Math.sin(t * 3 + b) * 0.25;
          for (const [lx, ly, k] of [[0.7, 0.25, 1], [0.7, -0.25, -1], [-0.7, 0.25, -1], [-0.7, -0.25, 1]]) face([P(lx, ly, Ht), P(lx + 0.1, ly, Ht), P(lx + sw * k, ly, 0)], mul(hide, 0.6));
        }
      }
      };
      // (version 2: rocks, stones and plants on the cube-face lattice, scatter.js; the herds keep their grid)
      if (v2 && kind !== 'herd') { if (hasScatter(body) && scatterLayer(kind).dens(body) > 0) for (const it of scatterWindow(this.detailCache.scatter, body, scatterLayer(kind), eyeN, reach)) one(it); return; }
      const i0 = Math.floor(ll.lat / dth);
      // (the cells of the layer's window that hold something, kept while the eye stays within a few cells of where they were gathered: a frame then walks only those, not a string key a cell of the whole square)
      const win = detailWindow(this.detailCache, li, ll, dth, nCell, cellOf);
      for (let i = i0 - nCell; i <= i0 + nCell; i++) {
        const row = win.rows[i - win.i0], dph = row.dph, j0 = Math.floor(ll.lon / dph), m = Math.ceil(nCell * dth / dph) + 1, jlo = j0 - m, jhi = j0 + m;
        for (let q = row.start(jlo); q < row.js.length; q++) {
          const j = row.js[q];
          if (j > jhi) break;
          one(row.its[q], i, j);
        }
      }
    });
    this.stats.detail = (mode && mode.herds ? this.stats.detail || 0 : 0) + drawn;
  }

  // ───────── the station ─────────
  station(o, st = o.scene.station) {
    const { cam, t } = o, R = this.R;
    const fr = stationFrame(st, t);
    const d = v3.sub(cam.p, fr.c), dist = v3.len(d);
    if (dist > 90) {
      // a speck, its beacon blinking
      const z = -v3.dot(d, cam.f);
      if (z <= 0) return;
      const x = Math.floor(W / 2 + (FOCAL * -v3.dot(d, cam.r)) / z), y = Math.floor(H / 2 - (FOCAL * -v3.dot(d, cam.u)) / z);
      if (x < 0 || y < 0 || x >= W || y >= H || R.depth[y * W + x] > 1 / (z * 1000)) return;
      // (in a giant's air, its depth too: fogged by the air before it, not by all of it)
      const iz = 1 / (z * 1000), air = !!this.airFrame;
      if (this.PT) { const rel = v3.mul(d, -1000); this.PT.dot(rel, [210, 214, 222]); if (Math.sin(t * 3) > 0.5) this.PT.dot(rel, [120, 255, 150], 1, 0); return; } // (GPU stage 5g: the speck and its blinking neighbor, points of light in the world)
      R.color[y * W + x] = pack([210, 214, 222]); if (air) R.depth[y * W + x] = iz;
      if (Math.sin(t * 3) > 0.5 && x + 1 < W && R.depth[y * W + x + 1] <= iz) { R.color[y * W + x + 1] = pack([120, 255, 150]); if (air) R.depth[y * W + x + 1] = iz; }
      return;
    }
    const q = [v3.dot(d, fr.f) * 1000, v3.dot(d, fr.r) * 1000, v3.dot(d, fr.u) * 1000];
    const loc = (v) => [v3.dot(v, fr.f), v3.dot(v, fr.r), v3.dot(v, fr.u)];
    R.look(q, loc(cam.f), loc(cam.r), loc(cam.u));
    const L = loc(v3.norm(v3.mul(fr.c, -1)));
    const inside = inDrum(q, 4); // (the drum's octagon: a box round it would count you inside beside its diagonal faces, and draw the hangar there instead of the hull)
    const front = q[0] > STATION.L / 2;
    const blink = softOn(Math.sin(t * 4), -0.2, 0.2);
    const TX = stationTextures();
    for (const p of stationMesh(st.type)) {
      if (p.extra) { if (inside) continue; } // what its kind built round the drum: from outside only
      else if (p.both) { if (!inside && !front) continue; } // the tunnel: from inside, and through the slot
      else if (p.inner) { if (!inside && !front) continue; } // the inside shows only through the slot
      else if (inside) continue;
      if (p.n && (q[0] - p.pts[0][0]) * p.n[0] + (q[1] - p.pts[0][1]) * p.n[1] + (q[2] - p.pts[0][2]) * p.n[2] <= 0) continue;
      let c, k = 1;
      if (p.kind === 'lamp') c = lampColor(p, t, o.pad);
      else if (p.kind === 'ext') { k = (p.pts[0][0] > STATION.L / 2 - 1 ? LIGHT.stationFront : LIGHT.stationSide) + LIGHT.stationFlood * Math.max(0, v3.dot(p.n || [1, 0, 0], L)); c = mul(p.c, k); } // the front face floodlit round the slot
      else if (p.kind === 'glass') c = mul(p.c, LIGHT.stationGlass);
      else {
        // the hangar's own floodlights: every face of it a floor (pads all round), the end walls a shade darker
        const nx = p.n ? Math.abs(p.n[0]) : 0;
        k = nx > LIGHT.hangarWallNx ? LIGHT.hangarWall : LIGHT.hangarFloor;
        c = mul(p.c, k);
        if (p.tag === 'padring' && o.pad === p.pad) c = mix(LIGHT.padOff, LIGHT.padOn, blink);
      }
      if (p.tex) {
        // plating, laid on in meters: the size of texture for how far off it is, so it reads near and holds still far
        const levels = TX[p.tex], d = Math.max(1, Math.hypot(q[0] - p.cen[0], q[1] - p.cen[1], q[2] - p.cen[2]) - p.rad * 0.5);
        const lvl = Math.max(0, Math.min(levels.length - 1, Math.floor(Math.log2(d / (FOCAL * TEX_M[p.tex])))));
        const f = 1 / (1 << lvl);
        R.poly(p.pts, lvl ? p.uvs.map((uv) => [uv[0] * f, uv[1] * f]) : p.uvs, { tex: levels[lvl], shade: Math.min(LIGHT.texMax, p.tone * k) });
      } else R.poly(p.pts, null, { color: pack(c) });
    }
    R.look([0, 0, 0], cam.f, cam.r, cam.u);
  }

  // ───────── the craft ─────────
  /** The processor's models of a race's handed-over track (o.track.cpu()), made once for a frame. */
  trackModels(o) {
    if (!o.track || !o.track.cpu) return [];
    if (this.trackFor !== o.track) { this.trackFor = o.track; this.trackList = o.track.cpu(); }
    return this.trackList;
  }
  model(m, o) {
    const { cam, t } = o, R = this.R;
    const d = v3.mul(v3.sub(cam.p, m.p), 1000), dm = v3.len(d);
    if (m.flash > 0) this.flashes.push({ p: m.p, k: m.flash });
    if (m.mesh === 'settler' && dm > 1500) return;
    if (m.bt && m.bt.eye === 'cab') return;
    if (m.mesh === 'glb') return; // (a set of .glb files is the card's alone: src/models/glb/) // (the eye in the Trailglass Beetle's cabin: the card draws the cabin round it; the old hand-coded rover is not drawn round the camera)
    let dotA = null;
    if (m.mesh === 'fauna' && !m.whole) {
      // (lost in the haze past a few km, each kind its own reach: coming out of it over the last part, going back in;
      // and while it's less than four pixels across, a dot as faint as it's small, so it grows out of nothing
      // rather than winking in when its shape first covers a pixel)
      const a = faunaFade(m.sp, dm / 1000), z = -v3.dot(d, cam.f), px = z > 0 ? (FOCAL * SPECIES[m.sp].size) / z : Infinity;
      // (a kind with a light of its own, the Knockbell's green nodes: seen by it in the dark, farther than its body)
      const ga = faunaGlowFade(m.sp, dm / 1000);
      if (ga > 0 && z > 0) this.faunaGlow(m, d, cam, t, ga, px);
      if (a <= 0) return;
      if (px < 4) dotA = a * (px / 4) * (px / 4); // (to 4 px: a shape a few pixels across covers too few of them to hold steady)
      else if (a < 1) { this.faded(m, o, a); return; }
    }
    if (m.mesh === 'speck') {
      // a speck too small to be a shape (an Aero-glint): one pixel, faint, flashing bright as it catches the light
      if (dm > 1600) return;
      const z = -v3.dot(d, cam.f);
      if (z <= 0.3) return;
      const x = Math.floor(W / 2 + (FOCAL * -v3.dot(d, cam.r)) / z), y = Math.floor(H / 2 - (FOCAL * -v3.dot(d, cam.u)) / z);
      if (x < 0 || y < 0 || x >= W || y >= H || (!this.BL && this.R.depth[y * W + x] > 1 / z)) return; // (in the card's frame the raster has no depth: the card tests it, BL below)
      const i = y * W + x, near = clamp01(1 - dm / 1600), a = Math.min(1, (0.25 + 0.75 * (m.glint || 0)) * (0.35 + 0.65 * near)) * faunaFade('glint', dm / 1000); // (and fading out at the last)
      const c = m.glint > 0.2 ? [255, 250, 225] : [170, 180, 190];
      // (in a giant's air, laid on once the air is: over what's seen past it, fogged by the air before it, airOver)
      if (this.airFrame) { this.airDots.push({ k: i, x, y, z, c, a }); return; }
      if (this.PT) { this.PT.mix(v3.mul(d, -1), c, a); return; } // (a place in the world: the card projects it and tests the depth, GPU stage 5g)
      if (this.BL) { this.BL.lerp(x, y, 1 / z, c, a); return; } // (recorded for the card's frame: laid over by depth there, render-post.js)
      const q = this.R.color[i], was = [q & 255, (q >>> 8) & 255, (q >>> 16) & 255];
      this.R.color[i] = pack(mix(was, c, a));
      return;
    } // a figure in a suit: nothing at all from any way off
    if (dm > (m.mesh === 'base' || m.mesh === 'oceanbase' ? 150000 : m.mesh === 'bastion' ? 400000 : m.mesh === 'aerostat' ? 600000 : 40000)) {
      // too far to see its shape: a point of light, if it's near enough to catch the eye
      if (m.mesh === 'base' || m.mesh === 'oceanbase' || m.mesh === 'bastion' || dm > 3e9) return;
      if (m.mesh === 'aerostat' && dm > 3e7) return;
      if (occluder(o.scene, cam.p, m.p)) return; // (a point of light behind a world: hidden)
      const z = -v3.dot(d, cam.f);
      if (z <= 0) return;
      const x = Math.floor(W / 2 + (FOCAL * -v3.dot(d, cam.r)) / z), y = Math.floor(H / 2 - (FOCAL * -v3.dot(d, cam.u)) / z);
      if (x < 0 || y < 0 || x >= W || y >= H || this.R.depth[y * W + x] > 1 / z) return;
      const pc = m.sc ? [170, 200, 255] : m.mesh === 'charon' ? mul([150, 132, 112], clamp01(0.5 + 40000 / dm)) : mul([220, 220, 230], clamp01(0.4 + 40000 / dm)); // (the Charon, dark: a dim, warm point)
      if (this.PT) { this.PT.dot(v3.mul(d, -1), pc); return; } // (GPU stage 5g: a point of light in the world, the card gives it its pixel and its depth)
      this.R.color[y * W + x] = pack(pc);
      if (this.airFrame || this.inLayer) this.R.depth[y * W + x] = 1 / z; // (in a giant's air, its own distance: fogged by the air before it, not by all of it; in the GPU frame's layer, so the card lays it in by depth)
      return;
    }
    const loc = (v) => [v3.dot(v, m.f), v3.dot(v, m.r), v3.dot(v, m.u)];
    const q = loc(d);
    R.look(q, loc(cam.f), loc(cam.r), loc(cam.u));
    const inHangar = m.fr && m.fr.kind === 'station';
    const L = inHangar ? loc(stationFrame(o.scene.station, t).u) : loc(v3.norm(v3.mul(m.p, -1)));
    let sun = m.sun ?? (m.dark ? LIGHT.sunDark : 1), amb = m.amb != null ? m.amb : inHangar ? LIGHT.ambHangar : LIGHT.ambSpace, top = 0, U = L, env = 1;
    // in a giant's air, lit as the air round it is (haze.js lightAt): the star's straight light as much of it as gets
    // through the cloud overhead (all of it in the clear air over the decks), and under the decks the light scattered
    // round in them, brighter from above (the deck's underside glowing over it), so it's still a shape in the gloom
    const AF = !inHangar && this.airFrame;
    if (AF) {
      const pc = v3.sub(m.p, AF.b.c), E = AF.A.lightAt(v3.dot(pc, AF.T0), v3.dot(pc, AF.T1), v3.dot(pc, AF.T2), dm / 1000);
      const sunF = Math.min(1, E.sunT / 0.8);
      sun *= sunF;
      if (m.amb == null) {
        const dif = Math.min(0.6, (0.3 * E.light[0] + 0.5 * E.light[1] + 0.2 * E.light[2]) / 160) * clamp01((E.sig - 0.002) / 0.02);
        amb = Math.max(amb * Math.max(0.5, sunF), 0.6 * dif); top = 0.5 * dif * (1 - sunF); U = loc(v3.norm(pc)); // (never quite black: at night, half its usual)
        env = Math.max(0.3, sunF, dif / 0.6); // (what glass gives back of what's round it)
      }
    }
    if (dotA != null) { this.faunaDot(m, d, cam, mul(meshColor(m.sp), amb + (1 - amb) * 0.5 * sun + top * 0.5), dotA); R.look([0, 0, 0], cam.f, cam.r, cam.u); return; }
    // the gear: as the craft has it (yours, by its pose); another's, down in a station and on the ground, up in flight
    const gearDown = m.gearDown !== undefined ? !!m.gearDown : m.pose && m.pose.gear !== undefined ? !!m.pose.gear : !!((m.fr && m.fr.kind === 'station') || m.landed);
    if (m.mesh === 'ship') {
      const M = shipModel();
      if (M) for (const tr of M.tris) {
        if (tr.kind === 'gear' && !gearDown) continue;
        if (!tr.noCull && (q[0] - tr.m[0]) * tr.n[0] + (q[1] - tr.m[1]) * tr.n[1] + (q[2] - tr.m[2]) * tr.n[2] <= 0) continue;
        const lam = Math.max(0, tr.n[0] * L[0] + tr.n[1] * L[1] + tr.n[2] * L[2]) * sun * (1 - amb) + amb + (top && top * Math.max(0, tr.n[0] * U[0] + tr.n[1] * U[1] + tr.n[2] * U[2]));
        let c;
        if (tr.kind === 'window') c = LIGHT.windowC;
        else if (tr.kind === 'glass') c = mix(LIGHT.glassDark, LIGHT.glassLit, lam * 0.5);
        else if (tr.kind === 'nozzle') c = m.thrust > LIGHT.nozzleOn ? mix(mul(tr.color, LIGHT.nozzleCold), LIGHT.nozzleHot, Math.min(1, m.thrust)) : mul(tr.color, lam);
        else c = mul(tr.color, lam);
        R.poly([tr.a, tr.b, tr.c], null, { color: pack(c) });
      }
    } else {
      const mesh = modelMeshOf(m);
      const blink = softOn(Math.sin(t * 4), -0.2, 0.2);
      // a built hull (src/ships/): its moving parts where they stand, its texels close up
      const HB = hullOf(m.mesh === 'npc' && m.cls ? m.cls.id : m.mesh), poses = {}, close = dm < LIGHT.closeM;
      const wheelPoses = new Map(), swivels = {}, skids = {};
      for (const p0 of mesh) {
        if (p0.gear && !gearDown) continue;
        const fineAt = m.mesh === 'aerostat' ? 10000 : m.mesh === 'bastion' ? 6000 : 4000;
        if (p0.fine && dm > fineAt) continue; // (its small parts: only near)
        if (p0.tag === 'far' && dm <= fineAt) continue; // (and what stands in for them from afar)
        let p = p0;
        if (p0.wheel && (m.wheelRoll || m.wheelSteer)) {
          const { center, steer, dx, side, halfTrack, L } = p0.wheel;
          if (!wheelPoses.has(center)) {
            // (all six steered from the one curvature: front and rear opposite, the middle straight, the inside more)
            const spin = m.wheelRoll || 0, heading = dx != null ? wheelAngle(m.wheelSteer || 0, dx, side, halfTrack, L) : steer ? (m.wheelSteer || 0) : 0;
            const pose = (d) => rotate(rotate(d, [0, 1, 0], spin), [0, 0, 1], heading);
            wheelPoses.set(center, pose);
          }
          const pose = wheelPoses.get(center);
          p = { ...p0, pts: p0.pts.map((v) => v3.add(center, pose(v3.sub(v, center)))), n: pose(p0.n) };
        }
        if (p0.spin) { const S = p0.spin, ang = t * S.w; p = { ...p, pts: p.pts.map((v) => v3.add(S.c, rotate(v3.sub(v, S.c), S.ax, ang))), n: p.n && rotate(p.n, S.ax, ang) }; } // (a rotor, or a ring, turning: its faces' normals with it)
        if (p0.pv && m.swivel) {
          // a swiveling thruster (a Blender-made craft's pivot): turned about its point by the angle the craft has it at
          const a = m.swivel[p0.pv.id];
          if (a) { if (!swivels[p0.pv.id]) swivels[p0.pv.id] = turnMatrix(p0.pv.axis, a); const R = swivels[p0.pv.id]; p = { ...p0, pts: p0.pts.map((v) => turnAbout(v, p0.pv, a, R)), n: turned(R, p0.n) }; }
        }
        if (p0.sk && m.skid > 0) {
          // a Blender-made craft's skids on their way (0 down .. 1 stowed; at 1 the mesh is the one with them baked): posed at the state as the export's keys say
          const T = skids[p0.grp] || (skids[p0.grp] = gearPose(p0.sk, m.skid));
          p = { ...p0, pts: p0.pts.map((v) => gearPoint(T, v)), n: gearDir(T, p0.n) };
        }
        if (m.rig && (p0.mvt || p0.bn || p0.xs)) {
          // a Blender-made cockpit's controls and its pilot's bones (src/vehicles/cockpit.js): turned as the rig the model carries has them; the pilot's head is left out in the cockpit view
          if (hiddenBy(p0, m.rig)) continue;
          const q2 = posePoly(p0, m.rig);
          if (q2) p = { ...p0, pts: q2.pts, n: q2.n };
        }
        if (m.hrig && (p0.xs || p0.jet)) {
          // the orb's hull parts that board and burn (src/vehicles/boarding.js): its doors, wing tips and locks where the launch has them, a side jet's throat lit while it fires
          const q2 = hullPosePoly(p0, m.hrig);
          if (q2) p = { ...p, ...q2 };
        }
        if (HB && p0.grp) {
          // (someone else's: its pads up in flight, down in a station)
          const gp = poses[p0.grp] !== undefined ? poses[p0.grp] : (poses[p0.grp] = HB.groupPose(p0.grp, m.pose || { gear: !!(m.fr && m.fr.kind === 'station') }));
          if (gp) p = { ...p0, pts: (p0.apts || p0.pts).map((v) => (HB.fit ? HB.fit(HB.posed(v, gp)) : HB.posed(v, gp))), n: gp.turn || gp.pitch !== undefined ? null : p0.n };
        }
        if (p.n && (q[0] - p.pts[0][0]) * p.n[0] + (q[1] - p.pts[0][1]) * p.n[1] + (q[2] - p.pts[0][2]) * p.n[2] <= 0) continue;
        if (p.kind === 'shield') {
          // an energy shield: drawn through its lattice (the alpha test leaves its cells clear), glowing, from either
          // side, near or far; a slow shimmer along it
          if (p.uv) R.poly(p.pts, p.uv, { tex: p.tex, shade: 0.8 + 0.2 * Math.sin(t * 1.7 + p.pts[0][2] * 0.05) });
          continue;
        }
        if (p.tex && p.kind === 'ext') {
          // (a flat plate, turned either way, is lit from whichever side the star is)
          const ln = p.ln || p.n || [0, 0, 1], lam = p.n ? Math.max(0, v3.dot(ln, L)) : Math.abs(v3.dot(ln, L));
          let k = (amb + (1 - amb) * lam * sun + (top && top * (p.n ? Math.max(0, v3.dot(ln, U)) : Math.abs(v3.dot(ln, U))))) * (p.sh || 1);
          if (p.tag === 'screen') k = 1; // (a cockpit's screen glows: its own light, whatever the star does)
          if (m.dark) k *= LIGHT.darkHull;
          if (close && p.uv) R.poly(p.pts, p.uv, { tex: p.tex, shade: k });
          else R.poly(p.pts, null, { color: pack(mul(p.c, k / (p.sh || 1))) });
          continue;
        }
        let c;
        if (p.tag === 'padring' && m.pad === p.pad) c = mix(LIGHT.padOff, LIGHT.padOn, blink);
        else if (p.tag === 'padlight') c = m.pad === p.pad ? (((t * 8 + p.i) % 16) < 4 ? LIGHT.padLight : LIGHT.padDim) : mul(p.c, 0.45);
        else if (p.tag === 'roverHeadlight' && m.lights === false) c = mul(p.c, 0.12);
        else if (p.kind === 'lamp') c = modelLamp(p, m, t);
        else if (p.kind === 'glass') {
          // (a pane: the star's light and the surroundings', and the gloss on it, GLASS_SPEC: a glint where it mirrors the star to the eye, a faint rim; from the face's first point, as the card's shader has it)
          const nn = p.n || [0, 0, 1], P0 = p.pts[0], V = v3.norm([q[0] - P0[0], q[1] - P0[1], q[2] - P0[2]]);
          c = v3.add(mul(p.c, (LIGHT.glassBase + LIGHT.glassSun * Math.max(0, v3.dot(nn, L)) * sun) * env), glassGloss(nn, L, V, sun, env));
        }
        else c = mul(p.c, amb + (1 - amb) * Math.max(0, v3.dot(p.n || [0, 0, 1], L)) * sun + (top && top * Math.max(0, v3.dot(p.n || [0, 0, 1], U))));
        // a derelict: its lights dead (a beacon now and then, red), its hull scorched dark
        if (m.dark) c = p.kind === 'lamp' ? (p.tag === 'beacon' && Math.sin(t * 1.1) > 0.85 ? LIGHT.derelictBeacon : LIGHT.derelictDead) : mul(c, LIGHT.darkHull);
        R.poly(p.pts, null, { color: pack(c) });
      }
    }
    R.look([0, 0, 0], cam.f, cam.r, cam.u);
  }

  /**
   * A creature's own light (the Knockbell's glowing nodes, its mesh's 'glow' parts), whatever light there is round it
   * (a: how much its glow shows at this distance): each node a point of its color, pulsing as the mesh's lamps do, a
   * light's brightness rather than a lit surface's; and the light it sheds into the cloud round it, a soft smudge
   * (glowSmudge). Both fogged by the air between, so in the dark of the deep it's seen as a green glow well past where
   * its body's lost.
   */
  faunaGlow(m, d, cam, t, a, px) {
    const nodes = glowNodes(m.sp, m.frame), z = -v3.dot(d, cam.f);
    let pulse = 0;
    for (const nd of nodes) {
      const k = m.kb ? m.kb.glowK : 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.6 - nd.i)), w = v3.add(v3.add(v3.mul(m.f, nd.v[0]), v3.mul(m.r, nd.v[1])), v3.mul(m.u, nd.v[2]));
      pulse += k / nodes.length;
      const dn = v3.sub(d, w);
      if (-v3.dot(dn, cam.f) > 0.3) this.faunaDot(m, dn, cam, mul(nd.c, k * GLOW_GAIN), a);
    }
    if (!nodes.length) return;
    const g = { x: W / 2 + (FOCAL * -v3.dot(d, cam.r)) / z, y: H / 2 - (FOCAL * -v3.dot(d, cam.u)) / z, z, c: mul(nodes[0].c, pulse), a, px, rel: v3.mul(d, -1), size: SPECIES[m.sp].size };
    if (g.x < -W / 4 || g.y < -H / 4 || g.x > W * 1.25 || g.y > H * 1.25) return;
    if (this.airFrame) (this.airGlows || (this.airGlows = [])).push(g); // (laid on with the air: airOver)
    else this.glowSmudge(g, 1);
  }
  /**
   * The light a glowing creature sheds into the cloud round it (g: where it is on the screen, how far, its light's
   * color, how much of it shows, how wide its body is there), seen through the air before it (T: how much of the
   * light comes through): a soft round smudge added to what's there, wider the thicker that air (the more of its
   * light has been scattered on the way), not where something nearer's drawn over it.
   */
  glowSmudge(g, T) {
    const C = this.R.color, D = this.R.depth, BL = this.BL, mask = this.airFrame ? this.airMask : null, s = g.a * SMUDGE * Math.pow(T, 0.4);
    if (s < 0.01) return;
    if (this.PT && g.rel && T === 1) { this.PT.smudge(g.rel, g.size, g.c, s, T); return; } // (GPU stage 5g: a disc in the world, its reach from the creature's size seen from the card's view)
    const r = Math.max(1.5 * SCALE, g.px * 0.8 + SCALE * (1.5 + 4 * (1 - T))), iz = 1 / Math.max(1, g.z - 20);
    const x0 = Math.max(0, Math.floor(g.x - r)), x1 = Math.min(W - 1, Math.ceil(g.x + r)), y0 = Math.max(0, Math.floor(g.y - r)), y1 = Math.min(H - 1, Math.ceil(g.y + r));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const q = ((x + 0.5 - g.x) ** 2 + (y + 0.5 - g.y) ** 2) / (r * r), k = y * W + x;
        if (q >= 1 || (!BL && D[k] > iz && !(mask && mask[k]))) continue;
        const w = s * (1 - q) * (1 - q), p = C[k];
        if (BL) { BL.add(x, y, iz, g.c, w); continue; } // (recorded for the card's frame, which tests the depth)
        C[k] = pack([(p & 255) + g.c[0] * w, ((p >>> 8) & 255) + g.c[1] * w, ((p >>> 16) & 255) + g.c[2] * w]);
      }
  }
  /**
   * A creature too small to be a shape from here, as one pixel of its color (lit as it is) laid over what's there by
   * a share (a), as the specks are: in a giant's air once the air's laid on, fogged by the air before it.
   */
  faunaDot(m, d, cam, c, a) {
    const z = -v3.dot(d, cam.f), x = Math.floor(W / 2 + (FOCAL * -v3.dot(d, cam.r)) / z), y = Math.floor(H / 2 - (FOCAL * -v3.dot(d, cam.u)) / z);
    if (x < 0 || y < 0 || x >= W || y >= H || (!this.BL && this.R.depth[y * W + x] > 1 / z)) return;
    const k = y * W + x;
    if (this.airFrame) { this.airDots.push({ k, x, y, z, c, a }); return; }
    if (this.PT) { this.PT.mix(v3.mul(d, -1), c, a); return; } // (GPU stage 5g: a place in the world)
    if (this.BL) { this.BL.lerp(x, y, 1 / z, c, a); return; } // (recorded for the card's frame)
    const q = this.R.color[k];
    this.R.color[k] = pack(mix([q & 255, (q >>> 8) & 255, (q >>> 16) & 255], c, a));
  }
  /**
   * A creature's own light where the card draws its shape (render-post.js sceneOnCard, GPU stage 5e): the glow and the smudge of it that model() lays before the shape, recorded as blends
   * (the shape is the card's: it was drawn by the models' pass, so the light is all that is left to the processor).
   */
  faunaLight(m, o) {
    const { cam, t } = o, d = v3.mul(v3.sub(cam.p, m.p), 1000), dm = v3.len(d), z = -v3.dot(d, cam.f), px = z > 0 ? (FOCAL * SPECIES[m.sp].size) / z : Infinity;
    const ga = faunaGlowFade(m.sp, dm / 1000);
    if (ga > 0 && z > 0) this.faunaGlow(m, d, cam, t, ga, px);
  }
  /**
   * A creature partly out of the air (a: how much of it shows, 0..1): drawn whole, then each pixel it took put back
   * and laid over what's there by that share, as the specks are: in a giant's air once the air's laid on, fogged by
   * the air before it (airOver); else mixed in now. Only the patch of the screen it can cover is looked at.
   */
  faded(m, o, a) {
    const { cam } = o, C = this.R.color, D = this.R.depth, P = this.fadedPatch(m, o);
    if (!P) return;
    const [x0, y0, x1, y1] = P;
    const n = (x1 - x0 + 1) * (y1 - y0 + 1);
    if (!this.fadeC || this.fadeC.length < n) { this.fadeC = new Uint32Array(n * 2); this.fadeD = new Float32Array(n * 2); }
    const sc = this.fadeC, sd = this.fadeD;
    for (let y = y0, i = 0; y <= y1; y++) for (let k = y * W + x0, k1 = y * W + x1; k <= k1; k++, i++) { sc[i] = C[k]; sd[i] = D[k]; }
    this.model({ ...m, whole: true }, o);
    for (let y = y0, i = 0; y <= y1; y++) for (let x = x0, k = y * W + x0; x <= x1; x++, k++, i++) {
      if (D[k] === sd[i]) continue;
      const p = C[k], c = [p & 255, (p >>> 8) & 255, (p >>> 16) & 255], iz = D[k], q = sc[i];
      C[k] = q; D[k] = sd[i];
      if (this.airFrame) this.airDots.push({ k, x, y, z: 1 / iz, c, a });
      else C[k] = pack(mix([q & 255, (q >>> 8) & 255, (q >>> 16) & 255], c, a));
    }
  }

  /** The patch of the screen a creature can cover, [x0, y0, x1, y1] (all of it where the creature is close), or null where it is behind you or off the picture (faded, and the card's faded layer). */
  fadedPatch(m, o) {
    const { cam } = o, d = v3.mul(v3.sub(cam.p, m.p), 1000), z = -v3.dot(d, cam.f), rad = meshRadius(m.sp, m.frame);
    if (z <= -rad) return null; // (behind you)
    let x0 = 0, y0 = 0, x1 = W - 1, y1 = H - 1;
    if (z > rad * 1.5) {
      const cx = W / 2 + (FOCAL * -v3.dot(d, cam.r)) / z, cy = H / 2 - (FOCAL * -v3.dot(d, cam.u)) / z, pr = (FOCAL * rad) / (z - rad) + 2;
      x0 = Math.max(0, Math.floor(cx - pr)); x1 = Math.min(W - 1, Math.ceil(cx + pr)); y0 = Math.max(0, Math.floor(cy - pr)); y1 = Math.min(H - 1, Math.ceil(cy + pr));
      if (x0 > x1 || y0 > y1) return null;
    }
    return [x0, y0, x1, y1];
  }

  // ───────── shadows on the ground ─────────
  /**
   * Each ship near the ground casts its shadow there: its own triangles cast along the star's light onto the ground's
   * plane under it, filled into a mask only where the ground drawn there is (not the ship, nor anything nearer or
   * farther), then those pixels darkened, less the higher it is and the lower the sun. Your own ship too, seen from its
   * seat (o.casters: what casts though it isn't drawn).
   */
  /**
   * Where each ship's shadow falls on a ground this frame (a ship low over solid ground, the star well up): [{ tris, k }], tris the cast
   * triangles on the screen ([a, b, c], each x, y and 1/z) and k how dark. The same for the processor (shadows) and the card's
   * pass (render-post.js).
   */
  shadowCasts(o) {
    const { scene, cam } = o, f = cam.f, r = cam.r, u = cam.u, out = [];
    const seen = new Set();
    for (const m of [...(o.models || []), ...(o.casters || [])]) {
      if (m.id) { if (seen.has(m.id)) continue; seen.add(m.id); }
      if (m.mesh === 'settler' || m.mesh === 'canister' || m.mesh === 'base' || m.mesh === 'oceanbase' || m.dark || m.noShadow) continue;
      if (v3.len(v3.sub(m.p, cam.p)) > 6) continue;
      const gu = groundUnder(scene, m.p);
      if (!gu || !solid(gu.body)) continue;
      const tris = castTris(m);
      if (!tris || !tris.length) continue;
      const size = tris.size, altM = gu.alt * 1000;
      if (altM > size * 14 + 60) continue;
      const n = gu.n, L = v3.norm(v3.mul(m.p, -1)), cosL = v3.dot(L, n);
      if (cosL < 0.08) continue; // the star low or set: no shadow worth the name
      const G = v3.add(gu.body.c, v3.mul(n, gu.body.R + gu.h));
      const k = clamp01(1 - altM / (size * 14 + 60)) * clamp01((cosL - 0.08) * 4);
      if (k < 0.03) continue;
      // each vertex, from the ship's frame to the ground (km), then to the screen (the same sums as v3's, written out: no array a step)
      const mp = m.p, mf = m.f, mr = m.r, mu = m.u, cpp = cam.p, nx = n[0], ny = n[1], nz = n[2], Lx = L[0], Ly = L[1], Lz = L[2], gx = G[0], gy = G[1], gz = G[2], iL = 1 / cosL;
      const proj = (v0, v1, v2) => {
        const Px = mp[0] + (mf[0] * v0 + mr[0] * v1 + mu[0] * v2) * 0.001, Py = mp[1] + (mf[1] * v0 + mr[1] * v1 + mu[1] * v2) * 0.001, Pz = mp[2] + (mf[2] * v0 + mr[2] * v1 + mu[2] * v2) * 0.001;
        const t = ((Px - gx) * nx + (Py - gy) * ny + (Pz - gz) * nz) * iL;
        const dx = (Px - Lx * t - cpp[0]) * 1000, dy = (Py - Ly * t - cpp[1]) * 1000, dz = (Pz - Lz * t - cpp[2]) * 1000, z = dx * f[0] + dy * f[1] + dz * f[2];
        if (z < 0.5) return null;
        return [W / 2 + (FOCAL * (dx * r[0] + dy * r[1] + dz * r[2])) / z, H / 2 - (FOCAL * (dx * u[0] + dy * u[1] + dz * u[2])) / z, 1 / z];
      };
      const cast = [];
      if (tris.vi) {
        const vi = tris.vi, ti = tris.ti, pv = new Array(vi.length / 3).fill(undefined);
        const get = (j) => { let q = pv[j]; if (q === undefined) q = pv[j] = proj(vi[j * 3], vi[j * 3 + 1], vi[j * 3 + 2]); return q; };
        for (let i = 0; i < ti.length; i += 3) { const a = get(ti[i]), b = get(ti[i + 1]), c = get(ti[i + 2]); if (a && b && c) cast.push([a, b, c]); }
      } else {
        for (const tr of tris) {
          const a = proj(tr[0][0], tr[0][1], tr[0][2]), b = proj(tr[1][0], tr[1][1], tr[1][2]), c = proj(tr[2][0], tr[2][1], tr[2][2]);
          if (a && b && c) cast.push([a, b, c]);
        }
      }
      out.push({ tris: cast, k });
    }
    return out;
  }
  shadows(o) {
    const R = this.R, col = R.color, dep = R.depth;
    const mask = this.shadowMask && this.shadowMask.length === W * H ? this.shadowMask : (this.shadowMask = new Uint8Array(W * H)), hit = [];
    for (const { tris, k } of this.shadowCasts(o)) {
      for (const [a, b, c] of tris) fillShadow(a, b, c, dep, mask, hit, this.seaSun);
      if (this.seaSun) this.seaShadow(mask, hit, k);
      for (const kk of hit) {
        if (mask[kk] !== 1) continue;
        mask[kk] = 2;
        if (this.seaSun && this.seaSun[kk] < 255) continue; // (on the water: seaShadow's)
        const p = col[kk], d = 1 - 0.62 * k;
        col[kk] = pack([(p & 255) * d, ((p >>> 8) & 255) * d, ((p >>> 16) & 255) * d]);
      }
      for (const kk of hit) mask[kk] = 0;
      hit.length = 0;
    }
  }

  /**
   * A craft's shadow where it falls on the water (shadows' mask, its pixels hit, its strength k): soft at its edges (the
   * light in the water comes in sideways from the sunlit water round the shadow, a meter or so), and only as dark as the
   * share of the water's light the sun's own makes there (the sea pass's sunShare: little on deep water, where the sky's
   * reflection and the light from the water round it stay; more over a shallow floor, which the shadow falls on).
   */
  seaShadow(mask, hit, k) {
    const col = this.R.color, S = this.seaSun, r = Math.max(1, Math.round(1.5 * SCALE));
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (const kk of hit) { const x = kk % W, y = (kk / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return;
    x0 = Math.max(0, x0 - r); y0 = Math.max(0, y0 - r); x1 = Math.min(W - 1, x1 + r); y1 = Math.min(H - 1, y1 + r);
    // (the mask's sums over the box, for its blur)
    const bw = x1 - x0 + 2, bh = y1 - y0 + 2, I = new Float32Array(bw * bh);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const o = (y - y0 + 1) * bw + (x - x0 + 1);
      I[o] = (mask[y * W + x] ? 1 : 0) + I[o - 1] + I[o - bw] - I[o - bw - 1];
    }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const kk = y * W + x, share = S[kk];
      if (share >= 255) continue;
      const ax = Math.max(x0, x - r) - x0, bx = Math.min(x1, x + r) - x0 + 1, ay = Math.max(y0, y - r) - y0, by = Math.min(y1, y + r) - y0 + 1;
      const cov = (I[by * bw + bx] - I[ay * bw + bx] - I[by * bw + ax] + I[ay * bw + ax]) / ((2 * r + 1) * (2 * r + 1));
      if (cov <= 0) continue;
      const p = col[kk], d = 1 - 0.62 * k * (share / 255) * cov;
      col[kk] = pack([(p & 255) * d, ((p >>> 8) & 255) * d, ((p >>> 16) & 255) * d]);
    }
  }

  // ───────── the drives' burn ─────────
  /**
   * The drives' burn, in normal space: from each exhaust a plume (a stream of glowing discs, white at the nozzle, blue
   * along it, longer the harder it's pushing, flickering), and behind the ship the trail of what it's burned (puffs
   * left where it was, swelling and fading over a second and a half). Added into the picture, behind anything nearer.
   * A model's burn: m.burnK (0..1, its drives' push), or its thrust; none in gravitational cruise (m.burn false, m.sc).
   */
  plumes(o) {
    const { cam, t } = o, R = this.R, col = R.color, dep = R.depth, f = cam.f, r = cam.r, u = cam.u, BL = this.BL;
    const trail = this.trail || (this.trail = []), last = this.exLast || (this.exLast = new Map());
    const dt = this.plumeT != null ? Math.max(0, Math.min(0.1, t - this.plumeT)) : 0;
    this.plumeT = t;
    // one glowing disc, world km, its radius in m, added in where nothing nearer stands
    const FXL = this.FX, RIB = FXL && !SpaceRenderer.oldTrails; // (RIB: the card's trails, engine-trail.js)
    const disc = (P, rm, c, a) => {
      if (FXL) { FXL.disc(P, rm, c, a, 0.4, 70, 0.6, 1.6); return; } // (the card projects it: gpu-fx.js)
      const dx = (P[0] - cam.p[0]) * 1000, dy = (P[1] - cam.p[1]) * 1000, dz = (P[2] - cam.p[2]) * 1000;
      const z = dx * f[0] + dy * f[1] + dz * f[2];
      if (z < 0.4) return;
      const sx = W / 2 + (FOCAL * (dx * r[0] + dy * r[1] + dz * r[2])) / z, sy = H / 2 - (FOCAL * (dx * u[0] + dy * u[1] + dz * u[2])) / z;
      const pr = Math.min(70, (FOCAL * rm) / z), iz = 1 / z;
      if (sx < -pr || sy < -pr || sx > W + pr || sy > H + pr) return;
      const amp = pr < 0.6 ? a * pr * 1.6 : a, rr = Math.max(0.6, pr);
      if (BL) { BL.disc(sx, sy, rr, iz, amp, c); return; } // (the card draws the disc: the same radial falloff, depth-tested there)
      const x0 = Math.max(0, Math.floor(sx - rr)), x1 = Math.min(W - 1, Math.ceil(sx + rr)), y0 = Math.max(0, Math.floor(sy - rr)), y1 = Math.min(H - 1, Math.ceil(sy + rr));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const q = ((x + 0.5 - sx) ** 2 + (y + 0.5 - sy) ** 2) / (rr * rr);
        if (q > 1) continue;
        const k = y * W + x;
        if (dep[k] > iz) continue;
        const w = amp * (1 - q), p = col[k];
        col[k] = pack([(p & 255) + c[0] * w, ((p >>> 8) & 255) + c[1] * w, ((p >>> 16) & 255) + c[2] * w]);
      }
    };
    // the trail: aged, drifting with the stream it left in, and gone after its time. Each puff is kept in the frame
    // its craft flies in (a world's turning frame, a station's), so it isn't left behind as that frame moves
    // (o.frameXf(fr): { toLocal(p), toWorld(q) }, per frame)
    const xfs = new Map(), xf = (fr) => { if (!fr || !o.frameXf || fr.kind === 'star') return null; const k = `${fr.kind}:${fr.id || ''}`; if (!xfs.has(k)) xfs.set(k, o.frameXf(fr)); return xfs.get(k); };
    for (const q of trail) {
      const X = xf(q.fr);
      if (X && q.lp) { q.lp = v3.add(q.lp, v3.mul(q.lv, dt)); q.p = X.toWorld(q.lp); } else if (q.lp && X === null && o.frameXf && q.fr && q.fr.kind !== 'star') q.age = TRAIL_S; // (its frame's gone: a puff left from another system, let go)
      else q.p = v3.add(q.p, v3.mul(q.v, dt));
      q.age += dt;
    }
    while (trail.length && trail[0].age > TRAIL_S) trail.shift();
    for (const m of o.models || []) {
      const G = (FXL || BL) && m.gc ? m.gc : null; // (the gravity drive's engage and drop: gc-fx.js, the card's only)
      if (G) { if (m.dark) continue; } else if (m.burn === false || m.sc || m.dark) continue;
      const k = Math.min(1.3, G ? gcBurn(G, m.burn === false || m.sc ? 0 : m.burnK ?? m.thrust ?? 0) : m.burnK ?? m.thrust ?? 0);
      if (G && (G.flash > 0.01 || G.heat > 0.02) && v3.len(v3.sub(m.p, cam.p)) < 25) this.gcNozzles(m, G, disc); // (the flash at the nozzles, their glow as they cool)
      if (k < 0.03) continue;
      const dm = v3.len(v3.sub(m.p, cam.p));
      if (dm > 25) continue; // (25 km: past that a burn is a point too small to see)
      const toW = (v) => v3.add(m.p, v3.mul(v3.add(v3.add(v3.mul(m.f, v[0]), v3.mul(m.r, v[1])), v3.mul(m.u, v[2])), 0.001));
      const dirW = (v) => v3.add(v3.add(v3.mul(m.f, v[0]), v3.mul(m.r, v[1])), v3.mul(m.u, v[2]));
      const airK = RIB && dm < 8 ? this.contrailAt(o, m.p) : 0; // (the card's trails: how strongly the air it flies in takes a contrail)
      exhaustsOf(m).forEach((e, ei) => {
        const P = toW(e.p), D = dirW(e.d), fl = 0.9 + 0.1 * Math.sin(t * 37 + e.p[1] * 7) + 0.06 * Math.sin(t * 61 + e.p[2] * 5);
        const L = e.r * (4 + 16 * k) * fl, n = Math.min(30, Math.max(8, Math.ceil(L / (e.r * 0.45))));
        // the nozzle's mouth white-hot, then the stream, narrowing and going blue
        disc(v3.add(P, v3.mul(D, e.r * 0.0002)), e.r * 1.7, [190, 215, 255], 0.6 * Math.min(1, k + 0.25));
        // the Redline Burn (m.redline, 0..1): the drive past its limit glows red round the nozzle and down a longer, ragged stream. The card's only (new visual work is card-only)
        if ((FXL || BL) && m.redline > 0) { // (FXL: the card's particle list; BL: the card's blend layer; neither: the processor's own frame, which keeps what it drew)
          const rk = m.redline, L2 = L * (1.6 + 0.5 * rk), nr = Math.min(24, n + 6);
          disc(v3.add(P, v3.mul(D, e.r * 0.0004)), e.r * (3.2 + 1.2 * rk), [255, 90, 40], 0.5 * rk * fl);
          for (let i = 0; i < nr; i++) { const s = i / (nr - 1), Q = v3.add(P, v3.mul(D, (L2 * s) / 1000)), j = 0.85 + 0.3 * Math.sin(t * 43 + i * 2.7 + ei); disc(Q, e.r * (2.6 - 1.2 * s) * j, [255, 120 - 60 * s, 50], 0.32 * rk * (1 - s * 0.8)); }
        }
        for (let i = 0; i < n; i++) {
          const s = i / (n - 1), Q = v3.add(P, v3.mul(D, (L * s) / 1000)), rad = e.r * (1.15 - 0.75 * s);
          disc(Q, rad * 2.2, [60, 100, 255], 0.26 * k * (1 - s * 0.75));
          disc(Q, rad * 0.8, [225, 238, 255], 0.6 * k * (1 - s * 0.9));
        }
        // the trail: puffs from the plume's end, laid along the way it came since the last frame (so a fast ship leaves
        // a stream, not beads), drifting on down the stream
        const key = `${m.id || m.mesh}:${ei}`;
        if (RIB) return; // (the card's trail is fed by the nozzles' clusters, below; the processor keeps its puffs)
        const tail = v3.add(P, v3.mul(D, (L * 0.8) / 1000)), was = last.get(key);
        const X0 = xf(m.fr);
        last.set(key, { p: tail, lp: X0 ? X0.toLocal(tail) : null, fr: m.fr, t });
        if (dt > 0 && dm < 8 && trail.length < 1600) {
          const from = was && t - was.t < 0.2 ? (X0 && was.lp && was.fr && was.fr.kind === m.fr.kind && was.fr.id === m.fr.id ? X0.toWorld(was.lp) : was.p) : tail, gap = v3.len(v3.sub(tail, from)) * 1000, np = Math.min(10, Math.max(1, Math.ceil(gap / (e.r * 0.9))));
          const X = xf(m.fr), v = v3.mul(D, 0.004 + 0.008 * k), lv = X ? v3.sub(X.toLocal(v3.add(tail, v)), X.toLocal(tail)) : null;
          for (let i = 1; i <= np; i++) { const pp = v3.lerp(from, tail, i / np); trail.push({ p: pp, v, r: e.r, k: Math.min(1, k), age: (dt * (np - i)) / np, ...(X ? { fr: m.fr, lp: X.toLocal(pp), lv } : {}) }); }
        }
      });
      if (RIB && dm < 8) {
        // the card's trails (engine-trail.js): one a cluster of nozzles, from inside its plume (its flicker left out: the ribbon's head steady)
        const TB = this.trails || (this.trails = new TrailBank()), X0 = xf(m.fr), fk = X0 ? `${m.fr.kind}:${m.fr.id || ''}` : 'w', heat = boostOf(m, k) * Math.min(1, k + 0.2), sm = smokeStrength(k, airK);
        clusterExhausts(exhaustsOf(m)).forEach((e, ci) => {
          const P = toW(e.p), D = dirW(e.d), head = v3.add(P, v3.mul(D, (e.rm * (4 + 16 * k) * 0.3) / 1000));
          const v = v3.mul(D, 0.004 + 0.008 * k), lp = X0 ? X0.toLocal(head) : head, lv = X0 ? v3.sub(X0.toLocal(v3.add(head, v)), lp) : v;
          TB.feed(`${m.id || m.mesh}:c${ci}`, m.fr, fk, t, lp, lv, e.r, heat, sm, airK, m.redline || 0);
        });
      }
    }
    // the orb's side jets (src/vehicles/boarding.js jetPuffs): a short pale puff from each that fires, none of the drives' trail
    for (const m of o.models || []) {
      if (m.burn === false || m.sc || m.dark || !m.hrig || !m.hrig.burning) continue;
      if (v3.len(v3.sub(m.p, cam.p)) > 0.5) continue;
      for (const j of jetPuffs(m)) {
        const P = v3.add(m.p, v3.mul(v3.add(v3.add(v3.mul(m.f, j.p[0]), v3.mul(m.r, j.p[1])), v3.mul(m.u, j.p[2])), 0.001)), D = v3.add(v3.add(v3.mul(m.f, j.d[0]), v3.mul(m.r, j.d[1])), v3.mul(m.u, j.d[2]));
        const L = j.r * (9 + 10 * j.k) * (0.9 + 0.1 * Math.sin(t * 53 + j.p[1] * 9));
        disc(P, j.r * 3, [205, 230, 255], 0.55 * j.k);
        for (let i = 1; i <= 5; i++) { const s = i / 5; disc(v3.add(P, v3.mul(D, (L * s) / 1000)), j.r * (3.2 - 1.9 * s), [215, 235, 255], 0.5 * j.k * (1 - 0.75 * s)); }
      }
    }
    if (RIB) { // (the card's trails; the puffs below are the processor's)
      if (this.airFrame) this.trailLate = xf; // (in a giant's air: laid after the air is, fogged by their own distance (the air's pass would take them for the sky behind them): trailsLate)
      else this.drawTrails(o, FXL, xf);
      return;
    }
    for (const q of trail) {
      const a = 1 - q.age / TRAIL_S;
      disc(q.p, q.r * (1.4 + q.age * 3.2), [90, 110, 240], 0.2 * q.k * a * a);
      if (q.age < 0.35) disc(q.p, q.r * (0.8 + q.age * 2), [200, 220, 255], 0.22 * q.k * (1 - q.age / 0.35));
    }
  }

  /** The card's trails in a giant's air, after the air is laid (render-post.js puts them in the particle list); the fog between each and the eye is the shader's, from the air's own (haze.js fog). */
  trailsLate(o) {
    const xf = this.trailLate;
    this.trailLate = null;
    if (xf && this.FX) this.drawTrails(o, this.FX, xf);
  }
  /**
   * The gravity drive at a craft's nozzles (gc-fx.js, its look G): the flash as it engages (a white-hot core, a wide blue halo) and on each catch of the relight, and the nozzles' leftover heat
   * after the cut, white-blue to orange to a dull red as it fades. Each nozzle's own, whatever the hull (its mouth's discs, as the plume's). The card's only.
   */
  gcNozzles(m, G, disc) {
    const toW = (v) => v3.add(m.p, v3.mul(v3.add(v3.add(v3.mul(m.f, v[0]), v3.mul(m.r, v[1])), v3.mul(m.u, v[2])), 0.001)), hc = heatColor(G.heat, this.gcHc || (this.gcHc = [0, 0, 0])), hg = heatGlow(G.heat);
    for (const e of exhaustsOf(m)) {
      const D = v3.add(v3.add(v3.mul(m.f, e.d[0]), v3.mul(m.r, e.d[1])), v3.mul(m.u, e.d[2])), P = v3.add(toW(e.p), v3.mul(D, e.r * 0.0002));
      if (G.flash > 0.01) { disc(P, e.r * (2.5 + 5 * G.flash), [240, 246, 255], 0.9 * G.flash); disc(P, e.r * (6 + 10 * G.flash), [120, 165, 255], 0.35 * G.flash); }
      if (hg > 0.01) { disc(P, e.r * 1.4, hc, Math.min(1, 1.4 * hg)); disc(P, e.r * 2.6, hc, 0.3 * hg); }
    }
  }
  /** How strongly the air at p (world km) takes a contrail (engine-trail.js contrailK): the world whose air it is in, the most of any. */
  contrailAt(o, p) {
    let best = 0;
    for (const b of (o.scene && o.scene.bodies) || []) {
      const a = atmoOf(b);
      if (!a) continue;
      const D = airDepth(b), alt = v3.len(v3.sub(p, b.c)) - b.R;
      if (alt > D) continue;
      best = Math.max(best, contrailK(a, alt, D, b.type === 'gas_giant' || b.type === 'ice_giant'));
    }
    return best;
  }
  /**
   * The card's trails (engine-trail.js TrailBank: the samples kept in their crafts' frames) as ribbons in the particle list, with the light the smoke takes: the star (its share seen, a world in
   * the way: planetshine.js), the worlds' light (planetshine, where the models' pass worked it out), and the sky's inside a world's air. Each track's points are made eye-relative from one of its
   * own put through its frame exactly, the rest by the frame's axes from there (offsets of a few km: no precision lost far from the star).
   */
  drawTrails(o, FXL, xf) {
    const TB = this.trails;
    if (!TB) return;
    const { cam, t } = o, sc = o.scene || {};
    TB.prune(t);
    const st = sc.star, Lt = FXL.trailLight;
    if (st) { const d = v3.norm(v3.sub(st.c, cam.p)); Lt.sun[0] = d[0]; Lt.sun[1] = d[1]; Lt.sun[2] = d[2]; }
    Lt.sunC[3] = st ? (this.psNow ? this.psNow.ecl : sunVisible(cam.p, sc.bodies || [], st.R)) : 0;
    const air = this.airNow, ak = air ? Math.min(1, air.k) : 0;
    for (let c = 0; c < 3; c++) Lt.amb[c] = 0.03 + (air ? (air.c[c] / 255) * 0.55 * ak : 0);
    Lt.ps = this.psNow && this.psNow.F ? this.psNow.F.lights : [];
    // (in a giant's air: its fog as one reach and color, from the air's own fog 300 m down the middle of the picture, where a trail behind the ship is seen)
    Lt.fog[3] = 0;
    const AF = this.airFrame;
    if (AF && AF.A && AF.A.fog && !this.airFog) { // (the card's air with its fog map (render-post.js airLay): the ribbons read the fog there, by each point's own distance; this probe's ray not marched)
      const f4 = this.fog4 || (this.fog4 = [0, 0, 0, 0]), s = 0.3;
      AF.A.fog(Math.floor(this.R.w / 2), Math.floor(this.R.h * 0.6), s, f4);
      const T = Math.min(0.999, Math.max(0.001, f4[3]));
      Lt.fog[3] = (-s * 1000) / Math.log(T);
      for (let c = 0; c < 3; c++) Lt.fog[c] = Math.min(1, f4[c] / 255 / (1 - T));
    }
    const tint = air && ak > 0.05 ? [236 + (air.c[0] - 236) * 0.2 * ak, 238 + (air.c[1] - 238) * 0.2 * ak, 242 + (air.c[2] - 242) * 0.2 * ak] : null; // (a contrail takes a little of its sky's color)
    const A = this.trailAnc || (this.trailAnc = { i: -1, n: 0, dead: false, a: new Float64Array(3), e: new Float64Array(3), B: new Float64Array(9) });
    const stamp = (this.trailStamp = (this.trailStamp || 0) + 1), q = this.trailQ || (this.trailQ = [0, 0, 0]);
    const toEye = (i, p, out, oo) => {
      if (A.i !== i || A.n !== stamp) {
        A.i = i; A.n = stamp;
        const world = TB.frKey[i] === 'w', X = world ? null : xf(TB.fr[i]);
        A.dead = !world && !X;
        if (A.dead) return false;
        const W0 = X ? X.toWorld(p) : p;
        for (let c = 0; c < 3; c++) { A.a[c] = p[c]; A.e[c] = (W0[c] - cam.p[c]) * 1000; }
        for (let k = 0; k < 3; k++) {
          if (!X) { for (let c = 0; c < 3; c++) A.B[k * 3 + c] = k === c ? 1 : 0; continue; }
          q[0] = p[0]; q[1] = p[1]; q[2] = p[2]; q[k] += 1;
          const W1 = X.toWorld(q);
          for (let c = 0; c < 3; c++) A.B[k * 3 + c] = W1[c] - W0[c];
        }
      }
      if (A.dead) return false;
      const dx = (p[0] - A.a[0]) * 1000, dy = (p[1] - A.a[1]) * 1000, dz = (p[2] - A.a[2]) * 1000, B = A.B;
      out[oo] = A.e[0] + dx * B[0] + dy * B[3] + dz * B[6];
      out[oo + 1] = A.e[1] + dx * B[1] + dy * B[4] + dz * B[7];
      out[oo + 2] = A.e[2] + dx * B[2] + dy * B[5] + dz * B[8];
      return true;
    };
    this.trailStats = TB.ribbons(t, FXL, toEye, tint);
  }

  // ───────── fire ─────────
  /** Laser beams, bright lines from the guns to what they hit, behind anything nearer. */
  beams(o) {
    const { cam } = o, R = this.R, f = cam.f, r = cam.r, u = cam.u;
    const view = (p) => { const d = v3.sub(p, cam.p); return [v3.dot(d, r), v3.dot(d, u), v3.dot(d, f)]; };
    const FXL = this.FX, seg = (A, B, c, a) => (FXL ? FXL.lineView(A.map((x) => x * 1000), B.map((x) => x * 1000), c, a, false, 0.1, true) : this.orbitSeg(A, B, c, a, R.color, R.depth)); // (on the card: the segment as a mixed line in the world, the same near plane)
    for (const b of o.beams || []) {
      for (const w of [-1, 0, 1]) {
        const off = w ? v3.mul(cam.u, w * 0.0004) : [0, 0, 0];
        seg(view(v3.add(b.from, off)), view(v3.add(b.to, off)), w ? b.c : [255, 255, 240], w ? 0.6 : 0.95);
      }
      if (b.hit) this.flashes.push({ p: b.to, k: 0.35 });
    }
    // kinetic rounds: each a short tracer along its way (a cannon's shell thicker, with a glow), out to its range
    // (widened a pixel on the screen, whatever the distance: a point's view-space x moved by z / FOCAL is a pixel over)
    const over = (A, ax) => (ax ? [A[0] + A[2] / FOCAL, A[1], A[2]] : [A[0], A[1] + A[2] / FOCAL, A[2]]);
    for (const r of o.rounds || []) {
      const head = view(r.p), tail = view(v3.sub(r.p, v3.mul(r.d, r.len)));
      seg(tail, head, [255, 250, 230], 1);
      seg(over(tail, 1), over(head, 1), r.c, r.big ? 0.95 : 0.55);
      if (r.big) { seg(over(tail, 0), over(head, 0), r.c, 0.95); this.flashes.push({ p: r.p, k: 0.18, c: r.c }); }
    }
    // where they strike: a spark, blue off a shield, orange off a hull
    for (const im of o.impacts || []) if (im.k > 0) this.flashes.push({ p: im.p, k: im.k, c: im.shield ? [150, 200, 255] : [255, 170, 90] });
  }

  // ───────── motion ─────────
  /** Dust drifting past in normal space; in gravitational cruise, streaks pouring by. */
  dust(o) {
    const c = o.craft;
    if (!c) return;
    const { cam, t } = o, R = this.R, col = R.color, dep = R.depth, BL = this.BL;
    const f = cam.f, r = cam.r, u = cam.u, FXL = this.FX;
    const line = (A, B, cc, a) => {
      if (FXL) { FXL.lineView(A, B, cc, a, true, 0.5); return; } // (the card draws it from the world: gpu-fx.js)
      // A, B in view space [x, y, z]; cut at the near plane where they cross it
      if (A[2] < 0.5 && B[2] < 0.5) return;
      if (A[2] < 0.5 || B[2] < 0.5) { const s2 = (0.5 - A[2]) / (B[2] - A[2]), X = [A[0] + (B[0] - A[0]) * s2, A[1] + (B[1] - A[1]) * s2, 0.5]; if (A[2] < 0.5) A = X; else B = X; }
      const ax = W / 2 + (FOCAL * A[0]) / A[2], ay = H / 2 - (FOCAL * A[1]) / A[2], bx = W / 2 + (FOCAL * B[0]) / B[2], by = H / 2 - (FOCAL * B[1]) / B[2];
      const n = Math.min(60, Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)))));
      const iz = 1 / A[2];
      for (let s = 0; s <= n; s++) {
        const x = Math.floor(ax + ((bx - ax) * s) / n), y = Math.floor(ay + ((by - ay) * s) / n);
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const k = y * W + x, w = a * (1 - (s / (n + 1)) * 0.7);
        if (BL) { BL.add(x, y, iz, cc, w); continue; } // (recorded for the card's frame)
        if (dep[k] > iz) continue;
        const p = col[k];
        col[k] = pack([(p & 255) + cc[0] * w, ((p >>> 8) & 255) + cc[1] * w, ((p >>> 16) & 255) + cc[2] * w]);
      }
    };
    if (c.mode === 'gravity' || c.mode === 'charging') {
      // streaks in a long tube round the ship's line of travel, in the world: they pour past from where the ship is
      // heading, so looking ahead they come out of the vanishing point, looking aside they sweep across, looking back they recede
      const k = c.mode === 'gravity' ? clamp01(0.35 + Math.log10(Math.max(1, c.sc)) / 8) : (c.charge / 4) * 0.25;
      const m = v3.norm(o.frameToWorld ? o.frameToWorld(c.f) : c.f);
      const a1 = v3.norm(v3.cross(Math.abs(m[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], m)), a2 = v3.cross(m, a1);
      const sp = c.mode === 'gravity' ? 3000 + 7000 * k : 600, L = 8000;
      const toView = (P) => [P[0] * r[0] + P[1] * r[1] + P[2] * r[2], P[0] * u[0] + P[1] * u[1] + P[2] * u[2], P[0] * f[0] + P[1] * f[1] + P[2] * f[2]];
      for (let i = 0; i < 140; i++) {
        const a = hash(i, 1, 55) * TAU, rr = 600 + hash(i, 2, 55) * 2200;
        const z = L - ((hash(i, 3, 55) * 2 * L + t * sp) % (2 * L));
        const P = v3.add(v3.mul(m, z), v3.add(v3.mul(a1, Math.cos(a) * rr), v3.mul(a2, Math.sin(a) * rr)));
        line(toView(P), toView(v3.add(P, v3.mul(m, sp * 0.12))), mix([140, 180, 255], [255, 255, 255], hash(i, 4, 55)), 0.22 * k);
      }
      return;
    }
    if (c.mode === 'docked' || c.mode === 'landed' || c.kind === 'rover' || c.kind === 'speeder') return;
    if (this.airFrame) { this.airSpecks(o, line); return; } // (in a giant's air: its own, carried on its wind)
    // the craft's own motion through its frame, seen as dust
    const S = 320, V = v3.mul(o.vel || [0, 0, 0], 1000);
    const camF = o.camFrame || [0, 0, 0];
    for (let i = 0; i < 140; i++) {
      const P = [hash(i, 1, 77) * S, hash(i, 2, 77) * S, hash(i, 3, 77) * S];
      const q = [0, 1, 2].map((k) => ((((P[k] - camF[k] * 1000) % S) + S) % S) - S / 2);
      const Q = o.frameToWorld ? o.frameToWorld(q) : q;
      const vx = Q[0] * r[0] + Q[1] * r[1] + Q[2] * r[2], vy = Q[0] * u[0] + Q[1] * u[1] + Q[2] * u[2], vz = Q[0] * f[0] + Q[1] * f[1] + Q[2] * f[2];
      const W2 = o.frameToWorld ? o.frameToWorld(V) : V;
      const wv = [W2[0] * r[0] + W2[1] * r[1] + W2[2] * r[2], W2[0] * u[0] + W2[1] * u[1] + W2[2] * u[2], W2[0] * f[0] + W2[1] * f[1] + W2[2] * f[2]];
      const fade = clamp01(1 - Math.hypot(vx, vy, vz) / (S / 2));
      line([vx, vy, vz], [vx + wv[0] * 0.05, vy + wv[1] * 0.05, vz + wv[2] * 0.05], [170, 170, 180], 0.5 * fade);
    }
  }

  /**
   * In a giant's air, specks of it round the eye: ice in the high haze, droplets in the decks, rain and hail in a
   * storm's towers, dust in the trough and the murk, as many as the air there is thick (none in clear air). Each rides
   * the wind in the world's turning frame for a few seconds (round and round where it's turbulent), streaked by how
   * fast it passes you; line: dust()'s, a streak in view space.
   */
  airSpecks(o, line) {
    const F = this.airFrame, E = F.A.eye, { cam, t } = o;
    if (!E || E.sig < 0.012) return;
    const n = Math.round(Math.min(300, 320 * (1 - Math.exp(-(E.sig - 0.01) * 1.2))));
    if (n <= 0) return;
    const f = cam.f, r = cam.r, u = cam.u, T0 = F.T0, T1 = F.T1, T2 = F.T2;
    // the eye in the turning frame (m), up there, the wind (m/s, as strong as it blows at this height), and the eye's own way through it (world, m/s)
    const eB = [v3.dot(F.O, T0) * 1000, v3.dot(F.O, T1) * 1000, v3.dot(F.O, T2) * 1000], upB = v3.norm(eB);
    const carry = Math.exp(-(((E.alt - 5) / 40) ** 2)), wB = E.wind.map((x) => x * 1000 * carry);
    const toW = (q) => [T0[0] * q[0] + T1[0] * q[1] + T2[0] * q[2], T0[1] * q[0] + T1[1] * q[1] + T2[1] * q[2], T0[2] * q[0] + T1[2] * q[1] + T2[2] * q[2]];
    const V = o.vel ? v3.mul(o.frameToWorld ? o.frameToWorld(o.vel) : o.vel, 1000) : [0, 0, 0];
    const along = v3.len(wB) > 0.5 ? v3.norm(wB) : v3.norm(v3.cross(upB, [0, 0, 1]));
    const side = v3.cross(upB, along);
    // what they are: by how much of each layer there is round you
    const tot = E.sig, ice = E.rh / tot, drop = (E.rd + E.rp * (E.storm > 0.3 ? 1 : 0)) / tot, storm = E.storm > 0.3 && E.rd / tot > 0.3;
    const lum = Math.min(1.4, (E.light[0] + E.light[1] + E.light[2]) / 300 + 0.12), Lc = E.light.map((x) => x / Math.max(1, Math.max(...E.light)));
    const turb = E.turb, S = 140, half = S / 2;
    for (let i = 0; i < n; i++) {
      const kind = hash(i, 5, 501), life = 2 + 3 * hash(i, 1, 501), uu = (t + hash(i, 2, 501) * life) / life, cyc = Math.floor(uu), age = (uu - cyc) * life;
      const rain = storm && kind < drop * 0.6, isIce = !rain && kind > 1 - ice;
      // carried on the wind from where it was when it began, falling if it's rain; swirled where the air's rough
      const vel = wB.slice();
      if (rain) for (let k = 0; k < 3; k++) vel[k] -= upB[k] * (9 + 6 * hash(i, 6, 501));
      let b0 = hash(i, cyc, 502) * S + vel[0] * age, b1 = hash(i, cyc, 503) * S + vel[1] * age, b2 = hash(i, cyc, 504) * S + vel[2] * age;
      if (turb > 0.05) {
        const om = (0.7 + 2.4 * turb) * (hash(i, 3, 501) < 0.5 ? 1 : -1), rs = 2 + 10 * turb, a = om * age + hash(i, 4, 501) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        for (let k = 0; k < 3; k++) { const ax = along[k] * ca + upB[k] * sa; vel[k] += rs * om * (-along[k] * sa + upB[k] * ca) + side[k] * Math.sin(a * 0.6) * rs * 0.3; if (k === 0) b0 += rs * ax; else if (k === 1) b1 += rs * ax; else b2 += rs * ax; }
      }
      const q = [((((b0 - eB[0]) % S) + S) % S) - half, ((((b1 - eB[1]) % S) + S) % S) - half, ((((b2 - eB[2]) % S) + S) % S) - half];
      const P = toW(q), vx = v3.dot(P, r), vy = v3.dot(P, u), vz = v3.dot(P, f);
      if (vz < 0.6) continue;
      // streaked by how fast it goes past you
      const rel = v3.sub(toW(vel), V), ex = rain ? 0.07 : 0.035, sx = v3.dot(rel, r) * ex, sy = v3.dot(rel, u) * ex, sz = v3.dot(rel, f) * ex;
      const fade = clamp01(1 - Math.hypot(vx, vy, vz) / half) * clamp01(age * 3) * clamp01((life - age) * 3);
      let c, a;
      if (isIce) { const tw = hash(i, Math.floor(t * 6), 505) > 0.85 ? 1 : 0.35; c = [220 * Lc[0] + 30, 230 * Lc[1] + 25, 245 * Lc[2] + 10]; a = (0.4 + 0.6 * tw) * lum; }
      else if (rain) { c = [200 * Lc[0] + 30, 205 * Lc[1] + 30, 215 * Lc[2] + 35]; a = 0.5 * lum; }
      else if (kind < drop) { c = [210 * Lc[0] + 20, 200 * Lc[1] + 20, 200 * Lc[2] + 20]; a = 0.45 * lum; }
      else { c = [170 * Lc[0] + 15, 140 * Lc[1] + 12, 120 * Lc[2] + 10]; a = 0.45 * lum; } // (dust)
      line([vx, vy, vz], [vx - sx, vy - sy, vz - sz], c, a * fade);
    }
  }

  // ───────── the frame ─────────
  // ───────── the cockpit round you ─────────
  /**
   * A shipyard ship's cockpit (o.cockpit: { mesh (cockpit.js, m from the eye), f, r, u (the ship's axes) }), drawn
   * in front of everything outside: lit by the star through the canopy, its screens glowing on their own.
   */
  cockpit(o) {
    const R = this.R, { cam } = o, ck = o.cockpit;
    R.look([0, 0, 0], cam.f, cam.r, cam.u);
    // (ck.off: the seat's eye from yours, m in the ship's frame, when you stand in the cockpit rather than sit in it)
    const o3 = ck.off || [0, 0, 0];
    const rot = (p) => [ck.f[0] * p[0] + ck.r[0] * p[1] + ck.u[0] * p[2], ck.f[1] * p[0] + ck.r[1] * p[1] + ck.u[1] * p[2], ck.f[2] * p[0] + ck.r[2] * p[1] + ck.u[2] * p[2]];
    const toW = (q) => rot([q[0] + o3[0], q[1] + o3[1], q[2] + o3[2]]);
    const L = ck.L || [0, 0, 1], lamp = ck.lampK || 0;
    for (const q of ck.mesh) {
      const pts = q.pts.map(toW);
      let n = q.n ? rot(q.n) : v3.cross(v3.sub(pts[1], pts[0]), v3.sub(pts[2], pts[0]));
      const nl = v3.len(n) || 1;
      n = v3.mul(n, 1 / nl);
      const facing = v3.dot(n, pts[0]); // < 0: toward the eye
      if (q.kind === 'frame' && facing > 0) continue; // a strut's far side
      if (facing > 0) n = v3.mul(n, -1);
      if (q.kind === 'glass' && q.hull) continue; // (its glass is clear from the seat)
      if (q.tex && q.uv) {
        // a built hull's cabin (src/ships/): its own texels, lit by the star through the glass and its own lamps
        const k = (q.hull ? 0.2 + 0.8 * Math.abs(v3.dot(n, L)) : 0.55 + 0.35 * Math.max(0, v3.dot(n, L)) + lamp) * q.sh;
        R.poly(pts, q.uv, { tex: q.tex, shade: q.glow ? k * (1 - q.glow) + q.glow : k });
        continue;
      }
      let c;
      if (q.kind === 'glow') c = q.c;
      else if (q.kind === 'screen') c = mix(q.c, [30, 50, 60], 0.15);
      else c = mul(q.c, 0.24 + 0.85 * Math.max(0, v3.dot(n, L)) + lamp); // the star through the glass, and the cockpit's own dim light
      R.poly(pts, null, { color: pack(c) });
    }
  }

  // ───────── a ring's rocks ─────────
  /** The rocks round you in a ring (o.rocks: [{ p (world km), r (km), seed, tint }]): low shapes, lit by the star; far ones a point of light. */
  rocks(o) {
    const R = this.R, { cam } = o, f = cam.f, r = cam.r, u = cam.u;
    const shapes = SpaceRenderer.shapes();
    R.look([0, 0, 0], f, r, u);
    for (const k of o.rocks) {
      const dv = v3.sub(k.p, cam.p), z = v3.dot(dv, f);
      if (z < -k.r) continue;
      const pr = z > 0 ? (FOCAL * k.r) / z : 99;
      const L = v3.norm(v3.mul(k.p, -1)), tint = k.tint || [150, 140, 128];
      if (pr < 1.2) {
        // a speck, if nothing nearer is in front of it
        if (z <= 0) continue;
        const x = Math.floor(W / 2 + (FOCAL * v3.dot(dv, r)) / z), y = Math.floor(H / 2 - (FOCAL * v3.dot(dv, u)) / z);
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        if (this.PT) { this.PT.dot(v3.mul(dv, 1000), mul(tint, 0.25 + 0.5 * clamp01(pr))); continue; } // (GPU stage 5g)
        const i = y * W + x, iz = 1 / (z * 1000);
        if (R.depth[i] > iz) continue;
        R.color[i] = pack(mul(tint, 0.25 + 0.5 * clamp01(pr))); R.depth[i] = iz;
        continue;
      }
      if (this.rocksDone) continue; // (its shape's on the card already: render-post.js sceneOnCard)
      // the shape: one of a few, turned its own way, scaled to it
      const sh = shapes[k.seed % shapes.length], ang = (k.seed % 6283) / 1000 + (k.spin || 0) * (o.t || 0), ax = v3.norm([Math.sin(k.seed), Math.cos(k.seed * 1.7), Math.sin(k.seed * 0.3) + 0.2]);
      const S = k.r * 1000, base = v3.mul(dv, 1000);
      const pts = sh.v.map((p) => v3.add(base, v3.mul(rotate(p, ax, ang), S)));
      for (const [a, b, c] of sh.f) {
        const A = pts[a], B = pts[b], C = pts[c];
        let n = v3.cross(v3.sub(B, A), v3.sub(C, A));
        if (v3.dot(n, v3.sub(A, base)) < 0) n = v3.mul(n, -1); // outward
        if (v3.dot(n, A) >= 0) continue; // facing away
        const lam = Math.max(0, v3.dot(v3.norm(n), L));
        R.poly([A, B, C], null, { color: pack(mul(tint, LIGHT.rockAmb + LIGHT.rockLit * lam)) });
      }
    }
  }

  /**
   * The dust among a ring's or a belt's rocks (o.rocks drawn: the thicker the rocks, the more dust), glowing toward the star: the grains
   * forward-scatter its light on to the eye, so looking sunward through the field a haze brightens round the star (scatter.js hgRel,
   * G.BELT_DUST), the more the denser the field (a hazardous site's rocks come three or four times as thick as a quiet one's) and the
   * further the eye's ray has to run through it (to what's drawn there, or HAZE.BELT_REACH km). Added light, over everything drawn.
   */
  beltHaze(o) {
    const P = this.beltHazeOf(o);
    if (!P) return;
    const R = this.R, dep = R.depth, B = R.bytes, { Lf, Lr, Lu, c, g, ga, reach, dens } = P, w = R.w, h = R.h, F = R.focal;
    for (let y = 0; y < h; y++) {
      const dy = -(y + 0.5 - h / 2) / F;
      for (let x = 0; x < w; x++) {
        const dx = (x + 0.5 - w / 2) / F, cT = (Lf + Lr * dx + Lu * dy) / Math.sqrt(1 + dx * dx + dy * dy);
        if (cT < 0.2) continue;
        const k = y * w + x, z = dep[k] > 0 ? Math.min(reach, 1 / (dep[k] * 1000)) : reach;
        const gl = HAZE.BELT_K * dens * (1 - Math.exp(-z / (reach / 3))) * (Math.pow(ga / (ga - 2 * g * cT), 1.5) - 1);
        if (gl < 0.002) continue;
        const i4 = k * 4;
        B[i4] += c[0] * gl; B[i4 + 1] += c[1] * gl; B[i4 + 2] += c[2] * gl;
      }
    }
  }
  /**
   * The numbers of a belt's haze this frame, the same for the processor's loop and the card's pass (render-post.js): the density, the star's direction in
   * the camera's axes (Lf, Lr, Lu), the dust's color, its forward-scattering asymmetry (g, ga), the reach. Null where the field is too thin to show.
   */
  beltHazeOf(o) {
    const dens = Math.min(1, o.rocks.length / HAZE.BELT_ROCKS);
    if (dens <= 0.01) return null;
    const { cam } = o, st = o.scene.star ? o.scene.star.c : [0, 0, 0];
    const Ld = v3.norm(v3.sub(st, cam.p)), Lf = v3.dot(Ld, cam.f), Lr = v3.dot(Ld, cam.r), Lu = v3.dot(Ld, cam.u);
    const tn = o.rocks[0].tint || [150, 140, 128], c = mix(tn, [255, 240, 220], 0.6), g = GSCAT.BELT_DUST, ga = 1 + g * g;
    return { dens, Lf, Lr, Lu, c, g, ga, reach: HAZE.BELT_REACH, K: HAZE.BELT_K };
  }

  // ───────── points of light ─────────
  /**
   * The glow round each lit lamp (a nav light, a beacon, a station's slot lights, a post's lamp, a craft's landing light or
   * headlamp): a soft round halo of its color, added over what's behind it, not where something nearer stands. Its width is the lamp's
   * own seen from here (a floor of a pixel and a half at the picture's size, a ceiling of a few, so it reads from afar and doesn't
   * swamp the view up close), its strength easing out between 1.5 and 6 km, and with the lamp's own level as a blink eases it (no
   * on and off, so no popping); at a float center, so it glides over the pixels as the view moves instead of stepping. Drawn after
   * the beams of light (spotlight), as a layer of the card's frame where the card draws (render-post.js).
   */
  halos(o) {
    if (o.halos === false) return;
    const { cam, t } = o, list = [];
    const view = (w) => { const d = v3.sub(w, cam.p); return [v3.dot(d, cam.r) * 1000, v3.dot(d, cam.u) * 1000, v3.dot(d, cam.f) * 1000]; };
    const push = (w, c, a, size) => {
      const V = view(w), z = V[2];
      if (z < 1.5 || z > HALO_FAR1 || a <= 0.01) return;
      list.push({ V, z, c, a: a * (1 - smoothstep(HALO_FAR0, HALO_FAR1, z)), size, P: w });
    };
    const lampsOf = (mesh, org, f, r, u, colorOf) => {
      for (const L of lampPoints(mesh)) {
        const c = colorOf(L.p), lum = Math.max(c[0], c[1], c[2]) / 255;
        if (lum < 0.12) continue;
        const x = L.v[0], y = L.v[1], z = L.v[2]; // (the lamp in the world: v3.add(org, v3.mul(f x + r y + u z, 0.001)) written out, the same sums in the same order, no array made on the way)
        const w = [org[0] + ((f[0] * x + r[0] * y) + u[0] * z) * 0.001, org[1] + ((f[1] * x + r[1] * y) + u[1] * z) * 0.001, org[2] + ((f[2] * x + r[2] * y) + u[2] * z) * 0.001];
        push(w, c, smoothstep(0.12, 0.9, lum), Math.max(0.3, L.r));
      }
    };
    // (the models, and a handed-over track's chunks (o.track) whether the card draws them or not: their lamps' halos are the processor's either way)
    for (const m of [...(o.models || []), ...this.trackModels(o)]) {
      if (m.dark || m.mesh === 'fauna' || m.mesh === 'speck' || m.mesh === 'settler') continue;
      if (v3.len(v3.sub(m.p, cam.p)) * 1000 > HALO_FAR1 + 400) continue;
      lampsOf(modelMeshOf(m), m.p, m.f, m.r, m.u, (p) => (p.tag === 'padlight' ? (m.pad === p.pad ? (((t * 8 + (p.i || 0)) % 16) < 4 ? LIGHT.padLight : LIGHT.padDim) : mul(p.c, 0.45)) : p.tag === 'roverHeadlight' && m.lights === false ? mul(p.c, 0.12) : modelLamp(p, m, t)));
    }
    const st = o.scene.station;
    if (st) {
      const fr = stationFrame(st, t);
      if (v3.len(v3.sub(cam.p, fr.c)) <= 90) lampsOf(stationMesh(st.type), fr.c, fr.f, fr.r, fr.u, (p) => lampColor(p, t, o.pad));
    }
    // a craft's own lights: a warm point at the lamp (the beam it throws is spotlight's)
    for (const L of o.spots || []) push(L.p, L.c ? L.c : [255, 240, 205], Math.min(1, 0.55 * L.k), 0.4);
    for (const L of o.lamps || []) if (L.d && L.range >= 40 && L.k > 0.5) push(L.p, [255, 244, 220], Math.min(1, 0.5 * L.k), 0.3);
    if (!list.length) return;
    list.sort((a, b) => a.z - b.z);
    const R = this.R, col = R.color, dep = R.depth, BL = this.BL;
    if (this.FX) {
      // (the card: each halo a disc kind of the particle list, its radius and falloff made there from the lamp's size, in render-scale pixels; gpu-fx.js halo)
      for (const h of list.slice(0, HALO_MAX)) { const lum = Math.max(h.c[0], h.c[1], h.c[2]) / 255, norm = 1 / Math.max(0.2, lum); this.FX.halo(h.P, h.size, [h.c[0] * norm, h.c[1] * norm, h.c[2] * norm], h.a); }
      return;
    }
    for (const h of list.slice(0, HALO_MAX)) {
      const cx = W / 2 + (FOCAL * h.V[0]) / h.z, cy = H / 2 - (FOCAL * h.V[1]) / h.z;
      const rad = Math.min(8 * SCALE, Math.max(2.8 * SCALE, (FOCAL * 0.9 * h.size) / h.z));
      if (cx < -rad || cy < -rad || cx > W + rad || cy > H + rad) continue;
      const iz = (1 / (h.z - 0.5)) * 1.03, x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(W - 1, Math.ceil(cx + rad)), y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(H - 1, Math.ceil(cy + rad));
      const lum = Math.max(h.c[0], h.c[1], h.c[2]) / 255, norm = 1 / Math.max(0.2, lum); // (the halo's color at full strength: the lamp's hue, not its dimness; its level is h.a)
      const hc = [h.c[0] * norm, h.c[1] * norm, h.c[2] * norm];
      // (the lamp hidden behind a hull or a station: its halo laid only as much as its own point is seen, from this frame's depth (gpu-fx.js haloSeen, the card's test); not where the card lays the record)
      const seen = !BL && HALO_OCC.on ? haloSeen((x, y) => dep[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))], cx, cy, h.z, h.size, FOCAL, SCALE) : 1;
      if (seen * h.a * 0.7 < 0.004) continue;
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const q = ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) / (rad * rad);
          if (q >= 1) continue;
          const w = seen * h.a * 0.7 * (1 - q) * (1 - q) / (1 + 3 * q); // (a bright middle falling off quickly and reaching 0 at the rim with no slope)
          if (w < 0.004) continue;
          if (BL) { BL.add(x, y, iz, hc, w); continue; } // (recorded for the card's frame)
          const k = y * W + x;
          if (dep[k] > iz) continue;
          const p = col[k];
          col[k] = pack([(p & 255) + hc[0] * w, ((p >>> 8) & 255) + hc[1] * w, ((p >>> 16) & 255) + hc[2] * w]);
        }
    }
  }

  // ───────── the ship's lights, and night vision ─────────
  /**
   * The craft's lights (o.spots: [{ p (world km), d (world dir), range (m), k, inner, outer (rad) }]): each pixel
   * already drawn is lit where the beam reaches it, by its distance from the lamp, how far off the beam's axis it
   * is, and which way it faces (from the depth beside it). Works on everything in the depth buffer: the ground,
   * rocks, the station, ships.
   */
  spotlight(o) {
    const R = this.R, { cam } = o, dep = R.depth, B = R.bytes, hw = W / 2, hh = H / 2;
    const at = (x, y, z) => [((x + 0.5 - hw) / FOCAL) * z, ((hh - y - 0.5) / FOCAL) * z, z];
    for (const L of o.spots) {
      const { tc, lp, ld, izMin, co, ci } = this.spotOf(L, cam);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const k = y * W + x, iz = dep[k];
        if (iz <= izMin) continue;
        const P = at(x, y, 1 / iz), vx = P[0] - lp[0], vy = P[1] - lp[1], vz = P[2] - lp[2], dl = Math.hypot(vx, vy, vz);
        if (dl > L.range || dl < 0.5) continue;
        const cs = (vx * ld[0] + vy * ld[1] + vz * ld[2]) / dl;
        if (cs <= co) continue;
        const cone = coneFalloff(cs, co, ci); // (a smoothstep from the outer angle to the inner: the beam's edge fades, with no line)
        // which way the surface faces, from the pixels beside it (on an edge, a middling guess)
        let face = 0.6;
        const kx = x + 1 < W ? k + 1 : k - 1, ky = y + 1 < H ? k + W : k - W, izx = dep[kx], izy = dep[ky];
        if (izx > 0 && izy > 0 && Math.abs(izx - iz) < iz * 0.08 && Math.abs(izy - iz) < iz * 0.08) {
          const Px = at(x + (x + 1 < W ? 1 : -1), y, 1 / izx), Py = at(x, y + (y + 1 < H ? 1 : -1), 1 / izy);
          const ax = Px[0] - P[0], ay = Px[1] - P[1], az = Px[2] - P[2], bx = Py[0] - P[0], by = Py[1] - P[1], bz = Py[2] - P[2];
          let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
          const nl = Math.hypot(nx, ny, nz) || 1;
          nx /= nl; ny /= nl; nz /= nl;
          if (nx * P[0] + ny * P[1] + nz * P[2] > 0) { nx = -nx; ny = -ny; nz = -nz; } // toward the eye
          face = 0.25 + 0.75 * clamp01(-(nx * vx + ny * vy + nz * vz) / dl);
        }
        const s = L.k * cone * rangeFalloff(dl, L.range) * face; // (near the inverse square, and exactly 0 at the range)
        if (s < 0.0015) continue;
        // a warm white light (its own color, if it has one) added to what's there: it shows in the dark, and hardly at all on ground the sun already lights;
        // the ordered dither (bd) takes the 8-bit steps out of the fade at the beam's edge
        const i4 = k * 4, lum = (B[i4] * 0.3 + B[i4 + 1] * 0.59 + B[i4 + 2] * 0.11) / 255, g = s * (1 - lum) ** 2, bd = bayer(x, y);
        B[i4] += g * (tc[0] + B[i4] * 1.6) + bd; B[i4 + 1] += g * (tc[1] + B[i4 + 1] * 1.6) + bd; B[i4 + 2] += g * (tc[2] + B[i4 + 2] * 1.5) + bd;
      }
    }
  }
  /** One craft light's numbers in the camera's axes (meters), the same for the processor's loop and the card's pass (render-post.js): its tint, place (lp), aim (ld), the nearest depth it can reach (izMin), the cosines of its outer and inner angles. */
  spotOf(L, cam) {
    const tc = L.c || [105, 98, 84], dw = v3.sub(L.p, cam.p);
    const lp = [v3.dot(dw, cam.r) * 1000, v3.dot(dw, cam.u) * 1000, v3.dot(dw, cam.f) * 1000];
    const ld = [v3.dot(L.d, cam.r), v3.dot(L.d, cam.u), v3.dot(L.d, cam.f)];
    return { tc, lp, ld, izMin: 1 / (L.range + Math.hypot(lp[0], lp[1], lp[2])), co: Math.cos(L.outer), ci: Math.cos(L.inner) };
  }
  /**
   * Night vision: what little light there is, amplified into green, with a grain to it, and every edge in the depth
   * buffer drawn bright so shapes read in the dark. Bright things wash out, as they would.
   */
  nightVision(o) {
    const B = this.R.bytes, dep = this.R.depth;
    // the gain: steep at the dark end, so starlight on the ground becomes a picture, bright things washing out
    const amp = SpaceRenderer.nvAmp || (SpaceRenderer.nvAmp = Float32Array.from({ length: 256 }, (_, i) => 1 - Math.exp(-Math.sqrt(i / 255) * 5.5)));
    const f = Math.floor((o.t || 0) * 24);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = y * W + x, i4 = k * 4;
      const lum = Math.round(B[i4] * 0.3 + B[i4 + 1] * 0.59 + B[i4 + 2] * 0.11);
      // empty sky stays darkest (its stars lit), anything solid gets a floor of light, so the ground stands out from it
      let a = amp[Math.min(255, lum)] * 0.88 + (dep[k] > 0 ? 0.12 : 0.02) + (hash(k, f, 77) - 0.5) * 0.06;
      // edges: a jump in depth to the right or below (an object's outline against the sky or what's behind)
      const iz = dep[k], izx = x + 1 < W ? dep[k + 1] : iz, izy = y + 1 < H ? dep[k + W] : iz;
      const big = Math.max(iz, izx, izy);
      if (big > 0 && (Math.abs(izx - iz) > big * 0.12 || Math.abs(izy - iz) > big * 0.12)) a = Math.max(a, 0.78);
      a = clamp01(a);
      B[i4] = 12 + 170 * a * a; B[i4 + 1] = 30 + 225 * a; B[i4 + 2] = 14 + 150 * a * a;
    }
  }

  /** The camera's shake this frame, in picture pixels: [jx, jy] (the picture moved, what's laid over it not). */
  shakeOf(o) {
    const c = o.craft, sh = c ? c.shake : 0;
    return [sh > 0 ? Math.round((hash(Math.floor(o.t * 30), 1, 9) - 0.5) * sh * 8 * SCALE) : 0, sh > 0 ? Math.round((hash(Math.floor(o.t * 30), 2, 9) - 0.5) * sh * 6 * SCALE) : 0];
  }
  compose(ctx, o, air) {
    if (!this.img) return;
    if (o.nightVision) this.nightVision(o);
    const lc = this.layer.getContext('2d');
    lc.putImageData(this.img, 0, 0);
    const [jx, jy] = this.shakeOf(o);
    // at a render scale the canvas is the picture's own pixels: drawn untransformed (put back after)
    ctx.save();
    if (SCALE !== 1) ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(this.layer, jx, jy);
    this.overlays(ctx, ctx, ctx, o);
    ctx.restore();
    void air;
  }
  /**
   * What is laid over the picture with canvas operations: the star's glare, ships in gravitational cruise, explosions and flashes, the
   * tints of skimming a star, gravity drive, charging and a jump's flash. The processor's compose draws them all on the one
   * canvas; the GPU frame (render-post.js) draws them on three, to lay on the card's picture afterward: lite (the added light:
   * flashes, booms, streaks), tint (what's blended over: the fills) and glare (shown only where nothing nearer stands at the
   * star's pixel, which the card tests itself: gpu true leaves that to it and notes the pixel in this.glareAt).
   */
  overlays(lite, tint, glare, o, gpu = false) {
    const c = o.craft, ctx = lite, used = (this.ovUsed = { lite: false, tint: false, glare: false }), OV = gpu ? this.OV : null; // (OV: the card's overlay list, where the card takes the glare, streaks, flashes and tints: render-post.js gpuTail)
    // the star's glare, when you can see it
    const s = this.starAt;
    this.starAt = null;
    this.glareAt = null;
    if (s && s.x > -60 && s.x < W + 60 && s.y > -60 && s.y < H + 60) {
      const seen = gpu || s.k < 0 || this.R.depth[s.k] <= s.iz * 1.0001;
      if (gpu && s.k >= 0) this.glareAt = { x: s.k % W, y: (s.k / W) | 0, iz: s.iz };
      // (in a giant's air, as much of it as comes through the haze)
      const gMap = !!(OV && this.airFrame && this.airFog && this.airFog.tL && !SpaceRenderer.oldGcAir && !SpaceRenderer.oldAirFx); // (the card's air with its fog map: the glare dimmed by it, through all of it (its last distance), not by the processor's one ray)
      const k = (this.airFrame && !gMap ? this.airFrame.A.through(Math.max(0, Math.min(W - 1, s.x)), Math.max(0, Math.min(H - 1, s.y)), 1e9) : 1) * (o.glareK ?? 1); // (glareK: Continuum's jump fading the system out or in)
      if (seen && k > 0.01) {
        if (OV) { const P = OV.dirAt(s.x, s.y), tz = s.k >= 0 ? s.iz : -1, gk = k * giantGlareK(o.scene && o.scene.star, s.r), fk = gMap ? 1e6 : 0; OV.glow(P, Math.max(3, Math.min(60, s.r * 1.2)), [255, 255, 255], 0.5 * gk, tz, false, fk); OV.glow(P, Math.max(10, Math.min(160, s.r * 3 + 12)), s.c, 0.35 * gk, tz, false, fk); } // (gk: giantstar.js, a giant's glare weaker as its disc grows: the card's only) // (the card's: a glow at the star's direction, the test of what stands in front there made by the card)
        else { used.glare = true; glare.globalCompositeOperation = 'lighter'; glowS(glare, [255, 255, 255], s.x, s.y, Math.max(3, Math.min(60, s.r * 1.2)), 0.5 * k); glowS(glare, s.c, s.x, s.y, Math.max(10, Math.min(160, s.r * 3 + 12)), 0.35 * k); glare.globalCompositeOperation = 'source-over'; }
      }
    }
    // in a giant's air, each flash below seen through as much of it as lies between (as the star's glare is)
    const thru = (p, q) => (this.airFrame && q ? this.airFrame.A.through(Math.max(0, Math.min(W - 1, q.x)), Math.max(0, Math.min(H - 1, q.y)), v3.len(v3.sub(p, o.cam.p))) : 1);
    // (the card's air with its fog map this frame (render-post.js airLay): the streaks and flashes carry their distance and the card dims each of their pixels by the map, the card's own march; the processor's
    // one ray per thing (thru) is left for what is still drawn on a canvas. Before: SpaceRenderer.oldGcAir)
    const fogMap = !!(OV && this.airFrame && this.airFog && this.airFog.tL && !SpaceRenderer.oldGcAir && !SpaceRenderer.oldAirFx);
    if (OV) OV.air = fogMap ? this.airFog : null;
    const kmTo = (p) => v3.len(v3.sub(p, o.cam.p));
    // ships in gravitational cruise: too small to see at that scale, so each a shooting star, its dust trailing back along its course; in a giant's air seen through as much of it as lies between
    // (it was laid on at full strength over the cloud decks, tested only against the depth: SpaceRenderer.oldAirFx, docs/air-occlusion/README.md)
    for (const sh0 of o.scShips || []) {
      if (fogMap) { const sh = { ...sh0, fogKm: Math.max(1e-3, kmTo(sh0.p)), seenLazy: () => thru(sh0.p, SpaceRenderer.project(o.cam, sh0.p)) }; this.streakLayer(o, sh); continue; } // (seenLazy: only for a streak that falls back to a canvas, one bent by a lens)
      const k = this.airFrame && !SpaceRenderer.oldAirFx ? thru(sh0.p, SpaceRenderer.project(o.cam, sh0.p)) : 1;
      if (k < 0.01) continue;
      const sh = k < 0.999 ? { ...sh0, seen: k } : sh0;
      if (gpu && this.streakLayer) this.streakLayer(o, sh); else { used.lite = true; this.streak(ctx, o, sh); }
    }
    // ships blowing up
    for (const b of o.booms || []) {
      const k = thru(b.p, SpaceRenderer.project(o.cam, b.p));
      if (k < 0.01) continue;
      if (OV && OV.cardBoom) { boomRecords(OV, b, o.scene.star ? o.scene.star.c : null, k); continue; } // (the card's, GPU stage 5g: glows, sparks and segments in the world, no canvas)
      used.lite = true;
      ctx.globalAlpha = k; this.boom(ctx, o.cam, b, o.scene.star ? o.scene.star.c : [0, 0, 0]); ctx.globalAlpha = 1;
    }
    // ships jumping in and out, hit, struck: a flash where it happens
    for (const fl of this.flashes) {
      const sp = SpaceRenderer.project(o.cam, fl.p);
      if (!sp) continue;
      if (fogMap) { const P = OV.rel(fl.p), s = Math.max(1e-3, kmTo(fl.p)); OV.glow(P, 6 + 26 * fl.k, fl.c || [170, 200, 255], 0.7 * fl.k, -1, false, s); OV.glow(P, 3 + 6 * fl.k, [255, 255, 255], 0.9 * fl.k, -1, false, s); continue; } // (dimmed by the card's fog map at its distance)
      const k = thru(fl.p, sp);
      if (k < 0.01) continue;
      if (OV) { const P = OV.rel(fl.p); OV.glow(P, 6 + 26 * fl.k, fl.c || [170, 200, 255], 0.7 * fl.k * k); OV.glow(P, 3 + 6 * fl.k, [255, 255, 255], 0.9 * fl.k * k); continue; } // (the card's: glows in the world)
      used.lite = true;
      ctx.globalCompositeOperation = 'lighter';
      glowS(ctx, fl.c || [170, 200, 255], sp.x, sp.y, 6 + 26 * fl.k, 0.7 * fl.k * k); glowS(ctx, [255, 255, 255], sp.x, sp.y, 3 + 6 * fl.k, 0.9 * fl.k * k);
      ctx.globalCompositeOperation = 'source-over';
    }
    // skimming a star: its light floods in, hotter as the heat climbs (not a giant's air: its fuel's skimmed in the dark)
    if (OV) {
      // (the card's: the tints are numbers, blended in one pass over the frame; the charging glow is a glow at the middle of the view)
      OV.tint = tintOf(c, !!(c && c.air && c.air.skim >= c.scoop - 1e-6));
      if (OV.tint && OV.tint.flash > 0 && !o.cockpit && (o.models || []).some((m) => m.id === 'ship' && m.gc && (m.gc.flash > 0.01 || m.gc.ripple > 0))) OV.tint.flash *= 0.25; // (the gravity drive engaging or dropping seen from outside: the seat's whiteout would hide the nozzles' flash, gc-fx.js)
      if (OV.tint && OV.tint.charge != null) { const q = OV.tint.charge; OV.glow(OV.dirAt(W / 2, H / 2), TINT.charge.r0 + q * TINT.charge.r1, TINT.charge.c, TINT.charge.a0 + q * TINT.charge.a1); OV.tint.charge = null; if (!(OV.tint.skim || OV.tint.sup || OV.tint.flash > 0)) OV.tint = null; }
      return;
    }
    if (c && c.scoop > 0.03 && !(c.air && c.air.skim >= c.scoop - 1e-6)) {
      const k = Math.min(1, c.scoop), hot = Math.min(1, c.heat || 0);
      used.tint = true;
      tint.fillStyle = `rgba(255,${Math.round(150 - 60 * hot)},60,${(0.06 + 0.16 * k + 0.12 * hot).toFixed(3)})`; tint.fillRect(0, 0, W, H);
      for (let i = 0; i < 10; i++) { rect(tint, [255, 140, 60], 0, 0, W, i, 0.02 * k); rect(tint, [255, 140, 60], 0, H - i, W, i, 0.02 * k); }
    }
    if (c && c.mode === 'gravity') { used.tint = true; tint.fillStyle = 'rgba(40,80,170,0.10)'; tint.fillRect(0, 0, W, H); for (let i = 0; i < 14; i++) rect(tint, [60, 110, 220], 0, 0, W, i, 0.012); }
    if (c && c.mode === 'charging') { used.lite = true; ctx.globalCompositeOperation = 'lighter'; glowS(ctx, [120, 170, 255], W / 2, H / 2, 40 + (c.charge / 4) * 120, 0.06 + (c.charge / 4) * 0.18); ctx.globalCompositeOperation = 'source-over'; }
    if (c && c.flash > 0) { used.tint = true; tint.fillStyle = `rgba(220,235,255,${Math.min(0.85, c.flash * 1.5)})`; tint.fillRect(0, 0, W, H); }
  }

  /** A ship in gravitational cruise: a bright head and a tail of dust behind it, longer the faster it goes; behind nearer things, hidden. */
  streak(ctx, o, sh, at = null, rec = null) {
    const cam = o.cam, d = v3.len(v3.sub(sh.p, cam.p));
    if (d < 40 || d > 6e6) return false;
    const q = SpaceRenderer.project(cam, sh.p);
    if (!q || q.x < -20 || q.y < -20 || q.x > W + 20 || q.y > H + 20) return false;
    // out in a black hole's field, or beyond it: every bit of it seen through the lens (bent, and doubled past the shadow)
    const bent = this.lensBends(o, sh.p), see = bent ? (x, y) => this.lensed(x, y) : (x, y) => [[x, y, 1]];
    if (rec && bent && !rec.lens) return null; // (the card draws the straight streak; one bent by a black hole's lens, with the lens handed over (GPU stage 5g), by its own pass: else here, on a canvas)
    const xi = Math.floor(q.x), yi = Math.floor(q.y);
    // (behind a world or the station: where the processor holds the depth; with `at` (the GPU frame, whose depth is on the card) the pixel and its depth are noted there for the card to test)
    if (!bent && !rec && xi >= 0 && yi >= 0 && xi < W && yi < H) { if (at) { at.x = xi; at.y = yi; at.iz = 1 / (q.z * 1000); } else if (this.R.depth[yi * W + xi] > 1 / (q.z * 1000)) return false; }
    if (!bent && occluder(o.scene, cam.p, sh.p)) return false; // (behind a world drawn too small or far to have filled the depth)
    const back = SpaceRenderer.project(cam, v3.sub(sh.p, v3.mul(sh.dir, Math.max(1, d * 0.05))));
    let tx = 0, ty = 0;
    if (back) { tx = back.x - q.x; ty = back.y - q.y; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l; }
    const fast = clamp01(sh.speed / (C_KMS * 15)), near = clamp01(1 - Math.log10(d / 40) / 5.2), len = back ? Math.round(12 + 20 * fast + 10 * near) : 0;
    if (rec) { rec.streak(rec.rel(sh.p), back ? rec.rel(v3.sub(sh.p, v3.mul(sh.dir, Math.max(1, d * 0.05)))) : null, fast, near, !!bent, sh.seen ?? 1, sh.fogKm || 0); return true; } // (the card draws the tail and the head from these: gpu-overlays.js; bent: through the lens, its pass; seen: what a giant's air lets through; fogKm: or the card's fog map reads it)
    const seen = sh.seen ?? (sh.seenLazy ? sh.seenLazy() : 1); // (seenLazy: a streak the card's fog map would have dimmed, drawn on a canvas instead: the processor's ray)
    if (seen < 0.01) return false;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = seen;
    const dot = (x, y, c, a) => { for (const [x2, y2, b] of see(x, y)) { ctx.fillStyle = `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${(a * b).toFixed(3)})`; ctx.fillRect(Math.round(x2), Math.round(y2), 1, 1); } };
    for (let i = len; i >= 1; i--) {
      const k = i / len, c = mix([255, 255, 255], [130, 170, 255], k), a = (1 - k) * 0.95;
      dot(q.x + tx * i, q.y + ty * i, c, a);
      if (k < 0.45) dot(q.x + tx * i - ty, q.y + ty * i + tx, c, a); // two pixels wide near the head
      if (i % 3 === 0 && hash(i, Math.floor(o.t * 8), 3) < 0.5) dot(q.x + tx * i + ty, q.y + ty * i - tx, c, a); // a little dust off to the side
    }
    for (const [x2, y2, b] of see(q.x, q.y)) glowS(ctx, [255, 255, 255], x2, y2, (2.4 + 1.6 * near) * (0.6 + 0.4 * b), 0.95 * b);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    return true;
  }

  /**
   * An explosion, in the world, staged over three seconds: the flash; fire
   * puffs swelling out and cooling from white through orange to smoke; a
   * shockwave ring; fragments tumbling away trailing embers; secondary blasts. sun: where the star is (world km): the smoke and
   * the fragments' dust, seen with it behind the blast, forward-scatter its light on toward the eye (scatter.js, G.DEBRIS) and glow.
   */
  boom(ctx, cam, b, sun = null) {
    const S = b.size / 1000, t = b.age, seed = b.seed || 1;
    const P = (d, r) => SpaceRenderer.project(cam, v3.add(b.p, v3.mul(d, r)));
    const dir = (i, s) => { const z = hash(i, 1, s) * 2 - 1, a = hash(i, 2, s) * TAU, q = Math.sqrt(1 - z * z); return [q * Math.cos(a), q * Math.sin(a), z]; };
    const c0 = SpaceRenderer.project(cam, b.p);
    if (!c0) return;
    const px1 = (FOCAL * S) / Math.max(1e-4, c0.z); // the ship's length in pixels, at that distance
    const fs = sun ? fwdBoost(GSCAT.DEBRIS, HAZE.DEBRIS_K, v3.dot(v3.norm(v3.sub(sun, b.p)), v3.norm(v3.sub(b.p, cam.p)))) - 1 : 0; // (how much the smoke glows, sunward)
    const fire = (u) => (u < 0.15 ? [255, 255, 230] : u < 0.35 ? mix([255, 240, 160], [255, 170, 60], (u - 0.15) / 0.2) : u < 0.6 ? mix([255, 170, 60], [200, 60, 30], (u - 0.35) / 0.25) : mix([200, 60, 30], [60, 56, 56], Math.min(1, (u - 0.6) / 0.4)));
    ctx.globalCompositeOperation = 'lighter';
    // the flash
    if (t < 0.25) glowS(ctx, [255, 255, 240], c0.x, c0.y, Math.max(6, px1 * 2.2), 1 - t / 0.25);
    // the shockwave: a ring in a plane of its own, racing out
    if (t < 0.9) {
      const n = dir(7, seed), e1 = v3.norm(v3.cross(n, [0, 0, 1])), e2 = v3.cross(n, e1), R = S * (0.5 + t * 4.5);
      for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU, q = P(v3.add(v3.mul(e1, Math.cos(a)), v3.mul(e2, Math.sin(a))), R); if (q) rect(ctx, [170, 200, 255], q.x, q.y, 1, 1, 0.7 * (1 - t / 0.9)); }
    }
    // the fireball: puffs swelling out, cooling as they go
    for (let i = 0; i < 14; i++) {
      const delay = hash(i, 3, seed) * 0.35, u = (t - delay) / 2.4;
      if (u <= 0 || u >= 1) continue;
      const q = P(dir(i, seed), S * (0.15 + 0.9 * Math.sqrt(u)));
      if (!q) continue;
      const rr = Math.max(1.5, px1 * (0.25 + 0.6 * Math.sqrt(u)));
      const c = fire(u);
      if (u < 0.6) glowS(ctx, c, q.x, q.y, rr, 0.75 * (1 - u));
      else {
        ctx.globalCompositeOperation = 'source-over'; glowS(ctx, c, q.x, q.y, rr * 1.2, 0.35 * (1 - u));
        ctx.globalCompositeOperation = 'lighter';
        if (fs > 0.02) glowS(ctx, mix(c, [255, 232, 200], 0.6), q.x, q.y, rr * 1.2, Math.min(0.7, 0.2 * (1 - u) * fs));
      }
    }
    // secondary blasts
    for (const [i, at] of [[1, 0.35], [2, 0.7]]) if (t > at && t < at + 0.5) { const q = P(dir(20 + i, seed), S * 0.6); if (q) glowS(ctx, [255, 220, 150], q.x, q.y, Math.max(3, px1 * 0.7), 1 - (t - at) / 0.5); }
    // fragments, tumbling out with a trail of embers
    for (let i = 0; i < 30; i++) {
      const d = dir(40 + i, seed), sp = S * (0.8 + hash(i, 4, seed) * 2.2), k = Math.max(0, 1 - t / 3);
      const a = P(d, sp * t), z = P(d, sp * Math.max(0, t - 0.12));
      if (!a || !z) continue;
      const hot = i % 3 !== 0;
      line(ctx, hot ? [255, 150, 60] : [150, 150, 160], z.x, z.y, a.x, a.y, (hot ? 0.8 : 0.5) * k);
      if (Math.sin(t * 20 + i) > 0) rect(ctx, hot ? [255, 220, 160] : [200, 200, 210], a.x, a.y, 1, 1, k);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /** Where a world point is on screen (and how far in front), or null behind the eye. */
  /** The ring rocks' few shapes (made once): { v, f } each. */
  static shapes() { return SpaceRenderer.rockShapes || (SpaceRenderer.rockShapes = rockShapes()); }
  static project(cam, p) {
    const d = v3.sub(p, cam.p), z = v3.dot(d, cam.f);
    if (z <= 0) return null;
    return { x: W / 2 + (FOCAL * v3.dot(d, cam.r)) / z, y: H / 2 - (FOCAL * v3.dot(d, cam.u)) / z, z };
  }
  /** The same, in the picture's own pixels (320×180) whatever the render scale: for what the HUD draws over it. */
  static projectPicture(cam, p) {
    const d = v3.sub(p, cam.p), z = v3.dot(d, cam.f);
    if (z <= 0) return null;
    return { x: W0 / 2 + (FOCAL0 * v3.dot(d, cam.r)) / z, y: H0 / 2 - (FOCAL0 * v3.dot(d, cam.u)) / z, z };
  }
}

/** A few rock shapes: an icosahedron, its corners pushed in and out. */
function rockShapes() {
  const t = (1 + Math.sqrt(5)) / 2;
  const V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((p) => v3.norm(p));
  const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  return Array.from({ length: 6 }, (_, s) => ({ v: V.map((p, i) => v3.mul(p, 0.62 + 0.55 * hash(i, s, 4242))).map((p, i) => [p[0] * (1 + 0.4 * hash(s, 9, i)), p[1], p[2] * (0.75 + 0.3 * hash(s, 7, i))]), f: F }));
}

export { CELLS };
