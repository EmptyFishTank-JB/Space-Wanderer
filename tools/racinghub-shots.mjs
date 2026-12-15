// The racing hub, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright), on the developer
// address (?racinghub=1&page=...: the ship on the first settlement's pad, the hub open), its frames taken at 3x (960x540 of the game's 320x180).
// Writes docs/racing-hub/<name>.png: entry-station-menu (the docked menu with its RACING row), events, craft-choice, tracks (and -away, -built), garage, career, disciplines (and -coming), events-built.
//
//   node tools/racinghub-shots.mjs                      every picture
//   node tools/racinghub-shots.mjs --only events,garage
//   node tools/racinghub-shots.mjs --out DIR --world luna
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'racing-hub'))), only = opt('--only', null), WORLD = opt('--world', 'luna');
const want = (n) => !only || only.split(',').includes(n);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
const shot = async (p, name) => { const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };

/** A fresh page with the hub (or the docked menu) up; a career with some racing in it (seed: a few records and placings, so the pages have something to show). */
async function open(query, career = true) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript((c) => {
    try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ }
    if (c) try { window.__careerSeed = true; } catch { /* fine */ }
  }, career);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&credits=12400&${query}`);
  await p.waitForFunction(() => window.__pilot && (window.__pilot.hubPanel || window.__pilot.dockMenu.a > 0.9), null, { timeout: 90000 });
  return { p, ctx };
}
/** Give the career something to show: a few finished races at the first venue (best times, medals, a built track's record), as the game would have kept them. */
const seed = (p) => p.evaluate(async () => {
  const pilot = window.__pilot, prof = pilot.profile, m = pilot.hub.model();
  const R = await import('/src/flight/racecareer.js');
  const ev = m.events.filter((e) => e.track);
  let i = 0;
  for (const e of ev) {
    if (e.practice && ev.some((x) => x.trackId === e.trackId && !x.practice)) continue;
    const tr = e.track, n = (tr.gates || []).length || 6, splits = []; let t = 0;
    for (let g = 0; g < Math.min(n, 9); g++) { t += 17 + ((g * 7 + i * 3) % 9); splits.push(+t.toFixed(2)); }
    (prof.raceBest = prof.raceBest || {})[tr.id] = { total: +(t * (tr.laps || 1) * 0.93).toFixed(2), splits, lap: +(t * 0.93).toFixed(2), name: tr.name };
    R.ensureRacing(prof);
    const place = [1, 2, 3, 2][i % 4], race = { track: tr, laps: tr.laps || 1, practice: e.practice, player: { craft: ['hover-racer', 'hover-saucer', 'hover-sphere'][i % 3] } };
    R.noteRace(prof, e.m, race, { place, prize: e.practice ? 0 : e.prizes[place - 1], dnf: false });
    if (!e.practice && i % 2 === 0) R.noteRace(prof, e.m, race, { place: 1, prize: e.prizes[0], dnf: false });
    i++;
  }
  R.ensureRacing(prof).tracks['circuit:mars:base:real:sol:mars:away'] = { id: 'circuit:mars:base:real:sol:mars:away', name: 'Jezero Circuit', kind: 'circuit', discipline: 'ground', venue: 'Jezero Settlement', length: 7293, laps: 2, hazard: null, runs: 2, wins: 0, podiums: 1, medals: { gold: 0, silver: 1, bronze: 0 }, bestPlace: 2, shape: { pts: Array.from({ length: 40 }, (_, k) => [Math.round(Math.cos(k / 40 * 6.283) * 900 + Math.cos(k / 40 * 18.8) * 150), Math.round(Math.sin(k / 40 * 6.283) * 600), 1700 + Math.round(Math.sin(k / 40 * 12.6) * 14)]), closed: true, start: [900, 0, 1.57], branch: null, hz: [] } };
  prof.raceBest['circuit:mars:base:real:sol:mars:away'] = { total: 214.6, splits: [22.1, 47.9, 71.3, 99.8, 128.4, 160.2], lap: 105.3, name: 'Jezero Circuit' };
  R.ensureRacing(prof).points = Math.max(prof.racing.points, 5);
});
const settle = (p, ms = 2500) => p.waitForTimeout(ms);
const go = (p, page) => p.evaluate((n) => { const h = window.__pilot.hubPanel; h.page = n; h.stage = null; h.note = null; }, page);

try {
  if (want('entry')) {
    const { p, ctx } = await open(`racinghub=menu&world=${WORLD}`);
    await settle(p, 1500); await shot(p, 'entry-station-menu'); await ctx.close();
  }
  const { p, ctx } = await open(`racinghub=1&world=${WORLD}`);
  await p.waitForFunction(() => window.__pilot.hub.model().events.every((e) => e.ready || e.failed), null, { timeout: 60000 });
  await seed(p);
  const pages = [['events', 0], ['tracks', 1], ['garage', 2], ['career', 3], ['disciplines', 4]];
  for (const [name, n] of pages) {
    if (!want(name)) continue;
    await go(p, n);
    if (name === 'tracks') await p.evaluate(() => { window.__pilot.hubPanel.sels[1] = 0; });
    await settle(p); await shot(p, name);
    if (name === 'events') {
      // the craft choice
      await p.evaluate(() => { const h = window.__pilot.hubPanel; h.sels[0] = 0; }); await p.keyboard.press('Enter'); await settle(p, 1800); await shot(p, 'craft-choice'); await p.keyboard.press('Escape');
    }
    if (name === 'disciplines') { await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await settle(p, 1200); await shot(p, 'disciplines-coming'); }
    if (name === 'garage') { await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await settle(p, 1500); await shot(p, 'garage-sphere'); }
    if (name === 'tracks') { await p.evaluate(() => { const m = window.__pilot.hub.model(); window.__pilot.hubPanel.sels[1] = m.tracks.length - 1; }); await settle(p, 1500); await shot(p, 'tracks-away'); }
  }
  await ctx.close();
  // a venue with a built raceway: its elevated deck turning, the fork and the hazard, the height
  if (want('built')) {
    const b = await open('racinghub=1&built=1');
    await b.p.waitForFunction(() => window.__pilot.hub.model().events.every((e) => e.ready || e.failed), null, { timeout: 60000 });
    await seed(b.p);
    const i = await b.p.evaluate(() => window.__pilot.hub.model().events.findIndex((e) => e.kind === 'BUILT RACEWAY'));
    if (i >= 0) {
      await b.p.evaluate((k) => { window.__pilot.hubPanel.sels[0] = k; }, i); await settle(b.p, 2000); await shot(b.p, 'events-built');
      await go(b.p, 1); await b.p.evaluate(() => { const h = window.__pilot.hubPanel, m = window.__pilot.hub.model(); h.sels[1] = Math.max(0, m.tracks.findIndex((t) => t.kind === 'built')); }); await settle(b.p, 2000); await shot(b.p, 'tracks-built');
    }
    await b.ctx.close();
  }
} finally { await browser.close(); srv.close(); }
