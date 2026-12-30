// Direct3D 11 build times without Windows (docs/engine/d3d-shaders.md, "The local FXC"): ANGLE's own Direct3D 11 backend (Electron's libEGL / libGLESv2) and Microsoft's FXC (d3dcompiler_47.dll, from
// the same Electron build) run under Wine, which gives ANGLE a Direct3D 11 device over Mesa (wined3d) in Xvfb. Each program is compiled and linked by a small harness
// (tools/fxc-wine/angle-time.c) and the link is timed: the same HLSL and the same compiler as Chrome on Windows, so the times rank like the owner's (they are this machine's processor's, not his).
//
//   node tools/fxc-wine.mjs [--sea name,name] [--sources file.json [--only text]] [--dump dir] [--dir <harness dir>] [--jobs n] [--out file.json]
//     --sea far,nodes,...   the near sea's programs as this checkout builds them (gpu-sea-draw.js seaSources); default: the five slow ones
//     --sources f.json      a list saved by tools/shader-build-times.mjs (sources-<angle>.json: { progs: [{ vs, fs, label }] })
//     --parallel            every program kicked at once in one context (KHR_parallel_shader_compile, ANGLE's worker threads), each row the time it was done from the first kick
//     --repeat n            each program built n times (interleaved), the least processor time kept: this machine may be shared, and processor time is steadier than the wall's
//     --jobs n              harness processes side by side (each its own Wine): the wall time of n FXC threads, as the browser's pool has them
// The harness dir (default $FXC_WINE_DIR or tools/fxc-wine/build) holds angle-time.exe, run.sh, libEGL.dll, libGLESv2.dll, d3dcompiler_47.dll and a Wine prefix: `node tools/fxc-wine.mjs --setup` says how.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const DIR = path.resolve(opt('--dir', process.env.FXC_WINE_DIR || path.join(ROOT, 'tools/fxc-wine/build')));
if (flag('--setup') || !fs.existsSync(path.join(DIR, 'angle-time.exe'))) {
  console.log(`Setup (Linux; once):
  apt-get install -y wine64 mingw-w64 xvfb
  mkdir -p ${DIR} && cd ${DIR}
  curl -LO https://github.com/electron/electron/releases/download/v33.0.0/electron-v33.0.0-win32-x64.zip
  unzip -o electron-v33.0.0-win32-x64.zip d3dcompiler_47.dll libGLESv2.dll libEGL.dll
  x86_64-w64-mingw32-gcc -O2 -o angle-time.exe ${path.join(ROOT, 'tools/fxc-wine/angle-time.c')}
  cp ${path.join(ROOT, 'tools/fxc-wine/run.sh')} . && chmod +x run.sh`);
  process.exit(flag('--setup') ? 0 : 1);
}
const REPEAT = Math.max(1, Number(opt('--repeat', 1)) || 1), PAR = flag('--parallel'), JOBS = PAR ? 1 : Math.max(1, Number(opt('--jobs', 1)) || 1), DUMP = opt('--dump'), ONLY = opt('--only');
let progs = [];
if (opt('--sources')) {
  progs = JSON.parse(fs.readFileSync(path.resolve(opt('--sources')), 'utf8')).progs.map((p, i) => ({ label: `${String(i + 1).padStart(3, '0')} ${p.label || ''}`.trim(), vs: p.vs, fs: p.fs }));
} else {
  const { seaSources } = await import('../src/flight/gpu-sea-draw.js');
  for (const n of opt('--sea', 'far,nodes,shade px,mesh,cloud layers').split(',')) { const [vs, fs] = seaSources([n]); progs.push({ label: `sea ${n}`, vs, fs }); }
}
if (ONLY) progs = progs.filter((p) => p.label.includes(ONLY));
// each source made unique, so nothing (ANGLE's blob cache is per process anyway) serves a build
const uniq = (s, k) => s.replace(/^(#version[^\n]*\n)/, `$1#define FXC_WINE_${k} 1\n`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fxcw-'));
const lists = Array.from({ length: JOBS }, () => []);
const order = []; for (let r = 0; r < REPEAT; r++) progs.forEach((p, i) => order.push([p, i, r]));
order.forEach(([p, i, r], n) => {
  const lab = p.label.replace(/[^\w.-]+/g, '_');
  const k = `${i}_${r}`;
  fs.writeFileSync(path.join(tmp, `${k}.vs`), uniq(p.vs, k)); fs.writeFileSync(path.join(tmp, `${k}.fs`), uniq(p.fs, k));
  lists[n % JOBS].push(`${lab}\t${path.join(tmp, `${k}.vs`)}\t${path.join(tmp, `${k}.fs`)}`);
  p.key = lab;
});
const winPath = (p) => 'Z:' + p.replace(/\//g, '\\');
if (DUMP) fs.mkdirSync(path.resolve(DUMP), { recursive: true });
const rows = new Map();
const t0 = Date.now();
await Promise.all(lists.map((L, j) => new Promise((ok) => {
  if (!L.length) return ok();
  const lf = path.join(tmp, `list${j}.txt`);
  fs.writeFileSync(lf, L.map((l) => l.replace(/\t(\/[^\t]+)/g, (m, p) => '\t' + winPath(p))).join('\n') + '\n');
  const a = [winPath(lf)]; if (DUMP) a.push(winPath(path.resolve(DUMP)));
  const ch = spawn(path.join(DIR, 'run.sh'), a, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ANGLE_PARALLEL: PAR ? '1' : '' } });
  let buf = '';
  ch.stdout.on('data', (d) => {
    buf += d; let k;
    while ((k = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, k).trim(); buf = buf.slice(k + 1);
      const [lab, c, l, st, cpu] = line.split('\t'); if (!st) continue;
      const was = rows.get(lab), row = { compile: +c, link: +l, cpu: cpu === undefined ? null : +cpu, ok: st === 'ok' };
      if (!was || (row.cpu ?? row.link) < (was.cpu ?? was.link)) rows.set(lab, row);
      console.log(`${lab.padEnd(40)} compile ${c.padStart(6)}  link ${l.padStart(8)} ms  cpu ${String(cpu ?? '-').padStart(8)} ms  ${st}`);
    }
  });
  ch.stderr.on('data', (d) => { const s = String(d); if (/^\[|^fs:|^vs:|FAIL|error/i.test(s) && !/SwapChain11/.test(s)) process.stderr.write(s); });
  ch.on('close', ok);
})));
const wall = Date.now() - t0;
const out = progs.map((p) => ({ label: p.label, ...(rows.get(p.key) || { missing: true }) }));
const sum = out.reduce((s, r) => s + (r.link || 0) + (r.compile || 0), 0), cpuSum = out.reduce((s, r) => s + (r.cpu || 0), 0);
if (REPEAT > 1) for (const r of out) console.log(`best: ${r.label.padEnd(40)} cpu ${String(r.cpu).padStart(8)} ms  link ${String(r.link).padStart(8)} ms`);
console.log(`${out.length} programs, link processor time ${cpuSum} ms, sum ${sum} ms, wall ${wall} ms with ${JOBS} job(s) (this machine's processor; Wine)`);
if (opt('--out')) fs.writeFileSync(path.resolve(opt('--out')), JSON.stringify({ when: new Date().toISOString(), jobs: JOBS, wall, rows: out }, null, 1));
fs.rmSync(tmp, { recursive: true, force: true });
