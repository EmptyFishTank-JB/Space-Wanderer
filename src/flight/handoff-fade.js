// The handoff's crossfade (card only): from the ball (gpu-ocean.js / gpu-worlds.js) to the near world (the ground's rings, gpu-ground*; the near sea's passes and the clouds' sheet, gpu-sea*;
// the lakes, gpu-lakes*) over a band of heights, not in one frame at min(300 km, 8% of the radius) (gpu-ocean.js handoffAlt, render.js groundBody).
//
// WHY A DITHER. The frame's passes draw by depth into the frame's own color and depth targets and the near world is several passes (the ground, then the sea over it, then the sheet over both), so
// an alpha crossfade would have to blend each of them over the ball by its own share and keep one depth a pixel: the sea would blend over a ground already blended over the ball (the ball counted twice),
// and on a card whose depth is packed into RGBA8 (frame.js 'bytes') the blend would mix the depth's bytes too. A screen-door fade has none of that: each pixel is the ball's or the near world's, whole,
// by one ordered threshold (bayer4, the unified terrain's own: gpu-terrain-glsl.js) against the band's share k, so the ground, every pass of the sea, the sheet, the cloud volume, the storm and the lakes
// leave the same pixels to the ball and nothing is drawn twice (the ball's own clouds on its pixels, the sheet on the others). As k grows a sixteenth of the pixels changes hands at a time, so the
// step that was one frame's is spread over the band (about seventeen of the approach tool's 4% steps).
//
// THE BALL IN THE BAND. Under the handoff the ground's world's ball is drawn at the lowest the ground goes (render.js sphereSetup meshed: R - 1.15 x the relief) so the mesh is in front of it
// everywhere; that ball is another picture of the world (its texels a few pixels from where they were above the handoff, by the parallax of ten kilometers). In the band it is drawn as it was
// above (radius R, the same colors on the same pixels) but its depth is taken on the lower sphere (zR: that radius over R), so the near world still lies in front of it wherever it is drawn.
//
// THE COAST (a map world on terrain version 1, Earth): the game's sea (world3d.js wetAt, what the mesh's vertices find) is the mask's nearest texel, its column by floor and its row by round: a box
// half a texel east of the texel's middle the ball's bilinear contour is centered on (52 km on Earth's equator). The ball reads the mask half a texel west (maskOff) so its coast lies where the game's
// does, from orbit down; through the band its contour leans toward the boxes as the mesh's own coast sharpens with its rings (maskSharp, anti-aliased over the pixel). Version 2 and up (wetAt the
// bilinear contour itself) and the plate worlds (the fine map's contour) are left as they are.
//
// ?handfade=0 gives the switch in one frame back (the pictures' "before"). Pure: tested in Node (tests/handoff-fade.test.mjs).

/** The handoff's height (km) by the world's radius (km): gpu-ocean.js handoffAlt's own (kept here so the module stands alone). */
export const handoffKm = (R) => Math.min(300, R * 0.08);
/** The band: the near world comes in from the handoff (k = 0) down to LO of its height (k = 1, the frame as it was below the handoff). SHARP: how far toward the texel boxes the ball's coast goes by the band's foot (coastSharp). */
export const HANDOFF_FADE = { LO: 0.5, SHARP: 0.4 };

/** ?handfade=0 (a dev flag, for before-and-after pictures): the handoff in one frame, as it was. */
export const handoffFadeWanted = (search = (typeof location !== 'undefined' && location.search) || '') => !/[?&]handfade=0\b/.test(search || '');

/** ?handcoast=0 (a dev flag, for before-and-after pictures): a map world's ball reads its mask as before (maskRead's off and sharp 0). */
export const handoffCoastWanted = (search = (typeof location !== 'undefined' && location.search) || '') => !/[?&]handcoast=0\b/.test(search || '');

/** ?handk=0..1 (a dev flag, for diagnosis pictures): the band's share held at that number under the handoff (0: the ball's picture alone, 1: the near world's alone), else null. */
export function handoffForced(search = (typeof location !== 'undefined' && location.search) || '') {
  const m = /[?&]handk=([0-9.]+)\b/.exec(search || '');
  return m ? Math.max(0, Math.min(1, +m[1])) : null;
}

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * The near world's share of the pixels at an eye altKm over a world of radius R (km): 0 at and over the handoff, 1 at and under LO of it, smooth in the height's logarithm between (each of the
 * approach's equal ratios of height moves it about as much). 1 everywhere where the fade is not wanted (on = false).
 */
export function handoffK(altKm, R, on = true) {
  if (!on) return 1;
  const H = handoffKm(R);
  if (!(altKm < H)) return 0;
  if (!(altKm > 0)) return 1;
  return smooth(Math.log(H / altKm) / Math.log(1 / HANDOFF_FADE.LO));
}

/**
 * How box-like the ball's coast is (0: the mask's smooth half-way contour; 1: the nearest texel's boxes, wetAt's), by the eye's height altKm over a world of radius R (km): 0 at and over the handoff,
 * rising through the band to SHARP of the way to the boxes at its foot. The near mesh's coast is wetAt's boxes sampled at its vertices, rounded by its outer rings' cells (as wide as a texel at
 * the handoff, a few times finer at the band's foot), so that is the ball's best match: measured on Earth's coast against the mesh alone (?handk=1) the smooth contour fits best at 300 km and a
 * third of the way to the boxes at 150 (docs/approach-snaps/README.md).
 */
export function coastSharp(altKm, R) {
  return HANDOFF_FADE.SHARP * handoffK(altKm, R);
}

/** The ordered threshold of a pixel (x, y): bayer4, gpu-terrain-glsl.js's, the same sixteen levels ((B + 0.5) / 16). */
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const bayer4 = (x, y) => (B4[((y & 3) << 2) + (x & 3)] + 0.5) / 16;
/** Whether pixel (x, y) is the ball's at share k (the near world draws nothing there): hoBall's rule, the shaders'. */
export const ballPixel = (x, y, k) => 1 - k > 0.001 && k <= bayer4(x, y);

/**
 * The GLSL every pass of the near world takes: uHandOut, the BALL's share this frame (1 - k; a uniform left unset is 0, the frame as before, every pixel the near world's, so a program nobody told
 * keeps its old picture), and hoBall(P), true where pixel P is the ball's (ballPixel's rule). A pass discards there before it writes anything.
 */
export const HANDOFF_GLSL = `
uniform float uHandOut;
float hoBayer(ivec2 p) {
  int x = p.x & 3, y = p.y & 3;
  const float B[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return (B[(y << 2) + x] + 0.5) / 16.0;
}
bool hoBall(ivec2 p) { return uHandOut > 0.001 && 1.0 - uHandOut <= hoBayer(p); }
`;

/** Sets uHandOut (1 - k) on each program that has it (k: the near world's share; programs whose shader leaves it out are passed by). gl: a WebGL2 context. Leaves the last program in use. */
const handLoc = new WeakMap(); // program -> its uHandOut's location (null: it has none), looked up once: setHand runs every frame
export function setHand(gl, progs, k) {
  const v = k >= 0 && k <= 1 ? 1 - k : 0;
  for (const p of progs) {
    if (!p) continue;
    let l = handLoc.get(p);
    if (l === undefined) { l = gl.getUniformLocation(p, 'uHandOut'); if (typeof p === 'object') handLoc.set(p, l); } // (a stand-in program that is no object: asked each time)
    if (!l) continue;
    gl.useProgram(p);
    gl.uniform1f(l, v);
  }
}

/**
 * The ball's mask read for a world (gpu-ocean.js packOcean: the block's T1.w, T2.w): { off (texels west the mask is read: 0.5 on a map world of version 1, whose wetAt is the nearest texel by floor),
 * sharp (coastSharp's, on such a world; 0 elsewhere) }. mapV1: the world's sea is a map's and its wetAt the nearest texel (world3d.js wetAt's version-1 branch).
 */
export function maskRead(mapV1, altKm, R, on = handoffCoastWanted()) {
  return mapV1 && on ? { off: 0.5, sharp: coastSharp(altKm, R) } : { off: 0, sharp: 0 };
}

/**
 * The ball's mask share at a map point (fu, fv: the map's texels, as the shader's worldColor has them), the shader's maskShare in JS (gpu-ocean-glsl.js): M the open-water mask (sea.js seaMaskOf,
 * W x H bytes 0/1), off and sharp maskRead's, footTex the pixel's footprint in texels. Its half-way contour is wetAt's on a map world of version 1 once sharp is 1 (tests/handoff-fade.test.mjs).
 */
export function maskShare(M, W, H, fu, fv, off, sharp, footTex = 0) {
  let gu = fu - off;
  if (gu < 0) gu += W;
  const i0 = Math.min(Math.floor(gu), W - 1), j0 = Math.floor(fv), i1 = (i0 + 1) % W, j1 = Math.min(H - 1, j0 + 1);
  let a = gu - i0, b = fv - j0;
  const w = Math.max(1 - sharp, footTex);
  if (w < 1) { a = Math.min(1, Math.max(0, (a - 0.5) / w + 0.5)); b = Math.min(1, Math.max(0, (b - 0.5) / w + 0.5)); }
  const m = (i, j) => M[j * W + i];
  return (m(i0, j0) * (1 - a) + m(i1, j0) * a) * (1 - b) + (m(i0, j1) * (1 - a) + m(i1, j1) * a) * b;
}
