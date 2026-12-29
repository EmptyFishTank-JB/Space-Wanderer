// The Redline Burn on the HUD (src/flight/redline.js; docs/redline/), drawn over whichever HUD style is up (hudstyles/index.js
// drawHudAny), in the HUD's own palette and pixel font: the escape vector as a steering cue (a ringed chevron where the best
// direction to burn is, a line from the boresight to it while burning off it, an arrow at the middle field's edge when it's past it or behind), the
// live escape margin in the danger zone (green, amber, red, with the seconds a clean burn takes or why it can't), the redline
// panel (right of the pitch ladder: HEAT with the damage line marked, the time to damage, the CLIMB rate, the ESCAPE verdict in
// plain words, the burn's seconds or the cooldown; a calm OPTIONAL state when it's lit at will out of danger, 2026-12-29, the
// owner: it replaced a bare vertical meter that explained nothing), the warnings by name, the air's push beside the boresight,
// and the redline glow round the picture's edge. o.redline is the pilot's (src/ui/pilot/redline.js redlineHud); one with
// idle set is only prompts (the burn offered in the clouds) and draws nothing here.
import { rect, text, textWidth, line, px, pixelEllipse } from '../render/gfx.js';
import { UW as W, UH as H, UK } from '../render/ui.js';
import { screenOf, GREEN, AMBER, RED, DIM } from './hud.js';
import { v3 } from './world3d.js';
import { RL } from './redline.js';

const LEVEL = { green: GREEN, amber: AMBER, red: RED };
const box = (ctx, x, y, w, h) => rect(ctx, [0, 0, 0], x, y, w, h, 0.55);
/** The redline panel's place and size (UI units, 320 x 180): right of the pitch ladder, left of the right-hand column (the throttle and the heat gauge, from W - 58). */
export const PANEL = { x: Math.round(W / 2 + 30), y: 44, w: 64, row: 8 }; // (its right edge short of the altitude tape's label, from x 261)
const VERDICT_COL = { CLEAR: GREEN, COSTLY: AMBER, "WON'T MAKE IT": RED };
/** The panel's rows for a view: [[label, value, color, kind?]]; kind 'heat' is the bar. Pure (the tests read it). */
export function panelRows(R, blink = false) {
  const rows = [], heat = R.heat || 0;
  const head = R.tumble ? ['TUMBLING', blink ? RED : AMBER] : R.optional ? ['OPTIONAL', GREEN] : ['RESCUE', R.margin && R.margin.level === 'red' && blink ? RED : AMBER];
  rows.push(['REDLINE', head[0], head[1]]);
  rows.push(['HEAT', null, heat > RL.HEAT_DAMAGE ? RED : heat > RL.HEAT_WARN ? AMBER : GREEN, 'heat']);
  const ttd = R.ttd ?? Infinity;
  rows.push(ttd <= 0 ? ['DAMAGE', 'NOW', blink ? RED : AMBER] : ['DAMAGE IN', Number.isFinite(ttd) ? `${Math.ceil(ttd)} S` : '-', !R.on ? DIM : ttd < 5 ? AMBER : GREEN]);
  const cl = Math.round(R.climb || 0);
  rows.push(['CLIMB', `${cl > 0 ? '+' : ''}${cl} M/S`, cl < -5 ? (R.optional ? AMBER : RED) : GREEN]);
  const v = R.verdict;
  if (v === "WON'T MAKE IT") { rows.push(['ESCAPE', '', RED]); rows.push(['', v, blink ? RED : AMBER]); } else rows.push(['ESCAPE', v || '...', VERDICT_COL[v] || DIM]);
  rows.push(R.on ? ['BURN', `${Math.round(R.t || 0)} S`, R.t > R.holdS ? RED : GREEN] : R.vent > 0 ? ['VENT', `${Math.ceil(R.vent)} S`, AMBER] : R.cool > 0 ? ['COOLDOWN', `${Math.ceil(R.cool)} S`, DIM] : ['READY', '', GREEN]);
  return rows;
}

/** The margin's line: 'ESCAPE MARGIN GREEN · 14 S', or why there's no clean way out. */
export function marginText(m) {
  if (!m) return 'ESCAPE MARGIN ...';
  if (m.ok) return `ESCAPE ${m.level.toUpperCase()} · ${Math.ceil(m.t)} S BURN${m.level === 'amber' ? (m.damaged ? ' · DAMAGE' : m.hull < 0.25 ? ' · HULL' : ' · HOT') : ''}`;
  return { weak: 'NO ESCAPE: PAST RETURN', hull: 'ESCAPE RED: HULL FAILS', fuel: 'ESCAPE RED: FUEL RUNS OUT', coils: 'ESCAPE RED: DRIVE BURNS OUT', time: 'ESCAPE RED: TOO DEEP' }[m.why] || 'ESCAPE RED';
}

/** Draw the burn's HUD (o: hudOpts' options, with o.cam and o.redline). */
export function drawRedline(ctx, o) {
  const R = o && o.redline, cam = o && o.cam;
  if (!R || R.idle) return;
  const t = o.t ?? performance.now() / 1000, blink = Math.sin(t * 8) > 0;
  const mcol = R.margin ? LEVEL[R.margin.level] : DIM;
  // (where the nose aims on screen: the middle from the helm, over the ship in the chase view; as hud.js has it)
  const b0 = o.boresight ? { x: o.boresight.x * UK, y: o.boresight.y * UK } : null, aim = b0 && b0.x > 30 && b0.x < W - 30 && b0.y > 20 && b0.y < H - 60 ? b0 : { x: W / 2, y: H / 2 };
  // ── the glow: the picture's edge reddening with the burn and the heat ──
  if (R.on || R.tumble) {
    // (lit at will out of danger, only the heat reddens it: no alarm for a choice)
    const g = (R.optional ? Math.max(0, (R.heat - 0.6) / 0.4) : Math.min(1, 0.25 + 0.75 * Math.max(0, (R.heat - 0.4) / 0.6))) * (0.75 + 0.25 * Math.sin(t * 5));
    for (let i = 0; i < 4; i++) {
      const a = 0.16 * g * (1 - i / 4);
      rect(ctx, [255, 60, 30], i, i, W - 2 * i, 1, a); rect(ctx, [255, 60, 30], i, H - 1 - i, W - 2 * i, 1, a);
      rect(ctx, [255, 60, 30], i, i + 1, 1, H - 2 * i - 2, a); rect(ctx, [255, 60, 30], W - 1 - i, i + 1, 1, H - 2 * i - 2, a);
    }
  }
  // ── the escape vector: where to point the nose ──
  if (R.dir && cam && (R.zone || R.on || R.tumble)) {
    const s = screenOf(cam, v3.add(cam.p, v3.mul(R.dir, 1e7))), col = R.on ? (R.th > RL.VEER_LIMIT ? RED : R.th > 0.35 ? AMBER : GREEN) : mcol;
    // (the cue's field: the middle of the view, clear of the message panel on the left and the column on the right; past it,
    // an arrow at the field's edge on the line from the boresight, pointing the way to turn)
    const fx0 = W / 2 - 56, fx1 = PANEL.x - 4, fy0 = 18, fy1 = H - 58; // (the right edge short of the redline panel)
    if (!s.on || s.x < fx0 || s.x > fx1 || s.y < fy0 || s.y > fy1) { // (off the screen too: behind, the way to turn)
      const dx = s.on ? s.x - aim.x : Math.cos(s.a) * 1e4, dy = s.on ? s.y - aim.y : Math.sin(s.a) * 1e4, kx = dx > 0 ? (fx1 - aim.x) / dx : dx < 0 ? (fx0 - aim.x) / dx : Infinity, ky = dy > 0 ? (fy1 - aim.y) / dy : dy < 0 ? (fy0 - aim.y) / dy : Infinity;
      const k = Math.max(0, Math.min(1, kx, ky)), x = Math.round(aim.x + dx * k), y = Math.round(aim.y + dy * k), a = Math.atan2(dy, dx);
      const tip = [x + Math.cos(a) * 4, y + Math.sin(a) * 4];
      line(ctx, col, x + Math.cos(a + 2.5) * 5, y + Math.sin(a + 2.5) * 5, tip[0], tip[1], 0.95); line(ctx, col, x + Math.cos(a - 2.5) * 5, y + Math.sin(a - 2.5) * 5, tip[0], tip[1], 0.95);
      const lab = 'ESCAPE';
      text(ctx, lab, Math.round(Math.max(fx0, Math.min(fx1 - textWidth(lab), x - textWidth(lab) / 2))), dy > 0 ? y - 10 : y + 6, col, 0.85);
    } else if (s.on) {
      const x = Math.round(s.x), y = Math.round(s.y);
      pixelEllipse(ctx, col, x, y, 6, 6, 0.9);
      line(ctx, col, x - 3, y + 1, x, y - 2, 0.95); line(ctx, col, x, y - 2, x + 3, y + 1, 0.95); // (a chevron, pointing the way out)
      if (R.on && R.th > 0.14) { // (burning off it: the line the stick should follow)
        const cx = aim.x, cy = aim.y, dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
        if (d > 14) for (let k = 10; k < d - 8; k += 4) px(ctx, col, Math.round(cx + (dx * k) / d), Math.round(cy + (dy * k) / d), 0.8);
      }
      const lab = 'ESCAPE';
      text(ctx, lab, Math.max(2, Math.min(W - textWidth(lab) - 2, x - textWidth(lab) / 2)), y + 9, col, 0.85);
    }
  }
  // ── the air's push, either side of the boresight (which way the ship is being shoved) ──
  if (R.on && !R.tumble) {
    const p = R.push[1] || 0, q = R.push[0] || 0, cx = aim.x, cy = aim.y, k = Math.min(1, Math.abs(p) / 0.6);
    if (Math.abs(p) > 0.15) { const sx = Math.sign(p), x0 = cx + sx * 12; for (let i = 0; i < 1 + Math.round(k * 2); i++) { const xx = x0 + sx * i * 4; line(ctx, AMBER, xx, cy - 2, xx + sx * 2, cy, 0.8); line(ctx, AMBER, xx + sx * 2, cy, xx, cy + 2, 0.8); } }
    if (Math.abs(q) > 0.15) { const sy = -Math.sign(q), y0 = cy + sy * 10; line(ctx, AMBER, cx - 2, y0, cx, y0 + sy * 2, 0.8); line(ctx, AMBER, cx, y0 + sy * 2, cx + 2, y0, 0.8); }
  }
  // ── the escape margin, under the top of the view (the danger zone's: lit at will out of it, the panel's verdict says enough) ──
  if (!R.optional) {
    const s = marginText(R.margin), w = textWidth(s) + 8, x = Math.round(W / 2 - w / 2), y = 34;
    box(ctx, x, y, w, 9);
    text(ctx, s, x + 4, y + 2, R.margin && R.margin.level === 'red' && blink ? RED : mcol);
  }
  // ── the redline panel, right of the pitch ladder (clear of the message panel and the right-hand column): labeled rows ──
  {
    const rows = panelRows(R, blink), { x, y, w, row } = PANEL, lab = DIM; // (the labels dim, the values in their state's color)
    rect(ctx, [0, 0, 0], x - 2, y - 2, w + 4, rows.length * row + 3, 0.78); // (denser than the other boxes: the ladder's marks and the grid stay behind it)
    rect(ctx, R.optional ? GREEN : R.tumble ? RED : AMBER, x - 2, y - 2, 1, rows.length * row + 3, 0.8); // (a thin edge in the state's color)
    rows.forEach(([l, v, col, kind], i) => {
      const yy = y + i * row;
      if (l) text(ctx, l, x + 1, yy, i === 0 ? col : lab, 0.95);
      if (kind === 'heat') {
        const bx = x + 19, bw = w - 21, heat = Math.min(1.2, R.heat || 0), fill = Math.round(Math.min(1, heat) * bw);
        rect(ctx, DIM, bx, yy + 1, bw, 4, 0.3);
        if (fill > 0) rect(ctx, col, bx, yy + 1, fill, 4, 0.9);
        rect(ctx, RED, bx + Math.round(RL.HEAT_DAMAGE * bw), yy - 1, 1, 7, 1); // (the damage line)
        rect(ctx, AMBER, bx + Math.round(RL.HEAT_WARN * bw), yy + 5, 1, 2, 0.9); // (where the parts warn)
      } else if (v) text(ctx, v, x + w - textWidth(v), yy, col, 0.95);
    });
  }
  // ── the warnings, by name, under the margin (above the ship in the chase view, clear of the radar) ──
  const Wn = R.warnings || [];
  for (let i = 0; i < Math.min(2, Wn.length); i++) { // (two at most, kept left of the redline panel: its heat and damage rows say the rest)
    const [s, lv] = Wn[i], w = textWidth(s) + 6, x = Math.round(Math.min(W / 2 - w / 2, PANEL.x - 5 - w)), y = 44 + i * 10;
    box(ctx, x, y, w, 9);
    text(ctx, s, x + 3, y + 2, lv === 'red' ? (blink ? RED : AMBER) : AMBER);
  }
}
