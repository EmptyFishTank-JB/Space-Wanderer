// Water reflections on the card (water-reflect.js says what and why; docs/water-reflect/README.md): the reflected view, drawn once a frame before the main view, and the
// resolve that makes the one texture the water shaders read (water-reflect-glsl.js), bound on its unit before the sea and the lakes are drawn.
//   - THE REFLECTED VIEW: a flight renderer of its own (render-post.js GraphicsRenderer, the same passes as the main view, as the Beetle's aft camera has: card-feed.js) drawn
//     into a GpuFrame of its own (frame.js withFrame) at a fraction of the picture's size, from the eye mirrored under the water. It draws the near world's ground (its rings,
//     rocks, plants and rock shapes) and the models (ships, stations, the floating craft, herds), nothing else: no sky (the water keeps its own), no world's ball, no sea, no
//     lakes, no clouds, no cockpit, no effects. The clip under the water (src/render/gpu/clip-plane.js) is set while it draws and cleared after.
//   - THE RESOLVE: once a frame, just before the first water pass, one full-screen triangle at the reflected view's size: the planar view where it was drawn, the march over
//     the main frame's depth for the rest (RESOLVE_FS). Nothing is read back; the view's picture never leaves the card.
// main.stats.reflect: { ok, ms (the view's processor time), resolveMs, w, h, height (m over the water), planar, ssr, ground, openSea (no ground out of the sea: none drawn), models, uploads, readbacks,
// reused (the last frame's view stood for this one: water-reflect.js REUSE), empty (nothing for the view to draw: none drawn) }, { ok: false, none } with no water in the picture, or null with none this frame.
// Importable in Node: nothing runs on load.
import { gpuDevice, gpuMade, gpuFailed, gpuOk, onWarm } from '../render/gpu/context.js';
import { GpuFrame, withFrame, frameOf } from '../render/gpu/frame.js';
import { build, VS } from '../render/gpu/compose-gl.js';
import { glError } from '../render/gpu/gl-check.js';
import { setClip, clearClip } from '../render/gpu/clip-plane.js';
import { readbackWatch, takeStrays, quiet } from '../render/gpu/readback-watch.js';
import { makeCanvas } from '../render/celestial.js';
import { gfx } from '../render/graphics.js';
import { v3, solid, rotate, relief } from './world3d.js';
import { groundGrids } from './ground.js';
import { reflectPlan, levelOf, viewSize, waterShare, reuseOk, snapOf, localAxes, REUSE } from './water-reflect.js';
import { fovRad } from '../render/fov.js';
import { staticsOf, dryTris } from './gpu-ground.js';
import { gpuSkylight } from './gpu-skylight.js';
import { psUniforms } from './planetshine.js';
import { ringRockPoolReady } from './ring-rock-shapes.js';
import { RESOLVE_FS, REFLECT_UNIT } from './water-reflect-glsl.js';

/** The resolve's input units (no other pass keeps a texture on them; 31 is the frame's upload unit). */
const IN = { uPC: 27, uPZ: 28, uMC: 29, uMZ: 30 };
/** The march's first step (m), at the water's distance 0 (it grows with the distance: RESOLVE_FS). */
const MARCH_D0 = 1.5;

/** The resolve pass: one program, an empty vertex array, its target (made at the view's size), a 1 x 1 texture of nothing reflected. */
export class GpuReflect {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    const p = (this.prog = build(gl, VS, RESOLVE_FS, dev.zMode, 'water reflection'));
    gl.useProgram(p);
    for (const [n, u] of Object.entries(IN)) gl.uniform1i(gl.getUniformLocation(p, n), u);
    this.u = Object.fromEntries(['uV', 'uE', 'uF', 'uR', 'uU', 'uO', 'uQF', 'uQR', 'uQU'].map((n) => [n, gl.getUniformLocation(p, n)]));
    this.vao = gl.createVertexArray();
    this.float = dev.zMode === 'float'; // (a card that renders to float textures: the reflected light above white kept)
    this.tex = null; this.fb = null; this.w = 0; this.h = 0;
    // (nothing reflected: alpha 1, the sky's share whole)
    gl.activeTexture(gl.TEXTURE0 + IN.uPC);
    this.blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  get usable() { return this.fails < 3 && !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** The target made (again) for w x h. */
  target(w, h) {
    if (this.tex && this.w === w && this.h === h) return;
    const gl = this.gl;
    if (this.tex) { gl.deleteTexture(this.tex); gl.deleteFramebuffer(this.fb); }
    gl.activeTexture(gl.TEXTURE0 + IN.uPC);
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    this.levels = 1 + Math.floor(Math.log2(Math.max(w, h))); // (mipmapped: the water's roughness blurs the mirror by reading a coarser level)
    gl.texStorage2D(gl.TEXTURE_2D, this.levels, this.float ? gl.RGBA16F : gl.RGBA8, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); throw new Error('the water reflection\'s target is incomplete'); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.w = w; this.h = h;
  }
  /**
   * The resolve: into the target (w x h), from the planar view's frame V (null: none drawn) and the main frame M as the water finds it. a: the plan (water-reflect.js reflectPlan),
   * view: the main picture's { W, H, focal }; Q: the camera's axes in the water's frame as V was drawn (a.local where it was drawn this frame; the last frame's where it stands for this one).
   */
  resolve(V, M, a, view, w, h, Q = a.local) {
    const gl = this.gl, u = this.u, L = a.local;
    this.target(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.colorMask(true, true, true, true);
    gl.useProgram(this.prog);
    const planar = V && V.slots && V.w === w && V.h === h ? a.planar : 0;
    gl.uniform4f(u.uV, view.W, view.H, view.focal, planar);
    gl.uniform4f(u.uE, a.h, a.Rw, a.ssr && M ? 1 : 0, MARCH_D0);
    gl.uniform4f(u.uF, L.f[0], L.f[1], L.f[2], 0); gl.uniform4f(u.uR, L.r[0], L.r[1], L.r[2], 0); gl.uniform4f(u.uU, L.u[0], L.u[1], L.u[2], 0);
    gl.uniform4f(u.uO, w, h, a.night || 0, 0);
    gl.uniform4f(u.uQF, Q.f[0], Q.f[1], Q.f[2], 0); gl.uniform4f(u.uQR, Q.r[0], Q.r[1], Q.r[2], 0); gl.uniform4f(u.uQU, Q.u[0], Q.u[1], Q.u[2], 0);
    const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };
    bind(IN.uPC, planar ? V.read().color : this.blank); bind(IN.uPZ, planar ? V.read().z : this.blank);
    bind(IN.uMC, M ? M.read().color : this.blank); bind(IN.uMZ, M ? M.read().z : this.blank);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    for (const k of Object.values(IN)) bind(k, null); // (the frames' slots let go: the next pass draws into one of them)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    bind(IN.uPC, this.tex); gl.generateMipmap(gl.TEXTURE_2D); bind(IN.uPC, null); // (the mips: the rough water's blur)
  }
  /** The reflection the water reads, on its unit: the resolve's target, or nothing reflected. */
  bindOut(on) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + REFLECT_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, on && this.tex ? this.tex : this.blank);
  }
  warm() {
    if (!this.u.uV) throw new Error('the water reflection\'s shader has no uniforms');
    const err = glError(this, this.gl, 'warm');
    if (err !== this.gl.NO_ERROR) throw new Error(`WebGL error ${err} building the water reflection's shader`);
  }
  failed(e) { this.error = e && e.message ? e.message : String(e); if (++this.fails >= 3) console.warn('The water reflection failed three times in a row: none until a reload.', e); }
  ok() { this.fails = 0; }
}

let current = null, stand = undefined, brokeGen = -1;
/** The resolve's drawer on the card as it is now (one a card), or null: no card, it is lost, or the shader would not build. Never makes a card itself. */
export function gpuReflect() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuReflect(dev); current.warm(); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The water reflection\'s shader would not build here.', e); return null; }
  }
  return current.usable ? current : null;
}
/** For the tests: a stand-in for the drawer, null for none, undefined for the real one again. */
export function setGpuReflectForTest(s) { stand = s; }

onWarm((dev) => {
  try { const g = new GpuReflect(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The water reflection\'s shader would not build here.', e); throw e; }
}, 'water reflection'); // (one small program: never left out for the warm-up's time)

/** The near ground's world for the reflected view: the main view's own rule (render.js groundBody), from the real eye (the mirrored one is under the water). */
function nearOf(scene, cam) {
  let best = null;
  for (const b of scene.bodies) {
    if (!solid(b) || !b.relief) continue;
    const alt = v3.len(v3.sub(cam.p, b.c)) - b.R;
    if (alt < Math.min(300, b.R * 0.08) && (!best || alt < best.alt)) best = { body: b, alt };
  }
  return best;
}

/** The stations (the scene's, each a place in km) nearer than STATION_KM to the eye: past it a station is under a pixel of the reflected view, drawn as a speck if at all. */
export const STATION_KM = 300;
function stationNear(scene, p) {
  const list = scene.stations || (scene.station ? [scene.station] : []);
  for (const st of list) { const q = st && (st.p || st.c); if (q && v3.len(v3.sub(q, p)) < STATION_KM) return true; }
  return false;
}

/**
 * Whether every ring of the near ground round the real eye eyeP (world km) is open water: no triangle out of the sea (gpu-ground.js dryTris), each ring's statics made already (by the main
 * view's plan; false where any is not, the safe answer: the ground is drawn). post: the frame's, for the look the statics are made for. Reads nothing of a renderer's frame (it is asked
 * before the reflected view has drawn one).
 */
export function openSeaOf(near, eyeP, post) {
  const body = near && near.body;
  if (!body || !body.seas || !body.relief || !eyeP) return false;
  const eyeB = rotate(v3.sub(eyeP, body.c), body.axis, -body.spin), nb = v3.norm(eyeB), P = post || {};
  const k = { body, nearAlt: near.alt, crisp: !!P.crisp, seabed: !!(P.crisp && P.seabed) }; // (what staticsOf's lookup reads: the grid's memo by the height, and the look)
  for (const g of groundGrids(body, nb, Math.max(0.0005, near.alt - relief(body, nb)))) { const S = staticsOf(k, g, false); if (!S || dryTris(S) > 0) return false; }
  return true;
}

const VIEWS = new WeakMap();
/** The reflected view's renderer class for a flight renderer class (made once a class: render-post.js hands its GraphicsRenderer over, so this module needn't import it). */
function viewClass(Base) {
  let C = VIEWS.get(Base);
  if (C) return C;
  C = class ReflectView extends Base {
    constructor() { super(); this.isReflectView = true; this.nearFixed = null; }
    groundBody() { return this.nearFixed; }
    /** No sky: the frame cleared on the card (depth 0, nothing there), so nothing goes up from the processor. */
    drawSky() {
      const F = this.F, R = this.R;
      if (!F) return;
      F.size(R.w, R.h);
      const gl = F.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, F.read().fb);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      F.where = 'gpu'; F.hwValid = false;
    }
    /** The worlds: the near world's ground alone (no ball: the mirrored eye is inside it), where any of it stands out of the sea (open water's rings are all seabed, all clipped away). */
    worlds(o, air, list, near) {
      this.terr = null; this.terrDone = true; this.handK = 1; this.stats.handoff = null; this.gplan = null; this.stats.gpuGround = null; this.stats.groundTris = 0;
      this.stats.openSea = !!(near && near.body === this.waterBody && this.openSea(near, o));
      if (near && near.body === this.waterBody && !this.stats.openSea) this.ground(near, o, air);
    }
    /** Whether every ring round the eye is open water (no triangle out of the sea: gpu-ground.js dryTris), its statics made already (by the main view); false where any is not made yet. */
    openSea(near, o) {
      const body = near.body;
      if (!body.seas || !body.relief) return false;
      // (the answer kept while the real eye stays within half a meter: the rings round it are the same ones)
      const M = this.seaMemo, e = this.eyeP, P = o.post || {}, look = `${!!P.crisp}${!!(P.crisp && P.seabed)}`; // (look: what the rings' statics are made for)
      if (M && e && M.body === body && M.look === look && Math.hypot(e[0] - M.e[0], e[1] - M.e[1], e[2] - M.e[2]) * 1000 < 0.5) return M.v;
      const v = this.openSeaNow(near, o);
      if (e) this.seaMemo = { body, look, e: e.slice(), v };
      return v;
    }
    openSeaNow(near, o) { return openSeaOf(near, this.eyeP || o.cam.p, o.post); }
    /** The sky light: the main view's cube as it keeps it (the surroundings at an eye a few meters off), read with the mirrored axes; never drawn again from here. */
    skylightOf(o) {
      const lv = o.post && o.post.skyLight, G = lv && o.scene && o.cam && this.F ? gpuSkylight() : null;
      this.stats.skylight = null;
      return G && G.ready ? { G, level: lv, r: o.cam.r, u: o.cam.u, f: o.cam.f } : null;
    }
    /** The worlds' light on the models: the main view's of its last frame (psFrom: its psNow, where its eye has moved under half a kilometer since) taken to the mirrored axes; else worked out here. */
    planetshineOf(o) {
      const m = this.psFrom;
      if (!m || !m.F || !(o.post && o.post.planetshine === true) || !o.cam) return super.planetshineOf(o);
      this.stats.planetshine = null;
      return { ecl: m.ecl, U: psUniforms(m.F, o.cam), F: m.F };
    }
    /** The models: each one's level of detail remembered apart from the main view's (src/models/index.js planFor keeps the size it last picked by, by the model's id: the two views, at
     *  two focal lengths, moved each other's memory every frame, near a level's edge the main view's pick with it). */
    lodTag = '~reflect';
    /** The ring's rocks: none near water; and the pool of their shapes is left to the main view to make (a page opened straight into flight makes it a shape a frame). */
    ringRocksPlan(o) { return ringRockPoolReady(0) ? super.ringRocksPlan(o) : null; }
    /** The ground on the card, or none (never the processor's: it would bring the frame back). */
    groundOnCard(c) { return this.groundCard(c) || { tris: 0 }; }
    groundLate() { return true; }
    seaOnCard() { return true; } // (no sea: the water is what reflects)
    lakesOnCard() { return false; }
    cloudsOnCard() { return false; }
    cloudWorld() { return false; }
    underOver() {}
    orbits() {} wells() {} exotic() {} shadows() {} plumes() {} halos() {} beams() {} dust() {} spotlight() {} cockpit() {} splashes() {} speedCues() {}
    propsOnCard() { return false; } cityOnCard() { return false; } cloudFadeOnCard() {} lightsOnCard() { return false; } gradeOnCard() {} gridOnCard() { return false; } alienAir() {}
    /** The frame's end: the layers laid in, the picture kept in the view's own frame (the resolve reads it). */
    compose() {
      const F = this.F;
      if (!F) return;
      this.flushLayers();
      F.size(this.R.w, this.R.h);
      F.upload(this.R);
      this.tailOnCard = true;
    }
  };
  VIEWS.set(Base, C);
  return C;
}

/** The state (one: the reflected view is the main view's, and there is one card). */
const S = { F: null, gen: -1, view: null, ctx: null, plan: null, owner: null, frame: 0, done: -1, ok: false, size: null, last: null, reused: 0, Q: null, tick: 0, eye: null, eyeWas: null, empty: false };

/** For the tools and the tests: a level ('off', 'low', 'high') over the setting's, or undefined for the setting's again. */
export const REFLECT_FORCE = { level: undefined };
/** The level the game asks (the setting, or the address's ?reflect=; REFLECT_FORCE over both). */
export const reflectLevel = () => levelOf(REFLECT_FORCE.level ?? gfx('waterReflect'), REFLECT_FORCE.level ? '' : undefined);

/** An aft camera's frame (o.post.feed): not the main view's, it neither draws nor counts toward the reflected view. */
const P0 = (o) => !!(o && o.post && o.post.feed);
/**
 * Before a flight frame (render-post.js GraphicsRenderer.render, first thing): the reflected view drawn where this frame has water to reflect in. main: the renderer about to draw;
 * Base: its class (GraphicsRenderer); ctx, o, scale: render()'s. Nothing for the reflected view itself, the aft camera's (o.post.feed), a frame not on the card, the setting off.
 */
export function reflectBefore(main, Base, ctx, o, scale) {
  if (main.isReflectView) return;
  main.stats.reflect = null;
  if (!P0(o)) { S.tick++; S.eyeWas = S.eye; S.eye = o && o.cam ? o.cam.p.slice() : null; } // (a main frame: the last view can stand only for the frame right after it, whatever this one does; the eye's last place: psFrom)
  if (S.owner === main) { S.plan = null; S.ok = false; }
  const P = o && o.post;
  if (!P || !P.gpu || !P.frame || P.feed || !P.sea || o.jump) return;
  const level = reflectLevel();
  const a = level ? reflectPlan(o.scene, o.cam, level) : null;
  if (!a || !gpuReflect()) return;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost()) return;
  const cw = ctx && ctx.canvas && ctx.canvas.width, sc = scale ?? (cw && cw > 320 ? Math.round((cw / 320) * 2) / 2 : 1);
  const mainW = Math.round(320 * sc), mainH = Math.round(180 * sc), size = viewSize(mainW, mainH, level);
  // (no water on the picture near enough to show a reflection (the eye looks up, or over land): none this frame, the water's pass reads nothing reflected, as the resolve would have left it)
  const fov = o.fov > 0.3 && o.fov < 2.6 ? o.fov : fovRad();
  if (!(waterShare(a.local, a.h, a.Rw, { W: mainW, H: mainH, focal: mainW / 2 / Math.tan(fov / 2) }) > 0)) { main.stats.reflect = { ok: false, none: 'no water in the picture', ms: 0 }; S.last = null; return; }
  S.owner = main; S.frame++; S.plan = a; S.size = size; S.ok = true; S.Q = null; S.empty = false;
  const st = (main.stats.reflect = { ok: false, ms: 0, resolveMs: 0, w: size.w, h: size.h, height: +a.h.toFixed(2), planar: +a.planar.toFixed(2), ssr: a.ssr, ground: false, models: 0, uploads: 0, readbacks: 0, reused: false });
  if (!(a.planar > 0)) { S.last = null; return; } // (the march alone: nothing to draw ahead)
  if (!S.F || S.gen !== dev.generation) {
    S.F = new GpuFrame(dev.gl, dev.zMode || 'bytes', dev.colorMode || 'ldr'); S.F.gen = dev.generation; S.gen = dev.generation;
    S.view = new (viewClass(Base))(); S.last = null;
  }
  // (half rate: the view drawn last frame stands for this one where nothing in it moved by a pixel (water-reflect.js reuseOk), the camera's turn since taken out by the resolve. Never two frames in a row.)
  const L = S.last;
  if (L && L.tick === S.tick - 1 && S.reused < REUSE.max && L.gen === dev.generation && L.body === a.body && L.w === size.w && L.h === size.h && S.F.slots && reuseOk(L.snap, o.cam, o.models)) {
    S.reused++; S.Q = localAxes(L.snap.cam, a.upW);
    Object.assign(st, { ok: true, reused: true, ground: L.ground, models: L.models });
    return;
  }
  const V = S.view, near = nearOf(o.scene, o.cam);
  V.eyeP = o.cam.p;
  // (nothing for the view to draw: no model, no station near enough to be more than a speck, no ground out of the sea (open water's rings are all seabed, clipped away): an empty view, which
  // the resolve reads as a view with nothing in it (no pixel of it covered), so none is drawn)
  if (!(o.models && o.models.length) && !stationNear(o.scene, o.cam.p) && (!near || near.body !== a.body || V.openSea(near, o))) {
    S.empty = true; S.last = null;
    Object.assign(st, { ok: true, empty: true, openSea: true });
    return;
  }
  S.empty = false;
  if (!S.ctx || S.ctx.canvas.width !== size.w || S.ctx.canvas.height !== size.h) S.ctx = makeCanvas(size.w, size.h).getContext('2d'); // (drawn on only where the card is lost under the view)
  V.nearFixed = near; V.waterBody = a.body; V.eyeP = o.cam.p;
  V.psFrom = S.eyeWas && v3.len(v3.sub(S.eyeWas, o.cam.p)) < 0.5 ? main.psNow : null; // (the main view's planetshine of its last frame, where its eye has not jumped since)
  const om = {
    ...o, cam: a.mirror, cockpit: null, spots: null, props: null, rocks: null, orbits: false, speedCues: null, cover: null, nightVision: false, jump: null, track: o.track,
    post: { ...P, feed: true, reflectView: true, fx: null, quant: null, dof: 0, shafts: false, tone: 'off', fog: false },
  };
  const before = takeStrays(), t0 = performance.now();
  setClip(a.clipGround, a.clipModels);
  try {
    withFrame(dev, S.F, () => V.render(S.ctx, om, sc * level.scale));
    const g = V.stats.gpuFrame;
    S.ok = !!(g && g.tail && !g.lost && S.F.slots && S.F.w === size.w && S.F.h === size.h);
    Object.assign(st, { ok: S.ok, ground: !!(V.stats.gpuGround && V.stats.gpuGround.ok), openSea: !!V.stats.openSea, models: V.stats.gpuScene ? V.stats.gpuScene.instances || 0 : 0, uploads: g ? g.uploads : 0, readbacks: g ? g.readbacks : 0 });
    S.reused = 0;
    S.last = S.ok ? { tick: S.tick, snap: snapOf(o.cam, o.models), gen: dev.generation, body: a.body, w: size.w, h: size.h, ground: st.ground, models: st.models } : null;
  } catch (e) {
    S.ok = false; S.last = null; gpuFailed(e); console.warn('The water reflection\'s view failed.', e);
  } finally {
    clearClip();
    // (the readbacks counted outside any frame before it, and its own, handed back to the counts the main frame takes: none hidden)
    const mine = V.stats.gpuFrame && V.stats.gpuFrame.strays;
    for (const s of [before, mine]) if (s) for (const k of Object.keys(s)) if (typeof s[k] === 'number' && typeof readbackWatch[k] === 'number') readbackWatch[k] += s[k];
    st.ms = +(performance.now() - t0).toFixed(2);
  }
}

/**
 * Before a water pass of the main frame (render-post.js seaOnCard, lakesOnCard): the resolve made once this frame (the main frame F as it is, the processor's raster R sent up
 * first if it drew since), and the reflection bound on its unit; where this frame has none, nothing reflected bound there instead.
 */
export function reflectBind(main, R, F) {
  const G = gpuReflect();
  if (!G) return false;
  const a = S.owner === main && S.ok ? S.plan : null;
  if (!a || !F) { G.bindOut(false); return false; }
  if (S.done !== S.frame) {
    S.done = S.frame;
    const t0 = performance.now();
    try {
      F.size(R.w, R.h);
      F.upload(R); // (the march reads the frame as the water finds it: what the processor drew since sent up, as the water's own pass would)
      const V = a.planar > 0 && S.F && S.F.slots && !S.empty ? S.F : null;
      G.resolve(V, a.ssr ? F : null, a, { W: R.w, H: R.h, focal: R.focal }, S.size.w, S.size.h, S.Q || a.local);
      G.ok(); gpuOk();
    } catch (e) { G.failed(e); S.ok = false; G.bindOut(false); return false; }
    if (main.stats.reflect) main.stats.reflect.resolveMs = +(performance.now() - t0).toFixed(2);
  }
  G.bindOut(true);
  return true;
}

/** For the tools: the reflected view's frame and the plan of the last frame (null where none). */
export const reflectState = () => ({ F: S.F, plan: S.plan, ok: S.ok, size: S.size, view: S.view, frameOf: () => (S.F ? S.F : frameOf(gpuDevice())) });
/**
 * For the tools' pictures only (a readback, counted as a capture): the reflected view's picture and the resolve's, RGBA8 rows top down: { w, h, view, out } (out's alpha: the sky's share),
 * or null where none was drawn.
 */
export function reflectCapture() {
  const G = gpuReflect();
  if (!G || !G.tex || !S.size) return null;
  const gl = G.gl, { w, h } = S.size, out = new Uint8Array(w * h * 4);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, G.fb);
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
  quiet(() => { // (a capture for the tools, never part of a frame: the watch's strays leave it out, as frame.js capture)
    if (G.float) { const f = new Float32Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, f); for (let i = 0; i < f.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(f[i] * 255))); }
    else gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
  });
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  const view = S.F && S.F.slots && S.F.w === w && S.F.h === h ? S.F.capture() : null;
  return { w, h, view: view ? Array.from(view) : null, out: Array.from(out) };
}
