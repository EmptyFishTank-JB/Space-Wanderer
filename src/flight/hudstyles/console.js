// CONSOLE: the diegetic dashboard, refined. A steel console across the foot with bays (your ship, its vitals, the power distributor, the throttle lever, the
// radar, the target on its own glass), a row of annunciator lamps on its lip, and a slim rail across the top; the sky above stays clear but for the world's
// markers. The comms, prompts, flags and the mission stand over the lip and the rail when they have something to say. Tall layers (240 units and up) grow two
// outer bays: the modules, and the mission, cargo and gravity. Every bay is a tile (hudtiles.js): its size, its anchor, its "show when" rule.
import { UW as W, UH as H } from '../../render/ui.js';
import { sep } from '../../render/gfx.js';
import { fmtSpeed, fmtDist, fmtEta, radarScope, ownShipHolo, targetHoloDraw, compassMark } from '../hud.js';
import { drawWorld } from '../hudworld.js';
import { FLAG_LAMPS } from '../hudstate.js';
import * as K from '../hudtiles.js';
import { ditherPatch, ramp } from '../hudgrid.js';
const { C, rect, text, tw, clamp01, layout, drawTiles, pipGeom } = K;

const STEEL = [74, 70, 64], EDGE = C.orange, GLASS = [10, 8, 6];
const hullCol = (h) => (h < 0.3 ? C.red : h < 0.6 ? C.amber : C.green);
const stateCol = { ok: C.green, gravity: C.blue, warn: C.amber };

/** The geometry of the console for a layer W x H. */
export function geometry(W0 = W, H0 = H) {
  const big = H0 >= 240 && W0 >= 460, ch = big ? 56 : 44, cm = Math.round(W0 / 2);
  // (the big console's outer bays need the width too: 426 x 240, the 2X render scale's default layer, takes the small one)
  return { big, ch, y0: H0 - ch, cm, hw: Math.min(W0 / 2 - 4, big ? 226 : 156) };
}
const lamp = (ctx, x, y, w, lab, on, col, blink) => {
  rect(ctx, GLASS, x, y, w, 7, 0.88); rect(ctx, on ? col : STEEL, x, y, w, 1, on ? 0.9 : 0.5);
  if (on) rect(ctx, col, x + 1, y + 1, w - 2, 5, blink ? 0.4 : 0.22);
  text(ctx, lab, x + Math.round((w - tw(lab)) / 2), y + 2, on ? col : C.dim, on ? 1 : 0.55);
};
/** The lamps, left and right: [label, on, color, blink]. */
function lamps(S) {
  const o = S.o;
  return {
    left: [['MASS', S.mass, C.cyan], ['GEAR', S.gear, C.amber], ['SCP', S.scoop, C.amber], ['LGT', S.lights, C.amber], ['FA', !S.faOff, S.faOff ? C.red : C.green]],
    right: [['HARD', !!S.hardpoints, C.amber, S.hardpoints && S.hardpoints !== 'DEPLOYED'], ['WANT', S.wanted, C.red], ['DOCK', !!o.ap, C.blue]],
  };
}
const lampW = (l) => tw(l) + 5;

/** The tiles for this state. */
export function tiles(S) {
  const { o, c, t } = S, g = geometry(), { big, ch, y0, cm } = g, T = S.target;
  const bayH = ch - 8, wy = y0 + 4, list = [];
  // ── the flyouts' words: what stands over the lip and under the rail ──
  const lampSet = new Set(Object.values(FLAG_LAMPS));
  const flags = S.flags.filter(([s]) => ![...lampSet].some((re) => re.test(s)));
  const msgLs = S.toast ? K.wrap(String(S.toast).toUpperCase(), Math.max(24, Math.floor(Math.min(W * 0.24, 108) / 4))).slice(0, 4) : [];
  const cn = Math.max(20, Math.floor((W * 0.5) / 4)), rows = [];
  for (const m of S.comms) { const a = clamp01(1.4 - m.age / 14); if (a > 0) K.wrap(`${m.who.toUpperCase()}: ${m.text.toUpperCase()}`, cn).slice(0, 2).forEach((l, k) => rows.push({ l: k ? `  ${l}` : l, a, c: m.who === 'you' ? C.green : [180, 210, 230] })); }
  const commRows = rows.slice(-4), kitH = S.kit ? 9 : 0;
  const mis = S.mission && !big ? S.mission : null;
  const flagRoom = y0 - 10 - 14 - (msgLs.length ? msgLs.length * 7 + 6 : 0) - (mis ? 17 : 0) - commRows.length * 8 - kitH - 6;
  const nFlags = Math.max(0, Math.min(flags.length, Math.floor(flagRoom / 9)));
  const flagShown = flags.slice(0, nFlags === flags.length ? nFlags : Math.max(0, nFlags - 1));
  if (nFlags < flags.length) flagShown.push([`+${flags.length - flagShown.length} MORE`, C.dim]);
  const hold = !!o.holdWheel;

  list.push({ id: 'rail', anchor: 'at', at: () => [0, 0], w: W, h: 14, draw: (ctx) => {
    ditherPatch(ctx, `console-rail:${W}`, 0, 0, W, 14, (u, v) => ramp([[0, [6, 6, 8, 0.72]], [1, [6, 6, 8, 0]]], v / 14));
    rect(ctx, STEEL, 0, 0, W, 1, 0.5);
    const mc = S.modeBreaking ? (Math.sin(t * 10) > 0 ? C.red : C.amber) : stateCol[S.modeCls];
    text(ctx, S.modeLine, 6, 3, mc); text(ctx, `· ${S.where}`.slice(0, Math.max(8, Math.floor((W / 2 - 40 - tw(S.modeLine)) / 4))), 6 + tw(S.modeLine) + 4, 3, C.dim);
    const mid = [T && S.super && T.eta !== null ? `ETA ${fmtEta(T.eta)}` : null, S.fuelRate && S.super ? S.fuelRate : null, S.warp && S.warp.cool > 0 ? `WARP COOL ${Math.ceil(S.warp.cool)} S` : null].filter(Boolean).join(' · ');
    if (mid && !o.horizon) K.ctext(ctx, mid, W / 2, 3, C.dim);
    if (S.route) K.rtext(ctx, `ROUTE: ${S.route.left} JUMP${S.route.left === 1 ? '' : 'S'} TO ${S.route.name.toUpperCase()}`.slice(0, Math.floor(W * 0.3 / 4)), W - 6, 3, C.blue, 0.9);
  } });
  // ── the bays ──
  list.push({ id: 'ship', anchor: 'at', at: () => [cm - 149, wy], w: 44, h: bayH, draw: (ctx, r) => {
    rect(ctx, GLASS, r.x, r.y, r.w, r.h, 0.85); rect(ctx, EDGE, r.x, r.y, r.w, 1, 0.35);
    if (o.holo && o.holo.polys) ownShipHolo(ctx, o, c, t, r.x + 4, r.y + 2, 36, 22);
    if (S.shielded) K.arcGauge(ctx, r.x + 22, r.y + 13, 20, 12, -Math.PI / 2, Math.PI * 1.5, S.shield, C.blue, 1, 0.12);
    K.hbar(ctx, r.x + 3, r.y + 28, r.w - 6, 2, S.hull, hullCol(S.hull));
    const sh = S.shielded ? (S.shieldsOff ? 'OFF' : `S${Math.min(99, Math.round(S.shield * 100))}`) : '';
    text(ctx, sh, r.x + 3, r.y + 33, S.shield < 0.25 ? C.red : C.blue, 0.95); K.rtext(ctx, `H${Math.min(99, Math.round(S.hull * 100))}`, r.x + r.w - 3, r.y + 33, hullCol(S.hull), 0.95);
  } });
  list.push({ id: 'leds', anchor: 'at', at: () => [cm - 103, wy], w: 27, h: bayH, draw: (ctx, r) => {
    rect(ctx, GLASS, r.x, r.y, r.w, r.h, 0.6);
    [['HT', S.heat, S.heat > 0.75 ? C.red : [255, 190, 110]], ['FL', S.fuel, S.fuel < 0.2 ? C.red : [255, 170, 80]], ['GN', S.cap, C.amber]].forEach(([lab, v, col], i) => {
      const x = r.x + 1 + i * 9, blink = (lab === 'HT' && S.heat > 0.75 || lab === 'FL' && S.fuel < 0.2) && Math.sin(t * 6) > 0;
      const n = String(Math.min(99, Math.round(v * 100))); text(ctx, n, x + (n.length > 1 ? 0 : 2), r.y + 2, C.dim, 0.9);
      K.ledBar(ctx, x, r.y + 9, 8, 6, 3, v, blink ? C.dim : col); text(ctx, lab, x, r.y + r.h - 7, C.dim);
    });
  } });
  // the power distributor: SYS, ENG, WEP side by side as the D-pad has them (left, up, right), the glyph over the middle one, the labels under
  if (S.pips) { const PG = pipGeom({ w: 7, h: big ? 5 : 4, gap: 1, cg: 1, label: 'one', pad: 'top' }); list.push({ id: 'pips', anchor: 'at', at: () => [cm - 75, wy], w: 24, h: bayH, draw: (ctx, r) => {
    rect(ctx, GLASS, r.x, r.y, r.w, r.h, 0.6);
    K.pipBlock(ctx, r.x + 1, r.y + r.h - 2 - PG.h, S.pips, PG);
  } }); }
  list.push({ id: 'throttle', anchor: 'at', at: () => [cm - 50, y0 + 6], w: 9, h: ch - 12, draw: (ctx, r) => {
    const tx = r.x + 2, ty = r.y + 2, th = r.h - 4, yAt = (v) => Math.round(ty + th - th * clamp01(v / 1.1));
    rect(ctx, GLASS, r.x, r.y, r.w, r.h, 0.9); rect(ctx, STEEL, tx + 2, ty, 1, th, 0.8);
    if (S.fwd >= 0) rect(ctx, S.super ? C.blue : [255, 190, 110], tx + 2, yAt(S.fwd), 1, ty + th - yAt(S.fwd), 1);
    if (S.zone) rect(ctx, C.blue, tx - 1, yAt(S.zone[1]), 1, Math.max(1, yAt(S.zone[0]) - yAt(S.zone[1])), 0.9);
    const k = Math.abs(S.throttle); rect(ctx, C.ink, tx - 1, yAt(k) - 1, 7, 3, 0.9); rect(ctx, S.throttle < 0 ? C.red : [255, 255, 255], tx - 1, yAt(k), 7, 1, 0.95);
  } });
  list.push({ id: 'radar', anchor: 'at', at: () => [cm - 38, y0 + 4], w: 76, h: ch - 6, draw: (ctx, r) => {
    rect(ctx, GLASS, r.x, r.y, r.w, r.h, 0.5);
    radarScope(ctx, o, c, T, S.W0, t, cm, H - 20, 33, 12, { ring: EDGE, back: [30, 14, 0], ba: 0.55 });
  } });
  list.push({ id: 'target', anchor: 'at', at: () => [cm + 40, wy], w: 112, h: bayH, draw: (ctx, r) => {
    rect(ctx, GLASS, r.x, r.y, r.w, r.h, 0.85); rect(ctx, T && T.hostile ? C.red : EDGE, r.x, r.y, r.w, 1, 0.5);
    if (!T) { text(ctx, 'NO TARGET', r.x + 8, r.y + 14, C.dim); return; }
    const tc = T.hostile ? C.red : C.amber, hx = r.x + 3 + 20, hy = r.y + 3 + 12;
    K.pixelEllipseFill(ctx, [24, 10, 0], hx, hy, 20, 12, 0.5);
    targetHoloDraw(ctx, T, t, hx, hy, 40, 24, tc, T.hostile ? [255, 90, 70] : [255, 150, 60]);
    const lx = r.x + 46, room = Math.floor((r.w - 48) / 4);
    text(ctx, T.name.toUpperCase().slice(0, room), lx, r.y + 3, tc); text(ctx, String(T.subLine ? `> ${T.subLine}` : T.kindLabel || '').toUpperCase().slice(0, room), lx, r.y + 10, C.dim);
    text(ctx, fmtDist(T.d), lx, r.y + 17, C.ice); if (T.eta !== null && T.eta >= 0) text(ctx, fmtEta(T.eta).slice(0, 8), lx + tw(fmtDist(T.d)) + 4, r.y + 17, C.blue);
    if (T.hull !== undefined) { text(ctx, 'SH', lx, r.y + 25, C.dim); K.hbar(ctx, lx + 10, r.y + 26, 24, 2, T.shield ?? 0, C.blue); text(ctx, 'HL', lx + 38, r.y + 25, C.dim); K.hbar(ctx, lx + 48, r.y + 26, 16, 2, T.hull, T.hull < 0.3 ? C.red : C.green); }
    const cx = r.x + 9, cy = r.y + 33;
    for (let a = 0; a < 6.28; a += 0.35) K.px(ctx, C.dim, cx + Math.cos(a) * 5, cy + Math.sin(a) * 5, 0.8);
    compassMark(ctx, cx, cy, 4, T.dir, o.nose || S.cam, tc, [255, 240, 200]);
    text(ctx, T.hostile ? 'HOSTILE' : T.behind ? 'FAR SIDE' : '', lx, r.y + 33, T.hostile ? C.red : C.dim);
  } });
  // the lip: the speed plate, the lamps
  const sp = fmtSpeed(S.speed), sw = Math.min(66, tw(sp) + 8);
  list.push({ id: 'plate', anchor: 'at', at: () => [cm - sw / 2, y0 - 8], w: sw, h: 9, draw: (ctx, r) => {
    rect(ctx, GLASS, r.x, r.y, r.w, r.h, 0.9); rect(ctx, EDGE, r.x, r.y, r.w, 1, 0.6);
    K.ctext(ctx, sp, cm, y0 - 6, S.super || S.glide ? C.blue : S.fwd < 0 ? C.red : [255, 190, 110]);
    if (S.boostOn) K.rtext(ctx, 'BOOST', r.x + r.w - 2, r.y - 7, C.amber); else if (S.boostFill !== null) rect(ctx, C.amber, cm - 10, y0 + 1, Math.round(20 * S.boostFill), 1, 0.8);
  } });
  const L = lamps(S), lw = L.left.reduce((a, [l]) => a + lampW(l) + 1, 0), rw = L.right.reduce((a, [l]) => a + lampW(l) + 1, 0);
  list.push({ id: 'lampsL', anchor: 'at', at: () => [cm - 150, y0 - 8], w: lw, h: 7, draw: (ctx, r) => { let x = r.x; for (const [l, on, col, b] of L.left) { lamp(ctx, x, r.y, lampW(l), l, on, col, b && Math.sin(t * 8) > 0); x += lampW(l) + 1; } } });
  list.push({ id: 'lampsR', anchor: 'at', at: () => [cm + 150 - rw, y0 - 8], w: rw, h: 7, draw: (ctx, r) => { let x = r.x; for (const [l, on, col, b] of L.right) { lamp(ctx, x, r.y, lampW(l), l, on, col, b && Math.sin(t * 8) > 0); x += lampW(l) + 1; } } });
  // ── the outer bays, on a tall layer: the modules, and the mission, cargo and gravity (each only with data) ──
  if (big) {
    if (S.modules) list.push({ id: 'modules', anchor: 'at', at: () => [cm - g.hw + 4, wy], w: 68, h: bayH, draw: (ctx, r) => {
      rect(ctx, GLASS, r.x, r.y, r.w, r.h, 0.7); text(ctx, 'MODULES', r.x + 3, r.y + 3, C.dim);
      S.modules.slice(0, 6).forEach((m, i) => { const x = r.x + 3 + (i % 2) * 32, y = r.y + 12 + Math.floor(i / 2) * 11, col = m.k < 0.5 ? C.red : m.k < 0.8 ? C.amber : C.green; text(ctx, m.n.slice(0, 5), x, y, C.dim, 0.8); K.hbar(ctx, x, y + 6, 28, 2, m.k, col); });
    } });
    const lines = [];
    if (S.mission) { lines.push([S.mission.title.slice(0, 16), S.mission.col || C.amber]); if (S.mission.where) lines.push([S.mission.where.slice(0, 16), C.ice]); if (S.mission.left) lines.push([S.mission.left.slice(0, 16), C.dim]); }
    if (S.cargo) lines.push([`HOLD ${S.cargo.used}/${S.cargo.cap}`, C.dim]);
    if (S.gravity !== null) lines.push([`G ${S.gravity.toFixed(2)}`, C.dim]);
    if (lines.length) list.push({ id: 'missionBay', anchor: 'at', at: () => [cm + g.hw - 72, wy], w: 68, h: bayH, draw: (ctx, r) => { rect(ctx, GLASS, r.x, r.y, r.w, r.h, 0.7); text(ctx, 'MISSION', r.x + 3, r.y + 3, C.dim); lines.slice(0, 5).forEach(([s, col], i) => text(ctx, s, r.x + 3, r.y + 12 + i * 8, col, 0.95)); } });
  }
  // ── what stands over the rail and the lip ──
  if (S.help && !hold) list.push({ id: 'help', anchor: 'tc', w: Math.max(...S.help.map((s) => tw(sep(s)))) + 8, h: S.help.length * 8 + 4, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.5); S.help.forEach((s, i) => text(ctx, sep(s), r.x + 4, r.y + 3 + i * 8, [200, 220, 210])); } });
  if (msgLs.length) list.push({ id: 'msg', anchor: 'tl', w: Math.max(...msgLs.map(tw)) + 6, h: msgLs.length * 7 + 2, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.5); msgLs.forEach((m, i) => text(ctx, m, r.x + 3, r.y + 2 + i * 7, [230, 240, 235], S.msgAlpha)); } });
  if (mis) list.push({ id: 'mission', anchor: 'tl', opt: true, w: Math.max(tw(mis.title), tw(`${mis.where} · ${mis.left}`)) + 6, h: 16, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.5); text(ctx, mis.title, r.x + 3, r.y + 2, mis.col || C.amber); text(ctx, `${mis.where} · ${mis.left}`, r.x + 3, r.y + 9, C.dim); } });
  if (flagShown.length) list.push({ id: 'flags', anchor: 'tl', opt: true, w: Math.max(...flagShown.map(([s]) => tw(s))) + 6, h: flagShown.length * 9, draw: (ctx, r) => flagShown.forEach(([s, col], i) => { rect(ctx, C.ink, r.x, r.y + i * 9, tw(s) + 6, 9, 0.5); text(ctx, s, r.x + 3, r.y + i * 9 + 2, col); }) });
  if (S.alt) { const a1 = `ALT ${S.altText[0]}`, a2 = S.altText[1], a3 = `G ${S.gravity.toFixed(2)}`, ww = Math.max(tw(a1), tw(a2), tw(a3)) + 6; list.push({ id: 'alt', anchor: 'tr', opt: true, w: ww, h: 24, show: () => true, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.5); text(ctx, a1, r.x + 3, r.y + 2, C.green); text(ctx, a2, r.x + 3, r.y + 9, S.alt.vs < -0.007 && S.alt.alt < 1 ? C.red : C.green); text(ctx, a3, r.x + 3, r.y + 16, C.dim); } }); }
  if (commRows.length && !hold) list.push({ id: 'comms', anchor: 'bl', opt: true, w: Math.max(...commRows.map((r) => tw(r.l))) + 6, h: commRows.length * 8, draw: (ctx, r) => commRows.forEach((m, i) => { rect(ctx, C.ink, r.x, r.y + i * 8, tw(m.l) + 6, 8, 0.5); text(ctx, m.l, r.x + 3, r.y + i * 8 + 1, m.c, m.a); }) });
  if (S.kit) list.push({ id: 'kit', anchor: 'bl', opt: true, w: tw(S.kit) + 6, h: 9, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.5); text(ctx, S.kit, r.x + 3, r.y + 2, C.dim); } });
  const pr = hold ? [] : S.prompts.map((s) => s.slice(0, Math.floor((W * 0.4) / 4)));
  if (pr.length) list.push({ id: 'prompts', anchor: 'br', w: Math.max(...pr.map(tw)) + 6, h: pr.length * 7 + 4, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.55); pr.forEach((s, i) => text(ctx, s, r.x + 3, r.y + 2 + i * 7, C.amber)); } });
  return list;
}

/** Draw the console HUD over the view. S: hudState's (with .altText and the hold wheel on o.holdWheel). */
export function place(S) { return layout(tiles(S), S, W, H, { top: 15, bottom: geometry().ch + 10, gap: 1 }); }
export function draw(ctx, o, S) {
  const g = geometry(), { y0, ch, cm, hw } = g, t = S.t, hold = o.holdWheel;
  const placed = place(S);
  const prompts = placed.find((p) => p.id === 'prompts');
  ctx.save(); ctx.globalAlpha = hold ? 0.4 : 1;
  drawWorld(ctx, o, S, { bracket: 'corner', tag: 'full', tagBottom: ch + 10, figBottom: ch, compassY: 15, glideY: 38, hullY: 16, interdictY: Math.max(60, Math.round(H / 2) - 6), gaugeFoot: prompts ? prompts.y - 2 : null });
  ctx.restore();
  // a threat on your tail: a wedge on the canopy rim, pulsing, with who
  for (const th of S.threats.slice(0, 2)) {
    const a = K.threatAngle(th.v), rx = W / 2 - 10, ry = Math.max(20, Math.min(H / 2 - 12, y0 - H / 2 - 6)), al = K.pulse(t, 2.2);
    const r = K.threatRim(ctx, W, H, a, rx, ry, C.red, al, 5);
    const lab = `${th.name} ${th.kind}`; K.btext(ctx, lab, Math.round(Math.min(W - tw(lab) - 4, Math.max(4, r.x - tw(lab) / 2))), Math.round(r.y - 12), C.red, al);
  }
  if (o.hit) for (let i = 0; i < 5; i++) rect(ctx, [255, 70, 50], i * 2, 14, 2, y0 - 14, 0.07 * (1 - i / 5));
  // the console itself
  // (its face: a dithered ramp inside the console's outline, the corners cut at the top)
  const x0 = cm - hw, dh = H - y0;
  ditherPatch(ctx, `console-desk:${x0}:${hw}:${dh}`, x0, y0, hw * 2, dh, (u, v) => {
    const inset = v < 8 ? 18 - v : 10 * (1 - (v - 8) / Math.max(1, dh - 8));
    return u < inset || u > hw * 2 - inset ? null : ramp([[0, [34, 30, 26, 0.94]], [1, [12, 10, 8, 0.97]]], v / dh);
  });
  rect(ctx, EDGE, cm - hw + 18, y0, 2 * hw - 36, 1, 0.7); rect(ctx, C.ink, cm - hw + 18, y0 + 1, 2 * hw - 36, 1, 0.5);
  K.line(ctx, EDGE, cm - hw + 10, y0 + 8, cm - hw + 18, y0, 0.6); K.line(ctx, EDGE, cm + hw - 10, y0 + 8, cm + hw - 18, y0, 0.6);
  for (const sx of [cm - hw + 3, cm + hw - 3]) for (const sy of [y0 + 14, H - 5]) K.px(ctx, STEEL, sx, sy, 0.9);
  drawTiles(ctx, placed, S);
  if (hold) holdMenu(ctx, hold, y0, cm);
  return placed;
}
/** The hold menu: a screen that rises from the console's lip (what the D-pad, the bumpers and the face buttons do with the held button), the canopy dimmed behind it. */
function holdMenu(ctx, w, y0, cm) {
  const s = w.spots, bw = Math.min(W - 8, 214), items = [];
  const cell = (k, label) => { if (s[k]) items.push([label, s[k]]); };
  for (const [k, l] of [['up', 'UP'], ['down', 'DOWN'], ['left', 'LEFT'], ['right', 'RIGHT'], ['y', 'Y'], ['a', 'A'], ['x', 'X'], ['b', 'B']]) cell(k, l);
  const more = (w.more || []).slice(0, 4), rowsN = Math.max(2, Math.ceil(items.length / 2)) + more.length, bh = 22 + rowsN * 8, x = Math.round(cm - bw / 2), y = Math.max(16, y0 - bh - 12);
  rect(ctx, C.ink, 0, 0, W, y0, 0.35);
  rect(ctx, GLASS, x, y, bw, bh, 0.94); rect(ctx, EDGE, x, y, bw, 1, 0.8); rect(ctx, EDGE, x, y + bh - 1, bw, 1, 0.5);
  K.ctext(ctx, `${w.held} HELD`, cm, y + 4, C.white);
  if (s.lb) text(ctx, `LB ${s.lb}`.slice(0, Math.floor(bw / 8)), x + 4, y + 4, C.amber); if (s.rb) K.rtext(ctx, `RB ${s.rb}`.slice(0, Math.floor(bw / 8)), x + bw - 4, y + 4, C.amber);
  items.forEach(([k, v], i) => { const cx = x + 6 + (i % 2) * (bw / 2), cy = y + 15 + Math.floor(i / 2) * 8; text(ctx, k, cx, cy, C.dim); text(ctx, v.slice(0, Math.floor(bw / 8) - 4), cx + tw(k) + 4, cy, C.green); });
  more.forEach((m, i) => text(ctx, m, x + 6, y + 15 + Math.ceil(items.length / 2) * 8 + i * 8, C.green));
}
