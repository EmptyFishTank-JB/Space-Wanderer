// The racers' levels of detail (src/vehicles/lod-plan.js): each craft's middle level's clustering cell and how far its middle and light levels stray from the full model, worked out once
// and written to src/vehicles/lod-table.js (the game reads the table: the work takes a second or two a craft).  node tools/craft-lod-table.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CRAFT, isVehicle, modelOf } from '../src/vehicles/model.js';
import { midRecords, lodErrors, MID_SHARE } from '../src/vehicles/lod-plan.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), out = {};
for (const c of CRAFT) {
  if (!isVehicle(c.id)) continue;
  const mid = midRecords(modelOf(c.id), MID_SHARE), e = lodErrors(c.id, true);
  out[c.id] = { cell: +mid.cell.toPrecision(12), mid: +e[2].toFixed(4), light: +e[1].toFixed(4) };
  console.log(c.id, JSON.stringify(out[c.id]));
}
const body = Object.entries(out).map(([k, v]) => `  '${k}': ${JSON.stringify(v).replace(/"(\w+)":/g, '$1: ').replace(/,/g, ', ')},`).join('\n');
fs.writeFileSync(path.join(ROOT, 'src/vehicles/lod-table.js'), `// Each craft's middle level's clustering cell (m) and its levels' errors against the full model (m): made by \`node tools/craft-lod-table.mjs\` (lod-plan.js); a test checks one against the work.\nexport const CRAFT_LOD = {\n${body}\n};\n`);
