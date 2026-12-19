// The clouds' shadows on the ground (the card's only: the processor's ground has none). The same cloud field the sky and the sea use (sea-draw.js cloudAt: the world's map, the fair-weather cumulus,
// Blackwater's storm), read as the sea reads it for its own shadow (the sun's ray from the point up to the sheet 2 km over it, the field there at a footprint of at least 700 m: softened), but
// only at a coarse grid of the picture's pixels, CLOUD_NODES across, so it costs a few thousand evaluations a frame and a 49 x 29 byte texture; the ground's fragment shader reads it by the
// pixel's place on the screen (bilinear: a shadow's edge is a hundred meters wide anyway). Where each node's ray meets the ground is the sphere under the eye (a ray-sphere hit: the relief is a few
// meters, a cloud's shadow tens of meters at the least). Pure, importable in Node. A GPU pass over the same nodes (the sea's own `nodes` program) would take the evaluations from the processor: noted in docs/TODO.md.
import { cloudsOf, cloudAt, texUV, offTexel, CLOUD_H } from './sea-draw.js';
import { sunTau } from './gpu-cloud3d.js';

export const CLOUD_NODES = 48;
export const CLOUD_NODES_H = 27;
/** The footprint floor of a shadow's cloud lookup (m): the sea's own SHADE_FOOT. */
const FOOT = 700;
const OT = [0, 0], UV = [0, 0];

/**
 * The shadow field for a frame: c { body, tex, eyeB (km, body frame), fB, rB, uB (the camera's axes, body frame), Lb (the star, body frame unit), overG (km over the ground), cloudOff (texels) }, view { W, H, focal }.
 * Into out (CLOUD_NODES + 1 by CLOUD_NODES_H + 1 bytes, 255 = lit): returns whether any node is shaded (false: the world has no clouds, or none over this ground, and the pass can be skipped).
 */
export function cloudShadeField(c, view, out = new Uint8Array((CLOUD_NODES + 1) * (CLOUD_NODES_H + 1))) {
  const K = cloudsOf(c.body, c.tex);
  out.fill(255);
  if (!(K.C || K.cu > 0 || K.storm)) return false;
  const [e1, e2, ax] = c.body.basis, E = c.eyeB, eLen = Math.hypot(E[0], E[1], E[2]), rg = eLen - Math.max(0, c.overG || 0), Lb = c.Lb;
  const Lx = Lb[0] * e1[0] + Lb[1] * e1[1] + Lb[2] * e1[2], Ly = Lb[0] * e2[0] + Lb[1] * e2[1] + Lb[2] * e2[2], Lz = Lb[0] * ax[0] + Lb[1] * ax[1] + Lb[2] * ax[2];
  const km = K.rKm;
  let any = false;
  for (let j = 0; j <= CLOUD_NODES_H; j++) for (let i = 0; i <= CLOUD_NODES; i++) {
    const px = (i / CLOUD_NODES) * view.W, py = (j / CLOUD_NODES_H) * view.H, dx = (px - view.W / 2) / view.focal, dy = -(py - view.H / 2) / view.focal;
    let vx = c.fB[0] + c.rB[0] * dx + c.uB[0] * dy, vy = c.fB[1] + c.rB[1] * dx + c.uB[1] * dy, vz = c.fB[2] + c.rB[2] * dx + c.uB[2] * dy;
    const vl = Math.hypot(vx, vy, vz); vx /= vl; vy /= vl; vz /= vl;
    const b = E[0] * vx + E[1] * vy + E[2] * vz, cc = eLen * eLen - rg * rg, disc = b * b - cc;
    if (disc < 0) continue;
    const t = -b - Math.sqrt(disc);
    if (t <= 0) continue;
    const Hx = E[0] + vx * t, Hy = E[1] + vy * t, Hz = E[2] + vz * t, hl = Math.hypot(Hx, Hy, Hz);
    const tx = (Hx * e1[0] + Hy * e1[1] + Hz * e1[2]) / hl, ty = (Hx * e2[0] + Hy * e2[1] + Hz * e2[2]) / hl, tz = (Hx * ax[0] + Hy * ax[1] + Hz * ax[2]) / hl;
    const lam = Lx * tx + Ly * ty + Lz * tz;
    if (lam <= 0.02) continue;
    const s = Math.min(CLOUD_H / 1000 / lam, 165);
    texUV(tx, ty, tz, UV);
    offTexel(tx, ty, tz, Lx * s, Ly * s, Lz * s, km, OT);
    const foot = Math.max(FOOT, (t * 1000 * (view.W / CLOUD_NODES)) / view.focal);
    // (c.clim: the clouds are the volume (gpu-cloud3d.js): the shade is the sun's optical depth along its ray through the layer, a tower's longer than a deck's; else the sheet's one tap)
    const lit = c.clim ? sunTau(K, c.cloudOff, tx, ty, tz, Lx, Ly, Lz, c.clim, foot) : 1 - 0.72 * cloudAt(K, c.cloudOff, UV[0] + OT[0], UV[1] + OT[1], tx + (Lx * s) / km, ty + (Ly * s) / km, tz + (Lz * s) / km, foot, 2);
    const v = Math.round(Math.max(0, Math.min(1, lit)) * 255);
    out[j * (CLOUD_NODES + 1) + i] = v;
    if (v < 250) any = true;
  }
  return any;
}
