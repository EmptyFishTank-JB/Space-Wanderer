// The menus' selection cursor: the system map's morphing brackets (sysmap.js drawMapCursor), round the picked item's
// text (its label and, where it has one, its value) in place of a filled bar across the row. It slides and morphs from
// one item to the next as the pick changes (the pointer, the keys and the pad all just change the pick), its arms
// drawn longer while it's on the move. One cursor a screen (newSelCursor); each draw gives the boxes it should be
// round, and a key naming the screen's layout: another layout (a screen opened, the UI resized) and it snaps instead
// of sliding in from where the last one was. Drawn only in 1 px rects, clamped to the bounds it's given, so it
// stays inside the screen's frame.
import { rect, textWidth } from '../render/gfx.js';

/** The HUD's own green, the system map's white cursor's counterpart on the menus. */
export const SEL_COLOR = [150, 240, 190];
/** How fast it settles (seconds for it to close most of the way: a quarter of a second to rest). */
export const SEL_TAU = 0.07;

/** A cursor's state: two slots (the label's box, the value's), each easing toward its target. */
export function newSelCursor() { return { key: null, at: 0, slots: [null, null] }; }

/** The box round a piece of text at (x, y) (its top left) in the pixel font: [x, y, w, h]. */
export function textBox(str, x, y, w = textWidth(str)) { return [Math.round(x) - 3, Math.round(y) - 2, w + 5, 8]; }

/**
 * Ease the cursor toward its targets and draw it. targets: [label box, value box or null] ([x, y, w, h]); key: the
 * layout's name (see above); bounds: [x, y, w, h] the brackets stay in; a: opacity. Returns the largest distance
 * (px) still to go, 0 settled (what a test, or a caller that keeps drawing while it moves, can look at).
 */
export function drawSelCursor(ctx, cur, key, targets, bounds, a = 1, color = SEL_COLOR, now = (typeof performance !== 'undefined' ? performance.now() : 0)) {
  const dt = cur.at ? Math.max(0, Math.min(0.1, (now - cur.at) / 1000)) : 0, k = 1 - Math.exp(-dt / SEL_TAU);
  cur.at = now;
  const snap = cur.key !== key;
  cur.key = key;
  let far = 0;
  for (let s = 0; s < 2; s++) {
    const t = targets[s] || null;
    let c = cur.slots[s];
    if (t && (!c || snap)) c = cur.slots[s] = { box: (!snap && s === 1 && cur.slots[0] ? cur.slots[0].box : t).slice(), fade: snap ? 1 : 0, to: t };
    if (!c) continue;
    if (t) {
      // (a slot just reappearing, after an item without a value, starts at the label's box and grows out of it: one cursor morphing into two)
      c.to = t;
      for (let i = 0; i < 4; i++) { const d = t[i] - c.box[i]; c.box[i] += Math.abs(d) < 0.5 ? d : d * k; far = Math.max(far, Math.abs(t[i] - c.box[i])); }
      c.fade = Math.min(1, c.fade + dt / 0.12);
    } else {
      c.fade = Math.max(0, c.fade - dt / 0.12); // (no value on this item: its brackets fade where they stood)
      if (c.fade <= 0) { cur.slots[s] = null; continue; }
    }
    brackets(ctx, c.box, bounds, Math.min(6, Math.round(far * 0.12)), a * (t ? 1 : c.fade) * Math.max(0.35, c.fade), color);
  }
  return far;
}

/** Four corner brackets round a box, their arms 3 px (longer while it is moving), kept inside the bounds. */
function brackets(ctx, box, bounds, extra, a, color) {
  const [bx, by, bw, bh] = bounds;
  let x0 = Math.round(box[0]), y0 = Math.round(box[1]), x1 = Math.round(box[0] + box[2]) - 1, y1 = Math.round(box[1] + box[3]) - 1;
  x0 = Math.max(bx, Math.min(x0, bx + bw - 3)); y0 = Math.max(by, Math.min(y0, by + bh - 3));
  x1 = Math.min(bx + bw - 1, Math.max(x1, x0 + 2)); y1 = Math.min(by + bh - 1, Math.max(y1, y0 + 2));
  const L = Math.max(3, Math.min(3 + extra, Math.floor(Math.min(x1 - x0 + 1, y1 - y0 + 1) / 2)));
  const h = (x, y, dx) => rect(ctx, color, dx > 0 ? x : x - L + 1, y, L, 1, a);
  const v = (x, y, dy) => rect(ctx, color, x, dy > 0 ? y : y - L + 1, 1, L, a);
  for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) { h(x, y, dx); v(x, y, dy); }
}

const CURSORS = {};
/** The cursor of a named screen ('menu', 'options', 'video', 'controls', 'pause'), made the first time. */
export const cursorOf = (name) => CURSORS[name] || (CURSORS[name] = newSelCursor());
