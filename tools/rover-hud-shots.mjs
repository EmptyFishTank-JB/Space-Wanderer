// The rover's HUD photographed in its views (docs/rover-hud/): the Beetle's cockpit by day and by night with a waypoint set, the head turned, and the chase view, for a cab HUD placement,
// at render scales 1, 1.5, 2 and 3 and a smaller UI size. Runs tools/beetle-shots.mjs once a setting (its scenes: holo-day-waypoint, holo-night-waypoint, holo-day-left20, pilot-chase).
//   node tools/rover-hud-shots.mjs [--out DIR] [--cabhud screen|glass|hologram] [--prefix TEXT] [--quick] [--realgpu]
//   -> DIR/<prefix><view>-<scale>x[-ui50].png (docs/rover-hud by default; prefix "after-"). --quick: 2x only. --realgpu: the installed Chrome on the real card (tools/browser-launch.mjs).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'rover-hud'))), CAB = opt('--cabhud', 'screen'), PREFIX = opt('--prefix', 'after-'), REAL = args.includes('--realgpu'), QUICK = args.includes('--quick');
const VIEWS = { 'holo-day-waypoint': 'cockpit-day', 'holo-night-waypoint': 'cockpit-night', 'holo-day-left20': 'cockpit-look-left', 'pilot-chase': 'chase' };
const RUNS = QUICK ? [{ render: '2', only: Object.keys(VIEWS) }] : [
  { render: '2', only: Object.keys(VIEWS) },
  { render: '1', only: ['holo-day-waypoint'] }, { render: '1.5', only: ['holo-day-waypoint'] }, { render: '3', only: ['holo-day-waypoint'] },
  { render: '2', ui: '0.5', only: ['holo-day-waypoint'] },
];
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(OUT, '.shots-'));
try {
  for (const r of RUNS) {
    const a = ['tools/beetle-shots.mjs', '--body', 'p1', '--render', r.render, '--cabhud', CAB, '--out', tmp, '--only', r.only.join(','), ...(r.ui ? ['--ui', r.ui] : []), ...(REAL ? ['--realgpu'] : [])];
    const res = spawnSync(process.execPath, a, { cwd: ROOT, encoding: 'utf8', timeout: 1200000 });
    if (res.status !== 0) { console.log(res.stdout, res.stderr); process.exitCode = 1; }
    for (const n of r.only) {
      const src = path.join(tmp, `${n}.png`);
      if (!fs.existsSync(src)) { console.log(`missing: ${n} at ${r.render}x`); process.exitCode = 1; continue; }
      const dst = path.join(OUT, `${PREFIX}${VIEWS[n]}-${r.render}x${r.ui ? `-ui${Math.round(Number(r.ui) * 100)}` : ''}.png`);
      fs.renameSync(src, dst); console.log(path.relative(ROOT, dst));
    }
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
