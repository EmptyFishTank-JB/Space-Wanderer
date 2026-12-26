// The models' atlas's feed tiles (gpu-models-draw.js calls drawFeedTiles before its pass): a live texture with a `feed` (card-feed.js CardFeed: a picture the card drew, its texture kept,
// the Beetle's aft camera) has its rectangle of the atlas written on the card, the feed's picture where the texture's own texel is the key (roverscreens.js FEED_KEY), its texel
// elsewhere (the label). Nothing read back. Kept apart from the models' draw code: its own small program, not the models' shaders.

/** The units the feed tiles' pass reads its two textures on (none the models' pass keeps a table on). */
const FEED_UNITS = { label: 9, pic: 10 };
/** The alpha (of 255) a live texture's texel has where its feed's picture shows (roverscreens.js FEED_KEY). */
export const FEED_KEY_ALPHA = 1;

/**
 * The atlas's feed tiles: a live texture with a `feed` (card-feed.js CardFeed: a picture the card drew this frame or before, its texture kept) has its rectangle of the atlas written
 * here on the card: where the texture's own texel is the key (alpha 1 of 255, FEED_KEY) the feed's picture, scaled to the tile by the whole texel as the processor's tile did
 * (roverscreens.js aft_camera), elsewhere the texel itself (the label, the frame). The texture's own texels go up to a small texture of their own only when its rev moves (the label
 * drawn once). Nothing read back. A feed with no picture leaves the rectangle as the texture's own texels.
 */
export function drawFeedTiles(D) {
  const A = D.store.atlas, gl = D.gl;
  for (const e of A.entries) {
    const feed = e.tex.live && e.tex.feed, pic = feed && feed.picture(D.dev);
    if (!pic) continue;
    if (!D.feedProg) {
      const vs = '#version 300 es\nvoid main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }';
      const fs = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D uLabel; uniform highp sampler2D uPic; uniform ivec4 uR; uniform ivec2 uP;
out vec4 o;
void main() {
ivec2 q = ivec2(gl_FragCoord.xy) - uR.xy;
vec4 l = texelFetch(uLabel, q, 0);
if (abs(l.a * 255.0 - ${FEED_KEY_ALPHA}.0) < 0.5) { ivec2 s = min(uP - 1, (q * uP) / uR.zw); o = vec4(texelFetch(uPic, s, 0).rgb, 1.0); } else o = l;
}`;
      const mk = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the feed tile's shader: ${gl.getShaderInfoLog(sh)}`); return sh; };
      const p = gl.createProgram();
      gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`the feed tile's shader: ${gl.getProgramInfoLog(p)}`);
      gl.useProgram(p);
      gl.uniform1i(gl.getUniformLocation(p, 'uLabel'), FEED_UNITS.label); gl.uniform1i(gl.getUniformLocation(p, 'uPic'), FEED_UNITS.pic);
      D.feedProg = { p, uR: gl.getUniformLocation(p, 'uR'), uP: gl.getUniformLocation(p, 'uP') };
      D.feedFb = gl.createFramebuffer(); D.feedVao = gl.createVertexArray(); D.feedLabels = new Map();
    }
    let L = D.feedLabels.get(e);
    if (!L || L.w !== e.w || L.h !== e.h) {
      if (L) gl.deleteTexture(L.tex);
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + FEED_UNITS.label); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, e.w, e.h); D.nearest(gl.TEXTURE_2D);
      L = { tex: t, w: e.w, h: e.h, rev: -1 }; D.feedLabels.set(e, L);
    }
    gl.activeTexture(gl.TEXTURE0 + FEED_UNITS.label); gl.bindTexture(gl.TEXTURE_2D, L.tex);
    if (L.rev !== (e.tex.rev | 0)) { const d = e.tex.data; gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, e.w, e.h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(d.buffer, d.byteOffset, d.byteLength)); L.rev = e.tex.rev | 0; }
    gl.activeTexture(gl.TEXTURE0 + FEED_UNITS.pic); gl.bindTexture(gl.TEXTURE_2D, pic.tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, D.feedFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, D.atlas, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.viewport(e.x, e.y, e.w, e.h);
    gl.useProgram(D.feedProg.p);
    gl.uniform4i(D.feedProg.uR, e.x, e.y, e.w, e.h); gl.uniform2i(D.feedProg.uP, pic.w, pic.h);
    gl.bindVertexArray(D.feedVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const u of [FEED_UNITS.label, FEED_UNITS.pic]) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.activeTexture(gl.TEXTURE0);
    D.last.feeds = (D.last.feeds || 0) + 1;
  }
}
