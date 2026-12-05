// Trailglass cab instrumentation at the game's native 320 × 180 resolution.
import { text } from '../render/gfx.js';

// (the Trailglass Beetle's: its driver's eye under the canopy, models.js beetleDrivingPosition; its rear camera housing)
export const ROVER_EYE = [-0.64, 0, 2.61];
export const ROVER_REAR_LENS = [-3.52, 0, -.15]; // (about 1.15 m over the ground: the Beetle's origin rides 1.3 m up)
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
export function drawRoverCab(ctx, rear, rover, lift, swapKey) {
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
  // (what the roof kit says, the lift's distance and bearing or the work light, is on the HUD's flags: the dashboard has
  // the console's foot now)
  // (the roof kit's swap at the lift is among the HUD's prompts: the dashboard has the console's middle)
  ctx.restore();
}
