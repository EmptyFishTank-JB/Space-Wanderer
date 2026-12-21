// Shared drawing for the HUD concepts: colors, pixel arcs and bars, a radar, holograms, the world markers. Everything is drawn with the game's own
// gfx functions (the 3x5 pixel font, whole-pixel rects, lines and ellipses) on a UI layer of w x h units. Dev-only.
import { rect, text, textWidth, line, px, css, clamp01, pixelEllipse, pixelEllipseFill } from '../../src/render/gfx.js';
import { holoView, ownTilt, OWN_VIEW, fmtDist, fmtSpeed, fmtEta } from '../../src/flight/hud.js';
import { npcMesh } from '../../src/flight/models.js';
import { CLASSES } from '../../src/flight/traffic.js';
import { ortho } from '../../src/flight/craft.js';
import { v3 } from '../../src/flight/world3d.js';
import { project } from './scenes.js';

export { rect, text, textWidth, line, px, css, clamp01, pixelEllipse, pixelEllipseFill, fmtDist, fmtSpeed, fmtEta, project, v3 };
export const C = { green: [150, 240, 190], amber: [240, 200, 120], blue: [140, 190, 255], red: [255, 110, 90], dim: [110, 150, 130], orange: [255, 140, 40], cyan: [120, 200, 255], white: [235, 245, 240], ice: [190, 232, 255], steel: [70, 76, 86], ink: [6, 8, 12] };
export const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const pulse = (t, hz = 3, lo = 0.35) => lo + (1 - lo) * (0.5 + 0.5 * Math.sin(t * hz * 6.2832));
/** The mockups hold still: one moment, so the pulses and blinks are caught at a fixed phase. */
export const NOW = 1.3;
export const tw = textWidth;
const cx0 = (ctx, s, x, y, c, a = 1) => text(ctx, s, Math.round(x - tw(s) / 2), y, c, a);
export { cx0 as ctext };
/** Right-aligned text ending at x. */
export const rtext = (ctx, s, x, y, c, a = 1) => text(ctx, s, Math.round(x - tw(s)), y, c, a);
/** Text on a dark backing. */
export function btext(ctx, s, x, y, c, a = 1, bg = 0.5) { rect(ctx, C.ink, x - 2, y - 1, tw(s) + 4, 7, bg); text(ctx, s, x, y, c, a); }

/** A pixel arc (screen angles: 0 to the right, growing clockwise, y down), th pixels thick, about (cx, cy) with radii rx, ry. */
export function arc(ctx, cx, cy, rx, ry, a0, a1, col, al = 1, th = 1) {
  const n = Math.max(6, Math.ceil(Math.max(rx, ry) * Math.abs(a1 - a0) * 1.4));
  for (let d = 0; d < th; d++) for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; px(ctx, col, cx + Math.cos(a) * (rx + d), cy + Math.sin(a) * (ry + d), al); }
}
/** A gauge on an arc: the whole of it dim, the share k lit from a0 toward a1. */
export function arcGauge(ctx, cx, cy, rx, ry, a0, a1, k, col, th = 1, back = 0.25, bcol = C.dim) {
  arc(ctx, cx, cy, rx, ry, a0, a1, bcol, back, th);
  if (k > 0) arc(ctx, cx, cy, rx, ry, a0, a0 + (a1 - a0) * clamp01(k), col, 0.95, th);
}
/** A horizontal bar: back dim, the share k lit. */
export function hbar(ctx, x, y, w, h, k, col, back = 0.3, bcol = C.dim) { rect(ctx, bcol, x, y, w, h, back); if (k > 0) rect(ctx, col, x, y, Math.max(1, Math.round(w * clamp01(k))), h, 0.95); }
/** A vertical bar, filling up. */
export function vbar(ctx, x, y, w, h, k, col, back = 0.3, bcol = C.dim) { rect(ctx, bcol, x, y, w, h, back); const n = Math.round(h * clamp01(k)); if (n > 0) rect(ctx, col, x, y + h - n, w, n, 0.95); }
/** A segmented vertical bar (LEDs): n cells of ch high, the lit ones from the bottom. */
export function ledBar(ctx, x, y, w, n, ch, k, col, gap = 1) { const lit = Math.round(clamp01(k) * n); for (let i = 0; i < n; i++) rect(ctx, col, x, y + (n - 1 - i) * (ch + gap), w, ch, i < lit ? 0.95 : 0.16); }
/** The power distributor's column: pips = half pips (0..8), four pips of two halves, from the bottom. dir 'up' fills upward. */
export function pipCol(ctx, x, y, w, pips, col, h = 3, gap = 1) {
  for (let i = 0; i < 4; i++) {
    const n = pips - i * 2, yy = y - i * (h + gap);
    rect(ctx, col, x, yy, w, h, 0.14);
    if (n >= 2) rect(ctx, col, x, yy, w, h, 0.95); else if (n === 1) rect(ctx, col, x, yy + Math.floor(h / 2), w, Math.ceil(h / 2), 0.95);
  }
}
/** A frame: its corners cut, a thin lit edge. */
export function plate(ctx, x, y, w, h, o = {}) {
  const { fill = C.ink, fa = 0.55, edge = C.orange, ea = 0.55, cut = 2 } = o;
  rect(ctx, fill, x, y, w, h, fa);
  rect(ctx, edge, x + cut, y, w - 2 * cut, 1, ea); rect(ctx, edge, x + cut, y + h - 1, w - 2 * cut, 1, ea);
  rect(ctx, edge, x, y + cut, 1, h - 2 * cut, ea); rect(ctx, edge, x + w - 1, y + cut, 1, h - 2 * cut, ea);
  for (const [px0, py0, dx, dy] of [[x, y + cut, 1, -1], [x + w - 1, y + cut, -1, -1], [x, y + h - 1 - cut, 1, 1], [x + w - 1, y + h - 1 - cut, -1, 1]]) for (let i = 0; i < cut; i++) px(ctx, edge, px0 + dx * i, py0 + dy * i, ea);
}
/** Corner brackets round a box. */
export function brackets(ctx, x, y, s, c, a = 1, len = 3) {
  x = Math.round(x); y = Math.round(y);
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { rect(ctx, c, x + dx * s - (dx > 0 ? len - 1 : 0), y + dy * s, len, 1, a); rect(ctx, c, x + dx * s, y + dy * s - (dy > 0 ? len - 1 : 0), 1, len, a); }
}
/** A diamond outline. */
export function diamond(ctx, x, y, r, c, a = 1) { for (let k = 0; k < 4; k++) { const a0 = (k * Math.PI) / 2, a1 = a0 + Math.PI / 2; line(ctx, c, x + Math.cos(a0) * r, y + Math.sin(a0) * r, x + Math.cos(a1) * r, y + Math.sin(a1) * r, a); } }
/** A chevron pointing along angle a (screen), at (x, y). */
export function chevron(ctx, x, y, a, s, c, al = 1) { const t = [x + Math.cos(a) * s, y + Math.sin(a) * s]; line(ctx, c, x + Math.cos(a + 2.5) * s, y + Math.sin(a + 2.5) * s, t[0], t[1], al); line(ctx, c, x + Math.cos(a - 2.5) * s, y + Math.sin(a - 2.5) * s, t[0], t[1], al); }
/** A filled triangle (the radar's ship). */
export function tri(ctx, x, y, c, s = 2.2, al = 1) { ctx.fillStyle = css(c, al); ctx.beginPath(); ctx.moveTo(x + 0.5, y + 0.5 - s); ctx.lineTo(x + 0.5 + s * 0.8, y + 0.5 + s * 0.6); ctx.lineTo(x + 0.5 - s * 0.8, y + 0.5 + s * 0.6); ctx.closePath(); ctx.fill(); }
export function disc(ctx, x, y, r, c, al = 1) { ctx.fillStyle = css(c, al); ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, r, 0, 6.2832); ctx.fill(); }

// ───────── holograms: the game's own (holo.js) from the ship classes' meshes ─────────
const polyCache = new Map();
const polysOf = (cls) => { let p = polyCache.get(cls); if (!p) { const mesh = npcMesh(CLASSES.find((c) => c.id === cls) || CLASSES[0]); p = mesh.filter((q) => (q.kind === 'ext' || q.kind === 'glass') && !q.gear && !q.inner && !q.both && q.pts && q.pts.length >= 3).map((q) => q.pts); polyCache.set(cls, p); } return p; };
/** Your own hull as a hologram (turned by a little of its turning), w x h at (x, y). */
export function ownHolo(ctx, cls, x, y, w, h, col, rot = [0.25, -0.3, 0.45]) { const cv = holoView(`own:${cls}`, polysOf(cls), ownTilt(rot, [0.75, 0.4, 1.3]), OWN_VIEW, w, h, col); ctx.drawImage(cv, Math.round(x), Math.round(y)); return cv; }
/** A ship (a class) as seen from where you are: its axes b in the world, the line of sight from `me` to `at`. */
export function shipHolo(ctx, cls, b, me, at, x, y, w, h, col) { const v = ortho(v3.sub(at, me.p), me.u), cv = holoView(`npc:${cls}`, polysOf(cls), b, v, w, h, col); ctx.drawImage(cv, Math.round(x), Math.round(y)); return cv; }
/** A world as a wireframe ball: its outline, equator, a meridian turning. */
export function wireGlobe(ctx, x, y, r, col, a = 0.8, t = 0) {
  for (let k = 0; k < 48; k++) { const q = (k / 48) * 6.2832; px(ctx, col, x + Math.cos(q) * r, y + Math.sin(q) * r, a); px(ctx, col, x + Math.cos(q) * r, y + Math.sin(q) * r * 0.3, a * 0.55); px(ctx, col, x + Math.cos(q) * r * Math.cos(t), y + Math.sin(q) * r, a * 0.5); }
}
/** A station's drum, turning. */
export function wireDrum(ctx, x, y, r, col, a = 0.8, t = 0) {
  for (const dz of [-0.45, 0.45]) { let pv = null; for (let k = 0; k <= 8; k++) { const q = t + (k / 8) * 6.2832, P = [x + Math.cos(q) * r * 0.9, y + dz * r + Math.sin(q) * r * 0.3]; if (pv) line(ctx, col, pv[0], pv[1], P[0], P[1], a); pv = P; } }
  for (let k = 0; k < 8; k += 2) { const q = t + (k / 8) * 6.2832; line(ctx, col, x + Math.cos(q) * r * 0.9, y - 0.45 * r + Math.sin(q) * r * 0.3, x + Math.cos(q) * r * 0.9, y + 0.45 * r + Math.sin(q) * r * 0.3, a * 0.7); }
}
/** The target's hologram, whichever it is: a ship's hull, a station's drum, a world's ball. */
export function targetHolo(ctx, S, x, y, w, h, col) {
  const T = S.target, cx = x + w / 2, cy = y + h / 2;
  if (!T) return;
  if (T.kind === 'ship') shipHolo(ctx, T.cls, T.axes, S.me, T.p, x, y, w, h, col);
  else if (T.kind === 'station') wireDrum(ctx, cx, cy, Math.min(w, h) * 0.45, col, 0.85, 0.7);
  else wireGlobe(ctx, cx, cy, Math.min(w, h) * 0.45, col, 0.85, 0.9);
}

// ───────── the radar ─────────
/** Where a contact falls on the scope, to its radius (-1..1 each way): to scale in normal space, log in gravitational cruise (as hud.js dashboard). */
export function scopePlace(S, p) {
  const d = v3.sub(p, S.me.p), lx = v3.dot(d, S.me.r), lz = v3.dot(d, S.me.f), ly = v3.dot(d, S.me.u);
  if (S.mode !== 'gravity') { const R = S.radarKm; return Math.hypot(lx, lz) > R ? null : { lx: lx / R, lz: lz / R, ly: ly / R }; }
  const R0 = 3e4, MAX = 6e7, LOGM = Math.log(1 + MAX / R0), h = Math.hypot(lx, lz);
  if (h > MAX) return null;
  const k = Math.log(1 + h / R0) / LOGM / Math.max(h, 1e-9);
  return { lx: lx * k, lz: lz * k, ly: (Math.sign(ly) * Math.log(1 + Math.abs(ly) / R0)) / LOGM };
}
/**
 * The scope: an ellipse (rx, ry) at (cx, cy), contacts on stems to the plane, the target's in < >. o: { ring, back, ba, cross, you, stem, lim (contacts shown within this share), glyph }.
 */
export function radar(ctx, S, cx, cy, rx, ry, o = {}) {
  const ring = o.ring || C.orange, k0 = o.ba ?? 0.5;
  pixelEllipseFill(ctx, o.back || [30, 14, 0], cx, cy, rx, ry, k0);
  if (o.rings !== false) for (const k of [1, 0.66, 0.33]) pixelEllipse(ctx, ring, cx, cy, rx * k, ry * k, k === 1 ? 0.75 : 0.3);
  rect(ctx, ring, cx, cy - ry, 1, ry * 2, 0.2); rect(ctx, ring, cx - rx, cy, rx * 2, 1, 0.2);
  px(ctx, [255, 220, 180], cx, cy - 1); rect(ctx, [255, 220, 180], cx - 1, cy, 3, 1);
  for (const b of S.contacts) {
    const q = scopePlace(S, b.p);
    if (!q) continue;
    const qx = Math.round(cx + q.lx * rx), qy = Math.round(cy - q.lz * ry), top = Math.round(qy - Math.max(-10, Math.min(10, q.ly * 12)));
    const col = b.far ? [130, 130, 130] : b.hostile ? C.red : b.col || (b.kind === 'station' ? [255, 160, 60] : [255, 160, 60]);
    rect(ctx, col, qx, Math.min(qy, top), 1, Math.abs(qy - top) + 1, 0.55);
    px(ctx, col, qx, qy, 0.9);
    if (b.kind === 'star' || b.kind === 'planet' || b.kind === 'moon') disc(ctx, qx, top, b.kind === 'star' ? 2.5 : b.kind === 'planet' ? 2 : 1.3, b.col || col, 0.95);
    else if (b.kind === 'ship') tri(ctx, qx, top, col, 2.2, 1);
    else if (b.kind === 'station') rect(ctx, col, qx - 2, top - 2, 4, 4);
    else rect(ctx, col, qx - 1, top - 1, 3, 3);
    if (b.target) { const tc = b.hostile ? C.red : C.amber; for (let k = 0; k < 3; k++) { px(ctx, tc, qx - 5 + k, top - k); px(ctx, tc, qx - 5 + k, top + k); px(ctx, tc, qx + 5 - k, top - k); px(ctx, tc, qx + 5 - k, top + k); } }
  }
}

// ───────── world markers ─────────
/** The distance ticks in gravitational cruise, the posts either side of the nose (simplified from hud.js distanceTicks, one moment of it). */
export function cruiseTicks(ctx, W, H, col, al = 1, ax = W / 2, ay = H / 2) {
  const half = W / 2;
  for (const sx of [-1, 1]) {
    for (let x = half * 0.15; x < half * 0.92; x += 4) { const a = 0.2 * al * clamp01((half * 0.92 - x) / (half * 0.22)); rect(ctx, col, ax + sx * x, ay, 2, 1, a); }
    for (const [i, hh] of [[0, 4], [1, 5], [2, 6], [3, 8], [4, 10]]) { const off = half * 0.17 + (half * 0.43) * Math.pow(i / 5, 1.5); rect(ctx, col, Math.round(ax + sx * off), Math.round(ay - hh / 2), 1, hh, 0.75 * al * (1 - i * 0.13)); }
    for (const [i, hh] of [[0, 8], [1, 12], [2, 17]]) { const off = half * 0.56 + (half * 0.34) * Math.pow(i / 3, 1.5); rect(ctx, col, Math.round(ax + sx * off), Math.round(ay - hh / 2), 1, hh, 0.4 * al); }
  }
  text(ctx, 'LS', Math.round(ax - half * 0.17 - 8), Math.round(ay + 3), col, 0.5 * al);
}
/** The threat wedge: a pulsing arrow on an ellipse (rx, ry) about the middle, toward a screen angle (atan2(-up, right) of the threat in the nose's frame). */
export function threatRim(ctx, W, H, ang, rx, ry, col, al = 1, size = 5) {
  const x = W / 2 + Math.cos(ang) * rx, y = H / 2 + Math.sin(ang) * ry;
  for (let i = 0; i < 3; i++) chevron(ctx, x - Math.cos(ang) * i * 3, y - Math.sin(ang) * i * 3, ang, size - i, col, al * (1 - i * 0.3));
  return { x, y, ang };
}
/** The rim arrow toward something off the screen. */
export function rimArrow(ctx, W, H, a, c, label = null, inset = 14) {
  const x = W / 2 + Math.cos(a) * (W / 2 - inset), y = H / 2 + Math.sin(a) * (H / 2 - inset);
  chevron(ctx, x + Math.cos(a) * 2, y + Math.sin(a) * 2, a, 4, c);
  if (label) text(ctx, label, Math.round(Math.max(2, Math.min(W - tw(label) - 2, x - tw(label) / 2))), Math.round(y + (Math.sin(a) > 0 ? -9 : 5)), c, 0.8);
}
/** The hold menu's shared content: what the buttons do with X held in flight (from controls.js's names). */
export const HOLD = { held: 'X', up: 'NEXT TARGET', down: 'PREV TARGET', left: 'FIRE GROUP BACK', right: 'FIRE GROUP NEXT', lb: 'TOP THREAT', rb: 'NEXT HOSTILE', a: 'HEAT SINK', b: 'CHAFF', y: 'SHIELD CELL', x: 'ECM' };
export { polysOf };

// ───────── the markers in the world, one routine the concepts style differently ─────────
import { FOCAL } from '../../src/render/celestial.js';
/** The target's size on the layer (units): its radius over its range, in the picture's focal length, kept between 5 and 60. */
const sizeOnScreen = (T, z, k) => (T.R ? Math.max(5, Math.min(60, (FOCAL * k * T.R) / Math.max(1e-6, z))) + 2 : 6);
/**
 * Draw the world markers: the target (brackets by st.bracket, its tag by st.tag), hostile and friendly ships (st.contacts), the lead ring and the guns' dots in
 * combat, the jump star, and rim arrows for what's off the screen. st: { col, hostCol, bracket ('corner' | 'ring' | 'diamond' | 'box'), tag ('side' | 'under' | 'none'), friends, hostiles, label }.
 * Returns where the target's marker is ({ x, y, s }) or null.
 */
export function markers(ctx, S, o, st) {
  const { UW: W, UH: H, UK: k } = o, T = S.target, cam = S.cam;
  let got = null;
  if (T) {
    const s = project(cam, T.p, W, H, k), col = T.hostile ? (st.hostCol || C.red) : st.col || C.amber;
    if (s.on) {
      const rr = Math.min(sizeOnScreen(T, s.z, k), st.maxSize || 60);
      if (st.bracket === 'corner') brackets(ctx, s.x, s.y, rr, col, 1);
      else if (st.bracket === 'box') { const x = Math.round(s.x - rr), y = Math.round(s.y - rr); rect(ctx, col, x, y, rr * 2 + 1, 1, 0.8); rect(ctx, col, x, y + rr * 2, rr * 2 + 1, 1, 0.8); rect(ctx, col, x, y, 1, rr * 2 + 1, 0.8); rect(ctx, col, x + rr * 2, y, 1, rr * 2 + 1, 0.8); }
      else if (st.bracket === 'ring') { pixelEllipse(ctx, col, s.x, s.y, rr, rr, 0.9); for (const a of [0, 1.5708, 3.1416, 4.7124]) line(ctx, col, s.x + Math.cos(a) * rr, s.y + Math.sin(a) * rr, s.x + Math.cos(a) * (rr + 3), s.y + Math.sin(a) * (rr + 3), 0.9); }
      else if (st.bracket === 'diamond') diamond(ctx, s.x, s.y, rr + 2, col, 0.95);
      const d = fmtDist(T.d), eta = T.closing > 0 ? fmtEta(T.d / T.closing) : null;
      const right = s.x + rr + 6 + 60 < W - 8, lines = st.tag === 'none' ? [] : st.tag === 'dist' ? [d] : [T.name.toUpperCase().slice(0, 22), d + (eta && st.tag !== 'short' ? ` · ${eta}` : '')];
      const lw = Math.max(0, ...lines.map(tw)), lx = Math.round(right ? s.x + rr + 6 : s.x - rr - 6 - lw), ly = Math.round(Math.max(14, Math.min(H - 60, s.y - rr)));
      lines.forEach((l, i) => { rect(ctx, C.ink, lx - 1, ly - 1 + i * 8, tw(l) + 2, 8, 0.5); text(ctx, l, lx, ly + i * 8, i ? (st.sub || C.ice) : col); });
      if (lines.length) rect(ctx, col, lx - 1, ly + 7, lw + 2, 1, 0.45);
      got = { x: s.x, y: s.y, s: rr };
    } else rimArrow(ctx, W, H, s.a, col, T.hostile ? 'TARGET' : null);
  }
  // other ships: a hostile marked by a small red caret over it, a friend by a dim green one (new)
  for (const b of S.contacts) {
    if (b.target || b.kind !== 'ship') continue;
    const s = project(cam, b.p, W, H, k);
    if (!s.on) continue;
    if (b.hostile && st.hostiles) { const x = Math.round(s.x), y = Math.round(s.y) - 9; for (let i = 0; i < 3; i++) rect(ctx, st.hostCol || C.red, x - 2 + i, y + i, 5 - 2 * i, 1, 0.9); }
    else if (st.friends) { const x = Math.round(s.x), y = Math.round(s.y) - 9; rect(ctx, C.green, x - 2, y, 5, 1, 0.7); rect(ctx, C.green, x - 2, y, 1, 2, 0.7); rect(ctx, C.green, x + 2, y, 1, 2, 0.7); if (st.friendNames && b.name) text(ctx, b.name, x - Math.floor(tw(b.name) / 2), y - 7, C.green, 0.8); }
  }
  // the jump star
  if (S.jump && S.mode === 'gravity') { const s = project(cam, v3.add(cam.p, v3.mul(S.jump.dir, 1e7)), W, H, k); if (s.on) { diamond(ctx, s.x, s.y, 5, C.amber, 0.9); text(ctx, `JUMP ${S.jump.name}`, Math.round(s.x - tw(`JUMP ${S.jump.name}`) / 2), Math.round(s.y + 8), C.amber, 0.85); } else rimArrow(ctx, W, H, s.a, C.amber, 'JUMP'); }
  return got;
}
/** The reticle, the guns' dots and the lead ring: what reads off the nose. */
export function nose(ctx, S, o, st = {}) {
  const { UW: W, UH: H } = o, x = Math.round(W / 2), y = Math.round(H / 2), col = st.col || C.green;
  if (st.reticle !== 'none') { rect(ctx, col, x - 5, y, 3, 1, 0.7); rect(ctx, col, x + 3, y, 3, 1, 0.7); rect(ctx, col, x, y - 5, 1, 3, 0.7); rect(ctx, col, x, y + 3, 1, 3, 0.7); }
  if (S.hardpoints) for (const dx of [-7, -3, 3, 7]) { const gx = x + dx, gy = y + 6 + Math.abs(dx) * 0.3; rect(ctx, C.ink, gx - 2, Math.round(gy) - 2, 5, 5, 0.4); for (const [a, b] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) rect(ctx, [255, 140, 40], gx + a, Math.round(gy) + b, 1, 1, 0.9); }
  if (S.lead && S.id === 'combat' && S.target) { const T = S.target, lp = project(S.cam, v3.add(T.p, v3.add(v3.mul(S.cam.r, -0.012), v3.mul(S.cam.u, 0.004))), W, H, o.UK); if (lp.on) { const lx = Math.round(lp.x), ly = Math.round(lp.y); pixelEllipse(ctx, C.ink, lx, ly, 4, 4, 0.4); pixelEllipse(ctx, [255, 120, 90], lx, ly, 3, 3, 0.95); } }
}
export { sizeOnScreen };
/** The screen angle of a threat at v (right, up, ahead of the nose, km): ahead it points the way you'd turn, behind it falls to the lower rim. */
export function threatAngle(v) { const az = Math.atan2(v.x, v.z), el = Math.atan2(v.y, Math.hypot(v.x, v.z)); return Math.abs(az) < Math.PI / 2 ? Math.atan2(-Math.sin(el) * 1.5, Math.sin(az)) : Math.atan2(0.9, Math.sin(az) * 1.2); }
/** The words for the mode, and its color. */
export const modeWord = (S) => (S.mode === 'gravity' ? ['GRAVITY DRIVE', C.blue] : ['NORMAL SPACE', C.green]);
/** A wheel's four arms and bumpers, laid out in a box (the concepts draw their own frames round it): each [label, x, y, align]. */
export function wheelSpots(cx, cy, r = 26) { return [[HOLD.up, cx, cy - r, 'c'], [HOLD.down, cx, cy + r, 'c'], [HOLD.left, cx - 12, cy, 'r'], [HOLD.right, cx + 12, cy, 'l']]; }
