// What the loading screen warms up behind it (src/ui/loading.js), beyond the card's own warm-up (src/render/gpu/context.js onWarm: the passes that decide whether the
// GPU is on, built when it is first chosen). These are the passes that used to be built on first use, in the middle of play: a city's first frame built the city's,
// the streets' and the lights' programs, the galaxy map's first frames its five programs and its tables (20 to 33 ms on the owner's RTX 3060 Ti), a flora world its
// atlas and shaders. Each is listed here, so the loading screen can count it and end only when it is ready; each is made through the pass's own function, into the
// pass's own cache (the same object its drawer uses), so its first frame finds it built.
//
// Where the card builds programs on its own threads (KHR_parallel_shader_compile), a pass's programs are found first without building them (shader-capture.js: its
// constructor run on a stand-in context), kicked all at once and polled a frame at a time; it is made for real only when they are built, and its builds are then the
// browser's program cache's: the page never stops for a compile and the bar moves. Elsewhere (no extension: SwiftShader, some drivers) each pass is simply made, one a
// frame. Nothing is read back.
//
// An item: id; name (the pixel font's letters, for the screen); card 'worlds' (context.js's), 'map' (the galaxy map's own, mapgl.js) or 'any' (the processor's work, no card); kind 'shaders' or 'tables'
// (what its first use used to stall on); wanted(env) whether the game would use it here (env: { renderer: the app's gpuDecide answer, search }); ready() for one that
// waits on files first (the flora's); make(dev) the pass made on a device (for the capture); run() the pass made for real through its own function (false: it would
// not be made here, as at first use); more(), a generator for work that goes on a step a frame after it is made (the terrain's materials baking).
// Importable in Node: nothing runs as it loads.
import { gpuDevice, gpuMade, gpuFeatureOn } from './gpu/context.js';
import { parallelBuild, kickAll, programsReady, dropPrograms } from './gpu/shader-build.js';
import { captureSources } from './gpu/shader-capture.js';
import { mapGl } from './gpu/mapgl.js';
import { GpuGeo, prewarmMapGeo } from './gpu/mapgeo-gl.js';
import { GpuDisk } from './gpu/galdisk-gl.js';
import { StarDeck } from './gpu/mapstars.js';
import { GpuHaze, prewarmHaze } from './gpu/haze-gl.js';
import { GpuCity, gpuCity } from '../flight/gpu-city-draw.js';
import { GpuCityLife, gpuCityLife } from '../flight/gpu-city-life-draw.js';
import { GpuStreet, gpuStreet } from '../flight/gpu-street-draw.js';
import { GpuLights, gpuLights } from '../flight/gpu-lights-draw.js';
import { GpuProps, gpuProps } from '../flight/gpu-props-draw.js';
import { GpuRingRocks, gpuRingRocks } from '../flight/gpu-ring-rocks-draw.js';
import { poolSteps } from '../flight/ring-rock-shapes.js';
import { GpuPrecip, gpuPrecip } from '../flight/gpu-precip.js';
import { GpuFlora, gpuFlora } from '../flight/gpu-flora.js';
import { floraAssets, floraSettled } from '../flight/flora-assets.js';
import { floraWanted } from '../flight/flora.js';
import { GpuTerrain, gpuTerrain } from '../flight/gpu-terrain-draw.js';
import { terrainWanted } from '../flight/gpu-terrain.js';
import { MAT_N } from '../flight/gpu-terrain-materials.js';
import { gpuAir, GpuAir } from '../flight/gpu-air-draw.js';
import { warmFlashes } from '../flight/gpu-lightning-draw.js';
import { CloudMap } from '../flight/gpu-cloudmap-draw.js';
import { GpuTaa, gpuTaa } from './gpu/taa-gl.js';

/** The worlds' card is drawing: the GPU chosen and its warm-up done. */
const onCard = (env) => !!(env && env.renderer && env.renderer.path === 'gpu');
/** The galaxy map draws on its own card: the same rule as its bubbles' and geometry's (src/flight/panels.js bubblePath: a software card leaves the map to the processor). */
const mapOnCard = (env) => onCard(env) && !env.renderer.softwareGpu;

export const WARM_LIST = [
  // the worlds' card: what a world, a city or a race builds on first use
  { id: 'flora', name: 'FLORA', card: 'worlds', kind: 'shaders', wanted: (e) => onCard(e) && floraWanted(e.search) && gpuFeatureOn('ground'), ready: () => { floraAssets(); return floraSettled(); },
    make: (d) => { const A = floraAssets(); if (A) new GpuFlora(d, A); }, run: () => !!gpuFlora() },
  { id: 'taa', name: 'TEMPORAL AA', card: 'worlds', kind: 'shaders', wanted: onCard, make: (d) => new GpuTaa(d), run: () => !!gpuTaa() }, // (TAA and the upscale's resolve: built ahead, so switching them on never stops for a compile)
  { id: 'city', name: 'CITIES', card: 'worlds', kind: 'shaders', wanted: onCard, make: (d) => new GpuCity(d), run: () => !!gpuCity() },
  { id: 'city-life', name: 'CITY LIFE', card: 'worlds', kind: 'shaders', wanted: onCard, make: (d) => new GpuCityLife(d), run: () => !!gpuCityLife() },
  { id: 'streets', name: 'STREETS', card: 'worlds', kind: 'shaders', wanted: onCard, make: (d) => new GpuStreet(d), run: () => !!gpuStreet() },
  { id: 'lights', name: 'LIGHTS', card: 'worlds', kind: 'shaders', wanted: onCard, make: (d) => new GpuLights(d), run: () => !!gpuLights() },
  { id: 'props', name: 'TRACKSIDE', card: 'worlds', kind: 'shaders', wanted: onCard, make: (d) => new GpuProps(d), run: () => !!gpuProps() },
  // (the rings' and belts' rocks, docs/ring-rocks/README.md: the program, then the pool of 64 shapes made a shape a frame (0.2 s at once) and its table queued for the card)
  { id: 'ring-rocks', name: 'RING ROCKS', card: 'worlds', kind: 'tables', wanted: onCard, make: (d) => new GpuRingRocks(d), run: () => !!gpuRingRocks(),
    *more() { for (const _ of poolSteps(0)) yield; const D = gpuRingRocks(); for (let i = 0; D && !D.tableReady() && i < 600; i++) yield; } },
  { id: 'precip', name: 'RAIN AND SNOW', card: 'worlds', kind: 'shaders', wanted: onCard, make: (d) => new GpuPrecip(d), run: () => !!gpuPrecip() },
  { id: 'giant-clouds', name: 'GIANT CLOUDS', card: 'worlds', kind: 'tables', wanted: (e) => onCard(e) && gpuFeatureOn('air'), make: (d) => new CloudMap(d), run: () => { const A = gpuAir(); return !!(A && A.cloudMap()); } }, // (the air's cloud map: its program and its half-float array, made the first time a giant's air is marched)
  // (the 3D lightning's and the wisps' programs, built on the first flash, the first wisps, in a giant's air: 20 ms stopped on the strike's frame on SwiftShader. docs/engine/giant-perf.md)
  { id: 'giant-lightning', name: 'LIGHTNING', card: 'worlds', kind: 'shaders', wanted: (e) => onCard(e) && gpuFeatureOn('air'), make: (d) => { const g = new GpuAir(d); warmFlashes(g); g.wispProg(); g.fogProg(); }, run: () => { const A = gpuAir(); return !!(A && warmFlashes(A) && A.wispProg() && A.fogProg()); } }, // (fogProg: the air's fog map for the effects in it, docs/air-occlusion/README.md)
  { id: 'terrain', name: 'TERRAIN', card: 'worlds', kind: 'tables', wanted: (e) => onCard(e) && terrainWanted(e.search), make: (d) => new GpuTerrain(d), run: () => !!gpuTerrain(),
    *more() { const T = gpuTerrain(); for (let i = 0; T && T.mats && T.mats.count < MAT_N && i < 100000; i++) { T.mats.step(); yield; } } },
  // the galaxy map's own card
  { id: 'map-geo', name: 'MAP GEOMETRY', card: 'map', kind: 'shaders', wanted: mapOnCard, make: (m) => new GpuGeo(m).ensurePic(), run: () => prewarmMapGeo('geo') },
  { id: 'map-stars', name: 'MAP STARS', card: 'map', kind: 'tables', wanted: mapOnCard, make: (m) => new StarDeck().init(m), run: () => prewarmMapGeo('stars') },
  { id: 'map-disk', name: 'MILKY WAY', card: 'map', kind: 'tables', wanted: mapOnCard, make: (m) => new GpuDisk(m), run: () => prewarmMapGeo('disk') },
  { id: 'map-haze', name: 'TERRITORY HAZE', card: 'map', kind: 'shaders', wanted: mapOnCard, make: (m) => new GpuHaze(m), run: () => prewarmHaze() },
];

/** The device an item is made on (null: none here). The worlds' card is never made by the list (context.js makes it when the GPU is chosen); the map's is made, as the map would. */
export function deviceOf(item) {
  if (item.card === 'map') { const m = mapGl(); return m && !m.lost && !m.gl.isContextLost() ? m : null; }
  if (!gpuMade()) return null;
  const d = gpuDevice();
  return d && !d.lost && !d.gl.isContextLost() ? d : null;
}

/**
 * One item warmed, a step a frame (a generator: each `yield` gives the frame back). Returns (as the generator's value) what came of it: 'done', 'skipped' (not
 * wanted here), 'none' (no card for it) or 'failed' (it would not be made: its first use would fail the same way, and its drawer falls back as it always has).
 * deps: { deviceOf, capture, parallel } stand-ins for the tests.
 */
export function* warmItem(item, env, deps = {}) {
  const dOf = deps.deviceOf || deviceOf, capture = deps.capture || captureSources, par = deps.parallel || parallelBuild;
  // (its programs kicked early, while the items before it were warmed: prefetchItem; taken here, deleted at its end)
  const pre = deps.pre && deps.pre.get(item);
  if (pre) deps.pre.delete(item);
  let kicked = null, dev = null;
  try {
    if (!item.wanted(env)) return 'skipped';
    if (item.ready) for (let i = 0; !item.ready() && i < 1e6; i++) yield;
    dev = item.card === 'any' ? { gl: null } : dOf(item); // (card 'any': processor's work, no card needed)
    if (!dev) return 'none';
    if (pre && pre.dev === dev) { kicked = pre.kicked; while (kicked.programs.length && !programsReady(dev.gl, kicked.programs)) yield; }
    else if (item.make && dev.gl && par(dev.gl)) {
      kicked = kickAll(dev.gl, capture(dev, item.make));
      while (kicked.programs.length && !programsReady(dev.gl, kicked.programs)) yield;
    }
    let ok = false;
    try { ok = item.run() !== false; } catch { ok = false; }
    if (!ok) return 'failed';
    if (item.more) yield* item.more();
    return 'done';
  } finally {
    if (kicked) dropPrograms(dev.gl, kicked);
    if (pre && kicked !== pre.kicked) dropPrograms(pre.dev.gl, pre.kicked); // (kicked early on a card that is gone, or not used)
  }
}

/**
 * An item's programs found and kicked ahead of its turn (docs/engine/d3d-shaders.md: the browser builds kicked programs side by side, on Windows on a pool of Direct3D compiler threads; kicked
 * one item at a time they were built one after another). The loading screen calls it for the items after the one in hand, one a frame; warmItem takes them (deps.pre) and waits for them, then
 * the item is made for real (the same sources: the browser's program cache's builds). Nothing where the card has no KHR_parallel_shader_compile, or the item waits on files first (the flora's).
 */
export function prefetchItem(item, env, pre, deps = {}) {
  const dOf = deps.deviceOf || deviceOf, capture = deps.capture || captureSources, par = deps.parallel || parallelBuild;
  try {
    if (pre.has(item) || !item.make || item.card === 'any' || (item.ready && !item.ready()) || !item.wanted(env)) return false;
    const dev = dOf(item);
    if (!dev || !dev.gl || !par(dev.gl)) return false;
    const pairs = capture(dev, item.make);
    if (!pairs.length) return false;
    pre.set(item, { dev, kicked: kickAll(dev.gl, pairs) });
    return true;
  } catch { return false; }
}

/** The early-kicked programs of items not in `keep` (a Set of items) deleted and forgotten: the loading screen kicks them from the card's first warm-up frames, before it knows which items it warms. */
export function dropPrefetched(pre, keep) {
  for (const [it, v] of [...pre]) if (!keep.has(it)) { pre.delete(it); try { dropPrograms(v.dev.gl, v.kicked); } catch { /* the card is gone */ } }
}
