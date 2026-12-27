// The clouds' shadows on the ground (the card's only: the processor's ground has none). The same cloud field the sky and the sea use (sea-draw.js cloudAt: the world's map, the fair-weather cumulus,
// Blackwater's storm), read as the sea reads it for its own shadow (the sun's ray from the point up to the sheet 2 km over it, the field there at a footprint of at least 700 m: softened), but
// only at a coarse grid of the picture's pixels, CLOUD_NODES across, so it costs a few thousand evaluations a frame and a 49 x 29 byte texture; the ground's fragment shader reads it by the
// pixel's place on the screen (bilinear: a shadow's edge is a hundred meters wide anyway). Where each node's ray meets the ground is the sphere under the eye (a ray-sphere hit: the relief is a few
// meters, a cloud's shadow tens of meters at the least). Pure, importable in Node. A GPU pass over the same nodes (the sea's own `nodes` program) would take the evaluations from the processor: noted in docs/TODO.md.
import { cloudsOf, cloudAt, texUV, offTexel, CLOUD_H } from './sea-draw.js';
import { sunTau } from './gpu-cloud3d.js';
import { TEX_W, TEX_H } from '../render/celestial.js';

export const CLOUD_NODES = 48;
export const CLOUD_NODES_H = 27;
/** The footprint floor of a shadow's cloud lookup (m): the sea's own SHADE_FOOT. */
const FOOT = 700;
const OT = [0, 0], UV = [0, 0];

/**
 * The shade of the ground as the sun sees it through the clouds, kept between frames (the drive-out profile's cloud-shade caching, docs/perf/drive-profile/README.md). A node's shade is a function of
 * the point of the cloud field over its ground (the map's drift added: the field moves with the clouds, not the eye), so it is worked out on a lattice of that field's own coordinates (texel u with
 * the drift, v) LATTICE_KM apart, each lattice point once, and a node reads the four round it (bilinear). The field there is smoothed to FOOT (700 m) at the least, so the lattice is a few times finer
 * than anything in it (over a drive the bytes are the direct sums' within one level). Only for the volume's shade (four taps a node; the sheet's one costs no more than the reading), for nodes at the footprint floor (all of them from the ground: a ground hit is within the horizon's 5 km) and without Blackwater's storm (which stands still on the ground);
 * the rest are worked out as before. Forgotten when the world, its cloud map, its climate or the shade's kind change, when the star has moved STAR_TURN radians (the sun's ray through the layer
 * slants differently), and when the eye has gone ANCHOR_KM from where the lattice was laid.
 */
export const LATTICE_KM = 0.16, STAR_TURN = 1e-3, ANCHOR_KM = 40, MAX_POINTS = 40000;
/** A climate's numbers as one key (gpu-cloud3d.js climateOf makes a fresh object each call). */
const climKey = (c) => (c ? `${c.base}|${c.thick}|${c.towers}|${c.tau}` : '');
export class CloudShadeCache {
  constructor() { this.key = null; this.pts = new Map(); this.made = 0; this.read = 0; }
  /** The lattice laid afresh for these: K the world's clouds, clim the volume's climate (or null: the sheet), Lb the star, (U0, V0) the eye's place in the field's texels. */
  reset(K, clim, Lb, U0, V0, lat) {
    const kmU = (2 * Math.PI * K.rKm * Math.max(0.05, Math.cos(lat))) / TEX_W, kmV = (Math.PI * K.rKm) / (TEX_H - 1);
    this.key = { K, clim, Lb: [Lb[0], Lb[1], Lb[2]], U0, V0, du: LATTICE_KM / kmU, dv: LATTICE_KM / kmV, kmU, kmV, lat };
    this.pts.clear();
  }
  /** Whether the lattice serves this frame (else reset() it). */
  fits(K, clim, Lb, U0, V0) {
    const k = this.key;
    if (!k || k.K !== K || climKey(k.clim) !== climKey(clim) || this.pts.size > MAX_POINTS) return false;
    const dl = Math.hypot(Lb[0] - k.Lb[0], Lb[1] - k.Lb[1], Lb[2] - k.Lb[2]);
    let du = U0 - k.U0; du -= TEX_W * Math.round(du / TEX_W);
    return dl < STAR_TURN && Math.hypot(du * k.kmU, (V0 - k.V0) * k.kmV) < ANCHOR_KM;
  }
}

/**
 * The shadow field for a frame: c { body, tex, eyeB (km, body frame), fB, rB, uB (the camera's axes, body frame), Lb (the star, body frame unit), overG (km over the ground), cloudOff (texels) }, view { W, H, focal }.
 * Into out (CLOUD_NODES + 1 by CLOUD_NODES_H + 1 bytes, 255 = lit): returns whether any node is shaded (false: the world has no clouds, or none over this ground, and the pass can be skipped).
 */
export function cloudShadeField(c, view, out = new Uint8Array((CLOUD_NODES + 1) * (CLOUD_NODES_H + 1)), cache = null) {
  const K = cloudsOf(c.body, c.tex);
  out.fill(255);
  if (!(K.C || K.cu > 0 || K.storm)) return false;
  const [e1, e2, ax] = c.body.basis, E = c.eyeB, eLen = Math.hypot(E[0], E[1], E[2]), rg = eLen - Math.max(0, c.overG || 0), Lb = c.Lb;
  const Lx = Lb[0] * e1[0] + Lb[1] * e1[1] + Lb[2] * e1[2], Ly = Lb[0] * e2[0] + Lb[1] * e2[1] + Lb[2] * e2[2], Lz = Lb[0] * ax[0] + Lb[1] * ax[1] + Lb[2] * ax[2];
  const km = K.rKm, clim = c.clim || null, off = c.cloudOff || 0;
  // (the shade of a lattice point of the field (its texels I du, J dv, the drift in them): the same sums as a node's, at the ground under that point now)
  const shadeAt = (tx, ty, tz, lam, foot) => {
    if (clim) return sunTau(K, off, tx, ty, tz, Lx, Ly, Lz, clim, foot);
    const s = Math.min(CLOUD_H / 1000 / lam, 165);
    texUV(tx, ty, tz, UV);
    offTexel(tx, ty, tz, Lx * s, Ly * s, Lz * s, km, OT);
    return 1 - 0.72 * cloudAt(K, off, UV[0] + OT[0], UV[1] + OT[1], tx + (Lx * s) / km, ty + (Ly * s) / km, tz + (Lz * s) / km, foot, 2);
  };
  let C = null;
  if (cache && clim && !K.storm) { // (the volume's four taps a node: the sheet's one tap costs no more than the lattice's reading)
    const tx = (E[0] * e1[0] + E[1] * e1[1] + E[2] * e1[2]) / eLen, ty = (E[0] * e2[0] + E[1] * e2[1] + E[2] * e2[2]) / eLen, tz = (E[0] * ax[0] + E[1] * ax[1] + E[2] * ax[2]) / eLen;
    texUV(tx, ty, tz, UV);
    const U0 = UV[0] + off, V0 = UV[1];
    if (!cache.fits(K, clim, Lb, U0, V0)) cache.reset(K, clim, Lb, U0, V0, Math.asin(Math.max(-1, Math.min(1, tz))));
    C = cache;
  }
  const lattice = (I, J) => {
    const key = I * 1048576 + J;
    let v = C.pts.get(key);
    if (v !== undefined) return v;
    const k = C.key, U = k.U0 + I * k.du, V = k.V0 + J * k.dv, lon = ((U - off) / TEX_W) * 2 * Math.PI, lat = (Math.max(0, Math.min(TEX_H - 1.001, V)) / (TEX_H - 1) - 0.5) * Math.PI;
    const cl = Math.cos(lat), tx = cl * Math.cos(lon), ty = cl * Math.sin(lon), tz = Math.sin(lat), lam = Lx * tx + Ly * ty + Lz * tz;
    v = lam <= 0.02 ? 1 : shadeAt(tx, ty, tz, lam, FOOT);
    C.pts.set(key, v); C.made++;
    return v;
  };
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
    const foot = Math.max(FOOT, (t * 1000 * (view.W / CLOUD_NODES)) / view.focal);
    // (c.clim: the clouds are the volume (gpu-cloud3d.js): the shade is the sun's optical depth along its ray through the layer, a tower's longer than a deck's; else the sheet's one tap)
    let lit;
    if (C && foot === FOOT) {
      // (from the lattice of the field kept between frames: the four points round this node's place in the field, bilinear)
      texUV(tx, ty, tz, UV);
      const k = C.key;
      let du = UV[0] + off - k.U0; du -= TEX_W * Math.round(du / TEX_W);
      const fi = du / k.du, fj = (UV[1] - k.V0) / k.dv, I = Math.floor(fi), J = Math.floor(fj), a = fi - I, b = fj - J;
      lit = (lattice(I, J) * (1 - a) + lattice(I + 1, J) * a) * (1 - b) + (lattice(I, J + 1) * (1 - a) + lattice(I + 1, J + 1) * a) * b;
      C.read++;
    } else lit = shadeAt(tx, ty, tz, lam, foot);
    const v = Math.round(Math.max(0, Math.min(1, lit)) * 255);
    out[j * (CLOUD_NODES + 1) + i] = v;
    if (v < 250) any = true;
  }
  return any;
}
