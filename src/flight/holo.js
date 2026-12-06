// The dashboard's holograms, drawn as a hologram shows a thing: only what's turned toward you. A hull, a station, a
// creature: its faces seen through a depth buffer, so what's behind the near side stays hidden until the thing turns
// it toward you; each face a faint glow (brighter where it turns away toward the edge, as a hologram's skin is), its
// outline and the creases between its faces drawn over that. A world (or a star): the half of the ball facing you, its
// surface faint in the hologram's light, its lines of latitude and longitude over it, north kept up. Pure: no DOM (it
// fills arrays of pixels; hud.js puts them on canvases).
import { v3, rotate } from './world3d.js';

const SS = 2; // each pixel worked out from 2 × 2 samples
const LIGHT = (() => { const l = [-0.35, 0.55, -0.75], k = Math.hypot(...l); return l.map((x) => x / k); })(); // (from above left, toward you: the view's own x right, y up, z away)

/**
 * The scale (pixels a meter) a thing of these polygons ([[x, y, z]...] in its own frame) is drawn at, turned by its axes
 * b and seen along the view v (both { f, r, u }), to fill w × h: to the size it shows from here, so a long station seen
 * end-on still fills the frame, never zoomed past about twice.
 */
export function holoScale(polys, b, v, w, h) {
  const ax = (a) => [v3.dot(a, v.r), v3.dot(a, v.u)], F = ax(b.f), R = ax(b.r), U = ax(b.u);
  let ext = 1, ex = 0, ey = 0;
  for (const P of polys) for (const q of P) {
    ext = Math.max(ext, Math.hypot(q[0], q[1], q[2]));
    ex = Math.max(ex, Math.abs(q[0] * F[0] + q[1] * R[0] + q[2] * U[0])); ey = Math.max(ey, Math.abs(q[0] * F[1] + q[1] * R[1] + q[2] * U[1]));
  }
  return { sc: Math.min(w / 2.1 / Math.max(ex, ext * 0.45), h / 2.1 / Math.max(ey, ext * 0.45)), ext, F, R, U };
}

/**
 * A hologram of a thing as you see it, on a w × h grid of pixels: its polygons (in its own frame: x along its f, y along
 * r, z along u) turned by its axes b and seen along the view v (from you to it: v.f away from you, v.r right, v.u up),
 * looked at straight on (no perspective). Only the faces you can see show: the rest are behind them. Returns { data
 * (RGBA, w × h, its color in col, how much it shows in the alpha), sc (pixels a unit), F, R, U (its axes on the screen:
 * [right, up] each) }; opts.sc: the scale, if it's to match something else.
 */
export function holoRaster(polys, b, v, w, h, col, opts = {}) {
  const fit = holoScale(polys, b, v, w, h), sc = opts.sc ?? fit.sc, S = sc * SS, W2 = w * SS, H2 = h * SS;
  const d3 = (a) => [v3.dot(a, v.r), v3.dot(a, v.u), v3.dot(a, v.f)], F = d3(b.f), R = d3(b.r), U = d3(b.u);
  const id = new Int32Array(W2 * H2), zb = new Float32Array(W2 * H2).fill(Infinity);
  const nrm = [], shade = [];
  // each face: its points on the screen (in samples) and how far each is from you
  polys.forEach((P, k) => {
    const pts = P.map((q) => { const x = q[0] * F[0] + q[1] * R[0] + q[2] * U[0], y = q[0] * F[1] + q[1] * R[1] + q[2] * U[1], z = q[0] * F[2] + q[1] * R[2] + q[2] * U[2]; return [W2 / 2 + x * S, H2 / 2 - y * S, z, x, y]; });
    // its normal by Newell's method (in the view's frame: x right, y up, z away), turned toward you, whichever way it's wound
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], c = pts[(i + 1) % pts.length];
      nx += (a[4] - c[4]) * (a[2] + c[2]); ny += (a[2] - c[2]) * (a[3] + c[3]); nz += (a[3] - c[3]) * (a[4] + c[4]);
    }
    const nl = Math.hypot(nx, ny, nz) || 1;
    let n = [nx / nl, ny / nl, nz / nl];
    if (n[2] > 0) n = n.map((x) => -x);
    nrm.push(n);
    const fres = Math.pow(1 - Math.min(1, Math.abs(n[2])), 1.5), lam = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    shade.push(0.15 + 0.3 * fres + 0.12 * lam);
    // filled as a fan of triangles, the nearest face at each sample kept
    for (let i = 1; i + 1 < pts.length; i++) tri(pts[0], pts[i], pts[i + 1], k + 1, id, zb, W2, H2);
  });
  // what shows at each sample: the face's own glow, and where it meets the background, a face nearer or farther, or one
  // turned another way, a line
  const dz = Math.max(fit.ext * 0.03, 3 / S);
  const lev = new Float32Array(W2 * H2), edge = new Float32Array(W2 * H2);
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
    const i = y * W2 + x, f = id[i];
    if (!f) continue;
    let e = 0;
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + ox, Y = y + oy;
      if (X < 0 || Y < 0 || X >= W2 || Y >= H2) { e = Math.max(e, 1); continue; }
      const j = Y * W2 + X, g = id[j];
      if (!g) { e = Math.max(e, 1); continue; } // its outline
      if (g === f) continue;
      // (each face's own surface carried on to the other's sample, so a steep run of faces of one surface doesn't
      // read as one in front of the next; its slope held short of edge-on)
      const a = nrm[f - 1], c = nrm[g - 1];
      const pf = zb[i] + (a[1] * oy - a[0] * ox) / (S * Math.min(a[2], -0.1)), pg = zb[j] + (c[0] * ox - c[1] * oy) / (S * Math.min(c[2], -0.1));
      if (zb[j] - pf > dz) { e = Math.max(e, 0.85); continue; } // in front of something farther off
      if (zb[i] - pg > dz) continue; // (behind: the nearer one draws the line)
      if (a[0] * c[0] + a[1] * c[1] + a[2] * c[2] < 0.77) e = Math.max(e, 0.42); // a crease (a sharp one: a curved hull's facets don't count)
    }
    edge[i] = e; lev[i] = Math.max(shade[f - 1], e);
  }
  return { data: toPixels(lev, edge, w, h, col), sc, F: [F[0], F[1]], R: [R[0], R[1]], U: [U[0], U[1]] };
}

/** A triangle into the depth buffer (screen x, y in samples, z the distance), its samples taking id where it's nearest. */
function tri(a, b, c, k, id, zb, W2, H2) {
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  if (Math.abs(area) < 1e-9) return;
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(W2 - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(H2 - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  const inv = 1 / area;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const w0 = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) * inv, w1 = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) * inv, w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const z = w0 * a[2] + w1 * b[2] + w2 * c[2], i = y * W2 + x;
      if (z < zb[i]) { zb[i] = z; id[i] = k; }
    }
  }
}

/**
 * The samples down to pixels: each pixel the mean of its four, but never fainter than most of the brightest line
 * through it, so the outline stays a clean line rather than a smudge; the lines a little whiter than the glow.
 */
function toPixels(lev, edge, w, h, col) {
  const out = new Uint8ClampedArray(w * h * 4), W2 = w * SS;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0, em = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const s = (y * SS + j) * W2 + x * SS + i; sum += lev[s]; em = Math.max(em, edge[s]); }
    const a = Math.min(1, Math.max(sum / (SS * SS), em * 0.85));
    if (a <= 0) continue;
    const o = (y * w + x) * 4, wh = em * 0.3;
    out[o] = col[0] + (255 - col[0]) * wh; out[o + 1] = col[1] + (255 - col[1]) * wh; out[o + 2] = col[2] + (255 - col[2]) * wh; out[o + 3] = Math.round(a * 255);
  }
  return out;
}

/**
 * A view of a world from you with its north up: f along `dir` (from you to it), up its axis as near as can be, so the
 * ball doesn't roll as you do. Only with its pole within about a degree of where you look, where its axis is little
 * guide, does your own up (fallback) have a say, and never toward its south: rolling can't turn the ball over. As
 * craft.js's ortho: r = up × f, u = f × r.
 */
export function northUp(dir, axis, fallback = [0, 0, 1]) {
  const f = v3.norm(dir), perp = (a) => v3.sub(a, v3.mul(f, v3.dot(a, f)));
  let u = perp(axis);
  const l = v3.len(u), T = 0.02;
  if (l < T) {
    let g = perp(fallback);
    if (v3.len(g) < 1e-6) g = perp(Math.abs(f[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);
    g = v3.norm(g);
    if (v3.dot(g, u) < 0) g = v3.mul(g, -1);
    u = v3.add(u, v3.mul(g, T - l));
  }
  const r = v3.norm(v3.cross(f, u));
  return { f, r, u: v3.cross(r, f) }; // (right-handed, as the flight's camera)
}

/**
 * Latitude and longitude (rad) of each pixel of a ball r pixels across its middle (2r + 1 square), seen from cam
 * ({ f, r, u }: world directions, f from you toward it), as sysmap.js's paintBall lays its surface: the world turned by its
 * spin about its axis, its own basis (b: { axis, basis, spin }). Only the half facing you; elsewhere NaN. Also how
 * squarely each faces you (nz: 1 at the middle, 0 at the rim).
 */
export function globeCoords(b, cam, r) {
  const n = 2 * r + 1, axis = b.axis || [0, 0, 1], basis = b.basis || [[1, 0, 0], [0, 1, 0], axis], spin = b.spin || 0;
  const back = (q) => rotate(q, axis, -spin), Rr = back(cam.r), Uu = back(cam.u), Bb = back(v3.mul(cam.f, -1));
  const dots = (e) => [v3.dot(Rr, e), v3.dot(Uu, e), v3.dot(Bb, e)], E1 = dots(basis[0]), E2 = dots(basis[1]), A = dots(basis[2]);
  const lat = new Float32Array(n * n).fill(NaN), lon = new Float32Array(n * n).fill(NaN), nzs = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const dy = (r - j) / (r + 0.5);
    for (let i = 0; i < n; i++) {
      const dx = (i - r) / (r + 0.5), q = dx * dx + dy * dy;
      if (q > 1) continue;
      const nz = Math.sqrt(1 - q), k = j * n + i;
      lat[k] = Math.asin(Math.max(-1, Math.min(1, A[0] * dx + A[1] * dy + A[2] * nz)));
      lon[k] = Math.atan2(E2[0] * dx + E2[1] * dy + E2[2] * nz, E1[0] * dx + E1[1] * dy + E1[2] * nz);
      nzs[k] = nz;
    }
  }
  return { n, lat, lon, nz: nzs };
}

/**
 * A world (or a star) as a hologram: the half of its ball facing you (seen from cam, its north up: northUp), its lit
 * surface (src: the RGBA pixels of it as painted, 2r + 1 square, as paintBall or paintStar make it, b and cam the frame
 * it was painted in) faint in the
 * hologram's color, brighter toward its rim; its lines of latitude and longitude every `step` (rad) over it, the equator
 * the brightest, turning with it; its rim a bright line. Returns RGBA pixels, the same size.
 */
export function holoGlobe(src, b, cam, r, col, step = Math.PI / 6) {
  const { n, lat, lon, nz } = globeCoords(b, cam, r), out = new Uint8ClampedArray(n * n * 4);
  const band = (x) => Math.floor(x / step), inside = (k) => !Number.isNaN(lat[k]);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    if (!inside(k)) continue;
    const o = k * 4, lum = src && src[o + 3] ? (0.3 * src[o] + 0.59 * src[o + 1] + 0.11 * src[o + 2]) / 255 : 0;
    let a = 0.07 + 0.3 * lum + 0.32 * Math.pow(1 - nz[k], 2), line = 0;
    // a line of the grid crosses between this pixel and the next (right, below): it's drawn on this one
    for (const [ox, oy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const X = i + ox, Y = j + oy, m = Y * n + X;
      if (X < 0 || Y < 0 || X >= n || Y >= n || !inside(m)) { line = Math.max(line, 1); continue; } // its rim
      if (ox < 0 || oy < 0) continue;
      if (band(lat[k]) !== band(lat[m])) line = Math.max(line, Math.sign(lat[k]) !== Math.sign(lat[m]) ? 0.8 : 0.5);
      // (the meridians only away from the poles, where they'd crowd into a blot)
      else if (Math.abs(lat[k]) < 1.3 && band(lon[k]) !== band(lon[m])) line = Math.max(line, 0.45);
    }
    a = Math.min(1, a + line * 0.6);
    const wh = line * 0.3;
    out[o] = col[0] + (255 - col[0]) * wh; out[o + 1] = col[1] + (255 - col[1]) * wh; out[o + 2] = col[2] + (255 - col[2]) * wh; out[o + 3] = Math.round(a * 255);
  }
  return out;
}
