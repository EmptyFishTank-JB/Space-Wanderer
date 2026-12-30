// The near sea on the graphics card (the GPU roadmap's races stage 2: sea-draw.js SeaPass's water, drawn where the eye is low over the sea: flying low over any ocean world,
// at the ocean station, in water racing). Pure, so it's tested in Node: the shader is gpu-sea-glsl.js's, the WebGL2 calls gpu-sea-draw.js's.
//
// WHAT THE PROCESSOR DOES. SeaPass marches a ray to each of the picture's 320 x 180 cells over the waves of one frame's grids (sea-field.js: the swell's trains summed on two
// grids, the wind's sea by two FFTs a frame), shades each cell (sea-draw.js near(), seaLight), and far off shades the sea as the ball from orbit (seaFar).
//
// WHAT THE CARD DOES. The same sea as a mesh, drawn by depth like any model, in the one GPU frame (src/render/gpu/frame.js), so the ocean station, the buoys, the gates, the racers and
// the track's chunks sit in the water and cut it exactly:
//   - the WAVES are evaluated in the vertex shader on a camera-centered clipmap of rings (a grid of cells GRID.cell m for the first 96 x 96 (to 48 m), then rings of twice the cell, each
//     covering twice the reach: the cells grow with the distance, vertices snapped to the plane the waves are laid on so they don't swim). The wave model is the processor's own
//     function of the place and the mission's clock: the swell is the anchor's TRAINS summed in the shader (each a sine from the train's own wave number, amplitude and phase now,
//     worked out here in float64 and reduced so the card only ever sees small numbers: sea.js seaSample, the flight's contact, the pool tide of src/walk/moonpool.js and the
//     racing physics read these same trains), faded by the grid's texel as the processor's grids fade them (trainFade); the wind's sea is the spectrum's two FFT grids of sea-fft.js,
//     worked out on the processor once a frame and uploaded as textures with their mips (the card reads the mip the vertex's cell, or the pixel, spans, as windAt does).
//   - the SHADING is sea-draw.js's, per pixel: the pixel's own waves (the trains and the wind grids at the pixel's footprint) for the normal, seaLight's sky, Fresnel, glint and
//     whitecaps (the gpu-ocean-glsl.js library the far ocean uses), the sky's clouds in the water, sunlight through a crest, foam, the lamps' pools, the haze; far off the sea as the
//     ball from orbit, blended where the processor blends it (a pixel 40 to 80 m across). The slow terms (the clouds' shadow, the reflected sheet, the far wind, the mottle, the
//     far sea's color) are worked out at a grid of nodes every four cells of the 320 x 180 picture, as the processor does, by a tiny pass of its own, and blended between.
//   - BEYOND THE MESH (the sea whose pixel is 80 m across or more: the far ocean) one full-screen pass finds the mean sea's sphere and shades it as gpu-ocean.js does the ball.
// Nothing here is 320 x 180: the picture's size and focal length are the caller's; the cell the processor shades the water in is `focal / scale` of the picture (F1), so a finer
// render scale draws the same sea finer (the processor's cells are 320 x 180 at any scale; the card shades every pixel).
//
// WHAT IT DRAWS (canDrawSea): the sea in one anchor's patch of the world, or up to four where patches meet (GPU stage 3b, job 2: a cube's corner has three, the middle of four cells' corners four): the open sea, deep, and (GPU stage 3b, job 1) the shallows and a surveyed coast: Damian 1020's reef
// (the swell turned over its bed by the coast's table, the surf), a shore's wash and its depth's colors, the waves cut by the depth (openFactor's table). Declined to the processor's pass: Blackwater's
// storm (its weight on the near grids) and a card that fails. The CPU stays the fallback in every case, the same frame.
import { anchorFor, anchorsAt, oceanOf, phaseNow, planeXY, trainFade, coxMunk, WATER, coastWavesOf, openFactor, COAST_LAM, seaMaskOf, deanDepth, blendShore } from './sea.js';
import { latticeOf } from './shore.js';
import { LEVELS, toBodyDir } from './sea-field.js';
import { FAR_M, depthMapOf, hazeBeta } from './sea-draw.js';
import { SEA_LAMP } from './lighting.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { OH, OFLAG, OCEAN_FLOATS, stormOf, putLiquid } from './gpu-ocean.js';
import { liquidOf } from './liquid.js';
import { BLACKWATER, hasCoast, stormWeight } from './coast.js';
import { stormBlock } from './gpu-storm.js';
import { cloud3dSlots } from './gpu-cloud3d.js';
import { getSeaLook, seaLookFrame } from './sea-look.js';
import { FOAM_RATE, foamClock, washPhase, driftOffset, STREAK_SCALE, SPUME_SCALE, rainOffsets, flashClock } from './card-time.js';

const TAU = Math.PI * 2;
/** The mesh's numbers: the first grid's cell (m) and cells a side, the rings' count and cell grow by two; where the processor's near and far shading meet (a pixel's size on the water, m). */
export const GRID = { cell: 1, G: 96, maxLevels: 16, footNear: 40, footFar: 80 };
/** How deep the water must be everywhere the mesh reaches for the card to draw it (m): the processor's own `deep` (90 m, sea-draw.js near()) with a crest's height on top. */
export const DEEP_M = 120;
/** The trains an anchor's patch holds in the block (a world's sea has 3 swell trains, 5 of the wind's and up to 3 short ones), and how many patches' seas the card blends (anchorsAt gives one, two where two cells meet, three at a cube's corner and four where four cells' corners meet: the most there are). */
export const MAX_TRAINS = 16, MAX_ANCHORS = 4;

/** (BED, COAST_LAYERS, KO_N, KO_DEEP below.) The block's layout (vec4 indexes), the card's `uS`. The shader's #defines are made from this (SH_NAME), so none can drift. */
const L = ['VIEW', 'EYE', 'CF', 'CR', 'CU', 'L', 'ET', 'NT', 'UT', 'LT', 'PL0', 'PL1', 'DF', 'INV', 'WIND', 'WIND2', 'SKY', 'SKY2', 'FLG', 'LIMB', 'RIM', 'CCOL', 'GRID', 'GRID2', 'STORM', 'STORM2', 'STORM3', 'CLV', 'CLV2', 'CLV3', 'CLV4', 'CLV5', 'CLV6', 'CLV7', 'CLW0', 'CLW1', 'CLW2', 'CLW3', 'CLW4', 'CFOG', 'CFA0', 'CFB0', 'CFT0', 'CFA1', 'CFB1', 'CFT1', 'TIME', 'TIME2', 'RAIN', 'SHORE', 'SHORE2', 'LIQ', 'LOOK', 'LOOK2', 'LOOK3'];
export const SH = {};
L.forEach((n, i) => { SH[n] = i; });
SH.LAMPS = L.length; // the lamps: two vec4 each (p, range; d, k)
SH.SNAP = SH.LAMPS + 2 * SEA_LAMP.max; // each level's lattice origin (plane meters from the point under the eye), two to a vec4
/** The shallows and the coast (stage 3b): COAST (the floor's source, the coast grid's origin, texel and size), KO (the depth's cut on the waves, openFactor, KO_N samples over 0 to 15 m: four a vec4), CI (each of the 16 trains' layer in the coast table, 0 none). */
SH.COAST = SH.SNAP + (GRID.maxLevels >> 1); SH.KO = SH.COAST + 1; SH.CI = SH.KO + 16;
SH.AN = SH.CI + 4; // the patches' seas, AN_STRIDE vec4s each (below)
/** An anchor's vec4s: its corner weights, its weight field's origin and 1 / span and its train count, its plane's map onto the eye's, each wind grid's offset and size (two vec4s a grid), its trains (two vec4s each). */
export const AN = { W: 0, P: 1, M: 2, C0: 3, C0B: 4, C1: 5, C1B: 6, S: 7, TR: 8 };
/** (S, stage 3b job 3: the point of the patch's plane under the eye's plane origin (x, y), z 1 where the patch is Blackwater's own sea (its trains and its spectrum, weighted by the storm's reach; 2 where its reach is off the wind grids: its trains alone), w 1 where it is the eye's own anchor's storm: its trains reach past the grids too.) */
export const AN_STRIDE = AN.TR + 2 * MAX_TRAINS;
SH.N = SH.AN + MAX_ANCHORS * AN_STRIDE;
export const SEA_VEC4 = SH.N;
export const SEA_FLOATS = SH.N * 4;

/** The flags (FLG.w's bits): the eye is over the clouds' sheet, the world has clouds, waves show at all, a limb color, a rim color. */
/** The floor's source (SH.COAST.x): the open sea's deep (no floor to look up), the map's depth (Damian's own), a shore's beach profile by its distance (Earth and the generated worlds), a water world's 4 km. */
export const BED = { DEEP: 0, MAP: 1, BEACH: 2, OCEAN: 3 };
/** Layers of the coast's table: the floor and surf, and a layer for each of the long trains the reef turns. */
export const COAST_LAYERS = 1 + 4, KO_N = 64, KO_DEEP = 15;
export const SFLAG = { ABOVE: 1, CLOUDS: 2, WAVES: 4, LIMB: 8, RIM: 16, ATMO: 32, BALLAIR: 64, NCLOUD: 128, C3D: 256 };

/** The nodes: every four cells of the 320 x 180 picture (sea-draw.js NG_W x NG_H). */
export const NODES = { w: 81, h: 46, step: 4 };

const sm = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const SLANT = Float32Array.from({ length: 1026 }, (_, i) => Math.pow(Math.max(0.02, Math.min(i, 1024) / 1024), 0.7));
/** sea-draw.js slant(): how much a pixel stretches along the water seen at cosine mu. */
export const slant = (mu) => { const f = (mu > 0.02 ? (mu < 1 ? mu : 1) : 0.02) * 1024, i = f | 0; return SLANT[i] + (SLANT[i + 1] - SLANT[i]) * (f - i); };

/**
 * The clipmap for a frame: how many levels, the first cell, and the reach (m from the eye, along an axis), by the lens (F1: the focal length over the render scale: what a
 * cell of the 320 x 180 picture spans) and the eye's height H (m). The reach is where the processor's far shading is fully in (a pixel GRID.footFar m across, the most
 * the slant ever lets it be) held to the far sea's own start (FAR_M); the first cell is the card's finest the wind sea's shortest grid shows (GRID.cell), coarser where the eye is
 * so high a cell would be under a pixel (never finer than a quarter of a pixel's width straight down).
 */
export function gridPlan(F1, H, G = GRID) {
  const reach = Math.min(FAR_M, G.footFar * F1);
  let cell = G.cell;
  const px = Math.max(0, H) / F1; // a pixel straight down
  while (cell < px * 0.5 && cell < 64) cell *= 2;
  let levels = 1;
  while (levels < G.maxLevels && (G.G / 2) * cell * 2 ** (levels - 1) < reach) levels++;
  const half = (G.G / 2) * cell * 2 ** (levels - 1), quads = G.G * G.G + (levels - 1) * 3 * (G.G * G.G) / 4;
  // (quads: those that are left once each ring's middle is given to the finer level, and the index buffer draws no others (meshIndices); verts: the lattice points they use, each worked out once (or a
  // little over, where the card's vertex cache drops one); the mesh is a draw a level)
  return { cell, G: G.G, levels, reach, half, quads, issued: quads, tris: quads * 2, ringQuads: (3 * G.G * G.G) / 4, verts: (G.G + 1) * (G.G + 1) + (levels - 1) * ((G.G + 1) * (G.G + 1) - (G.G / 2 - 1) * (G.G / 2 - 1)), draws: levels };
}

/**
 * The mesh's index buffer for one level: the quads of a G x G lattice of G + 1 vertices a side (vertex j (G + 1) + i), in strips STRIP quads wide so the card's vertex cache reuses each vertex.
 * hole: null for the finest level (all of it), else [kx, ky] (-1, 0 or 1: how many of the level's cells the finer level's middle is from its own, snapHole), whose G / 2 x G / 2 quads are left out.
 */
export const STRIP = 12;
export function meshIndices(G = GRID.G, hole = null, out = []) {
  const W = G + 1;
  out.length = 0;
  for (let i0 = 0; i0 < G; i0 += STRIP) for (let j = 0; j < G; j++) for (let i = i0; i < Math.min(G, i0 + STRIP); i++) {
    if (hole && Math.abs(i + 0.5 - G / 2 - hole[0]) < G / 4 && Math.abs(j + 0.5 - G / 2 - hole[1]) < G / 4) continue;
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    out.push(a, b, c, b, d, c);
  }
  return out;
}
/** A level's hole, [kx, ky] in its own cells, from the block packSea made (the two levels' snapped origins). */
export function snapHole(B, level, cell) {
  const at = (l, q) => B[(SH.SNAP + (l >> 1)) * 4 + (l & 1) * 2 + q];
  const k = (q) => Math.max(-1, Math.min(1, Math.round((at(level - 1, q) - at(level, q)) / cell)));
  return [k(0), k(1)];
}

/** The level a plane distance d (m, along an axis) falls in, and its cell: the first whose half-width holds it. */
export function levelOf(plan, d) {
  for (let l = 0; l < plan.levels; l++) if (d <= (plan.G / 2) * plan.cell * 2 ** l) return { level: l, cell: plan.cell * 2 ** l };
  return null;
}

/** The sea at a place's footprint: the grids the processor reads (sea-draw.js near()): the fade's texel by distance (m, along the plane) and the pixel's size. */
export function trainTexel(dist, foot) {
  // the processor's grids: 2 m texels to 96 m, 8 m to 480 m (inside(): a level's last eighth is left), the trains themselves past (the pixel's half): eased between, here, where it steps
  const a = sm((dist - 96) / 32), b = sm((dist - 480) / 32);
  const s = 2 + (8 - 2) * a;
  return s + (Math.max(foot * 0.5, 0.01) - s) * b;
}

/** A train's weight at a texel s m: sea.js trainFade of its length over the texel. */
export const trainWeight = (lam, s) => trainFade(lam / s);

/**
 * The patches whose seas are at the eye, as the processor's sea field blends them (sea-field.js windSeas, levelWaves): one, or two to four where cells meet (three at a cube's corner). For each: its anchor, its sea
 * (the wind's spectrum), the weights of its sea at the four corners of the coarsest grid (its span laid round the eye: LEVELS), and its plane's map onto the eye's (xb = P0 + a dx + b dy, the
 * processor's own linear map over the grid, extended past it as the processor extends it). Null for the whole where a patch is Blackwater's own (its storm).
 */
export function seaAnchors(body, A0, XY0) {
  const Lv = LEVELS[LEVELS.length - 1], { s, N } = Lv, span = s * (N - 1);
  const x0 = Math.round(XY0[0] / (2 * s)) * 2 * s - (N / 2) * s, y0 = Math.round(XY0[1] / (2 * s)) * 2 * s - (N / 2) * s, d = [0, 0, 0];
  toBodyDir(A0, x0 + span / 2, y0 + span / 2, d);
  const set = anchorsAt(body, d, []).map((o) => o.A);
  // (GPU stage 3b: a coast's anchor is the card's: the reef's turned trains are its own table; the storm's reach is canDrawSea's test, and Blackwater's own patch the processor's)
  if (set.length > MAX_ANCHORS) return null;
  const corners = [[x0, y0], [x0 + span, y0], [x0, y0 + span], [x0 + span, y0 + span]];
  const cw = corners.map(([x, y]) => { toBodyDir(A0, x, y, d); const an = anchorsAt(body, d, []); return set.map((B) => { const f = an.find((o) => o.A === B); return f ? f.w : 0; }); });
  const out = [];
  set.forEach((B, bi) => {
    const w = [cw[0][bi], cw[1][bi], cw[2][bi], cw[3][bi]];
    if (Math.max(...w) < 1e-4) return;
    const one = set.length === 1 && B === A0, P0 = [0, 0], Pi = [0, 0], Pj = [0, 0];
    toBodyDir(A0, x0, y0, d); planeXY(B, d, P0);
    toBodyDir(A0, x0 + span, y0, d); planeXY(B, d, Pi);
    toBodyDir(A0, x0, y0 + span, d); planeXY(B, d, Pj);
    const e = { A: B, O: oceanOf(B), w: one ? [1, 1, 1, 1] : w, x0, y0, span, P0: one ? [x0, y0] : P0, M: one ? [1, 0, 0, 1] : [(Pi[0] - P0[0]) / span, (Pi[1] - P0[1]) / span, (Pj[0] - P0[0]) / span, (Pj[1] - P0[1]) / span], one };
    out.push(e);
    // (stage 3b, job 3: Blackwater's own sea on the coast's anchor's plane, a patch of its own: its three swell trains and its 28 m/s spectrum, weighted by the storm's reach at each point as the
    // processor's grids weight them, wS; the trains past the grids too, farWaves, at the eye's own anchor's plane. Only where the reach is within the far sea of the eye.)
    if (B.stormSea && B.coast && stormInReach(e, [x0, y0])) out.push({ ...e, O: oceanOf(B, true), storm: true, trains: stormTrains(B), windOn: stormOnGrid(e) });
  });
  return out.length > MAX_ANCHORS ? null : out;
}
/**
 * Whether the storm's reach comes onto the coarsest grid (sea-field.js windSeas' own test, on the patch's plane): where it does not, its spectrum's grids are not worked out or sent (no pixel reads them: the
 * far points read the trains alone), and only its swell's trains are in the patch.
 */
export function stormOnGrid(e) {
  const [ax, ay, bx, by] = e.M, x = [], y = [];
  for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { x.push(e.P0[0] + (ax * i + bx * j) * e.span); y.push(e.P0[1] + (ay * i + by * j) * e.span); }
  const x0 = Math.min(...x), x1 = Math.max(...x), y0 = Math.min(...y), y1 = Math.max(...y);
  return !(x1 < BLACKWATER.x - BLACKWATER.ax || x0 > BLACKWATER.x + BLACKWATER.ax || y1 < BLACKWATER.y - BLACKWATER.ay || y0 > BLACKWATER.y + BLACKWATER.ay);
}
/** Blackwater's swell trains, longest first (sea-draw.js farS's order: the card sums them as the processor's far sea does). */
export const stormTrains = (A) => (A.farS ??= A.storm && A.coast ? A.storm.slice().sort((a, b) => b.lam - a.lam) : null);
/**
 * Whether Blackwater's sea can be anywhere the card draws round the eye: the storm's ellipse (its reach) within the far sea's reach (FAR_M) of the point under the eye, or on the coarsest grid's span,
 * on the patch's own plane. (a is a seaAnchors entry: where its plane is the eye's own, XY0 is the point under the eye.)
 */
export function stormInReach(a, XY0) {
  const R = FAR_M + a.span, bx = BLACKWATER.x, by = BLACKWATER.y;
  const x = a.one ? XY0[0] : a.P0[0], y = a.one ? XY0[1] : a.P0[1];
  return !(x + R < bx - BLACKWATER.ax || x - R > bx + BLACKWATER.ax || y + R < by - BLACKWATER.ay || y - R > by + BLACKWATER.ay);
}

/**
 * Whether the card draws this frame's near sea, and why not. F: SeaPass.setup's frame numbers (the pass run with f.gpu), f the frame it was given, view { W, H, FOCAL, scale }.
 * { ok, reason, A0, anchors (seaAnchors'), plan (gridPlan) }. The test is cheap (no grid is worked out): the eye's patches, their coasts and the depth round it.
 */
export function canDrawSea(F, f, view) {
  const no = (reason) => ({ ok: false, reason });
  const body = F.body;
  if (!body || !body.seas) return no('no sea');
  const A0 = anchorFor(body, F.nE);
  const anchors = seaAnchors(body, A0, F.XY0);
  if (!anchors) return no('more patches than the card holds (with Blackwater\'s sea)');
  if (!anchors.some((a) => a.A === A0 && !a.storm)) return no('the eye\'s patch is not in the blend');
  const F1 = view.FOCAL / (view.scale || 1);
  const plan = gridPlan(F1, F.H);
  const bed = bedMode(body, A0);
  return { ok: true, reason: '', A0, anchors, plan, bed, ko: bed === BED.OCEAN ? null : (A0.koT ??= koTable(body, A0)), coast: A0.coast ? coastWavesOf(body, A0) : null };
}

/**
 * Whether the card's sea will take a frame from this eye (body-fixed, km), before SeaPass.setup has worked the frame's numbers out: the same patches canDrawSea asks of, so the answer is its own.
 * render-post.js drops a water world's ball step on it (the ball sits 23 m under the sea: under 1 km of eye height the card's ball declines it, and the processor's ball brought the frame back).
 */
export function seaTakesFrame(body, eyeB, view) {
  if (!body || !body.seas) return false;
  const l = Math.hypot(eyeB[0], eyeB[1], eyeB[2]), nE = [eyeB[0] / l, eyeB[1] / l, eyeB[2] / l], A0 = anchorFor(body, nE);
  return canDrawSea({ body, nE, XY0: planeXY(A0, nE, [0, 0]), H: (l - body.R) * 1000 }, null, view).ok;
}

/** The floor's source for a body (BED): Damian's map and coast, a water world's ocean, the beach profile elsewhere. */
export const bedMode = (body, A0) => (hasCoast(body) ? BED.MAP : body.type === 'water_world' ? BED.OCEAN : BED.BEACH);

/**
 * The floor's depth (m, down from the mean sea) at a plane point (dx, dy m from the plane's origin, the point under the eye) as the shader's sBedAt works it, in float64: the map's texels
 * through the EYE's plane (F.T0, dfu, dfv: one linear map, whatever patches' seas lie over it, so the floor does not know of a patch seam), the map's depth (Damian's), a shore's beach
 * profile by the mask's distance to land (Earth and the generated worlds), a water world's 4 km. The coast's own grid, where the point is on it, is the caller's (P.coast.bed).
 */
export function floorAt(F, P, dx, dy) {
  const bed = P.bed ?? BED.DEEP;
  if (bed === BED.DEEP) return 1e4;
  if (bed === BED.OCEAN) return 4000;
  const { T0, dfu, dfv, J } = F, det = J[0] * J[3] - J[1] * J[2], qx = (J[3] * dx - J[1] * dy) / det, qy = (-J[2] * dx + J[0] * dy) / det; // (the picture's frame the map is laid in: the shader's INV)
  const fu0 = T0[0] + dfu[0] * qx + dfu[1] * qy, fv0 = T0[1] + dfv[0] * qx + dfv[1] * qy;
  if (bed === BED.BEACH) {
    const M = seaMaskOf(F.body), fu = ((fu0 % TEX_W) + TEX_W) % TEX_W, fv = Math.min(TEX_H - 1.001, Math.max(0, fv0)), i0 = fu | 0, j0 = fv | 0;
    const lat = (fv / (TEX_H - 1) - 0.5) * Math.PI, Rm = F.Rm, du = (TAU * Rm * Math.max(0.05, Math.cos(lat))) / TEX_W, dv = (Math.PI * Rm) / (TEX_H - 1);
    let best = 4e5;
    for (let dj = -3; dj <= 3; dj++) {
      const j = j0 + dj;
      if (j < 0 || j >= TEX_H) continue;
      for (let di = -3; di <= 3; di++) {
        const i = (((i0 + di) % TEX_W) + TEX_W) % TEX_W;
        if (M[j * TEX_W + i]) continue;
        const cx = i0 + di, ex = Math.max(cx - fu, 0, fu - (cx + 1)) * du, ey = Math.max(j - fv, 0, fv - (j + 1)) * dv;
        best = Math.min(best, Math.hypot(ex, ey));
      }
    }
    // (the drawn and felt coast's own distance, where its square has the point: the shader's)
    const R = P.shore;
    if (R) {
      const L = F.lat || (F.lat = shoreMap(F, R)), x = L[0] + L[2] * dx + L[3] * dy, y = L[1] + L[4] * dx + L[5] * dy;
      if (x >= 0 && y >= 0 && x < R.n - 1 && y < R.n - 1) {
        const i = x | 0, j = y | 0, a = x - i, b = y - j, D = R.dist, o = j * R.n + i;
        best = blendShore((D[o] * (1 - a) + D[o + 1] * a) * (1 - b) + (D[o + R.n] * (1 - a) + D[o + R.n + 1] * a) * b, best);
      }
    }
    return Math.min(liquidOf(F.body).maxDepth, deanDepth(best));
  }
  const D = depthMapOf(F.body, F.tex), fu = ((fu0 % TEX_W) + TEX_W) % TEX_W, fv = Math.min(TEX_H - 1.001, Math.max(0, fv0)), i0 = fu | 0, j0 = fv | 0, i1 = i0 + 1 < TEX_W ? i0 + 1 : 0, a = fu - i0, b = fv - j0;
  return (D[j0 * TEX_W + i0] * (1 - a) + D[j0 * TEX_W + i1] * a) * (1 - b) + (D[(j0 + 1) * TEX_W + i0] * (1 - a) + D[(j0 + 1) * TEX_W + i1] * a) * b;
}

/**
 * The card's map from the eye's plane (d, m) to a shore square's texels: [x0, y0, dx/de, dx/dn, dy/de, dy/dn], worked out by the lattice coordinates of points 500 m each way (F.nE, F.E, F.Nn:
 * the point under the eye and its east and north).
 */
export function shoreMap(F, R) {
  const at = (e, n) => { const Rm = F.Rm, q = [F.nE[0] * Rm + F.E[0] * e + F.Nn[0] * n, F.nE[1] * Rm + F.E[1] * e + F.Nn[1] * n, F.nE[2] * Rm + F.E[2] * e + F.Nn[2] * n], l = Math.hypot(...q); return latticeOn(F.body, R.F, [q[0] / l, q[1] / l, q[2] / l]); };
  const J = F.J, det = J[0] * J[3] - J[1] * J[2];
  // (d is the anchor plane's meters from the eye's point: the eye's own east and north are that taken back through the plane's map)
  const o = at(0, 0), e = at(500, 0), n = at(0, 500), ex = (e[0] - o[0]) / 500, ey = (e[1] - o[1]) / 500, nx = (n[0] - o[0]) / 500, ny = (n[1] - o[1]) / 500;
  return [o[0] - R.i0, o[1] - R.j0, (ex * J[3] - nx * J[2]) / det, (-ex * J[1] + nx * J[0]) / det, (ey * J[3] - ny * J[2]) / det, (-ey * J[1] + ny * J[0]) / det];
}
/** A direction's lattice coordinates on a given face (a little past its edge too: the square may cross it). */
function latticeOn(body, F, n) {
  const i = F >> 1, s = F & 1 ? 1 : -1, ai = n[i] * s, N = latticeOf(body, n).N;
  return [((n[(i + 1) % 3] / ai + 1) / 2) * N, ((n[(i + 2) % 3] / ai + 1) / 2) * N];
}

/** openFactor's cut by depth as the card holds it: KO_N samples from 0 to KO_DEEP m (1 beyond), read with a linear blend (the shader's koOf). */
export function koTable(body, A0, out = new Float32Array(KO_N)) {
  for (let i = 0; i < KO_N; i++) out[i] = openFactor(body, A0, (i / (KO_N - 1)) * KO_DEEP);
  return out;
}
/** The shader's koOf, in float64: the open factor at a depth (m) from the table. */
export function koAt(T, depth) {
  if (depth >= KO_DEEP) return 1;
  const t = (Math.max(depth, 0) / KO_DEEP) * (KO_N - 1), i = t | 0, a = t - i;
  return T[i] + (T[Math.min(i + 1, KO_N - 1)] - T[i]) * a;
}
/** The coast's table for the card: the layers (floor and surf, then each turned train's C, S, K as the processor holds them: gpu-sea-draw.js uploads them) and the trains' index into it. */
export function coastLayers(G, trains) {
  const layer = new Array(trains.length).fill(0);
  let k = 1;
  const order = [];
  trains.forEach((t, i) => { if (G.C[i] && k < COAST_LAYERS) { layer[i] = k++; order.push(i); } });
  return { layer, order };
}

// ───────── the wind's sea on the card ─────────
const mipBufs = new WeakMap();
/**
 * A cascade's surface at the moment now (the processor's FFT), in the old textures' layout: the card works its own grids out now (sea-gfft.js), so this is for the tests' comparisons: per mip, RGBA32F texels [h, dh/dx, dh/dy, foam] and R32F the
 * slopes' hidden variance. The arrays are kept on the cascade and refilled (nothing is made again). Returns { n: [mip sizes], rgba: [Float32Array], v: [Float32Array], bytes }.
 */
export function packCascade(c, mt, foamK) {
  const S = c.surface(mt, foamK);
  let P = mipBufs.get(c);
  if (!P) {
    P = { n: S.mips.map((m) => m.n), rgba: S.mips.map((m) => new Float32Array(m.n * m.n * 4)), v: S.mips.map((m) => new Float32Array(m.n * m.n)), bytes: 0 };
    P.bytes = S.mips.reduce((s, m) => s + m.n * m.n * 20, 0);
    mipBufs.set(c, P);
  }
  S.mips.forEach((m, k) => {
    const d = m.d, A = P.rgba[k], V = P.v[k];
    for (let o = 0, n = m.n * m.n; o < n; o++) { const q = o * 5, a = o * 4; A[a] = d[q]; A[a + 1] = d[q + 1]; A[a + 2] = d[q + 2]; A[a + 3] = d[q + 4]; V[o] = d[q + 3]; }
  });
  return P;
}

/**
 * How tall the sea's crests stand (m): the swell's trains summed at a grid of points round the eye (33 x 33 spaced 8 m: the 2 m grid's own span) and each wind grid's highest crest, about
 * WAVE_PEAK times its standard deviation (the card works the grids out itself and nothing reads them back: the processor's field.amax is the grids' own highest texel). Held to 0.3 m at the least.
 */
export const WAVE_PEAK = 3.3;
export function waveAmax(A0, O, mt, storm = null) {
  const T = A0.farT || (A0.farT = A0.trains.slice().sort((a, b) => b.lam - a.lam));
  let top = 0;
  for (let j = -16; j <= 16; j++) for (let i = -16; i <= 16; i++) {
    let h = 0;
    for (const t of T) { const w = trainFade(t.lam / 2); if (w > 0) h += t.a * w * Math.sin(t.kx * i * 8 + t.ky * j * 8 + phaseNow(t, mt)); }
    if (Math.abs(h) > top) top = Math.abs(h);
  }
  let wind = 0;
  for (const c of O.cascades) wind += WAVE_PEAK * Math.sqrt(c.variance);
  // (Blackwater's own: its three trains and its spectrum's crests, on top where the storm's sea is in reach)
  if (storm) {
    for (const t of storm.trains) top += t.a;
    for (const c of storm.windOn ? storm.O.cascades : []) wind += WAVE_PEAK * Math.sqrt(c.variance);
  }
  return Math.max(0.3, top + wind);
}

/**
 * The block for a frame (into out, a Float32Array of SEA_FLOATS; the tests pass a Float64Array). F: SeaPass.setup's numbers with f.gpu; P: canDrawSea's plan; view: { W, H, FOCAL, scale }.
 * Every number is worked out here in float64 and handed small: the plane's origin is the point under the eye, the trains' phases are reduced to a turn there, the cascades' offsets
 * to one repeat. Returns out.
 */
export function packSea(F, P, view, out = new Float32Array(SEA_FLOATS)) {
  out.fill(0);
  const put = (j, a = 0, b = 0, c = 0, d = 0) => { const k = j * 4; out[k] = a; out[k + 1] = b; out[k + 2] = c; out[k + 3] = d; };
  const { A0, anchors, plan } = P, scale = view.scale || 1, F1 = view.FOCAL / scale, J = F.J, XY0 = F.XY0;
  const flags = (F.above ? SFLAG.ABOVE : 0) | (F.clouds ? SFLAG.CLOUDS : 0) | (F.waves ? SFLAG.WAVES : 0) | (F.limb ? SFLAG.LIMB : 0) | (F.rimC ? SFLAG.RIM : 0) | (F.atmo ? SFLAG.ATMO : 0);
  { const L = liquidOf(F.body); put(SH.LIQ, L.maxDepth, L.sigMin, 0, 0); } // (its liquid's lake profile and calm floor: liquid.js)
  put(SH.VIEW, view.W, view.H, view.FOCAL, F1);
  put(SH.EYE, F.H, F.Rm, F.curve, F.slide);
  put(SH.CF, ...F.cf); put(SH.CR, ...F.cr); put(SH.CU, ...F.cu);
  put(SH.L, F.L[0], F.L[1], F.L[2], F.Lh);
  put(SH.ET, ...F.Et); put(SH.NT, ...F.Nt); put(SH.UT, ...F.Ut); put(SH.LT, ...F.Lt);
  put(SH.PL0, XY0[0], XY0[1], J[0], J[1]);
  put(SH.PL1, J[2], J[3], F.T0[0], F.T0[1]);
  put(SH.DF, F.dfu[0], F.dfu[1], F.dfv[0], F.dfv[1]);
  const det = J[0] * J[3] - J[1] * J[2];
  put(SH.INV, J[3] / det, -J[1] / det, -J[2] / det, J[0] / det);
  put(SH.WIND, F.windE, F.windN, 0, F.streak);
  // (the clocks, each reduced in float64 to what its effect repeats in: card-time.js; the mission time itself is far past what a float32 holds)
  put(SH.TIME, foamClock(F.mt, FOAM_RATE.lace), foamClock(F.mt, FOAM_RATE.wash), foamClock(F.mt, FOAM_RATE.surf), washPhase(F.mt));
  put(SH.TIME2, driftOffset(F.drift, STREAK_SCALE), driftOffset(F.drift, SPUME_SCALE));
  put(SH.RAIN, ...rainOffsets(F.mt));
  put(SH.WIND2, F.spume, F.U, F.wc, F.sig2CM);
  put(SH.SKY, F.skyC[0], F.skyC[1], F.skyC[2], F.skyA);
  // (the card's look, sea-look.js: the haze thinned to a clear day's 60 km and back to the processor's in murk; the murk, the moon's glitter, the twinkle's clock)
  const LK = getSeaLook() || seaLookFrame(null, null, 0);
  put(SH.SKY2, F.skyK, F.atmo, F.beta * LK.hazeK, F.sheetK);
  put(SH.LOOK, 1, LK.murk, LK.moon ? LK.moon.k : 0, LK.clock);
  if (LK.moon) { const D = LK.moon.D, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; put(SH.LOOK2, dot(D, F.E), dot(D, F.Nn), dot(D, F.nE), 0); put(SH.LOOK3, ...LK.moon.rgb, LK.hazeK); } else put(SH.LOOK3, 0, 0, 0, LK.hazeK);
  put(SH.FLG, flags, F.wOrb, waveAmax(A0, anchors.find((a) => a.A === A0 && !a.storm).O, F.mt, anchors.find((a) => a.storm) || null), 0);
  put(SH.LIMB, ...(F.limb || [0, 0, 0]), 0); put(SH.RIM, ...(F.rimC || [0, 0, 0]), 0);
  put(SH.CCOL, F.CC[0], F.CC[1], F.CC[2], flashClock(F.mt));
  { const c3 = cloud3dSlots(F.body, F.H, P.c3steps || 0, F.tex, F.cloudOff ?? (F.X && F.X.off) ?? 0); put(SH.CLV4, c3[12], c3[13], c3[14], c3[15]); put(SH.CLV, c3[0], c3[1], c3[2], c3[3]); put(SH.CLV2, c3[4], c3[5], c3[6], c3[7]); put(SH.CLV3, c3[8], c3[9], c3[10], c3[11]); } // (the cloud volume's: gpu-cloud3d.js; no steps, the sheet alone)
  put(SH.GRID, 0, 0, plan.cell, plan.G);
  for (let l = 0; l < plan.levels; l++) {
    const c2 = 2 * plan.cell * 2 ** l, ox = Math.round(XY0[0] / c2) * c2 - XY0[0], oy = Math.round(XY0[1] / c2) * c2 - XY0[1], k = (SH.SNAP + (l >> 1)) * 4 + (l & 1) * 2;
    out[k] = ox; out[k + 1] = oy;
  }
  const a0 = Math.max(0, anchors.findIndex((a) => a.A === A0 && !a.storm));
  put(SH.GRID2, plan.half, plan.levels, anchors.length, a0);
  // Blackwater's towers, rain and lightning (gpu-storm.js): where the storm is in sight (SeaPass.setup's stormXY)
  const sb = A0.coast && A0.stormSea ? stormBlock(F, XY0) : null;
  if (sb) { put(SH.STORM, ...sb.storm); put(SH.STORM2, ...sb.storm2); put(SH.STORM3, ...sb.storm3); }
  // each patch's sea: the weights at the grid's corners and where the eye is in it, its plane's map, its wind grids, its trains moved onto the eye's plane (wave numbers by the map, the
  // phase now taken to the plane's origin: float64, reduced to a turn) so the card sums every patch's waves in one set of coordinates
  anchors.forEach((a, k) => {
    const b = SH.AN + k * AN_STRIDE, off = [XY0[0] - a.x0, XY0[1] - a.y0], [ax, ay, bx, by] = a.M;
    put(b + AN.W, ...a.w);
    put(b + AN.P, off[0], off[1], 1 / a.span, 0);
    put(b + AN.M, ax, ay, bx, by);
    // (the point of this patch's plane under the eye's plane origin)
    const xb = a.P0[0] + ax * off[0] + bx * off[1], yb = a.P0[1] + ay * off[0] + by * off[1];
    const tail = Math.max(0, coxMunk(a.storm ? BLACKWATER.U : a.A.st.U) - a.O.sig2), mod = (v, Lm) => ((v % Lm) + Lm) % Lm;
    a.O.cascades.forEach((c, ci) => {
      put(b + (ci ? AN.C1 : AN.C0), mod(xb, c.L), mod(yb, c.L), 1 / c.L, c.texel);
      put(b + (ci ? AN.C1B : AN.C0B), c.N, Math.log2(c.N) + 1, tail, 0);
    });
    const T = a.storm ? a.trains : (a.A.farT ??= a.A.trains.slice().sort((p, q) => q.lam - p.lam)), n = Math.min(MAX_TRAINS, T.length);
    out[(b + AN.P) * 4 + 3] = n;
    put(b + AN.S, xb, yb, a.storm ? (a.windOn ? 1 : 2) : 0, a.storm && a.A === A0 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const t = T[i], kx = t.kx * ax + t.ky * ay, ky = t.kx * bx + t.ky * by;
      let ph = (t.kx * xb + t.ky * yb + phaseNow(t, F.mt)) % TAU; if (ph < 0) ph += TAU;
      put(b + AN.TR + 2 * i, kx, ky, t.a, ph); put(b + AN.TR + 2 * i + 1, t.q, t.lam, 0, 0);
    }
  });
  // the floor: its source, the coast's grid, the depth's cut on the waves, which of the long trains the reef turns (the sorted order the trains are held in)
  const G = P.coast || null;
  put(SH.COAST, P.bed ?? BED.DEEP, G ? G.x0 : 0, G ? G.s : 1, G ? G.n : 0);
  if (P.ko) for (let i = 0; i < KO_N; i++) out[SH.KO * 4 + i] = P.ko[i]; else for (let i = 0; i < KO_N; i++) out[SH.KO * 4 + i] = 1;
  if (G) {
    const T = A0.farT ?? (A0.farT = A0.trains.slice().sort((p, q) => q.lam - p.lam)), cl = coastLayers(G, A0.trains);
    T.forEach((t, i) => { if (i < MAX_TRAINS) out[SH.CI * 4 + i] = cl.layer[A0.trains.indexOf(t)]; });
  }
  // the drawn and felt coast's square (shore.js), where the draw has one: its place under the eye and how it changes a meter east and north
  if (P.shore && P.bed === BED.BEACH) {
    const L = shoreMap(F, P.shore);
    put(SH.SHORE, L[0], L[1], P.shore.n, 1); put(SH.SHORE2, L[2], L[3], L[4], L[5]);
  }
  // the lamps' pools
  const lamps = F.lamps || [];
  for (let i = 0; i < Math.min(SEA_LAMP.max, lamps.length); i++) {
    const l = lamps[i];
    put(SH.LAMPS + 2 * i, l.p[0], l.p[1], l.p[2], l.range); put(SH.LAMPS + 2 * i + 1, l.d[0], l.d[1], l.d[2], l.k);
  }
  return out;
}

/**
 * The library's block (the far ocean's `Ocean`, gpu-ocean.js packOcean's layout, the slots the water's functions read): the map's clouds, the cumulus, Blackwater's storm, the sky, the
 * sea's strength, the air's dust, from this frame's seaFarCtx (F.X). Into out (OCEAN_FLOATS).
 */
export function packSeaLib(F, view, out = new Float32Array(OCEAN_FLOATS)) {
  out.fill(0);
  const X = F.X, K = X.K, put = (j, a = 0, b = 0, c = 0, d = 0) => { const k = j * 4; out[k] = a; out[k + 1] = b; out[k + 2] = c; out[k + 3] = d; };
  const flags = (K.C ? OFLAG.CLOUDS : 0) | (K.cu > 0 ? OFLAG.CUMULUS : 0) | (K.storm ? OFLAG.STORM : 0) | (F.beta ? OFLAG.HAZE : 0);
  put(OH.VIEW, view.W, view.H, view.FOCAL);
  put(OH.GEO, F.rKm, K.rKm, K.seed, 0);
  put(OH.CC, ...X.CC, F.atmo || 0);
  put(OH.LIMB, 0, 0, 0, flags);
  put(OH.GLOWC, 0, 0, 0, X.dust || 0);
  put(OH.SKY, ...X.skyC, X.skyA);
  put(OH.SEA, F.beta || 0, X.seaK, X.off, X.body.b && X.body.b.authored === 'damian' ? 1 : 0);
  put(OH.CU, K.cu, K.cuP, K.cuMean, K.kmT);
  putLiquid(put, X.body);
  if (K.storm) {
    const G = stormOf();
    put(OH.SN0, ...K.storm.n0, K.storm.Rm); put(OH.SE, ...K.storm.e, 0); put(OH.SN, ...K.storm.n, 0);
    put(OH.SG0, G.nx, G.ny, G.d, 0); put(OH.SG1, G.x0, G.y0, BLACKWATER.x, BLACKWATER.y);
  }
  return out;
}

// ───────── the waves, as the shader works them (the tests' twin; the same arithmetic, in float64) ─────────
const clamp01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t);
/**
 * The swell and the wind sea's height and slopes at a plane point (dx, dy m from the plane's origin, the point under the eye), as gpu-sea-glsl.js sums them from the block packSea made (B):
 * every patch's trains weighted by its corner weights' bilinear (near: the processor's grids), the eye's own patch's alone beyond them (the processor's trains past its grids), and the
 * wind grids (cascades: [per anchor, [cascade surfaces]], their mips read as the pixel's foot says). cell: the vertex's cell or the pixel's footprint (m). Returns { h, he, hn, hw (the wind's
 * height alone) }. floor (stage 3b: the shallows and the coast): { G (the coast's grid, coastWavesOf's), order (coastLayers' order), depthOf(dx, dy) (the floor's depth off the coast's grid, m) }:
 * the depth cuts the trains the reef does not turn (the block's open-factor table) and the wind's sea, the coast's trains are turned by its table.
 */
export function waveAt(B, dx, dy, foot, cascades = null, cellFloor = 0, floor = null) {
  const g = (j, k) => B[j * 4 + k], K = g(SH.GRID2, 2) | 0, a0 = g(SH.GRID2, 3) | 0, dist = Math.max(Math.abs(dx), Math.abs(dy));
  const sm = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); }, a = sm((dist - 96) / 32), b = sm((dist - 480) / 32);
  const sN = Math.max(2 + 6 * a, cellFloor), sF = Math.max(Math.max(foot * 0.5, 0.01), cellFloor);
  // (the floor: the coast's grid where the point is on it, else the map's depth; ko the depth's cut, koAt's)
  let dep = 1e4, gi = -1, ga = 0, gb = 0;
  const G = floor && floor.G;
  if (floor) {
    if (G) { const fx = (g(SH.PL0, 0) + dx - G.x0) / G.s, fy = (g(SH.PL0, 1) + dy - G.x0) / G.s; if (fx >= 0 && fy >= 0 && fx < G.n - 1 && fy < G.n - 1) { const i = fx | 0, j = fy | 0; gi = j * G.n + i; ga = fx - i; gb = fy - j; } }
    dep = gi >= 0 ? -(G.bed[gi] * (1 - ga) + G.bed[gi + 1] * ga) * (1 - gb) - (G.bed[gi + G.n] * (1 - ga) + G.bed[gi + G.n + 1] * ga) * gb : floor.depthOf ? floor.depthOf(dx, dy) : 1e4;
  }
  const KOT = (() => { const T = new Float32Array(KO_N); for (let i = 0; i < KO_N; i++) T[i] = B[SH.KO * 4 + i]; return T; })(), ko = floor ? koAt(KOT, dep) : 1;
  const bil = (A, n) => (A[gi] * (1 - ga) + A[gi + 1] * ga) * (1 - gb) + (A[gi + n] * (1 - ga) + A[gi + n + 1] * ga) * gb;
  const trains = (k, s, kk = 1, coast = false) => {
    const base = SH.AN + k * AN_STRIDE, n = g(base + AN.P, 3) | 0;
    let h = 0, he = 0, hn = 0;
    for (let i = 0; i < n; i++) {
      const T = base + AN.TR + 2 * i, w = trainFade(g(T + 1, 1) / s);
      if (w <= 0) continue;
      const p = g(T, 0) * dx + g(T, 1) * dy + g(T, 3), c = Math.cos(p), sn = Math.sin(p), am = g(T, 2) * w, li = coast && gi >= 0 ? (B[SH.CI * 4 + i] + 0.5) | 0 : 0;
      if (li > 0) {
        const ti = floor.order[li - 1], C = bil(G.C[ti], G.n) / 8192, S = bil(G.S[ti], G.n) / 8192, K = bil(G.K[ti], G.n) / 32, q = c * C - sn * S;
        h += am * (sn * C + c * S); he += am * g(T, 0) * K * q; hn += am * g(T, 1) * K * q;
      } else { h += am * sn * kk; he += am * g(T, 0) * c * kk; hn += am * g(T, 1) * c * kk; }
    }
    return [h, he, hn];
  };
  // (Blackwater's patch: the storm's reach at the point on the patch's plane, the shader's stormWG)
  const stormAtK = (k) => {
    const base = SH.AN + k * AN_STRIDE, x = g(base + AN.S, 0) + g(base + AN.M, 0) * dx + g(base + AN.M, 2) * dy, y = g(base + AN.S, 1) + g(base + AN.M, 1) * dx + g(base + AN.M, 3) * dy;
    return stormWeight(x, y);
  };
  const weight = (k) => {
    const base = SH.AN + k * AN_STRIDE, u = clamp01((dx + g(base + AN.P, 0)) * g(base + AN.P, 2)), v = clamp01((dy + g(base + AN.P, 1)) * g(base + AN.P, 2));
    const w = (g(base, 0) * (1 - u) + g(base, 1) * u) * (1 - v) + (g(base, 2) * (1 - u) + g(base, 3) * u) * v;
    return g(base + AN.S, 2) > 0.5 ? w * stormAtK(k) : w;
  };
  let h = 0, he = 0, hn = 0;
  if (b < 1) for (let k = 0; k < K; k++) { const w = weight(k), isStorm = g(SH.AN + k * AN_STRIDE + AN.S, 2) > 0.5, t = trains(k, sN, isStorm ? 1 : ko, !!G && k === a0 && !isStorm); h += w * t[0] * (1 - b); he += w * t[1] * (1 - b); hn += w * t[2] * (1 - b); }
  if (b > 0) {
    const t = trains(a0, sF); h += b * t[0]; he += b * t[1]; hn += b * t[2];
    // (Blackwater's trains past the grids, by the storm's reach alone: farWaves)
    for (let k = 0; k < K; k++) if (g(SH.AN + k * AN_STRIDE + AN.S, 3) > 0.5) { const w = stormAtK(k), ts = trains(k, sF); h += b * w * ts[0]; he += b * w * ts[1]; hn += b * w * ts[2]; }
  }
  let hw = 0, sx = 0, sy = 0;
  if (cascades) {
    for (let k = 0; k < K; k++) {
      const base = SH.AN + k * AN_STRIDE, w = weight(k) * ko;
      if (w <= 1e-4 || g(base + AN.S, 2) > 1.5) continue;
      const ax = g(base + AN.M, 0), ay = g(base + AN.M, 1), bx = g(base + AN.M, 2), by = g(base + AN.M, 3);
      let ah = 0, asx = 0, asy = 0;
      cascades[k].forEach((c, ci) => {
        const C = base + (ci ? AN.C1 : AN.C0), cx = g(C, 0) + ax * dx + bx * dy, cy = g(C, 1) + ay * dx + by * dy, mips = c.S.mips, nm = mips.length - 1, texel = c.texel;
        const lod = foot > texel ? Math.log2(foot / texel) : 0;
        if (lod >= nm - 1) return;
        const m0 = Math.floor(lod), fr = lod - m0;
        for (let q = 0; q < 2; q++) {
          const wq = q ? fr : 1 - fr;
          if (wq < 0.004) continue;
          const M = mips[Math.min(m0 + q, nm)], n = M.n, msk = n - 1, off = 0.5 - 0.5 / (c.N / n), fx = cx / M.texel - off, fy = cy / M.texel - off, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy;
          const r0 = (iy & msk) * n, r1 = ((iy + 1) & msk) * n, c0 = ix & msk, c1 = (ix + 1) & msk, D = M.d;
          const w00 = (1 - u) * (1 - v) * wq, w10 = u * (1 - v) * wq, w01 = (1 - u) * v * wq, w11 = u * v * wq, o = [(r0 + c0) * 5, (r0 + c1) * 5, (r1 + c0) * 5, (r1 + c1) * 5];
          ah += D[o[0]] * w00 + D[o[1]] * w10 + D[o[2]] * w01 + D[o[3]] * w11;
          asx += D[o[0] + 1] * w00 + D[o[1] + 1] * w10 + D[o[2] + 1] * w01 + D[o[3] + 1] * w11;
          asy += D[o[0] + 2] * w00 + D[o[1] + 2] * w10 + D[o[2] + 2] * w01 + D[o[3] + 2] * w11;
        }
      });
      hw += w * ah; sx += w * (ax * asx + ay * asy); sy += w * (bx * asx + by * asy);
    }
  }
  return { h: h + hw, he: he + sx, hn: hn + sy, hw };
}

export { hazeBeta, WATER };
