// The worlds on the graphics card against the processor, in a real browser: dev/gpu-parity.html run headless in
// Chromium on SwiftShader (ANGLE's, the processor standing in for a card: the same card wherever it's run), every shot
// at render scales 1, 2 and 3, the two rasters compared pixel by pixel against the GPU plan's tolerances; then the
// ways back to the processor: no WebGL2, the card lost between frames and back, the page address asking for
// software, and RENDERER on SOFTWARE making no card at all (in the page and in the game itself).
//
//   node tools/gpu-parity.mjs                 every shot at 1x, 2x and 3x, and the four ways back
//   node tools/gpu-parity.mjs earth mars      the shots named (any part of the name)
//   node tools/gpu-parity.mjs --scales 1,2    those scales; --reps 7 frames timed each way (5)
//   node tools/gpu-parity.mjs --lavapipe      Mesa's lavapipe for the card (ANGLE on Vulkan; skipped where there's none)
//   node tools/gpu-parity.mjs --shots DIR     the SOFTWARE and GPU pictures side by side, a PNG each shot, into DIR
//   node tools/gpu-parity.mjs hole            the black holes only (any shot named hole...: holeFeedingFace, holeSgrA, ...)
//   node tools/gpu-parity.mjs --hole-scales 1,2 --hole-modes port,pixel,flight    the holes' scales and comparisons
//   node tools/gpu-parity.mjs --hole-shots DIR    the holes' pictures for docs/blackholes (gpu-feeding-face_1x.png, _3x, ...)
//   node tools/gpu-parity.mjs giant           the gas giants only (any shot named for one: jupiterClose, saturnNoRings, ...)
//   node tools/gpu-parity.mjs --giant-scales 1,2    the giants' scales (1)
//   node tools/gpu-parity.mjs --giant-shots DIR     the giants' pictures for docs/gpu-giants (cpu-jupiter-close_1x.png, gpu-..._3x.png, ...)
//   node tools/gpu-parity.mjs ring            the ringed worlds only (any shot named for one: saturnLit, haumeaRing, jupiterRing, ...)
//   node tools/gpu-parity.mjs --ring-scales 1,2,6    the rings' scales (1); 6 is 1920 x 1080
//   node tools/gpu-parity.mjs --ring-shots DIR       the rings' pictures for docs/gpu-rings (cpu-saturn-lit_1x.png, gpu-..._3x.png, ...)
//   node tools/gpu-parity.mjs frame           the whole frame on the card (one GPU frame) against the processor: tools/gpu-parity-frame.mjs
//   node tools/gpu-parity.mjs models          the models on the card against the processor (ships, stations, rocks, the rover): tools/gpu-parity-models.mjs
//   node tools/gpu-parity.mjs sea            the near sea on the card against the processor (low flight over open sea, the sunset glint, the ocean station, a water race by day and night, the surveyed coast handed back): tools/gpu-parity-sea.mjs; --sea-shots DIR, --sea-scales 1,2, --sea-times FILE
//   node tools/gpu-parity.mjs coast          the coasts on the card (GPU stage 3b, jobs 1 and 2: an Earth lowland's rivers, a beach at sunset, Damian's reef and surf, the ocean station, a cube's corner, the shallows across a patch seam): tools/gpu-parity-coast.mjs; --coast-shots DIR, --coast-scales 1,2, --coast-times FILE
//   node tools/gpu-parity.mjs ground         the near ground on the card against the processor (a day race on a raceway, a sunset's terminator, plants, a settlement's domes, the rover among rocks, night, the handover to the ball, a coast handed back): tools/gpu-parity-ground.mjs; --ground-shots DIR, --ground-scales 1,2, --ground-times FILE
//   node tools/gpu-parity.mjs ball           the near world's ball on the card (a race at Mars, low flight at the terminator, 50 km and 270 km up, the seam with the near ground, a moon from its surface) against the processor and the card before it: tools/gpu-parity-ball.mjs; --ball-shots DIR, --ball-scales 1,2, --ball-times FILE
//   node tools/gpu-parity.mjs fx             a race's effects on the card (day dust and shadows, water spray, night lamp pools, cloud shadows, the built raceway with no trip back): tools/gpu-parity-fx.mjs; --fx-shots DIR, --fx-scales 1,2, --fx-times FILE
//   node tools/gpu-parity.mjs races          the races' track on the card against the processor (a tube's floor and corkscrew, a built raceway, a ground circuit, a water race): tools/gpu-parity-races.mjs
//   node tools/gpu-parity.mjs leftovers      the flight frame's leftovers on the card (a belt's haze, the lights' beams, a neutron star's jets, creatures and specks, six ships in gravitational cruise) against stage 5b's frame and the processor's, syncs and readbacks counted: tools/gpu-parity-leftovers.mjs; --leftover-shots DIR
//   node tools/gpu-parity.mjs overlays       the flight frame's remaining overlays on the card (nine ships' streaks, the creatures' shapes at Mavis, a night race's lamp halos, a beam fight, the star's glare with flashes and tints, orbit lines and wells) against the processor's and stage 5d's frame, syncs, readbacks, KB uploaded and the processor's ms counted: tools/gpu-parity-overlays.mjs; --overlay-shots DIR
//   node tools/gpu-parity.mjs last           the flight frame's last processor-drawn parts on the card (an explosion near a ship, a streak bent by a black hole's lens, specks and far points and a creature's glow, a herd grazing, the racer's, the orb's and the saucer's cockpit views, a ship's cockpit, the skiff's struts, the visor, the rover's cab) against the processor's and stage 5f's frame, syncs, readbacks, KB uploaded and the processor's ms counted, the gate's fallback and a lost card: tools/gpu-parity-last.mjs; --last-shots DIR
//   node tools/gpu-parity.mjs giantair       a gas giant's air and its lightning on the card (descending into Mavis 1102's air, high over its haze, deep in the cloud at the aerostat, a flash, a crawler bolt, a hull in the cloud, looking up and out, dusk) against the processor's and stage 5c's frame, syncs and readbacks counted: tools/gpu-parity-giantair.mjs; --giantair-shots DIR
//   node tools/gpu-parity.mjs ocean          the water worlds only (any shot named for one: menuEarth, earthFar, damianBlackwater, generatedWater, ...)
//   node tools/gpu-parity.mjs --ocean-scales 1,2   the water worlds' scales (1)
//   node tools/gpu-parity.mjs --ocean-shots DIR    the water worlds' pictures for docs/gpu-water (cpu-earth-tsiolkovsky_1x.png, gpu-..._3x.png, ...)
//   node tools/gpu-parity.mjs --turning DIR       the view turning near a feeding hole: cpu-turning-before, cpu-turning, gpu-turning
//
// The black holes (the card's pass, gpu-hole.js) are compared in the same page: the processor as ideal as it goes (every cell a
// pixel, every row a frame) against the card emulating that grid ('port': the shader itself), against the card tracing every
// pixel's own ray ('pixel': the grid's half-pixel blur is the difference), and the processor as the game flies it (cells of
// two or three pixels, a few rows a frame) against the card ('flight'); the match is the share of the card's box within 2, 8 and
// 24 levels (of 255), the mean error, and the share within 8 once both are blurred 3 x 3.
//
// Prints a table and the four checks; exits 1 when anything is out of tolerance. The table: the run (its entries, its
// box's share of the screen, and its route: 'card' where the card's cost sends it there, 'cpu' where the processor
// keeps it, a run too small to be worth the trip); the comparison (every run sent to the card for it, whatever its
// route); and the times, medians in ms: the run on the processor and on the card, the worlds and the whole frame each
// way as the game draws them (by the route). A run routed to the card must be no slower there. Playwright from
// $PLAYWRIGHT or /opt/node-tools/node_modules/playwright: without it, it says 'skipped' and exits 0 (the Node tests
// never need it).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const scales = opt('--scales', '1,2,3').split(',').map(Number), reps = +opt('--reps', 5), shotsDir = opt('--shots', null);
const zAsk = opt('--z', null); // (--z bytes: the shared frame holds depth as RGBA8 bytes, not floats: frame.js)
const valued = new Set(['--ball-shots', '--ball-scales', '--ball-times', '--ground-shots', '--ground-scales', '--ground-times', '--coast-shots', '--coast-scales', '--coast-times', '--fx-shots', '--fx-scales', '--fx-times', '--sea-shots', '--sea-scales', '--sea-times', '--frame-shots', '--frame-scales', '--z', '--scales', '--reps', '--shots', '--hole-scales', '--hole-modes', '--hole-shots', '--turning', '--giant-scales', '--giant-shots', '--ring-scales', '--ring-shots', '--model-shots', '--ocean-scales', '--ocean-shots', '--race-shots', '--race-scales', '--leftover-shots', '--giantair-shots', '--overlay-shots', '--last-shots']);
const ringScales = opt('--ring-scales', '1').split(',').map(Number), ringShotsDir = opt('--ring-shots', null);
const oceanScales = opt('--ocean-scales', '1').split(',').map(Number), oceanShotsDir = opt('--ocean-shots', null);
const giantScales = opt('--giant-scales', '1').split(',').map(Number), giantShotsDir = opt('--giant-shots', null);
const holeScales = opt('--hole-scales', '1').split(',').map(Number), holeModes = opt('--hole-modes', 'port,pixel,flight').split(','), holeShotsDir = opt('--hole-shots', null), turningDir = opt('--turning', null);
const want = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
// (the models' parity, tools/gpu-parity-models.mjs: `models`, or the names of its shots; `models` alone leaves the worlds and the holes out)
const modelsShotsDir = opt('--model-shots', null), modelsAsked = want.includes('models'), MODEL_SHOTS = ['stationapproach', 'hangar', 'menucombat', 'rockfield', 'dogfight', 'rover', 'charonapproach', 'charonside', 'racercanopy', 'racercanopyclose'];
const frameAsked = want.includes('frame'), frameShotsDir = opt('--frame-shots', null), frameScales = opt('--frame-scales', '1,2').split(',').map(Number); // (the whole frame's parity, tools/gpu-parity-frame.mjs)
// (the races' track on the card, tools/gpu-parity-races.mjs: `races`, or the names of its scenes; `races` alone leaves the worlds, the holes and the models out)
const racesAsked = want.includes('races'), RACE_SHOTS = ['tubefloor', 'tubecorkscrew', 'builtraceway', 'builtnight', 'groundcircuit', 'waterrace'], raceShotsDir = opt('--race-shots', null), raceScales = opt('--race-scales', '1,2').split(',').map(Number);
const racesRun = !want.length || racesAsked || want.some((w) => RACE_SHOTS.some((n) => n.includes(w.toLowerCase())));
// (the near sea on the card, tools/gpu-parity-sea.mjs: `sea`, or the names of its scenes; `sea` alone leaves the worlds, the holes, the models and the races out)
const seaAsked = want.includes('sea'), SEA_SHOTS = ['seaday', 'seahandoff', 'seaclouds', 'seaglint', 'seastation', 'searace', 'seanight', 'seacoast'], seaShotsDir = opt('--sea-shots', null), seaTimesFile = opt('--sea-times', null), seaScales = opt('--sea-scales', '1,2').split(',').map(Number);
// (the coasts, tools/gpu-parity-coast.mjs: `coast`, or the names of its scenes; `coast` alone leaves everything else out, the sea's and the ground's own coast scenes too)
const coastAsked = want.includes('coast'), COAST_SHOTS = ['coastrivers', 'coastbeach', 'coastreef', 'coaststation', 'coastcorner', 'coastseam', 'stormair', 'stormsea', 'stormnight'], coastShotsDir = opt('--coast-shots', null), coastTimesFile = opt('--coast-times', null), coastScales = opt('--coast-scales', '1,2').split(',').map(Number);
const coastRun = !want.length || coastAsked || want.some((w) => COAST_SHOTS.some((n) => n.includes(w.toLowerCase())));
const seaRun = !coastAsked && (!want.length || seaAsked || want.some((w) => SEA_SHOTS.some((n) => n.includes(w.toLowerCase()))));
// (the near ground on the card, tools/gpu-parity-ground.mjs: `ground`, or the names of its scenes; `ground` alone leaves the worlds, the holes, the models, the races and the sea out)
const groundAsked = want.includes('ground'), GROUND_SHOTS = ['groundrace', 'groundsunset', 'groundplants', 'grounddomes', 'groundrover', 'groundnight', 'groundhandoff', 'groundcoast'], groundShotsDir = opt('--ground-shots', null), groundTimesFile = opt('--ground-times', null), groundScales = opt('--ground-scales', '1,2').split(',').map(Number);
const groundRun = !coastAsked && (!want.length || groundAsked || want.some((w) => GROUND_SHOTS.some((n) => n.includes(w.toLowerCase()))));
// (a race's effects on the card, tools/gpu-parity-fx.mjs: `fx`, or the names of its scenes; `fx` alone leaves the worlds, the holes, the models, the races, the sea and the ground out)
const fxAsked = want.includes('fx'), FX_SHOTS = ['fxday', 'fxwater', 'fxnight', 'fxclouds', 'fxbuilt'], fxShotsDir = opt('--fx-shots', null), fxTimesFile = opt('--fx-times', null), fxScales = opt('--fx-scales', '1,2').split(',').map(Number);
const fxRun = !want.length || fxAsked || want.some((w) => FX_SHOTS.some((n) => n.includes(w.toLowerCase())));
// (the flight frame's leftovers on the card, tools/gpu-parity-leftovers.mjs: `leftovers`, or the names of its scenes; `leftovers` alone leaves the rest out)
// (the near world's ball on the card, tools/gpu-parity-ball.mjs: `ball`, or the names of its scenes; `ball` alone leaves the rest out)
const ballAsked = want.includes('ball'), BALL_SHOTS = ['ballrace', 'ballterminator', 'ball50', 'ball266', 'ballseam', 'ballmoon', 'ballstorm'], ballShotsDir = opt('--ball-shots', null), ballTimesFile = opt('--ball-times', null), ballScales = opt('--ball-scales', '1,2').split(',').map(Number);
const ballRun = !want.length || ballAsked || want.some((w) => BALL_SHOTS.some((n) => n.includes(w.toLowerCase())));
const leftoversAsked = want.includes('leftovers'), LEFTOVER_SHOTS = ['beltbelt', 'beltrocks', 'lightsstation', 'lightsstorm', 'jetspulsar', 'creatures', 'creaturesfaded', 'gravityDrive'], leftoverShotsDir = opt('--leftover-shots', null);
// (the flight frame's remaining overlays on the card, tools/gpu-parity-overlays.mjs: `overlays`, or the names of its scenes; GPU stage 5e)
const overlaysAsked = want.includes('overlays'), OVERLAY_SHOTS = ['ovstreaks', 'ovcreatures', 'ovhalos', 'ovbeams', 'ovglare', 'ovorbits'], overlayShotsDir = opt('--overlay-shots', null);
// (the flight frame's last processor-drawn parts on the card, tools/gpu-parity-last.mjs: `last`, or the names of its scenes; GPU stage 5g)
const lastAsked = want.includes('last'), LAST_SHOTS = ['lastboom', 'lastlens', 'lastspecks', 'lastherd', 'lastracer', 'lastorb', 'lastsaucer', 'lastkestrel', 'laststruts', 'lastvisor', 'lastrover'], lastShotsDir = opt('--last-shots', null);
const lastRun = !want.length || lastAsked || want.some((w) => LAST_SHOTS.some((n) => n.includes(w.toLowerCase())));
const overlaysRun = !want.length || overlaysAsked || want.some((w) => OVERLAY_SHOTS.some((n) => n.includes(w.toLowerCase())));
const leftoversRun = !want.length || leftoversAsked || want.some((w) => LEFTOVER_SHOTS.some((n) => n.includes(w.toLowerCase())));
// (a giant's air and its lightning on the card, tools/gpu-parity-giantair.mjs: `giantair`, or the names of its scenes; `giantair` alone leaves the rest out)
const giantairAsked = want.includes('giantair'), GIANTAIR_SHOTS = ['airdescent', 'airhigh', 'airdeep', 'airflash', 'aircrawl', 'airinside', 'airship', 'airhull', 'airhullflash', 'airhulldeep', 'airup', 'airdusk'], giantairShotsDir = opt('--giantair-shots', null);
const giantairRun = !want.length || giantairAsked || want.some((w) => GIANTAIR_SHOTS.some((n) => n.includes(w.toLowerCase())));
const modelsRun = !want.length || modelsAsked || want.some((w) => MODEL_SHOTS.some((n) => n.includes(w.toLowerCase())));

let chromium;
try {
  const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs';
  ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at));
} catch {
  console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)');
  process.exit(0);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
/** The repository, served as the game is (the page imports the game's own modules). */
function serve() {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(buf);
    });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, base: `http://127.0.0.1:${srv.address().port}` })));
}

/** Count every WebGL2 context asked for (window.__gl2), and with block, refuse them all (canvas and OffscreenCanvas). */
const counting = (block) => `(() => {
  window.__gl2 = 0;
  for (const C of [globalThis.HTMLCanvasElement, globalThis.OffscreenCanvas]) {
    if (!C) continue;
    const get = C.prototype.getContext;
    C.prototype.getContext = function (kind, ...a) { if (kind === 'webgl2') { window.__gl2++; if (${block}) return null; } return get.call(this, kind, ...a); };
  }
})();`;

const { srv, base } = await serve();
// the card: SwiftShader, pinned (a machine with a real card would use it otherwise); or Mesa's lavapipe through ANGLE's
// Vulkan, where its driver is installed
let launch = { headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };
if (args.includes('--lavapipe')) {
  const icd = ['/usr/share/vulkan/icd.d', '/etc/vulkan/icd.d', '/usr/local/share/vulkan/icd.d'].flatMap((d) => { try { return fs.readdirSync(d).filter((f) => /^lvp_icd/.test(f)).map((f) => path.join(d, f)); } catch { return []; } })[0];
  if (!icd) { console.log('skipped: no lavapipe here (no lvp_icd*.json in the Vulkan driver folders)'); process.exit(0); }
  launch = { headless: true, args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--use-vulkan=native'], env: { ...process.env, VK_ICD_FILENAMES: icd } };
}
const browser = await chromium.launch(launch);
const errors = [];
async function page(url, init = null) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${url}: ${e.message}`));
  // (the game page asks for an optional Blender-made tube track, assets/racing/tube/track.json, which the game does not ship: src/main.js falls back to the generated tracks on a 404, and the
  // browser logs the 404 as a console error: that one, by its address, is the page working as it should, not a page error)
  p.on('console', (m) => { if (m.type() === 'error' && !/\/assets\/racing\/tube\/track\.json$/.test(m.location().url || '')) errors.push(`${url}: ${m.text()}`); });
  // (?flora=0: the parity is the processor's plants against the card's; the flora is the card's alone, gpu-flora.js)
  await p.goto(`${base}${url}${url.includes('?') ? '&' : '?'}flora=0`);
  return p;
}
const ready = (p) => p.waitForFunction(() => window.parityReady, null, { timeout: 120000 });

/** A picture on the page (a canvas by id) alone at the top left corner, screenshot at its own size, a pixel of it a pixel of the file. */
async function shotOf(p, id, file) {
  const { w, h } = await p.evaluate((id) => window.parityHoles.showAlone(id), id);
  await p.screenshot({ path: file, clip: { x: 0, y: 0, width: w, height: h } });
}
let failed = false;
const fmt = (x, d = 1) => (x == null ? '-' : x.toFixed(d));
try {
  // ── parity ──
  const p = await page(`/dev/gpu-parity.html${zAsk ? `?gpuz=${zAsk}` : ''}`);
  await ready(p);
  const names = await p.evaluate(() => window.parity.SHOTS);
  const only = (modelsAsked || frameAsked || racesAsked || coastAsked || groundAsked || fxAsked || leftoversAsked || giantairAsked || ballAsked || overlaysAsked || lastAsked) ? [] : want.length ? names.filter((n) => want.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  const out = await p.evaluate((o) => window.parity.run(o), { scales, reps, only });
  console.log(`card: ${out.renderer || '-'} (${out.decision.path}${out.decision.softwareGpu ? ', a software one' : ''})`);
  if (out.decision.path !== 'gpu') { console.log(`no GPU here: ${out.decision.reason}`); failed = true; }
  const cols = ['shot', 's', 'run', 'box%', 'route', 'same%', 'max', '>2%', '>8%', 'covXor', 'zRel', 'glare', 'run cpu', 'run gpu', 'worlds cpu', 'worlds gpu', 'frame cpu', 'frame gpu'];
  const rows = out.results.map((r) => {
    const c = r.cmp, m = r.ms;
    return [r.shot, `${r.s}`, r.run ? `${r.run.n}${r.run.ok ? '' : '!'}` : '-', r.run ? fmt(r.run.pct) : '-', r.run ? (r.run.sent ? 'card' : 'cpu') : '-', fmt(c.eqPct, 3), `${c.max}`, fmt(c.over2Pct, 3), fmt(c.over8Pct, 3), `${c.covXor}`, c.zRel ? c.zRel.toExponential(1) : '0', c.glare ? (c.glare.seen ? 'seen' : 'hidden') : '-', fmt(m.cpuRun), fmt(m.gpRun), fmt(m.swWorlds), fmt(m.gpWorlds), fmt(m.swFrame), fmt(m.gpFrame)];
  });
  const wid = cols.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) => r.map((v, i) => (i === 0 ? v.padEnd(wid[i]) : v.padStart(wid[i]))).join('  ');
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  for (const r of out.results) {
    const bad = r.verdicts.filter(([, ok]) => !ok).map(([n]) => n);
    // (a run the card's cost sends there should be no slower there than on the processor; one it keeps here may be)
    if (r.run && r.run.sent && r.ms.gpRun != null && r.ms.cpuRun != null && r.ms.gpRun > r.ms.cpuRun) bad.push(`sent to the card, and slower there than on the processor (${fmt(r.ms.gpRun)} > ${fmt(r.ms.cpuRun)} ms)`);
    if (r.run && !r.run.ok) bad.push('the run failed on the card');
    if (bad.length) { failed = true; console.log(`FAIL ${r.shot} ${r.s}x: ${bad.join('; ')}`); }
  }
  const planned = out.results.filter((r) => r.run), sent = planned.filter((r) => r.run.sent);
  console.log(`${out.results.length} shots and scales: ${planned.length} with a run (each drawn on the card for the comparison: ${planned.filter((r) => r.run.ok).length} went through), ${sent.length} routed to the card by its cost, ${planned.length - sent.length} kept on the processor`);
  if (shotsDir) {
    fs.mkdirSync(shotsDir, { recursive: true });
    for (const n of only || names) for (const s of [1, 2]) {
      const id = await p.evaluate(([n, s]) => window.parity.pair(n, s), [n, s]);
      await p.locator(`#${id}`).screenshot({ path: path.join(shotsDir, `${n}-${s}x.png`) });
    }
    console.log(`pictures in ${shotsDir}`);
  }

  // ── the black holes ──
  const holeNames = await p.evaluate(() => window.parityHoles.SHOTS);
  const holeOnly = (modelsAsked || frameAsked || racesAsked) ? [] : want.length ? holeNames.filter((n) => want.some((w) => n.toLowerCase().includes(w.toLowerCase()))) : null;
  if (!want.length || holeOnly.length) {
    const H = await p.evaluate((o) => window.parityHoles.holes(o), { scales: holeScales, modes: holeModes, reps: Math.min(reps, 3), only: holeOnly });
    console.log(`\nblack holes on the card: ${H.hole ? 'built' : 'NOT BUILT (the processor draws them)'}`);
    if (!H.hole) failed = true;
    const hc = ['shot', 's', 'comparison', 'box%', '<=2%', '<=8%', '<=24%', 'mae', 'blur<=8%', 'outside', 'covXor', 'zRel', 'cpu ms', 'gpu ms', 'pass ms'];
    const hr = H.results.map((r) => { const c = r.cmp; return [r.shot, `${r.s}`, r.mode, c ? fmt(c.boxPct) : '-', c ? fmt(c.le2, 2) : '-', c ? fmt(c.le8, 2) : '-', c ? fmt(c.le24, 2) : '-', c ? fmt(c.mae, 2) : '-', c ? fmt(c.blur8, 2) : '-', c ? `${c.outside}` : '-', c ? `${c.covXor}` : '-', c ? (c.zRel ? c.zRel.toExponential(1) : '0') : '-', fmt(r.ms.sw), fmt(r.ms.gp), fmt(r.ms.pass)]; });
    const hw = hc.map((h, i) => Math.max(h.length, ...hr.map((r) => r[i].length)));
    const hl = (r) => r.map((v, i) => (i < 3 ? v.padEnd(hw[i]) : v.padStart(hw[i]))).join('  ');
    console.log(hl(hc)); for (const r of hr) console.log(hl(r));
    for (const r of H.results) {
      const bad = [], c = r.cmp;
      if (!r.ok || !c) bad.push('the card drew nothing');
      else {
        if (c.outside) bad.push(`${c.outside} pixels changed outside the pass's box`);
        if (c.covXor) bad.push(`coverage differs at ${c.covXor} pixels`);
        if (!(c.zRel <= 1e-3)) bad.push(`depth ${c.zRel}`);
        if (r.mode === 'port' && !(c.le8 >= 99.9 && c.le2 >= 99.5)) bad.push(`the port is ${fmt(c.le2, 2)}% within 2 and ${fmt(c.le8, 2)}% within 8, under 99.5 and 99.9`);
        if (r.mode === 'pixel' && !(c.blur8 >= 90)) bad.push(`blurred 3x3 only ${fmt(c.blur8, 2)}% within 8, under 90`);
      }
      if (bad.length) { failed = true; console.log(`FAIL ${r.shot} ${r.s}x ${r.mode}: ${bad.join('; ')}`); }
    }
    if (holeShotsDir) {
      fs.mkdirSync(holeShotsDir, { recursive: true });
      const docName = { holeFeedingFace: 'gpu-feeding-face', holeFeedingEdge: 'gpu-feeding-edge', holeFeedingTilted: 'gpu-feeding-tilted', holeSgrA: 'gpu-sgra-observed', holeLone: 'gpu-lone-lens', holeBehindPlanet: 'gpu-feeding-behind-planet' };
      for (const n of holeOnly || holeNames) for (const k of [1, 3]) {
        const id = await p.evaluate(([n, k]) => window.parityHoles.holePicture(n, 1, 'gp', 'pixel', k), [n, k]);
        await shotOf(p, id, path.join(holeShotsDir, `${docName[n] || n}_${k}x.png`));
      }
      for (const n of holeOnly || holeNames) {
        const id = await p.evaluate((n) => window.parityHoles.holePair(n, 1, 'port', 2), n);
        await p.locator(`#${id}`).screenshot({ path: path.join(holeShotsDir, `parity-${(docName[n] || n).replace(/^gpu-/, '')}.png`) });
      }
      console.log(`hole pictures in ${holeShotsDir}`);
    }
    if (turningDir) {
      fs.mkdirSync(turningDir, { recursive: true });
      for (const k of [1, 3]) {
        const T = await p.evaluate((k) => window.parityHoles.turning({ k, frames: 16, yaw: 0.012, pitch: 0.004, roll: 0.03 }), k);
        if (k === 1) {
          const f = (x) => (x == null ? '-' : x.toFixed(2));
          console.log('the view turning (16 frames, rolling 0.03 rad a frame, yawing 0.012, pitching 0.004), the last frame against the one-pixel grid traced afresh:');
          for (const [n, label] of [['sw', 'processor, rows staggered, as it was'], ['fix', 'processor, the grid kept in its axes and read turned'], ['gp', 'card']]) console.log(`  ${label.padEnd(52)} mean error ${f(T.out[n].mae)} levels, ${f(T.out[n].over24)}% of pixels over 24 off, grid ${T.out[n].gasMode || '-'}`);
        }
        const suffix = k === 1 ? '' : '_3x';
        for (const [n, file] of [['sw', 'cpu-turning-before'], ['fix', 'cpu-turning'], ['gp', 'gpu-turning']]) await shotOf(p, T.ids[n], path.join(turningDir, `${file}${suffix}.png`));
      }
      console.log(`turning pictures in ${turningDir}`);
    }
  }
  // ── the gas giants ──
  const giantNames = await p.evaluate(() => window.parityGiants.SHOTS);
  const giantOnly = want.length ? giantNames.filter((n) => want.some((w) => n.toLowerCase().includes(w.toLowerCase()) || 'giant'.includes(w.toLowerCase()))) : null;
  if (!want.length || giantOnly.length) {
    const Gs = await p.evaluate((o) => window.parityGiants.giants(o), { scales: giantScales, reps: Math.min(reps, 3), only: giantOnly });
    console.log(`\ngas giants on the card: ${Gs.giant ? 'built' : 'NOT BUILT (the processor draws them)'}  (a software card's times: the processor standing in for one, no guide to a real card's)`);
    if (!Gs.giant) failed = true;
    const gc = ['shot', 's', 'rings', 'comparison', 'box%', '<=2%', '<=8%', '<=24%', 'mae', 'blur8%', 'outside', 'covXor', 'zRel', 'cpu ms', 'ref ms', 'gpu ms', 'pass ms'];
    const gr = [];
    for (const r of Gs.results) for (const m of ['ref', 'flight']) { const c = r.cmp[m]; gr.push([r.shot, `${r.s}`, r.ring ? 'cpu' : '-', m, c ? fmt(c.boxPct) : '-', c ? fmt(c.le2, 2) : '-', c ? fmt(c.le8, 2) : '-', c ? fmt(c.le24, 2) : '-', c ? fmt(c.mae, 2) : '-', c ? fmt(c.blur8, 2) : '-', c ? `${c.outside}` : '-', c ? `${c.covXor}` : '-', c ? (c.zRel ? c.zRel.toExponential(1) : '0') : '-', fmt(r.ms.cpu), fmt(r.ms.ref), fmt(r.ms.gpu), fmt(r.ms.pass)]); }
    const gw = gc.map((h, i) => Math.max(h.length, ...gr.map((r) => r[i].length)));
    const gl = (r) => r.map((v, i) => (i < 4 ? v.padEnd(gw[i]) : v.padStart(gw[i]))).join('  ');
    console.log(gl(gc)); for (const r of gr) console.log(gl(r));
    console.log('  ref: the processor with the face worked out at every pixel (as the card does) against the card; flight: the processor as the game flies it (a point every 4 pixels, 2x2 blocks at 2x) against the card.');
    for (const r of Gs.results) {
      const bad = [], ref = r.cmp.ref, fl = r.cmp.flight;
      if (!r.ok || !ref) bad.push('the card drew nothing');
      else {
        if (ref.outside) bad.push(`${ref.outside} pixels changed outside the pass's box`);
        if (ref.covXor) bad.push(`coverage differs at ${ref.covXor} pixels`);
        if (!(ref.zRel <= 1e-3)) bad.push(`depth ${ref.zRel}`);
        if (!(ref.le8 >= 97 && ref.le24 >= 99.8 && ref.mae <= 1)) bad.push(`against the every-pixel processor ${fmt(ref.le8, 2)}% within 8 (97), ${fmt(ref.le24, 2)}% within 24 (99.8), mean error ${fmt(ref.mae, 2)} (1)`);
        if (!(fl.le24 >= 95)) bad.push(`against the processor as flown only ${fmt(fl.le24, 2)}% within 24 (95)`);
      }
      if (bad.length) { failed = true; console.log(`FAIL ${r.shot} ${r.s}x: ${bad.join('; ')}`); }
    }
    if (giantShotsDir) {
      fs.mkdirSync(giantShotsDir, { recursive: true });
      const docName = { jupiterClose: 'jupiter-close', generated: 'generated-giant' };
      for (const n of (giantOnly || giantNames).filter((x) => docName[x])) for (const [mode, label] of [['cpu', 'cpu'], ['gpu', 'gpu']]) for (const k of [1, 3]) {
        const id = await p.evaluate(([n, m, k]) => window.parityGiants.giantPicture(n, 1, m, k), [n, mode, k]);
        await shotOf(p, id, path.join(giantShotsDir, `${label}-${docName[n]}_${k}x.png`));
      }
      console.log(`giant pictures in ${giantShotsDir}`);
    }
  }
  // ── the rings ──
  const ringNames = await p.evaluate(() => window.parityRings.SHOTS);
  const ringOnly = want.length ? ringNames.filter((n) => want.some((w) => n.toLowerCase().includes(w.toLowerCase()) || 'rings'.includes(w.toLowerCase()))) : null;
  if (!want.length || ringOnly.length) {
    const Rs = await p.evaluate((o) => window.parityRings.rings(o), { scales: ringScales, reps: Math.min(reps, 3), only: ringOnly });
    console.log(`\nringed worlds on the card: ${Rs.rings ? 'ring pass built' : 'NOT BUILT (the processor draws the rings)'}  (a software card's times: the processor standing in for one, no guide to a real card's)`);
    if (!Rs.rings) failed = true;
    const rc = ['shot', 's', 'box%', 'trips', 'ring px', 'vs', 'all<=8%', 'ring<=2%', 'ring<=8%', 'ring<=24%', 'ring mae', 'ring covXor', 'zRel', 'outside', 'cpu ms', 'gpu ms', 'pass ms'];
    const rr = [];
    for (const r of Rs.results) for (const [m, all, ring] of [['cpu', r.cmp.cpu, r.cmp.cpuRings], ['ball', r.cmp.ball, r.cmp.ballRings]]) rr.push([r.shot, `${r.s}`, all ? fmt(all.boxPct) : '-', `${r.trips}`, ring ? `${ring.n}` : '-', m === 'cpu' ? 'cpu' : 'gball', all ? fmt(all.le8, 2) : '-', ring ? fmt(ring.le2, 2) : '-', ring ? fmt(ring.le8, 2) : '-', ring ? fmt(ring.le24, 2) : '-', ring ? fmt(ring.mae, 2) : '-', m === 'cpu' ? `${r.cmp.ringCovXor ?? '-'}` : '', all ? (all.zRel ? all.zRel.toExponential(1) : '0') : '-', all ? `${all.outside}` : '-', m === 'cpu' ? fmt(r.ms.cpu) : fmt(r.ms.ball), m === 'cpu' ? fmt(r.ms.gpu) : '', m === 'cpu' ? fmt(r.ms.pass) : '']);
    const rw = rc.map((h, i) => Math.max(h.length, ...rr.map((r) => r[i].length)));
    const rl = (r) => r.map((v, i) => (i < 1 || i === 5 ? v.padEnd(rw[i]) : v.padStart(rw[i]))).join('  ');
    console.log(rl(rc)); for (const r of rr) console.log(rl(r));
    console.log('  cpu: the processor (a giant\'s face at every pixel) against the card, ball and rings on it; gball: the card\'s ball with the processor\'s rings (the stage before this one) against the card with both: the rings\' own difference. ring: the pixels the rings change on the processor.');
    for (const r of Rs.results) {
      const bad = [], c = r.cmp;
      if (!r.ok || !c.cpu) bad.push('the card drew nothing');
      else {
        if (c.cpu.outside) bad.push(`${c.cpu.outside} pixels changed outside the pass's box`);
        if (!(c.cpu.zRel <= 1e-3)) bad.push(`depth ${c.cpu.zRel}`);
        if (r.ringPasses < 1) bad.push('no ring pass went through on the card');
        if (r.trips > 1) bad.push(`${r.trips} read-backs for one ringed world`);
        const g = c.ballRings;
        if (g && g.n && !(g.le8 >= 99 && g.mae <= 0.5)) bad.push(`the rings alone (against the card's ball with the processor's rings) ${fmt(g.le8, 2)}% within 8 (99), mean error ${fmt(g.mae, 2)} (0.5)`);
        const k = c.cpuRings;
        if (k && k.n && !(k.le24 >= 97)) bad.push(`against the processor ${fmt(k.le24, 2)}% of the ring's pixels within 24 (97)`);
      }
      if (bad.length) { failed = true; console.log(`FAIL ${r.shot} ${r.s}x: ${bad.join('; ')}`); }
    }
    const tw = await p.evaluate(() => window.parityRings.ringTwice('saturnLit')), tr = await p.evaluate(() => window.parityRings.ringTwice('haumeaRing'));
    console.log(`${tw.same && tr.same ? 'ok  ' : 'FAIL'} the same frame on the card twice (another shot drawn between): the same bytes and depths (Saturn ${tw.same}, Haumea ${tr.same})`);
    failed ||= !(tw.same && tr.same);
    if (ringShotsDir) {
      fs.mkdirSync(ringShotsDir, { recursive: true });
      const docName = { saturnLit: 'saturn-lit', saturnUnlit: 'saturn-unlit', saturnBehind: 'saturn-forward-scatter', jupiterBehind: 'jupiter-ring-backlit', jupiterRing: 'jupiter-ring', haumeaRing: 'rocky-ringed', saturnShadow: 'saturn-shadow' };
      for (const n of (ringOnly || ringNames).filter((x) => docName[x])) for (const mode of ['cpu', 'gpu']) for (const k of [1, 3]) {
        const id = await p.evaluate(([n, m, k]) => window.parityRings.ringPicture(n, 1, m, k), [n, mode, k]);
        await shotOf(p, id, path.join(ringShotsDir, `${mode}-${docName[n]}_${k}x.png`));
      }
      console.log(`ring pictures in ${ringShotsDir}`);
    }
  }
  // ── the models ──
  if (!want.length || frameAsked) {
    const { runFrame } = await import('./gpu-parity-frame.mjs');
    failed = (await runFrame({ browser, base, page, ready, want, reps: Math.min(reps, 3), shotsDir: frameShotsDir, scales: frameScales, zAsk })) || failed;
  }
  if (leftoversRun) {
    const { runLeftovers } = await import('./gpu-parity-leftovers.mjs');
    failed = (await runLeftovers({ browser, base, page, want, scales: frameScales, reps: Math.min(reps, 3), shotsDir: leftoverShotsDir })) || failed;
  }
  if (overlaysRun) {
    const { runOverlays } = await import('./gpu-parity-overlays.mjs');
    failed = (await runOverlays({ browser, base, page, want, scales: frameScales, reps: Math.min(reps, 3), shotsDir: overlayShotsDir })) || failed;
  }
  if (lastRun) {
    const { runLast } = await import('./gpu-parity-last.mjs');
    failed = (await runLast({ browser, base, page, want, scales: frameScales, reps: Math.min(reps, 3), shotsDir: lastShotsDir })) || failed;
  }
  if (giantairRun) {
    const { runGiantAir } = await import('./gpu-parity-giantair.mjs');
    failed = (await runGiantAir({ browser, base, page, want, scales: frameScales, reps: Math.min(reps, 2), shotsDir: giantairShotsDir })) || failed;
  }
  if (modelsRun) {
    const { runModels } = await import('./gpu-parity-models.mjs');
    failed = (await runModels({ browser, base, page, ready, want, scales, reps, shotsDir: modelsShotsDir, diffs: args.includes('--model-diffs') })) || failed;
  }
  if (racesRun) {
    const { runRaces } = await import('./gpu-parity-races.mjs');
    failed = (await runRaces({ browser, base, page, want, scales: raceScales, reps: Math.min(reps, 3), shotsDir: raceShotsDir })) || failed;
  }
  if (seaRun) {
    const { runSea } = await import('./gpu-parity-sea.mjs');
    failed = (await runSea({ browser, base, page, want, scales: seaScales, reps: Math.min(reps, 3), shotsDir: seaShotsDir, timesFile: seaTimesFile })) || failed;
  }
  if (coastRun) {
    const { runCoast } = await import('./gpu-parity-coast.mjs');
    failed = (await runCoast({ browser, base, page, want, scales: coastScales, reps: Math.min(reps, 3), shotsDir: coastShotsDir, timesFile: coastTimesFile })) || failed;
  }
  if (groundRun) {
    const { runGround } = await import('./gpu-parity-ground.mjs');
    failed = (await runGround({ browser, base, page, want, scales: groundScales, reps: Math.min(reps, 3), shotsDir: groundShotsDir, timesFile: groundTimesFile })) || failed;
  }
  if (ballRun) {
    const { runBall } = await import('./gpu-parity-ball.mjs');
    failed = (await runBall({ browser, base, page, want, scales: ballScales, reps: Math.min(reps, 3), shotsDir: ballShotsDir, timesFile: ballTimesFile })) || failed;
  }
  if (fxRun) {
    const { runFx } = await import('./gpu-parity-fx.mjs');
    failed = (await runFx({ browser, base, page, want, scales: fxScales, reps: Math.min(reps, 3), shotsDir: fxShotsDir, timesFile: fxTimesFile })) || failed;
  }
  // ── the water worlds (stage 3a) ──
  const oceanNames = await p.evaluate(() => window.parityOcean.SHOTS);
  const oceanOnly = want.length ? oceanNames.filter((n) => want.some((w) => n.toLowerCase().includes(w.toLowerCase()) || 'ocean'.includes(w.toLowerCase()) || 'water'.includes(w.toLowerCase()))) : null;
  if (!want.length || oceanOnly.length) {
    const O = await p.evaluate((o) => window.parityOcean.oceans(o), { scales: oceanScales, reps: Math.min(reps, 3), only: oceanOnly });
    console.log(`\nwater worlds on the card: ${O.ocean ? 'built' : 'NOT BUILT (the processor draws them)'}  (a software card's times: the processor standing in for one, no guide to a real card's)`);
    if (!O.ocean) failed = true;
    const oc = ['shot', 's', 'comparison', 'box%', 'max', '<=2%', '<=8%', '<=24%', 'mae', 'outside', 'covXor', 'zRel', 'cpu ms', 'ref ms', 'gpu ms', 'pass ms'];
    const or = [];
    for (const r of O.results) for (const m of ['ref', 'flight', 'full']) { const c = r.cmp[m]; or.push([r.shot, `${r.s}`, m, c ? fmt(c.boxPct) : '-', c ? `${c.max}` : '-', c ? fmt(c.le2, 2) : '-', c ? fmt(c.le8, 2) : '-', c ? fmt(c.le24, 2) : '-', c ? fmt(c.mae, 2) : '-', c ? `${c.outside}` : '-', c ? `${c.covXor}` : '-', c ? (c.zRel ? c.zRel.toExponential(1) : '0') : '-', fmt(r.ms.cpu), fmt(r.ms.ref), fmt(r.ms.gpu), fmt(r.ms.pass)]); }
    const ow = oc.map((h, i) => Math.max(h.length, ...or.map((r) => r[i].length)));
    const ol = (r) => r.map((v, i) => (i < 3 ? v.padEnd(ow[i]) : v.padStart(ow[i]))).join('  ');
    console.log(ol(oc)); for (const r of or) console.log(ol(r));
    console.log('  ref: the processor with the sea worked out at every pixel (as the card does) against the card; flight: the processor as the game flies it (the sea once a block of 2 x 2 cells at 1x, 4 x 4 at 2x) against the card; full: every pass on the card at once (the worlds\' runs, the giants\', the water worlds\') against ref, the whole frame. A shot with a giant (mavisStorm) has the giant\'s pass in it too: its tolerances are the giants\'.');
    for (const r of O.results) {
      const bad = [], ref = r.cmp.ref, fl = r.cmp.flight;
      if (!r.ok || !ref) bad.push('the card drew nothing');
      else {
        if (ref.outside) bad.push(`${ref.outside} pixels changed outside the pass's box`);
        if (ref.covXor) bad.push(`coverage differs at ${ref.covXor} pixels`);
        if (!(ref.zRel <= 1e-3)) bad.push(`depth ${ref.zRel}`);
        // (the water worlds' port is exact to the last level: a pixel's float32 against float64; a giant's is the giants' own)
        const tol = r.giant ? { le2: 99, le8: 99.9, le24: 99.99 } : { le2: 99.9, le8: 99.99, le24: 100 };
        if (!(ref.le2 >= tol.le2 && ref.le8 >= tol.le8 && ref.le24 >= tol.le24)) bad.push(`against the every-pixel processor ${fmt(ref.le2, 2)}% within 2 (${tol.le2}), ${fmt(ref.le8, 2)}% within 8 (${tol.le8}), ${fmt(ref.le24, 2)}% within 24 (${tol.le24})`);
        if (!(fl.le24 >= 97)) bad.push(`against the processor as flown only ${fmt(fl.le24, 2)}% within 24 (97)`);
        const fu = r.cmp.full;
        if (fu && !(fu.le8 >= 99.9 && fu.outside === 0 && fu.covXor <= 4)) bad.push(`every pass on the card at once: ${fmt(fu.le8, 3)}% of the frame within 8 (99.9), coverage differs at ${fu.covXor}`);
      }
      if (bad.length) { failed = true; console.log(`FAIL ${r.shot} ${r.s}x: ${bad.join('; ')}`); }
    }
    if (oceanShotsDir) {
      fs.mkdirSync(oceanShotsDir, { recursive: true });
      const docName = { earthFar: 'earth-far', menuEarth: 'earth-tsiolkovsky', damianBlackwater: 'blackwater-storm', generatedWater: 'generated-water-world', terminatorGlint: 'terminator-glint', menuEarthrise: 'earthrise', menuEclipse: 'earth-eclipse', mavisStorm: 'mavis-storm' };
      // (the processor as flown, and for three of them the processor with every pixel its own, which the card matches to a level: cpuref-)
      const refToo = new Set(['earthFar', 'mavisStorm', 'generatedWater']);
      for (const n of (oceanOnly || oceanNames).filter((x) => docName[x])) for (const mode of refToo.has(n) ? ['cpu', 'ref', 'gpu'] : ['cpu', 'gpu']) for (const k of [1, 3]) {
        const id = await p.evaluate(([n, m, k]) => window.parityOcean.oceanPicture(n, 1, m, k), [n, mode, k]);
        const { w, h } = await p.evaluate((id) => window.parityOcean.oceanAlone(id), id);
        await p.screenshot({ path: path.join(oceanShotsDir, `${mode === 'ref' ? 'cpuref' : mode}-${docName[n]}_${k}x.png`), clip: { x: 0, y: 0, width: w, height: h } });
      }
      console.log(`water world pictures in ${oceanShotsDir}`);
    }
  }
  // ── the ways back to the processor ──
  const lost = await p.evaluate(() => window.parity.fallback.lost());
  const lostOk = lost.decisionNext.path === 'gpu' && lost.next.identical && lost.drawRunLost === false && lost.untouched && !lost.black && lost.decisionAfterEvent.reason === 'lost' && lost.decisionRestored.path === 'gpu' && lost.runAfter && lost.runAfter.ok && lost.after.ok;
  console.log(`${lostOk ? 'ok  ' : 'FAIL'} the card lost between frames: the next frame the processor's (same as SOFTWARE: ${lost.next.identical}, black: ${lost.black}), drawRun on the lost card ${lost.drawRunLost} (raster untouched: ${lost.untouched}), then '${lost.decisionAfterEvent.reason}'; restored: ${lost.decisionRestored.path}, its run ${lost.runAfter && lost.runAfter.ok ? 'on the card' : 'not drawn'}, parity ${lost.after.ok ? 'kept' : 'LOST'} (same ${fmt(lost.after.eqPct, 3)}%, max ${lost.after.max})`);
  failed ||= !lostOk;
  const gl2 = await p.evaluate(() => window.parityGiants.giantLost());
  const glOk = gl2.onCardBefore && gl2.lostFrame.same && gl2.lostFrame.drawn && gl2.lostFrame.pass == null && gl2.lostCall === false && gl2.untouched && gl2.restored === 'gpu' && gl2.onCardAfter;
  console.log(`${glOk ? 'ok  ' : 'FAIL'} the card lost with a gas giant on it: it was on the card (${gl2.onCardBefore}), the next frame the processor's (same as before: ${gl2.lostFrame.same}, not black: ${gl2.lostFrame.drawn}, the card's pass ${gl2.lostFrame.pass}), drawGiant on the lost card ${gl2.lostCall} (raster untouched: ${gl2.untouched}); restored: ${gl2.restored}, the giant on the card again (${gl2.onCardAfter})`);
  failed ||= !glOk;
  const rl2 = await p.evaluate(() => window.parityRings.ringsLost());
  const rlOk = rl2.before.ok && rl2.before.ringPasses === 1 && rl2.lostFrame.ringPasses === 0 && rl2.lostFrame.same && rl2.after.ok && rl2.after.ringPasses === 1;
  console.log(`${rlOk ? 'ok  ' : 'FAIL'} the card lost with a ringed world on it: its rings were on the card (${rl2.before.ringPasses} pass), the next frame the processor's (same as the processor's own: ${rl2.lostFrame.same}, ring passes ${rl2.lostFrame.ringPasses}); restored, the rings on the card again (${rl2.after.ringPasses} pass)`);
  failed ||= !rlOk;
  const ol2 = await p.evaluate(() => window.parityOcean.oceanLost());
  const olOk = ol2.onCardBefore && ol2.lostFrame.same && ol2.lostFrame.drawn && ol2.lostFrame.pass == null && ol2.lostCall === false && ol2.untouched && ol2.restored === 'gpu' && ol2.onCardAfter;
  console.log(`${olOk ? 'ok  ' : 'FAIL'} the card lost with a water world on it: it was on the card (${ol2.onCardBefore}), the next frame the processor's (same as before: ${ol2.lostFrame.same}, not black: ${ol2.lostFrame.drawn}, the card's pass ${ol2.lostFrame.pass}), drawOcean on the lost card ${ol2.lostCall} (raster untouched: ${ol2.untouched}); restored: ${ol2.restored}, the world on the card again (${ol2.onCardAfter})`);
  failed ||= !olOk;
  const of2 = await p.evaluate(() => window.parityOcean.oceanFallback());
  const ofOk = of2.same && of2.run && !of2.run.ok;
  console.log(`${ofOk ? 'ok  ' : 'FAIL'} a card that fails the water world (an error): the processor draws it the same frame, picture and depth SOFTWARE's exactly: ${of2.same}`);
  failed ||= !ofOk;
  const hl = await p.evaluate(() => window.parity.fallback.holeLost());
  const hlOk = hl.onCardBefore && hl.next.identical && hl.next.pass == null && hl.decisionRestored.path === 'gpu' && hl.onCardAfter;
  console.log(`${hlOk ? 'ok  ' : 'FAIL'} the card lost with a black hole on it: the hole was on the card (${hl.onCardBefore}), the next frame the processor's (same as SOFTWARE: ${hl.next.identical}, the card drew it: ${hl.next.pass != null}); restored: ${hl.decisionRestored.path}, the hole on the card again (${hl.onCardAfter})`);
  failed ||= !hlOk;
  await p.context().close();

  const nw = await page('/dev/gpu-parity.html', counting(true));
  await ready(nw);
  const no = await nw.evaluate(() => window.parity.fallback.noWebgl2());
  const noOk = no.decision.path === 'software' && no.decision.reason === 'no-webgl2' && !no.made && no.asked.identical && no.forced.identical && no.hole.identical && no.hole.pass == null;
  console.log(`${noOk ? 'ok  ' : 'FAIL'} no WebGL2: ${no.decision.path} / ${no.decision.reason}, a card made: ${no.made}, frames as SOFTWARE's: ${no.asked.identical} (and with the GPU forced on: ${no.forced.identical}; a black hole too: ${no.hole.identical})`);
  failed ||= !noOk;
  await nw.context().close();

  const pu = await page('/dev/gpu-parity.html?renderer=software', counting(false));
  await ready(pu);
  const url = await pu.evaluate(() => ({ ...window.parity.fallback.url(), contexts: window.__gl2 }));
  const urlOk = url.decision.path === 'software' && url.decision.reason === 'url' && !url.made && url.contexts === 0 && url.frames.identical && url.hole.identical;
  console.log(`${urlOk ? 'ok  ' : 'FAIL'} ?renderer=software with the row on GPU: ${url.decision.path} / ${url.decision.reason}, WebGL2 contexts made: ${url.contexts}, frames as SOFTWARE's: ${url.frames.identical}`);
  failed ||= !urlOk;
  await pu.context().close();

  const ps = await page('/dev/gpu-parity.html', counting(false));
  await ready(ps);
  const sw = await ps.evaluate(() => window.parity.fallback.software());
  await ps.context().close();
  // and the game itself, a new player's (SOFTWARE): booted and drawing, never a WebGL2 context
  const g = await page('/', counting(false));
  await g.waitForFunction(() => window.terrarium && window.terrarium.renderer && window.terrarium.renderer.pilot, null, { timeout: 60000 });
  await g.waitForTimeout(3000);
  const game = await g.evaluate(async () => { const G = await import('/src/render/graphics.js'); return { setting: G.gfx('renderer'), path: G.live.renderer.path, contexts: window.__gl2 }; });
  await g.context().close();
  const swOk = sw.decision.path === 'software' && sw.decision.reason === 'setting' && !sw.made && sw.contexts === 0 && game.setting === 'software' && game.path === 'software' && game.contexts === 0;
  console.log(`${swOk ? 'ok  ' : 'FAIL'} RENDERER on SOFTWARE: no card made (WebGL2 contexts: ${sw.contexts} in the page, ${game.contexts} in the game, a new player's setting ${game.setting})`);
  failed ||= !swOk;
} catch (e) {
  failed = true;
  console.log(`FAIL ${e.stack || e}`);
} finally {
  await browser.close();
  srv.close();
}
if (errors.length) { console.log(`page errors:\n  ${errors.slice(0, 12).join('\n  ')}`); failed = true; }
console.log(failed ? 'FAILED' : 'passed');
process.exit(failed ? 1 : 0);
