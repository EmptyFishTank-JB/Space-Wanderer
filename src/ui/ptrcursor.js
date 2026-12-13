// The menus' mouse pointer: the system map's cursor (sysmap.js drawMapCursor) in place of the arrow. A small round
// sight that follows the mouse and, over a menu item's words (its label or value: not the rest of its row), splits and morphs into four corner brackets round the item's
// text (its label and, where it has one, its value), then back to the ring between items. The picked item itself is
// shown by the filled green bar, as ever; this is only the pointer. It is drawn only while the mouse is the way in
// (it hides on a key or a pad button, and comes back when the mouse moves). Each menu's draw function says where its
// picked item is (ptrOffer) and then draws the pointer (drawPointer), in its own pixels; the brackets are clamped to
// the frame they're given, so they stay inside it.
import { rect, textWidth } from '../render/gfx.js';

/** The HUD's own green, the system map's white cursor's counterpart on the menus. */
export const PTR_COLOR = [150, 240, 190];
/** How fast it settles over an item and when following the mouse (seconds to close most of the way). */
export const PTR_TAU = 0.06, PTR_TAU_FREE = 0.02;

/** The mouse, in UI units ([x, y]), and whether it's the way in just now (set by the pilot). */
export const mouse = { x: 0, y: 0, active: false };
const offer = { item: null };
const cur = { key: null, at: 0, x: 0, y: 0, hw: 5, hh: 5, k: 0, bounds: null, v: null };

/** The box round a piece of text at (x, y) (its top left) in the pixel font: [x, y, w, h]. */
export function textBox(str, x, y, w = textWidth(str)) { return [Math.round(x) - 3, Math.round(y) - 2, w + 5, 8]; }

/** A draw function starts a frame: nothing offered yet. */
export function ptrReset() { offer.item = null; }
/** The picked item: its row's box (where the mouse counts as over it), its text boxes (label, value) and the frame's bounds. */
export function ptrOffer(row, texts, bounds) { offer.item = { row, texts, bounds }; }

/**
 * Draw the pointer (after the menu): key names the layout (another one and it snaps); ox, oy, s: where this drawing's
 * pixels are in UI units (UI unit = o + pixel * s); fullBounds: [x, y, w, h] the whole drawing, where the ring may go.
 * Returns true while it's drawn.
 */
export function drawPointer(ctx, key, ox, oy, s, fullBounds, now = (typeof performance !== 'undefined' ? performance.now() : 0)) {
  const it = offer.item;
  offer.item = null;
  if (!mouse.active) { cur.at = 0; cur.v = null; cur.k = 0; return false; }
  const mx = (mouse.x - ox) / s, my = (mouse.y - oy) / s;
  const fb = fullBounds;
  if (mx < fb[0] || my < fb[1] || mx >= fb[0] + fb[2] || my >= fb[1] + fb[3]) return false;
  const dt = cur.at ? Math.max(0, Math.min(0.1, (now - cur.at) / 1000)) : 0;
  cur.at = now;
  if (cur.key !== key) { cur.key = key; cur.x = mx; cur.y = my; cur.hw = cur.hh = 5; cur.k = 0; cur.v = null; }
  // (it morphs only over the words themselves, the label's box or the value's: on the rest of the row the row still lights and takes the click, but the pointer stays a ring)
  const inBox = (bx) => bx && mx >= bx[0] && mx < bx[0] + bx[2] && my >= bx[1] && my < bx[1] + bx[3];
  const over = it && it.texts[0] && (inBox(it.texts[0]) || inBox(it.texts[1])) ? it : null;
  const t = over ? over.texts[0] : [mx - 5, my - 5, 10, 10];
  const tau = over ? PTR_TAU : PTR_TAU_FREE, e = 1 - Math.exp(-dt / tau);
  const goal = [t[0] + t[2] / 2, t[1] + t[3] / 2, t[2] / 2, t[3] / 2];
  const was = [cur.x, cur.y, cur.hw, cur.hh];
  cur.x += (goal[0] - cur.x) * e; cur.y += (goal[1] - cur.y) * e; cur.hw += (goal[2] - cur.hw) * e; cur.hh += (goal[3] - cur.hh) * e;
  const far = Math.max(Math.abs(goal[0] - cur.x), Math.abs(goal[1] - cur.y), Math.abs(goal[2] - cur.hw), Math.abs(goal[3] - cur.hh));
  void was;
  cur.k = Math.max(0, Math.min(1, cur.k + (over ? dt : -dt) / 0.14));
  if (over) cur.bounds = over.bounds;
  else if (cur.k <= 0) cur.bounds = null;
  const bounds = cur.k > 0 ? cur.bounds : null;
  ring(ctx, cur.x, cur.y, cur.hw, cur.hh, cur.k, bounds || fb, !!bounds, Math.min(6, Math.round(far * 0.12)));
  // the value's brackets, grown out of the label's box
  const vt = over && over.texts[1] ? over.texts[1] : null;
  if (vt && !cur.v) cur.v = { box: t.slice(), fade: 0 };
  if (cur.v) {
    const v = cur.v;
    if (vt) {
      for (let i = 0; i < 4; i++) { const d = vt[i] - v.box[i]; v.box[i] += Math.abs(d) < 0.5 ? d : d * e; }
      v.fade = Math.min(1, v.fade + dt / 0.12);
    } else { v.fade = Math.max(0, v.fade - dt / 0.12); if (v.fade <= 0) cur.v = null; }
    if (cur.v) corners(ctx, v.box, bounds || fb, 0, cur.k * v.fade);
  }
  return true;
}

/** The system map's cursor, over a box (half sizes hw, hh): k 0 the ring (r 5), 1 four corner brackets. */
function ring(ctx, x, y, hw, hh, k, bounds, clamp, extra) {
  const L = Math.max(3, 3 + extra), N = 14, kk = k * k * (3 - 2 * k), r0 = 5;
  const put = (px, py, a = 1) => {
    let X = Math.round(px), Y = Math.round(py);
    if (clamp) { X = Math.max(bounds[0], Math.min(bounds[0] + bounds[2] - 1, X)); Y = Math.max(bounds[1], Math.min(bounds[1] + bounds[3] - 1, Y)); }
    rect(ctx, PTR_COLOR, X, Y, 1, 1, a);
  };
  const lx = Math.min(L, hw * 2 - 1), ly = Math.min(L, hh * 2 - 1);
  for (const [dx, dy] of [[1, -1], [-1, -1], [-1, 1], [1, 1]]) {
    const a0 = Math.atan2(dy * 0.22, dx), a1 = Math.atan2(dy, dx * 0.22);
    for (let i = 0; i <= N; i++) {
      const u = i / N, a = a0 + (a1 - a0) * u;
      const rg = [Math.cos(a) * r0, Math.sin(a) * r0];
      const br = u < 0.5 ? [dx * (hw - lx + (u / 0.5) * lx), dy * hh] : [dx * hw, dy * (hh - ((u - 0.5) / 0.5) * ly)];
      put(x + rg[0] + (br[0] - rg[0]) * kk, y + rg[1] + (br[1] - rg[1]) * kk);
    }
  }
  if (k < 0.6) put(x, y, 1 - k / 0.6); // (its middle, while it's a ring)
}

/** Four corner brackets round a box, arms L px, kept in the bounds, at opacity a. */
function corners(ctx, box, bounds, extra, a) {
  if (a <= 0.01) return;
  const [bx, by, bw, bh] = bounds, L = 3 + extra;
  const x0 = Math.max(bx, Math.min(Math.round(box[0]), bx + bw - 3)), y0 = Math.max(by, Math.min(Math.round(box[1]), by + bh - 3));
  const x1 = Math.min(bx + bw - 1, Math.max(Math.round(box[0] + box[2]) - 1, x0 + 2)), y1 = Math.min(by + bh - 1, Math.max(Math.round(box[1] + box[3]) - 1, y0 + 2));
  for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
    rect(ctx, PTR_COLOR, dx > 0 ? x : x - L + 1, y, L, 1, a);
    rect(ctx, PTR_COLOR, x, dy > 0 ? y : y - L + 1, 1, L, a);
  }
}
