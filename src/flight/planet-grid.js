// The navigational grid of a world (owner, 2026-12-28): its real latitude and longitude lines, the prime meridian (amber,
// solid) and the 180th (blue, dotted) told apart from the rest (the HUD's green), and a marker at each pole. Two places
// draw it, by the same spacing and colors (docs/planet-grid/README.md):
//   - ON THE GROUND (the card alone, gpu-grid.js): the lines laid on what the frame holds of a rocky world (its ground, its
//     sea, its ball from orbit), clear from high up, fading as you come down, gone near the ground;
//   - IN THE SKY (the HUD, hud.js gridSky, both renderers): from the air the same grid projected up from the surface onto
//     a dome over you, your own latitude and longitude crossing straight overhead, every line fading out before it
//     reaches the horizon; and over a gas giant (no ground) the lines on its cloud tops from above its air.
// The two cross-fade by the height over the ground (groundShare), so a line never shows twice. Pure (world3d.js's math),
// apart from the setting (NAV GRID on the VIDEO screen, src/render/graphics.js).
import { v3, latLon, atLatLon, toBody, fromBody, solid } from './world3d.js';
import { gfx } from '../render/graphics.js';

const DEG = Math.PI / 180;
const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

const OFF_ASKED = () => typeof location !== 'undefined' && /[?&]navgrid=0\b/.test(location.search || '');
/** Whether the grid is wanted (the NAV GRID setting, on unless switched off; ?navgrid=0 turns it off for a comparison). */
export const gridOn = () => gfx('navGrid') !== false && !OFF_ASKED();

/** The spacings the grid steps through (degrees), coarsest first; each divides the one before it, so a finer set holds every coarser line. */
export const GRID_LEVELS = [30, 10, 5, 1, 0.5, 0.1, 0.05, 0.01, 0.005, 0.001];
/** The lines' spacing on the ground for a height (km): this many times the height (two lines or so under the view's middle third). */
export const GRID_PER_KM = 2.2;
/** The least spacing on the ground (km): low down the lines stop getting finer. */
export const GRID_MIN_KM = 0.25;

/**
 * The grid's spacing over a world of radius R (km) at a height h (km over the ground): { s (the wanted spacing, degrees), sKm (the same on the
 * ground), coarse, fine (two of GRID_LEVELS: coarse >= s > fine), k (0..1: how far the fine set has faded in; 1 as s reaches fine, where it
 * becomes the next coarse set at 0, so the step is seamless) }.
 */
export function gridSpacing(R, h) {
  const kmPerDeg = R * DEG;
  let s = Math.max(GRID_MIN_KM, GRID_PER_KM * Math.max(0, h)) / kmPerDeg;
  s = Math.max(GRID_LEVELS[GRID_LEVELS.length - 1], Math.min(GRID_LEVELS[0], s));
  let i = 0;
  while (i + 1 < GRID_LEVELS.length && GRID_LEVELS[i + 1] >= s) i++;
  const coarse = GRID_LEVELS[i], fine = GRID_LEVELS[Math.min(i + 1, GRID_LEVELS.length - 1)];
  const k = fine < coarse ? smooth(Math.log(coarse / s) / Math.log(coarse / fine)) : 0;
  return { s, sKm: s * kmPerDeg, coarse, fine, k };
}

/** Heights (km over the ground) between which a rocky world's grid moves from the sky (below) to the ground (above): groundShare. */
export const GRID_BLEND_KM = [3, 25];
/** Over a gas giant (km over its 1 bar level), between which the grid moves from the dome over you (in its air) to its cloud tops seen from above. */
export const GIANT_BLEND_KM = [150, 500];
/** How much of a rocky world's grid is on its ground (the rest in the sky) at a height h (km): 0 low down, 1 high up. */
export const groundShare = (h) => smooth((h - GRID_BLEND_KM[0]) / (GRID_BLEND_KM[1] - GRID_BLEND_KM[0]));
/** Over a giant, how much is on its cloud tops (the rest on the dome). */
export const giantTopShare = (h) => smooth((h - GIANT_BLEND_KM[0]) / (GIANT_BLEND_KM[1] - GIANT_BLEND_KM[0]));

/** Colors (the HUD's green; the prime meridian amber; the 180th blue) and how strongly each is drawn (fainter than the pitch ladder's rungs, 0.4). */
export const GRID_COLORS = { line: [150, 240, 190], own: [150, 240, 190], prime: [255, 190, 90], anti: [120, 170, 255], pole: [150, 240, 190] };
export const GRID_ALPHA = { line: 0.26, own: 0.34, prime: 0.38, anti: 0.36, pole: 0.5 };
/** The sky's lines fade out before the horizon: gone at the first elevation (degrees), whole at the second. */
export const SKY_FADE_DEG = [12, 26];
/** The dome's height over the eye, in grid spacings: neighboring lines stand about 68, 51, 40 and 32 degrees up (a grid overhead), and below 12 degrees, where the lines would crowd closer than a few pixels, none. */
export const DOME_K = 2.5;

/** The world whose grid is on the ground for a camera at p (km): the nearest rocky one within its coordinates' range (two radii up), or null. */
export function groundGridBody(scene, p) {
  let best = null, bd = Infinity;
  for (const b of scene.bodies) {
    if (b.kind === 'star') continue;
    const d = v3.len(v3.sub(p, b.c)) - b.R;
    if (d < bd) { bd = d; best = b; }
  }
  return best && solid(best) && bd < best.R * 2 ? { body: best, alt: bd } : null;
}

/**
 * The grid in the sky: what the HUD draws for a camera at eye (km, the scene's frame) over body, h km over its ground (or a giant's 1 bar
 * level), each point projected by proj(P) ([x, y] on the screen, or null behind the eye). Returns { segs: [{ x0, y0, x1, y1, a, kind }],
 * poles: [{ x, y, a, label }] }, a already times the share asked for. Modes:
 *   'dome'  the grid projected up onto a sphere DOME_K spacings over the eye (inside it): your own latitude and longitude ('own') through the
 *           point straight overhead, the grid's lines round it, each fading out by its elevation before the horizon (SKY_FADE_DEG);
 *   'ball'  the grid on the world's own sphere seen from outside (a giant's cloud tops from above its air), fading toward the limb.
 * share: how much of it (groundShare's complement, giantTopShare). Pure.
 */
export function skyGrid(body, eye, h, proj, mode = 'dome', share = 1) {
  const out = { segs: [], poles: [] };
  if (!(share > 0.02) || !body || !body.basis) return out;
  const rel = v3.sub(eye, body.c), re = v3.len(rel);
  if (!(re > 0)) return out;
  const up = v3.mul(rel, 1 / re), q = latLon(body, toBody(body, up)), latE = q.lat / DEG, lonE = q.lon / DEG;
  const sp = gridSpacing(body.R, h), kmPerDeg = body.R * DEG;
  let Rs, thW, alphaAt;
  if (mode === 'ball') {
    Rs = body.R;
    if (re <= Rs * 1.0001) return out;
    thW = Math.acos(Rs / re);
    alphaAt = (P) => { const n = v3.norm(v3.sub(P, body.c)), d = v3.sub(eye, P), dl = v3.len(d); return dl > 0 ? smooth((v3.dot(n, d) / dl - 0.05) / 0.3) : 0; };
  } else {
    const Hd = Math.max(0.05, DOME_K * sp.sKm);
    Rs = re + Hd;
    thW = Math.min(1.2, ((Hd / Math.tan(SKY_FADE_DEG[0] * DEG)) / body.R) * 1.05);
    const e0 = SKY_FADE_DEG[0] * DEG, e1 = SKY_FADE_DEG[1] * DEG;
    alphaAt = (P) => { const d = v3.sub(P, eye), dl = v3.len(d); return dl > 0 ? smooth((Math.asin(Math.max(-1, Math.min(1, v3.dot(d, up) / dl))) - e0) / (e1 - e0)) : 0; };
  }
  const thD = thW / DEG;
  const pointAt = (lat, lon) => v3.add(body.c, v3.mul(fromBody(body, atLatLon(body, lat * DEG, lon * DEG)), Rs));
  // a line through the samples (lat, lon) of `at(t)`, t 0..1, n pieces; dotted keeps every third piece
  const run = (at, n, kind, w, dotted = false) => {
    let P0 = pointAt(...at(0)), S0 = proj(P0), A0 = alphaAt(P0);
    for (let i = 1; i <= n; i++) {
      const P1 = pointAt(...at(i / n)), S1 = proj(P1), A1 = alphaAt(P1);
      const a = 0.5 * (A0 + A1) * w * share * GRID_ALPHA[kind];
      if (S0 && S1 && a > 0.01 && (!dotted || (i - 1) % 3 === 0)) out.segs.push({ x0: S0[0], y0: S0[1], x1: S1[0], y1: S1[1], a, kind });
      P0 = P1; S0 = S1; A0 = A1;
    }
  };
  const latLo = Math.max(-90, latE - thD), latHi = Math.min(90, latE + thD);
  const lonSpan = (lat) => { const c = Math.cos(lat * DEG); return c < 1e-6 ? 180 : Math.min(180, thD / c); };
  const polar = Math.abs(latE) + thD >= 89.9, dLonE = polar ? 180 : lonSpan(latE);
  const near = (lon) => Math.abs(((lon - lonE + 540) % 360) - 180) <= dLonE + 1e-9;
  // (the pieces closer together near the eye's own place, where the dome is overhead and a piece spans the most sky; the dome's lines only)
  const g = mode === 'dome' ? (t) => { const u = 2 * t - 1; return u * Math.abs(u); } : (t) => 2 * t - 1;
  const latLine = (lat, kind, w) => { const dl = lonSpan(lat); run((t) => [lat, lonE + dl * g(t)], 24, kind, w); };
  const lonLine = (lon, kind, w) => run((t) => [Math.max(-90, Math.min(90, latE + thD * g(t))), lon], kind === 'anti' ? 72 : 24, kind, w, kind === 'anti');
  const multiple = (x, L) => Math.abs(x / L - Math.round(x / L)) < 1e-6;
  for (const [L, w, coarser] of [[sp.coarse, 1, null], [sp.fine, sp.k, sp.coarse]]) {
    if (!(w > 0.02) || L === coarser) continue;
    // the latitudes in reach (not the poles themselves: they're a point)
    const i0 = Math.ceil(latLo / L - 1e-9), i1 = Math.floor(latHi / L + 1e-9);
    if (i1 - i0 < 60) for (let i = i0; i <= i1; i++) {
      const lat = i * L;
      if (Math.abs(lat) >= 90 - 1e-9 || (coarser && multiple(lat, coarser))) continue;
      latLine(lat, 'line', w);
    }
    // the meridians in reach, unless they crowd together here (toward a pole); the prime and the 180th are drawn on their own below
    if (L * kmPerDeg * Math.cos(Math.min(89.9, Math.abs(latE)) * DEG) < 0.3 * sp.sKm && mode === 'dome') continue;
    const j0 = Math.ceil((lonE - dLonE) / L - 1e-9), j1 = Math.floor((lonE + dLonE) / L + 1e-9);
    if (j1 - j0 > 72) continue;
    const seen = new Set();
    for (let j = j0; j <= j1; j++) {
      let lon = ((((j * L) % 360) + 540) % 360) - 180;
      if (lon <= -180 + 1e-9) lon += 360;
      const key = Math.round(lon / L);
      if (seen.has(key)) continue; // (a full turn's window: each once)
      seen.add(key);
      if (multiple(lon, 180) || (coarser && multiple(lon, coarser))) continue;
      lonLine(lon, 'line', w);
    }
  }
  if (near(0)) lonLine(0, 'prime', 1);
  if (near(180)) lonLine(180, 'anti', 1);
  // your own latitude and longitude, crossing straight overhead (the dome only)
  if (mode === 'dome') { latLine(latE, 'own', 1); lonLine(lonE, 'own', 1); }
  for (const s of [1, -1]) {
    if (Math.abs(s * 90 - latE) > thD) continue;
    const P = pointAt(s * 90, 0), S = proj(P), a = alphaAt(P) * share * GRID_ALPHA.pole;
    if (S && a > 0.01) out.poles.push({ x: S[0], y: S[1], a, label: s > 0 ? 'N' : 'S' });
  }
  return out;
}

/**
 * What the HUD's grid is for a camera at eye over the world of the pitch ladder (hz.body), h km over its ground: the shares of each mode,
 * { dome, ball } (0..1). A rocky world's dome gives way to its ground grid (the card's) as you climb; a giant's to its cloud tops.
 */
export function skyShares(body, h) {
  if (!body || body.kind === 'star') return { dome: 0, ball: 0 };
  if (solid(body)) return { dome: 1 - groundShare(h), ball: 0 };
  const t = giantTopShare(h);
  return { dome: 1 - t, ball: t };
}
