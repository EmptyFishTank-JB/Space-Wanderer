// Target ahead, from the reticle (owner, 2026-12-31: "The selection of things like this also needs to be from the center dot. It is
// hard to target things because the targeting doesn't follow the dot and is more towards the nose of the ship"). The HUD draws the
// reticle (the cross or the dot, src/flight/hud.js) on the craft's boresight, the nose's line far ahead, projected through the
// camera as drawn (src/ui/pilot/hud.js o.boresight). Target ahead used to pick round the camera's own middle (its forward axis,
// unlagged); but the chase camera looks down at a point just ahead of the ship (src/ui/pilot/view.js camera0: about 8 degrees
// under the nose line on the survey ship) and a seat without a cockpit model looks a hair under the nose, so the middle of the
// picture sat on the ship's nose while the reticle sat above it. Now the pick is round the reticle's own line of sight: from the
// camera as drawn, along the nose (the reticle is at infinity on it); with the reticle off the picture (looking round, the free
// camera) or no reticle at all (on foot), round the picture's middle. What's nearest that line in angle, counting a thing's size
// (the picture's distance from the dot, less its drawn radius), within AHEAD_CONE; where the dot is on (or over) more than one,
// the nearest. Pure.
import { v3 } from './world3d.js';

/** How far off the reticle's line (radians, a thing's edge) target ahead still picks: about a sixth of the picture's width. */
export const AHEAD_CONE = 0.3;
/** Offsets within this (radians, about a pixel of the 320 x 180 picture) count as the same: the nearer is picked. */
export const AHEAD_TIE = 0.004;
/** The picture the HUD draws over (px): the reticle is on it, or target ahead goes by its middle. */
export const PICTURE = [320, 180];

/**
 * The reticle's line of sight from the camera as drawn: the craft's nose (nose.f) when the reticle is on the picture, else the
 * camera's own forward axis (the picture's middle). project: (cam, point) => { x, y, z } | null in the picture's pixels
 * (SpaceRenderer.projectPicture); nose: { p, f } (the craft's place and its nose, world), or null (on foot: no reticle).
 * Returns { dir (unit), at ([x, y] where the dot is), reticle (whether it's the reticle's) }.
 */
export function aimLine(project, cam, nose) {
  if (nose && nose.f) {
    const q = project(cam, v3.add(nose.p, v3.mul(nose.f, 1e5)));
    if (q && q.x >= 0 && q.x <= PICTURE[0] && q.y >= 0 && q.y <= PICTURE[1]) return { dir: v3.norm(nose.f), at: [q.x, q.y], reticle: true };
  }
  return { dir: v3.norm(cam.f), at: [PICTURE[0] / 2, PICTURE[1] / 2], reticle: false };
}

/**
 * Of `things` ([{ id, p (world km), R (km, 0 for a point) }]), the one target ahead picks along `dir` from `from` (the camera's
 * place): least off the line, its size counted (inside its disc: 0), within cone; offsets within AHEAD_TIE of each other, the
 * nearer. Returns { id, off (radians), dist (km) } or null.
 */
export function pickAhead(from, dir, things, cone = AHEAD_CONE) {
  let best = null;
  for (const t of things) {
    if (!t || !t.p) continue;
    const d = v3.sub(t.p, from), dist = v3.len(d);
    if (dist < 1e-9) continue;
    const ang = Math.acos(Math.max(-1, Math.min(1, v3.dot(d, dir) / dist))), off = Math.max(0, ang - Math.atan((t.R || 0) / dist));
    if (off > cone) continue;
    if (!best || off < best.off - AHEAD_TIE || (off <= best.off + AHEAD_TIE && dist < best.dist)) best = { id: t.id, off, dist };
  }
  return best;
}
