// The Redline Burn, scripted in the real game (index.html in headless Chromium: SwiftShader here, the machine's own card with --realgpu):
// the survey ship dives into Mavis 1102 past where its drive can hold it up, sinks, lights the Redline Burn and climbs out on the
// autopilot (scenario "escape"); a deeper dive where the margin is red, the burn held until its parts are named and damaged, then the
// emergency vent ("deep"); and a burn under the storm with the guidance failed and nobody steering, tumbling, then cut and caught
// ("tumble"). The game is held still for each picture (its clock frozen in the frame, as tools/cloud-speck-shots.mjs does) and the
// flight is stepped by the script at 30 steps a second (window.__pilot.step), so every run is the same flight; the keys are the
// game's own (R, SHIFT+R through the page's keyboard). Lit at will (2026-12-29, the owner): "atwill" climbs from the cloud tops
// (3 km over the 1-bar level) and from the NH4SH deck (33 km under it), nose up and the throttle full: the calm OPTIONAL prompt
// in the clouds, the burn lit, burning (the panel's OPTIONAL state), cut and cooling; "climb" races the climb from 30 km under
// the 1-bar level to 55 km over it, the nose held up, the boost (Tab held) alone against the burn (cut at the parts' warning heat,
// lit again once cool, the boost between), in game seconds (run.json's scenarios.climb).
//   node tools/redline-run.mjs [--realgpu] [--out docs/redline/shots] [--only escape,deep,tumble,atwill,climb] [--ship survey] [--json file]
//   -> <out>/<scenario>-<moment>.png (the picture as the page shows it, 960 x 540) and <out>/run.json (the numbers: the margin said
//      against the burn flown, fuel, heat, hull, parts, and the frame times, SwiftShader's unless --realgpu)
//   --profile [--only none] [--seconds 8] [--spots deep40,storm68,deep84] [--grids off,on] [--modes held,live] [--cpuprofile DIR] [--pshots (each leg's last picture in <out>)] [--opsites (the 2D fills' callers)] [--finish (the card made to finish at every part's edge: on SwiftShader each part's ms then holds the card work it asked for; never the game's way, and it slows the frame)]: after the scenarios
//      (none with --only none), the deep-air frame cut into its parts at each place, the navigation grid off and on (tools/redline-profile.mjs,
//      docs/deep-giant-perf/README.md): the renderer's parts (processor ms, and card ms where the card has timer queries), the game's functions'
//      self ms and calls a frame (the air samples, gusts, burn, margin, flight step, fauna, HUD, grid...); in run.json's "profile"
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const REAL = realGpu(args), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'redline', 'shots'))), SHIP = opt('--ship', 'survey');
const ONLY = opt('--only', '') ? opt('--only', '').split(',') : null, JSON_OUT = opt('--json', path.join(OUT, 'run.json'));
const PROFILE = args.includes('--profile'), PROF = PROFILE ? await import(pathToFileURL(path.join(ROOT, 'tools/redline-profile.mjs')).href) : null; // (--profile: the deep-air frame's parts)
const { loadData } = await import(pathToFileURL(path.join(ROOT, 'tools/node-data.mjs')).href);
const { mavisAt } = await import(pathToFileURL(path.join(ROOT, 'src/space/authored.js')).href);
const { MW1_SEED } = await import(pathToFileURL(path.join(ROOT, 'src/space/world.js')).href);
const MAVIS = mavisAt(MW1_SEED, loadData().space);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.wasm': 'application/wasm', '.bin': 'application/octet-stream' };
let chromium;
try { chromium = await loadChromium(); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } if (PROF && u.endsWith('.js')) buf = Buffer.from(PROF.profileTransform(u, String(buf))); res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch(launchOptions(REAL));
fs.mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => {
  try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.filmGrain', '0'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ renderer: 'gpu', renderScale: 1 })); } catch { /* fine */ }
  let s = 0x2545f491; Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
});
if (PROF) await ctx.addInitScript(PROF.profileInit);
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => { errors.push(e.message); console.log('page error:', e.message); });
p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) console.log('console:', m.text().slice(0, 400)); });
p.on('response', (r) => { if (r.status() >= 400) console.log(`missing: ${r.status()} ${r.url().replace(/^http:\/\/[^/]+/, '')}`); });

// the game held still: the clock frozen inside each frame (so the game's own loop steps the flight by nothing), the script stepping it instead
const HOLD = `
  window.__holdReady = (async () => {
    const A = await import('/src/render/app.js'), P = A.TerrariumRenderer.prototype;
    if (P.__held) return true;
    P.__held = true;
    const f0 = P.frame, pn = performance.now.bind(performance);
    P.frame = function (...a) {
      if (window.__T) window.__T.push(pn());
      if (!window.__still) return f0.apply(this, a);
      const at = window.__stillAt ?? (window.__stillAt = pn());
      performance.now = () => at;
      this.last = at / 1000;
      try { return f0.apply(this, a); } finally { performance.now = pn; }
    };
    return true;
  })();
`;

const report = { card: REAL ? 'real GPU' : 'SwiftShader (software: frame times are not the game\'s)', ship: SHIP, mavis: MAVIS, scenarios: {} };
try {
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${encodeURIComponent(MAVIS.systemId)}&renderer=gpu&gpuframe=1`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 240000 });
  await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 480000 }).catch(() => console.log('no card frame: the processor draws'));
  await p.addScriptTag({ content: HOLD });
  await p.evaluate(() => window.__holdReady);
  await p.evaluate(() => window.__pilot.takeHelm());
  await p.waitForTimeout(800);

  /** Put the ship `depth` km under Mavis 1102's 1-bar level (at lat, lon: rad), nose `pitch` deg from level, its burn state fresh. */
  const place = (o) => p.evaluate(async ([o, BODY, SHIP]) => {
    const W = await import('/src/flight/world3d.js'), C = await import('/src/flight/craft.js'), pl = window.__pilot, s = pl.session, sc = s.scene, b = sc.byId[BODY], V = W.v3, sh = s.ship;
    window.__still = true;
    if (pl.freeCam) pl.leaveFreeCam();
    sh.type = SHIP;
    Object.assign(sh, { dock: null, atSpire: null, dockSpire: null, lift: null, gear: false, mode: 'normal', throttle: o.throttle || 0, hull: 1, fuel: 1, heat: 0.2, shield: 1, redline: null, rlAsk: null, rot: [0, 0, 0], v: [0, 0, 0], faOff: false });
    s.inside = false; s.at = null; s.target = null; s.comms.length = 0; pl.dev.flying = 'ship'; s.views.ship = 'chase';
    const n = W.atLatLon(b, o.lat, o.lon), east = V.norm(V.cross([0, 0, 1], n)), pr = (o.pitch || 0) * Math.PI / 180;
    const f = V.norm(V.add(V.mul(east, Math.cos(pr)), V.mul(n, Math.sin(pr))));
    const B = C.ortho(f, V.norm(V.sub(n, V.mul(f, V.dot(n, f))))); sh.fr = { kind: 'spin', id: b.id }; sh.p = V.mul(n, b.R - o.depth); sh.f = B.f; sh.r = B.r; sh.u = B.u;
    if (o.gfail) sh.redline = { gfail: 1e6 };
    return { R: b.R, g: b.g, name: b.name };
  }, [o, MAVIS.bodyId, SHIP]);
  /** Step the flight `secs` seconds (30 a second), with an optional per-step hook (by name), then let the card draw it. Returns the state. */
  const fly = async (secs, hook = null) => {
    const st = await p.evaluate(async ([secs, hook]) => {
      const pl = window.__pilot, s = pl.session, sh = s.ship, V = (await import('/src/flight/world3d.js')).v3, b = s.scene.byId[sh.fr.id];
      window.__still = true;
      const said = [];
      // (the nose held up, 85 degrees, unless the burn's autopilot has it)
      const up = () => { if (sh.redline && sh.redline.on) return; const n = V.norm(sh.p), e = V.norm(V.cross([0, 0, 1], n)), f = V.norm(V.add(V.mul(n, 0.996), V.mul(e, 0.087))), u = V.norm(V.sub(n, V.mul(f, V.dot(n, f)))); sh.f = f; sh.u = u; sh.r = V.mul(V.cross(f, u), -1); sh.throttle = 1; };
      for (let i = 0; i < Math.round(secs * 30); i++) {
        if (hook === 'gfail' && sh.redline) sh.redline.gfail = 5;
        if (hook === 'dive') sh.throttle = 1;
        if (hook === 'up') up();
        pl.step(1 / 30);
        if (sh.msg && said[said.length - 1] !== sh.msg) said.push(sh.msg);
        if ((sh.hull ?? 1) <= 0 || pl.session.ship !== sh) break; // (destroyed: the game's own destruction follows, a new ship)
      }
      const r = sh.redline || {}, n = V.norm(sh.p);
      return { lost: (sh.hull ?? 1) <= 0 || pl.session.ship !== sh, t: s.t, alt: V.len(sh.p) - b.R, vs: V.dot(sh.v, n) * 1000, bar: sh.air ? sh.air.bar : null, hull: sh.hull, heat: sh.heat, fuel: sh.fuel, on: !!r.on, burnT: r.t || 0, cool: r.cool || 0, parts: r.parts || null, seals: r.seals ?? 1, tumble: r.tumble ? Math.hypot(...r.tumble.w) : 0, margin: r.margin ? { level: r.margin.level, t: r.margin.t, why: r.margin.why || null } : null, zone: !!(r.ctx && r.ctx.zone), said };
    }, [secs, hook]);
    await p.waitForTimeout(REAL ? 300 : 900); // (a few of the card's frames of the held moment)
    return st;
  };
  const shot = async (sc, name) => { const f = path.join(OUT, `${sc}-${name}.png`); await p.screenshot({ path: f }); console.log(`  ${path.relative(ROOT, f)}`); return path.relative(ROOT, f); };
  const key = async (k) => { await p.evaluate(() => { window.__still = true; }); await p.keyboard.press(k); };
  const log = (sc, name, st) => { console.log(`${sc}/${name}: t ${st.t.toFixed(1)} alt ${st.alt.toFixed(1)} km  vs ${st.vs.toFixed(0)} m/s  ${st.bar ? st.bar.toFixed(1) : '-'} bar  hull ${(st.hull * 100).toFixed(0)}%  heat ${(st.heat * 100).toFixed(0)}%  fuel ${(st.fuel * 100).toFixed(1)}%  burn ${st.on ? `${st.burnT.toFixed(1)} s` : 'off'}  margin ${st.margin ? `${st.margin.level} ${st.margin.t} s${st.margin.why ? ` (${st.margin.why})` : ''}` : '-'}${st.tumble ? `  tumble ${st.tumble.toFixed(2)} rad/s` : ''}  said: ${st.said.slice(-3).join(' | ')}`); };

  const want = (n) => !ONLY || ONLY.includes(n);
  if (want('escape')) {
    const S = report.scenarios.escape = { shots: [] };
    await place({ depth: 38, lat: 0.27, lon: 1.0, pitch: -55, throttle: 1 });
    let st = await fly(1.5, 'dive'); log('escape', 'dive', st); S.shots.push(await shot('escape', '1-dive'));
    // down past where the drive holds the ship (about 6 bar for the survey ship), the nose brought level, the throttle off
    for (let k = 0; k < 40 && st.alt > -66; k++) st = await fly(4, 'dive');
    await p.evaluate(() => { const sh = window.__pilot.session.ship, V = { n: (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); } }; const n = V.n(sh.p), f = V.n(sh.f.map((x, i) => x - n[i] * (sh.f[0] * n[0] + sh.f[1] * n[1] + sh.f[2] * n[2]))); sh.f = f; sh.u = n; sh.r = [f[1] * n[2] - f[2] * n[1], f[2] * n[0] - f[0] * n[2], f[0] * n[1] - f[1] * n[0]].map((x) => -x); sh.throttle = 0; });
    st = await fly(4); log('escape', 'sinking', st); S.shots.push(await shot('escape', '2-sinking'));
    S.before = { alt: st.alt, bar: st.bar, margin: st.margin };
    await key('r');
    st = await fly(1.5); log('escape', 'lit', st); S.shots.push(await shot('escape', '3-lit'));
    const f0 = st.fuel;
    st = await fly(7); log('escape', 'burning', st); S.shots.push(await shot('escape', '4-burning'));
    // the same moment from the side (the free camera 260 m off its beam, 160 m behind and 50 m above, looking at its wake): the plume's redline glow (the card's)
    await p.evaluate(async () => {
      const C = await import('/src/flight/craft.js'), V = (await import('/src/flight/world3d.js')).v3, pl = window.__pilot, s = pl.session, sh = s.ship;
      pl.enterFreeCam();
      const P = C.toWorld(s.scene, sh.fr, sh.p), f = C.dirToWorld(s.scene, sh.fr, sh.f), r = C.dirToWorld(s.scene, sh.fr, sh.r), u = C.dirToWorld(s.scene, sh.fr, sh.u);
      const eye = V.add(P, V.add(V.add(V.mul(r, 0.26), V.mul(f, -0.16)), V.mul(u, 0.05))), look = V.norm(V.sub(V.add(P, V.mul(f, -0.09)), eye));
      const rr = V.norm(V.cross(look, u)), uu = V.cross(rr, look);
      Object.assign(s.fcam, { p: eye, f: look, r: rr, u: uu, hud: false, note: null });
    });
    await p.waitForTimeout(REAL ? 300 : 900);
    S.shots.push(await shot('escape', '4b-burning-side'));
    await p.evaluate(() => window.__pilot.leaveFreeCam());
    let peak = st.heat;
    for (let k = 0; k < 30 && st.on; k++) { st = await fly(1); peak = Math.max(peak, st.heat); }
    log('escape', 'clear', st); S.shots.push(await shot('escape', '5-clear'));
    S.after = { alt: st.alt, burnS: +st.burnT.toFixed(1), fuelUsed: +(f0 - st.fuel).toFixed(4), heatPeak: +peak.toFixed(3), hull: st.hull, parts: st.parts, seals: st.seals, said: st.said };
  }
  if (want('deep')) {
    const S = report.scenarios.deep = { shots: [] };
    await place({ depth: 84, lat: -0.4, lon: 2.0, pitch: 0 }); // (away from the storm: its gusts there would tumble the burn before the parts are named)
    let st = await fly(2); log('deep', 'red', st); S.shots.push(await shot('deep', '1-red-margin'));
    S.before = { alt: st.alt, bar: st.bar, margin: st.margin };
    await key('r');
    for (let k = 0; k < 40 && !st.lost && !(st.parts && Object.values(st.parts).some((h) => h < 0.7)); k++) st = await fly(1);
    log('deep', 'damage', st); S.shots.push(await shot('deep', '2-damage'));
    await key('Shift+R');
    st = await fly(0.5); log('deep', 'vent', st); S.shots.push(await shot('deep', '3-vent'));
    S.after = { alt: st.alt, hull: st.hull, heat: st.heat, parts: st.parts, said: st.said };
  }
  if (want('tumble')) {
    const S = report.scenarios.tumble = { shots: [] };
    await place({ depth: 68, lat: 0.272, lon: 0.798, pitch: 0 }); // (under the storm's eye wall)
    await fly(1);
    await key('r');
    let st = await fly(1, 'gfail');
    for (let k = 0; k < 40 && !st.tumble; k++) st = await fly(0.5, 'gfail');
    st = await fly(1.5, 'gfail'); log('tumble', 'tumbling', st); S.shots.push(await shot('tumble', '1-tumbling'));
    S.tumbled = st.tumble > 0;
    await key('r'); // (the burn cut: the spin dies away, the autopilot catches it once slow)
    for (let k = 0; k < 30 && st.tumble; k++) st = await fly(0.5);
    log('tumble', 'caught', st); S.shots.push(await shot('tumble', '2-caught'));
    S.after = { recovered: !st.tumble, hull: st.hull, said: st.said };
  }
  if (want('atwill')) {
    const S = report.scenarios.atwill = {};
    for (const [name, depth] of [['tops', -3], ['nh4sh', 33]]) {
      const T = S[name] = { shots: [] };
      await place({ depth, lat: -0.4, lon: 2.0, pitch: 85, throttle: 1 });
      let st = await fly(3, 'up'); log(`atwill-${name}`, 'climbing', st); T.shots.push(await shot(`atwill-${name}`, '1-climbing'));
      T.before = { alt: st.alt, bar: st.bar, vs: st.vs };
      await key('r');
      st = await fly(1.5, 'up'); log(`atwill-${name}`, 'lit', st); T.shots.push(await shot(`atwill-${name}`, '2-lit'));
      st = await fly(6, 'up'); log(`atwill-${name}`, 'burning', st); T.shots.push(await shot(`atwill-${name}`, '3-burning'));
      // (the same moment with the navigation grid on: the panel against the grid, the pitch ladder and the compass tape)
      const grid = async (on) => { await p.evaluate(async (on) => { (await import('/src/render/graphics.js')).setGfx('navGrid', on); }, on); await p.waitForTimeout(REAL ? 300 : 900); };
      await grid(true); T.shots.push(await shot(`atwill-${name}`, '3b-burning-grid')); await grid(false);
      T.burning = { alt: st.alt, vs: st.vs, heat: st.heat, fuel: st.fuel, on: st.on, said: st.said };
      await key('r');
      st = await fly(1, 'up'); log(`atwill-${name}`, 'cooling', st); T.shots.push(await shot(`atwill-${name}`, '4-cooling'));
      T.after = { alt: st.alt, vs: st.vs, cool: st.cool, heat: st.heat, said: st.said };
    }
  }
  if (want('climb')) {
    // the climb from 30 km under the 1-bar level to 55 km over it: the boost alone, then the burn (and the boost between burns); game seconds
    const S = report.scenarios.climb = { from: -30, to: 55 };
    for (const mode of ['boost', 'burn']) {
      await place({ depth: 30, lat: -0.4, lon: 2.0, pitch: 85, throttle: 1 });
      await p.keyboard.down('Tab');
      const r = await p.evaluate(async (mode) => {
        const pl = window.__pilot, s = pl.session, sh = s.ship, V = (await import('/src/flight/world3d.js')).v3, b = s.scene.byId[sh.fr.id], RL = (await import('/src/flight/redline.js')).RL;
        window.__still = true;
        let t = 0, lights = 0, burnS = 0, peak = 0; const f0 = sh.fuel;
        while (t < 600 && V.len(sh.p) - b.R < 55 && (sh.hull ?? 1) > 0 && pl.session.ship === sh) {
          const r = sh.redline;
          if (!(r && r.on)) { const n = V.norm(sh.p), e = V.norm(V.cross([0, 0, 1], n)), f = V.norm(V.add(V.mul(n, 0.996), V.mul(e, 0.087))), u = V.norm(V.sub(n, V.mul(f, V.dot(n, f)))); sh.f = f; sh.u = u; sh.r = V.mul(V.cross(f, u), -1); sh.throttle = 1; }
          if (mode === 'burn' && t > 0.2) {
            if (!(r && r.on) && !(r && r.cool > 0) && (sh.heat || 0) < 0.5) { sh.rlAsk = 'toggle'; lights++; } else if (r && r.on && sh.heat > RL.HEAT_WARN) sh.rlAsk = 'toggle';
          }
          if (r && r.on) burnS += 1 / 30;
          pl.step(1 / 30); t += 1 / 30; peak = Math.max(peak, sh.heat || 0);
        }
        const P = (sh.redline && sh.redline.parts) || null;
        return { s: +t.toFixed(1), reached: V.len(sh.p) - b.R >= 55, lights, burnS: +burnS.toFixed(1), fuelUsed: +(f0 - sh.fuel).toFixed(4), heatPeak: +peak.toFixed(2), hull: sh.hull, parts: P };
      }, mode);
      await p.keyboard.up('Tab');
      S[mode] = r;
      console.log(`climb/${mode}: ${r.s} s (game) from -30 to 55 km${r.reached ? '' : ' (not reached)'}, burned ${r.burnS} s in ${r.lights} lights, fuel ${(r.fuelUsed * 100).toFixed(1)}%, heat peak ${r.heatPeak}`);
    }
    await fly(0.5); S.shots = [await shot('climb', 'burn-top')];
  }
  if (PROF) {
    const { summarize } = await import(pathToFileURL(path.join(ROOT, 'src/bench/section-timer.js')).href), list = (n) => (opt(n, '') ? opt(n, '').split(',') : null);
    const cp = opt('--cpuprofile', '');
    report.profile = await PROF.runProfile(p, place, { real: REAL, seconds: Number(opt('--seconds', 8)), spots: list('--spots'), grids: list('--grids') && list('--grids').map((g) => g === 'on'), modes: list('--modes'), cpuprofile: cp && path.resolve(cp), shots: args.includes('--pshots') ? OUT : '', finish: args.includes('--finish'), opsites: args.includes('--opsites'), ctx, summarize, fs, path });
  }
  // the frame times, the game drawing the held moment (the card's own loop, SwiftShader here)
  report.frameMs = await p.evaluate(async () => { window.__T = []; await new Promise((ok) => setTimeout(ok, 3000)); const T = window.__T; window.__T = null; const d = T.slice(1).map((x, i) => x - T[i]).sort((a, b) => a - b); return d.length ? { frames: d.length, median: +d[d.length >> 1].toFixed(1), p90: +d[Math.floor(d.length * 0.9)].toFixed(1) } : null; });
  console.log(`frames: ${JSON.stringify(report.frameMs)} (${report.card})`);
} finally {
  report.errors = [...new Set(errors)].slice(0, 20);
  fs.writeFileSync(JSON_OUT, `${JSON.stringify(report, null, 1)}\n`);
  console.log(`report: ${path.relative(ROOT, JSON_OUT)}`);
  await browser.close();
  srv.close();
}
