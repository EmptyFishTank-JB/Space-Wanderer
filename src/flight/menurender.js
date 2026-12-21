// The main menu's renderer: the flight's own (render-post.js), with what only the menu's shots need on top. For now:
// an accretion disk round a black hole that has one (scene.star.b.disk, set by the stage: Sagittarius A*'s shot), drawn
// into the picture before the lens is, so the lens bends its far side up over the hole as it does the stars, and its
// near side laid over the hole afterward. The game's flight never sets a disk: there it draws as it always did.
import { GraphicsRenderer } from './render-post.js';
import { v3 } from './world3d.js';
import { FOCAL_REF as FOCAL } from '../render/celestial.js'; // (the menus are drawn at the reference lens, not the FIELD OF VIEW setting)
import { W, H, mix, noise3, hash } from '../render/gfx.js';

import { pack } from '../walk/raster.js';
import { coneFalloff, rangeFalloff, bayer } from './lighting.js';
import { fwdBoost, G, HAZE } from '../render/scatter.js';

/**
 * The small planet's place in the feeding scene (star.menuPlanet: x, y the middle, ax, ay how far it drifts, period s,
 * r its radius, px): a slow loop that never leaves the picture. Pure.
 */
export function planetAt(P, t) {
  const a = (2 * Math.PI * t) / P.period;
  return { x: P.x + P.ax * Math.sin(a), y: P.y + P.ay * Math.sin(2 * a + 0.8), r: P.r * (1 + 0.04 * Math.sin(a + 1)) };
}

const TAU = Math.PI * 2;
/**
 * A pulsar's beams at t seconds (P: { axis (the spin's, unit), e1, e2 (unit vectors square to it and to each other), tilt (rad:
 * how far the magnetic axis leans from the spin axis), w (rad/s: the turn), phase0 }): the beams' azimuth about the spin axis
 * a = phase0 + w t (it only grows), and m, the unit vector of the beam from the north pole; the south pole's is its opposite.
 * Pure.
 */
export function pulsarAt(P, t) {
  const a = P.phase0 + P.w * t;
  return { a, m: pulsarDir(P, a, 1) };
}
/** The direction on a pulsar's cone at azimuth az: sg 1 for the north pole's, -1 for the south's (az is the beams' azimuth when a beam points there). */
export function pulsarDir(P, az, sg = 1) {
  const c = Math.cos(P.tilt), s = Math.sin(P.tilt), ca = Math.cos(az) * s, sa = Math.sin(az) * s;
  return v3.mul([P.axis[0] * c + P.e1[0] * ca + P.e2[0] * sa, P.axis[1] * c + P.e1[1] * ca + P.e2[1] * sa, P.axis[2] * c + P.e1[2] * ca + P.e2[2] * sa], sg);
}
/**
 * How lit a wisp of gas is at t, 0..1: a beam lights it as it sweeps over (the wisp sits on the beams' cone: its azimuth
 * w.phi, its pole w.sg, w.gate how squarely the cone passes through it), and it goes on glowing after, fading over P.glow
 * seconds. Pure.
 */
export function wispLit(P, w, t) {
  const since = ((((P.phase0 + P.w * t - w.phi) % TAU) + TAU) % TAU) / P.w; // (seconds since a beam was at its azimuth)
  return w.gate * Math.exp(-since / P.glow);
}

/**
 * A tiling noise for haze: 256 by 256, four octaves of smooth value noise that repeat at the edges, 0..1, made once (seeded: always
 * the same). hazeAt reads it at (u, v) in tiles, bilinear and wrapping.
 */
function makeHazeTile() {
  const N = 256, out = new Float32Array(N * N), lat = (g, i, j, s) => { const x = ((i % g) + g) % g, y = ((j % g) + g) % g; return hash(x, y, 5100 + s); };
  let amp = 1, tot = 0;
  for (let o = 0; o < 4; o++) {
    const g = 4 << o;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = (x / N) * g, fy = (y / N) * g, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = lat(g, ix, iy, o), b = lat(g, ix + 1, iy, o), c = lat(g, ix, iy + 1, o), d = lat(g, ix + 1, iy + 1, o);
      out[y * N + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
    }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}
const hazeAt = (tile, u, v) => {
  const fu = u - Math.floor(u), fv = v - Math.floor(v), x = fu * 256, y = fv * 256, ix = x | 0, iy = y | 0, tx = x - ix, ty = y - iy, x1 = (ix + 1) & 255, y1 = (iy + 1) & 255;
  const a = tile[iy * 256 + ix], b = tile[iy * 256 + x1], c = tile[y1 * 256 + ix], d = tile[y1 * 256 + x1];
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
};

export class MenuRenderer extends GraphicsRenderer {
  // (a black hole's traced gas, the flight's own: the menu's 3D is drawn ten times a second, so each frame may spend more on it, on a finer grid)
  gasBudget = 30;
  gasScale = 4;
  exotic(o) {
    if (o.scene.backlit) for (const id of o.scene.backlit) this.backlit(o, o.scene.byId[id]);
    if (o.scene.star && o.scene.star.menuPulsar) { this.pulsar(o, o.scene.star); return; }
    if (o.scene.menuStorm) this.stormSky(o, o.scene.menuStorm); // (over the giant too: drawn once the worlds are, over the sky only)
    const st = o.scene.star, D = st && st.b && st.b.cls === 'BH' && st.disk;
    if (!D || !this.lens) { super.exotic(o); if (st && st.menuPlanet && this.lens) this.planet(o, st.menuPlanet); return; }
    this.disk(o, D, false);
    super.exotic(o);
    this.disk(o, D, true);
  }
  /**
   * The craft's lights (render.js spotlight), the same light, worked in plain numbers: the menu has several on at once (the
   * ship's landing lights, a strike's flash), and the flight's version, which makes a few arrays for every pixel it looks at, was
   * most of a frame. A light's own color (L.c) is taken as render.js takes it.
   */
  spotlight(o) {
    const R = this.R, { cam } = o, dep = R.depth, B = R.bytes, hw = W / 2, hh = H / 2, inv = 1 / FOCAL;
    for (const L of o.spots) {
      const tc = L.c || [105, 98, 84], dw = v3.sub(L.p, cam.p);
      const lx = v3.dot(dw, cam.r) * 1000, ly = v3.dot(dw, cam.u) * 1000, lz = v3.dot(dw, cam.f) * 1000;
      const dx0 = v3.dot(L.d, cam.r), dy0 = v3.dot(L.d, cam.u), dz0 = v3.dot(L.d, cam.f);
      const izMin = 1 / (L.range + Math.hypot(lx, ly, lz)), co = Math.cos(L.outer), ci = Math.cos(L.inner), range = L.range;
      for (let y = 0; y < H; y++) {
        const ry = (hh - y - 0.5) * inv;
        for (let x = 0; x < W; x++) {
          const k = y * W + x, iz = dep[k];
          if (iz <= izMin) continue;
          const z = 1 / iz, px = (x + 0.5 - hw) * inv * z, py = ry * z, vx = px - lx, vy = py - ly, vz = z - lz, dl = Math.sqrt(vx * vx + vy * vy + vz * vz);
          if (dl > range || dl < 0.5) continue;
          const cs = (vx * dx0 + vy * dy0 + vz * dz0) / dl;
          if (cs <= co) continue;
          const cone = coneFalloff(cs, co, ci); // (smooth to the beam's edge: render.js spotlight)
          // which way the surface faces, from the pixels beside it (on an edge, a middling guess)
          let face = 0.6;
          const kx = x + 1 < W ? k + 1 : k - 1, ky = y + 1 < H ? k + W : k - W, izx = dep[kx], izy = dep[ky];
          if (izx > 0 && izy > 0 && Math.abs(izx - iz) < iz * 0.08 && Math.abs(izy - iz) < iz * 0.08) {
            const zx = 1 / izx, zy = 1 / izy, sx = x + (x + 1 < W ? 1 : -1), sy = y + (y + 1 < H ? 1 : -1);
            const ax = (sx + 0.5 - hw) * inv * zx - px, ay = ry * zx - py, az = zx - z; // (the next pixel along the row)
            const bx = (x + 0.5 - hw) * inv * zy - px, by = (hh - sy - 0.5) * inv * zy - py, bz = zy - z; // (and the one below or above)
            let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
            const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
            nx /= nl; ny /= nl; nz /= nl;
            if (nx * px + ny * py + nz * z > 0) { nx = -nx; ny = -ny; nz = -nz; } // toward the eye
            face = 0.25 + 0.75 * Math.min(1, Math.max(0, -(nx * vx + ny * vy + nz * vz) / dl));
          }
          const s = L.k * cone * rangeFalloff(dl, range) * face;
          if (s < 0.0015) continue;
          const i4 = k * 4, lum = (B[i4] * 0.3 + B[i4 + 1] * 0.59 + B[i4 + 2] * 0.11) / 255, g = s * (1 - lum) * (1 - lum), bd = bayer(x, y);
          B[i4] += g * (tc[0] + B[i4] * 1.6) + bd; B[i4 + 1] += g * (tc[1] + B[i4 + 1] * 1.6) + bd; B[i4 + 2] += g * (tc[2] + B[i4 + 2] * 1.5) + bd;
        }
      }
    }
  }
  drawSky(o, air) {
    super.drawSky(o, air);
    if (o.scene.menuStorm) this.stormDusk(o, o.scene.menuStorm);
  }
  dust(o) {
    super.dust(o);
    if (o.scene.menuStorm) this.stormBolts(o, o.scene.menuStorm);
    if (o.scene.menuNebula) this.nebulaHaze(o, o.scene.menuNebula);
  }
  /**
   * Haze, layer on layer, through a nebula (scene.menuNebula): N.layers, each a plane across the view at its own distance (z, km)
   * with its own color, thickness and drift, its density a tiling noise read where the eye's ray crosses the plane (so near layers
   * slide across the view when the camera moves, far ones hardly: the parallax), lit by the young stars in it (N.stars: { p, c, power,
   * reach, R, glare }, km) the more the nearer they are to the plane's point, laid over the picture far to near, each only over what
   * is farther than it (the depth buffer: the outpost and the ships in front of a layer stay clear of it, those behind it are
   * veiled). The stars and the ships' engine glows (N.items(t): { p, c, r, a }) are laid in their place among the layers, so a layer
   * nearer than a star dims it. The density and the light are worked on every second pixel and spread smoothly.
   */
  nebulaHaze(o, N) {
    const cam = o.cam, t = o.t || 0, col = this.R.color, dep = this.R.depth, gw = W >> 1, gh = H >> 1;
    const tile = this.hazeTile || (this.hazeTile = makeHazeTile());
    const dens = this.hazeD && this.hazeD.length === gw * gh ? this.hazeD : (this.hazeD = new Float32Array(gw * gh)), lr = this.hazeL && this.hazeL.length === gw * gh * 3 ? this.hazeL : (this.hazeL = new Float32Array(gw * gh * 3));
    const r0 = N.axes.r, u0 = N.axes.u, cpr = v3.dot(cam.p, r0), cpu = v3.dot(cam.p, u0);
    const fr = v3.dot(cam.f, r0), rr = v3.dot(cam.r, r0), ur = v3.dot(cam.u, r0), fu = v3.dot(cam.f, u0), ru = v3.dot(cam.r, u0), uu = v3.dot(cam.u, u0);
    // the things among the layers: the stars and the glows, far to near, each its depth along the view
    const items = [];
    for (const s of N.stars) { const d = v3.sub(s.p, cam.p), z = v3.dot(d, cam.f); if (z > 0.05) items.push({ z, x: W / 2 + (FOCAL * v3.dot(d, cam.r)) / z, y: H / 2 - (FOCAL * v3.dot(d, cam.u)) / z, star: s }); }
    for (const g of N.items(t, cam)) { const d = v3.sub(g.p, cam.p), z = v3.dot(d, cam.f); if (z > 0.02) items.push({ z, x: W / 2 + (FOCAL * v3.dot(d, cam.r)) / z, y: H / 2 - (FOCAL * v3.dot(d, cam.u)) / z, glow: g }); }
    items.sort((a, b) => b.z - a.z);
    let ii = 0;
    const drawItem = (it) => {
      const iz = 1 / (it.z * 1000);
      if (it.star) {
        const s = it.star, pr = Math.min(40, (FOCAL * s.R) / it.z);
        this.cloud(it.x, it.y, Math.max(16, 8 + pr * 3) * s.glare, s.c, 0.45 * s.power, 0, iz);
        this.cloud(it.x, it.y, Math.max(5, 3 + pr) * s.glare, mix(s.c, [255, 255, 255], 0.5), 0.9, 0, iz);
        const x = Math.floor(it.x), y = Math.floor(it.y);
        if (x >= 0 && y >= 0 && x < W && y < H && dep[y * W + x] <= iz) col[y * W + x] = pack([255, 255, 255]);
      } else {
        const g = it.glow, pr = Math.max(0.8, (FOCAL * g.r) / it.z);
        this.cloud(it.x, it.y, pr * 3.4, g.c, 0.4 * g.a, 0, iz);
        this.cloud(it.x, it.y, pr * 1.4, mix(g.c, [255, 255, 255], 0.55), 0.95 * g.a, 0, iz);
      }
    };
    for (const L of N.layers) {
      while (ii < items.length && items[ii].z >= L.z) drawItem(items[ii++]);
      const izL = 1 / (L.z * 1000), sc = 1 / L.scale, dxs = L.drift[0] * t, dys = L.drift[1] * t;
      // the layer's density, and the light on it, at half the picture's grain
      for (let gy = 0; gy < gh; gy++) {
        const dy = -(gy * 2 + 1 - H / 2) / FOCAL;
        for (let gx = 0; gx < gw; gx++) {
          const dx = (gx * 2 + 1 - W / 2) / FOCAL, k = gy * gw + gx;
          const u = (cpr + L.z * (fr + dx * rr + dy * ur) + dxs) * sc, v = (cpu + L.z * (fu + dx * ru + dy * uu) + dys) * sc;
          const n = 0.68 * hazeAt(tile, u, v) + 0.32 * hazeAt(tile, u * 2.7 + 11.3, v * 2.7 + 5.1);
          const d = Math.max(0, Math.min(1, (n - L.cut) / (1 - L.cut)));
          dens[k] = d * d * (3 - 2 * d) * L.k;
          let lrr = L.amb, lgg = L.amb, lbb = L.amb;
          const wx = cam.p[0] + (cam.f[0] + cam.r[0] * dx + cam.u[0] * dy) * L.z, wy = cam.p[1] + (cam.f[1] + cam.r[1] * dx + cam.u[1] * dy) * L.z, wz = cam.p[2] + (cam.f[2] + cam.r[2] * dx + cam.u[2] * dy) * L.z;
          // (forward scatter, scatter.js: the haze's grains throw a star's light on toward the eye most when the star is behind the plane's point, the eye looking
          // toward it through the haze; vx: the eye's ray to the point, unit)
          const il = 1 / Math.sqrt(1 + dx * dx + dy * dy), vx = (wx - cam.p[0]) / L.z * il, vy = (wy - cam.p[1]) / L.z * il, vz = (wz - cam.p[2]) / L.z * il;
          for (const s of N.stars) {
            const ex = wx - s.p[0], ey = wy - s.p[1], ez = wz - s.p[2], e2 = ex * ex + ey * ey + ez * ez, cosT = -(ex * vx + ey * vy + ez * vz) / (Math.sqrt(e2) || 1);
            const w = (s.power / (1 + e2 / (s.reach * s.reach))) * fwdBoost(G.NEBULA, HAZE.NEBULA_K, cosT);
            lrr += (s.c[0] / 255) * w; lgg += (s.c[1] / 255) * w; lbb += (s.c[2] / 255) * w;
          }
          lr[k * 3] = lrr; lr[k * 3 + 1] = lgg; lr[k * 3 + 2] = lbb;
        }
      }
      for (let y = 0; y < H; y++) {
        const fy = Math.min(gh - 1.001, Math.max(0, (y + 0.5) / 2 - 0.5)), iy = fy | 0, ty = fy - iy;
        for (let x = 0; x < W; x++) {
          const k = y * W + x;
          if (dep[k] > izL) continue; // (something nearer than the layer: not veiled by it)
          const fx = Math.min(gw - 1.001, Math.max(0, (x + 0.5) / 2 - 0.5)), ix = fx | 0, tx = fx - ix, i00 = iy * gw + ix, i10 = i00 + 1, i01 = i00 + gw, i11 = i01 + 1;
          const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
          const A = dens[i00] * w00 + dens[i10] * w10 + dens[i01] * w01 + dens[i11] * w11;
          if (A < 0.004) continue;
          const a = Math.min(0.94, A), j00 = i00 * 3, j10 = i10 * 3, j01 = i01 * 3, j11 = i11 * 3;
          const Lr = lr[j00] * w00 + lr[j10] * w10 + lr[j01] * w01 + lr[j11] * w11, Lg = lr[j00 + 1] * w00 + lr[j10 + 1] * w10 + lr[j01 + 1] * w01 + lr[j11 + 1] * w11, Lb = lr[j00 + 2] * w00 + lr[j10 + 2] * w10 + lr[j01 + 2] * w01 + lr[j11 + 2] * w11;
          const p = col[k];
          col[k] = pack([(p & 255) * (1 - a) + L.c[0] * Lr * a, ((p >>> 8) & 255) * (1 - a) + L.c[1] * Lg * a, ((p >>> 16) & 255) * (1 - a) + L.c[2] * Lb * a]);
        }
      }
    }
    while (ii < items.length) drawItem(items[ii++]);
  }
  /**
   * The storm cloud (scene.menuStorm: puffs { c (world km), r (km), k, seed } far across the storm's wall, the sun's direction, and
   * at(t): { alive: the strikes now, flash }): each puff a ball of cloud shaded by the sun low behind the camera (warm on its sunward
   * face, a cold gray in the shade), laid far to near over the sky at half the picture's size and put over it smoothly (the storm is
   * far: soft), where nothing solid is, so the ridge and the ground draw over it. A strike lights the puffs round it from inside
   * (a cold blue-white), more the nearer the bolt, and a flash of heat lightning lights them all a little.
   */
  stormDusk(o, S) {
    const cam = o.cam;
    // the dusk sky: a band of dim rose over the horizon, the sky above it going to a deep blue-violet
    {
      const col0 = this.R.color, fu = v3.dot(cam.f, S.up), ru = v3.dot(cam.r, S.up), uu = v3.dot(cam.u, S.up);
      for (let y = 0; y < H; y++) {
        const dy = -(y + 0.5 - H / 2) / FOCAL;
        for (let x = 0; x < W; x++) {
          const dx = (x + 0.5 - W / 2) / FOCAL, e = (fu + ru * dx + uu * dy) / Math.sqrt(1 + dx * dx + dy * dy), g = Math.exp(-Math.max(0, e) / 0.2), z = 1 - Math.min(1, Math.max(0, e) * 1.6);
          const k = y * W + x, p = col0[k];
          col0[k] = pack([(p & 255) + 100 * g * 0.8 + 8 * z, ((p >>> 8) & 255) + 62 * g * 0.8 + 9 * z, ((p >>> 16) & 255) + 88 * g * 0.8 + 26 * z]);
        }
      }
    }
  }
  stormSky(o, S) {
    const cam = o.cam, t = o.t || 0, st = S.at(t), hw = W >> 1, hh = H >> 1, n = hw * hh;
    if (!this.stormBuf || this.stormBuf.length !== n * 4) this.stormBuf = new Float32Array(n * 4);
    const buf = this.stormBuf; buf.fill(0);
    const tile = this.stormNoise || (this.stormNoise = (() => { const a = new Float32Array(64 * 64); for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) a[y * 64 + x] = (noise3(x * 0.19, y * 0.19, 3.1, 41) + 0.5 * noise3(x * 0.41, y * 0.41, 7.7, 43)) / 1.5; return a; })());
    const Lc = [v3.dot(S.sun, cam.r), v3.dot(S.sun, cam.u), v3.dot(S.sun, cam.f)];
    const items = [];
    for (const p of S.puffs) { const d = v3.sub(p.c, cam.p), z = v3.dot(d, cam.f); if (z > 0.5) items.push({ p, d, z }); }
    items.sort((a, b) => b.z - a.z);
    const bolts = st.alive.map((q) => S.bolts[q.k]).map((b, i) => ({ c: v3.mul(v3.add(b.top, b.bottom), 0.5), a: st.alive[i].ph.flash }));
    for (const { p, d, z } of items) {
      const sx = (W / 2 + (FOCAL * v3.dot(d, cam.r)) / z) / 2, sy = (H / 2 - (FOCAL * v3.dot(d, cam.u)) / z) / 2, rad = (FOCAL * p.r) / z / 2;
      if (rad < 1 || sx + rad < 0 || sx - rad > hw || sy + rad < 0 || sy - rad > hh) continue;
      // the flash in this puff: the strikes near it, and the heat lightning's all over
      let fl = st.flash * 0.2;
      for (const b of bolts) { const dd = v3.len(v3.sub(p.c, b.c)); fl += b.a * Math.exp(-(dd * dd) / 5) * 0.9; }
      fl = Math.min(1.4, fl);
      const x0 = Math.max(0, Math.floor(sx - rad)), x1 = Math.min(hw - 1, Math.ceil(sx + rad)), y0 = Math.max(0, Math.floor(sy - rad)), y1 = Math.min(hh - 1, Math.ceil(sy + rad));
      const low = 1 - Math.min(1, p.hk / S.top); // (the base of the storm, dark)
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5 - sx) / rad, dy = (y + 0.5 - sy) / rad, q = dx * dx + dy * dy;
        if (q >= 1) continue;
        const nz = Math.sqrt(1 - q), lit = Math.max(0, dx * Lc[0] - dy * Lc[1] - nz * Lc[2]);
        const nv = tile[(((y * 3 + p.seed) | 0) & 63) * 64 + (((x * 3 + p.seed * 5) | 0) & 63)];
        const a = Math.min(1, (1 - q) ** 1.1 * p.k * (0.5 + 0.9 * nv));
        const sunK = lit * (1 - 0.6 * low), glow = fl * (0.5 + 0.9 * (1 - q)) * (0.55 + 0.6 * nv);
        const cr = 22 + 160 * sunK * (0.7 + 0.3 * nv) + 170 * glow, cg = 25 + 85 * sunK * (0.7 + 0.3 * nv) + 185 * glow, cb = 42 + 70 * sunK * (0.7 + 0.3 * nv) + 255 * glow;
        const i = (y * hw + x) * 4, k = 1 - a;
        buf[i] = buf[i] * k + cr * a; buf[i + 1] = buf[i + 1] * k + cg * a; buf[i + 2] = buf[i + 2] * k + cb * a; buf[i + 3] = buf[i + 3] * k + a;
      }
    }
    // over the sky, smoothly, where nothing solid is yet
    const col = this.R.color, dep = this.R.depth;
    for (let y = 0; y < H; y++) {
      const fy = Math.min(hh - 1.001, Math.max(0, (y + 0.5) / 2 - 0.5)), iy = fy | 0, ty = fy - iy;
      for (let x = 0; x < W; x++) {
        const k = y * W + x;
        if (dep[k] > 2e-6) continue; // (the ground, the ridge: not the sky, nor a world far off in it)
        const fx = Math.min(hw - 1.001, Math.max(0, (x + 0.5) / 2 - 0.5)), ix = fx | 0, tx = fx - ix, i00 = (iy * hw + ix) * 4, i10 = i00 + 4, i01 = i00 + hw * 4, i11 = i01 + 4;
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        const A = buf[i00 + 3] * w00 + buf[i10 + 3] * w10 + buf[i01 + 3] * w01 + buf[i11 + 3] * w11;
        if (A < 0.004) continue;
        if (A > 0.55) dep[k] = 5e-5; // (a cloud is something: a world behind it doesn't show through, a bolt in front of it does)
        const p = col[k];
        col[k] = pack([(p & 255) * (1 - A) + buf[i00] * w00 + buf[i10] * w10 + buf[i01] * w01 + buf[i11] * w11, ((p >>> 8) & 255) * (1 - A) + buf[i00 + 1] * w00 + buf[i10 + 1] * w10 + buf[i01 + 1] * w01 + buf[i11 + 1] * w11, ((p >>> 16) & 255) * (1 - A) + buf[i00 + 2] * w00 + buf[i10 + 2] * w10 + buf[i01 + 2] * w01 + buf[i11 + 2] * w11]);
      }
    }
  }
  /**
   * The bolts (lightning.js): each strike's grown channel laid on the picture between its top (in the cloud) and where it
   * strikes, the leader's branches faint as it steps out, the struck path blinding in the return stroke, the re-strikes
   * flickering after (boltPhase, as the flight's own storms, render.js drawBolts); behind the ridge and the rover where they
   * stand in front of it.
   */
  stormBolts(o, S) {
    const st = S.at(o.t || 0), cam = o.cam, col = this.R.color, dep = this.R.depth;
    for (const q of st.alive) {
      const B = S.bolts[q.k], top = this.stormProj(cam, B.top), bot = this.stormProj(cam, B.bottom);
      if (!top || !bot) continue;
      const ch = (bot.y - top.y) / B.st.h, cw = ch * 0.5 * B.wide, rx = (top.x + bot.x) / 2 - 0.5 * B.st.w * cw, ry = top.y, iz = 1 / (bot.z * 1000), { cells, main } = B.st, ph = q.ph;
      const plot = (x, y, a) => {
        x = Math.round(x); y = Math.round(y);
        if (a <= 0.01 || x < 0 || y < 0 || x >= W || y >= H) return;
        const k = y * W + x;
        if (dep[k] > iz * 1.25) return; // (something nearer: the ridge, the rover)
        const p = col[k];
        col[k] = pack([(p & 255) + (230 - (p & 255)) * a, ((p >>> 8) & 255) + (226 - ((p >>> 8) & 255)) * a, ((p >>> 16) & 255) + (255 - ((p >>> 16) & 255)) * a]);
      };
      for (let i = 1; i < cells.length; i++) {
        const c = cells[i], p = cells[c.parent], onMain = main && main.has(i), a = onMain && ph.stroke > 0 ? ph.stroke : ph.leader * (main ? 0.6 : 1);
        if (a <= 0.01) continue;
        const x0 = rx + (p.ox + 0.5) * cw, y0 = ry + (p.oy + 0.5) * ch, x1 = rx + (c.ox + 0.5) * cw, y1 = ry + (c.oy + 0.5) * ch, n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1));
        for (let s = 0; s <= n; s++) {
          const x = x0 + ((x1 - x0) * s) / n, y = y0 + ((y1 - y0) * s) / n;
          plot(x, y, a);
          if (onMain && ph.stroke > 0.4) { plot(x + 1, y, a * 0.55); plot(x - 1, y, a * 0.35); }
        }
      }
    }
  }
  /** A world point on the picture from a camera: { x, y, z (km ahead) }, or null behind it. */
  stormProj(cam, p) {
    const d = v3.sub(p, cam.p), z = v3.dot(d, cam.f);
    return z > 0.05 ? { x: W / 2 + (FOCAL * v3.dot(d, cam.r)) / z, y: H / 2 - (FOCAL * v3.dot(d, cam.u)) / z, z } : null;
  }
  /**
   * A pulsar (star.menuPulsar, pulsarAt). The star is a point: a white pixel in layered glow (core, halo, a faint wide bloom,
   * faint diffraction spikes), no disc. Two lighthouse beams from the magnetic poles sweep round the tilted spin axis: each a
   * soft cone (a hot core in a Gaussian falloff across, widening and fading along its length), faint in empty space and
   * brighter where it crosses gas (the wisps: lit as a beam crosses them, glowing on after). When a beam swings near the line of
   * sight the star flares: its bloom and spikes grow and a streak and a veil of light cross the frame. The spin axis has
   * a wind nebula of its own, drawn apart from the beams in synchrotron blue-white to violet: a torus of knotty rings and
   * diffuse gas in the plane square to the spin axis, and two soft polar jets along it, knots flowing out.
   */
  pulsar(o, st) {
    const P = st.menuPulsar, cam = o.cam, t = o.t || 0, B = pulsarAt(P, t), col = this.R.color, dep = this.R.depth, N = P.neb || {};
    const proj = (q) => { const d = v3.sub(q, cam.p), z = v3.dot(d, cam.f); return z > 0.05 ? { x: W / 2 + (FOCAL * v3.dot(d, cam.r)) / z, y: H / 2 - (FOCAL * v3.dot(d, cam.u)) / z, z } : null; };
    // (light added to a pixel: not over anything nearer, the moon's disc, unless any)
    const add = (x, y, c1, k, any) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return; const i = y * W + x; if (!any && dep[i] > 0) return; const p = col[i]; col[i] = pack([(p & 255) + c1[0] * k, ((p >>> 8) & 255) + c1[1] * k, ((p >>> 16) & 255) + c1[2] * k]); };
    // a Gaussian blob of light, sigma px, at (x, y): its pixels out to 2.5 sigma
    const blob = (x, y, sg, c1, k) => {
      const R = Math.max(1, Math.ceil(2.5 * sg)), x0 = Math.max(0, Math.floor(x - R)), x1 = Math.min(W - 1, Math.ceil(x + R)), y0 = Math.max(0, Math.floor(y - R)), y1 = Math.min(H - 1, Math.ceil(y + R)), R2 = 1 / (R * R);
      for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
        const i = yy * W + xx; if (dep[i] > 0) continue;
        const u = 1 - ((xx + 0.5 - x) ** 2 + (yy + 0.5 - y) ** 2) * R2; if (u <= 0) continue; const w = k * u * u * u; if (w < 0.004) continue; // (a cheap bell, near a Gaussian)
        const p = col[i]; col[i] = pack([(p & 255) + c1[0] * w, ((p >>> 8) & 255) + c1[1] * w, ((p >>> 16) & 255) + c1[2] * w]);
      }
    };
    // a soft streak along a ray from the star: ptAt(s) its world point, over s0..s1 in n steps; width(s) its sigma in km, level(s) its
    // brightness, cc the colors (a hot core and an outer glow, the core a third as wide). Stamps of Gaussian blobs along the projected curve.
    const streak = (ptAt, s0, s1, n, width, level, cc) => {
      let prev = null;
      for (let i = 0; i <= n; i++) {
        const s = s0 + ((s1 - s0) * i) / n, q = proj(ptAt(s));
        if (!q) { prev = null; continue; }
        const sg = Math.min(9, Math.max(0.55, (FOCAL * width(s)) / q.z)), lv = level(s);
        if (prev && lv > 0.003) {
          const len = Math.hypot(q.x - prev.x, q.y - prev.y), dnom = (FOCAL * (s1 - s0)) / (n * q.z), d = Math.max(1, sg * 0.75), m = Math.max(1, Math.ceil(len / d));
          const amp = Math.min(3, (dnom / (m * sg * 2.5066))) * lv;
          for (let j = 1; j <= m; j++) {
            const u = j / m, x = prev.x + (q.x - prev.x) * u, y = prev.y + (q.y - prev.y) * u;
            blob(x, y, sg, cc[1], amp);
            blob(x, y, Math.max(0.5, sg * 0.33), cc[0], amp * 0.7 * Math.min(1, 1.2 / sg + 0.25));
          }
        }
        prev = q;
      }
    };
    const eye = v3.norm(v3.sub(cam.p, st.c)), toward = Math.max(0, v3.dot(B.m, eye)), tow2 = Math.max(0, -v3.dot(B.m, eye));
    const ang = Math.acos(Math.min(1, Math.max(toward, tow2))), pulse = Math.exp(-((ang / (P.flare || 0.45)) ** 2));
    // the wisps: a faint violet of their own, and the beam's blue-white where it has just been
    const lits = P.wisps.map((w) => wispLit(P, w, t));
    P.wisps.forEach((w, wi) => {
      const lit = lits[wi], c0 = v3.add(st.c, v3.mul(w.dir, w.range)), hot = mix(w.c, [190, 220, 255], 0.75 * lit), a = w.base + w.peak * lit;
      for (const pf of w.puffs) {
        const q = proj(v3.add(c0, pf.off));
        if (!q) continue;
        const rad = (FOCAL * pf.r) / q.z;
        if (q.x + rad < 0 || q.x - rad > W || q.y + rad < 0 || q.y - rad > H || rad < 1.5) continue;
        this.cloud(q.x, q.y, rad, hot, a * pf.k, pf.seed);
      }
    });
    const c = proj(st.c);
    if (!c) return;
    // the wind nebula: the torus (in the plane square to the spin axis) of knotty rings and a diffuse disc of gas, blue-white inside, violet out
    const ax = P.axis, rings = N.rings || [6, 10, 15], span = rings[rings.length - 1] * 1.3, spin = 0.05 * t, nP = N.torus || 520;
    const vn = (x, sd) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash(i, sd, 6100) * (1 - u) + hash(i + 1, sd, 6100) * u; };
    for (let k = 0; k < nP; k++) {
      const h = (j) => hash(k, j, 6200), ring = k % 5 < 3;
      let r, th = h(1) * TAU, hgt, kn, wid = 0.25;
      if (ring) { const ri = k % 3; r = rings[ri] * (1 + (h(2) - 0.5) * 0.09); hgt = (h(3) + h(4) - 1) * 0.5; kn = 0.35 + 0.8 * vn(th * 2.2 + ri * 7, 3 + ri); wid = 0.6; }
      else { r = span * Math.sqrt(h(2)) * 0.95 + 1.5; hgt = (h(3) + h(4) - 1) * 1.1; kn = 0.12 * (0.5 + vn(th * 1.6, 9)); }
      th += spin * (1 + 4 / (r + 2));
      const dop = 0.65 + 0.35 * Math.sin(th - 0.6); // (the flow toward us a little brighter on one side)
      const q = proj(v3.add(st.c, v3.add(v3.add(v3.mul(P.e1, Math.cos(th) * r), v3.mul(P.e2, Math.sin(th) * r)), v3.mul(ax, hgt))));
      if (!q) continue;
      const mixv = Math.min(1, r / span), rp = Math.max(0.9, (FOCAL * (ring ? 0.5 : 1.2)) / q.z * (0.8 + 0.5 * h(5)));
      blob(q.x, q.y, rp, mix([175, 205, 255], [150, 105, 235], mixv), (ring ? 0.25 : 0.2) * kn * dop * (1 - 0.55 * mixv) * (N.k ?? 1) * (wid > 0 ? 1 : 1));
    }
    // the polar jets, along the spin axis: a soft violet column with a hot thin core, wandering a little (a kink), and knots flowing out
    const jl = N.jet || 40, kink = (sg, s) => v3.mul(P.e1, Math.sin(s * 0.33 - 0.5 * t + (sg > 0 ? 0 : 2)) * 0.05 * s);
    for (const sg of [1, -1]) {
      const at = (s) => v3.add(v3.add(st.c, v3.mul(ax, s * sg)), kink(sg, s));
      streak(at, 1.5, jl, 22, (s) => 0.35 + 0.07 * s, (s) => 0.2 * (N.k ?? 1) * Math.exp(-s / (jl * 0.55)) * Math.min(1, s / 4), [[200, 180, 255], [125, 100, 235]]);
      for (let j = 0; j < 9; j++) {
        const u = (((j + (sg > 0 ? 0 : 0.43)) / 9 + t * 0.018) % 1 + 1) % 1, s = 6 + u * (jl - 6), q = proj(at(s));
        if (!q) continue;
        const env = Math.sin(Math.PI * Math.pow(u, 0.6)) ** 1.5, rad = Math.max(2.5, (FOCAL * (0.9 + 0.09 * s)) / q.z * (0.7 + 0.6 * hash(j, sg, 6300)));
        this.cloud(q.x, q.y, rad, mix([170, 150, 255], [215, 225, 255], 0.5 * hash(j, 5, 6300)), 0.26 * env * (0.5 + hash(j, sg + 3, 6300)) * (N.k ?? 1), 40 + j * 13 + (sg > 0 ? 0 : 7));
      }
    }
    // the beams: a soft cone from each pole, widening and fading; where gas lies on it (a wisp near that point of the beam) it is brighter
    const gasAt = (p) => { let g = 0; P.wisps.forEach((w, wi) => { const d = v3.len(v3.sub(p, v3.add(st.c, v3.mul(w.dir, w.range)))) / (w.r * 1.1); if (d < 2.5) g += Math.exp(-d * d) * (0.6 + lits[wi]); }); return g; };
    for (const sg of [1, -1]) {
      const m = v3.mul(B.m, sg);
      streak((s) => v3.add(st.c, v3.mul(m, s)), 0.8, P.len, P.samples ? Math.min(90, P.samples) : 90, (s) => 0.22 + 0.05 * s,
        (s) => P.beam * Math.exp(-s / P.reach) * (1 - (s / P.len) ** 3) * (0.09 + 3.6 * gasAt(v3.add(st.c, v3.mul(m, s)))) * (1 + 2 * Math.exp(-s / 5)) * 0.5, [[225, 238, 255], [105, 150, 255]]);
    }
    // the star: layered glow (a faint wide bloom, a halo, a core), faint diffraction spikes, and the flare as a beam swings by the line of sight
    const hx = c.x, hy = c.y, hl = P.halo;
    this.cloud(hx, hy, 46 * hl * (1 + 0.5 * pulse), [90, 120, 255], 0.07 + 0.2 * pulse);
    this.cloud(hx, hy, 15 * hl * (1 + 0.4 * pulse), [120, 160, 255], 0.2 + 0.3 * pulse);
    this.cloud(hx, hy, 5.5 * hl, [190, 215, 255], 0.45 + 0.2 * pulse);
    this.cloud(hx, hy, 2.4 * hl, [240, 248, 255], 0.9);
    const SL = 16 + 46 * pulse;
    for (let k = 2; k < SL; k++) {
      const f = (1 - k / SL) ** 1.6 / (1 + 0.1 * k);
      for (const [dx, dy] of [[k, 0], [-k, 0], [0, k], [0, -k]]) { add(hx + dx, hy + dy, [190, 215, 255], 0.5 * f * (0.6 + 0.5 * pulse)); }
      if (k < SL * 0.5) for (const [dx, dy] of [[k, k], [-k, k], [k, -k], [-k, -k]]) add(hx + dx * 0.7, hy + dy * 0.7, [150, 170, 255], 0.16 * f * (1 + pulse));
    }
    if (pulse > 0.05) { // the lighthouse flare: a streak across the frame and a veil of light over it
      const yy = Math.round(hy);
      for (let x = 0; x < W; x++) { const k = pulse * 0.4 * Math.exp(-Math.abs(x - hx) / 110); add(x, yy, [170, 195, 255], k, true); add(x, yy - 1, [110, 140, 255], k * 0.35, true); add(x, yy + 1, [110, 140, 255], k * 0.35, true); }
      const vk = 0.07 * pulse;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, d2 = ((x - hx) ** 2 + (y - hy) ** 2) / 4900, w = vk / (1 + d2); const p = col[i]; col[i] = pack([(p & 255) + 120 * w, ((p >>> 8) & 255) + 150 * w, ((p >>> 16) & 255) + 255 * w]); }
    }
    const x = Math.floor(hx), y = Math.floor(hy);
    if (x >= 0 && y >= 0 && x < W && y < H) { col[y * W + x] = pack([255, 255, 255]); }
    this.starAt = { x: hx, y: hy, r: 1, c: [190, 215, 255], k: -1, iz: 0 }; // (the flight's glare, compose)
  }
  /**
   * A station that is in the shade (station.shade: the share of its light that reaches it, per color): its lamps are the menu's
   * own over the picture, and stay as bright as ever. The flight lights every station by the star alone, with no shadow of
   * a world on it; a moon's shadow is done here, over the pixels the station just drew (those at its own depth).
   */
  station(o, st = o.scene.station) {
    super.station(o, st);
    if (!st || !st.shade) return;
    const cam = o.cam, d = v3.sub(st.c, cam.p), z = v3.dot(d, cam.f), rad = st.shadeR || 5;
    if (z <= rad) return;
    const sx = W / 2 + (FOCAL * v3.dot(d, cam.r)) / z, sy = H / 2 - (FOCAL * v3.dot(d, cam.u)) / z, pr = (FOCAL * rad) / (z - rad) + 2;
    const x0 = Math.max(0, Math.floor(sx - pr)), x1 = Math.min(W - 1, Math.ceil(sx + pr)), y0 = Math.max(0, Math.floor(sy - pr)), y1 = Math.min(H - 1, Math.ceil(sy + pr));
    const dist = v3.len(d), near = 1 / ((dist + rad) * 1000), far = 1 / (Math.max(0.01, dist - rad) * 1000), col = this.R.color, dep = this.R.depth, k = st.shade;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x, iz = dep[i];
      if (iz < near * 0.98 || iz > far * 1.02) continue;
      const p = col[i];
      col[i] = pack([(p & 255) * k[0], ((p >>> 8) & 255) * k[1], ((p >>> 16) & 255) * k[2]]);
    }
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
