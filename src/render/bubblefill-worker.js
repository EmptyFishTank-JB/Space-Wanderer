// The filled territory worked out off the main thread (stage 4, docs/galaxy-map/gpu-stage4.md): bubblefill.js FillCache posts a sphere set
// here and keeps showing the last fill until this one comes back, instead of stepping the job a few milliseconds of every frame (5 to 9 ms a
// frame of the map's while a set settled, the views measured). The same computeFill, so the same fill.
import { computeFill } from './bubblefill.js';

self.onmessage = (e) => {
  const { id, spheres, close } = e.data;
  try {
    const res = computeFill(spheres, { close });
    self.postMessage({ id, res }, res.atlas && res.atlas.data && res.atlas.data.buffer ? [res.atlas.data.buffer] : []);
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
