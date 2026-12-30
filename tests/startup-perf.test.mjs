// Guards for the launch's time (tools/startup-perf.mjs, docs/engine/startup-perf.md): work taken out of the path from launch to the menu stays out,
// and what replaced it gives the same result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareData, DATA_FILES } from '../src/sim/index.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let DATA = null;
const data = () => { if (DATA) return DATA; const raw = {}; for (const k of DATA_FILES) { try { raw[k] = JSON.parse(src(`data/${k}.json`)); } catch { raw[k] = null; } } return (DATA = prepareData(raw)); };

test('the loading screen\'s station: its empty sky is the one blackSky(skyFor(...)) drew, without the whole sky made first', async () => {
  const { blankSky, skyFor } = await import('../src/render/sky.js');
  const { blackSky } = await import('../src/flight/menustages.js');
  const { stageLoadingStation } = await import('../src/ui/loading-station.js');
  const { MW1_SEED } = await import('../src/space/world.js');
  const st = stageLoadingStation(data().space), sys = st.scene.sys;
  const was = blackSky(skyFor(MW1_SEED, sys, data().space)), now = blankSky(sys);
  // (the band's map is read only by the sky's own job: no renderer draws it)
  assert.deepEqual({ ...now, band: { ...now.band, map: undefined } }, { ...was, band: { ...was.band, map: undefined } });
  assert.doesNotMatch(src('src/ui/loading-station.js'), /\bskyFor\s*\(\s*\w/, 'the loading station makes no whole sky');
  for (const f of fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).filter((f) => f.endsWith('.js'))) assert.doesNotMatch(src(`src/${f}`), /band\.map\b/, `${f} reads band.map (blankSky leaves it out)`);
});

test('the flight\'s sky made in idle time (sky.js skyLater): the same sky as skyFor, whether the idle slices finish it or a read does', async () => {
  const { skyLater, skyFor } = await import('../src/render/sky.js');
  const { getSystem } = await import('../src/space/system.js');
  const { MW1_SEED } = await import('../src/space/world.js');
  const space = data().space;
  assert.equal(skyLater(MW1_SEED, getSystem(MW1_SEED, 'real:sol', space), space), skyFor(MW1_SEED, getSystem(MW1_SEED, 'real:sol', space), space), 'no idle callback (Node): skyFor itself');
  const queue = [];
  globalThis.requestIdleCallback = (fn) => { queue.push(fn); return queue.length; };
  try {
    const ids = ['real:alpha-centauri', 'real:barnard'].filter((id) => getSystem(MW1_SEED, id, space));
    assert.ok(ids.length === 2, 'two catalog systems to make skies for');
    // (one finished by its idle slices, one read at once)
    const a = skyLater(MW1_SEED, getSystem(MW1_SEED, ids[0], space), space);
    for (let i = 0; i < 100000 && queue.length; i++) queue.shift()({ timeRemaining: () => 5 });
    const b = skyLater(MW1_SEED, getSystem(MW1_SEED, ids[1], space), space);
    const stars = b.stars.length; // (the first read makes the rest of it)
    for (const [lazy, id] of [[a, ids[0]], [b, ids[1]]]) {
      const real = skyFor(MW1_SEED, getSystem(MW1_SEED, id, space), space); // (cached: the very sky the job made)
      assert.deepEqual(Object.keys(lazy), Object.keys(real));
      assert.deepEqual({ ...lazy }, { ...real });
      assert.equal(lazy.band, real.band);
    }
    assert.ok(stars > 0);
  } finally { delete globalThis.requestIdleCallback; }
});

test('module-level work kept off the launch: the accretion disk\'s streak pattern is built on first use, and is the pattern', async () => {
  const s = src('src/flight/accretion.js');
  assert.doesNotMatch(s, /\(function buildPattern\(\)/, 'no pattern built at import');
  const { GAS_TABLES } = await import('../src/flight/accretion.js');
  const P = GAS_TABLES.PAT;
  assert.equal(P.length, GAS_TABLES.PN_W * GAS_TABLES.PN_H);
  let lo = Infinity, hi = -Infinity; for (const v of P) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  assert.ok(lo >= 0 && hi <= 1 && hi - lo > 0.3, `a filled pattern (${lo}..${hi})`);
  assert.equal(GAS_TABLES.PAT, P, 'built once');
});

test('the galaxy\'s density map: the worker\'s bake is galaxyMap\'s bytes, taken only when it is a map, and index.html starts it before the modules', async () => {
  const M = await import('../src/space/milkyway.js');
  const v1 = M.bakeGalaxyMap('milky-way-v1');
  assert.equal(M.adoptGalaxyMap('milky-way-v1', new Uint8Array(10)), false, 'not a map');
  assert.equal(M.adoptGalaxyMap('nope', v1), false, 'not a model');
  assert.equal(M.adoptGalaxyMap('milky-way-v1', v1), true);
  assert.equal(M.galaxyMap('milky-way-v1').data, v1, 'the adopted bytes are the map');
  assert.deepEqual(M.bakeGalaxyMap('milky-way-v1'), v1, 'the bake is deterministic');
  assert.equal(M.adoptGalaxyMap('milky-way-v1', M.bakeGalaxyMap('milky-way-v1')), false, 'a made map is kept');
  const html = src('index.html'), w = html.indexOf('galaxy-map-worker.js'), m = html.indexOf('src="src/main.js"');
  assert.ok(w > 0 && w < m, 'the worker is started before the game\'s modules');
  assert.match(src('src/space/galaxy-map-worker.js'), /bakeGalaxyMap\(MW_MODEL_DEFAULT\)/);
  assert.match(src('src/load.js'), /adoptGalaxyMap/);
});

test('the loading screen\'s station draws the very same picture with its empty sky: the processor\'s draw calls, call for call, with the old sky and the new', async () => {
  const { LoadingStation } = await import('../src/ui/loading-station.js');
  const { skyFor } = await import('../src/render/sky.js');
  const { blackSky } = await import('../src/flight/menustages.js');
  const { MW1_SEED } = await import('../src/space/world.js');
  // (a 2D context that writes down every call and every property set, numbers rounded, pixel buffers as a checksum)
  const sum = (a) => { let h = 2166136261; for (let i = 0; i < a.length; i++) h = Math.imul(h ^ (a[i] | 0), 16777619); return h >>> 0; };
  const enc = (v) => (typeof v === 'number' ? +v.toFixed(4) : v && v.data && v.data.length ? `px:${sum(v.data)}` : v && typeof v === 'object' ? (v.width !== undefined ? `canvas ${v.width}x${v.height}` : 'obj') : v);
  const recorder = (log) => {
    const ctx = new Proxy({ canvas: { width: 320, height: 180 } }, {
      get(o, k) {
        if (k in o) return o[k];
        if (k === 'createImageData' || k === 'getImageData') return (...a) => { const w = a[0] && a[0].width || a[a.length === 4 ? 2 : 0], h = a[0] && a[0].height || a[a.length === 4 ? 3 : 1]; log.push(`${String(k)}(${w},${h})`); return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; };
        if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return (...a) => { log.push(`${String(k)}(${a.map(enc)})`); return { addColorStop: (...b) => log.push(`stop(${b.map(enc)})`) }; };
        if (k === 'measureText') return (t) => ({ width: String(t).length * 4 });
        return (...a) => { log.push(`${String(k)}(${a.map(enc)})`); };
      },
      set(o, k, v) { log.push(`${String(k)}=${enc(v)}`); o[k] = v; return true; },
    });
    return ctx;
  };
  const was = globalThis.OffscreenCanvas, wasImg = globalThis.ImageData;
  globalThis.ImageData ??= class { constructor(data, w, h) { this.data = data; this.width = w; this.height = h; } }; // (the raster's picture: render.js composes only with one)
  const log = []; let n = 0;
  globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; this.id = n++; } getContext() { const id = this.id; return (this.ctx ||= recorder({ push: (x) => log.push(`#${id} ${x}`) })); } };
  try {
    const now = new LoadingStation(data().space), old = new LoadingStation(data().space);
    old.sky = blackSky(skyFor(MW1_SEED, old.stage.scene.sys, data().space)); // (what it drew before)
    const drawn = (st, t) => { const i = log.length; st.render(t, false); return log.slice(i).map((x) => x.replace(/^#\d+ /, '')); }; // (the canvases' ids differ between the two stations)
    for (const t of [0.5, 7.25]) {
      const a = drawn(now, t), b = drawn(old, t);
      assert.ok(a.length > 4 && a.some((x) => x.includes('px:')), `a picture was drawn (${a.length} calls)`);
      assert.deepEqual(a, b, `the same picture at ${t} s`);
    }
  } finally { globalThis.OffscreenCanvas = was; if (wasImg === undefined) delete globalThis.ImageData; }
});

test('the desktop shell: app:// keeps V8\'s code cache, serves files without net.fetch, and knows the type of every file the game ships', () => {
  const m = src('electron/main.js');
  assert.match(m, /scheme: 'app', privileges: \{[^}]*standard: true[^}]*codeCache: process\.env\.SW_CODE_CACHE_OFF !== '1'/, 'the code cache on (standard is needed with it)');
  const serve = m.slice(m.indexOf('function serve(req)'), m.indexOf('function createWindow()'));
  assert.doesNotMatch(serve, /net\.fetch|existsSync/, 'files read asynchronously, answered directly');
  const types = Function(`return ${/const TYPES = (\{[\s\S]*?\});/.exec(serve)[1]}`)();
  for (const t of ['.js', '.mjs', '.json', '.html']) assert.ok(types[t], `${t} has a type`);
  assert.equal(types['.js'], 'text/javascript', 'module scripts need a JavaScript type');
  const M = Function(`const self = {}; ${src('precache-manifest.js')}; return self.WANDERER_PRECACHE;`)();
  const exts = new Set(Object.keys(M.files).map((f) => path.extname(f).toLowerCase()).filter(Boolean));
  for (const e of exts) assert.ok(types[e], `${e} (a file the game ships) has a type in the shell's table`);
});

test('the boot marks the startup tool reads are in main.js', () => {
  const m = src('src/main.js');
  for (const k of ['sw:main', 'sw:data', 'sw:sim', 'sw:mounted', 'sw:started']) assert.ok(m.includes(`mark('${k}')`), k);
});
