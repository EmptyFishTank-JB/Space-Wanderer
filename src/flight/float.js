// Craft set down on the water float by buoyancy from the same waves the picture draws (sea.js seaSample): they bob, pitch and roll with the swell and drift with the wind and the current. Pure: no DOM.
//
// THE HULL is its box (craft spec: half sizes and where its middle sits) cut into COLUMNS x COLUMNS upright columns, each with its share of the hull's buoyant volume (BLOCK of the box: a
// spacecraft fills little of its box). A column pushes up with the weight of the liquid it stands in (rho g times its wet volume), at the middle of its wet part, so a tilted hull is righted by the
// water itself; its weight acts at a low center of mass. THE MASS is what makes the craft's float rating true in water: mass = 1025 x volume / (1 + reserve): reserve is the share of lift it has to
// spare when sealed (> 0 floats, 0 or less sinks). In another liquid (liquid.js) the same hull and mass float higher or lower, or sink: methane at 450 kg/m3 sinks them all.
// WATER OVER THE DECK floods it (in `flood` seconds past its reserve), as does a sea rougher than its rating; calm water drains it. Sinking past its pressure rating wears the hull.
import { v3, rotate } from './world3d.js';
import { seaSample, anchorFor } from './sea.js';
import { liquidOf, floatRho } from './liquid.js';
import { isLakeWorld, lakeHs, lakeDrift } from './lakes.js';
import { overPressure } from './atmosphere.js';

/** Columns along and across the hull. */
export const COLUMNS = 3;
/** The share of the box the hull's buoyant volume fills. */
export const BLOCK = 0.2;
/** How high the center of mass sits, as a share of the hull's depth from its bottom. */
export const COM = 0.32;
const G0 = 9.81, ADDED = 0.4, DAMP = 0.35, STEP = 1 / 30, P_SURFACE = 101325;
/** A ship with no rating of its own (and nothing under it to float by). */
export const DEFAULT_WATER = { reserve: -0.5, seaCode: 0, flood: 30 };

/** The WMO sea state code (0 to 9) for a significant wave height (m). */
const SEA_CODE_TOPS = [0.001, 0.1, 0.5, 1.25, 2.5, 4, 6, 9, 14];
export const seaCodeOf = (hs) => { const i = SEA_CODE_TOPS.findIndex((top) => hs < top); return i < 0 ? 9 : i; };
export const waterRating = (c) => (c.spec && c.spec.water) || DEFAULT_WATER;
export const floats = (c, body) => floatRho(liquidOf(body)) * (1 + waterRating(c).reserve) > 1025;

/** The hull's shape for a craft: { L, W, H (m: half length and width, depth), cx, cy, bottom (m from the origin: aft/starboard/up), volume (m3, buoyant), mass (kg), cols: [{ x, y }] } */
export function hullOf(c) {
  const [L, W, Hh] = c.spec.box || [10, 5, 2], [cx, cy, cz] = c.spec.boxC || [0, 0, 0], R = waterRating(c);
  const volume = 8 * L * W * Hh * BLOCK, mass = (1025 * volume) / (1 + R.reserve), cols = [];
  for (let i = 0; i < COLUMNS; i++) for (let j = 0; j < COLUMNS; j++) cols.push({ x: cx + ((i + 0.5) / COLUMNS - 0.5) * 2 * L, y: cy + ((j + 0.5) / COLUMNS - 0.5) * 2 * W });
  return { L, W, H: 2 * Hh, cx, cy, bottom: cz - Hh, volume, mass, cols, area: (4 * L * W * BLOCK) / cols.length };
}
const hulls = new WeakMap();
const hullKept = (c) => { let h = hulls.get(c.spec); if (!h) hulls.set(c.spec, (h = hullOf(c))); return h; };
/** The draft (m) a hull sits at in still liquid of density rho: the depth whose liquid weighs what it does (its whole depth where it sinks). */
export const draftOf = (h, rho) => Math.min(h.H, h.mass / (rho * h.area * h.cols.length));

/** A new float state: the craft set down moving at vv (m/s, up) on the water. */
export const newFloat = (vv = 0) => ({ vu: vv, wf: 0, wr: 0, flood: 0, h: null, lost: false });

/**
 * One step (s) of a craft floating on a world's sea at mission time mt: c.p (body-fixed km), c.v (km/s), c.f, c.u, c.r, c.float. Returns { wet (share of the hull's volume under water, 0..1),
 * over (share of the deck awash), sinking, depth (m its top is under the water, 0 while it shows), splash (m/s its columns hit the water at most this step) }.
 */
export function floatStep(body, c, dt, mt, o = {}) {
  const liq = liquidOf(body), rating = waterRating(c), h = o.hull || hullKept(c), g = body.g || G0;
  const F = c.float || (c.float = newFloat());
  const n = Math.max(1, Math.ceil(dt / STEP)), d = dt / n;
  let out = null;
  for (let k = 0; k < n; k++) out = substep(body, c, F, h, liq, rating, g, d, mt - dt + d * (k + 1), o);
  return out;
}
function substep(body, c, F, h, liq, rating, g, dt, mt, o) {
  const up = v3.norm(c.p), zO = (v3.len(c.p) - body.R) * 1000, N = h.cols.length, rho = floatRho(liq);
  const zg = h.bottom + COM * h.H, G = v3.add(v3.add(v3.mul(c.f, h.cx), v3.mul(c.r, h.cy)), v3.mul(c.u, zg)); // (the center of mass: over the box's middle, low)
  const at = (x, y, z) => v3.add(v3.add(v3.mul(c.f, x), v3.mul(c.r, y)), v3.mul(c.u, z));
  const k = rho * g * h.area, cDamp = 2 * DAMP * Math.sqrt(k * (h.mass / N));
  const omega = v3.add(v3.mul(c.f, F.wf), v3.mul(c.r, F.wr)); // (rad/s: body-fixed)
  const vO = v3.mul(c.v, 1000), upU = Math.max(0.2, v3.dot(c.u, up));
  let force = 0, tau = [0, 0, 0], wet = 0, over = 0, splash = 0;
  const hs = F.h && F.h.length === N ? F.h : (F.h = new Array(N).fill(null)), sea = o.sea || seaSample;
  const S = {};
  for (let i = 0; i < N; i++) {
    const col = h.cols[i], base = at(col.x, col.y, h.bottom), P = v3.add(c.p, v3.mul(base, 0.001)), m = v3.norm(P);
    const surface = sea(body, m, mt, S).h;
    const zb = zO + v3.dot(base, up), top = zb + h.H * v3.dot(c.u, up);
    const wetLen = Math.max(0, Math.min(h.H, (surface - zb) / upU)); // (along the column)
    const water = hs[i] == null ? 0 : (surface - hs[i]) / dt; // (the surface's own rise, m/s)
    const lift = k * wetLen; // (N: the liquid the column displaces)
    const arm = v3.sub(at(col.x, col.y, h.bottom + wetLen / 2), G);
    const vp = v3.dot(v3.add(vO, v3.cross(omega, arm)), up) - water; // (the column's point against the water's own motion)
    if (wetLen > 0 && hs[i] != null) splash = Math.max(splash, -vp);
    const damp = wetLen > 0 ? -cDamp * vp * Math.min(1, wetLen / Math.max(0.2, h.H * 0.3)) : 0;
    const Fi = lift + damp;
    force += Fi;
    tau = v3.add(tau, v3.cross(arm, v3.mul(up, Fi)));
    wet += wetLen / h.H / N;
    if (surface > top - 0.02 * h.H) over += 1 / N;
    hs[i] = surface;
  }
  // flooding: water over the deck, or a sea past its rating; a calm drains it
  const code = o.hs != null ? seaCodeOf(o.hs) : seaCodeOf((F.hsSeen ??= seaHs(body, up)));
  const rough = code > rating.seaCode ? 0.5 : 0, rolled = v3.dot(c.u, up) < 0.2 ? 1 : 0;
  if (over > 0 || rough || rolled) F.flood = Math.min(1, F.flood + (dt / rating.flood) * Math.max(over, rough, rolled) * (rating.reserve <= 0 ? 3 : 1));
  else F.flood = Math.max(0, F.flood - dt / (rating.flood * 3));
  const weight = h.mass * g * (1 + F.flood * (Math.max(0, rating.reserve) + 0.1)); // (flood water's weight: full, it outweighs the sealed hull's lift)
  const mass = weight / g;
  const az = (force - weight) / (mass * (1 + ADDED));
  F.vu += az * dt;
  F.vu *= Math.exp(-dt * (wet > 0 ? 0.15 : 0.02));
  // roll and pitch: the torques about the hull's own forward and right
  const W2 = 2 * h.W, L2 = 2 * h.L;
  const If = (mass / 12) * (W2 * W2 + h.H * h.H) * (1 + ADDED), Ir = (mass / 12) * (L2 * L2 + h.H * h.H) * (1 + ADDED);
  F.wf += (v3.dot(tau, c.f) / If) * dt;
  F.wr += (v3.dot(tau, c.r) / Ir) * dt;
  const spin = Math.exp(-dt * (wet > 0 ? 0.6 : 0.05));
  F.wf *= spin; F.wr *= spin;
  F.wf = Math.max(-1.5, Math.min(1.5, F.wf)); F.wr = Math.max(-1.5, Math.min(1.5, F.wr));
  if (F.wf) { const a = F.wf * dt, axis = c.f.slice(); c.u = rotate(c.u, axis, a); c.r = rotate(c.r, axis, a); }
  if (F.wr) { const a = F.wr * dt, axis = c.r.slice(); c.u = rotate(c.u, axis, a); c.f = rotate(c.f, axis, a); }
  square(c);
  // drift: toward the current (the wind's surface drift, about 3% of it) with a little windage on what stands out of the water
  const drift = driftOf(body, up);
  const windage = 0.015 * (1 - wet), target = v3.add(drift.current, v3.mul(drift.wind, windage)), tau_ = 4 + Math.sqrt(h.mass / 1000) / 20;
  let vh = v3.sub(vO, v3.mul(up, v3.dot(vO, up)));
  if (wet > 0) vh = v3.add(vh, v3.mul(v3.sub(target, vh), Math.min(1, dt / tau_)));
  c.v = v3.mul(v3.add(vh, v3.mul(up, F.vu)), 0.001);
  c.p = v3.add(c.p, v3.mul(c.v, dt));
  // sunk: the liquid's pressure on the hull past its rating, and the floor at the bottom of it
  const depth = Math.max(0, seaSurfaceOver(hs) - ((v3.len(c.p) - body.R) * 1000 + (h.bottom + h.H) * v3.dot(c.u, up)));
  if (depth > 0 && c.hull !== undefined) {
    const over_ = overPressure(P_SURFACE + rho * g * depth, c.ratedBar ?? c.spec.ratedBar ?? 8);
    if (over_ > 0) c.hull = Math.max(0, c.hull - (0.05 * over_ + 0.3 * over_ * over_) * dt);
  }
  const bed = o.bed ? o.bed(up) : null;
  if (bed != null) { const low = (v3.len(c.p) - body.R) * 1000 + h.bottom; if (low < bed) { c.p = v3.mul(v3.norm(c.p), v3.len(c.p) + (bed - low) / 1000); if (F.vu < 0) F.vu = 0; } }
  return { wet, over, sinking: F.flood >= 0.99 || !floats(c, body), depth, splash };
}
const seaSurfaceOver = (hs) => Math.max(...hs);
function square(c) {
  c.u = v3.norm(c.u);
  c.f = v3.norm(v3.sub(c.f, v3.mul(c.u, v3.dot(c.f, c.u))));
  const r = v3.cross(c.f, c.u);
  c.r = v3.dot(r, c.r) < 0 ? v3.norm(v3.mul(r, -1)) : v3.norm(r);
}
/** The sea's significant height (m) at a direction (its swell's and its wind sea's together). */
export function seaHs(body, n) {
  if (isLakeWorld(body)) return lakeHs(body, n);
  const A = anchorFor(body, n), st = A.st;
  return Math.hypot(st.swell ? st.swell.Hs : 0, st.wind.Hs);
}
/** The current (m/s, body-fixed: the wind's surface drift) and the wind (m/s) at a direction, from the patch's sea state. */
export function driftOf(body, n) {
  if (isLakeWorld(body)) return lakeDrift(body, n);
  const A = anchorFor(body, n), { U, dir } = A.st, e = Math.cos(dir), nn = Math.sin(dir);
  const w = v3.add(v3.mul(A.e, e * U), v3.mul(A.n, nn * U));
  return { wind: w, current: v3.mul(w, 0.03) };
}
