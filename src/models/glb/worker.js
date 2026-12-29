// The .glb loader's worker (load.js): a file fetched, parsed and baked here (asset.js), off the main thread, and its arrays handed back (moved, not
// copied). Message in: { id, url } or { id, bytes (ArrayBuffer) }, opts; out: { id, res: { asset, ms, fileBytes, fetchMs } } or { id, error }.
import { bakeGlb } from './asset.js';
import { transfersOf } from './bake.js';

self.onmessage = async (e) => {
  const { id, url, bytes, opts } = e.data || {};
  try {
    const t0 = performance.now();
    let buf = bytes;
    if (!buf) { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); buf = await r.arrayBuffer(); }
    const fetchMs = +(performance.now() - t0).toFixed(1), res = await bakeGlb(buf, opts || {});
    res.fetchMs = fetchMs;
    self.postMessage({ id, res }, transfersOf(res.asset));
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
