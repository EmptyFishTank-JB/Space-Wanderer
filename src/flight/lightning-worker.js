// A 3D flash's breakdown model grown whole off the main thread (lightning3d.js growAhead; docs/engine/giant-perf.md): the same boltStart and boltGrow, so the same tree to the
// bit. Each message { id, o (boltStart's settings) } is answered { id, cells (6 floats a cell: x, y, ox, oy, parent, step), final (the step it ended at), hit, main (the struck
// path's cells) }; the main thread replays it on the flash's own schedule (lightning3d.js flashStep), so what shows, and when, is unchanged.
import { growAll } from './lightning.js';

self.onmessage = (e) => {
  const { id, o } = e.data || {};
  try {
    const r = growAll(o);
    self.postMessage({ id, ...r }, [r.cells.buffer, r.main.buffer]);
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
