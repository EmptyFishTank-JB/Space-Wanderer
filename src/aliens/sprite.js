// An alien drawn flat, the way the walk draws everyone: a card turned to the
// eye, its picture chosen by where you stand round it (eight of them, as the
// old shooters had: front, the three-quarters, the sides, the back), in the
// pose of its stride. Each picture is cast from the body's parts (body.js) by
// a small orthographic ray caster, so every view agrees with every other and
// with the 3D model the parts make; then shaded in a few flat tones and
// outlined, for the pixel look. The pictures come out in the raster's own
// texture form ({ w, h, data: Uint32Array }), at the walk's 32 px a meter, and
// are kept once drawn. Pure: no DOM.
import { v3, posed } from './body.js';
import { sheetSprite, sheetSize } from './sheet.js';

export const PPM = 32; // texels a meter, as the walk's people
export const VIEWS = 8;
export const POSES = 5; // standing, and the four steps of a stride

/** Which of the eight pictures: the figure facing `yaw` (the walk's: + toward starboard), seen from `toEye` ([dx, dy] from it to you). 0 front, 2 its left, 4 back, 6 its right. */
export function viewFor(yaw, toEye) {
  const rel = Math.atan2(toEye[1], toEye[0]) - yaw; // + round toward its right, in the walk's frame
  return ((Math.round(-rel / (Math.PI / 4)) % VIEWS) + VIEWS) % VIEWS;
}

const hash3 = (x, y, z, s) => { let h = (Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791) ^ Math.imul(s | 0, 2654435761)) >>> 0; h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };

/** A pattern's color at a point on a part (q: the hit in the part's own unscaled terms), from its base. */
function patterned(p, q, base, mats, seed) {
  const alt = mats.skin2, mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  switch (p.pat) {
    case 'stripes': return Math.sin(q[2] * 38 + Math.sin(q[1] * 9) * 1.5) > 0.35 ? alt : base;
    case 'spots': { const g = 0.07, cx = Math.floor(q[0] / g), cy = Math.floor(q[1] / g), cz = Math.floor(q[2] / g); return hash3(cx, cy, cz, seed) > 0.72 ? alt : base; }
    case 'ribs': return ((q[2] / (p.r[2] * 2) + 0.5) * 11) % 1 < 0.28 ? mix(base, [0, 0, 0], 0.5) : base;
    // scales: offset rows of small cells, each edged darker, one in a few paler
    case 'scales': { const g = 0.06, row = Math.floor(q[2] / g), u = (q[0] + q[1]) / g + (row & 1) * 0.5, fz = q[2] / g - row, k = hash3(Math.floor(u), row, 3, seed); return fz < 0.25 ? mix(base, [0, 0, 0], 0.16) : mix(base, k > 0.5 ? [255, 255, 255] : [0, 0, 0], Math.abs(k - 0.5) * 0.14); }
    case 'bands': return ((q[2] / (p.r[2] * 2) + 0.5) * 6) % 1 < 0.16 ? mix(base, [20, 18, 16], 0.55) : base;
    case 'plates': { const u = Math.atan2(q[1], q[0]) * 2.2, w = q[2] * 9; return (Math.abs((u % 1 + 1) % 1 - 0.5) < 0.06 || Math.abs((w % 1 + 1) % 1 - 0.5) < 0.05) ? mix(base, [24, 22, 20], 0.5) : base; }
    case 'shag': { const g = 0.03, k = hash3(Math.floor(q[0] / g), Math.floor(q[1] / g), Math.floor(q[2] / (g * 2)), seed); return k > 0.8 ? mix(base, [255, 255, 255], 0.14) : k < 0.25 ? mix(base, [0, 0, 0], 0.22) : base; }
    case 'glowspots': { const g = 0.08, cx = Math.floor(q[0] / g), cy = Math.floor(q[1] / g), cz = Math.floor(q[2] / g); return hash3(cx, cy, cz, seed + 7) > 0.8 ? 'glow' : base; }
    case 'kilt': return ((Math.atan2(q[1], q[0]) * 3 / Math.PI + 6) % 1 < 0.22) || Math.abs(((q[2] * 6) % 1 + 1) % 1 - 0.5) < 0.08 ? mats.cloth2 : base;
    default: return base;
  }
}

/** The nearest hit of a ray (o, d: in the part's own frame) on a part: { t, n (its own frame) } or null. */
function hitPart(p, o, d) {
  const r = p.r;
  if (p.k === 'ell') {
    const q = [o[0] / r[0], o[1] / r[1], o[2] / r[2]], e = [d[0] / r[0], d[1] / r[1], d[2] / r[2]];
    const a = v3.dot(e, e), b = 2 * v3.dot(q, e), c = v3.dot(q, q) - 1, disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
      const u = [q[0] + e[0] * t, q[1] + e[1] * t, q[2] + e[2] * t];
      if (p.band && Math.abs(v3.dot(u, p.band.n)) > p.band.w) continue; // only its band shows
      return { t, n: [u[0] / r[0], u[1] / r[1], u[2] / r[2]] };
    }
    return null;
  }
  if (p.k === 'box') {
    let t0 = -Infinity, t1 = Infinity, ax = 0, sg = 1;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) { if (Math.abs(o[i]) > r[i]) return null; continue; }
      let a = (-r[i] - o[i]) / d[i], b = (r[i] - o[i]) / d[i];
      if (a > b) [a, b] = [b, a];
      if (a > t0) { t0 = a; ax = i; sg = -Math.sign(d[i]); }
      if (b < t1) t1 = b;
      if (t0 > t1) return null;
    }
    const n = [0, 0, 0]; n[ax] = sg;
    return { t: t0, n };
  }
  // a tapered cylinder: (x/rx)² + (y/ry)² = s(z)², s from 1 at its foot (z = -hz) to taper at its top
  const hz = r[2], k = (p.taper - 1) / (2 * hz), A0 = 1 + k * hz;
  const X = o[0] / r[0], Y = o[1] / r[1], dX = d[0] / r[0], dY = d[1] / r[1], P = A0 + k * o[2], Q = k * d[2];
  let best = null;
  const qa = dX * dX + dY * dY - Q * Q, qb = 2 * (X * dX + Y * dY - P * Q), qc = X * X + Y * Y - P * P;
  const roots = Math.abs(qa) < 1e-12 ? (Math.abs(qb) < 1e-12 ? [] : [-qc / qb]) : (() => { const D = qb * qb - 4 * qa * qc; if (D < 0) return []; const s = Math.sqrt(D); return [(-qb - s) / (2 * qa), (-qb + s) / (2 * qa)]; })();
  for (const t of roots) {
    const z = o[2] + d[2] * t, s = A0 + k * z;
    if (Math.abs(z) > hz || s < 0) continue;
    if (!best || t < best.t) best = { t, n: [(X + dX * t) / r[0], (Y + dY * t) / r[1], -s * k] };
  }
  if (Math.abs(d[2]) > 1e-9) for (const zc of [-hz, hz]) {
    const t = (zc - o[2]) / d[2], s = A0 + k * zc, x = X + dX * t, y = Y + dY * t;
    if (x * x + y * y <= s * s && (!best || t < best.t)) best = { t, n: [0, 0, Math.sign(zc)] };
  }
  return best;
}

const TONES = [0.5, 0.66, 0.82, 0.96, 1.08]; // flat shading, in a few steps
const pack = (c, a = 255) => ((a << 24) | (Math.max(0, Math.min(255, c[2] | 0)) << 16) | (Math.max(0, Math.min(255, c[1] | 0)) << 8) | Math.max(0, Math.min(255, c[0] | 0))) >>> 0;

/** The picture's size (texels), the same for every view and pose: the widest the figure gets round its middle, and its height. */
export function spriteSize(model) {
  if (model.sheet) return sheetSize(model.sheet); // (a people drawn from its own concept sheet: src/aliens/sheet.js)
  let R = 0, top = 0;
  for (let f = 0; f < POSES; f++) for (const p of posed(model, f)) {
    const ext = p.k === 'box' ? v3.len(p.r) : Math.max(p.r[0], p.r[1], p.r[2]) * (p.k === 'cyl' ? Math.max(1, p.taper) + 0.3 : 1);
    R = Math.max(R, Math.hypot(p.c[0], p.c[1]) + ext);
    top = Math.max(top, p.c[2] + ext);
  }
  return { w: Math.ceil(R * 2 * PPM / 2) * 2 + 2, h: Math.ceil(top * PPM) + 2 };
}

/** One picture: the model (parts, bones, mats, seed) from view (0..7), in pose (0..4), stooped forward at the waist by stoop (rad: under a low ceiling). { w, h, data, wrap: false }. */
export function renderSprite(model, view, pose = 0, stoop = 0) {
  if (model.sheet) return sheetSprite(model.sheet, view, pose, model.sheetK, model.tall);
  const { w, h } = model.size || (model.size = spriteSize(model));
  const th = (view * Math.PI) / 4, eyeDir = [Math.cos(th), Math.sin(th), 0], d = v3.mul(eyeDir, -1);
  const right = [-Math.sin(th), Math.cos(th), 0], up = [0, 0, 1];
  const L = v3.norm(v3.add(v3.add(v3.mul(eyeDir, 0.55), v3.mul(right, -0.5)), [0, 0, 0.8])), Hh = v3.norm(v3.add(L, eyeDir));
  const parts = posed(model, pose, stoop).map((p) => {
    const ax = p.ax, loc = (v) => [v3.dot(v, ax[0]), v3.dot(v, ax[1]), v3.dot(v, ax[2])];
    const base = loc(v3.sub(v3.mul(eyeDir, 6), p.c));
    // how far it reaches across the picture and up it: an ellipsoid's exact half-widths, a box's or cylinder's corners'
    const rr = p.k === 'cyl' ? [p.r[0] * Math.max(1, p.taper), p.r[1] * Math.max(1, p.taper), p.r[2]] : p.r;
    const reach = (u) => (p.k === 'ell' ? Math.hypot(rr[0] * v3.dot(ax[0], u), rr[1] * v3.dot(ax[1], u), rr[2] * v3.dot(ax[2], u)) : Math.abs(rr[0] * v3.dot(ax[0], u)) + Math.abs(rr[1] * v3.dot(ax[1], u)) + Math.abs(rr[2] * v3.dot(ax[2], u)));
    return { p, ax, dU: loc(right), dZ: loc(up), base, dl: loc(d), cu: v3.dot(p.c, right), cz: p.c[2], eu: reach(right) + 0.5 / PPM, ez: reach(up) + 0.5 / PPM };
  });
  const N = w * h, depth = new Float32Array(N).fill(Infinity), col = new Array(N), data = new Uint32Array(N);
  const mats = model.mats;
  // part by part over just the pixels it covers, the nearest hit at each kept (a depth buffer), shaded as it's found
  for (const P of parts) {
    const part = P.p;
    const x0 = Math.max(0, Math.floor((P.cu - P.eu) * PPM + w / 2)), x1 = Math.min(w - 1, Math.ceil((P.cu + P.eu) * PPM + w / 2));
    const y0 = Math.max(0, Math.floor(h - (P.cz + P.ez) * PPM)), y1 = Math.min(h - 1, Math.ceil(h - (P.cz - P.ez) * PPM));
    for (let py = y0; py <= y1; py++) {
      const Z = (h - py - 0.5) / PPM;
      for (let px = x0; px <= x1; px++) {
        const U = (px + 0.5 - w / 2) / PPM, k = py * w + px;
        const o = [P.base[0] + P.dU[0] * U + P.dZ[0] * Z, P.base[1] + P.dU[1] * U + P.dZ[1] * Z, P.base[2] + P.dU[2] * U + P.dZ[2] * Z];
        const hit = hitPart(part, o, P.dl);
        if (!hit || hit.t <= 0 || hit.t >= depth[k]) continue;
        // the normal, back out of the part's frame
        const nl = v3.norm(hit.n), n = v3.norm(v3.add(v3.add(v3.mul(P.ax[0], nl[0]), v3.mul(P.ax[1], nl[1])), v3.mul(P.ax[2], nl[2])));
        const q = [o[0] + P.dl[0] * hit.t, o[1] + P.dl[1] * hit.t, o[2] + P.dl[2] * hit.t];
        let m = part.mat, c = patterned(part, q, mats[m] || [255, 0, 255], mats, model.seed || 1);
        if (c === 'glow') { m = 'glow'; c = mats.glow; }
        let out;
        if (m === 'glow') out = c;
        else {
          const lam = Math.max(0, v3.dot(n, L)), tone = TONES[Math.min(TONES.length - 1, Math.floor((0.2 + lam * 0.85) * TONES.length * 0.999))];
          out = v3.mul(c, tone);
          const spec = v3.dot(n, Hh);
          if ((m === 'eye' || m === 'glass') && spec > 0.9) out = v3.add(v3.mul(out, 0.3), [200, 220, 230]); // a glint
          else if (m === 'metal' && spec > 0.94) out = v3.add(out, [60, 60, 60]);
          else if (m === 'shell' && spec > 0.84) out = v3.add(v3.mul(out, 0.6), spec > 0.95 ? [170, 190, 196] : [70, 84, 90]); // a wet sheen on the carapace
        }
        depth[k] = hit.t; col[k] = out;
      }
    }
  }
  // outlined: darker at the silhouette's edge, and where something nearer stands in front of something farther
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const k = py * w + px, c = col[k];
    if (!c) continue;
    let edge = false, step = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = px + dx, y = py + dy;
      if (x < 0 || y < 0 || x >= w || y >= h || !col[y * w + x]) { edge = true; break; }
      if (depth[y * w + x] < depth[k] - 0.1) step = true;
    }
    data[k] = pack(edge ? v3.mul(c, 0.45) : step ? v3.mul(c, 0.72) : c);
  }
  return { w, h, data, wrap: false };
}

/** The pictures, drawn as wanted and kept (the latest few hundred); over the frame's budget, one already drawn, or null (none yet: wait a frame). */
const cache = new Map();
let budget = Infinity;
/** How many new pictures may be drawn before the next call (the walk sets it each frame, so a crowd turning at once doesn't stall it). */
export function spriteBudget(n) { budget = n; }
export function spriteOf(model, view, pose = 0, stoop = 0) {
  const key = `${model.id}:${view}:${pose}${stoop ? `:${stoop}` : ''}`;
  let s = cache.get(key);
  if (s) { cache.delete(key); cache.set(key, s); return s; }
  // over the budget: the nearest already drawn will do for a frame (the same view, another pose; then any view), or nothing yet
  if (budget <= 0) {
    for (let p = 0; p < POSES; p++) { const k2 = `${model.id}:${view}:${(pose + p) % POSES}`; if (cache.has(k2)) return cache.get(k2); }
    for (let v = 1; v < VIEWS; v++) { const k2 = `${model.id}:${(view + v) % VIEWS}:0`; if (cache.has(k2)) return cache.get(k2); }
    return null;
  }
  budget--;
  s = renderSprite(model, view, pose, stoop);
  cache.set(key, s);
  if (cache.size > 480) cache.delete(cache.keys().next().value);
  return s;
}
