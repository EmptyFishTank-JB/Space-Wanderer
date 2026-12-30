// A black hole's accretion disk, traced through bent light (used by render.js blackHole, which lays it over the lens).
//
// The disk is a volume: a slab of glowing gas with real thickness (flaring outward, soft top and bottom) from the
// innermost stable orbit (3 Schwarzschild radii) out. For a pixel near the hole the light ray is followed back from the
// eye past the hole as a Schwarzschild photon path. Its bending depends on one number, the impact parameter b (the
// ray's closest approach were it straight, in Schwarzschild radii), so the paths are made once (bendTable): u = rs/r
// against the turn angle φ, from  u'' = -u + 1.5 u²  with u = 0, u' = 1/b at the eye. The ray lies in one plane
// through the hole and the eye, at φ round from the eye's direction toward the pixel's, so its point at φ is
// r(φ)·(cos φ · c + sin φ · e) (c: toward the eye, e: the pixel's direction on the picture). The ray is marched in φ in
// a few dozen adaptive steps, fine where it is in the slab and long where it is not; at each step the gas there adds
// light and dims what's behind (optical depth along the path). That gives, with no special cases, the near side, the far
// side arched over and under the shadow (a second crossing of the plane, at φ + π), and the thin rings of the
// further crossings hugging the shadow. A ray that reaches u = 1 is in the horizon: black.
// The gas: hotter and whiter inward (T ∝ r^-3/4), orange then red outward, Doppler beaming and gravitational shift
// from its Keplerian speed (g³ on the brightness, g on the temperature, the side coming toward us brighter and bluer),
// streaks and clumps that orbit at Keplerian rates (faster inward) so the disk slowly swirls.
// Pure (no drawing): the renderer calls makeView once a frame and traceRay for each pixel.
import { hash, strHash } from '../render/gfx.js';

export const RS_ISCO = 3; // (innermost stable orbit, in Schwarzschild radii)
export const B_CRIT = (3 * Math.sqrt(3)) / 2; // (the shadow's impact parameter, 2.598 rs)
/**
 * The disk's look, a named style: 'soft' (the first: thick, hazy, warm) or 'gap' (the same haze and warmth, the gas's
 * inner edge out past the innermost stable orbit so a dark gap lies between the shadow's rim and the first lensed light:
 * see gasParams). The in-flight default is this one constant; a stage may set its own (star.diskStyle: the menu's
 * scene 17 is 'gap').
 */
export const DISK_STYLE = 'soft';
/**
 * 'observed': a quiet hole as the Event Horizon Telescope sees Sagittarius A*: a dim, hot, thick, radiatively inefficient flow
 * (no thin bright disk) seen at a low inclination, so the picture is a ring: the shadow, a thin photon ring, a brighter
 * crescent on the side turning toward us, and now and then a hot spot circling near the innermost stable orbit (the flares
 * GRAVITY saw, every 30 to 70 minutes of orbit: sped up here). No jet.
 * 'feeding': a hole fed by a companion star: a huge thick turbulent disk, white-hot inside to orange outside, streaks along
 * the orbit, a strong Doppler asymmetry, plasma flares erupting off its surface and (JETS) two narrow jets along its spin axis.
 * In flight a quiet real hole ('real:...' in the catalog, Sagittarius A*) is 'observed' and one with a companion 'feeding'
 * (styleFor); a stage's own diskStyle or activity overrides.
 */
export const STYLES = ['soft', 'gap', 'observed', 'feeding'];
/** Whether a feeding hole has its two jets (st.jets = false turns one hole's off). */
export const JETS = true;
/** The quiet hole's activity (Sagittarius A*): a dim thick ring, as the Event Horizon Telescope shows it. */
export const QUIET = 0.06;

// ───────── the bent light: the photon paths ─────────
export const DPHI = 0.0125, NPHI = Math.round((5 * Math.PI) / DPHI) + 2;
let TABLE = null;
/** The impact parameters the table is made for: fine round the shadow's edge, sparser far out. */
function bGrid() {
  const bs = [0.02];
  for (let b = 0.1; b < 2.2; b += 0.1) bs.push(b);
  for (let b = 2.2; b < 3.2; b += 0.02) bs.push(+b.toFixed(3));
  for (let b = 3.2; b < 12; b += 0.05) bs.push(+b.toFixed(3));
  for (let b = 12; b <= 110; b *= 1.025) bs.push(b); // (out to 110 rs: a companion star stands 40-odd rs from the hole, and its picture reaches that far from the middle)
  return Float64Array.from(bs);
}
/**
 * The photon paths: U[i * NPHI + j] = u (= rs / r) at turn angle j · DPHI for the ray of impact parameter bs[i]; 0 once
 * it has gone out again, 1 once it is in the horizon. tot[i]: the angle it ends at (π + its deflection), Infinity if
 * it winds past the table or falls in.
 */
export function bendTable() {
  if (TABLE) return TABLE;
  const bs = bGrid(), nb = bs.length, U = new Float32Array(nb * NPHI), tot = new Float64Array(nb), fall = new Float64Array(nb);
  const h = DPHI / 2, acc = (u) => -u + 1.5 * u * u;
  for (let i = 0; i < nb; i++) {
    let u = 0, v = 1 / bs[i], peaked = false, dead = false, gone = false, up = 0;
    tot[i] = Infinity; fall[i] = Infinity;
    const row = i * NPHI;
    for (let j = 0; j < NPHI; j++) {
      U[row + j] = dead ? 1 : gone ? 0 : u;
      if (dead || gone) continue;
      up = u;
      for (let s = 0; s < 2; s++) {
        const k1u = v, k1v = acc(u), k2u = v + h * 0.5 * k1v, k2v = acc(u + h * 0.5 * k1u), k3u = v + h * 0.5 * k2v, k3v = acc(u + h * 0.5 * k2u), k4u = v + h * k3v, k4v = acc(u + h * k3u);
        u += (h / 6) * (k1u + 2 * k2u + 2 * k3u + k4u); v += (h / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);
      }
      if (v < 0) peaked = true;
      if (u >= 1) { dead = true; fall[i] = (j + 1) * DPHI; }
      else if (peaked && u <= 0) { gone = true; tot[i] = (j + up / (up - u)) * DPHI; } // (where it crosses zero, between the steps)
    }
  }
  TABLE = { bs, nb, U, tot, fall };
  return TABLE;
}
/** The table's row at or below b (and how far between it and the next, 0..1). */
export function bRow(b, T = bendTable()) {
  const bs = T.bs;
  if (b <= bs[0]) return [0, 0];
  if (b >= bs[T.nb - 1]) return [T.nb - 2, 1];
  let lo = 0, hi = T.nb - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (bs[m] <= b) lo = m; else hi = m; }
  return [lo, (b - bs[lo]) / (bs[hi] - bs[lo])];
}
/** u at turn angle phi on the ray of impact parameter b (interpolated). */
export function uAt(b, phi, T = bendTable()) {
  const [i, f] = bRow(b, T), x = phi / DPHI, j = Math.max(0, Math.min(NPHI - 2, Math.floor(x))), q = x - j, a = i * NPHI + j, c = a + NPHI;
  const u0 = T.U[a] * (1 - f) + T.U[c] * f, u1 = T.U[a + 1] * (1 - f) + T.U[c + 1] * f;
  return u0 + (u1 - u0) * q;
}
/** How far a ray of impact parameter b is turned, rad (π + this is its path's angle): Infinity falling in or winding. */
export function deflection(b, T = bendTable()) {
  const [i, f] = bRow(b, T), t = T.tot[i] * (1 - f) + T.tot[i + 1] * f;
  return Number.isFinite(t) ? t - Math.PI : Infinity;
}
/** Where a ray crosses the disk's plane: [{ phi, r }] for each angle (up to the table's end) at which it is on it (r in rs, ≥ 1). cn = c·n, en = e·n. */
export function planeCrossings(b, cn, en, T = bendTable()) {
  const out = [], p0 = Math.atan2(-cn, en);
  for (let phi = p0 < 0 ? p0 + Math.PI : p0; phi < (NPHI - 2) * DPHI; phi += Math.PI) {
    if (phi < DPHI) continue;
    const u = uAt(b, phi, T);
    if (u > 1e-4 && u < 1) out.push({ phi, r: 1 / u });
  }
  return out;
}

// ───────── which holes have what ─────────
/**
 * What a black hole's gas is, from what the game knows of its system: { activity (0..1), n (the disk's normal), spin
 * (±1) } or null for none.
 *   - A lone black hole (no other star in its system): no disk at all, only the lens.
 *   - One with a companion star (star.b.companion) to feed it: a bright full disk, activity 0.6 to 1 by the system's seed.
 *   - Sagittarius A* and any other real, quiet galactic-center hole (a catalog id 'real:...'): the faint dim ring (QUIET).
 * st.activity / st.diskN / st.diskStyle (a stage's own) override.
 */
export function holeGas(st, scene) {
  if (!st || !st.b || st.b.cls !== 'BH') return null;
  const id = (scene && scene.sys && scene.sys.id) || '', seed = (scene && scene.seed) || 0;
  let a = st.activity;
  if (a == null) {
    if (/^real:/.test(id)) a = QUIET;
    else if (st.b.companion) a = 0.6 + 0.4 * hash(strHash(`${seed}:${id}`), 3, 91);
    else return null;
  }
  if (!(a > 0)) return null;
  const style = styleFor(st, scene), comp = style === 'feeding' ? companionSpec(st) : null;
  // (a companion-fed disk lies in the pair's orbital plane, which the game keeps in the system's plane (z = 0): only a few degrees off it, so the star's stream runs in the disk; any other hole's tilts widely)
  const h = strHash(`${seed}:${id}:disk`), tilt = comp && comp.dir ? COMP_TILT[0] + hash(h, 1, 5) * (COMP_TILT[1] - COMP_TILT[0]) : 0.15 + hash(h, 1, 5) * 1.0, az = hash(h, 2, 5) * Math.PI * 2;
  const n = st.diskN ? norm(st.diskN) : [Math.sin(tilt) * Math.cos(az), Math.sin(tilt) * Math.sin(az), Math.cos(tilt)];
  return { activity: a, n, spin: st.diskSpin || (hash(h, 3, 5) < 0.5 ? 1 : -1), seed: h, style, jets: style === 'feeding' && JETS && st.jets !== false, comp };
}
/**
 * The style a hole's gas has: the stage's own (st.diskStyle), else the old default (DISK_STYLE) where the stage set its own
 * activity, else by what the hole is: a quiet real hole (Sagittarius A*, a catalog id 'real:...') 'observed', one with a
 * companion star to feed it 'feeding'.
 */
export function styleFor(st, scene) {
  if (st && STYLES.includes(st.diskStyle)) return st.diskStyle;
  if (!st || st.activity != null) return DISK_STYLE;
  const id = (scene && scene.sys && scene.sys.id) || '';
  if (/^real:/.test(id)) return 'observed';
  return st.b && st.b.companion ? 'feeding' : DISK_STYLE;
}


// ───────── the companion star being eaten ─────────
/**
 * A feeding hole's companion star: drawn in the ray march (traceRay), so the lens bends it as it does the gas. A star filling its
 * Roche lobe, a teardrop pulled out toward the hole to a tip at the inner Lagrange point (L1); from that tip a thin bright stream
 * of gas runs on a ballistic arc (a Kepler orbit from L1, bent forward as the pair turns, so it falls into the disk's outer
 * edge well ahead of the star) and strikes the edge at a hot spot. The stream brightens and heats from orange to white as it
 * falls, with clumps running in along it. All of it lies in the disk's plane, in rs, at the pair's separation COMP_A.
 *   comp spec { cls, color (rgb 0..1), a (the star's distance from the hole, rs), Rs (its radius), tip (how far the L1 tip is pulled
 *   out: the surface is Rs · (1 + tip · cos⁴) toward the hole), amp, ang (its angle in the disk's plane at t = 0) or dir (a world
 *   direction: the plane's own angle from it), omega (rad/s it goes round the hole: 0 where the world keeps the star still), swing [rad, s] (it rocks that far each way about its place, once in that many seconds: for a scene that must keep its picture) }.
 */
export const COMP_A = 42, COMP_TIP = 0.6, COMP_TILT = [0.03, 0.15], STREAM_EDGE = 0.7, COMP_NS = 24, COMP_VEC4 = 5 + COMP_NS;
/** A companion star's light by its class (rgb, 0..255): the sky's point of it, and the star the hole eats. */
export const COMPANION_C = { O: [165, 190, 255], B: [185, 205, 255], A: [215, 228, 255], F: [245, 245, 255], G: [255, 240, 210], K: [255, 205, 150], M: [255, 165, 115], D: [225, 235, 255] };
const COMP_RSUN = { O: 7, B: 4, A: 1.7, F: 1.3, G: 1, K: 0.75, M: 0.35, D: 0.012 };
/**
 * The companion a feeding hole eats, or null: a stage's own (st.menuCompanion: any of the spec's fields), else the system's real
 * one (st.b.companion: its class and colour, its direction from the hole, the real one in the sky: the star is drawn at COMP_A rs, not
 * the hundreds of AU it is: a stylized separation, its radius from its class's). st.companion = false for none.
 */
export function companionSpec(st) {
  if (!st || !st.b || st.companion === false) return null;
  if (st.menuCompanion) return { cls: 'K', color: [1, 0.7, 0.4], a: COMP_A, Rs: 7, tip: COMP_TIP, amp: 0.8, ang: Math.PI, omega: 0, ...st.menuCompanion };
  const C = st.b.companion;
  if (!C) return null;
  const rsun = C.radiusSun || COMP_RSUN[C.cls] || 0.8, c = COMPANION_C[C.cls] || [255, 220, 190], m = Math.max(...c);
  return { cls: C.cls, color: c.map((v) => v / m), a: COMP_A, Rs: Math.max(2.6, Math.min(8.5, 5 + 2.6 * Math.log10(rsun))), tip: COMP_TIP, amp: 0.8, dir: [Math.cos(C.angle), Math.sin(C.angle), 0], ang: 0, omega: 0 };
}
/** The star's surface toward cos = c (c = 1 toward the hole): Rs, pulled out to a tip at L1, a little at the back. */
export const starRadius = (Rs, tip, c) => Rs * (1 + tip * Math.pow(c > 0 ? c : 0, 4) + (c < 0 ? 0.06 * c * c : 0));
/** The radius at which the stream strikes the disk, rs: where the gas has thinned to its outer edge. */
export const streamEdge = (P) => P.rOut * STREAM_EDGE;
const STREAMS = new Map();
/**
 * The stream's shape in the star's own frame (the star at angle 0, the hole at the middle), as COMP_NS samples from L1 (f = 0) to the
 * disk's edge (f = 1) at radii that run evenly from r1 to rHit: psi (the angle each is at ahead of the star, rad), w (its width,
 * σ in rs, already divided by how slanted the stream is across the circle of its radius, so the march reads it from the radius
 * alone) and s (the length along it, rs). The path is the Kepler orbit (GM = 1) a clump of gas takes from L1, where it goes with
 * the pair's turn (Ω = a^-1.5, less where that would not let it reach the edge) and a small push inward; in the frame that turns with the star each point lags Ω times its
 * flight time behind where the orbit puts it.
 */
export function streamShape(a, r1, rHit) {
  const key = `${a}|${r1}|${rHit}`;
  let S = STREAMS.get(key);
  if (S) return S;
  const om = Math.pow(a, -1.5), dt = 0.4, rr = [r1], ph = [0], tt = [0];
  // (a star small for its separation has its L1 far out, and gas corotating there has too much angular momentum to fall in to the disk's edge: it circularizes outside it. The stream is let lose some of that (the star's tides and pressure do), just enough that its orbit reaches the edge)
  const jNeed = Math.sqrt((2 * r1 * rHit * 0.92) / (r1 + rHit * 0.92)), fCo = Math.min(1, jNeed / (r1 * r1 * om));
  let x = r1, y = 0, vx = -0.025, vy = r1 * om * fCo;
  const acc = (px, py) => { const d = Math.hypot(px, py); return [-px / (d * d * d), -py / (d * d * d)]; };
  for (let k = 1; k < 6000 && Math.hypot(x, y) > rHit; k++) {
    const [a1x, a1y] = acc(x, y), [a2x, a2y] = acc(x + 0.5 * dt * vx, y + 0.5 * dt * vy), [a3x, a3y] = acc(x + 0.5 * dt * (vx + 0.5 * dt * a1x), y + 0.5 * dt * (vy + 0.5 * dt * a1y)), [a4x, a4y] = acc(x + dt * (vx + 0.5 * dt * a2x), y + dt * (vy + 0.5 * dt * a2y));
    x += dt * vx + (dt * dt / 6) * (a1x + a2x + a3x); y += dt * vy + (dt * dt / 6) * (a1y + a2y + a3y);
    vx += (dt / 6) * (a1x + 2 * a2x + 2 * a3x + a4x); vy += (dt / 6) * (a1y + 2 * a2y + 2 * a3y + a4y);
    rr.push(Math.hypot(x, y)); ph.push(Math.atan2(y, x)); tt.push(k * dt);
  }
  const psi = new Float64Array(COMP_NS), w = new Float64Array(COMP_NS), s = new Float64Array(COMP_NS), met = new Float64Array(COMP_NS);
  let k = 0;
  for (let i = 0; i < COMP_NS; i++) {
    const f = i / (COMP_NS - 1), r = r1 + (rHit - r1) * f;
    while (k + 1 < rr.length - 1 && rr[k + 1] > r) k++;
    const q = Math.max(0, Math.min(1, (rr[k] - r) / Math.max(1e-9, rr[k] - rr[k + 1])));
    psi[i] = ph[k] + (ph[k + 1] - ph[k]) * q - om * (tt[k] + (tt[k + 1] - tt[k]) * q);
  }
  const dr = Math.abs(rHit - r1) / (COMP_NS - 1);
  for (let i = 0; i < COMP_NS; i++) {
    const r = r1 + (rHit - r1) * (i / (COMP_NS - 1)), i0 = Math.max(0, i - 1), i1 = Math.min(COMP_NS - 1, i + 1), rdpsi = (r * (psi[i1] - psi[i0])) / (i1 - i0);
    met[i] = Math.max(0.3, dr / Math.hypot(dr, rdpsi));
    const f = i / (COMP_NS - 1);
    w[i] = (0.42 - 0.1 * f + 0.48 * f * f) / met[i];
    s[i] = i ? s[i - 1] + Math.hypot(r * Math.cos(psi[i]) - (r1 + (rHit - r1) * ((i - 1) / (COMP_NS - 1))) * Math.cos(psi[i - 1]), r * Math.sin(psi[i]) - (r1 + (rHit - r1) * ((i - 1) / (COMP_NS - 1))) * Math.sin(psi[i - 1])) : 0;
  }
  S = { a, r1, rHit, psi, w, s };
  STREAMS.set(key, S);
  return S;
}
/**
 * The companion for a frame, as the march (and the card's block) reads it: COMP_VEC4 vec4s, flat. [0] on, cos and sin of the star's
 * angle in the disk's plane, its distance; [1] radius, tip, bound (a sphere that holds it and its glow), r1 (the tip's distance
 * from the hole); [2] colour rgb, brightness; [3] the stream's edge radius, its brightness, the clumps' phase (0..1, running in),
 * the hot spot's brightness; [4] the hot spot's place (x, y), the star's glow, its limb darkening; then each of the stream's samples:
 * the direction (unit, in the plane's own axes) the stream lies in at that radius, its width, its length along it. p1, p2, sw as makeView's.
 */
export function companionView(C, P, p1, p2, sw, t) {
  if (!C) return null;
  const out = new Float64Array(COMP_VEC4 * 4), r1 = C.a - C.Rs * (1 + C.tip), rHit = streamEdge(P), S = streamShape(C.a, r1, rHit);
  let th = C.ang || 0;
  if (C.dir) { const x = dot(C.dir, p1), y = dot(C.dir, p2) * sw; if (Math.hypot(x, y) > 1e-6) th = Math.atan2(y, x); }
  th += (C.omega || 0) * t + (C.swing ? C.swing[0] * Math.sin((2 * Math.PI * t) / C.swing[1]) : 0);
  const put = (i, a = 0, b = 0, c = 0, d = 0) => { out[i * 4] = a; out[i * 4 + 1] = b; out[i * 4 + 2] = c; out[i * 4 + 3] = d; };
  const he = th + S.psi[COMP_NS - 1], ph = (((t / 2.1) % 1) + 1) % 1;
  put(0, 1, Math.cos(th), Math.sin(th), C.a);
  put(1, C.Rs, C.tip, C.Rs * (1 + C.tip) * 1.45, r1);
  put(2, C.color[0], C.color[1], C.color[2], C.amp);
  put(3, rHit, 1, ph, 0.55 * (0.85 + 0.15 * Math.sin(t * 2.7)));
  put(4, rHit * Math.cos(he), rHit * Math.sin(he), 0.06, 0.95);
  for (let i = 0; i < COMP_NS; i++) put(5 + i, Math.cos(th + S.psi[i]), Math.sin(th + S.psi[i]), S.w[i], S.s[i]);
  return out;
}
/** How far on the picture the hole's gas and its companion can reach, in rs (b): reachB, and out to the star where it has one. */
export function reachOf(V) {
  const b = reachB(V.G.activity, V.G.style);
  return V.cp ? Math.max(b, V.cp[3] + V.cp[6] * 0.82 + 1) : b;
}

// ───────── the gas ─────────
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Black-body-ish color (0..1 channels, brightest = 1) by temperature, K: a table from 1500 to 20000 K, in log steps. */
const LUT_N = 256, LUT = new Float32Array(LUT_N * 3), T_LO = 1500, T_HI = 20000;
(function buildLut() {
  for (let i = 0; i < LUT_N; i++) {
    const T = T_LO * (T_HI / T_LO) ** (i / (LUT_N - 1)), t = T / 100;
    let r, g, b;
    r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332;
    g = t <= 66 ? 99.47 * Math.log(t) - 161.1 : 288.1 * (t - 60) ** -0.0755;
    b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5 * Math.log(t - 10) - 305.0;
    r = Math.max(0, Math.min(255, r)); g = Math.max(0, Math.min(255, g)); b = Math.max(0, Math.min(255, b));
    const m = Math.max(r, g, b, 1);
    LUT[i * 3] = r / m; LUT[i * 3 + 1] = g / m; LUT[i * 3 + 2] = b / m;
  }
})();

/** The streaks and clumps: a texture tiling round the disk (angle) and out (log radius), value noise of a few scales stretched along the orbit. */
const PN_W = 256, PN_H = 128, PAT = new Float32Array(PN_W * PN_H);
// (built on first use, not at load: only a black hole's disk reads it, and it was ~40 ms of every launch: docs/engine/startup-perf.md)
let patBuilt = false;
function buildPattern() {
  patBuilt = true;
  const oct = [[4, 30, 0.42], [11, 70, 0.33], [30, 120, 0.25]];
  const cell = (cx, cy, nx, ny, s) => hash((((cx % nx) + nx) % nx) | 0, cy | 0, s);
  for (let y = 0; y < PN_H; y++) {
    for (let x = 0; x < PN_W; x++) {
      let v = 0;
      oct.forEach(([nx, ny, w], s) => {
        const fx = (x / PN_W) * nx, fy = (y / PN_H) * ny, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = sstep(0, 1, fx - x0), ty = sstep(0, 1, fy - y0);
        const a = cell(x0, y0, nx, ny, 77 + s), b = cell(x0 + 1, y0, nx, ny, 77 + s), c = cell(x0, y0 + 1, nx, ny, 77 + s), d = cell(x0 + 1, y0 + 1, nx, ny, 77 + s);
        v += w * ((a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty);
      });
      PAT[y * PN_W + x] = v;
    }
  }
}
const LNR0 = Math.log(RS_ISCO), LNR1 = Math.log(18);
function pattern(ang, R) {
  if (!patBuilt) buildPattern();
  const fx = (((ang / (2 * Math.PI)) % 1) + 1) % 1 * PN_W, fy = Math.max(0, Math.min(PN_H - 1.001, ((Math.log(R) - LNR0) / (LNR1 - LNR0)) * PN_H));
  const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, x1 = (x0 + 1) % PN_W, o = y0 * PN_W, o1 = o + PN_W;
  return (PAT[o + x0] * (1 - tx) + PAT[o + x1] * tx) * (1 - ty) + (PAT[o1 + x0] * (1 - tx) + PAT[o1 + x1] * tx) * ty;
}
/** The pattern's turn in seconds of the game: Keplerian, so the inner gas goes round faster (a ring at 3 rs once in ~12 s). */
export const SWIRL = 2.7;
const RESET = 40; // (the shear is let go every RESET s, the two copies of the pattern crossfaded, so it never winds into a blur)

/** The parameters the gas has at an activity (0 quiet … 1 feeding). */
export function gasParams(a, style = 'soft') {
  const P = {
    style,
    rOut: 6.2 + 9.8 * a, // (a quiet ring reaches a few rs; a full disk some 16)
    kh: 3.0 - 2.4 * a, // (and is thick, a hot flow; a feeding disk thin)
    gain: 0.16 + 1.5 * Math.pow(a, 1.3),
    kappa: 0.3 + 0.8 * a,
    T0: 3900 + 3300 * a,
    ring: 0.25 + 0.8 * a, // (the thin photon ring's strength)
    ringW: 0.045, // (its width, as a fraction of the shadow's)
    expo: 2.2, // (the renderer's exposure on the gas's light)
    edge: 0.55, // (how far in rs the gas's inner edge fades in)
    outer: 0.55, // (where the outer fade starts, as a fraction of rOut)
    rIn: RS_ISCO, // (the gas's inner edge, rs: the innermost stable orbit)
    gapC: 0.12, // (how much gas the gaps between clumps still hold)
    hr: 0, // (the slab's half height as a fraction of the radius, where the style sets one: else kh's flare)
    beam: 3.2, // (the exponent of the Doppler beaming on the brightness)
    cell: 1, // (the grid the renderer traces the gas on: a cell this many pixels across, at least)
    cells: 0, // (and at most this many cells, times the renderer's gasScale (1 in flight, 4 in the menu): where the gas is dear, a coarser grid the farther it is from the eye)
    pw: 2.1, // (how fast the gas's light falls with radius, r^-pw)
    xs: 2.4, xo: 0.7, // (the streaks' contrast: x = max(0, pattern xs - xo))
    p2: 0, // (how much of a second, finer-grained copy of the pattern is mixed in: filaments)
    pmix: 1, // (how much of the streaks' contrast shows: 1 all of it, less a smoother flow)
    flares: false, // (plasma flares erupt off the surface: the march looks higher above the plane)
    spot: false, // (a hot spot circles near the innermost stable orbit now and then)
  };
  if (style === 'gap') {
    // The hole's own look kept (the haze, the warm color, the streaks), the inner edge moved out: a truncated disk (the
    // hot, thin flow inside it is dark here), so the near side and the far side arched over the shadow begin well off the
    // shadow's rim and a dark gap lies between the shadow (with its thin photon ring) and the first lensed light. Past the
    // innermost stable orbit, as a hot flow's disk may be truncated; the edge fades in softly so it stays hazy, not cut.
    P.rIn = 9; P.edge = 3.2; P.kh *= 0.8; P.gain *= 3.0; P.rOut += 3;
  }
  if (style === 'observed') {
    // A hot, thick, dim flow (H/R ~ 0.4) from just inside the innermost stable orbit out to a few rs, translucent so the
    // crescent shows through, a smooth turbulence, orange-red and faint, the photon ring thin. Seen at low inclination (makeView).
    Object.assign(P, { rIn: 2.3, edge: 1.1, rOut: 7.5, outer: 0.32, hr: 0.36, kappa: 0.2, gain: 0.5, T0: 4300, ring: 0.3, ringW: 0.03, expo: 2.3, gapC: 0.5, pmix: 0.35, spot: true, beam: 3.8 });
  } else if (style === 'feeding') {
    // A huge thick turbulent disk: white-hot at the innermost stable orbit (T ~ r^-3/4: orange by 10 rs, red-orange by 20), streaky,
    // strongly beamed, with flares.
    Object.assign(P, { rIn: RS_ISCO, edge: 0.5, rOut: 19 + 6 * a, outer: 0.22, kh: 1.6, kappa: 0.55 + 0.6 * a, gain: 2.2 + 1.1 * a, T0: 6300 + 1700 * a, ring: 0.9, ringW: 0.04, expo: 1.45, gapC: 0.04, beam: 3.7, flares: true, cells: 12000, p2: 0.5, pw: 2.45, xs: 4.2, xo: 1.9 });
  }
  return P;
}
export const halfHeight = (a, R, style = 'soft') => halfH(gasParams(a, style), R);
const halfH = (P, R) => (P.hr ? P.hr * R : P.kh * R * (0.014 + 0.003 * R));
/** How far on the picture the gas can reach from the hole's middle, in rs (b). */
export const reachB = (a, style = 'soft') => gasParams(a, style).rOut * 1.1 + 1.5;


// ───────── what happens in the gas: flares, a hot spot, the jets ─────────
/** How long a plasma flare lasts, s, and how many may be up at once (per channel, one at a time). */
export const FLARE_LIFE = 4.6, FLARE_CHANNELS = 3, FL = 12;
/**
 * The plasma flares of a feeding disk at t s: a fixed schedule from the seed (no randomness: the same hole at the same t has
 * the same flares). Three channels, each putting up one flare every 6 to 9 s at a random moment of its cycle; one lives
 * FLARE_LIFE s: it rises off the surface, grows, fades, and turns with the gas at its radius's Keplerian rate (SWIRL
 * R^-1.5). {ang, R (rs), u (0..1 through its life), env (0..1 brightness), loop (an arch, else a plume), side (±1 of the plane)}.
 */
export function flaresAt(seed, t, P = null) {
  const out = [], rIn = P ? Math.max(P.rIn, 5.5) : 5.5, rOut = P ? P.rOut : 20;
  for (let ch = 0; ch < FLARE_CHANNELS; ch++) {
    const C = 6 + 3 * hash(seed, ch, 311), i = Math.floor(t / C);
    for (let k = i - 1; k <= i; k++) {
      const start = (k + hash(seed + ch * 131, k, 312) * (1 - 0.15)) * C, a = t - start;
      if (!(a >= 0 && a < FLARE_LIFE)) continue;
      const u = a / FLARE_LIFE, R = rIn + (Math.max(rIn + 2, Math.min(rOut * 0.6, 10.5)) - rIn) * hash(seed + ch * 131, k, 313), ang = hash(seed + ch * 131, k, 314) * Math.PI * 2 + SWIRL * Math.pow(R, -1.5) * a;
      const env = sstep(0, 0.1, u) * Math.pow(1 - u, 1.4);
      out.push({ ang, R, u, env, loop: hash(seed + ch * 131, k, 315) < 0.5, side: hash(seed + ch * 131, k, 316) < 0.5 ? 1 : -1, ch, k });
    }
  }
  return out;
}
/** The observed hole's hot spot at t s: a flare every 44 s that lasts 19 s (one orbit and a bit), orbiting near the innermost stable orbit, or null. */
export const SPOT_CYCLE = 44, SPOT_LIFE = 19;
export function hotSpotAt(seed, t) {
  const k = Math.floor(t / SPOT_CYCLE), start = k * SPOT_CYCLE + 4 + 10 * hash(seed, k, 321), a = t - start;
  if (!(a >= 0 && a < SPOT_LIFE)) return null;
  const per = 15 + 6 * hash(seed, 7, 322), R = Math.pow((SWIRL * per) / (2 * Math.PI), 2 / 3), u = a / SPOT_LIFE;
  return { ang: hash(seed, k, 323) * Math.PI * 2 + (2 * Math.PI * a) / per, R, u, env: Math.sin(Math.PI * u) ** 2, period: per };
}
/**
 * The jets of a feeding hole: two narrow beams along the spin axis (±n), from the disk's inner edge out. Drawn on the picture
 * (render.js jets), the far one before the lens and the near one after, so the lens bends what it should. jetAt(s (rs from
 * the hole), t, side): its half width (rs), its brightness (0..1: bright and blue-white at the base, fading out, the
 * approaching jet stronger) and the knots' modulation moving outward.
 */
export const JET_LEN = 60, JET_R0 = 1.8;
export function jetAt(s, t, near = true) {
  const x = Math.max(0, s - JET_R0), width = 0.09 + 0.006 * x + 0.002 * x * x / (1 + x / 30);
  const fade = Math.pow(1 + x / 4, -1.15) * (1 - sstep(JET_LEN * 0.6, JET_LEN, s));
  const knot = 0.5 + 0.5 * Math.cos(2 * Math.PI * (s / 9.5 - t / 3.2 + 0.31 * Math.sin(s / 17)));
  return { width, fade: fade * (near ? 1 : 0.55), knot: 0.62 + 0.9 * Math.pow(knot, 3) * Math.min(1, x / 5) };
}

/**
 * Where a point on a jet is seen: the point s rs from the hole, its direction ψ (rad) from the direction to the eye. The
 * photon paths (the table) give the impact parameters b (in rs, from the hole's middle on the picture) of the rays that reach
 * it: the direct image (turn angle ψ) on the point's own side, and the one that went round the other way (turn angle 2π − ψ),
 * on the opposite side: [b1, b2], NaN where the shadow hides it. (In flat space b1 = s sin ψ.)
 */
export function jetImages(s, psi, T = bendTable()) {
  const u0 = 1 / s, out = [NaN, NaN];
  let i0 = 0; while (i0 < T.nb - 1 && T.bs[i0] < B_CRIT) i0++;
  for (let w = 0; w < 2; w++) {
    const phi = w ? 2 * Math.PI - psi : psi, x = phi / DPHI, j = Math.max(0, Math.min(NPHI - 2, Math.floor(x))), q = x - j;
    if (phi <= 0 || phi >= (NPHI - 2) * DPHI) continue;
    let gp = null;
    for (let i = i0; i < T.nb; i++) {
      const a = i * NPHI + j, g = T.U[a] + (T.U[a + 1] - T.U[a]) * q - u0;
      if (gp !== null && gp >= 0 && g < 0) { out[w] = T.bs[i - 1] + (T.bs[i] - T.bs[i - 1]) * (gp / (gp - g)); break; }
      gp = g;
    }
  }
  return out;
}
/** The points along a jet at which its curve is made (rs from the hole): fine where the paths bend, longer out. */
export const JET_S = (() => { const a = []; for (let s = JET_R0; s <= JET_LEN + 1e-6; s += s < 12 ? 0.25 : 1.5) a.push(s); return a; })();
/**
 * One jet's curve on the picture (render.js jets draws it, and the card's pass takes it as its points): sg the jet (+1 or
 * -1 along the spin axis), the hole's middle (cx, cy) and radius rsPx in pixels. The jet points toward us (near) when
 * sg · (n · c) > 0. Each point s of JET_S is seen twice: X, Y the direct image, X2, Y2 the one that went round the other
 * way (NaN where the shadow hides it), B1 the direct image's impact parameter; psi the angle from the eye's direction,
 * sinp its sine kept off zero, as the intensity wants it.
 */
export function jetCurve(V, cx, cy, rsPx, sg) {
  const len2 = Math.hypot(V.nx, V.ny), cs = sg * V.cn;
  const psi = Math.acos(Math.max(-1, Math.min(1, cs))), ex = len2 > 1e-4 ? (sg * V.nx) / len2 : 0, ey = len2 > 1e-4 ? (sg * V.ny) / len2 : 1, sinp = Math.max(0.2, Math.sin(psi));
  const S = [], X = [], Y = [], X2 = [], Y2 = [], B1 = [];
  for (const s of JET_S) {
    const [b1, b2] = jetImages(s, psi);
    S.push(s); B1.push(b1);
    X.push(cx + ex * b1 * rsPx); Y.push(cy - ey * b1 * rsPx);
    X2.push(cx - ex * b2 * rsPx); Y2.push(cy + ey * b2 * rsPx);
  }
  return { sg, near: cs > 0, psi, sinp, S, X, Y, X2, Y2, B1 };
}
/**
 * The view for a frame: the gas (holeGas), the direction to the eye c (a unit vector from the hole) and the picture's
 * right ex and up ey (world, square to c: ex × ey = c). All the dot products the ray needs, once.
 */
export const planeBasis = (n) => { const p1 = norm(cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])); return [p1, cross(n, p1)]; };
export function makeView(G, c, ex, ey, t = 0) {
  let n = G.n, sw = G.spin || 1;
  if (G.style === 'observed') ({ n, sw } = ringLike(n, c, ex, sw));
  const [p1, p2] = planeBasis(n);
  // (p1 × p2 = n turns the way the gas goes when spin = 1: for -1 the plane is flipped)
  const P = gasParams(G.activity, G.style), RD = radial(G.activity, P), cn_ = cross(c, n); // (E × c · n = E · (c × n): which way along the picture the gas comes toward us)
  const ph = ((t % RESET) + RESET) % RESET, wA = Math.sin((Math.PI * ph) / RESET) ** 2, tB = (t + RESET / 2) % RESET;
  // what is happening in the gas now: the flares (FL numbers each: cos, sin, radius, height, radial, tangential and vertical size, amplitude, loop, loop radius, tube width, side) and the hot spot
  const fl = P.flares ? flaresAt(G.seed, t, P) : [], FA = new Float64Array(Math.max(1, fl.length) * FL);
  fl.forEach((f, i) => {
    // (most flares on the side of the plane we see: the others are hidden behind the gas)
    f.side = (hash(G.seed, f.k * 7 + f.ch, 317) < 0.8) === (dot(n, c) >= 0) ? 1 : -1;
    const o = i * FL, hr = halfH(P, f.R), s0 = 0.34 + 0.02 * f.R, grow = 0.6 + 0.8 * f.u, rise = Math.sqrt(f.u);
    FA[o] = Math.cos(f.ang); FA[o + 1] = Math.sin(f.ang); FA[o + 2] = f.R; FA[o + 3] = f.side * hr * (0.5 + 2.4 * rise);
    FA[o + 4] = s0 * grow * 1.3; FA[o + 5] = s0 * grow * 1.6; FA[o + 6] = s0 * grow * (f.loop ? 1 : 2.3);
    FA[o + 7] = 3.0 * f.env * (f.loop ? 0.9 : 1); FA[o + 8] = f.loop ? 1 : 0; FA[o + 9] = s0 * (1.3 + 1.7 * f.u); FA[o + 10] = s0 * 0.42 * (0.7 + 0.5 * f.u); FA[o + 11] = f.side;
  });
  const sp = P.spot ? hotSpotAt(G.seed, t) : null, spot = sp ? { x: sp.R * Math.cos(sp.ang), y: sp.R * Math.sin(sp.ang), s2: 2 * 0.6 * 0.6, z2: 2 * 0.8 * 0.8, amp: 1.15 * sp.env, tl: Math.log(6800 / T_LO), R: sp.R } : null;
  return {
    G, P, RD, sw, n, FA, nfl: fl.length, spot, cp: companionView(G.comp, P, p1, p2, sw, t), T: bendTable(), cn: dot(n, c), nx: dot(n, ex), ny: dot(n, ey), c1: dot(c, p1), c2: dot(c, p2) * sw, x1: dot(ex, p1), x2: dot(ex, p2) * sw, y1: dot(ey, p1), y2: dot(ey, p2) * sw,
    c, ex, ey, t, sx: dot(ex, cn_), sy: dot(ey, cn_), sk: 1 / Math.max(0.15, Math.hypot(cn_[0], cn_[1], cn_[2])), tA: ph, tB, wA, rsInv: 1, seed: (G.seed % 997) * 0.01,
  };
}

/**
 * Trace one ray: the pixel at b rs from the hole's middle, in direction (ux, uy) on the picture. Writes into out:
 * out[0..2] the gas's light (linear, 0..inf), out[3] how much of what's behind it shows through (0 if the ray ends in the
 * horizon), and returns the number of steps taken.
 */
/** What the gas is at radius R, tabled (every 0.02 rs from 3): its Keplerian pull-round, speed, and the light it gives. Kept for the last activity asked. */
const RAD_N = 1500, RAD_STEP = 0.02;
let RADK = null, RAD = null; // (RADK: the activity and style it was made for)
function radial(a, P) {
  const key = `${a}|${P.style}`;
  if (RADK === key) return RAD;
  RADK = key;
  const f = new Float32Array(RAD_N * 6);
  for (let i = 0; i < RAD_N; i++) {
    const R = P.rIn + i * RAD_STEP, beta = Math.sqrt(0.5 / Math.max(0.8, R - 1));
    f[i * 6] = SWIRL * Math.pow(R, -1.5); f[i * 6 + 1] = beta; f[i * 6 + 2] = 1 / Math.sqrt(1 - beta * beta);
    f[i * 6 + 3] = P.gain * Math.pow(RS_ISCO / R, P.pw) * 3.4; f[i * 6 + 4] = Math.log((P.T0 * Math.pow(RS_ISCO / R, 0.75)) / T_LO); f[i * 6 + 5] = RS_ISCO / R;
  }
  RAD = f;
  return f;
}
/**
 * A hole seen as the EHT sees Sagittarius A*: at a low inclination, so the picture is a ring. The disk's normal n turned (in
 * the plane it and the eye c make) to lie between 15 and 40 degrees from the line of sight, on the side of the eye the gas
 * faces (a normal pointing away is turned about: the spin's sense turned with it, which is the same rotation).
 */
const INCL_LO = (15 * Math.PI) / 180, INCL_HI = (40 * Math.PI) / 180;
function ringLike(n, c, ex, sw) {
  let d = dot(n, c);
  if (d < 0) { n = [-n[0], -n[1], -n[2]]; d = -d; sw = -sw; }
  const th = Math.acos(Math.min(1, d)), want = Math.max(INCL_LO, Math.min(INCL_HI, th));
  if (Math.abs(want - th) < 1e-9) return { n, sw };
  let q = [n[0] - c[0] * d, n[1] - c[1] * d, n[2] - c[2] * d];
  const ql = Math.hypot(q[0], q[1], q[2]);
  q = ql > 1e-4 ? [q[0] / ql, q[1] / ql, q[2] / ql] : ex;
  return { n: [c[0] * Math.cos(want) + q[0] * Math.sin(want), c[1] * Math.cos(want) + q[1] * Math.sin(want), c[2] * Math.cos(want) + q[2] * Math.sin(want)], sw };
}
const COS = new Float64Array(NPHI), SIN = new Float64Array(NPHI);
for (let j = 0; j < NPHI; j++) { COS[j] = Math.cos(j * DPHI); SIN[j] = Math.sin(j * DPHI); }
const WIN = new Int32Array(16);
/**
 * The tables the ray march reads, for the card's copy of it (gpu-hole-draw.js uploads them once): the colors by temperature
 * (LUT: LUT_N rgb triples, T_LO to T_HI K in log steps), the streaks' texture (PAT: PN_W by PN_H), the gas's radial table's
 * size (RAD_N entries of 6, RAD_STEP rs apart: makeView's V.RD), and the angles' cosines and sines (j · DPHI).
 */
export const GAS_TABLES = { LUT, LUT_N, T_LO, T_HI, get PAT() { if (!patBuilt) buildPattern(); return PAT; }, PN_W, PN_H, LNR0, LNR1, RAD_N, RAD_STEP, COS, SIN };
export function traceRay(V, b, ux, uy, out) {
  const { T, P } = V, U = T.U;
  out[0] = out[1] = out[2] = 0; out[3] = 1;
  const [ib, fb] = bRow(b, T), rowA = ib * NPHI, rowB = rowA + NPHI, fa = 1 - fb;
  const en = ux * V.nx + uy * V.ny, E1 = ux * V.x1 + uy * V.y1, E2 = ux * V.x2 + uy * V.y2, cn = V.cn, c1 = V.c1, c2 = V.c2;
  const falls = b < B_CRIT * 0.995 ? 0 : 1; // (inside the shadow the ray ends in the horizon whatever is in front)
  const lut = LUT, sw = V.sw, rIn = P.rIn, rOut = P.rOut, kap = P.kappa, tA = V.tA, tB = V.tB, wA = V.wA, RD = V.RD, LT = Math.log(T_HI / T_LO), HLN = Math.log(T_LO);
  const hasEv = V.nfl > 0 || !!V.spot, FA = V.FA, nfl = V.nfl, spot = V.spot, wm = P.flares ? 4.8 : 3.6, thr = P.flares ? 4.6 : 3.4, fine = 0.2, beam = P.beam, pmix = P.pmix;
  // the companion star and its stream (V.cp, or none): where they are, in the disk's plane
  const CP = V.cp, hasC = !!CP, cC = hasC ? CP[1] : 0, sC = hasC ? CP[2] : 0, aC = hasC ? CP[3] : 0, RsC = hasC ? CP[4] : 0, tipC = hasC ? CP[5] : 0, bndC = hasC ? CP[6] : 0, r1C = hasC ? CP[7] : 0;
  const rHitC = hasC ? CP[12] : 0, phC = hasC ? CP[14] : 0, spAmp = hasC ? CP[15] : 0, hx = hasC ? CP[16] : 0, hy = hasC ? CP[17] : 0, glowC = hasC ? CP[18] : 0, limbC = hasC ? CP[19] : 0, zC = hasC ? bndC * 0.8 : 0;
  const uLo = 1 / Math.max(rOut * 1.25, hasC ? aC + bndC : 0), uAtJ = (k) => U[rowA + k] * fa + U[rowB + k] * fb;
  // where along the path the ray can be in the gas: round each crossing of the disk's plane (the angles p0 + kπ) the
  // stretch in which it is within the slab's thickness of the plane; a ray running nearly in the plane has the whole path
  let nw = 0;
  const m = Math.hypot(cn, en), END = NPHI - 3;
  if (m < 0.45) { // (a ray this near the plane can run through the slab without crossing it: the whole path is looked over)
    let j0 = -1, prev = 0;
    for (let k = 1; k < END; k += 4) { const uk = uAtJ(k); if (uk >= uLo) { j0 = k; break; } if (uk < prev) break; prev = uk; }
    if (j0 < 0) { out[3] = falls; return 0; }
    WIN[0] = j0; WIN[1] = END; nw = 1;
  } else {
    let p0 = Math.atan2(-cn, en); if (p0 < 0) p0 += Math.PI;
    for (let phi = p0; phi < END * DPHI && nw < 7; phi += Math.PI) {
      const jc = Math.round(phi / DPHI);
      if (jc < 2) continue;
      const uc = uAtJ(jc);
      if (uc <= 1e-5) break;
      if (uc >= 0.999) { if (1 / uc < rIn - 0.5) break; }
      const rc = 1 / uc;
      let a = 0, c = 0, any = false;
      if (!(rc < rIn - 0.6 || rc > rOut * 1.3)) { const hc = halfH(P, Math.max(rc, rIn)), w = Math.min(1.6, (wm * hc) / (rc * m)); a = Math.max(1, Math.floor((phi - w) / DPHI)); c = Math.min(END, Math.ceil((phi + w) / DPHI)); any = true; }
      if (hasC) { // (the star and its stream stand out of the slab, up to the star's bound over the plane)
        const w = Math.min(1.6, zC / (rc * m)), a2 = Math.max(1, Math.floor((phi - w) / DPHI)), c2 = Math.min(END, Math.ceil((phi + w) / DPHI));
        if (any) { if (a2 < a) a = a2; if (c2 > c) c = c2; } else { a = a2; c = c2; any = true; }
      }
      if (!any) continue;
      if (nw && a <= WIN[nw * 2 - 1]) { if (c > WIN[nw * 2 - 1]) WIN[nw * 2 - 1] = c; } else { WIN[nw * 2] = a; WIN[nw * 2 + 1] = c; nw++; }
    }
    if (!nw) { out[3] = falls; return 0; }
  }
  let C0 = 0, C1 = 0, C2 = 0, trem = 1, steps = 0, dead = false;
  for (let wi = 0; wi < nw && trem > 0.02 && !dead; wi++) {
    let j = WIN[wi * 2];
    const jEnd = WIN[wi * 2 + 1];
    while (j < jEnd && trem > 0.02) {
      steps++;
      const u = U[rowA + j] * fa + U[rowB + j] * fb;
      if (u >= 0.999) { dead = true; break; }
      if (u <= 1e-5) break; // (out again)
      const up = ((U[rowA + j + 1] * fa + U[rowB + j + 1] * fb) - u) / DPHI, r = 1 / u, rp = -up / (u * u);
      const cp = COS[j], sp = SIN[j], q = cn * cp + en * sp;
      const z = r * q, pa = c1 * cp + E1 * sp, pb = c2 * cp + E2 * sp, R0 = r * Math.sqrt(pa * pa + pb * pb);
      const dz = rp * q + r * (-cn * sp + en * cp);
      const hh = halfH(P, R0 > rIn ? R0 : rIn), az = z < 0 ? -z : z, dsr = Math.sqrt(rp * rp + r * r);
      // the companion, part one: how near the star, its stream and the hot spot are, and so how long a step may be (rs)
      let lim = 1e9, Pa = 0, Pb = 0, dc = 0, qx = 0, qy = 0, cth = 0, sr = 9, fS = 0, latS = 0, wdS = 1, arcS = 0, inStream = false;
      if (hasC) {
        Pa = r * pa; Pb = r * pb; qx = Pa - aC * cC; qy = Pb - aC * sC; dc = Math.sqrt(qx * qx + qy * qy + z * z);
        if (dc < bndC) {
          cth = dc > 1e-6 ? -(qx * cC + qy * sC) / dc : 0; sr = dc / starRadius(RsC, tipC, cth); lim = 0.45;
        } else lim = 0.7 * (dc - bndC);
        const gapR = R0 < rHitC - 2.4 ? rHitC - 2.4 - R0 : R0 > r1C + 1 ? R0 - r1C - 1 : 0;
        let dd = gapR;
        if (gapR < 6 && R0 > 1e-6) {
          fS = (r1C - R0) / (r1C - rHitC); fS = fS < 0 ? 0 : fS > 1 ? 1 : fS;
          const x = fS * (COMP_NS - 1), i0 = Math.min(COMP_NS - 2, Math.floor(x)), tq = x - i0, k0 = (5 + i0) * 4, k1 = k0 + 4;
          const dx = CP[k0] + (CP[k1] - CP[k0]) * tq, dy = CP[k0 + 1] + (CP[k1 + 1] - CP[k0 + 1]) * tq;
          wdS = CP[k0 + 2] + (CP[k1 + 2] - CP[k0 + 2]) * tq; arcS = CP[k0 + 3] + (CP[k1 + 3] - CP[k0 + 3]) * tq;
          latS = dx * Pb - dy * Pa;
          if (dx * Pa + dy * Pb > 0.3 * R0) { dd = Math.sqrt(latS * latS + 1.5 * z * z + gapR * gapR); inStream = gapR === 0; } else dd = 99;
        } else dd = 99;
        lim = Math.min(lim, dd < 4 * wdS ? 0.3 : Math.max(0.3, 0.7 * (dd - 4 * wdS)));
        const sx = Pa - hx, sy = Pb - hy;
        lim = Math.min(lim, Math.max(0.3, 0.6 * (Math.sqrt(sx * sx + sy * sy + z * z) - 5)));
      }
      const stepC = hasC ? Math.max(1, Math.floor(lim / (dsr * DPHI))) : 1e9;
      let step;
      const slab = !(az > thr * hh || R0 < rIn - 0.3 || R0 > rOut * 1.15);
      if (!slab) {
        // out of the slab: stride toward it as fast as the path's climb allows
        const need = az > thr * hh ? (az - (thr - 0.6) * hh) / ((dz < 0 ? -dz : dz) + 1e-4) : 0.06;
        step = Math.max(1, Math.min(R0 < rIn - 0.3 ? 6 : 20, Math.floor((0.7 * need) / DPHI), stepC));
      } else {
        // in the slab: the gas here and the path's length over this step (sized to the slab's thickness and the gas's scale)
        const dza = (dz < 0 ? -dz : dz);
        step = Math.max(1, Math.min(14, stepC, Math.round(Math.min((0.55 * hh) / (dza + 0.05 * dsr), (fine * R0) / dsr) / DPHI)));
        if (hasEv && step > 2) {
          // (a flare or the hot spot near: steps short enough to sample it, a quarter of its size)
          const Pa0 = r * pa, Pb0 = r * pb;
          let lim = 1e9;
          if (spot && Math.abs(Pa0 - spot.x) < 2.6 && Math.abs(Pb0 - spot.y) < 2.6 && az < 2.6) lim = 0.22;
          for (let f = 0; f < nfl && lim > 0.3; f++) { const o = f * FL, dxx = Pa0 - FA[o + 2] * FA[o], dyy = Pb0 - FA[o + 2] * FA[o + 1], rad = 3.6 * Math.max(FA[o + 4], FA[o + 5], FA[o + 9] + FA[o + 10]); if (dxx * dxx + dyy * dyy < rad * rad) lim = 0.3; }
          if (lim < 1e8) { const m = Math.max(1, Math.floor(lim / (dsr * DPHI))); if (m < step) step = m; }
        }
      }
      const R = R0 > rIn ? R0 : rIn, ds = dsr * DPHI * step;
      if (hasC) {
        // part two: the light the companion gives over this step
        if (sr < 1.9) {
          const cc = cth > 0 ? cth : 0, irr = 1 + 0.5 * cc * cc, dens = sstep(1.012, 0.955, sr);
          if (dens > 0) {
            // (the star: a ray in it ends at its surface; limb darkening from the angle the ray meets the surface at, the limb redder; the face toward the hole heated)
            const dPa = rp * pa + r * (-c1 * sp + E1 * cp), dPb = rp * pb + r * (-c2 * sp + E2 * cp), dl = Math.sqrt(dPa * dPa + dPb * dPb + dz * dz) || 1;
            const mu = Math.min(1, Math.abs(qx * dPa + qy * dPb + z * dz) / (dc * dl + 1e-9)), limb = 1 - limbC * (1 - mu), e = Math.exp(-25 * dens * ds), lm = limb > 0.05 ? limb : 0.05;
            // (its surface mottled, convection cells: the streaks' texture wrapped on the star by its latitude and longitude in its own frame, which turns with it)
            const tx = -(qx * cC + qy * sC), ty = -qx * sC + qy * cC, mot = 0.78 + 0.44 * pattern(3 * Math.atan2(ty, tx), Math.exp(LNR0 + (Math.atan2(z, Math.hypot(tx, ty)) / Math.PI + 0.5) * (LNR1 - LNR0)));
            const a = trem * (1 - e) * CP[11] * irr * lm * mot;
            C0 += a * CP[8]; C1 += a * CP[9] * Math.pow(lm, 0.3); C2 += a * CP[10] * Math.pow(lm, 0.8);
            trem *= e;
          }
          if (sr > 0.9 && glowC > 0) { const gl = glowC * Math.exp(-(sr > 0.98 ? sr - 0.98 : 0) * RsC / 0.7) * trem * ds * irr; C0 += gl * CP[8]; C1 += gl * CP[9]; C2 += gl * CP[10]; }
        }
        if (inStream) {
          const qq = (latS * latS) / (wdS * wdS) + (z * z) / (0.64 * wdS * wdS);
          if (qq < 12) {
            const knot = 0.5 + 0.5 * Math.cos(2 * Math.PI * (arcS / 6.5 - phC + 0.27 * Math.sin(arcS / 9.3))), clump = 0.45 + knot * knot;
            const amp = CP[13] * (0.55 + 1.0 * Math.pow(fS, 1.4)) * clump * Math.min(1, fS * 18 + 0.15) * sstep(rHitC - 1.6, rHitC, R0); // (it ends in the hot spot: past the edge it fades out)
            let li = Math.round((Math.log((1800 + 10200 * Math.pow(fS, 1.7)) / T_LO) / Math.log(T_HI / T_LO)) * (LUT_N - 1)); li = (li < 0 ? 0 : li > LUT_N - 1 ? LUT_N - 1 : li) * 3;
            const a = trem * amp * Math.exp(-0.5 * qq) * ds;
            C0 += a * lut[li]; C1 += a * lut[li + 1]; C2 += a * lut[li + 2];
          }
        }
        {
          // (the hot spot where the stream strikes the disk's edge: a blob stretched along the rim, white-blue)
          const sx = Pa - hx, sy = Pb - hy, cr = hx / rHitC, sr2 = hy / rHitC, dr = sx * cr + sy * sr2, dtn = -sx * sr2 + sy * cr, qs = (dr * dr) / 0.6 + (dtn * dtn) / 2.2 + (z * z) / 1.0;
          if (qs < 14) {
            const a = trem * spAmp * Math.exp(-0.5 * qs) * ds * 0.5, li = Math.round((Math.log(11000 / T_LO) / Math.log(T_HI / T_LO)) * (LUT_N - 1)) * 3;
            C0 += a * lut[li]; C1 += a * lut[li + 1]; C2 += a * lut[li + 2];
          }
        }
      }
      if (!slab) { j += step; continue; }
      const zz = z / hh, zq = zz * zz, dens = Math.exp(-0.5 * zq) * sstep(rIn - 0.2, rIn + P.edge, R) * (1 - sstep(rOut * P.outer, rOut, R)) ** (P.flares ? 1.6 : 1);
      if (dens > 0.004 || hasEv) {
        const Pa = r * pa, Pb = r * pb;
        // the gas's speed (Keplerian, a static observer's: β = √(1/2(r−1))), its direction n × P, against the light's way out
        const ri = Math.min(RAD_N - 1, ((R - rIn) * 50) | 0) * 6, beta = RD[ri + 1], gam = RD[ri + 2];
        const dPa = rp * pa + r * (-c1 * sp + E1 * cp), dPb = rp * pb + r * (-c2 * sp + E2 * cp), dl = Math.sqrt(dPa * dPa + dPb * dPb + dz * dz) || 1;
        const rr = Math.sqrt(Pa * Pa + Pb * Pb) || 1, cosT = (Pb * dPa - Pa * dPb) / (rr * dl); // (v̂ · k̂: v̂ = (−Pb, Pa)/rr, k̂ = −dP/dφ/dl)
        const g = (1 / (gam * (1 - beta * cosT))) * Math.sqrt(1 - 1 / (r > 1.05 ? r : 1.05)), lg = Math.log(g);
        if (dens > 0.004) {
          // the pattern: streaks and clumps orbiting at Keplerian rates, two copies crossfaded as the shear is let go
          const ang = Math.atan2(Pb, Pa), om = RD[ri] * (P.hr || P.flares ? 1 : sw); // (the new styles turn the way the gas goes, whichever the spin)
          let pv = 0;
          if (wA > 0.03) pv += wA * pattern(ang - om * tA, R);
          if (wA < 0.97) pv += (1 - wA) * pattern(ang - om * tB + 1.7, R);
          if (P.p2) {
            let q2 = 0;
            if (wA > 0.03) q2 += wA * pattern(3 * (ang - om * tA) + 1.3, R * 1.3);
            if (wA < 0.97) q2 += (1 - wA) * pattern(3 * (ang - om * tB + 1.7) + 1.3, R * 1.3);
            pv += P.p2 * (q2 - pv);
          }
          const x = Math.max(0, pv * P.xs - P.xo), clump = pmix < 1 ? 0.9 * (1 - pmix) + pmix * (P.gapC + 2.6 * x * Math.sqrt(x)) : P.gapC + 2.6 * x * Math.sqrt(x);
          const dtau = kap * dens * ds * (0.4 + 0.6 * clump) * (0.3 + 0.7 * RD[ri + 5]), e = Math.exp(-dtau);
          let li = Math.round(((RD[ri + 4] + lg + 0.35 * (pv - 0.5)) / LT) * (LUT_N - 1)); li = (li < 0 ? 0 : li > LUT_N - 1 ? LUT_N - 1 : li) * 3;
          const a = trem * (1 - e) * RD[ri + 3] * clump * Math.exp(beam * lg);
          trem *= e;
          C0 += a * lut[li]; C1 += a * lut[li + 1]; C2 += a * lut[li + 2];
        }
        if (spot) {
          // the hot spot: a soft blob circling near the innermost stable orbit, beamed as the gas is
          const sx = Pa - spot.x, sy = Pb - spot.y, q = (sx * sx + sy * sy) / spot.s2 + (z * z) / spot.z2;
          if (q < 14) {
            let li = Math.round(((spot.tl + lg) / LT) * (LUT_N - 1)); li = (li < 0 ? 0 : li > LUT_N - 1 ? LUT_N - 1 : li) * 3;
            const a = trem * spot.amp * Math.exp(-q) * ds * Math.exp(3 * lg);
            C0 += a * lut[li]; C1 += a * lut[li + 1]; C2 += a * lut[li + 2];
          }
        }
        for (let f = 0; f < nfl; f++) {
          // a plasma flare: a plume (a soft blob that stretches up) or an arch (a loop of plasma standing on the surface), blue-white, beamed
          const o = f * FL, ca = FA[o], sa = FA[o + 1], fx = Pa - FA[o + 2] * ca, fy = Pb - FA[o + 2] * sa, dr = fx * ca + fy * sa, dt = -fx * sa + fy * ca;
          let q;
          if (FA[o + 8] === 0) { const dh = z - FA[o + 3]; q = (dr * dr) / (FA[o + 4] * FA[o + 4]) + (dt * dt) / (FA[o + 5] * FA[o + 5]) + (dh * dh) / (FA[o + 6] * FA[o + 6]); }
          else { const zl = z * FA[o + 11]; if (zl < -0.3) continue; const d = Math.sqrt(dt * dt + zl * zl) - FA[o + 9], w = FA[o + 10]; q = (d * d) / (w * w) + (dr * dr) / (FA[o + 4] * FA[o + 4]); }
          if (q > 12) continue;
          const e = Math.exp(-0.5 * q), a = trem * FA[o + 7] * e * ds * Math.exp(1.5 * lg), w = Math.min(1, e * 1.3);
          C0 += a * (0.28 + 0.5 * w); C1 += a * (0.5 + 0.4 * w); C2 += a;
        }
      }
      j += step;
    }
  }
  out[0] = C0; out[1] = C1; out[2] = C2; out[3] = dead ? 0 : trem * falls;
  return steps;
}

/**
 * The thin photon ring hugging the shadow's edge, which the traced rays (a few turns only) leave too thin to see: its
 * light (a warm white) at impact parameter b, more on the side coming toward us. s: the side, -1..1.
 */
export function photonRing(P, b, s, minW = 0) {
  const x = (b - B_CRIT * 1.03) / Math.max(B_CRIT * (P.ringW || 0.045), minW);
  return P.ring * Math.exp(-x * x) * (0.55 + 0.6 * (s + 1)) * (b >= B_CRIT * 0.99 ? 1 : 0);
}
