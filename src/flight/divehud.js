// The dive HUD for the submersible racer, drawn on the UI layer (UW x UH units, src/render/ui.js) in the racing HUD's manner (src/flight/speederhud.js: the same shade boxes, palette and
// pixel font), readable at 320x180:
//   top left      DEPTH (m, big), PRESSURE (bar) on a gauge against the hull's rating (amber at 80%, red past it, the crush mark), the warning word
//   top middle    the compass tape (heading), the next mark's caret on it
//   top right     the next mark: its name, the distance, its depth; the button that steps to the next
//   left          the vertical speed (m/s, up +) and the trim (rising, holding, sinking)
//   bottom left   BALLAST: SURFACE, NEUTRAL, DIVE (the setting lit), the tanks' fill, EMERGENCY BLOW; the hull under it
//   bottom middle the sonar: the seabed under the hull (m), the floor 50 m ahead against it, a ping
//   bottom right  the speed (m/s, big; knots), the boost meter, the throttle
//   middle        the surface's arrow and how far up when deep (the way up in the camera's view), the pitch, the messages, CRUSHED
// Pure apart from drawing: diveLayout(W, H) is plain numbers (tested for overlaps), drawDiveHud takes DiveSession.hudData().dive.
import { UW, UH } from '../render/ui.js';
import { rect, text, textWidth, clamp01 } from '../render/gfx.js';
import { polyFill } from './hudgrid.js';

const C = { white: [238, 246, 250], dim: [120, 150, 142], orange: [255, 150, 50], amber: [245, 205, 110], green: [130, 240, 170], red: [255, 100, 85], cyan: [110, 215, 255], deep: [70, 150, 210], shade: [6, 8, 10], bar: [20, 30, 36] };
const tw = textWidth;
function big(ctx, str, x, y, c, k = 2, align = 'l', a = 1) {
  const w = tw(str) * k, x0 = align === 'c' ? x - w / 2 : align === 'r' ? x - w : x;
  if (ctx.fine && ctx.k >= 1.25) { ctx.fine(ctx, str, Math.round(x0), Math.round(y), c, a, k); return; }
  ctx.save(); ctx.translate(Math.round(x0), Math.round(y)); ctx.scale(k, k); text(ctx, str, 0, 0, c, a); ctx.restore();
}
const wrapDeg = (d) => ((d % 360) + 360) % 360;
const COMPASS = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };

/** Where each part sits on a layer of W x H: rectangles { x, y, w, h }. */
export function diveLayout(W = UW, H = UH) {
  const m = 5, k = H >= 240 ? 3 : 2, cx = Math.round(W / 2);
  return {
    k, m,
    depth: { x: m, y: m, w: 84, h: 40 },
    tape: { x: cx - 50, y: m, w: 100, h: 17 },
    mark: { x: W - m - 74, y: m, w: 74, h: 26 },
    vs: { x: m, y: m + 46, w: 44, h: 18 },
    ballast: { x: m, y: H - m - 40, w: 78, h: 40 },
    sonar: { x: cx - 40, y: H - m - 22, w: 80, h: 22 },
    speed: { x: W - m - 76, y: H - m - (5 * k + 22), w: 76, h: 5 * k + 22 },
    center: { x: cx - 60, y: Math.round(H * 0.3), w: 120, h: 50 },
  };
}

/** The HUD. ctx: the UI layer's; d: DiveSession.hudData().dive; keys: { mark, ballastUp, ballastDown, blow } the buttons' names for the hints. */
export function drawDiveHud(ctx, d, W = UW, H = UH, keys = null) {
  if (!d) return;
  const L = diveLayout(W, H), cx = Math.round(W / 2), t = d.now || 0;
  const sh = (r, a = 0.5) => rect(ctx, C.shade, r.x - 2, r.y - 1, r.w + 4, r.h + 2, a);
  const warnC = d.warn >= 2 ? C.red : d.warn === 1 ? C.amber : C.white;
  // ── top left: depth and pressure against the rating
  sh(L.depth);
  text(ctx, d.air ? 'AIRBORNE' : d.under ? 'DEPTH' : 'AT THE SURFACE', L.depth.x, L.depth.y, C.dim);
  big(ctx, `${d.depth < 10 ? d.depth.toFixed(1) : Math.round(d.depth)} M`, L.depth.x, L.depth.y + 7, warnC, 2);
  const g = { x: L.depth.x, y: L.depth.y + 20, w: L.depth.w - 2, h: 4 }, frac = (b) => clamp01((b - 1) / (d.crushBar - 1));
  rect(ctx, C.bar, g.x, g.y, g.w, g.h, 0.85);
  rect(ctx, warnC === C.white ? C.cyan : warnC, g.x + 1, g.y + 1, Math.round((g.w - 2) * frac(d.bar)), g.h - 2);
  rect(ctx, C.amber, g.x + Math.round(g.w * frac(1 + (d.ratedBar - 1) * 0.8)), g.y - 1, 1, g.h + 2); // (80% of the rating)
  rect(ctx, C.red, g.x + Math.round(g.w * frac(d.ratedBar)), g.y - 2, 1, g.h + 4); // (the rating)
  text(ctx, `${d.bar.toFixed(1)} / ${d.ratedBar.toFixed(0)} BAR`, L.depth.x, L.depth.y + 26, C.white);
  if (d.warn) text(ctx, d.warnName, L.depth.x, L.depth.y + 33, warnC, d.warn >= 2 ? 0.6 + 0.4 * Math.sin(t * 12) ** 2 : 1);
  else text(ctx, `RATED ${d.rated} M`, L.depth.x, L.depth.y + 33, C.dim);
  // ── top middle: the compass tape, the mark's caret on it
  sh(L.tape);
  const px = 1.1; // (units a degree)
  for (let a = Math.floor((d.heading - 45) / 15) * 15; a <= d.heading + 45; a += 15) {
    const x = Math.round(cx + (a - d.heading) * px), w = wrapDeg(a);
    if (x < L.tape.x || x > L.tape.x + L.tape.w) continue;
    rect(ctx, C.dim, x, L.tape.y + (w % 45 ? 9 : 7), 1, w % 45 ? 2 : 4);
    if (!(w % 45)) { const s = COMPASS[w]; text(ctx, s, x - Math.round(tw(s) / 2), L.tape.y + 12, w === 0 ? C.orange : C.white); }
  }
  const hs = String(Math.round(d.heading) % 360).padStart(3, '0');
  rect(ctx, C.shade, cx - 8, L.tape.y - 1, 16, 7, 0.9);
  text(ctx, hs, cx - Math.round(tw(hs) / 2), L.tape.y, C.white);
  if (d.mark) {
    const mb = -d.mark.bearing * 180 / Math.PI, mx = Math.round(cx + Math.max(-48, Math.min(48, mb * px)));
    polyFill(ctx, Math.abs(mb) < 6 ? C.green : C.cyan, [[mx - 3, L.tape.y + 6], [mx + 3, L.tape.y + 6], [mx, L.tape.y + 9]]);
  }
  // ── top right: the next mark
  if (d.mark) {
    sh(L.mark);
    const mk = d.mark, dist = mk.dist >= 1000 ? `${(mk.dist / 1000).toFixed(2)} KM` : `${Math.round(mk.dist)} M`;
    text(ctx, `MARK ${mk.i + 1}/${mk.n} ${mk.name}`, L.mark.x, L.mark.y, C.cyan);
    big(ctx, dist, L.mark.x, L.mark.y + 7, C.white, 1);
    text(ctx, `FLOOR ${Math.round(mk.depth)} M ${mk.dz > 2 ? 'ABOVE' : mk.dz < -2 ? 'BELOW' : 'LEVEL'}`, L.mark.x, L.mark.y + 14, C.dim);
    text(ctx, `${keys && keys.mark ? keys.mark : 'UP'}: NEXT MARK`, L.mark.x, L.mark.y + 21, C.dim);
  }
  // ── left: the vertical speed and the trim
  sh(L.vs, 0.4);
  const up = d.vs >= 0, vs = `${up ? '+' : '-'}${Math.abs(d.vs).toFixed(1)}`;
  polyFill(ctx, up ? C.green : C.deep, up ? [[L.vs.x + 3, L.vs.y], [L.vs.x + 6, L.vs.y + 4], [L.vs.x, L.vs.y + 4]] : [[L.vs.x, L.vs.y], [L.vs.x + 6, L.vs.y], [L.vs.x + 3, L.vs.y + 4]]);
  text(ctx, `${vs} M/S`, L.vs.x + 9, L.vs.y, C.white);
  const trim = d.trim > 600 ? ['TRIM: LIGHT', C.green] : d.trim < -600 ? ['TRIM: HEAVY', C.deep] : ['NEUTRAL TRIM', C.dim]; // (the ballast's net buoyancy, not the climb: 'RISING' read wrong under a vertical speed that was falling)
  text(ctx, d.under ? trim[0] : `PITCH ${Math.round(d.pitch * 180 / Math.PI)}`, L.vs.x, L.vs.y + 8, d.under ? trim[1] : C.dim);
  // ── bottom left: the ballast and the hull
  sh(L.ballast);
  text(ctx, 'BALLAST', L.ballast.x, L.ballast.y, C.dim);
  ['SURF', 'NEUT', 'DIVE'].forEach((s, i) => {
    const on = ['surface', 'neutral', 'dive'][i] === d.mode, x = L.ballast.x + i * 26, y = L.ballast.y + 7;
    rect(ctx, on ? (i === 2 ? C.deep : i === 1 ? C.cyan : C.green) : C.bar, x, y, 24, 8, on ? 0.9 : 0.8);
    text(ctx, s, x + 12 - Math.round(tw(s) / 2), y + 2, on ? C.shade : C.dim);
  });
  rect(ctx, C.bar, L.ballast.x, L.ballast.y + 18, 76, 3, 0.85); rect(ctx, C.deep, L.ballast.x + 1, L.ballast.y + 19, Math.round(74 * clamp01(d.ballast)), 1);
  if (d.emergency) text(ctx, 'EMERGENCY BLOW', L.ballast.x, L.ballast.y + 23, C.red, 0.6 + 0.4 * Math.sin(t * 14) ** 2);
  else text(ctx, `TANKS ${Math.round(d.ballast * 100)}%${keys && keys.ballastUp ? ` ${keys.ballastDown}/${keys.ballastUp}` : ''}`, L.ballast.x, L.ballast.y + 23, C.dim);
  const hc = d.hull < 0.3 ? C.red : d.hull < 0.6 ? C.amber : C.green;
  text(ctx, 'HULL', L.ballast.x, L.ballast.y + 31, C.dim);
  rect(ctx, C.bar, L.ballast.x + 18, L.ballast.y + 32, 58, 4, 0.85); rect(ctx, hc, L.ballast.x + 19, L.ballast.y + 33, Math.round(56 * clamp01(d.hull)), 2);
  // ── bottom middle: the sonar (the seabed under the hull, the floor ahead)
  sh(L.sonar);
  if (d.alt != null) {
    const ac = d.alt < 3 ? C.red : d.alt < 10 ? C.amber : C.white, as = d.alt >= 100 ? `${Math.round(d.alt)} M` : `${d.alt.toFixed(1)} M`;
    text(ctx, 'SEABED', L.sonar.x, L.sonar.y, C.dim);
    big(ctx, as, L.sonar.x, L.sonar.y + 7, ac, 1);
    // (the floor ahead: TERRAIN AHEAD when it rises to within 4 m of the keel)
    if (d.ahead != null) { const rise = d.ahead, s = `AHEAD ${rise >= 0 ? '+' : ''}${Math.round(rise)} M`, danger = rise > 1.5 && d.alt - rise < 4; text(ctx, danger ? 'TERRAIN AHEAD' : s, L.sonar.x, L.sonar.y + 15, danger ? C.red : C.dim); }
    // (the ping: a ring growing from the craft's mark to the floor's line, once every 1.6 s)
    const fx = L.sonar.x + 64, fy = L.sonar.y + 2, depthPx = 16, fl = clamp01(d.alt / 120) * depthPx;
    rect(ctx, C.bar, fx, fy, 14, 18, 0.8); rect(ctx, C.cyan, fx + 6, fy + 1, 2, 2); rect(ctx, [150, 130, 100], fx, Math.round(fy + 3 + fl), 14, 1);
    const pr = Math.round(fl * d.ping); if (pr > 0) rect(ctx, C.cyan, fx + 2, fy + 3 + pr, 10, 1, 0.8 * (1 - d.ping));
  } else text(ctx, 'NO SONAR RETURN', L.sonar.x, L.sonar.y + 7, C.dim);
  // ── bottom right: the speed, the boost
  sh(L.speed);
  const sx = L.speed.x + Math.round(L.speed.w / 2), spd = d.speed < 10 ? d.speed.toFixed(1) : String(Math.round(d.speed));
  big(ctx, spd, sx + 6, L.speed.y, d.boosting ? C.cyan : C.white, L.k, 'c');
  text(ctx, 'M/S', sx + 6 + Math.round((tw(spd) * L.k) / 2) + 3, L.speed.y + L.k * 5 - 5, C.dim);
  const by = L.speed.y + L.k * 5 + 4, bw = 68, bx = sx - bw / 2;
  rect(ctx, C.bar, bx, by, bw, 5, 0.85);
  rect(ctx, d.boost < 0.2 ? C.red : d.boosting ? C.cyan : C.orange, bx + 1, by + 1, Math.round((bw - 2) * clamp01(d.boost)), 3, d.boosting ? 0.6 + 0.4 * Math.sin(t * 40) ** 2 : 1);
  text(ctx, `JET ${Math.round(d.knots)} KN`, bx, by + 7, C.dim);
  // ── the middle: the way up when deep, the messages, crushed
  if (d.deep && d.surf) {
    const len = Math.hypot(d.surf.x, d.surf.y);
    const dx = len > 0.15 ? d.surf.x / len : 0, dy = len > 0.15 ? -d.surf.y / len : -1; // (screen y down)
    const ax = cx + dx * 36, ay = Math.round(H * 0.46) + dy * 30, r = 5, ang = Math.atan2(dy, dx);
    const co = Math.cos(ang), si = Math.sin(ang), turn = ([x, y]) => [ax + x * co - y * si, ay + x * si + y * co];
    polyFill(ctx, C.green, [[r, 0], [-r * 0.7, r * 0.75], [-r * 0.2, 0], [-r * 0.7, -r * 0.75]].map(turn));
    const s = `SURFACE ${Math.round(Math.max(0, d.depth))} M`;
    text(ctx, s, Math.round(ax - tw(s) / 2), Math.round(ay + (dy > 0 ? -12 : 7)), C.green, 0.85);
  }
  if (d.msg) { const a = clamp01(3 - (t - d.msg.t)), s = d.msg.text; rect(ctx, C.shade, cx - Math.round(tw(s) / 2) - 3, L.center.y + 20, tw(s) + 6, 9, 0.5 * a); text(ctx, s, cx - Math.round(tw(s) / 2), L.center.y + 22, d.msg.bad ? C.red : C.amber, a); }
  if (d.crushed) { rect(ctx, C.red, 0, 0, W, H, 0.18); big(ctx, 'HULL CRUSHED', cx, L.center.y, C.red, 3, 'c'); text(ctx, 'BACK TO THE SURFACE AT THE START', cx - Math.round(tw('BACK TO THE SURFACE AT THE START') / 2), L.center.y + 30, C.white); }
}
