// Writes data/harbor-run-pieces.json: for each piece Harbor Run places, what the game needs before the kit's 45 files are fetched: its bounds, triangles by level,
// footprint boxes or `through` (collisions, the culling spheres). The kit itself (assets/props/trackside) is the user's and is never edited; this is read from it.
//   node tools/harbor-pieces.mjs          write
//   node tools/harbor-pieces.mjs --check  exit 1 if the file is out of date (tests/harbor-run.test.mjs does this too)
import { readFileSync, writeFileSync } from 'node:fs';
const J = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
export function piecesTable(kit = 'assets/props/trackside', course = 'assets/models/harbor-run/course.json') {
  const C = J(course), I = J(`${kit}/index.json`).props, out = {};
  for (const id of C.props.ids) {
    const e = I.find((p) => p.id === id), P = J(`${kit}/${id}.json`);
    out[id] = { group: e.group, bounds: e.bounds, tris: e.triangles, ...(P.through ? { through: P.through } : { footprint: P.footprint }), pivots: P.pivots || {} };
  }
  return out;
}
export const FILE = 'data/harbor-run-pieces.json';
if (process.argv[1] && process.argv[1].endsWith('harbor-pieces.mjs')) {
  const text = `${JSON.stringify(piecesTable())}\n`;
  if (process.argv.includes('--check')) { if (readFileSync(new URL(`../${FILE}`, import.meta.url), 'utf8') !== text) { console.error('out of date'); process.exit(1); } console.log('current'); }
  else { writeFileSync(new URL(`../${FILE}`, import.meta.url), text); console.log(`wrote ${FILE}: ${Object.keys(JSON.parse(text)).length} pieces, ${text.length} bytes`); }
}
