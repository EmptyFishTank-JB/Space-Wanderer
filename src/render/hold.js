// A picture held still: behind a screen that covers the game, or holds it still (the pause screen and the screens off
// it, the galaxy map), the 3D is drawn a few frames and then kept, and the kept picture stands in for it each frame
// after, until what's behind would show a change (a graphics setting, the window's size, the render scale: whatever
// the key says) or the screen closes. Pure: the app keeps the picture itself (src/render/app.js), and the scene
// (src/ui/pilot.js) asks, each frame, whether it may leave the 3D undrawn.

/** How many frames are drawn before the picture's kept (the drawing settles: a new scale's buffers, motion blur's trail). */
export const HOLD_FRAMES = 4;

/**
 * The scene's side, behind a screen that covers it or holds the game still (h: this frame's handle from begin, or
 * none; scene: which view's behind, as text, so a picture kept of one isn't put behind another, the galaxy map's
 * flight behind the pause opened from it): whether to draw the 3D this frame (to be kept), or leave it undrawn, the
 * kept picture standing for it.
 */
export function drawBehind(h, scene = '') {
  if (!h) return true;
  h.scene = scene;
  if (h.ok()) { h.used = true; return false; }
  h.take = true;
  return true;
}

export class PictureHold {
  constructor() { this.key = null; this.n = 0; this.ms = []; this.last = 'none'; }
  /**
   * This frame's handle, for the scene: ok() says whether the kept picture can stand for the 3D now (key: a function
   * giving what the picture depends on, as text, asked when the scene asks, so a setting changed this very frame
   * counts). The scene sets `used` when it leaves the 3D undrawn, `take` when it draws it to be kept.
   */
  begin(key) {
    const h = { used: false, take: false, scene: '' };
    h.key = () => `${key()}|${h.scene}`;
    h.ok = () => this.key !== null && this.n >= HOLD_FRAMES && this.key === h.key();
    return h;
  }
  /**
   * Once the scene's drawn, what the app does with the picture: 'use' (put the kept one on screen), 'keep' (this one
   * was drawn to be kept: copy it), or 'none' (drawn as usual; anything kept let go).
   */
  end(h) {
    if (h.used && this.key !== null) return (this.last = 'use');
    if (h.take) {
      const k = h.key();
      if (k !== this.key) { this.key = k; this.n = 0; this.ms = []; }
      this.n++;
      return (this.last = 'keep');
    }
    this.key = null; this.n = 0; this.ms = [];
    return (this.last = 'none');
  }
  /** The frame's time (ms), at its end: a frame drawn to be kept is timed (from the second, the first carrying the change). */
  took(ms) { if (this.last === 'keep' && this.n > 1) this.ms.push(ms); }
  /** The drawn frames' time (ms, averaged), or null before there's one to tell. */
  drawnMs() { return this.ms.length ? this.ms.reduce((a, b) => a + b, 0) / this.ms.length : null; }
}
