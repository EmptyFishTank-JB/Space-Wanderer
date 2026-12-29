// The galaxy map's picture of the whole Milky Way, drawn on the map's card (stage 3; the shaders and what they do: galdisk-glsl.js). The
// baked top-down map (milkyway.js galaxyMap, 512 x 512) goes up once as a mipmapped texture and the 24,000 proxy points (galmacro.js
// macroPoints) once as a static buffer; a frame of it is then two draw calls and a handful of uniforms, nothing sent up. Made once a
// context (the map's card, mapgl.js: a lost context makes it again), by the map's one frame (mapgeo-gl.js GeoFrame.macro).
import { DISK_VS, DISK_FS, POINTS_VS, POINTS_FS, DISK_STEPS, DISK_STEPS_FAINT, FAINT_ALPHA, FIELD_VS, FIELD_FS, FIELD_K } from './galdisk-glsl.js';
import { MW, galaxyMap, galaxyModel } from '../../space/milkyway.js';
import { macroPoints } from '../galmacro.js';
import { FOC, microTier } from '../../flight/galview.js';

const smooth01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** The face-on optical depth of the densest dust (the map's B at 1). */
export const DISK_DUST = 4;
/** The layer's strength and exposure, as the processor's renderMacro has them: alpha (macroAlpha) times dimmer close in (the map's 195 ly texels a wash). */
export const diskGain = (alpha, dist) => alpha * (0.3 + 0.7 * smooth01((dist - 2000) / 28000));
/**
 * The field stars' strength (galdisk-glsl.js FIELD_VS) by the zoom: coming in past 150 ly (the camera set's own stars carry the view
 * closer), full from 600 ly, and going as the whole galaxy comes into view (its glow and proxy points carry it from 70,000 ly).
 */
export const fieldGain = (dist) => 1.1 * smooth01((dist - 150) / 450) * (1 - smooth01((dist - 25000) / 45000));
/**
 * The card's lift of the galaxy's glow and its field stars at the middle zooms (x1 close in and from 25,000 ly out, up to x(1 + glow) and
 * x(1 + field) between 3,000 and 10,000 ly): inside the disk, the arms and the field read over the map's quieter grid there (galview.js
 * gridTiersCard). Only uniforms change; diskGain and fieldGain stay the processor's and the field's own.
 */
export const MID_LIFT = { glow: 0.6, field: 0.3 };
export const midLift = (dist, k) => 1 + k * smooth01((dist - 800) / 2200) * (1 - smooth01((dist - 10000) / 15000));
/** The field stars on (the default) or off: tools/galmap-mw-shots.mjs --perf times the map both ways in one page. */
export const fieldStars = { on: true };
/** The field's finer cell (ly, a power of two) and how far toward the next level up (0..1): the grid FIELD_K cells a side spans 3 times the zoom. */
export function fieldCells(dist) {
  const L = Math.log2(Math.max(1, (3 * dist) / FIELD_K)), l0 = Math.floor(L);
  return { cell: 2 ** l0, mix: L - l0 };
}
/** The points' brightness (0..1 a channel per unit of their color), as the processor's. */
export const pointsGain = (alpha, dist) => (alpha * 190 * Math.min(1, (20000 / dist) ** 0.9)) / 255;

function program(gl, vs, fs, what) {
  const make = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the galaxy's ${what} shader: ${gl.getShaderInfoLog(s)}`);
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, make(gl.VERTEX_SHADER, vs)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the galaxy's ${what} shader: ${gl.getProgramInfoLog(p)}`);
  return p;
}
const UNIFORMS = ['uTarget', 'uCell', 'uMix', 'uSolD', 'uNear', 'uSteps', 'uMap', 'uC', 'uF', 'uR', 'uU', 'uCen', 'uFoc', 'uSize', 'uS', 'uGain', 'uCore', 'uMapSize', 'uTexel', 'uRadius', 'uLodMax', 'uThin', 'uBulgeH', 'uBulgeR', 'uThickH', 'uThickK', 'uDust'];

/** The disk and the points on one context: { draw(spec, W, H, s) }; `uploads` counts what went up (twice, once: the map and the points). */
export class GpuDisk {
  constructor(m) {
    const gl = (this.gl = m.gl);
    this.gen = m.generation; this.uploads = 0; this.model = galaxyModel(); // (the map's version it holds: made again for another)
    this.disk = program(gl, DISK_VS, DISK_FS, 'disk');
    this.pts = program(gl, POINTS_VS, POINTS_FS, 'points');
    this.u = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(this.disk, n)]));
    this.pu = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(this.pts, n)]));
    this.field = program(gl, FIELD_VS, FIELD_FS, 'field stars');
    this.fu = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(this.field, n)]));
    { const m = galaxyMap().sample(0, 0); this.solD = m.r + 0.55 * m.g; } // (the map's density at Sol: the field's chance is measured against it)
    // the map, mipmapped (its levels are the averages the processor's macroTexture halves down to)
    const G = galaxyMap(), N = G.size;
    this.tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, G.data); this.uploads++;
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.lodMax = Math.log2(N);
    // the points, interleaved (x, y, z, r, g, b), one instance each
    const P = macroPoints(), buf = new Float32Array(P.n * 6);
    for (let k = 0; k < P.n; k++) for (let c = 0; c < 3; c++) { buf[k * 6 + c] = P.pos[k * 3 + c]; buf[k * 6 + 3 + c] = P.col[k * 3 + c]; }
    this.nPts = P.n;
    this.vao = gl.createVertexArray(); this.vbo = gl.createBuffer();
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW); this.uploads++;
    [['aPos', 0], ['aCol', 12]].forEach(([n, off]) => { const loc = gl.getAttribLocation(this.pts, n); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 24, off); gl.vertexAttribDivisor(loc, 1); });
    gl.bindVertexArray(null);
    this.empty = gl.createVertexArray(); // (the disk's triangle has no attributes)
  }
  /** Let go of what it holds on the card (another version of the map is wanted: milkyway.js galaxyModel). */
  dispose() {
    const gl = this.gl;
    gl.deleteTexture(this.tex); gl.deleteBuffer(this.vbo); gl.deleteVertexArray(this.vao); gl.deleteVertexArray(this.empty); gl.deleteProgram(this.disk); gl.deleteProgram(this.pts); gl.deleteProgram(this.field);
  }
  /** The camera's uniforms on program p (locations U). */
  camera(U, v, W, H, s) {
    const gl = this.gl;
    gl.uniform3fv(U.uC, v.C); gl.uniform3fv(U.uF, v.f); gl.uniform3fv(U.uR, v.r); gl.uniform3fv(U.uU, v.u);
    gl.uniform2f(U.uCen, v.cx, v.cy); gl.uniform1f(U.uFoc, FOC); gl.uniform2f(U.uSize, W, H); gl.uniform1f(U.uS, s);
  }
  /**
   * The galaxy over what is on the canvas (W x H device pixels, s of them a UI unit), added, in the window spec { x0, y0, w, h } (UI units):
   * spec.view the map's view (galview.js mapView: C, f, r, u, cx, cy, dist), spec.alpha its strength (macroAlpha). Two draw calls.
   */
  draw(spec, W, H, s) {
    const gl = this.gl, v = spec.view, X0 = Math.round(spec.x0 * s), Y0 = Math.round(spec.y0 * s), X1 = Math.round((spec.x0 + spec.w) * s), Y1 = Math.round((spec.y0 + spec.h) * s);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(X0, H - Y1, X1 - X0, Y1 - Y0);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    // the disk
    const U = this.u;
    gl.useProgram(this.disk);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(U.uMap, 0);
    this.camera(U, v, W, H, s);
    gl.uniform1f(U.uGain, diskGain(spec.alpha, v.dist) * midLift(v.dist, MID_LIFT.glow));
    gl.uniform3f(U.uCore, MW.core[0], MW.core[1], MW.core[2]); gl.uniform1f(U.uMapSize, MW.mapSize); gl.uniform1f(U.uTexel, MW.mapSize / MW.mapPx); gl.uniform1f(U.uRadius, MW.radius); gl.uniform1f(U.uLodMax, this.lodMax);
    gl.uniform1i(U.uSteps, spec.alpha < FAINT_ALPHA ? DISK_STEPS_FAINT : DISK_STEPS);
    gl.uniform1f(U.uThin, MW.thinHalfH); gl.uniform1f(U.uBulgeH, MW.bulgeHalfH); gl.uniform1f(U.uBulgeR, MW.bulgeR); gl.uniform1f(U.uThickH, MW.thickH); gl.uniform1f(U.uThickK, MW.thickK); gl.uniform1f(U.uDust, DISK_DUST);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // the points
    const P = this.pu;
    gl.useProgram(this.pts);
    this.camera(P, v, W, H, s);
    gl.uniform1f(P.uGain, pointsGain(spec.alpha, v.dist));
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.nPts);
    // the field stars (none close in, none of the whole galaxy: fieldGain)
    let draws = 2;
    const fg = fieldGain(v.dist);
    if (fieldStars.on && fg > 0.003 && v.target) {
      const F = this.fu, fc = fieldCells(v.dist);
      gl.useProgram(this.field);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(F.uMap, 0);
      this.camera(F, v, W, H, s);
      gl.uniform3f(F.uCore, MW.core[0], MW.core[1], MW.core[2]); gl.uniform1f(F.uMapSize, MW.mapSize); gl.uniform1f(F.uTexel, MW.mapSize / MW.mapPx); gl.uniform1f(F.uLodMax, this.lodMax);
      gl.uniform1f(F.uThin, MW.thinHalfH); gl.uniform1f(F.uBulgeH, MW.bulgeHalfH); gl.uniform1f(F.uBulgeR, MW.bulgeR);
      gl.uniform2f(F.uTarget, v.target[0], v.target[1]); gl.uniform1f(F.uCell, fc.cell); gl.uniform1f(F.uMix, fc.mix);
      gl.uniform1f(F.uGain, fg * midLift(v.dist, MID_LIFT.field)); gl.uniform1f(F.uSolD, this.solD); gl.uniform1f(F.uNear, microTier(v.dist).depth);
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.POINTS, 0, 2 * FIELD_K * FIELD_K);
      draws++;
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    return draws;
  }
}
