// The Trailglass Beetle's HUD as a plain flat display on the screen (CAB HUD: SCREEN, the default since the owner's call of 2026-12-28; docs/rover-hud/README.md).
// The hologram's twelve panels floated in front of the vehicle and were "horribly in the way of the entire view"; this draws the same information on the UI layer, in the ship HUD's
// own look (the pixel font, its colors and its half-dark boxes: src/flight/hud.js), kept to the screen's edges and corners, the middle of the view left clear but for a small reticle
// and the small marks on the world itself (the waypoint's diamond, the ship, the target's brackets, the marks):
//   top left       the mode chip and where you are (the ship HUD's own box), then the waypoint: its name, distance, ETA, and where you are (latitude, longitude)
//   top middle     the compass tape with the waypoint's bearing (the ship HUD's own)
//   top right      fuel, altitude and vertical speed close to the ground, gravity, heat, the hull when low, and the flags (the lift's distance and bearing or the work light, the kit,
//                  the thrusters, drive assist, handbrake, warnings), paged when there are more than fit
//   bottom left    the message panel: the comms, the prompts with the glyphs of the input in use, the help (src/flight/msgpanel.js, as the ship's)
//   bottom right   the speed (km/h, the bar reversing amber), the power distributor's pips, the hull; the map (heading up, the wave scanner's signals, the ship's lift) with the ship's
//                  distance and bearing; the wheels (steer and travel); the attitude (pitch, roll, slope, the tip warning); the wave scanner strip
// The aft camera is the one piece left in the cab: a small monitor at the right edge (beetle-hud-layout.js SCREEN_TILES), since the card draws its picture into that tile and a picture
// on the UI layer would need a readback. Units are the UI layer's (src/render/ui.js): every piece scales with the UI size and sits on the picture's pixel grid at every render scale.
// Pure apart from the canvas drawing calls: no DOM.
import { rect, text, textWidth, line, frame, clamp01 } from '../render/gfx.js';
import { UW, UH, UK } from '../render/ui.js';
import { GREEN, AMBER, DIM, RED, box, screenOf, brackets, rimArrow, flagList, fmtAlt } from './hud.js';
import { panelModel, layoutPanel, drawPanel, panelMaxW, widthFor } from './msgpanel.js';
import { drawModeBox } from './landing-draw.js';
import { whereLine } from './transitions.js';
import { PIP_SETS } from './hudtiles.js';
import { fmtGround } from './waypoint.js';
import { altitude } from './craft.js';
import { TIP } from './glasshud.js';

const WHITE = [235, 245, 240], GRID = [60, 80, 72], CYAN = [140, 210, 255];
const D2R = Math.PI / 180;
/** How many status rows show at once before they page (every PAGE_S seconds). */
export const STATUS_ROWS = 7;
export const PAGE_S = 3;

/**
 * Where each piece goes on a layer W x H units: { name: { x, y, w, h } } and `clear`, the middle of the view kept free ({ x0, y0, x1, y1 }: nothing but the reticle and the world's marks
 * inside it). The corners' pieces are anchored to their corners, so a bigger layer (a smaller UI size) only opens the middle wider. Pure.
 */
export function roverHudLayout(W = UW, H = UH) {
  const clear = { x0: Math.round(W * 0.3), y0: Math.round(H * 0.17), x1: Math.round(W * 0.7), y1: Math.round(H * 0.72) };
  const R = W - 2, B = H - 2; // (the right and bottom edges, two units in)
  const L = {
    clear,
    mode: { x: 2, y: 2, w: Math.min(100, Math.round(W / 2) - 70), h: 17 },
    nav: { x: 2, y: 22, w: Math.min(94, clear.x0 - 4), h: 42 },
    compass: { x: Math.round(W / 2) - 64, y: 3, w: 129, h: 22 },
    status: { x: Math.max(clear.x1 + 2, R - 96), y: 2, w: R - Math.max(clear.x1 + 2, R - 96), h: STATUS_ROWS * 9 },
    speed: { x: R - 72, y: B - 33, w: 72, h: 33 },
    map: { x: R - 72, y: B - 33 - 2 - 31, w: 72, h: 31 },
    attitude: { x: R - 72 - 2 - 46, y: B - 26, w: 46, h: 26 },
    wheels: { x: R - 72 - 2 - 46 - 2 - 28, y: B - 26, w: 28, h: 26 },
    waves: { x: R - 72 - 2 - 46 - 2 - 28, y: B - 26 - 2 - 10, w: 76, h: 10 },
  };
  const left = L.wheels.x - 4; // (the message panel: bottom left, under the clear middle, left of the instruments)
  L.panel = { x: 2, y: Math.max(clear.y1, B - 70), w: Math.max(60, Math.min(panelMaxW(W, H), left - 2)), h: B - Math.max(clear.y1, B - 70) };
  return L;
}

/** The status rows: [{ s, c }], fuel and the air and the ground first, then the flags (the ship HUD's own, with its colors). */
export function statusRows(o, t = 0) {
  const c = o.craft, rows = [], sc = o.scene, fuel = clamp01(c.fuel ?? 1);
  rows.push({ s: `FUEL ${Math.round(fuel * 100)}%`, c: fuel < 0.2 ? (Math.sin(t * 6) > 0 ? RED : AMBER) : GREEN });
  const al = sc && c.fr ? altitude(sc, c) : null;
  if (al && al.alt < 200) {
    if (al.alt > 0.003) rows.push({ s: `ALT ${fmtAlt(al.alt, al.body)}`, c: GREEN }, { s: `V/S ${Math.round(al.vs * 1000)} M/S`, c: al.vs < -0.007 && al.alt < 1 ? RED : GREEN });
    rows.push({ s: `G ${(al.body.g / 9.81).toFixed(2)}`, c: DIM });
  }
  if (c.heat > 0.5) rows.push({ s: `HEAT ${Math.round(c.heat * 100)}%`, c: c.heat > 0.75 ? RED : AMBER });
  if (typeof c.hull === 'number' && c.hull < 0.4) rows.push({ s: `HULL ${Math.round(c.hull * 100)}%`, c: RED });
  for (const [s, col] of flagList(o, c, true, t)) rows.push({ s: s.replace(/ \u00b7 /g, ' ').replace(/ DEG$/, ''), c: col });
  return rows;
}

/** The marks on the world, on screen: [{ kind, x, y, label, sub, behind }] (on screen only; the waypoint off screen as { kind: 'wp', off: true, a }). Pure. */
export function worldMarks(o, cam) {
  const out = [], W0 = o.craftWorld, km = (p) => (W0 ? Math.hypot(p[0] - W0[0], p[1] - W0[1], p[2] - W0[2]) : 0);
  if (!cam) return out;
  if (o.wp && o.wp.p) { const s = screenOf(cam, o.wp.p); out.push(s.on ? { kind: 'wp', x: s.x, y: s.y, label: fmtGround(o.wp.d) } : { kind: 'wp', off: true, a: s.a, label: 'WP' }); }
  if (o.home && o.home.p) { const s = screenOf(cam, o.home.p); if (s.on) out.push({ kind: 'home', x: s.x, y: s.y, label: `${o.home.label || 'SHIP'} ${fmtGround(km(o.home.p))}` }); }
  if (o.target && o.target.p && !(o.wp && o.target.wp && o.target.wp.id === o.wp.id)) { const s = screenOf(cam, o.target.p); if (s.on) out.push({ kind: 'target', x: s.x, y: s.y, label: fmtGround(km(o.target.p)), sub: String(o.target.name || '').toUpperCase().slice(0, 16), behind: !!o.target.behind }); }
  for (const m of o.marks || []) { if (!m.p || km(m.p) >= 40) continue; const s = screenOf(cam, m.p); if (s.on) out.push({ kind: 'mark', x: s.x, y: s.y, sub: String(m.label || '').toUpperCase().slice(0, 12) }); }
  return out;
}

const tag = (ctx, s, x, y, c, W) => { if (!s) return; const w = textWidth(s), x0 = Math.max(2, Math.min(W - w - 3, Math.round(x - w / 2))); box(ctx, x0 - 2, y - 1, w + 4, 8); text(ctx, s, x0, y, c); };
function diamond(ctx, x, y, r, c) { for (let i = 0; i <= r; i++) for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) rect(ctx, c, x + sx * i, y + sy * (r - i), 1, 1); }

function drawMarks(ctx, list, t, W) {
  const pulse = Math.floor(t * 2) & 1;
  for (const m of list) {
    if (m.off) { rimArrow(ctx, m.a, AMBER, m.label); continue; }
    const x = Math.round(m.x), y = Math.round(m.y), c = m.behind ? DIM : AMBER;
    if (m.kind === 'wp') { diamond(ctx, x, y, 3, pulse ? WHITE : AMBER); rect(ctx, WHITE, x, y, 1, 1); tag(ctx, m.label, x, y + 6, AMBER, W); }
    else if (m.kind === 'home') { frame(ctx, GREEN, x - 3, y - 3, 7, 7); rect(ctx, GREEN, x, y, 1, 1); tag(ctx, m.label, x, y + 6, GREEN, W); }
    else if (m.kind === 'target') { brackets(ctx, x, y, 5, c, m.behind ? 0.75 : 1); tag(ctx, m.sub, x, y - 14, c, W); tag(ctx, m.label, x, y + 8, c, W); }
    else { rect(ctx, DIM, x - 2, y, 5, 1); rect(ctx, DIM, x, y - 2, 1, 5); if (m.sub) { box(ctx, x + 3, y - 4, textWidth(m.sub) + 4, 8); text(ctx, m.sub, x + 5, y - 3, DIM); } }
  }
}

/** The reticle: three short ticks round the nose's line (where it is on screen), nothing at its middle, so it hides nothing. */
function reticle(ctx, x, y) {
  x = Math.round(x); y = Math.round(y);
  rect(ctx, GREEN, x - 5, y, 3, 1, 0.75); rect(ctx, GREEN, x + 3, y, 3, 1, 0.75); rect(ctx, GREEN, x, y + 3, 1, 2, 0.75);
}

/**
 * The compass tape along the top, as the ship HUD's (hud.js compass) but from the heading the cab HUD works out (glasshud.js headingOf: 0 north, 90 east; null over a pole): ticks every 5 degrees,
 * the quarters lettered and the rest numbered every 30, the waypoint's bearing a diamond on the tape (an arrow at its end when off it), the heading under the caret.
 */
export function drawCompass(ctx, g, hd, wp = null) {
  const cx = g.x + 64, y = g.y + 1, half = 60, span = 50;
  if (hd == null || !Number.isFinite(hd)) return false;
  rect(ctx, [0, 0, 0], cx - half - 2, y - 1, half * 2 + 5, 12, 0.3);
  for (let a = Math.ceil((hd - span) / 5) * 5; a <= hd + span; a += 5) {
    const x = Math.round(cx + ((a - hd) / span) * half), dd = ((a % 360) + 360) % 360, major = dd % 30 === 0, k = 1 - (Math.abs(a - hd) / span) * 0.6;
    rect(ctx, AMBER, x, y, 1, major ? 4 : 2, 0.75 * k);
    if (major) { const lab = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[dd] ?? String(dd / 10).padStart(2, '0'); text(ctx, lab, x - Math.floor(textWidth(lab) / 2), y + 5, AMBER, 0.85 * k); }
  }
  if (wp != null && Number.isFinite(wp)) {
    const df = ((wp - hd + 540) % 360) - 180, on = Math.abs(df) <= span, X = Math.round(cx + (Math.max(-span, Math.min(span, df)) / span) * half), WC = [255, 214, 90];
    rect(ctx, [0, 0, 0], X - 3, y - 1, 7, 7, 0.45);
    for (const [dx, dy] of [[0, 0], [-1, 1], [1, 1], [-2, 2], [2, 2], [-1, 3], [1, 3], [0, 4]]) rect(ctx, WC, X + dx, y - 1 + dy, 1, 1, on ? 1 : 0.8);
    if (!on) rect(ctx, WC, X + (df > 0 ? 3 : -4), y + 1, 1, 3, 0.9);
  }
  rect(ctx, [255, 255, 255], cx, y - 1, 1, 5, 0.9);
  const hs = String(Math.round(hd) % 360).padStart(3, '0');
  box(ctx, cx - Math.ceil(textWidth(hs) / 2) - 2, y + 12, textWidth(hs) + 4, 8);
  text(ctx, hs, cx - Math.floor(textWidth(hs) / 2), y + 13, [255, 255, 255], 0.95);
  return true;
}

function drawNav(ctx, g, d) {
  const rows = [];
  if (d.nav) rows.push([`WP ${d.nav.name}`, WHITE], [`DIST ${d.nav.dist}`, d.nav.arrived ? WHITE : GREEN], [`ETA ${d.nav.eta}`, GREEN]);
  else rows.push(['NO WAYPOINT', DIM]);
  for (const s of d.coords || []) rows.push([s, DIM]);
  let y = g.y;
  for (const [s0, c] of rows.slice(0, Math.floor(g.h / 8))) { let s = s0; while (s.length > 1 && textWidth(s) > g.w - 6) s = s.slice(0, -1); box(ctx, g.x, y, textWidth(s) + 6, 8); text(ctx, s, g.x + 3, y + 1, c); y += 8; }
}

function drawStatus(ctx, g, rows, t) {
  const n = Math.max(1, Math.floor(g.h / 9)), pages = Math.max(1, Math.ceil(rows.length / n)), page = Math.floor(t / PAGE_S) % pages, R = g.x + g.w;
  rows.slice(page * n, page * n + n).forEach((r, i) => {
    let s = r.s; while (s.length > 1 && textWidth(s) > g.w - 6) s = s.slice(0, -1);
    const w = textWidth(s) + 6; box(ctx, R - w, g.y + i * 9, w, 9); text(ctx, s, R - w + 3, g.y + i * 9 + 2, r.c);
  });
  if (pages > 1) for (let i = 0; i < pages; i++) rect(ctx, i === page ? GREEN : DIM, R - 2 - (pages - 1 - i) * 3, g.y + n * 9 + 1, 2, 1);
}

function drawSpeed(ctx, g, T) {
  const { x, y, w } = g, sp = T.speed || 0, kmh = Math.round(Math.abs(sp) * 3.6), k = clamp01(Math.abs(sp) / Math.max(1, T.top || 25)), back = sp < -0.01;
  box(ctx, x, y, w, g.h);
  text(ctx, 'SPEED', x + 3, y + 2, DIM);
  const v = `${back ? 'R ' : ''}${kmh} KM/H`; text(ctx, v, x + w - 3 - textWidth(v), y + 2, back ? AMBER : WHITE);
  rect(ctx, GRID, x + 3, y + 9, w - 6, 3); rect(ctx, back ? AMBER : GREEN, x + 3, y + 10, Math.round((w - 6) * k), 1);
  const pips = T.pips || [4, 4, 4];
  PIP_SETS.forEach((s, i) => { const px = x + 3 + i * 23; text(ctx, s.short, px, y + 15, DIM); for (let j = 0; j < 4; j++) rect(ctx, s.col, px + 10 + j * 3, y + 15, 2, 5, j < Math.round(pips[i] / 2) ? 1 : 0.18); }); // (SY EN WP, four pips each: a pip a pair of half pips)
  const hull = clamp01(T.hull ?? 1); text(ctx, 'HULL', x + 3, y + 24, DIM); rect(ctx, GRID, x + 21, y + 25, w - 24, 3); rect(ctx, hull < 0.3 ? RED : hull < 0.6 ? AMBER : GREEN, x + 21, y + 26, Math.round((w - 24) * hull), 1);
}

function drawMap(ctx, g, T) {
  const { x, y, w, h } = g, R = 12, cx = x + 15, cy = y + Math.round(h / 2);
  box(ctx, x, y, w, h);
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; rect(ctx, GRID, Math.round(cx + Math.sin(a) * R), Math.round(cy - Math.cos(a) * R), 1, 1); }
  for (const sg of T.scan || []) { const r = R * (1 - sg.k) * 0.95 + 1; rect(ctx, sg.c, Math.round(cx + Math.sin(sg.a) * r), Math.round(cy - Math.cos(sg.a) * r), 2, 2); }
  const L = T.lift;
  if (L) { const a = (L.bearing * D2R), r = Math.min(R, 2 + L.distance / 80); rect(ctx, GREEN, Math.round(cx + Math.sin(a) * r), Math.round(cy - Math.cos(a) * r), 2, 2); }
  rect(ctx, WHITE, cx - 1, cy - 1, 3, 3); rect(ctx, AMBER, cx, cy - 4, 1, 2);
  const tx = x + 31;
  text(ctx, 'SHIP', tx, y + 3, DIM);
  if (L) {
    const m = L.distance, s = m >= 1000 ? `${(m / 1000).toFixed(1)} KM` : `${Math.round(m)} M`;
    text(ctx, s, tx, y + 11, GREEN); text(ctx, `BRG ${String((Math.round(L.bearing) + 360) % 360).padStart(3, '0')}`, tx, y + 19, GREEN);
  } else text(ctx, 'NO LIFT', tx, y + 11, DIM);
}

function drawWheels(ctx, g, T) {
  const { x, y, w, h } = g, st = T.steer || 0, mid = 1.417, L = 3.926, k = Math.tan(st) / L, ang = (dx, side) => (st && dx ? Math.atan((dx * k) / (1 - side * 1.688 * k)) : 0);
  box(ctx, x, y, w, h);
  text(ctx, 'WHL', x + 3, y + 2, DIM);
  [[2.509, 0], [-1.417, 1], [-3.33, 2]].forEach(([ax, ai]) => [-1, 1].forEach((side, si) => {
    const px = side < 0 ? x + 6 : x + w - 7, py = y + 10 + ai * 6, a = ang(ax + mid, side), dx = Math.round(Math.sin(a) * 2), tr = T.travel ? T.travel[ai * 2 + si] || 0 : 0;
    line(ctx, WHITE, px - dx, py - 2, px + dx, py + 2);
    const bar = Math.round(clamp01((tr + 0.25) / 0.6) * 4), bx = side < 0 ? px + 3 : px - 3;
    rect(ctx, GRID, bx, py - 2, 1, 5); rect(ctx, AMBER, bx, py + 3 - bar, 1, Math.max(1, bar));
  }));
  rect(ctx, DIM, x + Math.round(w / 2), y + 9, 1, h - 11, 0.6);
}

function drawAttitude(ctx, g, a, t) {
  const { x, y, w, h } = g;
  box(ctx, x, y, w, h);
  if (!a) { text(ctx, 'NO GROUND', x + 3, y + 3, DIM); return; }
  const R = 9, cx = x + R + 3, cy = y + Math.round(h / 2), warn = a.tip > 0, flash = a.tip === 2 ? Math.sin(t * 8 * Math.PI) > 0 : true;
  const ro = a.roll * D2R, off = Math.max(-R + 1, Math.min(R - 1, a.pitch / 2.5)), co = Math.cos(ro), si = Math.sin(ro);
  for (let i = -R; i <= R; i++) { const px = Math.round(cx + i * co + off * si), py = Math.round(cy - i * si + off * co); if (Math.hypot(px - cx, py - cy) <= R - 0.5) rect(ctx, CYAN, px, py, 1, 1); }
  for (let q = 0; q < 28; q++) { const b = (q / 28) * Math.PI * 2; rect(ctx, warn && flash ? RED : DIM, Math.round(cx + Math.cos(b) * R), Math.round(cy + Math.sin(b) * R), 1, 1); }
  rect(ctx, WHITE, cx - 4, cy, 3, 1); rect(ctx, WHITE, cx + 2, cy, 3, 1); rect(ctx, WHITE, cx, cy - 1, 1, 1);
  const tx = cx + R + 3, sg = (v) => `${v < 0 ? '-' : '+'}${String(Math.min(99, Math.abs(Math.round(v)))).padStart(2, '0')}`;
  text(ctx, `P${sg(a.pitch)}`, tx, y + 3, Math.abs(a.pitch) >= TIP.warn ? AMBER : GREEN);
  text(ctx, `R${sg(a.roll)}`, tx, y + 10, Math.abs(a.roll) >= TIP.warn ? AMBER : GREEN);
  if (warn) { if (flash) text(ctx, 'TIP!', tx, y + 17, RED); } else text(ctx, `S${String(Math.min(99, Math.round(a.slope))).padStart(2, '0')}`, tx, y + 17, DIM);
}

function drawWaves(ctx, g, T, t) {
  const { x, y, w, h } = g, col = new Array(w - 2).fill(null), n = w - 2;
  box(ctx, x, y, w, h);
  for (const sg of T.scan || []) for (let i = -3; i <= 3; i++) { const xi = Math.round(n / 2 + (sg.a / Math.PI) * (n / 2) + i); if (xi < 0 || xi >= n) continue; const v = sg.k * Math.exp(-(i * i) / 3); if (!col[xi] || v > col[xi].v) col[xi] = { v, c: sg.c }; }
  for (let i = 0; i < n; i++) {
    const noise = (Math.sin(i * 1.7 + t * 9) + Math.sin(i * 0.63 - t * 5.3)) * 0.4 + 1.1, q = col[i], hh = Math.max(1, Math.min(h - 2, Math.round(noise + (q ? q.v * (h - 4) : 0))));
    rect(ctx, q && q.v > 0.08 ? q.c : [60, 130, 110], x + 1 + i, y + h - 1 - hh, 1, hh);
  }
  rect(ctx, AMBER, x + 1 + Math.round(n / 2), y + 1, 1, 2);
}

/**
 * Draw the rover's screen HUD on the UI layer ctx. o: the HUD's options of this frame (src/ui/pilot/hud.js hudOpts), d: what the glass said (glasshud.js glassData: heading, nav, coords,
 * attitude), T: the six tiles' numbers (speed, top, hull, pips, steer, travel, scan, lift), cam: the camera; opt: { W, H (the layer's units, UW x UH by default), wheel (a button held:
 * the hold menu is up, the help gives way) }. Returns the layout used.
 */
export function drawRoverHud(ctx, o, d, T, cam, opt = {}) {
  const W = opt.W ?? UW, H = opt.H ?? UH, t = o.t || 0, c = o.craft, L = roverHudLayout(W, H);
  // the world's marks under everything, then the reticle on the nose's line
  drawMarks(ctx, worldMarks(o, cam), t, W);
  const bs = o.boresight ? { x: o.boresight.x * UK, y: o.boresight.y * UK } : { x: W / 2, y: H / 2 };
  if (bs.x > L.clear.x0 - 40 && bs.x < L.clear.x1 + 40 && bs.y > 10 && bs.y < H - 10) reticle(ctx, bs.x, bs.y);
  // top left: the mode chip and where you are, then the waypoint
  const sc = o.scene, where = !sc ? '' : c.fr.kind === 'station' ? sc.station.name : c.fr.kind === 'spin' || c.fr.kind === 'body' ? `NEAR ${sc.byId[c.fr.id].name}` : sc.sys.name;
  drawModeBox(ctx, c, o, whereLine(where, true), t, L.mode.x, L.mode.y);
  drawNav(ctx, L.nav, d);
  // top middle: the compass
  drawCompass(ctx, L.compass, d.heading, d.wpBearing);
  // top right: the status and the flags
  drawStatus(ctx, L.status, statusRows(o, t), t);
  // bottom right: the instruments
  drawSpeed(ctx, L.speed, T); drawMap(ctx, L.map, T); drawWheels(ctx, L.wheels, T); drawAttitude(ctx, L.attitude, d.attitude, t); drawWaves(ctx, L.waves, T, t);
  // bottom left: the message panel (the comms, the prompts, the help)
  const M = panelModel(opt.wheel ? { ...o, help: null, holdWheel: opt.wheel } : o, { hold: !!opt.wheel });
  const P = layoutPanel(M, widthFor(M, L.panel.w, L.panel.w), L.panel.h);
  if (P) drawPanel(ctx, P, L.panel.x, L.panel.y + L.panel.h - P.h, t);
  return L;
}
