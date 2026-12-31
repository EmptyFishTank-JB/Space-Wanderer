// The flight instruments, drawn over the view: what the drive is doing, the
// speed and the throttle, the target with its brackets and the nav compass,
// the scanner, altitude and vertical speed over a world, the docking pad, and
// the message panel (src/flight/msgpanel.js). Retro and small, in the cameras' own pixel font.
import { rect, text, textWidth, line, px, cell, css, clamp01, pixelEllipse, pixelEllipseFill, disc, frame } from '../render/gfx.js';
import { gridOf, polyFill, ovalFill, ditherPatch, ramp } from './hudgrid.js'; // (shapes in whole texels, gradients dithered: docs/hud/pixel-grid/)
import { element, drawElement } from './hudelements.js';

/** The reticle on the ship's boresight, as the options set it ('cross', 'dot' or 'off'), kept in the browser. */
export const RETICLES = ['cross', 'dot', 'off'];
const RETICLE_KEY = 'space-wanderer.reticle';
let reticleStyle = 'cross';
try { const v = globalThis.localStorage && globalThis.localStorage.getItem(RETICLE_KEY); if (RETICLES.includes(v)) reticleStyle = v; } catch { /* the default */ }
export const reticle = () => reticleStyle;
export function setReticle(v) { reticleStyle = RETICLES.includes(v) ? v : 'cross'; try { if (globalThis.localStorage) globalThis.localStorage.setItem(RETICLE_KEY, reticleStyle); } catch { /* fine */ } }
import { UW as W, UH as H, UK } from '../render/ui.js'; // (drawn on the UI layer, in its units: the picture's pixel is UK of them)
import { FOCAL } from '../render/celestial.js';
import { v3, solid } from './world3d.js';
import { fmtGround } from './waypoint.js';
import { holoRaster, holoGlobe } from './holo.js';
import { DOCK_TOL, deg } from './padview.js';
import { pipGeom, pipBlock } from './hudtiles.js';
import { drawModeBox, groundScope } from './landing-draw.js'; // (the chip and the ground check's scope: landing and transition feedback)
import { panelModel, layoutPanel, drawPanel, panelMaxW, widthFor } from './msgpanel.js'; // (every word the HUD says, in one box: the message panel)
import { whereLine } from './transitions.js';
import { gridOn, skyGrid, skyShares, giantAirShare, GRID_COLORS } from './planet-grid.js';
import { airTicksMode, giantAir, airRun, airSpacing, paceFade, postsAhead, fmtRun, fmtStep, ladderAt, noteAirTicks } from './air-ticks.js'; // (the fence posts in a giant's air: airTicks)
import { C_KMS, altitude, MASS_LOCK_KM, CHARGE_S, JUMP_CHARGE_S, HYPER_S, scCeiling, BOOST_COOL, dirToWorld } from './craft.js';
/** Inside a giant's air, the sky grid's lines fade out between these shares of the way from the screen's middle to its corners (hud.js gridSky). */
export const GRID_AIR_EDGE = [0.3, 0.55];

export const GREEN = [150, 240, 190], AMBER = [240, 200, 120], BLUE = [140, 190, 255], RED = [255, 110, 90], DIM = [110, 150, 130], FAR = [140, 160, 215];
export const box = (ctx, x, y, w, h) => rect(ctx, [0, 0, 0], x, y, w, h, 0.5);
/** Words to lines of at most n characters. */
/**
 * What a target is, fitted to n (characters, or what w measures: textWidth's pixels), upper case: whole where it fits; else, for a
 * line of parts ("M CLASS STAR · RED SUPERGIANT"), the last part (what kind it is: "RED SUPERGIANT"), then the parts from the last back
 * as many as fit; else cut.
 */
export function fitKind(s, n, w = (x) => x.length) {
  const k = String(s || '').toUpperCase();
  if (w(k) <= n) return k;
  const parts = k.split(' · ');
  if (parts.length > 1) { let out = parts[parts.length - 1]; for (let i = parts.length - 2; i >= 0 && w(`${parts[i]} · ${out}`) <= n; i--) out = `${parts[i]} · ${out}`; if (w(out) <= n) return out; }
  let c = parts[parts.length - 1]; // (cut: what kind it is, rather than its class)
  while (c.length > 1 && w(c) > n) c = c.slice(0, -1);
  return c;
}
/**
 * fitKind's lines, up to `lines` of them each fitting n (w's measure): the parts of a line of parts one a line where they fit, the
 * last part (what kind it is) whole on its own line first; a last part too long for a line goes on two by its words ("WHITE" /
 * "SUPERGIANT"), the class dropped.
 */
export function kindLines(s, n, lines = 2, w = (x) => x.length) {
  const k = String(s || '').toUpperCase();
  if (w(k) <= n || lines < 2) return [fitKind(k, n, w)];
  const parts = k.split(' · '), last = parts[parts.length - 1];
  if (w(last) > n) {
    const words = last.split(' '), out = [];
    for (const wd of words) { if (out.length && w(`${out[out.length - 1]} ${wd}`) <= n) out[out.length - 1] += ` ${wd}`; else out.push(wd); }
    if (out.length <= lines) return out.map((l) => fitKind(l, n, w));
    return [fitKind(last, n, w)];
  }
  if (parts.length < 2) return [fitKind(k, n, w)];
  return [...kindLines(parts.slice(0, -1).join(' · '), n, lines - 1, w), last];
}
export function wrapLines(s, n) {
  const out = [];
  let cur = '';
  for (const w of String(s).split(/\s+/)) {
    if (!w) continue;
    if (cur && cur.length + 1 + w.length > n) { out.push(cur); cur = ''; }
    cur = cur ? `${cur} ${w}` : w;
    while (cur.length > n) { out.push(cur.slice(0, n)); cur = cur.slice(n); }
  }
  if (cur) out.push(cur);
  return out;
}

/** A distance, the way a pilot reads it. */
export function fmtDist(km) {
  if (km < 1) return `${Math.round(km * 1000)} M`;
  if (km < 100) return `${km.toFixed(1)} KM`;
  if (km < 1e6) return `${Math.round(km).toLocaleString('en-US')} KM`;
  const ls = km / C_KMS;
  if (km >= 0.05 * 9.4607304725808e12) return `${(km / 9.4607304725808e12).toFixed(2)} LY`; // (another star: a gravity cross's neighbors, deep space)
  return ls < 1000 ? `${ls.toFixed(ls < 10 ? 2 : 1)} LS` : `${(ls / 499).toFixed(2)} AU`;
}
/**
 * An altitude: over solid ground never below 0 (a craft resting on it); over a giant, where heights are from its
 * 1-bar level, below that level with a minus (down in its air, 3.4 km under the 1-bar level reads -3.4 KM).
 */
export function fmtAlt(km, body = null) {
  return km < 0 && body && body.kind !== 'star' && !solid(body) ? `-${fmtDist(-km)}` : fmtDist(Math.max(0, km));
}
export function fmtSpeed(kms) {
  if (kms < 1) return `${Math.round(kms * 1000)} M/S`;
  if (kms < 0.5 * C_KMS) return `${kms < 100 ? kms.toFixed(1) : Math.round(kms).toLocaleString('en-US')} KM/S`;
  const c = kms / C_KMS;
  if (c >= 1e5) return c >= 1e6 ? `${(c / 1e6).toFixed(2)}M C` : `${Math.round(c / 1e3)}K C`; // (a gravity cross between the stars: up to 2.6 million c)
  return `${c.toFixed(2)} C`;
}

/** How long to get somewhere: 0:17:20, 3 D 4 H, or > 1 YEAR. */
export function fmtEta(s) {
  if (!(s >= 0) || s > 365.25 * 86400) return '> 1 YEAR';
  if (s >= 86400) return `${Math.floor(s / 86400)} D ${Math.floor((s % 86400) / 3600)} H`;
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

/**
 * Gravity drive's distance ticks: a line across the view at the nose, and either side of the middle two sets of ticks
 * streaming outward as the ship goes, like posts along a road: one a light-second apart, and farther out, taller and
 * fainter, one a light-minute apart. Each set fades as its ticks pass too fast to follow (or hardly move at all).
 * Its run (light-seconds gone) is kept per craft, from the speed and the clock.
 */
const runs = new WeakMap();
export const TICK_UNITS = [{ ls: 1, label: 'LS' }, { ls: 60, label: 'LM' }];
/**
 * The ticks' tunnel, drawn in the world along the ship's way: a point `off` pixels out from the middle as the helm sees it (at the nose's distance S·K/off, S to the
 * side, `up` pixels up) is put there, from the ship, and seen by the camera. From the helm it's where it always was; from behind the ship the lines run in from beside
 * it toward where it's going. Returns pt(off, side, up) → its screen point, or null off screen (the gravity drive's ticks and the giant's air posts: airTicks).
 */
function tunnelPt(cam, nose, at) {
  const K = FOCAL * UK, S = Math.max(1e-4, v3.len(v3.sub(cam.p, at)) * 0.7);
  return (off, side, up = 0) => {
    const z = (S * K) / Math.max(1, off), q = v3.add(at, v3.add(v3.mul(nose.f, z), v3.add(v3.mul(nose.r, side * S), v3.mul(nose.u, (up * z) / K))));
    const s = screenOf(cam, q);
    return s.on ? s : null;
  };
}
export function distanceTicks(ctx, c, t, cam, nose, at) {
  const R = runs.get(c) || { t, d: 0 };
  const dt = Math.max(0, Math.min(0.5, t - R.t));
  R.d += (c.sc * dt) / C_KMS; R.t = t;
  runs.set(c, R);
  const col = TICK_C, half = W / 2;
  const pt = tunnelPt(cam, nose, at);
  // the line, faint, clear of the middle and fading out before either edge
  const gap = half * 0.15, end = half * 0.92, fadeIn = half * 0.22;
  for (let x = gap; x < end; x += 4) {
    const a = 0.2 * clamp01((end - x) / fadeIn) * clamp01((x - gap) / 6);
    for (const sx of [-1, 1]) { const p = pt(x, sx), q = pt(x + 4, sx); if (p && q) line(ctx, col, p.x, p.y, q.x, q.y, a); }
  }
  const rate = c.sc / C_KMS; // light-seconds a second
  // faster, the posts spread farther out sooner: the bunching near the middle eases as the ship speeds up
  const spread = clamp01(Math.log10(1 + rate * 4) / 1.6), pw = 2.6 - 1.5 * spread;
  TICK_UNITS.forEach((u, k) => {
    // how many of its ticks pass a second: shown while that's a pace you can follow
    const pass = rate / u.ls, fade = clamp01(Math.min((12 - pass) / 6, 0.4 + pass * 20)) * (k ? 0.5 : 0.9);
    if (fade <= 0.02) return;
    // its band either side, the ticks coming out of its inner edge and quickening to the outer one as they pass
    const a = half * (k ? 0.56 : 0.17), outer = half * (k ? 0.9 : 0.6), N = k ? 4 : 6, frac = (R.d / u.ls) % 1;
    for (let i = 0; i < N; i++) {
      const z = i + 1 - frac; // ahead, in its units
      if (z <= 0.01 || z >= N) continue;
      const q = (1 - z / N) ** pw, off = a + (outer - a) * q;
      const hgt = (k ? 7 : 3) + (k ? 14 : 9) * q, al = fade * clamp01((outer - off) / (half * 0.06)) * clamp01((N - z) * 1.5);
      for (const sx of [-1, 1]) { const p0 = pt(off, sx, -hgt / 2), p1 = pt(off, sx, hgt / 2); if (p0 && p1) line(ctx, col, p0.x, p0.y, p1.x, p1.y, al); }
    }
    const lp = pt(a, -1);
    if (lp) text(ctx, u.label, Math.round(lp.x - textWidth(u.label) - 2), Math.round(lp.y) + 3, col, fade * 0.6);
  });
}
/** The gravity drive ticks' color: the warm orange of a ship's instruments. */
const TICK_C = [255, 140, 40];

/**
 * Inside a giant's air, the gravity drive's posts in meters and kilometers (air-ticks.js): either side of the middle, the posts of the spacing the speed through the air
 * picks (100 m, 1 km, 10 km, 100 km; two crossfading as it changes) streaming outward down the same tunnel as the gravity drive's ticks, every fifth taller and, on the
 * left, labeled with the distance run; the spacing named at the left's inner edge. And (the setting's 'both') the height ladder, right of the pitch ladder and clear of
 * the altitude gauge: ticks every 500 m, 2.5 km or 10 km over the 1-bar level
 * (picked and crossfaded by the vertical speed, the scale zooming smoothly with them), labeled every second one, passing as you climb or dive, the decks' tops and bases named
 * lines across it, a caret at your height (over the nose's line, clear of the pitch ladder's caret). All faint, the gravity drive ticks' orange; the labels' fades in eighths so their pictures are kept (gfx.js textRunOf).
 * The ladder steps aside while the Redline panel is up (ladder false: it stands there). Returns whether it drew (the gravity drive's ticks give way to it in the air).
 */
const AIR_DECK_C = [255, 200, 140];
const q8 = (a) => Math.round(Math.max(0, Math.min(1, a)) * 8) / 8;
export function airTicks(ctx, scene, c, t, cam, nose, at, aimY = H / 2, ladder = true) {
  const mode = airTicksMode();
  if (mode === 'off' || c.kind !== 'ship' || c.mode === 'landed' || c.mode === 'docked') return false;
  const A = giantAir(scene, c);
  if (!A || A.share <= 0.01) return false;
  const R = airRun(c, t, A.body.id), pt = tunnelPt(cam, nose, at), half = W / 2, col = TICK_C;
  const sets = airSpacing(R.along), inner = half * 0.17, outer = half * 0.88, N = 8, pw = 2.2;
  let tag = null;
  for (const st of sets) {
    const fade = paceFade(R.along / st.km) * st.w * A.share * 0.85;
    if (!tag || st.w > tag.w) tag = { ...st, fade: paceFade(R.along / st.km) * A.share * Math.abs(2 * st.w - 1) };
    if (fade <= 0.02) continue;
    for (const P of postsAhead(R.d, st.km, N)) {
      const q = (1 - P.z / N) ** pw, off = inner + (outer - inner) * q, hgt = P.major ? 6 + 14 * q : 3 + 8 * q;
      const al = fade * clamp01((outer - off) / (half * 0.06)) * clamp01((N - P.z) * 1.5) * (P.major ? 1 : 0.75);
      let top = null;
      for (const sx of [-1, 1]) { const p0 = pt(off, sx, -hgt / 2), p1 = pt(off, sx, hgt / 2); if (p0 && p1) { line(ctx, col, p0.x, p0.y, p1.x, p1.y, al); if (sx < 0) top = p1; } } // (labeled on the left: the height ladder has the right)
      const la = q8(al * 0.8);
      if (P.major && top && la >= 0.125) { const l = fmtRun(P.km); text(ctx, l, Math.round(top.x - textWidth(l) / 2), Math.round(top.y) - 7, col, la); }
    }
  }
  if (tag) { const lp = pt(inner, -1), la = q8(tag.fade * 0.6), l = fmtStep(tag.km); if (lp && la >= 0.125) text(ctx, l, Math.round(lp.x - textWidth(l) - 2), Math.round(lp.y) + 3, col, la); }
  let decks = null;
  if (mode === 'both' && ladder) { // (ladder false: the Redline panel is up where it stands, redline-hud.js PANEL)
    // (your height over the nose's line from the helm, under it where the nose sits high (the chase view's): clear of the pitch ladder's caret either way)
    const HH = 26, Y = Math.round(aimY - 30 >= 56 ? aimY - 30 : aimY + 30), L = ladderAt(A.body, A.alt, R.vs), X = W - 66, ppk = HH / L.reach, a0 = 0.6 * A.share;
    const yOf = (off) => Math.round(Y - off * ppk), edge = (off) => clamp01((L.reach - Math.abs(off)) / (L.reach * 0.15));
    rect(ctx, col, X, Y - HH, 1, 2 * HH + 1, 0.12 * A.share); // (the spine, very faint)
    rect(ctx, col, X + 2, Y, 3, 1, 0.7 * A.share); rect(ctx, col, X + 3, Y - 1, 1, 3, 0.7 * A.share); // (a caret at your height)
    const deckYs = L.decks.map((d) => yOf(d.off));
    for (const S of L.sets) for (const k of S.ticks) { // (the spacings crossfading as the vertical speed changes: each by its weight)
      const y = yOf(k.off), a = a0 * S.w * edge(k.off);
      if (a <= 0.02) continue;
      rect(ctx, col, X - (k.major ? 4 : 2), y, k.major ? 4 : 2, 1, a * (k.major ? 0.8 : 0.5));
      const la = q8(a * 0.6);
      if (k.label && la >= 0.125 && !deckYs.some((dy) => Math.abs(dy - y) < 7)) text(ctx, k.label, X - 6 - textWidth(k.label), y - 2, col, la);
    }
    for (let i = 0; i < L.decks.length; i++) {
      const d = L.decks[i], y = deckYs[i], a = A.share * edge(d.off);
      if (a <= 0.02) continue;
      rect(ctx, AIR_DECK_C, X - 12, y, 15, 1, 0.75 * a);
      const la = q8(a * 0.8);
      if (la >= 0.125) text(ctx, d.name, X - 14 - textWidth(d.name), y - 2, AIR_DECK_C, la);
    }
    decks = L.decks.map((d) => d.name);
  }
  noteAirTicks({ body: A.body.name, alt: +A.alt.toFixed(2), along: +R.along.toFixed(4), vs: +R.vs.toFixed(4), run: +R.d.toFixed(3), sets: sets.map((s) => ({ km: s.km, w: +s.w.toFixed(3) })), mode, decks });
  return true;
}

/** Where a world point falls on screen, as seen by cam (or how to turn to it). */
export function screenOf(cam, p) {
  const d = v3.sub(p, cam.p), z = v3.dot(d, cam.f), x = v3.dot(d, cam.r), y = v3.dot(d, cam.u);
  if (z > 0) { const sx = W / 2 + (FOCAL * UK * x) / z, sy = H / 2 - (FOCAL * UK * y) / z; if (sx > 4 && sx < W - 4 && sy > 4 && sy < H - 4) return { on: true, x: sx, y: sy, z }; }
  // off screen: an arrow on the rim pointing the way to turn
  const a = Math.atan2(-y, x);
  return { on: false, a, ahead: z > 0 };
}

export function brackets(ctx, x, y, s, c, a = 1) {
  x = Math.round(x); y = Math.round(y);
  if (ctx.hair > 1) { // (a texel thick, the corners closed: two thick from 2.75 texels a unit, as the finer font's strokes)
    const g = ctx.hair, t = g >= 2.75 ? 2 : 1, len = Math.round(3 * g);
    ctx.fillStyle = css(c, a);
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const X = dx < 0 ? Math.round((x - s) * g) : Math.round((x + s + 1) * g), Y = dy < 0 ? Math.round((y - s) * g) : Math.round((y + s + 1) * g);
      ctx.fillRect((dx < 0 ? X : X - len) / g, (dy < 0 ? Y : Y - t) / g, len / g, t / g);
      ctx.fillRect((dx < 0 ? X : X - t) / g, (dy < 0 ? Y : Y - len) / g, t / g, len / g);
    }
    return;
  }
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    rect(ctx, c, x + dx * s - (dx > 0 ? 2 : 0), y + dy * s, 3, 1, a);
    rect(ctx, c, x + dx * s, y + dy * s - (dy > 0 ? 2 : 0), 1, 3, a);
  }
}
export function rimArrow(ctx, a, c, label) {
  const cx = W / 2, cy = H / 2, rx = W / 2 - 14, ry = H / 2 - 14;
  const x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
  const tip = [x + Math.cos(a) * 5, y + Math.sin(a) * 5];
  line(ctx, c, x + Math.cos(a + 2.5) * 4, y + Math.sin(a + 2.5) * 4, tip[0], tip[1]);
  line(ctx, c, x + Math.cos(a - 2.5) * 4, y + Math.sin(a - 2.5) * 4, tip[0], tip[1]);
  if (label) text(ctx, label, Math.max(2, Math.min(W - textWidth(label) - 2, x - textWidth(label) / 2)), y + (Math.sin(a) > 0 ? -9 : 5), c, 0.8);
}

/**
 * Lines at every 10° of pitch, and the horizon, relative to the ground below:
 * drawn where those directions are, so they tilt as you roll and slide as you
 * climb or dive. Below the horizon, dashed. Your nose's pitch beside them.
 */
/**
 * The compass near a world: a heading tape along the top of the view, as Elite's. The nose's heading over the ground
 * (0 north, toward the world's north pole; 90 east), its ticks every 5 degrees, the quarters lettered, the rest
 * numbered every 30, a caret over the middle and the heading itself under it.
 */
export function compass(ctx, hz, nose, y = 4, wp = null, at = W / 2) {
  const up = hz.up, ax = hz.body.axis;
  let north = v3.sub(ax, v3.mul(up, v3.dot(ax, up)));
  if (v3.len(north) < 1e-6) return; // (right over a pole: no north to point to)
  north = v3.norm(north);
  const east = v3.cross(north, up);
  let fwd = v3.sub(nose.f, v3.mul(up, v3.dot(nose.f, up)));
  if (v3.len(fwd) < 1e-3) fwd = v3.sub(nose.u, v3.mul(up, v3.dot(nose.u, up))); // (nose straight up or down: by the ship's top)
  const hd = ((Math.atan2(v3.dot(fwd, east), v3.dot(fwd, north)) * 180) / Math.PI + 360) % 360;
  const cx = Math.round(at), half = 60, span = 50; // (60 px each way shows 50 degrees each way)
  rect(ctx, [0, 0, 0], cx - half - 2, y - 1, half * 2 + 5, 12, 0.3);
  for (let d = Math.ceil((hd - span) / 5) * 5; d <= hd + span; d += 5) {
    const x = Math.round(cx + ((d - hd) / span) * half), dd = ((d % 360) + 360) % 360, major = dd % 30 === 0;
    const a = 1 - Math.abs(d - hd) / span * 0.6;
    rect(ctx, AMBER, x, y, 1, major ? 4 : 2, 0.75 * a);
    if (major) { const lab = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[dd] ?? String(dd / 10).padStart(2, '0'); text(ctx, lab, x - Math.floor(textWidth(lab) / 2), y + 5, AMBER, 0.85 * a); }
  }
  // the waypoint's bearing (src/flight/waypoint.js): a lit diamond on the tape, or an arrow at its end when it is off the tape
  if (wp != null && Number.isFinite(wp)) {
    const df = ((wp - hd + 540) % 360) - 180, on = Math.abs(df) <= span, X = Math.round(cx + Math.max(-span, Math.min(span, df)) / span * half), WC = [255, 214, 90];
    rect(ctx, [0, 0, 0], X - 3, y - 1, 7, 7, 0.45);
    for (const [dx, dy] of [[0, 0], [-1, 1], [1, 1], [-2, 2], [2, 2], [-1, 3], [1, 3], [0, 4]]) px(ctx, WC, X + dx, y - 1 + dy, on ? 1 : 0.8);
    if (!on) rect(ctx, WC, X + (df > 0 ? 3 : -4), y + 1, 1, 3, 0.9);
  }
  rect(ctx, [255, 255, 255], cx, y - 1, 1, 5, 0.9);
  const hs = String(Math.round(hd) % 360).padStart(3, '0');
  box(ctx, cx - Math.ceil(textWidth(hs) / 2) - 2, y + 12, textWidth(hs) + 4, 8);
  text(ctx, hs, cx - Math.floor(textWidth(hs) / 2), y + 13, [255, 255, 255], 0.95);
}
/**
 * Where you are over a world, under the compass's heading box: "12.345°N 101.230°W" (src/flight/geo.js coordsAt; o.coords is
 * its answer for the craft's own place), on the HUD's dark backing, centered. y the compass tape's top (4 by default): the
 * heading box ends 20 under it. Returns the line's bottom, for what hangs under it (the glide's readout).
 */
/** The target's distance as its tag says it: the way over the ground to a waypoint (and its bearing) when near its world, else the straight way. */
export const tagDist = (tg, d) => (tg.surf ? `${fmtGround(tg.surf.d)} ${String(Math.round(tg.surf.bearing ?? 0) % 360).padStart(3, '0')}` : fmtDist(d));
export function coordsLine(ctx, K, y = 4, at = W / 2) {
  if (!K || !K.text) return y + 20;
  const s = K.text, w = textWidth(s) + 6, x = Math.round(at - w / 2), top = y + 22;
  box(ctx, x, top, w, 9);
  text(ctx, s, x + 3, top + 2, AMBER, 0.95);
  return top + 9;
}
/**
 * The compass marks along the pitch ladder's horizon line: for each heading within 45 degrees of the nose's, every 5
 * degrees, { deg (the heading), ph (its angle along the horizon as the ladder's `at` takes it: + toward `side`), tall
 * (the tick's height, rad), label (N/E/S/W at the quarters, the number every 30, else none), quarter }. fwd and side are
 * the ladder's level forward and its side (cross(up, fwd)). None right over a pole (no north). Pure.
 */
/**
 * The ladder's heading frame: { hd (the level nose's heading, degrees), sgn (+1 if `side` is a quarter turn east of the
 * nose, else -1) }, so heading deg lies at the ladder's angle sgn * (deg - hd) along the horizon; null right over a pole.
 */
export function headingFrame(hz, fwd, side) {
  const up = hz.up, ax = hz.body && hz.body.axis;
  if (!ax) return null;
  let north = v3.sub(ax, v3.mul(up, v3.dot(ax, up)));
  if (v3.len(north) < 1e-6) return null;
  north = v3.norm(north);
  const east = v3.cross(north, up), hd = (Math.atan2(v3.dot(fwd, east), v3.dot(fwd, north)) * 180) / Math.PI;
  const sideHd = (Math.atan2(v3.dot(side, east), v3.dot(side, north)) * 180) / Math.PI;
  return { hd, sgn: Math.sin(((sideHd - hd) * Math.PI) / 180) >= 0 ? 1 : -1 }; // (side is a quarter turn from fwd: which way)
}
/** A heading's angle along the ladder's horizon (rad, as `at` takes it), from headingFrame's answer. */
export const headingPh = (F, deg) => (F.sgn * (((((deg - F.hd) % 360) + 540) % 360) - 180) * Math.PI) / 180;
export function horizonMarks(hz, fwd, side) {
  const F = headingFrame(hz, fwd, side);
  if (!F) return [];
  const hd = F.hd, sgn = F.sgn;
  const out = [], Q = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
  for (let deg = 0; deg < 360; deg += 5) {
    const rel = ((((deg - hd) % 360) + 540) % 360) - 180;
    if (Math.abs(rel) > 45 || Math.abs(rel) < 4) continue; // (clear of the reticle in the middle)
    const quarter = deg in Q, label = quarter ? Q[deg] : deg % 30 === 0 ? String(deg) : null;
    out.push({ deg, ph: (sgn * rel * Math.PI) / 180, tall: deg % 10 === 0 ? 0.018 : 0.009, label, quarter });
  }
  return out;
}
export const PITCH_GAP = 58; // (clear of the rungs and their numbers)
/**
 * Where the two pitch markers go (owner, 2026-12-28: they ride the ladder): on the rung through the nose, N its point on
 * the screen and d ([dx, dy], unit) the way along that rung there, PITCH_GAP out each way; s the pitch's text. Each:
 * { x, y, w (its backing box, upright, beyond the arrow), tip ([x, y]: the arrow's point), u ([x, y]: outward along the
 * rung; the arrow points back along -u, at the nose) }. Pure.
 */
export function pitchMarkers(N, d, s) {
  const w = textWidth(s) + 4, out = [];
  for (const sgn of [-1, 1]) {
    const u = [d[0] * sgn, d[1] * sgn], tip = [N[0] + u[0] * PITCH_GAP, N[1] + u[1] * PITCH_GAP];
    const hx = Math.abs(u[0]) * (w / 2) + Math.abs(u[1]) * 4.5 + 1, c = [tip[0] + u[0] * (4 + hx), tip[1] + u[1] * (4 + hx)];
    out.push({ x: Math.round(c[0] - w / 2), y: Math.round(c[1] - 4.5), w, tip, u });
  }
  return out;
}
/**
 * The world's grid in the sky (owner, 2026-12-28; src/flight/planet-grid.js): from the air the latitude and longitude projected up onto a
 * dome over you, your own crossing straight overhead, fading out before the horizon; over a gas giant its cloud tops' grid from above its
 * air. hz: the ladder's { body, alt (km over the ground) }; foot: the screen's y the lines fade out above (the dashboard's top). Under the ladder's rungs, fainter than they are; a cross and the pole's letter at a pole.
 */
export function gridSky(ctx, cam, hz, foot = H) {
  const b = hz && hz.body;
  if (!b || !b.basis || !gridOn()) return;
  const h = hz.alt ?? v3.len(v3.sub(cam.p, b.c)) - b.R, sh = skyShares(b, h);
  const proj = (P) => {
    const d = v3.sub(P, cam.p), z = v3.dot(d, cam.f);
    if (z < 0.02 * v3.len(d)) return null;
    const x = W / 2 + (FOCAL * UK * v3.dot(d, cam.r)) / z, y = H / 2 - (FOCAL * UK * v3.dot(d, cam.u)) / z;
    return x > -W && x < 2 * W && y > -H && y < 2 * H ? [x, y] : null;
  };
  const look = { f: cam.f, cos: Math.cos(Math.min(1.45, Math.atan(Math.hypot(W / 2, H / 2) / (FOCAL * UK)) + 0.35)) }; // (the view's corner and 20 degrees more)
  // (inside a giant's air the dome is quiet, planet-grid.js giantAirShare: fewer, shorter, fainter lines, and these faded out toward the middle of
  // the screen, gone by GRID_AIR_EDGE of the way to its edges, so none runs across the HUD's panels round them)
  const air = giantAirShare(b, h), ke = (x, y) => clamp01((GRID_AIR_EDGE[1] - Math.hypot((x - W / 2) / (W / 2), (y - H / 2) / (H / 2))) / (GRID_AIR_EDGE[1] - GRID_AIR_EDGE[0]));
  const edge = air > 0 ? (x0, y0, x1, y1) => 1 - air + air * Math.min(ke(x0, y0), ke(x1, y1)) : () => 1;
  for (const [mode, k] of [['dome', sh.dome], ['ball', sh.ball]]) {
    if (!(k > 0.02)) continue;
    const G = skyGrid(b, cam.p, h, proj, mode, k, FOCAL, look, air);
    // (faded out above the dashboard's top, foot, so no line runs over the instruments)
    const kf = (y) => Math.max(0, Math.min(1, (foot - y) / (H * 0.1)));
    for (const s of G.segs) {
      if ((s.x0 < 0 && s.x1 < 0) || (s.x0 >= W && s.x1 >= W) || (s.y0 < 0 && s.y1 < 0) || (s.y0 >= foot && s.y1 >= foot)) continue; // (wholly off the screen, or under the foot)
      const a = s.a * kf(Math.max(s.y0, s.y1)) * edge(s.x0, s.y0, s.x1, s.y1);
      if (a > 0.01) line(ctx, GRID_COLORS[s.kind], s.x0, s.y0, s.x1, s.y1, a);
    }
    for (const p of G.poles) {
      const c = GRID_COLORS.pole;
      if (kf(p.y + 4) < 0.5 || edge(p.x - 6, p.y - 6, p.x + 12, p.y + 6) < 0.5) continue;
      line(ctx, c, p.x - 4, p.y, p.x + 4, p.y, p.a); line(ctx, c, p.x, p.y - 4, p.x, p.y + 4, p.a);
      if (p.x > 4 && p.x < W - 12 && p.y > 4 && p.y < H - 8) text(ctx, p.label, Math.round(p.x) + 6, Math.round(p.y) - 3, c, Math.min(1, p.a * 1.4));
    }
  }
}
export function ladder(ctx, cam, hz, nose, aim = null) {
  const up = hz.up, ax = aim ? aim.x : W / 2, ay = aim ? aim.y : H / 2;
  // (round the nose's heading, not the camera's: from behind the ship, the camera looks down at it)
  let fwd = v3.sub(nose.f, v3.mul(up, v3.dot(nose.f, up)));
  if (v3.len(fwd) < 1e-3) fwd = v3.sub(cam.u, v3.mul(up, v3.dot(cam.u, up)));
  fwd = v3.norm(fwd);
  const side = v3.norm(v3.cross(up, fwd));
  const at = (th, ph) => {
    const h = v3.add(v3.mul(fwd, Math.cos(ph)), v3.mul(side, Math.sin(ph))), d = v3.add(v3.mul(h, Math.cos(th)), v3.mul(up, Math.sin(th)));
    const z = v3.dot(d, cam.f);
    if (z < 0.05) return null;
    return [W / 2 + (FOCAL * UK * v3.dot(d, cam.r)) / z, H / 2 - (FOCAL * UK * v3.dot(d, cam.u)) / z];
  };
  const col = [150, 240, 190];
  // faded toward the edges of the view, as the gravity drive ticks are: full in the middle third, gone near the rim
  const fadeAt = (x, y) => clamp01((0.88 - Math.hypot((x - ax) / (W / 2), (y - ay) / (H / 2))) / 0.55);
  const fline = (p, q, a, c = col) => {
    const n = 6;
    for (let i = 0; i < n; i++) {
      const x0 = p[0] + ((q[0] - p[0]) * i) / n, y0 = p[1] + ((q[1] - p[1]) * i) / n, x1 = p[0] + ((q[0] - p[0]) * (i + 1)) / n, y1 = p[1] + ((q[1] - p[1]) * (i + 1)) / n;
      const k = fadeAt((x0 + x1) / 2, (y0 + y1) / 2);
      if (k > 0.02) line(ctx, c, x0, y0, x1, y1, a * k);
    }
  };
  for (let deg = -80; deg <= 80; deg += 10) {
    const th = (deg * Math.PI) / 180, horizon = deg === 0;
    const inner = horizon ? 0.06 : 0.05, outer = horizon ? 0.42 : 0.16;
    for (const sgn of [-1, 1]) {
      const a = at(th, sgn * inner), b = at(th, sgn * outer);
      if (!a || !b) continue;
      if (deg < 0) { for (let k = 0; k < 4; k += 2) { const p = at(th, sgn * (inner + ((outer - inner) * k) / 4)), q = at(th, sgn * (inner + ((outer - inner) * (k + 1)) / 4)); if (p && q) fline(p, q, 0.45); } }
      else fline(a, b, horizon ? 0.6 : 0.4);
      // a tick toward the horizon at each end, and the number
      if (!horizon) { const tk = at(th - Math.sign(deg) * 0.025, sgn * outer), kb = fadeAt(b[0], b[1]); if (tk && kb > 0.02) line(ctx, col, b[0], b[1], tk[0], tk[1], 0.4 * kb); if (sgn > 0 && kb > 0.05 && b[0] > 20 && b[0] < W - 20 && b[1] > 4 && b[1] < H - 8) { const lab = String(deg), lx = b[0] < a[0] ? b[0] - 3 - textWidth(lab) : b[0] + 3; text(ctx, lab, lx, b[1] - 2, col, 0.55 * kb); } } // (the number outside the rung's end, whichever side of the view that end is)
    }
  }
  // the compass on the horizon line (owner, 2026-12-28): a tick every 5 degrees of heading, taller every 10, the quarters
  // lettered and every 30 numbered over it, sliding along the horizon as you turn (clear of the reticle in the middle)
  // (the ladder's own meridians, latitudes and UP/DOWN crosses gave way to the world's real grid, gridSky: owner, 2026-12-28)
  for (const m of horizonMarks(hz, fwd, side)) {
    const p = at(0, m.ph), q = at(m.tall, m.ph), kb = p ? fadeAt(p[0], p[1]) : 0;
    if (!p || !q || kb < 0.02) continue;
    line(ctx, col, p[0], p[1], q[0], q[1], 0.5 * kb);
    if (m.label && kb > 0.05 && q[0] > 4 && q[0] < W - 12 && q[1] > 10 && q[1] < H - 4) text(ctx, m.label, Math.round(q[0] - textWidth(m.label) / 2), Math.round(q[1]) - 7, col, (m.quarter ? 0.8 : 0.55) * kb);
  }
  // gliding: the band the nose is kept in, its two limits across it, longer and bolder than the rungs, joined down either
  // side, so you see how far you can pull up before the glide breaks (red and flashing once you're past it)
  const G = hz.glide;
  if (G) {
    const past = G.breakIn != null, bc = past ? [255, 110, 90] : [140, 190, 255], lit = !past || Math.sin(performance.now() / 90) > -0.2;
    const top = (-G.band[0] * Math.PI) / 180, bottom = (-G.band[1] * Math.PI) / 180, W1 = 0.3;
    for (const [th, lab] of [[top, `LIMIT ${G.band[0]}`], [bottom, `STEEPEST ${G.band[1]}`]]) {
      for (const sgn of [-1, 1]) {
        const a = at(th, sgn * 0.02), b = at(th, sgn * W1);
        if (!a || !b) continue;
        if (lit) { fline(a, b, 0.95, bc); fline([a[0], a[1] + 1], [b[0], b[1] + 1], 0.5, bc); }
        // a tick into the band at each end, and the label at the end the rungs have their numbers
        const tk = at(th + (th === top ? -0.04 : 0.04), sgn * W1), kb = fadeAt(b[0], b[1]);
        if (tk && kb > 0.02) line(ctx, bc, b[0], b[1], tk[0], tk[1], 0.8 * kb);
        if (sgn > 0 && kb > 0.05 && Math.abs(b[1] - ay) > 12 && b[0] > 4 && b[0] < W - 50 && b[1] > 12 && b[1] < H - 8) text(ctx, lab, b[0] + 3, b[1] + (th === top ? -8 : 3), bc, 0.85 * kb); // (outside the band; not while the nose is on that limit, where the readout by the reticle says so)
      }
    }
    // the band's sides, dotted, every 5 degrees down from its limit to its steepest
    for (const sgn of [-1, 1]) for (let d = G.band[0]; d < G.band[1]; d += 5) {
      const p = at((-d * Math.PI) / 180, sgn * W1), q = at((-Math.min(G.band[1], d + 2.5) * Math.PI) / 180, sgn * W1);
      if (p && q) fline(p, q, 0.6, bc);
    }
  }
  // the nose's pitch over the ground (gliding, and how far it can come up before the band's limit)
  const pitch = Math.round((Math.asin(Math.max(-1, Math.min(1, v3.dot(nose.f, up)))) * 180) / Math.PI);
  const s = `${pitch > 0 ? '+' : ''}${pitch}°`.replace('°', '');
  // (owner, 2026-12-28: in place of one PITCH box, a marker either side of the reticle at the nose's level, each with
  // the pitch on a dark backing, so a rung's tick can't turn its minus into a plus, and a caret pointing in at the nose)
  // (they ride the rung through the nose: round the reticle as the ship rolls, the arrows turned along the rung, the
  // numbers kept upright)
  const thE = Math.asin(Math.max(-1, Math.min(1, v3.dot(nose.f, up)))), N = at(thE, 0), Np = at(thE, 0.05), Nm = at(thE, -0.05);
  if (N && Np && Nm) {
    let d = [Np[0] - Nm[0], Np[1] - Nm[1]];
    const dl = Math.hypot(d[0], d[1]);
    if (dl > 1e-6) {
      d = [d[0] / dl, d[1] / dl];
      for (const m of pitchMarkers(N, d, s)) {
        box(ctx, m.x, m.y, m.w, 9);
        text(ctx, s, m.x + 2, m.y + 2, col, 0.85);
        const pp = [-m.u[1], m.u[0]];
        for (let k = -2.5; k <= 2.5; k += 0.5) line(ctx, col, m.tip[0], m.tip[1], m.tip[0] + m.u[0] * 3 + pp[0] * k, m.tip[1] + m.u[1] * 3 + pp[1] * k, 0.85);
      }
    }
  }
  // (the room left before the limit, not an order to pull up; on a dark backing so the band's lines and labels can't hide
  // it; across the reticle from the pitch, clear of the target's name)
  if (G) { const r = G.room >= 0 ? `${Math.round(G.room)} TO LIMIT` : 'PAST THE LIMIT', rx = Math.round(ax) - Math.round(textWidth(r) / 2), ry = Math.round(ay) + 12; box(ctx, rx - 2, ry - 1, textWidth(r) + 4, 8); text(ctx, r, rx, ry, G.room >= 0 ? [140, 190, 255] : [255, 110, 90], 0.8); }
}

/**
 * The glide's readout, under the compass at the top: where it's taking you and how far, and how high you are over
 * what it comes down to (the ground, or an aerostat's own level); and while the nose is past the band's limit, a
 * warning in the middle, as the star's is, with the time left before the glide breaks.
 */
export function glidePanel(ctx, G, t, y = 26, at = W / 2, warnY = null) {
  const s = G.site ? `GLIDE: ${G.name.toUpperCase().slice(0, 22)} ${fmtDist(G.d)} · ENDS ${fmtDist(G.endKm)} OUT` : `GLIDE: ${G.name.toUpperCase().slice(0, 22)} ${fmtDist(G.d)} · ${G.air ? `${fmtDist(Math.max(0, G.h))} ABOVE IT` : `ALT ${fmtDist(Math.max(0, G.h))}`}`;
  const w = textWidth(s) + 6, x = Math.round(at - w / 2);
  box(ctx, x, y, w, 9);
  text(ctx, s, x + 3, y + 2, BLUE);
  if (warnY != null && G.breakIn != null && Math.sin(t * 10) > -0.3) { // (the HUD says it in the message panel now: drawn here only where a caller asks)
    const s2 = `NOSE DOWN: THE GLIDE BREAKS IN ${G.breakIn.toFixed(1)} S`;
    box(ctx, at - textWidth(s2) / 2 - 3, warnY, textWidth(s2) + 6, 9);
    text(ctx, s2, at - textWidth(s2) / 2, warnY + 2, RED);
  }
}

/**
 * Altitude, on a log scale from 10 m: where you are, and the line above which
 * gravity drive will engage. g: { alt (km, over the world's sphere), min (km, over its sphere), shown (km: over the
 * ground under you, to your gear), body, star (by a star: the line where gravity drive drops you), warn }: drawn over the
 * ground, the gravity drive line moved to match.
 */
export function gauge(ctx, g, foot = null, x = W - 22, y0 = 44, warnX = W / 2, warnY = null) {
  const at = g.shown ?? g.alt, off = g.alt - at;
  const hgt = foot != null ? Math.max(18, Math.min(70, foot - 6 - y0)) : 70; // (foot: where something below it starts)
  // (by a star, its own scale round the drop line: a quarter of it up to twelve times it)
  const lo = g.star ? Math.log10(g.min * 0.25) : Math.log10(0.01), hi = g.star ? Math.log10(g.min * 12) : Math.log10(Math.max(g.min * 30, 50));
  const yOf = (km) => y0 + hgt - ((Math.log10(Math.max(10 ** lo, km)) - lo) / (hi - lo)) * hgt;
  box(ctx, x - 2, y0 - 2, 7, hgt + 4);
  // decades
  for (let e = Math.floor(lo); e <= hi; e++) { const y = yOf(10 ** e); if (y >= y0 && y <= y0 + hgt) rect(ctx, DIM, x - 1, y, 2, 1, 0.6); }
  // what gravity drive needs (by a star: where it drops you out, an emergency drop, the heat with it)
  // (gliding: where the glide ends, in its place)
  const glide = g.glideEnd != null, ys = yOf(Math.max(0.01, glide ? g.glideEnd : g.min - off)), lc = g.star ? RED : BLUE;
  rect(ctx, lc, x - 3, ys, 9, 1);
  text(ctx, g.star ? 'DROP' : glide ? 'END' : 'GC', x - (g.star ? 21 : glide ? 17 : 13), ys - 2, lc); // (GC: gravity cruise, the drive's name on screen since supercruise was renamed: persist/rename-drives.js)
  if (warnY != null && g.star && g.warn && Math.sin(performance.now() / 120) > -0.2) { const s2 = 'STAR CLOSE: PULL UP OR DROP'; box(ctx, warnX - textWidth(s2) / 2 - 3, warnY, textWidth(s2) + 6, 9); text(ctx, s2, warnX - textWidth(s2) / 2, warnY + 2, RED); } // (the message panel says it now: drawn here only where a caller gives warnY)
  // where you are
  const ya = Math.max(y0, Math.min(y0 + hgt, yOf(at))), ok = glide ? at > g.glideEnd : g.alt >= g.min;
  rect(ctx, ok ? GREEN : AMBER, x, ya, 3, y0 + hgt - ya, 0.5);
  rect(ctx, ok ? GREEN : AMBER, x - 2, ya, 7, 1);
  const lab = fmtAlt(at, g.body), ly = Math.abs(ya - ys) < 8 ? (ya <= ys ? ys - 9 : ys + 7) : ya - 2; // (clear of the line's own label)
  text(ctx, lab, x - textWidth(lab) - 4, ly, ok ? GREEN : AMBER, 0.8);
}

// ───────── the dashboard: a ship's instruments along the foot of the view, as a cockpit's console has them ─────────
export const DASH = [255, 140, 40]; // the instruments' frames, a ship's orange
const viewCache = new Map();
/**
 * A hologram of a thing as you see it: its polygons (in its own frame: x along its f, y along r, z along u) turned by
 * its axes in the world (b: { f, r, u }) and seen along the view (v: { f, r, u }: from you to it, your up its up), on a
 * w × h canvas: only the side of it turned toward you (holo.js). Cached by the turn, a few degrees at a time, so a
 * slowly turning station costs little.
 */
/** Where a point in a thing's own frame (q: along its f, r, u) shows in a view of it ([right, up]), turned by its axes b. */
export const holoPoint = (q, b, v) => { const X = (a) => v3.dot(a, v.r), Y = (a) => v3.dot(a, v.u); return [q[0] * X(b.f) + q[1] * X(b.r) + q[2] * X(b.u), q[0] * Y(b.f) + q[1] * Y(b.r) + q[2] * Y(b.u)]; };
export function holoView(key, polys, b, v, w, h, col, g = 1) {
  const ax = (a) => [v3.dot(a, v.r), v3.dot(a, v.u), v3.dot(a, v.f)], F = ax(b.f), R = ax(b.r), U = ax(b.u);
  const k = `${key}:${w}:${h}:${g}:${col.join(',')}:${[...F, ...R, ...U].map((x) => Math.round(x * 24)).join(',')}`;
  let cv = viewCache.get(k);
  if (cv) return cv;
  const tw = Math.round(w * g), th = Math.round(h * g), got = holoRaster(polys, b, v, tw, th, col); // (at the layer's own texels)
  cv = pixelsCanvas(got.data, tw, th);
  cv.uw = tw / g; cv.uh = th / g; // (its size in UI units)
  cv.holo = { sc: got.sc / g, F: got.F, R: got.R, U: got.U }; // (how it's drawn: for what's drawn round it, the shield, in step)
  viewCache.set(k, cv);
  if (viewCache.size > 90) viewCache.delete(viewCache.keys().next().value);
  return cv;
}
/** RGBA pixels on a canvas of their own. */
function pixelsCanvas(data, w, h) {
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  cv.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
  return cv;
}
// ───────── your ship's hologram: seen from behind and above, tipped by its turning; its shield round it ─────────
const vbasis = (f, u) => { f = v3.norm(f); const r = v3.norm(v3.cross(f, u)); return { f, r, u: v3.cross(r, f) }; }; // (as craft.js's ortho: right-handed)
/**
 * A view in a hull's own frame (x along its f, y to starboard along its r, z up). That frame is the mirror of the
 * flight's right-handed one (its f × r = -u, where the world's view takes right = f × u), so a cross product taken in
 * it comes out mirrored: the view's right is the opposite of vbasis's, +y the way the starboard is.
 */
const hullBasis = (f, u) => { const b = vbasis(f, u); return { f: b.f, r: v3.mul(b.r, -1), u: b.u }; };
/** The view of your own hull, in its own frame: from behind it, a little to port and above (its starboard on the right). */
export const OWN_VIEW = hullBasis([0.85, 0.42, -0.42], [0, 0, 1]);
const turnAbout = (v, a, ang) => { const c = Math.cos(ang), s = Math.sin(ang), d = v3.dot(a, v), x = v3.cross(a, v); return v3.add(v3.add(v3.mul(v, c), v3.mul(x, s)), v3.mul(a, d * (1 - c))); };
/**
 * Your hull's axes (in its own frame) as the hologram tips them: its turning (rot: pitch, yaw, roll, as craft.js turns
 * them; rates: the most it turns) leans it the way it's going, and it levels out as the turn ends.
 */
export function ownTilt(rot = [0, 0, 0], rates = [1, 1, 1]) {
  const k = (i, m) => Math.max(-1, Math.min(1, (rot[i] || 0) / (rates[i] || 1))) * m;
  let f = [1, 0, 0], r = [0, 1, 0], u = [0, 0, 1];
  const by = (axis, a) => { f = turnAbout(f, axis, a); r = turnAbout(r, axis, a); u = turnAbout(u, axis, a); };
  by([0, 1, 0], -k(0, 0.55)); // pitch: about its right (nose up, the way craft.js turns it)
  by([0, 0, 1], k(1, 0.5)); // yaw: about its up
  by(f, -k(2, 0.65)); // roll: about its nose, as it is now
  return { f, r, u };
}
/**
 * The shield's three rings, inner to outer, each how lit (0..1): the outer one fades first as the shield's depleted, a
 * third of it each, gradually, then the middle, then the inner; recovering, they fill again the other way.
 */
export const shieldRings = (shield) => [0, 1, 2].map((k) => clamp01(clamp01(shield) * 3 - k));
const shellOf = new Map();
/** The shield's shape round a hull: an ellipsoid a little bigger than it, along its f, r, u (the mesh's own units). */
function shieldShell(id, polys) {
  let s = shellOf.get(id);
  if (s) return s;
  let x = 1, y = 1, z = 1;
  for (const P of polys) for (const q of P) { x = Math.max(x, Math.abs(q[0])); y = Math.max(y, Math.abs(q[1])); z = Math.max(z, Math.abs(q[2])); }
  s = [x * 1.3, y * 1.4, Math.max(z * 2.2, y * 0.8)];
  shellOf.set(id, s);
  return s;
}
/** The shell's rings and meridians, unit directions (drawShield's grid: the same every call, made once; docs/engine/cpu-frame.md). */
const SHIELD_GRID = (() => {
  const grid = [];
  for (const ph of [0.35, 0.7, 1.05, 1.4, 1.75, 2.1, 2.45, 2.8]) for (let i = 0; i < 40; i++) { const th = (i / 40) * Math.PI * 2; grid.push([Math.cos(ph), Math.sin(ph) * Math.cos(th), Math.sin(ph) * Math.sin(th)]); }
  for (let m = 0; m < 10; m++) { const th = (m / 10) * Math.PI * 2; for (let i = 1; i < 28; i++) { const ph = (i / 28) * Math.PI; grid.push([Math.cos(ph), Math.sin(ph) * Math.cos(th), Math.sin(ph) * Math.sin(th)]); } }
  return grid;
})();
/**
 * Where the shield's being struck, as a hologram round the hull (drawn at ox, oy with the hull's projection P =
 * cv.holo): the patch of the shell each hit lit, and ripples spreading out over it from the spot, ring after ring,
 * like drops on still water (red on the hull once the shield's down). How strong the shield is, the three rings tell
 * (shieldRings). hits: [{ age (s), dir (its own frame), shield }].
 */
function drawShield(ctx, ox, oy, w, h, P, shell, b, strength, hits, t, V = OWN_VIEW) {
  const [ax, ay, az] = shell;
  // a point on the shell (own frame) to the screen, and how near it is to you (-1 the far side .. 1 the near)
  const toS = (q) => {
    const x = q[0] * b.f[0] + q[1] * b.r[0] + q[2] * b.u[0], y = q[0] * b.f[1] + q[1] * b.r[1] + q[2] * b.u[1], z = q[0] * b.f[2] + q[1] * b.r[2] + q[2] * b.u[2];
    const X = x * V.r[0] + y * V.r[1] + z * V.r[2], Y = x * V.u[0] + y * V.u[1] + z * V.u[2], D = x * V.f[0] + y * V.f[1] + z * V.f[2];
    return [ox + w / 2 + X * P.sc, oy + h / 2 - Y * P.sc, -D / Math.max(ax, ay, az)];
  };
  const onShell = (d) => { const s = 1 / Math.hypot(d[0] / ax, d[1] / ay, d[2] / az); return [d[0] * s, d[1] * s, d[2] * s]; };
  // the bubble shows only where you're being fired on: round each hit, the patch of shell it struck lights up (in its
  // rings and meridians, fading with the distance from the spot and as the hit ages), and the ripples spread from it
  const grid = SHIELD_GRID;
  for (const hit of hits || []) {
    if (hit.age > 1.6) continue;
    const d = v3.norm(hit.dir), col = hit.shield ? [170, 225, 255] : [255, 120, 90], fade = 1 - hit.age / 1.6;
    for (const g of grid) {
      const ang = Math.acos(Math.max(-1, Math.min(1, g[0] * d[0] + g[1] * d[1] + g[2] * d[2])));
      if (ang > 1.15) continue;
      const q = toS([g[0] * ax, g[1] * ay, g[2] * az]);
      px(ctx, col, q[0], q[1], Math.min(1, 1.35 * fade * (1 - ang / 1.15) * (0.55 + 0.45 * Math.max(0, q[2] * 0.5 + 0.5))));
    }
  }
  for (const hit of hits || []) {
    if (hit.age > 1.6) continue;
    const d = v3.norm(hit.dir), e1 = v3.norm(v3.cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), e2 = v3.cross(d, e1), col = hit.shield ? [225, 248, 255] : [255, 110, 80];
    // the flash where it struck
    if (hit.age < 0.25) { const q = toS(onShell(d)); ctx.globalCompositeOperation = 'lighter'; disc(ctx, col, q[0], q[1], 4.5, 1 - hit.age / 0.25); ctx.globalCompositeOperation = 'source-over'; }
    // the ripples: rings spreading over the shell from the spot, each a little behind the last, fading as they go;
    // bold: closely dotted, the first two a pixel thicker outward, bright even on the far side
    for (let k = 0; k < 4; k++) {
      const a = hit.age - k * 0.2;
      if (a <= 0) continue;
      const rho = a * 1.5, fade = (1 - hit.age / 1.6) * (1 - k * 0.22);
      if (rho > Math.PI * 0.8 || fade <= 0) continue;
      for (let i = 0; i < 64; i++) {
        const th = (i / 64) * Math.PI * 2, dir = v3.add(v3.mul(d, Math.cos(rho)), v3.mul(v3.add(v3.mul(e1, Math.cos(th)), v3.mul(e2, Math.sin(th))), Math.sin(rho)));
        const q = toS(onShell(dir));
        const al = Math.min(1, fade * (0.75 + 0.35 * Math.max(0, q[2] * 0.5 + 0.5)) * (0.85 + 0.15 * Math.sin(t * 20 + i)));
        px(ctx, col, q[0], q[1], al);
        if (k < 2) { const sx = q[0] > ox + w / 2 ? 1 : -1, sy = q[1] > oy + h / 2 ? 1 : -1; px(ctx, col, q[0] + sx, q[1], al * 0.6); px(ctx, col, q[0], q[1] + sy, al * 0.45); }
      }
    }
  }
}
/** Where the target panel has room for a big hologram, as big as your ship's (the words beside it still fitting). */
export const targetBig = () => W / 2 - 36 - 24 - 9 - 75 >= 60;
/**
 * A world's (or a star's) hologram: the half of its ball facing you, north up, its surface faint in the hologram's color
 * under its lines of latitude and longitude (holo.js holoGlobe), from its painted surface (src: a canvas, 2r + 1
 * square) and how it's seen (G: { b: its axis, basis and spin, cam: the view }). Cached against the surface it was made from.
 */
const globes = new WeakMap();
function globeCanvas(src, G, key, col) {
  const k = `${key}:${col.join(',')}`, got = globes.get(src);
  if (got && got.key === k) return got.cv;
  const n = src.width, sd = src.getContext('2d').getImageData(0, 0, n, n).data;
  const cv = pixelsCanvas(holoGlobe(sd, G.b, G.cam, (n - 1) / 2, col), n, n);
  globes.set(src, { cv, key: k });
  return cv;
}
/**
 * Where a direction lies on the compass ball, as seen from its middle (the ship): d (a unit vector in the world) in the
 * nose's frame, { x: right, y: up (both -1..1: the orthographic projection of the point on the sphere), z: ahead }.
 * Dead ahead is the middle, 90 degrees off the rim, dead behind the middle again (z < 0, the far hemisphere): nothing is
 * pushed out to the rim.
 */
export function compassPoint(d, nose) {
  const n = v3.len(d) || 1;
  return { x: v3.dot(d, nose.r) / n, y: v3.dot(d, nose.u) / n, z: v3.dot(d, nose.f) / n };
}
/**
 * The compass's marker, at R from the middle (cx, cy): where compassPoint puts the target. A solid square on the near
 * hemisphere (with a bright dot in it where `dot` is a color), a hollow ring behind. d: the unit vector to the target. Ry: the vertical radius when the
 * sphere is seen as an ellipse (the VISOR's oval; default R); al: its alpha. Returns compassPoint's answer.
 */
export function compassMark(ctx, cx, cy, R, d, nose, col, dot = null, Ry = R, al = 1) {
  const p = compassPoint(d, nose), qx = Math.round(cx + p.x * R), qy = Math.round(cy - p.y * Ry);
  if (p.z > 0) { rect(ctx, col, qx - 1, qy - 1, 3, 3, al); if (dot) px(ctx, dot, qx, qy, al); }
  else for (const [ox, oy] of [[-1, -2], [0, -2], [1, -2], [-1, 2], [0, 2], [1, 2], [-2, -1], [-2, 0], [-2, 1], [2, -1], [2, 0], [2, 1]]) px(ctx, col, qx + ox, qy + oy, al);
  return p;
}
/** A simple wireframe for what a target is (no hull to show): a station's drum, a world's ball, a star, a box. */
function targetGlyph(ctx, kind, x, y, r, t, col, ping = null) {
  const a = t * 0.6;
  if (kind === 'station') {
    // an octagonal drum, turning
    for (const dz of [-0.45, 0.45]) { let pv = null; for (let k = 0; k <= 8; k++) { const q = a + (k / 8) * Math.PI * 2, P = [x + Math.cos(q) * r * 0.9, y + dz * r + Math.sin(q) * r * 0.3]; if (pv) line(ctx, col, pv[0], pv[1], P[0], P[1], 0.7); pv = P; } }
    for (let k = 0; k < 8; k += 2) { const q = a + (k / 8) * Math.PI * 2; line(ctx, col, x + Math.cos(q) * r * 0.9, y - 0.45 * r + Math.sin(q) * r * 0.3, x + Math.cos(q) * r * 0.9, y + 0.45 * r + Math.sin(q) * r * 0.3, 0.5); }
    return;
  }
  if (kind === 'star' || kind === 'planet' || kind === 'moon') {
    // a ball: its outline, its equator, a meridian turning
    for (let k = 0; k < 40; k++) { const q = (k / 40) * Math.PI * 2; px(ctx, col, x + Math.cos(q) * r, y + Math.sin(q) * r, 0.8); px(ctx, col, x + Math.cos(q) * r, y + Math.sin(q) * r * 0.3, 0.45); px(ctx, col, x + Math.cos(q) * r * Math.cos(a), y + Math.sin(q) * r, 0.45); }
    if (kind === 'star') for (let k = 0; k < 8; k++) { const q = (k / 8) * Math.PI * 2 + a * 0.3; line(ctx, col, x + Math.cos(q) * r * 1.15, y + Math.sin(q) * r * 1.15, x + Math.cos(q) * r * 1.45, y + Math.sin(q) * r * 1.45, 0.6); }
    return;
  }
  if (kind === 'base') { for (const [dx, w, h] of [[-0.6, 0.5, 0.6], [0, 0.6, 1], [0.6, 0.4, 0.5]]) { const X = x + dx * r, Y = y + r * 0.5; rect(ctx, col, Math.round(X - (w * r) / 2), Math.round(Y - h * r), Math.max(1, Math.round(w * r)), 1, 0.7); rect(ctx, col, Math.round(X - (w * r) / 2), Math.round(Y - h * r), 1, Math.round(h * r), 0.7); rect(ctx, col, Math.round(X + (w * r) / 2), Math.round(Y - h * r), 1, Math.round(h * r), 0.7); } rect(ctx, col, Math.round(x - r), Math.round(y + r * 0.5), Math.round(r * 2), 1, 0.8); return; }
  // anything else: a turning diamond
  const P = [0, 1, 2, 3].map((k) => [x + Math.cos(a + (k * Math.PI) / 2) * r * 0.8, y + Math.sin(a + (k * Math.PI) / 2) * r * 0.5]);
  for (let k = 0; k < 4; k++) line(ctx, col, P[k][0], P[k][1], P[(k + 1) % 4][0], P[(k + 1) % 4][1], 0.7);
  line(ctx, col, x, y - r * 0.8, x, y + r * 0.8, 0.4);
  // a beacon's ping (a signal that pings, ping { level, spread }: the DSCF Charon): a ring spreading from it and fading, once a cycle
  if (ping) {
    const k = r + 1 + ping.spread * 14;
    pixelEllipse(ctx, col, x, y, k, k * 0.6, Math.max(0, (1 - ping.spread) * ping.level * 0.85));
    px(ctx, [255, 235, 190], x, y, 0.25 + 0.75 * ping.level);
  }
}
/**
 * The safe speed range, as shares of the speed arc's scale ([lo, hi], 0..1.1; null when there's none): in gravitational cruise
 * with a target, the speeds (over the well's limit here) that would reach it in twelve seconds and in six; without
 * one, a brisk cruise; in normal space, the band a ship turns best in.
 */
export function speedZone(c, tg, W0) {
  if (c.mode === 'gravity') {
    const lim = Math.max(1e-6, c.scLim || c.sc || 1);
    let z = [0.6, 0.85];
    if (tg && tg.p) { const d = v3.len(v3.sub(tg.p, W0)); z = [Math.min(1, d / 12 / lim), Math.min(1, d / 6 / lim)]; }
    if (z[1] - z[0] < 0.05) z[0] = Math.max(0, z[1] - 0.05);
    return z;
  }
  if (c.mode === 'normal' && c.spec) return [0.5, 0.75];
  return null;
}
// ───────── the ship's status beside its hologram: the fuel, and three lights; the hull's meter under it ─────────
/** Whether the station's mass holds the drive (as craft.js refuses gravity drive): inside it, or within MASS_LOCK_KM of it; docked too. */
export function massLocked(c, scene, W0) {
  if (c.kind !== 'ship' || ['gravity', 'hyper', 'glide'].includes(c.mode)) return false;
  if (c.fr && c.fr.kind === 'station') return true;
  const st = scene && scene.station;
  return !!(st && W0 && v3.len(v3.sub(W0, st.c)) < MASS_LOCK_KM);
}
/** The status lights, top to bottom: { id, label, on }. locked: massLocked's answer. */
export const statusPips = (c, locked) => [
  { id: 'mass', label: 'MASS LOCKED', on: !!locked },
  { id: 'gear', label: 'LANDING GEAR', on: !!c.gear },
  { id: 'scoop', label: 'CARGO SCOOP', on: !!c.hatch },
];
/** A rate of fuel use (t an hour) as the gauge writes it: 0.00 T/H, 2.30 T/H, 23.0 T/H. */
export const fmtRate = (tph) => { const v = Math.max(0, tph || 0); return `${v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.round(v)} T/H`; };
/** The fuel gauge: how full the tank is (0..1), its color (red under a fifth), and the rate it's being used at, if known (use: t an hour). */
export function fuelGauge(c, use = null) {
  const k = clamp01(c.fuel ?? 1);
  return { k, col: k < 0.2 ? RED : [255, 170, 80], rate: use == null ? null : fmtRate(use) };
}
/** The hull's meter: how much of it there is (0..1), its color (green, amber under 60%, red under 30%), its percent. */
export function hullMeter(hull) {
  const k = clamp01(hull ?? 1);
  return { k, col: k < 0.3 ? RED : k < 0.6 ? AMBER : GREEN, label: `${Math.round(k * 100)}%` };
}
/** The status block's size: FUEL with its rate, its bar, and the three lights. */
export const STATUS_W = 54, STATUS_H = 32;
/**
 * Where the dashboard's right side goes on a layer Wd × Hd: the hologram (hx, hy, hw × hh: as big as there's room for,
 * 40 to 60 wide), its hull meter under it, and for a ship the status block (sx, sy; beside: to the hologram's right, as a
 * ship's console has it, or, where the layer is too narrow for that, up over the right of the dashboard). hx: where the
 * hologram starts, after the power distributor (the radar's middle + 96).
 */
export function dashRight(Wd = W, Hd = H, ship = true, hx = Math.round(Wd / 2) + 96) {
  const room = Wd - 2 - STATUS_W - 10 - hx; // (the hologram's rings reach 7 past it each side: the block starts 10 past it)
  const beside = ship && room >= 40;
  const hw = beside ? Math.min(60, room) : Wd - hx >= 90 ? 60 : 40, hh = Math.round(hw * 0.6), hy = Hd - 18 - hh;
  const L = { hx, hy, hw, hh, beside, fuelX: hx + hw + 10 };
  if (ship) Object.assign(L, beside ? { sx: hx + hw + 10, sy: Hd - 3 - STATUS_H } : { sx: Wd - 3 - STATUS_W, sy: hy - 14 - STATUS_H }); // (its backing 2 out round it)
  return L;
}
/** The fuel and the status lights, at x, y (STATUS_W × STATUS_H), on a dark backing 2 out round it (so they read over a bright deck). */
function statusBlock(ctx, x, y, c, use, locked) {
  const g = fuelGauge(c, use);
  box(ctx, x - 2, y - 2, STATUS_W + 4, STATUS_H + 4);
  text(ctx, 'FUEL', x, y, DIM);
  if (g.rate) text(ctx, g.rate, x + STATUS_W - textWidth(g.rate), y, DIM);
  // the tank: a bar, marked in quarters
  rect(ctx, DASH, x, y + 7, STATUS_W, 3, 0.2);
  rect(ctx, g.col, x, y + 7, Math.round(STATUS_W * g.k), 3, g.k < 0.2 && Math.sin(performance.now() / 160) < -0.3 ? 0.5 : 0.95);
  for (const q of [0.25, 0.5, 0.75]) rect(ctx, [20, 10, 0], x + Math.round(STATUS_W * q), y + 7, 1, 3, 0.6);
  // the lights: lit, a solid square and its name bright; off, an outline and its name dim
  statusPips(c, locked).forEach((p, i) => {
    const yy = y + 13 + i * 7;
    if (p.on) rect(ctx, [120, 225, 255], x, yy, 4, 5, 0.95);
    else frame(ctx, DASH, x, yy, 4, 5, 0.5);
    text(ctx, p.label, x + 6, yy, p.on ? [200, 235, 255] : DIM, p.on ? 1 : 0.8);
  });
}
/**
 * The hull's meter: a band round the foot of the hologram's shield (an ellipse of radii rx, ry about cx, cy), from about
 * eight o'clock under to four, lit from the left as far as the hull goes, its percent under its middle.
 */
function hullArc(ctx, cx, cy, rx, ry, hull) {
  const m = hullMeter(hull), a0 = Math.PI - 0.55, a1 = 0.55, G = ctx.hair > 1 ? ctx.hair : 1, n = Math.max(24, Math.round((a0 - a1) * (rx + ry) * 0.6 * G)), lit = m.k * n;
  const seen = new Set();
  // (two pixels thick all the way round: the ellipse, and one a pixel out from it)
  // (finer than a unit: two texels thick, from the ellipse outward)
  for (const d of [0, 1]) for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n, x = Math.round((cx + Math.cos(a) * (rx + d / G)) * G), y = Math.round((cy + Math.sin(a) * (ry + d / G)) * G), key = x * 16384 + y;
    if (seen.has(key)) continue;
    seen.add(key);
    const on = m.k > 0 && i <= lit;
    cell(ctx, on ? m.col : DASH, x / G, y / G, on ? 0.95 : 0.28);
  }
  // a cap at each end
  for (const a of [a0, a1]) rect(ctx, DIM, Math.round(cx + Math.cos(a) * (rx + 0.5)) + (a === a0 ? -1 : 1), Math.round(cy + Math.sin(a) * ry) - 1, 1, 4, 0.6);
  const blink = m.k < 0.15 && Math.sin(performance.now() / 140) < -0.2;
  text(ctx, m.label, Math.round(cx - textWidth(m.label) / 2), Math.round(cy + ry + 4), m.col, blink ? 0.45 : 1);
}
// ───────── the pad you're setting down on, in the radar's place ─────────
// (seen from a little to one side of it and above, its chevron toward the left, a true view of it, not a mirror: held still, your ship moving over it)
const PAD_VIEW = vbasis([0.279, -0.765, -0.581], [0, 0, 1]);
const padShips = new Map(), padExt = new Map();
/** Your hull as a hologram at a given scale (pixels a meter), turned by its axes in the pad's frame, seen as the pad is. */
function padShipCanvas(holo, b, s, col, g = 1) {
  let ext = padExt.get(holo.id);
  if (!ext) { ext = 1; for (const P of holo.polys) for (const q of P) ext = Math.max(ext, Math.hypot(q[0], q[1], q[2])); padExt.set(holo.id, ext); }
  s = Math.max(s, 7 / ext); // (never smaller than about 14 across, so how it's turned still shows on a big pad)
  const n = Math.max(3, Math.min(160 * g, Math.ceil(ext * s * g * 2) + 4)), ax = (a) => [v3.dot(a, PAD_VIEW.r), v3.dot(a, PAD_VIEW.u), v3.dot(a, PAD_VIEW.f)];
  const k = `${holo.id}:${n}:${g}:${s.toFixed(3)}:${col.join(',')}:${[...ax(b.f), ...ax(b.u)].map((x) => Math.round(x * 24)).join(',')}`;
  let cv = padShips.get(k);
  if (cv) return cv;
  cv = pixelsCanvas(holoRaster(holo.polys, b, PAD_VIEW, n, n, col, { sc: s * g }).data, n, n);
  cv.uw = cv.uh = n / g;
  padShips.set(k, cv);
  if (padShips.size > 60) padShips.delete(padShips.keys().next().value);
  return cv;
}
/** Where a ray from o at angle a (screen, y down) leaves a closed outline (screen points), or null. */
function rayOut(poly, o, a) {
  const dx = Math.cos(a), dy = -Math.sin(a);
  let best = null;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], ex = q[0] - p[0], ey = q[1] - p[1], den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((p[0] - o[0]) * ey - (p[1] - o[1]) * ex) / den, u = ((p[0] - o[0]) * dy - (p[1] - o[1]) * dx) / den;
    if (t > 0 && u >= 0 && u <= 1 && (best === null || t > best)) best = t;
  }
  return best === null ? null : [o[0] + dx * best, o[1] + dy * best];
}
/**
 * The pad you've been given (pv: padview.js padView) in the radar's place, as you close on it: the pad held still,
 * its outline, deck, middle and (a station's) the chevron toward the slot; your ship over it as a hologram, where it
 * is and turned as it is, live, its footprint dropped onto the deck (green once it lies right) on a stem from it; and
 * a word on what's left to do. Near the pad it's to scale; farther off, the distance is squeezed so you still show.
 * k: how far the radar has turned into it (0 the radar, 1 the pad), the radar's ring drawn out into the pad's outline.
 */
export function padScope(ctx, pv, holo, cx, cy, rx, ry, k, t) {
  const V = PAD_VIEW, e = k * k * (3 - 2 * k), P2 = (q) => [v3.dot(q, V.r), v3.dot(q, V.u)];
  const hl = pv.round || pv.len / 2, hw = pv.round || pv.wid / 2;
  const deck = pv.round ? Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * Math.PI * 2; return [Math.cos(a) * pv.round, Math.sin(a) * pv.round, 0]; }) : [[hl, -hw, 0], [hl, hw, 0], [-hl, hw, 0], [-hl, -hw, 0]];
  let ex = 1e-6, ey = 1e-6;
  for (const q of deck) { const a = P2(q); ex = Math.max(ex, Math.abs(a[0])); ey = Math.max(ey, Math.abs(a[1])); }
  const s = Math.min((rx * 0.8) / ex, (ry * 0.62) / ey), ox = cx, oy = cy + 4;
  const scr = (q) => { const a = P2(q); return [ox + a[0] * s, oy - a[1] * s]; };
  const outline = deck.map(scr);
  // the radar's ring drawn out into the pad's outline
  if (e < 1) {
    let prev = null, first = null;
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2, E = [cx + Math.cos(a) * rx, cy - Math.sin(a) * ry], Q = rayOut(outline, [ox, oy], a) || E;
      const M = [E[0] + (Q[0] - E[0]) * e, E[1] + (Q[1] - E[1]) * e];
      if (prev) line(ctx, DASH, prev[0], prev[1], M[0], M[1], 0.75); else first = M;
      prev = M;
    }
    if (e < 0.35) return;
  }
  const al = clamp01((e - 0.35) / 0.65);
  // the deck: faint, a few lines across it, its middle; its edge
  polyFill(ctx, [60, 30, 0], outline, 0.55 * al);
  if (!pv.round) for (const f of [-0.5, 0, 0.5]) { const a = scr([f * hl, -hw, 0]), b = scr([f * hl, hw, 0]); line(ctx, DASH, a[0], a[1], b[0], b[1], 0.18 * al); }
  { const a = scr([-hl * 0.12, 0, 0]), b = scr([hl * 0.12, 0, 0]), c2 = scr([0, -hw * 0.12, 0]), d2 = scr([0, hw * 0.12, 0]); line(ctx, DASH, a[0], a[1], b[0], b[1], 0.5 * al); line(ctx, DASH, c2[0], c2[1], d2[0], d2[1], 0.5 * al); }
  if (e >= 1) for (let i = 0; i < outline.length; i++) { const a = outline[i], b = outline[(i + 1) % outline.length]; line(ctx, DASH, a[0], a[1], b[0], b[1], 0.85); }
  // a station pad's chevron, toward the slot
  if (!pv.round && !pv.free) { const tip = scr([hl * 0.86, 0, 0]); for (const sg of [-1, 1]) { const arm = scr([hl * 0.62, sg * hw * 0.45, 0]); line(ctx, [230, 230, 220], arm[0], arm[1], tip[0], tip[1], 0.7 * al); } }
  // its number, at the near end
  { const lb = `${pv.size || ''}${pv.n}`, q = scr([-hl * 0.7, 0, 0]); text(ctx, lb, Math.round(q[0] - textWidth(lb) / 2), Math.round(q[1] - 3), DASH, 0.8 * al); }
  // your ship: the spot on the deck under it (to scale near the pad, squeezed beyond it so it still shows, and kept in
  // the radar's room, the footprint, stem and hull shifted with it), its footprint there, and the ship above it on a stem
  // (its height to scale close down, squeezed higher up so it rises the whole way out to where the view comes up)
  const R0 = Math.max(hl, hw) * 1.2, R1 = R0 * 0.5, dh = Math.hypot(pv.p[0], pv.p[1]), kq = dh > R0 ? (R0 + R1 * Math.log(1 + (dh - R0) / R1)) / dh : 1;
  const good = pv.aligned ? GREEN : AMBER, top = cy - ry + 1, bottom = cy + ry - 1, keep = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const g0 = scr([pv.p[0] * kq, pv.p[1] * kq, 0]), gx = keep(g0[0], cx - rx + 4, cx + rx - 4), gy = keep(g0[1], top + 4, bottom);
  const on = (q) => { const a = scr(q); return [a[0] + gx - g0[0], a[1] + gy - g0[1]]; };
  const fx = [Math.cos(pv.yaw), Math.sin(pv.yaw)], fy = [-fx[1], fx[0]], L = pv.box[0] / 2, Wd = pv.box[1] / 2, px0 = pv.p[0] * kq, py0 = pv.p[1] * kq;
  const foot = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => on([px0 + fx[0] * L * a + fy[0] * Wd * b, py0 + fx[1] * L * a + fy[1] * Wd * b, 0]));
  polyFill(ctx, good, foot, 0.22 * al);
  for (let i = 0; i < 4; i++) { const a = foot[i], b = foot[(i + 1) % 4]; line(ctx, good, a[0], a[1], b[0], b[1], 0.7 * al); }
  const upPx = s * V.u[2], room = Math.max(1, (gy - top) / upPx), Hk = Math.max(hl, hw) * 0.25, h0 = pv.p[2];
  const hv = h0 <= 0 ? h0 : Math.min(h0, (room * Math.log(1 + h0 / Hk)) / Math.log(1 + DOCK_TOL.showM / Hk));
  const at = [gx, keep(gy - hv * upPx, top, bottom)];
  line(ctx, good, gx, gy, at[0], at[1], 0.45 * al);
  let half = 2;
  if (holo && holo.polys) {
    const b = { f: pv.f, u: pv.u, r: v3.cross(pv.f, pv.u) }, cv = padShipCanvas(holo, b, s, [120, 200, 255], gridOf(ctx)), cw = cv.uw ?? cv.width, ch = cv.uh ?? cv.height;
    ctx.globalAlpha = al; ctx.drawImage(cv, Math.round(at[0] - cw / 2), Math.round(at[1] - ch / 2), cw, ch); ctx.globalAlpha = 1;
    half = Math.max(3, Math.min(16, cw * 0.38));
  } else rect(ctx, BLUE, Math.round(at[0]) - 1, Math.round(at[1]) - 1, 3, 3, al);
  // its gear's height off the deck (0 on it, as the altitude reads), beside it, on whichever side has the room
  const hM = `${Math.round(pv.p[2] - (pv.clear || 0))}M`, hw2 = textWidth(hM);
  text(ctx, hM, Math.round(at[0] + half + 2 + hw2 > cx + rx ? at[0] - half - 2 - hw2 : at[0] + half + 2), Math.round(at[1] - 3), DIM, al);
  // what's left to do
  const say = pv.docked ? ['DOCKED', GREEN] : !pv.gear ? ['GEAR DOWN', AMBER] : !pv.ok.level ? [`LEVEL ${deg(pv.tilt)}°`, RED] : !pv.ok.yaw ? [`TURN ${deg(pv.off)}°`, RED] : !pv.ok.over ? ['OFF PAD', AMBER] : ['ALIGNED', GREEN];
  text(ctx, say[0], Math.round(cx - textWidth(say[0]) / 2), Math.round(cy - ry - 9), say[1], al * (say[1] === RED ? 0.75 + 0.25 * Math.sin(t * 8) : 1));
}
/**
 * The radar's scope: an ellipse (rx, ry) at (rcx, rcy), the contacts on their stems to its plane, the target's in < >; in gravitational cruise the system on a log
 * scale; close to a pad you've been given, the pad (padScope). opt: { back, ba (the backing's color and alpha), ring (its lines' color), rings (false: the
 * outer ring only) }: the other HUD styles' skins. The classic dashboard draws it with none.
 */
export function radarScope(ctx, o, c, tg, W0, t, rcx, rcy, rx, ry, opt = {}) {
  const A = o.nose && o.nose.f ? o.nose : c;
  const sc = c.mode === 'gravity', range = 8 * (o.radarK || 1), SC_R0 = 3e4, SC_MAX = 6e7, LOGM = Math.log(1 + SC_MAX / SC_R0);
  const place = (p) => {
    const d = v3.sub(p, W0), lx = v3.dot(d, A.r), lz = v3.dot(d, A.f), ly = v3.dot(d, A.u);
    if (!sc) return Math.hypot(lx, lz) > range ? null : { lx: lx / range, lz: lz / range, ly: ly / range };
    const h = Math.hypot(lx, lz);
    if (h > SC_MAX) return null;
    const k = Math.log(1 + h / SC_R0) / LOGM / Math.max(h, 1e-9);
    return { lx: lx * k, lz: lz * k, ly: (Math.sign(ly) * Math.log(1 + Math.abs(ly) / SC_R0)) / LOGM };
  };
  // (in whole pixels, its rings stepped as the rest of the picture is)
  pixelEllipseFill(ctx, opt.back || [30, 14, 0], rcx, rcy, rx, ry, opt.ba ?? 0.5);
  // close to the pad you've been given, the radar turns into it (padScope)
  const padK = o.padView ? clamp01(o.padMorph ?? 1) : 0;
  if (padK > 0) padScope(ctx, o.padView, o.holo, rcx, rcy, rx, ry, padK, t);
  else if (o.groundScan) groundScope(ctx, o.groundScan, rcx, rcy, rx, ry, t); // (the last kilometer of a geared approach: what the ground under the gear would do; landing-scan.js)
  else {
  for (const k of opt.rings === false ? [1] : [1, 0.66, 0.33]) pixelEllipse(ctx, opt.ring || DASH, rcx, rcy, rx * k, ry * k, k === 1 ? 0.75 : 0.3);
  rect(ctx, opt.ring || DASH, rcx, rcy - ry, 1, ry * 2, 0.2); rect(ctx, opt.ring || DASH, rcx - rx, rcy, rx * 2, 1, 0.2);
  // you, at its middle: a small chevron
  px(ctx, [255, 220, 180], rcx, rcy - 1); rect(ctx, [255, 220, 180], rcx - 1, rcy, 3, 1);
  const isTarget = (p) => tg && tg.p && v3.len(v3.sub(p, tg.p)) < Math.max(0.02, v3.len(v3.sub(p, W0)) * 1e-4);
  const chevrons = (qx, top) => {
    // the target's: inside < >, in its color (each chevron's point turned away from it)
    const col = tg.hostile ? RED : AMBER;
    for (let k = 0; k < 3; k++) { px(ctx, col, qx - 5 + k, top - k, 1); px(ctx, col, qx - 5 + k, top + k, 1); px(ctx, col, qx + 5 - k, top - k, 1); px(ctx, col, qx + 5 - k, top + k, 1); }
  };
  const contact = (q, col, kind) => {
    const qx = Math.round(rcx + q.lx * rx), qy = Math.round(rcy - q.lz * ry), top = Math.round(qy - Math.max(-10, Math.min(10, q.ly * 12)));
    // its stem, from where it is on the plane up (or down) to where it is
    rect(ctx, col, qx, Math.min(qy, top), 1, Math.abs(qy - top) + 1, 0.55);
    px(ctx, col, qx, qy, 0.9);
    if (kind === 'star' || kind === 'planet' || kind === 'moon') {
      const r = kind === 'star' ? 2.5 : kind === 'planet' ? 2 : 1.3;
      disc(ctx, col, qx, top, r, 0.95);
    } else if (kind === 'ship') {
      // a ship: a small triangle pointing up the radar, the same whichever way the ship is headed (a symbol, as
      // Elite's are: which way it faces is the target panel's hologram's to show)
      const tx = 0, ty = -2.2, sx = 1.76, sy = 0;
      polyFill(ctx, col, [[qx + 0.5 + tx, top + 0.5 + ty], [qx + 0.5 - tx * 0.6 + sx, top + 0.5 - ty * 0.6 + sy], [qx + 0.5 - tx * 0.6 - sx, top + 0.5 - ty * 0.6 - sy]]);
    } else if (kind === 'station') rect(ctx, col, qx - 2, top - 2, 4, 4); // a station: a solid square, the bigger
    else rect(ctx, col, qx - 1, top - 1, 3, 3); // anything else (a canister, a wreck): a solid square
    return [qx, top];
  };
  // hostile red, the rest orange, and gray what's beyond the sensors' lock (ships and things, not the worlds)
  const lockKm = o.lockKm || 8;
  const blipCol = (b, far) => (far ? [130, 130, 130] : b.hostile ? RED : [255, 160, 60]);
  const BODY_C = { star: [255, 232, 170], planet: [240, 175, 95], moon: [205, 180, 150], station: [150, 220, 255] };
  if (sc) {
    for (const b of o.bodies || []) { const q = place(b.p); if (!q) continue; const [qx, top] = contact(q, b.kind === 'station' ? [255, 160, 60] : BODY_C[b.kind] || DIM, b.kind); if (isTarget(b.p)) chevrons(qx, top); }
    for (const b of o.scBlips || []) { const q = place(b.p); if (!q) continue; const [qx, top] = contact(q, blipCol(b, v3.len(v3.sub(b.p, W0)) > 6e6), 'ship'); if (isTarget(b.p)) chevrons(qx, top); }
  } else {
    // a world close by (its surface within 50 km): a hollow ball on the rim, its way
    for (const b of o.bodies || []) {
      if (b.kind === 'station') continue;
      const d = v3.sub(b.p, W0), dist = v3.len(d);
      if (dist - b.R > 50 || dist < 1e-6) continue;
      const lx = v3.dot(d, A.r), lz = v3.dot(d, A.f), h = Math.hypot(lx, lz) || 1, qx = Math.round(rcx + (lx / h) * rx * 0.92), qy = Math.round(rcy - (lz / h) * ry * 0.92);
      pixelEllipse(ctx, BODY_C[b.kind] || DIM, qx, qy, 2, 2, 0.85);
    }
    // the rocks about you, each as big as it is to the radar's scale
    for (const k of o.rocks || []) {
      const q = place(k.p);
      if (!q) continue;
      const qx = rcx + q.lx * rx, qy = rcy - q.lz * ry, rr = Math.max(0.5, (k.r / range) * rx);
      ovalFill(ctx, [150, 138, 124], qx + 0.5, qy + 0.5, rr, Math.max(0.5, rr * (ry / rx)), 0.7);
    }
    for (const b of o.blips || []) {
      const q = place(b.p);
      if (!q) continue;
      const far = b.kind !== 'station' && !b.own && v3.len(v3.sub(b.p, W0)) > lockKm;
      const [qx, top] = contact(q, blipCol(b, far), b.kind);
      if (b.ping != null) pixelEllipse(ctx, blipCol(b, far), qx, top, 2 + b.pingAt * 7, (2 + b.pingAt * 7) * 0.6, Math.max(0, (1 - b.pingAt) * b.ping * 0.9)); // (a beacon's ping: a ring spreading from the contact)
      if (isTarget(b.p)) chevrons(qx, top);
    }
  }
  }
}
/** Your own hull as a hologram (in a place hw x hh at hx, hy, a little smaller than it, so the shield has room), turned as it turns, the shield's ripples where it's struck. col: its color. */
export function ownShipHolo(ctx, o, c, t, hx, hy, hw, hh, col = [120, 200, 255]) {
  const shield = c.off && c.off.shield ? 0 : clamp01(c.shield ?? 1), shielded = c.shield !== undefined;
  if (o.holo && o.holo.polys) {
    // (the hull a little smaller than its place, so the shield has room round it)
    const tilt = ownTilt(c.rot, c.spec && c.spec.rates), iw = Math.round(hw * 0.62), ih = Math.round(hh * 0.62), ix = hx + Math.round((hw - iw) / 2), iy = hy + Math.round((hh - ih) / 2);
    const cv = holoView(o.holo.id, o.holo.polys, tilt, OWN_VIEW, iw, ih, col, gridOf(ctx));
    ctx.drawImage(cv, ix, iy, cv.uw, cv.uh);
    if (cv.holo && shielded) drawShield(ctx, ix, iy, iw, ih, cv.holo, shieldShell(o.holo.id, o.holo.polys), tilt, shield, o.shieldHits, t);
  }
}
/** A hologram's hull extent (m: half its length, width, height about its middle), from its polygons, kept by its id. */
const HULL_EXT = new Map();
function hullExtent(id, polys) {
  let e = HULL_EXT.get(id);
  if (!e) { e = [0.01, 0.01, 0.01]; for (const P of polys) for (const q of P) { e[0] = Math.max(e[0], Math.abs(q[0])); e[1] = Math.max(e[1], Math.abs(q[1])); e[2] = Math.max(e[2], Math.abs(q[2])); } HULL_EXT.set(id, e); }
  return e;
}
/** The target as a hologram, whichever it is (a hull, a station, a world's lit surface, a star), in a place thw x thh about (tx, tyc). col: the glyph's color; hcol: the hull's. */
export function targetHoloDraw(ctx, tg, t, tx, tyc, thw, thh, col, hcol = null) {
  const V = tg.view, ex = thw / 2, ey = thh / 2;
    if (V && V.holo && V.holo.polys) {
      const tcv = holoView(V.holo.id, V.holo.polys, V.b, V.v, thw, thh, hcol || (tg.hostile ? [255, 90, 70] : [255, 150, 60]), gridOf(ctx));
      ctx.drawImage(tcv, Math.round(tx - ex), Math.round(tyc - ey), tcv.uw, tcv.uh);
      // a ship's shield, as yours is shown: where your shots strike it, ripples on its bubble; its strength in three rings
      if (tg.shield !== undefined) {
        if (tcv.holo) drawShield(ctx, Math.round(tx - ex), Math.round(tyc - ey), thw, thh, tcv.holo, shieldShell(V.holo.id, V.holo.polys), V.b, tg.shield, V.hits, t, V.v);
        shieldRings(tg.shield).forEach((lv, k) => pixelEllipse(ctx, lv > 0 ? BLUE : RED, tx, tyc, ex + 1 + k * 2.5, ey + k * 2, lv > 0 ? 0.12 + 0.78 * lv : 0.18));
      }
      // the subsystem picked on it (subsys.js), bracketed where it sits in the hull; dimmer when it's on the far side, red when it's gone
      if (tg.sub && tg.sub.sel && tg.sub.at && tcv.holo) {
        const P = tcv.holo, [ax, ay, az] = hullExtent(V.holo.id, V.holo.polys), b = V.b, v = V.v, q = [tg.sub.at[0] * ax, tg.sub.at[1] * ay, tg.sub.at[2] * az];
        const x = q[0] * b.f[0] + q[1] * b.r[0] + q[2] * b.u[0], y = q[0] * b.f[1] + q[1] * b.r[1] + q[2] * b.u[1], z = q[0] * b.f[2] + q[1] * b.r[2] + q[2] * b.u[2];
        const X = x * v.r[0] + y * v.r[1] + z * v.r[2], Y = x * v.u[0] + y * v.u[1] + z * v.u[2], D = x * v.f[0] + y * v.f[1] + z * v.f[2];
        const sx = Math.round(tx + X * P.sc), sy = Math.round(tyc - Y * P.sc), far = D > 0, mc = tg.sub.integ <= 0 ? RED : AMBER, al = (far ? 0.45 : 0.95) * (0.7 + 0.3 * Math.sin(t * 8)), r2 = 3;
        for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { rect(ctx, mc, sx + cx * r2 - (cx > 0 ? 1 : 0), sy + cy * r2, 2, 1, al); rect(ctx, mc, sx + cx * r2, sy + cy * r2 - (cy > 0 ? 1 : 0), 1, 2, al); }
        px(ctx, mc, sx, sy, al);
      }
    }
    else if (V && V.ball) {
      // a world (or a star) as a hologram, as a ship's is: the half of it facing you, north up, its own surface faint
      // under its lines of latitude and longitude, its rim bright, and a faint ring round it
      const r = Math.floor(V.ball.width / 2), hc = V.star ? [255, 200, 120] : [255, 150, 60];
      ctx.drawImage(V.globe ? globeCanvas(V.ball, V.globe, V.ballKey || '', hc) : V.ball, Math.round(tx - r), Math.round(tyc - r));
      pixelEllipse(ctx, hc, tx, tyc, r + 2, r + 2, 0.35);
    }
    else if (V && V.star) {
      if (V.star.cls === 'BH') { disc(ctx, [0, 0, 0], tx, tyc, 6); pixelEllipse(ctx, [255, 210, 160], tx, tyc, 7, 7, 0.9); }
      else {
        const c2 = V.star.c.map((v) => Math.round(v)), stops = [[0, [255, 255, 255, 1]], [0.35, [...c2, 0.95]], [1, [...c2, 0]]];
        ditherPatch(ctx, `star:${c2.join(',')}`, Math.round(tx) - 12, Math.round(tyc) - 12, 24, 24, (u, v) => { const r = Math.hypot(u - 12, v - 12) / 12; return r > 1 ? null : ramp(stops, r); });
        if (V.star.cls === 'N') for (const sg of [1, -1]) line(ctx, [170, 200, 255], tx, tyc, tx + sg * 9 * Math.cos(t * 2), tyc + sg * 9 * Math.sin(t * 2) * 0.5, 0.8);
      }
    } else targetGlyph(ctx, tg.kind, tx, tyc, 9, t, col, tg.ping || null);
}
/**
 * The dashboard, for a ship: the radar in the middle (each contact on its stem to the plane, the target's in < >); its
 * speed round the radar's right side (the bar what you're making, a tick what the throttle's set to), the power
 * distributor beyond it, then the ship itself as a turning hologram ringed by its shields with the hull under it, and the
 * fuel; on the radar's left the compass (a ball of grid, the target a solid dot ahead or a hollow one behind, over the middle when it's dead behind) over the
 * heat; then the target's hologram, and what it is to the left of that.
 */
/** The classic dashboard's power distributor (hudtiles.js pipGeom): full labels, the D-pad's glyph over the middle column. */
export const PIP_LOOK = { w: 11, h: 4, gap: 1, cg: 2, label: 'full', pad: 'top' };
export function dashboard(ctx, o, c, tg, W0, t) {
  const cam = o.cam, rcx = Math.round(W / 2), rcy = H - 20, rx = 36, ry = 12;
  // (each instrument an element with its own box, drawn in the box's own coordinates: src/flight/hudelements.js)
  const put = (id, x, y, w, h, draw) => (o.hudSink || drawElement)(ctx, element(id, x, y, w, h, draw));
  // (the craft's axes in the world, as the blips are: its own are in the frame it flies in, a world's turning or a
  // station's, which would turn the radar with that frame)
  const A = o.nose && o.nose.f ? o.nose : c;
  // the console: a dark band behind the instruments, fading out upward (dithered), so they read over a bright world
  {
    const bx = Math.max(0, rcx - 160), bw = Math.min(W, rcx + 160) - bx;
    const stops = [[0, [10, 6, 2, 0]], [0.35, [10, 6, 2, 0.35]], [1, [10, 6, 2, 0.6]]];
    put('band', bx, H - 52, bw, 52, (g, X, Y) => ditherPatch(g, `band:${bx}:${rcx}:${W}`, X, Y, bw, 52, (u, v) => {
      // (its sides slanting in: 10 units over the height)
      const x = u + bx, l = Math.max(0, rcx - 160), l1 = Math.max(0, rcx - 150), r = Math.min(W, rcx + 160), r1 = Math.min(W, rcx + 150), q = v / 52;
      return x < l1 + (l - l1) * q || x > r1 + (r - r1) * q ? null : ramp(stops, q);
    }));
  }
  // ── the radar ──
  // in normal space, what's within its range (8 km, as set), to scale; in gravitational cruise, the system round you on a log
  // scale out to about 200 light-seconds: the star, the worlds, the station, the ships in gravitational cruise
  put('radar', rcx - rx - 2, rcy - ry - 14, rx * 2 + 5, ry * 2 + 28, (g, X, Y) => radarScope(g, o, c, tg, W0, t, X + rx + 2, Y + ry + 14, rx, ry));
  const ARC0 = Math.PI * 0.32, ARC1 = -Math.PI / 3, N = 36; // (screen angles: y down, so the top is −π/2; one o'clock is −π/3; N: the arcs' steps)
  // ── its speed, round the radar's right side: from about five o'clock up to one (the rover's over the ground) ──
  const rover = c.kind === 'rover', speed = c.mode === 'gravity' ? c.sc : rover ? Math.abs(c.speedRover || 0) : v3.len(c.v), arcRx = rx + 6, arcRy = ry + 8;
  // (gliding: the speed as a share of what it started at, falling as it comes down)
  const glide = c.mode === 'glide' && c.glide;
  const fwd = c.mode === 'gravity' ? clamp01((c.sc || 0) / Math.max(1e-6, c.scLim || c.sc || 1)) : glide ? clamp01(v3.len(c.v) / Math.max(1e-6, c.glide.v0 || 1)) : rover ? (c.speedRover || 0) / ((c.spec && c.spec.vmax) || 0.025) : c.spec && c.spec.vmax ? v3.dot(c.v, c.f) / c.spec.vmax : 0;
  const SX = rcx, SY = rcy - arcRy - 12;
  put('speed', SX, SY, 92, arcRy * 2 + 16, (g, X, Y) => {
    const rcx = X, rcy = Y + arcRy + 12; // (the radar's middle, from this element's own corner)
    const at = (k) => { const a = ARC0 + k * (ARC1 - ARC0); return [rcx + Math.cos(a) * arcRx, rcy + Math.sin(a) * arcRy]; };
    const lit = Math.round(clamp01(Math.abs(fwd) / 1.1) * N), scol = fwd < 0 ? RED : c.mode === 'gravity' || glide ? BLUE : [255, 190, 110];
    for (let i = 0; i <= N; i++) { const [x, y] = at(i / N); rect(g, i <= lit && lit > 0 ? scol : DASH, Math.round(x), Math.round(y), 2, 2, i <= lit && lit > 0 ? 1 : 0.3); }
    // the safe range, a blue band just outside the arc: where to hold the speed. In gravitational cruise with a target, between
    // arriving in about twelve seconds and in six, so it slides down the arc as you close on it; without one, a brisk
    // cruise you can still turn in; in normal space, the band the ship turns best in
    const zone = speedZone(c, tg, W0);
    if (zone) {
      const at2 = (k) => { const a = ARC0 + k * (ARC1 - ARC0); return [rcx + Math.cos(a) * (arcRx + 3), rcy + Math.sin(a) * (arcRy + 3)]; };
      const M = 72, z0 = Math.round((zone[0] / 1.1) * M), z1 = Math.round((zone[1] / 1.1) * M);
      for (let i = z0; i <= z1; i++) { const [x, y] = at2(i / M); rect(g, BLUE, Math.round(x), Math.round(y), 2, 1, 0.85); }
    }
    if (!rover && !glide) { const [x, y] = at(clamp01(Math.abs(c.throttle || 0) / 1.1)); rect(g, [255, 255, 255], Math.round(x) - 1, Math.round(y) - 1, 4, 4, 0.9); rect(g, [0, 0, 0], Math.round(x), Math.round(y), 2, 2, 0.8); } // (the throttle's mark; the rover drives on the stick)
    const sp = fmtSpeed(speed), [sx0, sy0] = at(1);
    text(g, sp, Math.round(sx0 + 3), Math.round(sy0 - 7), scol);
    if (c.boostT > 0) text(g, 'BOOST', Math.round(sx0 + 7 + textWidth(sp)), Math.round(sy0 - 7), AMBER);
    else if (c.boostCD > 0) rect(g, AMBER, Math.round(sx0 + 7 + textWidth(sp)), Math.round(sy0 - 3), Math.round(12 * (1 - c.boostCD / BOOST_COOL)), 1, 0.7);
  });
  // ── the power distributor ──
  let x = rcx + rx + 14;
  if (c.pips) {
    // three columns side by side as the D-pad feeds them (left SYS, up ENG, right WEP, down balances: the glyph over the middle one), each four pips
    // growing upward, half pips the lit lower part of a cell, its name under it
    const PG = pipGeom(PIP_LOOK);
    put('power', x, H - 3 - PG.h, PG.w, PG.h, (g, X, Y) => pipBlock(g, X, Y, c.pips, PG));
    x += PG.w + 9;
  }
  // ── the ship as a hologram, ringed by its shields, the hull's meter round their foot; a ship's fuel and status lights
  // beside it (dashRight: as big as the layer has room for, and the block beside it where it fits, else up over it) ──
  const ship = c.kind === 'ship', RL = dashRight(W, H, ship, x), { hw, hh, hx, hy } = RL;
  put('ship', hx - 10, hy - 14, hw + 20, hh + 28, (g, X, Y) => {
    pixelEllipseFill(g, [0, 10, 24], X + 10 + hw / 2, Y + 14 + hh / 2, hw / 2 + 1, hh / 2, 0.5);
    // your hull, seen from behind and above, tipped the way it's turning (and level again as the turn ends); the shield
    // round it as it is, struck where it's struck
    const shield = c.off && c.off.shield ? 0 : clamp01(c.shield ?? 1), shielded = c.shield !== undefined; // (the rover has none)
    ownShipHolo(g, o, c, t, X + 10, Y + 14, hw, hh);
    // the shield's strength: three rings round it, the outer fading first as it's depleted, filling back from the inner
    if (shielded) {
      shieldRings(shield).forEach((lv, k) => pixelEllipse(g, lv > 0 ? BLUE : RED, X + 10 + hw / 2, Y + 14 + hh / 2, hw / 2 + 2 + k * 2.5, hh / 2 + 1 + k * 2, lv > 0 ? 0.12 + 0.78 * lv : 0.18));
      const sl = `${Math.round(shield * 100)}%`; text(g, sl, Math.round(X + 10 + hw / 2 - textWidth(sl) / 2), Y + 3, shield <= 0 ? RED : BLUE);
    } else pixelEllipse(g, DASH, X + 10 + hw / 2, Y + 14 + hh / 2, hw / 2 + 2, hh / 2 + 1, 0.35);
    // the hull: a band round the rings' foot, as wide as the outer ring, lit as far as the hull goes, its percent under it
    hullArc(g, X + 10 + hw / 2, Y + 14 + hh / 2, hw / 2 + 7, hh / 2 + 7, c.hull ?? 1);
  });
  x = RL.fuelX;
  // ── a ship's fuel (and the rate it's burning it) and its status lights: mass locked, the landing gear, the cargo scoop ──
  if (ship) put('status', RL.sx - 2, RL.sy - 2, STATUS_W + 4, STATUS_H + 4, (g, X, Y) => statusBlock(g, X + 2, Y + 2, c, o.fuelUse ?? null, o.massLocked ?? massLocked(c, o.scene, W0)));
  // ── the rover's fuel ──
  else if (x + 6 < W) put('fuel', x, H - 32, 6, 31, (g, X, Y) => {
    const fl = clamp01(c.fuel ?? 1), fh = 24;
    rect(g, DASH, X, Y, 4, fh, 0.2); rect(g, fl < 0.2 ? RED : [255, 190, 110], X, Y + Math.round(fh - fh * fl), 4, Math.round(fh * fl), 0.95);
    text(g, 'F', X, Y + fh + 1, DIM);
  });
  // ── the heat, round the radar's left side: from about seven o'clock up to eleven ──
  const heat = clamp01(c.heat || 0), hcol = heat > 0.75 ? RED : heat > 0.5 ? AMBER : [255, 190, 110];
  put('heat', rcx - arcRx - 24, rcy - arcRy - 12, arcRx + 26, arcRy * 2 + 16, (g, X, Y) => {
    const rcx = X + arcRx + 24, rcy = Y + arcRy + 12;
    const HA0 = Math.PI - ARC0, HA1 = Math.PI - ARC1; // (the speed arc mirrored: eleven o'clock is 4π/3, gone round by nine)
    const hat = (k) => { const a = HA0 + k * (HA1 - HA0); return [rcx + Math.cos(a) * arcRx, rcy + Math.sin(a) * arcRy]; };
    const hlit = Math.round(heat * N), blink = heat > 0.75 && Math.sin(t * 6) > 0;
    for (let i = 0; i <= N; i++) { const [x2, y2] = hat(i / N); rect(g, i <= hlit && hlit > 0 ? hcol : DASH, Math.round(x2) - 1, Math.round(y2), 2, 2, i <= hlit && hlit > 0 ? (blink ? 0.45 : 1) : 0.3); }
    const ht = `${Math.round(heat * 100)}%`, [hx1, hy1] = hat(1); text(g, ht, Math.round(hx1 - 4 - textWidth(ht)), Math.round(hy1 - 7), heat > 0.75 ? RED : [255, 190, 110]);
  });
  // ── beyond it, up to the left: the compass ──
  const ccx = rcx - rx - 24, ccy = H - 38, cr = 9;
  put('compass', ccx - cr - 1, ccy - cr - 1, cr * 2 + 3, cr * 2 + 3, (g, X, Y) => {
    const m = X + cr + 1, n = Y + cr + 1;
    pixelEllipseFill(g, [30, 14, 0], m, n, cr, cr, 0.55);
    if (g.hair > 1) { pixelEllipse(g, DASH, m, n, cr, cr, 0.65); pixelEllipse(g, DASH, m, n, cr, cr * 0.35, 0.22); pixelEllipse(g, DASH, m, n, cr * 0.35, cr, 0.22); }
    else for (let k = 0; k < 36; k++) { const a = (k / 36) * Math.PI * 2; px(g, DASH, m + Math.cos(a) * cr, n + Math.sin(a) * cr, 0.65); px(g, DASH, m + Math.cos(a) * cr, n + Math.sin(a) * cr * 0.35, 0.22); px(g, DASH, m + Math.cos(a) * cr * 0.35, n + Math.sin(a) * cr, 0.22); }
    if (tg) compassMark(g, m, n, cr - 2, v3.norm(v3.sub(tg.p, cam.p)), o.nose || cam, tg.hostile ? RED : [255, 220, 160]);
  });
  // ── the target: its hologram, and what it is beside that ──
  // as big as your own ship's where the layer has the room for it and the words beside it
  const bigT = targetBig(), thw = bigT ? 60 : 34, thh = bigT ? 36 : 26, ex = thw / 2, ey = thh / 2;
  const tx = ccx - cr - (bigT ? 38 : 16), tyc = H - (bigT ? 24 : 22); // (the big one's rings clear of the compass)
  // (its box: from the left of the words to the hologram's right, the foot of the screen up 60)
  const TX = Math.max(0, tx - 110), TY = H - 60;
  put('target', TX, TY, tx + ex + 8 - TX, 60, (g, X, Y) => {
    const lx = tx - TX + X, ly = tyc - TY + Y, foot = H - TY + Y; // (the screen's foot, from the element's own corner)
    if (tg) {
      const col = tg.hostile ? RED : [255, 200, 130], V = tg.view;
      // the thing itself, as it is from here: a ship, a station, a settlement or a canister as a hologram turned as it
      // faces you; a world as its own lit, turning surface; a star in its own light
      pixelEllipseFill(g, [24, 10, 0], lx, ly, ex, ey, 0.5);
      targetHoloDraw(g, tg, t, lx, ly, thw, thh, col);
      const right = lx - ex - 1 - (tg.shield !== undefined ? 6 : 0), maxw = Math.max(20, right - 4);
      // its name, what it is (on two lines if it won't go on one), how far
      const d = v3.len(v3.sub(tg.p, W0)), kind = `${tg.subLine ? `> ${tg.subLine}` : tg.kindLabel || ''}`.toUpperCase();
      const kl = textWidth(kind) > maxw ? kindLines(kind, maxw, 2, textWidth) : [kind]; // (kindLines: "RED SUPERGIANT" kept whole on its own line, by the pixel)
      const lines = [tg.name.toUpperCase(), ...kl, fmtDist(d)], y0 = foot - 38 - (lines.length - 3) * 8;
      lines.forEach((l, i) => { let s2 = l; while (textWidth(s2) > maxw && s2.length > 3) s2 = s2.slice(0, -1); text(g, s2, right - textWidth(s2), y0 + i * 8, i ? DIM : col); });
      if (tg.hull !== undefined) {
        rect(g, DIM, right - 40, foot - 12, 40, 2, 0.3); rect(g, BLUE, right - 40, foot - 12, Math.round(40 * clamp01(tg.shield || 0)), 2);
        rect(g, DIM, right - 40, foot - 8, 40, 2, 0.3); rect(g, tg.hull < 0.3 ? RED : GREEN, right - 40, foot - 8, Math.round(40 * clamp01(tg.hull)), 2);
      }
    } else text(g, 'NO TARGET', lx - ex - 1 - textWidth('NO TARGET'), foot - 22, DIM);
  });
}

/**
 * The flag stack's lines, [text, color] each, in the order the classic HUD stacks them under the messages: what's going on (scooping, the air,
 * the jump, the route, the fire group, the hardpoints...), each only while it's true. The other HUD styles show these same lines.
 */
export function flagList(o, c, dash, t) {
  const flags = [];
  if (c.scoop > 0.02) flags.push([c.fuel >= 1 ? 'TANK FULL' : c.air && c.air.skim > 0 ? 'SKIMMING FUEL' : 'SCOOPING', c.fuel >= 1 ? GREEN : AMBER]);
  // in a giant's air: the pressure against what the hull's rated for, the wind
  if (c.air) {
    const A = c.air, frac = A.bar / A.rated, blink = Math.sin(t * 8) > 0;
    flags.push([`PRESSURE ${A.bar < 10 ? A.bar.toFixed(2) : A.bar.toFixed(1)} BAR / ${A.rated}`, A.over > 0 ? (blink ? RED : AMBER) : frac > 0.75 ? AMBER : GREEN]);
    if (A.windMS > 3) flags.push([`WIND ${Math.round(A.windMS)} M/S${A.storm > 0.3 ? ' · STORM' : ''}`, A.storm > 0.3 ? AMBER : DIM]);
    if (A.over > 0) flags.push(['HULL STRESS: CLIMB', blink ? RED : AMBER]);
  }
  if (c.jumpTo && c.mode !== 'hyper') flags.push([`${c.jumpTo.cross ? 'CROSS' : 'JUMP'}: ${c.jumpTo.name.toUpperCase()}`, BLUE]); // (a gravity cross target: gravity-cross.js)
  if (o.wanted) flags.push(['WANTED HERE', RED]);
  if (o.debt) flags.push([o.debt, o.debtLate ? RED : AMBER]);
  if (o.ap) flags.push([`DOCK COMPUTER: ${o.ap}`, BLUE]);
  if (!dash && c.kind !== 'suit') flags.push([c.gear ? 'GEAR DOWN' : 'GEAR UP', c.gear ? AMBER : DIM]); // (the skiff's; the ship's is a status light)
  if (o.route) flags.push([`ROUTE: ${o.route.left} JUMP${o.route.left === 1 ? '' : 'S'} TO ${o.route.name.toUpperCase()}`, BLUE]);
  if (o.freeLook) flags.push(['FREE LOOK', BLUE]);
  if (c.faOff && c.mode === 'normal') flags.push(['FLIGHT ASSIST OFF', RED]);
  if (c.lights && c.kind !== 'rover') flags.push(['LIGHTS ON', AMBER]);
  if (o.nightVision) flags.push(['NIGHT VISION', GREEN]);
  if (o.fireGroup) flags.push([`FIRE GROUP ${o.fireGroup}`, AMBER]);
  if (o.hooks) flags.push([`KEELHOOK${o.hooks > 1 ? `S ON THE HULL: ${o.hooks}` : ' ON THE HULL'} · BOOST TO SHAKE OFF`, Math.sin(performance.now() / 160) > 0 ? RED : AMBER]);
  if (o.mapping) flags.push([o.mapping, BLUE]);
  if (o.probeLine) flags.push([o.probeLine, BLUE]);
  if (o.silent) flags.push(['SILENT RUNNING', BLUE]);
  if (o.hardpoints) flags.push([`HARDPOINTS ${o.hardpoints === true ? 'DEPLOYED' : o.hardpoints}`, AMBER]);
  if (o.mount && o.hardpoints) flags.push([o.mount, AMBER]);
  if (o.chaff) flags.push(['CHAFF', AMBER]);
  if (o.cell) flags.push(['SHIELD CELL', BLUE]);
  if (o.siteName) flags.push([o.siteName.toUpperCase(), /HAZARDOUS/i.test(o.siteName) ? RED : AMBER]);
  if (c.hatch && c.kind !== 'ship') flags.push(['CARGO SCOOP OUT', AMBER]);
  if (c.off && c.off.shield) flags.push(['SHIELDS OFF', RED]);
  if (c.off && c.off.weapons) flags.push(['WEAPONS OFF', DIM]);
  if (o.altFlight) flags.push(['LEFT STICK: THRUST', BLUE]);
  if (c.kind === 'rover' && c.handbrake) flags.push(['HANDBRAKE', AMBER]);
  const RJ = o.roverJet;
  if (RJ && RJ.assistOn) flags.push(['DRIVE ASSIST ON', GREEN]);
  if (RJ && (RJ.on || RJ.jet < 0.999)) flags.push([`THRUSTERS ${Math.round(RJ.jet * 100)}%`, RJ.on ? BLUE : RJ.jet < 0.25 ? AMBER : DIM]);
  if (RJ && RJ.recall != null) flags.push([`SHIP INBOUND: ${RJ.recall} S`, GREEN]);
  if (o.roverLine) flags.push([o.roverLine, GREEN]);
  if (o.roverKitLine) flags.push([o.roverKitLine, /FULL/.test(o.roverKitLine) ? AMBER : GREEN]);
  return flags;
}
/**
 * o: { scene, craft, cam, t, target ({ name, kind, p } | null), slot (world point of the slot, near the station),
 * pad (world point of the assigned pad), view, stick: [x, y], help (bool), ship (the ship, when flying something else), dock (a string: what docking would do) }
 */
export function drawHud(ctx, o) {
  const { scene, craft: c, cam, t } = o;
  const W0 = o.craftWorld;
  const dash = c.kind === 'ship' || c.kind === 'rover'; // a ship and the rover have the dashboard along the foot; the suit keeps the old layout
  // (the panels and instruments are elements, each drawn in its own box's coordinates: src/flight/hudelements.js; what
  // is anchored to the world, the brackets, the reticle, the ladder, is drawn over the view)
  const put = (id, x, y, w, h, draw) => (o.hudSink || drawElement)(ctx, element(id, x, y, w, h, draw));
  // where the nose aims, on screen: the middle from the helm, above the ship in the chase view. What reads off the nose
  // (the pitch ladder, the gravity drive ticks, the stick) is drawn round it, clear of the ship itself.
  const aim0 = o.boresight ? { x: o.boresight.x * UK, y: o.boresight.y * UK } : null;
  const aim = aim0 && aim0.x > 30 && aim0.x < W - 30 && aim0.y > 20 && aim0.y < H - 60 ? aim0 : { x: W / 2, y: H / 2 };
  // the constellations' names, faint, under their figures on the sky (under everything else the HUD draws)
  for (const fg of o.figures || []) {
    const l = fg.name.toUpperCase(), x = Math.round(fg.x * UK - textWidth(l) / 2), y = Math.round(fg.y * UK);
    if (x > 2 && y > 22 && x + textWidth(l) < W - 2 && y < H - (dash ? 52 : 12)) text(ctx, l, x, y, [130, 160, 205], 0.38 * (fg.a ?? 1));
  }
  // ── top left: what the drive is doing, and where you are ──
  const where = c.fr.kind === 'station' ? scene.station.name : c.fr.kind === 'spin' || c.fr.kind === 'body' ? `NEAR ${scene.byId[c.fr.id].name}` : scene.sys.name;
  // (the mode chip: one word for what the ship is doing, always on, the class color down its edge; src/flight/transitions.js modeChip. The where-line is cut to 22 glyphs while the compass is drawn, so the box clears its tape)
  {
    const wl = whereLine(where, !!(o.horizon && o.horizon.body && o.horizon.body.axis));
    put('mode', 0, 0, Math.max(textWidth(wl), textWidth((o.chip && o.chip.line) || '')) + 8, 20, (g, X, Y) => drawModeBox(g, c, o, wl, t, X + 2, Y + 2));
  }
  // (what just happened, the comms, the prompts and the help are the message panel's, bottom left: src/flight/msgpanel.js)
  // what's going on: the scooping, the air, the jump, the gear... (a ship's mass lock, gear and cargo scoop are its
  // status lights, on the dashboard beside its hologram: dashRight, statusBlock)
  const flags = flagList(o, c, dash, t);
  if (flags.length) put('flags', 2, 21, Math.max(...flags.map(([s]) => textWidth(s))) + 6, flags.length * 9, (g, X, Y) => flags.forEach(([s, col], i) => { box(g, X, Y + i * 9, textWidth(s) + 6, 9); text(g, s, X + 3, Y + 2 + i * 9, col); }));
  // fuel and hull (the suit's and the skiff's bars, the kit, the small power columns), one element down the left
  const colY = 21 + flags.length * 9;
  put('vitals', 0, colY, 110, 100, (g, X, Y) => {
    let by0 = Y + 1;
    for (const [lab, v] of [['O2', c.kind === 'suit' ? c.o2 : undefined], ['SHLD', c.kind === 'ship' ? c.shield : undefined], ['HULL', c.hull], ['FUEL', c.fuel], ['GUNS', c.kind === 'ship' && c.cap < 0.999 ? c.cap : undefined], ['HEAT', c.heat > 0.02 ? Math.min(1, c.heat) : undefined]]) {
      if (v === undefined || (dash && lab !== 'GUNS')) continue;
      const low = lab === 'HEAT' ? v > 0.75 : lab === 'SHLD' ? v <= 0 : v < (lab === 'FUEL' || lab === 'O2' ? 0.2 : lab === 'GUNS' ? 0.15 : 0.4);
      box(g, X + 2, by0 - 1, 52, 8);
      text(g, lab, X + 4, by0, low && Math.sin(t * 6) > 0 ? RED : DIM);
      rect(g, DIM, X + 22, by0 + 1, 30, 3, 0.35); rect(g, low ? RED : lab === 'SHLD' ? BLUE : lab === 'GUNS' ? AMBER : GREEN, X + 22, by0 + 1, Math.max(0, Math.round(30 * v)), 3);
      by0 += 9;
    }
    // the power distributor: systems, engines, weapons, a column of half pips each
    if (dash && o.kit) { box(g, X + 2, by0 - 1, textWidth(o.kit) + 6, 9); text(g, o.kit, X + 5, by0 + 1, DIM); by0 += 10; }
    if (!dash && c.kind === 'ship' && c.pips) {
      // the same three columns, small: SYS left, ENG middle, WEP right as the D-pad has them, the glyph at the block's right
      const PG = pipGeom({ w: 11, h: 2, gap: 1, cg: 2, label: 'full', pad: 'right' });
      box(g, X + 2, by0 - 1, 52, PG.h + 3);
      pipBlock(g, X + 4, by0, c.pips, PG);
      by0 += PG.h + 4;
      // the kit on the utility mounts: rounds left, the ECM recharging
      if (o.kit) { box(g, X + 2, by0 - 1, textWidth(o.kit) + 6, 9); text(g, o.kit, X + 5, by0 + 1, DIM); by0 += 10; }
    }
  });
  // (the comms are the message panel's lines now: src/flight/msgpanel.js)
  const leftFoot = colY + vitalsHeight(o, c, dash); // (the left column's foot: the message panel stays under it)

  // ── right: throttle and speed ──
  const speed = c.mode === 'gravity' ? c.sc : c.kind === 'rover' ? Math.abs(c.speedRover) : v3.len(c.v);
  const sp = fmtSpeed(speed);
  const bx = W - 9, by = 44, bh = 70;
  if (!dash) put('throttle', W - 90, by - 14, 90, bh + 30, (g, X, Y) => {
    const by = Y + 14, E = X + 90, bx = E - 9; // (the bar's top, and the screen's edge, from the element's own corner)
    if (c.kind !== 'suit') box(g, bx - 2, by - 2, 7, bh + 4);
    const zero = c.mode === 'gravity' ? by + bh : by + bh * (1 / 1.4);
    const th = c.kind === 'suit' ? 0 : c.throttle;
    // the bar fills with the speed you're making (ahead up from the zero, astern down); a line across it is what the
    // throttle's set to, so you see the ship catching up to it
    const yOf = (k) => (k >= 0 ? zero - (zero - by) * Math.min(1.12, k) : zero + (by + bh - zero) * Math.min(1, -k / 0.4));
    if (c.kind !== 'suit' && c.kind !== 'rover') {
      const actual = c.mode === 'gravity' ? (c.sc || 0) / Math.max(1e-6, c.scLim || c.sc || 1) : c.spec && c.spec.vmax ? v3.dot(c.v, c.f) / c.spec.vmax : 0;
      const ya = yOf(actual);
      if (actual >= 0) rect(g, c.mode === 'gravity' ? BLUE : GREEN, bx, Math.round(ya), 3, Math.max(0, Math.round(zero - ya)));
      else rect(g, RED, bx, zero, 3, Math.round(ya - zero));
      const yt = Math.round(yOf(th));
      rect(g, [0, 0, 0], bx - 2, yt - 1, 7, 3, 0.6);
      rect(g, th < 0 ? RED : c.mode === 'gravity' ? [200, 225, 255] : [230, 250, 235], bx - 2, yt, 7, 1);
    } else if (c.kind === 'rover') { if (th >= 0) rect(g, GREEN, bx, zero - (zero - by) * th, 3, (zero - by) * th); else rect(g, RED, bx, zero, 3, (by + bh - zero) * (-th / 0.4)); }
    rect(g, [255, 255, 255], bx - 1, zero, 5, 1, 0.35);
    if (c.mode === 'gravity') rect(g, BLUE, bx - 2, by + bh * 0.22, 1, bh * 0.12, 0.8); // the blue zone: where you can turn without overshooting
    box(g, E - textWidth(sp) - 14, by + bh + 4, textWidth(sp) + 6, 9);
    text(g, sp, E - textWidth(sp) - 11, by + bh + 6, c.mode === 'gravity' ? BLUE : GREEN);
    // the boost: lit while it burns, then dim with its recharge filling in under it
    if (c.boostT > 0) { box(g, E - 33, by - 12, 26, 9); text(g, 'BOOST', E - 30, by - 10, AMBER); }
    else if (c.boostCD > 0 && c.kind !== 'suit' && c.kind !== 'rover') { text(g, 'BOOST', E - 30, by - 10, DIM); rect(g, AMBER, E - 30, by - 3, 19 * (1 - c.boostCD / BOOST_COOL), 1, 0.8); }
  });

  // ── over a world: altitude, how fast you're coming down ──
  const al = altitude(scene, c);
  if (al && al.alt < 200) {
    const a1 = `ALT ${fmtAlt(al.alt, al.body)}`, a2 = `V/S ${Math.round(al.vs * 1000)} M/S`, a3 = `G ${(al.body.g / 9.81).toFixed(2)}`;
    const ww = Math.max(textWidth(a1), textWidth(a2), textWidth(a3)) + 6;
    put('altitude', W - ww - 2, 2, ww, 24, (g, X, Y) => {
      box(g, X, Y, ww, 24);
      text(g, a1, X + 3, Y + 2, GREEN);
      text(g, a2, X + 3, Y + 9, al.vs < -0.007 && al.alt < 1 ? RED : GREEN);
      text(g, a3, X + 3, Y + 16, DIM);
    });
  }

  // ── gravity drive: the distance ticks streaming past either side ──
  // (in a giant's air, the same posts in meters and kilometers, and the height ladder: airTicks; the gravity drive's give way to them there)
  const airDrew = c.kind === 'ship' && airTicks(ctx, scene, c, t, cam, o.nose || cam, o.chase && W0 ? W0 : cam.p, aim.y, !(o.redline && !o.redline.idle));
  if (c.mode === 'gravity' && c.kind === 'ship' && !airDrew) distanceTicks(ctx, c, t, cam, o.nose || cam, o.chase && W0 ? W0 : cam.p);

  // ── the target: brackets on it, or an arrow on the rim; the panel, the compass ──
  const tg = o.target;
  if (tg) {
    const d = v3.len(v3.sub(tg.p, W0));
    const s = screenOf(cam, tg.p);
    // how fast you're closing on it: gravity drive along the nose, otherwise your velocity toward it (null sitting still)
    const toT = v3.norm(v3.sub(tg.p, W0)), vel = c.mode === 'gravity' ? v3.mul((o.nose || cam).f, c.sc || 0) : c.v && c.fr ? dirToWorld(scene, c.fr, c.v) : [0, 0, 0];
    const closing = c.mode === 'docked' || c.mode === 'landed' || v3.len(vel) < 0.001 ? null : v3.dot(vel, toT);
    // round the far side of a world: in a cooler color, dimmer, and saying so
    const tc = tg.behind ? FAR : AMBER;
    if (s.on) {
      const rr = tg.R ? Math.max(5, Math.min(60, (FOCAL * UK * tg.R) / Math.max(1e-6, s.z))) + 2 : 6;
      brackets(ctx, s.x, s.y, rr, tc, tg.behind ? 0.75 : 1);
      // beside it: its name, how far, and how long at the speed you're closing on it
      const tl = [tg.name.toUpperCase().slice(0, 24), tagDist(tg, d)];
      if (closing !== null) tl.push(fmtEta(closing > 1e-9 ? d / closing : -1));
      const tw2 = Math.max(...tl.map(textWidth)), right = s.x + rr + 6 + tw2 < W - 14;
      const lx0 = Math.round(right ? s.x + rr + 6 : s.x - rr - 6 - tw2), lx = Math.max(2, Math.min(W - 14 - tw2, lx0)), ly = Math.round(Math.max(24, Math.min(H - 52, s.y - rr - 1)));
      // a lead from the brackets to the name, underlining it (none when it fills the view and the name's pushed inside)
      if (lx === lx0) rect(ctx, tc, Math.round(right ? s.x + rr + 2 : lx - 2), ly + 7, Math.round(right ? tw2 + 6 : s.x - rr - 2 - lx + 2), 1, 0.6);
      tl.forEach((l, i) => { box(ctx, lx - 1, ly - 1 + i * 8 + (i ? 1 : 0), textWidth(l) + 2, 8); text(ctx, l, lx, ly + i * 8 + (i ? 1 : 0), i ? (i === 2 ? BLUE : tc) : tg.hostile ? RED : tc); });
      if (tg.behind) { const lab = `BEHIND ${tg.behind.toUpperCase()}`; text(ctx, lab, Math.max(2, Math.min(W - textWidth(lab) - 2, s.x - textWidth(lab) / 2)), s.y + rr + 3, FAR, 0.85); for (let a = 0; a < 8; a++) px(ctx, FAR, s.x + Math.cos(a * 0.785) * 2, s.y + Math.sin(a * 0.785) * 2, 0.8); }
    } else rimArrow(ctx, s.a, tc, tg.behind ? 'FAR SIDE' : null);
    if (!dash) put('target', 0, H - 40, 200, 40, (g, X, Y) => {
      const ph0 = Y + 40; // (the screen's foot, from the element's own corner)
      const eta = c.mode === 'gravity' && c.sc > 0 ? d / c.sc : null;
      const l = [tg.name.toUpperCase().slice(0, 40), fitKind(tg.subLine ? `> ${tg.subLine}` : tg.kindLabel || '', 40), `${tagDist(tg, d)}${eta !== null ? ` · ${eta < 3600 ? `${Math.floor(eta / 60)}:${String(Math.floor(eta % 60)).padStart(2, '0')}` : '>1 H'}` : ''}`];
      const tw = Math.max(...l.map(textWidth), tg.hull !== undefined ? 70 : 0) + 28;
      box(g, X + 2, ph0 - 27 - (tg.hull !== undefined ? 6 : 0), tw, 25 + (tg.hull !== undefined ? 6 : 0));
      l.forEach((s2, i) => text(g, s2, X + 25, ph0 - 25 + i * 7 - (tg.hull !== undefined ? 6 : 0), i ? (i === 1 && tg.hostile ? RED : DIM) : tg.hostile ? RED : AMBER));
      if (tg.hull !== undefined) {
        // its shield and hull
        rect(g, DIM, X + 25, ph0 - 9, 30, 2, 0.35); rect(g, BLUE, X + 25, ph0 - 9, Math.round(30 * tg.shield), 2);
        rect(g, DIM, X + 60, ph0 - 9, 30, 2, 0.35); rect(g, tg.hull < 0.3 ? RED : GREEN, X + 60, ph0 - 9, Math.round(30 * tg.hull), 2);
      }
      // the compass: the target's direction over a ball with you at its middle (solid ahead, hollow behind, dead behind the middle)
      const cx = X + 12, cy = ph0 - 15;
      disc(g, [0, 0, 0], cx, cy, 9, 0.6);
      for (let a = 0; a < Math.PI * 2; a += 0.3) px(g, DIM, cx + Math.cos(a) * 9, cy + Math.sin(a) * 9);
      px(g, DIM, cx, cy, 0.5);
      compassMark(g, cx, cy, 6, v3.norm(v3.sub(tg.p, cam.p)), o.nose || cam, AMBER, [255, 240, 200]);
    });
    // (a safe drop at the station: its prompt, SAFE DROP: J, heads the message panel's prompts)
  }
  // the slot and the pad, when they matter
  if (o.slot) {
    const s = screenOf(cam, o.slot), si = o.slotInfo;
    const lab = si ? `SLOT ${fmtDist(si.d / 1)}` : 'SLOT';
    if (s.on) {
      const br = Math.max(4, Math.min(50, (FOCAL * UK * 0.1) / s.z));
      brackets(ctx, s.x, s.y, br, GREEN, 0.9);
      text(ctx, lab, s.x - textWidth(lab) / 2, s.y - br - 8, GREEN);
      if (si) { const cl = `${si.closing >= 0 ? 'CLOSING' : 'OPENING'} ${Math.abs(Math.round(si.closing))} M/S`; text(ctx, cl, s.x - textWidth(cl) / 2, s.y + br + 3, si.closing > Math.max(40, si.d * 1000 * 0.08) ? AMBER : GREEN, 0.85); }
    } else rimArrow(ctx, s.a, GREEN, lab);
    if (si && si.hull < 3000) { const hs = `HULL ${Math.round(si.hull)} M`; box(ctx, W / 2 - textWidth(hs) / 2 - 3, 13, textWidth(hs) + 6, 9); text(ctx, hs, W / 2 - textWidth(hs) / 2, 15, si.hull < 300 ? AMBER : GREEN); }
  }
  if (o.pad) { const s = screenOf(cam, o.pad.p); const lab = `PAD ${o.pad.n}`; if (s.on) { brackets(ctx, s.x, s.y, Math.max(4, Math.min(40, (FOCAL * UK * 0.085) / s.z)), [120, 230, 255]); text(ctx, lab, s.x - textWidth(lab) / 2, s.y + 8, [120, 230, 255]); } else rimArrow(ctx, s.a, [120, 230, 255], lab); }
  for (const mk of o.marks || []) { const s = screenOf(cam, mk.p); if (!s.on || (o.hidden && o.hidden(mk.p))) continue; const x = Math.round(s.x), y = Math.round(s.y); for (const [dx, dy] of [[0, -3], [-3, 0], [3, 0], [0, 3], [-1, -2], [1, -2], [-2, -1], [2, -1], [-2, 1], [2, 1], [-1, 2], [1, 2]]) px(ctx, [240, 170, 110], x + dx, y + dy, 0.9); text(ctx, mk.label.toUpperCase().slice(0, 20), x + 6, y - 2, [240, 170, 110], 0.8); }
  // the jump: a diamond where the star is, green when you face it with the way clear, red with something in the way
  if (o.jump) {
    const s = screenOf(cam, v3.add(cam.p, v3.mul(o.jump.dir, 1e7))), col = o.jump.block ? RED : o.jump.aligned ? GREEN : AMBER;
    if (s.on) {
      for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2; line(ctx, col, s.x + Math.cos(a) * 5, s.y + Math.sin(a) * 5, s.x + Math.cos(a + Math.PI / 2) * 5, s.y + Math.sin(a + Math.PI / 2) * 5, 0.9); }
      const lab = o.jump.block ? `${o.jump.block.toUpperCase()} IN THE WAY` : `${o.jump.cross ? 'CROSS' : 'JUMP'} ${o.jump.name.toUpperCase()}`;
      text(ctx, lab, Math.max(2, Math.min(W - textWidth(lab) - 2, s.x - textWidth(lab) / 2)), s.y + 8, col, 0.85);
    } else rimArrow(ctx, s.a, col, 'JUMP');
  }
  if (o.home) { const s = screenOf(cam, o.home.p); if (s.on) brackets(ctx, s.x, s.y, 5, GREEN, 0.8); else rimArrow(ctx, s.a, GREEN, o.home.label); }

  // ── the scanner: what's near, in a flat ellipse below the view ──
  const sx = W / 2, sy = H - 17, srx = 34, sry = 11, range = (c.kind === 'rover' ? 1.5 : c.mode === 'gravity' ? 0 : 8) * (o.radarK || 1);
  if (dash) dashboard(ctx, o, c, tg, W0, t);
  else if (range) put('scanner', sx - srx - 2, sy - sry - 10, srx * 2 + 5, sry * 2 + 20, (ctx, X, Y) => {
    const sx = X + srx + 2, sy = Y + sry + 10; // (from the element's own corner)
    pixelEllipseFill(ctx, [0, 30, 20], sx, sy, srx, sry, 0.45);
    pixelEllipse(ctx, DIM, sx, sy, srx, sry, 0.6);
    rect(ctx, DIM, sx, sy - sry, 1, sry * 2, 0.3); rect(ctx, DIM, sx - srx, sy, srx * 2, 1, 0.3);
    for (const b of o.blips || []) {
      const d = v3.sub(b.p, W0);
      const A = o.nose && o.nose.f ? o.nose : c, lx = v3.dot(d, A.r) / range, lz = v3.dot(d, A.f) / range, ly = v3.dot(d, A.u) / range;
      if (Math.hypot(lx, lz) > 1) continue;
      const qx = sx + lx * srx, qy = sy - lz * sry, top = qy - Math.max(-8, Math.min(8, ly * 10)), bc = b.c || (b.hostile ? RED : [255, 160, 60]);
      rect(ctx, bc, qx, Math.min(qy, top), 1, Math.abs(qy - top) + 1, 0.6);
      if (b.kind === 'object' || b.kind === 'station') rect(ctx, bc, qx - 1, top - 1, 3, 3);
      else rect(ctx, bc, qx - 1, top - 1, 3, 2);
    }
  });
  // the stick, for the mouse
  if (o.stick && (Math.abs(o.stick[0]) > 0.02 || Math.abs(o.stick[1]) > 0.02)) {
    const mx = aim.x + o.stick[0] * 24, my = aim.y - o.stick[1] * 24;
    for (let a = 0; a < Math.PI * 2; a += 0.5) px(ctx, DIM, aim.x + Math.cos(a) * 24, aim.y + Math.sin(a) * 24, 0.35);
    line(ctx, GREEN, aim.x, aim.y, mx, my, 0.35);
    rect(ctx, GREEN, mx - 1, my - 1, 3, 3, 0.8);
  }
  // taking hits: the shield flares blue, the hull red
  if (o.hit) { for (let i = 0; i < 6; i++) { const a = (o.hit === 'shield' ? 0.05 : 0.08) * (1 - i / 6); const col = o.hit === 'shield' ? [110, 170, 255] : [255, 70, 50]; rect(ctx, col, 0, i * 2, W, 2, a); rect(ctx, col, 0, H - i * 2 - 2, W, 2, a); rect(ctx, col, i * 2, 0, 2, H, a); rect(ctx, col, W - i * 2 - 2, 0, 2, H, a); } }
  if (o.interdict) {
    // the contest: your bar and theirs, and the escape vector to hold your nose on
    const it = o.interdict, s5 = `INTERDICTION: ${it.name.toUpperCase()}`, bw = 80;
    const Y = 104, bx2 = Math.max(W / 2 - 46, W / 2 - textWidth(s5) / 2 - 3);
    box(ctx, Math.min(W / 2 - 46, bx2), Y, Math.max(92, textWidth(s5) + 6), 26);
    if (Math.sin(t * 8) > -0.4) text(ctx, s5, W / 2 - textWidth(s5) / 2, Y + 2, RED);
    text(ctx, 'YOU', W / 2 - 44, Y + 11, BLUE); rect(ctx, DIM, W / 2 - 28, Y + 12, bw * 0.8, 3, 0.35); rect(ctx, BLUE, W / 2 - 28, Y + 12, Math.round(bw * 0.8 * Math.min(1, it.me)), 3);
    text(ctx, 'THEM', W / 2 - 44, Y + 18, RED); rect(ctx, DIM, W / 2 - 28, Y + 19, bw * 0.8, 3, 0.35); rect(ctx, RED, W / 2 - 28, Y + 19, Math.round(bw * 0.8 * Math.min(1, it.them)), 3);
    const s6 = screenOf(cam, v3.add(cam.p, v3.mul(it.esc, 1e5)));
    if (s6.on) { for (let a = 0; a < Math.PI * 2; a += 0.4) px(ctx, BLUE, s6.x + Math.cos(a) * 6, s6.y + Math.sin(a) * 6); text(ctx, 'ESCAPE', s6.x - 11, s6.y + 9, BLUE); }
    else rimArrow(ctx, s6.a, BLUE, 'ESCAPE');
  }
  // near a world: the pitch ladder in front of you, and the altitude gauge with the line gravity drive needs
  if (o.horizon) gridSky(ctx, cam, o.horizon, dash ? H * 0.72 : H); // (the world's grid in the sky, under the rungs: src/flight/planet-grid.js)
  if (o.horizon) ladder(ctx, cam, o.horizon, o.nose || cam, aim);
  if (o.horizon && o.horizon.body && o.horizon.body.axis) put('compass-tape', Math.round(W / 2) - 64, 3, 129, 22, (g, X, Y) => compass(g, o.horizon, o.nose || cam, Y + 1, o.wp ? o.wp.bearing : null, X + 64));
  if (o.coords) put('coords', Math.round(W / 2) - 70, 4 + 22, 140, 9, (g, X, Y) => coordsLine(g, o.coords, Y - 22, X + 70)); // (under the heading box; the glide's readout steps down below it)
  // (a ship's status block up at the right, where the layer's too narrow to have it beside the hologram: the gauge stops above it)
  const RL = c.kind === 'ship' ? dashRight(W, H, true) : null, upRight = RL && !RL.beside ? RL.sy : null;
  // (the prompts are the message panel's, bottom left: the altitude gauge stops above the status block alone; its star warning and the glide's are the panel's lines)
  if (o.gauge) {
    const foot = upRight, gx = W - 62, gy = 34;
    put('gauge', gx, gy, 62, 86, (g, X, Y) => gauge(g, o.gauge, foot != null ? foot - gy + Y : null, W - 22 - gx + X, 44 - gy + Y));
  }
  if (o.glide) put('glide', 0, o.coords ? 36 : 26, W, 9, (g, X, Y) => glidePanel(g, o.glide, t, Y, X + W / 2));
  // the reticle: on the ship's boresight (the nose's line, far ahead), which is the middle unless you're looking round or from behind
  const bsk = o.boresight ? { x: o.boresight.x * UK, y: o.boresight.y * UK } : null; // (projected in the picture's pixels)
  const bs = bsk && bsk.x > 4 && bsk.x < W - 4 && bsk.y > 4 && bsk.y < H - 4 ? bsk : bsk ? null : { x: W / 2, y: H / 2 };
  // (as the options set it: the cross, a dot, or none; the guns' own dots below show either way)
  if (bs && reticleStyle !== 'off') {
    const bx = Math.round(bs.x), by = Math.round(bs.y);
    if (reticleStyle === 'dot') { rect(ctx, [0, 0, 0], bx - 1, by - 1, 3, 3, 0.4); rect(ctx, GREEN, bx, by, 1, 1, 0.95); }
    else { rect(ctx, GREEN, bx - 5, by, 3, 1, 0.7); rect(ctx, GREEN, bx + 3, by, 3, 1, 0.7); rect(ctx, GREEN, bx, by - 5, 1, 3, 0.7); rect(ctx, GREEN, bx, by + 3, 1, 3, 0.7); }
  }
  // the hardpoints out: curved brackets either side of the reticle, as Elite's: down the left the primary trigger's
  // weapons, down the right the secondary's, each a stretch of the arc lit as far as its charge or its rounds go, the
  // count beside its end; faint while they're coming out or going in
  if (bs && o.hpGroups && o.hardpoints) {
    const bx = Math.round(bs.x), by = Math.round(bs.y), R = 24, al = o.hardpoints === 'DEPLOYED' ? 1 : 0.45;
    o.hpGroups.forEach((g, side) => {
      const sgn = side ? 1 : -1, n = Math.max(1, g.length), span = 0.95, gap = 0.06, seg = (span - gap * (n - 1)) / n;
      g.forEach((w, i) => {
        const a0 = -span / 2 + i * (seg + gap), a1 = a0 + seg, steps = Math.max(4, Math.round(seg * R));
        for (let k = 0; k <= steps; k++) {
          const a = a0 + ((a1 - a0) * k) / steps, x = Math.round(bx + sgn * Math.cos(a) * R), y = Math.round(by + Math.sin(a) * R);
          const lit = k / steps <= clamp01(w.k);
          rect(ctx, [0, 0, 0], x - 1, y, 3, 1, 0.25 * al);
          rect(ctx, lit ? (w.c || AMBER) : DIM, x, y, 1, 1, (lit ? 0.9 : 0.35) * al);
        }
        // the count, at its lower end, outside the arc
        if (w.txt) { const a = a1, x = Math.round(bx + sgn * (Math.cos(a) * R + 3)), y = Math.round(by + Math.sin(a) * R - 2); text(ctx, w.txt, sgn > 0 ? x : x - textWidth(w.txt), y, w.c || AMBER, 0.75 * al); }
      });
      // a short cap at each end of the bracket
      for (const a of [-span / 2 - 0.04, span / 2 + 0.04]) rect(ctx, DIM, Math.round(bx + sgn * Math.cos(a) * (R - 1)), Math.round(by + Math.sin(a) * (R - 1)), 1, 1, 0.6 * al);
    });
  }
  // where the ship is going: a ring with wings where its course leads, when that's off the nose (sliding, drifting)
  if (o.path) {
    const px0 = Math.round(o.path.x * UK), py0 = Math.round(o.path.y * UK), off = Math.hypot(px0 - aim.x, py0 - aim.y);
    if (off > 3 && px0 > 8 && py0 > 8 && px0 < W - 8 && py0 < H - 8) {
      pixelEllipse(ctx, GREEN, px0, py0, 3, 3, 0.85);
      rect(ctx, GREEN, px0 - 7, py0, 4, 1, 0.85); rect(ctx, GREEN, px0 + 4, py0, 4, 1, 0.85); rect(ctx, GREEN, px0, py0 - 6, 1, 3, 0.85);
    }
  }
  // a kinetic weapon's lead: a small ring where the nose must point for the rounds to meet the target
  if (o.lead) {
    const lx = Math.round(o.lead.x * UK), ly = Math.round(o.lead.y * UK);
    if (lx > 3 && ly > 3 && lx < W - 3 && ly < H - 3) { pixelEllipse(ctx, [0, 0, 0], lx, ly, 4, 4, 0.4); pixelEllipse(ctx, [255, 120, 90], lx, ly, 3, 3, 0.95); }
  }
  // a dot for each gun, where its own line is: lit for the fire group that's selected
  for (const d of o.gunDots || []) {
    const x = Math.round(d.x * UK), y = Math.round(d.y * UK);
    if (x < 1 || y < 1 || x >= W - 2 || y >= H - 2) continue;
    // (a gun laid on the target by its gimbal or turret, red; one its own hull blocks, dim with a cross)
    const col = d.kind === 'laser' ? [255, 140, 40] : d.kind === 'lock' ? [255, 90, 70] : d.kind === 'mining' ? [255, 190, 110] : DIM; // (orange, as the HUD's own)
    if (d.kind === 'blocked') { for (const k of [-1, 0, 1]) { rect(ctx, DIM, x + k, y + k, 1, 1, 0.8); rect(ctx, DIM, x + k, y - k, 1, 1, 0.8); } continue; }
    // a small ring with a dark middle, on a dark backing so it holds over a bright hull or star
    const a = d.kind === 'dim' ? 0.5 : 1;
    rect(ctx, [0, 0, 0], x - 2, y - 2, 5, 5, d.kind === 'dim' ? 0.2 : 0.45);
    for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) rect(ctx, col, x + dx, y + dy, 1, 1, a * (dx && dy ? 0.6 : 1));
  }

  // ── what just happened, what's live now, what you can do: the message panel, bottom left over the dashboard (src/flight/msgpanel.js) ──
  // (its foot over the dashboard, or over the target's box without one; its top under the left column; clear of the reticle's column, and left of the
  // docked menu when that is up; the help, while it's up, widens it)
  {
    const foot = H - (dash ? 53 : 42), top = Math.max(leftFoot + 3, 24), M = panelModel(o);
    const narrow = o.dockBox ? Math.max(60, Math.min(panelMaxW(W, H), o.dockBox.x - 6)) : panelMaxW(W, H);
    const P = layoutPanel(M, widthFor(M, narrow, W - 8), foot - top);
    if (P) put('msgpanel', 2, foot - P.h, P.w, P.h, (g, X, Y) => drawPanel(g, P, X, Y, t));
  }
}
/** The height of the left column's vitals (the GUNS bar and the kit with a dashboard; the bars, the power pips and the kit without one). */
function vitalsHeight(o, c, dash) {
  let h = 1;
  for (const [lab, v] of [['O2', c.kind === 'suit' ? c.o2 : undefined], ['SHLD', c.kind === 'ship' ? c.shield : undefined], ['HULL', c.hull], ['FUEL', c.fuel], ['GUNS', c.kind === 'ship' && c.cap < 0.999 ? c.cap : undefined], ['HEAT', c.heat > 0.02 ? 1 : undefined]]) if (v !== undefined && !(dash && lab !== 'GUNS')) h += 9;
  if (dash && o.kit) h += 10;
  if (!dash && c.kind === 'ship' && c.pips) h += pipGeom({ w: 11, h: 2, gap: 1, cg: 2, label: 'full', pad: 'right' }).h + 4 + (o.kit ? 10 : 0);
  return h;
}
