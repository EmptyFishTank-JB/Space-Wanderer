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
