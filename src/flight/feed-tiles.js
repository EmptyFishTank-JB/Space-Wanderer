// The models' atlas's feed tile (gpu-models-draw.js): a live texture with a `feed` (card-feed.js CardFeed: a picture the card drew, its texture kept, the Beetle's aft camera) shows the
// feed's picture where the texture's own texel is the key (roverscreens.js FEED_KEY), its texel elsewhere (the label). The models' own fragment shader does it as it reads the texel
// (gpu-models-glsl.js texel(): the picture's texture on a unit of its own, SAMPLERS.uFeed, and the entry marked in the rectangle table), so nothing is drawn into the atlas: no pass of
// its own, no switch of render target, and the atlas (up to 8192 x 8192) is never a render target, only sent to and sampled, as on the processor's feed. Nothing read back.

/** The alpha (of 255) a live texture's texel has where its feed's picture shows (roverscreens.js FEED_KEY). */
export const FEED_KEY_ALPHA = 1;

/**
 * The atlas's entry showing a feed this frame, and the feed's picture: { index (in A.entries), pic { tex, w, h } }, or null (no feed has a picture: its tile shows its own texels,
 * the key black). One feed a frame (the shader has one unit for it): the first entry with a picture, the Beetle's aft camera.
 */
export function feedOf(A, dev) {
  for (let i = 0; i < A.entries.length; i++) {
    const e = A.entries[i], feed = e.tex.live && e.tex.feed, pic = feed && feed.picture(dev);
    if (pic) return { index: i, pic };
  }
  return null;
}

/** The rectangle table (gpu-models.js ModelAtlas.rects: 8 floats an entry, x y w h, wrap and three spare) with the feed's entry marked (its sixth float 1: texel() looks for it). */
export function markFeed(rects, feed) {
  if (feed && feed.index * 8 + 5 < rects.length) rects[feed.index * 8 + 5] = 1;
  return rects;
}

/** The picture's pixel a tile's texel (x, y) of a tile w x h shows, the picture P = [pw, ph]: scaled by the whole texel, as the processor's tile was (roverscreens.js aft_camera). */
export const feedTexel = (x, y, w, h, pw, ph) => [Math.min(pw - 1, Math.floor((x * pw) / w)), Math.min(ph - 1, Math.floor((y * ph) / h))];

/**
 * The tile as the shader shows it, on the processor (the tools' pictures only: aft-feed-check.mjs): label (RGBA bytes, w x h, rows as in the atlas) with the picture (RGBA bytes,
 * pw x ph, rows as in its texture) where the label's texel is the key. Returns new RGBA bytes.
 */
export function composeFeedTile(label, w, h, pic, pw, ph) {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (label[i + 3] === FEED_KEY_ALPHA) { const [sx, sy] = feedTexel(x, y, w, h, pw, ph), k = (sy * pw + sx) * 4; out[i] = pic[k]; out[i + 1] = pic[k + 1]; out[i + 2] = pic[k + 2]; out[i + 3] = 255; }
    else for (let c = 0; c < 4; c++) out[i + c] = label[i + c];
  }
  return out;
}

/** The GLSL of the feed in texel() (gpu-models-glsl.js): c the atlas's texel, t its place in the entry's texture (size), x the rectangle table's second texel (y: the feed's mark). */
export const FEED_GLSL = `uniform sampler2D uFeed;    // the feed's picture (card-feed.js: the Beetle's aft camera), where its tile's texel is the key (feed-tiles.js)
uniform ivec2 uFeedP;       // its size; 0 0: no feed this frame
vec4 feedTexel(vec4 c, vec4 x, ivec2 t, ivec2 size) {
  if (x.y < 0.5 || uFeedP.x <= 0 || abs(c.a * 255.0 - ${FEED_KEY_ALPHA}.0) >= 0.5) return c;
  ivec2 s = min(uFeedP - 1, (t * uFeedP) / size);
  return vec4(texelFetch(uFeed, s, 0).rgb, 1.0);
}`;
