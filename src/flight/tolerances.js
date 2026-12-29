// The galaxy map's pocket fill as a DISPLAY row, so it can be tried in the game: POCKET FILL (the closing size, ly: an opening, a tunnel or a gap
// narrower than it is shut; render/bubblefill.js, ?bubbleclose=), the filled pockets the territory haze takes. A slider stepped by left and right like
// the stems' radius, with an OFF stop (no closing), kept with the record (profile.galFill). The address's ?bubbleclose= still wins over the row.
// (The BUBBLE JOIN and BUBBLE SMOOTHING rows went with the bubble view, the glass spheres they shaped: docs/DECISIONS.md, 2026-12-29.)
import { setBubbleClose, bubbleClose, bubbleCloseFrom, BUBBLE_CLOSE } from '../render/bubblefill.js';

const range = (a, b, d) => { const o = []; for (let v = a; v <= b + 1e-9; v += d) o.push(Math.round(v * 10) / 10); return o; };
/** The stops (ly), OFF (0) first: the closing size 0.4 to 3 in 0.2 ly steps. */
export const FILL_STOPS = [0, ...range(0.4, 3, 0.2)];
export const FILL_ROW = { id: 'galFill', label: 'Pocket fill', kind: 'slider', group: 'VIEW' };

const nearest = (stops, v, dflt) => (typeof v !== 'number' || !Number.isFinite(v) ? dflt : stops.reduce((b, s) => (Math.abs(s - v) < Math.abs(b - v) ? s : b), stops[0]));
/** A kept value as one of the stops (the nearest; the default when it isn't a number). */
export const fillOf = (v) => nearest(FILL_STOPS, v, BUBBLE_CLOSE);
const stepIn = (stops, of, v, dir) => stops[Math.max(0, Math.min(stops.length - 1, stops.indexOf(of(v)) + dir))];
export const stepFill = (v, dir) => stepIn(FILL_STOPS, fillOf, v, dir);
/** The stop a fraction (0..1) along the slider's track is, and the knob's fraction for a value. */
const atIn = (stops, k) => stops[Math.max(0, Math.min(stops.length - 1, Math.round(k * (stops.length - 1))))];
export const fillAt = (k) => atIn(FILL_STOPS, k);
export const fillFrac = (v) => FILL_STOPS.indexOf(fillOf(v)) / (FILL_STOPS.length - 1);
const words = (x) => (x === 0 ? 'off' : `${x} ly`);

let lockClose = false;
/** The address's override (?bubbleclose=): while a valid one is present it wins, and the row does not move the value. */
export function lockFromAddress(search) { lockClose = bubbleCloseFrom(search) != null; }
/** What the row shows: the value in force (the address's when it wins). */
export const fillText = (v) => words(lockClose ? bubbleClose() : fillOf(v));
/** Put the record's value in force (every frame the map is up: cheap; the haze's picture is keyed by it, so a change is redrawn and refilled at once). */
export function applyTolerances(profile) {
  if (!lockClose) setBubbleClose(fillOf(profile.galFill));
}
/** Whether a row is this one. */
export const isToleranceRow = (r) => r === FILL_ROW;
