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
