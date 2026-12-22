// VISOR: a helmet visor's HUD. The middle stays clear: the reticle and the world's own markers. The vitals are thin arcs on the visor's rim (shield and hull up
// the left, speed with its safe band and the throttle's mark up the right, heat and fuel along the foot); one ice-white ink, color only for what wants you.
// It gets louder with the danger: the arcs brighten, the radar and the power distributor come up from the foot. Cards (the target, the mission, the damage)
// come when there is news and go after a few seconds; the comms and prompts stand over the radar. Held buttons dim the rest and open a ring in the middle.
//
// The visor's own ideas:
//  - the OVAL COMPASS: the whole oval is the compass sphere. The target's direction is projected inside it by hud.js's compassPoint (the middle is dead ahead,
//    the rim 90 degrees off, a filled mark in front, a hollow one behind, dead behind hollow at the middle), the oval's own axes scaling x and y. When the
//    target itself is in view in front, its world bracket says it and the oval mark fades out. (VISOR COMPASS: OVAL / BALL / BOTH.)
//  - the RIM RADAR: contacts as ticks just outside the oval at their bearing (ahead at the top, as the scope has it), a T above you, an upside-down T below,
//    red when hostile, the nearest brightest. (VISOR RADAR: SCOPE / RIM / BOTH; the scope stays in gravitational cruise and over a pad.)
//  - the holograms at the foot's two corners (your ship with its shield rings and hull; the target's, only with a target), the power distributor as three
//    short columns over the radar (SYS left, ENG middle, WEP right), the status pips in one row along the foot (lit only when on), the altitude readout and its curved scale on the right rim,
//    and the gravity drive approach card: the distance on a curved scale with the safe-drop window, the speed, the ETA and the throttle's advice.
import { UW as W, UH as H, visorCompass, visorRadar } from '../../render/ui.js';
import { sep } from '../../render/gfx.js';
import { fmtSpeed, fmtDist, fmtEta, fmtAlt, radarScope, ownShipHolo, targetHoloDraw, shieldRings, compassMark, compassPoint, screenOf } from '../hud.js';
import { drawWorld } from '../hudworld.js';
import { FLAG_LAMPS } from '../hudstate.js';
import { v3 } from '../world3d.js';
import { DROP_KM, SAFE_DROP_KMS } from '../craft.js';
import * as K from '../hudtiles.js';
import { gridContext } from '../hudfont.js';
import { gridOf } from '../hudgrid.js';
const { C, rect, text, tw, clamp01, layout, drawTiles } = K;

const INK = C.ice, D2R = Math.PI / 180, HOLO = [150, 215, 255];
const V = { t: null, alert: 0, tgt: null, tgtSince: 0, miss: null, missSince: 0, hitUntil: 0, cf: 1 };
/** The flag lines this style shows itself (as chips, the drop card or the readouts), so they are not written twice in its flag card. */
const OWN_FLAGS = { ...FLAG_LAMPS, nv: /^NIGHT VISION$/, silent: /^SILENT RUNNING$/, shoff: /^SHIELDS OFF$/, fire: /^FIRE GROUP /, route: /^ROUTE: /, chaff: /^CHAFF$/, cell: /^SHIELD CELL$/ };
/** The contextual state: how loud it is (rises at once, falls over a few seconds), which cards are up, and how clear the oval's compass mark is. */
function prep(S) {
  const t = S.t, dt = V.t === null ? 0 : Math.max(0, Math.min(0.5, t - V.t));
  V.t = t; V.alert = S.alert >= V.alert ? S.alert : Math.max(S.alert, V.alert - dt * 0.3);
  const tk = S.target ? S.target.name : ''; if (tk !== V.tgt) { V.tgt = tk; V.tgtSince = t; }
  const mk = S.mission ? S.mission.title : ''; if (mk !== V.miss) { V.miss = mk; V.missSince = t; }
  if (S.o.hit) V.hitUntil = t + 4;
  // the oval's mark steps aside while the target itself is in view in front of you (its bracket in the world says it): it fades over about a quarter second
  const inView = !!S.target && screenOf(S.cam, S.target.p).on, to = inView ? 0.1 : 1;
  V.cf = V.cfInit ? V.cf + Math.max(-1, Math.min(1, (to - V.cf) * 6 * dt)) : to; V.cfInit = true;
  const hold = !!S.o.holdWheel;
  S.v = { alert: V.alert, hold, cf: V.cf, card: !!S.target && (t - V.tgtSince < 8 || S.target.hostile || hold || V.alert > 0.5), mission: !!S.mission && (t - V.missSince < 10 || hold), dmg: t < V.hitUntil || (V.alert > 0.7 && S.modules && S.modules.some((m) => m.k < 0.8)) };
  return S.v;
}
/**
 * The power distributor's columns along the foot of the oval: SYS left, ENG middle, WEP right as the D-pad has them, each four pips growing up, its
 * letter under it, the outer two raised a little and leaning in, as the rim curves; the D-pad's glyph at the block's right (pipGeom's, 10 px of it past the columns).
 */
export const pipLook = (big) => K.pipGeom({ w: big ? 8 : 7, h: big ? 3 : 2, gap: 1, cg: big ? 4 : 3, label: 'one', pad: 'right', lift: big ? [2, 0, 2] : [1, 0, 1], lean: 0.5 });
/** The geometry of the visor for a layer W x H. */
export function geometry(W0 = W, H0 = H) {
  const big = H0 >= 240, cm = Math.round(W0 / 2), cy = Math.round(H0 / 2), rx = W0 / 2 - (big ? 18 : 14), ry = H0 / 2 - (big ? 14 : 10), rr = big ? [34, 11] : [26, 9], rcy = H0 - (big ? 22 : 15);
  const hol = big ? { w: 64, h: 44 } : { w: 44, h: 31 }, pad = 3, hbw = Math.round(hol.w * 0.68), hbh = Math.round(hbw * 0.6);
  // the power distributor's three columns over the radar (pipLook); their top is where the stacks over the radar must stay above
  const pg = pipLook(big), pipsTop = rcy - rr[1] - 2 - pg.h - 1;
  return { big, cm, cy, rx, ry, rr, rcy, ink: 42, hol, pad, hbw, hbh, pg, pipsTop, stripY: rcy + rr[1] + 1, hy: H0 - pad - hol.h, crx: rx - 9, cry: ((rx - 9) * ry) / rx };
}
const modeCol = (S) => (S.modeBreaking ? (Math.sin(S.t * 10) > 0 ? C.red : C.amber) : S.modeCls === 'gravity' ? C.blue : S.modeCls === 'warn' ? C.amber : INK);

// ───────── pieces with logic of their own (exported, so they can be tested) ─────────
/** Where the oval's compass puts the target: compassPoint's { x, y, z } (right, up, ahead), and the spot on screen (the oval's own axes scale x and y). Null without a target. */
export function ovalCompass(S, g = geometry()) {
  if (!S.target) return null;
  const p = compassPoint(S.target.dir, S.o.nose && S.o.nose.f ? S.o.nose : S.cam);
  return { p, front: p.z > 0, x: Math.round(g.cm + p.x * g.crx), y: Math.round(g.cy - p.y * g.cry) };
}
/** The contacts for the rim radar: { ang (screen angle on the oval, ahead at the top), lvl (1 above you, 0 level, -1 below), dist, hostile, kind, near, nearHostile }, nearest first. */
export function rimContacts(S) {
  const o = S.o, A = o.nose && o.nose.f ? o.nose : o.craft, range = 8 * (o.radarK || 1), out = [];
  for (const b of o.blips || []) {
    if (b.own) continue;
    const d = v3.sub(b.p, S.W0), dist = v3.len(d);
    if (dist > range || dist < 1e-6) continue;
    const x = v3.dot(d, A.r), y = v3.dot(d, A.u), z = v3.dot(d, A.f), el = Math.atan2(y, Math.hypot(x, z));
    out.push({ ang: Math.atan2(-z, x), lvl: el > 0.35 ? 1 : el < -0.35 ? -1 : 0, dist, hostile: !!b.hostile, kind: b.kind });
  }
  out.sort((a, b) => a.dist - b.dist);
  const first = out.find((q) => q.hostile);
  out.forEach((q, i) => { q.near = i === 0; q.nearHostile = q === first; });
  return out.slice(0, 24);
}
/** The status pips, most urgent first: { id, label, col, a, bar? }. Each lit only while it is true; amber or red only for what wants action. */
export function statusChips(S) {
  const o = S.o, list = [];
  const add = (id, label, col = INK, a = 0.9, extra = {}) => list.push({ id, label, col, a, ...extra });
  if (S.wanted) add('wanted', 'WANTED', C.red, 1);
  if (S.heat > 0.85) add('heat', 'OVERHEAT', C.red, 1, { blink: true });
  if (S.mass) add('mass', 'MASS LOCK', C.amber, 1);
  if (S.faOff) add('fa', 'FA OFF', C.amber, 1);
  if (S.shieldsOff) add('shoff', 'SHLD OFF', C.red, 1);
  if (S.hardpoints) add('hard', S.hardpoints === 'DEPLOYED' ? 'HARDPTS' : 'HARDPTS..');
  if (S.hardpoints && S.fireGroup) add('grp', `GRP ${S.fireGroup}`, INK, 0.9, { bar: S.cap, barCol: S.cap < 0.15 ? C.red : INK });
  if (S.gear) add('gear', 'GEAR');
  if (S.lights) add('lights', 'LIGHTS');
  if (S.scoop) add('scoop', 'SCOOP');
  if (o.nightVision) add('nv', 'NV');
  if (o.silent) add('silent', 'SILENT');
  if (o.sink) add('sink', 'SINK');
  if (o.ap) add('dock', 'DOCK PC', C.blue);
  if (S.warp && S.warp.cool > 0) add('warp', `WARP ${Math.ceil(S.warp.cool)}S`, C.amber, 0.9);
  if (o.chaff) add('chaff', 'CHAFF');
  if (o.cell) add('cell', 'CELL', C.blue);
  return list;
}
const chipW = (q) => 5 + tw(q.label) + (q.bar !== undefined ? 13 : 0);
/** The chips that fit in `room` units (the rest as a "+N"), and their total width (4 between them). */
export function fitChips(list, room) {
  for (let n = list.length; n > 0; n--) {
    const shown = list.slice(0, n), rest = list.length - n, w = shown.reduce((s, q, i) => s + chipW(q) + (i ? 4 : 0), 0) + (rest ? 4 + tw(`+${rest}`) : 0);
    if (w <= room) return { shown, rest, w };
  }
  return { shown: [], rest: list.length, w: 0 };
}
/** The gravity drive approach to a target: the distance on a curved scale (log, far to near), the safe-drop window, the speed, the ETA and what the throttle should do. Null unless in gravitational cruise with a target. */
export function dropState(S) {
  if (!S.super || !S.target) return null;
  const T = S.target, c = S.c, d = T.d, station = T.kind === 'station', win = station && d < DROP_KM, safe = c.sc < SAFE_DROP_KMS;
  const eta = T.eta !== null && T.eta >= 0 ? T.eta : c.sc > 1e-6 ? d / c.sc : null;
  const z = S.zone || [0.6, 0.85], tooSlow = S.fwd < z[0] - 0.03, tooFast = S.fwd > z[1] + 0.03;
  const advice = win ? (safe ? 'DROP NOW: J' : `SLOW TO ${SAFE_DROP_KMS} KM/S`) : tooSlow ? 'THROTTLE UP' : tooFast ? 'THROTTLE DOWN' : 'HOLD THROTTLE';
  const LO = 0, HI = 6, u = (km) => clamp01((HI - Math.log10(Math.max(1, Math.min(1e6, km)))) / (HI - LO));
  return { d, station, win, safe, now: S.safeDrop, eta, advice, act: win ? !safe : tooSlow || tooFast, u: u(d), uWin: u(DROP_KM), speed: c.sc };
}
/** The altitude readout's lines over a world: [text, color, alpha], and what its curved scale needs. Null away from the ground. */
export function altLines(S) {
  const g = S.o.gauge, A = S.alt, c = S.c;
  if (!A && !g) return null;
  const body = A ? A.body : g.body, alt = A ? A.alt : g.shown ?? g.alt, rows = [[`ALT ${fmtAlt(alt, body)}`, INK, 1]];
  if (A) { const vs = Math.round(A.vs * 1000), bad = A.vs < -0.007 && A.alt < 1; rows.push([`${vs >= 0 ? 'CLIMB' : 'SINK'} ${Math.abs(vs)} M/S`, bad ? C.red : INK, bad ? 1 : 0.8]); }
  if (g) {
    const off = g.alt - (g.shown ?? g.alt), ok = g.alt >= g.min;
    if (g.star) rows.push([`DROP ${fmtAlt(g.min, body)}`, g.warn ? C.red : INK, g.warn ? 1 : 0.7]);
    else if (g.glideEnd != null) rows.push([`GLIDE END ${fmtAlt(Math.max(0, g.glideEnd), body)}`, C.blue, 0.9]);
    else rows.push([ok ? 'SC READY' : `SC ABOVE ${fmtAlt(Math.max(0.01, g.min - off), body)}`, ok ? C.blue : INK, ok ? 0.9 : 0.6]);
    if (c.mode === 'glide') rows.push(['GLIDING', C.blue, 0.9]);
    else if (c.mode === 'gravity' && !g.star && g.alt < g.min * 1.6) rows.push([`DROPS AT ${fmtAlt(g.min, body)}`, C.amber, 1]);
  }
  if (c.mode === 'landed') rows.push(['LANDED', INK, 0.8]);
  if (S.gravity !== null && S.gravity !== undefined) rows.push([`G ${S.gravity.toFixed(2)}`, C.dim, 0.9]);
  return rows;
}

// ───────── a cache for what never changes between frames (the rim's tracks, the compass guide): drawn once into a canvas, then one drawImage ─────────
const CACHE = new Map();
function cached(key, w, h, k, hair, paint) {
  if (typeof document === 'undefined') return null;
  if (CACHE.has(key)) return CACHE.get(key);
  let cv = null;
  // (painted at the layer's own texels, k to a unit)
  try { cv = document.createElement('canvas'); cv.width = Math.ceil(w * k); cv.height = Math.ceil(h * k); const g = gridContext(cv.getContext('2d'), k); g.hair = hair; paint(g); } catch { cv = null; }
  if (CACHE.size > 16) CACHE.delete(CACHE.keys().next().value);
  CACHE.set(key, cv);
  return cv;
}
/** Paint now (into ctx) what `paint` draws, through the cache when the platform has canvases; al: the alpha it is drawn at. */
function stamp(ctx, key, al, paint) {
  const k = gridOf(ctx), cv = cached(`${key}|${k}`, W, H, k, ctx.hair > 1 ? ctx.hair : 0, paint);
  if (!cv) { ctx.save(); ctx.globalAlpha *= al; paint(ctx); ctx.restore(); return; }
  ctx.save(); ctx.globalAlpha *= al; ctx.drawImage(cv, 0, 0, cv.width / k, cv.height / k); ctx.restore();
}
/** The rim's dim tracks and tick marks (each gauge's whole length, faint), the same every frame. */
function paintTracks(g, th, shielded) {
  return (ctx) => {
    const { cm, cy, rx, ry } = g, e = (ang, dr = 0) => [cm + Math.cos(ang * D2R) * (rx + dr), cy + Math.sin(ang * D2R) * (ry + (dr * ry) / rx)], ri = ry - (5 * ry) / rx;
    if (shielded) K.arc(ctx, cm, cy, rx, ry, 146 * D2R, 214 * D2R, INK, 0.18, th);
    K.arc(ctx, cm, cy, rx - 5, ri, 146 * D2R, 214 * D2R, INK, 0.18, 1);
    K.arc(ctx, cm, cy, rx, ry, 34 * D2R, -34 * D2R, INK, 0.18, th);
    K.arc(ctx, cm, cy, rx, ry, 132 * D2R, 106 * D2R, INK, 0.18, th);
    K.arc(ctx, cm, cy, rx, ry, 48 * D2R, 74 * D2R, INK, 0.18, th);
    for (const ang of [146, 214, 34, -34, 132, 106, 48, 74]) { const p = e(ang, -3), q = e(ang, 3); K.line(ctx, INK, p[0], p[1], q[0], q[1], 0.5); }
  };
}
/** The compass sphere's edge, dotted, with a tick at each quarter: the oval's inner ring the target's mark lives on. */
function paintGuide(g) {
  return (ctx) => {
    const { cm, cy, crx, cry } = g, n = Math.max(24, Math.round(crx / 2));
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; K.px(ctx, INK, cm + Math.cos(a) * crx, cy + Math.sin(a) * cry, 1); }
    for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2, c0 = Math.cos(a), s0 = Math.sin(a); K.line(ctx, INK, cm + c0 * (crx - 3), cy + s0 * (cry - 3), cm + c0 * (crx + 1), cy + s0 * (cry + 1), 1); }
  };
}

/** The tiles for this state. */
export function tiles(S) {
  const { o, c, t } = S, g = geometry(), { cm, cy, rx, ry, rr, rcy, big, hol, pad, hbw, hbh, pg } = g, v = S.v || prep(S), T = S.target, hold = v.hold, list = [];
  const radarMode = visorRadar(), compassMode = visorCompass();
  const e = (ang, dr = 0) => [cm + Math.cos(ang * D2R) * (rx + dr), cy + Math.sin(ang * D2R) * (ry + (dr * ry) / rx)];
  const lbl = (id, ang, dr, s, col, dx, dy, al = 0.9) => { const p = e(ang, dr), w = tw(s); list.push({ id, anchor: 'at', at: () => [Math.round(p[0] + dx - (dx < 0 ? w : 0)), Math.round(p[1] + dy)], w, h: 5, draw: (ctx, r) => text(ctx, s, r.x, r.y, col, al) }); };
  // the arcs' own numbers, first in the list so nothing stands on them (heat and fuel inside the rim, clear of the corners' holograms)
  const hc = S.hull < 0.3 ? C.red : S.hull < 0.6 ? C.amber : INK, shc = S.shield < 0.25 ? C.amber : C.blue, spc = S.super || S.glide ? C.blue : INK;
  if (S.shielded) lbl('lblShield', 214, 0, S.shieldsOff ? 'OFF' : `S${Math.round(S.shield * 100)}`, shc, 1, -9);
  lbl('lblHull', 214, -5, `H${Math.round(S.hull * 100)}`, hc, 6, -2);
  lbl('lblSpeed', 34, 0, fmtSpeed(S.speed), spc, -tw(fmtSpeed(S.speed)) + 6, 6, 0.95);
  { const s = `HEAT ${Math.round(S.heat * 100)}`; lbl('lblHeat', 132, 0, s, S.heat > 0.75 ? C.red : S.heat > 0.5 ? C.amber : INK, 6, -2, S.heat > 0.5 ? 1 : 0.6); }
  { const s = `FUEL ${Math.round(S.fuel * 100)}${S.super && S.fuelRate ? ` ${S.fuelRate}` : ''}`; lbl('lblFuel', 48, 0, s, S.fuel < 0.2 ? C.red : INK, -6, -2, S.fuel < 0.2 ? 1 : 0.6); }
  // the top line: the mode and the place, the route
  const modeW = Math.min(tw(S.modeLine) + 4 + tw(`· ${S.where}`), Math.floor(W * 0.4));
  list.push({ id: 'mode', anchor: 'at', at: () => [8, 3], w: modeW, h: 6, draw: (ctx, r) => { text(ctx, S.modeLine, r.x, r.y, modeCol(S), 0.9); text(ctx, `· ${S.where}`.slice(0, Math.max(6, Math.floor((r.w - tw(S.modeLine) - 4) / 4))), r.x + tw(S.modeLine) + 4, r.y, INK, 0.5); } });
  if (S.route) { const s = `ROUTE ${S.route.left} JUMP${S.route.left === 1 ? '' : 'S'} · ${S.route.name.toUpperCase()}`.slice(0, Math.floor(W * 0.28 / 4)); list.push({ id: 'route', anchor: 'at', at: () => [W - 8 - tw(s), 3], w: tw(s), h: 6, draw: (ctx, r) => text(ctx, s, r.x, r.y, INK, 0.5) }); }
  // the status pips: one row along the foot, under the radar, lit only while on
  { const room = W - 2 * (hol.w + pad + 3), f = fitChips(statusChips(S), room);
    if (f.shown.length) list.push({ id: 'status', anchor: 'at', at: () => [Math.round(cm - f.w / 2), g.stripY], w: f.w, h: 5, draw: (ctx, r) => {
      ctx.save(); ctx.globalAlpha = hold ? 0.4 : 1;
      let x = r.x;
      for (const q of f.shown) {
        const al = q.blink && Math.sin(t * 8) < -0.2 ? 0.45 : q.a;
        rect(ctx, q.col, x, r.y + 1, 3, 3, al); text(ctx, q.label, x + 5, r.y, q.col, al * (q.col === INK ? 0.85 : 1)); x += 5 + tw(q.label);
        if (q.bar !== undefined) { K.hbar(ctx, x + 2, r.y + 2, 9, 2, q.bar, q.barCol); x += 13; }
        x += 4;
      }
      if (f.rest) text(ctx, `+${f.rest}`, x, r.y, C.dim, 0.8);
      ctx.restore();
    } }); }
  // the holograms at the foot's corners: yours (its shield's rings and its hull), and the target's only with a target
  const holo = (id, x, draw) => list.push({ id, anchor: 'at', at: () => [x, g.hy], w: hol.w, h: hol.h, draw: (ctx, r) => { ctx.save(); ctx.globalAlpha = (hold ? 0.35 : 1) * (0.62 + 0.38 * v.alert); draw(ctx, r); ctx.restore(); } });
  holo('own', pad, (ctx, r) => {
    const mx = r.x + r.w / 2, my = r.y + Math.round(hol.h / 2) - 1;
    K.pixelEllipseFill(ctx, [6, 16, 24], mx, my, r.w / 2 - 1, hbh / 2 + 5, 0.3);
    { const hits = o.shieldHits; o.shieldHits = null; ownShipHolo(ctx, o, c, t, Math.round(mx - hbw / 2), Math.round(my - hbh / 2), hbw, hbh, HOLO); o.shieldHits = hits; } // (no ripples on a hologram this small: the ripples are the costly part, 3 ms while a hit is fresh, and the rings and the alert say it)
    if (S.shielded) shieldRings(S.shield).forEach((lv, k) => K.pixelEllipse(ctx, lv > 0 ? C.blue : S.shield <= 0 ? C.amber : INK, mx, my, hbw / 2 + 2 + k * 2.5, hbh / 2 + 1 + k * 2, lv > 0 ? 0.12 + 0.78 * lv : S.shield <= 0 ? 0.4 : 0.15));
    K.hbar(ctx, Math.round(mx - hbw / 2), r.y + r.h - 2, hbw, 2, S.hull, hc, 0.25, INK);
  });
  if (T) holo('thol', W - pad - hol.w, (ctx, r) => {
    const mx = r.x + r.w / 2, my = r.y + Math.round(hol.h / 2) - 1, tc = T.hostile ? C.red : INK;
    K.pixelEllipseFill(ctx, [6, 16, 24], mx, my, r.w / 2 - 1, hbh / 2 + 5, 0.3);
    targetHoloDraw(ctx, T, t, mx, my, hbw, hbh, tc, T.hostile ? [255, 150, 120] : HOLO);
    if (T.hull !== undefined) K.hbar(ctx, Math.round(mx - hbw / 2), r.y + r.h - 2, hbw, 2, T.hull, T.hull < 0.3 ? C.red : INK, 0.25, INK);
  });
  // the small conventional compass ball (BALL, BOTH), above the target's hologram
  if (T && compassMode !== 'oval') { const R = big ? 10 : 8, n = 2 * R + 3; list.push({ id: 'ball', anchor: 'at', at: () => [Math.round(W - pad - hol.w / 2 - n / 2), g.hy - n - 2], w: n, h: n, draw: (ctx, r) => {
    ctx.save(); ctx.globalAlpha = hold ? 0.35 : 1;
    const bx = r.x + R + 1, by = r.y + R + 1;
    K.pixelEllipseFill(ctx, [6, 16, 24], bx, by, R, R, 0.4);
    for (let k = 0; k < 28; k++) { const a = (k / 28) * Math.PI * 2; K.px(ctx, INK, bx + Math.cos(a) * R, by + Math.sin(a) * R, 0.55); K.px(ctx, INK, bx + Math.cos(a) * R, by + Math.sin(a) * R * 0.35, 0.2); K.px(ctx, INK, bx + Math.cos(a) * R * 0.35, by + Math.sin(a) * R, 0.2); }
    compassMark(ctx, bx, by, R - 2, T.dir, o.nose || S.cam, T.hostile ? C.red : [255, 255, 255], [190, 232, 255]);
    ctx.restore();
  } }); }
  // the radar at the foot (SCOPE, BOTH; always in gravitational cruise, and over a pad: it is the pad's scope too), and the power distributor over it
  const padOn = !!o.padView && (o.padMorph ?? 1) > 0;
  if (radarMode !== 'rim' || S.super || padOn) list.push({ id: 'radar', anchor: 'at', at: () => [cm - rr[0] - 1, rcy - rr[1] - 1], w: rr[0] * 2 + 3, h: rr[1] * 2 + 2, draw: (ctx) => { ctx.save(); ctx.globalAlpha = (hold ? 0.35 : 1) * (0.55 + 0.45 * v.alert); radarScope(ctx, o, c, T, S.W0, t, cm, rcy, rr[0], rr[1], { ring: INK, back: [6, 16, 24], ba: 0.3, rings: false }); ctx.restore(); } });
  if (S.pips) { const bw = pg.w - 10; list.push({ id: 'pips', anchor: 'at', at: () => [cm - Math.round(bw / 2), g.pipsTop], w: pg.w, h: pg.h, draw: (ctx, r) => {
    ctx.save(); ctx.globalAlpha = (hold ? 0.35 : 1) * (0.3 + 0.7 * v.alert);
    K.pipBlock(ctx, r.x, r.y, S.pips, pg, { cols: [C.blue, INK, [215, 200, 255]] });
    ctx.restore();
  } }); }
  // the right: the gravity drive approach, the altitude readout, the target's card
  // (a stack down from the top right, started under the help box while that is up)
  const helpH = S.help && !hold ? S.help.length * 8 + 4 : 0; let ty = helpH ? 16 + helpH + 2 : 12;
  const right = (id, w, h, opt, draw) => { const y = ty; ty += h + 1; list.push({ id, anchor: 'at', at: () => [W - g.ink - w, y], w, h, opt, draw }); };
  const D = dropState(S);
  if (D) {
    const w = big ? 116 : 104, adv = D.now ? C.blue : D.act ? C.amber : INK;
    right('drop', w, 41, false, (ctx, r) => {
      rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.4); rect(ctx, D.now ? C.blue : INK, r.x, r.y, 1, r.h, 0.7);
      const d1 = fmtDist(D.d), e1 = D.eta !== null ? `ETA ${fmtEta(D.eta)}` : 'ETA --';
      text(ctx, d1, r.x + 4, r.y + 2, INK, 0.95); K.rtext(ctx, e1, r.x + r.w - 3, r.y + 2, C.blue, 0.9);
      // the curved scale: far at the left, near at the right; the window (inside the drop distance of a station) thick, flashing when you may drop
      const ax = r.x + r.w / 2, ay = r.y + 25, arx = r.w / 2 - 9, ary = 13, A0 = 205 * D2R, A1 = 335 * D2R, at = (u) => A0 + (A1 - A0) * u;
      K.arc(ctx, ax, ay, arx, ary, A0, A1, INK, 0.55, 1);
      if (D.station) K.arc(ctx, ax, ay, arx, ary, at(D.uWin), A1, D.now ? (Math.sin(t * 9) > 0 ? [255, 255, 255] : C.blue) : C.blue, D.now ? 1 : 0.85, 2);
      for (let k = 1; k < 6; k++) { const a = at(k / 6), x0 = ax + Math.cos(a) * arx, y0 = ay + Math.sin(a) * ary; K.line(ctx, INK, x0, y0, x0 - Math.cos(a) * 3, y0 - Math.sin(a) * 3, 0.5); }
      { const a = at(D.u), x1 = ax + Math.cos(a) * arx, y1 = ay + Math.sin(a) * ary; K.line(ctx, [255, 255, 255], x1, y1, x1 - Math.cos(a) * 6, y1 - Math.sin(a) * 6, 1); rect(ctx, [255, 255, 255], Math.round(x1) - 1, Math.round(y1) - 1, 3, 3, 1); }
      if (D.station) text(ctx, `${DROP_KM}`, Math.round(ax + Math.cos(at(D.uWin)) * arx) - 4, Math.round(ay + Math.sin(at(D.uWin)) * ary) + 3, C.blue, 0.75);
      text(ctx, `SPD ${fmtSpeed(D.speed)}`, r.x + 4, r.y + 27, C.blue, 0.9);
      if (D.now) rect(ctx, C.blue, r.x + 2, r.y + 32, r.w - 4, 8, Math.sin(t * 9) > 0 ? 0.5 : 0.25);
      K.ctext(ctx, D.advice, r.x + r.w / 2, r.y + 34, adv, 1);
    });
  }
  const AL = altLines(S);
  if (AL) right('alt', Math.max(...AL.map(([s]) => tw(s))) + 6, AL.length * 7 + 2, true, (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.4); AL.forEach(([s, col, al], i) => text(ctx, s, r.x + 3, r.y + 2 + i * 7, col, al)); });
  if (v.card && T) {
    const tc = T.hostile ? C.red : INK, cw = big ? 100 : 86, bars = T.hull !== undefined;
    right('target', cw, bars ? 31 : 26, true, (ctx, r) => {
      rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.32); rect(ctx, tc, r.x, r.y, 1, r.h, 0.8); rect(ctx, tc, r.x, r.y, 6, 1, 0.8); rect(ctx, tc, r.x, r.y + r.h - 1, 6, 1, 0.8);
      const room = Math.floor((r.w - 8) / 4);
      text(ctx, T.name.toUpperCase().slice(0, room), r.x + 4, r.y + 3, tc); text(ctx, String(T.subLine ? `> ${T.subLine}` : T.kindLabel || '').toUpperCase().slice(0, room), r.x + 4, r.y + 10, C.dim, 0.9);
      text(ctx, `${fmtDist(T.d)}${T.eta !== null && T.eta >= 0 ? ` ${fmtEta(T.eta)}` : ''}`.slice(0, room), r.x + 4, r.y + 17, INK, 0.9);
      if (bars) { K.hbar(ctx, r.x + 4, r.y + 25, Math.floor((r.w - 12) / 2), 2, T.shield ?? 0, C.blue); K.hbar(ctx, r.x + 8 + Math.floor((r.w - 12) / 2), r.y + 25, Math.floor((r.w - 12) / 2), 2, T.hull, T.hull < 0.3 ? C.red : INK); }
    });
  }
  // the left: the messages, the mission, the flags, the damage
  const flags = S.flags.filter(([s]) => !Object.values(OWN_FLAGS).some((re) => re.test(s)));
  const flagRoom = Math.max(0, Math.floor((cy + 40 - (v.mission ? 30 : 12)) / 8));
  const flagShown = flags.slice(0, flags.length > flagRoom ? Math.max(0, flagRoom - 1) : flagRoom); if (flags.length > flagRoom) flagShown.push([`+${flags.length - flagShown.length} MORE`, C.dim]);
  const msgLs = S.toast ? K.wrap(String(S.toast).toUpperCase(), Math.max(20, Math.floor(Math.min(W * 0.3, 108) / 4))).slice(0, 3) : [];
  if (S.help && !hold) list.push({ id: 'help', anchor: 'at', at: () => [cm - Math.floor((Math.max(...S.help.map((s) => tw(sep(s)))) + 8) / 2), 16], w: Math.max(...S.help.map((s) => tw(sep(s)))) + 8, h: S.help.length * 8 + 4, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.5); S.help.forEach((s, i) => text(ctx, sep(s), r.x + 4, r.y + 3 + i * 8, [200, 220, 210])); } });
  if (msgLs.length) list.push({ id: 'msg', anchor: 'tl', w: Math.max(...msgLs.map(tw)) + 6, h: msgLs.length * 7 + 2, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.4); msgLs.forEach((m, i) => text(ctx, m, r.x + 3, r.y + 2 + i * 7, [230, 240, 235], S.msgAlpha)); } });
  if (v.mission) { const l1 = S.mission.title.slice(0, 28), l2 = `${S.mission.where} · ${S.mission.left}`.slice(0, 34); list.push({ id: 'mission', anchor: 'tl', opt: true, w: Math.max(tw(l1), tw(l2)) + 6, h: 16, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.3); text(ctx, l1, r.x + 3, r.y + 2, S.mission.col || C.amber, 0.9); text(ctx, l2, r.x + 3, r.y + 9, INK, 0.55); } }); }
  if (flagShown.length) list.push({ id: 'flags', anchor: 'tl', opt: true, w: Math.max(...flagShown.map(([s]) => tw(s))) + 6, h: flagShown.length * 8, draw: (ctx, r) => flagShown.forEach(([s, col], i) => { rect(ctx, C.ink, r.x, r.y + i * 8, tw(s) + 6, 8, 0.4); text(ctx, s, r.x + 3, r.y + i * 8 + 1, col === C.dim ? INK : col, 0.9); }) });
  if (S.cargo && big) list.push({ id: 'cargo', anchor: 'tl', opt: true, w: tw(`HOLD ${S.cargo.used}/${S.cargo.cap} T`) + 6, h: 8, draw: (ctx, r) => text(ctx, `HOLD ${S.cargo.used}/${S.cargo.cap} T`, r.x + 3, r.y + 1, INK, 0.5) });
  if (v.dmg && S.modules) { const bad = S.modules.filter((m) => m.k < 0.8).slice(0, 3); if (bad.length) list.push({ id: 'damage', anchor: 'tl', opt: true, w: 46, h: bad.length * 7 + 4, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.3); bad.forEach((m, i) => text(ctx, `${m.n} ${Math.round(m.k * 100)}`, r.x + 3, r.y + 3 + i * 7, m.k < 0.5 ? C.red : C.amber, 0.95)); } }); }
  // over the radar: the prompts, the comms (fading)
  const pr = hold ? [] : S.prompts.slice(0, 2).map((s) => s.slice(0, Math.floor(W * 0.6 / 4)));
  const cn = Math.floor(W * 0.6 / 4), rows = [];
  if (!hold) for (const m of S.comms.slice(-2)) { const al = clamp01(1.4 - m.age / 14); if (al > 0) rows.push({ s: `${m.who.toUpperCase()}: ${m.text.toUpperCase()}`.slice(0, cn), al }); }
  pr.forEach((s, i) => list.push({ id: `prompt${i}`, anchor: 'bc', opt: i > 0, w: tw(s) + 4, h: 7, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.45); text(ctx, s, r.x + 2, r.y + 1, C.amber); } }));
  rows.reverse().forEach((m, i) => list.push({ id: `comm${i}`, anchor: 'bc', opt: true, w: tw(m.s) + 4, h: 7, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.35 * m.al); text(ctx, m.s, r.x + 2, r.y + 1, INK, 0.95 * m.al); } }));
  if (S.kit && !hold) list.push({ id: 'kit', anchor: 'bc', opt: true, w: tw(S.kit) + 4, h: 7, draw: (ctx, r) => text(ctx, S.kit, r.x + 2, r.y + 1, INK, 0.5) });
  return list;
}
export function place(S) { prep(S); const g = geometry(); return layout(tiles(S), S, W, H, { top: 12, left: g.ink, right: g.ink, bottom: H - (g.pipsTop - 2), gap: 1 }); }
export function draw(ctx, o, S) {
  const v = prep(S), g = geometry(), { cm, cy, rx, ry } = g, t = S.t, hold = v.hold, a = 0.55 + 0.45 * v.alert, th = v.alert > 0.5 ? 2 : 1;
  const placed = place(S), T = S.target;
  ctx.save(); ctx.globalAlpha = hold ? 0.3 : 1;
  drawWorld(ctx, o, S, { bracket: T && T.hostile ? 'ring' : 'diamond', tag: 'dist', col: INK, hostCol: C.red, maxSize: 26, reticleCol: INK, tagBottom: 30, tagTop: 14, figBottom: 30, compassY: 14, glideY: 36, hullY: 16, interdictY: Math.max(60, cy - 6), gaugeAt: null, dropFlash: false, arcs: true });
  ctx.restore();
  // the rim's arcs: the dim tracks from the cache, then what is lit
  const e = (ang, dr = 0) => [cm + Math.cos(ang * D2R) * (rx + dr), cy + Math.sin(ang * D2R) * (ry + (dr * ry) / rx)], ri = ry - (5 * ry) / rx;
  const hc = S.hull < 0.3 ? C.red : S.hull < 0.6 ? C.amber : INK, shc = S.shield < 0.25 ? C.amber : C.blue, spc = S.super || S.glide ? C.blue : INK;
  const lit = (rx2, ry2, a0, a1, k, col, thick) => { if (k > 0) K.arc(ctx, cm, cy, rx2, ry2, a0 * D2R, (a0 + (a1 - a0) * clamp01(k)) * D2R, col, 0.95, thick); };
  ctx.save(); ctx.globalAlpha = a;
  stamp(ctx, `tracks|${W}x${H}|${th}|${S.shielded}`, 1, paintTracks(g, th, S.shielded));
  if (S.shielded) lit(rx, ry, 146, 214, S.shield, shc, th);
  lit(rx - 5, ri, 146, 214, S.hull, hc, 1);
  lit(rx, ry, 34, -34, Math.max(0, S.fwd) / 1.1, S.fwd < 0 ? C.red : spc, th);
  if (S.zone) K.arc(ctx, cm, cy, rx - 5, ri, (34 - 68 * (S.zone[0] / 1.1)) * D2R, (34 - 68 * (S.zone[1] / 1.1)) * D2R, C.blue, 0.9, 1);
  { const q = 34 - 68 * (Math.abs(S.throttle) / 1.1), p = e(q, 2), r2 = e(q, -8); K.line(ctx, S.throttle < 0 ? C.red : [255, 255, 255], p[0], p[1], r2[0], r2[1], 0.95); }
  if (S.boostOn) { const p = e(-26, -9); text(ctx, 'BOOST', Math.round(p[0] - 20), Math.round(p[1]), C.amber, 0.9); } else if (S.boostFill !== null) { const p = e(-26, -9); rect(ctx, C.amber, Math.round(p[0] - 20), Math.round(p[1]), Math.round(19 * S.boostFill), 1, 0.7); }
  { const blink = S.heat > 0.75 && Math.sin(t * 6) > 0; ctx.globalAlpha = a * (blink ? 0.5 : 1); lit(rx, ry, 132, 106, S.heat, S.heat > 0.75 ? C.red : S.heat > 0.5 ? C.amber : INK, th); ctx.globalAlpha = a; }
  lit(rx, ry, 48, 74, S.fuel, S.fuel < 0.2 ? C.red : INK, th);
  // the altitude's curved scale, inside the right rim (log, as the classic gauge: the line gravity drive needs in blue, the drop line red by a star)
  if (o.gauge) altScale(ctx, o.gauge, S, g, e);
  ctx.restore();
  // the oval is the compass sphere: the target's direction inside it, its mark stepping aside while the target itself is in view ahead
  const cmode = visorCompass();
  if (T && cmode !== 'ball' && v.cf > 0.02) {
    ctx.save(); ctx.globalAlpha = (hold ? 0.35 : 1) * v.cf;
    stamp(ctx, `guide|${W}x${H}`, 0.26, paintGuide(g));
    compassMark(ctx, cm, cy, g.crx, T.dir, o.nose || S.cam, T.hostile ? C.red : [255, 255, 255], [190, 232, 255], g.cry, 0.95);
    ctx.restore();
  }
  // the rim radar: ticks just outside the oval at the contacts' bearings (not while the scope is a pad's)
  if (visorRadar() !== 'scope' && !S.super && !(o.padView && (o.padMorph ?? 1) > 0)) rimRadar(ctx, S, g, hold);
  ctx.save(); ctx.globalAlpha = hold ? 0.35 : 1; drawTiles(ctx, placed, S); ctx.restore();
  for (const th2 of S.threats.slice(0, 2)) {
    const ang = K.threatAngle(th2.v), al = K.pulse(t, 2.2), r = K.threatRim(ctx, W, H, ang, rx - 8, ry - 8, C.red, al, 6), lab = `${th2.name} ${th2.kind}`;
    const lx = Math.round(Math.min(W - tw(lab) - 4, Math.max(4, r.x - tw(lab) / 2)));
    let ly = Math.round(r.y - 13);
    for (let k = 0; k < 3; k++) { const q = placed.find((u) => /^(lbl|pips|status|radar|own|thol|ball)/.test(u.id) && lx - 2 < u.x + u.w && u.x < lx + tw(lab) + 2 && ly - 1 < u.y + u.h && u.y < ly + 6); if (!q) break; ly = q.y - 8; } // (just above the words and gauges it would stand on)
    K.btext(ctx, lab, lx, ly, C.red, al);
  }
  // the warnings that want the middle: the star close, the heat
  if (o.gauge && o.gauge.star && o.gauge.warn && Math.sin(t * 8) > -0.2) { const s2 = 'STAR CLOSE: PULL UP OR DROP'; K.btext(ctx, s2, Math.round(W / 2 - tw(s2) / 2), Math.round(H / 2 + 34), C.red, 1, 0.6); }
  if (S.heat > 0.85 && Math.sin(t * 7) > -0.3) { const s2 = 'HEAT CRITICAL'; K.btext(ctx, s2, Math.round(W / 2 - tw(s2) / 2), Math.round(cy - 38), C.red, 1, 0.6); }
  if (o.hit) for (let i = 0; i < 4; i++) rect(ctx, C.red, i * 2, cy - 40 + i * 2, 2, 80 - i * 4, 0.1 * (1 - i / 4));
  if (hold) ring(ctx, o.holdWheel, cm, cy);
  return placed;
}
/** The altitude's scale: a log arc inside the right rim, a mark where you are filled up from the bottom, the gravity drive line (the drop line by a star). */
function altScale(ctx, G, S, g, e) {
  const { cm, cy, rx, ry } = g, at = G.shown ?? G.alt, off = G.alt - at, star = !!G.star;
  const lo = star ? Math.log10(G.min * 0.25) : Math.log10(0.01), hi = star ? Math.log10(G.min * 12) : Math.log10(Math.max(G.min * 30, 50));
  const k = (km) => clamp01((Math.log10(Math.max(10 ** lo, km)) - lo) / (hi - lo)), ang = (km) => 30 - 60 * k(km), dr = -13;
  const ri = ry + (dr * ry) / rx, rr2 = rx + dr, arcAt = (kk, d2 = 0) => { const a = (30 - 60 * kk) * D2R; return [cm + Math.cos(a) * (rr2 + d2), cy + Math.sin(a) * (ri + (d2 * ry) / rx)]; };
  K.arc(ctx, cm, cy, rr2, ri, 30 * D2R, -30 * D2R, INK, 0.2, 1);
  for (let ex = Math.ceil(lo); ex <= hi; ex++) { const p = arcAt(k(10 ** ex), -2), q = arcAt(k(10 ** ex), 1); K.line(ctx, INK, p[0], p[1], q[0], q[1], 0.45); }
  const glide = G.glideEnd != null, lineAt = Math.max(0.01, glide ? G.glideEnd : G.min - off), lc = star ? C.red : C.blue;
  { const p = arcAt(k(lineAt), -4), q = arcAt(k(lineAt), 4); K.line(ctx, lc, p[0], p[1], q[0], q[1], 1); }
  const ok = glide ? at > G.glideEnd : G.alt >= G.min, bad = S.alt && S.alt.vs < -0.007 && S.alt.alt < 1;
  K.arc(ctx, cm, cy, rr2, ri, (30 - 60 * 0) * D2R, ang(at) * D2R, bad ? C.red : INK, ok ? 0.85 : 0.5, 1);
  const m = arcAt(k(at)); rect(ctx, bad ? C.red : [255, 255, 255], Math.round(m[0]) - 1, Math.round(m[1]) - 1, 3, 3, 1);
  void e;
}
/** The rim radar: a tick for each contact just outside the oval at its bearing (ahead at the top, behind at the foot); a T above you, an upside-down T below, a plain tick level. */
function rimRadar(ctx, S, g, hold) {
  const { cm, cy, rx, ry } = g, ps = (a, r) => [cm + Math.cos(a) * r, cy + Math.sin(a) * r * (ry / rx)];
  ctx.save(); ctx.globalAlpha = hold ? 0.35 : 1;
  for (const q of rimContacts(S)) {
    const bright = q.near || q.nearHostile, col = q.hostile ? C.red : INK, al = bright ? 1 : q.hostile ? 0.8 : q.kind === 'object' ? 0.35 : 0.5;
    const p1 = ps(q.ang, rx + 3), p2 = ps(q.ang, rx + (bright ? 9 : 7)), tx = -Math.sin(q.ang), ty = Math.cos(q.ang);
    K.line(ctx, col, p1[0], p1[1], p2[0], p2[1], al);
    if (q.hostile) K.line(ctx, col, p1[0] + tx, p1[1] + ty * (ry / rx), p2[0] + tx, p2[1] + ty * (ry / rx), al * 0.8);
    if (q.lvl) { const c0 = q.lvl > 0 ? p2 : p1; K.line(ctx, col, c0[0] - tx * 2, c0[1] - ty * 2, c0[0] + tx * 2, c0[1] + ty * 2, al); }
  }
  ctx.restore();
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
