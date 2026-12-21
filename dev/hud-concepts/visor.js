// Concept B, VISOR: a helmet visor's HUD. The middle stays clear: the reticle and the world's own markers, nothing else. The vitals are thin arcs that follow the
// visor's rim (shield and hull on the left, speed and throttle on the right, heat and fuel along the foot); one ice-white ink for everything, and color only for what
// wants you (amber, red, a pulse). A small radar and the pips sit at the foot and fade up with the threat. Cards (target, mission, damage) appear only when
// there's something to say. Held buttons dim the rest and open a ring in the middle.
import * as K from './kit.js';
import { stateFor } from './state.js';
const { C, rect, text, tw, px, clamp01 } = K;

const INK = C.ice, D2R = Math.PI / 180;
export function draw(ctx, o) {
  const S = stateFor(o.scene), W = o.UW, H = o.UH, big = H >= 240, cm = Math.round(W / 2), cy = Math.round(H / 2), t = K.NOW;
  const rx = W / 2 - (big ? 18 : 14), ry = H / 2 - (big ? 14 : 10);
  const alert = S.id === 'combat' ? 1 : S.id === 'cruise' ? 0.45 : 0.15, hold = o.hold;
  const e = (a, dr = 0) => [cm + Math.cos(a * D2R) * (rx + dr), cy + Math.sin(a * D2R) * (ry + dr * ry / rx)];
  const at = (a, dr, s, c, al, dx = 0, dy = 0) => { const p = e(a, dr); text(ctx, s, Math.round(p[0] + dx), Math.round(p[1] + dy), c, al); };
  // ── the middle: markers and the nose ──
  ctx.save(); ctx.globalAlpha = hold ? 0.3 : 1;
  if (S.mode === 'gravity') K.cruiseTicks(ctx, W, H, INK, 0.9);
  K.markers(ctx, S, o, { col: INK, hostCol: C.red, bracket: S.target && S.target.hostile ? 'ring' : 'diamond', tag: 'dist', maxSize: 26, hostiles: true, friends: false, sub: C.ice });
  if (!hold) K.nose(ctx, S, o, { col: INK });
  ctx.restore();
  // ── the visor's vitals, as arcs ──
  ctx.save(); ctx.globalAlpha = hold ? 1 : 1;
  const hc = S.hull < 0.3 ? C.red : S.hull < 0.6 ? C.amber : INK;
  const shc = S.shield < 0.25 ? C.amber : C.blue;
  // left: shield (outer) and hull (inner), filling upward
  K.arcGauge(ctx, cm, cy, rx, ry, 146 * D2R, 214 * D2R, S.shield, shc, 2, 0.18, INK);
  K.arcGauge(ctx, cm, cy, rx - 5, ry - 5 * ry / rx, 146 * D2R, 214 * D2R, S.hull, hc, 1, 0.18, INK);
  at(214, 0, `S${Math.round(S.shield * 100)}`, shc, 0.9, -1, -9); at(214, -5, `H${Math.round(S.hull * 100)}`, hc, 0.9, 5, -2);
  // right: speed (outer, filled) with the safe band and the throttle's mark
  const spc = S.mode === 'gravity' ? C.blue : INK;
  K.arcGauge(ctx, cm, cy, rx, ry, 34 * D2R, -34 * D2R, S.fwd / 1.1, spc, 2, 0.18, INK);
  { const a = (34 - 68 * (S.zone[0] / 1.1)) * D2R, b = (34 - 68 * (S.zone[1] / 1.1)) * D2R; K.arc(ctx, cm, cy, rx - 5, ry - 5 * ry / rx, a, b, C.blue, 0.9, 1); }
  { const a = (34 - 68 * (S.throttle / 1.1)) * D2R, p = e(a / D2R, 2), q = e(a / D2R, -8); K.line(ctx, [255, 255, 255], p[0], p[1], q[0], q[1], 0.95); }
  { const sp = K.fmtSpeed(S.speedKms), p = e(34, 0); K.rtext(ctx, sp, Math.round(p[0] + 4), Math.round(p[1] + 5), spc, 0.95); }
  if (S.boostCool > 0) at(-26, -9, 'BOOST', C.amber, 0.7, -20, 0);
  // foot: heat (left) and fuel (right), each from the corner inward
  K.arcGauge(ctx, cm, cy, rx, ry, 132 * D2R, 106 * D2R, S.heat / 1, S.heat > 0.75 ? C.red : S.heat > 0.5 ? C.amber : INK, 2, 0.18, INK);
  K.arcGauge(ctx, cm, cy, rx, ry, 48 * D2R, 74 * D2R, S.fuel, S.fuel < 0.2 ? C.red : INK, 2, 0.18, INK);
  { const p = e(132, 0); text(ctx, `HEAT ${Math.round(S.heat * 100)}`, Math.round(p[0] - 4), Math.round(p[1] + 3), S.heat > 0.5 ? C.amber : INK, S.heat > 0.5 ? 1 : 0.6); }
  { const p = e(48, 0); K.rtext(ctx, `FUEL ${Math.round(S.fuel * 100)}${S.fuelRate ? ` · ${S.fuelRate.toFixed(2)} T/H` : ''}`, Math.round(p[0] + 4), Math.round(p[1] + 3), INK, 0.6); }
  // the arcs' ends: the rim's own ticks
  for (const a of [146, 214, 34, -34, 132, 106, 48, 74]) { const p = e(a, -3), q = e(a, 3); K.line(ctx, INK, p[0], p[1], q[0], q[1], 0.5); }
  ctx.restore();
  // ── the foot: radar, pips, status words, prompts, comms ──
  ctx.save(); ctx.globalAlpha = (hold ? 0.35 : 1) * (0.55 + 0.45 * alert);
  const rr = big ? [34, 11] : [26, 9], ry0 = H - (big ? 22 : 15);
  K.radar(ctx, S, cm, ry0, rr[0], rr[1], { ring: INK, back: [6, 16, 24], ba: 0.3, rings: false });
  K.pixelEllipse(ctx, INK, cm, ry0, rr[0], rr[1], 0.6);
  ctx.restore();
  ctx.save(); ctx.globalAlpha = hold ? 0.35 : 1;
  if (alert > 0.4) S.pips.forEach((p, i) => { const y = ry0 - rr[1] - 12 + i * 3, x = cm - 17; text(ctx, ['S', 'E', 'W'][i], x - 6, y - 2, [C.blue, C.amber, C.red][i], 0.8); for (let c = 0; c < 8; c++) rect(ctx, [C.blue, C.amber, C.red][i], x + c * 4, y, 3, 2, c < p ? 0.95 : 0.16); });
  const tags = [S.mass && 'MASS LOCK', S.gear && 'GEAR', S.scoop && 'SCOOP', S.faOff && 'FA OFF', S.hardpoints && 'HARDPOINTS', S.id === 'combat' && 'WANTED'].filter(Boolean);
  if (tags.length) K.ctext(ctx, tags.join('  ·  '), cm, 12, C.amber, 0.85);
  const [mw, mc] = K.modeWord(S);
  K.ctext(ctx, mw, cm, 3, mw === 'GRAVITY DRIVE' ? C.blue : INK, 0.8);
  text(ctx, S.where, 8, 3, INK, 0.5);
  if (S.route) K.rtext(ctx, `ROUTE ${S.route.left} JUMPS · ${S.route.name}`, W - 8, 3, INK, 0.5);
  void mc;
  // prompts and comms, centered above the radar, fading
  let y = ry0 - rr[1] - (alert > 0.4 ? 24 : 14);
  if (!hold) S.prompts.slice(0, 1).forEach((s) => { K.ctext(ctx, s, cm, y, C.amber); y -= 9; });
  if (!hold) S.comms.slice(0, 2).forEach((m, i) => { const s = `${m.who.toUpperCase()}: ${m.text.toUpperCase()}`.slice(0, 52); K.btext(ctx, s, cm - Math.floor(tw(s) / 2), y - i * 8, INK, 0.95 - i * 0.35, 0.35); });
  ctx.restore();
  // ── cards: they come when there's something to say ──
  ctx.save(); ctx.globalAlpha = hold ? 0.35 : 1;
  const T = S.target, tc = T && T.hostile ? C.red : INK;
  if (T) {
    const cw = big ? 112 : 100, x = W - cw - (big ? 24 : 18), y = big ? 14 : 14, chh = big && S.env && S.env.radNote ? 46 : 34;
    rect(ctx, C.ink, x, y, cw, chh, 0.32); rect(ctx, tc, x, y, 1, chh, 0.8); rect(ctx, tc, x, y, 6, 1, 0.8); rect(ctx, tc, x, y + chh - 1, 6, 1, 0.8);
    if (T.kind === 'ship') K.shipHolo(ctx, T.cls, T.axes, S.me, T.p, x + 3, y + 5, 30, 20, T.hostile ? [255, 150, 120] : [150, 220, 255]); else K.targetHolo(ctx, S, x + 3, y + 5, 30, 24, tc);
    text(ctx, T.name.toUpperCase().slice(0, 15), x + 36, y + 3, tc); text(ctx, K.fmtDist(T.d), x + 36, y + 11, INK, 0.9);
    if (T.closing > 0) text(ctx, `ETA ${K.fmtEta(T.d / T.closing)}`, x + 36, y + 18, C.blue, 0.9);
    if (T.hull !== undefined) { K.hbar(ctx, x + 36, y + 27, 28, 2, T.shield, C.blue); K.hbar(ctx, x + 68, y + 27, 28, 2, T.hull, T.hull < 0.3 ? C.red : INK); } else text(ctx, (T.kindLabel || '').slice(0, 15), x + 36, y + 26, C.dim, 0.9);
    // (the target card goes quiet after a few seconds with nothing changed; pinned while the target's hostile or a hold is up)
  }
  if (S.mission && (S.id !== 'combat' || big)) { const y = big ? 18 : 14; text(ctx, S.mission.title.slice(0, 26), 8, y, C[S.mission.col] || C.amber, 0.9); text(ctx, `${S.mission.where} · ${S.mission.left}`.slice(0, 34), 8, y + 7, INK, 0.55); }
  else if (S.mission) { text(ctx, `${S.mission.title}  ${S.mission.left}`, 8, 14, C.amber, 0.9); }
  if (S.toast) K.ctext(ctx, S.toast, cm, 22, INK, 0.95);
  // a damage inset on a hit: your hull, the shield flaring at the struck side, and the modules that suffered (appears for a few seconds, then goes)
  if (S.hits.length || (S.shield < 0.6 && S.id === 'combat')) {
    const x = 8, y = big ? 44 : 24;
    K.ownHolo(ctx, S.shipCls, x, y, 34, 20, INK === C.ice ? [150, 215, 255] : INK);
    K.arc(ctx, x + 17, y + 10, 18, 11, 100 * D2R, 260 * D2R, C.blue, 0.9, 1);
    const worst = S.modules.filter((m) => m.k < 0.8).slice(0, 2);
    worst.forEach((m, i) => text(ctx, `${m.n.slice(0, 11)} ${Math.round(m.k * 100)}`, x + 38, y + 4 + i * 8, m.k < 0.5 ? C.red : C.amber, 0.95));
  }
  if (big) {
    const hl = `HOLD ${S.cargo.used}/${S.cargo.cap} T · LIMPETS ${S.cargo.limpets}`; text(ctx, hl, 8, 36, INK, 0.5);
    if (S.env && S.env.radNote) text(ctx, S.env.radNote, W - 24 - 112 + 36, 14 + 35, C.red, 0.9);
  }
  ctx.restore();
  // ── a threat: a pulsing wedge on the visor's rim at its bearing, and who ──
  for (const th of S.threats) {
    const a = K.threatAngle(th.v), al = K.pulse(t, 2.2);
    const r = K.threatRim(ctx, W, H, a, rx - 8, ry - 8, C.red, al, 6);
    const lab = `${th.name} ${th.kind}`; K.btext(ctx, lab, Math.round(Math.min(W - tw(lab) - 4, Math.max(4, r.x - tw(lab) / 2))), Math.round(r.y - 13), C.red, al);
  }
  if (S.hits.length) for (let i = 0; i < 4; i++) rect(ctx, C.red, i * 2, cy - 40 + i * 2, 2, 80 - i * 4, 0.1 * (1 - i / 4));
  if (hold) ring(ctx, cm, cy);
}
/** The hold menu: a ring in the middle (the arcs stay, bright; the rest dims), the arms of the D-pad out to their words, the bumpers at the corners. */
function ring(ctx, cm, cy) {
  const h = K.HOLD, r = 24;
  K.pixelEllipseFill(ctx, C.ink, cm, cy, r + 3, r + 3, 0.55);
  K.pixelEllipse(ctx, C.ice, cm, cy, r, r, 0.9); K.pixelEllipse(ctx, C.ice, cm, cy, r - 8, r - 8, 0.35);
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) { rect(ctx, C.green, cm + dx * (r - 4) - 1, cy + dy * (r - 4) - 1, 3, 3, 0.95); }
  K.ctext(ctx, h.held, cm, cy - 2, C.white);
  K.ctext(ctx, h.up, cm, cy - r - 11, C.green); K.ctext(ctx, h.down, cm, cy + r + 6, C.green);
  K.rtext(ctx, h.left, cm - r - 5, cy - 2, C.green); text(ctx, h.right, cm + r + 6, cy - 2, C.green);
  text(ctx, `LB ${h.lb}`, cm - r - 40, cy - r - 18, C.amber); K.rtext(ctx, `RB ${h.rb}`, cm + r + 40 + 28, cy - r - 18, C.amber);
  px(ctx, C.ice, cm, cy, 1);
}
