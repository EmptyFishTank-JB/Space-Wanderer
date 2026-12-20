// The waypoint panel over a world's map (src/flight/sysmap.js drawWorldFocus): a coordinate entry (typed, or picked key by
// key with a controller), and the list under it: this world's marks, then its settlements, to mark or to go to.
// Pure drawing and text editing: pilot.js holds the state and does what a pick means (src/flight/waypoint.js).
import { rect, text, textWidth } from '../render/gfx.js';

const AMBER = [240, 200, 120], WHITE = [235, 240, 240], DIM = [120, 150, 140], GREEN = [120, 230, 160], RED = [255, 110, 90], WPC = [255, 214, 90], BLUE = [150, 200, 255];
/** The on-screen keys a controller picks coordinates from (a row each); 'GO' marks what's typed. */
export const ENTRY_ROWS = [['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], ['.', '-', 'N', 'S', 'E', 'W', ' ', '<', 'GO']];
/** The longest a coordinate line runs. */
export const ENTRY_MAX = 24;
/** The state a panel starts with. */
export const newPanel = () => ({ focus: 'entry', q: '', kr: 0, kc: 0, sel: 0, msg: '' });

/** What a key types into the entry line: a digit, a point, a sign, a hemisphere letter, a space or comma; the rest nothing. Returns whether it did. */
export function entryType(S, ch) {
  const c = String(ch).toUpperCase();
  if (!/^[0-9.\-+NSEW ,°]$/.test(c) || S.q.length >= ENTRY_MAX) return false;
  S.q += c; S.msg = '';
  return true;
}
export function entryBack(S) { S.q = S.q.slice(0, -1); S.msg = ''; }
/** The key a controller's cursor is on in the entry rows. */
export const entryKey = (S) => ENTRY_ROWS[S.kr][Math.min(S.kc, ENTRY_ROWS[S.kr].length - 1)];

const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}.` : s);
/**
 * Draw the panel. S: its state; D: { title, items: [{ kind: 'mark' | 'place', name, text, dist (text), active }], pad (a controller: the keys
 * show), hint, rows }; size: the view's { w, h }.
 */
export function wpPanelDraw(ctx, S, D, size = null) {
  const W = size ? size.w : 320, H = size ? size.h : 180, MW = W - 108;
  const rows0 = Math.max(1, Math.min(8, D.items.length)), x0 = 8, y0 = 18, w = MW - 16, h = Math.min(H - 18 - 22, 12 + 11 + (D.pad ? 20 : 9) + 9 + 10 + rows0 * 8 + 16);
  rect(ctx, [3, 8, 12], x0, y0, w, h, 0.97);
  rect(ctx, AMBER, x0, y0, w, 1, 0.8); rect(ctx, AMBER, x0, y0 + h - 1, w, 1, 0.8); rect(ctx, AMBER, x0, y0, 1, h, 0.8); rect(ctx, AMBER, x0 + w - 1, y0, 1, h, 0.8);
  text(ctx, cut(D.title, 46), x0 + 4, y0 + 3, AMBER);
  // the entry line
  let y = y0 + 12;
  text(ctx, 'COORDINATES', x0 + 4, y, DIM);
  const ex = x0 + 52, ew = w - 58, on = S.focus === 'entry';
  rect(ctx, [14, 22, 28], ex, y - 2, ew, 10, 1);
  rect(ctx, on ? AMBER : DIM, ex, y - 2, ew, 1, on ? 0.9 : 0.4); rect(ctx, on ? AMBER : DIM, ex, y + 7, ew, 1, on ? 0.9 : 0.4);
  const line = S.q || (on ? '' : ''), shown = cut(line, 30);
  text(ctx, shown, ex + 3, y, WHITE);
  if (on && Math.floor(Date.now() / 450) % 2 === 0) rect(ctx, AMBER, ex + 3 + textWidth(shown), y, 3, 6, 1);
  if (!S.q) text(ctx, '12.5N 101.2W', ex + 3, y, [70, 90, 90]);
  y += 11;
  if (D.pad) {
    // the keys, a row each (the cursor on one while the entry has the focus)
    ENTRY_ROWS.forEach((row, r) => {
      let x = x0 + 6;
      row.forEach((k, c) => {
        const label = k === ' ' ? 'SP' : k, kw = Math.max(13, textWidth(label) + 7), sel = on && S.kr === r && S.kc === c;
        rect(ctx, sel ? [60, 50, 20] : [16, 24, 30], x, y - 1, kw, 9, 1);
        rect(ctx, sel ? AMBER : DIM, x, y - 1, kw, 1, sel ? 1 : 0.35); rect(ctx, sel ? AMBER : DIM, x, y + 7, kw, 1, sel ? 1 : 0.35);
        text(ctx, label, x + Math.floor((kw - textWidth(label)) / 2), y + 1, sel ? WHITE : k === 'GO' ? GREEN : [200, 210, 205]);
        x += kw + 2;
      });
      y += 10;
    });
  } else { text(ctx, 'TYPE IT: 12.5N 101.2W, OR -12.5 -101.2', x0 + 4, y, DIM); y += 9; }
  if (S.msg) { text(ctx, cut(S.msg.toUpperCase(), 46), x0 + 4, y, RED); }
  y += 9;
  // the list
  rect(ctx, DIM, x0 + 4, y - 2, w - 8, 1, 0.4);
  text(ctx, D.items.length ? 'MARKS AND PLACES ON THIS WORLD' : 'NO MARKS OR SETTLEMENTS HERE YET', x0 + 4, y + 1, DIM);
  y += 10;
  const rows = Math.max(1, Math.floor((y0 + h - 12 - y) / 8)), sel = Math.max(0, Math.min(D.items.length - 1, S.sel));
  const top = Math.max(0, Math.min(Math.max(0, D.items.length - rows), sel - Math.floor(rows / 2)));
  D.items.slice(top, top + rows).forEach((it, i) => {
    const yy = y + i * 8, here = top + i === sel && S.focus === 'list';
    if (here) { rect(ctx, [60, 50, 20], x0 + 3, yy - 1, w - 6, 8, 1); rect(ctx, AMBER, x0 + 3, yy - 1, 1, 8, 1); }
    const c = it.active ? WPC : it.kind === 'mark' ? BLUE : [190, 200, 196];
    text(ctx, cut(`${it.kind === 'mark' ? '' : '+ '}${it.name.toUpperCase()}`, 16), x0 + 7, yy, c);
    text(ctx, it.text, x0 + 80, yy, here ? WHITE : DIM);
    if (it.dist) text(ctx, it.dist, x0 + w - 5 - textWidth(it.dist), yy, it.active ? WPC : DIM);
  });
  if (D.items.length > rows) { const bh = Math.max(4, Math.round(((rows * (rows - 0)) / D.items.length) * 6)), by = y + Math.round((top / Math.max(1, D.items.length - rows)) * (rows * 8 - bh)); rect(ctx, DIM, x0 + w - 3, by, 1, bh, 0.8); }
  text(ctx, cut(D.hint, 48), x0 + 4, y0 + h - 9, AMBER);
}
