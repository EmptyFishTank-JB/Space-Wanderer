// Concept C, CLUSTER: a modular, data-dense instrument cluster. Left column: the ship (vitals, arms, modules); right column: the target and navigation (target card, route
// and jump, mission); the foot's middle: the radar flanked by the throttle and the pips. Every module is a titled tile that can be collapsed, moved to the other column or
// set to appear only when it has something to say. With a button held, the tiles show what that button does to them. At 1080p two more tiles join (comms channels, wing and environment).
import * as K from './kit.js';
import { stateFor } from './state.js';
const { C, rect, text, tw, px, clamp01 } = K;

const TEAL = [96, 170, 170], PANEL = [8, 14, 16];
/** A titled tile: a dark panel, an accent line on its top edge and its title. Returns the inner x, y. */
const TILES = {};
function tile(ctx, x, y, w, h, title, acc = TEAL, badge = null, al = 0.66) {
  TILES[title] = [x, y, w, h];
  rect(ctx, PANEL, x, y, w, h, al); rect(ctx, acc, x, y, w, 1, 0.8); rect(ctx, acc, x, y, 1, h, 0.25);
  text(ctx, title, x + 3, y + 3, acc, 0.95);
  if (badge) K.rtext(ctx, badge, x + w - 3, y + 3, C.dim, 0.9);
  return [x + 3, y + 10];
}
const row = (ctx, x, y, w, lab, v, col, num) => { text(ctx, lab, x, y, C.dim); K.hbar(ctx, x + 18, y + 1, w - 18 - 18, 3, v, col); K.rtext(ctx, num ?? `${Math.min(99, Math.round(v * 100))}`, x + w, y, col, 0.95); };
const lowc = (v, lo, c) => (v < lo ? C.red : c);

export function draw(ctx, o) {
  const S = stateFor(o.scene), W = o.UW, H = o.UH, big = H >= 240, cm = Math.round(W / 2), t = K.NOW, hold = o.hold;
  const cw = big ? 82 : 70, lx = 2, rx = W - cw - 2, foot = big ? 52 : 44;
  const dimw = hold ? 0.3 : 1;
  // ── the world: markers as data tags ──
  ctx.save(); ctx.globalAlpha = dimw;
  if (S.mode === 'gravity') K.cruiseTicks(ctx, W, H - foot, C.orange, 1, cm, Math.round((H - foot) / 2) + 4);
  K.markers(ctx, S, o, { col: C.amber, hostCol: C.red, bracket: 'box', tag: 'dist', hostiles: true, friends: true, friendNames: true, maxSize: 22 });
  K.nose(ctx, S, o);
  ctx.restore();
  for (const th of S.threats) {
    const a = K.threatAngle(th.v), al = K.pulse(t, 2.2), r = K.threatRim(ctx, W, H, a, W / 2 - cw - 12, (H - foot) / 2 - 4, C.red, al, 5);
    const lab = `${th.name} ${th.kind}`; K.btext(ctx, lab, Math.round(Math.min(W - cw - tw(lab) - 8, Math.max(cw + 6, r.x - tw(lab) / 2))), Math.round(r.y - 12), C.red, al);
  }
  // ── top ribbon: the mode, where, the status lights ──
  const [mw, mc] = K.modeWord(S);
  rect(ctx, PANEL, cw + 5, 2, W - 2 * cw - 10, 9, 0.55); rect(ctx, mc, cw + 5, 2, 1, 9, 0.8);
  text(ctx, mw, cw + 9, 4, mc); text(ctx, `· ${S.where}`.slice(0, big ? 28 : 18), cw + 9 + tw(mw) + 3, 4, C.dim);
  const pills = [['MASS', S.mass, C.cyan], ['GEAR', S.gear, C.amber], ['SCOOP', S.scoop, C.amber], ['FA', !S.faOff, C.green], ['HARD', !!S.hardpoints, C.amber], ['WANT', S.id === 'combat', C.red]];
  let px0 = W - cw - 8;
  for (let i = pills.length - 1; i >= 0; i--) { const [l, on, c] = pills[i]; if (!on && !(big || ['MASS', 'GEAR', 'FA'].includes(l))) continue; const w = tw(l) + 5; px0 -= w + 1; if (px0 < cw + 9 + tw(mw) + 3 + (big ? 100 : 60)) break; rect(ctx, on ? c : C.dim, px0, 3, w, 7, on ? 0.9 : 0.2); text(ctx, l, px0 + 3, 4, on ? C.ink : C.dim, on ? 1 : 0.8); }
  // ── left column: SHIP, ARMS, MODULES ──
  let y = 13;
  { // SHIP
    const [x, y1] = tile(ctx, lx, y, cw, 49, 'SHIP', C.blue, K.fmtSpeed(S.speedKms).length < 12 ? null : null);
    row(ctx, x, y1, cw - 6, 'SHLD', S.shield, lowc(S.shield, 0.25, C.blue));
    row(ctx, x, y1 + 7, cw - 6, 'HULL', S.hull, S.hull < 0.3 ? C.red : S.hull < 0.6 ? C.amber : C.green);
    row(ctx, x, y1 + 14, cw - 6, 'HEAT', S.heat, S.heat > 0.75 ? C.red : S.heat > 0.5 ? C.amber : [255, 190, 110]);
    row(ctx, x, y1 + 21, cw - 6, 'FUEL', S.fuel, lowc(S.fuel, 0.2, [255, 170, 80]));
    row(ctx, x, y1 + 28, cw - 6, 'CELL', S.cap, C.amber);
    text(ctx, `${K.fmtSpeed(S.speedKms)}`.slice(0, 14), x, y1 + 36, S.mode === 'gravity' ? C.blue : C.ice, 0.95);
    y += 52;
  }
  { // ARMS
    const g = S.groups, lines = [];
    if (S.hardpoints) { g[0].forEach((w) => lines.push([`A ${w.n || 'GUNS'}`, w.k, w.txt, C.amber])); g[1].forEach((w) => lines.push([`B ${w.n.slice(0, 8)}`, w.k, w.txt, C.amber])); }
    const h = 12 + Math.max(2, lines.length) * 7 + 2;
    const [x, y1] = tile(ctx, lx, y, cw, h, 'ARMS', C.amber, S.fireGroup ? `GRP ${S.fireGroup}` : null);
    if (!lines.length) text(ctx, S.hardpoints ? '' : 'HARDPOINTS IN', x, y1, C.dim);
    lines.forEach(([l, k, n, c], i) => { text(ctx, l.slice(0, 7), x, y1 + i * 7, C.ice, 0.9); K.hbar(ctx, x + 30, y1 + 1 + i * 7, cw - 6 - 30 - 15, 3, k, c); K.rtext(ctx, n || '', x + cw - 6, y1 + i * 7, c); });
    if (S.kit) text(ctx, S.kit.replace(/ · /g, ' ').slice(0, 17), x, y1 + Math.max(2, lines.length) * 7 - 1, C.dim, 0.9);
    y += h + 3;
  }
  { // MODULES
    const n = S.modules.length, h = 12 + Math.ceil(n / 2) * 7;
    const [x, y1] = tile(ctx, lx, y, cw, h, 'MODULES', C.green, S.modules.some((m) => m.k < 0.8) ? 'DAMAGE' : 'OK');
    S.modules.forEach((m, i) => { const xx = x + (i % 2) * 32, yy = y1 + Math.floor(i / 2) * 7, col = m.k < 0.5 ? C.red : m.k < 0.8 ? C.amber : C.green; text(ctx, m.n.slice(0, 3), xx, yy, m.k < 0.8 ? col : C.dim); K.hbar(ctx, xx + 13, yy + 1, 15, 3, m.k, col); });
    y += h + 3;
  }
  if (big) { const [x, y1] = tile(ctx, lx, y, cw, 36, 'COMMS', C.ice, 'ALL'); text(ctx, 'ALL', x, y1, C.ice); text(ctx, 'PORT', x + 18, y1, C.dim); text(ctx, 'WING', x + 40, y1, C.dim); S.comms.slice(0, 2).forEach((m, i) => text(ctx, `${m.who.slice(0, 5).toUpperCase()} ${m.text.toUpperCase()}`.slice(0, 19), x, y1 + 8 + i * 7, i ? C.dim : C.ice, 0.9)); }
  // ── right column: TARGET, NAV, MISSION ──
  y = 13;
  { // TARGET
    const T = S.target, acc = T && T.hostile ? C.red : C.amber;
    const [x, y1] = tile(ctx, rx, y, cw, 58, 'TARGET', acc, T ? (T.hostile ? 'HOSTILE' : T.kind === 'ship' ? 'SHIP' : T.kind.toUpperCase()) : null);
    if (T) {
      if (T.kind === 'ship') K.shipHolo(ctx, T.cls, T.axes, S.me, T.p, x - 1, y1 - 1, 38, 19, [255, 150, 120]); else K.targetHolo(ctx, S, x - 1, y1 - 1, 38, 19, acc);
      { let d = K.fmtDist(T.d); if (d.length > 7) d = `${Math.round(T.d / 1000)}K KM`; text(ctx, d, x + 38, y1 + 1, C.ice); } if (T.closing > 0) text(ctx, K.fmtEta(T.d / T.closing).slice(0, 8), x + 38, y1 + 8, C.blue);
      text(ctx, T.name.toUpperCase().slice(0, cw / 4 | 0), x, y1 + 21, acc); text(ctx, (T.kindLabel || '').slice(0, 17), x, y1 + 28, C.dim);
      if (T.hull !== undefined) { row(ctx, x, y1 + 35, cw - 6, 'SHLD', T.shield, C.blue); row(ctx, x, y1 + 42, cw - 6, 'HULL', T.hull, T.hull < 0.3 ? C.red : C.green); } else text(ctx, (T.extra || '').slice(0, 17), x, y1 + 35, C.dim);
    } else text(ctx, 'NO TARGET', x, y1 + 10, C.dim);
    y += 61;
  }
  { // NAV
    const [x, y1] = tile(ctx, rx, y, cw, 28, 'NAV', C.blue, S.jump ? 'WARP READY' : null);
    if (S.route) { text(ctx, `${S.route.left} JUMPS`, x, y1, C.blue); text(ctx, S.route.name, x, y1 + 7, C.ice); text(ctx, 'NEXT 12.4 LY', x, y1 + 14, C.dim); } else text(ctx, 'NO ROUTE', x, y1, C.dim);
    y += 31;
  }
  { // MISSION
    const M = S.mission, [x, y1] = tile(ctx, rx, y, cw, 34, 'MISSION', C[M.col] || C.amber, M.time);
    text(ctx, (M.short || M.title).slice(0, cw / 4 | 0), x, y1, C.ice); text(ctx, M.where.slice(0, cw / 4 | 0), x, y1 + 7, C.dim); text(ctx, M.left, x, y1 + 14, C.dim); text(ctx, `HOLD ${S.cargo.used}/${S.cargo.cap}  LIMP ${S.cargo.limpets}`.slice(0, 17), x, y1 + 21, C.dim, 0.9);
    y += 37;
  }
  if (big) {
    { const [x, y1] = tile(ctx, rx, y, cw, 30, 'WING', C.green, `${S.wingmates.length}`); S.wingmates.slice(0, 3).forEach((m, i) => { text(ctx, m.name.slice(0, 6), x, y1 + i * 7, C.green, 0.9); K.hbar(ctx, x + 28, y1 + 1 + i * 7, 36, 3, 0.8 - i * 0.2, C.green); }); if (!S.wingmates.length) text(ctx, 'ALONE', x, y1, C.dim); y += 33; }
    { const [x, y1] = tile(ctx, rx, y, cw, 24, 'ENVIRONMENT', C.cyan); text(ctx, S.env && S.env.rad ? `RAD ${S.env.rad.toFixed(2)} SV/H` : 'G 0.00  RAD 0.00', x, y1, S.env && S.env.rad ? C.red : C.dim); text(ctx, 'TEMP 291 K  VAC', x, y1 + 7, C.dim); }
  }
  // ── the foot: throttle, radar, pips ──
  const fy = H - foot + 4;
  rect(ctx, PANEL, cm - 82, fy - 2, 164, foot - 2, 0.55); rect(ctx, TEAL, cm - 82, fy - 2, 164, 1, 0.7);
  { // throttle: a slim bar left of the radar, the speed in it, the set value as a bar across it
    const x = cm - 78, h = foot - 12, y0 = fy + 3, yAt = (v) => Math.round(y0 + h - h * clamp01(v / 1.1));
    rect(ctx, C.dim, x, y0, 6, h, 0.25); rect(ctx, S.mode === 'gravity' ? C.blue : C.green, x + 1, yAt(S.fwd), 4, y0 + h - yAt(S.fwd), 0.95);
    rect(ctx, C.blue, x - 2, yAt(S.zone[1]), 1, Math.max(1, yAt(S.zone[0]) - yAt(S.zone[1])), 0.9); rect(ctx, [255, 255, 255], x - 1, yAt(S.throttle), 8, 1, 1);
  }
  K.radar(ctx, S, cm, H - foot / 2 - 1, 34, 13, { ring: TEAL, back: [6, 22, 22], ba: 0.6 });
  { const x = cm + 50; S.pips.forEach((p, i) => { K.pipCol(ctx, x + i * 10, fy + foot - 20, 8, p, [C.blue, C.amber, C.red][i], 4, 1); text(ctx, ['S', 'E', 'W'][i], x + i * 10 + 2, fy + foot - 15, C.dim); }); }
  { const sp = K.fmtSpeed(S.speedKms); text(ctx, sp, cm + 50, fy + 1, S.mode === 'gravity' ? C.blue : C.ice); if (S.boostCool > 0) rect(ctx, C.amber, cm + 50, fy + 8, 20, 1, 0.8); }
  // ── comms, prompts and the toast: in the middle between the columns, clear of the view's middle ──
  const free = W - 2 * cw - 14, cn = Math.floor(free / 4), rows = [];
  S.comms.slice(0, 2).forEach((m, i) => { const s = `${m.who.toUpperCase()}: ${m.text.toUpperCase()}`; rows.push([s.slice(0, cn), 1 - i * 0.35]); });
  if (!big && !hold) rows.slice(-2).forEach(([s, a], i, all) => K.btext(ctx, s, cw + 8, H - foot - 6 - (all.length - 1 - i) * 8 - 8, C.ice, a, 0.55));
  if (!hold) S.prompts.slice(0, 2).forEach((s, i, all) => K.btext(ctx, s.slice(0, cn), cm - Math.floor(tw(s.slice(0, cn)) / 2), H - foot - 28 - (all.length - 1 - i) * 8 - (big ? 0 : 0), C.amber, 1, 0.6));
  if (S.toast) K.btext(ctx, S.toast, cm - Math.floor(tw(S.toast) / 2), 14, C.ice, 1, 0.6);
  if (hold) holdTags(ctx, W, H, cm);
}
/** With X held: the tiles it works on turn into their button lists (the others dim, the view dims), and the middle says which button is held. */
function holdTags(ctx, W, H, cm) {
  const h = K.HOLD, badge = (x, y, b, s, c = C.green) => { const w = tw(b) + 4; rect(ctx, c, x, y - 1, w, 7, 0.9); text(ctx, b, x + 2, y, C.ink); text(ctx, s, x + w + 3, y, c); };
  for (const [k, [x, y, w, hh]] of Object.entries(TILES)) { if (!['SHIP', 'ARMS', 'TARGET'].includes(k)) rect(ctx, C.ink, x, y, w, hh, 0.55); }
  const cover = (k, title, acc) => { const [x, y, w, hh] = TILES[k]; rect(ctx, PANEL, x, y, w, hh, 1); rect(ctx, acc, x, y, w, 1, 0.9); text(ctx, title, x + 3, y + 3, acc); return [x + 3, y + 12]; };
  let [x, y] = cover('SHIP', 'SHIP: UTILITIES', C.blue);
  badge(x, y, 'X+A', 'HEAT SINK', C.blue); badge(x, y + 9, 'X+B', 'CHAFF', C.blue); badge(x, y + 18, 'X+Y', 'SHLD CELL', C.blue); badge(x, y + 27, 'X+X', 'ECM', C.blue);
  [x, y] = cover('ARMS', 'ARMS: GROUPS', C.amber);
  badge(x, y, 'X+LT', 'GROUP BACK', C.amber); badge(x, y + 9, 'X+RT', 'GROUP NEXT', C.amber);
  [x, y] = cover('TARGET', 'TARGET: CYCLE', C.amber);
  badge(x, y, 'X+UP', 'NEXT'); badge(x, y + 9, 'X+DN', 'PREVIOUS'); badge(x, y + 18, 'LB', 'TOP THREAT', C.amber); badge(x, y + 27, 'RB', 'NEXT HOSTILE', C.amber);
  K.btext(ctx, `${h.held} HELD`, cm - 12, H / 2 - 10, C.white, 1, 0.7);
}
