// A craft's stats as small bars, for the race board's CRAFT choice (src/flight/panels.js): SPEED, ACCEL, HANDLING, BOOST and WEIGHT in a row of five, each a label over a bar, from
// the handling itself (speeder.js craftBars). The dev page draws the same numbers in HTML.
import { rect, text, textWidth } from '../render/gfx.js';
import { craftBars, BAR_NAMES } from './speeder.js';

const TRACK = [20, 30, 36], LABEL = [120, 150, 142], FILL = [[255, 150, 50], [255, 150, 50], [110, 215, 255], [245, 205, 110], [140, 190, 255]];
/** Where each bar is for a row of width w at x, y: [{ key, x, y, w, h }] (the label is above its bar). Plain numbers, for the layout test. */
export function barRects(x, y, w) {
  const n = BAR_NAMES.length, gap = 4, bw = Math.floor((w - gap * (n - 1)) / n);
  return BAR_NAMES.map(([key], i) => ({ key, x: x + i * (bw + gap), y: y + 6, w: bw, h: 3, label: { x: x + i * (bw + gap), y, w: bw, h: 5 } }));
}
/** Draw the five bars for a craft (a vehicles/model.js id) in a row of width w with its top left at x, y: 10 px tall. */
export function drawCraftBars(ctx, x, y, w, id) {
  const v = craftBars(id);
  barRects(x, y, w).forEach((r, i) => {
    text(ctx, BAR_NAMES[i][1], r.label.x, r.label.y, LABEL);
    rect(ctx, TRACK, r.x, r.y, r.w, r.h, 0.9);
    rect(ctx, FILL[i], r.x, r.y, Math.max(1, Math.round(r.w * v[r.key])), r.h);
  });
  void textWidth;
}
