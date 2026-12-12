// Writes dev/scores.json: the list of the scores delivered in proposals/scores/<id>/ (each a folder of score.js, score.json
// and README.md), which the audio test page (dev/audio.html) reads to list them by itself. A static server can't list a
// folder, so this does. Run `node tools/scores-index.mjs` after a piece is added or its score.json changes;
// tests/scores-index.test.mjs fails while dev/scores.json is out of date. `--check` only compares.
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);

/** The index of the folders under proposals/scores/, in id order. Throws on a folder missing a file or an id that is not the folder's. */
export function buildIndex(base = root) {
  const dir = new URL('proposals/scores/', base);
  if (!existsSync(dir)) return [];
  const out = [];
  for (const id of readdirSync(dir).sort()) {
    if (!statSync(new URL(`${id}/`, dir)).isDirectory()) continue;
    for (const f of ['score.js', 'score.json', 'README.md']) if (!existsSync(new URL(`${id}/${f}`, dir))) throw new Error(`proposals/scores/${id}/ has no ${f}`);
    const meta = JSON.parse(readFileSync(new URL(`${id}/score.json`, dir), 'utf8'));
    if (meta.id !== id) throw new Error(`proposals/scores/${id}/score.json says id "${meta.id}"`);
    if (!meta.name || !meta.use) throw new Error(`proposals/scores/${id}/score.json needs a name and a use`);
    out.push({ id, name: meta.name, use: meta.use, mood: meta.mood || '', bpm: meta.bpm || null, key: meta.key || '', loops: meta.loops !== false, inputs: meta.inputs || [], module: `proposals/scores/${id}/score.js`, readme: `proposals/scores/${id}/README.md` });
  }
  return out;
}
export const render = (index) => `${JSON.stringify(index, null, 2)}\n`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = new URL('dev/scores.json', root), text = render(buildIndex());
  if (process.argv.includes('--check')) {
    const same = existsSync(file) && readFileSync(file, 'utf8') === text;
    console.log(same ? 'dev/scores.json is up to date' : 'dev/scores.json is out of date: run node tools/scores-index.mjs');
    process.exit(same ? 0 : 1);
  }
  writeFileSync(file, text);
  console.log(`dev/scores.json: ${JSON.parse(text).length} score(s)`);
}
