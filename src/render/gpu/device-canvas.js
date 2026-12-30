// The card's own canvas (the WebGL context's, dev.canvas), shared by the frame's last pass (compose-gl.js present: the picture, at its own size) and the film look
// (post-gl.js filmLook: at the look's size, often another). Setting a canvas's size makes its drawing buffer again, and the two set it to their two sizes each frame,
// four reallocations a frame (docs/engine/cpu-frame.md). So the canvas only ever grows, to the biggest size asked of it, each pass draws in the bottom-left corner of it
// (the viewport at 0, 0, as before), and whoever puts it on a page canvas takes that corner: drawImage with a source rectangle. Drawn one to one, or scaled with no
// smoothing (the PIXEL upscaling, the default), that is the picture it was to the bit; drawn scaled and smoothed, the browser's filter reads past the corner's edge,
// so there the film look still sizes the canvas exactly (fitDevice's exact). Pure: a canvas, or anything with a width and height (the tests' stand-ins).

/**
 * The canvas made at least w x h (never smaller: it is not reallocated when the sizes asked of it take turns), and the corner drawn in noted on it. Returns it.
 * exact: made exactly w x h, as before. For a picture that will be drawn scaled with smoothing (the film look's SMOOTH and some SHARP upscaling): the browser's
 * filter reads a texel past the corner's edge there, which on an exact canvas is the edge's own (clamped) and on a bigger one whatever lies beyond it.
 * A picture drawn one to one (present's) is the same either way.
 */
export function fitDevice(c, w, h, exact = false) {
  if (exact) { if (c.width !== w) c.width = w; if (c.height !== h) c.height = h; }
  else { if (c.width < w) c.width = w; if (c.height < h) c.height = h; }
  c.picW = w; c.picH = h;
  return c;
}

/** The source rectangle of what was last drawn in the canvas: [sx, sy, sw, sh] (the bottom-left corner, in the canvas's top-down rows). */
export function deviceRect(c) {
  const w = c.picW ?? c.width, h = c.picH ?? c.height;
  return [0, c.height - h, w, h];
}

/** The canvas's last picture on ctx at dx, dy, dw x dh (its own size by default). */
export function drawDevice(ctx, c, dx = 0, dy = 0, dw, dh) {
  const [sx, sy, sw, sh] = deviceRect(c);
  ctx.drawImage(c, sx, sy, sw, sh, dx, dy, dw ?? sw, dh ?? sh);
}
