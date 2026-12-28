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
import { v3, latLon, toBody, fromBody, solid } from './world3d.js';
import { gfx } from '../render/graphics.js';

const DEG = Math.PI / 180;
const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

let offAsked = null; // (the page's address read once: it was read on every frame's call)
const OFF_ASKED = () => offAsked ?? (offAsked = typeof location !== 'undefined' && /[?&]navgrid=0\b/.test(location.search || ''));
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

/**
 * Inside a giant's air the dome is quiet (owner, 2026-12-28: its long faint lines had taken over the view): fully so below the first height (km over
 * the 1 bar level), as on any other world above the second; giantAirShare. Quiet: only the grid's coarse set (no finer set fading in, no wider sets
 * reaching down the sky), every line gone below AIR_FADE_DEG's first elevation and whole only above its second, AIR_ALPHA of its strength, and
 * (the HUD's part, hud.js gridSky) faded out well before the screen's edges, so no line runs across the HUD's panels.
 */
export const GIANT_AIR_KM = [40, 80];
/** In a giant's air: the elevations (degrees) the dome's lines are gone under and whole over. */
export const AIR_FADE_DEG = [30, 48];
/** In a giant's air: the lines' strength, a share of their own. */
export const AIR_ALPHA = 0.6;
/** How far into a giant's quiet grid a camera h km over its 1 bar level is: 1 deep in its air, 0 over it and on any solid world. */
export const giantAirShare = (body, h) => (!body || body.kind === 'star' || solid(body) ? 0 : 1 - smooth((h - GIANT_AIR_KM[0]) / (GIANT_AIR_KM[1] - GIANT_AIR_KM[0])));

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
/** The sky's lines fade out before the horizon: gone at the first elevation (degrees), whole at the second (and sooner where they crowd: CROWD_PX). */
export const SKY_FADE_DEG = [3, 8];
/** A set of the sky's lines fades out where its lines would stand closer together than these picture pixels (gone, whole). */
export const CROWD_PX = [3, 7];
/** The dome's height over the eye, in grid spacings: neighboring lines stand about 68, 51, 40 and 32 degrees up (a grid overhead); lower down only the wider sets' lines, which crowd later. */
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
 *           point straight overhead, the grid's lines round it, each fading out before the horizon (SKY_FADE_DEG) and where its set's lines crowd
 *           together (CROWD_PX; the wider sets reach lower), focal the view's (picture pixels);
 *   'ball'  the grid on the world's own sphere seen from outside (a giant's cloud tops from above its air), fading toward the limb.
 * share: how much of it (groundShare's complement, giantTopShare); look: { f, cos } to leave out what is far off the view (pieces both of whose ends
 * are more than acos(cos) off f); air: how far into a giant's quiet grid the eye is (giantAirShare, 0..1; the dome only). Pure.
 */
export function skyGrid(body, eye, h, proj, mode = 'dome', share = 1, focal = 230, look = null, air = 0) {
  const out = { segs: [], poles: [] };
  if (!(share > 0.02) || !body || !body.basis) return out;
  const rel = v3.sub(eye, body.c), re = v3.len(rel);
  if (!(re > 0)) return out;
  const up = v3.mul(rel, 1 / re), q = latLon(body, toBody(body, up)), latE = q.lat / DEG, lonE = q.lon / DEG;
  const sp = gridSpacing(body.R, h), kmPerDeg = body.R * DEG, dome = mode !== 'ball';
  const Hd = Math.max(0.05, DOME_K * sp.sKm);
  // (in a giant's air, air 0..1: the dome quiet, giantAirShare; its fade higher up the sky, its lines fainter, only its coarse set)
  const quiet = dome ? Math.max(0, Math.min(1, air || 0)) : 0, fade0 = SKY_FADE_DEG[0] + (AIR_FADE_DEG[0] - SKY_FADE_DEG[0]) * quiet, fade1 = SKY_FADE_DEG[1] + (AIR_FADE_DEG[1] - SKY_FADE_DEG[1]) * quiet;
  share *= 1 - (1 - AIR_ALPHA) * quiet;
  let Rs, thW, alphaAt;
  if (!dome) {
    Rs = body.R;
    if (re <= Rs * 1.0001) return out;
    thW = Math.acos(Rs / re);
    alphaAt = (P) => { const n = v3.norm(v3.sub(P, body.c)), d = v3.sub(eye, P), dl = v3.len(d); return dl > 0 ? smooth((v3.dot(n, d) / dl - 0.05) / 0.3) : 0; };
  } else {
    Rs = re + Hd;
    thW = Math.min(1.2, ((Hd / Math.tan(fade0 * DEG)) / body.R) * 1.05);
    const e0 = fade0 * DEG, e1 = fade1 * DEG, s0 = Math.sin(e0), s1 = Math.sin(e1);
    // (by its elevation, and for a set of lines L degrees apart by how far apart they stand there: the next line up the dome is
    // L km x sin^2(elevation) / the dome's height radians off, gone under CROWD_PX picture pixels)
    alphaAt = (P, L = 0) => {
      const dx = P[0] - eye[0], dy = P[1] - eye[1], dz = P[2] - eye[2], dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (!(dl > 0)) return 0;
      const sn = (dx * up[0] + dy * up[1] + dz * up[2]) / dl;
      if (sn <= s0) return 0;
      let a = sn >= s1 ? 1 : smooth((Math.asin(sn) - e0) / (e1 - e0));
      if (L) a *= smooth(((focal * sn * sn * L * kmPerDeg) / Hd - CROWD_PX[0]) / (CROWD_PX[1] - CROWD_PX[0]));
      return a;
    };
  }
  const thD = thW / DEG;
  // (the world's latitude-longitude frame turned into the scene's once: a point is three sums, no turning each time)
  const [e1, e2, ax] = body.basis, m1 = fromBody(body, e1), m2 = fromBody(body, e2), m3 = fromBody(body, ax), C = body.c;
  const pointAt = (lat, lon, P = [0, 0, 0]) => pointCS(Math.cos(lat * DEG), Math.sin(lat * DEG), Math.cos(lon * DEG), Math.sin(lon * DEG), P);
  const pointCS = (cla, sla, clo, slo, P) => {
    const x = cla * clo * Rs, y = cla * slo * Rs, z = sla * Rs;
    P[0] = C[0] + m1[0] * x + m2[0] * y + m3[0] * z; P[1] = C[1] + m1[1] * x + m2[1] * y + m3[1] * z; P[2] = C[2] + m1[2] * x + m2[2] * y + m3[2] * z;
    return P;
  };
  // (look { f, cos }: the view's forward and the cosine of the widest angle off it worth projecting: a piece with both ends beyond it is not drawn)
  const seen = look ? (P) => { const dx = P[0] - eye[0], dy = P[1] - eye[1], dz = P[2] - eye[2]; return dx * look.f[0] + dy * look.f[1] + dz * look.f[2] >= look.cos * Math.sqrt(dx * dx + dy * dy + dz * dz); } : () => true;
  // a line through n + 1 samples, (lat, lon) = along ? (fixed, fromT(t)) : (fromT(t), fixed), t 0..1, of a set L degrees apart (0: a line alone); dotted keeps every third piece
  let Pa = [0, 0, 0], Pb = [0, 0, 0];
  const run = (along, fixed, fromT, n, kind, w, L = 0, dotted = false) => {
    const k = w * share * GRID_ALPHA[kind], cf = Math.cos(fixed * DEG), sf = Math.sin(fixed * DEG);
    const at = (t, P) => { const v = fromT(t) * DEG, c = Math.cos(v), sv = Math.sin(v); return along ? pointCS(cf, sf, c, sv, P) : pointCS(c, sv, cf, sf, P); };
    let P0 = at(0, Pa), A0 = alphaAt(P0, L), V0 = seen(P0), S0 = A0 > 0 && V0 ? proj(P0) : null;
    for (let i = 1; i <= n; i++) {
      const P1 = at(i / n, P0 === Pa ? Pb : Pa), A1 = alphaAt(P1, L), a = 0.5 * (A0 + A1) * k, V1 = seen(P1), show = a > 0.01 && (V0 || V1);
      const S1 = show || (A1 > 0 && V1) ? proj(P1) : null; // (the screen only where it shows)
      if (show && !S0) S0 = proj(P0);
      if (S0 && S1 && a > 0.01 && (!dotted || (i - 1) % 3 === 0)) out.segs.push({ x0: S0[0], y0: S0[1], x1: S1[0], y1: S1[1], a, kind });
      P0 = P1; S0 = S1; A0 = A1; V0 = V1;
    }
  };
  const lonSpan = (lat, th) => { const c = Math.cos(lat * DEG); return c < 1e-6 ? 180 : Math.min(180, th / c); };
  const polar = (th) => Math.abs(latE) + th >= 89.9;
  const near = (lon) => Math.abs(((lon - lonE + 540) % 360) - 180) <= (polar(thD) ? 180 : lonSpan(latE, thD)) + 1e-9;
  // (the pieces closer together near the eye's own place, where the dome is overhead and a piece spans the most sky; the dome's lines only)
  const g = dome ? (t) => { const u = 2 * t - 1; return u * Math.abs(u); } : (t) => 2 * t - 1;
  const latLine = (lat, kind, w, th = thD, L = 0) => { const dl = lonSpan(lat, th); run(true, lat, (t) => lonE + dl * g(t), kind === 'line' ? 16 : 24, kind, w, L); };
  const lonLine = (lon, kind, w, th = thD, L = 0) => run(false, lon, (t) => Math.max(-90, Math.min(90, latE + th * g(t))), kind === 'anti' ? 72 : kind === 'line' ? 16 : 24, kind, w, L, kind === 'anti');
  const multiple = (x, L) => Math.abs(x / L - Math.round(x / L)) < 1e-6;
  // the sets drawn: from orbit the coarse whole and the fine fading in; on the dome every coarser set too, each line with the fade of the coarsest set it is in, so the
  // wider sets reach lower toward the horizon before they crowd (each line once: a set leaves out the lines of the one above it)
  // (quiet, in a giant's air: the finer set fading in is left out; the wider sets' lines, all gone under the higher fade, look as the coarse set's)
  const ci = GRID_LEVELS.indexOf(sp.coarse), sets = [[sp.fine, sp.k * (1 - quiet), sp.coarse]];
  for (let i = ci; i >= (dome ? 0 : ci); i--) sets.push([GRID_LEVELS[i], 1, i > 0 && dome ? GRID_LEVELS[i - 1] : null]);
  for (const [L, w, coarser] of sets) {
    if (!(w > 0.1) || L === coarser || (L === sp.fine && L === sp.coarse)) continue; // (a set fading in is left out until a tenth in: too faint to see, and the most lines)
    // (how far out this set's lines are worth drawing: on the dome, where they stand far enough apart)
    let th = thD;
    if (dome) {
      const s2 = (CROWD_PX[0] * Hd) / (focal * L * kmPerDeg);
      if (s2 >= 1) continue; // (crowded even overhead)
      th = Math.min(thD, ((Hd / Math.tan(Math.max(fade0 * DEG, Math.asin(Math.sqrt(s2))))) / body.R / DEG) * 1.05);
    }
    // the latitudes in reach (not the poles themselves: they're a point)
    const lo = Math.max(-90, latE - th), hi = Math.min(90, latE + th), i0 = Math.ceil(lo / L - 1e-9), i1 = Math.floor(hi / L + 1e-9);
    if (i1 - i0 < 60) for (let i = i0; i <= i1; i++) {
      const lat = i * L;
      if (Math.abs(lat) >= 90 - 1e-9 || (coarser && multiple(lat, coarser))) continue;
      latLine(lat, 'line', w, th, dome ? L : 0);
    }
    // the meridians in reach, unless they crowd together here (toward a pole); the prime and the 180th are drawn on their own below
    if (dome && L * kmPerDeg * Math.cos(Math.min(89.9, Math.abs(latE)) * DEG) < 0.3 * sp.sKm) continue;
    const dLon = polar(th) ? 180 : lonSpan(latE, th), j0 = Math.ceil((lonE - dLon) / L - 1e-9), j1 = Math.floor((lonE + dLon) / L + 1e-9);
    if (j1 - j0 > 72) continue;
    const seen = new Set();
    for (let j = j0; j <= j1; j++) {
      let lon = ((((j * L) % 360) + 540) % 360) - 180;
      if (lon <= -180 + 1e-9) lon += 360;
      const key = Math.round(lon / L);
      if (seen.has(key)) continue; // (a full turn's window: each once)
      seen.add(key);
      if (multiple(lon, 180) || (coarser && multiple(lon, coarser))) continue;
      lonLine(lon, 'line', w, th, dome ? L : 0);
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
