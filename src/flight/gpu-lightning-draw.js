// The 3D lightning drawn on the card (docs/lightning/): lightning3d.js packFlashes' stretches as ribbons over the frame (gpu-lightning-glsl.js), added to its color after the air
// is laid on, reading the march's records the air's pass (gpu-air-draw.js GpuAir) holds for the frame. Nothing is read back: the stretches go up as one small texture.
// Importable in Node: nothing runs on load.
import { AU, sendRows } from './gpu-air-draw.js';
import { FLASH_VS, FLASH_FS } from './gpu-lightning-glsl.js';

/** The most stretches drawn a frame (two flashes, their fine kinks: a few hundred each). */
export const MAX_FLASH_SEG = 4096;
/**
 * The look in numbers: core (the core's gain: above white on a float frame, so the glare blooms it), coreLdr (on a byte frame), glowPx (the glow's widest, px at 320),
 * tint (the glow's color: the core white, the light round it blue-violet, a hydrogen air's Balmer lines leaning it a little toward violet).
 */
export const FLASH_LOOK = { core: 3.2, coreLdr: 1.25, glowPx: 7, tint: [0.62, 0.6, 0.95] };
/**
 * The sprites' and elves' look (tle3d.js; RESEARCH.md section 6): faint, no white core. The first color blue-violet (the H2 continuum's visible tail, a sprite's tendrils and an
 * elf), the second a pink (the Balmer H-alpha line with it: a sprite's body and lingering tops). Unverified: no one has seen their color on a giant.
 */
export const TLE_LOOK = { core: 0.3, coreLdr: 0.25, glowPx: 5, c1: [0.5, 0.52, 1.0], c2: [1.0, 0.5, 0.78], g1: [0.42, 0.4, 0.95], g2: [0.85, 0.4, 0.75] };

const made = new WeakMap();
function stateOf(GA) {
  let S = made.get(GA);
  if (S) return S;
  const gl = GA.gl, units = { uRecA1: AU.recA1, uRecB1: AU.recB1, uRecC1: AU.recC1, uRecA: AU.recA, uRecB: AU.recB, uRecC: AU.recC, uEndA: AU.endA, uEndB: AU.endB, uEndC: AU.endC, uBaseZ: AU.baseZ, uSeg: AU.seg };
  S = { P: GA.prog_(FLASH_VS, FLASH_FS, 'air lightning (3D)', units), tex: null, rows: null };
  S.tex = GA.tex2(AU.seg, gl.RGBA32F, MAX_FLASH_SEG, 2);
  made.set(GA, S);
  return S;
}

/** The flashes' program and texture made now (the loading screen: render/warm-list.js 'giant-lightning'), so the first flash in a giant's air does not stop the frame to build them. */
export function warmFlashes(GA) { return !!stateOf(GA); }

/**
 * Draw the flashes' stretches (pack: { data, n }, lightning3d.js packFlashes) over the frame F with the air GA marched this frame. view { focal, cx, cy, scale (the picture's width
 * over 320) }. Returns how many were drawn. Throws on a card trouble (the caller falls back).
 */
export function drawFlashes(GA, F, pack, view) {
  const n = Math.min(pack.n, MAX_FLASH_SEG), nT = Math.min(pack.nT || 0, MAX_FLASH_SEG - n), all = n + nT;
  if (!all || !GA.view) return 0;
  const gl = GA.gl, S = stateOf(GA), P = S.P, { A, Fm, view: v, fade } = GA.view;
  S.rows = sendRows(gl, S.tex, AU.seg, pack.data, all, S.rows); // (the flashes' and the sprites' rows up together, only the ones drawn: was the whole 4096 x 2 each frame)
  F.begin([0, 0, F.w - 1, F.h - 1], { c: AU.base, z: AU.baseZ }, null, false);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); // (light added: the channel glows, it hides nothing)
  gl.useProgram(P.p);
  GA.bindFrame(P, A, Fm, v, fade);
  const hdr = F.colorMode === 'hdr', L = FLASH_LOOK, T = TLE_LOOK, u3 = (k, v) => gl.uniform3f(GA.loc(P, k), v[0], v[1], v[2]);
  gl.uniform4f(GA.loc(P, 'uV'), F.w, F.h, view.focal, view.scale || F.w / 320);
  GA.bindRecords();
  gl.activeTexture(gl.TEXTURE0 + AU.seg); gl.bindTexture(gl.TEXTURE_2D, S.tex);
  gl.bindVertexArray(GA.vao);
  if (n) {
    gl.uniform4f(GA.loc(P, 'uC'), view.cx, view.cy, hdr ? L.core : L.coreLdr, L.glowPx);
    gl.uniform1i(GA.loc(P, 'uOff'), 0);
    u3('uTint', L.tint); u3('uTint2', L.tint); u3('uCore', [1, 1, 1]); u3('uCore2', [1, 1, 1]);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
  }
  if (nT) {
    // (the sprites and elves: the same pass from row n on, their own colors, faint)
    gl.uniform4f(GA.loc(P, 'uC'), view.cx, view.cy, hdr ? T.core : T.coreLdr, T.glowPx);
    gl.uniform1i(GA.loc(P, 'uOff'), n);
    u3('uTint', T.g1); u3('uTint2', T.g2); u3('uCore', T.c1); u3('uCore2', T.c2);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nT);
  }
  gl.disable(gl.BLEND);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  F.commit();
  return n;
}
