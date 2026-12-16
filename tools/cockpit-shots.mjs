// The cockpit, its pilots, the pilots on foot and the post-race autopilot, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright), on the developer address (?speeder=circuit|tube ...). A race is stepped by hand in the page (RaceSession.step, 1/60 s, the player on the driver)
// and frozen at the moment a picture wants; the page's own frames are then taken at 3x (960x540 of the game's 320x180). Writes docs/speeder/cockpit/:
//   cockpit-ground.png, cockpit-ground-cpu.png   the cockpit view in a ground race, on the card (full model) and on the processor (the light model)
//   cockpit-tube-wall.png                        the cockpit view in a tube, the craft on the wall (the horizon rolled with it)
//   yoke-turned.png                              from beside the pilot: the yoke turned and the hands with it
//   screens.png                                  the four screens close up
//   racer-outside.png                            a racer seen from outside with its pilot in the canopy
//   pilot-m.png, pilot-f.png                     the two pilots
//   sprites-walking.png                          the pilot sprites walking the moon pool's quay
//   after-the-line.png                           the autopilot driving behind the results card
//
//   node tools/cockpit-shots.mjs [--only ground,tube,yoke,screens,outside,pilots,walking,after] [--world luna] [--out DIR]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'speeder', 'cockpit'))), only = opt('--only', null), WORLD = opt('--world', 'luna'), SYSTEM = opt('--system', 'mw1:-1.-1.-1.0');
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
const PORT = srv.address().port;

async function open(query, gpu = true, ready = () => window.__pilot && window.__pilot.race && window.__pilot.race.active()) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: 1, camLag: 1 })); } catch { /* none */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 200)); });
  await p.goto(`http://127.0.0.1:${PORT}/?skipmenu=1&${query}${gpu ? '&renderer=gpu' : ''}`);
  await p.waitForFunction(ready, null, { timeout: 120000 });
  await p.waitForTimeout(800);
  return p;
}
const shot = async (p, name, wait = 700) => { await p.waitForTimeout(wait); const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(ROOT, file)); };

/** The page's helpers: the race stepped by hand (the player on the driver) and frozen, so the page's own frames go on drawing one state. */
function HELPERS() {
  const S = window.__pilot.race.race, R = S.race, orig = S.step.bind(S);
  window.__S = S;
  window.__run = async (secs, o = {}) => {
    const { rivalInput } = await import('/src/flight/race.js'), { tubeInput } = await import('/src/flight/tubedriver.js');
    if (S.step !== orig) { S.step = orig; }
    S.auto = !S.isTube ? false : true;
    const n = Math.round((o.until ? o.max || secs : secs) * 60);
    for (let i = 0; i < n && !(o.until && o.until()); i++) {
      let inp = S.isTube ? { steer: 0, throttle: 1, brake: 0, boost: false, drift: false } : rivalInput(R, R.player, 1 / 60);
      if (o.input) inp = { ...inp, ...o.input };
      orig(1 / 60, inp, { x: 0, y: 0, behind: false });
    }
  };
  window.__freeze = () => { S.step = () => []; };
  window.__thaw = () => { S.step = orig; };
}

try {
  const q = `speeder=circuit&world=${WORLD}&rivals=3&effects=1&craft=hover-racer`;
  if (want('ground')) {
    for (const [gpu, name] of [[true, 'cockpit-ground'], [false, 'cockpit-ground-cpu']]) {
      const p = await open(`${q}&view=cockpit`, gpu);
      await p.evaluate(HELPERS); await p.evaluate(() => window.__run(7)); await p.evaluate(() => window.__freeze());
      await shot(p, name); await p.close();
    }
  }
  if (want('tube')) {
    const p = await open(`speeder=tube&world=${WORLD}&rivals=3&effects=1&craft=hover-racer&view=cockpit`);
    await p.evaluate(HELPERS);
    await p.evaluate(async () => { const S = window.__S; await window.__run(5.2); S.put(S.tube.L * 0.2, 1.15, 95, { view: 'cockpit' }); await window.__run(0.9); window.__freeze(); }); // (past the start lights, then up the wall)
    await shot(p, 'cockpit-tube-wall'); await p.close();
  }
  // from beside the pilot (the show view's showCam, in the craft's frame): the yoke turned and the hands with it, the screens, the two pilots, the racer from outside
  const beside = async (name, cam, input, pilot = null, opts = {}) => {
    const p = await open(`${q.replace('effects=1', 'effects=0')}&view=show`); // (no speed effects: no blur on a picture of the cockpit's details)
    await p.evaluate(HELPERS);
    await p.evaluate(async ([cam, input, pilot, opts]) => {
      const S = window.__S;
      await window.__run(6);
      if (pilot) { S.occ.want = pilot; S.occ.who.clear(); }
      S.showCam = cam;
      if (opts.view) S.viewName = opts.view;
      await window.__run(0.7, { input });
      window.__freeze();
    }, [cam, input, pilot, opts]);
    await shot(p, name); await p.close();
  };
  if (want('yoke')) { await beside('yoke-turned', { eye: [3.35, -1.15, 2.6], look: [2.8, 0.0, 1.75], close: true }, { steer: 1 }); }
  if (want('screens')) { await beside('screens', { eye: [2.75, 0, 1.97], look: [3.4, 0, 1.55], close: false }, {}, null, { view: 'cockpit' }); }
  if (want('outside')) { await beside('racer-outside', { eye: [5.6, 3.3, 3.7], look: [2.9, 0, 1.75] }, { steer: -0.6 }); }
  if (want('pilots')) {
    await beside('pilot-m', { eye: [3.4, -1.0, 2.5], look: [2.45, 0, 1.75], close: true }, { steer: -0.8 }, 'pilot-m');
    await beside('pilot-f', { eye: [3.4, -1.0, 2.5], look: [2.45, 0, 1.75], close: true }, { steer: -0.8 }, 'pilot-f');
  }
  if (want('after')) {
    const p = await open(`speeder=circuit&world=${WORLD}&rivals=3&effects=1&craft=hover-racer&view=chase`);
    await p.evaluate(HELPERS);
    await p.evaluate(async () => {
      const S = window.__S, R = S.race;
      R.laps = 1; R.total = S.track.gates.length * 1 + 0; // (one lap)
      await window.__run(1, { until: () => R.player.finished != null, max: 400 }); // (a whole run in one go: the page's own frames cannot step the race between)
      await window.__run(5); // (the autopilot has the speeder, the card is up)
      window.__freeze();
    });
    await shot(p, 'after-the-line'); await p.close();
  }
  if (want('walking')) {
    // the moon pool's quay: the pit crew on their rounds (the walk's walkers), one at a run; the walker put a few meters off the nearest, looking at it
    const p = await open(`system=${SYSTEM}&ocean=pad&pad=3`, false, () => window.__pilot && window.__pilot.session && window.__pilot.session.scene && window.__pilot.session.scene.bases.some((b) => b.ocean));
    await p.waitForTimeout(1500);
    await p.evaluate(() => { const k = window.__pilot; for (let i = 0; i < 3; i++) k.dockKey('down'); k.dockKey('choose'); });
    await p.waitForFunction(() => (window.__pilot.walkUI.place || '').startsWith('moonpool'), null, { timeout: 20000 });
    await p.waitForTimeout(7500); // (the arrival's caption fades)
    let done = false;
    for (let tries = 0; tries < 40 && !done; tries++) {
      done = await p.evaluate(async () => {
        const { walkerAt } = await import('/src/walk/crowd.js'), { walkable, roomAt } = await import('/src/walk/world.js'), W = window.__pilot.walkUI, world = W.here.world, t = performance.now() / 1000;
        const crew = world.npcs.filter((x) => x.route && x.sprites), q = crew.find((x) => x.runs && walkerAt(x, t).moving) || crew.find((x) => walkerAt(x, t).moving);
        if (!q) return false;
        const w = walkerAt(q, t), k = W.here.walker;
        // (the walker put 5.5 m from it, in front of it as it walks, looking at it: the first of eight directions that is floor in the same room)
        for (let a = 0; a < 8; a++) {
          const ang = Math.atan2(w.dir[1], w.dir[0]) + (a % 2 ? 1 : -1) * Math.ceil(a / 2) * 0.5, x = w.x + Math.cos(ang) * 5.5, y = w.y + Math.sin(ang) * 5.5, r = roomAt(world, 'deck', x, y);
          if (!r || !walkable(world, 'deck', x, y)) continue;
          k.place(r.id, x, y); k.yaw = Math.atan2(w.y - y, w.x - x); k.pitch = -0.04;
          return true;
        }
        return false;
      });
      await p.waitForTimeout(200);
    }
    await shot(p, 'sprites-walking', 400); await p.close();
  }
} finally { await browser.close(); srv.close(); }
