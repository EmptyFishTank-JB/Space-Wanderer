// The system map's selector, locked at the middle of the view as the galaxy map's sight is (owner, 2026-12-31: "lock the
// round morphing selector to the center of the screen like how it behaves on the galaxy map. Same thing for when in
// planet zoom view"). The selector (sysmap.js drawMapCursor: a ring that splits into four corner brackets) never wanders
// the screen: the sticks, the keys and the mouse's drag move the view under it, and it picks what comes under the middle,
// snapping its brackets round that from a little way off (SIGHT_SNAP, as the galaxy map's MAP_PICK_R). A pick made some
// other way (a step by the D-pad, the bumpers or the keys, a click, a bookmark) is held while the view brings it to the
// middle; and whatever the selector rests on, the view glides to put it right under the middle (the chart and the flat
// orrery by their scroll, glideToMiddle; the 3D orrery by following the pick; a world's view frames its pick itself,
// sysmap.js frameStep). Pure: the pilot's mapCursor (src/ui/pilot/galaxy-map.js) keeps the state and draws it.
import { cursorPick } from './sysmap.js';

/** How near the middle (UI px) a small thing is to be the one the selector is over (bigger things: their size and 6 px). */
export const SIGHT_SNAP = 10;
/** How long after the view was last moved by hand (s) the selector still picks by what's under the middle as it passes. */
export const SIGHT_MOVING_S = 0.25;
/** How fast the view glides a pick to the middle (per second, eased). */
export const GLIDE_RATE = 8;

/** Whether `it` is under the selector at `ctr`: within its size and 6 px of it, or SIGHT_SNAP for a small one. */
export function underSight(it, ctr) {
  if (!it || !it.at) return false;
  return Math.hypot(it.at[0] - ctr[0], it.at[1] - ctr[1]) <= Math.max(SIGHT_SNAP, (it.r || it.rp || 2) + 6);
}

/**
 * A frame of the locked selector's choice. C: its state, kept from frame to frame (C.view, C.id, C.lock, C.tid, C.mt are
 * read and left updated); o: { t (s), view (a key: another view starts afresh), list (what can be picked, each with at
 * and r), pickId, round (a world's view: the world itself is never picked by where it is, off everything the pick falls
 * back to it), worldId, worldSelf (round: the view opened on the world itself), hiddenPick (round: the pick is round the
 * far side), moving (the view moved by hand a moment ago), ctr ([x, y], the middle), follow (the 3D orrery's camera is
 * following the pick: then the pick is what's at the middle) }.
 * Returns { best (what the brackets go round, or null: a ring), next (the pick from now on), locked (held on a pick made
 * some other way, not chosen by the middle), settle (what the view should glide to the middle, or null) }.
 */
export function lockedSight(C, o) {
  const { list, pickId, round, ctr } = o, pick = list.find((it) => it.id === pickId) || null;
  // (another view, or the first look: held on its pick, as a step holds; in a world's view not on the world itself)
  if (C.view !== o.view) { C.view = o.view; C.id = pickId; C.tid = undefined; C.lock = pickId != null && !(round && o.worldSelf) ? pickId : null; }
  // (the pick changed some other way than by the middle: held on it while the view brings it round)
  if (C.id != null && C.id !== pickId) C.lock = pickId;
  if (o.moving) { C.lock = null; C.mt = o.t; }
  // (a pick it's on gone round the far side as the world turns: held on, till the view's moved)
  if (!o.moving && round && !pick && C.tid === pickId && pickId !== o.worldId && o.hiddenPick) C.lock = pickId;
  const locked = C.lock != null && C.lock === pickId;
  let best;
  if (locked) best = underSight(pick, ctr) ? pick : null; // (on its way in: a ring till it's there)
  else if (o.moving) best = cursorPick(list, ctr[0], ctr[1], round, SIGHT_SNAP);
  else if (pick && C.tid === pickId) best = underSight(pick, ctr) || round ? pick : null; // (at rest: what it was on, carried along as it moves, a world's view's pick framed)
  else best = round ? null : o.follow && underSight(pick, ctr) ? pick : cursorPick(list, ctr[0], ctr[1], false, SIGHT_SNAP);
  // (off everything in a world's view, the pick falls back to the world; elsewhere it stays what it was)
  const next = locked ? pickId : best ? best.id : round ? o.worldId : pickId;
  C.id = next ?? pickId;
  C.tid = best ? best.id : null;
  const settle = o.moving ? null : locked ? pick : best;
  return { best, next, locked, settle };
}

/**
 * The chart's or the flat orrery's view slid a step (dt, s) toward putting `at` (a point on the screen) under the middle:
 * both draw what's on them at its place less ui.scroll and ui.panY, so those grow by what's left to go. Returns ui.
 */
export function glideToMiddle(ui, at, ctr, dt) {
  const e = 1 - Math.exp(-Math.max(0, dt) * GLIDE_RATE), dx = at[0] - ctr[0], dy = at[1] - ctr[1];
  if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) return ui;
  ui.scroll = (ui.scroll || 0) + dx * e; ui.panY = (ui.panY || 0) + dy * e;
  return ui;
}
