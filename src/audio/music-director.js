// The music director: which piece of music the game plays for the situation you are in. Pure (no audio, no clock of
// its own): FlightAudio asks it each frame (`step(dt, situation)`) and plays what it names, crossfading; the tests
// drive it with made-up frames.
//
//   combat, station, a site's silence   the generative moods in flightsound.js (as they always were), the fallback too
//   on a planet's surface (on foot, rover)   Nightward
//   mining laser working (and a few seconds after)   Ore Run (improved); in a ring or a belt: Ring Harvest
//   ordinary open space   a rotation of Unbounded, Far Horizon and Cosmic Sirens, Sirens favored far from any body
//
// Brief changes do not flip the music: a situation must hold for an ENTER time before it takes over (a 2 s mining
// burst never does), a track plays at least MIN_HOLD_S before another may replace it (a fight, a station or a site's
// silence excepted on the way in), and leaving mining, the surface or deep space lags by a tail.

/** The track ids (the keys of levels.js's TRACKS and the audio test page's entries). */
export const TRACK = Object.freeze({
  unbounded: 'score-cosmic', // the original Unbounded; the "improved" one is not used
  horizon: 'score-horizon',
  sirens: 'sirens',
  planet: 'score-planet',
  ore: 'improved-score-mining',
  rings: 'score-mining-rings',
});
/** The open-space rotation, in the order they are shuffled from. */
export const EXPLORE_POOL = Object.freeze([TRACK.unbounded, TRACK.horizon, TRACK.sirens]);
/** Every id the director can choose besides the generative moods. */
export const DIRECTED_IDS = Object.freeze(Object.values(TRACK));

/** How long each open-space track plays before the next (s): its loop, or 4 minutes for the two that drift without one (Sirens' loop is 3 min 15 s). */
export const PLAY_S = Object.freeze({ [TRACK.unbounded]: 240, [TRACK.horizon]: 240, [TRACK.sirens]: 195 });
export const CROSSFADE_S = 3; // (2 to 4 s)
export const MIN_HOLD_S = 12; // a track or mood plays at least this long before something else replaces it (but a fight, a station or a site's silence cuts in)
export const MINE_ENTER_S = 3; // the laser must work this long, in one run (gaps under MINE_GAP_S are one run), before Ore Run takes over
export const MINE_GAP_S = 1;
export const MINE_TAIL_S = 8; // and Ore Run holds this long after the laser stops
export const SURFACE_ENTER_S = 2; // on foot or in the rover this long before Nightward
export const SURFACE_TAIL_S = 6; // and it holds this long after you climb aboard
export const DEEP_KM = 400000; // farther than this from the nearest world's surface (or in gravitational cruise) is deep space...
export const DEEP_LEAVE_KM = 280000; // ...until you are nearer than this
export const DEEP_ENTER_S = 10; // and it must hold this long to count (gravity drive passing by a world does not)
export const DEEP_TAIL_S = 20;

/** A small seeded random (mulberry32): the rotation's order. */
function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** The pool in a seeded order (so the game does not always begin with the same track). */
export function rotationOrder(seed, pool = EXPLORE_POOL) {
  const r = rng(seed), a = pool.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * The situation of a frame: { mood: 'explore' | 'combat' | 'station' | null (flightsound's mood; null is a site's silence),
 * surface (on foot or in the rover on a world), mining (the mining laser is working), ring (in a ring or an asteroid belt),
 * deep (km to the nearest world's surface), gravity drive }.
 * The choice: { kind: 'mood', mood } | { kind: 'track', id } | { kind: 'none' }.
 */
export class MusicDirector {
  constructor({ seed = 1 } = {}) {
    this.order = rotationOrder(seed);
    this.t = 0;
    this.choice = { kind: 'none' };
    this.since = -Infinity; // when it began
    this.exploreId = null; // the open-space track playing or last played
    this.mineOn = 0; this.mineRun = -Infinity; this.mineLast = -Infinity;
    this.surfLast = -Infinity; this.surfRun = -Infinity;
    this.deepRun = -Infinity; this.deepLast = -Infinity; this.deepNow = false;
    this.heldMine = this.heldSurface = this.heldDeep = false; this.lastNonSirens = null; this.deepHandled = false;
  }

  /** Every signal's timers, from this frame's situation. */
  #signals(s) {
    const t = this.t;
    // mining: a run of the laser (small gaps allowed) long enough, held a tail after
    if (s.mining) { if (t - this.mineLast > MINE_GAP_S) this.mineRun = t; this.mineLast = t; }
    const mining = s.mining ? t - this.mineRun >= MINE_ENTER_S - 1e-9 : this.heldMine && t - this.mineLast <= MINE_TAIL_S;
    this.heldMine = mining;
    // the surface
    if (s.surface) { if (t - this.surfLast > 0.5) this.surfRun = t; this.surfLast = t; }
    const surface = s.surface ? t - this.surfRun >= SURFACE_ENTER_S - 1e-9 : (this.heldSurface && t - this.surfLast <= SURFACE_TAIL_S);
    this.heldSurface = surface;
    // deep space: far from any world (with a gap of hysteresis) or in gravitational cruise, for long enough, held a tail
    const far = !!s.gravityDrive || (s.deep != null && s.deep > (this.deepNow ? DEEP_LEAVE_KM : DEEP_KM));
    this.deepNow = far;
    if (far) { if (t - this.deepLast > 0.5) this.deepRun = t; this.deepLast = t; }
    const deep = far ? t - this.deepRun >= DEEP_ENTER_S - 1e-9 : (this.heldDeep && t - this.deepLast <= DEEP_TAIL_S);
    this.heldDeep = deep;
    return { mining, surface, deep };
  }

  /** The open-space track after `prev` (null: the first); in deep space Sirens comes every other time. */
  nextExplore(prev, deep) {
    const o = this.order, sir = TRACK.sirens;
    if (prev == null) return deep ? sir : o[0];
    if (deep) { if (prev !== sir) return sir; const rest = o.filter((id) => id !== sir), i = rest.indexOf(this.lastNonSirens); return rest[(i + 1) % rest.length]; }
    return o[(o.indexOf(prev) + 1) % o.length];
  }

  #want(s, sig) {
    if (s.mood === 'combat' || s.mood === 'station') return { kind: 'mood', mood: s.mood };
    if (s.mood === null) return { kind: 'none' };
    if (sig.mining) return { kind: 'track', id: s.ring ? TRACK.rings : TRACK.ore };
    if (sig.surface) return { kind: 'track', id: TRACK.planet };
    // ordinary exploring: the rotation's track, until its time is up (or Sirens, once deep space is confirmed)
    const cur = this.choice, id = cur.kind === 'track' && EXPLORE_POOL.includes(cur.id) ? cur.id : null;
    if (id) {
      const done = this.t - this.since >= PLAY_S[id];
      if (done || (sig.deep && !this.deepHandled && id !== TRACK.sirens)) return { kind: 'track', id: this.nextExplore(id, sig.deep) };
      return cur;
    }
    // (coming from a fight, a station, the surface or the mining: on with the rotation, past the track last played)
    return { kind: 'track', id: this.nextExplore(this.exploreId, sig.deep) };
  }

  /** One frame (dt s). Returns the choice (the same object while it holds). */
  step(dt, s) {
    this.t += Math.max(0, dt || 0);
    const sig = this.#signals(s);
    if (!sig.deep) this.deepHandled = false;
    const want = this.#want(s, sig), cur = this.choice;
    const same = want.kind === cur.kind && want.id === cur.id && want.mood === cur.mood;
    if (same) return cur;
    // a fight, a station, a site's silence cut in at once; everything else waits out the hold
    const cutIn = want.kind !== 'track', held = this.t - this.since < MIN_HOLD_S;
    if (cur.kind !== 'none' && held && !cutIn) return cur;
    this.choice = want; this.since = this.t;
    if (want.id === TRACK.sirens && sig.deep) this.deepHandled = true; // (arriving in deep space moves a track on to Sirens once; the rotation then plays out)
    if (want.kind === 'track' && EXPLORE_POOL.includes(want.id)) { this.exploreId = want.id; if (want.id !== TRACK.sirens) this.lastNonSirens = want.id; }
    return want;
  }
}
