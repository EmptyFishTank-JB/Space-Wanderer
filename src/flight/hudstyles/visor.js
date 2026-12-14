// VISOR: a helmet visor's HUD. The middle stays clear: the reticle and the world's own markers. The vitals are thin arcs on the visor's rim (shield and hull up
// the left, speed with its safe band and the throttle's mark up the right, heat and fuel along the foot); one ice-white ink, color only for what wants you.
// It gets louder with the danger: the arcs brighten, the radar and the power distributor come up from the foot. Cards (the target, the mission, the damage)
// come when there is news and go after a few seconds; the comms and prompts stand over the radar. Held buttons dim the rest and open a ring in the middle.
import { UW as W, UH as H } from '../../render/ui.js';
import { sep } from '../../render/gfx.js';
import { fmtSpeed, fmtDist, fmtEta, radarScope, ownShipHolo, targetHoloDraw } from '../hud.js';
import { drawWorld } from '../hudworld.js';
import { FLAG_LAMPS } from '../hudstate.js';
import * as K from '../hudtiles.js';
const { C, rect, text, tw, clamp01, layout, drawTiles } = K;

const INK = C.ice, D2R = Math.PI / 180;
const V = { t: null, alert: 0, tgt: null, tgtSince: 0, miss: null, missSince: 0, hitUntil: 0 };
/** The contextual state: how loud it is (rises at once, falls over a few seconds), and which cards are up. */
function prep(S) {
  const t = S.t, dt = V.t === null ? 0 : Math.max(0, Math.min(0.5, t - V.t));
  V.t = t; V.alert = S.alert >= V.alert ? S.alert : Math.max(S.alert, V.alert - dt * 0.3);
  const tk = S.target ? S.target.name : ''; if (tk !== V.tgt) { V.tgt = tk; V.tgtSince = t; }
  const mk = S.mission ? S.mission.title : ''; if (mk !== V.miss) { V.miss = mk; V.missSince = t; }
  if (S.o.hit) V.hitUntil = t + 4;
  const hold = !!S.o.holdWheel;
  S.v = { alert: V.alert, hold, card: !!S.target && (t - V.tgtSince < 8 || S.target.hostile || hold || V.alert > 0.5), mission: !!S.mission && (t - V.missSince < 10 || hold), dmg: t < V.hitUntil || (V.alert > 0.7 && S.modules && S.modules.some((m) => m.k < 0.8)) };
  return S.v;
}
/** The geometry of the visor for a layer W x H. */
export function geometry(W0 = W, H0 = H) {
  const big = H0 >= 240, cm = Math.round(W0 / 2), cy = Math.round(H0 / 2), rx = W0 / 2 - (big ? 18 : 14), ry = H0 / 2 - (big ? 14 : 10), rr = big ? [34, 11] : [26, 9];
  return { big, cm, cy, rx, ry, rr, rcy: H0 - (big ? 22 : 15), ink: 42 };
}
const modeCol = (S) => (S.modeBreaking ? (Math.sin(S.t * 10) > 0 ? C.red : C.amber) : S.modeCls === 'super' ? C.blue : S.modeCls === 'warn' ? C.amber : INK);

/** The tiles for this state. */
export function tiles(S) {
  const { o, c, t } = S, g = geometry(), { cm, cy, rx, ry, rr, rcy, big } = g, v = S.v || prep(S), T = S.target, a = 0.55 + 0.45 * v.alert, hold = v.hold, list = [];
  const e = (ang, dr = 0) => [cm + Math.cos(ang * D2R) * (rx + dr), cy + Math.sin(ang * D2R) * (ry + (dr * ry) / rx)];
  const lbl = (id, ang, dr, s, col, dx, dy, al = 0.9) => { const p = e(ang, dr), w = tw(s); list.push({ id, anchor: 'at', at: () => [Math.round(p[0] + dx - (dx < 0 ? w : 0)), Math.round(p[1] + dy)], w, h: 5, draw: (ctx, r) => text(ctx, s, r.x, r.y, col, al) }); };
  // the arcs' own numbers, first in the list so nothing stands on them
  const hc = S.hull < 0.3 ? C.red : S.hull < 0.6 ? C.amber : INK, shc = S.shield < 0.25 ? C.amber : C.blue, spc = S.super || S.glide ? C.blue : INK;
  if (S.shielded) lbl('lblShield', 214, 0, S.shieldsOff ? 'OFF' : `S${Math.round(S.shield * 100)}`, shc, 1, -9);
  lbl('lblHull', 214, -5, `H${Math.round(S.hull * 100)}`, hc, 6, -2);
  lbl('lblSpeed', 34, 0, fmtSpeed(S.speed), spc, -tw(fmtSpeed(S.speed)) + 6, 6, 0.95);
  lbl('lblHeat', 132, 0, `HEAT ${Math.round(S.heat * 100)}`, S.heat > 0.5 ? C.amber : INK, -tw(`HEAT ${Math.round(S.heat * 100)}`) + 4, 3, S.heat > 0.5 ? 1 : 0.6);
  { const s = `FUEL ${Math.round(S.fuel * 100)}`; lbl('lblFuel', 48, 0, s, S.fuel < 0.2 ? C.red : INK, 4, 3, 0.6); }
  // the top line: the mode and the place, the status words, the route
  const tagsMax = Math.floor(W * 0.3), modeW = Math.min(tw(S.modeLine) + 4 + tw(`· ${S.where}`), cm - 12 - Math.round(tagsMax / 2) - 8);
  list.push({ id: 'mode', anchor: 'at', at: () => [8, 3], w: modeW, h: 6, draw: (ctx, r) => { text(ctx, S.modeLine, r.x, r.y, modeCol(S), 0.9); text(ctx, `· ${S.where}`.slice(0, Math.max(6, Math.floor((r.w - tw(S.modeLine) - 4) / 4))), r.x + tw(S.modeLine) + 4, r.y, INK, 0.5); } });
  const tags = [S.mass && 'MASS LOCK', S.gear && 'GEAR', S.scoop && 'SCOOP', S.faOff && 'FA OFF', S.hardpoints && `HARDPOINTS${S.hardpoints === 'DEPLOYED' ? '' : '..'}`, S.wanted && 'WANTED', S.lights && 'LIGHTS', o.ap && 'DOCK PC'].filter(Boolean).join('  ·  ');
  if (tags) list.push({ id: 'tags', anchor: 'at', at: () => [cm - Math.floor(Math.min(tw(tags), tagsMax) / 2), 3], w: Math.min(tw(tags), tagsMax), h: 6, draw: (ctx, r) => text(ctx, tags.slice(0, Math.floor(r.w / 4)), r.x, r.y, S.wanted ? C.red : C.amber, 0.85) });
  if (S.route) { const s = `ROUTE ${S.route.left} JUMP${S.route.left === 1 ? '' : 'S'} · ${S.route.name.toUpperCase()}`.slice(0, Math.floor(W * 0.28 / 4)); list.push({ id: 'route', anchor: 'at', at: () => [W - 8 - tw(s), 3], w: tw(s), h: 6, draw: (ctx, r) => text(ctx, s, r.x, r.y, INK, 0.5) }); }
  // the radar and the power distributor at the foot, louder with the danger
  list.push({ id: 'radar', anchor: 'at', at: () => [cm - rr[0] - 1, rcy - rr[1] - 1], w: rr[0] * 2 + 3, h: rr[1] * 2 + 3, draw: (ctx) => { ctx.save(); ctx.globalAlpha = (hold ? 0.35 : 1) * (0.55 + 0.45 * v.alert); radarScope(ctx, o, c, T, S.W0, t, cm, rcy, rr[0], rr[1], { ring: INK, back: [6, 16, 24], ba: 0.3, rings: false }); ctx.restore(); } });
  if (S.pips) list.push({ id: 'pips', anchor: 'at', at: () => [cm - 20, rcy - rr[1] - 14], w: 40, h: 10, draw: (ctx, r) => { ctx.save(); ctx.globalAlpha = (hold ? 0.35 : 1) * (0.3 + 0.7 * v.alert); S.pips.forEach((p, i) => { const y = r.y + i * 3, col = [C.blue, C.amber, C.red][i]; text(ctx, ['S', 'E', 'W'][i], r.x, y - 2, col, 0.8); for (let k = 0; k < 8; k++) rect(ctx, col, r.x + 6 + k * 4, y, 3, 2, k < p ? 0.95 : 0.16); }); ctx.restore(); } });
  // the cards: the left stack (mission, flags, damage), the right (altitude, the target)
  const flags = S.flags.filter(([s]) => !Object.values(FLAG_LAMPS).some((re) => re.test(s)));
  const flagRoom = Math.max(0, Math.floor((cy + 40 - (v.mission ? 30 : 12)) / 8));
  const flagShown = flags.slice(0, flags.length > flagRoom ? Math.max(0, flagRoom - 1) : flagRoom); if (flags.length > flagRoom) flagShown.push([`+${flags.length - flagShown.length} MORE`, C.dim]);
  const msgLs = S.toast ? K.wrap(String(S.toast).toUpperCase(), Math.max(20, Math.floor(Math.min(W * 0.3, 108) / 4))).slice(0, 3) : [];
  if (S.help && !hold) list.push({ id: 'help', anchor: 'at', at: () => [cm - Math.floor((Math.max(...S.help.map((s) => tw(sep(s)))) + 8) / 2), 16], w: Math.max(...S.help.map((s) => tw(sep(s)))) + 8, h: S.help.length * 8 + 4, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.5); S.help.forEach((s, i) => text(ctx, sep(s), r.x + 4, r.y + 3 + i * 8, [200, 220, 210])); } });
  if (msgLs.length) list.push({ id: 'msg', anchor: 'tl', w: Math.max(...msgLs.map(tw)) + 6, h: msgLs.length * 7 + 2, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.4); msgLs.forEach((m, i) => text(ctx, m, r.x + 3, r.y + 2 + i * 7, [230, 240, 235], S.msgAlpha)); } });
  if (v.mission) { const l1 = S.mission.title.slice(0, 28), l2 = `${S.mission.where} · ${S.mission.left}`.slice(0, 34); list.push({ id: 'mission', anchor: 'tl', opt: true, w: Math.max(tw(l1), tw(l2)) + 6, h: 16, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.3); text(ctx, l1, r.x + 3, r.y + 2, S.mission.col || C.amber, 0.9); text(ctx, l2, r.x + 3, r.y + 9, INK, 0.55); } }); }
  if (flagShown.length) list.push({ id: 'flags', anchor: 'tl', opt: true, w: Math.max(...flagShown.map(([s]) => tw(s))) + 6, h: flagShown.length * 8, draw: (ctx, r) => flagShown.forEach(([s, col], i) => { rect(ctx, C.ink, r.x, r.y + i * 8, tw(s) + 6, 8, 0.4); text(ctx, s, r.x + 3, r.y + i * 8 + 1, col === C.dim ? INK : col, 0.9); }) });
  if (S.cargo && big) list.push({ id: 'cargo', anchor: 'tl', opt: true, w: tw(`HOLD ${S.cargo.used}/${S.cargo.cap} T`) + 6, h: 8, draw: (ctx, r) => text(ctx, `HOLD ${S.cargo.used}/${S.cargo.cap} T`, r.x + 3, r.y + 1, INK, 0.5) });
  if (v.dmg && S.modules) list.push({ id: 'damage', anchor: 'tl', opt: true, w: 78, h: 24, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.3); if (o.holo && o.holo.polys) ownShipHolo(ctx, o, c, t, r.x, r.y + 1, 34, 20, INK === C.ice ? [150, 215, 255] : INK); S.modules.filter((m) => m.k < 0.8).slice(0, 3).forEach((m, i) => text(ctx, `${m.n} ${Math.round(m.k * 100)}`, r.x + 36, r.y + 3 + i * 7, m.k < 0.5 ? C.red : C.amber, 0.95)); } });
  if (S.altText) { const a1 = `ALT ${S.altText[0]}`, a2 = S.altText[1], a3 = `G ${S.gravity.toFixed(2)}`, ww = Math.max(tw(a1), tw(a2), tw(a3)) + 6; list.push({ id: 'alt', anchor: 'tr', opt: true, w: ww, h: 24, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.4); text(ctx, a1, r.x + 3, r.y + 2, INK); text(ctx, a2, r.x + 3, r.y + 9, S.alt.vs < -0.007 && S.alt.alt < 1 ? C.red : INK); text(ctx, a3, r.x + 3, r.y + 16, C.dim); } }); }
  if (v.card && T) {
    const tc = T.hostile ? C.red : INK, cw = big ? 112 : 100;
    list.push({ id: 'target', anchor: 'tr', opt: true, w: cw, h: big && S.cargo ? 40 : 34, draw: (ctx, r) => {
      rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.32); rect(ctx, tc, r.x, r.y, 1, r.h, 0.8); rect(ctx, tc, r.x, r.y, 6, 1, 0.8); rect(ctx, tc, r.x, r.y + r.h - 1, 6, 1, 0.8);
      targetHoloDraw(ctx, T, t, r.x + 18, r.y + 14, 30, 20, tc, T.hostile ? [255, 150, 120] : [150, 220, 255]);
      const room = Math.floor((r.w - 38) / 4);
      text(ctx, T.name.toUpperCase().slice(0, room), r.x + 36, r.y + 3, tc); text(ctx, fmtDist(T.d), r.x + 36, r.y + 11, INK, 0.9);
      if (T.eta !== null && T.eta >= 0) text(ctx, `ETA ${fmtEta(T.eta)}`.slice(0, room), r.x + 36, r.y + 18, C.blue, 0.9);
      if (T.hull !== undefined) { K.hbar(ctx, r.x + 36, r.y + 27, 28, 2, T.shield ?? 0, C.blue); K.hbar(ctx, r.x + 68, r.y + 27, 28, 2, T.hull, T.hull < 0.3 ? C.red : INK); } else text(ctx, String(T.kindLabel || '').toUpperCase().slice(0, room), r.x + 36, r.y + 26, C.dim, 0.9);
    } });
  }
  // over the radar: the prompts, the comms (fading)
  const pr = hold ? [] : S.prompts.slice(0, 2).map((s) => s.slice(0, Math.floor(W * 0.6 / 4)));
  const cn = Math.floor(W * 0.6 / 4), rows = [];
  if (!hold) for (const m of S.comms.slice(-2)) { const al = clamp01(1.4 - m.age / 14); if (al > 0) rows.push({ s: `${m.who.toUpperCase()}: ${m.text.toUpperCase()}`.slice(0, cn), al }); }
  pr.forEach((s, i) => list.push({ id: `prompt${i}`, anchor: 'bc', opt: i > 0, w: tw(s) + 4, h: 7, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.45); text(ctx, s, r.x + 2, r.y + 1, C.amber); } }));
  rows.reverse().forEach((m, i) => list.push({ id: `comm${i}`, anchor: 'bc', opt: true, w: tw(m.s) + 4, h: 7, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.35 * m.al); text(ctx, m.s, r.x + 2, r.y + 1, INK, 0.95 * m.al); } }));
  if (S.kit && !hold) list.push({ id: 'kit', anchor: 'bc', opt: true, w: tw(S.kit) + 4, h: 7, draw: (ctx, r) => text(ctx, S.kit, r.x + 2, r.y + 1, INK, 0.5) });
  void a;
  return list;
}
export function place(S) { prep(S); const g = geometry(); return layout(tiles(S), S, W, H, { top: 12, left: g.ink, right: g.ink, bottom: H - (g.rcy - g.rr[1] - 16), gap: 1 }); }
export function draw(ctx, o, S) {
  const v = prep(S), g = geometry(), { cm, cy, rx, ry } = g, t = S.t, hold = v.hold, a = 0.55 + 0.45 * v.alert, th = v.alert > 0.5 ? 2 : 1;
  const placed = place(S);
  ctx.save(); ctx.globalAlpha = hold ? 0.3 : 1;
  const alt = placed.find((p) => p.id === 'alt');
  drawWorld(ctx, o, S, { bracket: S.target && S.target.hostile ? 'ring' : 'diamond', tag: 'dist', col: INK, hostCol: C.red, maxSize: 26, reticleCol: INK, tagBottom: 30, tagTop: 14, figBottom: 30, compassY: 14, glideY: 36, hullY: 16, interdictY: Math.max(60, cy - 6), gaugeAt: [W - 22, alt ? alt.y + alt.h + 20 : 44], arcs: true });
  ctx.restore();
  // the rim's arcs
  const e = (ang, dr = 0) => [cm + Math.cos(ang * D2R) * (rx + dr), cy + Math.sin(ang * D2R) * (ry + (dr * ry) / rx)];
  const hc = S.hull < 0.3 ? C.red : S.hull < 0.6 ? C.amber : INK, shc = S.shield < 0.25 ? C.amber : C.blue, spc = S.super || S.glide ? C.blue : INK;
  ctx.save(); ctx.globalAlpha = a;
  if (S.shielded) K.arcGauge(ctx, cm, cy, rx, ry, 146 * D2R, 214 * D2R, S.shield, shc, th, 0.18, INK);
  K.arcGauge(ctx, cm, cy, rx - 5, ry - (5 * ry) / rx, 146 * D2R, 214 * D2R, S.hull, hc, 1, 0.18, INK);
  K.arcGauge(ctx, cm, cy, rx, ry, 34 * D2R, -34 * D2R, Math.max(0, S.fwd) / 1.1, S.fwd < 0 ? C.red : spc, th, 0.18, INK);
  if (S.zone) K.arc(ctx, cm, cy, rx - 5, ry - (5 * ry) / rx, (34 - 68 * (S.zone[0] / 1.1)) * D2R, (34 - 68 * (S.zone[1] / 1.1)) * D2R, C.blue, 0.9, 1);
  { const q = 34 - 68 * (Math.abs(S.throttle) / 1.1), p = e(q, 2), r2 = e(q, -8); K.line(ctx, S.throttle < 0 ? C.red : [255, 255, 255], p[0], p[1], r2[0], r2[1], 0.95); }
  if (S.boostOn) { const p = e(-26, -9); text(ctx, 'BOOST', Math.round(p[0] - 20), Math.round(p[1]), C.amber, 0.9); } else if (S.boostFill !== null) { const p = e(-26, -9); rect(ctx, C.amber, Math.round(p[0] - 20), Math.round(p[1]), Math.round(19 * S.boostFill), 1, 0.7); }
  K.arcGauge(ctx, cm, cy, rx, ry, 132 * D2R, 106 * D2R, S.heat, S.heat > 0.75 ? C.red : S.heat > 0.5 ? C.amber : INK, th, 0.18, INK);
  K.arcGauge(ctx, cm, cy, rx, ry, 48 * D2R, 74 * D2R, S.fuel, S.fuel < 0.2 ? C.red : INK, th, 0.18, INK);
  for (const ang of [146, 214, 34, -34, 132, 106, 48, 74]) { const p = e(ang, -3), q = e(ang, 3); K.line(ctx, INK, p[0], p[1], q[0], q[1], 0.5); }
  ctx.restore();
  ctx.save(); ctx.globalAlpha = hold ? 0.35 : 1; drawTiles(ctx, placed, S); ctx.restore();
  for (const th2 of S.threats.slice(0, 2)) {
    const ang = K.threatAngle(th2.v), al = K.pulse(t, 2.2), r = K.threatRim(ctx, W, H, ang, rx - 8, ry - 8, C.red, al, 6), lab = `${th2.name} ${th2.kind}`;
    K.btext(ctx, lab, Math.round(Math.min(W - tw(lab) - 4, Math.max(4, r.x - tw(lab) / 2))), Math.round(r.y - 13), C.red, al);
  }
  if (o.hit) for (let i = 0; i < 4; i++) rect(ctx, C.red, i * 2, cy - 40 + i * 2, 2, 80 - i * 4, 0.1 * (1 - i / 4));
  if (hold) ring(ctx, o.holdWheel, cm, cy);
  return placed;
}
/** The hold menu: a ring in the middle (the arcs stay and read; the rest dims), the D-pad's arms out to their words, the bumpers at the shoulders, the face buttons listed under it. */
function ring(ctx, w, cm, cy) {
  const s = w.spots, r = 24;
  K.pixelEllipseFill(ctx, C.ink, cm, cy, r + 3, r + 3, 0.55);
  K.pixelEllipse(ctx, INK, cm, cy, r, r, 0.9); K.pixelEllipse(ctx, INK, cm, cy, r - 8, r - 8, 0.35);
  for (const [k, dx, dy] of [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]]) rect(ctx, s[k] ? C.green : C.dim, cm + dx * (r - 4) - 1, cy + dy * (r - 4) - 1, 3, 3, s[k] ? 0.95 : 0.4);
  K.ctext(ctx, w.held, cm, cy - 2, C.white);
  const room = Math.max(24, cm - r - 8);
  if (s.up) K.btext(ctx, s.up, cm - Math.floor(tw(s.up) / 2), cy - r - 11, C.green, 1, 0.6);
  if (s.down) K.btext(ctx, s.down, cm - Math.floor(tw(s.down) / 2), cy + r + 6, C.green, 1, 0.6);
  if (s.left) { const l = s.left.slice(0, Math.floor(room / 4)); K.btext(ctx, l, cm - r - 5 - tw(l), cy - 2, C.green, 1, 0.6); }
  if (s.right) { const l = s.right.slice(0, Math.floor(room / 4)); K.btext(ctx, l, cm + r + 6, cy - 2, C.green, 1, 0.6); }
  if (s.lb) { const l = `LB ${s.lb}`.slice(0, Math.floor(room / 4)); K.btext(ctx, l, cm - r - 5 - tw(l), cy - r - 18, C.amber, 1, 0.6); }
  if (s.rb) { const l = `RB ${s.rb}`.slice(0, Math.floor(room / 4)); K.btext(ctx, l, cm + r + 6, cy - r - 18, C.amber, 1, 0.6); }
  const rest = ['a', 'b', 'x', 'y'].filter((k) => s[k]).map((k) => `${k.toUpperCase()} ${s[k]}`).concat(w.more || []).slice(0, 5);
  rest.forEach((l, i) => K.btext(ctx, l.slice(0, 30), cm - Math.floor(tw(l.slice(0, 30)) / 2), cy + r + 16 + i * 8, C.green, 1, 0.6));
}
