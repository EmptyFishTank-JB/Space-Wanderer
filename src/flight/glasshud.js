// The Beetle's HUD on its windshield (docs/vehicles/beetle/glass-hud/README.md): in the cockpit view the rover's screen HUD is not drawn over the picture; what it said is drawn here into
// the glass's own textures, in one emissive HUD color, with the game's pixel font (src/render/gfx.js), a texel to a picture pixel at least:
//   text tiles   heading (the compass tape and the waypoint's bearing), nav (waypoint, distance, ETA, where you are), attitude (pitch, roll, the slope, the tip warning),
//                comms (the last lines), prompts (what the buttons do now, the glyphs of the input in use: they come in already worded by promptOf) and status (fuel, kit, lights, warnings)
//                -- each a small live texture the card sends again when its `rev` moves, redrawn at most TEXT_HZ times a second and only when what it says changed;
//   the sheet    one texture over the whole HUD area, angle for angle, where the conformal markers are drawn (the waypoint's diamond with its distance, the ship and lift,
//                the target's brackets, the marks): redrawn when a marker has moved by a texel, never read back. The model lays it on the glass as a grid of quads whose texels run
//                in degrees from the driver's eye (src/vehicles/trailglass.js hudGrid), so a marker is on the glass where the thing it marks is seen through it.
// Where the places are is the layout's (assets/vehicles/trailglass-beetle/layout.json `readouts`) over the game's defaults (src/vehicles/beetle-hud-layout.js). Texels left clear (alpha 0) are not
// drawn (the card drops texels under half alpha), and a text tile's backing is a 50% checker of dark texels: the HUD is part see-through, and reads on bright sky and on dark ground alike. Pure: no DOM.
import { rect, text, textWidth } from '../render/gfx.js';
import { PixelCtx } from '../vehicles/screens.js';
import { wrapLines, flagList, fmtEta, fmtAlt, RED } from './hud.js';
import { altitude } from './craft.js';
import { fmtGround } from './waypoint.js';
import { FOV_REF } from '../render/celestial.js';
import { hudTiles, hudArea, tileTexels, hudColor, DEFAULT_TILES } from '../vehicles/beetle-hud-layout.js';

export const TEXT_TILES = Object.keys(DEFAULT_TILES);
/** The marker sheet's name among the screens' textures, and its texels to a degree (a degree is about 3.9 px at the picture's 320: celestial.js FOCAL). */
export const MARKER_TILE = 'hud_markers';
export const TEXELS_PER_DEG = 3.9;
/** The same at a lens (k: its focal length over the default's, celestial.js FOCAL / FOCAL_REF): the sheet's and the tiles' texels follow the live lens, so they stay a texel to a picture pixel (the FIELD OF VIEW setting). */
export const texelsPerDeg = (k = 1) => TEXELS_PER_DEG * (k > 0 ? k : 1);
/** A lens's (radians across) focal length over the default's, and in the steps the HUD's textures are made again at (a twentieth of it): rebuilt when the step changes. */
export const lensK = (rad = FOV_REF) => Math.tan(FOV_REF / 2) / Math.tan(rad / 2);
export const lensStep = (rad = FOV_REF) => Math.round(lensK(rad) * 20);
export const TEXT_HZ = 10;
const BACK = [3, 5, 5];
const D2R = Math.PI / 180;

const mulc = (c, k) => [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)];
/** The one HUD color in its three strengths: lit, dim, and bright (toward white, for the thing to look at). */
export const inks = (hud) => ({ lit: hud, dim: mulc(hud, 0.72), bright: [Math.round(hud[0] + (255 - hud[0]) * 0.55), Math.round(hud[1] + (255 - hud[1]) * 0.55), Math.round(hud[2] + (255 - hud[2]) * 0.55)] });

/** The glass HUD's textures and what they were last drawn from: { tex, ctx, layout: tiles, area, ink, at (per tile: when drawn), key (per tile), marks: { w, h, area } }. */
export function newGlassHud(layout = null, style = 'classic', k = 1) {
  const tiles = hudTiles(layout), area = hudArea(layout), S = { tex: {}, ctx: {}, tiles, area, hud: hudColor(layout, style), style, at: {}, key: {}, drawn: {}, k, lens: Math.round(k * 20), tpd: texelsPerDeg(k) };
  for (const name of TEXT_TILES) {
    const [w, h] = tileTexels(tiles[name], k), ctx = new PixelCtx(w, h);
    S.ctx[name] = ctx; S.tex[name] = { w, h, data: ctx.data, wrap: false, live: true, rev: 1 };
  }
  const mw = Math.round((area.right_degrees[1] - area.right_degrees[0]) * S.tpd), mh = Math.round((area.up_degrees[1] - area.up_degrees[0]) * S.tpd), mc = new PixelCtx(mw, mh);
  S.ctx[MARKER_TILE] = mc; S.tex[MARKER_TILE] = { w: mw, h: mh, data: mc.data, wrap: false, live: true, rev: 1 };
  return S;
}

// ───────── the numbers ─────────
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** The heading over the ground (0 north, 90 east) of a nose f, with the world's axis and the local up: degrees, or null (over a pole). */
export function headingOf(axis, up, f) {
  let north = sub(axis, up.map((x) => x * dot(axis, up)));
  if (len(north) < 1e-6) return null;
  north = norm(north);
  const east = cross(north, up);
  let fwd = sub(f, up.map((x) => x * dot(f, up)));
  if (len(fwd) < 1e-3) return null;
  fwd = norm(fwd);
  return ((Math.atan2(dot(fwd, east), dot(fwd, north)) / D2R) + 360) % 360;
}
/** Pitch, roll (degrees; nose up +, starboard down +) and the slope (the angle between the up of the rover and the up of the world there) of a frame { f, r, u } over a local up. */
export function attitudeOf(fr, up) {
  const cl = (x) => Math.max(-1, Math.min(1, x));
  return { pitch: Math.asin(cl(dot(fr.f, up))) / D2R, roll: -Math.asin(cl(dot(fr.r, up))) / D2R, slope: Math.acos(cl(dot(fr.u, up))) / D2R };
}
/** Where the rover is in danger of going over: a warning from this slope or roll, and the danger from this one (degrees). */
export const TIP = { warn: 22, danger: 32 };
export const tipLevel = (a) => { const m = Math.max(Math.abs(a.roll), Math.abs(a.pitch), a.slope); return m >= TIP.danger ? 2 : m >= TIP.warn ? 1 : 0; };
/** A world point's direction from the eye, as degrees right and up of the nose: or null (behind). fr: { p (the rover's, km), f, r, u }, eye: the seat's [fore, starboard, up] m. */
export function anglesTo(p, fr, eye) {
  const e = [fr.p[0] + (fr.f[0] * eye[0] + fr.r[0] * eye[1] + fr.u[0] * eye[2]) * 0.001, fr.p[1] + (fr.f[1] * eye[0] + fr.r[1] * eye[1] + fr.u[1] * eye[2]) * 0.001, fr.p[2] + (fr.f[2] * eye[0] + fr.r[2] * eye[1] + fr.u[2] * eye[2]) * 0.001];
  const d = sub(p, e), x = dot(d, fr.f), y = dot(d, fr.r), z = dot(d, fr.u);
  if (x <= 1e-9) return null;
  return { right: Math.atan2(y, x) / D2R, up: Math.atan2(z, Math.hypot(x, y)) / D2R, km: len(d) };
}

/**
 * What the glass says, from the HUD's options (pilot.js hudOpts: o) and the rover: g = { fr (the rover's world frame { p, f, r, u }), eye ([fore, starboard, up] m), up (the local up, a unit vector, or null), axis (the world's), speed (m/s), t (s) }.
 * Plain data: { heading, wpBearing, nav, attitude, comms, prompts, status, markers: [{ kind, right, up, label, sub, behind }] }.
 */
export function glassData(o, g) {
  const c = o.craft, out = { heading: null, wpBearing: null, nav: null, attitude: null, comms: [], prompts: [], status: [], markers: [] };
  if (g.up && g.axis) out.heading = headingOf(g.axis, g.up, g.fr.f);
  if (o.wp) {
    out.wpBearing = Number.isFinite(o.wp.bearing) ? o.wp.bearing : null;
    out.nav = { name: String(o.wp.name || 'WAYPOINT').toUpperCase(), dist: fmtGround(o.wp.d), eta: g.speed > 0.5 ? fmtEta((o.wp.d * 1000) / g.speed) : '--', arrived: !!o.wp.arrived, bearing: out.wpBearing };
  }
  out.coords = o.coords && o.coords.text ? o.coords.text.toUpperCase().split(' ') : null;
  if (g.up) { out.attitude = attitudeOf(g.fr, g.up); out.attitude.tip = tipLevel(out.attitude); }
  // comms: the toast or the craft's message first among the lines, then the radio, newest last
  const msg = c.msgT > 0 && c.msg ? c.msg : o.toast;
  out.comms = (o.comms || []).slice(-4).map((m) => ({ s: `${String(m.who).toUpperCase()}: ${String(m.text).toUpperCase()}`, age: m.age, you: m.who === 'you' }));
  if (msg) out.comms.push({ s: String(msg).toUpperCase(), age: 0, you: true });
  out.prompts = [...(o.help || []), ...(o.prompts || [])].map(String); // (the help's lines, while it is up, are paged in with the prompts)
  const fuel = c.fuel ?? 1, flags = flagList(o, c, true, g.t).map(([s, col]) => ({ s: s.replace(/ \u00b7 /g, ' ').replace(/ DEG$/, ''), warn: col === RED || /STRESS|OVERDUE|WANTED|LOW/.test(s) }));
  const sc = o.scene, where = !sc ? null : c.fr.kind === 'station' ? sc.station.name : c.fr.kind === 'spin' || c.fr.kind === 'body' ? `NEAR ${sc.byId[c.fr.id].name}` : sc.sys.name;
  if (where) out.status.push({ s: String(where).toUpperCase(), dim: true });
  out.status.push({ s: `FUEL ${Math.round(Math.max(0, Math.min(1, fuel)) * 100)}%`, warn: fuel < 0.2 });
  if (c.heat > 0.5) out.status.push({ s: `HEAT ${Math.round(c.heat * 100)}%`, warn: c.heat > 0.75 });
  { const al = sc ? altitude(sc, c) : null; if (al && al.alt < 200) { if (al.alt > 0.003) out.status.push({ s: `ALT ${fmtAlt(al.alt, al.body)}`, warn: false }, { s: `V/S ${Math.round(al.vs * 1000)} M/S`, warn: al.vs < -0.007 && al.alt < 1 }); out.status.push({ s: `G ${(al.body.g / 9.81).toFixed(2)}`, dim: true }); } }
  if (typeof c.hull === 'number' && c.hull < 0.4) out.status.push({ s: `HULL ${Math.round(c.hull * 100)}%`, warn: true });
  out.status.push(...flags);
  // the markers: the waypoint, the ship and its lift, the target, the marks; each where its direction crosses the glass, if it is in the HUD area
  const at = (p) => (p ? anglesTo(p, g.fr, g.eye) : null);
  if (o.wp && o.wp.p) { const a = at(o.wp.p); if (a) out.markers.push({ kind: 'wp', ...a, label: fmtGround(o.wp.d), sub: out.nav && out.nav.name }); }
  if (o.home && o.home.p) { const a = at(o.home.p); if (a) out.markers.push({ kind: 'home', ...a, label: fmtGround(a.km), sub: o.home.label || 'SHIP' }); }
  // (the waypoint as the target is the waypoint's diamond: not bracketed over it as well)
  if (o.target && o.target.p && !(o.wp && o.target.wp && o.target.wp.id === o.wp.id)) { const a = at(o.target.p); if (a) out.markers.push({ kind: 'target', ...a, label: fmtGround(a.km), sub: String(o.target.name || '').toUpperCase().slice(0, 16), behind: !!o.target.behind }); }
  for (const m of o.marks || []) { const a = at(m.p); if (a && a.km < 40) out.markers.push({ kind: 'mark', ...a, label: '', sub: String(m.label || '').toUpperCase().slice(0, 12) }); }
  return out;
}

// ───────── the drawing ─────────
const fit = (s, px) => { let r = String(s); while (r.length > 1 && textWidth(r) > px) r = r.slice(0, -1); return r; };
const ink = (S) => inks(S.hud);
/** A text tile cleared: transparent, with the dark checker under what is to be drawn (the whole tile). */
function clearBack(ctx, quarter = false) {
  ctx.data.fill(0);
  const dark = (255 << 24) | (BACK[2] << 16) | (BACK[1] << 8) | BACK[0];
  // (half the texels dark, a checker; or a quarter, every other texel of every other row: a thin tile such as the heading tape, over the road ahead)
  if (quarter) { for (let y = 0; y < ctx.h; y += 2) for (let x = (y & 2) ? 1 : 0; x < ctx.w; x += 2) ctx.data[y * ctx.w + x] = dark; return; }
  for (let y = 0; y < ctx.h; y++) for (let x = (y & 1); x < ctx.w; x += 2) ctx.data[y * ctx.w + x] = dark;
}
/** A solid dark box (the text's own ground, where a checker would make it noisy). */
const solid = (ctx, x, y, w, h) => rect(ctx, BACK, x, y, w, h);
const blink = (t, hz = 3) => Math.sin(t * hz * 2 * Math.PI) > 0;

function drawHeading(ctx, d, I, t) {
  const w = ctx.w, h = ctx.h, cx = Math.round(w / 2), tall = h >= 14, span = 30, kpd = (w - 2) / (span * 2), y0 = tall ? 6 : 0;
  clearBack(ctx, true);
  if (d.heading == null) { text(ctx, '---', cx - 5, tall ? 0 : 1, I.dim); return; }
  const hd = d.heading;
  for (let a = Math.ceil((hd - span) / 5) * 5; a <= hd + span; a += 5) {
    const x = Math.round(cx + (a - hd) * kpd), dd = ((a % 360) + 360) % 360, major = dd % 30 === 0, mid = dd % 10 === 0;
    rect(ctx, major ? I.lit : I.dim, x, y0, 1, major ? 3 : mid ? 2 : 1);
    if (major && h >= y0 + 8) { const lab = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[dd] ?? String(dd / 10).padStart(2, '0'); text(ctx, lab, x - Math.floor(textWidth(lab) / 2), y0 + 4, I.lit); }
  }
  // the waypoint's bearing: a diamond on the tape, or at its end with an arrow when it is off the tape
  if (d.wpBearing != null) {
    const df = ((d.wpBearing - hd + 540) % 360) - 180, on = Math.abs(df) <= span, X = Math.round(cx + Math.max(-span, Math.min(span, df)) * kpd), y = y0 - (tall ? 1 : 0);
    for (const [dx, dy] of [[0, 0], [-1, 1], [1, 1], [-2, 2], [2, 2], [-1, 3], [1, 3], [0, 4]]) rect(ctx, I.bright, X + dx, y + dy - 0, 1, 1);
    if (!on) rect(ctx, I.bright, X + (df > 0 ? 3 : -4), y + 1, 1, 3);
  }
  if (tall) { const hs = String(Math.round(hd) % 360).padStart(3, '0'); solid(ctx, cx - Math.floor(textWidth(hs) / 2) - 1, 0, textWidth(hs) + 2, 7); text(ctx, hs, cx - Math.floor(textWidth(hs) / 2), 0, I.bright); rect(ctx, I.bright, cx, 5, 1, 1); } else rect(ctx, I.bright, cx, 0, 1, 3);
}
function lines(ctx, rows, I, x = 2, y = 2, pitch = 7) {
  let yy = y;
  for (const r of rows) { if (yy + 5 > ctx.h) break; const s = fit(r.s, ctx.w - x - 1); solid(ctx, x - 1, yy - 1, textWidth(s) + 2, 7); text(ctx, s, x, yy, r.c || I.lit); yy += pitch; } // (each line on its own dark bar: the checker round them lets the world through)
}
function drawNav(ctx, d, I, t) {
  clearBack(ctx);
  const rows = [];
  if (d.nav) {
    const n = d.nav;
    rows.push({ s: `WP ${n.name}`, c: I.bright }, { s: `DIST ${n.dist}`, c: n.arrived ? I.bright : I.lit }, { s: `ETA ${n.eta}`, c: I.lit });
  } else rows.push({ s: 'NO WAYPOINT', c: I.dim });
  if (d.coords) for (const s of d.coords) rows.push({ s, c: I.dim });
  lines(ctx, rows, I);
}
function drawAttitude(ctx, d, I, t) {
  clearBack(ctx);
  const a = d.attitude;
  if (!a) { text(ctx, 'NO GROUND', 2, 2, I.dim); return; }
  const w = ctx.w, h = ctx.h, R = Math.min(6, Math.floor((h - 4) / 2)), cx = 2 + R + 1, cy = Math.floor(h / 2), warn = a.tip > 0, flash = a.tip === 2 ? blink(t, 4) : true;
  solid(ctx, cx - R - 1, cy - R - 1, R * 2 + 3, R * 2 + 3);
  // the horizon in the ball: tilted by the roll, moved by the pitch (a pixel to 2 degrees)
  const ro = (a.roll * D2R), off = Math.max(-R + 1, Math.min(R - 1, a.pitch / 2.5)), co = Math.cos(ro), si = Math.sin(ro);
  for (let i = -R; i <= R; i++) {
    const x = Math.round(cx + i * co + off * si), y = Math.round(cy - i * si + off * co);
    if (Math.hypot(x - cx, y - cy) <= R + 0.5) rect(ctx, I.lit, x, y, 1, 1);
  }
  // the ball's rim, and the rover's wings
  for (let k = 0; k < 24; k++) { const q = (k / 24) * Math.PI * 2; rect(ctx, warn && flash ? I.bright : I.dim, Math.round(cx + Math.cos(q) * (R + 1)), Math.round(cy + Math.sin(q) * (R + 1)), 1, 1); }
  rect(ctx, I.bright, cx - 3, cy, 2, 1); rect(ctx, I.bright, cx + 2, cy, 2, 1); rect(ctx, I.bright, cx, cy - 1, 1, 1);
  const x0 = cx + R + 4, sg = (v) => `${v < 0 ? '-' : '+'}${String(Math.min(99, Math.abs(Math.round(v)))).padStart(2, '0')}`;
  solid(ctx, x0 - 1, 1, Math.min(w - x0 + 1, textWidth('P+00') + 2), 15);
  text(ctx, `P${sg(a.pitch)}`, x0, 2, Math.abs(a.pitch) >= TIP.warn ? I.bright : I.lit);
  text(ctx, `R${sg(a.roll)}`, x0, 9, Math.abs(a.roll) >= TIP.warn ? I.bright : I.lit);
  if (warn) { if (flash) { solid(ctx, x0 - 1, h - 8, Math.min(w - x0, textWidth('TIP!') + 2), 7); text(ctx, 'TIP!', x0, h - 7, I.bright); } } else text(ctx, `S${String(Math.min(99, Math.round(a.slope))).padStart(2, '0')}`, x0, 16, I.dim);
}
function drawComms(ctx, d, I, t) {
  clearBack(ctx);
  const per = Math.max(8, Math.floor((ctx.w - 4) / 4)), n = Math.max(1, Math.floor((ctx.h - 1) / 7)), rows = [];
  for (const m of d.comms) wrapLines(m.s, per).slice(0, 2).forEach((l, k) => rows.push({ s: k ? ` ${l}` : l, c: m.age > 12 ? I.dim : m.you ? I.bright : I.lit }));
  lines(ctx, rows.slice(-n), I, 2, 2);
}
function drawPrompts(ctx, d, I, t) {
  clearBack(ctx);
  const n = Math.max(1, Math.floor((ctx.h - 1) / 7)), ps = d.prompts, pages = Math.max(1, Math.ceil(ps.length / n)), page = Math.floor(t / 2.5) % pages;
  lines(ctx, ps.slice(page * n, page * n + n).map((s) => ({ s, c: I.bright })), I, 2, 2);
}
function drawStatus(ctx, d, I, t) {
  clearBack(ctx);
  const n = Math.max(1, Math.floor((ctx.h - 1) / 7)), ss = d.status, pages = Math.max(1, Math.ceil(ss.length / n)), page = Math.floor(t / 3) % pages, on = blink(t, 2.5);
  let y = 2;
  for (const r of ss.slice(page * n, page * n + n)) {
    const s = fit(r.s, ctx.w - 5);
    solid(ctx, 1, y - 1, textWidth(s) + 2, 7);
    if (r.warn && on) { rect(ctx, I.lit, 1, y - 1, textWidth(s) + 2, 7); text(ctx, s, 2, y, BACK); } else text(ctx, s, 2, y, r.warn ? I.bright : r.dim ? I.dim : I.lit); // (a warning blinks in inverse: dark on the lit bar)
    y += 7;
  }
  if (pages > 1) for (let i = 0; i < pages; i++) rect(ctx, i === page ? I.lit : I.dim, ctx.w - 3, 2 + i * 2, 1, 1);
}
const DRAW = { heading: drawHeading, nav: drawNav, attitude: drawAttitude, comms: drawComms, prompts: drawPrompts, status: drawStatus };

/** What each text tile's picture depends on: a string, equal while the tile would look the same (the time only where the tile moves with it). */
export function tileKeys(d, t) {
  const sec = (k) => Math.floor(t * k);
  return {
    heading: `${d.heading == null ? '-' : Math.round(d.heading)}|${d.wpBearing == null ? '-' : Math.round(d.wpBearing)}`,
    nav: JSON.stringify([d.nav && [d.nav.name, d.nav.dist, d.nav.eta], d.coords]),
    attitude: d.attitude ? `${Math.round(d.attitude.pitch)}|${Math.round(d.attitude.roll)}|${Math.round(d.attitude.slope)}|${d.attitude.tip}|${d.attitude.tip === 2 ? sec(8) : 0}` : '-',
    comms: JSON.stringify(d.comms.map((m) => [m.s, m.age > 12])),
    prompts: `${JSON.stringify(d.prompts)}|${d.prompts.length > 1 ? sec(0.4) : 0}`,
    status: `${JSON.stringify(d.status)}|${d.status.some((r) => r.warn) ? sec(5) : 0}|${d.status.length > 4 ? sec(0.33) : 0}`,
  };
}
/**
 * Draw what changed. Each text tile is redrawn when its key moved, and not oftener than TEXT_HZ times a second; the marker sheet whenever a marker moved a texel. Returns the names redrawn.
 * d: glassData(...), t: seconds.
 */
export function drawGlassHud(S, d, t) {
  const I = ink(S), keys = tileKeys(d, t), done = [];
  for (const name of TEXT_TILES) {
    const last = S.at[name];
    if (last !== undefined && (t - last < 1 / TEXT_HZ - 1e-9 || S.key[name] === keys[name])) continue;
    DRAW[name](S.ctx[name], d, I, t); S.tex[name].rev++; S.at[name] = t; S.key[name] = keys[name]; done.push(name);
  }
  if (drawMarkers(S, d, I, t)) done.push(MARKER_TILE);
  return done;
}

// ───────── the conformal markers ─────────
function diamond(ctx, x, y, r, c) {
  for (let i = 0; i <= r; i++) for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) rect(ctx, c, x + sx * i, y + sy * (r - i), 1, 1);
}
function brackets(ctx, x, y, s, c) {
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { rect(ctx, c, x + dx * s - (dx > 0 ? 2 : 0), y + dy * s, 3, 1); rect(ctx, c, x + dx * s, y + dy * s - (dy > 0 ? 2 : 0), 1, 3); }
}
/** A label in a dark box, centered at x (or its left at x if left), clear of the sheet's edge. */
function tag(ctx, s, x, y, c, left = false) {
  if (!s) return;
  const wd = textWidth(s), x0 = Math.max(1, Math.min(ctx.w - wd - 2, left ? x : Math.round(x - wd / 2)));
  solid(ctx, x0 - 1, y - 1, wd + 2, 7); text(ctx, s, x0, y, c);
}
/** The markers' drawing: the texel each is at, and what each says. Returns false when the sheet would look as it does (nothing drawn); the sheet is cleared and drawn again otherwise. */
export function drawMarkers(S, d, I, t) {
  const ctx = S.ctx[MARKER_TILE], A = S.area, [r0] = A.right_degrees, [, u1] = A.up_degrees, list = [];
  for (const m of d.markers) {
    const x = Math.round((m.right - r0) * S.tpd), y = Math.round((u1 - m.up) * S.tpd);
    if (x < 2 || y < 2 || x > ctx.w - 3 || y > ctx.h - 3) continue; // (clipped to the HUD area: not drawn over a pillar)
    list.push({ ...m, x, y });
  }
  const pulse = Math.floor(t * 2) & 1, sig = JSON.stringify(list.map((m) => [m.kind, m.x, m.y, m.label, m.sub, m.behind, m.kind === 'wp' ? pulse : 0]));
  if (sig === S.drawn.markers) return false;
  S.drawn.markers = sig;
  ctx.data.fill(0);
  for (const m of list) {
    const c = m.behind ? I.dim : I.bright;
    if (m.kind === 'wp') { diamond(ctx, m.x, m.y, 4, c); diamond(ctx, m.x, m.y, 5, pulse ? I.lit : I.dim); rect(ctx, c, m.x, m.y, 1, 1); tag(ctx, m.label, m.x, m.y + 8, c); }
    else if (m.kind === 'home') { rect(ctx, c, m.x - 3, m.y - 3, 7, 1); rect(ctx, c, m.x - 3, m.y + 3, 7, 1); rect(ctx, c, m.x - 3, m.y - 2, 1, 5); rect(ctx, c, m.x + 3, m.y - 2, 1, 5); rect(ctx, c, m.x, m.y, 1, 1); tag(ctx, `${m.sub} ${m.label}`, m.x, m.y + 6, c); }
    else if (m.kind === 'target') { brackets(ctx, m.x, m.y, 6, c); tag(ctx, m.sub, m.x, m.y - 14, c); tag(ctx, m.label, m.x, m.y + 8, c); }
    else { rect(ctx, I.lit, m.x - 2, m.y, 5, 1); rect(ctx, I.lit, m.x, m.y - 2, 1, 5); tag(ctx, m.sub, m.x + 4, m.y - 3, I.lit, true); }
  }
  S.tex[MARKER_TILE].rev++;
  return true;
}
