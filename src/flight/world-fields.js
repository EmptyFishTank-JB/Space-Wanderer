// The hand-made worlds' own landforms on terrain version 3 (docs/worlds/kelvaris-nyxar-plan.md L1, L2): the world's record says WHAT and WHERE (body.b.landforms.fields, data: src/space/authored.js), this
// turns it into stage 3's regions (dry-regions.js), the same list both twins read. Deterministic from the world's seed; nothing lands on a lake, a sea-ice field or a lead (lakes.js). Pure.
// A field: { kind, count, lat: [from, to] deg (both hemispheres unless oneSide), r: [km], lam: [m], h: [m], az: deg (null: the world's wind), sub, a, skipLon: [[from, to] deg] (left as bedrock) }.
//   kind 'canyon': two escarpments facing each other width (m) apart (stage 3 has no rift of its own): a flat floor between two walls h high, about 1.4 r long.
//   kind 'ridges': count regions round each lake or field, their ridges along its shore (pressure ridges beside the sea ice).
import { hash } from '../render/gfx.js';
import { DRY_KIND, DUNE, MAX_DRY } from './drylands.js';
import { regionsOf } from './lakes.js';

const D = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (r, t) => r[0] + (r[1] - r[0]) * t;
/** How far past its own radius a region's edge can wander (drylands.js reach: the radius over 1 - 0.22 x the edge noise). */
export const REACH_K = 1.2;
const CLEAR_M = 2000;

/** Whether a circle of rM round n stays clear of every lake and sea-ice field (and so of every lead, which lies inside its field). */
export function clearOfLiquid(body, n, rM) {
  if (!body.b.liquid) return true;
  const R = body.R * 1000;
  return regionsOf(body).every((L) => Math.acos(Math.max(-1, Math.min(1, dot(n, L.c)))) * R > L.reach + REACH_K * rM + CLEAR_M);
}

/**
 * The regions of a world's fields, at most MAX_DRY. h: { dirAt(body, lat, lon), eastNorth(body, n), windAz(body, n) (rad or null), calm(region) (clear of the ranges) }.
 */
export function fieldRegions(body, G, kn, h) {
  const seed = (G.s128[1] % 1000000) + 71, R = body.R * 1000, out = [];
  const toward = (n, az) => { const [e, nn] = h.eastNorth(body, n); return norm([0, 1, 2].map((k) => e[k] * Math.sin(az) + nn[k] * Math.cos(az))); };
  const apart = (n, rM) => out.every((o) => Math.hypot(o.n[0] - n[0], o.n[1] - n[1], o.n[2] - n[2]) * R > 0.85 * (o.rM + rM));
  const add = (name, kind, n, d, rM, lam, hm, a, sd, sub = 0) => out.push({ name, kind: DRY_KIND[kind], sub, n, d, rM, lam, h: hm, a, seed: sd });
  kn.fields.forEach((F, fi) => {
    const rnd = (i, k) => hash(i * 16 + k, fi * 131 + 7, seed);
    const want = (name) => { const w = kn[name]; return w === 0 ? 0 : 1; };
    if (F.kind === 'ridges') {
      if (!body.b.liquid) return;
      regionsOf(body).forEach((L, li) => {
        for (let k = 0; k < F.count && out.length < MAX_DRY; k++) {
          const i = li * 32 + k, ang = ((k + 0.6 * rnd(i, 0)) / F.count) * Math.PI * 2, rM = lerp(F.r, rnd(i, 1)) * 1000;
          const far = L.reach + REACH_K * rM + CLEAR_M + 1500 * rnd(i, 2), t = norm([0, 1, 2].map((j) => L.e[j] * Math.cos(ang) + L.n[j] * Math.sin(ang)));
          const n = norm([0, 1, 2].map((j) => L.c[j] * Math.cos(far / R) + t[j] * Math.sin(far / R)));
          if (!clearOfLiquid(body, n, rM) || !apart(n, rM)) continue;
          add(`ridges ${li}.${k}`, 'yardang', n, norm(cross(n, t)), rM, lerp(F.lam, rnd(i, 3)), lerp(F.h, rnd(i, 4)), F.a ?? 0.8, 1 + Math.floor(rnd(i, 5) * 999999));
        }
      });
      return;
    }
    const kind = F.kind === 'canyon' ? 'scarp' : F.kind, per = F.kind === 'canyon' ? 2 : 1;
    if (F.kind !== 'canyon' && !want({ erg: 'dunes', mesa: 'mesas', scarp: 'escarpments', yardang: 'yardangs', badlands: 'badlands', playa: 'playas', pavement: 'pavement' }[kind])) return;
    for (let i = 0, made = 0; made < F.count && i < 900 && out.length + per <= MAX_DRY; i++) {
      // (equal areas of the band: the latitude's sine evenly; longitude by the golden angle from a start of its own)
      const [a, b] = F.lat, south = !F.oneSide && i % 2 === 1, sl = lerp([Math.sin(a * D), Math.sin(b * D)], rnd(i, 0));
      const lat = (south ? -1 : 1) * Math.asin(sl), lon = (i * 2.399963229728653 + rnd(0, 1) * Math.PI * 2) % (Math.PI * 2), lonDeg = lon / D;
      if (F.skipLon && F.skipLon.some(([p, q]) => lonDeg >= p && lonDeg < q)) continue;
      const n = norm(h.dirAt(body, lat, lon)), rM = lerp(F.r, rnd(i, 2)) * 1000;
      if (!clearOfLiquid(body, n, rM) || !apart(n, rM)) continue;
      const wind = h.windAz(body, n), az = F.az != null ? (F.az + (rnd(i, 3) - 0.5) * (F.turn ?? 14)) * D : wind ?? rnd(i, 3) * Math.PI * 2;
      const lam = lerp(F.lam, rnd(i, 4)), hm = lerp(F.h, rnd(i, 5)), sd = 1 + Math.floor(rnd(i, 6) * 999999), d = toward(n, az);
      if (F.calm && !h.calm({ n, d, rM })) continue;
      if (F.kind === 'canyon') {
        // (each wall's plateau is downwind of its rim: push the two centers apart along d, and face the second the other way)
        const half = lerp(F.width, rnd(i, 7)) / 2, side = (s) => norm([0, 1, 2].map((j) => n[j] * R + d[j] * s * half));
        add(`canyon ${made} east`, 'scarp', side(1), d, rM, lam, hm, 0.5, sd);
        add(`canyon ${made} west`, 'scarp', side(-1), d.map((v) => -v), rM, lam, hm, 0.5, sd + 1);
      } else add(`${kind} ${made}`, kind, n, d, rM, lam, hm, F.a ?? 0.7, sd, DUNE[F.sub] || 0);
      made++;
    }
  });
  return out;
}
