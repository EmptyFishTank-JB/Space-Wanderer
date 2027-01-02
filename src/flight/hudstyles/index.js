// The HUD styles: which one draws, and the fall back to CLASSIC. A style draws the flying ship's views (normal space, gravity drive, glide, jump, landing and the
// approach to a port, combat); the docked menu, the skiff, the rover and the suit have no design in the new styles yet and keep the classic HUD.
import { drawHud } from '../hud.js';
import { drawSpeederHud } from '../speederhud.js';
import { drawDiveHud } from '../divehud.js';
import { hudStyle } from '../../render/ui.js';
import { hudState } from '../hudstate.js';
import { setGradeAlert } from '../grade-context.js';
import { drawRedline } from '../redline-hud.js';
import * as consoleStyle from './console.js';
import * as visorStyle from './visor.js';
import * as clusterStyle from './cluster.js';
import * as haloStyle from './halo.js';

export const STYLES = { console: consoleStyle, visor: visorStyle, cluster: clusterStyle, halo: haloStyle };
/** The style that draws these options: the setting's, or 'classic' where the style has no design for the view. */
export function styleOf(o, wanted = hudStyle()) {
  const c = o.craft;
  if (c.kind === 'speeder') return 'speeder'; // (its own racing HUD, whatever the style)
  if (!STYLES[wanted]) return 'classic';
  if (c.kind !== 'ship' || c.mode === 'docked' || o.dockBox) return 'classic';
  return wanted;
}
/** Draw the HUD in the style set (CLASSIC: drawHud as it was). Returns the style that drew. */
export function drawHudAny(ctx, o) {
  const st = styleOf(o);
  if (st === 'speeder' && o.race && o.race.dive) { drawDiveHud(ctx, o.race.dive); return 'dive'; } // (the submersible racer's dive HUD: src/flight/divehud.js)
  if (st === 'speeder') { drawSpeederHud(ctx, o.race); return st; } // (its racing map's fills are rows: left at a unit)
  // (on the UI layer finer than 1 texel a unit: the flight HUD's lines, strokes and ellipses a texel thick, docs/hud/pixel-grid/)
  const hair = ctx.hair;
  if (ctx.grid && ctx.k > 1) ctx.hair = ctx.k;
  try {
    const S = hudState(o);
    setGradeAlert(S.alert); // (the alert also tints the next frame's color grade, subtly: grade-context.js)
    if (st === 'classic') drawHud(ctx, o);
    else STYLES[st].draw(ctx, o, S); // (the banner, the steer-to-mark cue, the ground word and the idle hint are lines of the style's message panel: src/flight/msgpanel.js)
    if (o.redline) drawRedline(ctx, o); // (the Redline Burn's gauge, margin, vector and warnings over any style: src/flight/redline-hud.js)
    return st;
  } finally { if (ctx.grid) ctx.hair = hair; }
}
