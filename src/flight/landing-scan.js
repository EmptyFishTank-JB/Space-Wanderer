// The ground check: guidance in the last kilometer of a geared approach, before touchdown (spec section 4, with Codex's landing-scan notes). It looks at the ground
// under the ship, a middle sample and a ring sized to the ship's footprint, and where a straight-line drift would put it in the seconds left, and warns about water,
// a slope past what the gear takes, and rock under the gear/belly. It reads the ground the way touchdown does (craft.js settleOn/groundUnderLegs: the relief and
// the boulders on it, whose heights come from world3d.js rockSurfaceKm), so a slope it calls steep is one the ship will slide off. It is advice, never an
// all-clear: the best it says is "no hazard seen". Pure: no DOM; hAt and wet can be given, as the tests do.
import { v3, relief, boulderTop, wetAt, solid } from './world3d.js';
import { thinIce } from './lakes.js';
import { settleOn, groundUnderLegs, maxSlopeOf, bellyRoom, altitude } from './craft.js';

/** The check shows in the last this many km over the ground, gear down. */
export const SCAN_KM = 1;
/** The drift look-ahead is at most this long (s). */
export const AHEAD_MAX_S = 10;
/** It looks again this often (s). */
export const SCAN_DT = 0.1;
/** From a warning to "no hazard seen" it has to hold this long (s): a change to a warning is at once. */
export const CLEAR_HOLD_S = 0.3;
/** A slope this share of what the gear takes (or more) is called a caution: amber, with the numbers. (The spec's 22 degrees first guess is above what a ship's legs take, 14: tuned to the gear's own.) */
export const SLOPE_CAUTION = 0.75;
const DEG = 180 / Math.PI;

/** The ground's height at a direction (km over the radius): the relief and the boulders on it, as touchdown reads it. */
const groundOf = (body) => (n) => relief(body, n) + boulderTop(body, n);

/** A craft's own frame laid flat on the ground at n (its nose and starboard along the ground, up the world's), as it comes to rest under auto-level. */
function levelAt(body, c, n, h) {
  const flat = (d) => { const q = v3.sub(d, v3.mul(n, v3.dot(d, n))), l = v3.len(q); return l > 1e-6 ? v3.mul(q, 1 / l) : null; };
  const f = flat(c.f) || flat(c.u) || flat([1, 0, 0]) || flat([0, 1, 0]);
  let r = flat(c.r);
  if (r) { r = v3.sub(r, v3.mul(f, v3.dot(r, f))); r = v3.len(r) > 1e-6 ? v3.norm(r) : null; }
  if (!r) r = v3.norm(v3.cross(f, n));
  return { ...c, p: v3.mul(n, body.R + h + (c.spec.clear || 0)), f, r, u: n, v: [0, 0, 0] };
}

/**
 * What the ground under the craft would do at the direction n (body-fixed), the craft laid level there: { slope, max (rad), rock (m: the highest thing
 * standing up through the plane of the feet, between them and in the ring), room (m the belly clears), wet (samples in water), samples, feet: [{ x, y, ok }], downhill }.
 * opts: { hAt(n) (km over the radius), wet(n) (true in open water), ring (samples round, 8) }.
 */
export function scanAt(body, c, n, opts = {}) {
  const hAt = opts.hAt || groundOf(body), wet = opts.wet || ((q) => wetAt(body, q)); // (false on a world with no liquid)
  const v = levelAt(body, c, n, hAt(n)), g = groundUnderLegs(body, v, hAt), st = settleOn(body, v, hAt);
  const room = bellyRoom(c), max = maxSlopeOf(c), [L, W] = c.spec.box || [10, 5];
  // the ring: sized to the footprint (the feet's own distance from the middle, and a little beyond, where a hull's edge is), the middle with it
  const R = Math.hypot(0.55 * L, 0.62 * W) * 1.1, N = opts.ring ?? 8, pts = [{ q: n, x: 0, y: 0 }];
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2, x = Math.cos(a) * R, y = Math.sin(a) * R;
    pts.push({ q: v3.norm(v3.add(v.p, v3.mul(v3.add(v3.mul(v.f, x), v3.mul(v.r, y)), 0.001))), x, y });
  }
  let rock = st.rock, wetN = 0, iceN = 0;
  for (const s of pts) {
    if (wet(s.q)) wetN++;
    else if (thinIce(body, s.q)) iceN++;
    const top = v3.mul(s.q, body.R + hAt(s.q)), rise = v3.dot(v3.sub(top, g.mid), g.N) * 1000; // (m over the plane of the feet)
    s.rise = rise;
    if (rise > room && rise > rock) rock = rise;
  }
  // each foot: ok where it stands within the slope the gear takes, from the plane's tilt
  const feet = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => ({ x: a * 0.55 * L, y: b * 0.62 * W, ok: st.slope <= max }));
  // the way down the slope, in the craft's frame (x forward, y starboard)
  const dh = st.downhill, dxy = [v3.dot(dh, v.f), v3.dot(dh, v.r)];
  return { slope: st.slope, max, rock, room, wet: wetN, ice: iceN, samples: pts.length, feet, downhill: dxy, ok: st.ok, N: g.N };
}

/** Word, class and rank of a scan: the worst thing it found. Rank 0 nothing, 1 a caution, 2 a warning. */
export function judge(s) {
  const deg = (r) => Math.round(r * DEG), room = s.room;
  if (s.ice > 0) return { state: 'water', rank: 2, cls: 'alert', word: 'THIN ICE UNDER THE GEAR' };
  if (s.wet > 0) return s.wet >= Math.ceil(s.samples / 2) ? { state: 'water', rank: 2, cls: 'alert', word: 'WATER UNDER THE GEAR' } : { state: 'shore', rank: 2, cls: 'alert', word: 'WATER NEAR THE GEAR' };
  if (s.slope > s.max) return { state: 'steep', rank: 2, cls: 'alert', word: `STEEP ${Math.ceil(s.slope * DEG)}° MAX ${deg(s.max)}°` };
  if (s.rock > room) return { state: 'rock', rank: 2, cls: 'alert', word: `ROCK ${s.rock.toFixed(1)} M UNDER GEAR` };
  if (s.slope > s.max * SLOPE_CAUTION) return { state: 'slope', rank: 1, cls: 'warn', word: `SLOPE ${Math.ceil(s.slope * DEG)}° MAX ${deg(s.max)}°` };
  return { state: 'none', rank: 0, cls: 'ok', word: 'NO HAZARD SEEN' };
}

/**
 * Whether the check applies, and where the craft stands over the ground: { body, agl (km, the gear to the ground), sink (km/s down), v (the ground drift, km/s, in the body's frame) }, or null.
 * A ship or skiff with its gear down in normal flight over solid ground, in the last SCAN_KM.
 */
export function scanState(scene, c) {
  if (!c || (c.kind !== 'ship' && c.kind !== 'skiff') || c.mode !== 'normal' || !c.gear || !c.fr || c.fr.kind !== 'spin') return null;
  const body = scene.byId[c.fr.id];
  if (!body || body.kind === 'star' || !solid(body)) return null;
  const al = altitude(scene, c);
  if (!al || al.body !== body || al.alt > SCAN_KM || al.alt < -0.05) return null;
  const n = v3.norm(c.p), vn = v3.dot(c.v, n), vt = v3.sub(c.v, v3.mul(n, vn));
  return { body, agl: Math.max(0, al.alt), sink: Math.max(0, -vn), v: vt };
}

/**
 * The ground check, once: the ground under the craft and, when it drifts, where a straight line puts it in the time left (at most AHEAD_MAX_S), the worse of the two.
 * { state, rank, cls, word, slope, max, rock, room, wet, feet, downhill, agl (m), sink (m/s), ahead (true when the drift's place is the worse) } or null (not applicable).
 */
export function landingScan(scene, c, opts = {}) {
  const S = scanState(scene, c);
  if (!S) return null;
  const n0 = v3.norm(c.p), here = scanAt(S.body, c, n0, opts), a = judge(here);
  let best = { ...here, ...a, ahead: false };
  const vg = v3.len(S.v) * 1000; // m/s over the ground
  if (vg > 2) {
    const t = Math.min(AHEAD_MAX_S, S.agl / Math.max(S.sink, 0.001));
    const n1 = v3.norm(v3.add(c.p, v3.mul(S.v, t))), there = scanAt(S.body, c, n1, opts), b = judge(there);
    if (b.rank > a.rank || (b.rank === a.rank && b.rank > 0 && there.slope > here.slope)) best = { ...there, ...b, ahead: true };
  }
  return { ...best, agl: S.agl * 1000, sink: S.sink * 1000, drift: vg };
}

/**
 * The check as the HUD uses it: sampled every SCAN_DT, a change to a warning shown at once, a change to "no hazard seen" only after CLEAR_HOLD_S.
 * step(t, scene, c) returns what to show, or null; `t` is game seconds.
 */
export class LandingScanner {
  constructor(opts = {}) { this.opts = opts; this.reset(); }
  reset() { this.last = -1e9; this.shown = null; this.rawClear = null; }
  step(t, scene, c) {
    if (t < this.last) this.last = -1e9; // (the clock went back: a new flight)
    if (t - this.last < SCAN_DT) return this.shown;
    this.last = t;
    const r = landingScan(scene, c, this.opts);
    if (!r) { this.reset(); return null; }
    const prev = this.shown;
    if (!prev || r.rank >= prev.rank || r.rank > 0) { this.shown = r; this.rawClear = null; }
    else { // (a clear one after a warning: held back)
      if (this.rawClear == null) this.rawClear = t;
      if (t - this.rawClear >= CLEAR_HOLD_S) { this.shown = r; this.rawClear = null; } else this.shown = { ...prev, agl: r.agl, sink: r.sink };
    }
    return this.shown;
  }
}
