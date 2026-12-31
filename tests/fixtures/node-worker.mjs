// Node's worker_threads behind the Web Worker shape, for the job pool's tests (src/jobs/pool.js setJobWorkerFactory): the worker module runs as it does in a page,
// with `self.onmessage` and `self.postMessage` (transfers included), under a small module that sets them up and then imports it by its file URL.
import { Worker } from 'node:worker_threads';

const BOOT = `
import { parentPort, workerData } from 'node:worker_threads';
const self = globalThis.self = globalThis;
let handler = null;
Object.defineProperty(self, 'onmessage', { get: () => handler, set: (f) => { handler = f; }, configurable: true });
self.postMessage = (m, t) => parentPort.postMessage(m, t || []);
parentPort.on('message', (data) => { if (handler) handler({ data }); });
await import(workerData.url);
`;

/** A factory for setJobWorkerFactory: (url) => a Worker-shaped object over a worker thread. */
export function nodeWorkerFactory(url) {
  const w = new Worker(new URL('data:text/javascript,' + encodeURIComponent(BOOT)), { workerData: { url: String(url) } });
  let out = 0; // (jobs sent and not answered: the thread keeps Node running only while there are some)
  const o = {
    onmessage: null, onerror: null,
    postMessage: (m, t) => { if (m && m.id !== undefined && out++ === 0) w.ref(); w.postMessage(m, t || []); },
    terminate: () => w.terminate(),
    thread: w,
  };
  w.on('message', (data) => { if (data && data.id !== undefined && --out === 0) w.unref(); if (o.onmessage) o.onmessage({ data }); });
  w.on('error', (e) => { if (o.onerror) o.onerror(e); });
  w.unref();
  return o;
}
