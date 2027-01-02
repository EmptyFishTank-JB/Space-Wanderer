// The flight renderer with the graphics settings applied (src/render/graphics.js; each frame's options carry them as
// o.post, made in src/ui/pilot.js): the ships' shadows and the ground's close detail skipped when they're off, and
// the depth effects (src/render/post.js) run over the frame before it goes on the canvas: the air's haze over the
// ships and ports in it, light shafts round the star, and the chase camera's depth of field. Without o.post (the
// rover's rear view, say) it draws exactly as SpaceRenderer does. With RENDERER on GPU (o.post.gpu), the worlds the
// graphics card can draw are drawn there (gpu-worlds.js), the same pixels, the rest here as ever. Kept apart from
// render.js, which stays the drawing.
import { onSystemLeft } from '../render/resource-life.js';
import { gpuFlora } from './gpu-flora.js';
import { growsFlora } from './flora.js';
import { SpaceRenderer, skyPoints, atmoOf, inClouds, coronaOf, airDepth } from './render.js';
import { Raster, pack } from '../walk/raster.js';
import { makeCanvas } from '../render/celestial.js';
import { solid, groundUnder, bedDepthM } from './world3d.js';
import { gpuMade, gpuDevice, gpuFailed, frameState, gpuNearCloudWanted, gpuCloud3dSteps, gpuCloudShadow } from '../render/gpu/context.js';
import { frameOf } from '../render/gpu/frame.js';
import { gpuCompose, BlendList } from '../render/gpu/compose-gl.js';
import { toneUniform } from '../render/tone.js';
import { gpuPost } from '../render/gpu/post-gl.js';
import { gpuTaa } from '../render/gpu/taa-gl.js';
import { TAA_TUNE, jitterAt, jitterCam, motionList, packMotion, resolveMats, historyOk, spunFrame } from '../render/taa.js';
import { fovRad } from '../render/fov.js';
import { stationFrame } from './world3d.js';
import { W as TAA_W0 } from '../render/gfx.js';
import { drawDevice } from '../render/gpu/device-canvas.js';
import { bloomOptions, bloomHdrOptions, SHARPEN_OPTIONS } from '../render/picture-fx.js';
import { HDR_LOOK, glareOptions } from '../render/hdr-look.js';
import { gradeTarget, gradeUniform, GRADE_MIX, GRADE_STRENGTH } from '../render/grade.js';
import { eyeDtNow } from './grade-end.js';
import { gradeState } from './grade-context.js';
import { v3, fromBody } from './world3d.js';
import { fogPass, shaftsPass, dofPass } from '../render/post.js';
import { planRun, starIz, worthSending } from './gpu-worlds.js';
import { gpuWorlds } from './gpu-worlds-draw.js';
import { gpuHole } from './gpu-hole-draw.js';
import { planHole } from './gpu-hole.js';
import { planGiant } from './gpu-giant.js';
import { gpuGiant } from './gpu-giant-draw.js';
import { gpuAir } from './gpu-air-draw.js';
import { canMarchAir, boltSegments, packAirLight, packWisps } from './gpu-air.js';
import { packFlashes } from './lightning3d.js';
import { packTles } from './tle3d.js';
import { drawFlashes } from './gpu-lightning-draw.js';
import { planRing } from './gpu-rings.js';
import { GiantAir } from './haze.js';
import { gpuRings } from './gpu-rings-draw.js';
import { planScene, worthSending as sceneWorth, ModelStore, MODE } from './gpu-models.js';
import { gpuLast } from './gpu-last-draw.js';
import { gpuJump } from './gpu-jump-draw.js';
import { jumpUniforms } from './gpu-jump.js';
import { herdInstances } from './gpu-herds.js';
import { wildAnimals, wildFliers, wildSpeciesOf, WILD } from './wild-herds.js'; // (a generated world's animals on the card: fauna, docs/fauna/README.md)
import { herdSpeciesOf, fliersOf } from './herds.js';
import { wantFauna, warmFauna } from '../fauna/herd-warm.js';
import { PointList, herdBeasts, cockpitSet, cockpitInstances, RecCtx, cabOps, lastOn } from './gpu-last.js';
import { gpuModels } from './gpu-models-draw.js';
import { takeStrays, strayReadbacks, noteReadback, cpuContext } from '../render/gpu/readback-watch.js';
import { warmBeetle } from './beetle-warm.js';
import { shipModel } from '../render/hull3d.js';
import { stationMesh, skiffMesh, beetleMesh, npcMesh, baseMesh, settlerMesh, canisterMesh, markerMesh, shipTypeMesh } from './models.js';
import { bastionMesh } from './bastion.js';
import { satelliteMesh } from './poi.js';
import { charonMesh } from './charon.js';
import { AERO_KINDS } from './aerostat.js';
import { faunaMesh } from './fauna.js';
/** The mesh makers the card's scene reads (render.js model() chooses among the same). */
const MESHES = { faunaMesh, shipModel, stationMesh, skiffMesh, beetleMesh, npcMesh, baseMesh, bastionMesh, satelliteMesh, charonMesh, AERO_KINDS, settlerMesh, canisterMesh, markerMesh, shipTypeMesh };
import { planOcean, canDrawOcean } from './gpu-ocean.js';
import { gpuSky, staticSky, skyPoint } from './gpu-sky.js';
import { gpuOcean } from './gpu-ocean-draw.js';
import { canDrawSea, seaTakesFrame } from './gpu-sea.js';
import { splashesOf, splashPuffs } from './splash.js';
import { toWorld } from './craft.js';
import { hasCloud, climateOf } from './gpu-cloud3d.js';
import { gpuAlienAir, alienAirOf, alienAirPlan } from './gpu-alien-air.js';
import { cloudOffOf } from './weather.js';
import { groundWeather, wxUniforms, wxActive, KIND as WX_KIND } from './wx-here.js';
import { setFrameWx, setGlassWx, glassWxNow } from './gpu-wx-ground-glsl.js';
import { gpuPrecip, precipFrame } from './gpu-precip.js';
import { windHere } from './flora.js';
import { heightAt } from './terrain-sample.js';
import { toBody } from './world3d.js';
import { gpuSea } from './gpu-sea-draw.js';
import { FxList } from './gpu-fx.js';
import { OverlayList, OV } from './gpu-overlays.js';
import { gpuOverlays } from './gpu-overlays-draw.js';
import { cloudShadeField, CloudShadeCache } from './gpu-clouds.js';
import { CLOUD_NODES, CLOUD_NODES_H } from './gpu-clouds.js';
import { gpuFx } from './gpu-fx-draw.js';
import { gpuProps } from './gpu-props-draw.js';
import { gpuCity } from './gpu-city-draw.js';
import { gpuCityLife } from './gpu-city-life-draw.js';
import { gpuStreet } from './gpu-street-draw.js';
import { busObstacles } from '../city/streets.js';
import { lifeOf } from '../city/life.js';
import { getConditionsOverride } from '../city/conditions.js';
import { cityHand, worldLights, cloudCoverOf, cityConditionsAt } from '../city/site.js';
import { gpuLights } from './gpu-lights-draw.js';
import { packSites, MAX_SITES } from '../city/lights.js';
import { paletteOf } from '../city/palette.js';
import { strHash } from '../render/gfx.js';
import { planProps } from './trackside.js';
import { planGround, canDrawGround, nearestLamps, MAX_LAMPS, staticsAhead } from './gpu-ground.js';
import { gpuGround } from './gpu-ground-draw.js';
import { gpuUnder } from './gpu-under-draw.js';
import { planUnder, UNDER_FLOATS, underwaterView } from './gpu-under.js';
import { gpuLakes } from './gpu-lakes-draw.js';
import { gpuGrid } from './gpu-grid-draw.js';
import { planGrid, GRID_FLOATS } from './gpu-grid.js';
import { planLakes, LAKES_FLOATS } from './gpu-lakes.js';
import { skyOf, rimOf, CLOUD_C } from '../render/celestial.js';
import { lookOfAny } from '../render/looks.js';
import { seaKOf } from './sea.js';
import { groundGrids, groundGridsAhead, finestKey } from './ground.js';
import { rotate, relief, standOf } from './world3d.js';
import { typePalette, bodyTexture } from '../render/celestial.js';
import { textureReady, airK, TEX_W, TEX_H, ringGeom, ringProfile } from '../render/celestial.js';
import { planetshineFrame, psUniforms, colorGrid, flatGrid, PS, albedoOf } from './planetshine.js';
import { SKY, skyScene, skyChanged } from './skylight.js';
import { gpuSkylight } from './gpu-skylight.js';
import { setSeaLook, seaLookFrame, moonOf } from './sea-look.js';
import { mul } from '../render/gfx.js';
import { terrainWanted, terrainFarWanted, terrainBody, terrainParamsOf, selectPatches, maxLevel, coverAt, TAU } from './gpu-terrain.js';
import { gpuTerrain, lightFlags } from './gpu-terrain-draw.js';
import { versionOf, TERRAIN_V3 } from './terrain-version.js';
import { handoffK, handoffFadeWanted, handoffForced } from './handoff-fade.js';
import { boundKm } from './geology.js';
import { heightSmooth3, finestSpacingM } from './terrain3.js';
/** How far version 3's ground may stand off a patch's one height sample, as a share of the patch's edge (gpu-terrain.js patchMeta). */
const V3_SLOPE = { split: 0.3, cull: 0.3 }, V3_SLOPE_RIV = { ...V3_SLOPE, own: true }; // (a world with rivers: every patch's middle at its own scale, gpu-terrain.js patchMeta)
import { hazeBeta } from './sea-draw.js';
import { dustOf } from '../render/scatter.js';
import { noteCardPicture, forgetCardPicture } from '../render/gpu/card-picture.js';
import { reflectBefore, reflectBind } from './water-reflect-view.js';
import { gpuRingRocks, RING_ROCKS } from './gpu-ring-rocks-draw.js';
/** For the tools (tools/ring-rocks-shots.mjs): extra(cam, focal) rows laid in with the field's (a catalog of shapes and materials up close), field false: the field left out. */
export const RING_ROCKS_DEBUG = { extra: null, field: true };
import { frameNumbers } from './gpu-ring-rocks.js';
import { ringFieldAt } from './rings.js';
import { fieldOf, planField, lodPlanR, structTint } from './ring-field.js';
import { ringRockPoolReady, poolSteps, SHAPES } from './ring-rock-shapes.js';
import { rockLook, MAT } from './ring-matter.js';
import { cardGeom } from './ring-structure.js';
import { ringBandAt as ringBandAtR } from '../render/celestial.js';

/** How many ships in gravitational cruise a frame lays on the card as streaks (each a canvas of its own, made when first needed and kept, tested against the depth at its head): more, the processor's end. Stage 5c raised it from 4: a canvas is the picture's size, one upload each. */
const STREAKS_MAX = 12;
/** Thrown inside a frame when the card is lost under it: render() draws the frame again on the processor. */
const FRAME_LOST = new Error('the GPU frame was lost');

const smoothDay = (el) => { const t = Math.min(1, Math.max(0, (el + 0.06) / 0.28)); return t * t * (3 - 2 * t); };
/** The weather forced for the pictures and the checks (?wx=..., window.__wx): the state's fields over the weather's own, or null. */
const WX_FORCED = {
  clear: { rain: 0, snow: 0, fall: 0, wet: 0, puddle: 0, snowCover: 0, snowCm: 0, overcast: 0 },
  rain: { rain: 0.65, snow: 0, fall: 0.65, wet: 0.85, puddle: 0.45, snowCover: 0, snowCm: 0, overcast: 0.9 },
  storm: { rain: 1, snow: 0, fall: 1, wet: 1, puddle: 0.8, snowCover: 0, snowCm: 0, overcast: 1 },
  snow: { rain: 0, snow: 0.8, fall: 0.8, wet: 0, puddle: 0, snowCover: 0.7, snowCm: 1.8, overcast: 0.9 },
  wet: { rain: 0, snow: 0, fall: 0, wet: 0.8, puddle: 0.6, snowCover: 0, snowCm: 0, overcast: 0.15 },
};
function wxForced(search) {
  const w = typeof window !== 'undefined' ? window.__wx : null;
  if (w && typeof w === 'object') return { ...WX_FORCED.clear, ...w };
  const m = /[?&]wx=([a-z]+)/.exec(search || '');
  return m && WX_FORCED[m[1]] ? WX_FORCED[m[1]] : null;
}
/** A frame's lamps under the water (o.underLamps: [{ p, d (km and unit ways in the world's frame, p from the eye), range (m), cone (rad), color, k }], docs/oceans/rework/README.md) into the body's frame in meters (gpu-under.js planUnder). */
function underLampsB(L, body) {
  if (!L || !L.length) return null;
  return L.map((l) => ({ ...l, p: toBody(body, v3.mul(l.p, 1000)), d: toBody(body, l.d) }));
}
/** Whether the ships' shadows take the card's effects pass (which draws them over the card's sea too): in a race's effects (fxOn), and over the card's sea whenever the pass is there (unless the checks leave the shadows out). */
export const shadowsByFx = (fxOn, cardSea, fxPass, skip = null) => !!(fxOn || (cardSea && fxPass && !(skip && skip.includes('shadows'))));
/** The near rings made ahead of the eye: for where it will be this many seconds on, this many ms of a frame (groundAhead). */
export const AHEAD_S = 0.5, AHEAD_MS = 1.2;
export class GraphicsRenderer extends SpaceRenderer {
  constructor() {
    super();
    this.scratch = {};
    this.F = null; this.G = null; this.syncs = []; // the GPU frame in use this frame (frame.js), and with it the composing passes (compose-gl.js)
    this.lay = null; this.BL = null; this.inLayer = false;
    this.leftovers = {}; // (the flight frame's leftovers on the card this frame, by name: stage 5c)
    this.fxHold = false; this.airFog = null; // (in a giant's air: the particles held until its pass, then its fog map: airLay)
  }

  // ───────── the one GPU frame ─────────
  /**
   * With o.post.frame (the game sets it with RENDERER on GPU and the card able to run the frame), every pass of the card draws
   * into ONE frame (src/render/gpu/frame.js) and nothing comes back to the processor unless it must. The processor's drawers
   * that still draw after a pass either bring the frame back first (cpuSync: the ground, the shadows, a giant's air, the
   * lights: rare, counted) or, where what they draw can be laid on by depth, draw into a layer of their own (inOpaque: the
   * creatures, the far ships' points of light, the cockpit, the rocks; inBlend: the orbit lines, the thrusters' glow, beams and
   * dust), laid into the frame on the card once (flushLayers). The frame's end is the card's too (gpuTail): the layers, the
   * canvas overlays (glare, flashes), the camera's shake, the palette and dither, and the picture put on the page's canvas by one
   * drawImage; nothing is read back. A frame whose settings want the processor's effects (the haze, the light shafts, the depth
   * of field) is read back once at its end, and those run as ever; a card lost under a frame has it drawn again on the processor.
   * stats.gpuFrame: the frame's trips { uploads, readbacks, readPixels, passes }, and whether its end was the card's (tail).
   */
  frameFor(o) {
    const P = o.post;
    if (!P || !P.gpu || !P.frame || !gpuMade()) return null;
    const dev = gpuDevice();
    if (!dev || dev.lost || dev.gl.isContextLost()) return null;
    const C = gpuCompose();
    return C ? { F: frameOf(dev), C, dev, X: gpuPost() } : null; // (X: the post effects' passes, null where the card can't run them: the processor does them)
  }
  render(ctx, o, scale = null) {
    reflectBefore(this, GraphicsRenderer, ctx, o, scale); // (water reflections: the reflected view drawn ahead of the frame, water-reflect-view.js)
    const G = this.frameFor(o);
    forgetCardPicture(); // (the frame is drawn on again)
    this.herdPend = null; this.herdArgs = null; this.herdSink = null; this.cockpitDone = false; this.cabinDrawn = false; this.PT = null; // (GPU stage 5g: what the last frame left; a frame the processor draws itself has none of it)
    if (!G) { this.stats.gpuFrame = null; this.taaNow = null; return super.render(ctx, o, scale); }
    const o0 = o;
    o = this.taaBegin(ctx, o, G); // (TAA this frame: the camera turned by its sub-pixel jitter, every pass alike: src/render/taa.js)
    const F = G.F;
    this.G = G; this.F = F; this.stats.gpuFrame = null; this.tailOnCard = false; this.syncs = []; this.fxLast = null;
    this.snapOn = false; if (G.X) G.X.dropSnapshot(); // (the worlds' depth is kept on the card: lensFor)
    this.leftovers = {}; // (the flight frame's leftovers (stage 5c) that went to the card this frame, by name: belt, lights, jets, creatures, faded)
    this.layerMs = 0; this.inTimed = false; this.ovStats = null; this.OV = null; // (the processor's own time drawing and recording into the layers this frame: opaque, blend, particles; stats.gpuFrame.layerMs)
    this.airCard = null; // (a giant's air marched on the card this frame, stage 5d: airMarch)
    this.fxHold = false; this.airFog = null; this.stats.airFog = null; // (in a giant's air on the card: the particle list held back until the air is laid, then laid in with the air's fog map: airLay, docs/air-occlusion/README.md)
    F.deferred = true; F.poisoned = false; F.where = 'cpu'; F.resetCounts();
    this.wxFrame(o); // (the weather at the eye, for the ground's passes and the rain: unified terrain stage 4)
    this.seaLookOn(o); // (the card's sea look: the weather's murk on its haze, the moon's glitter: sea-look.js)
    let lost = false;
    try { super.render(ctx, o, scale); lost = F.poisoned; } catch (e) {
      if (e !== FRAME_LOST && !F.poisoned) throw e;
      lost = true;
    } finally {
      F.deferred = false; this.G = null; this.F = null; this.BL = null; this.inLayer = false; F.where = 'cpu'; this.snapOn = false; this.fxHold = false; this.airFog = null;
      setFrameWx(null); setGlassWx(null); // (the weather is this frame's: a frame the processor draws has none)
      this.stats.gpuFrame = { ...F.counts, pictures: F.pictures || 0, sentPictures: F.pictureNames ? [...F.pictureNames] : [], tail: !!this.tailOnCard, lost, syncs: this.syncs, leftovers: this.leftovers, layerMs: +this.layerMs.toFixed(3), overlays: this.ovStats || null, fx: this.fxLast || null };
      // (what came back from the card, or waited for it, that the frame's own trips don't count: anyone's readPixels, a buffer read, a sync, the card's picture copied
      // into a processor canvas, since the last frame's end (the app's own steps after the flight's frame land in the next): readback-watch.js. Each is a readback here too.)
      const S = takeStrays(), gf = this.stats.gpuFrame;
      gf.readbacks += strayReadbacks(S); gf.readPixels += S.readPixels; gf.waits = S.waits; gf.glErrors = S.glErrors; gf.strays = S;
    }
    // (the card lost under the frame: the same frame drawn again on the processor, as it would have been)
    if (lost) { this.dropLayers(); this.cockpitDone = false; this.herdPend = null; this.herdSink = null; this.PT = null; this.cabinDrawn = false; this.taaNow = null; this.taaPrev = null; super.render(ctx, { ...o0, post: { ...o0.post, gpu: false, frame: false } }, scale); }
  }
  /**
   * The last frame's picture as RGBA8 bytes (rows top to bottom, the picture's size), read back from the card because somebody asked: a
   * screenshot, the parity page, the benchmark's checks. Only the frame whose end was the card's has it there (stats.gpuFrame.tail); null
   * otherwise (the processor's raster is the picture: this.R.bytes) or where the card is lost. Counted apart from the frame's own readbacks.
   */
  capture() {
    if (!this.stats.gpuFrame || !this.stats.gpuFrame.tail || !gpuMade()) return null;
    const dev = gpuDevice();
    if (!dev || dev.lost) return null;
    // (a float frame's picture is shown from the byte frame it ended into: post-gl.js boundary)
    const F = frameOf(dev);
    return F.colorMode === 'hdr' && this.shown ? this.shown.capture() : F.capture();
  }
  /** The frame is about to be drawn on by the processor: everything the card holds comes back (once), the layers with it, and the raster is the newest. */
  cpuSync(why = 'cpu') {
    const F = this.F;
    if (!F || this.inLayer) return;
    if (F.where === 'gpu') this.syncs.push(why); // (what brought the frame back, for the report: stats.gpuFrame.syncs)
    if (!F.needCpu(this.R)) throw FRAME_LOST;
    this.mergeLayers();
  }
  /** The layers of this raster's size (made once, kept). */
  layers() {
    const R = this.R;
    if (!this.lay || this.lay.R !== R) this.lay = { R, op: new Raster(R.w, R.h, R.focal, R.scale), bl: new BlendList(), fx: new FxList(), pt: new PointList(), dirty: false, fd: null, fdDirty: false };
    this.lay.op.focal = R.focal; // (the lens may have changed since: the speeder's field of view)
    return this.lay;
  }
  dropLayers() { this.lay = null; }
  /** What fn draws goes into the opaque layer (a Raster of its own, in the same view), laid in by depth on the card later. */
  inOpaque(fn) {
    if (!this.F || this.inLayer) return fn();
    const lay = this.layers(), main = this.R, L = lay.op;
    L.look(main.at, main.f, main.r, main.u);
    this.R = L; this.inLayer = true; lay.dirty = true;
    try { return this.timed(fn); } finally { this.R = main; this.inLayer = false; }
  }
  /** fn's time added to the layers' (stats.gpuFrame.layerMs: the processor's own work recording or drawing what the card lays in), the outermost layer's only. */
  timed(fn) {
    if (this.inTimed) return fn();
    this.inTimed = true;
    const t0 = performance.now();
    try { return fn(); } finally { this.inTimed = false; this.layerMs += performance.now() - t0; }
  }
  /** What fn blends goes into the blend layer, laid in on the card later. */
  inBlend(fn) {
    if (!this.F) return fn();
    const lay = this.layers();
    this.BL = lay.bl;
    try { return this.timed(fn); } finally { this.BL = null; }
  }
  /** A card trouble: counted; the frame comes back to the processor (a lost card has nothing to give: render() draws the frame again). */
  gpuProblem(e) {
    gpuFailed(e);
    if (!this.F.recover(this.R)) throw FRAME_LOST;
    this.mergeLayers();
  }
  /** The layers laid into the frame on the card (the raster up first if the processor drew since): opaque, then blended. */
  flushLayers() {
    const F = this.F, lay = this.lay, fxWait = this.fxHold; // (fxWait: in a giant's air on the card, the particles wait for the air's pass: airLay)
    if (!F || !lay || (!lay.dirty && !lay.fdDirty && lay.bl.empty && (!lay.fx || lay.fx.empty || fxWait) && (!lay.pt || lay.pt.empty)) || this.inLayer) return;
    try {
      F.size(this.R.w, this.R.h);
      F.upload(this.R);
      if (lay.dirty) {
        const rows = this.G.C.opaque(F, lay.op);
        if (rows) { lay.op.color.fill(0, rows[0] * lay.R.w, (rows[1] + 1) * lay.R.w); lay.op.depth.fill(0, rows[0] * lay.R.w, (rows[1] + 1) * lay.R.w); }
        lay.dirty = false;
      }
      if (lay.fdDirty) {
        const rows = this.G.C.fade(F, lay.fd);
        if (rows) { lay.fd.color.fill(0, rows[0] * lay.R.w, (rows[1] + 1) * lay.R.w); lay.fd.depth.fill(0, rows[0] * lay.R.w, (rows[1] + 1) * lay.R.w); }
        lay.fdDirty = false;
      }
      if (lay.pt && !lay.pt.empty) {
        // (the specks, the far points and a creature's smudge, GPU stage 5g: places in the world, projected and laid in by depth by the card; where it fails the same points are made as the processor's blends and opaque pixels)
        const D = gpuLast(), n = lay.pt.n, kinds = lay.pt.kinds();
        if (D && D.points(lay.pt)) { this.leftovers.points = (this.leftovers.points || 0) + n; const K = this.leftovers.pointKinds || (this.leftovers.pointKinds = { mix: 0, dot: 0, smudge: 0 }); for (const k of Object.keys(kinds)) K[k] += kinds[k]; }
        else { lay.pt.toLayers(lay.op, lay.bl); lay.dirty = true; const rows = this.G.C.opaque(F, lay.op); if (rows) { lay.op.color.fill(0, rows[0] * lay.R.w, (rows[1] + 1) * lay.R.w); lay.op.depth.fill(0, rows[0] * lay.R.w, (rows[1] + 1) * lay.R.w); } lay.dirty = false; }
        lay.pt.clear();
      }
      if (!lay.bl.empty) { this.G.C.blendList(F, lay.bl); lay.bl.clear(); }
      if (lay.fx && !lay.fx.empty && !fxWait) {
        // (the particles, projected and added by the card from the camera's axes: gpu-fx-draw.js; where it fails the same ones are laid in on the processor. In a giant's air, after its pass, each dimmed
        // by the air before it from the air's fog map: airLay)
        lay.fx.air = this.airFog || null;
        const D = gpuFx(), ok = D && D.particles(lay.fx);
        if (ok) { const L = D.last, A = this.fxLast || { rings: 0, discs: 0, lines: 0, draws: 0, bytes: 0, smoke: 0, smokeBytes: 0 }; this.fxLast = { rings: A.rings + L.rings, discs: A.discs + L.discs, lines: A.lines + L.lines, draws: A.draws + L.draws, bytes: A.bytes + L.bytes, smoke: A.smoke + L.smoke, smokeBytes: A.smokeBytes + L.smokeBytes }; } else this.fxLast = null; // (a frame's sum over its flushes)
        if (!ok) { lay.fx.toBlend(lay.bl); this.G.C.blendList(F, lay.bl); lay.bl.clear(); }
        lay.fx.clear();
      }
    } catch (e) { this.gpuProblem(e); }
  }
  /** The layers laid into the raster by the processor (it holds the newest pixels): the same depth tests, the same maps. */
  mergeLayers() {
    const lay = this.lay;
    if (!lay) return;
    const R = lay.R, rc = R.color, rd = R.depth;
    if (lay.pt && !lay.pt.empty) { lay.pt.toLayers(lay.op, lay.bl); lay.pt.clear(); lay.dirty = true; } // (the points the card has not laid in: the processor's own pixels and blends)
    if (lay.dirty) {
      const L = lay.op, lc = L.color, ld = L.depth;
      for (let k = 0, n = lc.length; k < n; k++) {
        const c = lc[k], z = ld[k];
        if (c === 0 && z === 0) continue;
        if (z > 0) { if (z > rd[k]) { rc[k] = c; rd[k] = z; } } else { const p = rc[k]; rc[k] = (p & 0xff000000) | (Math.min(255, (p & 255) + (c & 255))) | (Math.min(255, ((p >>> 8) & 255) + ((c >>> 8) & 255)) << 8) | (Math.min(255, ((p >>> 16) & 255) + ((c >>> 16) & 255)) << 16); }
      }
      lc.fill(0); ld.fill(0); lay.dirty = false;
    }
    if (lay.fx && !lay.fx.empty) { lay.fx.toBlend(lay.bl); lay.fx.clear(); }
    if (lay.fdDirty) {
      // (the faded creatures: nearer than what's there, the pixel toward theirs by the share in the alpha byte; the depth stays: render-post.js faded)
      const L = lay.fd, lc = L.color, ld = L.depth;
      for (let k = 0, n = lc.length; k < n; k++) {
        const c = lc[k], z = ld[k], a = c >>> 24;
        if (z <= 0 || a === 0) continue;
        if (z > rd[k]) { const p = rc[k], t = a / 255; rc[k] = pack([(p & 255) + ((c & 255) - (p & 255)) * t, ((p >>> 8) & 255) + (((c >>> 8) & 255) - ((p >>> 8) & 255)) * t, ((p >>> 16) & 255) + (((c >>> 16) & 255) - ((p >>> 16) & 255)) * t]); }
      }
      lc.fill(0); ld.fill(0); lay.fdDirty = false;
    }
    if (!lay.bl.empty) { lay.bl.replay(R); lay.bl.clear(); }
  }
  /**
   * A ship in gravitational cruise, for the card's frame (render.js overlays calls it in place of drawing the streak on the lite canvas): its streak drawn on a canvas
   * of its own, with the pixel at its head and the depth there noted (`at`), so the card lays it on only where nothing nearer stands at that pixel: the
   * test the processor makes from the raster, made from the frame.
   */
  streakLayer(o, sh) {
    if (this.OV && this.streak(null, o, sh, null, this.OV) !== null) return; // (the card's: one record, drawn there from the world; null: bent by a black hole's lens, drawn on a canvas below)
    const O = this.ov, i = this.streakN++;
    const mk = () => { const canvas = makeCanvas(O.w, O.h); return { canvas, ctx: canvas.getContext('2d') }; };
    const L = (O.streaks ||= [])[i] || (O.streaks[i] = mk()), c = L.ctx, at = { x: -1, y: -1, iz: 0 };
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, O.w, O.h); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    if (this.streak(c, o, sh, at)) this.streaksOn.push({ canvas: L.canvas, at: at.x >= 0 ? at : null });
  }
  /** The three canvases the 2D overlays are drawn on (the picture's size), cleared. */
  overlayCanvases(w, h) {
    let O = this.ov;
    if (!O || O.w !== w || O.h !== h) {
      const mk = () => { const canvas = makeCanvas(w, h); return { canvas, ctx: canvas.getContext('2d') }; };
      O = this.ov = { w, h, lite: mk(), tint: mk(), glare: mk() };
    }
    for (const k of ['lite', 'tint', 'glare']) { const c = O[k].ctx; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }
    return O;
  }
  /**
   * The frame's end on the card, nothing read back: the layers, the haze, light shafts and depth of field (render-post's post(), as passes of
   * the card: post-gl.js), night vision, the picture moved by the camera's shake, the overlays, then the picture's own effects where the app
   * asked for them (o.post.fx: the SSAA downsample into a frame of the render scale's size, bloom, FXAA, sharpening, in the order the app has
   * them), the palette and dither last, and the result on the page's canvas (ctx) by one drawImage. Throws on a card trouble.
   * A float frame (frame.js colorMode 'hdr') ends differently: the SSAA average, bloom on linear light, then the tone pass into a byte frame
   * (post-gl.js boundary), and FXAA, sharpening, motion blur and the palette on that. A byte frame keeps the order it has always had.
   */
  gpuTail(ctx, o, air) {
    const { F, C, X } = this.G, R = this.R, P = o.post, fx = X && P.fx ? P.fx : null;
    this.fxHold = false; // (nothing held past the frame's end, whatever happened to the air's pass)
    this.flushLayers();
    F.size(R.w, R.h); // (a frame with no pass of the card in it: the frame is as big as the picture still)
    F.upload(R);
    this.precipOnCard(o); // (the rain and snow round the eye, by depth, before the cab; the water on a cockpit's glass: gpu-precip.js)
    this.jumpOnCard(o); // (Continuum's jump: the trip's sky, under the cab: gpu-jump-draw.js)
    this.cabOnCard(o); // (the cab, the visor and the struts, inside the frame: GPU stage 5g)
    if (X) this.postOnCard(X, F, o, air);
    // (with TAA the night vision's grain and the camera's shake go on after the resolve: neither is in the world, so neither may be carried over from the frames before)
    const taaOn = !!(this.taaNow && X && fx && fx.taa);
    if (o.nightVision && !taaOn) X.nightVision(F, o.t);
    const [jx, jy] = this.shakeOf(o);
    if ((jx || jy) && !taaOn) C.shift(F, jx, jy);
    const O = this.overlayCanvases(R.w, R.h);
    this.streakN = 0; this.streaksOn = [];
    // (GPU stage 5e: the streaks, the star's glare, the flashes and the tints are records in the world, blended by one pass of the card; the canvases are only for what it leaves: a streak bent by a lens, the explosions)
    const D = this.ovOn(o) ? gpuOverlays() : null, OVL = D ? this.ovl || (this.ovl = new OverlayList()) : null, t0 = performance.now();
    if (OVL) {
      OVL.clear(); OVL.begin(o.cam, R.w, R.h, R.focal, o.t || 0);
      OVL.cardBoom = lastOn(P, 'boom'); // (the explosions as records, GPU stage 5g: glows, sparks and segments in the world)
      OVL.lens = this.lens && lastOn(P, 'lens') ? { cx: this.lens.cx, cy: this.lens.cy, L: this.lens.L, reach: this.lens.reach, shadow: this.lens.shadow } : null; // (a streak bent by a black hole's lens: its own pass, with the lens handed over)
    }
    this.OV = OVL;
    try { this.overlays(O.lite.ctx, O.tint.ctx, O.glare.ctx, o, true); } finally { this.OV = null; }
    const u = this.ovUsed;
    this.ovStats = { card: !!OVL, streaks: OVL ? OVL.ns : 0, glows: OVL ? OVL.ng : 0, sparks: OVL ? OVL.nsp : 0, segs: OVL ? OVL.nsg : 0, bent: OVL ? Array.from({ length: OVL.ns }, (_, i) => OVL.S[i * 12 + 9]).filter((x) => x > 0.5).length : 0, tint: !!(OVL && OVL.tint), canvases: this.streaksOn.length + (u.glare ? 1 : 0) + (u.lite ? 1 : 0) + (u.tint ? 1 : 0), ms: 0 };
    for (const st of this.streaksOn) C.overlay(F, st.canvas, 'add', st.at);
    if (u.glare) C.overlay(F, O.glare.canvas, 'add', this.glareAt);
    if (u.lite) C.overlay(F, O.lite.canvas, 'add');
    if (u.tint) C.overlay(F, O.tint.canvas, 'over');
    if (OVL && !OVL.empty && !D.overlays(OVL)) throw new Error('the overlays pass failed'); // (the processor's end draws them on canvases, as before)
    this.ovStats.ms = +(performance.now() - t0).toFixed(3);
    // the picture's own effects (the app's picturePasses, on the card): SSAA's average down first, then bloom, FXAA, sharpening, and the palette over it all
    const done = { bloom: false, fxaa: false, sharpen: false, quant: false, ssaa: false, motionBlur: false, taa: false };
    let G2 = F;
    const used = new Set(); // (the frames the end drew in besides F: the finer frame's passes and the render scale's are one frame's)
    // TAA and temporal upscaling (src/render/gpu/taa-gl.js): the frame resolved with the ones before into the output frame (the render scale's, or the upscale's larger one); the rest runs on that
    if (taaOn) {
      const T = this.taaOnCard(X, F, o);
      if (T) { G2 = T; used.add(T); done.taa = true; }
      const k = G2.w / F.w;
      if (o.nightVision) X.nightVision(G2, o.t);
      if (jx || jy) C.shift(G2, Math.round(jx * k), Math.round(jy * k));
    }
    // (the filmic tone curve, graphics setting TONE MAPPING: the picture's light, before the palette and dither; card-only)
    const tu = toneUniform(P.tone, P.exposure), quant = fx ? fx.quant : P.quant, hdr = !!X && F.colorMode === 'hdr';
    // (the eye, graphics setting AUTO EXPOSURE (on unless a view says off) with TONE MAPPING FILMIC: a float frame's boundary takes its exposure; where a cover is laid over the view after
    // the boundary (the walk's interior) or the frame is bytes, the eye meters the picture just before the grade pass, which takes the exposure: eyeLate)
    const ae = !!X && !!tu && HDR_LOOK.eye && P.autoExposure !== false && !P.feed, eyeLate = ae && (!hdr || !!(X && o.cover && o.cover.width === F.w && o.cover.height === F.h));
    this.eyeDt = P.feed ? 0 : eyeDtNow(); // (the eye's clock, shared with the walk's own end (grade-end.js); the aft camera's frames, drawn between the main view's, neither meter the eye nor step its clock)
    this.eyeInBoundary = ae && !eyeLate;
    this.gradeSt = gradeState(o, this.stats.gpuUnder && this.stats.gpuUnder.ok ? this.stats.gpuUnder.depth : null); // (where the camera is: the grade's contexts and the eye's light key)
    // (o.cover: a picture the processor drew to lie over this view, a canvas of the frame's size with its alpha: the walked interior and the hull round the glass at the helm, src/walk/render.js.
    // The view outside ends first as it would alone (its tone curve; a float frame's boundary, glare and eye), the cover is laid over it, then the picture's own effects run on the two as one:
    // the order the app's effects on the processor had (they read the canvas the interior was drawn on), now on the card)
    let cover = X && o.cover && o.cover.width === F.w && o.cover.height === F.h ? o.cover : null;
    this.coverDrawn = false;
    if (cover && cover.card) { // (the interior drawn by the card itself, src/walk/interior-gl.js: a texture, nothing sent up but its new textures; null where the card failed: no cover, the walk fills it on the processor)
      const k = cover.card();
      if (k && k.tex) { cover = { tex: k.tex }; F.counts.passes += k.passes | 0; if (k.uploads) F.counts.uploads++; } else cover = null;
    }
    this.stats.hdrLook = null;
    if (cover) G2 = this.coverEnd({ X, C, F, cover, fx, tu, quant, hdr, P, done, used });
    else {
      if (fx) {
        if (fx.ssaa) { G2 = X.frame2(fx.ssaa.w, fx.ssaa.h); X.downsample(F, G2); done.ssaa = true; used.add(G2); }
        if (fx.bloom) { X.bloom(G2, hdr ? bloomHdrOptions(fx.bloom, fx.scale) : bloomOptions(fx.bloom, fx.scale)); done.bloom = true; }
      }
      if (hdr) G2 = X.boundary(G2, tu, !quant, this.hdrLook(X, G2, fx, tu, P)); // (the float frame ends here: everything after is on bytes)
      used.add(G2);
    }
    if (fx) {
      if (fx.fxaa || (fx.taa && !done.taa && fx.taa.mode !== 'still')) { X.fxaa(G2); done.fxaa = true; } // (TAA asked for and not done here (a walked interior laid over the view, the card's TAA lost): FXAA in its place; at 1X nothing, the pixels kept hard)
      if (fx.sharpen) { X.sharpen(G2, SHARPEN_OPTIONS); done.sharpen = true; }
      if (fx.motionBlur) { X.motionBlur(G2, { k: fx.motionBlur === 1 ? 0.3 : 0.5, dt: fx.dt, frame: fx.frame }); done.motionBlur = true; } else X.motionBlurOff();
    }
    if (tu && !hdr && !cover) C.tone(G2, tu);
    const merge = () => { for (const E of used) if (E !== F) { for (const k of Object.keys(E.counts)) { F.counts[k] += E.counts[k]; E.counts[k] = 0; } } };
    // (a second view for a texture, card-feed.js (P.feed: the Beetle's aft camera): its picture stays in its own frame for the main view to sample; nothing put on a page canvas, and the main
    // frame's notes (the effects done, the palette, the card's picture on the canvas) left alone)
    if (P.feed) { merge(); this.shown = null; this.tailOnCard = true; return; }
    this.colorGradeOnCard(o, C, X, G2, eyeLate, quant);
    if (quant && C.quant(G2, quant)) { frameState.quantDone = true; done.quant = true; }
    frameState.fxDone = fx ? done : null;
    const cv = C.present(G2);
    merge();
    this.shown = G2;
    ctx.save();
    if (this.scale !== 1) ctx.setTransform(1, 0, 0, 1, 0, 0); // (at a render scale the canvas is the picture's own pixels: drawn untransformed)
    const upOut = done.taa && fx.taa.out ? fx.taa.out : null; // (the upscale's: its picture into the output scale's canvas, as SSAA's into the render scale's)
    if (done.ssaa || upOut) {
      // (the render scale's picture goes into the canvas the app made for it; the finer canvas is left clear, for what is drawn over the picture to land on, and the app averages that down over it)
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      const t = (upOut || fx.ssaa).ctx;
      t.save(); t.setTransform(1, 0, 0, 1, 0, 0); t.globalCompositeOperation = 'copy'; drawDevice(t, cv); t.restore();
    } else {
      if (cpuContext(ctx)) noteReadback('cardToCpu', 'the card\'s picture into the processor\'s canvas (render-post.js gpuTail)'); // (the browser reads the card's canvas back to do it)
      drawDevice(ctx, cv); // (the picture's corner of the card's canvas: render/gpu/device-canvas.js)
    }
    ctx.restore();
    if (!done.ssaa && !upOut) noteCardPicture(ctx, G2, this.G.dev.generation); // (nothing drawn over it yet: the film look can read the card's own texture)
    this.tailOnCard = true;
  }
  // ───────── TAA and temporal upscaling (src/render/taa.js, src/render/gpu/taa-gl.js, docs/taa/README.md) ─────────
  /**
   * The frame's TAA, where the app asked for it (o.post.fx.taa: taa.js taaPlan's, with the upscale's output canvas): the camera turned by this frame's
   * jitter (Halton, a fraction of a drawn pixel: jitterCam), so every pass of the frame, the card's and the processor's, is jittered alike. Not for a second
   * view (the aft camera's feed), nor a walked interior laid over the view (it is drawn on the screen, not jittered: FXAA in its place). Returns the frame's options.
   */
  taaBegin(ctx, o, G) {
    const P = o.post, fx = P && P.fx, plan = fx && fx.taa;
    this.taaNow = null;
    if (!plan || P.feed || !G.X || o.cover || !o.cam) return o;
    const cw = ctx && ctx.canvas && ctx.canvas.width, sc = cw && cw > TAA_W0 ? Math.round((cw / TAA_W0) * 2) / 2 : 1;
    const fov = o.fov > 0.3 && o.fov < 2.6 ? o.fov : fovRad(), Fr = (TAA_W0 / 2 / Math.tan(fov / 2)) * sc; // (render.js's own lens at the drawn scale)
    const [jx, jy] = plan.jitter ? jitterAt(fx.frame | 0, plan.n) : [0, 0];
    const camJ = plan.jitter ? jitterCam(o.cam, jx, jy, Fr) : o.cam;
    this.taaNow = { plan, fx, cam: o.cam, camJ, jx, jy, scene: o.scene, frame: fx.frame };
    return camJ === o.cam ? o : { ...o, cam: camJ };
  }
  /** The resolve on the card (taa-gl.js): the output frame, or null where it could not be done (the picture then ends as it would have). stats.taa: what it did. */
  taaOnCard(X, F, o) {
    const N = this.taaNow, D = gpuTaa();
    this.stats.taa = null;
    if (!N || !D) return null;
    const t0 = performance.now(), plan = N.plan, out = plan.mode === 'up' ? N.fx.taa.out : null;
    const Wr = F.w, Hr = F.h, Wo = out ? out.w : Wr, Ho = out ? out.h : Hr, Fr = this.R.focal, Fo = (Fr * Wo) / Wr;
    const cur = { cam: N.cam, camJ: N.camJ, Wo, Ho, Fo, Wr, Hr, Fr, mode: plan.mode, frame: N.frame, scene: N.scene };
    const prev = this.taaPrev, ok = historyOk(cur, prev, { maxKm: 1e5 });
    const things = this.taaThings(o, N.cam), list = ok ? motionList(things, this.taaPrevThings, N.cam) : [];
    const vol = this.taaVolume(o, N.cam);
    let T = null;
    try {
      T = D.resolve(F, {
        Wo, Ho, Fo, FoP: ok ? prev.Fo : Fo, Fr, FrP: ok ? prev.Fr : Fr, mats: resolveMats(cur, ok ? prev : null), motion: packMotion(list), valid: ok, still: plan.mode === 'still',
        alpha: plan.mode === 'still' ? TAA_TUNE.alphaStill : vol ? TAA_TUNE.alphaVolume : plan.mode === 'up' ? TAA_TUNE.alphaUp : TAA_TUNE.alpha, gamma: TAA_TUNE.gamma, gammaMoving: TAA_TUNE.gammaMoving, sharpen: plan.sharpen,
      });
    } catch (e) { this.taaPrev = null; console.warn('The TAA resolve failed: this frame ends without it.', e); return null; }
    this.taaPrev = cur;
    this.taaPrevThings = new Map(things.map((t) => [t.key, t]));
    this.stats.taa = { mode: plan.mode, history: ok, objects: list.map((m) => m.key), jitter: [+N.jx.toFixed(3), +N.jy.toFixed(3)], out: [Wo, Ho], drawn: [Wr, Hr], volume: vol, ms: +(performance.now() - t0).toFixed(3) };
    return T;
  }
  /**
   * The rigid things whose move the resolve follows (taa.js motionList): the scene's models drawn by the card (their radii from this frame's plan: sceneOnCard), the cockpit (with
   * the craft's frame, round the eye), the stations near (their spin), the worlds near (their spin and their orbit: the ground under a camera that turns with a world, its clouds
   * and its air). Each { key, c, f, r, u, rad (m) }.
   */
  taaThings(o, cam) {
    const out = [], RAD = this.taaRad, seen = new Map();
    for (const m of o.models || []) {
      if (!m || !m.p || !m.f || !m.r || !m.u) continue;
      const rad = RAD && RAD.get(m);
      if (!(rad > 0)) continue;
      const base = m.id != null ? String(m.id) : `${m.mesh}:${m.cls || m.sp || m.kind || ''}`, n = seen.get(base) || 0;
      seen.set(base, n + 1);
      out.push({ key: n ? `${base}#${n}` : base, c: m.p, f: m.f, r: m.r, u: m.u, rad: rad * 1.1 + 1 });
    }
    const ck = o.cockpit;
    if (ck && ck.f && ck.r && ck.u) out.push({ key: 'cockpit', c: cam.p, f: ck.f, r: ck.r, u: ck.u, rad: 8 });
    const sc = o.scene;
    if (!sc) return out;
    for (const st of sc.stations || (sc.station ? [sc.station] : [])) {
      if (!st || !st.c || !st.axis || v3.len(v3.sub(st.c, cam.p)) > 60) continue;
      const fr = stationFrame(st, o.t || 0);
      out.push({ key: `st:${st.id || st.type}`, c: fr.c, f: fr.f, r: fr.r, u: fr.u, rad: 3000 });
    }
    for (const b of sc.bodies || []) {
      if (!b || !b.basis || !(b.R > 0) || !b.c) continue;
      const alt = v3.len(v3.sub(cam.p, b.c)) - b.R;
      if (alt > Math.max(2000, b.R * 2)) continue; // (farther, its move across the picture is under a pixel's worth of parallax: the static world's will do)
      const fr = spunFrame(b.c, b.basis, b.spin || 0), margin = Math.min(b.R * 0.15, Math.max(50, (airDepth(b) || 0) * 1.5));
      out.push({ key: `b:${b.id}`, c: fr.c, f: fr.f, r: fr.r, u: fr.u, rad: (b.R + margin) * 1000, jumpKm: 1e5 });
    }
    return out;
  }
  /** Whether the eye is in a giant's air or a cloud deck this frame: the resolve keeps more of the history there (the ray-march's noise averaged over more frames). */
  taaVolume(o, cam) {
    if (this.airCard || this.airFrame) return true;
    const sc = o.scene;
    return !!(sc && sc.bodies && sc.bodies.some((b) => inClouds(b, cam)));
  }
  /**
   * The float frame's look before its boundary (src/render/hdr-look.js, docs/float-frame/README.md phases 2 to 4): the glare of the light above white (the BLOOM row: none
   * when OFF) and the eye's exposure (TONE MAPPING FILMIC; its clock is the page's, so a still clock holds it). Small passes only, nothing read back. ?hdrlook=1: neither.
   */
  hdrLook(X, G, fx, tu, P) {
    if (!HDR_LOOK.look) { this.stats.hdrLook = null; return null; }
    // (the BLOOM row: the app's effects' own (fx) where the card ends the picture's effects, else the flight's options (P.bloom: a view whose bloom the app does after, on bytes))
    // (the eye here only where the boundary takes its exposure (gpuTail's eyeInBoundary: AUTO EXPOSURE on, no cover laid after); its clock gpuTail's)
    const lvl = fx ? fx.bloom : (P && P.bloom) | 0, go = lvl ? glareOptions(lvl, fx ? fx.scale : this.scale || 1) : null, eye = tu && this.eyeInBoundary ? X.eye(G, this.eyeDt || 0, false, this.gradeSt ? this.gradeSt.key : 1) : null;
    const look = { glare: go ? X.glare(G, go, eye) : null, eye };
    this.stats.hdrLook = { glare: go ? go.levels : 0, cross: !!(go && go.cross), eye: !!look.eye };
    return look;
  }
  /**
   * The color grade (src/render/grade.js, graphics setting COLOR GRADING; P.grade, none where a view does not say) for where the camera is (grade-context.js), eased over time, and the
   * eye's exposure where the float frame's boundary did not take it (eyeLate: the eye metered here, on the picture with the walk's cover in it, or a byte frame's): one pass of the
   * frame, after the tone curve and before the palette. None at all where the grade is neutral and the eye not taken here. stats.colorGrade: what it did. (Not gradeOnCard: that is the alien air's light grade, render.js.)
   */
  colorGradeOnCard(o, C, X, G, eyeLate, quant) {
    const P = o.post, k = GRADE_STRENGTH[P.grade] ?? 0;
    this.stats.colorGrade = null;
    const st = this.gradeSt || gradeState(o), eye = eyeLate ? X.eye(G, this.eyeDt || 0, true, st.key) : null;
    if (!(k > 0) && !eye) return;
    const v = GRADE_MIX.step(gradeTarget(st), performance.now()), u = gradeUniform(v, k, !!eye, this.gradeU || (this.gradeU = new Float32Array(16)));
    if (u) C.grade(G, u, eye ? eye.tex : null, !quant);
    this.stats.colorGrade = { k, eye: !!eye, pass: !!u, ctx: { night: +st.night.toFixed(2), sunset: +st.sunset.toFixed(2), giant: st.giant ? `${st.giant.kind}:${st.giant.k.toFixed(2)}:${st.giant.deep.toFixed(2)}` : null, under: st.under ? +st.under.deep.toFixed(2) : null, walk: st.walk, jump: +st.jump.toFixed(2), alert: +st.alert.toFixed(2), hangar: !!st.hangar, key: +st.key.toFixed(3) } };
  }
  /**
   * The weather at the eye this frame (unified terrain stage 4, wx-here.js): the world under the eye with an air, its column's rain and snow and the ground's wet and snow from the column's history,
   * the wind (flora.js windHere, the trees'). Sets the ground's passes' uniforms (gpu-wx-ground-glsl.js setFrameWx: zeros in clear dry weather, so those pictures are as they were) and the rain's numbers
   * (this.wxP, drawn by precipOnCard). ?wxground=0: none. ?wx=rain|storm|snow|wet|clear (or window.__wx = { rain, snow, wet, puddle, snowCover, overcast }): the state forced, for the pictures.
   * stats.wx: what it found.
   */
  wxFrame(o) {
    this.wxP = null; this.wxGlass = null; this.stats.wx = null; setFrameWx(null); setGlassWx(null);
    const search = (typeof location !== 'undefined' && location.search) || '';
    if (/[?&]wxground=0\b/.test(search) || !(o.post && o.post.gpu) || !o.scene || !o.cam) return;
    if (o.craft && (o.craft.dock || o.craft.mode === 'docked')) return; // (in a port's hangar: under its roof)
    let body = null, best = Infinity;
    for (const b of o.scene.bodies) { if (!solid(b) || !b.atmosphere || b.atmosphere === 'none' || !b.basis) continue; const a = v3.len(v3.sub(o.cam.p, b.c)) - b.R; if (a < best) { best = a; body = b; } }
    if (!body || best > 8) return;
    const eyeB = toBody(body, v3.sub(o.cam.p, body.c)), r = v3.len(eyeB), nB = v3.mul(eyeB, 1 / r), hKm = heightAt(body, nB), agl = (r - body.R - Math.max(0, hKm)) * 1000;
    if (agl > 5000) return;
    const mt = o.scene.mt ?? o.t ?? 0, tex = bodyTexture(body.b, o.scene.texSeed), Lb = toBody(body, v3.norm(v3.mul(body.c, -1)));
    if (!this.wxLeave) this.wxLeave = onSystemLeft(() => { this.wxBody = null; this.wxCache = new Map(); this.wxLast = {}; }); // (a system left: its world let go, docs/crash-memory/README.md: a body held here kept its rivers and craters)
    if (this.wxBody !== body) { this.wxBody = body; this.wxCache = new Map(); this.wxLast = {}; }
    const G = groundWeather(body, nB, mt, { tex, Lb, hKm: Math.max(0, hKm), height: (m) => Math.max(0, heightAt(body, m)), cache: this.wxCache });
    const forced = wxForced(search);
    if (forced && G.kind !== WX_KIND.none) Object.assign(G, forced);
    const wind = windHere(body, nB), U = wxUniforms(G, wind, mt);
    if (!wxActive(U)) { this.stats.wx = { kind: G.kind, rain: 0, snow: 0, wet: 0, agl: Math.round(agl) }; return; }
    U[15] = 7000 + 2 * agl; // (the reach of the eye's weather over the ground, m)
    setFrameWx(U);
    // the rain and snow round the eye: below the cloud's base, not under the sea, faded out by 1.5 km over the ground
    const k = 1 - Math.max(0, Math.min(1, (agl - 600) / 900)), sunUp = v3.dot(nB, Lb);
    const view = o.post && o.post.feed ? 'feed' : 'main', lasts = this.wxLast || (this.wxLast = {}); // (each view its own eye: the Beetle's aft camera is drawn between the main view's frames)
    const eyeM = [eyeB[0] * 1000, eyeB[1] * 1000, eyeB[2] * 1000], t = o.t ?? mt, L = lasts[view];
    const dt = L ? t - L.t : 0, camV = L && dt > 1e-4 && dt < 0.5 ? [(eyeM[0] - L.eyeM[0]) / dt, (eyeM[1] - L.eyeM[1]) / dt, (eyeM[2] - L.eyeM[2]) / dt] : (L && dt === 0 ? L.camV : [0, 0, 0]);
    lasts[view] = { t, eyeM, camV };
    const under = body.seas && underwaterView(body, eyeB, mt)?.under; // (under the waves where they are now, not the mean sea: the oceans rework)
    const P = k > 0 && !under ? precipFrame({ ...G, rain: G.rain * k, snow: G.snow * k }, { dir: wind.dir, ms: U[11] }, { eyeM, up: nB }, mt, sunUp, body.g || 9.81, skyOf(body.b)) : null;
    if (P) this.wxP = { P, f: rotate(o.cam.f, body.axis, -body.spin), r: rotate(o.cam.r, body.axis, -body.spin), u: rotate(o.cam.u, body.axis, -body.spin), camV };
    // the water on glass (the models' pass): the rain landing on it, the wet it keeps after (drying faster than the ground), the clock, the air's push up it at the craft's speed
    const fallL = G.rain * k, glassWet = Math.min(1, G.wet * 0.7 + G.snow * 0.3 * k);
    if (fallL > 0.004 || glassWet > 0.004) {
      const g = new Float32Array([fallL, glassWet, U[6], Math.min(1, Math.hypot(camV[0], camV[1], camV[2]) / 22)]);
      setGlassWx(g);
      this.wxGlass = { g, up: nB, r: rotate(o.cam.r, body.axis, -body.spin), u: rotate(o.cam.u, body.axis, -body.spin) };
    }
    this.stats.wx = { kind: G.kind, rain: +G.rain.toFixed(3), snow: +G.snow.toFixed(3), wet: +G.wet.toFixed(3), puddle: +G.puddle.toFixed(3), snowCover: +G.snowCover.toFixed(3), temp: +G.temp.toFixed(1), overcast: +G.overcast.toFixed(2), agl: Math.round(agl), forced: !!forced, precip: null };
  }
  /** The card's sea look for the frame (sea-look.js, read by gpu-sea.js packSea): the murk of the weather at the eye (wxFrame's stats.wx) and the moon over the nearest world with seas. */
  seaLookOn(o) {
    setSeaLook(null);
    if (!(o.post && o.post.gpu) || !o.scene || !o.cam) return;
    let body = null, best = Infinity;
    for (const b of o.scene.bodies) { if (!b.seas || !b.basis) continue; const a = v3.len(v3.sub(o.cam.p, b.c)) - b.R; if (a < best) { best = a; body = b; } }
    if (!body || best > 400) return;
    const M = moonOf(o.scene.bodies, o.cam.p, body, (b) => albedoOf(b.b)), up = v3.norm(v3.sub(o.cam.p, body.c)), sunUp = v3.dot(up, v3.norm(v3.mul(o.cam.p, -1)));
    const moon = M ? { D: toBody(body, M.D), rgb: [M.ratio, M.ratio * 0.97, M.ratio * 0.9] } : null;
    setSeaLook(seaLookFrame(this.stats.wx, moon, o.scene.mt ?? o.t ?? 0, sunUp));
  }
  /**
   * The rain and snow round the eye (this.wxP: wxFrame's) laid into the frame by the card (gpu-precip.js), then the water on a cockpit's glass where the glass is not a model's pane (a shipyard
   * ship's canopy, the struts' cockpit, the helm's windows under the walk's cover: o.cockpit, o.cabin 'frame:...', o.cover; the Beetle's windshield is its own pane, gpu-models-glsl.js).
   */
  precipOnCard(o) {
    const W = this.wxP, D = (W || this.wxGlass) ? gpuPrecip() : null;
    if (!D || !this.F) return;
    const R = this.R, view = { W: R.w, H: R.h, FOCAL: R.focal, scale: R.w / 320 };
    if (W) { const ok = D.draw(W.P, { ...view, f: W.f, r: W.r, u: W.u }, W.camV); if (this.stats.wx) this.stats.wx.precip = ok ? D.last : { failed: D.error || '?' }; }
    const g = glassWxNow(), screenGlass = o && (o.cockpit || o.cover || (o.cabin && typeof o.cabin.key === 'string' && o.cabin.key.startsWith('frame:')));
    if (screenGlass && this.wxGlass && g[0] + g[1] > 0) {
      const { up, r, u } = this.wxGlass, dx = -v3.dot(up, r), dy = v3.dot(up, u), l = Math.hypot(dx, dy);
      const ok = D.glass(g, view, l > 0.2 ? [dx / l, dy / l] : [0, 1]);
      if (this.stats.wx) this.stats.wx.glass = ok;
    }
  }
  /** Whether the card can draw Continuum's jump into this frame (else the game draws the old tunnel: src/ui/pilot.js spaceView). */
  jumpReady(o) { return !!this.frameFor(o) && !!gpuJump(); }
  /**
   * The frame's end with a cover (gpuTail's o.cover: the walk's interior to lie over the view): the view ends as it would alone (its tone curve; a float frame's boundary, with its glare and
   * eye), the cover is laid over it, then SSAA's average and bloom (the byte bloom: the picture is bytes by then) on the two as one; gpuTail runs FXAA, sharpening, the motion blur and the
   * palette after. Returns the frame the picture is in.
   */
  coverEnd({ X, C, F, cover, fx, tu, quant, hdr, P, done, used }) {
    let G = F;
    if (hdr) G = X.boundary(F, tu, !quant, this.hdrLook(X, F, fx, tu, P)); else if (tu) C.tone(F, tu);
    if (cover.tex) C.overlayTex(G, cover.tex, 'over'); else C.overlay(G, cover, 'over');
    this.coverDrawn = true;
    used.add(G);
    if (fx && fx.ssaa) { const S2 = X.frame2(fx.ssaa.w, fx.ssaa.h, 'ldr'); X.downsample(G, S2); G = S2; done.ssaa = true; used.add(G); }
    if (fx && fx.bloom) { X.bloom(G, bloomOptions(fx.bloom, fx.scale)); done.bloom = true; }
    return G;
  }
  /** Continuum's jump (o.jump: { jv, field, tint, dust }), one pass of the frame: the trip's sky added beyond the cockpit (gpu-jump-draw.js). stats.jump: what it drew. */
  jumpOnCard(o) {
    const J = o.jump, D = J && J.field ? gpuJump() : null;
    this.stats.jump = null;
    if (!D) return;
    const R = this.R, U = jumpUniforms(J.jv, J.field, o.cam, { tint: J.tint, dust: J.dust || 0, streak: J.streak ?? 1 });
    if (!D.draw(J.field, U, { W: R.w, H: R.h, FOCAL: R.focal, scale: this.scale })) throw new Error('the jump\'s pass failed');
    this.stats.jump = { ...D.last, k: +U.k.toFixed(4), sceneK: +U.sceneK.toFixed(3) };
  }
  /**
   * The cab round the view (o.cabin: { key, draw(ctx) }, the 2D drawing the game does after the frame: the helmet's visor, the struts and dash, the rover's cab with its aft camera), run on a recorder and laid inside the frame by
   * the card (gpu-last.js cabOps, gpu-last-draw.js cab), so bloom, FXAA and the palette see it, not on the page's canvas after. `this.cabinDrawn` tells the game it was drawn. Static art (a key) is turned into triangles once.
   */
  cabOnCard(o) {
    const cb = o.cabin, P = o.post;
    this.cabinDrawn = false;
    if (!cb || !lastOn(P, 'cab') || !this.F) return;
    const D = gpuLast();
    if (!D) return;
    const t0 = performance.now(), R = this.R, res = Math.max(1, Math.round(R.w / 320)), cache = this.cabCache || (this.cabCache = new Map()), key = cb.key ? `${cb.key}:${res}` : null;
    let ops = key ? cache.get(key) : null;
    if (!ops) { const rc = new RecCtx(); cb.draw(rc); ops = cabOps(rc.ops, res); if (key) cache.set(key, ops); }
    this.layerMs += performance.now() - t0; // (the processor's own work: running the drawing on the recorder and cutting it into triangles, once for static art)
    if (D.cab(ops, { W: R.w, H: R.h, FOCAL: R.focal, scale: R.w / 320 })) { this.cabinDrawn = true; this.leftovers.cab = (this.leftovers.cab || 0) + 1; }
  }
  /** The depth effects as passes of the card, in post()'s order and with its numbers: the haze, the light shafts, the depth of field, and the occlusion where asked (on foot). */
  postOnCard(X, F, o, air) {
    const R = this.R, P = o.post, scale = this.scale, snap = this.snapOn;
    const hz = snap && P.fog ? this.hazeOf(o, air) : null;
    if (hz) X.haze(F, { ...hz, keep: true });
    const sh = this.shaftsOf(o, air);
    if (sh) X.shafts(F, sh);
    if (P.dof > 0) X.dof(F, { ...this.dofOf(o), keep: snap });
    if (P.ao) X.ao(F, { focal: R.focal, scale });
  }
  /** Whether the frame's end can be the card's: nothing left that reads the picture on the processor (a giant's air layers, ships in gravitational cruise; the haze, the depth of field and night vision where the card can't do them). early: asked at lensFor, before the world-depth snapshot is known. */
  tailOnCard_ok(o, early = false) {
    const P = o.post, X = this.G && this.G.X;
    if ((this.airFrame && !this.airCard) || (o.scShips && o.scShips.length > (P && P.leftovers === false ? 4 : this.ovOn(o) ? OV.streaks : STREAKS_MAX))) return false; // (4 with the leftovers off: stage 5b's own; the card's overlays take as many as their list holds)
    if (o.nightVision && !X) return false;
    const depthFx = P.dof > 0 || (P.fog && (early ? this.airNow && this.airNow.k > 0.02 : this.worldZ || this.snapOn));
    if (depthFx && !X) return false;
    if (depthFx && !early && !this.snapOn) return false; // (the haze and the depth of field leave the worlds alone: they need the worlds' depth as it was, kept on the card at lensFor)
    if (this.shaftsOf(o, null) && !X) return false;
    return true;
  }

  // ───────── the processor's drawers, each telling the frame what it does (the rest of render.js, unchanged) ─────────
  drawSteps(steps, i, j, o, air, near) {
    // (the ground's own world drawn here, not by the card: the ball set up for the ground (the band's twin), and no band this frame (the processor's ground and ball are the old switch))
    if (near && steps.slice(i, j).some((x) => x.b === near.body && (x.cpu || (x.S && x.S.twin)))) {
      if (this.handK < 1) { this.handK = 1; this.stats.handoff = { k: 1, cpu: true }; }
      steps = steps.map((x, n) => (n >= i && n < j && x.S && x.S.twin ? { ...x, S: x.S.twin } : x));
    }
    if (this.F && steps.slice(i, j).some((x) => (x.cpu || x.S) && !(x.air && x.S && x.S.ringsOnly && this.airRingsOk(x.S)))) this.cpuSync(`worlds ${steps.slice(i, j).map((x) => `${x.b.id}${x.cpu ? ' (cpu)' : x.S ? ` (${x.S.kind})` : ''}`).join('+')}`);
    // (the ground's own world set up for the card's pass (worlds()) but drawn here, the pass not worth its trip or failed: its ball, then its ground over it, as the card's order has it)
    if (!steps.slice(i, j).some((x) => x.ground)) return super.drawSteps(steps, i, j, o, air, near);
    for (let n = i; n < j; n++) { super.drawSteps(steps, n, n + 1, o, air, near); if (steps[n].ground) this.groundAfter(o, air, near); }
  }
  /**
   * The ground's own mesh, rocks and plants drawn over the world's ball the card has drawn (gpu-ball: the ball first, the ground by depth over it, as the card's ground has always been drawn;
   * the ball sits behind the mesh everywhere). The card's ground draws into the frame where it stands; where the processor draws it (a ring with water, a ground the card refuses, the
   * settings), the frame comes back first (groundOnCard).
   */
  groundAfter(o, air, near) {
    if (!near) return; // (a stand-in drawer's own drawSteps: the pass's caller draws the ground)
    this.alienAir(o, 0); // (Kelvaris's and Nyxar's air over what lies beyond it, once the sky and the worlds are in: gpu-alien-air.js)
    this.groundLate(near, o, air); // (the plan the card's ground reads, made once: groundOnCard takes it)
    const t1 = performance.now();
    this.ground(near, o, air);
    this.stats.ground = +(performance.now() - t1).toFixed(1);
  }
  sphereFill(S, o) { if (S.ringsOnly && this.airRings(S, o)) return; this.cpuSync('world'); return super.sphereFill(S, o); }
  /** Whether a giant's rings seen alone through its air (S.ringsOnly) are the card's: the air is, and the ring pass can draw this ring. */
  airRingsOk(S) {
    const R = this.R;
    return !!(this.F && this.airCard && S.b === this.airFrame.b && gpuRings() && planRing({ ...S, ringsOnly: false }, { W: R.w, H: R.h, rings: true }));
  }
  /** The rings alone over the frame by the card's ring pass (gpu-rings.js: it reads the frame's depth, as it does over a ball it has just drawn, and the air later fogs them by that depth). */
  airRings(S, o) {
    if (!this.airRingsOk(S)) return false;
    const R = this.R;
    try {
      gpuRings().over(this.forCard(), { ...planRing({ ...S, ringsOnly: false }, { W: R.w, H: R.h, rings: true }), inAir: !(o.post && o.post.giantScale === false) }, { W: R.w, H: R.h, FOCAL: R.focal, cam: o.cam }); // (inAir: the sheet's slant, gpu-rings.js)
      this.leftovers.airRings = (this.leftovers.airRings || 0) + 1;
      return true;
    } catch (e) { this.gpuProblem(e); return false; }
  }
  sphereAfter(S, o) { if (this.F && coronaOf(S, this.R.w)) this.cpuSync('corona'); return super.sphereAfter(S, o); }
  // ───────── a giant's air and its lightning on the card (GPU stage 5d: gpu-air.js) ─────────
  /**
   * The card's air drawer for a giant's air this frame, or null where the processor marches it: not in the one GPU frame, o.post.air off (the parity page's and the tests' own before),
   * no drawer (its shaders would not build here, or the card's draw buffers and layers are too few), or a giant with rings (the rings seen through the air are tested against the
   * processor's own rays' steps).
   */
  airCardOk(b, o) {
    const P = o && o.post;
    if (!this.F || !this.G || this.inLayer || !P || P.air === false) return null;
    const GA = gpuAir();
    return GA && canMarchAir(b, GA.limits) ? GA : null;
  }
  /**
   * The air's rays: on the card where airCardOk, else the processor's (the frame brought back first). On the card the processor only prepares the frame (haze.js prepare: the tables, the
   * slow settings on their coarse grid from the painting's own field, the eye's own place for the craft's light and the specks), and the card marches every ray (gpu-air-draw.js).
   * What reads the air on the processor (the star's glare, a flash, the glows and specks of creatures) is answered by one ray marched there on its own (airProbe), not the frame's.
   */
  airMarch(A, Fm, b) {
    this.airCard = null; this.airProbes = null; this.stats.gpuAir = null;
    const GA = this.airCardOk(b, this.o);
    if (!GA) { this.cpuSync('giant air'); return super.airMarch(A, Fm, b); }
    let Fc = Fm;
    try {
      const t0 = performance.now();
      // (the card's own settings, its stages 2 to 5 (gpu-air-glsl.js): rays finer than the processor's, 3 px at 1x (107 x 60), the grid of settings about as many points; the processor's Fm is left as it was, for the way back)
      if (!(this.o.post && this.o.post.giantAir2 === false)) Fc = { ...Fm, fx2: true, step: Math.max(2, Math.round(Fm.step * 0.75)), G: 6, airDefs: (this.o.post && this.o.post.airDefs) || '' , ringG: this.o.post && this.o.post.giantRingShadow === false ? null : this.airRingOf(b), scaleOff: !!(this.o.post && this.o.post.giantScale === false), edgeOff: !!(this.o.post && this.o.post.giantEdge === false), layout: this.o.post && this.o.post.giantScale === false ? 1 : undefined }; // (scaleOff: the air at its true scale off, giant-scale.js, and the decks as they were (layout 1): a picture of before, the world's own decks unchanged) // (airDefs: the march's defines, gpu-air-glsl.js marchFs: 'AIR_NT8' the stage 5 noise, for before and after on a card)
      A.prepare(Fc);
      GA.march(A, Fc, { w: Fc.w, h: Fc.h, focal: Fc.focal, cx: Fc.w / 2, cy: Fc.h / 2, cam: { f: Fc.f, r: Fc.r, u: Fc.u } }, Fc.fade || 0);
      GA.ok();
      this.stats.gpuAir = { ...GA.last, ms: +(performance.now() - t0).toFixed(2) }; // (the processor's side of it and the card's calls: the card's own time is in the frame's)
    } catch (e) {
      GA.failed(e);
      this.cpuSync('giant air');
      return super.airMarch(A, Fm, b);
    }
    this.airCard = { GA, Fm: Fc, own: Fm, A };
    // (the effects recorded from here to the air's pass (the plumes' discs, the lamps' halos, the beams) are held back and laid in after it, each fogged by its own distance: airLay. They were laid in
    // before it, and the pass fogged them by the depth behind them: over the giant's disk, or deep cloud, painted out. SpaceRenderer.oldAirFx: as before)
    this.fxHold = !SpaceRenderer.oldAirFx;
    A.hides = () => false; // (the rings alone, drawn over everything the air is laid on after: the card's ring pass shades them whatever the air, the air fogs them by their depth)
    A.through = (x, y, s) => this.airProbe(x, y, s)[3];
    A.fog = (x, y, s, out) => { const q = this.airProbe(x, y, s); out[0] = q[0]; out[1] = q[1]; out[2] = q[2]; out[3] = q[4]; return out; };
    this.leftovers.air = (this.leftovers.air || 0) + 1;
  }
  /** A giant's rings for the card's air (their shadow on the decks: giant-scale.js), in its radii (celestial.js ringGeom), kept a giant at a time; null for none. */
  airRingOf(b) {
    if (!b || !b.rings || !b.b) return null;
    const seed = this.o && this.o.scene ? this.o.scene.texSeed : undefined, key = `${b.id}:${seed}`;
    if (!this.airRingG || this.airRingG.key !== key) this.airRingG = { key, G: ringGeom(b.b, seed) };
    return this.airRingG.G;
  }
  /** The air before what is s km along pixel (x, y)'s way, from one ray marched on its own through that pixel: [light r, g, b, T (what gets through), T times the floor's share]. */
  airProbe(x, y, s) {
    const C = this.airCard, Fm = C.Fm, probes = this.airProbes || (this.airProbes = new Map()), key = `${x},${y}`;
    let P = probes.get(key);
    if (!P) {
      const A1 = this.airProbeA || (this.airProbeA = new GiantAir()), dx = (x + 0.5 - Fm.w / 2) / Fm.focal, dy = -(y + 0.5 - Fm.h / 2) / Fm.focal;
      const d = v3.norm(v3.add(Fm.f, v3.add(v3.mul(Fm.r, dx), v3.mul(Fm.u, dy)))), r = v3.norm(v3.sub(Fm.r, v3.mul(d, v3.dot(Fm.r, d))));
      const u0 = v3.sub(Fm.u, v3.add(v3.mul(d, v3.dot(Fm.u, d)), v3.mul(r, v3.dot(Fm.u, r)))), u = v3.norm(u0);
      A1.march({ ...Fm, w: Fm.step, h: Fm.step, f: d, r, u });
      P = { A1 };
      probes.set(key, P);
    }
    const out = P.out || (P.out = [0, 0, 0, 0]), q = P.q || (P.q = [0, 0, 0, 0, 0]);
    P.A1.fog(0, 0, s, out);
    q[0] = out[0]; q[1] = out[1]; q[2] = out[2]; q[4] = out[3]; q[3] = P.A1.through(0, 0, s);
    return q;
  }
  /** In the card's frame: a giant you're in the air of (a step of the worlds' list that is not the processor's: nothing of the giant is drawn but the painted sphere high up, which the card's giant pass can take). */
  airStep(b, o, air) {
    if (!this.airCardOk(b, o)) return { b, cpu: true };
    this.giantAir(b, o);
    // (the painted sphere high up, with its rings; lower down its rings alone, if it has them: the card's ring pass, over what is drawn)
    const fade = this.airFrame ? this.airFrame.fade : 0;
    return { b, air: true, S: fade > 0 || b.rings ? this.sphereSetup(b, o, false, air, !(fade > 0)) : null };
  }
  /** The air laid over the frame by the card, a pass over the whole picture (its depth read there, ships and creatures in the cloud fogged by it), else the processor's. */
  airLay(o, F) {
    const C = this.airCard;
    if (!C) { this.cpuSync('air'); return super.airLay(o, F); }
    try {
      C.GA.over(this.forCard());
    } catch (e) {
      // (the card failed on the pass: the frame back, the processor marches the air and lays it on, as before)
      this.fxHold = false;
      C.GA.failed(e);
      if (!this.F.recover(this.R)) throw FRAME_LOST;
      this.mergeLayers();
      this.airCard = null;
      delete F.A.through; delete F.A.fog; delete F.A.hides;
      F.A.march(C.own);
      return super.airLay(o, F);
    }
    // (the air laid: the effects held back go in next, at the next laying of the layers, each dimmed by the air before it and the air's light before it added, from the fog map drawn here: the
    // march's steps and the clear air's aerial perspective at a dozen distances a ray, gpu-air-draw.js fogMap. A card that can't draw it lays them in unfogged, still over the air)
    if (this.fxHold) {
      this.fxHold = false;
      try { this.airFog = C.GA.fogMap(); } catch (e) { this.airFog = null; C.GA.fogBroke = true; console.warn('The air\'s fog map failed: the effects in a giant\'s air are laid in unfogged.', e); }
      this.stats.airFog = this.airFog ? { w: this.airFog.nbx * this.airFog.n, h: this.airFog.nby } : null;
    }
  }
  /** The specks and glows in the air are fogged by one ray each and recorded as blends laid in by depth after the air (the frame stays on the card); the lightning is the card's pass. */
  airOverlays(o, F) {
    const C = this.airCard;
    if (!C) { this.cpuSync('air'); return super.airOverlays(o, F); }
    const R = this.R, W = R.w, H = R.h, focal = R.focal, f4 = this.fog4 || (this.fog4 = [0, 0, 0, 0]), bl = this.layers().bl;
    const dots = this.airDots;
    if (dots && dots.length) {
      for (const d of dots) {
        const dx = (d.x + 0.5 - W / 2) / focal, dy = -(d.y + 0.5 - H / 2) / focal;
        F.A.fog(d.x, d.y, (d.z / 1000) * Math.sqrt(1 + dx * dx + dy * dy), f4);
        bl.lerp(d.x, d.y, 1 / d.z, [f4[0] + f4[3] * d.c[0], f4[1] + f4[3] * d.c[1], f4[2] + f4[3] * d.c[2]], d.a);
      }
      this.leftovers.airDots = (this.leftovers.airDots || 0) + dots.length;
      dots.length = 0;
    }
    const glows = this.airGlows;
    if (glows && glows.length) {
      this.inBlend(() => {
        for (const g of glows) {
          const x = Math.max(0, Math.min(W - 1, Math.floor(g.x))), y = Math.max(0, Math.min(H - 1, Math.floor(g.y))), dx = (x + 0.5 - W / 2) / focal, dy = -(y + 0.5 - H / 2) / focal;
          F.A.fog(x, y, (g.z / 1000) * Math.sqrt(1 + dx * dx + dy * dy), f4);
          this.glowSmudge(g, f4[3]);
        }
      });
      glows.length = 0;
    }
    this.flushLayers();
    this.airWisps(o, F);
    this.drawBolts(o.t || 0, F.A);
  }
  /** Stage 5: the wisps of the air round the eye, carried on its wind and streaked by your way through it (gpu-air.js packWisps), a draw over the frame. */
  airWisps(o, F) {
    const C = this.airCard, A = C && C.A, E = A && A.eye;
    this.stats.wisps = 0;
    if (!C || !E || !C.Fm.fx2 || !C.GA.wisps) return;
    const { cam } = o, T0 = F.T0, T1 = F.T1, T2 = F.T2, body = (v) => [v3.dot(v, T0), v3.dot(v, T1), v3.dot(v, T2)];
    const V = o.vel ? v3.mul(o.frameToWorld ? o.frameToWorld(o.vel) : o.vel, 1000) : [0, 0, 0], carry = Math.exp(-(((E.alt - 5) / 40) ** 2));
    const W = packWisps({ eye: body(F.O).map((x) => x * 1000), wind: E.wind.map((x) => x * 1000 * carry), vel: body(V), t: o.t || 0, basis: { f: body(cam.f), r: body(cam.r), u: body(cam.u) }, sig: E.sig, alt: E.alt, B: A.S.B, storm: E.storm }, this.wispData);
    this.wispData = W.data;
    if (!W.n) return;
    // (lit as the air round the eye is: its own color, the brighter the more light there is)
    const max = Math.max(1, ...E.light), lum = Math.min(1.25, (E.light[0] + E.light[1] + E.light[2]) / 420 + 0.06), tint = E.light.map((x) => Math.min(1, (0.55 * (x / max) + 0.45) * lum));
    try {
      const R = this.R;
      if (C.GA.wisps(this.forCard(), W, { focal: R.focal, cx: R.w / 2, cy: R.h / 2 }, tint)) { this.stats.wisps = W.n; this.leftovers.wisps = (this.leftovers.wisps || 0) + W.n; }
    } catch (e) { C.GA.failed(e); this.gpuProblem(e); }
  }
  /** The lightning: its segments as quads over the frame on the card, dimmed by the cloud between you and each (the march's own steps); the processor's, the frame brought back, where the air is. */
  drawBolts(t, A = null) {
    const C = this.airCard;
    if (!(A && C)) { this.cpuSync('bolts'); return super.drawBolts(t, A); }
    // (the 3D flashes in the storm: their own pass, docs/lightning/; the screen-laid bolts (the cloud race's) as before)
    const E = this.boltEye, b3 = (this.bolts || []).some((q) => q.b3 && q.ph);
    this.stats.flashSegs = 0; this.stats.tleSegs = 0;
    if (b3 && E) {
      try {
        const R = this.R, P = (this.flashPack = packFlashes(this.bolts, { ...E, focal: R.focal, tx: R.w / 2 / R.focal, ty: R.h / 2 / R.focal }, this.flashPack ? this.flashPack.data : undefined)); // (the focal and the picture's extent: the ribbon's kinks sized to the pixels, lightning3d.js RIBBON)
        P.nT = packTles(this.bolts, E, P.data, P.n); // (the sprites and elves over the big ones, after them in the same rows: tle3d.js)
        this.stats.tleSegs = P.nT;
        if (P.n + P.nT) { this.stats.flashSegs = drawFlashes(C.GA, this.forCard(), P, { focal: R.focal, cx: R.w / 2, cy: R.h / 2, scale: R.w / 320 }); this.leftovers.bolts = (this.leftovers.bolts || 0) + P.n + P.nT; }
      } catch (e) { C.GA.failed(e); this.gpuProblem(e); }
    }
    const segs = boltSegments(this.bolts, 4096, this.boltSegData || (this.boltSegData = new Float32Array(4096 * 8))); // (its buffer kept: was 128 KB made each frame, bolts or none)
    if (!segs.n) return;
    try {
      const F = this.forCard();
      C.GA.bolts(F, segs, this.R.w / 320);
      this.leftovers.bolts = (this.leftovers.bolts || 0) + segs.n;
    } catch (e) { C.GA.failed(e); this.gpuProblem(e); this.cpuSync('bolts'); super.drawBolts(t, null); }
  }
  // ───────── the flight frame's leftovers on the card (GPU stage 5c) ─────────
  /**
   * The card's pass for a leftover of the flight frame (a belt's haze, the lights' beams, a neutron star's jets), or null where the processor does it: not in the one GPU frame,
   * no post passes (gpuPost: no float targets, or they failed to build), the settings' o.post.leftovers off (the parity page's, the tests'), or its own program not built.
   */
  leftoverX(o) {
    const X = this.F && this.G && this.G.X;
    return X && !(o.post && o.post.leftovers === false) && X.leftovers() ? X : null;
  }
  /** The frame ready for a pass of the card that reads what's drawn so far: the layers laid in first, the raster up if the processor drew since (as the ships' shadows do). */
  forCard() { const F = this.F, R = this.R; this.flushLayers(); F.size(R.w, R.h); F.upload(R); return F; }
  /** A belt's haze (the dust among the rocks, glowing toward the star): a pass of the card over the frame, depth read there; else the processor's, the frame brought back. */
  beltHaze(o) {
    if (this.fxOn(o) && !this.fxOn(o, 'belt')) return; // (the effects' own check leaves it out)
    const X = this.leftoverX(o), P = X ? this.beltHazeOf(o) : null;
    if (X) {
      if (!P) return;
      try { X.beltHaze(this.forCard(), P, this.R.focal); this.leftovers.belt = (this.leftovers.belt || 0) + 1; return; } catch (e) { this.gpuProblem(e); }
    }
    this.cpuSync('belt haze');
    return super.beltHaze(o);
  }
  /** The lights' beams (o.spots): a pass of the card a light, each reading the frame's depth and adding to the pixels the beam reaches; else the processor's. */
  spotlight(o) {
    const X = this.leftoverX(o);
    if (X) {
      try {
        const lights = o.spots.map((L) => ({ L, S: this.spotOf(L, o.cam) }));
        if (X.spotlight(this.forCard(), lights, this.R.focal)) { this.leftovers.lights = (this.leftovers.lights || 0) + lights.length; return; }
      } catch (e) { this.gpuProblem(e); }
    }
    this.cpuSync('lights');
    return super.spotlight(o);
  }
  /** A neutron star's jets, glow and hard point: one pass of the card (the clouds in the processor's order, each added where nothing nearer stands); else the processor's. */
  neutronOnCard(o, N) {
    const X = this.leftoverX(o);
    if (X) {
      try { if (X.jets(this.forCard(), N)) { this.leftovers.jets = N.discs.length; return true; } } catch (e) { this.gpuProblem(e); }
    }
    if (this.F) this.cpuSync('neutron star');
    return false;
  }
  /**
   * The near sea on the graphics card (gpu-sea.js), where the RENDERER is GPU, the settings ask for it (o.post.sea: a real card, or ?gpusea=1) and the card can draw this frame's sea (the open
   * deep sea of one patch: canDrawSea): the water drawn into the frame by depth over the ground the processor drew, in one pass. False where not, or the card fails (nothing was drawn:
   * render.js ground() has the processor's SeaPass draw the same frame). this.stats.gpuSea: { ok, reason, ms, draws, levels, quads, bytes, px }.
   */
  seaOnCard(R, f, o) {
    this.stats.gpuSea = null;
    if (!(o.post && o.post.gpu && o.post.sea)) return false;
    const G = gpuSea();
    if (!G) { this.stats.gpuSea = { ok: false, reason: 'no drawer' }; return false; }
    const pass = this.seaPass, view = { W: R.w, H: R.h, FOCAL: R.focal, scale: R.scale || 1 };
    pass.setup(R, { ...f, gpu: true }); // (this frame's numbers only: none of the processor's grids is worked out)
    const P = canDrawSea(pass.F, f, view);
    if (!P.ok) { this.stats.gpuSea = { ok: false, reason: P.reason }; return false; }
    reflectBind(this, R, this.F); // (water reflections: the resolve, and its texture on the water's unit)
    const t0 = performance.now(), ok = G.drawSea(R, { F: pass.F, P, view, seaD: f.seaD ?? 0, hand: this.handK ?? 1 }, o);
    this.stats.gpuSea = { ok, reason: ok ? '' : `the card failed: ${G.error || '?'}`, ms: +(performance.now() - t0).toFixed(2), ...(G.last || {}), levels: P.plan.levels, quads: P.plan.quads, issued: P.plan.issued, patches: P.anchors.length, px: R.w * R.h };
    // (a ship's shadow on the water takes only the share the water's own sunlight makes: the processor's per-pixel share is not on the card; the open sea's usual one stands for it)
    if (ok) this.seaSun = this.seaShare(R);
    return ok;
  }
  /**
   * Whether the card's sea stands in for a water world's ball this frame: the eye too low for the card's ball (under a kilometer over it: gpu-ocean.js canDrawOcean), the card's frame and sea asked for, and the sea
   * able to draw it (gpu-sea.js seaTakesFrame). Should the sea then fail on the card, the processor's SeaPass draws to the horizon too.
   */
  seaHasBall(body, o) {
    if (!(body.type === 'water_world' && o.post && o.post.gpu && o.post.sea && gpuSea())) return false;
    const R = this.R, eyeB = rotate(v3.sub(o.cam.p, body.c), body.axis, -body.spin);
    if (!(Math.hypot(eyeB[0], eyeB[1], eyeB[2]) - (body.R - standOf(body) * 1.15) < 1)) return false;
    return seaTakesFrame(body, eyeB, { W: R.w, H: R.h, FOCAL: R.focal, scale: R.scale || 1 });
  }
  /** Whether a world with no sea has clouds in an air for the card's volume (gpu-cloud3d.js), the settings and the quality asking for it: the card draws them over its ball, the ground and the sky. */
  cloudWorld(body, tex, atmo, o) {
    if (!(atmo > 0 && o.post && o.post.gpu && o.post.sea && gpuNearCloudWanted() && gpuCloud3dSteps(o.post.cloud3d) > 0 && hasCloud(body, tex))) return false;
    const G = gpuSea();
    return !!(G && G.cloud3d);
  }
  /**
   * The clouds' volume over a world with clouds and no sea (the sea's pass without the sea: gpu-sea-draw.js drawClouds): the deck from 120 km down to the ground, in the one GPU frame by depth over what
   * is in it. False where the card won't (nothing was drawn: the world's ball has its sheet from orbit and the near ground none below the handoff, as before). this.stats.gpuSea: { ok, reason, ms, draws, px, clouds }.
   */
  cloudsOnCard(R, f, o) {
    this.stats.gpuSea = null;
    const G = gpuSea();
    if (!G || !(o.post && o.post.gpu && o.post.sea)) return false;
    const view = { W: R.w, H: R.h, FOCAL: R.focal, scale: R.scale || 1 }, t0 = performance.now(), ok = G.drawClouds(R, { f, view, hand: this.handK ?? 1 }, o);
    this.stats.gpuSea = { ok, reason: ok ? '' : `the card failed or had nothing: ${G.error || '-'}`, ms: +(performance.now() - t0).toFixed(2), ...(G.last || {}), px: R.w * R.h };
    return ok;
  }
  /**
   * The near ground on the graphics card (gpu-ground.js), where the RENDERER is GPU, the settings ask for it (o.post.ground: a real card, or ?gpuground=1) and the card can draw this frame's
   * ground (no ring with water in it: canDrawGround): the rings, the rocks and the plants drawn into the frame by depth over what the processor had drawn, in one pass. Returns { tris }
   * where the card drew them (ground() then leaves them out, and draws the herds alone), false where not or the card fails (nothing was drawn: ground() draws the same frame itself).
   * this.stats.gpuGround: { ok, reason, ms, draws, bytes, grids, tris, rocks, plants, px }.
   */
  groundOnCard(c) {
    const gc = this.groundCard(c.lamps && c.lamps.length > MAX_LAMPS ? { ...c, lamps: nearestLamps(c.lamps) } : c); // (the card's block takes the nearest pools; the processor's ground, where it draws, keeps every lamp)
    if (!gc) this.cpuSync('ground'); // (the processor draws it into the raster: the frame the card holds comes back first; a ground drawn after the card's ball is where this is)
    if (!gc && this.handK < 1) { this.handK = 1; this.stats.handoff = { k: 1, cpu: true }; } // (the processor's ground covers every pixel: the sea and the sheet after it too, no band)
    return gc;
  }
  groundCard(c) {
    this.stats.gpuGround = null;
    const o = c.o;
    if (!(o.post && o.post.gpu && o.post.ground)) return false;
    const G = gpuGround();
    if (!G) { this.stats.gpuGround = { ok: false, reason: 'no drawer' }; return false; }
    const R = this.R, t0 = performance.now();
    const asked = this.gplan && this.gplan.o === o ? this.gplan : null; // (groundLate's, made for this frame already)
    this.gplan = null;
    const P = asked ? asked.P : this.groundPlan(c);
    const plan = P.plan;
    if (!P.ok) { this.stats.gpuGround = { ok: false, reason: P.reason }; return false; }
    // the rocks and the plants: where detail() finds them (the same cells, the same seeds), noted for the card
    const sink = { rocks: [], plants: [] };
    if (c.overG < 3 && o.post.detail) c.detail({ sink });
    const Rm = c.body.R * 1000, pow2 = (v) => 2 ** Math.round(Math.log2(v)), grids = c.grids;
    const Tmax = pow2(grids[grids.length - 1].g * 4000), origin = { Rm, u0: Math.floor((grids[0].cu * Rm) / Tmax) * Tmax, w0: Math.floor((grids[0].cv * Rm) / Tmax) * Tmax };
    const landC = mul(c.pal.land || c.pal.base || [120, 110, 100], 0.9);
    // (the card's own light, where the effects are on: the lamps' pools per pixel, the clouds' shadows from a coarse field of the same cloud field the sky and the sea use)
    let fx = null;
    if (this.fxOn(o)) {
      const cloudC = { body: c.body, tex: c.tex, eyeB: c.eyeB, fB: c.fB, rB: c.rB, uB: c.uB, Lb: c.Lb, overG: c.overG, cloudOff: cloudOffOf(c.body, this.o.scene.mt ?? o.t ?? 0), clim: gpuNearCloudWanted() && gpuCloud3dSteps(o.post.cloud3d) > 0 && c.body.atmosphere !== 'none' ? climateOf(c.body) : null };
      // (the layered weather on: the ground's shade is the sun's optical depth through all ten genera, drawn on the card this frame (gpu-sea-draw.js shadowField); else the coarse field below)
      const cloudTex = this.fxOn(o, 'clouds') ? this.shadowOnCard(c, R, o) : null;
      const cloud = !this.fxOn(o, 'clouds') || cloudTex ? false : cloudShadeField(cloudC, { W: R.w, H: R.h, focal: R.focal }, this.cloudBuf || (this.cloudBuf = new Uint8Array((CLOUD_NODES + 1) * (CLOUD_NODES_H + 1))), this.cloudCache || (this.cloudCache = new CloudShadeCache())); // (the volume's shade kept on a lattice of the cloud field between frames: gpu-clouds.js)
      fx = { cloud: cloud ? this.cloudBuf : null, cloudTex, lamps: this.fxOn(o, 'lamps') };
    }
    // (the seabed only where there is a sea: without one, ground under the datum (a low plain, a basin) is dry ground, and was drawn as a floor in the dark under water)
    const run = { hand: this.handK ?? 1, plan, view: { W: R.w, H: R.h, focal: R.focal }, origin, sink, fx, crisp: !!o.post.crisp, seamless: !!(o.post.crisp && o.post.seamless), seabed: !!(o.post.crisp && o.post.seabed), fill: !!(o.post.crisp && o.post.fill), c: { ...c, landC } };
    if (!c.body.seas) run.seabed = false;
    if (o.post.reflectView) run.reflect = true; // (the water's reflected view: its own records, no seabed, water-reflect-view.js)
    const ok = G.drawGround(R, run, o);
    if (ok) this.groundAhead(c);
    this.stats.gpuGround = { ok, reason: ok ? '' : `the card failed: ${G.error || '?'}`, ms: +(performance.now() - t0).toFixed(2), ...(G.last || {}), px: R.w * R.h };
    return ok ? { tris: G.last.tris } : false;
  }
  /**
   * The rings the eye will cross into, made ahead of it (the drive-out profile, docs/perf/drive-profile/README.md): where the eye has moved since the last frame, the grids for where it will be
   * AHEAD_S on at its speed (ground.js groundGridsAhead) and their statics (gpu-ground.js staticsAhead), AHEAD_MS a frame, kept where the frame that crosses into them finds them; nothing where the
   * eye is still or would stay in the grids it is in. The ground drawn is the same: only when its tables are made changes.
   */
  groundAhead(c) {
    if (c.o && c.o.post && c.o.post.feed) return; // (the aft camera's own view: the main view's makes them)
    const now = performance.now(), e = c.eyeB, L = this.aheadEye;
    this.aheadEye = { e: [e[0], e[1], e[2]], t: now, body: c.body };
    if (!L || L.body !== c.body || !(now > L.t) || now - L.t > 500) return;
    const k = (AHEAD_S * 1000) / (now - L.t), A = [e[0] + (e[0] - L.e[0]) * k, e[1] + (e[1] - L.e[1]) * k, e[2] + (e[2] - L.e[2]) * k];
    const m = Math.hypot(A[0] - e[0], A[1] - e[1], A[2] - e[2]) * 1000;
    if (m < 1 || m > 400) return; // (parked, or flying faster than the near rings matter for)
    const alt = Math.max(0.0005, c.overG), nbA = v3.norm(A);
    if (finestKey(c.body, nbA, alt) === finestKey(c.body, c.nb, alt)) return;
    const until = now + AHEAD_MS, grids = groundGridsAhead(c.body, nbA, alt, until), o = c.o;
    if (grids) staticsAhead({ body: c.body, tex: c.tex, nearAlt: c.near.alt, rockC: c.rock, crisp: !!(o && o.post && o.post.crisp), seabed: !!(o && o.post && o.post.crisp && o.post.seabed) }, grids, until);
  }
  /**
   * The rocks, stones and plants on the unified surface (gpu-terrain.js, which has no rings for them): the ones detail() finds, drawn by the card's ground pass with no ring in it, by depth into the frame
   * over the surface. Where the card can't, they are not drawn (the surface itself is the card's alone). this.stats.scatter: { rocks, plants } | null.
   */
  scatterOnCard(c) {
    this.stats.scatter = null;
    const o = c.o, G = o.post && o.post.gpu && o.post.ground && o.post.detail ? gpuGround() : null;
    if (!G) return;
    const sink = { rocks: [], plants: [] };
    c.detail({ sink });
    if (!sink.rocks.length && !sink.plants.length && !(growsFlora(c.body) && gpuFlora())) return; // (the flora's far trees and grass stand past the rocks' and plants' reach: flora.js)
    const R = this.R, landC = mul(c.pal.land || c.pal.base || [120, 110, 100], 0.9), rock = c.pal.dark || mul(c.pal.land || c.pal.base || [120, 110, 100], 0.7);
    const run = { plan: { slots: [] }, view: { W: R.w, H: R.h, focal: R.focal }, origin: { Rm: c.body.R * 1000, u0: 0, w0: 0 }, sink, fx: null, crisp: !!o.post.crisp, seamless: !!(o.post.crisp && o.post.seamless), seabed: false, fill: false, c: { ...c, rock, lamps: (c.lamps || []).slice(0, 8), landC } };
    const T = gpuTerrain(); // (terrain version 3: the rocks and plants stand in the ground's long shadows too)
    if (T && T.shadow && T.flags.shadows && this.terr && this.terr.body === c.body && versionOf(c.body) >= TERRAIN_V3) run.shade = { map: T.shadow, eye: [c.eyeB[0] * 1000, c.eyeB[1] * 1000, c.eyeB[2] * 1000], R: c.body.R * 1000, air: c.atmo > 0 };
    const t0 = performance.now();
    if (G.drawGround(R, run, o)) this.stats.scatter = { rocks: G.last.rocks, plants: G.last.plants, pool: G.last.pool, ms: +(performance.now() - t0).toFixed(2) }; // (pool: stage 3's rock pool, gpu-ground-draw.js)
  }
  /** The ground's cloud shade as a card texture (gpu-sea-draw.js shadowField), from the numbers groundOnCard has: null where the layered weather is off or there is nothing to shade (the coarse field serves). */
  shadowOnCard(c, R, o) {
    const G = gpuSea();
    if (!G || !G.shade || !gpuCloudShadow() || !(o.post && o.post.gpu && o.post.sea) || !(c.atmo > 0) || !(gpuNearCloudWanted() && gpuCloud3dSteps(o.post.cloud3d) > 0) || !hasCloud(c.body, c.tex)) return null;
    const body = c.body, L0 = lookOfAny(body.b);
    const f = { body, eyeB: c.eyeB, fB: c.fB, rB: c.rB, uB: c.uB, Lb: c.Lb, mt: this.o.scene.mt ?? o.t ?? 0, tex: c.tex, atmo: c.atmo, skyC: skyOf(body.b), skyA: L0 && L0.skyK != null ? L0.skyK : c.atmo, airD: airDepth(body), limb: c.pal.limb || null, rimC: rimOf(body.b), cloudOff: cloudOffOf(body, this.o.scene.mt ?? o.t ?? 0), CC: c.tex.cloudC || CLOUD_C, seaK: seaKOf(body) };
    const eyeLen = Math.hypot(c.eyeB[0], c.eyeB[1], c.eyeB[2]), H = (eyeLen - body.R) * 1000;
    return G.shadowField(R, f, { W: R.w, H: R.h, FOCAL: R.focal, scale: R.scale || 1 }, o, Math.max(0, H - c.overG * 1000));
  }
  /** The plan for a frame's ground (planGround's, and whether the card can draw it: canDrawGround): { ok, reason, plan }. c: render.js ground()'s numbers. */
  groundPlan(c) {
    const plan = planGround({ body: c.body, tex: c.tex, grids: c.grids, eyeB: c.eyeB, nearAlt: c.near.alt, rockC: c.rock, lamps: c.lamps, crisp: !!(c.o && c.o.post && c.o.post.crisp), seabed: !!(c.o && c.o.post && c.o.post.crisp && c.o.post.seabed) });
    const P = plan.ok ? canDrawGround(c, plan.slots.map((s) => s.S)) : plan;
    return { ok: P.ok, reason: P.reason, plan };
  }
  /**
   * Whether the ground is drawn by the card this frame, known before the world's ball is drawn: in the one GPU frame (post.frame) the ball is drawn first by the processor, the card's ground
   * after it by depth (the ball sits behind the mesh everywhere), so the frame goes to the processor once for the ball and stays on the card after. The same plan as groundOnCard's is made
   * here (the grids and the rings' tables are kept: nothing is worked out twice). Where the card can't, the order is the processor's: ground, then ball, as ever.
   */
  groundLate(near, o, air) {
    this.gplan = null;
    if (this.terr && near && near.body === this.terr.body) return true; // (?terrain=unified: the one surface is drawn after the ball, by ground()'s hook: unifiedGround)
    // (a world whose water the card draws, its ground the processor's or none (a water race over open sea): the ball first too, so the sea goes into the frame after it and nothing is brought back)
    const seaLate = !!(this.fxOn(o) && o.post.sea && (near.body.seas || this.cloudWorld(near.body, bodyTexture(near.body.b, this.o.scene.texSeed), atmoOf(near.body), o)) && gpuSea());
    if (!(this.F && o.post && o.post.gpu && o.post.ground) || !gpuGround()) return seaLate;
    const c = this.groundNumbers(near, o, air);
    if (!c) return seaLate;
    const P = this.groundPlan(c);
    if (!P.ok) return seaLate;
    this.gplan = { o, P };
    return true;
  }
  /** The numbers of render.js ground() the card's plan reads: the grids round the eye, its place, the lamps, the world's texture and palette. Null where the ground has none to draw. */
  groundNumbers(near, o, air) {
    const { body } = near, { cam } = o;
    if (!body.relief) return null;
    const eyeB = rotate(v3.sub(cam.p, body.c), body.axis, -body.spin), nb = v3.norm(eyeB);
    const grids = groundGrids(body, nb, Math.max(0.0005, near.alt - relief(body, nb)));
    const pal = typePalette(body.b), rock = pal.dark || mul(pal.land || pal.base || [120, 110, 100], 0.7);
    const lamps = nearestLamps((o.lamps || []).map((l) => ({ p: v3.mul(v3.sub(rotate(v3.sub(l.p, body.c), body.axis, -body.spin), eyeB), 1000), d: rotate(l.d, body.axis, -body.spin), range: l.range, k: l.k }))); // (the block's eight nearest pools: more no longer send the ground to the processor, gpu-ground.js nearestLamps)
    return { near, o, air, body, grids, eyeB, nb, tex: bodyTexture(body.b, this.o.scene.texSeed), pal, rock, lamps };
  }
  /**
   * The water between an eye under a world's sea and what the frame holds (gpu-under.js): one pass over the frame by its depth, fog by depth and color absorption, the surface seen from below with its Snell window and the star's
   * shafts. Only where the eye is below the sea's level of a world with seas (near.body, the nearest ground) and the card's sea is wanted; nothing is drawn, nothing read back, otherwise. this.stats.gpuUnder: { ok, ms, depth }.
   */
  underOver(o, near) {
    this.stats.gpuUnder = null;
    if (!(this.F && near && near.body && near.body.seas && o.post && o.post.gpu && o.post.sea && o.post.seabed)) return;
    const G = gpuUnder();
    if (!G) return;
    const { body } = near, { cam } = o, spin = -body.spin;
    const eyeB = rotate(v3.sub(cam.p, body.c), body.axis, spin);
    const mt = this.o.scene.mt ?? o.t ?? 0;
    const P = planUnder({ body, eyeB, fB: rotate(cam.f, body.axis, spin), rB: rotate(cam.r, body.axis, spin), uB: rotate(cam.u, body.axis, spin), Lb: rotate(v3.norm(v3.mul(body.c, -1)), body.axis, spin), skyC: skyOf(body.b), atmo: atmoOf(body), t: mt % 3600, mt, eyeM: [eyeB[0] * 1000, eyeB[1] * 1000, eyeB[2] * 1000], lamps: underLampsB(o.underLamps, body), particles: o.post.underParticles ?? 1, get pal() { return typePalette(body.b); },
      get floorM() { return bedDepthM(body, v3.norm(eyeB)); } }, { W: this.R.w, H: this.R.h, focal: this.R.focal }, this.underBlock || (this.underBlock = new Float32Array(UNDER_FLOATS))); // (the waves at the mission's time: under them, not the mean level; the palette and the floor's depth read only once the eye is near the water)
    if (!P) return;
    const t0 = performance.now();
    try { G.over(this.forCard(), this.underBlock); G.ok(); this.stats.gpuUnder = { ok: true, ms: +(performance.now() - t0).toFixed(2), depth: +P.depth.toFixed(2), straddle: P.straddle, waves: P.waves }; } catch (e) { G.failed(e); this.gpuProblem(e); }
  }
  /** Nyxar's lakes and Kelvaris's leads and sea ice (gpu-lakes.js): one pass over the frame by its depth, in the one GPU frame only. this.stats.gpuLakes: { ok, ms, regions }. */
  lakesOnCard(R, f, o) {
    this.stats.gpuLakes = null;
    if (!(this.F && o.post && o.post.gpu && o.post.sea)) return false;
    const G = gpuLakes();
    if (!G) return false;
    this.lakesBlock ??= new Float32Array(LAKES_FLOATS);
    const P = planLakes(f, { W: R.w, H: R.h, focal: R.focal }, this.lakesBlock);
    if (!P) return false;
    const t0 = performance.now();
    reflectBind(this, R, this.F);
    try { G.over(this.forCard(), this.lakesBlock, this.handK ?? 1); G.ok(); this.stats.gpuLakes = { ok: true, ms: +(performance.now() - t0).toFixed(2), regions: P.regions }; return true; } catch (e) { G.failed(e); this.gpuProblem(e); return false; }
  }
  /** The processor's sea pass reads the picture: the frame the card holds is brought back first (a ground the card drew). */
  seaBefore() { this.cpuSync('sea'); }
  /** The ground's close detail, with the settings' say: the herds the card leaves are drawn into the opaque layer, laid in by depth (the frame stays on the card). */
  detail(...a) {
    const o = a[4], mode = a[7];
    if (o && o.post && !o.post.detail) return;
    // (GPU stage 5g: the herds are the models' pass's, each beast an instance; here they are only noted, the camera's axes in the ground's frame with them. Where the pass does not take them they are drawn after (herdsLate))
    if (this.F && this.herdsOn(o)) {
      const sink = this.herdPend || (this.herdPend = { herds: [], kin: [], eye: null, frame: null, t: 0, drawn: false });
      (this.herdArgs || (this.herdArgs = [])).push(a);
      this.herdSink = sink; sink.body = a[0]; sink.eyeB = a[1]; // (the world and the eye: the wild animals are placed on the card's side, wild-herds.js)
      try { return mode && mode.herds ? this.inOpaque(() => super.detail(...a)) : super.detail(...a); } finally { this.herdSink = null; }
    }
    if (this.F && mode && mode.herds) return this.inOpaque(() => super.detail(...a));
    return super.detail(...a);
  }
  /** Whether the herds are the models' pass's this frame: the one GPU frame, o.post.last not off, the models' drawer built. */
  herdsOn(o) { return !!(this.F && this.G && o && o.post && o.post.gpu && lastOn(o.post, 'herds') && gpuModels()); }
  /** The herds the models' pass did not take (it was not sent, failed, or a black hole's lens kept the scene on the processor): drawn now, into the opaque layer, by the processor's own loop. */
  herdsLate() {
    const P = this.herdPend, args = this.herdArgs;
    if (!P || P.drawn || !P.herds.length || !args || !this.F) return;
    P.drawn = true;
    const R = this.R, fr = P.frame, main = [R.at, R.f, R.r, R.u];
    if (!fr) return;
    for (const a of args) {
      const m = { ...(a[7] || {}), herds: true };
      R.look([0, 0, 0], fr.f, fr.r, fr.u);
      try { this.inOpaque(() => super.detail(...a.slice(0, 7), m)); } finally { R.look(main[0], main[1], main[2], main[3]); }
    }
    this.leftovers.herdsCpu = (this.leftovers.herdsCpu || 0) + P.herds.length;
  }
  /** The open sea's usual sunlit share by pixel (what a shadow takes), for the ships' shadows over water drawn by the card's sea. */
  seaShare(R) {
    const n = R.w * R.h;
    if (!this.seaShareBuf || this.seaShareBuf.length !== n) this.seaShareBuf = new Uint8Array(n).fill(28);
    return this.seaShareBuf;
  }
  /** The speeder's cues (wakes, spray, streaks) are blended over the frame on the card where it's the one GPU frame (laid in by depth with the rest, over the water). */
  speedCues(o) { if (this.fxOn(o) && !this.fxOn(o, 'particles')) return; return this.fxOr(o) ? this.inFx(() => super.speedCues(o)) : this.F ? this.inBlend(() => super.speedCues(o)) : super.speedCues(o); }
  /** The spray where the craft you're in (o.craft) meets water, into the card's smoke (splash.js). */
  splashes(o) {
    const c = o.craft;
    if (!c || !splashesOf(c).length || !this.fxOn(o, 'particles')) return;
    const scene = this.o.scene, puffs = splashPuffs(c, (q) => toWorld(scene, { kind: 'spin', id: q.body }, q.p));
    this.inFx(() => { for (const p of puffs) this.FX.smoke(p.p, p.r, p.c, p.dens, p.seed, p.k, 0, 1); });
  }
  /** Whether this frame's effects are the card's (o.post.raceFx: gpuFxWanted) and the card can draw them. */
  fxOn(o, part = null) { return !!(this.F && o.post && o.post.gpu && o.post.raceFx && this.G && this.G.X && gpuFx() && !(part && o.post.fxSkip && o.post.fxSkip.includes(part))); } // (part: one effect left out, for the checks that look at each on its own: o.post.fxSkip)
  /**
   * Whether the card's overlays take this frame (GPU stage 5e): the one GPU frame, o.post.overlays not false, the post passes and the particle drawer built. The orbit lines, wells, beams, dust, halos and burns are then
   * recorded in the world (the particle list) and projected by the card, and the streaks, glare, flashes and tints are its own passes (gpu-overlays.js); off, the same drawers record blends as before.
   */
  ovOn(o) { return !!(this.F && o.post && o.post.gpu && o.post.overlays !== false && this.G && this.G.X && gpuFx()); }
  /** The particle list takes the drawer's records this frame: a race's effects (raceFx) or the overlays' gate. */
  fxOr(o) { return this.fxOn(o) || this.ovOn(o); }
  /** What fn records goes into the particle list (world space: the card projects it), not the blend layer. */
  inFx(fn) {
    const lay = this.layers(), R = this.R;
    lay.fx.begin(this.o.cam, R.w, R.h, R.focal, R.w / 320);
    this.FX = lay.fx;
    try { return this.timed(fn); } finally { this.FX = null; }
  }
  /** The orbit lines and the gravity wells are blended over what's drawn (a layer, laid in before the hole and the models are drawn over them): rings in the particle list where the card takes them. */
  orbits(o) { return this.fxOr(o) ? this.inFx(() => super.orbits(o)) : this.inBlend(() => super.orbits(o)); }
  wells(o) { if (this.fxOr(o)) this.inFx(() => super.wells(o)); else this.inBlend(() => super.wells(o)); this.flushLayers(); }
  /**
   * A creature or a speck blends with the pixel under it. In the one GPU frame (GPU stage 5c) nothing comes back for that: a speck, a creature's dot and the glow of one that
   * shines are recorded as blends (the blend list, the card tests each against its depth and mixes it in), a creature's shape is drawn into the opaque layer, and one partly out of
   * the haze into a layer of its own whose alpha byte is the share that shows (faded). In a giant's air, or with the leftovers off, the processor's, the frame brought back.
   * Any other model is opaque, drawn into the layer.
   */
  model(m, o) {
    if (!this.F) return super.model(m, o);
    if (m.mesh === 'fauna' || m.mesh === 'speck') {
      if ((this.airFrame && !this.airCard) || !this.leftoverX(o) || this.inLayer) { this.cpuSync('creature'); return super.model(m, o); }
      this.leftovers.creatures = (this.leftovers.creatures || 0) + 1;
      return this.inPoints(o, () => this.inBlend(() => this.inOpaque(() => super.model(m, o))));
    }
    return this.inPoints(o, () => this.inOpaque(() => super.model(m, o)));
  }
  /**
   * Whether this frame's specks, far points of light and a creature's smudge are the card's (GPU stage 5g): the one GPU frame, o.post.last not off, the points' drawer built. Each is then a record in the world (gpu-last.js
   * PointList) the card projects and lays in by depth; else the processor's own blends and opaque pixels, as before.
   */
  pointsOn(o) { return !!(this.F && this.G && o.post && lastOn(o.post, 'points') && gpuLast()); }
  /** fn run with the points' list taking what its drawers would have made a pixel of. */
  inPoints(o, fn) {
    if (this.PT || this.inLayer || !this.pointsOn(o)) return fn();
    const lay = this.layers(), R = this.R;
    lay.pt.begin(o.cam, R.w, R.h, R.focal, R.w / 320);
    this.PT = lay.pt;
    try { return fn(); } finally { this.PT = null; }
  }
  /**
   * A creature partly out of the haze: drawn whole into the faded layer (a Raster of its own) and each pixel it took given the share that shows in its alpha byte, the card laying
   * it over the frame by depth with the frame's depth left as it was, as the processor's put-back does (render.js faded). Where the layer isn't wanted (a giant's air, the
   * leftovers off): the processor's, the frame brought back.
   */
  faded(m, o, a) {
    if (!this.F || (this.airFrame && !this.airCard) || !this.leftoverX(o)) { this.cpuSync('creature'); return super.faded(m, o, a); }
    const lay = this.inLayer ? this.lay : this.layers(), main = lay.R, L = lay.fd || (lay.fd = new Raster(main.w, main.h, main.focal, main.scale)), W = main.w, P = this.fadedPatch(m, o); // (called from model's own layer: the picture's raster is the layers' R)
    if (!P) return;
    const [x0, y0, x1, y1] = P;
    L.focal = main.focal; L.look(main.at, main.f, main.r, main.u);
    const before = new Float32Array((x1 - x0 + 1) * (y1 - y0 + 1));
    for (let y = y0, i = 0; y <= y1; y++) for (let k = y * W + x0, k1 = y * W + x1; k <= k1; k++, i++) before[i] = L.depth[k];
    const prevR = this.R, prevIn = this.inLayer;
    this.R = L; this.inLayer = true;
    try { super.model({ ...m, whole: true }, o); } finally { this.R = prevR; this.inLayer = prevIn; }
    const al = Math.min(254, Math.max(1, Math.round(a * 255)));
    for (let y = y0, i = 0; y <= y1; y++) for (let x = x0, k = y * W + x0; x <= x1; x++, k++, i++) {
      if (L.depth[k] === before[i]) continue;
      L.color[k] = ((al << 24) | (L.color[k] & 0xffffff)) >>> 0;
    }
    lay.fdDirty = true;
    this.leftovers.faded = (this.leftovers.faded || 0) + 1;
  }
  station(o, st) { return this.F ? this.inPoints(o, () => this.inOpaque(() => super.station(o, st))) : super.station(o, st); }
  rocks(o) { return this.F ? this.inPoints(o, () => this.inOpaque(() => super.rocks(o))) : super.rocks(o); }
  /** A shipyard ship's cockpit: the models' pass drew it where the scene was the card's (sceneOnCard, GPU stage 5g); else the processor's, into the opaque layer. */
  cockpit(o) { if (this.cockpitDone) return; return this.F ? this.inOpaque(() => super.cockpit(o)) : super.cockpit(o); }
  trailsLate(o) { if (!this.trailLate) return; if (this.fxOr(o)) this.inFx(() => super.trailsLate(o)); else this.trailLate = null; } // (the card's trails in a giant's air, after it: render.js)
  plumes(o) { if (this.fxOn(o) && !this.fxOn(o, 'particles')) return; return this.fxOr(o) ? this.inFx(() => super.plumes(o)) : this.inBlend(() => super.plumes(o)); }
  beams(o) { return this.fxOr(o) ? this.inFx(() => super.beams(o)) : this.inBlend(() => super.beams(o)); }
  halos(o) { return this.fxOr(o) ? this.inFx(() => super.halos(o)) : this.inBlend(() => super.halos(o)); }
  dust(o) { return this.fxOr(o) ? this.inFx(() => super.dust(o)) : this.inBlend(() => super.dust(o)); }
  /** Whether any ship's shadow can fall on a ground this frame (a cheap look: close to the eye, with ground under it a few km down). */
  shadowsWould(o) {
    for (const m of [...(o.models || []), ...(o.casters || [])]) {
      if (m.mesh === 'settler' || m.mesh === 'canister' || m.mesh === 'base' || m.mesh === 'oceanbase' || m.dark) continue;
      if (v3.len(v3.sub(m.p, o.cam.p)) > 6) continue;
      const gu = groundUnder(o.scene, m.p);
      if (gu && solid(gu.body) && gu.alt * 1000 <= 14 * 300 + 60) return true;
    }
    return false;
  }
  /**
   * The sky on the card (gpu-sky.js), the first thing in the one GPU frame: the air's gradient or the dark, the nebulae, band, stars and constellation lines, drawn into the frame, so no
   * processor picture is sent up for it. Where the card can't (no program, or o.post.sky false, a comparison) the processor draws it into the raster as ever.
   */
  drawSky(o, air) {
    const G = this.F && !(o.post && o.post.sky === false) ? gpuSky() : null;
    if (!G) return super.drawSky(o, air);
    const F = this.F, R = this.R, { cam } = o, { f, r, u } = cam, W = R.w, H = R.h, FOCAL = R.focal;
    const sk = o.sky ? skyPoints(o.sky, o.scene.sys.id) : null;
    const dim = sk ? (air ? Math.max(0, Math.min(1, 1 - air.k * 1.8)) : 1) : 0;
    const moving = [], nebulae = [];
    if (sk && dim > 0.01) {
      for (const n of sk.nebulae) {
        const z = v3.dot(n.d, f);
        if (z < 0.1) continue;
        nebulae.push({ x: W / 2 + (FOCAL * v3.dot(n.d, r)) / z, y: H / 2 - (FOCAL * v3.dot(n.d, u)) / z, rad: Math.max(4, (FOCAL * Math.tan(Math.min(n.ang, 1.2))) / z), a: n.a * dim, c: n.c, seed: n.seed });
      }
      this.figureLines(o, sk, dim, f, r, u, (x, y, c, a) => skyPoint(moving, [x, y], c, a / dim, 0, 0, true)); // (the card dims every point by dim)
      const put = (d, c, a, big) => { skyPoint(moving, d, c, a); if (big) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) skyPoint(moving, d, c, a * 0.4, dx, dy); };
      // (the companion's arms are offsets from its own projected pixel, worked out here as the processor does: screen points)
      this.companionLight(o, dim, f, r, u, put, (x, y, c, a) => skyPoint(moving, [x, y], c, a / dim, 0, 0, true));
    }
    F.size(W, H);
    const fixedK = o.jump && o.jump.jv ? 1 - (o.jump.jv.starK ?? 0) : 1; // (Continuum's jump: the stars and band are its pass's, stretched; the sky's own left out)
    const ok = G.sky(F, { W, H, FOCAL, f, r, u, air: air && air.k > 0.02 ? air : null, nebulae, key: sk, fixed: () => staticSky(sk), moving, dim: sk ? dim : 0, fixedK });
    if (!ok) { this.cpuSync('sky'); return super.drawSky(o, air); }
    this.leftovers.sky = G.last.points;
  }
  /** The air the camera's in (kept for this frame: whether the haze will want the worlds' depth). */
  skyFill(o) { const a = super.skyFill(o); this.airNow = a; return a; }
  /** A render scale's buffers, and only its: AUTO, SSAA and FILL SCREEN each make more (up to about 15 MB each). */
  use(s) {
    super.use(s);
    const key = `${s}:${this.R.w}`;
    for (const k of Object.keys(this.bufs)) if (k !== key && this.bufs[k].R !== this.R) delete this.bufs[k];
  }
  /**
   * The worlds, far to near. With RENDERER on GPU (o.post.gpu: chosen, and able to run) each is set up first, the
   * stretch of them the graphics card can draw (gpu-worlds.js planRun: stars, solid worlds without rings, the specks
   * among them) is drawn there in one go where it's worth the trip (worthSending, by the card's cost), and the rest here
   * as ever, in the same order (render.js drawSteps). A gas giant is a pass of its own between those stretches
   * (gpu-giant.js planGiant: its ball, the field at every pixel; its rings, where it has them, the processor's, laid over
   * it), weighed the same way. Where the card fails or is lost, the same stretch or giant is drawn here instead, in the
   * same frame. this.stats.gpuWorlds: the card's runs in ms (null with none sent); gpuRun: the last run planned, { n entries,
   * box, px, sent (worth the trip), ok (drawn there) }, or null for none; gpuGiant: the giant's pass in ms (null with none),
   * gpuGiantRun: { box, px, sent, ok } for the last giant planned. A ringed world's rings are on the card too (gpu-rings.js: the
   * last step of the trip its ball takes, a giant's pass or the worlds' run, one read-back for both) where the card has
   * the pass for them (view.rings); the processor's ring-only pass over a giant is then skipped. this.stats.gpuReadbacks:
   * the trips read back this frame (the worlds' runs and the giants' passes that went through); gpuRingPasses: those that carried rings.
   */
  worlds(o, air, list, near) {
    this.terrDone = false; this.stats.terrain = null; this.veilDone = false;
    this.handK = 1; this.stats.handoff = null; // (the handoff's band: set by worlds0 where the ground's ball is drawn as it was above the handoff, handoff-fade.js)
    this.terr = this.terrainPick(o);
    this.worlds0(o, air, list, near);
    if (this.terr && !this.terrDone) this.terrDone = this.terrainDraw(o, air); // (a world too high for the ground's own handoff: the surface is drawn here, after every world's ball)
    this.gridOnCard(o); // (the near world's latitude and longitude laid on what the frame holds of it, before anything stands in front: gpu-grid.js)
    this.alienAir(o, 0); // (where no ground was drawn this frame)
  }
  /** The world's grid on its ground (planet-grid.js, gpu-grid.js): one pass over the frame by its depth, in the one GPU frame only; the processor draws none. this.stats.gpuGrid: { ok, ms, h, k, coarse, fine } or null. */
  gridOnCard(o) {
    this.stats.gpuGrid = null;
    if (!(this.F && o.post && o.post.gpu) || o.jump) return false;
    const G = gpuGrid();
    if (!G) return false;
    const R = this.R;
    this.gridBlock ??= new Float32Array(GRID_FLOATS);
    const P = planGrid(o.scene, o.cam, { W: R.w, H: R.h, focal: R.focal, scale: R.w / 320 }, this.gridBlock);
    if (!P) return false;
    const t0 = performance.now();
    try { G.over(this.forCard(), this.gridBlock); G.ok(); this.stats.gpuGrid = { ok: true, ms: +(performance.now() - t0).toFixed(2), body: P.body.id, h: +P.h.toFixed(2), k: +P.k.toFixed(2), coarse: P.coarse, fine: P.fine }; return true; } catch (e) { G.failed(e); this.gpuProblem(e); return false; }
  }
  /** Kelvaris's and Nyxar's air (gpu-alien-air.js), in the one GPU frame: mode 0 the veil over the sky and what lies beyond the air (once a frame), 1 the light's grade over what is near. A world without a veil or a grade: nothing. */
  alienAir(o, mode) {
    const a = this.airNow;
    if (mode === 0 && this.veilDone) return;
    if (!this.F || !a || !(o.post && o.post.gpu) || !alienAirOf(a.b)) return;
    const G = gpuAlienAir(), R = this.R, { f, r, u, p } = o.cam;
    const P = o.scene.byId[a.b.b && a.b.b.parent], d = P && v3.sub(P.c, p), dist = d ? v3.len(d) : 0; // (the giant it goes round, for the ghost)
    const giant = P && P.b.ring && dist > P.R ? { dir: v3.mul(d, 1 / dist), dist: dist / P.R, pole: P.axis, ring: [P.b.ring.inner, P.b.ring.outer] } : null;
    const s = G && alienAirPlan(mode, { giant, body: a.b, alt: v3.len(v3.sub(p, a.b.c)) - a.b.R, depth: airDepth(a.b), k: a.k, c: a.c, up: a.up, L: a.L, W: R.w, H: R.h, FOCAL: R.focal, f, r, u });
    if (!s) return;
    const ok = G.pass(R, s);
    if (mode === 0) this.veilDone = true;
    this.stats.alienAir = { ...(this.stats.alienAir || {}), [mode === 0 ? 'veil' : 'grade']: ok };
  }
  gradeOnCard(o) { this.alienAir(o, 1); }
  /**
   * THE UNIFIED TERRAIN (?terrain=unified, gpu-terrain.js; stage 1, visual only): the nearest solid world with a relief and a ground, where the card draws and the surface is wanted at this height. { body, alt (km) } or null.
   * One surface from orbit to the ground: it replaces the world's ball (dither-faded over it from FULL_KM to NONE_KM of altitude, the ball's cloud sheet is under it where it is full) and the near ground's rings.
   */
  terrainPick(o) {
    if (!terrainWanted() || !(o.post && o.post.gpu && o.post.ground) || !this.F) return null;
    const far = terrainFarWanted(), { cam } = o;
    let best = null;
    for (const b of o.scene.bodies) {
      if (!solid(b) || !terrainBody(b)) continue;
      const d = v3.len(v3.sub(cam.p, b.c)), alt = d - b.R;
      if (b.R * this.R.focal / Math.max(d, 1e-6) < 5) continue; // (a speck: the ball's)
      // (terrain version 3 from high up: its relief is laid over the ball while the world is big enough on the screen to show it, gpu-terrain-light.js; 0 elsewhere)
      const relief = versionOf(b) >= TERRAIN_V3 && lightFlags().on ? Math.max(0, Math.min(1, (b.R * this.R.focal / Math.max(d, 1e-6) - 60) / 80)) : 0;
      if (!far && coverAt(alt) <= 0 && !relief) continue;
      if (!best || alt < best.alt) best = { body: b, alt, relief };
    }
    return best && gpuTerrain() ? best : null;
  }
  /** The unified terrain's frame: true once drawn into the one GPU frame (stats.terrain says how it went). */
  terrainDraw(o, air) {
    const T = this.terr, G = gpuTerrain();
    if (!T || !G) return false;
    const { body } = T, { cam } = o, R = this.R, t0 = performance.now();
    const params = terrainParamsOf(body);
    if (!params) return false;
    const rel = v3.sub(cam.p, body.c), eyeB = rotate(rel, body.axis, -body.spin), nb = v3.norm(eyeB), Rm = body.R * 1000;
    const eye = [eyeB[0] * 1000, eyeB[1] * 1000, eyeB[2] * 1000];
    const fB = rotate(cam.f, body.axis, -body.spin), rB = rotate(cam.r, body.axis, -body.spin), uB = rotate(cam.u, body.axis, -body.spin);
    const v3on = params.v3, E = Math.max(v3on ? boundKm(body) : body.relief * 1.15, 0.05) * 1000; // (version 3's ground stands higher and steeper than the world's relief: geology.js)
    const t1 = performance.now();
    const sel = selectPatches({ Rm, E, eye, f: fB, r: rB, u: uB, focal: R.focal, W: R.w, H: R.h, maxL: maxLevel(Rm), heightM: v3on ? (d, sM) => heightSmooth3(body, d, sM ?? finestSpacingM(body))[0] * 1000 : (d) => relief(body, d) * 1000, // (version 3: the smooth ground at the patch's own scale, a fraction of the cost)
      tag: `${body.id}:${body.seed}:${params.version}`, slope: v3on ? (params.rv ? V3_SLOPE_RIV : V3_SLOPE) : null });
    const tSel = performance.now() - t1;
    const Lb = rotate(v3.norm(v3.mul(body.c, -1)), body.axis, -body.spin);
    const tex = bodyTexture(body.b, this.o.scene.texSeed), pal = typePalette(body.b), rock = pal.dark || mul(pal.land || pal.base || [120, 110, 100], 0.7);
    const atmo = atmoOf(body), hazeC = atmo ? skyOf(body.b) : null, dust = atmo ? dustOf(body.b) : 0, alt = T.alt;
    const hor = Math.sqrt(2 * body.R * Math.max(0.05, alt) + 1);
    const L0 = atmo ? lookOfAny(body.b) : null;
    const aer = { beta: atmo && body.seas ? hazeBeta(atmo) : 0, skyC: atmo ? skyOf(body.b) : null, skyA: atmo ? (L0 && L0.skyK != null ? L0.skyK : atmo) : 0, atmo, limb: pal.limb || null, rimC: atmo ? rimOf(body.b) : null, zE: alt * 1000, zG: Math.max(0, relief(body, nb)) * 1000 };
    const c = { body, eyeB, atmo, air, fB, rB, uB, Lb, tex, pal, rock, hazeC, dust, hor, lamps: [], landC: mul(pal.land || pal.base || [120, 110, 100], 0.9), aer };
    const cover = coverAt(alt, terrainFarWanted());
    const ok = G.drawTerrain(R, { c, view: { W: R.w, H: R.h, focal: R.focal }, body, eye, patches: sel.list, tau: sel.tau, cover, params, alt, relief: T.relief });
    this.stats.terrain = { ok, reason: ok ? '' : `the card failed: ${G.error || '?'}`, ms: +(performance.now() - t0).toFixed(2), selMs: +tSel.toFixed(2), patches: sel.list.length, visited: sel.visited, culled: sel.culled, tau: +sel.tau.toFixed(2), alt: +alt.toFixed(3), cover: +cover.toFixed(2), ...(G.last || {}), px: R.w * R.h };
    return ok;
  }
  /** ground()'s hook (render.js): the unified surface of the near world, drawn once a frame, over the ball the card has drawn; false (the old ground draws) where it was not drawn. */
  unifiedGround(near, o, air) {
    if (!this.terr || !near || near.body !== this.terr.body) return false;
    if (!this.terrDone) this.terrDone = this.terrainDraw(o, air);
    return this.terrDone;
  }
  /**
   * The handoff's share this frame (handoff-fade.js handoffK: the near world's share of the pixels, 1 every pixel its own as before): only where the near world is the card's in the one GPU frame (the
   * ground drawn by depth over a ball the card drew), not on the unified surface (its own fade) and not where ?handfade=0 asks for the old switch.
   */
  handFor(near, o) {
    if (!(near && near.body && this.F && o.post && o.post.gpu && o.post.ground && gpuGround())) return 1;
    if (this.terr && this.terr.body === near.body) return 1;
    const forced = handoffForced();
    return forced !== null ? forced : handoffK(near.alt, near.body.R, handoffFadeWanted());
  }
  worlds0(o, air, list, near) {
    const gpu = !!(o.post && o.post.gpu), G = gpu ? gpuWorlds() : null, GG = gpu ? gpuGiant() : null, OO = gpu ? gpuOcean() : null;
    this.stats.gpuWorlds = null; this.stats.gpuRun = null; this.stats.gpuGiant = null; this.stats.gpuGiantRun = null; this.stats.gpuOcean = null; this.stats.gpuOceanRun = null;
    this.stats.gpuReadbacks = 0; this.stats.gpuRingPasses = 0;
    this.stats.gpuGround = null; // (set by groundOnCard where this frame has a near ground)
    if (!G && !GG && !OO) return super.worlds(o, air, list, near);
    const R = this.R, view = { W: R.w, H: R.h, FOCAL: R.focal, cam: o.cam, rings: !!gpuRings(), meshed: !!G && o.post.ball !== false, frame: !!this.F };
    // (the ground's own world and a giant you're down in drawn as ever, where they fall in the order)
    // (the ground's own world: set up as the ground's ball for the card's pass, o.post.ball, where the card draws worlds; drawn as ever (ball, or ground then ball) where the pass isn't sent: worldsSpan)
    const steps = list.map(({ b }) => {
      if (inClouds(b, o.cam)) return this.airStep(b, o, air); // (a giant you're in the air of: on the card's air where it can, airStep)
      if (!(near && near.body === b)) return { b, S: this.sphereSetup(b, o, false, air) };
      // (a water world's ball near the sea, where the card's sea takes the frame: dropped. Its far sea draws the water to the horizon; the step left is its ground's (and sea's) alone)
      if (this.seaHasBall(b, o)) return { b, S: null, ground: true };
      let ball = G && o.post.ball !== false ? this.sphereSetup(b, o, true, air) : null;
      // (the handoff's band (handoff-fade.js): the ball as it was above the handoff (radius R, the same picture on the same pixels), its depth on the lowest the ground goes (zR), the near world
      // dithered in over it; the ball set up for the ground (twin) kept for the processor, should the card not draw this one: drawSteps)
      const k = ball && ball.kind === 'disc' ? this.handFor(near, o) : 1;
      if (k < 1) {
        const S2 = this.sphereSetup(b, o, false, air);
        if (S2 && S2.kind === 'disc') { S2.meshed = true; S2.zR = ball.rad / S2.rad; S2.twin = ball; ball = S2; this.handK = k; this.stats.handoff = { k: +k.toFixed(3) }; }
      }
      // (a ground's world with seas: its ball is the card's ocean pass's (gpu-ocean.js canDrawOcean), the ground drawn over it by groundAfter; the processor's seaFar for a screenful of ball was
      // 100 to 150 ms a frame on the way down: docs/perf/cpu-hotspots/)
      if (ball && ball.kind === 'disc' && OO && canDrawOcean(ball, { W: R.w, H: R.h, FOCAL: R.focal, meshed: true })) return { b, S: ball, ground: true };
      return ball && ball.kind === 'disc' ? { b, cpu: true, ball } : { b, cpu: true };
    });
    let pos = 0, gi = -2, gr = null; // (gi: the next giant the card can draw; -2 not looked for from here on, -1 none left)
    while (pos < steps.length) {
      // the next giant the card can draw: the worlds before it in a run of their own
      if (gi !== -1 && gi < pos) {
        gi = -1; gr = null;
        if (GG || OO) for (let i = pos; i < steps.length && !gr; i++) { gr = (GG && planGiant(steps[i], i, view)) || (OO && planOcean(steps[i], i, view)) || null; if (gr) gi = i; } // (a water world's pass, gpu-ocean.js, is one of those too)
      }
      const stop = gi < 0 ? steps.length : gi;
      // (the ground's own world's ball: the worlds before it in a run, the ball in a run of its own, so a star too small for a disc, which ends a run, doesn't keep it from the card)
      const bi = steps.findIndex((x, i) => i >= pos && x.ball), end = bi > pos && bi < stop ? bi : stop;
      this.worldsSpan(G, steps, pos, end, o, air, near, view);
      if (end < stop) { pos = end; continue; }
      if (gi < 0) break;
      gr.steps = steps; // (for a stand-in card that draws it with the processor's own drawers: the tests', the parity page's)
      if (gr.ocean) { this.oceanPass(OO, gr, steps, gi, o, air, near); pos = gi + 1; continue; }
      const sent = !!this.F || worthSending(gr, GG.cost); // (in the one GPU frame a pass costs no trip: always the card's)
      this.stats.gpuGiantRun = { box: gr.box, px: gr.px, sent, ok: false };
      if (!sent) this.drawSteps(steps, gi, gi + 1, o, air, near);
      else {
        const t0 = performance.now(), ok = GG.drawGiant(R, gr, o);
        if (ok) {
          this.stats.gpuReadbacks++; if (gr.ring) this.stats.gpuRingPasses++;
          // (its rings over it, the pixels they have always had: the ball's depth is in the raster, a ring nearer than it laid over its color;
          // where the card drew them in the same trip, nothing to lay)
          if (gr.S.ring && !gr.ring) this.sphereFill({ ...gr.S, ringsOnly: true, halo: false }, o);
          this.sphereAfter(gr.S, o);
        } else this.drawSteps(steps, gi, gi + 1, o, air, near);
        this.stats.gpuGiant = +(performance.now() - t0).toFixed(2);
        this.stats.gpuGiantRun.ok = ok;
      }
      pos = gi + 1;
    }
  }
  /**
   * A world with seas, clouds and air on the card (gpu-ocean.js planOcean: its disc from orbit or a medium range, never
   * the ground's own world or one under the handoff altitude), where it's worth the trip (worthSending, by the card's
   * cost); drawn here instead where it isn't or the card fails, in the same frame. this.stats.gpuOcean: the pass in ms (null
   * with none); gpuOceanRun: { box, px, work, body, sent, ok } for the last one planned.
   */
  oceanPass(OO, gr, steps, gi, o, air, near) {
    const sent = !!this.F || worthSending(gr, OO.cost);
    this.stats.gpuOceanRun = { box: gr.box, px: gr.px, work: gr.work, body: gr.S.b.id, sent, ok: false };
    if (!sent) return this.drawSteps(steps, gi, gi + 1, o, air, near);
    const t0 = performance.now(), ok = OO.drawOcean(this.R, gr, o);
    if (!ok) this.drawSteps(steps, gi, gi + 1, o, air, near); // (a ground's ball: drawSteps lays its ground over it)
    else if (steps[gi].ground) this.groundAfter(o, air, near); // (the ball the card drew: the ground over it, as worldsSpan has it)
    this.stats.gpuOcean = +(performance.now() - t0).toFixed(2);
    this.stats.gpuOceanRun.ok = ok;
  }
  /**
   * Steps a to b of the worlds' list. In the one GPU frame every stretch the card can draw goes there, run after run (nothing is read back for it, so no run is too small to send, and specks,
   * a star's among them, are drawn in one); outside it, the one stretch worth a trip. The rest here.
   */
  worldsSpan(G, steps, a, b, o, air, near, view) {
    if (a >= b) return;
    const plain = a === 0 && b === steps.length ? steps : steps.slice(a, b);
    // (the ground's own world offered to the pass as its ball: { b, S: the meshed ball, ground: true }; its ground is drawn over it by drawSteps/groundAfter, after the ball, wherever the ball is drawn)
    const span = G && plain.some((x) => x.ball) ? plain.map((x) => (x.ball ? { b: x.b, S: x.ball, ground: true } : x)) : plain;
    const inFrame = !!(G && this.F), v = { ...view, meshed: span !== plain, frame: inFrame };
    let at = 0;
    for (;;) {
      const run = G && at < span.length ? planRun(span, v, at) : null, sent = !!run && (inFrame || worthSending(run, G.cost));
      if (run) this.stats.gpuRun = { n: run.entries.length, box: run.box, px: run.px, sent, ok: false, ball: run.steps.slice(run.i0, run.i1).some((x) => x.ground) };
      if (!sent) break;
      this.drawSteps(span, at, run.i0, o, air, near);
      this.drawRunOnCard(G, run, span, o, air, near, view);
      at = run.i1;
      if (!inFrame) break;
    }
    if (at === 0) return this.drawSteps(plain, 0, plain.length, o, air, near);
    this.drawSteps(span, at, span.length, o, air, near);
  }
  /** One of planRun's runs drawn by the card (or here, where it fails), and the glare's places its stars leave. */
  drawRunOnCard(G, run, span, o, air, near, view) {
    const R = this.R, t0 = performance.now();
    // (a star's middle pixel, and its depth before the run: should something nearer be drawn there already, the glare goes by that)
    const ks = run.stars.map((S) => this.starMark(S, 0).k), pre = this.F ? null : ks.map((k) => (k >= 0 ? R.depth[k] : 0)); // (in the GPU frame the raster holds none of it: the card tests the glare itself)
    const ok = G.drawRun(R, run, o);
    const izOf = (S) => (S.kind === 'speck' ? S.iz : starIz(S, view));
    // the glare's place, as sphereAfter leaves it: the depth the card left at the star's middle pixel, the star's own
    // (the light shafts take the star's pixels nearer than that as standing in front of it, so it must be the very
    // depth the processor would leave, not padded); where something nearer in the run was drawn over that pixel, the
    // star's depth worked out here
    if (ok) { this.stats.gpuReadbacks++; if (run.ring) this.stats.gpuRingPasses++; }
    if (ok && this.F) run.stars.forEach((S, i) => { this.starAt = this.starMark(S, ks[i] < 0 ? 0 : Math.fround(izOf(S))); });
    else if (ok) run.stars.forEach((S, i) => {
      const k = ks[i], z = k >= 0 ? R.depth[k] : 0, iz = izOf(S);
      this.starAt = this.starMark(S, k < 0 ? 0 : Math.abs(z / iz - 1) < 1e-3 ? z : Math.max(pre[i], Math.fround(iz)));
    });
    else this.drawSteps(span, run.i0, run.i1, o, air, near);
    this.stats.gpuWorlds = +((this.stats.gpuWorlds || 0) + performance.now() - t0).toFixed(2);
    this.stats.gpuRun.ok = ok;
    // (the ball the card drew: the ground over it, in the frame where the card draws that too)
    if (ok && span.slice(run.i0, run.i1).some((x) => x.ground)) this.groundAfter(o, air, near);
  }
  /**
   * A black hole on the graphics card (gpu-hole.js, gpu-hole-draw.js), where the RENDERER is GPU and the card can run it: the
   * lens, the shadow, the traced gas for every pixel, the flares and the jets, in one pass over the hole's box, and no grid of
   * cells to go stale as the view turns. False where it isn't (or the card fails: the raster is then as it was and the
   * processor draws the hole in this frame). this.stats.gpuHole: the card's pass in ms (null with none).
   */
  holeOnCard(o, Ls, V, jets, iz, izNear) {
    this.stats.gpuHole = null;
    const G = o.post && o.post.gpu ? gpuHole() : null;
    if (!G) { this.cpuSync('hole'); return false; }
    this.flushLayers(); // (what the processor drew before it, laid in first: the lens bends it)
    const R = this.R, plan = planHole({ W: R.w, H: R.h, cx: Ls.cx, cy: Ls.cy, L: Ls.L, iz, izNear, t: o.t || 0, V, jets });
    if (!plan) return true; // (nothing of it on the picture)
    const t0 = performance.now(), ok = G.drawHole(R, plan);
    this.stats.gpuHoleBox = ok ? plan.draw : null;
    if (ok) this.stats.gpuHole = +(performance.now() - t0).toFixed(2);
    else this.cpuSync('hole'); // (the card failed: the frame back, the processor draws the hole)
    return ok;
  }
  /** The Trailglass Beetle made ready ahead of its deploy (beetle-warm.js), a millisecond or two of this frame: its polygons, its baked meshes and their card copies. True once all is ready. */
  warmBeetle(ms) { return warmBeetle(() => gpuModels(), ms); }
  /** The near world (render.js groundBody, from 300 km up): its animals' models made ready a slice a frame on the card's frames, so their first sight costs nothing (herd-warm.js). */
  groundBody(o) {
    const near = super.groundBody(o);
    if (near && this.G && this.F && gpuModels()) {
      const b = near.body, list = herdSpeciesOf(b).length ? herdSpeciesOf(b).concat(fliersOf(b)) : WILD.on ? wildSpeciesOf(b) : [];
      for (const sp of list) wantFauna(sp, () => gpuModels());
      warmFauna(() => gpuModels(), 2);
    }
    return near;
  }
  /**
   * The stations, the ships and the rest of the models and the ring's rocks on the graphics card (gpu-models.js), where
   * the RENDERER is GPU and the card can run them: all of them in ONE pass over one box of the picture (the card's frame
   * takes the raster's colors and depths up before it, once, and the box comes back once after), tested against what's
   * drawn already and drawn over by what the processor draws after (the shadows, the burns, the lights, the HUD). What
   * the card can't draw (the creatures, the specks, the points of light too far to be shapes) is drawn here after it, as
   * ever. False where the card isn't chosen, the scene isn't worth the trip (worthSending, by the card's cost) or the
   * card fails: nothing was drawn and the caller draws it all on the processor, in the same frame. this.stats.gpuModels:
   * the pass in ms (null with none), this.stats.gpuScene: { instances, polys, box, px, sent, ok, uploads, readbacks }.
   */
  sceneOnCard(o, stations, rest) {
    this.stats.gpuModels = null; this.stats.gpuScene = null; this.stats.gpuLeft = null;
    const G = o.post && o.post.gpu ? gpuModels() : null;
    if (!G) return false;
    this.flushLayers();
    const R = this.R, store = G.store || (this.sceneStore || (this.sceneStore = new ModelStore()));
    // (the creatures' shapes are the card's too, GPU stage 5e: faded ones mixed in by their share; not where a giant's air is still marched on the processor, or with o.post.creatures off)
    const fauna = !(this.airFrame && !this.airCard) && !(o.post && o.post.creatures === false) && !!this.leftoverX(o);
    const AL = this.airLightOf(o); // (a giant's air on the card: the hulls in it lit by it pixel by pixel, GPU stage 5f)
    // (GPU stage 5g: the herds' beasts the detail pass noted, and a shipyard ship's cockpit, are instances of this pass too)
    const HP = this.herdPend, wb = HP && WILD.on && HP.body && HP.frame && !HP.drawn && this.herdsOn(o) && !herdSpeciesOf(HP.body).length ? HP.body : null; // (a generated life world: its own animals in place of the plain beasts, fauna)
    const own = HP && !wb && HP.body && HP.frame && !HP.drawn && this.herdsOn(o) ? fliersOf(HP.body) : []; // (a world with its own species may have its own fliers: the Methane Skimmer)
    const wild = wb ? wildAnimals(wb, HP.eyeB, HP.t, HP.herds) : own.length ? own.reduce((out, sp) => wildFliers({ flier: sp }, HP.body, HP.eyeB, HP.t, out), []) : null;
    const hp = HP && (HP.herds.length || HP.kin.length || (wild && wild.length)) && !HP.drawn && this.herdsOn(o) ? HP : null, beasts = hp && !wild ? herdBeasts(hp, MODE) : null;
    const kin = hp ? (wild && wild.length ? hp.kin.concat(wild) : hp.kin) : null;
    const herds = kin && kin.length ? herdInstances(kin, hp.frame, wild ? HP.eyeB : hp.eye, R.focal) : null; // (the herds by species: herds.js; a generated world's: wild-herds.js)
    const ck = o.cockpit && lastOn(o.post, 'cockpit') && this.F && this.G ? o.cockpit : null, ckSets = ck ? cockpitSet(ck.mesh) : null;
    const ckInst = ck ? cockpitInstances(ck, o.cam, MODE) : null, cockpit = ck ? ckSets.map((e) => ({ ...e, I: ckInst.find((x) => x.which === e.which).I })) : null;
    const ps = this.planetshineOf(o); // (the light the worlds throw back on the models, and a world's shadow on them: planetshine.js)
    this.psNow = ps; // (the trails' smoke takes the same light: render.js drawTrails)
    const sky = this.skylightOf(o, ps); // (the surroundings' own light on them, and their reflection: skylight.js)
    const left = SpaceRenderer.oldFallbacks ? null : {}; // (a plan with nothing on the picture still says what the processor draws: below)
    const radii = (this.taaRad = new Map()); // (each model's radius as the card draws it: TAA follows the move of what is inside it, taaThings)
    const plan = planScene(store, this.ringField ? { ...o, rocks: null } : o /* (a ring's field on the card draws its rocks: ringRocksOnCard) */, { view: { W: R.w, H: R.h, FOCAL: R.focal }, lodFocal: this.lodFocal, AF: this.airFrame, stations, models: rest, M: MESHES, rockShapes: SpaceRenderer.shapes(), fauna, airLight: !!AL, beasts, herds, cockpit, baked: !!(o.post && o.post.baked), ps, sky: !!sky, left, radii });
    if (!plan) return left && left.cpu ? this.leftOnly(o, left) : false;
    if (AL) plan.airLight = AL;
    if (sky) plan.sky = sky;
    const sent = plan.track || plan.last || plan.glb || this.F ? true : sceneWorth(plan, G.cost); // (a race's track was handed over for the card by a session that knew it could: always sent; so is a cockpit or a herd, which the processor would have to draw into a layer of its own)
    this.stats.gpuScene = { instances: plan.n, polys: plan.polys, box: plan.box, px: plan.px, sent, ok: false, uploads: 0, readbacks: 0, draws: plan.draws.length, track: plan.track ? { ...plan.track.stats, parts: plan.track.parts, bytes: plan.track.bytes, bakes: plan.track.bakes } : null };
    if (!sent) return false;
    const t0 = performance.now(), F = G.frame, c0 = F ? { ...F.counts } : null;
    const ok = G.drawScene(R, plan, o);
    if (!ok) return false;
    this.stats.gpuModels = +(performance.now() - t0).toFixed(2);
    Object.assign(this.stats.gpuScene, { ok: true, uploads: F ? F.counts.uploads - c0.uploads : 1, readbacks: F ? F.counts.readbacks - c0.readbacks : 1, meshUploads: G.last ? G.last.uploads : null, bytesUp: G.last ? G.last.bytes : null, skinBytes: G.last ? G.last.skinBytes || 0 : 0 });
    for (const m of plan.on) if (m.flash > 0) this.flashes.push({ p: m.p, k: m.flash });
    // (the creatures the card drew: their own light is still the processor's, recorded as blends)
    for (const m of plan.on) if (m.mesh === 'fauna') { this.inBlend(() => this.faunaLight(m, o)); this.leftovers.fauna = (this.leftovers.fauna || 0) + 1; }
    if (plan.nRocks) this.rocksDone = true;
    if (hp) { hp.drawn = true; this.leftovers.herds = (this.leftovers.herds || 0) + (beasts ? beasts.length : 0); if (herds) this.leftovers.animals = kin.length; if (wild) this.leftovers.wild = wild.length; }
    if (cockpit) { this.cockpitDone = true; this.leftovers.cockpit = (this.leftovers.cockpit || 0) + cockpit.length; }
    // (what the card can't draw: the far stations' specks, the creatures, the points of light: here, over it)
    for (const st of plan.cpuStations) this.station(o, st);
    for (const m of plan.cpu) this.model(m, o);
    return true;
  }
  /**
   * Where the card has nothing of the scene on the picture this frame (every model and station it would draw is off the picture or behind the eye: a free camera
   * turned from the ship, the ship behind the eye in orbit), what is left is drawn as a drawn plan's leftovers are: the far stations' specks, the points of light too
   * far to be shapes, the flashes and the creatures' own light. The processor no longer walks every polygon of every model and station only to find each off the
   * picture (the old fallback: 3 ms a frame for the survey ship behind the eye in Earth orbit on SwiftShader, docs/engine/models-card.md). Returns true (drawn).
   */
  leftOnly(o, left) {
    this.stats.gpuLeft = { models: left.cpu.length, stations: left.cpuStations.length, culled: left.on.length };
    for (const m of left.on) if (m.flash > 0) this.flashes.push({ p: m.p, k: m.flash });
    for (const m of left.on) if (m.mesh === 'fauna') { this.inBlend(() => this.faunaLight(m, o)); this.leftovers.fauna = (this.leftovers.fauna || 0) + 1; }
    if (left.nRocks) this.rocksDone = true; // (their shapes all off the picture: rocks() draws only the specks)
    for (const st of left.cpuStations) this.station(o, st);
    for (const m of left.cpu) this.model(m, o);
    return true;
  }
  /**
   * Whether the card draws a ring's (or a belt cluster's) field of rocks this frame (docs/ring-rocks/README.md), known before the models' pass (which then leaves the
   * ring's rocks to it): the GPU frame, the drawer built, its shape table on the card, a ring within the field's reach of the eye. Null where not: the rocks are
   * drawn as before (the models' pass, or the processor). this.stats.ringRocks: the pass's numbers.
   */
  ringRocksPlan(o) {
    this.stats.ringRocks = null;
    if (!(o.post && o.post.gpu) || o.ringRocks === false || !RING_ROCKS.on) return null;
    // (the pool made a shape a frame where the loading screen did not make it (src/render/warm-list.js): a page opened straight into flight)
    if (!ringRockPoolReady(0) && gpuRingRocks()) { this.poolJob = this.poolJob || poolSteps(0); if (this.poolJob.next().done) this.poolJob = null; }
    const at = ringFieldAt(o.scene, o.cam.p);
    if (!at) return null;
    const D = gpuRingRocks(), pool = ringRockPoolReady(0);
    if (!D || !pool || !D.tableReady()) return null;
    return { D, pool, at, drawn: false };
  }
  /** The ring's rocks on the card: the field round the eye (ring-field.js planField) and the solid rocks a craft has round it that are not the field's (ring version 1), in one pass. */
  ringRocksOnCard(o) {
    const P = this.ringField, R = this.R, { cam, scene } = o, at = P.at, ring = at.ring, t0 = performance.now();
    const S = fieldOf(ring, scene), shapes = P.pool.shapes, L = { x: at.x, y: at.y, z: at.z };
    const view = { f: cam.f, r: cam.r, u: cam.u, focal: R.focal, W: R.w, H: R.h, t: o.t || 0 };
    // (the solid rocks of ring version 1 and the ore fragments drifting: rows of their own, each its shape from its seed, its look from the ring's mix)
    const extra = [];
    for (const k of o.rocks || []) {
      if (k.field) continue; // (version 2's are the field's own: drawn by it)
      const dv = [(k.p[0] - cam.p[0]) * 1000, (k.p[1] - cam.p[1]) * 1000, (k.p[2] - cam.p[2]) * 1000], rad = k.r * 1000, dist = Math.hypot(dv[0], dv[1], dv[2]);
      const zc = dv[0] * cam.f[0] + dv[1] * cam.f[1] + dv[2] * cam.f[2];
      if (zc < -rad || (2 * rad * R.focal) / Math.max(1, dist) < 1) continue;
      const ore = !k.id && !!k.tint; // (an ore fragment drifting (pilot/view.js rocksToDraw): its ore's color, rock)
      const shape = k.seed % SHAPES, look = k.look || rockLook(S.mix, structTint(ring, at.rr), k.seed >>> 0, S.cold);
      const p = lodPlanR(shapes[shape].err, rad, dist, R.focal), ax = [Math.sin(k.seed), Math.cos(k.seed * 1.7), Math.sin(k.seed * 0.3) + 0.2], al = Math.hypot(ax[0], ax[1], ax[2]);
      extra.push({ rel: dv, D: 2 * rad, shape, mat: ore ? MAT.silicate : look.mat, c: ore ? k.tint.map((v) => v / 255) : look.c, frost: ore ? 0 : look.frost, axis: ax.map((v) => v / al), ang: (k.seed % 6283) / 1000 + (k.spin || 0) * (o.t || 0), fade: 0, px: (2 * rad * R.focal) / Math.max(1, dist), z: k.l ? k.l[2] / Math.max(0.005, S.thick / 2) : 0, lod: p.lod }); // (its height in the layer: the light that filters down to it)
    }
    if (RING_ROCKS_DEBUG.extra) for (const x of RING_ROCKS_DEBUG.extra(cam, R.focal, shapes)) extra.push({ ...x, z: x.z ?? at.z / Math.max(0.005, S.thick / 2) });
    const plan = RING_ROCKS_DEBUG.field ? planField(ring, S, L, view, shapes, { extra }) : planField(ring, S, { x: 1e12, y: 1e12, z: 1e9 }, view, shapes, { extra });
    // the frame's numbers: the star, the ring's world (its shadow and its light), the layer (its thickness, optical depth and haze here)
    const star = scene.star || { c: [0, 0, 0], R: 7e5 }, Ld = [star.c[0] - cam.p[0], star.c[1] - cam.p[1], star.c[2] - cam.p[2]], dS = Math.hypot(Ld[0], Ld[1], Ld[2]) || 1;
    let tau = 0.05, dust = 0.3, tint = ring.tint || [180, 170, 160];
    if (!ring.cluster) {
      const G = ring.cardG || (ring.cardG = cardGeom(ring.geom)), b = ringBandAtR(G, at.rr / ring.body.R);
      if (b) { tau = Math.min(3, b.tau || 0); dust = b.dustFrac ?? (b.dust ? 0.8 : 0.1); tint = b.tint; } else tau = 0;
    } else tau = 0.04 * (ring.density ? ring.density(at.rr) : 0);
    // (the layer's light where the eye is: the lit face's 0.5 + 0.5 |cos|, the unlit face only what comes through (scatter.js ringLight's transmission, tau exp(-tau / mu)), the middle between)
    const mu = Math.abs((Ld[0] * ring.axis[0] + Ld[1] * ring.axis[1] + Ld[2] * ring.axis[2]) / dS), sunSide = Math.sign((Ld[0] * ring.axis[0] + Ld[1] * ring.axis[1] + Ld[2] * ring.axis[2]));
    const hzK = Math.max(-1, Math.min(1, (at.z * sunSide) / Math.max(0.005, S.thick / 2))), litFace = 0.5 + 0.5 * mu, thruFace = 0.12 + 0.9 * tau * Math.exp(-tau / Math.max(0.08, mu));
    const lit = ring.cluster ? litFace : thruFace + (litFace - thruFace) * (0.5 + 0.5 * hzK);
    const planet = ring.cluster ? null : { c: ring.body.c, R: ring.body.R };
    let shine = 0;
    if (planet) { const pc = [cam.p[0] - planet.c[0], cam.p[1] - planet.c[1], cam.p[2] - planet.c[2]], pl = Math.hypot(...pc) || 1, ps = Math.hypot(...planet.c) || 1; shine = 0.5 * (1 - (pc[0] * planet.c[0] + pc[1] * planet.c[1] + pc[2] * planet.c[2]) / (pl * ps)) * Math.min(1, (planet.R / pl) * 4); }
    const nums = frameNumbers({ eye: cam.p, L: Ld, sunK: 1, planet, sunTan: (star.R || 7e5) / dS, axis: ring.axis, thick: S.thick, tau, hz: at.z, haze: tint.map((c) => c * lit), dust, shine, shineC: [190, 175, 150], t: o.t || 0 });
    this.flushLayers();
    const ok = P.D.drawRocks(R, plan, nums, view);
    P.drawn = ok;
    this.stats.ringRocks = { ok, ms: +(performance.now() - t0).toFixed(2), rows: plan.rows.length, lods: plan.lods, fading: plan.fading, cut: plan.cut, made: plan.made, waiting: plan.waiting, cols: S.cols.size, thick: S.thick, ring: ring.name, draws: P.D.last.draws, tris: P.D.last.tris, bytes: P.D.last.bytes, extra: extra.length };
    return ok;
  }
  /**
   * The trackside pieces of a course made from a file (o.props: trackside.js, handed by the race session): the card's alone, one instanced draw a piece and level in the one GPU frame, after the
   * models. this.stats.gpuProps: { triangles, draws, instances, placed, culled, byLevel, ms, ok }. False where the card is not the frame or fails: nothing is drawn.
   */
  propsOnCard(o) {
    this.stats.gpuProps = null;
    const h = o.props, D = o.post && o.post.gpu && h ? gpuProps() : null;
    if (!D) return false;
    this.flushLayers();
    const R = this.R, t0 = performance.now(), plan = planProps(h.P, { eye: h.eye, f: h.f, r: h.r, u: h.u, W: R.w, H: R.h, focal: R.focal, lit: h.lit, arm: h.arm, sea: h.sea });
    const ok = D.drawProps(R, plan, h);
    this.stats.gpuProps = { triangles: plan.tris, draws: ok ? D.last.draws : 0, instances: plan.placed, placed: plan.placed, culled: plan.culled, byLevel: plan.byLevel, ms: +(performance.now() - t0).toFixed(2), ok, bytes: D.last.bytes };
    return ok;
  }
  /**
   * The things drawn after the clouds (the models and the cockpit, the props, the city) fade into the cloud they stand in (gpu-sea-draw.js cockpitVeil), your own craft less, so it stays readable.
   * Its reach from the eye: how far its middle is and its size again.
   */
  cloudFadeOnCard(o) {
    const S = o.post && o.post.gpu ? gpuSea() : null;
    if (!S || !S.cockpitVeil) return;
    const c = o.craft, b = c && c.fr && c.fr.kind === 'spin' && o.scene.byId[c.fr.id]; // (on or over a world, where the clouds are: the craft's place is in its turning frame)
    const d = b ? v3.len(v3.sub(v3.add(b.c, fromBody(b, c.p)), o.cam.p)) * 1000 : 0;
    S.ownReach = d > 0 && d < 2000 ? d + 90 : 0;
    const R = this.R;
    S.cockpitVeil(R);
  }
  /**
   * A settled world's city (src/city/, gpu-city-draw.js) near the eye: the card's alone (the processor draws none), one instanced draw a visible tile in the one GPU frame, after the
   * models and the trackside pieces. this.stats.gpuCity: { ok, ms, draws, tris, instances, tiles, culled, bytes (records sent: the first frame only), buildings, signs }. False where there is no city near, the
   * card is not the frame or it fails: nothing is drawn.
   */
  cityOnCard(o, near) {
    this.stats.gpuCity = null; this.stats.gpuSmog = null; this.cityEar = null;
    const D = o.post && o.post.gpu && near && near.body && o.scene.bases ? gpuCity() : null;
    if (!D) return false;
    const hand = cityHand(o, near.body, this.R);
    if (!hand) return false;
    // (the city's weather: one conditions struct for the frame (src/city/conditions.js, in the hand), read by every pass, the people, the traffic and the sound; o.post.wet stays the hook it was and now carries the streets' wet)
    const cond = hand.cond, wh = strHash(`${hand.plan.seed}:wind`) >>> 0, wang = ((wh & 0xffff) / 65536) * Math.PI * 2;
    hand.windDir = [Math.cos(wang), Math.sin(wang)];
    if (o.post.wet == null || o.post.wetFromWeather) { o.post.wet = cond.wet; o.post.wetFromWeather = true; }
    this.flushLayers();
    const t0 = performance.now(), ok = D.drawCity(this.R, hand.plan, hand);
    this.stats.gpuCity = { ok, ms: +(performance.now() - t0).toFixed(2), ...D.last, buildings: hand.plan.stats.buildings, signs: hand.plan.stats.signs };
    // (what the city sounds like from here: the ear's place and axes in the port's frame, the clock and the hour, the city's life; src/audio/city-ear.js, read by the flight's sound each frame; weather is o.post.wet until a weather source exists)
    this.cityEar = { plan: hand.plan, life: lifeOf(hand.plan), t: hand.time, hour: hand.hour, e: hand.cam.e, f: hand.cam.f, r: hand.cam.r, u: hand.cam.u, air: near.body.atmosphere === 'thin' ? 0.8 : 1, rain: o.post.wet || 0, storm: cond.storm, wind: cond.wind, gust: cond.gust, fog: cond.fog, snow: cond.snow, cond, at: performance.now() };
    // (the city's life: its traffic, trains, people, flyers, ships and blimps as boxes in one more instanced draw; o.post.cityLife === false leaves it out)
    this.stats.gpuCityLife = null;
    const LD = ok && o.post.cityLife !== false ? gpuCityLife() : null;
    if (LD) {
      const t1 = performance.now(), life = lifeOf(hand.plan);
      life.traffic.obstacles = o.post.cityStreets !== false && gpuStreet() ? (hand.plan._busObst ||= busObstacles(hand.plan)) : null; // (the street pass's buses: the cars queue behind them)
      const fr = life.frame(hand.time, hand.hour, hand.cam.e, { rover: o.post.cityRover !== false, cond }), simMs = performance.now() - t1;
      const ok2 = LD.drawLife(this.R, life, fr, hand);
      this.stats.gpuCityLife = { ok: ok2, ms: +(performance.now() - t1).toFixed(2), simMs: +simMs.toFixed(2), ...LD.last, counts: fr.counts, hour: +hand.hour.toFixed(2) };
    }
    // (the industrial yard's smoke: puffs on each stack, drifting with the city's wind, lit by the star; o.post.smog === false leaves it out)
    this.stats.gpuSmog = null;
    const SD = ok && o.post.smog !== false ? gpuLights() : null;
    if (SD) {
      const t2 = performance.now(), h = strHash(`${hand.plan.seed}:wind`) >>> 0, ang = ((h & 0xffff) / 65536) * Math.PI * 2, sp = (3.5 + 3.5 * (((h >>> 16) & 0xff) / 255)) * (0.4 + 0.8 * cond.wind);
      hand.smog = { wind: [Math.cos(ang) * sp, Math.sin(ang) * sp], day: smoothDay(hand.sunEl), glow: hand.pal.lit[0], glowK: 0.45 * (1 - 0.6 * cond.fog) };
      const ok3 = SD.drawSmoke(this.R, hand.plan, hand);
      this.stats.gpuSmog = { ok: ok3, ms: +(performance.now() - t2).toFixed(2), puffs: SD.last.puffs, bytes: SD.last.smokeBytes };
    }
    // (the streets: sidewalks, trees, lamps and their pools, benches, stalls, stops and the people who use them, one more pass after the city's life; o.post.cityStreets === false leaves it out)
    this.stats.gpuStreets = null;
    const StD = ok && o.post.cityStreets !== false ? gpuStreet() : null;
    if (StD) { const t4 = performance.now(), ok4 = StD.drawStreets(this.R, hand, { wet: o.post.wet || 0, rain: cond.rain, folk: o.post.cityFolk !== false }); this.stats.gpuStreets = { ok: ok4, ms: +(performance.now() - t4).toFixed(2), ...StD.last }; }
    return ok;
  }
  /**
   * The lights of the settled worlds in view (src/city/lights.js, gpu-lights-draw.js): ONE pass over the picture for each world with lights, after everything the card has drawn: the night side lit from the
   * world's sites (a generated city, its ports, a scatter of towns over its land with their highways), fading across the terminator by the star as the windows do, and the haze domes over its big cities.
   * Card only. o.post.lights === false leaves it out. this.stats.gpuLights: { ok, ms, bodies: [{ id, sites, haze }], bytes }, or null.
   */
  lightsOnCard(o) {
    this.stats.gpuLights = null;
    const D = o.post && o.post.gpu && o.post.lights !== false ? gpuLights() : null;
    if (!D) return false;
    const R = this.R, { cam, scene } = o, t0 = performance.now(), done = [];
    for (const body of scene.bodies) {
      if (!solid(body) || body.kind === 'star' || !body.basis) continue;
      const dist = v3.len(v3.sub(body.c, cam.p));
      if ((body.R / dist) * R.focal < 1.5 && dist - body.R > body.R * 0.5) continue; // (a speck: a pixel or two)
      const L = worldLights(body, scene.bases || []);
      if (!L.sites.length) continue;
      const ax = body.axis, sp = -body.spin, Lb = rotate(v3.norm(v3.mul(body.c, -1)), ax, sp), eyeB = v3.mul(rotate(v3.sub(cam.p, body.c), ax, sp), 1 / body.R);
      const city = (scene.bases || []).find((b) => b.bodyId === body.id && b.city), pal = paletteOf(city && city.city.palette);
      const eyeDir = v3.norm(eyeB), air = !!(body.b && body.b.atmosphere && body.b.atmosphere !== 'none' && body.b.atmosphere !== 'trace');
      const haze = air ? L.haze.filter((s) => v3.dot(s.dir, eyeDir) > -0.2).sort((a, b) => v3.dot(b.dir, eyeDir) * b.haze - v3.dot(a.dir, eyeDir) * a.haze).slice(0, 4).map((s) => ({ dir: s.dir, reach: (s.reachKm * 0.9) / body.R, tau: 0.26 * s.haze, power: s.power, height: 900, elev: s.elev })) : [];
      this.lightsBlock = this.lightsBlock || new Float32Array(MAX_SITES * 16);
      const n = packSites(L, body.R, this.lightsBlock);
      // (clouds hide the lights: the world's cloud field over each site, and over the city its own weather's cloud; refreshed every two seconds of the clock, the field drifts slowly)
      const ck = `${body.id}:${Math.floor((o.t || 0) / 2)}:${String(Object.values(getConditionsOverride() || {}))}`, cc = (this.lightsCloudCache ||= {}); // (its own name: this.cloudCache is the ground's CloudShadeCache, and sharing it broke the near ground after the lights had run from orbit)
      if (cc.key !== ck) { cc.key = ck; cc.cover = new Float32Array(MAX_SITES); const cf = cloudCoverOf(body), mt = this.o.scene.mt ?? o.t ?? 0; L.sites.forEach((s, i) => { if (i < MAX_SITES) cc.cover[i] = cf(s.dir, mt); }); if (city) { const cn = cityConditionsAt(body, city, scene.star, o.t || 0, Lb).cloud; L.sites.forEach((s, i) => { if (i < MAX_SITES && s.geom) cc.cover[i] = Math.max(cc.cover[i], cn); }); } }
      for (let i = 0; i < n; i++) { const k = i * 16, v = 1 - 0.97 * cc.cover[i]; this.lightsBlock[k + 4] *= v; this.lightsBlock[k + 7] *= v; } // (the power and the highway's; the geometry flag and the haze stay: the glow under a cloud shows on it)
      this.flushLayers();
      const ok = D.drawLights(R, { n, sites: this.lightsBlock, haze, eye: eyeB, Rm: body.R * 1000, f: rotate(cam.f, ax, sp), r: rotate(cam.r, ax, sp), u: rotate(cam.u, ax, sp), sun: Lb, warm: pal.lit[0], cool: pal.lit[1], gain: 1.15 });
      done.push({ id: body.id, sites: n, haze: haze.length, ok });
    }
    if (done.length) this.stats.gpuLights = { ok: done.every((d) => d.ok), ms: +(performance.now() - t0).toFixed(2), bodies: done, bytes: D.last.bytes };
    return !!done.length;
  }
  /**
   * What the models' pass reads to light a hull by the air, pixel by pixel (gpu-air.js packAirLight: the frame's block, the eye's place in the air, the bolts as lights; the air's tables are on the
   * card already, the march's): where the air of this frame is the card's (airCard), and o.post.airLight is not false (the parity page's and the tests' own before: one sample at each hull's middle,
   * as stage 5e had it). Else null: the instances carry the processor's one sample, as before.
   */
  planetshineOf(o) {
    // (the PLANETSHINE row, o.post.planetshine: the game's view and the menus pass it, true by default; a frame that does not say (the parity pages, the tools' own frames) has none, and the star's light as
    // before, so the card still matches the processor there; the card's alone, the processor draws its models as ever)
    if (!o.scene || !o.scene.bodies || !o.cam || !(o.post && o.post.planetshine === true)) { this.stats.planetshine = null; return null; }
    const { gridOf, tintOf, airTop, ringOf } = this.worldLooks(o);
    const F = planetshineFrame(o.scene, o.cam.p, { gridOf, tintOf, airTop, ringOf, skip: this.airFrame ? this.airFrame.b : null });
    this.stats.planetshine = { lights: F.lights.map((L) => ({ id: L.id, rgb: L.rgb.map((v) => +v.toFixed(4)), s2: +L.s2.toFixed(3) })), ecl: +F.ecl.toFixed(3) };
    return { ecl: F.ecl, U: psUniforms(F, o.cam), F };
  }
  /** The worlds' looks as planetshine and the sky light take them: their color grids, their air's tint, how high their air goes, their rings (each kept a world). */
  worldLooks(o) {
    const seed = o.scene.texSeed, grids = this.psGrids || (this.psGrids = new WeakMap());
    const gridOf = (b) => {
      // (its map in coarse cells once it is built, kept by the texture; until then its palette's main color)
      if (seed !== undefined && textureReady(b.b, seed)) {
        const tex = bodyTexture(b.b, seed);
        let G = grids.get(tex);
        if (!G) { G = colorGrid(tex, TEX_W, TEX_H); grids.set(tex, G); }
        return G;
      }
      const pal = typePalette(b.b);
      return flatGrid(pal.a || pal.ocean || pal.base || [150, 150, 150]);
    };
    const tintOf = (b) => {
      const k = atmoOf(b) > 0 ? airK(b.b) : 0;
      if (!(k > 0)) return null;
      const c = rimOf(b.b).map((v) => Math.pow(v / 255, 2.2)), L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      return L > 0 ? { c: c.map((v) => v / L), k: Math.min(1, k) * PS.airTint } : null;
    };
    const airTop = (b) => (solid(b) ? (atmoOf(b) > 0 ? airDepth(b) : Math.max(2, b.R * 0.002)) : 0);
    const rings = this.psRings || (this.psRings = new WeakMap());
    const ringOf = (b) => {
      // (its rings' geometry and color, kept a world)
      let RG = rings.get(b);
      if (!RG) {
        const G = ringGeom(b.b, seed), c = (G.tint || [198, 190, 206]).map((v) => Math.pow(v / 255, 2.2)), L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] || 1;
        RG = { ring: G, kAt: (x) => ringProfile(G, x), tint: c.map((v) => v / L) };
        rings.set(b, RG);
      }
      return RG;
    };
    return { gridOf, tintOf, airTop, ringOf };
  }
  /**
   * The sky light (skylight.js, gpu-skylight.js): the surroundings at the eye (the worlds' disks with their air and rings, the air's sky, the stars) drawn into the card's cube a few times a
   * second (SKY.hz by the SKY LIGHT row's level, o.post.skyLight: 0 off, 1 the diffuse light, 2 and the reflections) or at once when they change (skyChanged), its nine numbers and blurred
   * levels made there; nothing read back. ps: planetshineOf's (the worlds it lights are left out of the diffuse light, by its share). Returns what the models' pass binds ({ G, level, r, u, f }:
   * gpu-models-draw.js) or null. this.stats.skylight: { level, updated, n, bodies, ring, air, draws, ms }.
   */
  skylightOf(o, ps) {
    const lv = o.post && o.post.skyLight;
    if (!lv || !o.scene || !o.scene.bodies || !o.cam || !this.F) { this.stats.skylight = null; return null; }
    const G = gpuSkylight();
    if (!G) { this.stats.skylight = null; return null; }
    const { gridOf, tintOf, airTop, ringOf } = this.worldLooks(o), P = o.cam.p;
    const psFade = (b) => { const top = airTop(b), alt = v3.len(v3.sub(P, b.c)) - b.R, f = top > 0 ? Math.max(0, Math.min(1, (alt - top) / top)) : 1; return f * f * (3 - 2 * f); }; // (planetshine.js planetshineFrame's fade into the air)
    const rimC = (b) => (atmoOf(b) > 0 ? rimOf(b.b) : null);
    const S = skyScene(o.scene, P, { gridOf, tintOf, rimOf: rimC, airDepthOf: (b) => (atmoOf(b) > 0 ? airDepth(b) : 0), ringOf, ps: ps && ps.F, psFade, air: this.airNow || null });
    const st = this.skyState || (this.skyState = { at: -1e9, S: null, lv: 0 }), now = performance.now();
    const due = !G.ready || st.lv !== lv || now - st.at > 1000 / (SKY.hz[lv] || 2) || skyChanged(st.S, S);
    if (due) {
      const sk = o.sky ? skyPoints(o.sky, o.scene.sys.id) : null, R = this.R, f1 = (R.focal * 320) / Math.max(1, R.w); // (a 1X pixel: the stars' points are drawn a pixel each at 1X)
      this.flushLayers();
      if (G.update(S, { n: SKY.face[lv] || 32, shine: lv > 1, starKey: sk, starPoints: () => staticSky(sk), pix: 1 / (f1 * f1) })) { st.at = now; st.S = S; st.lv = lv; }
    }
    this.stats.skylight = G.ready ? { level: lv, updated: due, ...(G.last || {}) } : null;
    return G.ready ? { G, level: lv, r: o.cam.r, u: o.cam.u, f: o.cam.f } : null;
  }
  airLightOf(o) {
    const C = this.airCard;
    if (!C || !this.airFrame || (o.post && o.post.airLight === false) || !C.GA.tab || !C.GA.colD) return null;
    const Fm = C.Fm;
    return { GA: C.GA, ...packAirLight(C.A, Fm, { w: Fm.w, h: Fm.h, focal: Fm.focal, cx: Fm.w / 2, cy: Fm.h / 2, cam: { f: Fm.f, r: Fm.r, u: Fm.u } }, Fm.fade || 0, this.bolts) };
  }
  /** The ships' shadows on the ground: the graphics settings' SHADOWS. */
  shadows(o) {
    this.herdsLate(); // (after the scene: the herds the models' pass did not take)
    if (o.post && !o.post.shadows) return;
    if (this.fxOn(o) && !this.fxOn(o, 'shadows')) return;
    if (this.F && this.shadowsWould(o)) {
      // (the shadows darken the ground: on the card, a mask of each ship's cast triangles where the frame's depth is the ground's, then darkened there; over water, or more ships than the card's frame takes, the processor's, the frame brought back)
      const X = this.G.X, water = !!this.seaSun, cardSea = water && this.seaSun === this.seaShareBuf;
      // (over the card's sea its effects' shadow pass takes them out of a race too: a floating ship's shadow brought the frame back every frame, the oceans rework)
      const fx = shadowsByFx(this.fxOn(o), cardSea, !!(X && gpuFx()), o.post.fxSkip);
      // (the card's shadows: any number of racers, and over the water the card drew; the stage before took six, on the ground only)
      const casts = X && (fx ? !water || cardSea : !water) ? this.shadowCasts(o) : null;
      if (casts && (fx || casts.length <= 6)) {
        try {
          const F = this.F, R = this.R;
          this.flushLayers(); F.size(R.w, R.h); F.upload(R);
          if (fx) X.shadows(F, casts, { water: cardSea, scale: this.scale });
          else for (const { tris, k } of casts) X.shadow(F, tris, k);
          return;
        } catch (e) { this.gpuProblem(e); }
      }
      this.cpuSync('shadows');
    }
    super.shadows(o);
  }
  /** The rocks, plants and herds close to the ground: the settings' GROUND DETAIL (its options object is the fifth argument). */
  /**
   * Called once the sky and the worlds are drawn, before anything else (the lens, then the ships, the stations and the
   * rest): the depth as it is now is kept, so the haze can tell the worlds (hazed already, by their faces) from what's
   * drawn over them.
   */
  lensFor(o) {
    // (only when something will read it: the haze, in air; the depth of field, to leave the worlds sharp)
    this.snapOn = false;
    if (o.post && ((o.post.fog && this.airNow && this.airNow.k > 0.02) || o.post.dof > 0)) {
      const X = this.F && this.G.X;
      if (X && this.tailOnCard_ok(o, true)) {
        // (the depth as the card holds it, once the worlds are drawn: copied there for the haze and the depth of field to keep, nothing read back)
        try { this.F.size(this.R.w, this.R.h); this.F.upload(this.R); X.snapshot(this.F); this.snapOn = true; this.worldZ = null; } catch (e) { this.gpuProblem(e); }
      }
      if (!this.snapOn) {
        this.cpuSync('haze'); // (the depth as the card holds it, once the worlds are drawn: brought back for the haze and the depth of field to keep)
        const D = this.R.depth;
        if (!this.worldZ || this.worldZ.length !== D.length) this.worldZ = new Float32Array(D.length);
        this.worldZ.set(D);
      }
    } else this.worldZ = null;
    return super.lensFor(o);
  }
  compose(ctx, o, air) {
    if (this.F) {
      if (!this.img) return;
      const X = this.G.X;
      if (this.tailOnCard_ok(o)) {
        try { this.gpuTail(ctx, o, air); return; } catch (e) { if (e === FRAME_LOST) throw e; this.gpuProblem(e); }
      }
      // the processor's end: the frame brought back once, the effects and the picture as ever
      this.cpuSync('tail');
      if (this.snapOn && !this.worldZ && X) { this.worldZ = X.readSnapshot(); this.snapOn = false; } // (the worlds' depth the card kept, brought back for the processor's haze)
    }
    if (o.post && this.img) this.post(o, air);
    super.compose(ctx, o, air);
  }
  /** The air's haze over what's in it, as options of post.js fogPass (the ground has its own, by faces): the same reach and color as the ground's (the horizon's distance from this height), so a ship far off fades into it as the hills do; not in a giant's air (fogged by the air itself, render.js airOver). Null where none. */
  hazeOf(o, air) {
    if (!(o.post.fog && air && air.b && air.k > 0.02 && !this.airFrame)) return null;
    const b = air.b, atmo = atmoOf(b), alt = Math.max(0.05, v3.len(v3.sub(o.cam.p, b.c)) - b.R), hor = Math.sqrt(2 * b.R * alt + 1);
    return { color: [air.c[0] * air.k, air.c[1] * air.k, air.c[2] * air.k], near: 0, far: hor * 1200, max: 0.8 * Math.max(0.15 * atmo, air.k), power: 1.6 };
  }
  /** The light shafts' options (post.js shaftsPass): the star's light streaming past what stands in front of it, when it's on the screen or near it; null where not. */
  shaftsOf(o, air) {
    const s = this.starAt, R = this.R;
    if (!(o.post.shafts && s && s.x > -R.w * 0.5 && s.x < R.w * 1.5 && s.y > -R.h * 0.5 && s.y < R.h * 1.5)) return null;
    return { x: s.x, y: s.y, iz: s.k >= 0 ? s.iz : 0, color: s.c, k: air && air.k > 0.2 ? 0.25 : 0.35, scale: this.scale };
  }
  /** The depth of field's options (post.js dofPass), the chase camera's: in focus at your craft and well past it (to 30 times as far), softening slowly out to 300 times, never much; the sky, the stars and the worlds (planets, their limbs, the orbits drawn with them) left sharp, so what you fly by stays readable. */
  dofOf(o) { return { focus: o.post.dof, scale: this.scale, near: 30, full: 300, log: true, max: 0.4, sky: false }; }
  /** The depth effects, into the raster: haze, light shafts, depth of field. */
  post(o, air) {
    const R = this.R, P = o.post, S = this.scratch;
    // the air's haze, pixel by pixel, over what's in it
    const hz = this.worldZ ? this.hazeOf(o, air) : null;
    if (hz) {
      const keep = S.keep && S.keep.length === R.depth.length ? S.keep : (S.keep = new Uint8Array(R.depth.length));
      const D = R.depth, Z = this.worldZ;
      for (let k = 0; k < D.length; k++) keep[k] = D[k] === Z[k] ? 1 : 0;
      fogPass(R.bytes, D, R.w, R.h, { ...hz, keep }, S);
    }
    // light shafts
    const sh = this.shaftsOf(o, air);
    if (sh) shaftsPass(R.bytes, R.depth, R.w, R.h, sh, S);
    // depth of field
    if (P.dof > 0) {
      const keep = this.worldZ ? (S.dofKeep && S.dofKeep.length === R.depth.length ? S.dofKeep : (S.dofKeep = new Uint8Array(R.depth.length))) : null;
      if (keep) { const D = R.depth, Z = this.worldZ, A = this.airFrame && this.airMask; for (let k = 0; k < D.length; k++) keep[k] = D[k] === Z[k] || (A && A[k]) ? 1 : 0; } // (a giant's air left sharp, as the worlds are)
      dofPass(R.bytes, R.depth, R.w, R.h, { ...this.dofOf(o), keep }, S);
    }
  }
}
