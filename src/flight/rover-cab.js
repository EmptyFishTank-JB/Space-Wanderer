// Trailglass cab instrumentation at the game's native 320 × 180 resolution.
import { text } from '../render/gfx.js';

// (the Trailglass Beetle's, from the Blender model's layout.json `points`: the driver's eye in the port seat, 2.70 m over the ground the craft's origin is on; the rear camera on the tail)
export const ROVER_EYE = [2.317, -0.472, 2.7];
export const ROVER_REAR_LENS = [-4.494, 0, 1.778];
export const ROVER_UTILITIES = {
  survey: 'Lift survey antenna',
  worklight: 'Roof work light',
};
export const roverUtility = (id) => id === 'worklight' ? 'worklight' : 'survey';

function panel(ctx, color, points) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
  ctx.fill();
}

/** What the rover's roof kit says, for the HUD: the survey kit the lift's distance and bearing, the work kit its light. */
export function roverStatus(rover, lift) {
  const fit = roverUtility(rover.roverUtility);
  if (fit !== 'survey') return rover.lights === false ? 'WORK LIGHT OFF' : 'WORK LIGHT ON';
  return `LIFT ${Math.round(lift.distance)} M · ${String((Math.round(lift.bearing) + 360) % 360).padStart(3, '0')} DEG`;
}
/**
 * The wave scanner on the dash's left: the signals round the rover (scan: [{ a (rad, its bearing off the nose, + to
 * starboard), k (0..1, its strength: nearer, stronger), c (its color) }]) as peaks along a strip, the nose at its
 * middle and behind you at its ends, over a restless baseline. As Elite's, to find things on the ground by.
 */
function waveScanner(ctx, scan, t) {
  const x0 = 6, y0 = 122, w = 72, h = 15, mid = x0 + w / 2, base = y0 + h - 2; // (up the left side, clear of the HUD's target panel under it)
  ctx.fillStyle = '#0c1419'; ctx.fillRect(x0 - 2, y0 - 8, w + 4, h + 9);
  ctx.fillStyle = '#55646b'; ctx.fillRect(x0 - 1, y0 - 1, w + 2, h + 1);
  ctx.fillStyle = '#071012'; ctx.fillRect(x0, y0, w, h - 1);
  text(ctx, 'WAVE SCANNER', x0, y0 - 7, [136, 228, 196]);
  // the column each signal lifts: the strongest at each pixel, spread a little either side of its bearing
  const col = new Array(w).fill(null);
  for (const sg of scan || []) {
    const cx = (sg.a / Math.PI) * (w / 2);
    for (let i = -3; i <= 3; i++) {
      const xi = Math.round(w / 2 + cx + i);
      if (xi < 0 || xi >= w) continue;
      const v = sg.k * Math.exp(-(i * i) / 3);
      if (!col[xi] || v > col[xi].v) col[xi] = { v, c: sg.c };
    }
  }
  for (let i = 0; i < w; i++) {
    const noise = (Math.sin(i * 1.7 + t * 9) + Math.sin(i * 0.63 - t * 5.3)) * 0.6 + 1.3, q = col[i];
    const hh = Math.max(1, Math.round(noise + (q ? q.v * (h - 5) : 0)));
    const c = q && q.v > 0.08 ? q.c : [70, 140, 120];
    ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`; ctx.fillRect(x0 + i, base - hh + 1, 1, hh);
  }
  ctx.fillStyle = '#ae7844'; ctx.fillRect(mid, y0, 1, 2); // (the nose)
}
export function drawRoverCab(ctx, rear, rover, lift, swapKey, scan = null, t = 0) {
  ctx.save();
  // A thin header and two swept pillars leave the sides and low center open.
  const dark = '#171e24', trim = '#55646b', accent = '#ae7844';
  panel(ctx, dark, [[0, 0], [320, 0], [320, 6], [255, 9], [65, 9], [0, 6]]);
  panel(ctx, dark, [[0, 4], [25, 4], [33, 11], [8, 87], [0, 101]]);
  panel(ctx, dark, [[320, 4], [295, 4], [287, 11], [312, 87], [320, 101]]);
  panel(ctx, trim, [[26, 7], [31, 11], [7, 90], [4, 86]]);
  panel(ctx, trim, [[294, 7], [289, 11], [313, 90], [316, 86]]);
  // Hands can see past the low center console to the ground under the nose.
  panel(ctx, dark, [[0, 158], [42, 147], [83, 151], [121, 169], [198, 169], [249, 151], [320, 145], [320, 180], [0, 180]]);
  panel(ctx, accent, [[0, 158], [42, 147], [83, 151], [121, 169], [119, 171], [82, 154], [42, 150], [0, 161]]);
  panel(ctx, '#0c1419', [[251, 125], [314, 125], [318, 129], [318, 168], [247, 168], [247, 132]]);
  ctx.fillStyle = trim;
  ctx.fillRect(250, 131, 65, 34);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(rear, 251, 132, 63, 32);
  const ink = [136, 228, 196];
  text(ctx, 'AFT CAMERA', 255, 125, ink);
  waveScanner(ctx, scan, t);
  // (what the roof kit says, the lift's distance and bearing or the work light, is on the HUD's flags: the dashboard has
  // the console's foot now)
  // (the roof kit's swap at the lift is among the HUD's prompts: the dashboard has the console's middle)
  ctx.restore();
}

/**
 * Whether the rover's HUD is on its windshield this frame (src/flight/glasshud.js): the card draws the Beetle's cab round the eye (btCab: cockpit view, the model on, the frame on) and the glass has its
 * screens. Not in the chase and free views (they keep the screen HUD), and not where the cab is the flat one.
 */
export const glassHudOn = (btCab, screens = null) => !!btCab && (!screens || !!screens.glass);
/** What glassData wants of the rover, from its world frame (w: { p, f, r, u }), the local ground (g: { n, body } from groundUnder, or null), its speed (m/s) and the clock. */
export const glassInputs = (w, g, speed, t, eye = ROVER_EYE) => ({ fr: w, eye, up: g ? g.n : null, axis: g && g.body ? g.body.axis : null, speed, t });
