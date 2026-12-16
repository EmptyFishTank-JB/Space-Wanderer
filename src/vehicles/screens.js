// The cockpit's four SCREENS, drawn live (assets/models/COCKPIT_HANDOVER.md: screen_1 main, screen_2 status, screen_3 map, screen_4 the overhead one): each is a flat quad of the model with a small
// pixel texture the game draws into every frame, so the cockpit view reads the race off its own instruments:
//   screen_1  main      the speed, big, with a bar to the craft's top speed (violet and pulsing in an overcharge, cyan in a boost)
//   screen_2  status    the boost meter (and the overcharge's seconds, the drift), the hull
//   screen_3  map       a ground race's mini track map (the HUD's, src/flight/racemap.js) or a tube race's cross-section gauge (src/flight/tubegauge.js)
//   screen_4  overhead  the place and the lap, in a strip
// The drawing is the game's own pixel drawing (src/render/gfx.js: rect, text, line) on a PixelCtx, a little canvas of texels that is a plain Uint32Array of the raster's ABGR words, so it runs
// in Node as in the browser and the graphics card sends it up as it does any texture (a live texture: the atlas sends it again when its `rev` moves). Pure: no DOM.
import { rect, text, textWidth, line, clamp01, GLYPHS } from '../render/gfx.js';
import { drawRaceMap } from '../flight/racemap.js';
import { drawGauge } from '../flight/speederhud.js';
import { fmtTime } from '../flight/race.js';

/** Each screen's texels (w x h), from the shape of its quad in the model (screen_1 is 1.64 : 1, the two side ones 1.5 : 1, the overhead strip 4.8 : 1), a texel to each pixel the screen covers on a 320 wide picture from the seat (the nearest texel is taken, so more texels than pixels would drop columns of the letters). */
export const SCREEN_SIZE = { screen_1: [64, 40], screen_2: [40, 27], screen_3: [40, 27], screen_4: [96, 20] };
/** Each craft's own (its quads have other shapes): the orb's main screen is 2 : 1, its status and map ones 1.64 : 1, its rear view 3.7 : 1. The racer's is SCREEN_SIZE. */
export const SCREEN_SIZES = { 'hover-racer': SCREEN_SIZE, 'hover-sphere': { screen_1: [80, 40], screen_2: [44, 27], screen_3: [44, 27], screen_4: [96, 26] },
  // (the saucer's: its main screen 1.9 : 1, the two side ones 1.5 : 1, the rear view 4.1 : 1)
  'hover-saucer': { screen_1: [76, 40], screen_2: [40, 27], screen_3: [40, 27], screen_4: [96, 23] } };
const C = { bg: [8, 20, 28], grid: [20, 44, 56], white: [238, 246, 250], dim: [110, 150, 160], cyan: [110, 215, 255], orange: [255, 150, 50], amber: [245, 205, 110], green: [130, 240, 170], red: [255, 100, 85], violet: [200, 120, 255] };

/** A little canvas of texels, as much of a 2D canvas as the game's pixel drawing uses (fillStyle, fillRect), with alpha blended over what is there. */
export class PixelCtx {
  constructor(w, h) { this.w = w; this.h = h; this.data = new Uint32Array(w * h); this.fillStyle = 'rgb(0,0,0)'; this._s = null; this._c = [0, 0, 0, 1]; }
  set fillStyle(s) { this._s = s; const m = /^rgba?\(([^)]*)\)/.exec(s); const p = m ? m[1].split(',').map(Number) : [0, 0, 0]; this._c = [p[0] | 0, p[1] | 0, p[2] | 0, p.length > 3 ? p[3] : 1]; }
  get fillStyle() { return this._s; }
  fillRect(x, y, w, h) {
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y)), x1 = Math.min(this.w, Math.round(x + w)), y1 = Math.min(this.h, Math.round(y + h)), [r, g, b, a] = this._c;
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
      const k = j * this.w + i;
      if (a >= 1) { this.data[k] = (255 << 24) | (b << 16) | (g << 8) | r; continue; }
      const p = this.data[k], pr = p & 255, pg = (p >>> 8) & 255, pb = (p >>> 16) & 255;
      this.data[k] = (255 << 24) | (Math.round(pb + (b - pb) * a) << 16) | (Math.round(pg + (g - pg) * a) << 8) | Math.round(pr + (r - pr) * a);
    }
  }
  clear(c) { this.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`; this.fillRect(0, 0, this.w, this.h); }
}

/** Text at a whole-number scale, in the pixel font (3 x 5), blocky and crisp. */
function big(ctx, str, x, y, c, k = 2, align = 'l') {
  const w = textWidth(str) * k, x0 = Math.round(align === 'c' ? x - w / 2 : align === 'r' ? x - w : x);
  let cx = x0;
  for (const ch of String(str).toUpperCase()) {
    const g = GLYPHS[ch] || GLYPHS[' '];
    for (let i = 0; i < 15; i++) if (g[i] === '1') rect(ctx, c, cx + (i % 3) * k, Math.round(y) + Math.floor(i / 3) * k, k, k);
    cx += 4 * k;
  }
}

/** The four live textures of a craft's screens (the racer's by default): { screen_1: { w, h, data, wrap: false, live: true, rev }, ... } (each backed by its PixelCtx, .ctx, whose data it shares). */
export function newScreens(craft = 'hover-racer') {
  const S = { tex: {}, ctx: {}, t: 0, craft };
  for (const [name, [w, h]] of Object.entries(SCREEN_SIZES[craft] || SCREEN_SIZE)) {
    const ctx = new PixelCtx(w, h);
    ctx.clear(C.bg);
    S.ctx[name] = ctx; S.tex[name] = { w, h, data: ctx.data, wrap: false, live: true, rev: 1 };
  }
  return S;
}

/**
 * Draw the four screens from a race's HUD numbers (RaceSession.hudData(): speed, boost, boosting, over, overMax, top, hull, drifting, place, of, lap, laps, practice, kind, phase, finished, t, map, gauge) at the
 * clock t (s). Each texture's rev moves, so the card sends it again. Returns the textures.
 */
export function drawScreens(S, h, t = 0) {
  S.t = t;
  const fresh = (name) => { const c = S.ctx[name]; c.clear(C.bg); return c; };
  // ── screen_1: the speed
  { const c = fresh('screen_1'), W = c.w, H = c.h;
    if (!h) { text(c, 'NO SIGNAL', Math.round(W / 2 - textWidth('NO SIGNAL') / 2), 18, C.dim); } else {
      const over = h.over > 0, spd = Math.round(h.speed || 0), col = over ? C.violet : h.boosting ? C.cyan : C.white, top = Math.max(1, h.top || 150);
      text(c, 'SPEED', 3, 3, C.dim); text(c, 'M/S', W - 3 - textWidth('M/S'), 3, C.dim);
      big(c, String(spd), W / 2, 11, col, 3, 'c');
      const bw = W - 8, k = clamp01((h.speed || 0) / (top * 1.5));
      rect(c, C.grid, 4, H - 13, bw, 5); rect(c, over ? C.violet : h.boosting ? C.cyan : C.orange, 5, H - 12, Math.round((bw - 2) * k), 3, over ? 0.65 + 0.35 * Math.sin(t * 30) ** 2 : 1);
      rect(c, C.dim, 4 + Math.round(bw * (1 / 1.5)), H - 14, 1, 7); // (the craft's top speed)
      text(c, h.phase === 'grid' ? 'GRID' : h.finished != null ? fmtTime(h.finished) : fmtTime(Math.max(0, h.t || 0)), 3, H - 6, h.finished != null ? C.amber : C.dim);
    }
    S.tex.screen_1.rev++;
  }
  // ── screen_2: the boost, the overcharge, the hull
  { const c = fresh('screen_2'), W = c.w, H = c.h;
    if (h) {
      const over = h.over > 0;
      text(c, over ? 'OVERCHARGE' : 'BOOST', 2, 2, over ? C.violet : C.dim);
      rect(c, C.grid, 2, 8, W - 4, 5);
      if (over) { rect(c, C.violet, 3, 9, Math.round((W - 6) * clamp01(h.over / (h.overMax || 4.5))), 3, 0.65 + 0.35 * Math.sin(t * 30) ** 2); text(c, `${h.over.toFixed(1)} S`, 2, 15, C.violet); }
      else { rect(c, (h.boost || 0) < 0.2 ? C.red : h.boosting ? C.cyan : C.orange, 3, 9, Math.round((W - 6) * clamp01(h.boost)), 3, h.boosting ? 0.6 + 0.4 * Math.sin(t * 40) ** 2 : 1); text(c, `${Math.round(clamp01(h.boost) * 100)}%`, 2, 15, C.white); }
      if (h.drifting) text(c, 'DRIFT', W - 2 - textWidth('DRIFT'), 15, C.amber);
      text(c, 'HULL', 2, H - 6, C.dim);
      rect(c, C.grid, 19, H - 6, W - 21, 4); rect(c, (h.hull ?? 1) < 0.3 ? C.red : (h.hull ?? 1) < 0.6 ? C.amber : C.green, 20, H - 5, Math.round((W - 23) * clamp01(h.hull ?? 1)), 2);
    }
    S.tex.screen_2.rev++;
  }
  // ── screen_3: the map, or the tube's gauge
  { const c = fresh('screen_3'), r = { x: 0, y: 0, w: c.w, h: c.h };
    if (h && h.gauge) drawGauge(c, h.gauge, r, t);
    else if (h && h.map && h.map.track) drawRaceMap(c, { ...h.map, mode: h.map.mode === 'heading' ? 'heading' : 'auto' }, r, t);
    else text(c, 'NO MAP', 3, 15, C.dim);
    S.tex.screen_3.rev++;
  }
  // ── screen_4: the place and the lap
  { const c = fresh('screen_4'), W = c.w;
    if (h) {
      const trial = h.practice, place = trial ? 'TRIAL' : `P${h.place}/${h.of}`;
      big(c, place, 4, 3, !trial && h.place === 1 ? C.amber : C.white, 2);
      const lap = h.kind === 'circuit' || h.laps > 1 ? `L${Math.min(h.lap, h.laps)}/${h.laps}` : `G${Math.min(h.gate || 0, h.gates || 0)}/${h.gates || 0}`;
      big(c, lap, W - 4, 3, C.cyan, 2, 'r');
      line(c, C.grid, 0, 0, W, 0);
    }
    S.tex.screen_4.rev++;
  }
  return S.tex;
}
