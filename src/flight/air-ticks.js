// The fence posts inside a giant's air (owner, 2026-12-30: "the fence post lines that we see in gravity cruise would be super useful when inside gas giants. Only they
// would read meters and kilometers"). The gravity drive's distance ticks (hud.js distanceTicks) mark light-seconds; in a giant's air the same posts stream past either
// side marking the distance flown through the air: every 100 m slow, every kilometer, every 10 km, every 100 km fast, the spacing picked by the speed so they pass at a
// pace you can follow and crossfaded as it changes (no popping), every fifth post a taller one labeled with the distance run ("5 KM", "10 KM"). The distance is the
// speed through the air along the nose: the craft's velocity in the giant's turning frame (so its spin fakes nothing) less the wind there (the clouds drift with the
// wind, haze.js, so drifting with it you pass nothing and the posts hold still).
// And a side ladder for the height: ticks every 500 m, 2.5 km or 10 km of altitude over the 1-bar level (picked by the vertical speed, as the posts' spacing is by the
// speed), labeled every second one, passing up or down as you climb or dive, with the
// cloud decks' tops and bases (giant-scale.js deckPressures, atmosphere.js LAYOUTS) as named lines you pass: the layers' scale, read. The setting: both, the posts
// only, or off (kept in the browser; the ship's FUNCTIONS panel switches it). Pure but for that storage: hud.js airTicks draws from these.
import { v3, solid } from './world3d.js';
import { cloudBands, weatherOf, DECKS_V } from './atmosphere.js';
import { deckPressures } from './giant-scale.js';
import { GIANT_AIR_KM, giantAirShare } from './planet-grid.js';

// ── the setting ──
/** 'both' (the posts and the height ladder), 'posts' (the posts only) or 'off'. */
export const AIR_TICKS = ['both', 'posts', 'off'];
export const AIR_TICK_NAMES = { both: 'posts and height', posts: 'posts only', off: 'off' };
const KEY = 'space-wanderer.airTicks';
let mode = 'both';
try { const v = globalThis.localStorage && globalThis.localStorage.getItem(KEY); if (AIR_TICKS.includes(v)) mode = v; } catch { /* the default */ }
export const airTicksMode = () => mode;
export function setAirTicks(v) { mode = AIR_TICKS.includes(v) ? v : 'both'; try { if (globalThis.localStorage) globalThis.localStorage.setItem(KEY, mode); } catch { /* fine */ } return mode; }
/** The next setting round (both, posts, off). */
export const stepAirTicks = () => setAirTicks(AIR_TICKS[(AIR_TICKS.indexOf(mode) + 1) % AIR_TICKS.length]);

// ── the spacing ──
/** The posts' spacings (km): 100 m, 1 km, 10 km, 100 km. */
export const AIR_STEPS = [0.1, 1, 10, 100];
/** How many posts a second a spacing is picked for: at this pace its posts alone are shown. */
export const AIR_PACE = 2;
/** The share of a decade over which one spacing hands over to the next (the rest of it shows one alone). */
export const AIR_BLEND = 0.3;
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
/**
 * The spacings shown at a speed through the air (km/s): [{ km, w }], their weights summing to 1, one alone over most of each decade of speed and two crossfading across
 * AIR_BLEND of it, halfway at AIR_PACE·√10 posts a second of the finer one. A continuous function of the speed, so nothing pops as you speed up or slow down.
 */
export const airSpacing = (kms) => spacingOf(kms, AIR_STEPS, AIR_PACE);
/** The same pick for any ladder of spacings (km, rising) and pace (marks a second): where between two neighbors it falls is by the ratio of the speed's spacing to theirs. */
export function spacingOf(kms, steps, pace) {
  const u = Math.max(1e-12, Math.abs(kms)) / pace, n = steps.length;
  let i = 0;
  while (i < n - 2 && u >= steps[i + 1]) i++;
  const f = Math.max(0, Math.min(1, Math.log(u / steps[i]) / Math.log(steps[i + 1] / steps[i])));
  const w = smooth((f - (0.5 - AIR_BLEND / 2)) / AIR_BLEND);
  return [{ km: steps[i], w: 1 - w }, { km: steps[i + 1], w }].filter((s) => s.w > 0);
}
/** How much of a set of posts shows by how many pass a second: none sitting still, all from 0.4 a second, fading out past 6 to none at 12 (too fast to follow, as the gravity drive's). */
export const paceFade = (pass) => Math.max(0, Math.min(1, Math.abs(pass) / 0.4, (12 - Math.abs(pass)) / 6));
/** The label on a post at a distance (km): "500 M", "1 KM", "1.5 KM", "1,250 KM" (and a minus before the start). */
export function fmtRun(km) {
  const s = km < 0 ? '-' : '', a = Math.abs(km);
  if (a < 0.9995) return `${s}${Math.round(a * 1000)} M`;
  const r = Math.round(a * 10) / 10;
  return `${s}${Number.isInteger(r) ? r.toLocaleString('en-US') : r.toFixed(1)} KM`;
}
/** A spacing's own name, at the inner edge of the posts: "100 M", "1 KM". */
export const fmtStep = (km) => (km < 1 ? `${Math.round(km * 1000)} M` : `${km} KM`);

// ── where and how fast ──
/** Inside a giant's air: { body, alt (km over the 1-bar level), share (0..1: the quiet grid's, planet-grid.js giantAirShare: fading in under 80 km, full under 40) }, or null. */
export function giantAir(scene, c) {
  if (!c || !c.fr || c.fr.kind !== 'spin' || !scene || !scene.byId) return null;
  const body = scene.byId[c.fr.id];
  if (!body || body.kind === 'star' || solid(body) || !c.p) return null;
  const alt = v3.len(c.p) - body.R;
  if (!(alt < GIANT_AIR_KM[1])) return null;
  return { body, alt, share: giantAirShare(body, alt) };
}
/**
 * The speed through the air (km/s) along the nose, and all of it: in the giant's turning frame (the craft's own: c.v, c.f), less the wind there (c.air.wind, the same
 * frame, as airStep left it). On the gravity drive (no air step: c.air is null) its speed along the nose. { along, speed, vert (up through the air: + climbing) }.
 */
export function airVelocity(c) {
  const n = c.p ? v3.norm(c.p) : [0, 0, 1];
  if (c.mode === 'gravity') return { along: c.sc || 0, speed: Math.abs(c.sc || 0), vert: (c.sc || 0) * v3.dot(c.f, n) };
  const w = (c.air && c.air.wind) || [0, 0, 0], rel = v3.sub(c.v || [0, 0, 0], w);
  return { along: v3.dot(rel, c.f), speed: v3.len(rel), vert: v3.dot(rel, n) };
}
const runs = new WeakMap();
/** How long the posts can go undrawn (s) before their run starts again from nothing: out of the air and back in, a new flight through it. */
export const RUN_RESET_S = 4;
/** How long the vertical speed the ladder's spacing is picked by takes to follow (s). */
export const VS_SMOOTH_S = 1.5;
/**
 * The run through the air (km), kept per craft: the speed along the nose over the clock's steps (each at most half a second: a stall doesn't leap it), from 0 where
 * the craft came into the air (or into another giant's). With it the vertical speed through the air, smoothed over VS_SMOOTH_S (the buffeting doesn't flick the
 * height ladder's spacing about). Returns { d, along, speed, vs }.
 */
export function airRun(c, t, bodyId) {
  let R = runs.get(c);
  const v = airVelocity(c);
  if (!R || R.body !== bodyId || !(t - R.t < RUN_RESET_S) || t < R.t) { R = { t, d: 0, body: bodyId, vs: v.vert }; runs.set(c, R); }
  const dt = Math.max(0, Math.min(0.5, t - R.t));
  R.d += v.along * dt; R.t = t;
  R.vs += (v.vert - R.vs) * (1 - Math.exp(-dt / VS_SMOOTH_S));
  return { d: R.d, along: v.along, speed: v.speed, vs: R.vs };
}
/**
 * The posts ahead in a set (spacing km) at a run d: [{ z (ahead, in spacings: 0..N), m (the post's number from the start), major (every fifth), km (its distance) }].
 * The ones just passed (z under 0.01) and those N or more ahead left out.
 */
export function postsAhead(d, km, N) {
  const out = [], m0 = Math.floor(d / km), frac = d / km - m0;
  for (let i = 1; i <= N; i++) {
    const z = i - frac;
    if (z <= 0.01 || z >= N) continue;
    const m = m0 + i;
    out.push({ z, m, major: m % 5 === 0, km: m * km });
  }
  return out;
}

// ── the height ladder ──
/**
 * The ladder's spacings (km between ticks: 500 m, 2.5 km, 10 km), picked by the vertical speed through the air as the posts are by the speed along (spacingOf, crossfaded)
 * at `pace` ticks a second, every `major`-th tick labeled (every 1, 5, 20 km); its reach (km shown above and below you) `span` ticks of the spacing, zooming smoothly
 * between them (the spacings' geometric mean by their weights), so a deck line glides rather than jumps as the scale changes.
 */
export const LADDER = { steps: [0.5, 2.5, 10], pace: 0.25, major: 2, span: 6 };
const DECK_NAMES = { ammonia: 'AMMONIA', nh4sh: 'NH4SH', water: 'WATER' };
const deckCache = new Map();
/** A giant's deck lines: [{ km (over the 1-bar level), name ("AMMONIA TOP"), deck, edge ('top' | 'base') }], top down, from its cloud layers (the newest layout). */
export function deckLines(body) {
  const W = weatherOf(body), g = body.g || 24, key = `${W.id}:${W.referenceTempK}:${g}`;
  let L = deckCache.get(key);
  if (L) return L;
  const { decks } = deckPressures(cloudBands(W, g, DECKS_V), W, g);
  L = [];
  for (const d of decks) { L.push({ km: d.top, name: `${DECK_NAMES[d.name] || d.name.toUpperCase()} TOP`, deck: d.name, edge: 'top' }); L.push({ km: d.base, name: `${DECK_NAMES[d.name] || d.name.toUpperCase()} BASE`, deck: d.name, edge: 'base' }); }
  L.sort((a, b) => b.km - a.km);
  if (deckCache.size > 16) deckCache.delete(deckCache.keys().next().value);
  deckCache.set(key, L);
  return L;
}
/**
 * The ladder at a height (km) and vertical speed (km/s): { reach (km), sets: [{ km (spacing), w (weight), ticks: [{ km, off (km above you: + up), major, label }] }]
 * (the ticks within reach, labeled every LADDER.major: "0 KM" the 1-bar level, "-13 KM"), decks: the deck lines in reach [{ ...line, off }] }.
 */
export function ladderAt(body, alt, vs = 0, o = LADDER) {
  const picked = spacingOf(vs, o.steps, o.pace), reach = o.span * 10 ** picked.reduce((a, s) => a + s.w * Math.log10(s.km), 0);
  const sets = picked.map(({ km: tick, w }) => {
    const ticks = [], lo = Math.ceil((alt - reach) / tick), hi = Math.floor((alt + reach) / tick);
    for (let i = lo; i <= hi; i++) {
      const km = i * tick, major = Math.abs(i % o.major) === 0, r = Math.round(km * 10) / 10;
      ticks.push({ km, off: km - alt, major, label: major ? `${Number.isInteger(r) ? r : r.toFixed(1)} KM` : null });
    }
    return { km: tick, w, ticks };
  });
  const decks = deckLines(body).filter((l) => Math.abs(l.km - alt) <= reach).map((l) => ({ ...l, off: l.km - alt }));
  return { reach, sets, decks };
}

// ── what the last frame drew, for the shot tools ──
let last = null;
export const noteAirTicks = (s) => { last = s; };
export const lastAirTicks = () => last;
