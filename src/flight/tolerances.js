// The galaxy map's two bubble tolerances as DISPLAY rows, so they can be tried in the game: POCKET FILL (the closing size, ly: an opening, a tunnel or a
// gap narrower than it is shut; render/bubblefill.js, ?bubbleclose=) and BUBBLE JOIN (the smooth-union blend, ly: one faction's overlapping bubbles
// within it merge smoothly; render/bubbles3d.js, ?bubblesmooth=). Both are sliders stepped by left and right like the stems' radius, each with an OFF stop
// (no closing; hard seams), kept with the record (profile.galFill, profile.galJoin). The address's ?bubbleclose= and ?bubblesmooth= still win over the rows.
import { setBubbleClose, bubbleClose, bubbleCloseFrom, BUBBLE_CLOSE } from '../render/bubblefill.js';
import { setBubbleSmooth, bubbleSmooth, bubbleSmoothFrom, BUBBLE_SMOOTH } from '../render/bubbles3d.js';

const range = (a, b, d) => { const o = []; for (let v = a; v <= b + 1e-9; v += d) o.push(Math.round(v * 10) / 10); return o; };
/** The stops (ly), OFF (0) first: the closing size 0.4 to 3 in 0.2 ly steps, the join 0.5 to 5 in 0.5 ly steps. */
export const FILL_STOPS = [0, ...range(0.4, 3, 0.2)];
export const JOIN_STOPS = [0, ...range(0.5, 5, 0.5)];
export const FILL_ROW = { id: 'galFill', label: 'Pocket fill', kind: 'slider', group: 'VIEW' };
export const JOIN_ROW = { id: 'galJoin', label: 'Bubble join', kind: 'slider', group: 'VIEW' };

const nearest = (stops, v, dflt) => (typeof v !== 'number' || !Number.isFinite(v) ? dflt : stops.reduce((b, s) => (Math.abs(s - v) < Math.abs(b - v) ? s : b), stops[0]));
/** A kept value as one of the stops (the nearest; the default when it isn't a number). */
export const fillOf = (v) => nearest(FILL_STOPS, v, BUBBLE_CLOSE);
export const joinOf = (v) => nearest(JOIN_STOPS, v, BUBBLE_SMOOTH);
const stepIn = (stops, of, v, dir) => stops[Math.max(0, Math.min(stops.length - 1, stops.indexOf(of(v)) + dir))];
export const stepFill = (v, dir) => stepIn(FILL_STOPS, fillOf, v, dir);
export const stepJoin = (v, dir) => stepIn(JOIN_STOPS, joinOf, v, dir);
/** The stop a fraction (0..1) along the slider's track is, and the knob's fraction for a value. */
const atIn = (stops, k) => stops[Math.max(0, Math.min(stops.length - 1, Math.round(k * (stops.length - 1))))];
export const fillAt = (k) => atIn(FILL_STOPS, k), joinAt = (k) => atIn(JOIN_STOPS, k);
export const fillFrac = (v) => FILL_STOPS.indexOf(fillOf(v)) / (FILL_STOPS.length - 1), joinFrac = (v) => JOIN_STOPS.indexOf(joinOf(v)) / (JOIN_STOPS.length - 1);
const words = (x) => (x === 0 ? 'off' : `${x} ly`);

let lockClose = false, lockJoin = false;
/** The address's overrides (?bubbleclose=, ?bubblesmooth=): while a valid one is present it wins, and the rows do not move the value. */
export function lockFromAddress(search) { lockClose = bubbleCloseFrom(search) != null; lockJoin = bubbleSmoothFrom(search) != null; }
/** What the rows show: the value in force (the address's when it wins). */
export const fillText = (v) => words(lockClose ? bubbleClose() : fillOf(v)), joinText = (v) => words(lockJoin ? bubbleSmooth() : joinOf(v));
/** Put the record's two values in force (every frame the map is up: cheap; the pictures are keyed by them, so a change is redrawn and refilled at once). */
export function applyTolerances(profile) {
  if (!lockClose) setBubbleClose(fillOf(profile.galFill));
  if (!lockJoin) setBubbleSmooth(joinOf(profile.galJoin));
  setSmoothing(profile.galSmoothing);
}
/** The rows the DISPLAY page shows for a territory: all three in BUBBLES; in HAZE the fill alone (the haze takes the filled pockets, not the seams' blend). */
export const toleranceRows = (territory) => (territory === 'bubbles' ? [FILL_ROW, JOIN_ROW, SMOOTH_ROW] : [FILL_ROW]);
/** Whether a row is one of these two. */
export const isToleranceRow = (r) => r === FILL_ROW || r === JOIN_ROW || r === SMOOTH_ROW;

// The third row, BUBBLE SMOOTHING: how the smooth unions are drawn (bubbles3d.js smoothMode). EXACT marches the blended surface (the silhouette bridges the seam
// into a smooth peanut), FAST shades the hard spheres with blended normals (cheap, but the outline keeps a crease at each seam), AUTO (the default) is exact
// wherever it is affordable: always on the card (its ray step absorbs the cost), and on the processor once the camera has stood still a few frames
// (shade while it moves, then one exact picture).
export const SMOOTHINGS = [{ id: 'auto', label: 'Auto', note: 'exact on the card; on the processor fast while the camera moves, exact once it stops' }, { id: 'exact', label: 'Exact', note: 'the smooth union marched, always' }, { id: 'fast', label: 'Fast', note: 'blended normals on the hard spheres: a crease at each seam' }];
export const SMOOTHING_DEFAULT = 'auto';
export const SMOOTH_ROW = { id: 'galSmoothing', label: 'Bubble smoothing', kind: 'cycle', group: 'VIEW' };
export const smoothingOf = (v) => (SMOOTHINGS.some((m) => m.id === v) ? v : SMOOTHING_DEFAULT);
export const nextSmoothing = (v, dir = 1) => SMOOTHINGS[(SMOOTHINGS.findIndex((m) => m.id === smoothingOf(v)) + (dir || 1) + SMOOTHINGS.length * 4) % SMOOTHINGS.length].id;
export const smoothingLabel = (v) => SMOOTHINGS.find((m) => m.id === smoothingOf(v)).label.toUpperCase();
let smoothing = SMOOTHING_DEFAULT;
/** The smoothing in force (panels.js drawBubbles reads it). */
export const smoothingNow = () => smoothing;
export const setSmoothing = (v) => { smoothing = smoothingOf(v); };
