// The pure helpers of tools/mountain-shots.mjs: finding a mountain range on a world by sampling its ground (a height function of a unit direction, the
// game's own relief() in the tool), the local frame at a peak, and the four views' camera poses. No browser, no game imports (the tool hands in the
// functions), so tests/mountain-shots.test.mjs runs them on a made-up world in a few milliseconds.
//
// Units: km. A world is { R } (its radius, km) and a height function h(n) -> km over the radius (the sea's level is 0 where there is a sea; `wet(n)` is true
// where the sea or a lake is). Directions are unit vectors in the body's own (turning) frame; positions are n * (R + height).

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const D2R = Math.PI / 180;

/** n directions spread evenly over the sphere (a Fibonacci spiral). */
export function fibDirs(n) {
  const out = [], g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = g * i; out.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
  return out;
}
/** The angle (radians) between two unit directions. */
export const angleBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));

/** East, north and up at a unit direction n, for a world turning about `axis` (unit). */
export function localFrame(n, axis = [0, 1, 0]) {
  let east = cross(axis, n); if (len(east) < 1e-9) east = cross([1, 0, 0], n); east = norm(east);
  return { east, north: norm(cross(n, east)), up: n };
}
/** The unit tangent at n heading `deg` degrees clockwise from north. */
export const bearingDir = (fr, deg) => norm(add(mul(fr.north, Math.cos(deg * D2R)), mul(fr.east, Math.sin(deg * D2R))));
/** The compass bearing (degrees, 0 to 360, clockwise from north) of a vector's way along the ground at fr. */
export function bearingOf(fr, v) { const d = Math.atan2(dot(v, fr.east), dot(v, fr.north)) / D2R; return (d + 360) % 360; }
/** The direction `distKm` along the ground from n on a bearing (great circle on a sphere of radius R). */
export function offsetDir(n, fr, deg, distKm, R) { const a = distKm / R, t = bearingDir(fr, deg); return norm(add(mul(n, Math.cos(a)), mul(t, Math.sin(a)))); }
/** A position on a world: direction n, height over the radius. */
export const posOf = (R, n, h) => mul(n, R + h);

/**
 * Where the highest and most dramatic relief is. Samples `samples` directions, keeps the dry ones standing over `highFrac` of the highest, scores each by its height plus how far it stands over the
 * least ground 8 km round it (the drop: a cliff-sided peak, not a plateau's flat top), climbs the best of each region to its summit, drops summits within `minSepKm` of a better one, and scores
 * the summits the same way.
 *   found = findRanges(h, wet, R, { samples, count, minSepKm, ringKm, maxLat, pole, highFrac }) -> [{ n, h, prom, drop, score }] best first
 */
export function findRanges(h, wet, R, o = {}) {
  const samples = o.samples || 40000, count = o.count || 6, minSep = o.minSepKm || 150, ringKm = o.ringKm || 14, maxLat = o.maxLat ?? 1.25, pole = o.pole || [0, 1, 0], highFrac = o.highFrac ?? 0.3, dropKm = o.dropKm || 8;
  const dry = (n) => !(wet && wet(n)), all = [];
  for (const n of fibDirs(samples)) {
    if (Math.abs(Math.asin(Math.max(-1, Math.min(1, dot(n, pole))))) > maxLat) continue; // (not the poles: the sun is always low there)
    if (dry(n)) all.push({ n, h: h(n) });
  }
  const hi = all.reduce((m, c) => Math.max(m, c.h), 0), cand = all.filter((c) => c.h >= hi * highFrac);
  const worth = (hh, drop) => hh + 5 * Math.min(drop, 3);
  for (const c of cand) c.pre = worth(c.h, c.h - ringStats(h, R, c.n, dropKm, pole).min);
  cand.sort((a, b) => b.pre - a.pre);
  const out = [], step0 = Math.max(0.2, R * Math.sqrt((4 * Math.PI) / samples) * 0.9);
  for (const c of cand) {
    if (out.length >= count * 3) break;
    if (out.some((o2) => angleBetween(o2.n, c.n) * R < minSep)) continue;
    const s = climb(h, dry, R, c.n, c.h, Math.min(step0, 2), pole);
    if (out.some((o2) => angleBetween(o2.n, s.n) * R < minSep)) continue;
    const ring = ringStats(h, R, s.n, ringKm, pole), near = ringStats(h, R, s.n, dropKm, pole), drop = s.h - near.min;
    out.push({ n: s.n, h: s.h, prom: s.h - ring.mean, drop, score: worth(s.h, drop) });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, count);
}
/** Climb to the local summit from n: the best of eight neighbors at a step, the step halved when none is higher, down to 20 m. */
export function climb(h, dry, R, n0, h0, step0, pole = [0, 1, 0]) {
  let n = n0, hh = h0, step = step0;
  for (let it = 0; it < 400 && step > 0.02; it++) {
    const fr = localFrame(n, pole); let best = null;
    for (let k = 0; k < 8; k++) { const q = offsetDir(n, fr, k * 45, step, R); if (!dry(q)) continue; const v = h(q); if (v > hh && (!best || v > best.h)) best = { n: q, h: v }; }
    if (best) { n = best.n; hh = best.h; } else step /= 2;
  }
  return { n, h: hh };
}
/** The mean and least height on a ring `km` out from n (16 bearings, and half that distance too). */
export function ringStats(h, R, n, km, pole) {
  const fr = localFrame(n, pole); let s = 0, c = 0, min = Infinity;
  for (const d of [km * 0.5, km]) for (let k = 0; k < 16; k++) { const v = h(offsetDir(n, fr, k * 22.5, d, R)); s += v; c++; if (v < min) min = v; }
  return { mean: s / c, min };
}

/**
 * How steep the ground is within `radiusKm` of n: the slope (degrees, over `baseKm` either side) at `count` spiral points. -> { mean, p90, max }
 */
export function slopeStats(h, R, n, radiusKm = 10, axis, count = 300, baseKm = 0.1) {
  const fr = localFrame(n, axis), out = [];
  for (let i = 0; i < count; i++) {
    const r = radiusKm * Math.sqrt((i + 0.5) / count), b = i * 137.508, q = offsetDir(n, fr, b, r, R), f2 = localFrame(q, axis);
    const dx = (h(offsetDir(q, f2, 90, baseKm, R)) - h(offsetDir(q, f2, 270, baseKm, R))) / (2 * baseKm), dy = (h(offsetDir(q, f2, 0, baseKm, R)) - h(offsetDir(q, f2, 180, baseKm, R))) / (2 * baseKm);
    out.push((Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI);
  }
  out.sort((a, b) => a - b);
  return { mean: out.reduce((a, b) => a + b, 0) / out.length, p90: out[Math.floor(out.length * 0.9)], max: out[out.length - 1] };
}

/** The bearing along which the crest runs highest from a peak (the mean height over 1 to `km` km out, 24 bearings): where a ridge leaves it. */
export function ridgeBearing(h, R, n, km = 8, pole) {
  const fr = localFrame(n, pole); let best = 0, bh = -Infinity;
  for (let b = 0; b < 360; b += 15) { let s = 0; for (let d = 1; d <= km; d++) s += h(offsetDir(n, fr, b, d, R)); if (s > bh) { bh = s; best = b; } }
  return best;
}

/**
 * How clear the sight line from a toward b is (over the first `upto` of it: b is usually a summit, where the line meets the ground): the least gap (km) between the line and the ground under it (negative: the ground is in the way). a, b: positions (km from the world's middle).
 */
export function clearance(h, R, a, b, steps = 48, upto = 0.9) {
  let min = Infinity;
  for (let i = 1; i < steps; i++) {
    const p = add(a, mul(sub(b, a), (i / steps) * upto)), r = len(p), n = mul(p, 1 / r);
    min = Math.min(min, r - R - h(n));
  }
  return min;
}

/** A look: forward f toward `target` from p, up as near `up` as it allows, right = f x up. */
export function lookFrame(p, target, up) {
  const f = norm(sub(target, p)); let u = sub(up, mul(f, dot(up, f))); if (len(u) < 1e-6) u = norm(cross(f, [1, 0, 0]));
  u = norm(u); return { p, f, u, r: norm(cross(f, u)) };
}

/**
 * The elevation of the sun over the ground at n, as sin(elevation) = n . (the sun's direction in the body frame).
 */
export const sunSin = (n, sunBody) => dot(n, sunBody);
/** The azimuth (bearing, degrees) toward the sun at n, from its direction in the body frame. */
export const sunBearing = (fr, sunBody) => bearingOf(fr, sunBody);

/**
 * The best time to see a peak under a low sun: of `steps` times across `periodS` from t0, the one where sin(sun elevation) at n is nearest `want` (default 0.45: 27 degrees).
 *   sunAt(t) -> the star's direction in the body frame (unit) at time t. -> { t, sin, err }
 */
export function pickSunTime(n, sunAt, t0, periodS, o = {}) {
  const steps = o.steps || 96, want = o.want ?? 0.45; let best = null;
  for (let i = 0; i < steps; i++) { const t = t0 + (periodS * i) / steps, s = sunSin(n, sunAt(t)), err = Math.abs(s - want); if (!best || err < best.err) best = { t, sin: s, err }; }
  return best;
}

export const VIEWS = ['far', 'flank', 'valley', 'ridge'];
export const VIEW_NAMES = { far: 'from 30 km out, 8 km up', flank: '3 km from the peak, 1.5 km up', valley: 'in a valley, looking up', ridge: 'along the ridge at about 500 m' };

/**
 * The four views of a peak, as camera poses in the body's frame ({ p, f, u, r } in km from the world's middle), the sun behind and to the side of the camera so the faces it looks
 * at are lit and the relief throws shadows. `peak` = { n, h } ; sunB = the sun's bearing from the peak (degrees); `valley` and `ridgeB` from findValley / ridgeBearing.
 * A view looks from the bearing that has the best clear sight to its target of the few near the wanted one.
 */
export function viewPoses(h, R, peak, sunB, o = {}) {
  const fr = localFrame(peak.n, o.axis), groundAt = (n) => h(n);
  const summit = posOf(R, peak.n, peak.h), poses = {};
  // wanted: look along (sun bearing + 110) so the sun is behind the camera's shoulder; the camera sits on the reverse of that
  const camBear = (sunB + 110 + 180) % 360;
  const bestBearing = (want, dist, alt, target, spread = 70) => {
    let best = null;
    for (let d = -spread; d <= spread; d += 10) {
      const b = (want + d + 360) % 360, n = offsetDir(peak.n, fr, b, dist, R), g = groundAt(n), p = posOf(R, n, g + alt), c = clearance(h, R, p, target);
      const score = Math.min(c, 1.5) - Math.abs(d) * 0.004; if (!best || score > best.score) best = { b, n, g, p, c, score };
    }
    return best;
  };
  { // (a) far: 30 km out, 8 km over the plain the range stands on (the lowest ground round it, so the whole peak is in the picture: 8 km over the ground under a high camera would look down on a plateau), never nearer than 1.5 km to the ground there
    const km = o.farKm || 30, datum = Math.min(ringStats(h, R, peak.n, km * 0.5, o.axis).min, ringStats(h, R, peak.n, km, o.axis).min, peak.h - 1);
    const tgt = posOf(R, peak.n, datum + (peak.h - datum) * 0.55);
    let best = null;
    for (let d = -70; d <= 70; d += 10) {
      const b = (camBear + d + 360) % 360, n = offsetDir(peak.n, fr, b, km, R), g = groundAt(n), alt = Math.max((o.farAlt ?? 8) + datum - g, 1.5), p = posOf(R, n, g + alt), c = clearance(h, R, p, summit);
      const score = Math.min(c, 1.5) - Math.abs(d) * 0.004; if (!best || score > best.score) best = { b, n, g, p, c, score, alt };
    }
    poses.far = { ...lookFrame(best.p, tgt, best.n), bearing: best.b, groundKm: best.g, clear: best.c, distKm: km, altKm: +best.alt.toFixed(2), datumKm: +datum.toFixed(2) };
  }
  { // (b) flank: 3 km from the peak, 1.5 km up, looking at the face
    const tgt = posOf(R, peak.n, peak.h * 0.85), c = bestBearing(camBear, o.flankKm || 3, o.flankAlt ?? 1.5, summit);
    poses.flank = { ...lookFrame(c.p, tgt, c.n), bearing: c.b, groundKm: c.g, clear: c.c, distKm: o.flankKm || 3, altKm: o.flankAlt ?? 1.5 };
  }
  { // (c) valley: on the ground (1.8 m up), the summit in sight
    const v = o.valley || findValley(h, R, peak, camBear, o.wet, o.axis);
    if (v) { const p = posOf(R, v.n, v.h + 0.0018); poses.valley = { ...lookFrame(p, summit, v.n), bearing: v.bearing, groundKm: v.h, clear: v.clear, distKm: v.distKm, altKm: 0.0018, elevDeg: v.elevDeg }; }
  }
  { // (d) ridge: 500 m over the crest, 5 km back along it, looking along it at the peak
    const rb = o.ridgeB ?? ridgeBearing(h, R, peak.n, 8, o.axis), cand = [rb, (rb + 180) % 360];
    // the end whose view has the sun behind the camera (the look bearing away from the sun by more than 90)
    const lookB = (b) => (b + 180) % 360, away = (b) => Math.cos((lookB(b) - sunB) * D2R);
    const b = away(cand[0]) <= away(cand[1]) ? cand[0] : cand[1], km = o.ridgeKm || 5;
    const n = offsetDir(peak.n, fr, b, km, R), g = groundAt(n), tgt = posOf(R, peak.n, peak.h * 0.97);
    let alt = 0.5, p = posOf(R, n, g + alt), c = clearance(h, R, p, tgt);
    while (c < 0.03 && alt < 0.9) { alt += 0.1; p = posOf(R, n, g + alt); c = clearance(h, R, p, tgt); } // (the crest between rises: up a little till the sight line is clear)
    poses.ridge = { ...lookFrame(p, tgt, n), bearing: b, groundKm: g, clear: c, distKm: km, altKm: +alt.toFixed(2) };
  }
  return poses;
}

/**
 * A spot in a valley from where the summit is seen: dry, low, level, 2 to 11 km out, the sight line to the summit clear and the summit up in the sky (a degree and a half at least; a massif's foot is low).
 * Preferring the camera side (bearing near `want`).
 */
export function findValley(h, R, peak, want = 0, wet = null, axis) {
  const fr = localFrame(peak.n, axis), summit = posOf(R, peak.n, peak.h); let best = null;
  for (const dist of [2.5, 4, 6, 8, 11]) for (let b = 0; b < 360; b += 15) {
    const n = offsetDir(peak.n, fr, b, dist, R); if (wet && wet(n)) continue;
    const g = h(n), p = posOf(R, n, g + 0.0018), c = clearance(h, R, p, summit);
    if (c < -0.03) continue; // (a hair of rolling ground over the line is a rock in the foreground, fine)
    const e = offsetDir(n, localFrame(n, axis), 90, 0.1, R), w = offsetDir(n, localFrame(n, axis), 270, 0.1, R), s1 = Math.abs(h(e) - h(w)) / 0.2;
    if (s1 > 0.35) continue; // (level to the eye: under about 19 degrees)
    const dir = sub(summit, p), elev = Math.asin(Math.max(-1, Math.min(1, dot(norm(dir), n)))) / D2R;
    if (elev < 1.5) continue;
    const bd = Math.abs((((b - want + 540) % 360) - 180)) / 180, score = Math.min(elev, 25) * 0.12 + Math.min(c, 0.05) * 20 - g * 0.15 - bd * 0.5 - dist * 0.03;
    if (!best || score > best.score) best = { n, h: g, bearing: b, distKm: dist, clear: c, elevDeg: elev, score };
  }
  return best;
}

/** `640x360` -> [640, 360]. */
export function parseViewport(s, d = [640, 360]) { const m = /^(\d+)x(\d+)$/.exec(s || ''); return m ? [Number(m[1]), Number(m[2])] : d; }
/** The shots to take: worlds x views, filtered by --only ('tamsin', 'tamsin,far', 'far'): a name that is a world keeps that world, one that is a view keeps that view. */
export function selectShots(worlds, views, only) {
  if (!only) return worlds.flatMap((w) => views.map((v) => [w, v]));
  const names = only.split(',').map((s) => s.trim()).filter(Boolean), ws = names.filter((x) => worlds.includes(x)), vs = names.filter((x) => views.includes(x));
  return worlds.filter((w) => !ws.length || ws.includes(w)).flatMap((w) => views.filter((v) => !vs.length || vs.includes(v)).map((v) => [w, v]));
}
