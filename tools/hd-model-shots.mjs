// The Blender-built models in the game, old against new (dev/hd-models.html): the flight renderer on the card (SwiftShader here), ?models=classic and ?models=hd,
// at render scale 3 (960 x 540 of the game's 320 x 180), with the model pass's time and polygons, and the shipyard's turning preview.
//
//   node tools/hd-model-shots.mjs [--out docs/models/hd] [--only chase,close] [--modes hd] [--numbers game-numbers.json]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const SCALE = +opt('--scale', 3); // (render scale: 1 is the game's 320 x 180)
const MODES = opt('--modes', 'classic,hd').split(','), NUMBERS = opt('--numbers', 'game-numbers.json'); // (--modes hd: only the built models; --numbers: the file the frame times go to)
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs/models/hd'))), only = opt('--only', null);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png' };
const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs';
const { chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at);
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1000, height: 600 } });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
await p.goto(`http://127.0.0.1:${srv.address().port}/dev/hd-models.html`);
await p.waitForFunction(() => window.hdShots && window.hdShots.ready, null, { timeout: 180000 });
fs.mkdirSync(OUT, { recursive: true });
const save = (name, url) => fs.writeFileSync(path.join(OUT, name), Buffer.from(url.split(',')[1], 'base64'));
const names = await p.evaluate(() => window.hdShots.SHOTS), rows = [];
for (const n of names) {
  if (only && !only.split(',').includes(n)) continue;
  for (const mode of MODES) {
    const r = await p.evaluate(([n, m, k]) => window.hdShots.draw(n, m, k, 5), [n, mode, SCALE]);
    save(`game-${n}-${mode}.png`, r.png);
    rows.push({ shot: n, mode, frameMs: +r.ms.toFixed(1), passMs: r.gpuModels, polys: r.gpuScene && r.gpuScene.polys, atlasEntries: r.atlas });
    console.log(n.padEnd(11), mode.padEnd(8), `frame ${r.ms.toFixed(1)} ms`, `models pass ${r.gpuModels} ms (JS side)`, r.gpuScene ? `${r.gpuScene.polys} polys drawn` : 'no card pass');
  }
}
if (!only || only.includes('preview')) for (const mode of MODES) {
  const r = await p.evaluate(([m]) => window.hdShots.preview('courser', m, 0.9, 8), [mode]);
  save(`yard-courser-${mode}.png`, r.png);
  console.log('shipyard preview', mode, `${r.faces} faces`, `${r.ms.toFixed(1)} ms`);
}
const meshes = await p.evaluate(() => window.hdShots.meshes());
console.log('meshes on the card:', meshes.map((m) => `${m.id} ${m.tris}t ${(m.bytes / 1024) | 0}K`).join(', '), '| atlas entries', meshes.atlas);
fs.writeFileSync(path.join(OUT, NUMBERS), JSON.stringify({ rows, meshes }, null, 1));
await browser.close(); srv.close();
