// The unified terrain's materials (stage 2), on the card. The materials are procedural nodes built in Blender (assets/materials/terrain-materials.blend, tools/blender/materials/), converted
// to GLSL by tools/blender/mat2glsl (src/flight/gen/terrain-materials-glsl.js, generated, do not edit). Nothing is stored as an image: at the first terrain draw each material is BAKED on the
// card into a layer of two texture arrays, 512 x 512 each, mipmapped, one material a frame (a few ms on a real card), then kept:
//   uMatA  RGBA8  albedo (sRGB bytes: the game's 0..255 palette colors) + height
//   uMatB  RGBA8  the height's gradient per texel (x, y: 0.5 + 3 g), roughness, emission (/ 8)
// Nothing is read back. The tile is made seamless on the card (four samples of the material at the tile's own shifts, smooth-stepped, contrast kept), so it repeats exactly.
// `surfaceMat` (GLSL, MATERIAL_SURFACE) blends them by slope, altitude, latitude, the map's color (biome), moisture and the world's palette: the top three of thirteen weights a pixel, height-based
// blending, biplanar mapping (the two dominant axes of the surface's normal, so cliffs do not stretch), anti-tiling (a stochastic square-cell blend with random offset and 90 degree turns, contrast kept, at the
// finest scale; two more scales at integer-matrix turns, so no patch seam), all under the planet's own large-scale color: a material gives the DETAIL (its texture over its own mean) on the world's color.
import { MATERIAL_LIB, MATERIAL_FUNCS, MATERIALS } from './gen/terrain-materials-glsl.js';

const NSCALES = 4; // (the coarser scales over the finest, each 16 times the last)
export const MAT_SIZE = 512, MAT_LEVELS = 10, MAT_N = MATERIALS.length;
export const MAT_ID = Object.fromEntries(MATERIALS.map((m) => [m.name, m.id]));
/** The game's own use of each material (not Blender's): S the meters one tile covers at the finest scale (a power of two: the lattice's cell is 1024 m), abs how much of the material's own mean color replaces
 * the world's (0: the world's color carries the detail; 1: the material's own), fam which color the detail rides on (0 the map's, 1 the world's rock, 2 its own). */
export const MAT_STYLE = {
  regolith: { S: 2, abs: 0.12, fam: 0 }, rock: { S: 4, abs: 0.2, fam: 1 }, basalt: { S: 4, abs: 0.25, fam: 1 }, crust: { S: 4, abs: 0.5, fam: 1 }, lava: { S: 4, abs: 1, fam: 2 },
  grass: { S: 1, abs: 0.8, fam: 0 }, dry_grass: { S: 1, abs: 0.65, fam: 0 }, soot: { S: 2, abs: 1, fam: 2 }, dirt: { S: 2, abs: 0.3, fam: 0 }, sand: { S: 2, abs: 0.45, fam: 0 },
  mud: { S: 2, abs: 0.6, fam: 0 }, snow: { S: 2, abs: 1, fam: 2 }, ice: { S: 4, abs: 1, fam: 2 },
};
/** The materials whose tile is a ruled pattern (a Blender wave: sand's ripples, snow's sastrugi). Their coarser scales blow the tile up 256 to 65,536 times, and the ripples come back as dunes 10 m
 * to 5 km apart, all one spacing and one heading by the cube face's axes, not the wind: ruled stripes across a desert or a snowfield. On the planet generator's ground (terrain version 4, uMatK.w:
 * its deserts are sand from the map's biome colors, so it showed in every desert there) they keep the finest two scales only (ripples to about a meter); the dunes are the ground's own (drylands.js). */
export const MAT_RULED = new Set(['sand', 'snow']);
/** The coarse scales (of NSCALES) a material keeps: on the planet generator's ground (pg) a ruled one keeps one. */
export const coarseScales = (name, pg) => (pg && MAT_RULED.has(name) ? 1 : NSCALES);
/**
 * Versions 1 to 3 (and an authored world on version 4: Earth, Mars, Titan, the icy moons) showed the same stripes: sand in Earth's deserts (its color and its tilt in the light, bands hundreds of meters
 * apart), snow on every world's poles and white ground (its sastrugi are in its height: bands of light and shade). There the ruled tiles keep their own finest two scales, and their coarser ones (k >= 2,
 * tiles 512 m and more for sand) are read from a NOISE tile, dirt's (a smooth fbm: no line, no cell), its brightness only (no hue of its own), at `amp` of its contrast in color, height and tilt: the
 * large-scale variation stays (sand at about dirt's own, 5 to 8% over a few hundred meters; snow at a third, as its own color varies little), the ruled pattern goes. docs/terrain/mat-stripes/README.md.
 */
export const MAT_COARSE_SUB = { sand: { src: 'dirt', amp: 0.5 }, snow: { src: 'dirt', amp: 0.35 } };
/** ?matruled=0: versions 1 to 3 draw every scale of a ruled tile as they did (the stripes back; for before-and-after pictures). On by default: tests/mat-ruled-coarse.test.mjs measures the stripes gone. */
export const ruledFixWanted = (search = (typeof location !== 'undefined' && location.search) || '') => !/[?&]matruled=0\b/.test(search || '');
/** uMatK.w, how the ruled tiles' coarse scales are drawn: 1 the planet generator's ground (its map carrying the climate: MAT_RULED's cut), 2 elsewhere (MAT_COARSE_SUB), 0 with ?matruled=0 (as before). */
export const ruledMode = (climate, search) => (climate ? 1 : ruledFixWanted(search) ? 2 : 0);
const ROWS = 128; // rows of a material's tile baked a frame on a real card (a software card: ROWS_SOFT)
const ROWS_SOFT = 4;
/** Rows a frame: ?matrows=N, else by the card (a software one, SwiftShader or llvmpipe, makes a few rows a frame so no frame stalls). */
const isSoftware = (gl) => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return !!e && /swiftshader|llvmpipe|software/i.test(String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL))); };
function rowsFor(gl) {
  const q = typeof location !== 'undefined' ? /[?&]matrows=(\d+)/.exec(location.search) : null;
  if (q) return Math.max(1, Math.min(MAT_SIZE, +q[1]));
  return isSoftware(gl) ? ROWS_SOFT : ROWS;
}
export const MAT_BUMP = 14; // the tilt a unit of height gradient per texel makes (set so a tile's cracks lean about 45 degrees)

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const arr = (type, name, fn) => `const ${type} ${name}[${MAT_N}] = ${type}[${MAT_N}](${MATERIALS.map(fn).join(', ')});`;

// ───────── the bake ─────────
const VS = '#version 300 es\nvoid main(){ vec2 v = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(v * 2.0 - 1.0, 0.0, 1.0); }';
const BAKE_HEAD = `#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\nlayout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;\n`;
const bake1 = (m) => `${BAKE_HEAD}${MATERIAL_LIB}\n${MATERIAL_FUNCS}
const float TILE = ${f(m.tile_m)};
MatSample sm(vec2 uv) { return mat_${m.name}(vec3(uv * TILE, 0.0)); }
struct V { vec4 a; vec4 b; };
V ev(vec2 uv) { MatSample m = sm(uv); return V(vec4(m.albedo, m.height), vec4(m.rough, max(m.emit.r, max(m.emit.g, m.emit.b)) / 8.0, 0.0, 0.0)); }
void main() {
  vec2 uv = gl_FragCoord.xy / ${f(MAT_SIZE)};
  vec2 s = uv * uv * (3.0 - 2.0 * uv);
  V v0 = ev(uv), v1 = ev(uv - vec2(1.0, 0.0)), v2 = ev(uv - vec2(0.0, 1.0)), v3 = ev(uv - vec2(1.0, 1.0));
  float w0 = (1.0 - s.x) * (1.0 - s.y), w1 = s.x * (1.0 - s.y), w2 = (1.0 - s.x) * s.y, w3 = s.x * s.y;
  float k = inversesqrt(w0 * w0 + w1 * w1 + w2 * w2 + w3 * w3);
  vec4 ma = 0.25 * (v0.a + v1.a + v2.a + v3.a), mb = 0.25 * (v0.b + v1.b + v2.b + v3.b);
  // (a shifted tile's blend at its edges is the tile's own: periodic; the variance kept by k, mean as the four samples')
  o0 = max(k * (w0 * v0.a + w1 * v1.a + w2 * v2.a + w3 * v3.a) + (1.0 - k) * ma, 0.0);
  o1 = max(k * (w0 * v0.b + w1 * v1.b + w2 * v2.b + w3 * v3.b) + (1.0 - k) * mb, 0.0);
}`;
const COMPOSE = `${BAKE_HEAD}uniform sampler2D uS0; uniform sampler2D uS1;
vec3 enc(vec3 x) { x = clamp(x, 0.0, 1.0); return mix(x * 12.92, 1.055 * pow(x, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), x)); }
float H(ivec2 p) { return texelFetch(uS0, ivec2(p.x & ${MAT_SIZE - 1}, p.y & ${MAT_SIZE - 1}), 0).a; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 a = texelFetch(uS0, p, 0), b = texelFetch(uS1, p, 0);
  vec2 g = 0.5 * vec2(H(p + ivec2(1, 0)) - H(p - ivec2(1, 0)), H(p + ivec2(0, 1)) - H(p - ivec2(0, 1)));
  o0 = vec4(enc(a.rgb), clamp(a.a, 0.0, 1.0));
  o1 = vec4(clamp(0.5 + 3.0 * g, 0.0, 1.0), clamp(b.r, 0.0, 1.0), clamp(b.g, 0.0, 1.0));
}`;

function program(gl, fs, what) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`terrain material ${what}: ${gl.getShaderInfoLog(sh)}`);
    gl.attachShader(p, sh);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`terrain material ${what} link: ${gl.getProgramInfoLog(p)}`);
  return p;
}

export class TerrainMaterials {
  /** unitA, unitB: the texture units the two arrays sit on while drawn. Throws where the card can't (no float targets). */
  constructor(gl, unitA, unitB) {
    this.gl = gl; this.unitA = unitA; this.unitB = unitB;
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('the terrain materials want float render targets');
    this.rows = rowsFor(gl); this.cur = null; this.vao = null; this.ready = new Uint8Array(MAT_N); this.mask = 0; this.count = 0; this.ms = 0; this.programs = new Array(MAT_N).fill(null);
    const mk = (unit) => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, MAT_LEVELS, gl.RGBA8, MAT_SIZE, MAT_SIZE, MAT_N);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
      const an = gl.getExtension('EXT_texture_filter_anisotropic');
      if (an) gl.texParameterf(gl.TEXTURE_2D_ARRAY, an.TEXTURE_MAX_ANISOTROPY_EXT, isSoftware(gl) ? 1 : Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      return t;
    };
    this.A = mk(unitA); this.B = mk(unitB);
    const sc = (unit) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, MAT_SIZE, MAT_SIZE); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    this.S0 = sc(unitA); this.S1 = sc(unitB);
    this.fb1 = gl.createFramebuffer(); this.fb2 = gl.createFramebuffer();
    this.compose = null;
  }
  /** Bake a slice of the next material not yet made (`rows` rows of its 512 a call: a software card must not stall a frame; a real card does a material in a few ms); the number ready. */
  step(rows = this.rows) {
    const gl = this.gl;
    if (!this.cur) { const m = MATERIALS.find((x) => !this.ready[x.id]); if (!m) return this.count; this.cur = { m, row: 0 }; }
    const { m } = this.cur;
    const t0 = performance.now();
    const keep = { fb: gl.getParameter(gl.FRAMEBUFFER_BINDING), vp: gl.getParameter(gl.VIEWPORT), prog: gl.getParameter(gl.CURRENT_PROGRAM), vao: gl.getParameter(gl.VERTEX_ARRAY_BINDING), sc: gl.isEnabled(gl.SCISSOR_TEST) };
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    if (!this.vao) this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, MAT_SIZE, MAT_SIZE);
    // pass 1: a slice of the seamless tile into two half-float scratch targets
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb1);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.S0, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.S1, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    if (!this.programs[m.id]) this.programs[m.id] = program(gl, bake1(m), m.name);
    gl.useProgram(this.programs[m.id]);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, this.cur.row, MAT_SIZE, Math.min(rows, MAT_SIZE - this.cur.row));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.cur.row += rows;
    if (this.cur.row >= MAT_SIZE) {
      gl.disable(gl.SCISSOR_TEST);
      // pass 2: into the layer of both arrays (bytes), the gradient from the height
      if (!this.compose) { this.compose = program(gl, COMPOSE, 'compose'); gl.useProgram(this.compose); gl.uniform1i(gl.getUniformLocation(this.compose, 'uS0'), this.unitA); gl.uniform1i(gl.getUniformLocation(this.compose, 'uS1'), this.unitB); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb2);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.A, 0, m.id);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, this.B, 0, m.id);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.useProgram(this.compose);
      gl.activeTexture(gl.TEXTURE0 + this.unitA); gl.bindTexture(gl.TEXTURE_2D, this.S0);
      gl.activeTexture(gl.TEXTURE0 + this.unitB); gl.bindTexture(gl.TEXTURE_2D, this.S1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, null, 0, 0);
      for (const [unit, t] of [[this.unitA, this.A], [this.unitB, this.B]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); }
      this.ready[m.id] = 1; this.mask |= 1 << m.id; this.count++; this.cur = null;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, keep.fb); gl.viewport(...keep.vp); gl.useProgram(keep.prog); gl.bindVertexArray(keep.vao);
    if (!keep.sc) gl.disable(gl.SCISSOR_TEST); else gl.enable(gl.SCISSOR_TEST);
    this.ms += performance.now() - t0;
    return this.count;
  }
  /** Bake what is left (tools and tests). */
  all() { while (this.count < MAT_N) this.step(MAT_SIZE); return this.count; }
  /** Both arrays on their units for a draw. */
  bind() {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + this.unitA); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.A);
    gl.activeTexture(gl.TEXTURE0 + this.unitB); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.B);
  }
}

// ───────── the pixel ─────────
const NAMES = MATERIALS.map((m) => m.name);
const IDS = MATERIALS.map((m) => `#define M_${m.name.toUpperCase()} ${m.id}`).join('\n');
/** GLSL put after TERRAIN_FS's SurfIn: surfaceMat(SurfIn, inout SurfOut). */
export const MATERIAL_SURFACE = `
#define NMAT ${MAT_N}
${IDS}
uniform highp sampler2DArray uMatA;
uniform highp sampler2DArray uMatB;
uniform vec4 uMatK;  // x: 1 where the materials are used, y: the tilt of a unit gradient, z: ready mask (bits), w: the ruled tiles' coarse scales (ruledMode: 1 the planet generator's cut, 2 a noise tile's, 0 as before)
uniform vec4 uMatW;  // the world's: x lava, y icy, z the biome's dryness (unused), w 0
struct SurfOut { vec3 grad; float rough; vec3 glow; };
${arr('float', 'MS_S', (m) => f(MAT_STYLE[m.name].S))}
${arr('float', 'MS_ABS', (m) => f(MAT_STYLE[m.name].abs))}
${arr('int', 'MS_FAM', (m) => String(MAT_STYLE[m.name].fam))}
${arr('int', 'MS_COARSE_PG', (m) => String(coarseScales(m.name, true)))}
${arr('int', 'MS_SUB', (m) => String(MAT_COARSE_SUB[m.name] ? MAT_ID[MAT_COARSE_SUB[m.name].src] : -1))}
${arr('float', 'MS_SUBK', (m) => f(MAT_COARSE_SUB[m.name] ? MAT_COARSE_SUB[m.name].amp : 1))}
float lum3(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec2 rot90(vec2 v, int r) { return r == 0 ? v : r == 1 ? vec2(-v.y, v.x) : r == 2 ? -v : vec2(v.y, -v.x); }
// one material's layer at a point: the stochastic square-cell blend at the finest scale, one tap at each of two coarser ones
struct MT { vec4 a; vec4 b; };
MT matTaps(int m, vec2 uv, vec2 dx, vec2 dy, ivec2 cellK, int seed, vec4 mA, vec4 mB) {
  float lod0 = log2(max(max(length(dx), length(dy)) * ${f(MAT_SIZE)}, 1e-6));
  vec4 a0 = textureGrad(uMatA, vec3(uv, float(m)), dx, dy), b0 = textureGrad(uMatB, vec3(uv, float(m)), dx, dy);
  if (lod0 > 4.0 || (int(uMatW.z) & 2) != 0) return MT(a0, b0); // (far enough that no repeat can show: one tap)
  // anti-tiling: the tile again, turned by an integer matrix (so no patch seam) and moved, the two blended by a smooth noise of cells of the lattice (the cell's hash), contrast kept; the cross-fade to the plain tile over lod 3..4
  const mat2 R = mat2(1.0, -1.0, 1.0, 1.0);
  vec2 u1 = R * uv * 0.5 + vec2(0.31, 0.77), d1x = R * dx * 0.5, d1y = R * dy * 0.5;
  vec4 a1 = textureGrad(uMatA, vec3(u1, float(m)), d1x, d1y), b1 = textureGrad(uMatB, vec3(u1, float(m)), d1x, d1y);
  vec2 g1 = (b1.xy - 0.5);
  b1.xy = transpose(R) * g1 * 0.5 + 0.5;
  vec2 cf = uv * 0.25; ivec2 ci = ivec2(floor(cf)) + cellK / 4; vec2 ff = fract(cf); ff = ff * ff * (3.0 - 2.0 * ff);
  float w = mix(mix(hsh(ivec3(ci, seed)), hsh(ivec3(ci + ivec2(1, 0), seed)), ff.x), mix(hsh(ivec3(ci + ivec2(0, 1), seed)), hsh(ivec3(ci + ivec2(1, 1), seed)), ff.x), ff.y);
  w = smoothstep(0.3, 0.7, w);
  float kk = inversesqrt(w * w + (1.0 - w) * (1.0 - w));
  vec4 sa = max(mA + kk * (mix(a0, a1, w) - mA), 0.0), sb = mB + kk * (mix(b0, b1, w) - mB);
  float t = clamp(lod0 - 3.0, 0.0, 1.0);
  return MT(mix(sa, a0, t), mix(sb, b0, t));
}
struct MS { vec3 c; float h; vec3 g; float r; float e; };
MS matEval(int m, vec4 mA, vec4 mB, vec3 loc, vec3 K, vec3 dLx, vec3 dLy, ivec3 ax, vec3 pw, int nproj) {
  float S = MS_S[m];
  vec3 mean = mA.rgb * 255.0;
  vec3 ratio = vec3(0.0); float hh = 0.0, rr = 0.0, ee = 0.0, wsum = 0.0; vec3 gw = vec3(0.0);
  ivec3 Ki = ivec3(K + 0.5);
  for (int pi = 0; pi < 2; pi++) {
    if (pi >= nproj) break;
    int a = pi == 0 ? ax.x : ax.y;
    float wp = pi == 0 ? pw.x : pw.y;
    // the axes: a = 0: (y, z), 1: (z, x), 2: (x, y)
    vec2 uvw = a == 0 ? loc.yz : a == 1 ? loc.zx : loc.xy;
    vec2 dx = a == 0 ? dLx.yz : a == 1 ? dLx.zx : dLx.xy, dy = a == 0 ? dLy.yz : a == 1 ? dLy.zx : dLy.xy;
    ivec2 Kp = a == 0 ? Ki.yz : a == 1 ? Ki.zx : Ki.xy;
    vec3 eU = a == 0 ? vec3(0, 1, 0) : a == 1 ? vec3(0, 0, 1) : vec3(1, 0, 0), eV = a == 0 ? vec3(0, 0, 1) : a == 1 ? vec3(1, 0, 0) : vec3(0, 1, 0);
    float inv = 1.0 / S;
    ivec2 cellK = Kp * int(1024.0 / S) ;
    MT t0 = matTaps(m, uvw * inv, dx * inv, dy * inv, cellK, m * 13 + a * 3, mA, mB);
    // coarser scales (each 8 times the last, turned by an integer matrix so the lattice stays whole: no patch seam), one tap each, only where its mips still hold something
    vec3 rt = pow((t0.a.rgb + 0.02) / (mA.rgb + 0.02), vec3(1.25)); // (a little more contrast than the tile has: the picture's palette and dither take some away)
    float h = t0.a.a;
    vec2 gt = (t0.b.xy - 0.5) / 3.0;
    float rg = t0.b.z;
    float sc = inv, ew = 1.0;
    int FL = int(uMatW.z);
    int mode = int(uMatK.w + 0.5), kN = mode == 1 ? MS_COARSE_PG[m] : ${NSCALES}; // (a ruled tile keeps its finer scales only on the planet generator's ground: MAT_RULED)
    // (elsewhere its scales from k = 2 come from a noise tile, its brightness at MS_SUBK of its contrast: MAT_COARSE_SUB; not baked yet, none)
    int sm = mode == 2 ? MS_SUB[m] : -1; float subK = MS_SUBK[m];
    vec4 sA = mA, sB = mB;
    if (sm >= 0) { if (((int(uMatK.z) >> sm) & 1) == 0) kN = 1; else { sA = textureLod(uMatA, vec3(0.5, 0.5, float(sm)), ${f(MAT_LEVELS - 1)}); sB = textureLod(uMatB, vec3(0.5, 0.5, float(sm)), ${f(MAT_LEVELS - 1)}); } }
    for (int k = 1; k <= ${NSCALES}; k++) {
      if ((FL & 1) != 0 || k > kN) break;
      bool sk = sm >= 0 && k >= 2;
      int lm = sk ? sm : m; vec4 kA = sk ? sA : mA, kB = sk ? sB : mB; float kk = sk ? subK : 1.0;
      sc *= 0.0625; ew *= 0.8;
      mat2 M = k == 1 ? mat2(2.0, 1.0, -1.0, 2.0) : k == 2 ? mat2(3.0, 2.0, -2.0, 3.0) : k == 3 ? mat2(4.0, 3.0, -3.0, 4.0) : mat2(5.0, 2.0, -2.0, 5.0);
      // (the lattice cell's own phase in this scale's tiles: a coarse tile is bigger than the cell, so the cell's place in it must be kept, or each cell would show its own seam)
      vec2 u = M * (uvw * sc + fract(vec2(Kp) * (1024.0 * sc))) + vec2(0.37 * float(k), 0.61 - 0.11 * float(k)), ddx = M * (dx * sc), ddy = M * (dy * sc);
      float lod = log2(max(sqrt(length(ddx) * length(ddy)) * ${f(MAT_SIZE)}, 1e-6)) + 0.5;
      if (lod > 7.5) continue;
      float lq = lod;
      vec4 ak = textureLod(uMatA, vec3(u, float(lm)), lq);
      vec3 rq = (ak.rgb + 0.02) / (kA.rgb + 0.02);
      if (sk) rq = vec3(pow((lum3(ak.rgb) + 0.02) / (lum3(kA.rgb) + 0.02), kk)); // (the noise tile's brightness only)
      rt *= pow(rq, vec3(0.9));
      h += (ak.a - kA.a) * 0.4 * ew * kk;
      if (lod < 4.5) {
        vec4 bk = textureLod(uMatB, vec3(u, float(lm)), lq);
        vec2 gk = transpose(M) * ((bk.xy - 0.5) / 3.0);
        gt += gk * (ew * 0.35 * kk); rg += (bk.z - kB.z) * 0.3 * ew * kk;
      }
    }
    ratio += wp * rt; hh += wp * h; rr += wp * rg; ee += wp * t0.b.w; gw += wp * (gt.x * eU + gt.y * eV); wsum += wp;
  }
  float iw = 1.0 / max(wsum, 1e-4);
  MS r;
  r.c = clamp(ratio * iw, 0.15, 4.0) * 1.0;
  r.h = hh * iw; r.g = gw * iw; r.r = clamp(rr * iw, 0.0, 1.0); r.e = ee * iw * 8.0;
  r.c = r.c; // (the caller puts the family color under it)
  return r;
}
struct Top { float v0, v1, v2; int i0, i1, i2; };
void push(inout Top t, int id, float w) {
  if (w <= t.v2 || ((int(uMatK.z) >> id) & 1) == 0) return;
  if (w > t.v0) { t.v2 = t.v1; t.i2 = t.i1; t.v1 = t.v0; t.i1 = t.i0; t.v0 = w; t.i0 = id; }
  else if (w > t.v1) { t.v2 = t.v1; t.i2 = t.i1; t.v1 = w; t.i1 = id; }
  else { t.v2 = w; t.i2 = id; }
}
Top matWeights(SurfIn s) {
  Top T = Top(0.0, 0.0, 0.0, 0, 0, 0);
  vec3 b = s.base; float lum = lum3(b);
  float rk = max(clamp((0.88 - s.slope) * 4.5, 0.0, 1.0), clamp((0.975 - s.slope) * 7.0, 0.0, 1.0) * 0.75);
  float cold = smoothstep(196.0, 232.0, min(b.r, min(b.g, b.b)));
  float polar = smoothstep(1.15, 1.45, abs(s.lat));
  float lava = uMatW.x, icyW = uMatW.y, live = s.live;
  vec3 rc = uG[SH_ROCK].xyz; float bas = smoothstep(95.0, 55.0, lum3(rc));
  float fl = 1.0 - rk;
  float coldK = max(cold, polar * 0.6 * (1.0 - lava));
  float rockK = rk * (1.0 - 0.65 * coldK) * (1.0 - 0.5 * lava);
  push(T, M_ROCK, rockK * (1.0 - bas)); push(T, M_BASALT, rockK * bas);
  // ice and snow
  float snowK = coldK * (1.0 - 0.8 * rk);
  push(T, M_SNOW, snowK * (1.0 - 0.7 * icyW));
  push(T, M_ICE, coldK * fl * (icyW * (0.5 + 0.5 * smoothstep(0.35, 0.6, s.n1k)) + (1.0 - icyW) * 0.3 * smoothstep(0.62, 0.78, s.n256)));
  float ground = fl * (1.0 - coldK) * (1.0 - lava);
  if (live > 0.5) {
    float gr = clamp((b.g - 0.5 * (b.r + b.b)) / 38.0, 0.0, 1.0);
    float warm = b.r - b.b;
    float dryG = (1.0 - gr) * smoothstep(18.0, 55.0, warm) * smoothstep(85.0, 125.0, lum);
    float desert = (1.0 - gr) * smoothstep(145.0, 185.0, lum) * smoothstep(25.0, 60.0, warm);
    float beach = 1.0 - smoothstep(1.5, 9.0, s.hm);
    float wet = smoothstep(2.0, 7.0, s.hm) * (1.0 - smoothstep(14.0, 40.0, s.hm)) * smoothstep(0.45, 0.7, s.n64);
    push(T, M_GRASS, ground * gr * (1.0 - 0.25 * smoothstep(0.55, 0.75, s.n64)));
    push(T, M_DRY_GRASS, ground * dryG * (1.0 - desert));
    push(T, M_SAND, ground * max(beach * 0.9, desert));
    push(T, M_MUD, ground * wet * 0.6 * (1.0 - gr));
    push(T, M_DIRT, ground * (max(0.0, 1.0 - gr - dryG - desert) * 0.8 + gr * 0.28 * smoothstep(0.55, 0.75, s.n64) + (1.0 - gr) * 0.15));
  } else {
    float soot = smoothstep(80.0, 42.0, lum);
    float dirt = 0.4 * smoothstep(0.45, 0.68, s.n256) * clamp((b.r - b.b) / 60.0 - 0.1, 0.0, 1.0);
    push(T, M_SOOT, ground * soot * 0.9);
    push(T, M_DIRT, ground * dirt * (1.0 - soot));
    push(T, M_REGOLITH, ground * (1.0 - soot * 0.9) * (1.0 - dirt));
  }
  // a lava world: pools in the low ground, crust and basalt round them
  float pool = smoothstep(0.52, 0.38, s.n1k * 0.7 + s.n256 * 0.3);
  float lv = lava * fl;
  push(T, M_LAVA, lv * pool);
  push(T, M_CRUST, lv * (1.0 - pool) * 0.75);
  push(T, M_BASALT, lv * (1.0 - pool) * 0.25 + lava * rk * 0.5 * bas);
  push(T, M_SOOT, lv * 0.12 * (1.0 - pool));
  return T;
}
// the surface with materials: color (palette 0..255) and what the light needs
vec3 surfaceMat(SurfIn s, inout SurfOut so) {
  vec3 dLx = dFdx(s.loc), dLy = dFdy(s.loc);
  if ((int(uMatW.z) & 16) != 0) return s.base;
  Top T = matWeights(s);
  if ((int(uMatW.z) & 32) != 0) return s.base * (0.5 + T.v0);
  float v0 = T.v0, v1 = T.v1, v2 = T.v2; int i0 = T.i0, i1 = T.i1, i2 = T.i2;
  if ((int(uMatW.z) & 8) != 0) { v1 = 0.0; v2 = 0.0; }
  float tot = v0 + v1 + v2;
  if (tot < 1e-3) return vec3(-1.0);
  v0 /= tot; v1 /= tot; v2 /= tot;
  // the two dominant axes of the normal (biplanar): cliffs are not stretched
  vec3 axn = abs(normalize(mix(s.dd, s.nP, smoothstep(0.92, 0.7, s.slope)))) + 1e-4;
  axn /= max(axn.x, max(axn.y, axn.z));
  vec3 an = pow(axn, vec3(14.0));
  ivec3 ax = ivec3(an.x >= an.y ? (an.x >= an.z ? 0 : 2) : (an.y >= an.z ? 1 : 2), 0, 0);
  float a1w = 0.0, a2w = 0.0;
  { int d = ax.x; float m1 = -1.0; int sec = 0; for (int k = 0; k < 3; k++) if (k != d && an[k] > m1) { m1 = an[k]; sec = k; } ax.y = sec; a1w = an[d]; a2w = m1; }
  float sw = a1w + a2w; vec3 pw = vec3(a1w / sw, a2w / sw, 0.0);
  int nproj = (pw.y > 0.04 && (int(uMatW.z) & 4) == 0) ? 2 : 1; if (nproj == 1) pw = vec3(1.0, 0.0, 0.0);
  // the family colors the detail rides on (the map's with the old look's large-scale noise, the world's rock, ...)
  vec3 mapC = s.base * (1.0 + s.dk) * vec3(1.0 + s.wm, 1.0, 1.0 - s.wm);
  vec3 rockC = mix(uG[SH_ROCK].xyz, gAltRock, gAltK) * (0.8 + 0.4 * s.n64) * (1.0 + 0.5 * s.dk);
  MS e0, e1, e2;
  int ids[3] = int[3](i0, i1, i2); float ws[3] = float[3](v0, v1, v2);
  vec3 cols[3]; float hs[3]; vec3 gs[3]; float rs[3], es[3];
  float hmax = 0.0;
  for (int k = 0; k < 3; k++) {
    if (ws[k] < 0.02) { cols[k] = vec3(0.0); hs[k] = 0.0; gs[k] = vec3(0.0); rs[k] = 0.9; es[k] = 0.0; ws[k] = 0.0; continue; }
    int m = ids[k];
    vec4 mA = textureLod(uMatA, vec3(0.5, 0.5, float(m)), ${f(MAT_LEVELS - 1)}), mB = textureLod(uMatB, vec3(0.5, 0.5, float(m)), ${f(MAT_LEVELS - 1)});
    MS e = matEval(m, mA, mB, s.loc, s.K, dLx, dLy, ax, pw, nproj);
    vec3 own = mA.rgb * 255.0;
    vec3 fam = MS_FAM[m] == 0 ? mapC : MS_FAM[m] == 1 ? rockC : own;
    vec3 base = mix(fam, own, MS_ABS[m]);
    cols[k] = base * e.c; hs[k] = e.h; gs[k] = e.g; rs[k] = e.r; es[k] = e.e;
  }
  // height-based blending: the higher material shows through where two meet
  float ev[3]; float emax = 0.0;
  for (int k = 0; k < 3; k++) { ev[k] = ws[k] > 0.0 ? ws[k] * (0.3 + hs[k]) : 0.0; emax = max(emax, ev[k]); }
  float bsum = 0.0; float bw[3];
  for (int k = 0; k < 3; k++) { bw[k] = max(ev[k] - emax * 0.55, 0.0) * (ws[k] > 0.0 ? 1.0 : 0.0); bsum += bw[k]; }
  vec3 c = vec3(0.0); vec3 g = vec3(0.0); float r = 0.0, em = 0.0;
  for (int k = 0; k < 3; k++) { float w = bw[k] / bsum; c += w * cols[k]; g += w * gs[k]; r += w * rs[k]; em += w * es[k]; }
  so.grad = g * uMatK.y; so.rough = r; so.glow = c * em * 0.3;
  // (?matdebug=1: the blended height; 2: the tilt; 3: the finest scale's mip level; 4: the weights' top material)
  if (uMatW.w > 0.5) {
    float dbg = uMatW.w;
    if (dbg < 1.5) return vec3(255.0 * (hs[0] * v0 + hs[1] * v1 + hs[2] * v2));
    if (dbg < 2.5) return vec3(128.0) + 400.0 * so.grad;
    if (dbg < 3.5) { float l = log2(max(max(length(dLx), length(dLy)) * 256.0, 1e-6)); return vec3(clamp(l * 20.0, 0.0, 255.0)); }
    if (dbg < 4.5) return vec3(float(i0) * 19.0, v0 * 255.0, float(i1) * 19.0);
    { vec2 q = (ax.x == 0 ? s.loc.yz : ax.x == 1 ? s.loc.zx : s.loc.xy) / 4.0; vec2 f = floor(q); return vec3(255.0 * mod(f.x + f.y, 2.0), 60.0 * float(ax.x), 80.0 * pw.y); }
  }
  return c;
}
`;
