// A world with seas, clouds and air on the graphics card (the RENDERER row's GPU: src/render/gpu/), what of it the card can
// draw and what its shader reads: GPU stage 3a, the world seen from orbit and from a medium range. Pure, so it's tested in
// Node: the shader is gpu-ocean-glsl.js's, the WebGL2 calls gpu-ocean-draw.js's, and render-post.js's worlds() hands a
// world over and draws the rest as ever (render.js drawSteps).
//
// A water world is a pass of its own (as a gas giant's face is: gpu-giant.js), over the box its ball and its air cover,
// composited into the raster by depth as the worlds' run is: its map (the face, the clouds, the glow, the open-water mask,
// the sea's depth), its look (the sea's wind, the cumulus, Blackwater's storm), and the light, worked out at every
// pixel in float32 the way render.js sphereFill works it out for a world with seas: land as ever (detail), the water as
// sea-draw.js seaFar shades it (Fresnel's sky, the water's own color over its floor, Cox and Munk's glint, whitecaps,
// the clouds' shadows and reflections), one sheet of clouds over both (cloudSheet: the map's, the fair-weather cumulus,
// Blackwater's storm), the haze down through the air, the limb, the glow of its own, the air's rim and the halo round
// it. Where the processor works the water once a block of two by two cells, the card works every pixel.
//
// THE HANDOFF. The processor draws a world's ground as a mesh, with the sea's own pass (waves, the view at sea level, the
// coast), once the eye is under min(300 km, 8% of its radius) over a world with a relief (render.js groundBody): that is
// stage 3b's, and this pass never draws a world nearer than that (HANDOFF_KM, handoffAlt). From there up, the world is a
// sphere with the sea's far light on it, and the card draws it. A world without a relief has no mesh to hand over to, but
// its sphere's detail would need octaves finer than a float32 holds (canDraw's DETAIL_MAX), so it is refused the same way.
import { TEX_W, TEX_H } from '../render/celestial.js';
import { packTextures, DETAIL_MAX, MIN_PX } from './gpu-worlds.js';
import { ballPx } from './gpu-giant.js';
import { seaMaskOf, BELTS } from './sea.js';
import { DETAIL, DETAIL_N, FRES, GK, SUN_LOW, roughTable, RL_M, RL_S, depthMapOf, stormGrid } from './sea-draw.js';
import { hasCoast, BLACKWATER } from './coast.js';
import { gpuNearCloudWanted } from '../render/gpu/context.js';
import { liquidOf } from './liquid.js';
import { hasPlates } from './terrain.js';
import { versionOf, TERRAIN_V2 } from './terrain-version.js';
import { maskRead } from './handoff-fade.js';

/** How near a world the card's pass stops, and the processor's ground (a mesh, the sea's near pass) takes over: min(HANDOFF_KM, HANDOFF_R of its radius) of altitude (render.js groundBody). */
export const HANDOFF_KM = 300, HANDOFF_R = 0.08;
/** ?oceanball=0 (a dev flag, for A/B shots): the ground's own world's ball stays the processor's, as it was before the card's ocean pass took it (canDrawOcean). */
export const oceanBallWanted = (search = (typeof location !== 'undefined' && location.search) || '') => !/[?&]oceanball=0\b/.test(search || '');
/** The altitude (km) under which a world is the processor's whole, by its radius (km): groundBody's own threshold. */
export const handoffAlt = (R) => Math.min(HANDOFF_KM, R * HANDOFF_R);
/** The least box worth the trip (px): a smaller world stays the processor's. */
export const MIN_OCEAN_PX = MIN_PX;
/** What's in force now: the least box (the parity page sets it to 0 with the cost on 'always', to try small worlds too). */
export const OCEAN_LIMITS = { minPx: MIN_OCEAN_PX };

/** The block's layout (vec4 indexes): see packOcean. */
export const OH = {
  VIEW: 0, BOX: 1, OC: 2, T0: 3, T1: 4, T2: 5, LD: 6, LDT: 7, GEO: 8, CC: 9, RIM: 10, LIMB: 11, GLOWC: 12, SKY: 13, SEA: 14, CU: 15,
  SN0: 16, SE: 17, SN: 18, SG0: 19, SG1: 20, LIQA: 21, LIQB: 22, LIQC: 23, N: 24,
};
export const OCEAN_VEC4 = OH.N;
export const OCEAN_FLOATS = OCEAN_VEC4 * 4;
/** What a world has: the map's clouds, a glow of its own, detail (a solid ground), air (the rim), its halo, a limb color, the cumulus, Blackwater's storm, the haze (air to see through). */
export const OFLAG = { CLOUDS: 1, GLOWTEX: 2, DETAIL: 4, ATMO: 8, HALO: 16, LIMB: 32, CUMULUS: 64, STORM: 128, HAZE: 256, LSHADE: 512 };

/** What the tables texture holds: its width, its rows (the Fresnel and glint tables; the sun's colors; the rough sea's reflectance by roughness; the winds' belts) and where each is. */
export const TAB = { W: 1026, FRES: 0, SUN: 1, ROUGH: 2, BELTS: 2 + RL_S, H: 3 + RL_S };

/**
 * What the pass costs the card against the processor (gpu-worlds.js COST's unit: a pixel of a world with no detail on the
 * processor, about 0.2 us). The processor's own: a pixel of a water world's ball is worked out as sea-draw.js seaFar does it
 * once a block of 2 x 2 cells, the clouds' sheet at every pixel, with the cloud's detail octaves and the shadows' second
 * cloud lookup: measured in a browser, 0.25 to 0.5 us a pixel of the ball as flown, 1.6 units on average: OCEAN_K). A real card's
 * numbers are an estimate (none tried yet: the shader is about twice a gas giant's); a software one's are measured on
 * SwiftShader with tools/gpu-parity.mjs (about 4 ms a screenful of ocean at 1x, 30 at 2x), so only a world big on the screen
 * beats the processor there.
 */
export const OCEAN_K = 1.6;
export const COST_OCEAN = {
  card: { fixed: 2500, perPx: 0.02, perWork: 0.06, margin: 1 },
  software: { fixed: 8500, perPx: 0.16, perWork: 0.5, margin: 0.8 },
  always: { fixed: 0, perPx: 0, perWork: 0, margin: Infinity },
};

/**
 * Whether the card can draw a world's setup (render.js sphereSetup's record) as the processor would: a disc with seas
 * (seaS: a world with a map, no flow, not a star), a ball (not the ground's world, not its rings alone), no rings, and not
 * so near that it's the ground's (handoffAlt) or that its detail would want an octave finer than DETAIL_MAX anywhere on the
 * screen (as gpu-worlds.js canDraw). view: { W, H, FOCAL }.
 */
export function canDrawOcean(S, view) {
  if (!S || S.kind !== 'disc' || S.star || S.ringsOnly || S.ring || S.flow || !S.seaS || !S.tex) return false;
  // (the ground's own world, S.meshed: its ball sits at the lowest the ground goes, behind the mesh everywhere, so it is drawn at any height over the world, by the card where the frame is the one GPU frame
  // (view.meshed: the ball first, the ground by depth over it, as gpu-worlds.js canDraw has it). Its pixels show only past the mesh's reach, from the horizon up, where the detail the shader keeps (four octaves) is all
  // there is. Not where the ball is within a kilometer of the eye: a water world's, whose ball sits 20 m under the sea (standOf), is a float32's worth of nothing to subtract.)
  if (S.meshed) return !!view.meshed && S.hgt >= 1 && oceanBallWanted();
  if (!(S.hgt >= handoffAlt(S.b.R))) return false;
  const corner = Math.sqrt(1 + (view.W / 2 / view.FOCAL) ** 2 + (view.H / 2 / view.FOCAL) ** 2);
  return !(S.detail && (S.rad * view.FOCAL * corner) / (1.5 * S.hgt) > DETAIL_MAX * 4);
}
const boxPx = (b) => (b[0] > b[2] || b[1] > b[3] ? 0 : (b[2] - b[0] + 1) * (b[3] - b[1] + 1));
/**
 * The pass a water world's step takes, or null where it's too small to be worth a trip (under MIN_OCEAN_PX of box) or the
 * card can't draw it. step: { b, S }; i the step's place in the worlds' list; view: { W, H, FOCAL }. Returns { ocean: true, i, S,
 * box, px, work (the ball's pixels), cpu (what the processor spends on them: worthSending's unit) }.
 */
export function planOcean(step, i, view) {
  const S = step && !step.cpu ? step.S : null;
  if (!canDrawOcean(S, view)) return null;
  const box = [S.x0, S.y0, S.x1, S.y1], px = boxPx(box);
  if (px === 0 || (px < OCEAN_LIMITS.minPx && !view.frame)) return null; // (in the one GPU frame a pass costs no trip: any size)
  const work = ballPx(S, box, view);
  return { ocean: true, i, S, box, px, work, cpu: work * OCEAN_K + 0.05 * px };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const ZERO = [0, 0, 0];
/**
 * A world as the shader's block reads it (vec4s), into out (a Float32Array of OCEAN_FLOATS; the tests pass a Float64Array).
 * Every number is worked out here in float64, so the card only ever sees small ones: the eye in the world's own radius and
 * along the view's axes (forward, right, up: a pixel's ray is (1, dx, dy)), its axes and the light in them and in the map's
 * own frame, the look's numbers, the storm's frame. view: { W, H, FOCAL, cam: { f, r, u } }.
 *   [0] W, H, FOCAL        [1] its box                [2] the eye from its middle / R, c2 / R^2
 *   [3] [4] [5] its turned axes T0, T1, T2 (in the view's)   [6] the light (in the view's)   [7] the light in the map's frame
 *   [8] R (km), the clouds' radius rKm, their seed, the ground's detail seed
 *   [9] the clouds' color, the air      [10] the rim's color, the air's depth / R      [11] the limb's color, the flags
 *   [12] the glow's color, the air's dust (scatter.js: its forward scattering)   [13] the sky's color, its strength
 *   [14] the haze's extinction, the sea's strength, the clouds' drift (texels), 1 for Damian's winds
 *   [15] the cumulus's cover, the share of its cells with a cloud, its mean, a texel's km
 *   [16] [17] [18] the storm's middle, east and north (the map's frame), [16].w the world's radius (m)
 *   [19] the storm grid's nx, ny, d (m)   [20] its first node's x, y (m), the storm's middle's x, y in its frame (m)
 */
export function packOcean(run, view, out = new Float32Array(OCEAN_FLOATS)) {
  out.fill(0);
  const S = run.S, X = S.seaS.X, K = X.K, cam = view.cam, R = S.rad, tex = S.tex;
  const put = (j, a = 0, b = 0, c = 0, d = 0) => { const k = j * 4; out[k] = a; out[k + 1] = b; out[k + 2] = c; out[k + 3] = d; };
  const ax = (v) => [dot(v, cam.f), dot(v, cam.r), dot(v, cam.u)];
  const flags = (K.C ? OFLAG.CLOUDS : 0) | (tex.glow ? OFLAG.GLOWTEX : 0) | (S.detail ? OFLAG.DETAIL : 0) | (S.atmo ? OFLAG.ATMO : 0) | (S.halo ? OFLAG.HALO : 0) | (S.limbW ? OFLAG.LIMB : 0)
    | (K.cu > 0 ? OFLAG.CUMULUS : 0) | (K.storm ? OFLAG.STORM : 0) | (S.seaS.beta ? OFLAG.HAZE : 0)
    | ((K.C || K.cu > 0 || K.storm) && gpuNearCloudWanted() ? OFLAG.LSHADE : 0); // (the clouds' shadow on the land too, as the near mesh has it: ?nearcloud=0 gives the sea's alone)
  put(OH.VIEW, view.W, view.H, view.FOCAL);
  put(OH.BOX, ...run.box);
  put(OH.OC, S.ocf / R, S.ocr / R, S.ocu / R, S.c2 / (R * R));
  // (T0.w: the handoff band's depth sphere over the drawn one, 0 for none (handoff-fade.js: the ball drawn as above the handoff, its depth the lowest the ground goes); T1.w, T2.w: the mask read half a
  // texel west and sharpened to its boxes nearing the handoff, on a map world of version 1, whose wetAt is the nearest texel (handoff-fade.js maskRead))
  const mk = maskRead(!!S.b && !!S.b.seas && S.b.type !== 'water_world' && !hasPlates(S.b.b) && versionOf(S.b) < TERRAIN_V2 && !(tex && tex.hi), S.dist - S.b.R, S.b.R);
  put(OH.T0, ...ax(S.T0), S.zR > 0 && S.zR < 1 ? S.zR : 0); put(OH.T1, ...ax(S.T1), mk.off); put(OH.T2, ...ax(S.T2), mk.sharp);
  put(OH.LD, ...ax(S.Ld));
  put(OH.LDT, ...S.seaS.LdT);
  put(OH.GEO, R, K.rKm, K.seed, S.seedD);
  put(OH.CC, ...X.CC, S.atmo || 0);
  put(OH.RIM, ...(S.rimC || ZERO), S.aD / R);
  put(OH.LIMB, ...(S.limbW || ZERO), flags);
  put(OH.GLOWC, ...(tex.glowC || ZERO), S.fs || 0);
  put(OH.SKY, ...X.skyC, X.skyA);
  put(OH.SEA, S.seaS.beta || 0, X.seaK, X.off, X.body.b && X.body.b.authored === 'damian' ? 1 : 0);
  put(OH.CU, K.cu, K.cuP, K.cuMean, K.kmT);
  putLiquid(put, S.b);
  if (K.storm) {
    const G = stormOf();
    put(OH.SN0, ...K.storm.n0, K.storm.Rm); put(OH.SE, ...K.storm.e, 0); put(OH.SN, ...K.storm.n, 0);
    put(OH.SG0, G.nx, G.ny, G.d, 0); put(OH.SG1, G.x0, G.y0, BLACKWATER.x, BLACKWATER.y);
  }
  return out;
}

/** A world's liquid into the block's three slots: the deep's color and the index, the attenuation and F0, the crest's light and the foam's reflectance (liquid.js; water's are the shader's old constants). */
export function putLiquid(put, body) {
  const L = liquidOf(body);
  put(OH.LIQA, ...L.deep, L.n); put(OH.LIQB, ...L.Kd, L.F0); put(OH.LIQC, ...L.crest, L.foamA);
}
let storm = null;
/** Blackwater's cloud on its grid (sea-draw.js stormGrid), made once. */
export function stormOf() { return storm || (storm = stormGrid()); }

const auxOf = new WeakMap();
/** The terrain's height as a byte (the map's alpha: the weather's orography reads it): 0 for the sea and a world with no climate, else the relief unit's 1/200ths (the clouds' lift and lee, weather.js). */
export const HEIGHT_CODES = 200;
export function heightCode(tex, k) { const C = tex && tex.clim; if (!C || !C.h) return 0; const u = C.h[k]; return u > 0 ? Math.max(1, Math.min(255, Math.round(u * HEIGHT_CODES))) : 0; }
/** The meters one height code stands for on a world (the map's relief in km over 200): 0 where it has none. */
export const heightCodeM = (tex) => (tex && tex.clim && tex.clim.relKm ? (tex.clim.relKm * 1000) / HEIGHT_CODES : 0);
/**
 * A world's map as the card's second layer (made once a texture): RGBA8, R the map's clouds, G its glow, B where the map is
 * open water (the mask sea.js seaMaskOf: 0 or 1), A the terrain's height code (heightCode). The face is the worlds' own (gpu-worlds.js packTextures).
 */
export function packOceanAux(tex, body) {
  let P = auxOf.get(tex);
  if (P) return P;
  const N = TEX_W * TEX_H, aux = new Uint8Array(N * 4), M = seaMaskOf(body);
  for (let k = 0; k < N; k++) { aux[k * 4] = tex.clouds ? tex.clouds[k] : 0; aux[k * 4 + 1] = tex.glow ? tex.glow[k] : 0; aux[k * 4 + 2] = M[k]; aux[k * 4 + 3] = heightCode(tex, k); }
  P = { aux, face: packTextures(tex).face };
  auxOf.set(tex, P);
  return P;
}
/** A world's sea depth (m) as the card's float layer: depthMapOf's own array, TEX_W x TEX_H. */
export const packDepth = (body, tex) => depthMapOf(body, tex);
/** The clouds' billow table as a float layer (DETAIL_N x DETAIL_N). */
export const packDetail = () => DETAIL;
export { DETAIL_N, hasCoast };

let tabs = null;
/**
 * The light's tables as one RGBA32F texture, TAB.W x TAB.H (made once): row FRES the Fresnel reflectance (R) and the glint's
 * curve (G) at i / 1024; row SUN the sun's colors by its height in 256 steps (RGB); rows ROUGH + b the rough sea's
 * reflectance (RGB) by roughness b, a column each cosine a (sea-draw.js roughTable); row BELTS the winds' belts (latitude,
 * east, north).
 */
export function packTables() {
  if (tabs) return tabs;
  const T = new Float32Array(TAB.W * TAB.H * 4), at = (x, y) => (y * TAB.W + x) * 4;
  for (let i = 0; i < FRES.length; i++) { T[at(i, TAB.FRES)] = FRES[i]; }
  for (let i = 0; i < GK.length; i++) { T[at(i, TAB.FRES) + 1] = GK[i]; }
  for (let i = 0; i < 256; i++) { T[at(i, TAB.SUN)] = SUN_LOW[i * 3]; T[at(i, TAB.SUN) + 1] = SUN_LOW[i * 3 + 1]; T[at(i, TAB.SUN) + 2] = SUN_LOW[i * 3 + 2]; }
  const RL = roughTable();
  for (let a = 0; a < RL_M; a++) for (let b = 0; b < RL_S; b++) for (let q = 0; q < 3; q++) T[at(a, TAB.ROUGH + b) + q] = RL[(a * RL_S + b) * 3 + q];
  BELTS.forEach((r, i) => { T[at(i, TAB.BELTS)] = r[0]; T[at(i, TAB.BELTS) + 1] = r[1]; T[at(i, TAB.BELTS) + 2] = r[2]; });
  return (tabs = T);
}
