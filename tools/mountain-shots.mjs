// Mountains, photographed: finds the highest, most dramatic range on a few worlds by sampling the game's own relief(), then shoots four views of one peak each, three ways.
//
//   worlds: tamsin (a plate world with seas: Mavis's Tamsin), earth (real:sol, the map's Earth), mars (real:sol, dry and rocky), icy (an icy plate world: a moon in mw1:9.0.4.4)
//   views:  far    from 30 km out and 8 km up, the whole peak in the picture
//           flank  3 km from the peak, 1.5 km up, looking at its face
//           valley on the ground in a valley, looking up at the peak
//           ridge  along the ridge at 500 m, toward the peak
//   ways:   old (the near ground and the ball), s1 (?terrain=unified&terrainmat=0: the unified surface, stage 1), s2 (?terrain=unified: stage 2's materials, baked first)
//
//   --stage1: the landforms' before and after (docs/terrain/stage1): the peaks planned on terrain version 3, the same cameras shot on version 2 (v2: before) and version 3 (v3: after),
//   both ?terrain=unified with the materials. The defaults are then Earth, Mars and Tamsin, into docs/terrain/stage1.
//
//   node tools/mountain-shots.mjs [--stage1] [--nomat] [--out docs/terrain/mountains] [--only tamsin,far] [--ways old,s1,s2] [--settle ms] [--wait s: the materials' bake] [--viewwait s: a view's settling] [--resume] [--clouds] [--query a=b&c=d] [--viewport 640x360] [--scale 1] [--realgpu] [--plan]
//
// The planning (peaks, sun time, camera poses: tools/mountain-shots-lib.mjs, pure) runs in Node on relief() itself and is written to views.json (--plan stops there; --from views.json reuses a plan),
// so the pictures can be repeated. Each shot places the game's free camera (the dev's own: session.fcam, the HUD off, the game held still) and sets the mission clock to a time the star stands about 27
// degrees over the peak. Nothing in the game is changed. Without Playwright (set PLAYWRIGHT to its index.mjs): the plan only. --realgpu: the machine's Chrome on the card (tools/browser-launch.mjs).
// Contact sheets: sheet-<world>.png, a row a view, a column a way (old / stage 1 / stage 2).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, relief, wetAt, toBody, fromBody, v3 } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { data } from '../tests/helpers.mjs';
import { heightSmooth3 } from '../src/flight/terrain3.js';
import { findRanges, pickSunTime, viewPoses, localFrame, sunBearing, slopeStats, selectShots, parseViewport, VIEWS, VIEW_NAMES, ridgeBearing } from './mountain-shots-lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const STAGE1 = args.includes('--stage1');
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'terrain', STAGE1 ? 'stage1' : 'mountains'))), ONLY = opt('--only', ''), VP = parseViewport(opt('--viewport', '640x360')), SCALE = opt('--scale', '1');
const FROM = opt('--from', ''), PLAN_ONLY = args.includes('--plan'), REAL = realGpu(args), MAX_WAIT_S = Number(opt('--wait', REAL ? 60 : 400)), VIEW_WAIT_S = Number(opt('--viewwait', REAL ? 60 : 150)), SETTLE_MS = Number(opt('--settle', REAL ? 2500 : 4000));
const WORLDS = {
  tamsin: { system: 'mw1:-1.0.0.11', body: 'pw', what: 'Tamsin: an Earth-like plate world with seas and mountain chains' },
  earth: { system: 'real:sol', body: 'earth', what: 'Earth (real:sol): the map world, its relief from the map and noise' },
  mars: { system: 'real:sol', body: 'mars', what: 'Mars (real:sol): a dry rocky world' },
  icy: { system: 'mw1:9.0.4.4', body: 'p5m0', what: 'an icy plate world (a moon, mw1:9.0.4.4 p5m0; the icy worlds here are all gentle)' },
};
const WAYS = STAGE1 ? [['v2', 'terrain=unified&terrainv=2'], ['v3', 'terrain=unified&terrainv=3']] : [['old', ''], ['s1', 'terrain=unified&terrainmat=0'], ['s2', 'terrain=unified']];
const NOMAT = args.includes('--nomat'); // (--nomat: without the terrain materials, which take a software card many minutes to bake)
const hasMats = (way) => !NOMAT && way !== 'old' && way !== 's1'; // (the ways whose materials bake first)
const CLOUDS = args.includes('--clouds'), EXTRA = opt('--query', ''), CLOUDS3D = opt('--clouds3d', CLOUDS ? 'high' : 'sheet'); // (--clouds draws the full volumetric clouds on the card, unless --clouds3d low|sheet; the clouds are left off the near ground unless --clouds: a deck over the range hides it)
const CLEAR = 'nearcloud=0&cloud3d=0&cloudlayers=low&cloudshadow=0';
const ONLY_WAYS = opt('--ways', '').split(',').filter(Boolean);
const WAY_NAMES = { old: 'OLD PATH', s1: 'UNIFIED, STAGE 1', s2: 'UNIFIED, STAGE 2 (MATERIALS)', v2: 'BEFORE (TERRAIN VERSION 2)', v3: 'AFTER (VERSION 3: LANDFORMS)' };

// ───────── the plan (Node, relief() itself) ─────────
function planWorld(name) {
  const w = WORLDS[name], sys = w.system.startsWith('real:') ? getSystem(MW1_SEED, w.system, data.space) : null, mt0 = sys ? sys.startMt : 0;
  const sc = systemScene(MW1_SEED, w.system, data.space, mt0); advance(sc, mt0);
  const body = sc.byId[w.body], R = body.R, pole = body.basis[2];
  if (STAGE1) body.terrainVersion = 3; // (planned on the new ground, by its smooth function at 40 m: relief() there is the finest triangles of the same)
  const h = STAGE1 ? (n) => heightSmooth3(body, n, 40)[0] : (n) => relief(body, n), wet = (n) => !!wetAt(body, n);
  const t0 = Date.now(), ranges = findRanges(h, wet, R, { samples: STAGE1 ? 8000 : 40000, count: 5, pole, ringKm: 14, minSepKm: 150, maxLat: 0.9 });
  const sunAt = (t) => { advance(sc, t); return toBody(body, v3.norm(v3.mul(body.c, -1))); };
  const period = body.period || 86400;
  let best = null;
  for (const r of ranges) {
    const s = pickSunTime(r.n, sunAt, mt0, period, { steps: 96, want: 0.45 }), pick = r.score - 10 * s.err;
    if (!best || pick > best.pick) best = { r, s, pick };
  }
  const { r, s } = best, sun = sunAt(s.t), fr = localFrame(r.n, pole), sunB = sunBearing(fr, sun);
  const axis = pole, poses = viewPoses(h, R, { n: r.n, h: r.h }, sunB, { axis, wet });
  if (STAGE1) for (const q of Object.values(poses)) { // (planned at 40 m: no camera under, or nearly on, the finest ground)
    const d = v3.norm(q.p), low = R + relief(body, d) + 0.002;
    if (v3.len(q.p) < low) q.p = v3.mul(d, low);
  }
  const ll = (n) => ({ lat: +((Math.asin(v3.dot(n, pole)) * 180) / Math.PI).toFixed(3), lon: +((Math.atan2(v3.dot(n, body.basis[1]), v3.dot(n, body.basis[0])) * 180) / Math.PI).toFixed(3) });
  const views = {};
  for (const v of VIEWS) { const q = poses[v]; if (!q) continue; views[v] = { p: q.p, f: q.f, u: q.u, bearing: +q.bearing.toFixed(0), groundKm: +q.groundKm.toFixed(3), clearKm: +q.clear.toFixed(2), distKm: q.distKm, altKm: q.altKm, ...(q.elevDeg != null ? { elevDeg: +q.elevDeg.toFixed(1) } : {}), at: ll(v3.norm(q.p)) }; }
  return { world: name, ...w, R, mt: s.t, sunSin: +s.sin.toFixed(3), sunBearing: +sunB.toFixed(0), period, peak: { n: r.n, ...ll(r.n), heightKm: +r.h.toFixed(3), prominenceKm: +r.prom.toFixed(3), dropKm: +r.drop.toFixed(3), score: +r.score.toFixed(2) }, ridgeBearing: ridgeBearing(h, R, r.n, 8, pole), slope10km: Object.fromEntries(Object.entries(slopeStats(h, R, r.n, 10, pole)).map(([k, v]) => [k, +v.toFixed(1)])), views, planMs: Date.now() - t0 };
}

fs.mkdirSync(OUT, { recursive: true });
const wanted = selectShots(Object.keys(WORLDS), VIEWS, ONLY);
const worldNames = [...new Set(wanted.map((x) => x[0]))].filter((wn) => !STAGE1 || ONLY || wn !== 'icy');
let plans = {};
const planFile = FROM || path.join(OUT, 'views.json');
if (fs.existsSync(planFile)) { try { plans = Object.fromEntries(JSON.parse(fs.readFileSync(planFile, 'utf8')).worlds.map((w) => [w.world, w])); } catch { plans = {}; } }
if (args.includes('--replan')) for (const wn of worldNames) delete plans[wn]; // (the worlds asked for planned again; the others in views.json stay)
for (const wn of worldNames) if (!plans[wn]) { plans[wn] = planWorld(wn); const pk = plans[wn].peak; console.log(`plan ${wn}: peak ${pk.heightKm} km at ${pk.lat}, ${pk.lon} (drop ${pk.dropKm} km over 8 km, prominence ${pk.prominenceKm}), sun sin ${plans[wn].sunSin}, ${plans[wn].planMs} ms`); }
const writePlans = () => fs.writeFileSync(path.join(OUT, 'views.json'), JSON.stringify({ note: 'positions (km from the world\'s middle), f and u in the body\'s own frame; mt is the mission clock (s)', worlds: Object.values(plans) }, null, 1));
writePlans();
if (PLAN_ONLY) process.exit(0);

// ───────── the pictures (the game, the free camera) ─────────
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT); the plan is in views.json'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;
let browser = await chromium.launch(launchOptions(REAL));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = {}; // world -> way -> view -> file
const SMALL = [192, 108]; // (the viewport while stage 2's materials bake: a software card bakes a few rows a frame, so small frames bake sooner)
const placeJs = async ([plan, v]) => {
  const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, sc = s.scene, body = sc.byId[plan.body], V = W.v3, fc = pl.freeCam, sh = s.ship;
  if (!fc) return { error: 'no free camera' };
  s.mt0 = plan.mt - s.t; W.advance(sc, plan.mt);
  const wp = (b) => V.add(body.c, W.fromBody(body, b)), wd = (b) => W.fromBody(body, b);
  fc.p = wp(v.p); fc.f = wd(v.f); fc.u = wd(v.u); fc.r = V.norm(V.cross(fc.f, fc.u)); fc.v = [0, 0, 0]; fc.hud = false; fc.note = null; fc.lock = true; fc.attach = 'world'; fc.rel = null; fc.fov = 1.25;
  s.look = null; sh.dock = null; sh.fr = { kind: 'spin', id: body.id }; sh.gear = false; sh.v = [0, 0, 0]; sh.throttle = 0; sh.mode = 'normal'; sh.flash = 0; // (no jump flash left up over the picture)
  sh.p = V.add(v.p, V.mul(v.f, -0.6)); // (the ship a little behind the camera, so the free camera's leash holds)
  const Lb = W.toBody(body, V.norm(V.mul(body.c, -1)));
  return { sunSin: V.dot(V.norm(v.p), Lb) };
};
const statsJs = () => { const s = window.__pilot.renderer.stats || {}; return { t: s.terrain ? { fresh: s.terrain.fresh, materials: s.terrain.materials, patches: s.terrain.patches } : null, g: s.gpuGround ? { ok: s.gpuGround.ok } : null }; };
const verbose = args.includes('--verbose');
// one page a way (the materials baked once stay baked as the page goes from world to world)
async function shootWay(way, query, resume) {
  const have = (wn, view) => resume && fs.existsSync(path.join(OUT, wn, `${view}-${way}.png`));
  const todo = worldNames.filter((wn) => wanted.some((x) => x[0] === wn && plans[wn].views[x[1]] && !have(wn, x[1])));
  if (!todo.length) return true;
  const ctx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] } });
  await ctx.addInitScript(([scale, c3]) => {
    try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.renderScale', scale);
      localStorage.setItem('space-wanderer.graphics', JSON.stringify({ aa: 'off', bloom: 1, fog: 'faces', shafts: false, ao: false, shadows: true, detail: 'high', clouds3d: c3, dof: false, renderScale: Number(scale) || 1 })); } catch { /* fine */ }
  }, [SCALE, CLOUDS3D]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('crash', () => console.log('PAGE CRASHED'));
  p.on('console', (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || (m.type() === 'warning' && /terrain|material|shader/i.test(m.text()) && !/GL Driver/.test(m.text()))) console.log(`console ${m.type()}:`, m.text().slice(0, 300)); });
  await p.goto(`${base}/?skipmenu=1&hudshot=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1&gpureal=1&system=${encodeURIComponent(plans[todo[0]].system)}${query ? '&' + query : ''}${CLOUDS ? '' : '&' + CLEAR}${NOMAT ? '&terrainmat=0' : ''}${EXTRA ? '&' + EXTRA : ''}`);
  const inSystem = (id) => p.waitForFunction((x) => window.__pilot && window.__pilot.session && window.__pilot.session.systemId === x && window.__pilot.session.scene, id, { timeout: 180000 });
  await inSystem(plans[todo[0]].system);
  await p.waitForTimeout(1500);
  let first = true, here = plans[todo[0]].system;
  for (const wn of todo) {
    const plan = plans[wn]; results[wn] = results[wn] || {}; results[wn][way] = {};
    if (plan.system !== here) { // (on to another system: the free camera left, the ship arrives there)
      await p.evaluate((id) => { const pl = window.__pilot; if (pl.freeCam) pl.leaveFreeCam(); pl.devOcean({ system: id, mode: 'ground' }); }, plan.system);
      await inSystem(plan.system); await p.waitForTimeout(1500); here = plan.system;
    }
    await p.evaluate(() => { const pl = window.__pilot; pl.devOcean({ mode: 'ground' }); if (!pl.freeCam) pl.enterFreeCam(); });
    for (const view of wanted.filter((x) => x[0] === wn && plan.views[x[1]] && !have(wn, x[1])).map((x) => x[1])) {
      const v = plan.views[view], t0 = Date.now();
      const info = await p.evaluate(placeJs, [plan, v]);
      if (info.error) { console.log(wn, way, view, info.error); continue; }
      if (hasMats(way) && first) { // the materials baked first, in a small picture
        first = false; await p.setViewportSize({ width: SMALL[0], height: SMALL[1] });
        let lastSeen = 0;
        for (let k = 0, t1 = Date.now(); Date.now() - t1 < MAX_WAIT_S * 1000; k++) { await sleep(1000); const st = await p.evaluate(statsJs); if (verbose || k % 20 === 0) console.log('  prebake: materials', st.t ? st.t.materials : '-', `${((Date.now() - t1) / 1000).toFixed(0)} s`); if (st.t && st.t.materials >= 13) break;
          if (!st.t && Date.now() - t1 > 90000 && k > 0 && lastSeen && Date.now() - lastSeen > 90000) throw new Error('the unified terrain stopped drawing (the card was lost?)'); if (st.t) lastSeen = Date.now(); }
        await p.setViewportSize({ width: VP[0], height: VP[1] });
      }
      // ready: the unified surface's patches made (and, in stage 2, its materials baked), then a few seconds more for the ground, the trees and the sky to settle; the picture is taken after that
      const deadline = Date.now() + VIEW_WAIT_S * 1000; let readyAt = 0, stats = null, logAt = 0;
      while (Date.now() < deadline) {
        await sleep(500);
        stats = await p.evaluate(statsJs);
        const ready = way === 'old' || (stats.t && stats.t.fresh === 0 && stats.t.patches > 0 && (!hasMats(way) || stats.t.materials >= 13));
        if (verbose || (!ready && Date.now() - logAt > 20000)) { logAt = Date.now(); console.log('  ', wn, way, view, ready ? 'ready' : 'waiting', JSON.stringify(stats)); }
        if (!ready) { readyAt = 0; continue; }
        readyAt = readyAt || Date.now();
        if (Date.now() - readyAt >= SETTLE_MS && Date.now() - t0 >= SETTLE_MS * 2) break;
      }
      if (Date.now() >= deadline) { console.log(`  ${wn} ${way} ${view}: not settled after ${VIEW_WAIT_S} s`, JSON.stringify(stats)); if (way !== 'old' && !(stats && stats.t)) throw new Error('the unified terrain is not drawing: no picture kept'); }
      const shot = await p.screenshot({ timeout: 240000 });
      const dir = path.join(OUT, wn); fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${view}-${way}.png`); fs.writeFileSync(file, shot);
      results[wn][way][view] = path.relative(ROOT, file);
      console.log(`${wn} ${way} ${view}: ${((Date.now() - t0) / 1000).toFixed(1)} s, sun sin ${info.sunSin.toFixed(2)}, patches ${stats && stats.t ? stats.t.patches : '-'}, materials ${stats && stats.t ? stats.t.materials : '-'}`);
    }
  }
  await ctx.close();
  return true;
}
// (a browser killed under the run, as a shared machine may do: the way is taken up again, skipping the shots already made)
for (const [way, query] of WAYS) {
  if (ONLY_WAYS.length && !ONLY_WAYS.includes(way)) continue;
  for (let attempt = 0; attempt < 3; attempt++) {
    try { await shootWay(way, query, attempt > 0 || args.includes('--resume')); break; } catch (e) { console.log(`${way}: stopped (${String(e.message).split('\n')[0]}); ${attempt < 2 ? 'trying again' : 'giving up'}`); if (!browser.isConnected()) { console.log('the browser is gone: launching it again'); browser = await chromium.launch(launchOptions(REAL)); } }
  }
}
// ───────── a contact sheet a world: rows are views, columns the three ways ─────────
async function sheet(wn) {
  const have = VIEWS.filter((v) => WAYS.some(([w]) => fs.existsSync(path.join(OUT, wn, `${v}-${w}.png`))));
  if (!have.length) return;
  const ctx = await browser.newContext({ viewport: { width: 800, height: 600 } }), q = await ctx.newPage();
  const imgs = {}; for (const v of have) for (const [w] of WAYS) { const f = path.join(OUT, wn, `${v}-${w}.png`); if (fs.existsSync(f)) imgs[`${v}-${w}`] = fs.readFileSync(f).toString('base64'); }
  const dataUrl = await q.evaluate(async ([imgs, have, ways, names, vnames, title, W, H]) => {
    const LH = 26, TH = 34, G = 4, c = document.createElement('canvas'); c.width = ways.length * (W + G) + G + 150; c.height = TH + LH + have.length * (H + G + 0) + G;
    const g = c.getContext('2d'); g.fillStyle = '#0b0d12'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#e8edf5'; g.font = 'bold 20px sans-serif'; g.fillText(title, 8, 24);
    g.font = '14px sans-serif'; ways.forEach((w, i) => { g.fillStyle = '#9fb4d0'; g.fillText(names[w], 150 + G + i * (W + G), TH + 18); });
    for (let r = 0; r < have.length; r++) {
      g.fillStyle = '#9fb4d0'; g.font = '14px sans-serif'; const words = vnames[have[r]].split(' '); let line = '', y = TH + LH + r * (H + G) + 22; g.fillStyle = '#e8edf5'; g.font = 'bold 15px sans-serif'; g.fillText(have[r].toUpperCase(), 8, y); g.font = '12px sans-serif'; g.fillStyle = '#9fb4d0'; y += 18;
      for (const wd of words) { if (g.measureText(line + wd).width > 135) { g.fillText(line, 8, y); y += 15; line = ''; } line += wd + ' '; } g.fillText(line, 8, y);
      for (let i = 0; i < ways.length; i++) { const s = imgs[`${have[r]}-${ways[i]}`]; if (!s) continue; const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()); g.drawImage(bm, 150 + G + i * (W + G), TH + LH + r * (H + G), W, H); }
    }
    return c.toDataURL('image/png').split(',')[1];
  }, [imgs, have, WAYS.map((x) => x[0]), WAY_NAMES, VIEW_NAMES, `${wn.toUpperCase()}: ${WORLDS[wn].what}; peak ${plans[wn].peak.heightKm} km`, VP[0], VP[1]]);
  const f = path.join(OUT, `sheet-${wn}.png`); fs.writeFileSync(f, Buffer.from(dataUrl, 'base64')); console.log(path.relative(ROOT, f));
  await ctx.close();
}
for (const wn of worldNames) await sheet(wn);
writePlans();
await browser.close(); srv.close();
