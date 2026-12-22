// The clocks the graphics card is given. Mission time is about 958,000,000 s in a career, where a float32 steps by 64 s: sent raw, every time-driven
// effect on the card stood still and then jumped. So each use is reduced here, on the processor, in float64, to what its shader needs, and sent small.
// One period does not serve them all; each is chosen so its wrap is invisible (mostly a whole number of the effect's own repeats, so there is no seam).
// Pure: no card, no picture, so Node can test it.
import { BLACKWATER } from './coast.js';
import { STORM_LOOK } from './gpu-storm.js';

export const TAU = Math.PI * 2;
/** v in [0, m), for negative v too. */
export const wrap = (v, m) => ((v % m) + m) % m;

/** The sea's noise table (sea-draw.js DETAIL_N) repeats every this many cells: an offset into it kept in [0, 256) is the same noise as the whole offset. */
export const DETAIL_PERIOD = 256;

/**
 * fade2G's clock (the foam's lace, the shore's wash, the reef's surf) is rate * mt, and its noise is moved 17.3 cells each whole step of it: after 2560 steps the move is 44,288
 * cells, 173 whole tables, so wrapping the clock there has no seam (at 0.25, 0.12 and 0.2 a second: every 10,240 s, 21,333 s and 12,800 s).
 */
export const FOAM_WRAP = 2560;
export const FOAM_RATE = { lace: 0.25, wash: 0.12, surf: 0.2 };
export const foamClock = (mt, rate) => wrap(mt * rate, FOAM_WRAP);
/** The wash's own swing, sin(... - mt): a turn. */
export const washPhase = (mt) => wrap(mt, TAU);

/** The wind's streaks and spume: the noise cells the water has drifted along the wind (drift m, at the noise's cells a meter), within one table. */
export const STREAK_SCALE = 0.035, SPUME_SCALE = 0.012;
export const driftOffset = (drift, scale) => wrap(drift * scale, DETAIL_PERIOD);

/**
 * The rain's curtains drift STORM_LOOK.windDrift m/s downwind: the two octaves' noise offsets (the second is read 3.1 times finer, so it has its own), each within one table: no seam.
 * [x1, y1, x2, y2] in noise cells, added to the still point's cells.
 */
export const RAIN_FINE = 3.1;
export function rainOffsets(mt) {
  const d = mt * STORM_LOOK.windDrift / STORM_LOOK.rainCell, x = -Math.cos(BLACKWATER.dir) * d, y = -Math.sin(BLACKWATER.dir) * d;
  return [wrap(x, DETAIL_PERIOD), wrap(y, DETAIL_PERIOD), wrap(x * RAIN_FINE, DETAIL_PERIOD), wrap(y * RAIN_FINE, DETAIL_PERIOD)];
}

/**
 * The bolt's jag is noise at the stroke's number times 3.7, 1.3, 7.1 and 2.9 cells: 2560 strokes move every one of them by whole tables, so the number within 2560 draws the very same bolt.
 */
export const BOLT_WRAP = 2560;
export const boltStroke = (n) => wrap(n, BOLT_WRAP);

/**
 * The card's cloud lightning (gpu-cloud-wx-glsl.js wxFlash): each tower flashes every P s, 5 to 14, its own. The shader takes P to a whole number of flashes in this long, so the
 * clock's wrap (hourly) has no seam for any tower.
 */
export const FLASH_WRAP = 3600;
export const flashClock = (mt) => wrap(mt, FLASH_WRAP);

/** A giant's air (gpu-air-glsl.js): its noise tiles every 32 cells, and is read at the drift S.tw (times 1 and 0.6) and the boil S.boil (times 1 and 2.2): 160 is whole tiles of all four. */
export const AIR_WRAP = 160;
export const airPhase = (v) => wrap(v, AIR_WRAP);

// The city's clocks (session time, not the mission's: it too grows past what a float32 holds finely, in a long save).
/** The signs' blink, fract(t * 0.7): 1000 s is 700 whole blinks. */
export const signClock = (t) => wrap(t, 1000);
/** The banners' sway, sin(2.1 t) and sin(5.3 t): 20 pi s is 21 and 53 whole turns. */
export const swayClock = (t) => wrap(t, 10 * TAU);

/** The effects' flicker ticks (whole numbers into a hash): kept below what a float32 holds exactly; the flicker is random, so the wrap does not show. */
export const tickClock = (t, rate, m = 1 << 24) => wrap(Math.floor(t * rate), m);
