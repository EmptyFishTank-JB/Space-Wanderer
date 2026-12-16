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
// WHAT IT DRAWS (canDrawSea): the open sea, deep, in one anchor's patch of the world: the ocean station and its races, any water world, the open ocean of a world with seas away from
// its shores. Where the eye's patch is a surveyed coast (Damian 1020's reef: the swell refracted over a bed, surf, Blackwater's own sea), shallows, or a band where two patches' seas
// meet, the processor's pass draws it as ever. The CPU stays the fallback in every case, the same frame.
import { anchorFor, anchorsAt, oceanOf, phaseNow, planeXY, trainFade, coxMunk, WATER } from './sea.js';
import { LEVELS, toBodyDir } from './sea-field.js';
import { FAR_M, depthMapOf, hazeBeta } from './sea-draw.js';
import { SEA_LAMP } from './lighting.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { OH, OFLAG, OCEAN_FLOATS, stormOf } from './gpu-ocean.js';
import { BLACKWATER } from './coast.js';

const TAU = Math.PI * 2;
/** The mesh's numbers: the first grid's cell (m) and cells a side, the rings' count and cell grow by two; where the processor's near and far shading meet (a pixel's size on the water, m). */
export const GRID = { cell: 1, G: 96, maxLevels: 16, footNear: 40, footFar: 80 };
/** How deep the water must be everywhere the mesh reaches for the card to draw it (m): the processor's own `deep` (90 m, sea-draw.js near()) with a crest's height on top. */
export const DEEP_M = 120;
/** The trains an anchor's patch holds in the block (a world's sea has 3 swell trains, 5 of the wind's and up to 3 short ones), and how many patches' seas the card blends (where two meet). */
export const MAX_TRAINS = 16, MAX_ANCHORS = 2;

/** The block's layout (vec4 indexes), the card's `uS`. The shader's #defines are made from this (SH_NAME), so none can drift. */
const L = ['VIEW', 'EYE', 'CF', 'CR', 'CU', 'L', 'ET', 'NT', 'UT', 'LT', 'PL0', 'PL1', 'DF', 'INV', 'WIND', 'WIND2', 'SKY', 'SKY2', 'FLG', 'LIMB', 'RIM', 'CCOL', 'GRID', 'GRID2'];
export const SH = {};
L.forEach((n, i) => { SH[n] = i; });
SH.LAMPS = L.length; // the lamps: two vec4 each (p, range; d, k)
SH.SNAP = SH.LAMPS + 2 * SEA_LAMP.max; // each level's lattice origin (plane meters from the point under the eye), two to a vec4
SH.AN = SH.SNAP + (GRID.maxLevels >> 1); // the patches' seas, AN_STRIDE vec4s each (below)
/** An anchor's vec4s: its corner weights, its weight field's origin and 1 / span and its train count, its plane's map onto the eye's, each wind grid's offset and size (two vec4s a grid), its trains (two vec4s each). */
export const AN = { W: 0, P: 1, M: 2, C0: 3, C0B: 4, C1: 5, C1B: 6, TR: 7 };
export const AN_STRIDE = AN.TR + 2 * MAX_TRAINS;
SH.N = SH.AN + MAX_ANCHORS * AN_STRIDE;
export const SEA_VEC4 = SH.N;
export const SEA_FLOATS = SH.N * 4;

/** The flags (FLG.w's bits): the eye is over the clouds' sheet, the world has clouds, waves show at all, a limb color, a rim color. */
export const SFLAG = { ABOVE: 1, CLOUDS: 2, WAVES: 4, LIMB: 8, RIM: 16, ATMO: 32 };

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
  // (quads: those that are left once each ring's middle is given to the finer level; issued: the draw call's, the middles' quads collapsed in the vertex shader; the sea's draw calls: the mesh's one, the far sea's, the nodes' and the sky's)
  return { cell, G: G.G, levels, reach, half, quads, issued: levels * G.G * G.G, tris: quads * 2, ringQuads: (3 * G.G * G.G) / 4, draws: levels > 1 ? 2 : 1 };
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
 * The patches whose seas are at the eye, as the processor's sea field blends them (sea-field.js windSeas, levelWaves): one, or two where two patches' cells meet. For each: its anchor, its sea
 * (the wind's spectrum), the weights of its sea at the four corners of the coarsest grid (its span laid round the eye: LEVELS), and its plane's map onto the eye's (xb = P0 + a dx + b dy, the
 * processor's own linear map over the grid, extended past it as the processor extends it). Null for the whole where a patch is a coast, or more than MAX_ANCHORS meet (a cube's corner).
 */
export function seaAnchors(body, A0, XY0) {
  const Lv = LEVELS[LEVELS.length - 1], { s, N } = Lv, span = s * (N - 1);
  const x0 = Math.round(XY0[0] / (2 * s)) * 2 * s - (N / 2) * s, y0 = Math.round(XY0[1] / (2 * s)) * 2 * s - (N / 2) * s, d = [0, 0, 0];
  toBodyDir(A0, x0 + span / 2, y0 + span / 2, d);
  const set = anchorsAt(body, d, []).map((o) => o.A);
  if (set.some((B) => B.coast || B.stormSea) || set.length > MAX_ANCHORS) return null;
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
    out.push({ A: B, O: oceanOf(B), w: one ? [1, 1, 1, 1] : w, x0, y0, span, P0: one ? [x0, y0] : P0, M: one ? [1, 0, 0, 1] : [(Pi[0] - P0[0]) / span, (Pi[1] - P0[1]) / span, (Pj[0] - P0[0]) / span, (Pj[1] - P0[1]) / span], one });
  });
  return out;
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
  if (A0.coast || A0.stormSea) return no('coast');
  const anchors = seaAnchors(body, A0, F.XY0);
  if (!anchors) return no('coast or four patches');
  if (!anchors.some((a) => a.A === A0)) return no('the eye\'s patch is not in the blend');
  const F1 = view.FOCAL / (view.scale || 1);
  const plan = gridPlan(F1, F.H);
  // (deep all round: the depth map at the eye and eight ways out to the mesh's reach, as far as the map's texels run linear)
  const D = depthMapOf(body, F.tex), R = Math.min(plan.reach, FAR_M);
  const at = (px, py) => {
    let fu = F.T0[0] + F.dfu[0] * px + F.dfu[1] * py, fv = F.T0[1] + F.dfv[0] * px + F.dfv[1] * py;
    fu = ((fu % TEX_W) + TEX_W) % TEX_W; fv = Math.max(0, Math.min(TEX_H - 1, fv));
    return D[Math.round(fv) * TEX_W + (Math.round(fu) % TEX_W)];
  };
  let shallowest = at(0, 0);
  for (const r of [60, 400, 2000, 8000, R]) for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU, d = at(r * Math.cos(a), r * Math.sin(a)); if (d < shallowest) shallowest = d; }
  if (shallowest < DEEP_M) return no(`shallow (${shallowest.toFixed(0)} m)`);
  return { ok: true, reason: '', A0, anchors, plan };
}

// ───────── the wind's sea on the card ─────────
const mipBufs = new WeakMap();
/**
 * A cascade's surface at the moment now (its FFT worked out by the processor, as windSeas does) as the card's textures: per mip, RGBA32F texels [h, dh/dx, dh/dy, foam] and R32F the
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
 * How tall the sea's crests stand (m): the processor's field.amax is its grids' highest swell plus each wind grid's highest wave; here the swell's trains summed at a grid of points
 * round the eye (33 x 33 spaced 8 m: the 2 m grid's own span) and the wind grids' highest texel (their surface worked out for now). Held to 0.3 m at the least, as setup() does.
 */
export function waveAmax(A0, O, mt) {
  const T = A0.farT || (A0.farT = A0.trains.slice().sort((a, b) => b.lam - a.lam));
  let top = 0;
  for (let j = -16; j <= 16; j++) for (let i = -16; i <= 16; i++) {
    let h = 0;
    for (const t of T) { const w = trainFade(t.lam / 2); if (w > 0) h += t.a * w * Math.sin(t.kx * i * 8 + t.ky * j * 8 + phaseNow(t, mt)); }
    if (Math.abs(h) > top) top = Math.abs(h);
  }
  let wind = 0;
  for (const c of O.cascades) {
    const H = c.surface(mt, O.foamK).mips[0].h; // (kept for mt: the frame's own upload has worked it out already)
    let a = 0;
    for (let o = 0; o < H.length; o++) { const v = H[o] < 0 ? -H[o] : H[o]; if (v > a) a = v; }
    wind += a;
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
  put(SH.WIND, F.windE, F.windN, F.drift, F.streak);
  put(SH.WIND2, F.spume, F.U, F.wc, F.sig2CM);
  put(SH.SKY, F.skyC[0], F.skyC[1], F.skyC[2], F.skyA);
  put(SH.SKY2, F.skyK, F.atmo, F.beta, F.sheetK);
  put(SH.FLG, flags, F.wOrb, waveAmax(A0, anchors.find((a) => a.A === A0).O, F.mt), F.mt);
  put(SH.LIMB, ...(F.limb || [0, 0, 0]), 0); put(SH.RIM, ...(F.rimC || [0, 0, 0]), 0);
  put(SH.CCOL, F.CC[0], F.CC[1], F.CC[2], F.mt);
  put(SH.GRID, 0, 0, plan.cell, plan.G);
  for (let l = 0; l < plan.levels; l++) {
    const c2 = 2 * plan.cell * 2 ** l, ox = Math.round(XY0[0] / c2) * c2 - XY0[0], oy = Math.round(XY0[1] / c2) * c2 - XY0[1], k = (SH.SNAP + (l >> 1)) * 4 + (l & 1) * 2;
    out[k] = ox; out[k + 1] = oy;
  }
  const a0 = Math.max(0, anchors.findIndex((a) => a.A === A0));
  put(SH.GRID2, plan.half, plan.levels, anchors.length, a0);
  // each patch's sea: the weights at the grid's corners and where the eye is in it, its plane's map, its wind grids, its trains moved onto the eye's plane (wave numbers by the map, the
  // phase now taken to the plane's origin: float64, reduced to a turn) so the card sums every patch's waves in one set of coordinates
  anchors.forEach((a, k) => {
    const b = SH.AN + k * AN_STRIDE, off = [XY0[0] - a.x0, XY0[1] - a.y0], [ax, ay, bx, by] = a.M;
    put(b + AN.W, ...a.w);
    put(b + AN.P, off[0], off[1], 1 / a.span, 0);
    put(b + AN.M, ax, ay, bx, by);
    // (the point of this patch's plane under the eye's plane origin)
    const xb = a.P0[0] + ax * off[0] + bx * off[1], yb = a.P0[1] + ay * off[0] + by * off[1];
    const tail = Math.max(0, coxMunk(a.A.st.U) - a.O.sig2), mod = (v, Lm) => ((v % Lm) + Lm) % Lm;
    a.O.cascades.forEach((c, ci) => {
      put(b + (ci ? AN.C1 : AN.C0), mod(xb, c.L), mod(yb, c.L), 1 / c.L, c.texel);
      put(b + (ci ? AN.C1B : AN.C0B), c.N, Math.log2(c.N) + 1, tail, 0);
    });
    const T = (a.A.farT ??= a.A.trains.slice().sort((p, q) => q.lam - p.lam)), n = Math.min(MAX_TRAINS, T.length);
    out[(b + AN.P) * 4 + 3] = n;
    for (let i = 0; i < n; i++) {
      const t = T[i], kx = t.kx * ax + t.ky * ay, ky = t.kx * bx + t.ky * by;
      let ph = (t.kx * xb + t.ky * yb + phaseNow(t, F.mt)) % TAU; if (ph < 0) ph += TAU;
      put(b + AN.TR + 2 * i, kx, ky, t.a, ph); put(b + AN.TR + 2 * i + 1, t.q, t.lam, 0, 0);
    }
  });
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
 * height alone) }.
 */
export function waveAt(B, dx, dy, foot, cascades = null, cellFloor = 0) {
  const g = (j, k) => B[j * 4 + k], K = g(SH.GRID2, 2) | 0, a0 = g(SH.GRID2, 3) | 0, dist = Math.max(Math.abs(dx), Math.abs(dy));
  const sm = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); }, a = sm((dist - 96) / 32), b = sm((dist - 480) / 32);
  const sN = Math.max(2 + 6 * a, cellFloor), sF = Math.max(Math.max(foot * 0.5, 0.01), cellFloor);
  const trains = (k, s) => {
    const base = SH.AN + k * AN_STRIDE, n = g(base + AN.P, 3) | 0;
    let h = 0, he = 0, hn = 0;
    for (let i = 0; i < n; i++) {
      const T = base + AN.TR + 2 * i, w = trainFade(g(T + 1, 1) / s);
      if (w <= 0) continue;
      const p = g(T, 0) * dx + g(T, 1) * dy + g(T, 3), c = Math.cos(p), am = g(T, 2) * w;
      h += am * Math.sin(p); he += am * g(T, 0) * c; hn += am * g(T, 1) * c;
    }
    return [h, he, hn];
  };
  const weight = (k) => {
    const base = SH.AN + k * AN_STRIDE, u = clamp01((dx + g(base + AN.P, 0)) * g(base + AN.P, 2)), v = clamp01((dy + g(base + AN.P, 1)) * g(base + AN.P, 2));
    return (g(base, 0) * (1 - u) + g(base, 1) * u) * (1 - v) + (g(base, 2) * (1 - u) + g(base, 3) * u) * v;
  };
  let h = 0, he = 0, hn = 0;
  if (b < 1) for (let k = 0; k < K; k++) { const w = weight(k), t = trains(k, sN); h += w * t[0] * (1 - b); he += w * t[1] * (1 - b); hn += w * t[2] * (1 - b); }
  if (b > 0) { const t = trains(a0, sF); h += b * t[0]; he += b * t[1]; hn += b * t[2]; }
  let hw = 0, sx = 0, sy = 0;
  if (cascades) {
    for (let k = 0; k < K; k++) {
      const base = SH.AN + k * AN_STRIDE, w = weight(k);
      if (w <= 1e-4) continue;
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
