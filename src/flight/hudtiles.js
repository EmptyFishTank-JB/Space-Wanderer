// The HUD styles' shared layer: a list of tiles, each with a size, an anchor and a "show when" rule, laid out on the UI layer (UW x UH units) with no
// overlaps; and the small drawing kit every style skins (pixel arcs, bars, lamps, the threat wedge). A style is a list of tiles plus its own skin
// (src/flight/hudstyles/). Pure apart from drawing: layout() takes numbers and returns rectangles, so the no-overlap rule can be tested.
import { rect, text, textWidth, line, px, cell, clamp01, pixelEllipse, pixelEllipseFill } from '../render/gfx.js';
import { element, drawElement } from './hudelements.js';

export { rect, text, textWidth, line, px, clamp01, pixelEllipse, pixelEllipseFill };
export const C = { green: [150, 240, 190], amber: [240, 200, 120], blue: [140, 190, 255], red: [255, 110, 90], dim: [110, 150, 130], orange: [255, 140, 40], cyan: [120, 200, 255], white: [235, 245, 240], ice: [190, 232, 255], steel: [70, 76, 86], ink: [6, 8, 12] };
export const tw = textWidth;
export const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const pulse = (t, hz = 3, lo = 0.35) => lo + (1 - lo) * (0.5 + 0.5 * Math.sin(t * hz * 6.2832));

// ───────── the tile list ─────────
/**
 * A tile: { id, w, h, anchor, show?, opt?, at?, draw }.
 *   anchor: 'tl' | 'tr' | 'tc' stack downward from the top (left, right, middle); 'bl' | 'br' | 'bc' stack upward from the bottom edge of the
 *           free area; 'at' puts it where at(W, H) says ([x, y]).
 *   show(S): false hides it (a "show when" rule); omitted, always.
 *   back: true marks a backdrop the others stand on (not counted as an overlap).
 *   opt: true drops the tile when there is no room for it (it would cross one placed before it or leave the layer); a tile without it must fit.
 *   draw(ctx, r, S): r = { x, y, w, h }.
 * Tiles are placed in list order, so the list is also the priority.
 */
export function layout(tiles, S, W, H, inset = {}) {
  const top = inset.top ?? 2, bottom = inset.bottom ?? 2, left = inset.left ?? 2, right = inset.right ?? 2, gap = inset.gap ?? 2, placed = [];
  const cur = { tl: top, tr: top, tc: top, bl: H - bottom, br: H - bottom, bc: H - bottom };
  const hits = (r) => placed.some((p) => r.x < p.x + p.w && p.x < r.x + r.w && r.y < p.y + p.h && p.y < r.y + r.h);
  for (const t of tiles) {
    if (t.show && !t.show(S)) continue;
    const w = Math.round(typeof t.w === 'function' ? t.w(S) : t.w), h = Math.round(typeof t.h === 'function' ? t.h(S) : t.h);
    if (!(w > 0 && h > 0)) continue;
    let r;
    if (t.anchor === 'at') { const [x, y] = t.at(W, H, S); r = { x: Math.round(x), y: Math.round(y), w, h }; }
    else {
      const a = t.anchor, down = a[0] === 't', y = down ? cur[a] : cur[a] - h;
      const x = a[1] === 'l' ? left : a[1] === 'r' ? W - right - w : Math.round((W - w) / 2);
      r = { x, y, w, h };
    }
    if (r.x < 0 || r.y < 0 || r.x + r.w > W || r.y + r.h > H || hits(r)) { if (t.opt) continue; }
    r.id = t.id; r.tile = t;
    placed.push(r);
    if (t.anchor !== 'at') cur[t.anchor] += t.anchor[0] === 't' ? h + gap : -(h + gap);
  }
  return placed;
}
/** Draw the placed tiles. */
export function drawTiles(ctx, placed, S) {
  // (each tile an element, drawn in its own coordinates: src/flight/hudelements.js)
  for (const r of placed) {
    if (!r.tile.draw) continue;
    ((S && S.o && S.o.hudSink) || drawElement)(ctx, element(r.id, r.x, r.y, r.w, r.h, (g, x, y) => {
      // (some tiles draw in the layer's own terms, so drawn elsewhere the whole is moved)
      if (x === r.x && y === r.y) return r.tile.draw(g, r, S);
      g.save(); g.translate(x - r.x, y - r.y); r.tile.draw(g, r, S); g.restore();
    }));
  }
}
/** The first pair of placed tiles that overlap, or null (the no-overlap rule's test). */
export function overlaps(placed) {
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
    const a = placed[i], b = placed[j];
    if ((a.tile && a.tile.back) || (b.tile && b.tile.back)) continue; // (a backdrop: other tiles stand on it on purpose)
    if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) return [a.id, b.id];
  }
  return null;
}

// ───────── the drawing kit ─────────
/** Text centered on x, right-aligned to x, and on a dark backing. */
export const ctext = (ctx, s, x, y, c, a = 1) => text(ctx, s, Math.round(x - tw(s) / 2), y, c, a);
export const rtext = (ctx, s, x, y, c, a = 1) => text(ctx, s, Math.round(x - tw(s)), y, c, a);
export function btext(ctx, s, x, y, c, a = 1, bg = 0.5) { rect(ctx, C.ink, x - 2, y - 1, tw(s) + 4, 7, bg); text(ctx, s, x, y, c, a); }
/** A pixel arc (screen angles: 0 to the right, growing clockwise, y down), th pixels thick. */
export function arc(ctx, cx, cy, rx, ry, a0, a1, col, al = 1, th = 1) {
  // one step a pixel (a thick arc: a th x th square a step of th), so a big ring costs no more than it must
  // (on a finer grid a one-unit arc is a texel thick)
  const g = th === 1 && ctx.hair > 1 ? ctx.hair : 1, n = Math.max(4, Math.ceil((Math.max(rx, ry) * g * Math.abs(a1 - a0) * 1.05) / th));
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; if (g > 1) cell(ctx, col, cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, al); else if (th === 1) px(ctx, col, cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, al); else rect(ctx, col, Math.round(cx + Math.cos(a) * (rx + th / 2) - th / 2), Math.round(cy + Math.sin(a) * (ry + th / 2) - th / 2), th, th, al); }
}
/** A gauge on an arc: the whole of it dim, the share k lit from a0 toward a1. */
export function arcGauge(ctx, cx, cy, rx, ry, a0, a1, k, col, th = 1, back = 0.25, bcol = C.dim) {
  arc(ctx, cx, cy, rx, ry, a0, a1, bcol, back, th);
  if (k > 0) arc(ctx, cx, cy, rx, ry, a0, a0 + (a1 - a0) * clamp01(k), col, 0.95, th);
}
export function hbar(ctx, x, y, w, h, k, col, back = 0.3, bcol = C.dim) { rect(ctx, bcol, x, y, w, h, back); if (k > 0) rect(ctx, col, x, y, Math.max(1, Math.round(w * clamp01(k))), h, 0.95); }
/** A segmented vertical bar (LEDs): n cells of ch high, the lit ones from the bottom. */
export function ledBar(ctx, x, y, w, n, ch, k, col, gap = 1) { const lit = Math.round(clamp01(k) * n); for (let i = 0; i < n; i++) rect(ctx, col, x, y + (n - 1 - i) * (ch + gap), w, ch, i < lit ? 0.95 : 0.16); }
/** The power distributor's column: half pips (0..8), four pips of two halves, from the bottom up. */
export function pipCol(ctx, x, y, w, pips, col, h = 3, gap = 1) {
  for (let i = 0; i < 4; i++) {
    const n = pips - i * 2, yy = y - i * (h + gap);
    rect(ctx, col, x, yy, w, h, 0.14);
    if (n >= 2) rect(ctx, col, x, yy, w, h, 0.95); else if (n === 1) rect(ctx, col, x, yy + Math.floor(h / 2), w, Math.ceil(h / 2), 0.95);
  }
}

// ───────── the power distributor, as the D-pad feeds it: systems left, engines up (the middle), weapons right, down balances ─────────
/**
 * The three power sets in the order the D-pad lays them out: left feeds SYS, up ENG, right WEP (the controller's binds:
 * ship.pipSys, ship.pipEng, ship.pipWep; down is ship.pipReset, the power balanced). Every HUD style draws them left,
 * middle, right in this order, so a column's place on the screen is its D-pad direction. full / short / one: its
 * label at three widths.
 */
export const PIP_SETS = [
  { id: 'sys', cmd: 'pipSys', dir: 'left', col: C.blue, full: 'SYS', short: 'SY', one: 'S' },
  { id: 'eng', cmd: 'pipEng', dir: 'up', col: C.amber, full: 'ENG', short: 'EN', one: 'E' },
  { id: 'wep', cmd: 'pipWep', dir: 'right', col: C.red, full: 'WEP', short: 'WP', one: 'W' },
];
/** The balance (down on the D-pad). */
export const PIP_RESET = { cmd: 'pipReset', dir: 'down' };
/** Whether the power is off balance (the reset has something to do). */
export const pipsUneven = (pips) => !!pips && pips.some((p) => p !== 4);
/**
 * Where the power distributor's parts lie, from the block's top left (pure: numbers only, so the layout can be tested).
 * Three columns side by side (SYS, ENG, WEP), each `rows` cells of w x h (a pip: the lit lower part is a half pip)
 * growing upward, its label under it; a D-pad glyph over the middle one (pad: 'top'), or at the left or right of the
 * block, or none. A column can be lifted (lift: pixels each, the base following a curve) and its cells lean toward the
 * middle (lean: pixels a cell, outer columns only). label: 'full' | 'short' | 'one'.
 * Returns { w, h, cw, ch, cols: [{ x, y, w, h, cells: [{ x, y }], label: { text, x, y, w, h } }], pad: { x, y, w, h } | null }.
 */
export function pipGeom(o = {}) {
  const { w = 7, h = 3, gap = 1, cg = 1, label = 'short', pad = 'top', rows = 4, lift = [0, 0, 0], lean = 0 } = o;
  const lw = Math.max(...PIP_SETS.map((s) => tw(s[label]))), slot = Math.max(w, lw), pitch = slot + cg, colH = rows * h + (rows - 1) * gap, up = Math.max(...lift);
  const padW = 7, top = pad === 'top' ? padW + 1 : 0, sideX = pad === 'left' ? padW + 3 : 0, cols = [];
  PIP_SETS.forEach((s, i) => {
    const x = sideX + i * pitch, y = top + up - lift[i], dir = i === 0 ? 1 : i === 2 ? -1 : 0, cells = [];
    for (let j = 0; j < rows; j++) cells.push({ x: x + Math.floor((slot - w) / 2) + dir * Math.floor(j * lean), y: y + (rows - 1 - j) * (h + gap) });
    const text = s[label], tx = x + Math.floor((slot - tw(text)) / 2);
    cols.push({ x, y, w: slot, h: colH, cells, label: { text, x: tx, y: y + colH + 2, w: tw(text), h: 5 } });
  });
  const width = sideX + 3 * slot + 2 * cg + (pad === 'right' ? padW + 3 : 0), height = top + up + colH + 2 + 5;
  let g = null;
  if (pad === 'top') g = { x: sideX + pitch + Math.floor((slot - padW) / 2), y: 0, w: padW, h: padW };
  else if (pad === 'left') g = { x: 0, y: top + Math.floor((colH - padW) / 2), w: padW, h: padW };
  else if (pad === 'right') g = { x: sideX + 3 * slot + 2 * cg + 3, y: top + Math.floor((colH - padW) / 2), w: padW, h: padW };
  return { w: width, h: height, cw: w, ch: h, cols, pad: g };
}
/** A 3 x 3 wedge pointing 'left' | 'up' | 'right' | 'down' (the D-pad's arrows), its top left at x, y. */
export function wedge(ctx, x, y, dir, col, al = 1) {
  const cells = { up: [[1, 0], [0, 1], [1, 1], [2, 1]], down: [[0, 0], [1, 0], [2, 0], [1, 1]], left: [[0, 1], [1, 0], [1, 1], [1, 2]], right: [[1, 1], [0, 0], [0, 1], [0, 2]] }[dir];
  for (const [dx, dy] of cells) rect(ctx, col, x + dx, y + dy, 1, 1, al);
}
/**
 * The D-pad as a 7 x 7 glyph, its arms the colors of what they feed: left systems, up engines, right weapons; down (the
 * balance) lit green when the power is off balance and there is something to reset, dim when it is already.
 */
export function dpadGlyph(ctx, x, y, uneven, al = 1, cols = PIP_SETS.map((s) => s.col)) {
  const ARMS = { up: [[3, 0], [2, 1], [3, 1], [4, 1]], down: [[2, 5], [3, 5], [4, 5], [3, 6]], left: [[0, 3], [1, 2], [1, 3], [1, 4]], right: [[6, 3], [5, 2], [5, 3], [5, 4]] };
  const arm = (dir, col, a) => { for (const [qx, qy] of ARMS[dir]) rect(ctx, col, x + qx, y + qy, 1, 1, a * al); };
  arm('left', cols[0], 0.95); arm('up', cols[1], 0.95); arm('right', cols[2], 0.95);
  arm('down', uneven ? C.green : C.dim, uneven ? 0.95 : 0.4);
  rect(ctx, C.dim, x + 3, y + 3, 1, 1, 0.35 * al);
}
/**
 * Draw the power distributor from pipGeom's geometry g at x, y: the pips (half pips as the lit lower part of a cell), the
 * labels, the D-pad glyph. o: { al (everything's alpha), cols (the three colors), dim (unlit cells' alpha) }.
 */
export function pipBlock(ctx, x, y, pips, g, o = {}) {
  const al = o.al ?? 1, cols = o.cols || PIP_SETS.map((s) => s.col);
  g.cols.forEach((c, i) => {
    const p = pips[i];
    c.cells.forEach((cell, j) => {
      const n = p - j * 2, cx = x + cell.x, cy = y + cell.y;
      rect(ctx, cols[i], cx, cy, g.cw, g.ch, (o.dim ?? 0.14) * al);
      if (n >= 2) rect(ctx, cols[i], cx, cy, g.cw, g.ch, 0.95 * al); else if (n === 1) rect(ctx, cols[i], cx, cy + Math.floor(g.ch / 2), g.cw, Math.ceil(g.ch / 2), 0.95 * al);
    });
    text(ctx, c.label.text, x + c.label.x, y + c.label.y, cols[i], 0.85 * al);
  });
  if (g.pad) dpadGlyph(ctx, x + g.pad.x, y + g.pad.y, pipsUneven(pips), al, cols);
}
/** A chevron pointing along screen angle a. */
export function chevron(ctx, x, y, a, s, c, al = 1) { const t = [x + Math.cos(a) * s, y + Math.sin(a) * s]; line(ctx, c, x + Math.cos(a + 2.5) * s, y + Math.sin(a + 2.5) * s, t[0], t[1], al); line(ctx, c, x + Math.cos(a - 2.5) * s, y + Math.sin(a - 2.5) * s, t[0], t[1], al); }
/** The threat wedge: pulsing chevrons on an ellipse (rx, ry) about the middle, toward a screen angle. */
export function threatRim(ctx, W, H, ang, rx, ry, col, al = 1, size = 5) {
  const x = W / 2 + Math.cos(ang) * rx, y = H / 2 + Math.sin(ang) * ry;
  for (let i = 0; i < 3; i++) chevron(ctx, x - Math.cos(ang) * i * 3, y - Math.sin(ang) * i * 3, ang, size - i, col, al * (1 - i * 0.3));
  return { x, y, ang };
}
/** The screen angle of a threat at v (right, up, ahead of the nose): ahead it points the way you'd turn, behind it falls to the lower rim. */
export function threatAngle(v) { const az = Math.atan2(v.x, v.z), el = Math.atan2(v.y, Math.hypot(v.x, v.z)); return Math.abs(az) < Math.PI / 2 ? Math.atan2(-Math.sin(el) * 1.5, Math.sin(az)) : Math.atan2(0.9, Math.sin(az) * 1.2); }
/** Words to lines of at most n characters. */
export function wrap(s, n) { const out = []; let cur = ''; for (const w of String(s).split(/\s+/)) { if (cur && cur.length + 1 + w.length > n) { out.push(cur); cur = ''; } cur = cur ? `${cur} ${w}` : w; } if (cur) out.push(cur); return out; }
