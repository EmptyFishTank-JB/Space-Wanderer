// HALO: a reticle-centered ring, and a HUD whose density follows the danger. Everything you steer by sits on one ring round the nose: shield and hull on its left,
// speed and the throttle's mark on its right, heat and fuel under it, the guns' charge over it (hardpoints out), the power distributor as three short arcs inside its
// foot. Contacts that are not in front of you stand on a bearing ring just outside it, at the direction they lie, so the ring is also the radar's sky; a threat is a
// pulsing wedge there and the ring flares where it lies. A small radar stays at the foot for range. In calm space the ring is thin and quiet; in combat it thickens
// and everything lights. The corners hold what is asked: the place and status words, the route and mission, the comms, the target card, the prompts.
import { UW as W, UH as H } from '../../render/ui.js';
import { sep } from '../../render/gfx.js';
import { fmtSpeed, fmtDist, fmtEta, radarScope, ownShipHolo, targetHoloDraw } from '../hud.js';
import { drawWorld } from '../hudworld.js';
import { FLAG_LAMPS } from '../hudstate.js';
import { v3 } from '../world3d.js';
import * as K from '../hudtiles.js';
const { C, rect, text, tw, clamp01, layout, drawTiles } = K;

const D2R = Math.PI / 180, INK = [170, 235, 220];
const V = { t: null, alert: 0 };
/** How loud it is: rises at once, falls over a few seconds. */
function prep(S) {
  const dt = V.t === null ? 0 : Math.max(0, Math.min(0.5, S.t - V.t));
  V.t = S.t; V.alert = S.alert >= V.alert ? S.alert : Math.max(S.alert, V.alert - dt * 0.3);
  S.v = { alert: V.alert, hold: !!S.o.holdWheel, al: 0.4 + 0.6 * V.alert };
  return S.v;
}
// (big from 260 high: at 426 x 240, the 2X render scale's default layer, its ring would reach the coordinates)
export function geometry(W0 = W, H0 = H) { const big = H0 >= 260; return { big, cm: Math.round(W0 / 2), cy: Math.round(H0 / 2) - (big ? 8 : 4), R: big ? 58 : 42, rr: big ? [30, 10] : [24, 8] }; }
const modeCol = (S) => (S.modeBreaking ? (Math.sin(S.t * 10) > 0 ? C.red : C.amber) : S.modeCls === 'gravity' ? C.blue : S.modeCls === 'warn' ? C.amber : INK);

/**
 * The power distributor in the ring's foot, SYS, ENG, WEP at the left, middle and right of it (the D-pad's order: left, up, right): three short radial
 * columns standing on the ring's inner edge at 90 + A, 90 and 90 - A degrees (screen angles: 90 is straight down), each four pips growing in toward the
 * middle (up, as the foot reads), each pip a short arc, a half pip the lit outer half of its band. The labels (a wedge for the D-pad's direction and the
 * letter) sit in from each column's top. Returns { cols: [{ a (deg), cells: [{ r (inner radius), h, half (angle, rad) }], label: { x, y } }], x, y, w, h (the bounding box) }.
 */
export function pipsGeom(g = geometry()) {
  const { cm, cy, R, big } = g, A = big ? 22 : 26, h = big ? 3 : 2, gap = 1, len = big ? 9 : 7, r0 = R - 6, cols = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (let i = 0; i < 3; i++) {
    const a = 90 + (1 - i) * A, cells = [];
    for (let k = 0; k < 4; k++) {
      const r = r0 - k * (h + gap) - h, half = len / 2 / (r + h / 2);
      cells.push({ r, h, half });
      for (const sgn of [-1, 1]) for (const rr of [r, r + h]) grow(cm + Math.cos(a * D2R + sgn * half) * rr, cy + Math.sin(a * D2R + sgn * half) * rr);
    }
    const rl = r0 - 4 * (h + gap) - 4, lx = Math.round(cm + Math.cos(a * D2R) * rl) - 3, ly = Math.round(cy + Math.sin(a * D2R) * rl) - 2;
    cols.push({ a, cells, label: { x: lx, y: ly } });
    grow(lx, ly); grow(lx + 7, ly + 5);
  }
  const x = Math.floor(x0), y = Math.floor(y0);
  return { cols, x, y, w: Math.ceil(x1) - x + 1, h: Math.ceil(y1) - y + 1 };
}
/** The off-screen contacts on the bearing ring: [{ a (screen angle), hostile, kind }]. Real contacts: the radar's ships and objects. */
export function bearings(S) {
  const o = S.o, A = o.nose && o.nose.f ? o.nose : o.craft, out = [];
  for (const b of o.blips || []) {
    if (b.kind !== 'ship' && b.kind !== 'object') continue;
    const d = v3.sub(b.p, S.W0), dist = v3.len(d);
    if (dist > 8 || dist < 1e-6) continue;
    const v = { x: v3.dot(d, A.r), y: v3.dot(d, A.u), z: v3.dot(d, A.f) }, az = Math.atan2(v.x, v.z);
    if (Math.abs(az) < 0.62 && v.z > 0) continue; // (in the view: the world's own marker)
    out.push({ a: K.threatAngle(v), hostile: !!b.hostile, kind: b.kind });
  }
  return out;
}
export function tiles(S) {
  const { o, c, t } = S, g = geometry(), { cm, cy, R, rr, big } = g, v = S.v || prep(S), T = S.target, hold = v.hold, al = v.al, list = [];
  const e = (a, r = R) => [cm + Math.cos(a * D2R) * r, cy + Math.sin(a * D2R) * r];
  const lbl = (id, s, x, y, col, a = 0.9) => { const w = tw(s); list.push({ id, anchor: 'at', at: () => [Math.round(x), Math.round(y)], w, h: 5, draw: (ctx, r) => text(ctx, s, r.x, r.y, col, a) }); };
  // the ring's own words, first in the list so nothing stands on them
  const hc = S.hull < 0.3 ? C.red : S.hull < 0.6 ? C.amber : INK, shc = S.shield < 0.25 ? C.amber : C.blue, spc = S.super || S.glide ? C.blue : INK;
  { const sp = fmtSpeed(S.speed), p = e(35, R + 5); lbl('lblSpeed', sp, p[0] + 2, p[1] + 2, spc, 0.95); }
  { const s = `${S.shielded ? (S.shieldsOff ? 'OFF' : `S${Math.round(S.shield * 100)}`) : ''} H${Math.round(S.hull * 100)}`.trim(), p = e(215, R + 5); lbl('lblVitals', s, p[0] - 2 - tw(s), p[1] - 8, S.shield < 0.6 || S.hull < 0.6 ? shc : INK, al > 0.5 ? 0.95 : 0.55); }
  if (!hold) {
    const hot = S.heat > 0.5, low = S.fuel < 0.25, s = hot ? `HEAT ${Math.round(S.heat * 100)}` : low ? `FUEL ${Math.round(S.fuel * 100)}` : `FUEL ${Math.round(S.fuel * 100)} · HEAT ${Math.round(S.heat * 100)}`;
    lbl('lblFoot', s, cm - tw(s) / 2, cy + R + 8, S.heat > 0.75 ? C.red : hot || low ? C.amber : INK, hot || low ? 1 : 0.45);
  }
  if (S.hardpoints) { const gs = S.groups && S.groups[0] && S.groups[0][0] ? S.groups[0][0].txt || '' : '', s = `GRP ${S.fireGroup || 'A'} · ${gs}`.trim(); lbl('lblGuns', s, cm - tw(s) / 2, cy - R - 12, C.amber, 0.9); }
  // the corners: the place and mode, the status words, the flags (top left); the route, the mission (top right)
  const tags = [S.mass && 'MASS LOCK', S.gear && 'GEAR', S.scoop && 'SCOOP', S.faOff && 'FA OFF', S.hardpoints && 'HARDPOINTS', S.wanted && 'WANTED', S.lights && 'LIGHTS', o.ap && 'DOCK COMPUTER'].filter(Boolean);
  const flags = S.flags.filter(([s]) => !Object.values(FLAG_LAMPS).some((re) => re.test(s)));
  const left = [[S.modeLine, modeCol(S), 0.9], [S.where, INK, 0.5], ...tags.map((s) => [s, s === 'WANTED' ? C.red : C.amber, 0.85]), ...flags.map(([s, col]) => [s, col, 0.9])];
  const room = Math.max(3, Math.floor((cy + R - 12) / 7)), shown = left.slice(0, left.length > room ? room - 1 : room); if (left.length > shown.length) shown.push([`+${left.length - shown.length} MORE`, C.dim, 0.8]);
  const vit = e(215, R + 5), vitW = tw(`${S.shielded ? (S.shieldsOff ? 'OFF' : `S${Math.round(S.shield * 100)}`) : ''} H${Math.round(S.hull * 100)}`.trim()), maxL = Math.min(cm - R - 14, Math.floor(vit[0] - 2 - vitW - 4)); // (clear of the ring, its bearing ring and its words)
  list.push({ id: 'left', anchor: 'tl', w: Math.min(maxL - 2, Math.max(...shown.map(([s]) => tw(s)))), h: shown.length * 7, draw: (ctx, r) => shown.forEach(([s, col, a], i) => text(ctx, s.slice(0, Math.floor(r.w / 4)), r.x, r.y + i * 7, col, a)) });
  const rt = [];
  if (S.route) rt.push([`ROUTE ${S.route.left} · ${S.route.name.toUpperCase()}`, C.blue, 0.8]);
  if (S.mission) rt.push([S.mission.title.slice(0, 26), S.mission.col || C.amber, 0.9], [S.mission.left, INK, 0.5]);
  if (S.cargo && big) rt.push([`HOLD ${S.cargo.used}/${S.cargo.cap} T`, INK, 0.5]);
  if (S.warp && S.warp.cool > 0) rt.push([`WARP COOL ${Math.ceil(S.warp.cool)} S`, C.amber, 0.9]);
  if (S.super && S.fuelRate) rt.push([S.fuelRate, C.dim, 0.9]);
  if (S.altText) rt.push([`ALT ${S.altText[0]}`, INK, 0.9], [S.altText[1], S.alt.vs < -0.007 && S.alt.alt < 1 ? C.red : INK, 0.9], [`G ${S.gravity.toFixed(2)}`, C.dim, 0.9]);
  if (big && S.modules) S.modules.filter((m) => m.k < 0.8).slice(0, 3).forEach((m) => rt.push([`${m.n} ${Math.round(m.k * 100)}`, m.k < 0.5 ? C.red : C.amber, 0.95]));
  if (rt.length) { const rw = Math.min(maxL - 2, Math.max(...rt.map(([s]) => tw(s)))); list.push({ id: 'right', anchor: 'tr', opt: true, w: rw, h: rt.length * 7, draw: (ctx, r) => rt.forEach(([s, col, a], i) => K.rtext(ctx, s.slice(0, Math.floor(r.w / 4)), r.x + r.w, r.y + i * 7, col, a)) }); }
  if (S.help && !hold) { const hw = Math.max(...S.help.map((s) => tw(sep(s)))) + 8; list.push({ id: 'help', anchor: 'at', at: () => [cm - Math.floor(hw / 2), 3], w: hw, h: S.help.length * 8 + 4, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.5); S.help.forEach((s, i) => text(ctx, sep(s), r.x + 4, r.y + 3 + i * 8, [200, 220, 210])); } }); }
  const msgLs = S.toast ? K.wrap(String(S.toast).toUpperCase(), Math.max(20, Math.floor((maxL * 0.9) / 4))).slice(0, 2) : [];
  // the foot: the radar; the target card bottom right with the prompts over it; the comms bottom left
  list.push({ id: 'radar', anchor: 'at', at: () => [cm - rr[0] - 1, H - rr[1] * 2 - 7], w: rr[0] * 2 + 3, h: rr[1] * 2 + 3, draw: (ctx) => { ctx.save(); ctx.globalAlpha = (hold ? 0.3 : 1) * (0.4 + 0.6 * al); radarScope(ctx, o, c, T, S.W0, t, cm, H - rr[1] - 6, rr[0], rr[1], { ring: INK, back: [6, 22, 20], ba: 0.35, rings: false }); ctx.restore(); } });
  // the power distributor in the ring's foot (a tile, so nothing is put on it)
  if (S.pips) { const PG = pipsGeom(g); list.push({ id: 'pips', anchor: 'at', at: () => [PG.x, PG.y], w: PG.w, h: PG.h, draw: (ctx) => drawPips(ctx, S, PG, al > 0.5) }); }
  const cw = 102, cardW = Math.min(cw, W - cm - rr[0] - 8);
  if (T) list.push({ id: 'target', anchor: 'br', w: cardW, h: 36, draw: (ctx, r) => {
    const tc = T.hostile ? C.red : INK;
    rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.4); rect(ctx, tc, r.x, r.y, r.w, 1, 0.8);
    targetHoloDraw(ctx, T, t, r.x + 18, r.y + 13, 32, 20, tc, T.hostile ? [255, 150, 120] : [150, 220, 255]);
    const room = Math.floor((r.w - 38) / 4);
    text(ctx, T.name.toUpperCase().slice(0, room), r.x + 36, r.y + 4, tc); text(ctx, fmtDist(T.d).slice(0, room), r.x + 36, r.y + 12, INK, 0.9); if (T.eta !== null && T.eta >= 0) text(ctx, fmtEta(T.eta).slice(0, room), r.x + 36, r.y + 19, C.blue, 0.9);
    if (T.subLine) { rect(ctx, C.ink, r.x + 35, r.y + 18, r.w - 37, 8, 0.8); text(ctx, `> ${T.subLine}`.slice(0, room), r.x + 36, r.y + 19, [240, 200, 120]); } // (the subsystem picked: in the eta's place)
    if (T.hull !== undefined) { K.hbar(ctx, r.x + 3, r.y + 28, Math.floor(r.w / 2) - 5, 2, T.shield ?? 0, C.blue); K.hbar(ctx, r.x + Math.floor(r.w / 2) + 2, r.y + 28, Math.floor(r.w / 2) - 5, 2, T.hull, T.hull < 0.3 ? C.red : C.green); } else text(ctx, String(T.kindLabel || '').toUpperCase().slice(0, Math.floor((r.w - 6) / 4)), r.x + 3, r.y + 28, C.dim, 0.9);
  } });
  const pw = Math.floor(Math.min(24, (W - cm - rr[0] - 12) / 4));
  (hold ? [] : S.prompts.slice(0, 2)).forEach((s, i) => { const w = s.slice(0, pw + 8); list.push({ id: `prompt${i}`, anchor: 'br', opt: i > 0, w: tw(w) + 4, h: 7, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.55); text(ctx, w, r.x + 2, r.y + 1, C.amber); } }); });
  const cn = Math.max(10, Math.floor((cm - rr[0] - 12) / 4));
  const crows = []; if (!hold) for (const m of S.comms.slice(-2)) { const a = clamp01(1.4 - m.age / 14); if (a > 0) K.wrap(`${m.who.toUpperCase()}: ${m.text.toUpperCase()}`, cn).slice(0, 2).forEach((l, k) => crows.push([k ? `  ${l}` : l, a])); }
  crows.slice(-3).reverse().forEach(([s, a], i) => list.push({ id: `comm${i}`, anchor: 'bl', opt: true, w: tw(s) + 4, h: 7, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.45 * a); text(ctx, s, r.x + 2, r.y + 1, INK, 0.95 * a); } }));
  if (S.kit && !hold) list.push({ id: 'kit', anchor: 'bl', opt: true, w: Math.min(tw(S.kit), cm - rr[0] - 12) + 4, h: 7, draw: (ctx, r) => text(ctx, S.kit.slice(0, Math.floor((r.w - 4) / 4)), r.x + 2, r.y + 1, INK, 0.5) });
  msgLs.forEach((s, i) => list.push({ id: `msg${i}`, anchor: 'tl', opt: true, w: tw(s) + 4, h: 7, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.5); text(ctx, s, r.x + 2, r.y + 1, INK, S.msgAlpha); } }));
  return list;
}
export function place(S) { prep(S); return layout(tiles(S), S, W, H, { top: 3, bottom: 3, gap: 1 }); }
export function draw(ctx, o, S) {
  const v = prep(S), g = geometry(), { cm, cy, R } = g, t = S.t, hold = v.hold, al = v.al, th = al > 0.7 ? 2 : 1;
  const placed = place(S), e = (a, r = R) => [cm + Math.cos(a * D2R) * r, cy + Math.sin(a * D2R) * r];
  const alt = placed.find((p) => p.id === 'right');
  ctx.save(); ctx.globalAlpha = hold ? 0.3 : 1;
  drawWorld(ctx, o, S, { bracket: S.target && S.target.hostile ? 'ring' : 'diamond', tag: 'dist', col: INK, hostCol: C.red, maxSize: 26, reticleCol: INK, tagTop: 24, tagBottom: 50, figBottom: 50, compassY: 14, glideY: 36, hullY: 16, interdictY: Math.max(60, cy + R + 22), gaugeAt: [W - 22, alt ? alt.y + alt.h + 20 : 44], arcR: R - 14 });
  ctx.restore();
  // ── the ring ──
  const arc = (a0, a1, k, col, r = R, thick = th, back = 0.2) => K.arcGauge(ctx, cm, cy, r, r, a0 * D2R, a1 * D2R, k, col, thick, back * al + 0.06, INK);
  const hc = S.hull < 0.3 ? C.red : S.hull < 0.6 ? C.amber : INK, shc = S.shield < 0.25 ? C.amber : C.blue, spc = S.super || S.glide ? C.blue : INK;
  ctx.save(); K.pixelEllipse(ctx, INK, cm, cy, R + 4, R + 4, 0.1 + 0.12 * al);
  if (S.shielded) arc(145, 215, S.shield, shc, R, th + 1); arc(145, 215, S.hull, hc, R - 4, 1);
  arc(35, -35, Math.max(0, S.fwd) / 1.1, S.fwd < 0 ? C.red : spc, R, th + 1);
  if (S.zone) K.arc(ctx, cm, cy, R + 4, R + 4, (35 - 70 * (S.zone[0] / 1.1)) * D2R, (35 - 70 * (S.zone[1] / 1.1)) * D2R, C.blue, 0.9, 1);
  { const q = 35 - 70 * (Math.abs(S.throttle) / 1.1), p0 = e(q, R - 5), p1 = e(q, R + 6); K.line(ctx, S.throttle < 0 ? C.red : [255, 255, 255], p0[0], p0[1], p1[0], p1[1], 0.95); }
  arc(128, 52, S.heat, S.heat > 0.75 ? C.red : S.heat > 0.5 ? C.amber : INK, R, 1);
  if (S.hardpoints) arc(232, 308, S.cap, C.amber, R, 1);
  K.arcGauge(ctx, cm, cy, R + 7, R + 7, 52 * D2R, 36 * D2R, S.fuel, S.fuel < 0.2 ? C.red : INK, 1, 0.2, INK);
  for (const a of [145, 215, 35, -35, 128, 52, 232, 308]) { const p0 = e(a, R - 3), p1 = e(a, R + 3); K.line(ctx, INK, p0[0], p0[1], p1[0], p1[1], 0.4); }
  // ── the bearing ring: contacts that are not in front of you, at the direction they lie ──
  const BR = R + 11;
  if (al > 0.35 || hold) for (const b of bearings(S)) {
    const p = [cm + Math.cos(b.a) * BR, cy + Math.sin(b.a) * BR * 0.9], col = b.hostile ? C.red : b.kind === 'object' ? C.dim : C.green;
    if (b.hostile) K.chevron(ctx, p[0], p[1], b.a + Math.PI, 2.6, col, 0.95); else rect(ctx, col, Math.round(p[0]) - 1, Math.round(p[1]) - 1, 3, 3, 0.8);
  }
  // a threat: the ring flares at its bearing, a wedge, the name
  for (const tt of S.threats.slice(0, 2)) {
    const a = K.threatAngle(tt.v), pl = K.pulse(t, 2.2);
    for (let k = -10; k <= 10; k++) { const q = a / D2R + k * 2.6, pp = e(q, R + 4), p2 = e(q, R + 5); K.px(ctx, C.red, pp[0], pp[1], pl * (1 - Math.abs(k) / 11)); K.px(ctx, C.red, p2[0], p2[1], pl * (1 - Math.abs(k) / 11) * 0.7); }
    const r = K.threatRim(ctx, W, H, a, BR + 8, BR + 8, C.red, pl, 5), lab = `${tt.name} ${tt.kind}`;
    K.btext(ctx, lab, Math.round(Math.min(W - tw(lab) - 4, Math.max(4, r.x - tw(lab) / 2))), Math.round(r.y + 6), C.red, pl);
  }
  ctx.restore();
  ctx.save(); ctx.globalAlpha = hold ? 0.3 : 1; drawTiles(ctx, placed, S); ctx.restore();
  if (o.hit) for (let i = 0; i < 4; i++) rect(ctx, C.red, i * 2, cy - 30 + i * 2, 2, 60 - i * 4, 0.1 * (1 - i / 4));
  if (hold) wheel(ctx, o.holdWheel, cm, cy, R);
  return placed;
}
/** Draw the power distributor (pipsGeom's): the pips, then, in busy moments, the wedges and letters. */
function drawPips(ctx, S, PG, labels) {
  const { cm, cy } = geometry(), cols = [C.blue, C.amber, C.red];
  PG.cols.forEach((c, i) => {
    c.cells.forEach((cell, k) => {
      const n = S.pips[i] - k * 2, a0 = c.a * D2R - cell.half, a1 = c.a * D2R + cell.half;
      K.arc(ctx, cm, cy, cell.r, cell.r, a0, a1, cols[i], 0.14, cell.h);
      if (n >= 2) K.arc(ctx, cm, cy, cell.r, cell.r, a0, a1, cols[i], 0.95, cell.h);
      else if (n === 1) K.arc(ctx, cm, cy, cell.r + Math.floor(cell.h / 2), cell.r + Math.floor(cell.h / 2), a0, a1, cols[i], 0.95, Math.ceil(cell.h / 2));
    });
    if (labels) { K.wedge(ctx, c.label.x, c.label.y + 1, ['left', 'up', 'right'][i], cols[i], 0.8); text(ctx, ['S', 'E', 'W'][i], c.label.x + 4, c.label.y, cols[i], 0.85); }
  });
}
/** The hold menu: the D-pad in the ring's middle, the words outside it on their sides, the bumpers at the ring's shoulders; the ring's arcs go on reading. */
function wheel(ctx, w, cm, cy, R) {
  const s = w.spots, room = Math.max(24, cm - R - 12);
  K.pixelEllipseFill(ctx, C.ink, cm, cy, R - 12, R - 12, 0.6);
  rect(ctx, C.ice, cm - 3, cy - 10, 7, 21, 0.9); rect(ctx, C.ice, cm - 10, cy - 3, 21, 7, 0.9); rect(ctx, C.ink, cm - 2, cy - 2, 5, 5, 0.95);
  for (const [k, dx, dy] of [['up', 0, -8], ['down', 0, 8], ['left', -8, 0], ['right', 8, 0]]) rect(ctx, s[k] ? C.green : C.dim, cm + dx - 1, cy + dy - 1, 3, 3, s[k] ? 1 : 0.4);
  text(ctx, w.held.slice(0, 4), cm - 1, cy - 2, C.white);
  if (s.up) K.btext(ctx, s.up, cm - Math.floor(tw(s.up) / 2), cy - R - 22, C.green, 1, 0.7); if (s.down) K.btext(ctx, s.down, cm - Math.floor(tw(s.down) / 2), cy + R + 18, C.green, 1, 0.7);
  if (s.left) { const l = s.left.slice(0, Math.floor(room / 4)); K.btext(ctx, l, cm - R - 8 - tw(l), cy - 2, C.green, 1, 0.7); }
  if (s.right) { const l = s.right.slice(0, Math.floor(room / 4)); K.btext(ctx, l, cm + R + 8, cy - 2, C.green, 1, 0.7); }
  if (s.lb) { const l = `LB ${s.lb}`.slice(0, Math.floor(room / 4)); K.btext(ctx, l, cm - R - 8 - tw(l), cy - R - 14, C.amber, 1, 0.7); }
  if (s.rb) { const l = `RB ${s.rb}`.slice(0, Math.floor(room / 4)); K.btext(ctx, l, cm + R + 8, cy - R - 14, C.amber, 1, 0.7); }
  const rest = ['a', 'b', 'x', 'y'].filter((k) => s[k]).map((k) => `${k.toUpperCase()} ${s[k]}`).concat(w.more || []).slice(0, 4);
  rest.forEach((l, i) => K.btext(ctx, l.slice(0, 30), cm - Math.floor(tw(l.slice(0, 30)) / 2), cy + R + 28 + i * 8, C.green, 1, 0.7));
}
