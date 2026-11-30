// A world's weather: the color of its air, a layer of cloud over it, and
// the storms in that. A world has it only if its record says so (b.weather:
// none of the game's own worlds do yet): { air: { rim, sky, haze, sunset }
// (its scattering: the glow round its limb, the sky overhead, the horizon's
// haze, the sun low), height (km: the cloud deck), wind (rad/s: the clouds'
// drift), zones (where the cloud is, how much and what color: each { by:
// 'mu' (the angle from the point under the star, for a world locked to it)
// or 'lat', at (rad), cover (0..1), color }), storms: [{ n (body-fixed),
// r (rad), spin (rad: how far its arms wind), dust }], lightning, contrast (how sharp the cloud's edges: 3.2) }. The cloud
// map is made once per world, at the texture's own size, so drawing it is a
// lookup. Pure: no DOM.
import { fbm3, noise3, hash } from '../render/gfx.js';

export const CLOUD_W = 640, CLOUD_H = 320;
const TAU = Math.PI * 2;
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** A body-fixed direction from the texture's latitude and longitude, on the world's own axes. */
const dirOf = (basis, lat, lon) => { const [e1, e2, ax] = basis, c = Math.cos(lat), x = c * Math.cos(lon), y = c * Math.sin(lon), z = Math.sin(lat); return [e1[0] * x + e2[0] * y + ax[0] * z, e1[1] * x + e2[1] * y + ax[1] * z, e1[2] * x + e2[2] * y + ax[2] * z]; };
/** Turn v about the unit axis k by a (Rodrigues). */
function turn(v, k, a) {
  const c = Math.cos(a), s = Math.sin(a), d = v[0] * k[0] + v[1] * k[1] + v[2] * k[2];
  const x = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
  return [v[0] * c + x[0] * s + k[0] * d * (1 - c), v[1] * c + x[1] * s + k[1] * d * (1 - c), v[2] * c + x[2] * s + k[2] * d * (1 - c)];
}

/** The zones' cover and color at an angle (by the zones' own measure), between the two zones it falls between. */
function zoneAt(zones, v) {
  if (v <= zones[0].at) return zones[0];
  for (let i = 1; i < zones.length; i++) {
    const a = zones[i - 1], b = zones[i];
    if (v <= b.at) { const k = (v - a.at) / (b.at - a.at || 1); return { cover: a.cover + (b.cover - a.cover) * k, color: mix(a.color, b.color, k) }; }
  }
  return zones[zones.length - 1];
}

const maps = new Map();
/**
 * The cloud map of a world with weather: { a (cover 0..1), c (its color, 3 a texel), st (storm 0..1) }, made once.
 * sub: the body-fixed direction of the point under the star (for zones by 'mu').
 */
export function cloudMap(body, sub = null) {
  const W8 = body.b.weather, key = `${body.id}:${body.seed}`;
  let m = maps.get(key);
  if (m) return m;
  const a = new Float32Array(CLOUD_W * CLOUD_H), c = new Uint8ClampedArray(CLOUD_W * CLOUD_H * 3), st = new Float32Array(CLOUD_W * CLOUD_H);
  const s = body.seed % 997, zones = W8.zones || [{ at: -1, cover: 0.4, color: [240, 240, 245] }, { at: 1, cover: 0.4, color: [240, 240, 245] }];
  const storms = (W8.storms || []).map((q) => ({ ...q, n: q.n }));
  // a world locked to its star: its winds run round the line of dusk, so its cloud streaks along it (in bands about the
  // point under the star), and a storm winds the bands into its arms
  const byMu = sub && zones[0].by === 'mu', e1s = byMu ? (Math.abs(sub[2]) < 0.9 ? norm(cross([0, 0, 1], sub)) : norm(cross([1, 0, 0], sub))) : null, e2s = byMu ? cross(sub, e1s) : null;
  for (let j = 0; j < CLOUD_H; j++) {
    const lat = (j / (CLOUD_H - 1) - 0.5) * Math.PI;
    for (let i = 0; i < CLOUD_W; i++) {
      const lon = (i / CLOUD_W) * TAU;
      let d = dirOf(body.basis, lat, lon), storm = 0, eye = 1, dust = 0;
      // a storm winds what's round it into arms, tighter toward its middle, with a clear eye
      for (const q of storms) {
        const th = Math.acos(Math.max(-1, Math.min(1, d[0] * q.n[0] + d[1] * q.n[1] + d[2] * q.n[2])));
        if (th >= q.r) continue;
        const k = 1 - th / q.r;
        d = turn(d, q.n, q.spin * k * k);
        storm = Math.max(storm, k);
        eye = Math.min(eye, clamp01((th / q.r - 0.025) / 0.06)); // the eye, clear, its wall thickening out from it
        if (q.dust) dust = Math.max(dust, k);
      }
      const z = zoneAt(zones, zones[0].by === 'lat' ? lat : sub ? Math.acos(Math.max(-1, Math.min(1, d[0] * sub[0] + d[1] * sub[1] + d[2] * sub[2]))) : lat);
      // the cloud itself: billows at two scales, streaked along the wind
      let n = fbm3(d[0] * 3.2, d[1] * 3.2, d[2] * 3.2, s, 4) * 0.7 + fbm3(d[0] * 11, d[1] * 11, d[2] * 11, s + 3, 3) * 0.3;
      if (byMu) {
        const mu = Math.acos(Math.max(-1, Math.min(1, d[0] * sub[0] + d[1] * sub[1] + d[2] * sub[2]))), ph = Math.atan2(d[0] * e2s[0] + d[1] * e2s[1] + d[2] * e2s[2], d[0] * e1s[0] + d[1] * e1s[1] + d[2] * e1s[2]);
        n = n * 0.5 + fbm3(Math.cos(ph) * 2.4, Math.sin(ph) * 2.4, mu * 11, s + 7, 4) * 0.5;
      }
      const streak = noise3(d[0] * 2, d[1] * 2, d[2] * 18, s + 5) - 0.5;
      const cover = Math.min(0.97, z.cover + storm * 0.55);
      let v = clamp01((n + streak * 0.18 - (1 - cover)) * (W8.contrast || 3.2));
      v *= eye * eye * (3 - 2 * eye);
      const o = j * CLOUD_W + i;
      a[o] = v; st[o] = storm;
      const col = dust > 0 && W8.dust ? mix(z.color, W8.dust, Math.min(1, dust * 1.4)) : z.color;
      c[o * 3] = col[0]; c[o * 3 + 1] = col[1]; c[o * 3 + 2] = col[2];
    }
  }
  m = { a, c, st };
  maps.set(key, m);
  if (maps.size > 12) maps.delete(maps.keys().next().value);
  return m;
}

/** The cloud over a body-fixed direction (on the world's own axes) at time t: { a, c: [r, g, b], st }. */
export function cloudAt(body, map, d, t = 0) {
  const [e1, e2, ax] = body.basis, W8 = body.b.weather;
  const lat = Math.asin(Math.max(-1, Math.min(1, d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2])));
  let lon = Math.atan2(d[0] * e2[0] + d[1] * e2[1] + d[2] * e2[2], d[0] * e1[0] + d[1] * e1[1] + d[2] * e1[2]) - (W8.wind || 0) * t * (1 - Math.abs(lat) / 1.8);
  let fu = ((lon / TAU) * CLOUD_W) % CLOUD_W; if (fu < 0) fu += CLOUD_W;
  const fv = Math.max(0, Math.min(CLOUD_H - 1.001, (lat / Math.PI + 0.5) * (CLOUD_H - 1)));
  const i0 = fu | 0, j0 = fv | 0, i1 = (i0 + 1) % CLOUD_W, j1 = Math.min(CLOUD_H - 1, j0 + 1), wu = fu - i0, wv = fv - j0;
  const p = (i, j) => j * CLOUD_W + i, A = map.a;
  const a = (A[p(i0, j0)] * (1 - wu) + A[p(i1, j0)] * wu) * (1 - wv) + (A[p(i0, j1)] * (1 - wu) + A[p(i1, j1)] * wu) * wv;
  const st = (map.st[p(i0, j0)] * (1 - wu) + map.st[p(i1, j0)] * wu) * (1 - wv) + (map.st[p(i0, j1)] * (1 - wu) + map.st[p(i1, j1)] * wu) * wv;
  const k = p(Math.round(fu) % CLOUD_W, Math.round(fv)) * 3;
  return { a, c: [map.c[k], map.c[k + 1], map.c[k + 2]], st };
}

/** Lightning, somewhere in a storm at time t: is this patch of it flashing now? (A few patches at a time, a few frames each.) */
export function flashing(lat, lon, t, rate = 1) {
  const cell = Math.floor(lat * 9) * 131 + Math.floor(lon * 9);
  return hash(cell, Math.floor(t * 9), 77) > 1 - 0.012 * rate;
}
