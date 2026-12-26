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

let loading = null, loaded = null;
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
    .catch((e) => { console.warn('The flora would not load: the old plants are drawn.', e); loaded = null; });
  return loaded;
}
/** For the tests: put parsed files in place (null: none). */
export function setFloraAssetsForTest(a) { loaded = a; loading = a ? Promise.resolve() : null; }
