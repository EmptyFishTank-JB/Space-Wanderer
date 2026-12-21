// How often the Beetle's aft camera picture is drawn (src/ui/pilot.js rearView): a second render of the world from the rover's tail, by the processor, into a picture 80 by 45. Every 0.1 s, unless
// drawing it takes more than 6 ms: a feed that costs more than a tenth of the frames' time over its interval is drawn less often, to every 0.5 s at the slowest, so its share of each frame stays small
// on a slow processor or in a busy view. Pure.

/** Seconds between two draws of the feed, given what the last draws took (ms, smoothed). */
export const feedEvery = (costMs) => Math.min(0.5, Math.max(0.1, (costMs || 0) / 1000 / 0.06));

/** The smoothed cost after a draw that took ms (the first draw's own, then a third of each new one). */
export const feedCost = (was, ms) => (was ? was * 0.7 + ms * 0.3 : ms);
