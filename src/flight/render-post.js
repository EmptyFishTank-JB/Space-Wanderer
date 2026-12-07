// The flight renderer with the graphics settings applied (src/render/graphics.js; each frame's options carry them as
// o.post, made in src/ui/pilot.js): the ships' shadows and the ground's close detail skipped when they're off, and
// the depth effects (src/render/post.js) run over the frame before it goes on the canvas: the air's haze over the
// ships and ports in it, light shafts round the star, and the chase camera's depth of field. Without o.post (the
// rover's rear view, say) it draws exactly as SpaceRenderer does. Kept apart from render.js, which stays the drawing.
import { SpaceRenderer } from './render.js';
import { ATMO } from '../render/celestial.js';
import { v3 } from './world3d.js';
import { fogPass, shaftsPass, dofPass } from '../render/post.js';

const atmoOf = (b) => ATMO[b.atmosphere] || (['gas_giant', 'ice_giant'].includes(b.type) ? ATMO.giant : 0);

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
