// The HUD styles: which one draws, and the fall back to CLASSIC. A style draws the flying ship's views (normal space, supercruise, glide, jump, landing and the
// approach to a port, combat); the docked menu, the skiff, the rover and the suit have no design in the new styles yet and keep the classic HUD.
import { drawHud } from '../hud.js';
import { hudStyle } from '../../render/ui.js';
import { hudState } from '../hudstate.js';
import * as consoleStyle from './console.js';
import * as visorStyle from './visor.js';
import * as clusterStyle from './cluster.js';
import * as haloStyle from './halo.js';

export const STYLES = { console: consoleStyle, visor: visorStyle, cluster: clusterStyle, halo: haloStyle };
/** The style that draws these options: the setting's, or 'classic' where the style has no design for the view. */
export function styleOf(o, wanted = hudStyle()) {
  if (!STYLES[wanted]) return 'classic';
  const c = o.craft;
  if (c.kind !== 'ship' || c.mode === 'docked' || o.dockBox) return 'classic';
  return wanted;
}
/** Draw the HUD in the style set (CLASSIC: drawHud as it was). Returns the style that drew. */
export function drawHudAny(ctx, o) {
  const st = styleOf(o);
  if (st === 'classic') { drawHud(ctx, o); return st; }
  STYLES[st].draw(ctx, o, hudState(o));
  return st;
}
