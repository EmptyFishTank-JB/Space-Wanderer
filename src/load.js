// Fetches the /data JSON tables in the browser.
import { prepareData, DATA_FILES } from './sim/index.js';
import { OPTIONAL_FILES } from './sim/data.js';
import { adoptGalaxyMap } from './space/milkyway.js';

/** The galaxy's map from index.html's worker, if it started one: taken before the sim boots (at most a few seconds waited for it: else the main thread bakes it). */
async function earlyMap() {
  const p = globalThis.window && window.__swEarly && window.__swEarly.map;
  if (!p) return;
  const got = await Promise.race([p, new Promise((ok) => setTimeout(() => ok(null), 3000))]);
  if (got && got.data) adoptGalaxyMap(got.model, got.data);
}

export async function fetchJson(name) {
  const res = await fetch(new URL(`../data/${name}.json`, import.meta.url));
  if (!res.ok) throw new Error(`failed to load data/${name}.json`);
  return res.json();
}

export async function loadData() {
  const raw = {};
  // (a file the game can do without is left out if it won't load)
  await Promise.all([earlyMap(), ...DATA_FILES.map(async (k) => { raw[k] = await fetchJson(k).catch((e) => { if (OPTIONAL_FILES.includes(k)) return null; throw e; }); })]);
  return prepareData(raw);
}
