// A plate world's fine map (celestial.js plateHiGen: 1024 x 512 RGBA8, the color with the height in alpha) as ONE texture on the card, whoever reads it: the world's ball (gpu-ocean-glsl.js), the near
// sea's shelf (gpu-sea-glsl.js, through the same GLSL) and the near ground's colors (gpu-ground-glsl.js). Each drawer asks for it by the map's object every time it draws (a Map lookup) and binds the
// handle on its own unit; the first ask sends it (2.8 MB with its mips) and the least recently asked one is let go of past FINE_KEEP worlds, so none of them keeps a copy or a handle of its own.
export const FINE_KEEP = 4;
/** Counts for the tests and the frame's report: textures sent, and the bytes. */
export const fineMapStats = { uploads: 0, bytes: 0 };
const books = new WeakMap(); // dev -> { gen, map: Map(hi -> { tex, used }), clock }

/** The card's texture of a fine map `hi` ({ w, h, rgba }): RGBA8, mipmapped, linear both ways, wrapping round the world (S) and clamped at the poles (T). Left bound on `unit` (the caller's own). */
export function fineMap(dev, hi, unit) {
  const gl = dev.gl;
  let b = books.get(dev);
  if (!b || b.gen !== dev.generation) { b = { gen: dev.generation, map: new Map(), clock: 0 }; books.set(dev, b); }
  let e = b.map.get(hi);
  if (!e) {
    if (b.map.size >= FINE_KEEP) {
      let old = null;
      for (const [k, v] of b.map) if (!old || v.used < old[1].used) old = [k, v];
      gl.deleteTexture(old[1].tex); b.map.delete(old[0]);
    }
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(hi.w, hi.h))) + 1, gl.RGBA8, hi.w, hi.h);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, hi.w, hi.h, gl.RGBA, gl.UNSIGNED_BYTE, hi.rgba);
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    e = { tex: t, used: 0 };
    b.map.set(hi, e);
    fineMapStats.uploads++; fineMapStats.bytes += hi.rgba.byteLength;
  }
  e.used = ++b.clock;
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, e.tex);
  return e.tex;
}
/** For the tests: how many fine maps the card holds for a drawer's device. */
export const fineMapCount = (dev) => { const b = books.get(dev); return b && b.gen === dev.generation ? b.map.size : 0; };
