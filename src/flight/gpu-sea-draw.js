// The near sea on the graphics card, drawn: the WebGL2 side of gpu-sea.js's plan. Three programs (gpu-sea-glsl.js: the water's mesh, the far sea, the nodes), the wind sea's grids
// worked out on the card each frame by an FFT of its own (gpu-sea-fft-glsl.js, sea-gfft.js: a grid's drawn heights sent once; nothing else goes up) into textures with their mips,
// the sea's block and the far ocean's library block as uniform buffers, and the world's maps and the light's tables from the far ocean's own drawer (gpu-ocean-draw.js: one set of textures for both). In the one GPU frame
// (src/render/gpu/frame.js) the pass reads the picture as it stands (the ground the processor drew, the ships and stations drawn before) and draws the water into it by
// depth, with one indexed draw a ring of the clipmap, one for the far sea and one 81 x 46 pass for the nodes; nothing is read back unless the frame
// isn't the one-frame kind. Anything wrong on the way (the card lost, an error) and the raster is as it was: the caller draws the same frame on the processor.
//
// Made on the card context.js keeps, afresh each time the card comes back after a loss; built and tried while you choose the GPU (onWarm). A card whose compiler won't build
// it, with no float render targets (the nodes' textures), or whose limits are too small, only loses the near sea.
import { onSystemLeft } from '../render/resource-life.js';
import { setHand } from './handoff-fade.js';
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk, gpuShelfWanted, gpuAerialWanted, gpuNearCloudWanted, gpuCloud3dSteps, gpuCloudLayers, gpuFeatureOn, gpuSkipFeature, gpuSkipKept, BUDGET_MS } from '../render/gpu/context.js';
import { residency, texBytes } from '../render/gpu/residency.js';
import { hashText } from '../render/gpu/skips.js';
import { fineMap } from './gpu-fine-map.js';
import { frameOf, withZLean } from '../render/gpu/frame.js';
import { SOFTWARE_GPU } from '../render/gpu/choose.js';
import { kickProgram, programsReady, finishProgram, buildProgram, takeKicked, retireProgram } from '../render/gpu/shader-build.js';
import { packOn, packFrameOut, packTwoFs, keepOnly, zOnlyFs, colorOnlyFs, packBegin, packEnd, zBegin, zEnd } from '../render/gpu/frame-pack.js';
import { SEA_VS, TRI_VS, SEA_FS_MESH, SEA_FS_FAR, SEA_FS_NODES, SEA_FS_SHADEPX, SEA_FS_SKY, SEA_FS_TOP, SEA_FS_STORM } from './gpu-sea-glsl.js';
import { SEA_FLOATS, NODES, COAST_LAYERS, BED, GRID, SH, SFLAG, packSea, packSeaLib, coastLayers, meshIndices, snapHole } from './gpu-sea.js';
import { FFT_FS_SPECTRUM, FFT_FS_STEP, FFT_FS_FOAM, FFT_FS_ASSEMBLE } from './gpu-sea-fft-glsl.js';
import { ATLAS, loopPhase, packSpectrum } from './sea-gfft.js';
import { FFT_N, FOAM_TAU } from './sea-fft.js';
import { seaMaskOf, coastNear } from './sea.js';
import { shoreRegionGen, latticeOf, REGION, SHORE } from './shore.js';
import { SEA_FS_CLOUD3D } from './gpu-cloud3d-glsl.js';
import { cloudFrame, packCloudBlock, layerState, cloudSmoothOn } from './gpu-cloud3d.js';
import { cloudTurns, weatherClock, fogPoolOf, weatherKnobsOf, seaShareScale } from './weather.js';
import { canyonFogSlots } from './canyon-fog.js';
import { SEA_FS_CLOUDL, SEA_FS_CLOUDF, SEA_FS_CLOUDL_UP, SEA_FS_CLOUDL_SOFT, SEA_FS_WXDBG, SEA_FS_SHADOW, SEA_FS_VEIL } from './gpu-cloud-layers-glsl.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { CLOUD_NODES, CLOUD_NODES_H } from './gpu-clouds.js';
import { OCEAN_FLOATS } from './gpu-ocean.js';
import { gpuOceanReal as gpuOcean, SAMPLERS as OCEAN_SAMPLERS } from './gpu-ocean-draw.js';
import { glError } from '../render/gpu/gl-check.js';
import { sizedPair } from '../render/gpu/size-pair.js';
import { makeWxNoiseTexture } from './wx-noise.js';
import { REFLECT_UNIT } from './water-reflect-glsl.js';

export const WIND_FAR_KM = 1.5, WIND_FAR_EVERY = 4, WIND_STILL_KM = 8; // (water nearer than 1.5 km: every frame; farther: one grid in four a frame; farther than 8 km, or none: kept as it is)
/** (The processor-FFT days' cadence for far water; the card works every grid every frame now. Kept: tests/rover-drive-perf.test.mjs holds it.)
 * Whether a wind grid (layer) is worked out and sent this frame: always for water within WIND_FAR_KM (or a grid not sent yet: kept false), then one frame in WIND_FAR_EVERY, the layers' turns staggered, and not again past WIND_STILL_KM. */
export function windDue(seaD, tick, layer, kept) {
  if (!kept || !(seaD > WIND_FAR_KM)) return true;
  if (seaD > WIND_STILL_KM) return false;
  return (tick + layer) % WIND_FAR_EVERY === 0;
}
/** The sea's own samplers' units (the far ocean's are 0 to 7: its drawer binds them; uHi is the fine map of the ball's shelf, the one texture gpu-fine-map.js keeps, here on a unit the ocean's own 8 is not). */
export const SEA_SAMPLERS = { uWA: 8, uWV: 9, uNodeS: 10, uNodeF: 11, uCoast: 12, uShore: 13, uHi: 14, uShadePx: 15, uRefl: REFLECT_UNIT }; // (uShadePx: the shade pass's texture, read by the mesh and the far sea; the clouds' upsample binds its own to 15 later in the frame. uRefl: the water's reflection, bound by water-reflect-view.js before the sea is drawn)
const MAX_FAILS = 3;
/** The FFT's atlas, texels: its grids side by side (sea-gfft.js ATLAS). */
const AW = ATLAS.cols * FFT_N, AH = ATLAS.rows * FFT_N, LEVELS_N = Math.log2(FFT_N) + 1;
/** The units its passes read the atlas on (the sea's own textures are bound on them again after). */
const FFT_UNITS = [8, 9, 10];
/** Where the foam has nothing from before (a new grid, or the clock jumped), the moments worked out to fill it in: FOAM_WARM of them, FOAM_STEP s apart, before the frame's own (the foam's fading is FOAM_TAU s). */
const FOAM_WARM = 5, FOAM_STEP = 0.6;
/** The most a frame gives the shore's square (ms) while it is made. */
const SHORE_SLICE_MS = 2;
/** The one texture unit the layered clouds' upsample reads the half-size march from (the last of the 16 a card has: no sea table keeps it). */
const HALF_UNIT = 15;
/** The genera's noise table's unit (wx-noise.js: a TEXTURE_3D; no other 3D texture is put on it). */
const WXN_UNIT = 20;
/** The fogs' pass's two targets as the march reads them (SEA_FS_CLOUDF: drawCloudL binds them for the march's draw alone). */
const FOG_UNITS = { uFogC: 21, uFogT: 22, uFogP: 21, uPk: 21, uPkD: 22 }; // (uFogP: Direct3D's packed fog, in place of the two; uPk, uPkD: the march's packed texel and its fourth number, read by its unpack)
/** The volume's shade at the nodes (the shade pass's node mode), read by the nodes' program: bound for its draw. */
const NODESH_UNIT = 23;

/** The sea's programs by name: [vertex, fragment] (kicked together, GpuSea.kick; made from the kicked ones in the constructor). */
// ---- Direct3D (frame-pack.js): the clouds' march and the fogs' pass, each one output. The march's two targets hold a color (RGBA16F) and four numbers (RGBA32F): the cloud's 1/z, the surface's
// 1/z the march saw (the frame's depth at the ray's pixel: worked out again by the unpack), where the cloud starts and where it is half opaque (m). Packed: the color as four half floats (what its
// target holds), the 1/z and the start as float bits, the half-opaque distance written as the depth (exact: times 2^-27, a power of two, into a 32-bit float depth texture; under 1e8 m, so under 1).
// The unpack's two programs (one output each) write the two targets as the march did; what reads them is as it was. The fogs' pass: its color as half floats, its two distances as float bits, one
// RGBA32UI target the march reads itself.
const DH_SCALE = '(1.0 / 134217728.0)';
const marchPacked = (fs) => {
  const decl = /uniform sampler2D uFogC;[^\n]*\nuniform sampler2D uFogT;[^\n]*\n/, read = 'pool = texelFetch(uFogC, ivec2(gl_FragCoord.xy), 0);\n    vec2 pT = texelFetch(uFogT, ivec2(gl_FragCoord.xy), 0).xy;';
  if (!decl.test(fs) || !fs.includes(read)) throw new Error('the clouds\' march reads its fog otherwise than the packing expects');
  const f = fs.replace(decl, 'uniform highp usampler2D uFogP; // (the fogs\' pass packed: frame-pack.js)\n')
    .replace(read, 'uvec4 fp = texelFetch(uFogP, ivec2(gl_FragCoord.xy), 0);\n    pool = vec4(unpackHalf2x16(fp.x), unpackHalf2x16(fp.y));\n    vec2 pT = uintBitsToFloat(fp.zw);');
  return packTwoFs(f, `oFramePack = uvec4(packHalf2x16($C.rg), packHalf2x16($C.ba), floatBitsToUint($Z.x), floatBitsToUint($Z.z));
  gl_FragDepth = clamp($Z.w * ${DH_SCALE}, 0.0, 1.0);`);
};
const fogPacked = (fs) => packTwoFs(fs, 'oFramePack = uvec4(packHalf2x16($C.rg), packHalf2x16($C.ba), floatBitsToUint($Z.x), floatBitsToUint($Z.y));');
/** The march's unpack: its packed texel (uPk) and half-opaque distance (uPkD, the depth texture) into its two targets, the surface's 1/z read again from the frame as the march read it. */
const CLOUD_UNPACK_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform highp usampler2D uPk;
uniform sampler2D uPkD;
uniform sampler2D uBaseZ;
uniform float uScl;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  uvec4 t = texelFetch(uPk, q, 0);
  ivec2 P = ivec2((floor(gl_FragCoord.xy) + 0.5) * uScl);
  float zb = zDecode(texelFetch(uBaseZ, P, 0));
  oColor = vec4(unpackHalf2x16(t.x), unpackHalf2x16(t.y));
  oDepth = vec4(uintBitsToFloat(t.z), max(zb, 0.0), uintBitsToFloat(t.w), texelFetch(uPkD, q, 0).r * 134217728.0);
}`;
const PROGRAMS = {
  mesh: [SEA_VS, SEA_FS_MESH], far: [TRI_VS, SEA_FS_FAR], nodes: [TRI_VS, SEA_FS_NODES], 'shade px': [TRI_VS, SEA_FS_SHADEPX], sky: [TRI_VS, SEA_FS_SKY], top: [TRI_VS, SEA_FS_TOP], cloud3d: [TRI_VS, SEA_FS_CLOUD3D],
  'wave spectrum': [TRI_VS, FFT_FS_SPECTRUM], 'wave fft': [TRI_VS, FFT_FS_STEP], 'wave foam': [TRI_VS, FFT_FS_FOAM], 'wave assemble': [TRI_VS, FFT_FS_ASSEMBLE],
  'cloud layers': [TRI_VS, SEA_FS_CLOUDL], 'cloud fog': [TRI_VS, SEA_FS_CLOUDF], 'cloud upsample': [TRI_VS, SEA_FS_CLOUDL_UP], 'cloud shadow': [TRI_VS, SEA_FS_SHADOW], 'cockpit veil': [TRI_VS, SEA_FS_VEIL], storm: [TRI_VS, SEA_FS_STORM],
  // (Direct3D only, frame-pack.js: the depth-alone draws' programs, each its depth its one output; built with the group of the program they come from)
  'nodes far': [TRI_VS, zOnlyFs(SEA_FS_NODES)], 'top depth': [TRI_VS, zOnlyFs(SEA_FS_TOP)], 'cloud unpack color': [TRI_VS, keepOnly(CLOUD_UNPACK_FS, 0)], 'cloud unpack depth': [TRI_VS, keepOnly(CLOUD_UNPACK_FS, 1)], 'cloud3d depth': [TRI_VS, zOnlyFs(SEA_FS_CLOUD3D)], 'cloud upsample depth': [TRI_VS, zOnlyFs(SEA_FS_CLOUDL_UP)], 'storm depth': [TRI_VS, zOnlyFs(SEA_FS_STORM)],
};
/** Direct3D (frame-pack.js packOn): the programs drawn opaque into the frame's pass, built with one output (the color and the depth packed), and the depth-alone programs that go with a group's. */
const PACKED = new Set(['mesh', 'far', 'sky']);
const DEPTH_OF = { nodes: ['nodes far'], top: ['top depth'], cloud3d: ['cloud3d depth'], 'cloud upsample': ['cloud upsample depth'], 'cloud layers': ['cloud unpack color', 'cloud unpack depth'] };
// (the nodes: their two targets drawn apart, the near terms by 'nodes', the far sea's color by 'nodes far': each program one output)
const seaFs = (what, fs) => (!packOn() ? fs : PACKED.has(what) ? packFrameOut(fs) : what === 'nodes' ? colorOnlyFs(fs) : what === 'cloud layers' ? marchPacked(fs) : what === 'cloud fog' ? fogPacked(fs) : fs);
/** A group's names with the depth-alone programs that go with them where packing is on. */
export const withDepthProgs = (names) => (packOn() ? names.concat(names.flatMap((n) => DEPTH_OF[n] || [])) : names);
/**
 * The eleven programs in the order of their need. The warm-up builds the first group (the water and the sheet: 5 programs) as the pass "sea", the second (the clouds' volume and its layers: 4) as the pass
 * "sea clouds", each with its own time and its own place in the note; the last two are built when first wanted, a frame at a time (lazy: the cloud shadows' field, Blackwater's storm: rare), so a card whose
 * compiler is slow with them never waits for them at the start. Each program is cut down to what its main() reaches before it is built (withZLean).
 */
export const SEA_GROUPS = { core: ['mesh', 'far', 'nodes', 'shade px', 'sky', 'top', 'wave spectrum', 'wave fft', 'wave foam', 'wave assemble'], clouds: ['cloud3d', 'cloud layers', 'cloud fog', 'cloud upsample', 'cockpit veil'], lazy: ['cloud shadow', 'storm'] };
/** The lazy programs: the pass each is (its own feature in the note and the record of skips), the property of the drawer that holds it, and what to set once it is there. */
const LAZY = {
  shade: { what: 'cloud shadow', feature: 'sea shade', fs: () => SEA_FS_SHADOW, set(p) { this.shU = this.gl.getUniformLocation(p, 'uGs'); } },
  storm: { what: 'storm', feature: 'sea storm', fs: () => SEA_FS_STORM, set(p) { this.stormMode = this.gl.getUniformLocation(p, 'uMode'); } },
  // (Direct3D only: the towers' depth alone, its own program, frame-pack.js; the storm is drawn once both are there)
  stormZ: { what: 'storm depth', feature: 'sea storm', d3d: true, fs: () => zOnlyFs(SEA_FS_STORM), set(p) { this.gl.useProgram(p); const m = this.gl.getUniformLocation(p, 'uMode'); if (m) this.gl.uniform1i(m, 1); } },
};
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/** The sources of the programs in a group, final (the depth snippet in, cut to what is used): what is built, and what is hashed for the record of a skip. */
export function seaSources(names = Object.keys(PROGRAMS), mode = 'float') {
  return names.map((n) => [n, PROGRAMS[n]]).flatMap(([n, [vs, fs]]) => [withZLean(vs, mode), withZLean(seaFs(n, fs), mode)]);
}

/** A group's programs as [vs, fs] pairs on a card (the warm-up's early kick: context.js prefetchStep); none where the sea will not be made (its targets must be float). */
function seaPairs(names, d) {
  if (!d || d.zMode !== 'float') return [];
  const flat = seaSources(names, d.zMode), out = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
  return out;
}

export class GpuSea {
  /**
   * The programs of a group compiled and linked at once, none asked about (shader-build.js): the browser builds them side by side on its own threads while the game goes on, and
   * programsReady says when they are all there. { name: program }. The constructor and addClouds take them as their arguments. names: SEA_GROUPS' (all eleven by default).
   */
  static kick(dev, names = Object.keys(PROGRAMS)) {
    const out = {};
    // (the warm-up's early kick of the same sources taken where there is one, context.js prefetchStep: not kicked a second time, so not built a second time)
    for (const what of withDepthProgs(names)) { const [vs, fs] = PROGRAMS[what], v = withZLean(vs, dev.zMode), w = withZLean(seaFs(what, fs), dev.zMode); out[what] = takeKicked(dev.gl, v, w) || kickProgram(dev.gl, v, w); }
    return out;
  }
  /**
   * On a card (context.js gpuDevice's): its programs, blocks and textures. Throws where they can't be made. kicked: GpuSea.kick's core group, built by now (the clouds' group goes to addClouds, the lazy two
   * are built when wanted); with none, each is built here, one after another, all eleven, as before.
   */
  constructor(dev, kicked = null) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    this.software = SOFTWARE_GPU.test((dev.probe && dev.probe.renderer) || '');
    if (dev.zMode !== 'float') throw new Error('the near sea wants float render targets (its nodes\' textures)');
    if (!(gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE) >= SEA_FLOATS * 4) || !(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) >= 15)) throw new Error('the card\'s limits are too small for the near sea');
    this.hiKs = []; // (each program's uHiK: the fine map's constants, set a draw)
    this.wxn = makeWxNoiseTexture(gl, WXN_UNIT); // (the clouds' noise lattice: wx-noise.js)
    this.mesh = this.makeProg(SEA_VS, SEA_FS_MESH, 'mesh', kicked);
    this.far = this.makeProg(TRI_VS, SEA_FS_FAR, 'far', kicked);
    this.nodes = this.makeProg(TRI_VS, SEA_FS_NODES, 'nodes', kicked);
    this.nodesFar = packOn() ? this.makeProg(TRI_VS, zOnlyFs(SEA_FS_NODES), 'nodes far', kicked) : null; // (Direct3D: the nodes' second target by a program of its own, frame-pack.js)
    this.shadeProg = this.makeProg(TRI_VS, SEA_FS_SHADEPX, 'shade px', kicked); this.shadePx = null; this.shadeClear = new Float32Array([1, 0, 0, 1]); this.shNodeMode = gl.getUniformLocation(this.shadeProg, 'uNodeMode'); // (the shade pass: drawShadePx, drawNodeShade)
    this.sky = this.makeProg(TRI_VS, SEA_FS_SKY, 'sky', kicked);
    this.top = this.makeProg(TRI_VS, SEA_FS_TOP, 'top', kicked);
    this.topMode = gl.getUniformLocation(this.top, 'uMode');
    this.topZ = this.depthProg('top', SEA_FS_TOP, kicked);
    this.levelU = gl.getUniformLocation(this.mesh, 'uLevel');
    this.makeFFT(dev, kicked);
    this.makeMeshIndices();
    this.cloud3d = null; this.cloudL = null; this.cloudF = null; this.cloudUp = null; this.cloudSoft = null; this.hfCol = null; this.shade = null; this.veil = null; this.storm = null; this.stormZ = null; this.cloud3dZ = null; this.cloudUpZ = null; this.cloudUnpack = null;
    this.lz = { shade: { st: 'idle' }, storm: { st: 'idle' }, stormZ: { st: 'idle' } };
    this.hf = null; this.dbg = null; this.shTex = null; this.shFb = null;
    // (no staged warm-up: everything now, as it always was)
    if (!kicked) { this.addClouds(null); for (const name of Object.keys(LAZY)) this.buildNow(name); }
    this.vao = gl.createVertexArray();
    const ubo = (n) => { const b = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, b); gl.bufferData(gl.UNIFORM_BUFFER, n * 4, gl.DYNAMIC_DRAW); return b; };
    this.uboSea = ubo(SEA_FLOATS); this.uboLib = ubo(OCEAN_FLOATS);
    this.seaBlock = new Float32Array(SEA_FLOATS); this.libBlock = new Float32Array(OCEAN_FLOATS);
    this.makeNodes();
    this.makeShallows();
    this.last = { draws: 0, bytes: 0, levels: 0, quads: 0 };
    this.uploads = { frames: 0, bytes: 0 };
  }
  /** Direct3D (frame-pack.js): the depth-alone program of one drawn in two (its depth its one output, its mode 1 set once), or null elsewhere (the draw keeps [NONE, ATTACHMENT1]). */
  depthProg(what, fs, kicked) {
    if (!packOn()) return null;
    const p = this.makeProg(TRI_VS, zOnlyFs(fs), `${what} depth`, kicked), gl = this.gl;
    gl.useProgram(p); const m = gl.getUniformLocation(p, 'uMode'); if (m) gl.uniform1i(m, 1);
    return p;
  }
  /** One program made (from the kicked one if it was kicked, else built here), its samplers and blocks bound. */
  makeProg(vs, fs, what, kicked) {
    const gl = this.gl, dev = this.dev;
    fs = seaFs(what, fs);
    let p;
    if (kicked && kicked[what]) p = finishProgram(gl, kicked[what], `the near sea's ${what} program`);
    else p = buildProgram(gl, withZLean(vs, dev.zMode), withZLean(fs, dev.zMode), `the near sea's ${what} program`);
    gl.useProgram(p);
    for (const [name, unit] of Object.entries({ ...OCEAN_SAMPLERS, ...SEA_SAMPLERS, uWxN: WXN_UNIT, ...FOG_UNITS, uNodeSh: NODESH_UNIT })) { const l = gl.getUniformLocation(p, name); if (l) gl.uniform1i(l, unit); }
    const o = gl.getUniformBlockIndex(p, 'Ocean'), s = gl.getUniformBlockIndex(p, 'Sea');
    if (o !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, o, 3);
    if (s !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, s, 4);
    this.hiKs.push([p, gl.getUniformLocation(p, 'uHiK')]);
    return p;
  }
  /**
   * The clouds' group (the pass "sea clouds"): the volume's program (gpu-cloud3d.js: where the card won't build it the sheet and the sea's own underside stay as they were), and the layered weather's march (half the
   * picture's size), its depth-aware upsample and the cockpit's veil (weather.js, gpu-cloud-layers-glsl.js). kicked: GpuSea.kick(dev, SEA_GROUPS.clouds)'s, built by now; none builds them here.
   */
  addClouds(kicked = null) {
    const gl = this.gl;
    try { this.cloud3d = this.makeProg(TRI_VS, SEA_FS_CLOUD3D, 'cloud3d', kicked); this.c3Mode = gl.getUniformLocation(this.cloud3d, 'uMode'); this.cloud3dZ = this.depthProg('cloud3d', SEA_FS_CLOUD3D, kicked); } catch (e) { this.cloud3d = null; this.cloud3dZ = null; console.warn('The cloud volume shader would not build here: the sheet draws the clouds.', e); }
    try {
      this.cloudL = this.makeProg(TRI_VS, SEA_FS_CLOUDL, 'cloud layers', kicked); this.cloudF = this.makeProg(TRI_VS, SEA_FS_CLOUDF, 'cloud fog', kicked); this.cfScl = gl.getUniformLocation(this.cloudF, 'uScl'); this.clScl = gl.getUniformLocation(this.cloudL, 'uScl'); this.clDbg = gl.getUniformLocation(this.cloudL, 'uDbg'); this.clSm = gl.getUniformLocation(this.cloudL, 'uSmooth');
      this.cloudUp = this.makeProg(TRI_VS, SEA_FS_CLOUDL_UP, 'cloud upsample', kicked); this.clMode = gl.getUniformLocation(this.cloudUp, 'uMode');
      gl.useProgram(this.cloudUp); gl.uniform1i(gl.getUniformLocation(this.cloudUp, 'uBaseZ'), 1); gl.uniform1i(gl.getUniformLocation(this.cloudUp, 'uCh'), HALF_UNIT);
      this.cloudUpZ = this.depthProg('cloud upsample', SEA_FS_CLOUDL_UP, kicked);
      // (Direct3D: the march's unpack, its two programs: frame-pack.js)
      this.cloudUnpack = packOn() ? ['cloud unpack color', 'cloud unpack depth'].map((n) => { const p = this.makeProg(TRI_VS, PROGRAMS[n][1], n, kicked); gl.useProgram(p); gl.uniform1f(gl.getUniformLocation(p, 'uScl'), 2); return p; }) : null;
      if (this.cloudUpZ) { gl.useProgram(this.cloudUpZ); gl.uniform1i(gl.getUniformLocation(this.cloudUpZ, 'uBaseZ'), 1); gl.uniform1i(gl.getUniformLocation(this.cloudUpZ, 'uCh'), HALF_UNIT); }
      // (the soft filter between the march and the upsample, the cloud-speck fix: a small program with none of the sea's library, built here outside the warm-up's groups; where it will not build the
      // march's own color is upsampled, as with ?cloudsmooth=0)
      try { this.cloudSoft = this.makeProg(TRI_VS, SEA_FS_CLOUDL_SOFT, 'cloud soft', null); gl.uniform1i(gl.getUniformLocation(this.cloudSoft, 'uCh'), HALF_UNIT); gl.uniform1i(gl.getUniformLocation(this.cloudSoft, 'uZ'), HALF_UNIT - 1); } catch (e) { this.cloudSoft = null; console.warn('The clouds\' soft filter would not build here: the march\'s own color is upsampled.', e); }
      this.veil = this.makeProg(TRI_VS, SEA_FS_VEIL, 'cockpit veil', kicked);
      this.veilView = gl.getUniformLocation(this.veil, 'uView');
      gl.useProgram(this.veil); gl.uniform1i(gl.getUniformLocation(this.veil, 'uCh'), HALF_UNIT); gl.uniform1i(gl.getUniformLocation(this.veil, 'uZ'), HALF_UNIT - 1);
      layerState.ok = true;
    } catch (e) { this.cloudL = null; this.cloudF = null; this.cloudUp = null; this.veil = null; layerState.ok = false; console.warn('The cloud layers shader would not build here: the old deck draws.', e); }
  }
  /** A lazy program built here and now (no staged warm-up): the property is set, or stays null where it will not build (the pass is then not drawn). */
  buildNow(name) {
    const def = LAZY[name];
    if (def.d3d && !packOn()) return;
    try { this[name] = this.makeProg(TRI_VS, def.fs(), def.what, null); def.set.call(this, this[name]); } catch (e) { this[name] = null; console.warn(`The ${def.what} shader would not build here.`, e); }
  }
  /**
   * A program the warm-up leaves to the first time it is wanted (the cloud shadows' field, the storm: LAZY): this frame it is kicked, in the frames after it is polled (never waited for), and it is there when its
   * build is. Returns it, or null while it is not (the caller draws without it: the ground keeps the coarse shade, the storm is not drawn that frame). One that is not there within the pass's time (the warm-up's
   * budget), or that will not build, or that an earlier start found too slow on this card (the record of skips), is left on the processor for good: its pass is skipped like the warm-up's.
   */
  lazy(name) {
    if (this[name]) return this[name];
    const def = LAZY[name], z = this.lz[name], gl = this.gl;
    if (z.st === 'dead' || !gpuFeatureOn(def.feature) || this.dev.lost || this.dev.generation !== this.gen || gl.isContextLost()) return null;
    if (def.d3d && !packOn()) return null;
    const fs = def.fs();
    try {
      if (z.st === 'idle') {
        z.hash = hashText(withZLean(fs, this.dev.zMode));
        if (gpuSkipKept(def.feature, z.hash)) { z.st = 'dead'; return null; }
        z.p = kickProgram(gl, withZLean(TRI_VS, this.dev.zMode), withZLean(fs, this.dev.zMode)); z.t0 = nowMs(); z.st = 'kicked';
        return null;
      }
      if (!programsReady(gl, [z.p])) {
        if (nowMs() - z.t0 > BUDGET_MS) { retireProgram(gl, z.p); z.p = null; // (deleted once built: deleting it now would stop the GPU thread for the rest of its build)
          z.st = 'dead'; gpuSkipFeature(def.feature, 'slow', nowMs() - z.t0, z.hash); }
        return null;
      }
      this[name] = this.makeProg(TRI_VS, fs, def.what, { [def.what]: z.p });
      def.set.call(this, this[name]); z.st = 'done';
      return this[name];
    } catch (e) {
      z.st = 'dead'; this[name] = null; console.warn(`The ${def.what} shader would not build here.`, e);
      gpuSkipFeature(def.feature, 'error', z.t0 ? nowMs() - z.t0 : 0, z.hash || '');
      return null;
    }
  }
  /** The shallows' tables (stage 3b): the coast's grid as a texture array (the floor and surf, then a turned train's C, S, K each), the map's sea mask. Empty ones until a frame has a coast or a shore. */
  makeShallows() {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uCoast);
    this.coastTex = gl.createTexture(); this.coastN = 0; this.coastFor = null;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.coastTex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA32F, 1, 1, 1);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uShore);
    this.shoreTex = gl.createTexture(); this.shoreFor = null; this.shoreSized = false;
    gl.bindTexture(gl.TEXTURE_2D, this.shoreTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, 1, 1);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  /** The coast's table up where this frame has a coast and it is not already there (the grid never changes: once a coast, sent again only if another one comes). Returns the bytes sent. */
  sendShallows(P, F) {
    const gl = this.gl;
    let bytes = 0;
    bytes += this.sendShore(P, F);
    const G = P.coast;
    if (G && this.coastFor !== G) {
      const n = G.n;
      this.coastStore(n);
      const buf = new Float32Array(n * n * 4), cl = coastLayers(G, P.A0.trains);
      for (let o = 0; o < n * n; o++) { buf[o * 4] = G.bed[o]; buf[o * 4 + 1] = G.surf[o] / 255; }
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, n, n, 1, gl.RGBA, gl.FLOAT, buf);
      cl.order.forEach((ti, k) => {
        buf.fill(0);
        for (let o = 0; o < n * n; o++) { buf[o * 4] = G.C[ti][o] / 8192; buf[o * 4 + 1] = G.S[ti][o] / 8192; buf[o * 4 + 2] = G.K[ti][o] / 32; }
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 1 + k, n, n, 1, gl.RGBA, gl.FLOAT, buf);
      });
      this.coastFor = G; bytes += n * n * 16 * (1 + cl.order.length);
    }
    if (P.bed === BED.BEACH) {
      const M = seaMaskOf(F.body);
      if (this.shoreFor !== M) {
        gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uShore);
        if (!this.shoreSized) {
          gl.deleteTexture(this.shoreTex);
          this.shoreTex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, this.shoreTex);
          gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, TEX_W, TEX_H);
          for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
          this.shoreSized = true;
        }
        gl.bindTexture(gl.TEXTURE_2D, this.shoreTex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TEX_W, TEX_H, gl.RED, gl.UNSIGNED_BYTE, M);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        this.shoreFor = M; bytes += M.length;
      }
    }
    gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uCoast); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.coastTex);
    gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uShore); gl.bindTexture(gl.TEXTURE_2D, this.shoreTex);
    return bytes;
  }
  /**
   * The drawn and felt coast round the eye on a mapped sea (shore.js): its square of distances worked out a little a frame and sent as the coast texture (a mapped sea has no surveyed coast's grid), made
   * again once the eye has moved away from its middle. Until it is there the shader takes the map's own coarse distance. GpuSea.shoreNow (the tools and tests): made whole at once. Returns the bytes sent.
   */
  sendShore(P, F) {
    P.shore = null;
    const gl = this.gl, body = F.body;
    if (P.bed !== BED.BEACH || GpuSea.coarseShore || !coastNear(body, F.nE)) return 0; // (coarseShore: the tools' before picture)
    const L = latticeOf(body, F.nE), R = this.shore;
    const near = R && R.body === body && R.F === L.F && Math.max(Math.abs(L.x - R.i0 - R.n / 2), Math.abs(L.y - R.j0 - R.n / 2)) * SHORE.cell < REGION.move;
    if (!near && !(this.shoreJob && this.shoreJob.body === body)) this.shoreJob = { body, gen: shoreRegionGen(body, F.nE) };
    let bytes = 0;
    const J = this.shoreJob;
    if (J && J.body === body) {
      const until = performance.now() + SHORE_SLICE_MS;
      for (;;) {
        const r = J.gen.next();
        if (r.done) {
          this.shore = { ...r.value, body };
          this.shoreJob = null;
          bytes += this.uploadShore(this.shore);
          break;
        }
        if (!GpuSea.shoreNow && performance.now() >= until) break;
      }
    }
    const S = this.shore;
    if (S && S.body === body && S.F === L.F) {
      if (this.coastFor !== S) bytes += this.uploadShore(S);
      P.shore = S;
    }
    gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uCoast); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.coastTex);
    return bytes;
  }
  /** A shore square into the coast texture's first layer. */
  uploadShore(S) {
    const gl = this.gl, n = S.n;
    this.coastStore(n);
    const buf = new Float32Array(n * n * 4);
    for (let o = 0; o < n * n; o++) buf[o * 4] = S.dist[o];
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, n, n, 1, gl.RGBA, gl.FLOAT, buf);
    this.coastFor = S;
    return buf.byteLength;
  }
  /** The coast texture at a side of n texels (made again where it isn't), bound on its unit. */
  coastStore(n) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uCoast);
    if (this.coastN !== n) {
      gl.deleteTexture(this.coastTex);
      this.coastTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.coastTex);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA32F, n, n, COAST_LAYERS);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
      this.coastN = n;
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.coastTex);
  }
  /**
   * The shade pass (docs/engine/d3d-shaders.md): SEA_FS_SHADEPX into an R32F target of the picture's size, the volume's shade on the water (shade3dAt: the sun's optical depth through the
   * clouds' stack) at each pixel whose nodes miss the sea. The mesh's and the far sea's pixel read it there instead of working it out: with the cloud stack in them, Direct3D's compiler took 90 to
   * 100 s for each of the two programs; the stack is now built in a program of its own. One draw, most pixels discarded at once; no readback.
   */
  drawShadePx(W, H, under = false) {
    const gl = this.gl;
    if (!this.shadePx || this.shadePx.w !== W || this.shadePx.h !== H) {
      if (this.shadePx) { gl.deleteTexture(this.shadePx.t); gl.deleteFramebuffer(this.shadePx.fb); }
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uShadePx);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32F, W, H);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      this.shadePx = { t, fb, w: W, h: H };
    }
    gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uShadePx); gl.bindTexture(gl.TEXTURE_2D, null); // (not sampled while it is drawn into)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadePx.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.viewport(0, 0, W, H);
    // (the eye under the mean sea: every pixel the sea's pixel can read is unshaded, 1, as SEA_FS_SHADEPX writes it then (its point was NaN: round 3); a clear instead of the pass, which cost about a
    // quarter of an under-water frame on SwiftShader. The same pictures: the ocean rework's under-water and waterline views identical to the pixel)
    if (under) { this.shadeClear[0] = 1; gl.clearBufferfv(gl.COLOR, 0, this.shadeClear); return; }
    gl.useProgram(this.shadeProg);
    gl.uniform1i(this.shNodeMode, 0);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  /** The shade pass's node mode: the volume's shade at each node (shade3dAt at the node's own point, as the nodes worked it out themselves) into an R32F target of the nodes' size. */
  drawNodeShade() {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + NODESH_UNIT); gl.bindTexture(gl.TEXTURE_2D, null); // (not sampled while it is drawn into)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.nodeShFb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.viewport(0, 0, NODES.w, NODES.h);
    gl.useProgram(this.shadeProg);
    gl.uniform1i(this.shNodeMode, 1);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  /** The nodes' two float textures and their framebuffer. */
  makeNodes() {
    const gl = this.gl;
    const tex = (unit) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, NODES.w, NODES.h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    };
    this.nodeS = tex(SEA_SAMPLERS.uNodeS); this.nodeF = tex(SEA_SAMPLERS.uNodeF);
    this.nodeFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.nodeFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.nodeS, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.nodeF, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the near sea\'s nodes framebuffer is incomplete');
    // (the volume's shade at the nodes: the shade pass's node mode's target, read by the nodes)
    this.nodeSh = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + NODESH_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.nodeSh);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32F, NODES.w, NODES.h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.nodeShFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.nodeShFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.nodeSh, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the near sea\'s node shade framebuffer is incomplete');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  /** The FFT's programs, their uniforms, and its textures: the drawn heights, two ping-pong pairs of spectra, the foam's two, and the two arrays the sea's shaders read (a layer a grid, with mips). */
  makeFFT(dev, kicked) {
    const gl = this.gl, at = (p, n) => gl.getUniformLocation(p, n);
    const prog = (what, fs) => this.makeProg(TRI_VS, fs, what, kicked);
    const spec = prog('wave spectrum', FFT_FS_SPECTRUM), step = prog('wave fft', FFT_FS_STEP), foam = prog('wave foam', FFT_FS_FOAM), asm = prog('wave assemble', FFT_FS_ASSEMBLE);
    const bind = (p, names) => { gl.useProgram(p); names.forEach((n, i) => gl.uniform1i(at(p, n), FFT_UNITS[i])); };
    bind(spec, ['uH0']); bind(step, ['uS0', 'uS1']); bind(foam, ['uS1', 'uPrev']); bind(asm, ['uS0', 'uS1', 'uFoamTex']);
    const tex = (unit, target, fmt, w, h, levels = 1, layers = 0, min = gl.NEAREST) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, t);
      if (layers) gl.texStorage3D(target, levels, fmt, w, h, layers); else gl.texStorage2D(target, levels, fmt, w, h);
      residency.add('sea waves', { category: 'targets', bytes: texBytes(fmt, w, h, layers, levels), pinned: true }); // (reported: residency.js)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, min], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(target, k, v);
      return t;
    };
    const U = FFT_UNITS[2];
    const fbo = (...texes) => {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      texes.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
      gl.drawBuffers(texes.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the wave transform\'s framebuffer is incomplete');
      return f;
    };
    const h0 = tex(U, gl.TEXTURE_2D, gl.RGBA32F, AW, AH);
    const pair = () => { const t = [tex(U, gl.TEXTURE_2D, gl.RGBA32F, AW, AH), tex(U, gl.TEXTURE_2D, gl.RGBA32F, AW, AH)]; return { t, fb: fbo(...t) }; };
    const foamAt = () => { const t = tex(U, gl.TEXTURE_2D, gl.R16F, AW, AH); return { t, fb: fbo(t) }; };
    const out = () => tex(U, gl.TEXTURE_2D_ARRAY, gl.RGBA16F, FFT_N, FFT_N, LEVELS_N, ATLAS.tiles, gl.NEAREST_MIPMAP_NEAREST);
    this.fft = {
      spec, step, foam, asm, h0, a: pair(), b: pair(), foamA: foamAt(), foamB: foamAt(), outA: out(), outB: out(), asmFb: gl.createFramebuffer(),
      uTile: at(spec, 'uTile[0]'), uPhase: at(spec, 'uPhase'), uNs: at(step, 'uNs'), uAxis: at(step, 'uAxis'), uFoam: at(foam, 'uFoam[0]'), uAt: at(asm, 'uAt'),
      tiles: new Array(ATLAS.tiles).fill(null), tile: new Float32Array(ATLAS.tiles * 4), foamP: new Float32Array(ATLAS.tiles * 4), buf: new Float32Array(FFT_N * FFT_N * 4), t: null,
    };
  }
  /** The mesh's index buffers (gpu-sea.js meshIndices): the finest level's whole lattice, and a ring for each of the nine places its hole can be, each in its own vertex array. */
  makeMeshIndices() {
    const gl = this.gl, make = (hole) => {
      const list = meshIndices(GRID.G, hole), vao = gl.createVertexArray(), buf = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Uint16Array.from(list), gl.STATIC_DRAW);
      return { vao, n: list.length };
    };
    this.full = make(null);
    this.ring = [];
    for (let ky = -1; ky <= 1; ky++) for (let kx = -1; kx <= 1; kx++) this.ring[(ky + 1) * 3 + kx + 1] = make([kx, ky]);
    gl.bindVertexArray(null);
  }
  /** One pass of the transform over the atlas's rows in use: into fb with draw's program, its textures on the FFT's units. */
  fftPass(fb, h) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, AW, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  fftBind(unit, t, target = this.gl.TEXTURE_2D) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + FFT_UNITS[unit]); gl.bindTexture(target, t); }
  /** The spectra at a moment turned and transformed: the fields in the returned pair's two textures. */
  transform(t, h) {
    const gl = this.gl, X = this.fft;
    gl.useProgram(X.spec);
    gl.uniform1f(X.uPhase, loopPhase(t));
    this.fftBind(0, X.h0);
    this.fftPass(X.a.fb, h);
    let src = X.a, dst = X.b;
    gl.useProgram(X.step);
    for (let axis = 0; axis < 2; axis++) for (let Ns = 1; Ns < FFT_N; Ns *= 2) {
      gl.uniform1i(X.uNs, Ns); gl.uniform1i(X.uAxis, axis);
      this.fftBind(0, src.t[0]); this.fftBind(1, src.t[1]);
      this.fftPass(dst.fb, h);
      const x = src; src = dst; dst = x;
    }
    return src;
  }
  /** The foam's step from the transformed fields: foamP's tiles (bias, softness, what's left of the foam before, forget it) applied over the ping-pong. */
  foamStep(fields, h) {
    const gl = this.gl, X = this.fft;
    gl.useProgram(X.foam);
    gl.uniform4fv(X.uFoam, X.foamP);
    this.fftBind(0, fields.t[1]); this.fftBind(1, X.foamA.t);
    this.fftPass(X.foamB.fb, h);
    const x = X.foamA; X.foamA = X.foamB; X.foamB = x;
  }
  /**
   * The grids of this frame: each patch's two transformed on the card at the moment (sea-gfft.js: nothing goes up but a new grid's drawn heights, once), their foam's age carried on, and their surfaces
   * assembled into the arrays the sea's shaders read, with mips. Returns the bytes sent.
   */
  waveFFT(anchors, mt) {
    const gl = this.gl, X = this.fft;
    let bytes = 0, rows = 0, fresh = false;
    const live = [], newTiles = new Set();
    anchors.forEach((a, k) => {
      if (a.storm && !a.windOn) return; // (Blackwater's reach is off the wind grids: its swell's trains alone)
      a.O.cascades.forEach((c, ci) => {
        const layer = k * 2 + ci;
        live.push({ layer, c, foamK: a.O.foamK });
        rows = Math.max(rows, Math.floor(layer / ATLAS.cols) + 1);
      });
    });
    X.tile.fill(0);
    for (const { layer, c } of live) {
      const T = X.tile, q = layer * 4;
      T[q] = (Math.PI * 2) / c.L; T[q + 1] = c.texel; T[q + 2] = c.exact ? 1 : 0; T[q + 3] = 1;
      if (X.tiles[layer] !== c) {
        this.fftBind(0, X.h0);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, (layer % ATLAS.cols) * FFT_N, Math.floor(layer / ATLAS.cols) * FFT_N, FFT_N, FFT_N, gl.RGBA, gl.FLOAT, packSpectrum(c, X.buf));
        X.tiles[layer] = c; fresh = true; newTiles.add(layer); bytes += X.buf.byteLength;
      }
    }
    const h = Math.max(1, rows) * FFT_N;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.vao);
    gl.useProgram(X.spec); gl.uniform4fv(X.uTile, X.tile);
    const dt = X.t === null ? Infinity : mt - X.t, jumped = !(dt >= 0 && dt <= 3);
    const foam = (step, forget) => {
      X.foamP.fill(0);
      for (const { layer, foamK } of live) {
        const q = layer * 4;
        if (!foamK) { X.foamP[q + 3] = 1; continue; }
        // (a grid new to its tile forgets what the last one left there)
        X.foamP[q] = foamK.bias; X.foamP[q + 1] = foamK.soft; X.foamP[q + 2] = Math.exp(-step / FOAM_TAU); X.foamP[q + 3] = forget === true || (forget === 'new' && newTiles.has(layer)) ? 1 : 0;
      }
    };
    if (fresh || jumped) {
      for (let q = FOAM_WARM; q >= 1; q--) { foam(FOAM_STEP, q === FOAM_WARM && (jumped || 'new')); this.foamStep(this.transform(mt - q * FOAM_STEP, h), h); gl.useProgram(X.spec); gl.uniform4fv(X.uTile, X.tile); }
      foam(FOAM_STEP, false);
    } else foam(dt, false);
    const fields = this.transform(mt, h);
    this.foamStep(fields, h);
    X.t = mt;
    // the grids' surfaces into the arrays' layers, then their mips
    gl.useProgram(X.asm);
    this.fftBind(0, fields.t[0]); this.fftBind(1, fields.t[1]); this.fftBind(2, X.foamA.t);
    gl.bindFramebuffer(gl.FRAMEBUFFER, X.asmFb);
    gl.viewport(0, 0, FFT_N, FFT_N);
    for (const { layer } of live) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, X.outA, 0, layer);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, X.outB, 0, layer);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.uniform2i(X.uAt, (layer % ATLAS.cols) * FFT_N, Math.floor(layer / ATLAS.cols) * FFT_N);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fftBind(0, X.outA, gl.TEXTURE_2D_ARRAY); gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    this.fftBind(1, X.outB, gl.TEXTURE_2D_ARRAY); gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    this.fftBind(0, null); this.fftBind(1, null); this.fftBind(2, null);
    gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uWA); gl.bindTexture(gl.TEXTURE_2D_ARRAY, X.outA);
    gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uWV); gl.bindTexture(gl.TEXTURE_2D_ARRAY, X.outB);
    return bytes;
  }
  /**
   * The card's wave grid at a layer read out (tools and tests only, never a frame): the assembled texture's mip m, N x N RGBA floats: array 0 (h, slope east, slope north, foam), 1 (slope^2, sway x, sway y, J).
   */
  debugWaves(layer, array = 0, m = 0) {
    const gl = this.gl, X = this.fft, n = FFT_N >> m, out = new Float32Array(n * n * 4), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
    gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, array ? X.outB : X.outA, m, layer);
    gl.readPixels(0, 0, n, n, gl.RGBA, gl.FLOAT, out);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    return out;
  }
  /**
   * A frame's near sea (run: { F (SeaPass's numbers of this frame), P (gpu-sea.js canDrawSea's plan), view }) drawn into the raster R: true once it's in; false, with R untouched,
   * where the card is lost or anything failed (three in a row and the card's near sea is the processor's until a reload), for the processor to draw it instead.
   */
  drawSea(R, run, o) {
    this.hfFresh = false;
    if (this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    const F = frameOf(this.dev);
    try {
      this.error = null;
      if (!this.draw(R, run, o)) { F.recover(R); this.error = 'the card was lost'; return false; }
      this.fails = 0; gpuOk();
      return true;
    } catch (e) {
      F.recover(R);
      this.error = String((e && e.message) || e);
      if (++this.fails >= MAX_FAILS) console.warn('The near sea shader failed three times in a row: the processor draws the sea until a reload.', e);
      gpuFailed(e);
      return false;
    }
  }
  /** drawSea's work: throws on an error, false where the card was lost on the way. */
  draw(R, run, o) {
    const gl = this.gl, Fr = frameOf(this.dev), { F, P, view } = run, W = R.w, H = R.h;
    Fr.size(W, H);
    const OO = run.warm ? null : gpuOcean();
    let bytes = 0;
    if (!run.warm) {
      bytes += this.waveFFT(P.anchors, F.mt); // (first: its passes use units of their own and the far ocean's maps are bound after)
      if (!OO) throw new Error('the near sea wants the far ocean\'s drawer for its maps');
      OO.slot({ tex: F.tex, b: F.body }, ++OO.stamp); // (the world's maps and the light's tables on units 2 to 7)
      // the fine map's shelf (the ball's own shallows: gpu-ocean-glsl.js hiShelf): the world's one fine-map texture on its unit and its constants, unless ?nearshelf=0 or the world has none
      const hk = F.tex && F.tex.hi && gpuShelfWanted() ? OO.hiK({ tex: F.tex, b: F.body }) : null;
      this.shelfOn = !!hk;
      gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uHi);
      gl.bindTexture(gl.TEXTURE_2D, hk ? fineMap(this.dev, F.tex.hi, SEA_SAMPLERS.uHi) : OO.blankHi());
      for (const [pr, loc] of this.hiKs) if (loc) { gl.useProgram(pr); gl.uniform4f(loc, hk ? 1 : 0, hk ? hk[0] : 0, hk ? hk[1] : 1, hk ? hk[2] : 0); }
      bytes += this.sendShallows(P, F);
      P.c3steps = this.c3 = this.cloud3dSteps(F, o); // (the clouds' volume's step budget this frame: 0 draws the sheet and the sea's own underside)
      packSea(F, P, view, this.seaBlock);
      this.weatherSlots(F, OO);
      if (gpuAerialWanted() && gpuShelfWanted()) this.seaBlock[SH.FLG * 4] += SFLAG.BALLAIR; // (the ball's haze from high up, as the near mesh has it: ?nearair=0 or ?nearshelf=0 give the processor's back)
      if (this.nearCloud(F)) this.seaBlock[SH.FLG * 4] += SFLAG.NCLOUD; // (the sheet from above is the top pass's below: one layer over the land and the sea; ?nearcloud=0 leaves it to the sea's own)
      if (this.c3) this.seaBlock[SH.FLG * 4] += SFLAG.C3D; // (the sea's shade under the clouds from the volume's optical depth along the sun's ray)
      packSeaLib(F, view, this.libBlock);
    } else {
      this.c3 = 0;
      this.seaBlock.fill(0); this.libBlock.fill(0); this.warmWaves(); this.warmBinds(); }
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.uboSea); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.seaBlock);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.uboLib); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.libBlock);
    bytes += (SEA_FLOATS + OCEAN_FLOATS) * 4;
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 3, this.uboLib);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 4, this.uboSea);
    this.wxBind();
    // the nodes first, into their own framebuffer (the frame's pass has not begun: it binds its own)
    const none = (u) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, null); };
    none(SEA_SAMPLERS.uNodeS); none(SEA_SAMPLERS.uNodeF);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    // the volume's shade at the nodes first (the shade pass's node mode), for the nodes to read; with no volume's shade the nodes never read it
    if (this.c3) this.drawNodeShade();
    gl.activeTexture(gl.TEXTURE0 + NODESH_UNIT); gl.bindTexture(gl.TEXTURE_2D, this.c3 ? this.nodeSh : null);
    gl.viewport(0, 0, NODES.w, NODES.h);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.nodeFb);
    if (this.nodesFar) { // (Direct3D: the two targets by two one-output programs, each drawn into its own: frame-pack.js)
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); gl.useProgram(this.nodes); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]); gl.useProgram(this.nodesFar); gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.useProgram(this.nodes);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    for (const [u, t] of [[SEA_SAMPLERS.uNodeS, this.nodeS], [SEA_SAMPLERS.uNodeF, this.nodeF]]) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t); }
    gl.activeTexture(gl.TEXTURE0 + NODESH_UNIT); gl.bindTexture(gl.TEXTURE_2D, null);
    // the volume's shade on the water where the sea's pixel would work it out itself (its nodes miss the sea: a band under the horizon), for the mesh and the far sea to read
    // (?shadepx=0 leaves the pass out: a comparison of its cost on a card, the picture a little off where the sea's pixel reads it; the eye under the mean sea: a clear, drawShadePx)
    if (this.c3 && !(typeof location !== 'undefined' && /[?&]shadepx=0\b/.test(location.search || ''))) this.drawShadePx(W, H, F.H < 0);
    gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uShadePx); gl.bindTexture(gl.TEXTURE_2D, this.c3 && this.shadePx ? this.shadePx.t : null);
    // the frame's pass: the picture as it stands, the water drawn into it by depth
    this.hand(run.warm ? 1 : run.hand); // (the handoff's band: every pass leaves the ball's pixels to it, handoff-fade.js)
    const box = [0, 0, W - 1, H - 1];
    Fr.begin(box, { c: OCEAN_SAMPLERS.uBase, z: OCEAN_SAMPLERS.uBaseZ }, R);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.depthMask(true); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    let levels = 0, quads = 0, draws = 0;
    const pk = packOn(); // (Direct3D: the water and the sky's underside drawn packed, opaque, then unpacked into the slot before the blended draws: frame-pack.js)
    if (pk) packBegin(Fr);
    if (P && P.plan && F.waves) {
      levels = P.plan.levels; quads = P.plan.quads;
      gl.useProgram(this.mesh);
      for (let l = 0; l < levels; l++) {
        const hole = l ? snapHole(this.seaBlock, l, P.plan.cell * 2 ** l) : null, M = hole ? this.ring[(hole[1] + 1) * 3 + hole[0] + 1] : this.full;
        gl.bindVertexArray(M.vao);
        gl.uniform1i(this.levelU, l);
        gl.drawElements(gl.TRIANGLES, M.n, gl.UNSIGNED_SHORT, 0);
        draws++;
      }
    }
    gl.useProgram(this.far);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    draws++;
    // the clouds' underside over the sky pixels the sea left alone (the eye under the sheet)
    if (F.clouds && !F.above && !this.c3) { gl.useProgram(this.sky); gl.drawArrays(gl.TRIANGLES, 0, 3); draws++; }
    if (pk) packEnd(Fr);
    // the clouds' sheet from above, over the land, the sea and what stands behind it (one layer continuing the ball's: gpu-sea-glsl.js SEA_FS_TOP)
    if (!run.warm && this.c3) draws += this.drawCloud3d();
    else if (!run.warm && this.nearCloud(F)) draws += this.drawTop();
    // Blackwater's towers, rain and lightning (stage 3b, job 3), over the sea and the sky: the color blended on the frame, then the towers' depth alone
    const storm = F.stormXY && this.stormBlockOn(run) ? this.drawStorm() : 0;
    draws += storm;
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    Fr.commit();
    this.last = { draws: draws + 1, bytes, levels, quads, storm: storm > 0 };
    this.uploads.frames++; this.uploads.bytes += bytes;
    if (gl.isContextLost()) return false;
    if (!Fr.end(R, box)) return false;
    const err = glError(this, gl, `sea|${levels > 0}${storm > 0}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the near sea`);
    return true;
  }
  /**
   * The clouds' volume's step budget this frame (gpu-cloud3d.js): the world has clouds and air, the program built, ?nearcloud=0 has not asked for the old split, and the quality (?cloud3d=, else the graphics
   * setting o.post.cloud3d: sheet, low, high) is not the sheet. 0: the sheet from above (SEA_FS_TOP) and the sea's underside from below (SEA_FS_SKY), as before.
   */
  cloud3dSteps(F, o) { return F && F.clouds && F.atmo > 0 && this.cloud3d && gpuNearCloudWanted() ? gpuCloud3dSteps(o && o.post && o.post.cloud3d) : 0; }
  /**
   * The weather's slots of the block (after the frame's packing): the levels' drift in turns kept as fractions in float64 (CLV4), the near ground's tile (CLV5, its texels sent here: OO.weatherGround),
   * the pooled fog of the world (CLV6: depth, density, share, soft top; CLV7: its color, -1 the clouds' own) and the weather's clock (CLV7.w).
   */
  weatherSlots(F, OO) {
    const out = this.seaBlock, put = (j, v) => out.set(v, j * 4), T = cloudTurns(F.body, F.mt || 0), fr = (k) => T * k - Math.floor(T * k);
    put(SH.CLV4, [fr(1), fr(1.25), fr(1.5), fr(2)]);
    const U = F.Ut;
    put(SH.CLV5, OO && OO.weatherGround ? OO.weatherGround(F.body, Math.asin(Math.max(-1, Math.min(1, U[2]))), Math.atan2(U[1], U[0]), F.H) : [0, 0, 0, 0]);
    const P = fogPoolOf(F.body), c = (P && P.color) || [-1, -1, -1];
    put(SH.CLV6, P ? [P.depth, P.density, P.cover, P.fall] : [0, 0, 0, 0]);
    put(SH.CLV7, [c[0], c[1], c[2], weatherClock(F.body, F.mt || 0)]);
    const W = weatherKnobsOf(F.body);
    [SH.CLW0, SH.CLW1, SH.CLW2, SH.CLW3].forEach((j, i) => put(j, W.slice(i * 4, i * 4 + 4))); // (the world's own weather knobs: weather.js; zeros where it has none)
    put(SH.CLW4, [seaShareScale(F.body), 0, 0, 0]); // (the sea's share of the weather's column read from the map's mask: wx-here.js seaShareScale)
    const C = canyonFogSlots(F.body, U);
    [SH.CFOG, SH.CFA0, SH.CFB0, SH.CFT0, SH.CFA1, SH.CFB1, SH.CFT1].forEach((j, i) => put(j, C.slice(i * 4, i * 4 + 4))); // (fog canyons: canyon-fog.js)
  }
  /** The volume's two draws (the color, premultiplied, blended on the frame; then the depth alone where it is past half opaque): 2 draw calls, whatever the eye's height. */
  drawCloud3d() {
    const gl = this.gl;
    if (this.cloudL && layerState.ok && gpuCloudLayers()) return this.drawCloudL();
    gl.useProgram(this.cloud3d);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.uniform1i(this.c3Mode, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.depthMask(true);
    if (this.cloud3dZ) { const Fr = frameOf(this.dev); zBegin(Fr); gl.useProgram(this.cloud3dZ); gl.drawArrays(gl.TRIANGLES, 0, 3); zEnd(Fr); return 2; } // (Direct3D: frame-pack.js)
    gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]);
    gl.uniform1i(this.c3Mode, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    return 2;
  }
  /**
   * The ground's shade under the clouds from the full weather volume (the sun's optical depth through all ten genera: SEA_FS_SHADOW), one small R8 texture a frame, drawn before the ground so its `uCloud`
   * reads it (the ground and the sea darken by the same function). f: render.js's numbers (the sea pass's `sf`), groundH (m): the ground under the eye over the sea. Returns the texture, or null where the layered
   * weather is not on or there is nothing to shade (the ground then keeps the old coarse field from gpu-clouds.js). Zero readbacks.
   */
  /** The clouds' noise table on its unit (every pass of the weather's programs: wx-noise.js). */
  wxBind() { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + WXN_UNIT); gl.bindTexture(gl.TEXTURE_3D, this.wxn); }
  shadowField(R, f, view, o, groundH) {
    if (!(this.cloudL && layerState.ok && gpuCloudLayers() && this.lazy('shade')) || this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return null;
    const gl = this.gl;
    this.wxBind(); // (the clouds' noise table: wx-noise.js)
    try {
      const OO = gpuOcean();
      if (!OO) return null;
      const Fc = cloudFrame(R, f, {});
      const steps = Fc.clouds && Fc.atmo > 0 && gpuNearCloudWanted() ? gpuCloud3dSteps(o && o.post && o.post.cloud3d) : 0;
      if (!steps || Fc.L[2] < -0.1) return null;
      OO.slot({ tex: f.tex, b: f.body }, ++OO.stamp);
      packCloudBlock(Fc, view, SH, SFLAG, this.seaBlock, steps, (gpuAerialWanted() && gpuShelfWanted() ? SFLAG.BALLAIR : 0) | SFLAG.C3D | (Fc.above ? SFLAG.NCLOUD : 0));
      packSeaLib(Fc, view, this.libBlock);
      this.weatherSlots(Fc, OO);
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.uboSea); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.seaBlock);
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.uboLib); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.libBlock);
      gl.bindBufferBase(gl.UNIFORM_BUFFER, 3, this.uboLib);
      gl.bindBufferBase(gl.UNIFORM_BUFFER, 4, this.uboSea);
      if (!this.shTex) {
        gl.activeTexture(gl.TEXTURE0 + HALF_UNIT);
        this.shTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.shTex);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, CLOUD_NODES + 1, CLOUD_NODES_H + 1);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        gl.bindTexture(gl.TEXTURE_2D, null);
        this.shFb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.shFb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.shTex, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the cloud shadow\'s framebuffer is incomplete');
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shFb);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(false);
      gl.viewport(0, 0, CLOUD_NODES + 1, CLOUD_NODES_H + 1);
      gl.useProgram(this.shade); gl.uniform4f(this.shU, groundH, CLOUD_NODES, CLOUD_NODES_H, 0);
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.depthMask(true);
      return this.shTex;
    } catch (e) {
      this.error = String((e && e.message) || e);
      if (++this.fails >= MAX_FAILS) console.warn('The cloud shadow pass failed three times in a row: the old coarse field serves until a reload.', e);
      return null;
    }
  }
  /** The last frame's ground shade read back (tools and tests only, never a frame): CLOUD_NODES + 1 by CLOUD_NODES_H + 1 bytes, 255 lit; null before the first. */
  debugShadow() {
    const gl = this.gl;
    if (!this.shFb) return null;
    const n = (CLOUD_NODES + 1) * (CLOUD_NODES_H + 1), rgba = new Uint8Array(n * 4), out = new Uint8Array(n);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.shFb);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, CLOUD_NODES + 1, CLOUD_NODES_H + 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    for (let i = 0; i < n; i++) out[i] = rgba[i * 4];
    return out;
  }
  /**
   * The things drawn after the clouds (ships, herds, cities, props, the cockpit) fade into them (SEA_FS_VEIL): this.ownReach, your craft's reach from the eye (m): it keeps at least 30% of itself. Only where the layered
   * march drew this frame (its half-size targets are this frame's); one draw, no readback. True where it drew.
   */
  cockpitVeil(R) {
    if (!this.veil || !this.hfFresh || !this.hf || this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    this.hfFresh = false;
    const gl = this.gl, Fr = frameOf(this.dev), W = Fr.w, H = Fr.h;
    this.wxBind(); // (the clouds' noise table: wx-noise.js)
    try {
      const box = [0, 0, W - 1, H - 1];
      Fr.begin(box, { c: OCEAN_SAMPLERS.uBase, z: OCEAN_SAMPLERS.uBaseZ }, R);
      gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
      gl.activeTexture(gl.TEXTURE0 + HALF_UNIT); gl.bindTexture(gl.TEXTURE_2D, this.hfCol || this.hf.c); // (the color the upsample drew from: the soft filter's by default)
      gl.activeTexture(gl.TEXTURE0 + HALF_UNIT - 1); gl.bindTexture(gl.TEXTURE_2D, this.hf.z);
      gl.useProgram(this.veil); gl.bindVertexArray(this.vao);
      gl.uniform4f(this.veilView, W, H, R.focal, this.ownReach || 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND); gl.depthMask(true);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.activeTexture(gl.TEXTURE0 + HALF_UNIT); gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0 + HALF_UNIT - 1); gl.bindTexture(gl.TEXTURE_2D, null);
      Fr.commit();
      if (gl.isContextLost()) return false;
      return Fr.end(R, box);
    } catch (e) { this.error = String((e && e.message) || e); return false; }
  }
  /**
   * The weather field read out (tools and tests only, never a frame): the covers over a lat/lon box (deg), nx by ny cells, at a sun height, from the last frame's blocks and maps. Returns a Float32Array of
   * nx * ny * 16: per cell four packets of four: (cirrus, cirrostratus, altostratus, nimbostratus), (altocumulus, cirrocumulus, cumulonimbus, cumulus), (system, humidity, instability, terrain m), (map cover, stratus share, lift, lee).
   */
  debugWeather(lat0, lat1, lon0, lon1, nx, ny, sun = 0.7) {
    const gl = this.gl;
    this.wxBind(); // (the clouds' noise table: wx-noise.js)
    if (!this.dbg) {
      const p = buildProgram(gl, withZLean(TRI_VS, this.dev.zMode), withZLean(SEA_FS_WXDBG, this.dev.zMode), 'the weather debug program');
      gl.useProgram(p);
      for (const [name, unit] of Object.entries({ ...OCEAN_SAMPLERS, ...SEA_SAMPLERS, uWxN: WXN_UNIT, ...FOG_UNITS, uNodeSh: NODESH_UNIT })) { const l = gl.getUniformLocation(p, name); if (l) gl.uniform1i(l, unit); }
      const o = gl.getUniformBlockIndex(p, 'Ocean'), s = gl.getUniformBlockIndex(p, 'Sea');
      if (o !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, o, 3);
      if (s !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, s, 4);
      this.dbg = { p, box: gl.getUniformLocation(p, 'uBox'), grid: gl.getUniformLocation(p, 'uGrid'), pack: gl.getUniformLocation(p, 'uPack'), size: null };
    }
    const D = this.dbg;
    if (!D.size || D.size[0] !== nx || D.size[1] !== ny) {
      if (D.fb) { gl.deleteTexture(D.t0); gl.deleteTexture(D.t1); gl.deleteFramebuffer(D.fb); }
      gl.activeTexture(gl.TEXTURE0 + HALF_UNIT);
      const mk = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, nx, ny); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return t; };
      D.t0 = mk(); D.t1 = mk(); gl.bindTexture(gl.TEXTURE_2D, null);
      D.fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, D.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, D.t0, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, D.t1, 0);
      D.size = [nx, ny];
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, D.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.viewport(0, 0, nx, ny);
    gl.useProgram(D.p); gl.bindVertexArray(this.vao);
    const d = Math.PI / 180;
    gl.uniform4f(D.box, lat0 * d, lat1 * d, lon0 * d, lon1 * d); gl.uniform3f(D.grid, nx, ny, sun);
    const out = new Float32Array(nx * ny * 16), one = new Float32Array(nx * ny * 4);
    for (let k = 0; k < 4; k++) {
      gl.uniform1i(D.pack, k); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.readPixels(0, 0, nx, ny, gl.RGBA, gl.FLOAT, one);
      for (let i = 0; i < nx * ny; i++) for (let c = 0; c < 4; c++) out[i * 16 + k * 4 + c] = one[i * 4 + c];
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }
  /** The half-size targets of the layered march: the premultiplied color (RGBA16F), the cloud's distances (RGBA32F), and the soft filter's color (RGBA16F, the cloud-speck fix). Made again where the picture's size changes. */
  halfTargets(w, h) {
    const gl = this.gl;
    // (kept for two sizes, the view's and the aft camera's: size-pair.js)
    return sizedPair(this, 'hf', w, h, () => {
      gl.activeTexture(gl.TEXTURE0 + HALF_UNIT);
      const mk = (fmt) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
      const c = mk(gl.RGBA16F), z = mk(gl.RGBA32F), s = mk(gl.RGBA16F), fc = mk(gl.RGBA32F), ft = mk(gl.RGBA32F), fb = gl.createFramebuffer(), fbS = gl.createFramebuffer(), fbF = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, c, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, z, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the cloud layers\' half-size framebuffer is incomplete');
      // (the soft filter's color, s: the cloud-speck fix's own target)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbS);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the clouds\' soft filter framebuffer is incomplete');
      // (the fogs' pass's two, fc and ft: SEA_FS_CLOUDF, read by the march)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbF);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fc, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, ft, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the clouds\' fog framebuffer is incomplete');
      // (Direct3D: the march's packed target and its depth texture (the half-opaque distance), the fogs' packed target: frame-pack.js)
      let P = null;
      if (this.cloudUnpack) {
        const pk = mk(gl.RGBA32UI), fog = mk(gl.RGBA32UI), pkD = mk(gl.DEPTH_COMPONENT32F), fbP = gl.createFramebuffer(), fbFP = gl.createFramebuffer();
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbP);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pk, 0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, pkD, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the clouds\' packed framebuffer is incomplete');
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbFP);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fog, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the clouds\' packed fog framebuffer is incomplete');
        P = { pk, fog, pkD, fbP, fbFP };
      }
      return { w, h, c, z, s, fc, ft, fb, fbS, fbF, P };
    }, (d) => { gl.deleteTexture(d.c); gl.deleteTexture(d.z); gl.deleteTexture(d.s); gl.deleteTexture(d.fc); gl.deleteTexture(d.ft); gl.deleteFramebuffer(d.fb); gl.deleteFramebuffer(d.fbS); gl.deleteFramebuffer(d.fbF);
      if (d.P) { gl.deleteTexture(d.P.pk); gl.deleteTexture(d.P.fog); gl.deleteTexture(d.P.pkD); gl.deleteFramebuffer(d.P.fbP); gl.deleteFramebuffer(d.P.fbFP); } });
  }
  /**
   * The layers' draws: the march at half the picture's size into the half-size targets (the frame's textures are read, not written: no loop), the soft filter at the half size (the cloud-speck fix;
   * not with ?cloudsmooth=0), then the depth-aware upsample into the frame, the color blended on and the depth alone by the depth test; the fogs' pass (SEA_FS_CLOUDF) just before the march. 5 draw calls (4 without the filter), whatever the eye's height.
   */
  drawCloudL() {
    const gl = this.gl, Fr = frameOf(this.dev), W = Fr.w, H = Fr.h, w2 = (W + 1) >> 1, h2 = (H + 1) >> 1, frame = Fr.write().fb;
    this.wxBind(); // (the clouds' noise table: wx-noise.js)
    const hf = this.halfTargets(w2, h2);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0 + HALF_UNIT); gl.bindTexture(gl.TEXTURE_2D, null);
    const fogT = (a, b) => { gl.activeTexture(gl.TEXTURE0 + FOG_UNITS.uFogC); gl.bindTexture(gl.TEXTURE_2D, a); gl.activeTexture(gl.TEXTURE0 + FOG_UNITS.uFogT); gl.bindTexture(gl.TEXTURE_2D, b); };
    fogT(null, null);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(false);
    gl.viewport(0, 0, w2, h2);
    // the pooled fog and the canyons' along each ray first (SEA_FS_CLOUDF), into their two targets, for the march to put in
    const PK = hf.P; // (Direct3D: the two passes packed, one output each, and the march unpacked into its two targets: frame-pack.js)
    gl.bindFramebuffer(gl.FRAMEBUFFER, PK ? PK.fbFP : hf.fbF);
    gl.drawBuffers(PK ? [gl.COLOR_ATTACHMENT0] : [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.useProgram(this.cloudF); gl.uniform1f(this.cfScl, 2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, PK ? PK.fbP : hf.fb);
    gl.drawBuffers(PK ? [gl.COLOR_ATTACHMENT0] : [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    if (PK) { fogT(PK.fog, null); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS); gl.depthMask(true); } // (the fourth number goes in as the depth: written only with the test on)
    else fogT(hf.fc, hf.ft);
    const sm = cloudSmoothOn() ? 1 : 0; // (the cloud-speck fix: the jitter's pattern and the soft filter; ?cloudsmooth=0 the old look)
    gl.useProgram(this.cloudL); gl.uniform1f(this.clScl, 2); gl.uniform1i(this.clDbg, (typeof window !== 'undefined' && window.__c3dbg) | 0); gl.uniform1i(this.clSm, sm);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    fogT(null, null);
    if (PK) {
      gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.bindFramebuffer(gl.FRAMEBUFFER, hf.fb);
      fogT(PK.pk, PK.pkD); // (uPk, uPkD: the same units as the fog's two)
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); gl.useProgram(this.cloudUnpack[0]); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]); gl.useProgram(this.cloudUnpack[1]); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      fogT(null, null);
    }
    // the soft filter (the cloud-speck fix): the march's two targets into the third, at the half size; the upsample and the veil read it instead of the march's color
    let col = hf.c, n = 3;
    if (sm && this.cloudSoft) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, hf.fbS); gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.useProgram(this.cloudSoft);
      gl.activeTexture(gl.TEXTURE0 + HALF_UNIT - 1); gl.bindTexture(gl.TEXTURE_2D, hf.z);
      gl.activeTexture(gl.TEXTURE0 + HALF_UNIT); gl.bindTexture(gl.TEXTURE_2D, hf.c);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.activeTexture(gl.TEXTURE0 + HALF_UNIT - 1); gl.bindTexture(gl.TEXTURE_2D, null);
      col = hf.s; n = 4;
    }
    this.hfCol = col;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, W, H);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, W, H);
    gl.useProgram(this.cloudUp);
    gl.activeTexture(gl.TEXTURE0 + HALF_UNIT); gl.bindTexture(gl.TEXTURE_2D, col);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.uniform1i(this.clMode, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, hf.z);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.depthMask(true);
    if (this.cloudUpZ) { zBegin(Fr); gl.useProgram(this.cloudUpZ); gl.drawArrays(gl.TRIANGLES, 0, 3); zEnd(Fr); } // (Direct3D: frame-pack.js)
    else {
      gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]);
      gl.uniform1i(this.clMode, 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.hfFresh = true; // (the march's targets are this frame's: the cockpit's veil may read them)
    return n + 1; // (and the fogs' pass before the march)
  }
  /**
   * A world with clouds and air and no sea: the volume (and the sheet over it from high up) alone, into the frame by the same pass. run: { f (render.js ground()'s numbers), view }. True once it is in; false,
   * with R untouched, where the card is lost or fails (the processor's frame has no clouds below the handoff there: the ball's sheet only), or where there is nothing to draw (the budget is 0).
   */
  drawClouds(R, run, o) {
    this.hfFresh = false;
    if (this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost() || !this.cloud3d) return false;
    const F = frameOf(this.dev);
    try {
      this.error = null;
      const ok = this.cloudsOnly(R, run, o);
      if (ok === null) return false;
      if (!ok) { F.recover(R); this.error = 'the card was lost'; return false; }
      this.fails = 0; gpuOk();
      return true;
    } catch (e) {
      F.recover(R);
      this.error = String((e && e.message) || e);
      if (++this.fails >= MAX_FAILS) console.warn('The cloud pass failed three times in a row: the processor draws until a reload.', e);
      gpuFailed(e);
      return false;
    }
  }
  /** drawClouds' work: null where there is nothing to draw, false where the card was lost, true once drawn; throws on an error. */
  cloudsOnly(R, run, o) {
    const gl = this.gl, Fr = frameOf(this.dev), { f, view } = run, W = R.w, H = R.h;
    this.wxBind(); // (the clouds' noise table: wx-noise.js)
    const OO = gpuOcean();
    if (!OO) throw new Error('the cloud pass wants the far ocean\'s drawer for its maps');
    const Fc = cloudFrame(R, f, run.F || {});
    const steps = Fc.clouds && Fc.atmo > 0 && gpuNearCloudWanted() ? gpuCloud3dSteps(o && o.post && o.post.cloud3d) : 0;
    if (!steps) return null;
    Fr.size(W, H);
    OO.slot({ tex: f.tex, b: f.body }, ++OO.stamp);
    this.c3 = steps;
    packCloudBlock(Fc, view, SH, SFLAG, this.seaBlock, steps, (gpuAerialWanted() && gpuShelfWanted() ? SFLAG.BALLAIR : 0) | SFLAG.C3D | (Fc.above ? SFLAG.NCLOUD : 0));
    packSeaLib(Fc, view, this.libBlock);
    this.weatherSlots(Fc, OO);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.uboSea); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.seaBlock);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.uboLib); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.libBlock);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 3, this.uboLib);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 4, this.uboSea);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    this.hand(run.hand); // (the handoff's band, as drawSea's)
    const box = [0, 0, W - 1, H - 1];
    Fr.begin(box, { c: OCEAN_SAMPLERS.uBase, z: OCEAN_SAMPLERS.uBaseZ }, R);
    const draws = this.drawCloud3d();
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    Fr.commit();
    this.last = { draws: draws + 1, bytes: (SEA_FLOATS + OCEAN_FLOATS) * 4, levels: 0, quads: 0, storm: false, clouds: true };
    if (gl.isContextLost()) return false;
    if (!Fr.end(R, box)) return false;
    const err = glError(this, gl, `clouds|${W}x${R.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the clouds`);
    return true;
  }
  /** The handoff's share k (handoff-fade.js) on every program that draws into the frame: the water, the sky's underside, the sheet, the volume, its upsample, the storm (1, or none given: every pixel the near world's). */
  hand(k) { this.handK = k ?? 1; setHand(this.gl, [this.mesh, this.far, this.sky, this.top, this.cloud3d, this.cloudUp, this.storm, this.topZ, this.cloud3dZ, this.cloudUpZ, this.stormZ].filter(Boolean), this.handK); }
  /** Whether the sheet is drawn from above by the top pass this frame: the world has clouds, the eye is over the deck, and ?nearcloud=0 has not asked for the old split. */
  nearCloud(F) { return !!(F && F.clouds && F.above && gpuNearCloudWanted()); }
  /** The sheet's two draws (the color blended on the frame by depth, then the depth alone where the sheet is past half opaque): 2 draw calls. */
  drawTop() {
    const gl = this.gl;
    this.wxBind(); // (the clouds' noise table: wx-noise.js)
    gl.useProgram(this.top);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.depthMask(false);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.uniform1i(this.topMode, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND); gl.depthMask(true);
    if (this.topZ) { const Fr = frameOf(this.dev); zBegin(Fr); gl.useProgram(this.topZ); gl.drawArrays(gl.TRIANGLES, 0, 3); zEnd(Fr); return 2; } // (Direct3D: frame-pack.js)
    gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]);
    gl.uniform1i(this.topMode, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    return 2;
  }
  /** Whether this frame's block carries Blackwater's storm (its middle is in sight: packSea put it in). */
  stormBlockOn(run) { return !run.warm && !!run.F.stormXY; }
  /** The storm's two draws (the color blended on the frame, the towers' depth): 2 draw calls. */
  drawStorm() {
    const gl = this.gl;
    this.wxBind(); // (the clouds' noise table: wx-noise.js)
    const storm = this.lazy('storm'), stormZ = packOn() ? this.lazy('stormZ') : null;
    if (!storm || (packOn() && !stormZ)) return 0; // (its program is still being built, a frame at a time: no storm until it is there; on Direct3D its depth's too)
    setHand(gl, [storm], this.handK ?? 1); // (built this frame, perhaps: the band's share on it too)
    gl.useProgram(storm);
    gl.bindVertexArray(this.vao);
    // the color: blended (alpha over the frame), no depth write, the second target left alone
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.uniform1i(this.stormMode, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // the towers' depth: where one hides what is behind it, into the depth target and the depth buffer, nothing in the color
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.depthMask(true);
    if (stormZ) { const Fr = frameOf(this.dev); setHand(gl, [stormZ], this.handK ?? 1); zBegin(Fr); gl.useProgram(stormZ); gl.drawArrays(gl.TRIANGLES, 0, 3); zEnd(Fr); return 2; } // (Direct3D: frame-pack.js)
    gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]);
    gl.uniform1i(this.stormMode, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    return 2;
  }
  /** The warm-up's transform: the FFT's passes run once over an empty atlas (the programs' first draws), the arrays bound. */
  warmWaves() {
    const gl = this.gl, X = this.fft;
    X.tile.fill(0); X.foamP.fill(0);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.useProgram(X.spec); gl.uniform4fv(X.uTile, X.tile);
    const f = this.transform(0, FFT_N);
    this.foamStep(f, FFT_N);
    gl.useProgram(X.asm);
    this.fftBind(0, f.t[0]); this.fftBind(1, f.t[1]); this.fftBind(2, X.foamA.t);
    gl.bindFramebuffer(gl.FRAMEBUFFER, X.asmFb);
    gl.viewport(0, 0, FFT_N, FFT_N);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, X.outA, 0, 0);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, X.outB, 0, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.uniform2i(X.uAt, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fftBind(0, null); this.fftBind(1, null); this.fftBind(2, null);
    gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uWA); gl.bindTexture(gl.TEXTURE_2D_ARRAY, X.outA);
    gl.activeTexture(gl.TEXTURE0 + SEA_SAMPLERS.uWV); gl.bindTexture(gl.TEXTURE_2D_ARRAY, X.outB);
  }
  /** The warm-up's bindings: the far ocean's blank maps on its units (the shader reads none of them with an empty block). */
  warmBinds() {
    const OO = gpuOcean();
    if (OO && OO.warmBinds) OO.warmBinds();
    if (OO && OO.blankHi) { const b = OO.blankHi(); this.gl.activeTexture(this.gl.TEXTURE0 + SEA_SAMPLERS.uHi); this.gl.bindTexture(this.gl.TEXTURE_2D, b); }
  }
  /**
   * The programs built and tried (the first draw is when a browser really builds them): one pixel drawn with an empty block (no sea in it); it must come back as it went in,
   * depth too. Throws where they won't build or give back another pixel.
   */
  warm() {
    const R = { w: 1, h: 1, focal: 1, buf: new ArrayBuffer(4), depth: new Float32Array(1) };
    new Uint8Array(R.buf).set([10, 20, 30, 255]);
    R.depth[0] = 0.5;
    if (!this.draw(R, { warm: true, F: { waves: false }, P: null, view: { W: 1, H: 1, FOCAL: 1, scale: 1 } }, null)) throw new Error('the card was lost while the near sea\'s shaders were tried');
    const got = [...new Uint8Array(R.buf)].join();
    if (got !== '10,20,30,255' || R.depth[0] !== 0.5) throw new Error(`the near sea's shaders gave back ${got} / ${R.depth[0]}, not 10,20,30,255 / 0.5`);
    frameOf(this.dev).where = 'cpu';
  }
}
let current = null, stand = undefined, brokeGen = -1;
// a system left: the shore's region and its job let go (each holds its world's body: docs/crash-memory/README.md)
onSystemLeft(() => { if (current) { current.shoreJob = null; current.shore = null; current.coastFor = null; } });
/**
 * The near sea's drawer on the card as it is now (one a card, made again once it's back after a loss), or null: no card made (RENDERER on SOFTWARE), it's lost, or its shader would
 * not build here (the processor draws the sea). Never makes a card itself.
 */
export function gpuSea() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('sea')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuSea(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The near sea shader would not build here: the processor draws the sea.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (drawSea(R, run, o), cost), null for none, undefined for the real one again. */
export function setGpuSeaForTest(s) { stand = s; }
/** Whether the shaders failed to build on a card's generation (the near sea only is lost). */
export const seaBroken = (generation) => brokeGen === generation;

/**
 * A group's programs kicked at once, polled a frame at a time (never waited for), then made. The programs it kicked are deleted if it is stopped before they are used (the pass's time ran out: context.js
 * closes the generator, and the `finally` runs), so a pass left on the processor leaves nothing building behind it.
 */
function* kickedGroup(dev, names, use) {
  let kicked = null, used = false;
  try {
    kicked = GpuSea.kick(dev, names);
    while (!programsReady(dev.gl, Object.values(kicked))) yield;
    yield;
    used = true;
    use(kicked);
  } finally {
    if (kicked && !used) for (const p of Object.values(kicked)) retireProgram(dev.gl, p); // (once built: shader-build.js retireProgram)
  }
}
// built and tried as the GPU is first chosen on a card (context.js gpuDecide), apart from the others': one that won't build here is only the near sea lost (the processor draws it). The sea is two passes with a
// time of their own each (the water and the sheet; the clouds' volume), and two programs more are built when first wanted (GpuSea.lazy), so a slow compiler costs the clouds, not the water, and the storm never.
onWarm(function* warmSea(dev) {
  try {
    yield* kickedGroup(dev, SEA_GROUPS.core, (kicked) => {
      const g = new GpuSea(dev, kicked);
      g.warm();
      current = g;
    });
  } catch (e) { current = null; brokeGen = dev.generation; console.warn('The near sea shader would not build here: the processor draws the sea.', e); throw e; }
}, 'sea', { heavy: true, sources: () => seaSources(withDepthProgs(SEA_GROUPS.core)), pairs: (d) => seaPairs(withDepthProgs(SEA_GROUPS.core), d) });
onWarm(function* warmSeaClouds(dev) {
  if (!current || current.gen !== dev.generation) return; // (the water was left on the processor: no clouds' volume for it either)
  yield* kickedGroup(dev, SEA_GROUPS.clouds, (kicked) => {
    current.addClouds(kicked);
    if (!current.cloud3d || !current.cloudL) throw new Error('the clouds\' programs would not build'); // (addClouds keeps the sheet and the old deck where one will not: that is this pass left on the processor)
  });
  // (a card the warm-up builds all at once, a software one standing in, has no use for waiting: the lazy two now, as the old constructor had them)
  if (current.dev.probe && SOFTWARE_GPU.test(current.dev.probe.renderer || '')) for (const name of Object.keys(LAZY)) if (!current[name]) current.buildNow(name);
}, 'sea clouds', { heavy: true, sources: () => seaSources(withDepthProgs(SEA_GROUPS.clouds)), pairs: (d) => {
  // (the soft filter too: addClouds builds it outside the group (buildProgram), and finds it kicked and built here, not built cold with the page waiting on it: round 3, docs/engine/d3d-shaders.md)
  const p = seaPairs(withDepthProgs(SEA_GROUPS.clouds), d);
  if (p.length) p.push([withZLean(TRI_VS, d.zMode), withZLean(SEA_FS_CLOUDL_SOFT, d.zMode)]);
  return p;
} });
