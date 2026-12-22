// The HUD styles: which one draws, and the fall back to CLASSIC. A style draws the flying ship's views (normal space, gravity drive, glide, jump, landing and the
// approach to a port, combat); the docked menu, the skiff, the rover and the suit have no design in the new styles yet and keep the classic HUD.
import { drawHud } from '../hud.js';
import { drawSpeederHud } from '../speederhud.js';
import { hudStyle, UW, UH } from '../../render/ui.js';
import { element, drawElement } from '../hudelements.js';
import { drawFeedback } from '../landing-draw.js';
import { hudState } from '../hudstate.js';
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
  if (st === 'speeder') { drawSpeederHud(ctx, o.race); return st; } // (its racing map's fills are rows: left at a unit)
  // (on the UI layer finer than 1 texel a unit: the flight HUD's lines, strokes and ellipses a texel thick, docs/hud/pixel-grid/)
  const hair = ctx.hair;
  if (ctx.grid && ctx.k > 1) ctx.hair = ctx.k;
  try {
    if (st === 'classic') { drawHud(ctx, o); return st; }
    STYLES[st].draw(ctx, o, hudState(o));
    // (the banner, the steer-to-mark cue, the ground word and the idle hint, over whichever style drew; the chip is the style's own, from S.modeLine)
    (o.hudSink || drawElement)(ctx, element('banner', 0, 0, UW, UH, (g, x, y) => drawFeedback(g, o, o.t || 0, UH, UW, x, y)));
    return st;
  } finally { if (ctx.grid) ctx.hair = hair; }
}
