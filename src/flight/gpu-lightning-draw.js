// The 3D lightning drawn on the card (docs/lightning/): lightning3d.js packFlashes' stretches as ribbons over the frame (gpu-lightning-glsl.js), added to its color after the air
// is laid on, reading the march's records the air's pass (gpu-air-draw.js GpuAir) holds for the frame. Nothing is read back: the stretches go up as one small texture.
// Importable in Node: nothing runs on load.
import { AU } from './gpu-air-draw.js';
import { FLASH_VS, FLASH_FS } from './gpu-lightning-glsl.js';

/** The most stretches drawn a frame (two flashes, their fine kinks: a few hundred each). */
export const MAX_FLASH_SEG = 4096;
/**
 * The look in numbers: core (the core's gain: above white on a float frame, so the glare blooms it), coreLdr (on a byte frame), glowPx (the glow's widest, px at 320),
 * tint (the glow's color: the core white, the light round it blue-violet, a hydrogen air's Balmer lines leaning it a little toward violet).
 */
export const FLASH_LOOK = { core: 3.2, coreLdr: 1.25, glowPx: 7, tint: [0.62, 0.6, 0.95] };

const made = new WeakMap();
function stateOf(GA) {
  let S = made.get(GA);
  if (S) return S;
  const gl = GA.gl, units = { uRecA1: AU.recA1, uRecB1: AU.recB1, uRecC1: AU.recC1, uRecA: AU.recA, uRecB: AU.recB, uRecC: AU.recC, uEndA: AU.endA, uEndB: AU.endB, uEndC: AU.endC, uBaseZ: AU.baseZ, uSeg: AU.seg };
  S = { P: GA.prog_(FLASH_VS, FLASH_FS, 'air lightning (3D)', units), tex: null, rows: new Float32Array(MAX_FLASH_SEG * 8) };
  S.tex = GA.tex2(AU.seg, gl.RGBA32F, MAX_FLASH_SEG, 2);
  made.set(GA, S);
  return S;
}

/**
 * Draw the flashes' stretches (pack: { data, n }, lightning3d.js packFlashes) over the frame F with the air GA marched this frame. view { focal, cx, cy, scale (the picture's width
 * over 320) }. Returns how many were drawn. Throws on a card trouble (the caller falls back).
 */
export function drawFlashes(GA, F, pack, view) {
  const n = Math.min(pack.n, MAX_FLASH_SEG);
  if (!n || !GA.view) return 0;
  const gl = GA.gl, S = stateOf(GA), P = S.P, { A, Fm, view: v, fade } = GA.view;
  const rows = S.rows;
  for (let i = 0; i < n; i++) { rows.set(pack.data.subarray(i * 8, i * 8 + 4), i * 4); rows.set(pack.data.subarray(i * 8 + 4, i * 8 + 8), (MAX_FLASH_SEG + i) * 4); }
  gl.activeTexture(gl.TEXTURE0 + AU.seg);
  gl.bindTexture(gl.TEXTURE_2D, S.tex);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, MAX_FLASH_SEG, 2, gl.RGBA, gl.FLOAT, rows);
  F.begin([0, 0, F.w - 1, F.h - 1], { c: AU.base, z: AU.baseZ }, null, false);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); // (light added: the channel glows, it hides nothing)
  gl.useProgram(P.p);
  GA.bindFrame(P, A, Fm, v, fade);
  const hdr = F.colorMode === 'hdr', L = FLASH_LOOK;
  gl.uniform4f(GA.loc(P, 'uV'), F.w, F.h, view.focal, view.scale || F.w / 320);
  gl.uniform4f(GA.loc(P, 'uC'), view.cx, view.cy, hdr ? L.core : L.coreLdr, L.glowPx);
  gl.uniform3f(GA.loc(P, 'uTint'), L.tint[0], L.tint[1], L.tint[2]);
  GA.bindRecords();
  gl.activeTexture(gl.TEXTURE0 + AU.seg); gl.bindTexture(gl.TEXTURE_2D, S.tex);
  gl.bindVertexArray(GA.vao);
  gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
  gl.disable(gl.BLEND);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  F.commit();
  return n;
}
