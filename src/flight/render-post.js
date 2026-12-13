// The flight renderer with the graphics settings applied (src/render/graphics.js; each frame's options carry them as
// o.post, made in src/ui/pilot.js): the ships' shadows and the ground's close detail skipped when they're off, and
// the depth effects (src/render/post.js) run over the frame before it goes on the canvas: the air's haze over the
// ships and ports in it, light shafts round the star, and the chase camera's depth of field. Without o.post (the
// rover's rear view, say) it draws exactly as SpaceRenderer does. With RENDERER on GPU (o.post.gpu), the worlds the
// graphics card can draw are drawn there (gpu-worlds.js), the same pixels, the rest here as ever. Kept apart from
// render.js, which stays the drawing.
import { SpaceRenderer, atmoOf, inClouds } from './render.js';
import { v3 } from './world3d.js';
import { fogPass, shaftsPass, dofPass } from '../render/post.js';
import { planRun, starIz, worthSending } from './gpu-worlds.js';
import { gpuWorlds } from './gpu-worlds-draw.js';
import { gpuHole } from './gpu-hole-draw.js';
import { planHole } from './gpu-hole.js';
import { planGiant } from './gpu-giant.js';
import { gpuGiant } from './gpu-giant-draw.js';
import { gpuRings } from './gpu-rings-draw.js';
import { planScene, worthSending as sceneWorth, ModelStore } from './gpu-models.js';
import { gpuModels } from './gpu-models-draw.js';
import { shipModel } from '../render/hull3d.js';
import { stationMesh, skiffMesh, beetleMesh, npcMesh, baseMesh, settlerMesh, canisterMesh, markerMesh, shipTypeMesh } from './models.js';
import { bastionMesh } from './bastion.js';
import { satelliteMesh } from './poi.js';
import { AERO_KINDS } from './aerostat.js';
/** The mesh makers the card's scene reads (render.js model() chooses among the same). */
const MESHES = { shipModel, stationMesh, skiffMesh, beetleMesh, npcMesh, baseMesh, bastionMesh, satelliteMesh, AERO_KINDS, settlerMesh, canisterMesh, markerMesh, shipTypeMesh };
import { planOcean } from './gpu-ocean.js';
import { gpuOcean } from './gpu-ocean-draw.js';

export class GraphicsRenderer extends SpaceRenderer {
  constructor() {
    super();
    this.scratch = {};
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
    const gpu = !!(o.post && o.post.gpu), G = gpu ? gpuWorlds() : null, GG = gpu ? gpuGiant() : null, OO = gpu ? gpuOcean() : null;
    this.stats.gpuWorlds = null; this.stats.gpuRun = null; this.stats.gpuGiant = null; this.stats.gpuGiantRun = null; this.stats.gpuOcean = null; this.stats.gpuOceanRun = null;
    this.stats.gpuReadbacks = 0; this.stats.gpuRingPasses = 0;
    if (!G && !GG && !OO) return super.worlds(o, air, list, near);
    const R = this.R, view = { W: R.w, H: R.h, FOCAL: R.focal, cam: o.cam, rings: !!gpuRings() };
    // (the ground's own world and a giant you're down in drawn as ever, where they fall in the order)
    const steps = list.map(({ b }) => ((near && near.body === b) || inClouds(b, o.cam) ? { b, cpu: true } : { b, S: this.sphereSetup(b, o, false, air) }));
    let pos = 0;
    while (pos < steps.length) {
      // the next giant the card can draw: the worlds before it in a run of their own
      let gi = -1, gr = null;
      if (GG || OO) for (let i = pos; i < steps.length && !gr; i++) { gr = (GG && planGiant(steps[i], i, view)) || (OO && planOcean(steps[i], i, view)) || null; if (gr) gi = i; } // (a water world's pass, gpu-ocean.js, is one of those too)
      this.worldsSpan(G, steps, pos, gi < 0 ? steps.length : gi, o, air, near, view);
      if (gi < 0) break;
      gr.steps = steps; // (for a stand-in card that draws it with the processor's own drawers: the tests', the parity page's)
      if (gr.ocean) { this.oceanPass(OO, gr, steps, gi, o, air, near); pos = gi + 1; continue; }
      const sent = worthSending(gr, GG.cost);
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
    const sent = worthSending(gr, OO.cost);
    this.stats.gpuOceanRun = { box: gr.box, px: gr.px, work: gr.work, body: gr.S.b.id, sent, ok: false };
    if (!sent) return this.drawSteps(steps, gi, gi + 1, o, air, near);
    const t0 = performance.now(), ok = OO.drawOcean(this.R, gr, o);
    if (!ok) this.drawSteps(steps, gi, gi + 1, o, air, near);
    this.stats.gpuOcean = +(performance.now() - t0).toFixed(2);
    this.stats.gpuOceanRun.ok = ok;
  }
  /** Steps a to b of the worlds' list: the stretch the card draws (planRun) in one go where it's worth the trip, the rest here. */
  worldsSpan(G, steps, a, b, o, air, near, view) {
    if (a >= b) return;
    const span = a === 0 && b === steps.length ? steps : steps.slice(a, b), R = this.R;
    const run = G ? planRun(span, view) : null, sent = !!run && worthSending(run, G.cost);
    if (run) this.stats.gpuRun = { n: run.entries.length, box: run.box, px: run.px, sent, ok: false };
    if (!sent) return this.drawSteps(span, 0, span.length, o, air, near);
    this.drawSteps(span, 0, run.i0, o, air, near);
    const t0 = performance.now();
    // (a star's middle pixel, and its depth before the run: should something nearer be drawn there already, the glare goes by that)
    const ks = run.stars.map((S) => this.starMark(S, 0).k), pre = ks.map((k) => (k >= 0 ? R.depth[k] : 0));
    const ok = G.drawRun(R, run, o);
    // the glare's place, as sphereAfter leaves it: the depth the card left at the star's middle pixel, the star's own
    // (the light shafts take the star's pixels nearer than that as standing in front of it, so it must be the very
    // depth the processor would leave, not padded); where something nearer in the run was drawn over that pixel, the
    // star's depth worked out here
    if (ok) { this.stats.gpuReadbacks++; if (run.ring) this.stats.gpuRingPasses++; }
    if (ok) run.stars.forEach((S, i) => {
      const k = ks[i], z = k >= 0 ? R.depth[k] : 0, iz = starIz(S, view);
      this.starAt = this.starMark(S, k < 0 ? 0 : Math.abs(z / iz - 1) < 1e-3 ? z : Math.max(pre[i], Math.fround(iz)));
    });
    else this.drawSteps(span, run.i0, run.i1, o, air, near);
    this.stats.gpuWorlds = +((this.stats.gpuWorlds || 0) + performance.now() - t0).toFixed(2);
    this.stats.gpuRun.ok = ok;
    this.drawSteps(span, run.i1, span.length, o, air, near);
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
    if (!G) return false;
    const R = this.R, plan = planHole({ W: R.w, H: R.h, cx: Ls.cx, cy: Ls.cy, L: Ls.L, iz, izNear, t: o.t || 0, V, jets });
    if (!plan) return true; // (nothing of it on the picture)
    const t0 = performance.now(), ok = G.drawHole(R, plan);
    this.stats.gpuHoleBox = ok ? plan.draw : null;
    if (ok) this.stats.gpuHole = +(performance.now() - t0).toFixed(2);
    return ok;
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
    this.stats.gpuModels = null; this.stats.gpuScene = null;
    const G = o.post && o.post.gpu ? gpuModels() : null;
    if (!G) return false;
    const R = this.R, store = G.store || (this.sceneStore || (this.sceneStore = new ModelStore()));
    const plan = planScene(store, o, { view: { W: R.w, H: R.h, FOCAL: R.focal }, AF: this.airFrame, stations, models: rest, M: MESHES, rockShapes: SpaceRenderer.shapes() });
    if (!plan) return false;
    const sent = sceneWorth(plan, G.cost);
    this.stats.gpuScene = { instances: plan.n, polys: plan.polys, box: plan.box, px: plan.px, sent, ok: false, uploads: 0, readbacks: 0 };
    if (!sent) return false;
    const t0 = performance.now(), F = G.frame, c0 = F ? { ...F.counts } : null;
    const ok = G.drawScene(R, plan, o);
    if (!ok) return false;
    this.stats.gpuModels = +(performance.now() - t0).toFixed(2);
    Object.assign(this.stats.gpuScene, { ok: true, uploads: F ? F.counts.uploads - c0.uploads : 1, readbacks: F ? F.counts.readbacks - c0.readbacks : 1 });
    for (const m of plan.on) if (m.flash > 0) this.flashes.push({ p: m.p, k: m.flash });
    if (plan.nRocks) this.rocksDone = true;
    // (what the card can't draw: the far stations' specks, the creatures, the points of light: here, over it)
    for (const st of plan.cpuStations) this.station(o, st);
    for (const m of plan.cpu) this.model(m, o);
    return true;
  }
  /** The ships' shadows on the ground: the graphics settings' SHADOWS. */
  shadows(o) { if (!o.post || o.post.shadows) super.shadows(o); }
  /** The rocks, plants and herds close to the ground: the settings' GROUND DETAIL (its options object is the fifth argument). */
  detail(...a) { const o = a[4]; if (!o || !o.post || o.post.detail) super.detail(...a); }
  /**
   * Called once the sky and the worlds are drawn, before anything else (the lens, then the ships, the stations and the
   * rest): the depth as it is now is kept, so the haze can tell the worlds (hazed already, by their faces) from what's
   * drawn over them.
   */
  lensFor(o) {
    // (only when something will read it: the haze, in air; the depth of field, to leave the worlds sharp)
    if (o.post && ((o.post.fog && this.airNow && this.airNow.k > 0.02) || o.post.dof > 0)) {
      const D = this.R.depth;
      if (!this.worldZ || this.worldZ.length !== D.length) this.worldZ = new Float32Array(D.length);
      this.worldZ.set(D);
    } else this.worldZ = null;
    return super.lensFor(o);
  }
  compose(ctx, o, air) {
    if (o.post && this.img) this.post(o, air);
    super.compose(ctx, o, air);
  }
  /** The depth effects, into the raster: haze, light shafts, depth of field. */
  post(o, air) {
    const R = this.R, P = o.post, S = this.scratch, scale = this.scale;
    // the air's haze, pixel by pixel, over what's in it (the ground has its own, by faces): the same reach and color
    // as the ground's (the horizon's distance from this height), so a ship far off fades into it as the hills do
    // (not in a giant's air: that's fogged by the air itself, render.js airOver)
    if (P.fog && this.worldZ && air && air.b && air.k > 0.02 && !this.airFrame) {
      const b = air.b, atmo = atmoOf(b), alt = Math.max(0.05, v3.len(v3.sub(o.cam.p, b.c)) - b.R), hor = Math.sqrt(2 * b.R * alt + 1);
      const keep = S.keep && S.keep.length === R.depth.length ? S.keep : (S.keep = new Uint8Array(R.depth.length));
      const D = R.depth, Z = this.worldZ;
      for (let k = 0; k < D.length; k++) keep[k] = D[k] === Z[k] ? 1 : 0;
      fogPass(R.bytes, D, R.w, R.h, { color: [air.c[0] * air.k, air.c[1] * air.k, air.c[2] * air.k], near: 0, far: hor * 1200, max: 0.8 * Math.max(0.15 * atmo, air.k), power: 1.6, keep }, S);
    }
    // light shafts: the star's light streaming past what stands in front of it, when it's on the screen or near it
    const s = this.starAt;
    if (P.shafts && s && s.x > -R.w * 0.5 && s.x < R.w * 1.5 && s.y > -R.h * 0.5 && s.y < R.h * 1.5) {
      shaftsPass(R.bytes, R.depth, R.w, R.h, { x: s.x, y: s.y, iz: s.k >= 0 ? s.iz : 0, color: s.c, k: air && air.k > 0.2 ? 0.25 : 0.35, scale }, S);
    }
    // depth of field, the chase camera's: in focus at your craft and well past it (to 30 times as far), softening slowly
    // out to 300 times, never much; the sky, the stars and the worlds (planets, their limbs, the orbits drawn with them)
    // left sharp, so what you fly by stays readable
    if (P.dof > 0) {
      const keep = this.worldZ ? (S.dofKeep && S.dofKeep.length === R.depth.length ? S.dofKeep : (S.dofKeep = new Uint8Array(R.depth.length))) : null;
      if (keep) { const D = R.depth, Z = this.worldZ, A = this.airFrame && this.airMask; for (let k = 0; k < D.length; k++) keep[k] = D[k] === Z[k] || (A && A[k]) ? 1 : 0; } // (a giant's air left sharp, as the worlds are)
      dofPass(R.bytes, R.depth, R.w, R.h, { focus: P.dof, scale, near: 30, full: 300, log: true, max: 0.4, sky: false, keep }, S);
    }
  }
}
