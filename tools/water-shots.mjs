// The WATER SURFACE race, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright), on the developer
// address (?speeder=water&system=<id>: an ocean station's regatta), the speeder put at a place on the course (the page's own __pilot handle), its frames taken at 3x (960x540 of the
// game's 320x180). Writes docs/speeder/water/<name>.png and the frame times (docs/speeder/water/frame-times.txt).
//
//   node tools/water-shots.mjs                      every picture
//   node tools/water-shots.mjs --only grid,spray --system mw1:-1.-1.-1.0 --out DIR
//   node tools/water-shots.mjs --measure            the frame times with five rivals (software renderer; add --gpu for the card's path)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'speeder', 'water'))), only = opt('--only', null), SYSTEM = opt('--system', 'mw1:-1.-1.-1.0'), GPU = args.includes('--gpu');
const want = (n) => (only ? only.split(',').includes(n) : !args.includes('--measure'));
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
const times = [];
const shot = async (p, name) => { const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };

/** A fresh page on the water course; query: the address's parts; wait: until the race is on the grid (grid) or running (run). */
async function open(query, wait = 'run', effects = 1) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript((fx) => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: fx, camLag: 1 })); } catch { /* fine */ } }, effects);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&speeder=water&system=${SYSTEM}&effects=${effects}${GPU ? '&renderer=gpu' : ''}&${query}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active(), null, { timeout: 90000 });
  if (wait === 'run') await p.waitForFunction(() => window.__pilot.race.race.race.phase === 'run', null, { timeout: 30000 });
  return { p, ctx };
}
/** Put the player's speeder at a point of the course (i: its index; lat m off the line), at a speed, on the water, facing along, boost topped up. */
const place = (p, a) => p.evaluate((q) => {
  const rs = window.__pilot.race.race, R = rs.race, s = R.speeder || rs.speeder, tr = R.track, pt = tr.pts[((q.i % tr.pts.length) + tr.pts.length) % tr.pts.length], hd = q.psi ?? pt.hd, lat = q.lat || 0;
  s.x = pt.x - Math.sin(pt.hd) * lat; s.y = pt.y + Math.cos(pt.hd) * lat; s.psi = hd;
  s.z = tr.water.h(s.x, s.y, tr.water.now) + (s.hover || 1.6); s.vx = Math.cos(hd) * (q.speed ?? 110); s.vy = Math.sin(hd) * (q.speed ?? 110); s.vz = 0; s.crash = 0; s.crashed = false; s.boost = 1; s.hull = 1;
  R.player.hold = 0; R.player.graceT = 3; rs.lag.q = null; if (q.view) rs.viewName = q.view;
  return { x: s.x, y: s.y };
}, a);
/**
 * A row of the kit's marks laid on the water ahead of the speeder, for the pictures (not part of any course): `styles` ([style, side] pairs) in a line across the way, `rows` of them
 * 30 m apart, lit or dim; drawn by the session's own water models (its buoys' meshes, at the sea's height under each).
 */
const lineup = (p, a) => p.evaluate(async (q) => {
  const rs = window.__pilot.race.race, WM = await import('/src/flight/watermesh.js'), s = rs.speeder;
  if (!rs.__orig) rs.__orig = rs.waterModels.bind(rs);
  const X = s.x, Y = s.y, PSI = s.psi; // (laid where the speeder is now, and left there)
  rs.waterModels = (out) => {
    rs.__orig(out);
    const cx = Math.cos(PSI), cy = Math.sin(PSI), nx = -cy, ny = cx;
    q.rows.forEach((row, r) => row.forEach(([style, side], k) => {
      const along = q.d0 + r * q.dr, lat = (k - (row.length - 1) / 2) * q.dl, x = X + cx * along + nx * lat, y = Y + cy * along + ny * lat;
      out.push({ id: `show:${r}:${k}`, mesh: 'built', poly: style === 'post' ? WM.postMesh(0) : WM.buoyMesh(style, 0, q.lit, side), ...rs.world({ ...rs.attAt(x, y, PSI), p: rs.frame.point(x, y, rs.sea.h(x, y, rs.sea.now)) }), fr: rs.fr, burn: false, noShadow: true, sun: 1 });
    }));
  };
  return true;
}, a);
const until = (p, fn, arg, ms = 30000) => p.waitForFunction(fn, arg, { timeout: ms, polling: 30 });

try {
  const base = 'rivals=3&auto=1&craft=hover-racer&seed=a';
  if (want('grid')) {
    // the start grid on the pontoon raft by the station, the lights coming on
    const { p, ctx } = await open(base, 'grid');
    await p.evaluate(() => { const rs = window.__pilot.race.race; rs.race.t = -2.6; });
    await p.waitForTimeout(500); await shot(p, 'grid');
    await ctx.close();
  }
  if (want('spray') || want('wake') || want('minimap') || want('gate') || want('arch')) {
    const { p, ctx } = await open(base);
    if (want('spray')) { await until(p, () => window.__pilot.race.race.speeder.speed > 125, null, 60000); await p.waitForTimeout(300); await shot(p, 'speed-spray'); }
    if (want('minimap')) { await p.waitForTimeout(400); await shot(p, 'minimap'); }
    if (want('wake')) { await place(p, { i: 40, speed: 125, view: 'chase' }); await p.waitForTimeout(1800); await shot(p, 'wake'); }
    if (want('gate')) { await place(p, { i: 0, speed: 120 }); await p.evaluate(() => { const rs = window.__pilot.race.race, g = rs.track.gates[2]; rs.race.player.c.x = g.x - Math.cos(g.hd) * 130; rs.race.player.c.y = g.y - Math.sin(g.hd) * 130; rs.race.player.c.psi = g.hd; rs.race.player.c.vx = Math.cos(g.hd) * 120; rs.race.player.c.vy = Math.sin(g.hd) * 120; }); await p.waitForTimeout(400); await shot(p, 'gate-ring'); }
    if (want('arch')) { await p.evaluate(() => { const rs = window.__pilot.race.race, g = rs.track.gates[1], c = rs.race.player.c; c.x = g.x - Math.cos(g.hd) * 100; c.y = g.y - Math.sin(g.hd) * 100; c.psi = g.hd; c.vx = Math.cos(g.hd) * 120; c.vy = Math.sin(g.hd) * 120; }); await p.waitForTimeout(350); await shot(p, 'gate-arch'); }
    await ctx.close();
  }
  if (want('swell')) {
    // over a swell: a storm sea, the autopilot at speed, shot as a craft comes off a crest (the rogue swells run through the course every 52 s)
    const { p, ctx } = await open(`${base}&storm=1&view=chase`);
    let got = null;
    for (let k = 0; k < 4000 && !got; k++) {
      await p.waitForTimeout(25);
      got = await p.evaluate(() => { const rs = window.__pilot.race.race, s = rs.speeder, S = rs.track.water; return s.wAir && s.speed > 90 && s.z - S.h(s.x, s.y, S.now) > 2.2 ? { air: s.wAirT, over: s.z - S.h(s.x, s.y, S.now) } : null; });
    }
    console.log('swell', JSON.stringify(got));
    if (got) await shot(p, 'swell-air'); else console.log('swell: no air time caught (no swell-air shot written; swell-crest.png is retired)');
    await p.waitForTimeout(650); await shot(p, 'swell-landing');
    await ctx.close();
  }
  if (want('night')) {
    // night: the world turned to where the station is under the dark side, the buoys and light posts lit
    const { p, ctx } = await open('rivals=3&craft=hover-racer&seed=a&night=1');
    const ok = await p.evaluate(async () => {
      const W = await import('/src/flight/world3d.js'), pl = window.__pilot, S = pl.session, sc = S.scene, b = sc.bases.find((x) => x.ocean), body = sc.byId[b.bodyId];
      for (let k = 0; k < 120; k++) {
        const mt = S.mt0 + S.t + k * 900; W.advance(sc, mt);
        const up = W.fromBody(body, b.nb), sd = W.v3.norm(W.v3.mul(body.c, -1));
        if (W.v3.dot(up, sd) < -0.35) { S.mt0 += k * 900; const R = pl.race.race; R.forceNight = true; return { k, cos: W.v3.dot(up, sd) }; }
      }
      return null;
    });
    console.log('night', JSON.stringify(ok));
    await p.waitForTimeout(500);
    await p.evaluate(() => { window.__pilot.race.race.race.player.hold = 1e9; });
    await place(p, { i: 0, speed: 0 }); await p.evaluate(() => { const rs = window.__pilot.race.race, g = rs.track.gates[1], c = rs.race.player.c; c.x = g.x - Math.cos(g.hd) * 150; c.y = g.y - Math.sin(g.hd) * 150; c.psi = g.hd; c.vx = c.vy = 0; rs.race.player.hold = 1e9; rs.lag.q = null; });
    await p.waitForTimeout(1300); await shot(p, 'night-buoys');
    await ctx.close();
  }
  if (want('buoys')) {
    // the buoy styles in a row, by day and (lit) at night: cans and cones, lane, tower, turn, spar, check, finish, the light post
    const rows = [[['can', -1], ['cone', 1], ['lane', 0], ['tower', -1], ['tower', 1]], [['turn', -1], ['turn', 1], ['spar', 0], ['check', 0], ['finish', 0], ['post', 0]]];
    for (const [name, night] of [['buoy-styles', false], ['buoy-styles-night', true]]) {
      const { p, ctx } = await open(night ? `${base}&night=1` : base);
      if (night) await p.evaluate(async () => { const W = await import('/src/flight/world3d.js'), pl = window.__pilot, S = pl.session, sc = S.scene, b = sc.bases.find((x) => x.ocean), body = sc.byId[b.bodyId]; for (let k = 0; k < 120; k++) { W.advance(sc, S.mt0 + S.t + k * 900); if (W.v3.dot(W.fromBody(body, b.nb), W.v3.norm(W.v3.mul(body.c, -1))) < -0.35) { S.mt0 += k * 900; break; } } pl.race.race.forceNight = true; });
      await place(p, { i: 30, speed: 0, view: 'chase' });
      await p.evaluate(() => { const rs = window.__pilot.race.race, c = rs.race.player.c; rs.race.player.hold = 1e9; c.vx = c.vy = 0; rs.lag.q = null; rs.fovRad = 1.75; });
      await lineup(p, { rows, d0: 46, dr: 30, dl: 13, lit: night });
      await p.waitForTimeout(1500); await shot(p, name); await ctx.close();
    }
  }
  if (want('startgrid') || want('checkpoint')) {
    // the start grid from the front slot with the lights counting (the arch's banner and the raft's pylons), and a checkpoint tower pair lit ahead of the next gate
    const { p, ctx } = await open(base, 'grid');
    if (want('startgrid')) {
      await p.evaluate(() => { const rs = window.__pilot.race.race, sl = rs.track.slots[0], c = rs.race.player.c; rs.race.t = -1.9; c.x = sl.x; c.y = sl.y; c.psi = sl.psi; rs.viewName = 'chase'; });
      await p.waitForTimeout(700); await shot(p, 'start-grid');
    }
    if (want('startgrid')) {
      // the slots' own numbers and outlines (painted white on the deck), seen from the back row with the HUD's countdown digit (large, red) left off, which covers them in the picture above
      await p.evaluate(() => { const rs = window.__pilot.race.race, sl = rs.track.slots[2], c = rs.race.player.c, hd = rs.hudData.bind(rs); rs.hudData = () => ({ ...hd(), count: null }); rs.race.t = -2.4; c.x = sl.x; c.y = sl.y; c.psi = sl.psi; rs.viewName = 'chase'; });
      await p.waitForTimeout(900); await shot(p, 'start-grid-slots');
    }
    if (want('checkpoint')) {
      await p.evaluate(() => { const rs = window.__pilot.race.race; rs.race.t = 1; });
      await p.waitForFunction(() => window.__pilot.race.race.race.phase === 'run', null, { timeout: 30000 });
      await p.evaluate(() => { const rs = window.__pilot.race.race; rs.race.player.hold = 1e9; const g = rs.track.gates[1], c = rs.race.player.c; c.x = g.x - Math.cos(g.hd) * 125; c.y = g.y - Math.sin(g.hd) * 125; c.psi = g.hd; c.vx = c.vy = 0; rs.viewName = 'chase'; rs.lag.q = null; });
      await p.waitForTimeout(1600); await shot(p, 'checkpoint');
    }
    await ctx.close();
  }
  if (want('hub')) {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); window.__careerSeed = true; } catch { /* fine */ } });
    for (const [page, name] of [['events', 'hub-events'], ['disciplines', 'hub-disciplines']]) {
      const p = await ctx.newPage();
      p.on('pageerror', (e) => console.log('page error:', e.message));
      await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&credits=12400&racinghub=1&page=${page}&world=ocean&system=${SYSTEM}`);
      await p.waitForFunction(() => window.__pilot && window.__pilot.hubPanel, null, { timeout: 90000 });
      await p.waitForTimeout(3500); await shot(p, name); await p.close();
    }
    await ctx.close();
  }
  if (!only && args.includes('--measure') || want('measure')) {
    const { p, ctx } = await open('rivals=5&auto=1&craft=hover-racer&seed=a', 'run', 1);
    // the station's level of detail, old against new in turn (oceanstation.js OCEAN_LOD: it was 6 km, with a hysteresis of 0.5): the player held at four places round the course (so both see the same
    // views), each place measured twice per setting, the settings alternating so that load on the machine falls on both alike; the median of the eight rounds each. The first line of the file is the new.
    const OLD = { far: 6, near: 5.5 }, rounds = { now: [], old: [] }, median = (v) => [...v].sort((x, y) => x - y)[Math.floor(v.length / 2)];
    const setLod = (o) => p.evaluate(async (o) => { const M = await import('/src/flight/oceanstation.js'); if (!window.__lodNow) window.__lodNow = { ...M.OCEAN_LOD }; Object.assign(M.OCEAN_LOD, o || window.__lodNow); }, o);
    const npts = await p.evaluate(() => window.__pilot.race.race.track.pts.length);
    for (let rep = 0; rep < 2; rep++) for (const q of [0, 0.25, 0.5, 0.75]) {
      await place(p, { i: Math.floor(npts * q), speed: 0, view: 'chase' });
      await p.evaluate(() => { const rs = window.__pilot.race.race; rs.race.player.hold = 1e9; rs.lag.q = null; });
      for (const k of rep ? ['now', 'old'] : ['old', 'now']) {
        await setLod(k === 'old' ? OLD : null); await p.waitForTimeout(700);
        await p.evaluate(() => window.__pilot.race.perfReset()); await p.waitForTimeout(3500);
        rounds[k].push(await p.evaluate(() => { const rs = window.__pilot.race.race; return { ...window.__pilot.race.perf(), n3: rs.view().models.length, puffs: rs.puffs.length }; }));
      }
    }
    await setLod(null);
    const line = (k, label) => { const R = rounds[k], f = R[R.length - 1]; return `water regatta, player held at four places of the course, 5 rivals${label}, about ${median(R.map((x) => x.n3))} models (software; headless Chromium, no graphics card): world draw ${median(R.map((x) => x.avg)).toFixed(1)} ms average, ${median(R.map((x) => x.p95)).toFixed(1)} at the 95th, ${median(R.map((x) => x.max)).toFixed(1)} worst (medians of eight 3.5 s rounds, ${R.reduce((a, x) => a + x.n, 0)} frames)`; };
    times.push(line('now', ', the station\'s light model beyond 1.5 km'), line('old', ', the station at its old 6 km switch (the whole model all through)'));
    { const a = median(rounds.old.map((x) => x.avg)), b = median(rounds.now.map((x) => x.avg)); times.push(`the station's level of detail: ${(a - b).toFixed(1)} ms off the frame's world draw on average (${((1 - b / a) * 100).toFixed(0)} %)`); }
    const own = await p.evaluate(() => { const rs = window.__pilot.race.race; let t0 = performance.now(); for (let i = 0; i < 120; i++) rs.view(); const v = (performance.now() - t0) / 120; t0 = performance.now(); for (let i = 0; i < 120; i++) rs.step(1 / 60, rs.input, null); return { view: v, step: (performance.now() - t0) / 120 }; });
    times.push(`the race's own share of that frame (its view and models, its step with six craft riding the swell, spray and wakes): ${own.view.toFixed(2)} ms and ${own.step.toFixed(2)} ms`);
    await ctx.close();
    fs.writeFileSync(path.join(OUT, 'frame-times.txt'), times.join('\n') + '\n'); console.log(times.join('\n'));
  }
} finally { await browser.close(); srv.close(); }
