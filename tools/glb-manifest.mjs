// A folder of .glb files (Blender's export: assets/stations/SPIRE_HANDOVER.md 7) read as the game reads it, checked against the handover (budgets,
// names, markers, floors) and indexed into the manifest.json the game streams it by (src/models/glb/manifest.js, view.js GlbSet). Run it on the
// folder after every export; the spire switches to it by naming that manifest in src/flight/aerostat.js AERO_KINDS (glb).
//
//   node tools/glb-manifest.mjs <folder> [--name sagan-spire] [--up y|z] [--yaw deg] [--lod 2000,15000] [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { bakeGlb } from '../src/models/glb/asset.js';
import { buildManifest } from '../src/models/glb/manifest.js';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const dir = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--name' && args[args.indexOf(a) - 1] !== '--up' && args[args.indexOf(a) - 1] !== '--yaw' && args[args.indexOf(a) - 1] !== '--lod');
if (!dir || !fs.existsSync(dir)) { console.log('usage: node tools/glb-manifest.mjs <folder> [--name n] [--up y|z] [--yaw deg] [--lod 2000,15000] [--dry]'); process.exit(1); }
const old = fs.existsSync(path.join(dir, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) : {};
const up = opt('--up', old.up || 'auto'), yawDeg = +opt('--yaw', old.yawDeg || 0), lodM = opt('--lod', null) ? opt('--lod').split(',').map(Number) : old.lodM || [2000, 15000];
const files = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.glb')).sort()) {
  try { const r = await bakeGlb(fs.readFileSync(path.join(dir, f)), { up, yawDeg }); files.push({ file: f, asset: r.asset }); }
  catch (e) { console.log(`! ${f}: ${e.message}`); process.exitCode = 1; }
}
const { manifest, report, problems } = buildManifest(files, { name: opt('--name', old.name || path.basename(path.resolve(dir))), up, yawDeg, lodM });
for (const l of report) console.log(l);
for (const l of problems) console.log(`! ${l}`);
if (!args.includes('--dry')) { fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1)); console.log(`wrote ${path.join(dir, 'manifest.json')}`); }
