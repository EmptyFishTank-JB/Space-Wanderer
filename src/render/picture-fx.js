// What the picture's own effects are given (the GRAPHICS screen's BLOOM, ANTI-ALIASING and SHARPENING rows): the options of src/render/post.js's passes,
// in one place, so the processor's (src/render/app.js picturePasses) and the card's (src/render/gpu/post-gl.js, run by src/flight/render-post.js) are
// handed the very same numbers. `s` is the render scale the effects are to reach as far at.

/** Bloom's options at a level (1 low, 2 high) and render scale s. */
export const bloomOptions = (level, s = 1) => (level === 1 ? { k: 0.7, threshold: 205, passes: 2, scale: s } : { k: 1.1, threshold: 180, passes: 3, scale: s });
/** Sharpening's options. */
export const SHARPEN_OPTIONS = { k: 0.6 };
/**
 * Bloom's options on the float frame (post-gl.js bloom on a 'hdr' frame): the threshold as LINEAR light (1 is diffuse white), the byte threshold's own, so a picture with
 * nothing over white blooms exactly as it did; `over` is the share of a source's light above white added to what glows.
 */
export const bloomHdrOptions = (level, s = 1) => {
  const o = bloomOptions(level, s);
  return { k: o.k, thresholdLin: Math.pow(o.threshold / 255, 2.2), over: 0.25, passes: o.passes, scale: s };
};
