// What falls round the eye, on the graphics card (unified terrain stage 4): rain as streaks, snow as flakes, and far sheets of rain driven by the wind, from the weather at the eye (wx-here.js: the
// same field the clouds overhead are drawn from). One pass of the one GPU frame (src/render/gpu/frame.js), after the world and before the cab: instanced quads with no buffer at all (each drop is
// its instance's hash), laid in by the frame's depth (a hull, the ground, the cab's own body are in front of the rain), the color blended on, the depth left as it was. No readback.
//
// Each drop has a place in a box round the eye that is a lattice of the WORLD (its body-fixed meters, wrapped by the box's side), carried down and along by its speed class and the wind: so drops do
// not travel with the eye, and the same moment is the same rain. The streak is the drop's path over the exposure as the eye sees it (its velocity less the eye's own: driving into rain slants it),
// a pixel wide. Snow flutters on whole-number turns of the 600 s clock. The far layer is a box four times the size, fewer and fainter streaks whose density runs in bands down the wind (the sheets).
// Methane rain (Titan, Nyxar): big slow drops (about 1.6 m/s in the thick cold air and low gravity) stained by the tholins.
import { gpuDevice, gpuMade, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { frameOf } from '../render/gpu/frame.js';
import { build } from '../render/gpu/compose-gl.js';
import { glError } from '../render/gpu/gl-check.js';

/** The layers: the box's side (m), the most drops, the streak's exposure (s), the fade near the eye (m). */
export const PRECIP_LAYERS = {
  rain: { side: 36, max: 3600, exposure: 0.022, near: 0.35 },
  far: { side: 144, max: 1400, exposure: 0.05, near: 8 },
  snow: { side: 26, max: 4200, exposure: 0.012, near: 0.25 },
};
/** The speed classes' shares of the layer's fall speed. */
export const CLASS_K = [0.82, 0.94, 1.06, 1.18];

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
`;
export const PRECIP_VS = `${HEAD}
uniform vec4 uView;     // W, H, focal, the render scale
uniform vec3 uF, uR, uU; // the camera's axes (body frame)
uniform vec3 uUp;       // the world's up at the eye (body frame)
uniform vec4 uBox;      // the box's side (m), the streak's exposure (s), the fade near the eye (m), the layer (0 rain, 1 snow, 2 the far sheets)
uniform vec4 uShift[4]; // per speed class: the lattice's offset (m, in [0, side)), its fall speed (m/s)
uniform vec3 uWind;     // the wind (m/s, body frame)
uniform vec3 uCamV;     // the eye's own velocity (m/s, body frame)
uniform vec4 uCol;      // the drops' light (0..1) and their opacity
uniform vec4 uSheet;    // the wind's way along the ground (unit), the bands' phase (rad)
uniform vec4 uMisc;     // the clock (s, 0..600), the eye's place in the box (m, xyz below)
uniform vec3 uEyeBox;   // the eye's body-fixed meters wrapped by the side (the sheets' anchor)
out float vIz;
out float vA;
out float vT;
uint ph(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float hf(uint x) { return float(ph(x) & 0xffffffu) / 16777216.0; }
void main() {
  uint id = uint(gl_InstanceID);
  int cls = gl_InstanceID & 3;
  float side = uBox.x;
  vec3 p0 = vec3(hf(id * 4u + 1u), hf(id * 4u + 2u), hf(id * 4u + 3u)) * side;
  vec3 rel = mod(p0 + uShift[cls].xyz, side) - 0.5 * side;
  float spd = uShift[cls].w, h4 = hf(id * 4u + 7u);
  vec3 vD = -uUp * spd + uWind;
  if (uBox.w > 0.5 && uBox.w < 1.5) {
    // a flake's flutter: two whole-number turns of the clock a flake, its own phase
    vec3 e = normalize(cross(uUp, abs(uUp.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0))), n = cross(uUp, e);
    float k1 = floor(60.0 + 90.0 * h4), k2 = floor(45.0 + 70.0 * hf(id * 4u + 9u)), t = uMisc.x / 600.0 * 6.2831853;
    rel += (e * sin(k1 * t + h4 * 6.28) + n * cos(k2 * t + h4 * 3.1)) * 0.22;
    vD += (e * cos(k1 * t + h4 * 6.28) * k1 + n * -sin(k2 * t + h4 * 3.1) * k2) * 0.22 * 6.2831853 / 600.0;
  }
  vec3 vRel = vD - uCamV;
  vec3 tail = rel - vRel * uBox.y;
  float zH = dot(rel, uF), zT = dot(tail, uF);
  float a = uCol.w * (1.0 - smoothstep(0.38 * side, 0.5 * side, length(rel))) * smoothstep(uBox.z, uBox.z * 3.0 + 0.3, zH);
  if (uBox.w > 1.5) a *= smoothstep(-0.2, 1.0, sin(dot(mod(rel + uEyeBox, side), uSheet.xyz) * 6.2831853 / (side * 0.25) - uSheet.w)); // (the sheets: bands a quarter of the box apart running down the wind)
  int c = gl_VertexID;
  if (zH < 0.25 || zT < 0.25 || a < 0.004) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); vIz = 0.0; vA = 0.0; vT = 0.0; return; }
  vec2 sH = vec2(uView.x * 0.5 + uView.z * dot(rel, uR) / zH, uView.y * 0.5 - uView.z * dot(rel, uU) / zH);
  vec2 sT = vec2(uView.x * 0.5 + uView.z * dot(tail, uR) / zT, uView.y * 0.5 - uView.z * dot(tail, uU) / zT);
  vec2 d = sT - sH;
  float L = length(d);
  vec2 dir = L > 1e-3 ? d / L : vec2(0.0, 1.0), pp = vec2(-dir.y, dir.x);
  float w = uView.w * (uBox.w > 0.5 && uBox.w < 1.5 ? clamp(uView.z * 0.012 / zH, 0.9, 2.6) : 0.8);
  vec2 q = (c & 1) == 0 ? sH - dir * 0.5 * w : sT + dir * 0.5 * w;
  q += pp * ((c & 2) == 0 ? -0.5 : 0.5) * w;
  gl_Position = vec4(q / uView.xy * 2.0 - 1.0, 0.0, 1.0);
  vIz = 1.0 / zH; vA = a * (uBox.w > 0.5 && uBox.w < 1.5 ? 1.0 : clamp(1.5 / max(L / uView.w, 1.0), 0.25, 1.0)); vT = float(c & 1);
}`;
export const PRECIP_FS = `${HEAD}
uniform sampler2D uBaseZ;
uniform vec4 uCol;
in float vIz;
in float vA;
in float vT;
layout(location = 0) out vec4 oColor;
void main() {
  if (zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0)) > vIz) discard; // (behind what the frame holds there: a hull, the ground, the cab)
  float a = vA * (1.0 - 0.45 * vT);
  oColor = vec4(uCol.rgb * a, a);
}`;

const fr = (x, m) => ((x % m) + m) % m;
/**
 * The pass's numbers for a frame (pure: tests read it): from the weather (wx-here.js groundWeather's { kind, rain, snow, overcast }), the wind ({ dir (body frame unit), ms }), the eye (eyeM: its
 * body-fixed meters, float64; up: the world's up there; camV: its velocity m/s, body frame), the mission's clock mt (s), the star's height sunUp (-1..1) and the gravity g (m/s2).
 * Returns { layers: [{ name, n, side, exposure, near, mode, shift (16 floats), col [r, g, b, a] }], sheet [x, y, z, phase], eyeBox [x, y, z] } or null (nothing falls).
 */
export function precipFrame(W, wind, eye, mt, sunUp = 0.5, g = 9.81) {
  if (!W || !(W.rain > 0.004 || W.snow > 0.004)) return null;
  const meth = W.kind === 2, up = eye.up, wd = wind && wind.dir ? wind.dir : [0, 0, 0], ms = wind ? wind.ms || 0 : 0;
  const day = Math.max(0, Math.min(1, (sunUp + 0.12) / 0.37)), light = 0.1 + 0.72 * (day * day * (3 - 2 * day)) * (1 - 0.35 * (W.overcast || 0));
  const tint = meth ? [0.98, 0.72, 0.38] : [0.82, 0.88, 0.96];
  const layers = [];
  const wrap = (side) => [fr(eye.eyeM[0], side), fr(eye.eyeM[1], side), fr(eye.eyeM[2], side)];
  const lay = (name, P, v0, windK, amount, alpha, mode) => {
    const n = Math.round(P.max * Math.min(1, amount));
    if (n < 4) return;
    const e = wrap(P.side), shift = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      const v = v0 * CLASS_K[c];
      // (the lattice moves with the drops: down at its speed, along with the wind; the eye's own place subtracted, all in float64 then wrapped, so the card's float32 holds small numbers)
      for (let k = 0; k < 3; k++) shift[c * 4 + k] = fr(-up[k] * v * mt + wd[k] * ms * windK * mt - e[k], P.side);
      shift[c * 4 + 3] = v;
    }
    layers.push({ name, n, side: P.side, exposure: P.exposure, near: P.near, mode, shift, windK, col: [tint[0] * light, tint[1] * light, tint[2] * light, alpha] });
  };
  const gk = Math.sqrt(Math.max(0.05, g) / 9.81);
  if (W.rain > 0.004) {
    const v0 = meth ? 1.6 : Math.min(9, 7 * gk);
    lay('rain', PRECIP_LAYERS.rain, v0, 1, W.rain, (meth ? 0.42 : 0.3) * (0.55 + 0.45 * W.rain), 0);
    lay('far', PRECIP_LAYERS.far, v0, 1, W.rain * W.rain, (meth ? 0.2 : 0.16), 2);
  }
  if (W.snow > 0.004) lay('snow', PRECIP_LAYERS.snow, meth ? 0.6 : 1.0, 0.85, W.snow, 0.85, 1);
  if (!layers.length) return null;
  // the sheets' way along the ground (the wind's, or east) and their phase: a whole number of the band's lengths in the clock's turn
  const sx = wd[0] - up[0] * (wd[0] * up[0] + wd[1] * up[1] + wd[2] * up[2]), sy = wd[1] - up[1] * (wd[0] * up[0] + wd[1] * up[1] + wd[2] * up[2]), sz = wd[2] - up[2] * (wd[0] * up[0] + wd[1] * up[1] + wd[2] * up[2]);
  const sl = Math.hypot(sx, sy, sz) || 1, bands = Math.max(1, Math.round((ms * 600) / (PRECIP_LAYERS.far.side * 0.25)));
  return { layers, sheet: [sx / sl, sy / sl, sz / sl, fr((mt / 600) * bands, 1) * 2 * Math.PI], eyeBox: wrap(PRECIP_LAYERS.far.side), wind: [wd[0] * ms, wd[1] * ms, wd[2] * ms], up, clock: fr(mt, 600) };
}

const MAX_FAILS = 3;
export class GpuPrecip {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    if (dev.zMode !== 'float') throw new Error('the rain wants float render targets');
    this.p = build(gl, PRECIP_VS, PRECIP_FS, dev.zMode, 'precipitation');
    gl.useProgram(this.p); gl.uniform1i(gl.getUniformLocation(this.p, 'uBaseZ'), 0);
    this.u = {};
    for (const n of ['uView', 'uF', 'uR', 'uU', 'uUp', 'uBox', 'uShift', 'uWind', 'uCamV', 'uCol', 'uSheet', 'uMisc', 'uEyeBox']) this.u[n] = gl.getUniformLocation(this.p, n);
    this.vao = gl.createVertexArray();
    this.last = null;
  }
  /** The frame's precipitation laid in (P: precipFrame's; view { W, H, FOCAL, scale, f, r, u } in the body frame; camV m/s body frame). True once drawn; false where the card failed. */
  draw(P, view, camV) {
    if (this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    try { this.pass(P, view, camV); this.fails = 0; gpuOk(); return true; } catch (e) {
      this.error = String((e && e.message) || e);
      if (++this.fails >= MAX_FAILS) console.warn('The rain shader failed three times in a row: no rain is drawn until a reload.', e);
      gpuFailed(e);
      return false;
    }
  }
  pass(P, view, camV) {
    const gl = this.gl, Fr = frameOf(this.dev), u = this.u;
    const was = Fr.deferred; Fr.deferred = true;
    Fr.begin([0, 0, Fr.w - 1, Fr.h - 1], { z: 0 });
    Fr.deferred = was;
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); // (the depth stays what it was)
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.useProgram(this.p); gl.bindVertexArray(this.vao);
    gl.uniform4f(u.uView, view.W, view.H, view.FOCAL, view.scale ?? view.W / 320);
    gl.uniform3fv(u.uF, view.f); gl.uniform3fv(u.uR, view.r); gl.uniform3fv(u.uU, view.u);
    gl.uniform3fv(u.uUp, P.up); gl.uniform3fv(u.uCamV, camV || [0, 0, 0]);
    gl.uniform4fv(u.uSheet, P.sheet); gl.uniform4f(u.uMisc, P.clock, 0, 0, 0); gl.uniform3fv(u.uEyeBox, P.eyeBox);
    let draws = 0, drops = 0;
    for (const L of P.layers) {
      gl.uniform4f(u.uBox, L.side, L.exposure, L.near, L.mode);
      gl.uniform4fv(u.uShift, L.shift);
      gl.uniform3f(u.uWind, P.wind[0] * L.windK, P.wind[1] * L.windK, P.wind[2] * L.windK);
      gl.uniform4fv(u.uCol, L.col);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, L.n); draws++; drops += L.n;
    }
    gl.disable(gl.BLEND);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindVertexArray(null);
    Fr.counts.uploads++;
    Fr.commit();
    this.last = { draws, drops, layers: P.layers.map((L) => `${L.name}:${L.n}`).join(' ') };
    const err = glError(this, gl, `precip|${Fr.w}x${Fr.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the rain`);
  }
}
let current = null, stand = undefined, brokeGen = -1;
/** The precipitation's drawer on the card as it is now, or null (no card, lost, or its shader would not build). */
export function gpuPrecip() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuPrecip(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The rain shader would not build here: no rain is drawn.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (draw(P, view, camV)), null for none, undefined for the real one again. */
export function setGpuPrecipForTest(s) { stand = s; }
