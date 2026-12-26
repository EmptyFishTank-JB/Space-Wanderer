// A herd animal's packed model (src/fauna/data/<id>.js, made by tools/fauna-import.mjs from a Blender export: rigid parts, one texture) as polygons for the
// card's models pass (gpu-models.js): each level's triangles with their texels and smooth normals, each carrying its part's number (`xf`), so one mesh is
// baked once and every animal is posed by its own row of the xf table (the vertex shader's F_XF; herd-rig.js). Pure: no DOM.
import { bytesOfBase64, mipsOf } from '../models/hdm.js';

const typed = (Type, s) => { const b = bytesOfBase64(s); return new Type(b.buffer, 0, b.byteLength / Type.BYTES_PER_ELEMENT); };

/** The model's texture as the card's atlas takes it: RGBA words, with its smaller copies. */
export function textureOf(M) {
  const job = textureJob(M, Infinity);
  for (;;) { const r = job.next(); if (r.done) return r.value; }
}
/** textureOf as a job: `rows` rows of texels a slice, then the smaller copies. */
export function* textureJob(M, rows = 128) {
  const { w, h } = M.texture, pal = typed(Uint8Array, M.texture.palette), ix = typed(Uint8Array, M.texture.index), data = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    if (y && y % rows === 0) yield;
    for (let i = y * w, e = i + w; i < e; i++) { const k = ix[i] * 3; data[i] = ((255 << 24) | (pal[k + 2] << 16) | (pal[k + 1] << 8) | pal[k]) >>> 0; }
  }
  const tex = { w, h, data, wrap: false };
  tex.mips = rows === Infinity ? mipsOf(tex) : yield* mipsJob(tex, rows);
  return tex;
}
/** hdm.js mipsOf as a job (the same smaller copies, texel for texel): `rows` rows of a copy a slice. */
export function* mipsJob(tex, rows = 128, minSize = 8) {
  const out = [tex];
  let { w, h, data } = tex, n = 0;
  while (w > minSize && h > minSize) {
    const nw = w >> 1, nh = h >> 1, d = new Uint32Array(nw * nh);
    for (let y = 0; y < nh; y++) {
      if (++n % rows === 0) yield;
      for (let x = 0; x < nw; x++) {
        let r = 0, g = 0, b = 0;
        for (let k = 0; k < 4; k++) { const c = data[(y * 2 + (k >> 1)) * w + x * 2 + (k & 1)]; r += c & 255; g += (c >> 8) & 255; b += (c >> 16) & 255; }
        d[y * nw + x] = (255 << 24) | ((b >> 2) << 16) | ((g >> 2) << 8) | (r >> 2);
      }
    }
    out.push({ w: nw, h: nh, data: d, wrap: false });
    w = nw; h = nh; data = d;
  }
  return out;
}

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));

/** One level's polygons. A part's number is its place in M.bones, from 1. */
export function polysOf(M, level, tex) {
  const job = polysJob(M, level, tex, Infinity);
  for (;;) { const r = job.next(); if (r.done) return r.value; }
}
/** polysOf as a job, handing the frame back every `slice` triangles (herd-warm.js: a model made ready ahead of its first sight). */
export function* polysJob(M, level, tex, slice = 1500) {
  const L = M.lods[level], pos = typed(Int16Array, L.pos), uv = typed(Uint16Array, L.uv), nrm = typed(Int8Array, L.nrm), mat = typed(Uint8Array, L.mat), part = typed(Uint8Array, L.part), flags = typed(Uint8Array, L.flags);
  const mats = M.matNames.map((n) => ({ ...M.materials[n], rgb: hex(M.materials[n].color) })), out = new Array(L.tris), s = 1 / M.scale;
  for (let i = 0; i < L.tris; i++) {
    if (i && i % slice === 0) yield;
    const pts = [0, 1, 2].map((k) => [pos[i * 9 + k * 3] * s, pos[i * 9 + k * 3 + 1] * s, pos[i * 9 + k * 3 + 2] * s]);
    const u = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]], w = [pts[2][0] - pts[0][0], pts[2][1] - pts[0][1], pts[2][2] - pts[0][2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], len = Math.hypot(n[0], n[1], n[2]) || 1;
    for (let a = 0; a < 3; a++) n[a] /= len;
    const m = mats[mat[i]], p = { pts, n, c: m.rgb, xf: part[i] + 1, noCull: !!(flags[i] & 1) };
    if (m.emissive) p.kind = 'lamp'; // (the eyes glow: their own light, whatever the star does)
    else {
      p.kind = 'ext';
      p.tex = tex;
      p.uvs = [0, 1, 2].map((k) => [(uv[i * 6 + k * 2] / 65535) * tex.w, (uv[i * 6 + k * 2 + 1] / 65535) * tex.h]);
      p.vn = [0, 1, 2].map((k) => { const v = [nrm[i * 9 + k * 3], nrm[i * 9 + k * 3 + 1], nrm[i * 9 + k * 3 + 2]], l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; });
    }
    out[i] = p;
  }
  return out;
}

/** herdModel as a job (herd-warm.js): the texture, then each level a slice at a time. */
export function* herdModelJob(M, slice = 1500) {
  const tex = yield* textureJob(M, slice === Infinity ? Infinity : 96);
  yield;
  const levels = [];
  for (let k = 0; k < M.lods.length; k++) levels.push(yield* polysJob(M, k, tex, slice));
  return { id: M.id, bones: M.bones, dimensions: M.dimensions, levels };
}

/** The whole model: { id, bones, dimensions, levels: [polys, polys, polys] }. */
export function herdModel(M) {
  const tex = textureOf(M);
  return { id: M.id, bones: M.bones, dimensions: M.dimensions, levels: M.lods.map((_, k) => polysOf(M, k, tex)) };
}
