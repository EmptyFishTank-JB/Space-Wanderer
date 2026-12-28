// The RACING HUB's look (the model and the keys are src/flight/racinghub.js). A motorsport board of its own, not the menus' green terminal: a near-black asphalt ground, a race-red header with a bold
// slanted title and a checkered strip under it, slanted tabs, yellow for what's picked and what's labeled, white for numbers, cyan for the track maps, hazard stripes for what's not open yet.
// Laid out in the 320x180 the panels are laid out in (centered in a bigger UI layer, src/render/ui.js), in the game's pixel font, every line cut to its box (T), and every box it
// draws text in recorded to io.boxes so the layout test can check that nothing overlaps or leaves its frame at any UI size. Drawing only: the pilot (src/ui/pilot-racinghub.js) gives
// it the model, the state, the clock and the craft turntable's picture, and takes back the hits for the mouse.
import { rect, text, textWidth, line, px, cutPx, wrapPx, sep, pixelEllipse } from '../render/gfx.js';
import { backdrop, PX, PY, UW, UH } from '../render/ui.js';
import { ptrReset, ptrOffer, drawPointer, textBox } from '../ui/ptrcursor.js';
import { project3, MAP3 } from './racemap3d.js';
import { clipSeg } from './racemap.js';
import { shapeBounds } from './trackshape.js';
import { BAR_NAMES, topSpeed } from './speeder.js';
import { fmtTime } from './race.js';
import { LICENSES } from './racecareer.js';
import { lapsFor, lapsChoosable, PAGES, EVENTS, TRACKS, GARAGE, CAREER, keepTop, pickOf, VISIBLE, shapeFor } from './racinghub.js';

export const C = {
  bg: [8, 9, 13], card: [17, 19, 28], card2: [27, 30, 44], rule: [58, 64, 86], red: [228, 48, 42], redD: [108, 22, 26], redL: [255, 96, 80], yellow: [255, 204, 40], white: [242, 245, 250],
  dim: [128, 138, 162], dim2: [82, 90, 112], sub: [214, 188, 192], cyan: [98, 206, 255], green: [104, 224, 138], orange: [255, 150, 50], violet: [170, 130, 255], gold: [255, 205, 70], silver: [200, 210, 225], bronze: [205, 135, 80],
};

/** The frame's fixed parts, plain numbers (the layout test reads them). */
export const L = {
  W: 320, H: 180,
  header: { x: 0, y: 0, w: 320, h: 13 }, checker: { x: 0, y: 13, w: 320, h: 4 },
  tabs: { y: 19, h: 10, x0: 20, gap: 2, pad: 6 }, body: { x: 4, y: 32, w: 312, h: 131 },
  foot: { rule: 165, text: { x: 4, y: 169, w: 258, h: 5 }, back: { x: 266, y: 166, w: 50, h: 10 }, stripe: { y: 178, h: 2 } },
  chip: { x: 252, y: 19, w: 64, h: 10 }, // the craft chip, right of the tabs
};
/** The tabs' boxes: [{ x, y, w, h, label }] left to right, by the pixel font's own widths. */
export function tabBoxes() {
  const out = [];
  let x = L.tabs.x0;
  for (const label of PAGES) { const w = textWidth(label) + L.tabs.pad * 2; out.push({ x, y: L.tabs.y, w, h: L.tabs.h, label }); x += w + L.tabs.gap; }
  return out;
}
/** The pages' regions: the list column on the left (x 4, 146 wide) and what goes with the pick on the right (x 154, 162 wide). */
export const COL = { l: { x: 4, w: 146 }, r: { x: 154, w: 162 } };

const ord = (n) => (n == null ? '--' : `${n}${n === 1 ? 'ST' : n === 2 ? 'ND' : n === 3 ? 'RD' : 'TH'}`);
const num = (n) => Math.round(n).toLocaleString('en-US');
const km = (m) => (m == null ? '--' : `${(m / 1000).toFixed(1)} KM`);
const short = (t) => { if (t == null) return '--'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`; };

/** A line of text cut to w, drawn, and its box kept for the layout test. */
function T(ctx, io, s, x, y, w, c, a = 1, right = false) {
  const str = cutPx(s, w), tw = textWidth(str), xx = right ? x + w - tw : x;
  text(ctx, str, xx, y, c, a);
  if (io && io.boxes) io.boxes.push({ x: xx, y, w: tw, h: 5, s: str, box: { x, y, w, h: 5 } });
  return tw;
}
/** Text at twice the size, sheared forward a little: the title's bold slant. */
function bold(ctx, s, x, y, c, a = 1, slant = 0.22) {
  const proxy = { set fillStyle(v) { ctx.fillStyle = v; }, get fillStyle() { return ctx.fillStyle; }, fillRect(px_, py_, w, h) { const dy = (py_ - y) * 2; ctx.fillRect(x + (px_ - x) * 2 + Math.round((10 - dy) * slant), y + dy, w * 2, h * 2); } };
  text(proxy, s, x, y, c, a);
  return textWidth(s) * 2 + 3;
}
/** Double-struck text: a bolder 1x line. */
function strong(ctx, io, s, x, y, w, c, a = 1) {
  const str = cutPx(s, w);
  text(ctx, str, x + 1, y, c, a * 0.55); text(ctx, str, x, y, c, a);
  if (io && io.boxes) io.boxes.push({ x, y, w: textWidth(str) + 1, h: 5, s: str, box: { x, y, w, h: 5 } });
}
/** A slanted bar: rows 1 px tall, each shifted so the ends lean (skew px over the height). */
function slant(ctx, c, x, y, w, h, skew, a = 1) { for (let r = 0; r < h; r++) rect(ctx, c, x + Math.round(((h - 1 - r) / Math.max(1, h - 1)) * skew), y + r, w, 1, a); }
const frame = (ctx, c, x, y, w, h, a = 1) => { rect(ctx, c, x, y, w, 1, a); rect(ctx, c, x, y + h - 1, w, 1, a); rect(ctx, c, x, y, 1, h, a); rect(ctx, c, x + w - 1, y, 1, h, a); };
/** A card: its dark ground, a thin rule round it, and a red notch at the top left. */
function card(ctx, x, y, w, h, label, io, right) {
  rect(ctx, C.card, x, y, w, h, 0.96); frame(ctx, C.rule, x, y, w, h, 0.7);
  rect(ctx, C.red, x, y, 6, 2);
  if (label) T(ctx, io, label, x + 9, y + 2, w - 14 - (right ? textWidth(right) + 4 : 0), C.yellow);
  if (right) T(ctx, io, right, x + w - 4 - textWidth(right), y + 2, textWidth(right) + 1, C.dim);
}
/** Hazard stripes (yellow and black on the diagonal) in a box. */
function hazard(ctx, x, y, w, h, a = 0.9) {
  for (let r = 0; r < h; r++) for (let q = -8; q < w; q += 8) { const xs = Math.max(0, q + (r % 8)), xe = Math.min(w, q + (r % 8) + 4); if (xe > xs) rect(ctx, C.yellow, x + xs, y + r, xe - xs, 1, a); }
}

// ───────── the frame ─────────
function drawFrame(ctx, io, ui, m, t) {
  backdrop(ctx, C.bg, 0.97);
  // faint track-lane lines down the ground, so it isn't flat black
  for (let y = 33; y < 164; y += 6) rect(ctx, C.card, 0, y, 320, 1, 0.5);
  // the header: race red, a dark slanted block on the right for the numbers
  rect(ctx, C.red, 0, 0, 320, 13);
  slant(ctx, C.redD, 212, 0, 100, 13, 8, 1);
  rect(ctx, C.redL, 0, 0, 320, 1, 0.6);
  const w1 = bold(ctx, 'RACING', 6, 1, C.white);
  slant(ctx, C.yellow, 6 + w1 + 2, 2, 3, 9, 3); slant(ctx, C.yellow, 6 + w1 + 7, 2, 3, 9, 3);
  T(ctx, io, m.venue.toUpperCase(), 6 + w1 + 18, 4, 212 - (6 + w1 + 18) - 6, C.white);
  T(ctx, io, `CR ${num(m.credits)}`, 224, 1, 92, C.white, 1, true);
  T(ctx, io, `${m.license.license.name} LICENSE`, 224, 7, 92, C.yellow, 1, true);
  // the checkered strip
  for (let r = 0; r < 2; r++) for (let x = 0; x < 320; x += 2) rect(ctx, (x / 2 + r) % 2 ? C.white : C.bg, x, 13 + r * 2, 2, 2, 0.9);
  // the tabs (LB/RB at each end for the pad)
  const tabs = tabBoxes(), kl = io.labels.tabPrev, kr = io.labels.tabNext;
  T(ctx, io, kl, 4, 21, 14, C.dim, 1, true);
  tabs.forEach((b, i) => {
    const on = i === ui.page, hov = ui.hover && ui.hover.kind === 'tab' && ui.hover.i === i;
    slant(ctx, on ? C.red : hov ? C.card2 : C.card, b.x, b.y, b.w - 3, b.h, 3, on ? 1 : 0.95);
    if (on) rect(ctx, C.yellow, b.x, b.y + b.h, b.w, 1);
    if (hov && !on) frame(ctx, C.yellow, b.x, b.y, b.w, b.h, 0.7);
    T(ctx, io, b.label, b.x + L.tabs.pad - 1, b.y + 3, b.w - L.tabs.pad * 2 + 2, on ? C.white : C.dim);
    io.hit('tab', i, b.x, b.y, b.w, b.h);
  });
  const last = tabs[tabs.length - 1];
  T(ctx, io, kr, last.x + last.w + 5, 21, 14, C.dim);
  // the craft chip: the speeder for the next race
  slant(ctx, C.card2, L.chip.x, L.chip.y, L.chip.w, L.chip.h, 3);
  T(ctx, io, m.craftLabel, L.chip.x + 5, L.chip.y + 3, L.chip.w - 8, C.cyan);
  // the foot: a rule, the hint (or what was just said), the back button, a red stripe
  rect(ctx, C.rule, 0, L.foot.rule, 320, 1, 0.8);
  const said = ui.note && t < ui.noteUntil;
  T(ctx, io, said ? ui.note : io.hint, L.foot.text.x, L.foot.text.y, L.foot.text.w, said ? C.yellow : C.dim);
  const hb = ui.hover && ui.hover.kind === 'back', B = L.foot.back;
  slant(ctx, hb ? C.red : C.card2, B.x, B.y, B.w - 2, B.h, 3);
  T(ctx, io, `${io.labels.back} BACK`, B.x + 6, B.y + 3, B.w - 10, hb ? C.white : C.dim);
  io.hit('back', 0, B.x, B.y, B.w, B.h);
  rect(ctx, C.red, 0, L.foot.stripe.y, 320, L.foot.stripe.h);
}

// ───────── a track's picture ─────────
const shade = (c, d, R) => { const f = Math.max(0.45, Math.min(1.1, 0.82 - (0.36 * d) / R)); return [c[0] * f, c[1] * f, c[2] * f]; };
const A = [0, 0, 0], B2 = [0, 0, 0], G = [0, 0, 0], S4 = [0, 0, 0, 0];
/**
 * A track shape (trackshape.js) turning in the box r ({ x, y, w, h }), seen from above and a little to the side, the way the race's 3D map sees a track (racemap3d.js project3): the line
 * as a ribbon sorted far to near, stilts to the ground where it is raised, a fork's shortcut in orange, a hazard's stretch in its own color, the start's white bar and a bright dot
 * going round it. o: { hazard ('lava' | 'chasm' | null) }.
 */
export function drawShape(ctx, shape, r, t, o = {}) {
  rect(ctx, [10, 12, 19], r.x, r.y, r.w, r.h, 0.96); frame(ctx, C.rule, r.x, r.y, r.w, r.h, 0.55);
  const n = shape.pts.length;
  if (n < 2) return;
  const b = shapeBounds(shape), mx = (b.minx + b.maxx) / 2, my = (b.miny + b.maxy) / 2;
  let R = 40; // (the farthest the line goes from the middle: the circle it turns inside)
  for (const p of shape.branch ? shape.pts.concat(shape.branch) : shape.pts) R = Math.max(R, Math.hypot(p[0] - mx, p[1] - my));
  R *= 1.02;
  const steep = Math.min(1, b.range / MAP3.steepAt), e = ((MAP3.elev.flat + (MAP3.elev.steep - MAP3.elev.flat) * steep) * Math.PI) / 180;
  const zk = Math.max(1, Math.min(MAP3.exag.max, (MAP3.exag.share * 2 * R) / Math.max(1, b.range)));
  const k = 0.9 * Math.min((r.w / 2 - 6) / R, (r.h / 2 - 6) / (R * Math.sin(e) + ((b.range * zk) / 2) * Math.cos(e) + 1e-6)); // (the perspective grows what is near: a margin for it)
  const v = { x0: mx, y0: my, z0: (b.lo + b.hi) / 2, th: t * 0.5, sinE: Math.sin(e), cosE: Math.cos(e), zk, k, R, cx: r.w / 2, cy: r.h / 2 + 2 };
  const X = r.x, Y = r.y, ln = (c, x0, y0, x1, y1, al = 1) => { if (clipSeg(x0, y0, x1, y1, r.w, r.h, S4)) line(ctx, c, X + S4[0], Y + S4[1], X + S4[2], Y + S4[3], al); };
  const inHz = new Uint8Array(n);
  for (const [a0, a1] of shape.hz || []) { for (let i = a0; ; i = (i + 1) % n) { inHz[i] = 1; if (i === a1) break; if (a0 <= a1 && i > a1) break; } }
  const hzC = o.hazard === 'lava' ? [255, 96, 40] : [176, 120, 255], raised = b.range >= 10;
  // the ribbon: segments far to near
  const last = shape.closed ? n : n - 1, segs = [];
  for (let i = 0; i < last; i++) {
    const p = shape.pts[i], q = shape.pts[(i + 1) % n];
    project3(v, p[0], p[1], p[2], A); project3(v, q[0], q[1], q[2], B2);
    segs.push([(A[2] + B2[2]) / 2, i, A[0], A[1], B2[0], B2[1]]);
  }
  segs.sort((p, q) => q[0] - p[0]);
  for (const [d, i, ax, ay, bx, by] of segs) {
    const hz = inHz[i] || inHz[(i + 1) % n], p = shape.pts[i], col = hz ? hzC : C.cyan;
    if (raised && i % 2 === 0) { project3(v, p[0], p[1], b.lo, G); ln(shade(C.dim2, d, R), ax, ay, G[0], G[1], 0.55); }
    ln(shade([10, 12, 19], d, R), ax, ay + 1, bx, by + 1, 0.9);
    ln(shade(col, d, R), ax, ay, bx, by, 0.98);
    ln(shade(col, d, R), ax, ay - 1, bx, by - 1, 0.4);
  }
  if (shape.branch) for (let i = 0; i + 1 < shape.branch.length; i++) {
    const p = shape.branch[i], q = shape.branch[i + 1];
    project3(v, p[0], p[1], p[2], A); project3(v, q[0], q[1], q[2], B2);
    ln(C.orange, A[0], A[1], B2[0], B2[1], 0.95);
  }
  // the start: a white bar across the line (a checkered square on a run's far end)
  const s0 = shape.start || [shape.pts[0][0], shape.pts[0][1], 0];
  const hd = s0[2] + Math.PI / 2, off = Math.max(18, R * 0.06);
  project3(v, s0[0] + Math.cos(hd) * off, s0[1] + Math.sin(hd) * off, shape.pts[0][2], A); project3(v, s0[0] - Math.cos(hd) * off, s0[1] - Math.sin(hd) * off, shape.pts[0][2], B2);
  ln(C.white, A[0], A[1], B2[0], B2[1]); ln(C.white, A[0], A[1] - 1, B2[0], B2[1] - 1, 0.7);
  if (!shape.closed) { const e1 = shape.pts[n - 1]; project3(v, e1[0], e1[1], e1[2], A); rect(ctx, C.yellow, X + Math.round(A[0]) - 1, Y + Math.round(A[1]) - 1, 3, 3); }
  // a bright dot going round (or along) the line
  let tot = 0; const lens = [];
  for (let i = 0; i < last; i++) { const p = shape.pts[i], q = shape.pts[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]); lens.push(l); tot += l; }
  let s = ((t * 0.11) % 1) * tot, i = 0;
  while (i < lens.length - 1 && s > lens[i]) { s -= lens[i]; i++; }
  const f = lens[i] ? s / lens[i] : 0, p = shape.pts[i], q = shape.pts[(i + 1) % n];
  project3(v, p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f, A);
  if (A[0] > 1 && A[0] < r.w - 2 && A[1] > 1 && A[1] < r.h - 2) { rect(ctx, C.red, X + Math.round(A[0]) - 1, Y + Math.round(A[1]) - 1, 3, 3); px(ctx, C.white, X + Math.round(A[0]), Y + Math.round(A[1])); }
}
/** The height along a shape, as a profile in the box r: filled under the line, hazards marked, the highest and lowest as numbers. */
export function drawElevation(ctx, io, shape, r) {
  rect(ctx, [10, 12, 19], r.x, r.y, r.w, r.h, 0.96); frame(ctx, C.rule, r.x, r.y, r.w, r.h, 0.55);
  const n = shape.pts.length;
  if (n < 2) return;
  const b = shapeBounds(shape), span = Math.max(20, b.range), x0 = r.x + 3, x1 = r.x + r.w - 4, yb = r.y + r.h - 4, ht = r.h - 12;
  let prev = null;
  for (let i = 0; i < n; i++) {
    const x = x0 + Math.round(((x1 - x0) * i) / (n - 1)), y = yb - Math.round(((shape.pts[i][2] - b.lo) / span) * ht);
    rect(ctx, C.card2, x, y, 1, yb - y, 0.8);
    if (prev) line(ctx, C.cyan, prev[0], prev[1], x, y, 0.95);
    prev = [x, y];
  }
  for (const [a0, a1] of shape.hz || []) { const xa = x0 + Math.round(((x1 - x0) * a0) / (n - 1)), xb = x0 + Math.round(((x1 - x0) * Math.max(a0, a1)) / (n - 1)); rect(ctx, C.red, xa, yb + 1, Math.max(1, xb - xa), 2, 0.9); }
  const hi = `${Math.round(b.hi)} M`, lo = `${Math.round(b.lo)} M`;
  T(ctx, io, hi, r.x + r.w - 4 - textWidth(hi), r.y + 2, textWidth(hi) + 1, C.dim);
  T(ctx, io, lo, r.x + r.w - 4 - textWidth(lo), r.y + r.h - 9, textWidth(lo) + 1, C.dim2);
}

// ───────── rows and lists ─────────
/** A list row's ground: picked rows are race red with a yellow edge. */
function rowGround(ctx, x, y, w, h, on, hov) {
  if (on) { rect(ctx, C.redD, x, y, w, h, 0.98); rect(ctx, C.red, x, y, 2, h); rect(ctx, C.yellow, x + 2, y, 1, h, 0.7); }
  else rect(ctx, hov ? C.card2 : C.card, x, y, w, h, 0.9);
}
/** The pointer's offer for a picked row: its words' boxes, and the region it is kept in. */
const offer = (io, box, texts, bounds) => { if (io.ptr) ptrOffer(box, texts, bounds); };

// ───────── EVENTS ─────────
function pageEvents(ctx, io, ui, m, t) {
  const ev = m.events, top = keepTop(ui, ev.length), sel = pickOf(ui, m), cur = ev[sel], N = VISIBLE[EVENTS], RH = 19;
  card(ctx, COL.l.x, 32, COL.l.w, 89, 'EVENTS HERE', io, ev.length > N ? `${sel + 1}/${ev.length}` : String(ev.length));
  if (!ev.length) T(ctx, io, 'NO RACES ON THE BOARD RIGHT NOW', 10, 50, 134, C.dim);
  for (let i = 0; i < N && top + i < ev.length; i++) {
    const e = ev[top + i], y = 43 + i * RH, on = top + i === sel, hov = ui.hover && ui.hover.kind === 'row' && ui.hover.i === top + i;
    rowGround(ctx, 6, y, 142, RH - 2, on, hov);
    const lock = e.locked, kc = lock ? C.dim : on ? C.yellow : C.gold;
    T(ctx, io, e.kind, 12, y + 3, 60, kc);
    const fee = lock ? `NEEDS ${LICENSES[e.needs].name}` : e.practice ? 'FREE' : `ENTRY ${num(e.fee)}`;
    T(ctx, io, fee, 72, y + 3, 72, lock ? C.redL : e.practice ? C.green : C.white, 1, true);
    T(ctx, io, e.name.toUpperCase(), 12, y + 10, 130, on ? C.sub : C.dim);
    io.hit('row', top + i, 6, y, 142, RH - 2);
    if (on) offer(io, [6, y, 142, RH - 2], [textBox(e.kind, 12, y + 3), textBox(fee, 144 - textWidth(cutPx(fee, 72)), y + 3)], [4, 32, 146, 89]);
  }
  // what's picked: the purse, the best time, the place, the hour
  card(ctx, COL.l.x, 124, COL.l.w, 39, null, io);
  if (cur) {
    const b = cur.best, rows = [
      cur.practice ? 'NO ENTRY FEE · NO PRIZE' : `PRIZE ${num(cur.prizes[0])} / ${num(cur.prizes[1])} / ${num(cur.prizes[2])}`,
      b ? `BEST ${fmtTime(b.total)}  LAP ${fmtTime(b.lap)}` : cur.ready ? 'NO TIME SET YET' : 'LAYING OUT THE COURSE',
      `BEST PLACE ${cur.practice ? '--' : ord(cur.bestPlace)}  DIFFICULTY ${cur.difficulty || '--'}`,
      cur.hoursLeft == null ? 'ALWAYS OPEN' : `CLOSES IN ${cur.hoursLeft} H  +${cur.m.stand || 0} STANDING`,
    ];
    rows.forEach((s, i) => T(ctx, io, s, 9, 127 + i * 8, 138, i === 1 && b ? C.cyan : i === 3 ? C.dim : C.white));
  }
  // the map, and the numbers under it
  card(ctx, COL.r.x, 32, COL.r.w, 99, 'TRACK MAP', io, cur && cur.ready ? '3D' : '');
  const mr = { x: COL.r.x + 2, y: 42, w: COL.r.w - 4, h: 87 };
  mapIn(ctx, io, mr, cur && cur.track ? shapeFor({ track: cur.track }) : null, t, cur && cur.hazard, !cur ? 'NO TRACK' : cur.failed ? 'NO COURSE HERE' : 'SURVEYING...');
  card(ctx, COL.r.x, 134, COL.r.w, 29, null, io);
  if (cur) {
    const cells = [['LENGTH', cur.length != null ? km(cur.length) : '--'], ['LAPS', cur.laps != null ? (ui.page === EVENTS && lapsChoosable(cur) ? `<${lapsFor(ui, cur)}>` : String(cur.laps)) : '--'] /* (< > : left and right set it) */, ['HEIGHT', cur.track ? heightText(cur.track) : '--'], ['HAZARD', cur.hazard ? cur.hazard.toUpperCase() : cur.ready ? 'NONE' : '--']];
    cells.forEach(([l, v], i) => { const x = COL.r.x + 5 + i * 39; T(ctx, io, l, x, 137, 36, C.dim2); T(ctx, io, v, x, 144, 36, i === 3 && cur.hazard ? C.orange : C.white); });
    T(ctx, io, `${(cur.discipline === 'built' ? 'BUILT RACEWAY' : cur.discipline).toUpperCase()}  ·  ${cur.name.toUpperCase()}`, COL.r.x + 5, 154, COL.r.w - 10, C.dim);
  }
}
const heightText = (tr) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < tr.pts.length; i += 4) { const p = tr.pts[i], h = p.z != null ? p.z : p.g != null ? p.g : 0; lo = Math.min(lo, h); hi = Math.max(hi, h); } const r = hi - lo; return r < 6 ? 'FLAT' : `${Math.round(r)} M`; };
/** A map box: the shape turning, or why there isn't one yet. */
function mapIn(ctx, io, r, shape, t, hz, msg) {
  if (shape) { drawShape(ctx, shape, r, t, { hazard: hz }); return; }
  rect(ctx, [10, 12, 19], r.x, r.y, r.w, r.h, 0.96); frame(ctx, C.rule, r.x, r.y, r.w, r.h, 0.55);
  hazard(ctx, r.x + 2, r.y + r.h - 5, r.w - 4, 3, 0.35);
  T(ctx, io, msg.replace('...', '.'.repeat(1 + (Math.floor(t * 3) % 3))), r.x + 4, r.y + Math.round(r.h / 2) - 3, r.w - 8, C.dim);
}

// ───────── TRACKS ─────────
function pageTracks(ctx, io, ui, m, t) {
  const tr = m.tracks, top = keepTop(ui, tr.length), sel = pickOf(ui, m), cur = tr[sel], N = VISIBLE[TRACKS], RH = 11;
  card(ctx, COL.l.x, 32, COL.l.w, 98, 'TRACKS KNOWN', io, tr.length > N ? `${sel + 1}/${tr.length}` : String(tr.length));
  if (!tr.length) T(ctx, io, 'NONE YET: RACE ONE', 10, 50, 134, C.dim);
  for (let i = 0; i < N && top + i < tr.length; i++) {
    const q = tr[top + i], y = 43 + i * RH, on = top + i === sel, hov = ui.hover && ui.hover.kind === 'row' && ui.hover.i === top + i;
    rowGround(ctx, 6, y, 142, RH - 1, on, hov);
    const code = q.kind === 'built' ? 'BLT' : q.kind === 'tube' ? 'TUB' : q.kind === 'p2p' ? 'RUN' : 'CIR', tag = q.here ? 'HERE' : 'AWAY';
    T(ctx, io, code, 11, y + 3, 14, on ? C.yellow : C.gold);
    T(ctx, io, tag, 144 - 18, y + 3, 18, q.here ? C.green : C.dim2, 1, true);
    T(ctx, io, q.name.toUpperCase(), 28, y + 3, 92, on ? C.white : C.dim);
    io.hit('row', top + i, 6, y, 142, RH - 1);
    if (on) offer(io, [6, y, 142, RH - 1], [textBox(q.name.toUpperCase(), 28, y + 3, Math.min(92, textWidth(cutPx(q.name.toUpperCase(), 92))))], [4, 32, 146, 98]);
  }
  card(ctx, COL.l.x, 133, COL.l.w, 30, null, io);
  if (cur) {
    const b = cur.best, med = cur.record ? cur.record.medals : { gold: 0, silver: 0, bronze: 0 };
    T(ctx, io, `BEST TOTAL ${b ? fmtTime(b.total) : '--'}`, 9, 135, 138, b ? C.cyan : C.dim);
    T(ctx, io, `BEST LAP ${b && b.lap != null ? fmtTime(b.lap) : '--'}`, 9, 142, 138, b ? C.cyan : C.dim);
    // medals: a small square each in gold, silver, bronze, with its count
    [['gold', C.gold], ['silver', C.silver], ['bronze', C.bronze]].forEach(([k, c], i) => { const x = 9 + i * 30; rect(ctx, c, x, 150, 4, 4); T(ctx, io, String(med[k]), x + 6, 150, 18, C.white); });
    T(ctx, io, cur.venue ? cur.venue.toUpperCase() : 'VENUE UNKNOWN', 100, 150, 46, C.dim2, 1, true);
  }
  const head = cur ? `${km(cur.length)}${cur.laps > 1 && cur.kind !== 'p2p' ? `  ${lapsFor(ui, cur)} LAPS` : ''}${cur.hazard ? `  ${cur.hazard.toUpperCase()}` : ''}` : '';
  card(ctx, COL.r.x, 32, COL.r.w, 77, 'TRACK MAP', io, head.trim());
  const shape = cur ? shapeFor(cur) : null;
  mapIn(ctx, io, { x: COL.r.x + 2, y: 42, w: COL.r.w - 4, h: 65 }, shape, t, cur && cur.hazard, cur ? 'NO MAP KEPT FOR THIS ONE' : 'NO TRACK');
  card(ctx, COL.r.x, 112, COL.r.w, 22, null, io);
  if (shape) drawElevation(ctx, io, shape, { x: COL.r.x + 2, y: 114, w: COL.r.w - 4, h: 18 }); else T(ctx, io, 'NO HEIGHT KEPT', COL.r.x + 6, 120, 150, C.dim);
  card(ctx, COL.r.x, 137, COL.r.w, 26, null, io);
  const sp = cur && cur.best && cur.best.splits ? cur.best.splits : null;
  if (sp && sp.length) {
    const per = 5, shown = sp.slice(0, per * 2);
    shown.forEach((s, i) => { const x = COL.r.x + 6 + (i % per) * 31, y = 140 + Math.floor(i / per) * 8; T(ctx, io, short(s), x, y, 30, C.white); });
    if (sp.length > per * 2) T(ctx, io, `+${sp.length - per * 2}`, COL.r.x + COL.r.w - 20, 156, 16, C.dim, 1, true);
    T(ctx, io, 'SPLITS BY GATE', COL.r.x + 6, 156, 90, C.dim2);
  } else T(ctx, io, cur && cur.best ? 'NO SPLITS KEPT' : 'NO SPLITS: SET A TIME', COL.r.x + 6, 146, 150, C.dim);
}

// ───────── GARAGE ─────────
const drawBars = (ctx, io, x, y, w, c, lab = 44) => BAR_NAMES.forEach(([key, name], i) => {
  const yy = y + i * 7, v = c.bars[key];
  T(ctx, io, name, x, yy, lab, C.dim);
  rect(ctx, C.card2, x + lab + 2, yy + 1, w - lab - 22, 3, 0.95);
  rect(ctx, i === 4 ? C.dim : i === 2 ? C.cyan : C.orange, x + lab + 2, yy + 1, Math.max(1, Math.round((w - lab - 22) * v)), 3);
  T(ctx, io, String(Math.round(v * 100)), x + w - 16, yy, 16, C.white, 1, true);
});
/** The turntable under a craft's picture: two ellipses and a tick that goes round with it. */
function turntable(ctx, r, t) {
  const cx = r.x + Math.round(r.w / 2), cy = r.y + Math.round(r.h * 0.7), rx = Math.round(r.w * 0.34), ry = Math.round(r.h * 0.13);
  rect(ctx, [10, 12, 19], r.x, r.y, r.w, r.h, 0.96); frame(ctx, C.rule, r.x, r.y, r.w, r.h, 0.55);
  for (let y = r.y + 2; y < r.y + r.h - 1; y += 4) rect(ctx, C.card, r.x + 1, y, r.w - 2, 1, 0.7);
  pixelEllipse(ctx, C.dim2, cx, cy, rx, ry, 0.9); pixelEllipse(ctx, C.red, cx, cy, rx - 4, Math.max(1, ry - 2), 0.7);
  const a = t * 0.55; rect(ctx, C.yellow, cx + Math.round(Math.cos(a) * rx), cy + Math.round(Math.sin(a) * ry), 2, 2);
}
/** How many craft rows a list shows at once (the garage page and the craft stage), and the first row shown for a pick: the pick stays in the window. */
const CRAFT_ROWS = 4;
const windowTop = (sel, n) => Math.max(0, Math.min(sel - 2, n - CRAFT_ROWS));
function pageGarage(ctx, io, ui, m, t) {
  const cr = m.crafts, sel = pickOf(ui, m), cur = cr[sel], RH = 15;
  card(ctx, COL.l.x, 32, COL.l.w, 89, 'CRAFT FOR HIRE', io, `${sel + 1}/${cr.length}`);
  // (five rows to a page: the list scrolls with the pick, the rows after the fourth craft's moved up; the own-speeder row is the page's last)
  const top = windowTop(sel, cr.length);
  cr.forEach((c, i) => {
    if (i < top || i >= top + CRAFT_ROWS) return;
    const y = 43 + (i - top) * RH, on = i === sel, hov = ui.hover && ui.hover.kind === 'row' && ui.hover.i === i;
    rowGround(ctx, 6, y, 142, RH - 1, on, hov);
    T(ctx, io, c.label, 12, y + 1, 84, on ? C.white : C.dim);
    if (c.selected) T(ctx, io, 'NEXT RACE', 144 - 40, y + 1, 40, C.green, 1, true);
    T(ctx, io, c.hire ? `HIRE ${num(c.hire)} CR` : 'HIRE INCLUDED IN ENTRY', 12, y + 8, 130, on ? C.sub : C.dim2);
    io.hit('row', i, 6, y, 142, RH - 1);
    if (on) offer(io, [6, y, 142, RH - 1], [textBox(c.label, 12, y + 2)], [4, 32, 146, 89]);
  });
  // (a speeder of your own, kept in the ship, is still to come: TODO)
  const y = 43 + Math.min(cr.length, CRAFT_ROWS) * RH;
  rect(ctx, C.card, 6, y, 142, RH - 1, 0.5); hazard(ctx, 6, y + RH - 2, 142, 1, 0.3);
  T(ctx, io, 'YOUR OWN SPEEDER', 12, y + 1, 100, C.dim2); T(ctx, io, 'COMING', 144 - 24, y + 1, 24, C.dim2, 1, true); T(ctx, io, 'CARRIED IN THE SHIP', 12, y + 7, 130, C.dim2);
  card(ctx, COL.l.x, 124, COL.l.w, 39, null, io);
  if (cur) {
    wrapPx(cur.blurb.toUpperCase(), 136).slice(0, 4).forEach((s, i) => T(ctx, io, s, 9, 127 + i * 7, 138, C.white));
    T(ctx, io, cur.selected ? 'YOUR CRAFT FOR THE NEXT RACE' : 'ENTER: USE FOR THE NEXT RACE', 9, 156, 138, cur.selected ? C.green : C.yellow);
  }
  card(ctx, COL.r.x, 32, COL.r.w, 80, cur ? cur.label : 'CRAFT', io, 'TURNTABLE');
  const tr = { x: COL.r.x + 2, y: 42, w: COL.r.w - 4, h: 68 };
  turntable(ctx, tr, t);
  const pic = cur && io.preview ? io.preview(cur.id, tr.w, tr.h) : null;
  if (pic && ctx.drawImage) ctx.drawImage(pic, tr.x, tr.y);
  card(ctx, COL.r.x, 115, COL.r.w, 48, null, io);
  if (cur) {
    drawBars(ctx, io, COL.r.x + 6, 119, COL.r.w - 12, cur);
    T(ctx, io, `TOP ${Math.round(topSpeed(false, cur.id))}  BOOST ${Math.round(topSpeed(true, cur.id))} M/S`, COL.r.x + 6, 155, COL.r.w - 12, C.dim);
  }
}

// ───────── CAREER ─────────
function pageCareer(ctx, io, ui, m) {
  const lic = m.license, R = m.racing;
  card(ctx, COL.l.x, 32, COL.l.w, 60, 'RACING LICENSE', io, `${lic.points} PTS`);
  bold(ctx, lic.license.name, 10, 43, C.yellow, 1, 0.2);
  T(ctx, io, lic.license.unlocks, 10, 57, 134, C.white);
  rect(ctx, C.card2, 10, 66, 134, 5); rect(ctx, C.red, 10, 66, Math.max(1, Math.round(134 * lic.into)), 5);
  T(ctx, io, lic.next ? `NEXT: ${lic.next.name} AT ${lic.next.points} PTS (${lic.toNext} TO GO)` : 'THE TOP LICENSE', 10, 74, 134, lic.next ? C.dim : C.green);
  T(ctx, io, 'FINISH 1  PODIUM 3  WIN 4 POINTS', 10, 82, 134, C.dim2);
  card(ctx, COL.l.x, 95, COL.l.w, 68, null, io);
  LICENSES.forEach((q, i) => {
    const y = 97 + i * 16, got = lic.level >= q.level, now_ = lic.level === q.level;
    rect(ctx, now_ ? C.redD : C.card2, 6, y, 142, 14, now_ ? 0.98 : 0.6);
    if (now_) rect(ctx, C.red, 6, y, 2, 14);
    rect(ctx, got ? C.green : C.dim2, 11, y + 4, 4, 4, got ? 1 : 0.6);
    T(ctx, io, q.name, 19, y + 2, 60, got ? C.white : C.dim2);
    T(ctx, io, `${q.points} PTS`, 144 - 40, y + 2, 40, got ? C.dim : C.dim2, 1, true);
    T(ctx, io, q.unlocks, 19, y + 8, 124, now_ ? C.sub : got ? C.dim : C.dim2);
  });
  card(ctx, COL.r.x, 32, COL.r.w, 80, 'CAREER', io, null);
  m.career.forEach(([l, v], i) => { const y = 43 + i * 7; T(ctx, io, l, COL.r.x + 7, y, 90, C.dim); T(ctx, io, v, COL.r.x + 100, y, COL.r.w - 106, C.white, 1, true); });
  card(ctx, COL.r.x, 115, COL.r.w, 48, 'BEST PLACINGS', io);
  [['circuit', 'CIRCUIT'], ['p2p', 'RUN'], ['built', 'BUILT']].forEach(([k, l], i) => {
    const b = R.best[k], y = 126 + i * 8;
    T(ctx, io, l, COL.r.x + 7, y, 36, C.dim);
    T(ctx, io, b ? ord(b.place) : '--', COL.r.x + 46, y, 20, b ? C.gold : C.dim2);
    T(ctx, io, b ? b.name.toUpperCase() : 'NOT RACED', COL.r.x + 68, y, COL.r.w - 74, b ? C.white : C.dim2);
  });
  const used = Object.entries(R.craft).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id, n]) => `${(m.crafts.find((c) => c.id === id) || { label: id }).label} ${n}`).join('  ');
  T(ctx, io, used ? `RACED IN ${used}` : 'NO RACES FLOWN YET', COL.r.x + 7, 152, COL.r.w - 14, C.dim);
}

// ───────── DISCIPLINES ─────────
function pageDiscs(ctx, io, ui, m, t) {
  const ds = m.disciplines, sel = pickOf(ui, m), cur = ds[sel], RH = 16;
  card(ctx, COL.l.x, 32, COL.l.w, 131, 'RACE KINDS', io, `${ds.filter((d) => d.status === 'open').length} OPEN`);
  ds.forEach((d, i) => {
    const y = 43 + i * 17, on = i === sel, open = d.status === 'open', hov = ui.hover && ui.hover.kind === 'row' && ui.hover.i === i;
    rowGround(ctx, 6, y, 142, RH, on, hov);
    rect(ctx, open ? C.green : C.dim2, 11, y + 5, 5, 5, open ? 1 : 0.5);
    if (!open) { rect(ctx, C.bg, 12, y + 6, 3, 3); }
    T(ctx, io, d.name, 20, y + 2, 92, open ? C.white : on ? C.dim : C.dim2);
    T(ctx, io, open ? 'OPEN' : 'COMING', 144 - 28, y + 2, 28, open ? C.green : on ? C.dim : C.dim2, 1, true);
    T(ctx, io, d.id === 'ground' ? 'CIRCUITS, RUNS, TRIALS' : d.id === 'built' ? 'ELEVATED DECKS' : d.id === 'water' ? 'THE SEA, AT OCEAN STATIONS' : d.id === 'tube' ? 'TUBES, HALF-PIPES, LOOPS' : d.id === 'cloud' ? 'YOUR SHIP, AT AEROSTATS' : 'ASSETS BEING MADE', 20, y + 9, 120, on ? C.sub : C.dim2);
    io.hit('row', i, 6, y, 142, RH);
    if (on) offer(io, [6, y, 142, RH], [textBox(d.name, 20, y + 3)], [4, 32, 146, 131]);
  });
  card(ctx, COL.r.x, 32, COL.r.w, 131, cur ? cur.name : '', io);
  if (cur) {
    const open = cur.status === 'open';
    // the banner: open ones in green stripes, coming ones in hazard stripes
    rect(ctx, open ? [30, 70, 48] : [30, 28, 16], COL.r.x + 3, 44, COL.r.w - 6, 14, 0.95);
    if (open) { for (let x = 0; x < COL.r.w - 6; x += 6) rect(ctx, C.green, COL.r.x + 3 + x, 44, 2, 14, 0.5); } else hazard(ctx, COL.r.x + 3, 44, COL.r.w - 6, 14, 0.55);
    const st = open ? 'OPEN NOW' : 'COMING SOON', sw = textWidth(st) + 12;
    rect(ctx, C.bg, COL.r.x + Math.round((COL.r.w - sw) / 2), 47, sw, 8, 0.95);
    T(ctx, io, st, COL.r.x + Math.round((COL.r.w - sw) / 2) + 6, 49, sw - 8, open ? C.green : C.yellow);
    wrapPx(cur.blurb.toUpperCase(), COL.r.w - 14).slice(0, 5).forEach((s, i) => T(ctx, io, s, COL.r.x + 7, 63 + i * 7, COL.r.w - 12, C.white));
    const here = open ? m.events.filter((e) => e.discipline === cur.id).length : 0;
    T(ctx, io, open ? `EVENTS HERE: ${here}` : 'THE ASSETS ARE BEING MADE', COL.r.x + 7, 101, COL.r.w - 12, open ? C.yellow : C.dim);
    // a placeholder for the discipline's art
    const ar = { x: COL.r.x + 7, y: 112, w: COL.r.w - 14, h: 44 };
    rect(ctx, [10, 12, 19], ar.x, ar.y, ar.w, ar.h, 0.96); frame(ctx, C.rule, ar.x, ar.y, ar.w, ar.h, 0.6);
    if (!open) { for (let i = 0; i < ar.w; i += 6) line(ctx, C.dim2, ar.x + i, ar.y + ar.h - 2, ar.x + Math.min(ar.w - 1, i + ar.h - 4), ar.y + 2, 0.18); }
    const lockT = open ? (cur.id === 'built' ? 'PRO LICENSE' : cur.id === 'water' ? 'ROOKIE LICENSE · CLUB FOR THE RUN' : cur.id === 'tube' ? 'ROOKIE LICENSE · TIME TRIAL' : cur.id === 'cloud' ? 'ROOKIE LICENSE · YOUR OWN SHIP' : 'ROOKIE LICENSE') : 'ELITE LICENSE';
    T(ctx, io, open ? 'TRACK PICTURE: LIVE ON EVENTS' : 'PICTURE: COMING WITH THE ASSETS', ar.x + 6, ar.y + 14, ar.w - 12, C.dim);
    T(ctx, io, lockT, ar.x + 6, ar.y + 26, ar.w - 12, open ? C.green : C.dim2);
  }
}

// ───────── the craft choice ─────────
function craftStage(ctx, io, ui, m, t) {
  rect(ctx, [0, 0, 0], 0, 17, 320, 148, 0.72);
  const x = 30, y = 36, w = 260, h = 118, ev = m.events[pickOf({ ...ui, page: EVENTS }, m)];
  rect(ctx, C.card, x, y, w, h, 0.99); frame(ctx, C.red, x, y, w, h, 1);
  rect(ctx, C.red, x, y, w, 11); slant(ctx, C.redD, x + w - 90, y, 94, 11, 6);
  strong(ctx, io, `CHOOSE YOUR CRAFT ${ui.pick + 1}/${m.crafts.length}`, x + 6, y + 3, 120, C.white);
  if (ev) T(ctx, io, ev.kind, x + w - 86, y + 3, 80, C.yellow, 1, true);
  const top = windowTop(ui.pick, m.crafts.length); // (four rows to a window, as the blurb stands under them)
  m.crafts.forEach((c, i) => {
    if (i < top || i >= top + CRAFT_ROWS) return;
    const yy = y + 15 + (i - top) * 14, on = i === ui.pick, hov = ui.hover && ui.hover.kind === 'cpick' && ui.hover.i === i;
    rowGround(ctx, x + 4, yy, 82, 13, on, hov);
    T(ctx, io, c.label, x + 10, yy + 4, 52, on ? C.white : C.dim);
    if (c.selected) T(ctx, io, 'LAST', x + 82 - 20, yy + 4, 20, C.green, 1, true);
    io.hit('cpick', i, x + 4, yy, 82, 13);
    if (on) offer(io, [x + 4, yy, 82, 13], [textBox(c.label, x + 10, yy + 4)], [x + 1, y + 12, w - 2, h - 13]);
  });
  const cur = m.crafts[ui.pick], pr = { x: x + 90, y: y + 14, w: 166, h: 58 };
  turntable(ctx, pr, t);
  const pic = cur && io.preview ? io.preview(cur.id, pr.w, pr.h) : null;
  if (pic && ctx.drawImage) ctx.drawImage(pic, pr.x, pr.y);
  if (cur) {
    // the five bars in a row, each a label over a bar
    const bw = 31, gap = 2;
    BAR_NAMES.forEach(([key, name], i) => {
      const bx = x + 90 + i * (bw + gap), v = cur.bars[key];
      T(ctx, io, name, bx, y + 76, bw, C.dim);
      rect(ctx, C.card2, bx, y + 83, bw, 3, 0.95); rect(ctx, i === 4 ? C.dim : i === 2 ? C.cyan : C.orange, bx, y + 83, Math.max(1, Math.round(bw * v)), 3);
    });
    wrapPx(cur.blurb.toUpperCase(), 80).slice(0, 5).forEach((s, i) => T(ctx, io, s, x + 6, y + 74 + i * 7, 80, C.dim));
  }
  if (ev) T(ctx, io, ev.practice ? 'FREE · YOUR BEST TIME IS KEPT' : `ENTRY ${num(ev.fee)} CR  ·  YOU HAVE ${num(m.credits)} CR`, x + 90, y + 91, 166, ev.fee > m.credits && !ev.practice ? C.redL : C.white);
  // the buttons
  const go = ui.hover && ui.hover.kind === 'cgo', bk = ui.hover && ui.hover.kind === 'cback';
  slant(ctx, go ? C.redL : C.red, x + 90, y + 101, 100, 12, 4);
  strong(ctx, io, `${io.labels.choose} TAKE THE GRID`, x + 98, y + 105, 88, C.white);
  io.hit('cgo', 0, x + 90, y + 101, 100, 12);
  slant(ctx, bk ? C.card2 : C.bg, x + 196, y + 101, 56, 12, 4, 0.9); frame(ctx, C.rule, x + 196, y + 101, 56, 12, 0.5);
  T(ctx, io, `${io.labels.back} BACK`, x + 204, y + 105, 44, C.dim);
  io.hit('cback', 0, x + 196, y + 101, 56, 12);
}

/**
 * Draw the hub on a recording or a real context (panel coordinates: 320x180, centered in the layer). m: the model (racinghub.js hubModel); ui: the state (newHub); t: the clock (s);
 * o: { pad (a controller is connected), labels ({ choose, back, tabPrev, tabNext }), preview (id, w, h) => a canvas | null, boxes (an array: the text boxes drawn), ptr (draw the pointer, default true) }.
 * Returns { hits, boxes }: what the pointer can point at, and every text box drawn.
 */
export function drawRacingHub(ctx, m, ui, t, o = {}) {
  const hits = [], pad = !!o.pad, labels = o.labels || (pad ? { choose: 'A', back: 'B', tabPrev: 'LB', tabNext: 'RB' } : { choose: 'ENTER', back: 'ESC', tabPrev: 'Q', tabNext: 'E' });
  const verb = ui.stage === 'craft' ? 'START' : ['RACE', 'TRACK', 'USE CRAFT', '', 'OPEN'][ui.page];
  const hint = ui.stage === 'craft' ? sep('UP/DOWN CRAFT  ENTER TAKE THE GRID  ESC BACK') : sep(`Q/E PAGES  UP/DOWN PICK  ${verb ? `ENTER ${verb}  ` : ''}ESC BACK`);
  const sink = o.boxes || [], io = { hits, boxes: sink, labels, hint, preview: o.preview || null, ptr: o.ptr !== false, hit: (kind, i, x, y, w, h) => hits.push({ kind, i, x, y, w, h }) };
  if (io.ptr) ptrReset();
  ui.t = t;
  if (ui.stage === 'craft') io.boxes = []; // (the page under the craft choice is dimmed behind it: its lines are not the choice's to clear)
  drawFrame(ctx, io, ui, m, t);
  if (ui.page === EVENTS) pageEvents(ctx, io, ui, m, t);
  else if (ui.page === TRACKS) pageTracks(ctx, io, ui, m, t);
  else if (ui.page === GARAGE) pageGarage(ctx, io, ui, m, t);
  else if (ui.page === CAREER) pageCareer(ctx, io, ui, m);
  else pageDiscs(ctx, io, ui, m, t);
  if (ui.stage === 'craft') { hits.length = 0; io.boxes = sink; craftStage(ctx, io, ui, m, t); } // (the choice is over the page: only its own parts can be pointed at)
  // the pointer: it morphs round the words of what's picked, or of the tab or the button it's over
  if (io.ptr) {
    if (ui.hover && ui.stage !== 'craft' && (ui.hover.kind === 'tab' || ui.hover.kind === 'back')) {
      const h = ui.hover, label = h.kind === 'tab' ? PAGES[h.i] : `${labels.back} BACK`, tx = h.kind === 'tab' ? h.x + L.tabs.pad - 1 : h.x + 6;
      ptrOffer([h.x, h.y, h.w, h.h], [textBox(label, tx, h.y + 3)], [0, 0, 320, 180]);
    } else if (ui.hover && ui.stage === 'craft' && (ui.hover.kind === 'cgo' || ui.hover.kind === 'cback')) {
      const h = ui.hover;
      ptrOffer([h.x, h.y, h.w, h.h], [textBox(h.kind === 'cgo' ? `${labels.choose} TAKE THE GRID` : `${labels.back} BACK`, h.x + 8, h.y + 4)], [0, 0, 320, 180]);
    }
    drawPointer(ctx, `racing:${ui.page}:${ui.stage || ''}`, PX, PY, 1, [-PX, -PY, UW, UH]);
  }
  return { hits, boxes: sink };
}
