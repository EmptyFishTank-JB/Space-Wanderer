// The main menu's renderer: the flight's own (render-post.js), with what only the menu's shots need on top. For now:
// an accretion disk round a black hole that has one (scene.star.b.disk, set by the stage: Sagittarius A*'s shot), drawn
// into the picture before the lens is, so the lens bends its far side up over the hole as it does the stars, and its
// near side laid over the hole afterward. The game's flight never sets a disk: there it draws as it always did.
import { GraphicsRenderer } from './render-post.js';
import { v3 } from './world3d.js';
import { FOCAL } from '../render/celestial.js';
import { W, H } from '../render/gfx.js';

import { pack } from '../walk/raster.js';

/**
 * The small planet's place in the feeding scene (star.menuPlanet: x, y the middle, ax, ay how far it drifts, period s,
 * r its radius, px): a slow loop that never leaves the picture. Pure.
 */
export function planetAt(P, t) {
  const a = (2 * Math.PI * t) / P.period;
  return { x: P.x + P.ax * Math.sin(a), y: P.y + P.ay * Math.sin(2 * a + 0.8), r: P.r * (1 + 0.04 * Math.sin(a + 1)) };
}

export class MenuRenderer extends GraphicsRenderer {
  // (a black hole's traced gas, the flight's own: the menu's 3D is drawn ten times a second, so each frame may spend more on it, on a finer grid)
  gasBudget = 30;
  gasScale = 4;
  exotic(o) {
    if (o.scene.backlit) for (const id of o.scene.backlit) this.backlit(o, o.scene.byId[id]);
    const st = o.scene.star, D = st && st.b && st.b.cls === 'BH' && st.disk;
    if (!D || !this.lens) { super.exotic(o); if (st && st.menuPlanet && this.lens) this.planet(o, st.menuPlanet); return; }
    this.disk(o, D, false);
    super.exotic(o);
    this.disk(o, D, true);
  }
  /**
   * The little planet of the feeding scene: a dark disc over the glow, lit only along the rim that faces the disk (a sliver of
   * orange-white, thickest on the side toward the hole, a faint haze round the lit edge), drawn after the lens (it is in front).
   */
  planet(o, P) {
    const Ls = this.lens, q = planetAt(P, o.t || 0), col = this.R.color, r = q.r, lx0 = Ls.cx - q.x, ly0 = Ls.cy - q.y, ll = Math.hypot(lx0, ly0) || 1, lx = lx0 / ll, ly = ly0 / ll;
    const x0 = Math.max(0, Math.floor(q.x - r - 3)), x1 = Math.min(W - 1, Math.ceil(q.x + r + 3)), y0 = Math.max(0, Math.floor(q.y - r - 3)), y1 = Math.min(H - 1, Math.ceil(q.y + r + 3));
    const lz = -0.32, ln = Math.hypot(lx, ly, lz);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - q.x, dy = y + 0.5 - q.y, d = Math.hypot(dx, dy), k = y * W + x, p = col[k];
        if (d > r + 2.5) continue;
        if (d > r) { // (the lit limb's faint haze)
          const side = Math.max(0, (dx * lx + dy * ly) / d), h = Math.exp(-(d - r) * 1.1) * side * side * 0.35;
          col[k] = pack([(p & 255) + 255 * h, ((p >>> 8) & 255) + 190 * h, ((p >>> 16) & 255) + 120 * h]);
          continue;
        }
        const nx = dx / r, ny = dy / r, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)), lit = Math.max(0, (nx * lx + ny * ly + nz * lz) / ln), edge = Math.min(1, (r - d) / 0.9);
        const I = Math.pow(lit, 1.3) * 1.5, a = 0.97 * edge + 0.03;
        col[k] = pack([(p & 255) * (1 - a) + (6 + 255 * I) * a, ((p >>> 8) & 255) * (1 - a) + (4 + 185 * I) * a, ((p >>> 16) & 255) * (1 - a) + (3 + 110 * I) * a]);
      }
    }
  }
  /**
   * A world seen from the side away from the star, the star hidden behind it (an eclipse: Earth from behind): the flight's
   * worlds draw nothing round a disc whose light is behind it, so the thin ring of light bent round through its air is
   * laid here (where nothing's nearer in the picture): a bright inner edge, orange, then red at the very edge, brightest
   * on the star's side and faint round the rest of the limb, over a broad dim glow. Only for the stage that asks (scene.backlit).
   */
  backlit(o, b) {
    if (!b) return;
    const cam = o.cam, d = v3.sub(b.c, cam.p), dist = v3.len(d), z = v3.dot(d, cam.f);
    if (z <= 0) return;
    const sx = W / 2 + (FOCAL * v3.dot(d, cam.r)) / z, sy = H / 2 - (FOCAL * v3.dot(d, cam.u)) / z, rp = FOCAL * Math.tan(Math.asin(Math.min(0.99, b.R / dist)));
    // the star's place on the picture (its direction is the origin's from here)
    const q = v3.sub([0, 0, 0], cam.p), zs = v3.dot(q, cam.f);
    const stx = W / 2 + (FOCAL * v3.dot(q, cam.r)) / zs, sty = H / 2 - (FOCAL * v3.dot(q, cam.u)) / zs, ths = Math.atan2(sty - sy, stx - sx);
    const w = Math.max(2.6, rp * 0.06), reach = w * 4.2, col = this.R.color, dep = this.R.depth;
    const x0 = Math.max(0, Math.floor(sx - rp - reach)), x1 = Math.min(W - 1, Math.ceil(sx + rp + reach)), y0 = Math.max(0, Math.floor(sy - rp - reach)), y1 = Math.min(H - 1, Math.ceil(sy + rp + reach));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - sx, dy = y + 0.5 - sy, r = Math.hypot(dx, dy) - rp;
        if (r < -0.5 || r > reach) continue;
        const k = y * W + x;
        if (dep[k] > 0) continue;
        const th = Math.atan2(dy, dx), side = Math.max(0, Math.cos(th - ths)), m = 0.22 + 0.78 * Math.pow(side, 1.4);
        const u = Math.max(0, r) / w; // 0 at the limb
        // a bright thin core, an orange shoulder, a red edge, then a long dim fall
        const core = Math.exp(-u * u * 2.2), red = Math.exp(-((u - 0.95) ** 2) * 1.6) * 0.55, halo = Math.exp(-u * 0.7) * 0.22;
        const hot = [255 * core + 235 * red * 0 + 200 * halo, 215 * core * 0.92 + 70 * red + 95 * halo, 160 * core * 0.7 + 25 * red + 60 * halo];
        const a = m * (r < 0 ? 0.6 : 1) * 3.4;
        const p = col[k];
        col[k] = pack([(p & 255) + hot[0] * a, ((p >>> 8) & 255) + hot[1] * a, ((p >>> 16) & 255) + hot[2] * a]);
      }
    }
  }
  /**
   * The disk: a flat ring in the plane of D.n (a unit normal), from D.r0 to D.r1 (in lens widths: L px), seen from the
   * camera, hot and bright inside, banded, one side brighter (the side coming toward us: Doppler beaming). front: the
   * half nearer the camera than the hole (laid over the shadow), else the far half (laid under the lens, to be bent).
   */
  disk(o, D, front) {
    const Ls = this.lens, cam = o.cam, st = o.scene.star;
    const col = this.R.color, dep = this.R.depth;
    // the lens's scale in world terms: the lens's L px at the hole's distance is L/FOCAL radians; the disk's radii in km
    const dist = v3.len(v3.sub(st.c, cam.p)), km = (dist * Ls.L) / FOCAL; // km per lens width at the hole
    const n = v3.norm(D.n), e1 = v3.norm(v3.cross(n, [0, 0, 1])), e2 = v3.cross(n, e1);
    const toCam = v3.norm(v3.sub(cam.p, st.c));
    const reach = Ls.L * D.r1 * 1.1;
    const x0 = Math.max(0, Math.floor(Ls.cx - reach * 1.6)), x1 = Math.min(W - 1, Math.ceil(Ls.cx + reach * 1.6)), y0 = Math.max(0, Math.floor(Ls.cy - reach * 1.6)), y1 = Math.min(H - 1, Math.ceil(Ls.cy + reach * 1.6));
    const spin = o.t * (D.spin || 0.5);
    // (all in numbers: the camera's frame, the plane's, the hole's place from the eye; no vectors made a pixel)
    const f = cam.f, r = cam.r, u = cam.u, ox = cam.p[0] - st.c[0], oy = cam.p[1] - st.c[1], oz = cam.p[2] - st.c[2];
    const on = ox * n[0] + oy * n[1] + oz * n[2], nf = n[0] * f[0] + n[1] * f[1] + n[2] * f[2], nr = n[0] * r[0] + n[1] * r[1] + n[2] * r[2], nu = n[0] * u[0] + n[1] * u[1] + n[2] * u[2];
    const gain = D.gain || 1;
    for (let y = y0; y <= y1; y++) {
      const ry = -(y + 0.5 - H / 2) / FOCAL;
      for (let x = x0; x <= x1; x++) {
        const rx = (x + 0.5 - W / 2) / FOCAL;
        // the ray through the pixel (unnormalized: f + r rx + u ry), to the disk's plane: tt along it (in units of its length)
        const dn = nf + nr * rx + nu * ry;
        if (Math.abs(dn) < 1e-5) continue;
        const tt = -on / dn;
        if (tt <= 0) continue;
        const dx = f[0] + r[0] * rx + u[0] * ry, dy = f[1] + r[1] * rx + u[1] * ry, dz = f[2] + r[2] * rx + u[2] * ry;
        const Px = ox + dx * tt, Py = oy + dy * tt, Pz = oz + dz * tt; // from the hole
        const a = Px * e1[0] + Py * e1[1] + Pz * e1[2], b = Px * e2[0] + Py * e2[1] + Pz * e2[2], rr = Math.hypot(a, b) / km;
        if (rr < D.r0 || rr > D.r1) continue;
        const nearSide = Px * toCam[0] + Py * toCam[1] + Pz * toCam[2] > 0;
        if (nearSide !== front) continue;
        const k = y * W + x;
        // (a nearer thing, a ship or station, stays over it)
        if (!front && dep[k] > 1 / (Math.max(1e-6, tt * Math.hypot(dx, dy, dz)) * 1000)) continue;
        const uu = (rr - D.r0) / (D.r1 - D.r0), ang = Math.atan2(b, a) - spin / Math.max(0.4, rr);
        const heat = Math.pow(1 - uu, 1.7), band = 0.72 + 0.28 * Math.sin(rr * 23 + Math.sin(ang * 3 + rr * 5) * 1.2) * Math.cos(ang * 2 - spin * 0.3);
        // the side turning toward us is brighter: the spin's velocity there (n × P) against the way to the eye
        const vx = n[1] * Pz - n[2] * Py, vy = n[2] * Px - n[0] * Pz, vz = n[0] * Py - n[1] * Px, vl = Math.hypot(vx, vy, vz) || 1;
        const beam = 0.55 + 0.75 * Math.pow((vx * toCam[0] + vy * toCam[1] + vz * toCam[2]) / vl * 0.5 + 0.5, 1.5);
        const edge = Math.min(1, (rr - D.r0) / 0.05, (D.r1 - rr) / 0.35);
        const I = heat * band * beam * edge * gain, hot = Math.min(1, I * 1.1);
        const p = col[k];
        col[k] = pack([(p & 255) + 255 * Math.min(1, 0.55 + hot * 0.9) * I * 1.2, ((p >>> 8) & 255) + (150 + 105 * hot * hot) * I * 1.15, ((p >>> 16) & 255) + (60 + 190 * hot ** 3) * I]);
      }
    }
  }
}
