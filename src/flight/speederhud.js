// The racing HUD for the speeder, drawn on the UI layer (UW x UH units, src/render/ui.js): kept clean and few, readable at 320x180.
//   top left    your place (P3/6), the lap and the gate
//   top middle  the clock, the split to the best time at each gate, the arrow to the next gate and how far
//   top right   the standings (up to eight racers), and under them the gap to the racer ahead and the one behind (a tube race)
//   right       a tube race's cross-section gauge (tubegauge.js): the tube as a ring with you at the bottom and the racers near you round it
//   left        the minimap (racemap.js) under the place, over the drift's charge
//   bottom      a big speed readout, the boost meter and the drift's charge under it; the hull to its left
//   middle      the start lights' count and GO, the finish, a crash
// Pure apart from drawing: layout(W, H) is plain numbers (tested for overlaps), draw takes the numbers of RaceSession.hudData().
import { UW, UH } from '../render/ui.js';
import { rect, text, textWidth, clamp01, px } from '../render/gfx.js';
import { fmtTime, fmtSplit } from './race.js';
import { polyFill } from './hudgrid.js';
import { drawRaceMap, mapRect } from './racemap.js';
import { drawRaceMap3d } from './racemap3d.js';
import { GAUGE, ringPoint } from './tubegauge.js';
import { TINTS } from './speedermesh.js';

const C = { violet: [200, 120, 255], white: [238, 246, 250], dim: [120, 150, 142], orange: [255, 150, 50], amber: [245, 205, 110], green: [130, 240, 170], red: [255, 100, 85], cyan: [110, 215, 255], blue: [140, 190, 255], shade: [6, 8, 10] };
const PLACE = ['', '1ST', '2ND', '3RD', '4TH', '5TH', '6TH', '7TH', '8TH', '9TH'];
export const placeName = (n) => PLACE[n] || `${n}TH`;
/** Text at a whole-number scale (the pixel font is 3 x 5: scaled up it stays blocky and crisp). */
function big(ctx, str, x, y, c, k = 2, align = 'l', a = 1) {
  const w = textWidth(str) * k, x0 = align === 'c' ? x - w / 2 : align === 'r' ? x - w : x;
  if (ctx.fine && ctx.k >= 1.25) { ctx.fine(ctx, str, Math.round(x0), Math.round(y), c, a, k); return; } // (the finer font at k times the size, not a coarse one scaled up)
  ctx.save(); ctx.translate(Math.round(x0), Math.round(y)); ctx.scale(k, k); text(ctx, str, 0, 0, c, a); ctx.restore();
}
const tw = textWidth;

/** Where each part of the HUD sits on a layer of W x H: plain rectangles { x, y, w, h }, for the layout test and for drawing. */
export function layout(W = UW, H = UH) {
  const m = 5, k = H >= 240 ? 3 : 2; // (the readout's scale: bigger on a taller layer)
  const cx = Math.round(W / 2);
  return {
    k, m,
    place: { x: m, y: m, w: 62, h: 26 },
    clock: { x: cx - 36, y: m, w: 72, h: 20 },
    split: { x: cx - 36, y: m + 21, w: 72, h: 9 },
    arrow: { x: cx - 22, y: m + 32, w: 44, h: 28 },
    board: { x: W - m - 58, y: m, w: 58, h: 8 + 7 * 8 },
    gap: { x: W - m - 76, y: m + 8 + 7 * 8 + 3, w: 76, h: 16 },
    gauge: { x: W - m - 34, y: H - m - (5 * k + 22) - 6 - 34, w: 34, h: 34 },
    speed: { x: W - m - 76, y: H - m - (5 * k + 22), w: 76, h: 5 * k + 22 },
    hull: { x: m, y: H - m - 22, w: 40, h: 22 },
    drift: { x: m, y: H - m - 44, w: 52, h: 22 },
    map: mapRect(W, H),
    center: { x: cx - 60, y: Math.round(H * 0.34), w: 120, h: 50 },
  };
}

/** The HUD. ctx: the UI layer's; h: RaceSession.hudData(). */
export function drawSpeederHud(ctx, h, W = UW, H = UH) {
  if (!h) return;
  const L = layout(W, H), cx = Math.round(W / 2), t = h.now || 0;
  const sh = (r, a = 0.5) => rect(ctx, C.shade, r.x - 2, r.y - 1, r.w + 4, r.h + 2, a);
  const ours = h.practice ? 'TRIAL' : `P${h.place}/${h.of}`;
  // ── top left: the place, lap and gate
  sh(L.place);
  big(ctx, ours, L.place.x, L.place.y, h.place === 1 && !h.practice ? C.amber : C.white, 2);
  text(ctx, h.kind === 'circuit' ? `LAP ${h.lap}/${h.laps}` : 'POINT TO POINT', L.place.x, L.place.y + 13, C.cyan);
  if (h.tube) text(ctx, 'TUBE', L.place.x + 30, L.place.y + 13, C.violet);
  text(ctx, `GATE ${Math.min(h.gate, h.gates)}/${h.gates}`, L.place.x, L.place.y + 20, C.dim);
  // ── left: the minimap
  if (h.map) (h.map.view === '3d' ? drawRaceMap3d : drawRaceMap)(ctx, h.map, L.map, t); // (the flat map, or the tilted 3D one: racemap3d.js)
  // ── top middle: the clock and the split
  const clock = h.phase === 'grid' ? fmtTime(0) : h.finished != null ? fmtTime(h.finished) : fmtTime(h.t);
  sh(L.clock);
  big(ctx, clock, cx, L.clock.y + 2, h.finished != null ? C.amber : C.white, 2, 'c');
  if (h.split != null && h.splitAge < 3.5) { const c = h.split <= 0 ? C.green : C.red; rect(ctx, c, L.split.x, L.split.y, L.split.w, 8, 0.18); text(ctx, fmtSplit(h.split), cx - Math.round(tw(fmtSplit(h.split)) / 2), L.split.y + 2, c); }
  else if (h.best && h.best.total) text(ctx, `BEST ${fmtTime(h.best.total)}`, cx - Math.round(tw(`BEST ${fmtTime(h.best.total)}`) / 2), L.split.y + 2, C.dim);
  // ── the arrow to the next gate
  if (h.gateBearing != null && h.phase === 'run' && h.finished == null) {
    const a = h.gateBearing, ax = cx, ay = L.arrow.y + 11, r = 9;
    sh({ ...L.arrow, y: L.arrow.y - 1 }, 0.35);
    // (0 ahead = up; a positive bearing is to the speeder's left, counter-clockwise on the screen; filled in whole texels)
    const co = Math.cos(-a), si = Math.sin(-a), turn = ([x, y]) => [ax + x * co - y * si, ay + x * si + y * co];
    polyFill(ctx, Math.abs(a) < 0.18 ? C.green : C.cyan, [[0, -r], [r * 0.75, r * 0.7], [0, r * 0.3], [-r * 0.75, r * 0.7]].map(turn));
    const d = h.gateDist >= 1000 ? `${(h.gateDist / 1000).toFixed(1)} KM` : `${Math.round(h.gateDist / 10) * 10} M`;
    text(ctx, d, cx - Math.round(tw(d) / 2), L.arrow.y + 22, C.white);
  }
  // ── top right: the standings
  if (!h.practice && h.board && h.board.length) {
    const rows = Math.min(8, h.board.length), box = { ...L.board, h: 8 + 7 * rows };
    sh(box);
    text(ctx, 'STANDINGS', L.board.x + 1, L.board.y + 1, C.dim);
    h.board.slice(0, rows).forEach((b, i) => text(ctx, `${b.place} ${b.name.slice(0, 10)}${b.out ? ' OUT' : ''}`, L.board.x + 1, L.board.y + 9 + i * 7, b.you ? C.orange : b.out ? C.red : C.white));
    if (h.tube) {
      // (a tube race: the gap to the racer ahead and to the one behind, in seconds and meters)
      const gy = L.board.y + box.h + 4, line = (a, sign, c, y) => { if (!a) return; const sec = Math.abs(a.secs), s = `${sign}${sec < 10 ? sec.toFixed(1) : Math.round(sec)}S ${Math.round(Math.abs(a.gap))}M ${a.name.split(' ')[0].toUpperCase()}`; text(ctx, s, W - 5 - tw(s), y, c); };
      line(h.ahead, '-', C.amber, gy); line(h.behind, '+', C.dim, gy + 7);
    } else if (h.ahead && h.ahead.gap != null && h.place > 1) { const g = `${Math.round(Math.abs(h.ahead.gap))} M TO ${h.ahead.name.split(' ')[0].toUpperCase()}`; text(ctx, g, W - 5 - tw(g), L.board.y + L.board.h + 4, C.dim); }
  }
  // ── a tube race's cross-section gauge
  if (h.gauge && h.phase !== 'grid') drawGauge(ctx, h.gauge, L.gauge, t);
  // ── the speed, big, and the boost under it
  sh(L.speed);
  const over = h.over > 0, spd = Math.round(h.speed), drop = h.tube && !over && !h.boosting && (h.slope || 0) > 1.5 && h.speed > (h.top || 1e9) * 1.02, col = over ? C.violet : h.boosting ? C.cyan : drop ? C.green : C.white, sx = L.speed.x + Math.round(L.speed.w / 2);
  big(ctx, String(spd), sx + 6, L.speed.y, col, L.k, 'c');
  text(ctx, 'M/S', sx + 6 + Math.round((tw(String(spd)) * L.k) / 2) + 3, L.speed.y + L.k * 5 - 5, C.dim);
  const by = L.speed.y + L.k * 5 + 4, bw = 68, bx = sx - bw / 2;
  rect(ctx, [20, 30, 36], bx, by, bw, 5, 0.85);
  if (over) {
    // (a tube's overcharge: the bar is the seconds left, violet and pulsing, over the boost's)
    rect(ctx, C.violet, bx + 1, by + 1, Math.round((bw - 2) * clamp01(h.over / (h.overMax || 4.5))), 3, 0.65 + 0.35 * Math.sin(t * 30) ** 2);
    text(ctx, 'OVERCHARGE', bx, by + 7, C.violet);
  } else {
    rect(ctx, h.boost < 0.2 ? C.red : h.boosting ? C.cyan : C.orange, bx + 1, by + 1, Math.round((bw - 2) * clamp01(h.boost)), 3, h.boosting ? 0.6 + 0.4 * Math.sin(t * 40) ** 2 : 1);
    text(ctx, 'BOOST', bx, by + 7, C.dim);
  }
  // (a tube's slope: gravity along the line, m/s^2 a second: a drop speeds the craft up past its top speed, a climb slows it)
  if (h.tube && !over && Math.abs(h.slope || 0) > 1.5) { const t = `${h.slope > 0 ? 'DROP +' : 'CLIMB -'}${Math.abs(Math.round(h.slope))}`; text(ctx, t, bx + bw - tw(t), by + 7, h.slope > 0 ? C.green : C.amber); }
  // ── the hull
  sh(L.hull, 0.4);
  text(ctx, 'HULL', L.hull.x, L.hull.y + 2, C.dim);
  const hc = h.hull < 0.3 ? C.red : h.hull < 0.6 ? C.amber : C.green;
  rect(ctx, [20, 30, 36], L.hull.x, L.hull.y + 10, 36, 4, 0.85); rect(ctx, hc, L.hull.x + 1, L.hull.y + 11, Math.round(34 * clamp01(h.hull)), 2);
  // ── the drift: while it's held its charge fills, and a mini boost shows as it pays out
  if (h.drifting) { text(ctx, 'DRIFT', L.drift.x, L.drift.y + 2, C.amber); const k = clamp01((h.driftT || 0) / 0.8); rect(ctx, [20, 30, 36], L.drift.x, L.drift.y + 10, L.drift.w, 4, 0.85); rect(ctx, k >= 1 ? C.cyan : C.amber, L.drift.x + 1, L.drift.y + 11, Math.round((L.drift.w - 2) * k), 2); }
  else if (h.miniT > 0) text(ctx, 'MINI BOOST', L.drift.x, L.drift.y + 2, C.cyan);
  // ── the middle: the lights and GO, a lap's time, a miss, a crash, the finish
  if (h.phase === 'grid' && h.count != null) {
    const n = Math.max(1, Math.min(3, h.count)), pulse = 0.7 + 0.3 * Math.sin(t * 12);
    big(ctx, String(n), cx, L.center.y, C.red, 8, 'c', pulse);
    for (let i = 0; i < 3; i++) rect(ctx, i < 4 - n ? C.red : [60, 24, 24], cx - 17 + i * 12, L.center.y + 46, 9, 4);
  } else if (h.go) big(ctx, 'GO', cx, L.center.y, C.green, 8, 'c');
  if (h.msg && t - h.msg.t < 2.6 && h.phase !== 'grid') { const a = clamp01(2.6 - (t - h.msg.t)), s = h.msg.text; text(ctx, s, cx - Math.round(tw(s) / 2), L.center.y + 22, h.msg.bad ? C.red : C.amber, a); }
  if (h.crash > 0) { rect(ctx, C.red, 0, 0, W, H, 0.12 + 0.08 * Math.sin(t * 14)); big(ctx, 'CRASHED', cx, L.center.y + 4, C.red, 3, 'c'); text(ctx, 'BACK TO THE LAST GATE', cx - Math.round(tw('BACK TO THE LAST GATE') / 2), L.center.y + 26, C.white); }
  if (h.finished != null) {
    const r = h.result || {}, list = h.standings && !h.practice ? h.standings : null, box = list ? { x: cx - 78, y: Math.round(H * 0.08), w: 156, h: 56 + 7 * list.length + (h.phase === 'done' ? 0 : -6) } : { x: cx - 78, y: Math.round(H * 0.3), w: 156, h: 62 };
    rect(ctx, C.shade, box.x, box.y, box.w, box.h, 0.78); rect(ctx, C.orange, box.x, box.y, box.w, 1, 0.9);
    const head = h.practice ? 'TIME TRIAL DONE' : r.dnf ? 'DID NOT FINISH' : `FINISHED ${placeName(r.place || h.place)} OF ${h.of}`;
    big(ctx, head, cx, box.y + 5, r.place === 1 && !h.practice ? C.amber : C.white, 1, 'c');
    big(ctx, fmtTime(h.finished), cx, box.y + 14, C.white, 2, 'c');
    const lines = [];
    if (h.bestLap != null) lines.push(`BEST LAP ${fmtTime(h.bestLap)}`);
    if (h.record) lines.push('NEW BEST TIME');
    if (r.prize > 0) lines.push(`PRIZE ${r.prize.toLocaleString('en-US')} CR`);
    else if (!h.practice && !r.dnf) lines.push('NO PRIZE');
    lines.forEach((s, i) => text(ctx, s, cx - Math.round(tw(s) / 2), box.y + 32 + i * 8, s.startsWith('NEW') ? C.green : s.startsWith('PRIZE') ? C.amber : C.dim));
    if (list) {
      // (the finish's standings: each racer's time, how far behind the leader it is, or that it did not finish)
      const y0 = box.y + 32 + lines.length * 8 + 2;
      list.forEach((q, i) => {
        const col = q.you ? C.orange : q.out ? C.red : C.white, y = y0 + i * 7, right = q.out ? 'OUT' : q.time != null ? (q.lead > 0.004 ? `+${q.lead.toFixed(2)}` : fmtTime(q.time)) : q.behind != null ? `${Math.round(q.behind)} M` : '';
        text(ctx, `${q.place} ${q.name.slice(0, 9)}`, box.x + 8, y, col); text(ctx, right, box.x + box.w - 8 - tw(right), y, q.time != null ? col : C.dim);
      });
    }
    if (h.phase === 'done') { const s = 'PRESS A OR ENTER'; text(ctx, s, cx - Math.round(tw(s) / 2), box.y + box.h - 8, C.cyan, 0.6 + 0.4 * Math.sin(t * 5) ** 2); }
    // (after the line the autopilot drives the speeder behind the card; steering or the throttle takes it back: race.js AFTER)
    if (h.auto === 'ai') { const s = 'AUTOPILOT: STEER OR THROTTLE TO TAKE OVER'; rect(ctx, C.shade, cx - Math.round(tw(s) / 2) - 3, box.y + box.h + 3, tw(s) + 6, 9, 0.6); text(ctx, s, cx - Math.round(tw(s) / 2), box.y + box.h + 5, C.green); }
  }
}

/**
 * A tube race's cross-section gauge (tubegauge.js gaugeOf): the section as a ring, you the orange mark at the bottom, the racers near you dots where they are round the wall (a dot filled for one ahead of you
 * along the tube, a ring for one behind; a big one beside you); where the section is open, the wall is the bright arc and the opening is dim. Pixels only, so it is crisp at 320x180.
 */
export function drawGauge(ctx, g, r, t = 0) {
  if (!g) return;
  const R = Math.min(GAUGE.radius, Math.floor(Math.min(r.w, r.h) / 2) - 3), cx = r.x + Math.round(r.w / 2), cy = r.y + Math.round(r.h / 2);
  rect(ctx, C.shade, r.x - 1, r.y - 1, r.w + 2, r.h + 2, 0.5);
  // the ring: bright where there is wall, dim in an opening (the wall's edge is at +-half round from where you are: the angle round the ring from the bottom is theta - yours)
  const steps = 64;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2 - Math.PI, th = a + g.th, wall = !g.open || Math.abs(Math.atan2(Math.sin(th), Math.cos(th))) <= g.half, [x, y] = ringPoint(a, R);
    px(ctx, wall ? C.cyan : C.dim, cx + Math.round(x), cy + Math.round(y), wall ? 0.75 : 0.28);
  }
  // the floor's own mark (theta 0: where the line's floor is) as a small tick inside the ring
  const f = ringPoint(-g.th, R - 3); px(ctx, C.dim, cx + Math.round(f[0]), cy + Math.round(f[1]), 0.6);
  // the racers: nearest last so the nearest is on top
  for (let i = g.dots.length - 1; i >= 0; i--) {
    const d = g.dots[i], [x, y] = ringPoint(d.a, R), X = cx + Math.round(x), Y = cy + Math.round(y), c = TINTS[1 + ((d.i - 1) % (TINTS.length - 1))] || C.white, big = d.near, al = clamp01(1.15 - Math.abs(d.ds) / (GAUGE.range * 1.2));
    if (big) { rect(ctx, C.shade, X - 2, Y - 2, 5, 5, 0.7); rect(ctx, c, X - 1, Y - 1, 3, 3, 1); }
    else if (d.ds > 0) { rect(ctx, c, X - 1, Y - 1, 3, 3, al); }
    else { rect(ctx, c, X - 1, Y - 1, 3, 3, al * 0.9); px(ctx, C.shade, X, Y, 0.95); } // (behind: a ring, a dark middle)
  }
  // you: the orange mark at the bottom, pulsing a little
  rect(ctx, C.orange, cx - 1, cy + R - 1, 3, 3, 0.85 + 0.15 * Math.sin(t * 6));
}
