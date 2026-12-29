// Which exterior level of a .glb set to draw (exterior_near, _mid, _far: assets/stations/SPIRE_HANDOVER.md 3), by the owner's rule for LODs
// (docs/DECISIONS.md: "No visible LOD popping"): by the model's size in the picture at the actual render scale, with hysteresis, and every switch a
// dithered crossfade (the models pass's screen door: gpu-models.js I.dither, +t the finer share, -t the rest). The handover's distances (2 km, 15 km)
// are turned into sizes at the reference lens once, so a bigger render scale or a narrower lens switches farther out, as the rule asks.
// A level that is not on the card yet is never switched to: the one on show stays until the new one is ready, then fades in over GLB_LOD.fadeS
// (the same dither, by time), so a late file or a jump of the eye never pops. Pure.

export const GLB_LOD = { band: 0.25, dead: 0.04, fadeS: 0.6 };

/** The size (pixels) of a sphere of radius r (m) at distance d (m) through focal length focal (pixels). */
export const lodPx = (r, d, focal) => (focal * r) / Math.max(d, 1e-3);

/** Size thresholds (pixels, finest first) from switch distances (m, nearest first) for a model of radius r at the reference focal length. */
export const thresholdsOf = (r, distsM, focalRef) => distsM.map((d) => lodPx(r, d, focalRef));

const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

/**
 * The level for a size (src/models/hdm.js lodPlan's rule): { lod, px } alone, or { lod (the finer), other (the coarser), t (the finer's share) } in
 * the band of GLB_LOD.band round a threshold. last: the size the previous choice was made at (a change under GLB_LOD.dead of it is ignored).
 */
export function lodPick(px, T, last = null) {
  const used = last != null && Math.abs(px - last) <= last * GLB_LOD.dead ? last : px;
  for (let i = 0; i < T.length; i++) {
    const lo = T[i] * (1 - GLB_LOD.band), hi = T[i] * (1 + GLB_LOD.band);
    if (used >= hi) return { lod: i, px: used };
    if (used > lo) return { lod: i, other: i + 1, t: smooth((used - lo) / (hi - lo)), px: used };
  }
  return { lod: T.length, px: used };
}

/** The level on show and its fades, kept between frames. step() gives { lod, other?, t? } to draw (other: drawn with the share 1 - t), or null. */
export class LodFade {
  constructor() { this.cur = -1; this.fade = null; this.last = null; }
  /** px: the size now; T: thresholds; ready(i): whether level i can be drawn; dt: seconds since the last step. */
  step(px, T, ready, dt = 1 / 60) {
    const plan = lodPick(px, T, this.last), n = T.length + 1;
    this.last = plan.px;
    const want = plan.other != null ? (plan.t >= 0.5 ? plan.lod : plan.other) : plan.lod;
    if (this.fade) {
      const F = this.fade;
      F.k += dt / GLB_LOD.fadeS;
      if (!ready(F.to)) this.fade = null; // (the new one went: back to the old)
      else if (F.k >= 1 || !ready(F.from)) { this.cur = F.to; this.fade = null; }
      else return { lod: F.to, other: F.from, t: smooth(F.k) };
    }
    if (this.cur < 0 || !ready(this.cur)) {
      // nothing on show yet (or it went): the ready level nearest the wanted one, the coarser first; it appears at once (there was nothing to pop from)
      this.cur = -1;
      for (let d = 0; d < n && this.cur < 0; d++) for (const i of [want + d, want - d]) if (i >= 0 && i < n && ready(i)) { this.cur = i; break; }
      return this.cur < 0 ? null : { lod: this.cur };
    }
    if (plan.other != null && ready(plan.lod) && ready(plan.other) && (this.cur === plan.lod || this.cur === plan.other)) { this.cur = want; return { lod: plan.lod, other: plan.other, t: plan.t }; }
    if (want !== this.cur && ready(want)) { this.fade = { from: this.cur, to: want, k: 0 }; return { lod: want, other: this.fade.from, t: 0 }; }
    return { lod: this.cur };
  }
}
