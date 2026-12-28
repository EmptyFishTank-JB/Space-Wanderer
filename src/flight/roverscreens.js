// The Trailglass Beetle's windshield readouts (assets/vehicles/trailglass-beetle/layout.json `readouts`: six tiles placed by angle from the driver's eye on the bent glass), drawn live:
// the speed, the power distributor and the hull (pips_speed_hull), the wave scanner strip (waves), the wheels (wheels), the map (map), the aft camera (aft_camera) and the ship's distance
// and bearing (ship). Each is a little texture of texels (a plain Uint32Array, the card sends it up again when its `rev` moves: a live texture, as the racers' cockpit screens,
// src/vehicles/screens.js); the model draws a quad for each where the layout puts it (src/vehicles/trailglass-draw.js). The drawing is the game's own pixel drawing (src/render/gfx.js). Pure: no DOM.
import { rect } from '../render/gfx.js';
import { text, textWidth, line, HiCtx } from './hudfont.js';
import { newGlassHud, holoFinish } from './glasshud.js';

/** Each tile's texels (w x h): about two to a pixel at the 320 wide picture (the tile's size at arm's length from the layout, doubled). */
export const TILE_SIZE = { pips_speed_hull: [80, 32], waves: [80, 8], wheels: [32, 30], map: [40, 32], aft_camera: [64, 30], ship: [36, 30] };
const C = { bg: [6, 18, 24], grid: [18, 44, 54], white: [226, 244, 250], dim: [96, 140, 150], cyan: [100, 220, 255], amber: [245, 190, 90], green: [120, 240, 170], red: [255, 96, 80] };
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** A tile's texel where the card's own picture shows (alpha 1 of 255, black: gpu-models-draw.js FEED_KEY_ALPHA): the aft camera's, drawn by the card (card-feed.js). */
export const FEED_KEY = 0x01000000;
/** How often the six tiles are drawn again at most (a second's tenth: the numbers on them do not move faster than that can be read), and the glass HUD's text tiles (glasshud.js TEXT_HZ) the same. */
export const TILE_HZ = 10;
/**
 * The live textures: { name: { w, h, data, wrap: false, live: true, rev }, ... } with their drawing contexts (.ctx by name): the six tiles of the first handover, and the glass HUD's
 * (src/flight/glasshud.js: the text tiles and the markers' sheet; S.glass), their places the layout's over the defaults (layout: the model's layout.json; style: the HUD style set).
 */
export function newRoverScreens(layout = null, style = 'classic', opts = {}) {
  const k = opts.scale > 1 ? opts.scale : 1, S = { tex: {}, ctx: {}, keys: {}, lastT: undefined, k, holo: !!opts.holo && !opts.screen, screen: !!opts.screen };
  // (opts: { scale (the render scale: k texels to a picture pixel, and the font and strokes finer with them), holo (the hologram placement), screen (the flat screen display, src/flight/roverhud.js:
  // only the aft camera's tile is drawn here, as the cab's small monitor; the rest is drawn flat on the UI layer) }; the tile's picture pixels are the texels it had at 1x)
  for (const [name, [w, h]] of Object.entries(TILE_SIZE)) { const ctx = new HiCtx(w, h, k); ctx.clear(C.bg); S.ctx[name] = ctx; S.tex[name] = { w: ctx.tw, h: ctx.th, data: ctx.data, wrap: false, live: true, rev: 1 }; }
  S.glass = newGlassHud(layout, style, { ...opts, holo: S.holo }); S.glass.screen = S.screen; // (readoutPolys reads the placement off the glass's)
  Object.assign(S.tex, S.glass.tex); Object.assign(S.ctx, S.glass.ctx);
  return S;
}
/** Whether the six tiles are due (the first time, then each TILE_HZ-th of a second; time run back counts as due): ask before the aft camera's picture is read for them. */
export const roverScreensDue = (S, t) => S.lastT === undefined || !(t - S.lastT < 1 / TILE_HZ - 1e-9) || t < S.lastT;

/**
 * Draw the tiles from the rover's numbers: d = { speed (m/s), top (m/s), hull (0..1), pips [sys, eng, wpn] (half pips, 0..8), steer (rad, front wheels), travel [six wheels' m], scan: [{ a, k, c }],
 * lift: { distance (m), bearing (deg) } or null, rear: { w, h, data (Uint8ClampedArray RGBA) } or null (the aft camera's picture), rearCard (true: the card draws the aft camera's
 * picture into its tile, only the label is drawn here), t (s) }.
 */
export function drawRoverScreens(S, d) {
  if (!roverScreensDue(S, d.t || 0)) return S.tex;
  S.lastT = d.t || 0;
  if (S.holo && (S.glass.power < 1 || !S.glass.settled)) S.keys = {}; // (the hologram powering on: every tile drawn again, with its shimmer, until it is up, and once clean after)
  const fresh = (n) => { const c = S.ctx[n]; c.clear(C.bg); S.tex[n].rev++; if (S.holo) pending.push(c); return c; };
  const pending = [], fin = () => { if (S.holo) for (const c of pending) holoFinish(c, { dim: C.dim, bright: C.white }, S.glass.power); }; // (the hologram's frame on each tile drawn)
  // (a tile is drawn again only when what it shows moved: a key of its numbers, rounded to what its texels can say)
  const q = (x, k = 1) => Math.round((x || 0) * k);
  const moved = (n, key) => { if (S.screen && n !== 'aft_camera') return false; if (S.keys[n] === key) return false; S.keys[n] = key; return true; }; // (the screen display: the aft camera's tile alone, the rest is the UI layer's)
  if (moved('pips_speed_hull', `${q(Math.abs(d.speed || 0) * 3.6)}|${q(d.speed) < 0}|${q(d.top)}|${(d.pips || []).join()}|${q(d.hull ?? 1, 100)}`)) { // speed, power, hull
    const c = fresh('pips_speed_hull'), W = c.w, kmh = Math.abs(d.speed || 0) * 3.6, k = clamp01(Math.abs(d.speed || 0) / Math.max(1, d.top || 25));
    text(c, 'SPEED', 2, 2, C.dim); text(c, 'KM/H', W - 2 - textWidth('KM/H'), 2, C.dim);
    const big = String(Math.round(kmh)), k2 = 3; let cx = Math.round(W / 2 - (textWidth(big) * k2) / 2);
    if (c.k > 1) { const wd = (textWidth(big) + 1) * 2 - 1; text(c, big, Math.round(W / 2 - wd / 2), 9, C.white, 1, 2); } // (a finer picture: the digits drawn at twice the size, in the finer font)
    else for (const ch of big) { text(c, ch, cx, 9, C.white); cx += 4 * k2; } // (the pixel font's own size, the digits spaced out)
    rect(c, C.grid, 2, 18, W - 4, 3); rect(c, (d.speed || 0) < -0.01 ? C.amber : C.cyan, 3, 19, Math.round((W - 6) * k), 1);
    const pips = d.pips || [4, 4, 4];
    ['SYS', 'ENG', 'WPN'].forEach((n, i) => { const x = 2 + i * 26; text(c, n, x, 23, C.dim); for (let j = 0; j < 4; j++) rect(c, j < Math.round(pips[i] / 2) ? C.cyan : C.grid, x + j * 5 + 11, 24, 4, 3); });
    const hull = clamp01(d.hull ?? 1); text(c, 'HULL', 2, 28, C.dim); rect(c, C.grid, 22, 28, W - 25, 3); rect(c, hull < 0.3 ? C.red : hull < 0.6 ? C.amber : C.green, 23, 29, Math.round((W - 27) * hull), 1);
  }
  if (moved('waves', `${q(d.t, 10)}`)) { // the wave scanner strip: the signals round the rover as peaks, the nose at the middle
    const c = fresh('waves'), w = c.w, h = c.h, col = new Array(w).fill(null);
    for (const sg of d.scan || []) for (let i = -3; i <= 3; i++) { const xi = Math.round(w / 2 + (sg.a / Math.PI) * (w / 2) + i); if (xi < 0 || xi >= w) continue; const v = sg.k * Math.exp(-(i * i) / 3); if (!col[xi] || v > col[xi].v) col[xi] = { v, c: sg.c }; }
    for (let i = 0; i < w; i++) {
      const noise = (Math.sin(i * 1.7 + d.t * 9) + Math.sin(i * 0.63 - d.t * 5.3)) * 0.4 + 1.1, q = col[i], hh = Math.max(1, Math.round(noise + (q ? q.v * (h - 3) : 0))), cc = q && q.v > 0.08 ? q.c : [60, 130, 110];
      rect(c, cc, i, h - hh, 1, hh);
    }
    rect(c, [174, 120, 68], w / 2, 0, 1, 2);
  }
  if (moved('wheels', `${q(d.steer, 60)}|${(d.travel || []).map((x) => q(x, 20)).join()}`)) { // the wheels from above: each steered by its own angle, its travel as a mark
    const c = fresh('wheels'), W = c.w, H = c.h, st = d.steer || 0, xs = [8, 16, 24];
    text(c, 'WHEELS', 2, 2, C.dim);
    const mid = 1.417, L = 3.926, k = Math.tan(st) / L, ang = (dx, side) => (st && dx ? Math.atan((dx * k) / (1 - side * 1.688 * k)) : 0);
    [[2.509, 0], [-1.417, 1], [-3.33, 2]].forEach(([x, ai]) => [-1, 1].forEach((side, si) => {
      const px = side < 0 ? 6 : W - 8, py = 10 + (ai === 0 ? 0 : ai === 1 ? 7 : 14) , a = ang(x + mid, side), dx = Math.round(Math.sin(a) * 3), tr = d.travel ? d.travel[ai * 2 + si] || 0 : 0;
      line(c, C.white, px - dx, py - 2, px + dx, py + 3); rect(c, C.cyan, px, py + 1, 1, 1);
      const bar = Math.round(clamp01((tr + 0.25) / 0.6) * 5); rect(c, C.grid, side < 0 ? px + 3 : px - 4, py - 2, 1, 6); rect(c, C.amber, side < 0 ? px + 3 : px - 4, py + 3 - bar, 1, Math.max(1, bar));
    }));
    line(c, C.dim, W / 2, 9, W / 2, H - 4);
  }
  if (moved('map', JSON.stringify([(d.scan || []).map((g) => [q(g.a, 30), q(g.k, 30)]), d.lift && [q(d.lift.bearing), q(d.lift.distance / 4)]]))) { // the map: heading up, the signals round it, the ship's lift
    const c = fresh('map'), W = c.w, H = c.h, cx = W / 2, cy = H / 2 + 2, R = 12;
    text(c, 'MAP', 2, 1, C.dim);
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; rect(c, C.grid, Math.round(cx + Math.sin(a) * R), Math.round(cy - Math.cos(a) * R), 1, 1); }
    for (const sg of d.scan || []) { const r = R * (1 - sg.k) * 0.95 + 1; rect(c, sg.c, Math.round(cx + Math.sin(sg.a) * r), Math.round(cy - Math.cos(sg.a) * r), 2, 2); }
    if (d.lift) { const a = (d.lift.bearing * Math.PI) / 180, r = Math.min(R, 2 + d.lift.distance / 80); rect(c, C.green, Math.round(cx + Math.sin(a) * r), Math.round(cy - Math.cos(a) * r), 2, 2); }
    rect(c, C.white, cx - 1, cy - 1, 3, 3); rect(c, C.amber, cx, cy - 4, 1, 3);
  }
  if (moved('aft_camera', d.rearCard ? 'card' : `${q(d.t, 10)}`)) { // the aft camera: the picture of the rear camera, scaled to the tile
    const c = fresh('aft_camera'), W = c.w, H = c.h, r = d.rear;
    // (rearCard: the card draws the rear camera's picture into the tile itself, gpu-models-draw.js feedTiles: the tile holds the key where the picture shows, and its label, drawn once)
    if (d.rearCard) c.data.fill(FEED_KEY);
    else if (r && r.data) { const TW = c.tw, TH = c.th; for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) { const sx = Math.min(r.w - 1, Math.floor((x * r.w) / TW)), sy = Math.min(r.h - 1, Math.floor((y * r.h) / TH)), k = (sy * r.w + sx) * 4; c.data[y * TW + x] = (255 << 24) | (r.data[k + 2] << 16) | (r.data[k + 1] << 8) | r.data[k]; } } // (every texel of the finer tile samples the picture)
    else text(c, 'NO SIGNAL', 4, 12, C.dim);
    text(c, 'AFT', 2, 1, C.white);
    if (S.screen) { rect(c, C.dim, 0, 0, W, 1); rect(c, C.dim, 0, H - 1, W, 1); rect(c, C.dim, 0, 0, 1, H); rect(c, C.dim, W - 1, 0, 1, H); } // (the screen display's monitor: a thin bezel, so it reads as a screen in the cab)
  }
  if (moved('ship', JSON.stringify(d.lift && [q(d.lift.bearing), q(d.lift.distance)]))) { // the ship: its distance and the bearing, an arrow
    const c = fresh('ship'), W = c.w;
    text(c, 'SHIP', 2, 2, C.dim);
    if (d.lift) {
      const m = d.lift.distance, s = m >= 1000 ? `${(m / 1000).toFixed(1)}K` : `${Math.round(m)}M`;
      text(c, s, Math.round(W / 2 - textWidth(s) / 2), 9, C.white);
      const a = (d.lift.bearing * Math.PI) / 180, cx = W / 2, cy = 21;
      line(c, C.green, cx, cy, Math.round(cx + Math.sin(a) * 7), Math.round(cy - Math.cos(a) * 7)); rect(c, C.white, cx - 1, cy - 1, 2, 2);
    } else text(c, 'NO LIFT', 3, 14, C.dim);
  }
  fin();
  return S.tex;
}
