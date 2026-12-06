// Node-side loader for the /data JSON files (the browser uses fetch instead).
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { prepareData, DATA_FILES, OPTIONAL_FILES } from '../src/sim/data.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The data files as parsed JSON, from `dir` (the repo's data/ by default); an optional one (sol) may be missing. */
export function loadRawData(dir = join(root, 'data')) {
  const raw = {};
  for (const k of DATA_FILES) {
    const f = join(dir, `${k}.json`);
    if (OPTIONAL_FILES.includes(k) && !existsSync(f)) continue;
    raw[k] = JSON.parse(readFileSync(f, 'utf8'));
  }
  return raw;
}

export function loadData() {
  return prepareData(loadRawData());
}
