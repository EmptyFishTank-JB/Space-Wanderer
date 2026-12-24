// The message panel (src/flight/msgpanel.js), photographed in busy moments in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT
// or /opt/node-tools/node_modules/playwright), the graphics card's renderer (SwiftShader here; --realgpu the machine's own card, tools/browser-launch.mjs),
// the HIGH preset at the 1X render scale (320 x 180), the UI at size 1. Writes docs/hud/message-panel/<name>[-<style>]-<before|after>.png (the style named when not classic).
//
//   node tools/message-panel-shots.mjs [--before] [--out DIR] [--only name,name] [--style classic|console|visor|cluster|halo] [--viewport 640x360] [--realgpu]
//
// --before serves the files this change touched as they are at git HEAD (the game before the panel), with two developer hooks spliced into the pilot (its
// own say and comm, which the panel's version has as window.__pilot.dev.say and .comm), so the same moments are set up the same way.
// The moments, in this order, in one session:
//   glide      over Earth below the gravity drive line with a waypoint 6 km off: the steer-to-mark cue, the approach prompt, the waypoint's and the
//              GLIDE COMPLETE banners, a comms line;
//   thin-ice   the Beetle out, seen from behind, saying "Thin ice nearby" again and again (the craft's own line: one line refreshed, not a stack), a too-steep
//              warning and a comms line;
//   arrival    a real jump (Continuum, src/flight/continuum.js) from Sol to the nearest generated star; at the arrival, after the white flash: the arrival's
//              own toast and comms lines, a hail, and the fuel run low (the pilot's own warning);
//   log        (after only) the comms panel's LOG tab after the moments above: every line, with its count.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { MW1_SEED } from '../src/space/world.js';
import { loadData } from './node-data.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; }, flag = (n) => args.includes(n);
const BEFORE = flag('--before'), TAG = BEFORE ? 'before' : 'after', STYLE = opt('--style', 'classic'), VP = opt('--viewport', '640x360').split('x').map(Number);
const OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'hud', 'message-panel'))), ONLY = opt('--only', '') ? opt('--only', '').split(',') : null;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }

// (--before: the touched files as git HEAD has them)
const OLD = new Map();
if (BEFORE) {
  for (const f of execSync('git diff --name-only HEAD', { cwd: ROOT }).toString().split('\n').filter((x) => x.startsWith('src/') || x === 'index.html')) {
    let s = execSync(`git show HEAD:${f}`, { cwd: ROOT, maxBuffer: 1 << 26 }).toString();
    if (f === 'src/ui/pilot.js') s = s.replace('dev: { landing: feedback,', 'dev: { landing: feedback, say: (s, secs) => say(s, secs), comm: (who, text) => comm(who, text),');
    OLD.set(`/${f}`, Buffer.from(s));
  }
  console.log(`before: ${OLD.size} files as at HEAD`);
}
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  const send = (buf) => { res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); };
  if (OLD.has(u)) return send(OLD.get(u));
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } send(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(realGpu() ? launchOptions(true) : { args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
fs.mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: VP[0], height: VP[1] } });
// the HIGH preset at the 1X render scale, the UI at size 1, the HUD style asked for
const HIGH = { renderer: 'gpu', tone: 'filmic', bakedLight: true, aa: 'fxaa', bloom: 2, fog: 'pixels', shafts: true, ao: false, shadows: true, detail: 'high', clouds3d: 'high', dof: true };
await ctx.addInitScript(([g, st]) => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', st); localStorage.setItem('space-wanderer.graphics', JSON.stringify(g)); localStorage.setItem('space-wanderer.renderScale', '1'); } catch { /* fine */ } }, [HIGH, STYLE]);
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=real:sol&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1&gpureal=1`);
await p.waitForFunction(() => window.__pilot && window.__pilot.session, null, { timeout: 180000 });
await p.waitForTimeout(3000);
await p.evaluate(() => window.__pilot.takeHelm());
await p.waitForTimeout(1000);
const shot = async (name) => { const f = path.join(OUT, `${name}${STYLE !== 'classic' ? `-${STYLE}` : ''}-${TAG}.png`); await p.screenshot({ path: f }); console.log('wrote', path.relative(ROOT, f)); };
const want = (n) => !ONLY || ONLY.includes(n);
const ms = {};
const timed = async (name, f) => { const t0 = Date.now(); await f(); ms[name] = Date.now() - t0; };

// ── the glide's end over Earth: the cue under the compass, the approach prompt, GLIDE COMPLETE, a comms line ──
if (want('glide')) await timed('glide', async () => {
  await p.evaluate(async () => {
    const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), V = W.v3, P = window.__pilot, s = P.session, sh = s.ship, e = s.scene.byId.earth, L = P.dev.landing;
    const N = (lat, lon) => W.atLatLon(e, lat * Math.PI / 180, lon * Math.PI / 180);
    s.comms.length = 0;
    C.placeOnGround(s.scene, sh, 'earth', N(10, 20), [0, 0, 1]); sh.mode = 'normal'; sh.gear = false; sh.p = V.mul(V.norm(sh.p), e.R + 3);
    const mk = P.wp.drop('earth', 10.05, 20.06, 'LANDING'); P.setTarget(mk.id); L.queue.clear();
    P.dev.comm('Earth traffic', 'Survey ship, you are clear to set down anywhere outside the city zones.');
    L.push({ kind: 'glideDone', name: 'LANDING', km: 6.2 });
  });
  await p.waitForTimeout(3200); // (the waypoint's own banner first, then GLIDE COMPLETE)
  await shot('glide');
});

// ── the Beetle at thin ice: its own line said again and again, a warning, a comms line; seen from behind ──
if (want('thin-ice')) await timed('thin-ice', async () => {
  await p.evaluate(async () => {
    const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), V = W.v3, P = window.__pilot, s = P.session, sh = s.ship, e = s.scene.byId.earth;
    const N = (lat, lon) => W.atLatLon(e, lat * Math.PI / 180, lon * Math.PI / 180);
    s.comms.length = 0;
    C.placeOnGround(s.scene, sh, 'earth', N(10, 20), [0, 0, 1]); sh.gear = true; sh.mode = 'landed'; sh.v = [0, 0, 0]; P.dev.landing.queue.clear();
    await P.dev.boardRover();
  });
  await p.waitForTimeout(2500);
  await p.evaluate(async (before) => {
    const P = window.__pilot, r = P.session.rover; P.dev.setView('rover', 'chase');
    const G = before ? null : await import('/src/flight/msglog.js');
    // (what craft.js says: before, its message on the craft (the HUD read c.msg); after, the same through the message log's feed, as craft.js's say hook does)
    const say = (m, t) => { if (G) G.gameLog.push(m, { src: 'craft', ttl: t }); r.msg = m; r.msgT = t; };
    P.dev.comm('Ship', 'The Beetle is out: the ship waits here, its lights on for you.');
    say('Too steep: 24°, more than the wheels will climb', 1.6);
    let n = 0; window.__thin = setInterval(() => { if (n++ < 12) say('Thin ice nearby', 1.2); }, 250); // (re-said as the craft does while it holds)
  }, BEFORE);
  await p.waitForTimeout(2200);
  await shot('thin-ice');
});

// ── arrival: a real jump, then what the arrival says, a hail and the fuel low ──
if (want('arrival')) await timed('arrival', async () => {
  const GEN = neighbors(MW1_SEED, [0, 0, 0], 40, loadData().space).find((s) => !s.real);
  const ok = await p.evaluate((id) => { const P = window.__pilot; if (P.session.rover) P.takeHelm(); P.session.comms.length = 0; P.continuum.hold(0); const r = P.continuum.go(id); P.dev.setView('ship', 'bridge'); return r !== false; }, GEN.id);
  if (!ok) { console.log('arrival: the jump would not start'); return; }
  await p.waitForTimeout(1500);
  await p.evaluate(() => { window.__pilot.continuum.holdArrival(0); window.__pilot.continuum.hold(null); });
  await p.waitForFunction(() => window.__pilot.continuum.state.arrival, null, { timeout: 240000 });
  await p.evaluate(() => { window.__pilot.continuum.holdArrival(null); });
  await p.waitForFunction(() => !window.__pilot.continuum.state.jump, null, { timeout: 240000 }).catch(() => {});
  await p.waitForTimeout(2500); // (the white flash at the way out cleared first)
  await p.evaluate(() => {
    const P = window.__pilot, sc = P.session.scene, st = sc.station;
    P.dev.comm(st ? st.name : 'System authority', `Welcome to ${sc.sys.name}. Traffic is light today: keep it under 100 m/s inside 8 km of the ports.`);
    P.session.ship.fuel = 0.16; // (the pilot says it itself, next frame: "Fuel low: 16%. Refuel at a port")
  });
  await p.waitForTimeout(900);
  await shot('arrival');
});

// ── the log: the comms panel's LOG tab ──
if (want('log') && !BEFORE) await timed('log', async () => {
  await p.evaluate(() => { const P = window.__pilot; P.dev.flying = 'ship'; P.keys && P.keys.clear && P.keys.clear(); });
  await p.keyboard.down('Shift'); await p.keyboard.press('KeyT'); await p.keyboard.up('Shift');
  await p.waitForTimeout(700);
  await shot('log');
});
console.log('times (ms):', JSON.stringify(ms));
await browser.close(); srv.close();
