// CLUSTER: a modular, data-dense instrument cluster. Two columns of titled tiles: on the left the ship (shield, hull, heat, fuel, the guns' charge, the hologram and
// the speed), the arms (fire groups, rounds, the kit) and the modules; on the right the target, the navigation (route, jump, the drive's cooldown) and the mission
// (with the hold); the environment where there is a world. The foot's middle: the throttle, the radar, the power distributor and the speed; a ribbon over the middle
// has the mode and the status lights. A tile that has nothing to say is not there. With a button held, the tiles it works on turn into its button lists.
import { UW as W, UH as H } from '../../render/ui.js';
import { sep } from '../../render/gfx.js';
import { fmtSpeed, fmtDist, fmtEta, radarScope, ownShipHolo, targetHoloDraw, compassMark } from '../hud.js';
import { drawWorld } from '../hudworld.js';
import { FLAG_LAMPS } from '../hudstate.js';
import * as K from '../hudtiles.js';
const { C, rect, text, tw, clamp01, layout, drawTiles, pipGeom } = K;

const TEAL = [96, 170, 170], PANEL = [8, 14, 16];
const lowc = (v, lo, c) => (v < lo ? C.red : c);
export function geometry(W0 = W, H0 = H) { const big = H0 >= 240; return { big, cw: big ? 82 : 70, foot: big ? 52 : 44, cm: Math.round(W0 / 2) }; }
/** A tile's frame: a dark panel, an accent on its top edge, its title. Draws into r; returns the inner x, y. */
function frame(ctx, r, title, acc = TEAL, badge = null) {
  rect(ctx, PANEL, r.x, r.y, r.w, r.h, 0.66); rect(ctx, acc, r.x, r.y, r.w, 1, 0.8); rect(ctx, acc, r.x, r.y, 1, r.h, 0.25);
  text(ctx, title, r.x + 3, r.y + 3, acc, 0.95); if (badge) K.rtext(ctx, String(badge), r.x + r.w - 3, r.y + 3, C.dim, 0.9);
  return [r.x + 3, r.y + 10];
}
const row = (ctx, x, y, w, lab, v, col, num) => { text(ctx, lab, x, y, C.dim); K.hbar(ctx, x + 18, y + 1, w - 36, 3, v, col); K.rtext(ctx, num ?? `${Math.min(99, Math.round(v * 100))}`, x + w, y, col, 0.95); };
const trim = (s, n) => String(s).toUpperCase().slice(0, Math.max(1, n));

export function tiles(S) {
  const { o, c, t } = S, { big, cw, foot, cm } = geometry(), T = S.target, hold = !!o.holdWheel, list = [];
  const inner = Math.floor((cw - 6) / 4);
  // ── the ribbon over the middle: the mode, the place, the status lights ──
  const pills = [['MASS', S.mass, C.cyan], ['GEAR', S.gear, C.amber], ['SCOOP', S.scoop, C.amber], ['LGT', S.lights, C.amber], ['FA', !S.faOff, S.faOff ? C.red : C.green], ['HARD', !!S.hardpoints, C.amber], ['WANT', S.wanted, C.red], ['DOCK', !!o.ap, C.blue]];
  list.push({ id: 'ribbon', anchor: 'at', at: () => [cw + 5, 2], w: W - 2 * cw - 10, h: 9, draw: (ctx, r) => {
    const mc = S.modeBreaking ? (Math.sin(t * 10) > 0 ? C.red : C.amber) : S.modeCls === 'gravity' ? C.blue : S.modeCls === 'warn' ? C.amber : C.green;
    rect(ctx, PANEL, r.x, r.y, r.w, r.h, 0.55); rect(ctx, mc, r.x, r.y, 1, r.h, 0.8);
    text(ctx, S.modeLine, r.x + 4, r.y + 2, mc);
    const room = Math.floor((r.w - tw(S.modeLine) - 10) / 4);
    let px0 = r.x + r.w - 3; const shown = [];
    for (let i = pills.length - 1; i >= 0; i--) { const [l, on] = pills[i]; if (!on && !(big || ['MASS', 'GEAR', 'FA'].includes(l))) continue; const w = tw(l) + 5; if (px0 - w - 1 < r.x + 4 + tw(S.modeLine) + 3 + (big ? 100 : 56)) break; px0 -= w + 1; shown.push([px0, w, i]); }
    for (const [x, w, i] of shown) { const [l, on, col] = pills[i]; rect(ctx, on ? col : C.dim, x, r.y + 1, w, 7, on ? 0.9 : 0.2); text(ctx, l, x + 3, r.y + 2, on ? C.ink : C.dim, on ? 1 : 0.8); }
    const wx = r.x + 4 + tw(S.modeLine) + 3, stop = shown.length ? Math.min(...shown.map((q) => q[0])) - 3 : r.x + r.w - 3;
    text(ctx, `· ${S.where}`.slice(0, Math.max(0, Math.floor((stop - wx) / 4))), wx, r.y + 2, C.dim);
    void room;
  } });
  // ── the foot ──
  const fy = H - foot + 4;
  list.push({ id: 'footpanel', back: true, anchor: 'at', at: () => [cm - 82, fy - 2], w: 164, h: foot - 2, draw: (ctx, r) => { rect(ctx, PANEL, r.x, r.y, r.w, r.h, 0.55); rect(ctx, TEAL, r.x, r.y, r.w, 1, 0.7); } });
  list.push({ id: 'throttle', anchor: 'at', at: () => [cm - 78, fy + 3], w: 8, h: foot - 12, draw: (ctx, r) => {
    const x = r.x + 1, h = r.h, y0 = r.y, yAt = (v) => Math.round(y0 + h - h * clamp01(v / 1.1));
    rect(ctx, C.dim, x, y0, 6, h, 0.25); if (S.fwd > 0) rect(ctx, S.super ? C.blue : C.green, x + 1, yAt(S.fwd), 4, y0 + h - yAt(S.fwd), 0.95);
    if (S.zone) rect(ctx, C.blue, x - 1, yAt(S.zone[1]), 1, Math.max(1, yAt(S.zone[0]) - yAt(S.zone[1])), 0.9);
    rect(ctx, S.throttle < 0 ? C.red : [255, 255, 255], x - 1, yAt(Math.abs(S.throttle)), 8, 1, 1);
  } });
  list.push({ id: 'radar', anchor: 'at', at: () => [cm - 36, H - foot / 2 - 1 - 14], w: 72, h: 28, draw: (ctx) => radarScope(ctx, o, c, T, S.W0, t, cm, H - Math.round(foot / 2) - 1, 34, 13, { ring: TEAL, back: [6, 22, 22], ba: 0.6 }) });
  // the power distributor: the D-pad's glyph, then SYS, ENG, WEP side by side in the D-pad's order (left, up, right), their letters under
  if (S.pips) { const PG = pipGeom({ w: 8, h: 3, gap: 1, cg: 2, label: 'one', pad: 'left' }); list.push({ id: 'pips', anchor: 'at', at: () => [cm + 38, H - 3 - PG.h], w: PG.w, h: PG.h, draw: (ctx, r) => K.pipBlock(ctx, r.x, r.y, S.pips, PG) }); }
  const sp = fmtSpeed(S.speed);
  list.push({ id: 'speed', anchor: 'at', at: () => [cm + 50, fy + 1], w: Math.min(tw(sp), 30 + 2 * 10) + 1, h: 9, draw: (ctx, r) => { text(ctx, sp, r.x, r.y, S.super || S.glide ? C.blue : S.fwd < 0 ? C.red : C.ice); if (S.boostOn) text(ctx, 'BOOST', r.x, r.y + 7, C.amber); else if (S.boostFill !== null) rect(ctx, C.amber, r.x, r.y + 8, Math.round(20 * S.boostFill), 1, 0.8); } });
  // ── the left column: SHIP, ARMS, MODULES, COMMS ──
  list.push({ id: 'ship', anchor: 'tl', w: cw, h: 66, draw: (ctx, r) => {
    const [x, y1] = frame(ctx, r, 'SHIP', C.blue, S.shieldsOff ? 'SHLD OFF' : null);
    if (o.holo && o.holo.polys) { ownShipHolo(ctx, o, c, t, x - 2, y1 - 1, 40, 20); }
    text(ctx, sp.slice(0, 9), x + 38, y1 + 2, S.super || S.glide ? C.blue : C.ice, 0.95);
    const y2 = y1 + 20, rw = cw - 6;
    if (S.shielded) row(ctx, x, y2, rw, 'SHLD', S.shield, lowc(S.shield, 0.25, C.blue));
    row(ctx, x, y2 + 7, rw, 'HULL', S.hull, S.hull < 0.3 ? C.red : S.hull < 0.6 ? C.amber : C.green);
    row(ctx, x, y2 + 14, rw, 'HEAT', S.heat, S.heat > 0.75 ? C.red : S.heat > 0.5 ? C.amber : [255, 190, 110]);
    row(ctx, x, y2 + 21, rw, 'FUEL', S.fuel, lowc(S.fuel, 0.2, [255, 170, 80]));
    row(ctx, x, y2 + 28, rw, 'GUNS', S.cap, C.amber);
  } });
  const groups = S.hardpoints && S.groups ? S.groups.map((g, i) => g.map((w) => [`${i ? '2' : '1'}`, w.k, w.txt || '', w.c || C.amber])).flat() : [];
  if (S.hardpoints || S.kit) list.push({ id: 'arms', anchor: 'tl', opt: true, w: cw, h: 12 + Math.max(1, groups.length) * 7 + (S.kit ? 8 : 0) + 2, draw: (ctx, r) => {
    const [x, y1] = frame(ctx, r, 'ARMS', C.amber, S.fireGroup ? `GRP ${S.fireGroup}` : null);
    if (!groups.length) text(ctx, S.hardpoints ? '' : 'HARDPOINTS IN', x, y1, C.dim);
    groups.forEach(([l, k, n, col], i) => { text(ctx, l, x, y1 + i * 7, C.ice, 0.9); K.hbar(ctx, x + 8, y1 + 1 + i * 7, cw - 6 - 8 - 22, 3, k, col); K.rtext(ctx, n, x + cw - 6, y1 + i * 7, col); });
    if (S.kit) text(ctx, S.kit.slice(0, inner), x, y1 + Math.max(1, groups.length) * 7, C.dim, 0.9);
  } });
  if (S.modules) { const n = S.modules.length; list.push({ id: 'modules', anchor: 'tl', opt: true, w: cw, h: 12 + Math.ceil(n / 2) * 7, draw: (ctx, r) => {
    const bad = S.modules.some((m) => m.k < 0.8), [x, y1] = frame(ctx, r, 'MODULES', C.green, bad ? 'DAMAGE' : 'OK');
    S.modules.forEach((m, i) => { const xx = x + (i % 2) * Math.floor((cw - 6) / 2), yy = y1 + Math.floor(i / 2) * 7, col = m.k < 0.5 ? C.red : m.k < 0.8 ? C.amber : C.green; text(ctx, m.n.slice(0, 3), xx, yy, m.k < 0.8 ? col : C.dim); K.hbar(ctx, xx + 13, yy + 1, Math.floor((cw - 6) / 2) - 16, 3, m.k, col); });
  } }); }
  const crows = [];
  if (!hold) for (const m of S.comms.slice(-2)) { const a = clamp01(1.4 - m.age / 14); if (a > 0) crows.push([trim(`${m.who}: ${m.text}`, big ? inner * 2 : inner * 2).slice(0, inner * 2), a]); }
  if (big && crows.length) list.push({ id: 'commsTile', anchor: 'tl', opt: true, w: cw, h: 12 + crows.length * 14, draw: (ctx, r) => { const [x, y1] = frame(ctx, r, 'COMMS', C.ice); crows.forEach(([s, a], i) => { text(ctx, s.slice(0, inner), x, y1 + i * 14, i ? C.dim : C.ice, a); if (s.length > inner) text(ctx, s.slice(inner, inner * 2), x, y1 + i * 14 + 7, C.dim, a); }); } });
  // ── the right column: ENV, TARGET, NAV, MISSION ──
  if (S.alt) list.push({ id: 'env', anchor: 'tr', opt: true, w: cw, h: 12 + 21, draw: (ctx, r) => { const [x, y1] = frame(ctx, r, 'ENVIRONMENT', C.cyan); text(ctx, `ALT ${S.altText[0]}`.slice(0, inner), x, y1, C.green); text(ctx, S.altText[1].slice(0, inner), x, y1 + 7, S.alt.vs < -0.007 && S.alt.alt < 1 ? C.red : C.green); text(ctx, `G ${S.gravity.toFixed(2)}`, x, y1 + 14, C.dim); } });
  list.push({ id: 'target', anchor: 'tr', w: cw, h: 58, draw: (ctx, r) => {
    const acc = T && T.hostile ? C.red : C.amber, [x, y1] = frame(ctx, r, 'TARGET', acc, T ? (T.hostile ? 'HOSTILE' : String(T.kind).toUpperCase().slice(0, 8)) : null);
    if (!T) { text(ctx, 'NO TARGET', x, y1 + 10, C.dim); return; }
    targetHoloDraw(ctx, T, t, x + 18, y1 + 9, 38, 19, acc, T.hostile ? [255, 150, 120] : null);
    { let d = fmtDist(T.d); if (d.length > 7) d = `${Math.round(T.d / 1000)}K KM`; text(ctx, d.slice(0, 7), x + 38, y1 + 1, C.ice); if (T.eta !== null && T.eta >= 0) text(ctx, fmtEta(T.eta).slice(0, 8), x + 38, y1 + 8, C.blue); }
    text(ctx, trim(T.name, inner), x, y1 + 21, acc); text(ctx, trim(T.subLine ? `> ${T.subLine}` : T.kindLabel || '', inner), x, y1 + 28, C.dim);
    if (T.hull !== undefined) { row(ctx, x, y1 + 35, cw - 6 - 14, 'SHLD', T.shield ?? 0, C.blue); row(ctx, x, y1 + 42, cw - 6 - 14, 'HULL', T.hull, T.hull < 0.3 ? C.red : C.green); }
    const bx = r.x + r.w - 9, by = y1 + 39; for (let a = 0; a < 6.28; a += 0.35) K.px(ctx, C.dim, bx + Math.cos(a) * 6, by + Math.sin(a) * 6, 0.8);
    compassMark(ctx, bx, by, 4, T.dir, o.nose || S.cam, acc, [255, 240, 200]);
  } });
  const nav = [];
  if (S.route) nav.push([`${S.route.left} JUMP${S.route.left === 1 ? '' : 'S'}`, C.blue], [trim(S.route.name, inner), C.ice]);
  if (S.jumpTo) nav.push([`JUMP ${trim(S.jumpTo.name, inner - 5)}`, C.blue]);
  if (S.warp && S.warp.cool > 0) nav.push([`WARP COOL ${Math.ceil(S.warp.cool)} S`, C.amber]);
  if (S.super && S.fuelRate) nav.push([S.fuelRate, C.dim]);
  if (nav.length) list.push({ id: 'nav', anchor: 'tr', opt: true, w: cw, h: 12 + nav.length * 7, draw: (ctx, r) => { const [x, y1] = frame(ctx, r, 'NAV', C.blue, S.warp && S.warp.cool > 0 ? null : S.jumpTo ? 'WARP' : null); nav.forEach(([s, col], i) => text(ctx, s.slice(0, inner), x, y1 + i * 7, col)); } });
  const ml = [];
  if (S.mission) ml.push([trim(S.mission.title, inner), C.ice], [trim(S.mission.where, inner), C.dim], [trim(S.mission.left, inner), C.dim]);
  if (S.cargo) ml.push([`HOLD ${S.cargo.used}/${S.cargo.cap}`, C.dim]);
  if (ml.length) list.push({ id: 'mission', anchor: 'tr', opt: true, w: cw, h: 12 + ml.length * 7, draw: (ctx, r) => { const [x, y1] = frame(ctx, r, S.mission ? 'MISSION' : 'CARGO', S.mission ? (S.mission.col || C.amber) : C.dim); ml.forEach(([s, col], i) => text(ctx, s, x, y1 + i * 7, col)); } });
  // ── the middle: the flags (left of the view's middle), the help, the message, the prompts and comms over the foot ──
  const flags = S.flags.filter(([s]) => !Object.values(FLAG_LAMPS).some((re) => re.test(s)));
  const fx = cw + 5, flagRoom = Math.max(0, Math.floor((H - foot - 46 - 14) / 8)), shown = flags.slice(0, flags.length > flagRoom ? Math.max(0, flagRoom - 1) : flagRoom);
  if (flags.length > shown.length) shown.push([`+${flags.length - shown.length} MORE`, C.dim]);
  if (S.help && !hold) { const hw = Math.max(...S.help.map((s) => tw(sep(s)))) + 8; list.push({ id: 'help', anchor: 'at', at: () => [cm - Math.floor(hw / 2), 40], w: hw, h: S.help.length * 8 + 4, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.5); S.help.forEach((s, i) => text(ctx, sep(s), r.x + 4, r.y + 3 + i * 8, [200, 220, 210])); } }); }
  if (shown.length) list.push({ id: 'flags', anchor: 'at', at: () => [fx, 40], w: Math.max(...shown.map(([s]) => tw(s))) + 6, h: shown.length * 8, opt: true, draw: (ctx, r) => shown.forEach(([s, col], i) => { rect(ctx, C.ink, r.x, r.y + i * 8, tw(s) + 6, 8, 0.5); text(ctx, s, r.x + 3, r.y + i * 8 + 1, col); }) });
  const free = W - 2 * cw - 14, cn = Math.floor(free / 4);
  const msgLs = S.toast ? K.wrap(String(S.toast).toUpperCase(), cn).slice(0, 3) : [];
  const pr = hold ? [] : S.prompts.slice(0, 2).map((s) => s.slice(0, cn));
  pr.forEach((s, i) => list.push({ id: `prompt${i}`, anchor: 'bc', opt: i > 0, w: tw(s) + 4, h: 7, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.6); text(ctx, s, r.x + 2, r.y + 1, C.amber); } }));
  if (!big && !hold) crows.forEach(([s, a], i) => list.push({ id: `comm${i}`, anchor: 'bc', opt: true, w: tw(s.slice(0, cn)) + 4, h: 7, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.55 * a); text(ctx, s.slice(0, cn), r.x + 2, r.y + 1, C.ice, a); } }));
  msgLs.forEach((s, i) => list.push({ id: `msg${i}`, anchor: 'bc', opt: true, w: tw(s) + 4, h: 7, draw: (ctx, r) => { rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.6); text(ctx, s, r.x + 2, r.y + 1, [230, 240, 235], S.msgAlpha); } }));
  return list;
}
export function place(S) { const g = geometry(); return layout(tiles(S), S, W, H, { top: 13, bottom: g.foot + 4, gap: 3 }); }
/** What the held button works on, sorted by tile: [ship, arms, target, other] each a list of [button, words]. */
export function holdGroups(w) {
  const G = { ship: [], arms: [], target: [], other: [] }, rx = { ship: /^ship\.(heatsink|chaff|cell|ecm|silent|lights|nv)$/, arms: /^ship\.(groupNext|groupPrev|hardpoints|fire2)$/, target: /^ship\.(next|prev|threat|hostile|ahead|hostilePrev)$/ };
  const NAMES = { up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', lb: 'LB', rb: 'RB', a: 'A', b: 'B', x: 'X', y: 'Y' };
  for (const [k, words] of Object.entries(w.spots)) { const id = (w.ids || {})[k] || '', g = Object.keys(rx).find((n) => rx[n].test(id)) || 'other'; G[g].push([NAMES[k], words]); }
  for (const m of w.more || []) G.other.push([m.split(':')[0], (m.split(': ')[1] || m)]);
  return G;
}
export function draw(ctx, o, S) {
  const { cw, foot, cm } = geometry(), t = S.t, hold = o.holdWheel, placed = place(S), alt = placed.find((p) => p.id === 'env');
  ctx.save(); ctx.globalAlpha = hold ? 0.3 : 1;
  drawWorld(ctx, o, S, { bracket: 'box', tag: 'dist', col: C.amber, maxSize: 22, tagTop: 24, tagBottom: foot + 8, figBottom: foot, compassY: 14, glideY: 38, hullY: 14, interdictY: Math.max(56, Math.round(H / 2) - 20), gaugeAt: [W - cw - 26, alt ? alt.y + alt.h + 4 : 44], gaugeFoot: H - foot - 14 });
  ctx.restore();
  for (const th of S.threats.slice(0, 2)) {
    const a = K.threatAngle(th.v), al = K.pulse(t, 2.2), r = K.threatRim(ctx, W, H, a, W / 2 - cw - 12, Math.max(20, (H - foot) / 2 - 4), C.red, al, 5), lab = `${th.name} ${th.kind}`;
    K.btext(ctx, lab, Math.round(Math.min(W - cw - tw(lab) - 8, Math.max(cw + 6, r.x - tw(lab) / 2))), Math.round(r.y - 12), C.red, al);
  }
  drawTiles(ctx, placed, S);
  if (hold) holdCovers(ctx, o.holdWheel, placed, cm, S);
  return placed;
}
/** With a button held: the tiles it works on turn into their button lists (the others dim, the view dims), the rest listed in the middle. */
function holdCovers(ctx, w, placed, cm) {
  const G = holdGroups(w), badge = (x, y, b, s, c = C.green, room = 40) => { const bw = tw(b) + 4; rect(ctx, c, x, y - 1, bw, 7, 0.9); text(ctx, b, x + 2, y, C.ink); text(ctx, s.slice(0, Math.max(1, Math.floor((room - bw - 3) / 4))), x + bw + 3, y, c); };
  const TITLES = { ship: ['ship', 'SHIP: UTILITIES', C.blue], arms: ['arms', 'ARMS: GROUPS', C.amber], target: ['target', 'TARGET: CYCLE', C.amber] };
  const rest = [...G.other];
  for (const r of placed) if (!['ship', 'arms', 'target', 'ribbon', 'footpanel', 'radar', 'throttle', 'pips', 'speed'].includes(r.id) && r.tile.anchor !== 'bc') rect(ctx, C.ink, r.x, r.y, r.w, r.h, 0.55);
  for (const [k, [id, title, acc]] of Object.entries(TITLES)) {
    const r = placed.find((p) => p.id === id);
    if (!r) { rest.push(...G[k]); continue; }
    rect(ctx, PANEL, r.x, r.y, r.w, r.h, 1); rect(ctx, acc, r.x, r.y, r.w, 1, 0.9); text(ctx, title.slice(0, Math.floor((r.w - 6) / 4)), r.x + 3, r.y + 3, acc);
    G[k].slice(0, Math.floor((r.h - 12) / 9)).forEach(([b, s], i) => badge(r.x + 3, r.y + 12 + i * 9, b, s, acc, r.w - 6));
    if (!G[k].length) text(ctx, 'NOTHING HERE', r.x + 3, r.y + 12, C.dim);
  }
  K.btext(ctx, `${w.held} HELD`, cm - 12, Math.round(H / 2) - 10, C.white, 1, 0.7);
  rest.slice(0, 6).forEach(([b, s], i) => badge(cm - 40, Math.round(H / 2) + 2 + i * 9, b, s, C.green, 100));
}
