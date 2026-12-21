// Concept D, HALO: a reticle-centered ring, and a HUD whose density follows the danger. Everything you steer by sits on one ring round the nose: shield and hull on its
// left, speed and throttle on its right, heat and fuel under it, the guns' charge over it, the pips as three short arcs inside its foot. Contacts beyond the view
// stand on a bearing ring just outside it, at the direction they lie, so the ring is also the radar's sky; a threat is a pulsing wedge there. In calm space the halo is a
// thin, quiet ring with the speed in it; in combat it thickens and everything lights. The corners hold only what's asked: where you are, the route, the target card, comms.
import * as K from './kit.js';
import { stateFor } from './state.js';
const { C, rect, text, tw, px, clamp01 } = K;

const D2R = Math.PI / 180, INK = [170, 235, 220];
export function draw(ctx, o) {
  const S = stateFor(o.scene), W = o.UW, H = o.UH, big = H >= 240, cm = Math.round(W / 2), cy = Math.round(H / 2) - (big ? 8 : 4), t = K.NOW, hold = o.hold;
  const R = big ? 58 : 42, al = S.id === 'combat' ? 1 : S.id === 'cruise' ? 0.6 : 0.4, th = al > 0.7 ? 2 : 1, cs = hold ? 0.3 : 1;
  const e = (a, r = R) => [cm + Math.cos(a * D2R) * r, cy + Math.sin(a * D2R) * r];
  const arc = (a0, a1, k, col, r = R, thick = th, back = 0.2) => K.arcGauge(ctx, cm, cy, r, r, a0 * D2R, a1 * D2R, k, col, thick, back * al + 0.06, INK);
  // ── the world: markers, the nose ──
  ctx.save(); ctx.globalAlpha = cs;
  if (S.mode === 'gravity') K.cruiseTicks(ctx, W, H, [255, 140, 40], 1, cm, cy);
  K.markers(ctx, S, o, { col: INK, hostCol: C.red, bracket: S.target && S.target.hostile ? 'ring' : 'diamond', tag: 'dist', maxSize: 26, hostiles: true, friends: true });
  ctx.restore();
  // ── the ring ──
  ctx.save();
  K.pixelEllipse(ctx, INK, cm, cy, R + 4, R + 4, 0.1 + 0.12 * al);
  const hc = S.hull < 0.3 ? C.red : S.hull < 0.6 ? C.amber : INK, shc = S.shield < 0.25 ? C.amber : C.blue;
  arc(145, 215, S.shield, shc, R, th + 1); arc(145, 215, S.hull, hc, R - 4, 1);
  const spc = S.mode === 'gravity' ? C.blue : INK;
  arc(35, -35, S.fwd / 1.1, spc, R, th + 1);
  { const a = 35 - 70 * (S.zone[0] / 1.1), b = 35 - 70 * (S.zone[1] / 1.1); K.arc(ctx, cm, cy, R + 4, R + 4, a * D2R, b * D2R, C.blue, 0.9, 1); const q = 35 - 70 * (S.throttle / 1.1), p0 = e(q, R - 5), p1 = e(q, R + 6); K.line(ctx, [255, 255, 255], p0[0], p0[1], p1[0], p1[1], 0.95); }
  arc(128, 52, S.heat, S.heat > 0.75 ? C.red : S.heat > 0.5 ? C.amber : INK, R, 1); // (heat along the foot from the left, fuel from the right: one band, two readings)
  if (S.hardpoints) arc(232, 308, S.cap, C.amber, R, 1);
  K.arcGauge(ctx, cm, cy, R + 7, R + 7, 52 * D2R, 36 * D2R, S.fuel, S.fuel < 0.2 ? C.red : INK, 1, 0.2, INK);
  // the pips: three short arcs inside the foot, eight segments each
  S.pips.forEach((p, i) => { const r = R - 9 - i * 4, col = [C.blue, C.amber, C.red][i]; for (let c = 0; c < 8; c++) { const a0 = (62 + c * 7.2) * D2R, a1 = a0 + 5.4 * D2R; K.arc(ctx, cm, cy, r, r, a0, a1, col, c < p ? 0.95 : 0.15, 2); } });
  if (al > 0.5) { const p = e(124, R - 8); text(ctx, 'S', Math.round(p[0] - 5), Math.round(p[1] - 5), C.blue, 0.8); text(ctx, 'E', Math.round(p[0] - 3), Math.round(p[1] + 0), C.amber, 0.8); text(ctx, 'W', Math.round(p[0] - 1), Math.round(p[1] + 5), C.red, 0.8); }
  // ticks and readouts: only the numbers that matter now
  for (const a of [145, 215, 35, -35, 128, 52, 232, 308]) { const p0 = e(a, R - 3), p1 = e(a, R + 3); K.line(ctx, INK, p0[0], p0[1], p1[0], p1[1], 0.4); }
  const sp = K.fmtSpeed(S.speedKms), p35 = e(35, R + 5);
  text(ctx, sp, Math.round(p35[0] + 2), Math.round(p35[1] + 2), spc, 0.95);
  const p215 = e(215, R + 5); K.rtext(ctx, `S${Math.round(S.shield * 100)} H${Math.round(S.hull * 100)}`, Math.round(p215[0] - 2), Math.round(p215[1] - 8), S.shield < 0.6 || S.hull < 0.6 ? shc : INK, al > 0.5 ? 0.95 : 0.55);
  if (!hold && (S.heat > 0.5 || S.fuel < 0.25)) K.ctext(ctx, S.heat > 0.5 ? `HEAT ${Math.round(S.heat * 100)}` : `FUEL ${Math.round(S.fuel * 100)}`, cm, cy + R + 8, S.heat > 0.75 ? C.red : C.amber, 1);
  else if (!hold) K.ctext(ctx, `FUEL ${Math.round(S.fuel * 100)} · HEAT ${Math.round(S.heat * 100)}`, cm, cy + R + 8, INK, 0.45);
  if (S.hardpoints) { const p = e(270, R + 4); K.ctext(ctx, `GRP ${S.fireGroup} · ${S.groups[0][0] ? S.groups[0][0].txt : ''}`, cm, Math.round(p[1] - 8), C.amber, 0.9); }
  // ── the bearing ring: contacts that aren't in front of you, at the direction they lie ──
  const BR = R + 11;
  if (al > 0.35 || hold) for (const b of S.contacts) {
    if (b.kind !== 'ship' && b.kind !== 'object') continue;
    const d = K.v3.sub(b.p, S.me.p), v = { x: K.v3.dot(d, S.me.r), y: K.v3.dot(d, S.me.u), z: K.v3.dot(d, S.me.f) }, az = Math.atan2(v.x, v.z);
    if (Math.abs(az) < 0.62 && v.z > 0) continue; // (in the view: the world's own marker)
    const a = K.threatAngle(v), p = [cm + Math.cos(a) * BR, cy + Math.sin(a) * BR * (BR > 60 ? 0.9 : 0.9)], col = b.hostile ? C.red : b.kind === 'object' ? C.dim : C.green;
    if (b.hostile) K.tri(ctx, p[0], p[1], col, 2.6, 0.95); else rect(ctx, col, Math.round(p[0]) - 1, Math.round(p[1]) - 1, 3, 3, 0.8);
  }
  // a threat: the ring flares at its bearing, a wedge, the name
  for (const tt of S.threats) {
    const a = K.threatAngle(tt.v), pl = K.pulse(t, 2.2);
    for (let k = -10; k <= 10; k++) { const q = (a / D2R) + k * 2.6; const pp = e(q, R + 4); px(ctx, C.red, pp[0], pp[1], pl * (1 - Math.abs(k) / 11)); const p2 = e(q, R + 5); px(ctx, C.red, p2[0], p2[1], pl * (1 - Math.abs(k) / 11) * 0.7); }
    const r = K.threatRim(ctx, W, H, a, BR + 8, BR + 8, C.red, pl, 5), lab = `${tt.name} ${tt.kind}`;
    K.btext(ctx, lab, Math.round(Math.min(W - tw(lab) - 4, Math.max(4, r.x - tw(lab) / 2))), Math.round(r.y + 6), C.red, pl);
  }
  ctx.restore();
  // ── the nose, inside the ring (the hold menu takes its place) ──
  if (!hold) { ctx.save(); K.nose(ctx, S, o, { col: INK }); ctx.restore(); }
  // ── the corners: only what's asked ──
  ctx.save(); ctx.globalAlpha = hold ? 0.3 : 1;
  const [mw, mc] = K.modeWord(S);
  text(ctx, mw, 6, 4, mc, 0.9); text(ctx, S.where, 6, 11, INK, 0.5);
  const tags = [S.mass && 'MASS LOCK', S.gear && 'GEAR', S.scoop && 'SCOOP', S.faOff && 'FA OFF', S.hardpoints && 'HARDPOINTS', S.id === 'combat' && 'WANTED'].filter(Boolean);
  tags.forEach((s, i) => text(ctx, s, 6, 20 + i * 7, s === 'WANTED' ? C.red : C.amber, 0.85));
  if (S.route) { K.rtext(ctx, `ROUTE ${S.route.left} · ${S.route.name}`, W - 6, 4, C.blue, 0.8); }
  if (S.mission && (S.id !== 'combat' || big)) { K.rtext(ctx, (S.mission.short || S.mission.title), W - 6, 11, C[S.mission.col] || C.amber, 0.9); K.rtext(ctx, S.mission.left, W - 6, 18, INK, 0.5); }
  else if (S.mission) { K.rtext(ctx, `${S.mission.short} ${S.mission.left}`, W - 6, 11, C.amber, 0.9); }
  // target card, bottom right (comes with a target, goes quiet when nothing changes)
  const T = S.target;
  if (T) {
    const cw = 102, x = W - cw - 6, y = H - 44 - (big ? 10 : 0), tc = T.hostile ? C.red : INK;
    rect(ctx, C.ink, x, y, cw, 36, 0.4); rect(ctx, tc, x, y, cw, 1, 0.8);
    if (T.kind === 'ship') K.shipHolo(ctx, T.cls, T.axes, S.me, T.p, x + 2, y + 3, 32, 20, T.hostile ? [255, 150, 120] : [150, 220, 255]); else K.targetHolo(ctx, S, x + 2, y + 3, 32, 22, tc);
    text(ctx, T.name.toUpperCase().slice(0, 16), x + 36, y + 4, tc); text(ctx, K.fmtDist(T.d).slice(0, 10), x + 36, y + 12, INK, 0.9); if (T.closing > 0) text(ctx, K.fmtEta(T.d / T.closing), x + 36, y + 19, C.blue, 0.9);
    if (T.hull !== undefined) { K.hbar(ctx, x + 3, y + 28, 44, 2, T.shield, C.blue); K.hbar(ctx, x + 52, y + 28, 46, 2, T.hull, T.hull < 0.3 ? C.red : C.green); } else text(ctx, (T.extra || T.kindLabel || '').slice(0, 21), x + 3, y + 28, C.dim, 0.9);
  }
  // radar, bottom center, quiet in calm space
  const rr = big ? [30, 10] : [24, 8];
  ctx.globalAlpha = (hold ? 0.3 : 1) * (0.4 + 0.6 * al);
  K.radar(ctx, S, cm, H - rr[1] - 6, rr[0], rr[1], { ring: INK, back: [6, 22, 20], ba: 0.35, rings: false });
  K.pixelEllipse(ctx, INK, cm, H - rr[1] - 6, rr[0], rr[1], 0.5);
  ctx.globalAlpha = hold ? 0.3 : 1;
  // comms left, prompts above the radar, toast
  const cn = 44; let yy = H - 12;
  if (!hold) S.comms.slice(0, 2).reverse().forEach((m, i) => { const s = `${m.who.toUpperCase()}: ${m.text.toUpperCase()}`; const w = s.slice(0, cn); K.btext(ctx, w, 6, yy - 8 - i * 8 - (S.comms.length > 1 ? 0 : 0), INK, 0.95 - (1 - i) * 0 - i * 0.2, 0.45); });
  if (!hold) S.prompts.slice(0, 2).forEach((s, i, a) => { const w = s.slice(0, 24); K.btext(ctx, w, W - 6 - tw(w), H - 52 - (big ? 10 : 0) - (a.length - i) * 8, C.amber, 1, 0.55); });
  if (S.toast) K.btext(ctx, S.toast, cm - Math.floor(tw(S.toast) / 2), 26, INK, 1, 0.5);
  if (big) { text(ctx, `HOLD ${S.cargo.used}/${S.cargo.cap} T · LIMPETS ${S.cargo.limpets}`, 6, 42, INK, 0.5); S.modules.filter((m) => m.k < 0.8).slice(0, 3).forEach((m, i) => text(ctx, `${m.n} ${Math.round(m.k * 100)}`, 6, 54 + i * 7, m.k < 0.5 ? C.red : C.amber, 0.95)); if (S.env && S.env.radNote) K.rtext(ctx, S.env.radNote, W - 6, 26, C.red, 0.9); }
  ctx.restore();
  if (hold) wheel(ctx, cm, cy, R);
}
/** The hold menu: the D-pad in the ring's middle, the words outside it on their sides, the bumpers at the ring's shoulders. The ring's arcs go on reading. */
function wheel(ctx, cm, cy, R) {
  const h = K.HOLD;
  K.pixelEllipseFill(ctx, C.ink, cm, cy, R - 12, R - 12, 0.6);
  rect(ctx, C.ice, cm - 3, cy - 10, 7, 21, 0.9); rect(ctx, C.ice, cm - 10, cy - 3, 21, 7, 0.9); rect(ctx, C.ink, cm - 2, cy - 2, 5, 5, 0.95);
  for (const [dx, dy] of [[0, -8], [0, 8], [-8, 0], [8, 0]]) rect(ctx, C.green, cm + dx - 1, cy + dy - 1, 3, 3, 1);
  text(ctx, h.held, cm - 1, cy - 2, C.white);
  K.btext(ctx, h.up, cm - Math.floor(tw(h.up) / 2), cy - R - 22, C.green, 1, 0.7); K.btext(ctx, h.down, cm - Math.floor(tw(h.down) / 2), cy + R + 18, C.green, 1, 0.7);
  K.btext(ctx, h.left, cm - R - 8 - tw(h.left), cy - 2, C.green, 1, 0.7); K.btext(ctx, h.right, cm + R + 8, cy - 2, C.green, 1, 0.7);
  K.btext(ctx, `LB ${h.lb}`, cm - R - 8 - tw(`LB ${h.lb}`), cy - R - 14, C.amber, 1, 0.7); K.btext(ctx, `RB ${h.rb}`, cm + R + 8, cy - R - 14, C.amber, 1, 0.7);
}
