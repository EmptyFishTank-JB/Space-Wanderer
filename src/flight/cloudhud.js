// GAS GIANT CLOUD RACING: the race's HUD, laid over the ship's own (docs/cloud-racing/), on the UI layer (UW x UH units, src/render/ui.js), in the racing HUD's
// look (speederhud.js: its big pixel digits, its colors, its place names, race.js's clock and split formats) but placed round the ship's HUD, which stays:
//   top right   the clock, the split to your best at each gate, your place, the lap and the gate, and the standings under them
//   right       the air: a tailwind or a headwind (the stream you are in, along your way), a strike cell charging near you
//   on the view the next gate bracketed (its ring's size on the screen), the one after it a small diamond; off the screen, an arrow at the edge toward it; a
//               cell charging, a red mark on its column
//   middle      the start box (fly to it, hold), the lights and GO, a missed gate, a strike, a jump start; the finish card with the standings and the faction's league
// Pure apart from drawing: cloudHudLayout(W, H) is plain numbers (tested for overlaps); draw takes PilotCloud's hud().
import { UW, UH } from '../render/ui.js';
import { rect, text, textWidth, clamp01, line } from '../render/gfx.js';
import { fmtTime, fmtSplit } from './race.js';
import { placeName } from './speederhud.js';
import { polyFill } from './hudgrid.js';

const C = { white: [238, 246, 250], dim: [120, 150, 142], orange: [255, 150, 50], amber: [245, 205, 110], green: [130, 240, 170], red: [255, 100, 85], cyan: [110, 215, 255], violet: [200, 140, 255], shade: [6, 8, 10] };
const tw = textWidth;
function big(ctx, str, x, y, c, k = 2, align = 'l', a = 1) {
  const w = tw(str) * k, x0 = align === 'c' ? x - w / 2 : align === 'r' ? x - w : x;
  if (ctx.fine && ctx.k >= 1.25) { ctx.fine(ctx, str, Math.round(x0), Math.round(y), c, a, k); return; }
  ctx.save(); ctx.translate(Math.round(x0), Math.round(y)); ctx.scale(k, k); text(ctx, str, 0, 0, c, a); ctx.restore();
}
const mid = (ctx, s, cx, y, c, a = 1) => text(ctx, s, Math.round(cx - tw(s) / 2), y, c, a);

/** Where each part sits on a layer of W x H: plain rectangles { x, y, w, h }. */
export function cloudHudLayout(W = UW, H = UH) {
  // (the ship HUD's own stays where it is: its height, climb and g in the top right corner, its place's coordinates under the heading tape, its altitude tape
  // down the right edge, the fuel and the status lamps under the tape, the dashboard along the bottom; the race's column stands just left of the tape, under them)
  const m = 5, right = 59, bw = 78, x = W - right - bw;
  return {
    m,
    clock: { x, y: m + 32, w: bw, h: 28 },
    air: { x: x - 30, y: m + 62, w: bw + 30, h: 16 },
    board: { x, y: m + 80, w: bw, h: 8 + 7 * 5 },
    center: { x: Math.round(W / 2) - 70, y: Math.round(H * 0.3), w: 140, h: 40 },
    msg: { y: Math.round(H * 0.5) },
    card: { x: Math.round(W / 2) - 82, y: Math.round(H * 0.07), w: 164 },
  };
}

/** The next gate's bracket on the view: four corners round its ring (r px), the distance under it. */
function bracket(ctx, q, c, a) {
  const s = Math.max(4, Math.min(60, q.r)), k = Math.max(2, Math.round(s * 0.35)), x0 = Math.round(q.x - s), x1 = Math.round(q.x + s), y0 = Math.round(q.y - s), y1 = Math.round(q.y + s);
  for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) { line(ctx, c, x, y, x + dx * k, y, a); line(ctx, c, x, y, x, y + dy * k, a); }
}
/** An arrow at the layer's edge pointing toward an off-screen point (ang: on the screen, 0 right, counter-clockwise up). */
function edgeArrow(ctx, ang, W, H, c) {
  const cx = W / 2, cy = H / 2, rx = W / 2 - 16, ry = H / 2 - 16, dx = Math.cos(ang), dy = -Math.sin(ang), k = Math.min(rx / Math.max(1e-6, Math.abs(dx)), ry / Math.max(1e-6, Math.abs(dy)));
  const x = cx + dx * k, y = cy + dy * k, r = 6, co = dx, si = dy;
  const P = [[r, 0], [-r * 0.7, r * 0.7], [-r * 0.3, 0], [-r * 0.7, -r * 0.7]].map(([u, v]) => [x + u * co - v * si, y + u * si + v * co]);
  polyFill(ctx, c, P);
}

/** The HUD. h: PilotCloud's hud(); null draws nothing. */
export function drawCloudHud(ctx, h, W = UW, H = UH) {
  if (!h) return;
  const L = cloudHudLayout(W, H), t = h.now || 0, cx = Math.round(W / 2);
  const sh = (r, a = 0.55) => rect(ctx, C.shade, r.x - 2, r.y - 1, r.w + 4, r.h + 2, a);
  // ── on the view: the next gate, the one after, the charging cells
  if (h.next && h.phase !== 'done' && h.finished == null) {
    if (h.next.on) { bracket(ctx, h.next, C.cyan, 0.95); const d = h.next.d >= 1000 ? `${(h.next.d / 1000).toFixed(1)} KM` : `${Math.round(h.next.d / 10) * 10} M`; mid(ctx, d, h.next.x, Math.round(h.next.y + Math.max(4, Math.min(60, h.next.r)) + 3), C.cyan); }
    else edgeArrow(ctx, h.next.ang, W, H, C.cyan);
  }
  if (h.after && h.after.on && h.finished == null) polyFill(ctx, C.amber, [[h.after.x, h.after.y - 3], [h.after.x + 3, h.after.y], [h.after.x, h.after.y + 3], [h.after.x - 3, h.after.y]], 0.7);
  for (const q of h.cells || []) if (q.on) { const a = 0.5 + 0.5 * Math.sin(t * 20) ** 2; rect(ctx, C.red, Math.round(q.x) - 1, Math.round(q.y) - 6, 3, 9, a); rect(ctx, C.red, Math.round(q.x) - 1, Math.round(q.y) + 5, 3, 2, a); }
  // ── top right: the clock, the split, place, lap and gate (gone under the finish card)
  if (h.finished == null) {
  sh({ ...L.clock, h: L.clock.h });
  const clock = h.phase === 'stage' || h.phase === 'grid' ? fmtTime(0) : h.finished != null ? fmtTime(h.finished) : fmtTime(h.t + (h.penalty || 0));
  big(ctx, clock, L.clock.x + L.clock.w - 2, L.clock.y + 1, h.finished != null ? C.amber : C.white, 2, 'r');
  if (h.split != null && h.splitAge < 3.5) { const c = h.split <= 0 ? C.green : C.red, s = fmtSplit(h.split); text(ctx, s, L.clock.x + L.clock.w - 2 - tw(s), L.clock.y + 13, c); }
  else if (h.best) { const s = `BEST ${fmtTime(h.best)}`; text(ctx, s, L.clock.x + L.clock.w - 2 - tw(s), L.clock.y + 13, C.dim); }
  if (h.penalty > 0) text(ctx, `+${h.penalty}S`, L.clock.x, L.clock.y + 13, C.red);
  const where = `${h.practice ? 'TRIAL' : `P${h.place}/${h.of}`}  LAP ${h.lap}/${h.laps}  G ${Math.min(h.gate, h.gates)}/${h.gates}`;
  text(ctx, where, L.clock.x + L.clock.w - 2 - tw(where), L.clock.y + 21, h.place === 1 && !h.practice ? C.amber : C.cyan);
  }
  // ── the standings
  if (!h.practice && h.board && h.board.length && h.finished == null) {
    const rows = Math.min(5, h.board.length), box = { ...L.board, h: 8 + 7 * rows };
    sh(box, 0.45);
    text(ctx, 'STANDINGS', box.x + 1, box.y + 1, C.dim);
    h.board.slice(0, rows).forEach((b, i) => { const s = `${b.place} ${b.name.slice(0, 10)}`; text(ctx, s, box.x + 1, box.y + 9 + i * 7, b.you ? C.orange : C.white); if (b.gap) text(ctx, b.gap, box.x + box.w - 1 - tw(b.gap), box.y + 9 + i * 7, C.dim); });
  }
  // ── the air: the stream along your way, a cell charging
  if (h.air && h.phase !== 'done' && h.finished == null) {
    const y0 = L.air.y;
    if (Math.abs(h.air.along) >= 4) {
      const tail = h.air.along > 0, s = `${tail ? 'TAILWIND' : 'HEADWIND'} ${Math.round(Math.abs(h.air.along))} M/S`, c = tail ? C.green : C.red;
      rect(ctx, C.shade, L.air.x + L.air.w - tw(s) - 4, y0 - 1, tw(s) + 6, 8, 0.5); text(ctx, s, L.air.x + L.air.w - 1 - tw(s), y0, c);
      if (!tail && h.air.climb) { const q = 'CLIMB OUT OF IT'; text(ctx, q, L.air.x + L.air.w - 1 - tw(q) - tw(s) - 6, y0, C.dim); }
    } else if (h.air.near) { const s = `STREAM ${h.air.near > 0 ? 'ABOVE' : 'BELOW'}`; text(ctx, s, L.air.x + L.air.w - 1 - tw(s), y0, C.dim); }
    if (h.warn) {
      const a = 0.6 + 0.4 * Math.sin(t * 18) ** 2, s = h.warn.inside ? 'LIGHTNING: MOVE!' : `LIGHTNING ${h.warn.d >= 1000 ? `${(h.warn.d / 1000).toFixed(1)} KM` : `${Math.round(h.warn.d / 10) * 10} M`}`;
      rect(ctx, C.shade, L.air.x + L.air.w - tw(s) - 4, y0 + 8, tw(s) + 6, 8, 0.6); text(ctx, s, L.air.x + L.air.w - 1 - tw(s), y0 + 9, h.warn.inside ? C.red : C.violet, a);
    }
  }
  // ── the middle: the box, the lights and GO, the messages
  if (h.phase === 'stage') {
    const s1 = h.inBox > 0 ? 'HOLD IN THE START BOX' : 'FLY TO THE START BOX', s2 = h.inBox > 0 ? 'THE LIGHTS ARE COMING' : `${h.boxDist >= 1000 ? `${(h.boxDist / 1000).toFixed(1)} KM` : `${Math.round(h.boxDist / 10) * 10} M`} · UNDER 90 M/S · LIGHTS IN ${Math.max(0, Math.ceil(h.stageLeft))} S`;
    rect(ctx, C.shade, cx - Math.round(tw(s2) / 2) - 4, L.center.y - 2, tw(s2) + 8, 20, 0.6);
    mid(ctx, s1, cx, L.center.y, h.inBox > 0 ? C.green : C.amber); mid(ctx, s2, cx, L.center.y + 9, C.white);
  } else if (h.phase === 'grid' && h.count != null) {
    const n = Math.max(1, Math.min(3, h.count)), pulse = 0.7 + 0.3 * Math.sin(t * 12);
    big(ctx, String(n), cx, L.center.y - 8, C.red, 6, 'c', pulse);
    for (let i = 0; i < 3; i++) rect(ctx, i < 4 - n ? C.red : [60, 24, 24], cx - 17 + i * 12, L.center.y + 26, 9, 4);
  } else if (h.go) big(ctx, 'GO', cx, L.center.y - 8, C.green, 6, 'c');
  if (h.msg && t - h.msg.t < 2.6 && h.phase !== 'stage') { const a = clamp01(2.6 - (t - h.msg.t)), s = h.msg.text; rect(ctx, C.shade, cx - Math.round(tw(s) / 2) - 3, L.msg.y - 1, tw(s) + 6, 9, 0.5 * a); mid(ctx, s, cx, L.msg.y, h.msg.bad ? C.red : C.amber, a); }
  if (h.flash > 0) rect(ctx, [230, 236, 255], 0, 0, W, H, 0.35 * clamp01(h.flash));
  // ── the finish card
  if (h.finished != null) {
    const r = h.result || {}, list = !h.practice && h.standings ? h.standings : [], lg = h.league || null;
    const lines = [];
    if (h.bestLap != null && h.laps > 1) lines.push(`BEST LAP ${fmtTime(h.bestLap)}`);
    if (r.penalty) lines.push(`PENALTIES +${r.penalty}S (${r.strikes || 0} STRUCK)`);
    if (h.record) lines.push('NEW BEST TIME');
    if (r.prize > 0) lines.push(`PRIZE ${r.prize.toLocaleString('en-US')} CR`); else if (!h.practice && !r.dnf) lines.push('NO PRIZE');
    const box = { ...L.card, h: 34 + lines.length * 8 + (list.length ? 4 + 7 * list.length : 0) + (lg ? 12 + 7 * Math.min(4, lg.rows.length) : 0) + 10 };
    rect(ctx, C.shade, box.x, box.y, box.w, box.h, 0.8); rect(ctx, C.cyan, box.x, box.y, box.w, 1, 0.9);
    const head = h.practice ? 'TIME TRIAL DONE' : r.dnf ? 'DID NOT FINISH' : `FINISHED ${placeName(r.place || h.place)} OF ${h.of}`;
    big(ctx, head, cx, box.y + 5, r.place === 1 && !h.practice ? C.amber : C.white, 1, 'c');
    big(ctx, r.dnf ? '-:--.--' : fmtTime(h.finished), cx, box.y + 14, C.white, 2, 'c');
    lines.forEach((s, i) => mid(ctx, s, cx, box.y + 32 + i * 8, s.startsWith('NEW') ? C.green : s.startsWith('PRIZE') ? C.amber : s.startsWith('PEN') ? C.red : C.dim));
    let y = box.y + 32 + lines.length * 8 + 2;
    list.forEach((q) => {
      const col = q.you ? C.orange : q.out ? C.red : C.white, right = q.out ? 'OUT' : q.time != null ? (q.lead > 0.004 ? `+${q.lead.toFixed(2)}` : fmtTime(q.time)) : q.behind != null ? `${(q.behind / 1000).toFixed(1)} KM TO GO` : '';
      text(ctx, `${q.place} ${q.name.slice(0, 13)}`, box.x + 8, y, col); text(ctx, right, box.x + box.w - 8 - tw(right), y, q.time != null ? col : C.dim); y += 7;
    });
    if (lg) {
      y += 4; mid(ctx, `${lg.name} LEAGUE`, cx, y, C.cyan); y += 8;
      lg.rows.slice(0, 4).forEach((q) => { text(ctx, `${q.pos} ${q.name.slice(0, 14)}`, box.x + 8, y, q.you ? C.orange : C.white); const p = `${q.points} PTS`; text(ctx, p, box.x + box.w - 8 - tw(p), y, C.dim); y += 7; });
    }
    if (h.phase === 'done' && h.closeIn != null) mid(ctx, `BACK TO THE FLIGHT IN ${Math.max(0, Math.ceil(h.closeIn))} S`, cx, box.y + box.h - 8, C.dim);
  }
}
