// The flora's files (docs/flora/README.md): assets/flora/flora.json (the species, their variants and levels), flora.bin (the vertices and indices), flora-tex.png (the atlas); and the
// owner's own plants, assets/flora/owner/ (the same format, written by tools/blender/flora/export_owner.py), whose species take the place of the generated ones of the same name.
// parseFlora is pure (Node tests it); loadFlora fetches them once in the page.

/** The parsed files: { json, packs: [{ vertex (Uint8Array), index (Uint32Array) }], species: Map(id -> { id, kind, stiff, family, variants: [{ h, r, zmin, lods: [{ pack, first, count }] }] }), sv: [{ id, v, h, r, zmin }] (every species-variant in order: its impostor layer is its place) }. */
export function parseFlora(json, bin, owner = null) {
  if (!json || json.version !== 1) throw new Error('the flora file is not version 1');
  const pack = (j, b) => {
    const buf = b instanceof ArrayBuffer ? b : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    return { vertex: new Uint8Array(buf, 0, j.vertexBytes), index: new Uint32Array(buf, j.indexOffset, j.indexCount), stride: j.stride };
  };
  const packs = [pack(json, bin)], species = new Map();
  const add = (j, p) => { for (const s of j.species) species.set(s.id, { id: s.id, kind: s.kind, stiff: s.stiff, family: s.family, owner: p > 0, variants: s.variants.map((v) => ({ h: v.h, r: v.r, zmin: v.zmin, lods: v.lods.map((l) => ({ pack: p, first: l.first, count: l.count })) })) }); };
  add(json, 0);
  if (owner && owner.json && owner.bin) { packs.push(pack(owner.json, owner.bin)); add(owner.json, 1); }
  const sv = [];
  for (const s of species.values()) s.variants.forEach((v, k) => { v.sv = sv.length; sv.push({ id: s.id, v: k, h: v.h, r: v.r, zmin: v.zmin }); });
  return { json, packs, species, sv };
}

/** A species-variant's bound for its impostor: the middle of its box's height and the sphere round it. */
export const boundOf = (v) => { const cz = 0.5 * (v.h + v.zmin); return { cz, R: Math.hypot(v.r, v.h - cz) * 1.02 }; };

let loading = null, loaded = null, settled = false;
/** The flora's files once they are in (null till then; the first call starts fetching them). The atlas is an ImageBitmap (or an HTMLImageElement). */
export function floraAssets() {
  if (loaded || loading || typeof fetch !== 'function') return loaded;
  const base = 'assets/flora/';
  const get = (u, kind) => fetch(base + u).then((r) => (r.ok ? r[kind]() : null)).catch(() => null);
  loading = Promise.all([get('flora.json', 'json'), get('flora.bin', 'arrayBuffer'), get('flora-tex.png', 'blob'), get('owner/flora.json', 'json'), get('owner/flora.bin', 'arrayBuffer')])
    .then(async ([json, bin, png, oj, ob]) => {
      if (!json || !bin || !png) throw new Error('the flora files are missing');
      const atlas = typeof createImageBitmap === 'function' ? await createImageBitmap(png, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) : null;
      loaded = { ...parseFlora(json, bin, oj && ob ? { json: oj, bin: ob } : null), atlas };
    })
    .catch((e) => { console.warn('The flora would not load: the old plants are drawn.', e); loaded = null; })
    .finally(() => { settled = true; });
  return loaded;
}
/** Whether the flora's files have come in or failed (the loading screen waits for them: src/render/warm-list.js). */
export const floraSettled = () => settled;
/** For the tests: put parsed files in place (null: none). */
export function setFloraAssetsForTest(a) { loaded = a; loading = a ? Promise.resolve() : null; settled = !!a; }

// ───────── the generated trees (flora-gen.js): a world's pool laid beside the files' species ─────────
/** What a generated species is drawn as till its world's pool is built (a second or a few after arriving): the nearest of the files' species. */
export const GEN_FALLBACK = { g_emergent: 'kapok', g_tropical: 'maple', g_oakish: 'oak', g_mapleish: 'maple', g_fir: 'spruce', g_pine: 'pine', g_umbrella: 'acacia', g_shrub: 'scrub', g_tundra: 'bush',
  g_candelabra: 'saguaro', g_ocotillo: 'yucca', ga_0: 'lantern', ga_1: 'fan_tree', ga_2: 'cap' };
/**
 * Lay a built pool (flora-gen.js genPool's) beside the files' species: A.gen = { key, base (the first reserved species-variant row: after the files' own), pack (its index in the card's packs),
 * species: Map(id -> the files' shape, each variant's sv its row), sv (its rows), vertex, index, version (counts installs: the card uploads again when it changes) }. Pure.
 */
export function installGen(A, pool) {
  if (A.gen && A.gen.key === pool.key) return A.gen;
  const base = A.sv.length, pack = A.packs.length, species = new Map();
  for (const [id, s] of pool.species) species.set(id, { ...s, variants: s.variants.map((v) => ({ h: v.h, r: v.r, zmin: v.zmin, sv: base + v.k, lods: v.lods.map((l) => ({ pack, first: l.first, count: l.count })) })) });
  A.gen = { key: pool.key, base, pack, species, sv: pool.sv, vertex: pool.pack.vertex, index: pool.pack.index, stride: pool.pack.stride, version: ((A.gen && A.gen.version) || 0) + 1 };
  return A.gen;
}
/** A species by id: a generated one from the installed pool, else the files' (a generated one not built yet: its fallback), or null. */
export function speciesOf(A, id) {
  const g = A.gen && A.gen.species.get(id);
  if (g) return g;
  return A.species.get(id) || A.species.get(GEN_FALLBACK[id]) || null;
}
/** A species-variant's row by its number (the files' first, then the pool's), or null. */
export const svRowOf = (A, k) => (k < A.sv.length ? A.sv[k] : (A.gen && A.gen.sv[k - A.gen.base]) || null);
