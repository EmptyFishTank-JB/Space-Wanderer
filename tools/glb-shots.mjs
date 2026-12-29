// The .glb loader seen and measured (dev/glb-viewer.html): a set from exports/glb-test/ (made here by tools/glb-export.mjs if missing) drawn by the
// game's flight renderer in the one GPU frame at render scale 1 (320 x 180), SwiftShader here, the real card with --realgpu (tools/browser-launch.mjs).
//   1. the stream: a fly-in from 18 radii out down to the hangar's hatch, then a walk through the zones (hangar, corridors, hall) on their col_* floors;
//      each frame timed (the card waited for at its end), its first uploads (bytes), the zone it is in, what is loaded and on show;
//   2. the readbacks: the same frames again with no waiting, the frame's own readbacks summed (the target is zero);
//   3. shots: far, mid, the crossfade, near, the pad, the deck, inside the hangar, down a corridor through a door, the hall;
//   4. the load log (fetch, parse, bake per file; in the worker or not), the memory (the page's heap; the card's mesh bytes).
//
//   node tools/glb-shots.mjs [--set stress] [--scene space|mavis] [--scale 1] [--out docs/engine/glb-loader] [--quick] [--realgpu] [--budget MB] [--zonemb MB]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { realGpu, loadChromium, launchOptions } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const SET = opt('--set', 'stress'), SCENE = opt('--scene', 'space'), SCALE = +opt('--scale', 1), OUT = path.resolve(ROOT, opt('--out', 'docs/engine/glb-loader')), QUICK = args.includes('--quick'), REAL = realGpu(args);
if (!fs.existsSync(path.join(ROOT, 'exports/glb-test', SET, 'manifest.json'))) { console.log(`making the ${SET} set: node tools/glb-export.mjs ${SET}`); execFileSync(process.execPath, [path.join(ROOT, 'tools/glb-export.mjs'), SET], { stdio: 'inherit' }); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const chromium = await loadChromium(), browser = await chromium.launch(launchOptions(REAL));
const page = await (await browser.newContext({ viewport: { width: 1400, height: 700 } })).newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 300)); });
const q = new URLSearchParams({ set: SET, scene: SCENE, scale: String(SCALE), tool: '1', ...(opt('--budget') ? { budget: opt('--budget') } : {}), ...(opt('--zonemb') ? { zonemb: opt('--zonemb') } : {}) });
const tLoad = Date.now();
await page.goto(`http://127.0.0.1:${srv.address().port}/dev/glb-viewer.html?${q}`);
await page.waitForFunction(() => window.glbView && window.glbView.ready, null, { timeout: 300000 });
console.log(`card: ${await page.evaluate(() => window.glbView.gpu())}${REAL ? '' : ' (SwiftShader: frame times are the processor emulating a card, not a real card\'s)'}`);
fs.mkdirSync(OUT, { recursive: true });
const tag = `${SET}-${SCENE}${REAL ? '-realgpu' : ''}`;
const save = (name, url) => { const f = path.join(OUT, `${tag}-${name}.png`); fs.writeFileSync(f, Buffer.from(url.split(',')[1], 'base64')); return path.relative(ROOT, f); };

// ── 1. the stream: fly in, then walk ──
const rows = await page.evaluate(async ({ quick }) => {
  const V = window.glbView, out = [], wait = () => new Promise((ok) => setTimeout(ok, 0));
  const lerp = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k), R = V.set.manifest.radius || 300;
  const path = [[-R * 18, -R * 9, R * 3], [-R * 4, -R * 2.4, R * 0.9], [-R * 0.9, -R * 0.75, R * 0.35], [330, 120, 60], [262, 0, 4], [250, 0, -8]];
  const N = quick ? 60 : 240;
  // (the far level first: wait for its file and its upload, as the game would show it from its first sight)
  for (let i = 0; i < 600 && !V.set.levels.some((L) => L.state === 'loaded'); i++) { V.place(path[0], 0.5, -0.1); V.frame({ sync: false }); await new Promise((ok) => setTimeout(ok, 20)); }
  for (let i = 0; i <= N; i++) {
    const s = (i / N) * (path.length - 1), k = Math.min(path.length - 2, Math.floor(s)), u = s - k;
    // (distance falls off geometrically along each leg: as a craft slowing on approach)
    const p = lerp(path[k], path[k + 1], 1 - Math.pow(1 - u, 2)), at = [250, 0, -20], d = at.map((x, j) => x - p[j]);
    V.place(p, Math.atan2(d[1], d[0]), Math.atan2(d[2], Math.hypot(d[0], d[1])));
    const r = V.frame({ sync: true, dt: 1 / 30 });
    out.push({ phase: 'fly', i, ms: +r.ms.toFixed(2), upMs: r.glb ? r.glb.uploadMs || 0 : 0, up: r.glb ? r.glb.bytes || 0 : 0, meshUps: r.glb ? r.glb.uploads || 0 : 0, inst: r.scene ? r.scene.instances : 0, polys: r.scene ? r.scene.polys : 0, draws: r.scene ? r.scene.draws : 0, zone: r.set.cur, vis: r.set.visible.join('+'), lod: r.set.lod ? `${r.set.lod.lod}${r.set.lod.other != null ? `/${r.set.lod.other}:${r.set.lod.t.toFixed(2)}` : ''}` : '-', res: r.set.residentMB, loading: r.set.loading });
    await wait();
  }
  if (!V.set.manifest.zones.length) return out; // (a set with no zones: the fly-in only)
  // walk: from the hangar's spawn along -x through the doors to the hall, running (dt 0.2 s a frame: 0.64 m a step, sub-stepped by the walker)
  for (let i = 0; i < 200 && !V.walk(true, 'hangar_1'); i++) { V.frame({ sync: false }); await new Promise((ok) => setTimeout(ok, 30)); }
  const W = V.walker;
  W.yaw = Math.PI; W.pitch = -0.05;
  const steps = quick ? 120 : 420;
  for (let i = 0; i < steps; i++) {
    const st = V.steer(0.2, { fwd: 1, run: true, side: Math.abs(W.y) > 0.6 ? -Math.sign(W.y) * 0.5 : 0 });
    const r = V.frame({ sync: true, dt: 0.2 });
    out.push({ phase: 'walk', i, ms: +r.ms.toFixed(2), upMs: r.glb ? r.glb.uploadMs || 0 : 0, up: r.glb ? r.glb.bytes || 0 : 0, meshUps: r.glb ? r.glb.uploads || 0 : 0, inst: r.scene ? r.scene.instances : 0, polys: r.scene ? r.scene.polys : 0, draws: r.scene ? r.scene.draws : 0, zone: r.set.cur, vis: r.set.visible.join('+'), lod: '-', res: r.set.residentMB, loading: r.set.loading, x: +W.x.toFixed(1), z: +W.z.toFixed(2), blocked: st ? st.blocked : null });
    await wait();
    if (W.x < 20) break;
  }
  return out;
}, { quick: QUICK });
const sum = (ph) => {
  const r = rows.filter((x) => x.phase === ph), ms = r.map((x) => x.ms).sort((a, b) => a - b), ups = r.map((x) => x.up);
  return { frames: r.length, msMedian: ms[ms.length >> 1], msP95: ms[Math.floor(ms.length * 0.95)], msMax: ms[ms.length - 1], maxUpMB: +(Math.max(...ups) / 1048576).toFixed(2), totalUpMB: +(ups.reduce((a, b) => a + b, 0) / 1048576).toFixed(1), framesUploading: ups.filter((x) => x > 0).length, maxUploadMs: Math.max(0, ...r.map((x) => x.upMs || 0)), uploadMsPerMB: (() => { const u = r.filter((x) => x.up > 0); const mb = u.reduce((a, x) => a + x.up, 0) / 1048576; return mb ? +(u.reduce((a, x) => a + (x.upMs || 0), 0) / mb).toFixed(3) : 0; })(), maxInstances: Math.max(...r.map((x) => x.inst)), maxPolys: Math.max(...r.map((x) => x.polys)), maxDraws: Math.max(...r.map((x) => x.draws)), zones: [...new Set(r.map((x) => x.zone))].join(' > '), maxResidentMB: Math.max(...r.map((x) => x.res)) };
};
const fly = sum('fly'), walk = rows.some((x) => x.phase === 'walk') ? sum('walk') : null;
console.log('fly-in:', JSON.stringify(fly));
console.log('walk:  ', JSON.stringify(walk));
const walkEnd = rows.filter((x) => x.phase === 'walk').pop();
console.log(`walked to x ${walkEnd && walkEnd.x} (the hall starts at x 80), last zone ${walkEnd && walkEnd.zone}`);
// (uploads against frame time: the frames that sent most, and their times beside the median)
const upFrames = rows.filter((x) => x.up > 0).sort((a, b) => b.up - a.up).slice(0, 5).map((x) => `${x.phase}#${x.i} ${(x.up / 1048576).toFixed(2)} MB in ${x.upMs} ms (frame ${x.ms} ms)`);
console.log('largest upload frames:', upFrames.join(', '));

// ── 2. readbacks: frames with no waiting ──
const rb = await page.evaluate(async () => {
  const V = window.glbView, out = { frames: 0, readbacks: 0, strays: 0, tail: 0 };
  V.walk(false); V.view('near');
  for (let i = 0; i < 2; i++) V.frame({ sync: false }); // (the last waited frame's sync lands in the next frame's strays: two frames to clear it)
  for (let i = 0; i < 20; i++) { const r = V.frame({ sync: false }); out.frames++; out.readbacks += r.frame.readbacks; out.strays += r.frame.strays; out.tail += r.frame.tail ? 1 : 0; await new Promise((ok) => setTimeout(ok, 0)); }
  return out;
});
console.log(`readbacks: ${rb.readbacks} in ${rb.frames} frames (${rb.strays} of them strays from outside the frame), the picture's end on the card in ${rb.tail} of ${rb.frames}`);

// ── 3. shots ──
const shots = [];
// (fn runs before every warm frame until it returns something other than false: a walk into a zone not loaded yet waits for it; the warm frames count after that)
const shotAt = async (name, fn, warm = 6) => { const r = await page.evaluate(async ([fnSrc, warm]) => { const V = window.glbView, f = (0, eval)(fnSrc); let x, n = 0; for (let i = 0; i < 400 && n < warm; i++) { const ok = f(V); x = V.frame({ sync: true, dt: 1 / 30 }); if (ok !== false) n++; await new Promise((ok2) => setTimeout(ok2, 10)); } return { png: V.shot(), ms: x.ms, set: x.set, scene: x.scene }; }, [fn.toString(), warm]); shots.push({ name, file: save(name, r.png), ms: +r.ms.toFixed(1), lod: r.set.lod, zone: r.set.cur, polys: r.scene && r.scene.polys }); };
const R = await page.evaluate(() => window.glbView.set.manifest.radius || 300);
await shotAt('far', (V) => V.view('far'), 30);
await shotAt('mid', (V) => V.view('mid'), 30);
await shotAt('crossfade', (V) => { const R = V.set.manifest.radius, d = (221.765 * R) / (221.765 * R / 2000); V.place([-d * 0.8, -d * 0.6, d * 0.15], Math.atan2(0.6, 0.8), -0.12); }, 30);
await shotAt('near', (V) => V.view('near'), 30);
if (SET === 'stress') { await shotAt('pad', (V) => V.view('pad'), 12); await shotAt('deck', (V) => V.view('deck'), 12); }
const hasZones = await page.evaluate(() => window.glbView.set.manifest.zones.length > 0);
const into = (zone, yaw, pitch) => `(V) => (V.walking() && V.set.cur === '${zone}') || V.walk(true, '${zone}', ${yaw}, ${pitch})`;
if (hasZones) {
await shotAt('hangar', eval(into('hangar_1', Math.PI * 0.85, 0.05)), 20);
await shotAt('corridor', eval(into('corridor_a', Math.PI, 0)), 20);
await shotAt('hall', eval(into('hall', Math.PI * 0.9, 0.08)), 20);
await page.evaluate(() => { const V = window.glbView; V.walk(false); for (const L of V.set.graph.links) if (L.door) V.set.setDoor(L.door, 0); V.set.pose('door_corridor_b_1', null); });
await shotAt('door-shut', eval(into('corridor_a', Math.PI, 0)), 12);
await page.evaluate(() => { const V = window.glbView; V.walk(false); for (const L of V.set.graph.links) if (L.door) V.set.setDoor(L.door, 1); V.set.pose('door_corridor_b_1', { t: [0, 2.3, 0] }); });
await shotAt('door-open', eval(into('corridor_a', Math.PI, 0)), 12);
}
for (const s of shots) console.log(`shot ${s.name.padEnd(10)} ${s.file} ${s.ms} ms, lod ${s.lod ? JSON.stringify(s.lod) : '-'}, zone ${s.zone}, ${s.polys} triangles`);

// ── 4. loads and memory ──
const log = await page.evaluate(() => window.glbView.log()), mem = await page.evaluate(() => window.glbView.memory()), card = await page.evaluate(() => window.glbView.card()), st = await page.evaluate(() => window.glbView.stats());
for (const l of log) console.log(`load ${l.file.padEnd(22)} ${(l.fileBytes / 1048576).toFixed(2)} MB file, fetch ${l.fetchMs} ms, parse ${l.ms.parse} ms, bake ${l.ms.bake} ms (${l.where}), ${(l.bytes / 1048576).toFixed(1)} MB for the card, ${l.tris} triangles`);
console.log(`files loaded over ${(Math.max(...log.map((l) => l.at)) - Math.min(...log.map((l) => l.at - l.fetchMs - l.ms.parse - l.ms.bake))) / 1000 | 0} s of the run (each as it was wanted); page heap ${mem ? `${mem.usedMB} MB` : 'n/a'}; card: ${card.glbMeshes} .glb meshes, ${card.bytesUpMB} MB sent in all; zones resident at the end ${st.residentMB} MB, dropped ${st.dropped}`);
fs.writeFileSync(path.join(OUT, `${tag}-numbers.json`), JSON.stringify({ card: await page.evaluate(() => window.glbView.gpu()), realgpu: REAL, set: SET, scene: SCENE, scale: SCALE, fly, walk, readbacks: rb, shots, log, memory: mem, cardMeshes: card, rows }));
console.log(`numbers: ${path.relative(ROOT, path.join(OUT, `${tag}-numbers.json`))} (load page to ready ${Date.now() - tLoad} ms wall)`);
await browser.close(); srv.close();
