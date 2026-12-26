// A wild species' model, made from its family's (src/fauna/data/wild-<family>.js, tools/blender/wildfauna.py) and its genome (src/fauna/wild.js): the
// options it does not have left out (horns, crests, tusks, a mane: whole parts), the proportions stretched (legs, body, neck, girth, horns, wings), and the
// masks texture recolored (coat, belly, pattern, keratin, skin). The result has the same shape as herd-model.js herdModel's ({ id, bones, dimensions,
// levels }), so gpu-herds.js draws it as it draws the Frosthorn. Made as a job (variantModelJob), a slice at a time, so it costs no frame a hitch. Pure.
import { bytesOfBase64, mipsOf } from '../models/hdm.js';
import { mipsJob } from './herd-model.js';

const typed = (Type, s) => { const b = bytesOfBase64(s); return new Type(b.buffer, 0, b.byteLength / Type.BYTES_PER_ELEMENT); };
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** The scale kinds of the parts: legs (by the _up/_low/_foot names), necks, horns, wings; the rest take their parent's. */
const LEG = /^(.+)_(up|low|foot)$/;
const HORNS = new Set(['horn_a', 'horn_b', 'tusk']);

/**
 * The maps that stretch a model: for each bone b, M_b(p) = M_parent(pivot_b) + S_b (p - pivot_b), S_b diagonal. The root (the body) is lifted by how much
 * longer the legs are and stretched in length (bodyK) and girth (girthK); a neck by neckK; horns and tusks by hornK; wings across by wingK; a leg's z so its
 * foot stays on the ground and its hip meets the body; any other part as its parent. shape: { legK, bodyK, neckK, girthK, hornK, wingK } (1: as modeled).
 * Returns { at(bone, p) -> p', S (by bone: [sx, sy, sz]), pivots (by bone) }.
 */
export function shapeMaps(bones, shape = {}, ground = true) {
  const k = (n) => (shape[n] == null ? 1 : shape[n]);
  const by = new Map(bones.map((b) => [b.name, b])), S = new Map(), base = new Map(), piv = new Map();
  const root = bones.find((b) => b.parent == null), hips = bones.filter((b) => /_up$/.test(b.name) && by.get(b.parent) === root);
  const hipZ = hips.length ? hips.reduce((s, b) => s + b.pivot[2], 0) / hips.length : 0, lift = ground ? hipZ * (k('legK') - 1) : 0;
  const M = (name, p) => { const o = base.get(name), s = S.get(name), q = by.get(name).pivot; return [o[0] + s[0] * (p[0] - q[0]), o[1] + s[1] * (p[1] - q[1]), o[2] + s[2] * (p[2] - q[2])]; };
  for (const b of bones) {
    if (b === root) { S.set(b.name, [k('bodyK'), k('girthK'), k('girthK')]); base.set(b.name, [b.pivot[0], b.pivot[1], b.pivot[2] + lift]); piv.set(b.name, base.get(b.name)); continue; }
    const at = M(b.parent, b.pivot), ps = S.get(b.parent), leg = LEG.exec(b.name);
    let s = ps;
    if (leg && b.name.endsWith('_up') && ground) s = [1, 1, b.pivot[2] > 1e-6 ? at[2] / b.pivot[2] : 1]; // (its foot on the ground, its hip where the body put it)
    else if (leg && !b.name.endsWith('_up')) s = S.get(leg[1] + '_up') || ps;
    else if (leg) s = [1, 1, 1];
    else if (b.name === 'neck') s = [k('neckK'), k('neckK'), k('neckK')];
    else if (b.name === 'head' && by.get(b.parent) && by.get(b.parent).name === 'neck') s = [1, 1, 1];
    else if (b.name === 'head' || b.name === 'tail') s = [1, 1, 1];
    else if (HORNS.has(b.name) || b.name === 'streamers') s = [k('hornK'), k('hornK'), k('hornK')];
    else if (/^wing_/.test(b.name)) s = [1, k('wingK'), 1];
    S.set(b.name, s); base.set(b.name, at); piv.set(b.name, at);
  }
  return { at: M, S, pivots: piv };
}

/** A species' palette of masks recolored: genome colors { coat, belly, pattern, keratin, skin }, stripes, spots (0..1). RGBA words, one an entry. */
export function recolorPalette(pal4, g) {
  const n = pal4.length / 4, out = new Uint32Array(n), c = g.colors;
  for (let i = 0; i < n; i++) {
    const sh = pal4[i * 4] / 204, A = pal4[i * 4 + 1] / 255, B = pal4[i * 4 + 2] / 255, r = pal4[i * 4 + 3] / 255;
    let col;
    if (r > 0.85) col = c.skin;
    else if (r > 0.6) col = c.keratin;
    else {
      const t = clamp01(r / 0.5), k = clamp01(A * (g.stripes || 0) + B * (g.spots || 0)) * (1 - 0.8 * t);
      col = [0, 1, 2].map((a) => (c.coat[a] * (1 - t) + c.belly[a] * t) * (1 - k) + c.pattern[a] * k);
    }
    const q = col.map((v) => Math.max(0, Math.min(255, Math.round(v * sh))));
    out[i] = ((255 << 24) | (q[2] << 16) | (q[1] << 8) | q[0]) >>> 0;
  }
  return out;
}

/** The species' texture: the family's masks through its palette, with smaller copies. */
export function variantTexture(M, g) {
  const job = variantTextureJob(M, g, Infinity);
  for (;;) { const r = job.next(); if (r.done) return r.value; }
}
/** variantTexture as a job: `rows` rows a slice, then the smaller copies. */
export function* variantTextureJob(M, g, rows = 128) {
  const { w, h } = M.texture, pal = recolorPalette(typed(Uint8Array, M.texture.palette), g), ix = typed(Uint8Array, M.texture.index), data = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) { if (y && y % rows === 0) yield; for (let i = y * w, e = i + w; i < e; i++) data[i] = pal[ix[i]]; }
  const tex = { w, h, data, wrap: false };
  tex.mips = rows === Infinity ? mipsOf(tex) : yield* mipsJob(tex, rows);
  return tex;
}

/** The parts a genome leaves out (the options it lacks), as part numbers (from 0, in M.bones' order). */
export function hiddenParts(M, g) {
  const keep = new Set(g.options || []), out = new Set();
  for (const o of M.options || []) if (!keep.has(o)) for (const p of M.optionParts[o] || [o]) { const i = M.bones.findIndex((b) => b.name === p); if (i >= 0) out.add(i); }
  return out;
}

/**
 * The job that makes a species' model: yields every `slice` triangles, returns { id, family, bones (stretched pivots; .plan for the rig), dimensions,
 * landmarks, levels: [polys x 3], tex }. The polygons are herd-model.js's kind: texels and smooth normals, each its part's number (xf).
 */
export function* variantModelJob(M, g, slice = 1500) {
  const ground = M.kind !== 'flier', sm = shapeMaps(M.bones, g.shape, ground), hidden = hiddenParts(M, g);
  const tex = yield* variantTextureJob(M, g, slice === Infinity ? Infinity : 128);
  yield;
  const eyeC = g.colors.eye || hex(M.materials.eye ? M.materials.eye.color : '#ffd27a');
  const mats = M.matNames.map((n) => ({ ...M.materials[n], rgb: n === 'eye' ? eyeC : hex(M.materials[n].color) }));
  const names = M.bones.map((b) => b.name), levels = [];
  let done = 0;
  for (let level = 0; level < M.lods.length; level++) {
    const L = M.lods[level], pos = typed(Int16Array, L.pos), uv = typed(Uint16Array, L.uv), nrm = typed(Int8Array, L.nrm), mat = typed(Uint8Array, L.mat), part = typed(Uint8Array, L.part), flags = typed(Uint8Array, L.flags);
    const out = [], s = 1 / M.scale;
    for (let i = 0; i < L.tris; i++) {
      if (++done % slice === 0) yield;
      if (hidden.has(part[i])) continue;
      const bone = names[part[i]], S = sm.S.get(bone);
      const pts = [0, 1, 2].map((k) => sm.at(bone, [pos[i * 9 + k * 3] * s, pos[i * 9 + k * 3 + 1] * s, pos[i * 9 + k * 3 + 2] * s]));
      if (ground) for (const p of pts) if (p[2] < 0) p[2] = 0;
      const u = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]], w = [pts[2][0] - pts[0][0], pts[2][1] - pts[0][1], pts[2][2] - pts[0][2]];
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], len = Math.hypot(n[0], n[1], n[2]) || 1;
      for (let a = 0; a < 3; a++) n[a] /= len;
      const m = mats[mat[i]], p = { pts, n, c: m.rgb, xf: part[i] + 1, noCull: !!(flags[i] & 1) };
      if (m.emissive) p.kind = 'lamp';
      else {
        p.kind = 'ext';
        p.tex = tex;
        p.uvs = [0, 1, 2].map((k) => [(uv[i * 6 + k * 2] / 65535) * tex.w, (uv[i * 6 + k * 2 + 1] / 65535) * tex.h]);
        // (a normal under a stretch: by the inverse of the scale)
        p.vn = [0, 1, 2].map((k) => { const v = [nrm[i * 9 + k * 3] / S[0], nrm[i * 9 + k * 3 + 1] / S[1], nrm[i * 9 + k * 3 + 2] / S[2]], l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; });
      }
      out.push(p);
    }
    levels.push(out);
  }
  const bones = M.bones.map((b) => ({ name: b.name, parent: b.parent, pivot: sm.pivots.get(b.name) }));
  const landmarks = {};
  for (const [k, v] of Object.entries(M.landmarks || {})) landmarks[k] = sm.at(k === 'muzzle' ? 'head' : M.bones[0].name, v);
  let zMax = 0, xMin = Infinity, xMax = -Infinity;
  for (const p of levels[0]) for (const q of p.pts) { zMax = Math.max(zMax, q[2]); xMin = Math.min(xMin, q[0]); xMax = Math.max(xMax, q[0]); }
  return { id: g.id, family: M.family, kind: M.kind, bones, landmarks, dimensions: { ...M.dimensions, length: xMax - xMin, height: zMax }, levels, tex };
}

/** variantModelJob all at once (tests, tools). */
export function variantModel(M, g) {
  const job = variantModelJob(M, g, Infinity);
  for (;;) { const r = job.next(); if (r.done) return r.value; }
}
