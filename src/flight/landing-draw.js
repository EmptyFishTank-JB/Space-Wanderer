// Landing and transition feedback, drawn: the mode chip's box, the banner (slot B), the steer-to-mark cue (slot G2), the idle hint, the ground check's scope in the radar
// slot and its word in the middle (slot C1). All on the HUD layer in its own units, the 3 x 5 font, stepped fades (no smooth ramps), the HUD's own six colors.
// Layout at the 320 x 180 reference (spec section 8.1): chip box 2,2 (17 high); G2 under the glide readout (46..54, or 36..44 without coordinates);
// B centered at y 58 (title 58..68, sub 69..76), clear of the compass (3..24), the coordinates (26..35) and the reticle (90); C1 112..121; the ground word 9 above the scope.
import { rect, text, textWidth, line, px } from '../render/gfx.js';
import { UW as W } from '../render/ui.js';
import { modeChip } from './transitions.js';

export const GREEN = [150, 240, 190], AMBER = [240, 200, 120], BLUE = [140, 190, 255], RED = [255, 110, 90], DIM = [110, 150, 130], WHITE = [230, 240, 235];
/** A class's color. */
export const CLS = { ok: GREEN, gravity: BLUE, warn: AMBER, alert: RED, plain: WHITE };
const box = (ctx, x, y, w, h, a = 1) => rect(ctx, [0, 0, 0], x, y, w, h, 0.5 * a);

/** The banner's rows: the title's box top and the sub-line's, in UI units. */
export const BANNER_Y = 58, BANNER_SUB_Y = 69, BANNER_MAX_W = 184;
/** The glide cue's row: under the glide readout (which is under the coordinates, when they are shown). */
export const cueY = (o) => (o.coords ? 36 : 26) + (o.glide ? 10 : 0);

/** A prompt cut to a width in pixels: a parenthetical dropped first, then words from the end; never mid-word. */
export function fitPrompt(s, px0) {
  let r = String(s);
  if (textWidth(r) <= px0) return r;
  r = r.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  const words = r.split(' ');
  while (words.length > 1 && textWidth(words.join(' ')) > px0) words.pop();
  return words.join(' ');
}
/** The prompt box's widest (UI units): from the right edge back to just past the middle, clear of the reticle's column (144 at 320 wide). */
export const promptBudget = (Wd = W) => Math.floor(Wd / 2 - 16);

/**
 * The top-left box: the mode chip over the where-line. Replaces hud.js's inline word. A change of word flashes it inverted (dark on the class color) twice in 0.375 s.
 * c: the craft; o: the HUD options (o.chip, o.chipT); where: the where-line, already cut.
 */
export function drawModeBox(ctx, c, o, where, t, x = 2, y = 2) {
  const chip = o.chip || modeChip(c, o), flash = o.chipT != null && o.chipT < 0.375 && (o.chipT < 0.125 || o.chipT >= 0.25);
  const base = chip.word ? chip.line.slice(0, chip.line.length - (chip.count ? chip.count.length + 1 : 0)) : chip.line;
  const w = Math.max(textWidth(chip.line), textWidth(where)) + 6;
  box(ctx, x, y, w, 17);
  const col = chip.breaking ? (Math.sin(t * 10) > 0 ? RED : AMBER) : CLS[chip.cls] || GREEN;
  rect(ctx, col, x, y, 1, 9); // (the class bar down the edge)
  if (flash) { rect(ctx, col, x + 1, y + 1, textWidth(base) + 3, 7); text(ctx, base, x + 3, y + 2, [0, 0, 0]); } else text(ctx, base, x + 3, y + 2, col);
  if (chip.count) text(ctx, chip.count, x + 3 + textWidth(base) + 4, y + 2, WHITE);
  text(ctx, where, x + 3, y + 9, DIM);
}

/** The steer-to-mark cue (slot G2), centered: its parts colored (the steer word in its class). */
export function drawGlideCue(ctx, cue, y, Wd = W) {
  if (!cue) return;
  const w = textWidth(cue.text) + 6, x = Math.round(Wd / 2 - w / 2);
  box(ctx, x, y, w, 9);
  let cx = x + 3;
  for (const p of cue.parts) { text(ctx, p.s, cx, y + 2, CLS[p.cls] || WHITE); cx += textWidth(p.s); }
}

/** The banner (slot B): v = BannerQueue.view(). The box wipes open from the middle in three steps, the text on the last. */
export function drawBanner(ctx, v, Wd = W) {
  if (!v) return;
  const b = v.b, col = CLS[b.cls] || GREEN, tw = textWidth(b.title), sw = b.sub ? textWidth(b.sub) : 0;
  const full = Math.min(BANNER_MAX_W, Math.max(tw, sw) + 8), w = Math.max(3, Math.round(full * v.k)), x = Math.round(Wd / 2 - w / 2), a = v.alpha;
  box(ctx, x, BANNER_Y, w, 11, a);
  rect(ctx, col, x, BANNER_Y, w, 1, a); // (the class-colored rule on the title box's top edge)
  if (b.sub) box(ctx, x, BANNER_SUB_Y, w, 8, a);
  if (!v.text) return;
  text(ctx, b.title, Math.round(Wd / 2 - tw / 2), BANNER_Y + 3, col, a);
  if (b.sub) text(ctx, b.sub, Math.round(Wd / 2 - sw / 2), BANNER_SUB_Y + 1, WHITE, 0.9 * a);
}

/** The idle hint, on the banner's sub row, dim, wiped in like a banner. on = { text, age }. */
export function drawIdle(ctx, on, Wd = W) {
  if (!on) return;
  const sw = textWidth(on.text), k = [1 / 3, 2 / 3, 1][Math.min(2, Math.floor(on.age / 0.04))], full = Math.min(BANNER_MAX_W, sw + 8), w = Math.max(3, Math.round(full * k)), x = Math.round(Wd / 2 - w / 2);
  box(ctx, x, BANNER_SUB_Y, w, 8);
  if (k >= 1) text(ctx, on.text, Math.round(Wd / 2 - sw / 2), BANNER_SUB_Y + 1, DIM);
}

/** The ground check's word (spec 4.3), in the middle's advisory slot C1 (y = H/2 + 22) when the ground is under 60 m and the check has something to say. */
export function drawGroundWord(ctx, gs, t, y, Wd = W) {
  if (!gs || gs.rank < 1 || gs.agl >= 60) return;
  const s = gs.word, w = textWidth(s) + 6, col = CLS[gs.cls] || AMBER, a = gs.cls === 'alert' ? 0.75 + 0.25 * Math.sin(t * 8) : 1;
  box(ctx, Math.round(Wd / 2 - w / 2), y, w, 9);
  text(ctx, s, Math.round(Wd / 2 - textWidth(s) / 2), y + 2, col, a);
}

/**
 * Everything of the feedback drawn over the view (not the chip box or the scope: those the HUD places itself). o: the HUD options after landing-feedback.js `decorate`.
 * Called by hud.js drawHud at its end and by the styles' dispatcher after a style draws, so every HUD shows it. Draws, in order: the cue, the ground word, the idle hint, the banner.
 */
export function drawFeedback(ctx, o, t, H = 180, Wd = W, x = 0, y = 0) {
  // (x, y: where the layer's top left is, when it is drawn as an element of its own)
  const at = x || y;
  if (at) { ctx.save(); ctx.translate(x, y); }
  if (o.glideCue) drawGlideCue(ctx, o.glideCue, cueY(o), Wd);
  if (o.groundScan) drawGroundWord(ctx, o.groundScan, t, Math.round(H / 2) + 22, Wd);
  if (o.banner && !o.help) drawBanner(ctx, o.banner, Wd);
  else if (o.idle && !o.help) drawIdle(ctx, o.idle, Wd);
  if (at) ctx.restore();
}

/**
 * The ground check in the radar slot (an ellipse rx by ry at cx, cy), as the pad aid's: the ship's footprint from above, four foot dots, the downhill arrow, a red cross for rock,
 * the height, the status word above. gs: { feet: [{ x, y, ok }] (m, x forward, y starboard), downhill: [x, y], slope, max, rank, cls, state, word, agl (m), ahead }.
 */
export function groundScope(ctx, gs, cx, cy, rx, ry, t) {
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; px(ctx, DIM, Math.round(cx + Math.cos(a) * rx), Math.round(cy + Math.sin(a) * ry), 0.5); }
  const ex = Math.max(1, ...gs.feet.map((f) => Math.abs(f.x))), ey = Math.max(1, ...gs.feet.map((f) => Math.abs(f.y)));
  const s = Math.min((rx * 0.55) / ey, (ry * 0.7) / ex), bad = gs.rank >= 2 ? RED : gs.rank === 1 ? AMBER : GREEN;
  // (the screen's up is the ship's nose, right its starboard)
  const P = gs.feet.map((f) => [cx + f.y * s, cy - f.x * s]);
  for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4]; line(ctx, bad, a[0], a[1], b[0], b[1], 0.7); }
  // each foot: on the high side of a slope the gear won't take, the warning color; else green
  const dh = gs.downhill || [0, 0], steep = gs.slope > gs.max * 0.5;
  gs.feet.forEach((f, i) => { const high = steep && f.x * dh[0] + f.y * dh[1] < 0; rect(ctx, high ? bad : GREEN, Math.round(P[i][0]) - 1, Math.round(P[i][1]) - 1, 3, 3, 0.9); });
  if (steep && Math.hypot(dh[0], dh[1]) > 0.1) { // (the way down the slope, 5 px from the middle)
    const n = Math.hypot(dh[0], dh[1]), ux = dh[1] / n, uy = -dh[0] / n, ax = cx + ux * 5, ay = cy + uy * 5;
    line(ctx, AMBER, cx, cy, ax, ay, 0.9); px(ctx, AMBER, Math.round(ax + ux), Math.round(ay + uy));
  }
  if (gs.state === 'rock') { for (const k of [-1, 0, 1]) { px(ctx, RED, cx + k, cy + k); px(ctx, RED, cx + k, cy - k); } }
  const h = `${Math.round(gs.agl)}M`;
  text(ctx, h, Math.round(Math.max(...P.map((q) => q[0])) + 4), Math.round(cy - 3), DIM, 0.9);
  const col = CLS[gs.cls] || GREEN, word = gs.word, a = gs.cls === 'alert' ? 0.75 + 0.25 * Math.sin(t * 8) : 1, wx = Math.round(cx - textWidth(word) / 2);
  text(ctx, word, wx, Math.round(cy - ry - 9), col, a);
  if (gs.ahead) px(ctx, col, wx - 4, Math.round(cy - ry - 7), 0.9); // (a dot: the place it looks at is where the drift leads)
}
