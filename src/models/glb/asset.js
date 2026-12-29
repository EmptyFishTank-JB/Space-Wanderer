// A .glb's bytes to the game's asset (bake.js), in one call: the container read, the meshopt decoder loaded only where the file needs it (the
// vendored meshoptimizer decoder, src/vendor/meshopt/), parsed (gltf.js) and baked. Pure apart from the decoder's WebAssembly; the loader's worker
// (worker.js) and the main thread's fallback (load.js) both call it, and so do the tools and the tests in Node.
import { readGlb, parseGltf } from './gltf.js';
import { bakeAsset } from './bake.js';

let decoder = null;
/** The meshopt decoder, loaded and ready (once). */
export async function meshoptDecoder() {
  if (!decoder) { const m = await import('../../vendor/meshopt/meshopt_decoder.mjs'); await m.MeshoptDecoder.ready; decoder = m.MeshoptDecoder; }
  return decoder;
}
/** Whether a file's JSON uses meshopt compression. */
export const usesMeshopt = (json) => [...(json.extensionsUsed || []), ...(json.extensionsRequired || [])].some((e) => /meshopt_compression$/.test(e));

/** A .glb (ArrayBuffer or Uint8Array) baked: { asset, ms: { parse, bake }, fileBytes }. opts: bake.js bakeAsset's ({ up, yawDeg, chunkTris }). */
export async function bakeGlb(bytes, opts = {}) {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const t0 = now(), { json, bin } = readGlb(bytes);
  const meshopt = usesMeshopt(json) ? await meshoptDecoder() : null;
  const doc = parseGltf(json, bin, { meshopt }), t1 = now();
  const asset = bakeAsset(doc, opts), t2 = now();
  return { asset, ms: { parse: +(t1 - t0).toFixed(1), bake: +(t2 - t1).toFixed(1) }, fileBytes: bytes.byteLength };
}
