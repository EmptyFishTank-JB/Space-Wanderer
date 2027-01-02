// A job worker (src/jobs/pool.js): runs the kinds of src/jobs/kinds.js, the same functions the main thread runs, on the arguments posted, and posts the result
// back with its buffers transferred. A kind that is a generator is stepped to its end; at each step it looks at its cancel flag (a SharedArrayBuffer the pool
// shares, where the page is cross-origin isolated) and stops there when the main thread no longer wants it. One job at a time.
import { KINDS } from './kinds.js';
import { buffersOf } from './pool.js';

let flags = null;
const loaded = new Map();
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

async function fnOf(kind) {
  let f = loaded.get(kind);
  if (f) return f;
  const k = KINDS[kind];
  if (!k) throw new Error(`no such job kind: ${kind}`);
  const mod = await k.load();
  f = mod[k.fn];
  if (typeof f !== 'function') throw new Error(`job kind ${kind}: ${k.fn} is not a function`);
  loaded.set(kind, f);
  return f;
}
const isGen = (v) => v && typeof v.next === 'function' && typeof v[Symbol.iterator] === 'function';

self.onmessage = async (e) => {
  const d = e.data;
  if (d && d.init) { flags = d.flags || null; return; }
  const { id, kind, args, slot } = d;
  const t0 = clock();
  try {
    const f = await fnOf(kind);
    let r = f(args);
    if (r && typeof r.then === 'function') r = await r;
    if (isGen(r)) {
      let st;
      for (;;) {
        st = r.next();
        if (st.done) break;
        if (flags && Atomics.load(flags, slot) === id) { try { r.return(); } catch { /* stopped */ } self.postMessage({ id, cancelled: true, ms: clock() - t0 }); return; }
      }
      r = st.value;
    }
    self.postMessage({ id, result: r, ms: clock() - t0 }, [...buffersOf(r)]);
  } catch (err) {
    self.postMessage({ id, error: String((err && (err.stack || err.message)) || err), ms: clock() - t0 });
  }
};
