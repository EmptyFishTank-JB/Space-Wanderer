// The Redline Burn on the HUD (src/flight/redline.js; docs/redline/), drawn over whichever HUD style is up (hudstyles/index.js
// drawHudAny), in the HUD's own palette and pixel font: the escape vector as a steering cue (a ringed chevron where the best
// direction to burn is, a line from the boresight to it while burning off it, an arrow at the middle field's edge when it's past it or behind), the
// live escape margin (green, amber, red, with the seconds a clean burn takes or why it can't), the redline gauge (the heat
// against the damage line, the burn's seconds against the ship's duration), the warnings by name, the air's push beside the
// boresight, and the redline glow round the picture's edge. o.redline is the pilot's (src/ui/pilot/redline.js redlineHud).
import { rect, text, textWidth, line, px, pixelEllipse } from '../render/gfx.js';
import { UW as W, UH as H, UK } from '../render/ui.js';
import { screenOf, GREEN, AMBER, RED, DIM } from './hud.js';
import { v3 } from './world3d.js';
import { RL } from './redline.js';

const LEVEL = { green: GREEN, amber: AMBER, red: RED };
const box = (ctx, x, y, w, h) => rect(ctx, [0, 0, 0], x, y, w, h, 0.55);

/** The margin's line: 'ESCAPE MARGIN GREEN · 14 S', or why there's no clean way out. */
export function marginText(m) {
  if (!m) return 'ESCAPE MARGIN ...';
  if (m.ok) return `ESCAPE ${m.level.toUpperCase()} · ${Math.ceil(m.t)} S BURN${m.level === 'amber' ? (m.damaged ? ' · DAMAGE' : m.hull < 0.25 ? ' · HULL' : ' · HOT') : ''}`;
  return { weak: 'NO ESCAPE: PAST RETURN', hull: 'ESCAPE RED: HULL FAILS', fuel: 'ESCAPE RED: FUEL RUNS OUT', coils: 'ESCAPE RED: DRIVE BURNS OUT', time: 'ESCAPE RED: TOO DEEP' }[m.why] || 'ESCAPE RED';
}

/** Draw the burn's HUD (o: hudOpts' options, with o.cam and o.redline). */
export function drawRedline(ctx, o) {
  const R = o && o.redline, cam = o && o.cam;
  if (!R) return;
  const t = o.t ?? performance.now() / 1000, blink = Math.sin(t * 8) > 0;
  const mcol = R.margin ? LEVEL[R.margin.level] : DIM;
  // (where the nose aims on screen: the middle from the helm, over the ship in the chase view; as hud.js has it)
  const b0 = o.boresight ? { x: o.boresight.x * UK, y: o.boresight.y * UK } : null, aim = b0 && b0.x > 30 && b0.x < W - 30 && b0.y > 20 && b0.y < H - 60 ? b0 : { x: W / 2, y: H / 2 };
  // ── the glow: the picture's edge reddening with the burn and the heat ──
  if (R.on || R.tumble) {
    const g = Math.min(1, 0.25 + 0.75 * Math.max(0, (R.heat - 0.4) / 0.6)) * (0.75 + 0.25 * Math.sin(t * 5));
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
    const fx0 = W / 2 - 56, fx1 = W / 2 + 56, fy0 = 18, fy1 = H - 58;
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
  // ── the escape margin, under the top of the view ──
  {
    const s = marginText(R.margin), w = textWidth(s) + 8, x = Math.round(W / 2 - w / 2), y = 34;
    box(ctx, x, y, w, 9);
    text(ctx, s, x + 4, y + 2, R.margin && R.margin.level === 'red' && blink ? RED : mcol);
  }
  // ── the redline gauge, right of the pitch ladder (clear of the message panel and the right-hand column): the heat to the damage line, and the burn's seconds to its duration ──
  {
    const x = Math.round(W / 2 + 80), y0 = 56, hh = 40, heat = Math.min(1.2, R.heat), fill = Math.round((Math.min(1, heat) * hh));
    box(ctx, x - 2, y0 - 10, 22, hh + 22);
    text(ctx, 'RL', x, y0 - 8, R.on ? (blink && heat > RL.HEAT_DAMAGE ? RED : AMBER) : DIM);
    rect(ctx, DIM, x, y0, 5, hh, 0.25);
    const hcol = heat > RL.HEAT_DAMAGE ? RED : heat > RL.HEAT_WARN ? AMBER : [255, 190, 110];
    rect(ctx, hcol, x, y0 + hh - fill, 5, fill, 0.9);
    const ly = y0 + hh - Math.round(RL.HEAT_DAMAGE * hh); rect(ctx, RED, x - 1, ly, 7, 1, 1); // (the damage line)
    const wy = y0 + hh - Math.round(RL.HEAT_WARN * hh); rect(ctx, AMBER, x + 5, wy, 2, 1, 0.9);
    // the burn's time against the ship's duration (past it, the risk grows)
    const tb = R.on ? Math.min(1.5, R.t / R.holdS) : 0, tf = Math.round(Math.min(1, tb) * hh);
    rect(ctx, DIM, x + 9, y0, 2, hh, 0.25);
    if (tf > 0) rect(ctx, tb >= 1 ? RED : GREEN, x + 9, y0 + hh - tf, 2, tf, 0.9);
    const lab = R.on ? `${Math.round(R.t)}S` : R.cool > 0 ? `${Math.ceil(R.cool)}S` : `${Math.round(heat * 100)}`;
    text(ctx, lab, x, y0 + hh + 3, R.on ? GREEN : R.cool > 0 ? DIM : hcol, 0.9);
  }
  // ── the warnings, by name, under the margin (above the ship in the chase view, clear of the radar) ──
  const Wn = R.warnings || [];
  for (let i = 0; i < Math.min(3, Wn.length); i++) {
    const [s, lv] = Wn[i], w = textWidth(s) + 6, x = Math.round(W / 2 - w / 2), y = 44 + i * 10;
    box(ctx, x, y, w, 9);
    text(ctx, s, x + 3, y + 2, lv === 'red' ? (blink ? RED : AMBER) : AMBER);
  }
}
