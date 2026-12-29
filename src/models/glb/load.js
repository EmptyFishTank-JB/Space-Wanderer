// Loading a .glb for the game: fetched, parsed and baked in a module worker (worker.js), so a 300,000-triangle zone costs the frames nothing but
// the uploads that view.js budgets; where the browser has no module worker (Electron's app:// may serve none, Node, the tests) the same work runs
// on this thread instead (asset.js), handing the frame back between files. One worker, files in turn (zones are wanted one or two at a time).
// loadGlb(src, opts) -> Promise<{ asset, ms: { parse, bake }, fileBytes, fetchMs, where ('worker' | 'main'), url }>.
import { bakeGlb } from './asset.js';

let workerOn = true, inst, nextId = 1;
const pending = new Map();
/** setGlbWorker(false): everything on this thread (the tests, Node). */
export function setGlbWorker(on) { workerOn = !!on; inst = undefined; }
function worker() {
  if (!workerOn) return null;
  if (inst !== undefined) return inst;
  inst = null;
  try {
    if (typeof Worker !== 'undefined') {
      inst = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      inst.onmessage = (e) => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); if (e.data.error) p.reject(new Error(e.data.error)); else p.resolve(e.data.res); };
      inst.onerror = () => { inst = null; workerOn = false; for (const [id, p] of pending) { pending.delete(id); p.retry(); } }; // (no worker after all: the jobs in hand go to this thread)
    }
  } catch { inst = null; }
  return inst;
}

const absUrl = (u) => (typeof location !== 'undefined' ? new URL(u, location.href).href : u);
async function onMain(src, opts) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let buf = src;
  if (typeof src === 'string') {
    const node = typeof window === 'undefined' && typeof self === 'undefined' && typeof process !== 'undefined' && !/^https?:/.test(src);
    if (!node) { const r = await fetch(src); if (!r.ok) throw new Error(`${src}: ${r.status}`); buf = await r.arrayBuffer(); }
    else { const fs = await import('node:fs/promises'), b = await fs.readFile(src); buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
  }
  const fetchMs = +((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(1);
  await new Promise((ok) => setTimeout(ok, 0)); // (the frame handed back before the work)
  const res = await bakeGlb(buf, opts);
  return { ...res, fetchMs, where: 'main' };
}

/** A .glb (a URL, a file path in Node, or an ArrayBuffer) loaded and baked. opts: bake.js bakeAsset's ({ up, yawDeg, chunkTris }). */
export function loadGlb(src, opts = {}) {
  const w = worker(), url = typeof src === 'string' ? src : null;
  if (!w) return onMain(src, opts).then((r) => ({ ...r, url }));
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const retry = () => onMain(src, opts).then((r) => resolve({ ...r, url }), reject);
    pending.set(id, { resolve: (r) => resolve({ ...r, where: 'worker', url }), reject, retry });
    try { if (url) w.postMessage({ id, url: absUrl(url), opts }); else w.postMessage({ id, bytes: src, opts }, [src]); }
    catch { pending.delete(id); retry(); }
  });
}
