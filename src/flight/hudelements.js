// The flight HUD as separate elements (docs/hud/pixel-grid/README.md): each instrument or panel has its own box and is
// drawn by a function told only where its box's top left is (x, y), so it can be drawn anywhere: on the screen's UI
// layer (drawElement: at its place), or alone into a canvas of its own at any texel scale (elementCanvas), which is how
// a later stage would put the same instruments on holograms around the ship. A box is where the element sits on the
// screen and the room it is meant to keep to; a hologram's rings and the like may reach a few units past it
// (elementCanvas leaves a margin). What is anchored to the world (brackets, the reticle, the pitch ladder) is not an
// element: it is drawn over the view.
import { gridContext } from './hudfont.js';

/** The margin (units) round an element's box in a canvas of its own. */
export const MARGIN = 12;
/** An element: its id, its box on the screen's layer (UI units), and draw(ctx, x, y) with the box's top left at x, y. */
export const element = (id, x, y, w, h, draw) => ({ id, x, y, w, h, draw });
/** An element on the screen's layer, at its place. */
export const drawElement = (ctx, el) => el.draw(ctx, el.x, el.y);
/** An element alone in a canvas of its own, k texels to a unit, its box MARGIN in from each edge. make(w, h): a canvas. */
export function elementCanvas(el, k, make) {
  const cv = make(Math.ceil((el.w + MARGIN * 2) * k), Math.ceil((el.h + MARGIN * 2) * k)), g = gridContext(cv.getContext('2d'), k);
  g.hair = k > 1 ? k : 0;
  el.draw(g, MARGIN, MARGIN);
  return cv;
}
