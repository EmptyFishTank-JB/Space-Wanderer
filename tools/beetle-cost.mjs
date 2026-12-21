// What the Trailglass Beetle costs the card's models pass in each view, counted: polygons and triangles drawn (static, and posed into the dynamic stream), the table and vertex bytes the
// meshes take once uploaded, by the level the rover's size in the picture asks for.   node tools/beetle-cost.mjs
import * as M from '../src/flight/models.js';
import { ModelStore, planScene, trianglesOf } from '../src/flight/gpu-models.js';
import { loadBeetle, restState, BEETLE } from '../src/vehicles/trailglass.js';
import { resetBeetleLods } from '../src/vehicles/trailglass-draw.js';
import { btOf } from '../src/flight/roverbody.js';
import { newLock, lockRequest, lockStep } from '../src/flight/roverlock.js';
import { newRoverScreens } from '../src/flight/roverscreens.js';

await loadBeetle();
const view = { W: 320, H: 180, FOCAL: 160 / Math.tan(0.625) }, store = new ModelStore();
const cam = (p, f = [1, 0, 0]) => ({ p: p.map((x) => x / 1000), f, r: [-f[1], f[0], 0], u: [0, 0, 1] });
const rover = (c, extra = {}) => ({ id: 'rover', mesh: 'rover', p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], roverKit: 'empty', roverUtility: 'survey', bt: btOf(c, 0, extra.eye ? { eye: 'cab' } : {}) });
const open = { wheelSteer: 0.2, speedRover: 0, lights: true, lock: newLock(), wheelTravel: [0, 0, 0, 0, 0, 0] };
const rows = [];
const run = (name, m, cm) => {
  const t0 = performance.now(), pl = planScene(store, { cam: cm, t: 0, scene: {} }, { view, models: [m], M, stations: [], rockShapes: null }), ms = performance.now() - t0;
  const bytes = pl.draws.reduce((n, d) => n + d.entry.table.byteLength + d.entry.verts.byteLength, 0);
  rows.push({ view: name, levels: pl.draws.map((d) => d.entry.id.replace(/#.*/, '')).join(' + '), polys: pl.polys, tris: pl.draws.reduce((n, d) => n + d.entry.tris * d.count, 0), dynPolys: pl.dyn.length, dynTris: pl.dyn.reduce((n, d) => n + trianglesOf(d.p).length, 0), MB: +(bytes / 1e6).toFixed(1), planMs: +ms.toFixed(1) });
};
run('far (400 m)', rover(open), cam([-400, 0, 3], [1, 0, 0]));
run('mid (60 m)', rover(open), cam([-60, 0, 3], [1, 0, 0]));
run('chase (18.5 m back, 6.5 m up)', rover(open), cam([-18.5, 0, 6.5], [0.943, 0, -0.33]));
run('close (6 m, by the door)', rover(open), cam([0.6, -6, 2.4], [0, 1, 0]));
run('cockpit (the driver\'s eye)', rover(open, { eye: 1 }), cam(BEETLE.eye));
lockRequest(open.lock, 'port', 'open'); for (let i = 0; i < 800; i++) lockStep(open.lock, 0.05);
const m2 = rover(open, { eye: 1 }); m2.bt.screens = newRoverScreens();
run('walking in the cabin, door open, kneeling', m2, cam([0.62, -0.4, 3.06], [0, -1, 0]));
open.wheelTravel = [0, 0, 0, 0, 0.2, 0.1];
run('chase over rocks (two wheels up)', rover(open), cam([-18.5, 0, 6.5], [0.943, 0, -0.33]));
console.table(rows);
