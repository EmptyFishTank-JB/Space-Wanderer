// The tube RACE, photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or /opt/node-tools/node_modules/playwright), on the developer address
// (?speeder=tube&rivals=7 ...). The race is run in the page itself, stepped by hand (TubeSession.step, 1/60 s, the player on the driver, a PRO's) and frozen at the moment a picture wants; the
// page's own frames are then taken at 3x (960x540 of the game's 320x180). Everything is the AI's driving; only the starting places are laid out:
//   grid, grid-overview   the eight on their skids before the lights (and the camera pulled back over the grid)
//   start                 a second after the lights: the skids up, the field away
//   finish                the race run out: the finish card with the standings
//   overtake              the player (an ACE's driver) comes up behind a slow rival before a hard bend and passes him up the wall
//   bend, gauge           the field laid out about the player before a hard bend and left to the drivers: racers up the walls and across the section, and the HUD with its cross-section gauge
//   corkscrew             the field through the corkscrew
//   power                 the player last, 400 m behind the field, takes an overcharge crystal: the HUD says what it gave (the catch-up: a strong, long overcharge for the one at the back)
//
//   node tools/tube-race-shots.mjs                       the generated tube's pictures: docs/speeder/tube/race/
//   node tools/tube-race-shots.mjs --tube lava-noodle --world venus   the Lava Noodle's: docs/speeder/tube/race/lava-noodle/
//   node tools/tube-race-shots.mjs --only grid,start,overtake,bend,corkscrew,finish
//   node tools/tube-race-shots.mjs --measure [--gpu]     the frame times with eight racers over a minute of the race (frame-times.txt)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const TUBE_FILE = opt('--tube', ''), OUT = path.resolve(opt('--out', path.join(ROOT, 'docs', 'speeder', 'tube', 'race', TUBE_FILE || ''))), only = opt('--only', null), WORLD = opt('--world', ''), SEED = opt('--seed', 'a'), CRAFT = opt('--craft', 'hover-racer'), GPU = args.includes('--gpu'), DIFF = opt('--difficulty', 'normal');
const MEASURE = args.includes('--measure');
const want = (n) => (only ? only.split(',').includes(n) : !MEASURE);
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
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); localStorage.setItem('space-wanderer.graphics', JSON.stringify({ speedFx: 1, camLag: 1 })); } catch { /* none */ } });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console error:', m.text().slice(0, 200)); });
const ADDRESS = `http://127.0.0.1:${srv.address().port}/?skipmenu=1&speeder=tube${WORLD ? `&world=${WORLD}` : ''}&effects=1&seed=${SEED}&craft=${CRAFT}&rivals=7&difficulty=${DIFF}&view=chase&day=1${TUBE_FILE ? `&tube=${TUBE_FILE}` : ''}${GPU ? '&renderer=gpu' : ''}`;
const shot = async (name, clip) => { const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file, ...(clip ? { clip } : {}) }); console.log(path.relative(ROOT, file)); };
const settle = (ms = 500) => p.waitForTimeout(ms);

/** The page's own helpers (run in the browser): step the race by hand and freeze it, and lay a scene out. */
function HELPERS() {
  const S = window.__pilot.race.race, R = S.race, T = R.tube, orig = S.step.bind(S);
  S.auto = true; S.look.yaw = 0; R.player.skill = 0.55; // (the player's driver is a PRO's: mid-field, so there is something to pass and be passed by)
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), dS = (a, b) => ((b - a) % T.L + T.L + T.L / 2) % T.L - T.L / 2;
  const near = (me, r) => R.racers.filter((o) => o !== me && !o.out && Math.abs(dS(me.c.s, o.c.s)) < r);
  const tests = {
    // a pack in a bend: a second and a half after the field was laid out before it (the player is at the bend's hardest, the others up its wall)
    bend: () => R.t >= (window.__stageT || 0) + 1.5,
    // an overtake on the wall: the player drawing level with a slower racer, a craft's width off, both up a wall in a bend
    overtake: () => { const me = R.player, q = T.tubeAt(me.c.s), k = Math.hypot(...q.curvature); if (k < 1 / 800 || q.span.open) return false; return near(me, 8).some((o) => { const lat = Math.abs(wrap(o.c.th - me.c.th)) * 24; return lat > 5 && lat < 22 && me.c.v > o.c.v + 1 && Math.abs(me.c.th) > 0.6 && Math.abs(o.c.th) > 0.4; }); },
    corkscrew: (a) => { const me = R.player, d = dS(a.s0, me.c.s); return d > 40 && d < Math.max(60, a.s1 - a.s0 - 20) && near(me, 200).length >= 2; },
    finish: () => R.phase === 'done',
    go: () => R.t > 1.1,
    power: () => S.msgs.some((m) => /OVERCHARGE/.test(m.text)),
  };
  /** Step until the test holds (then freeze: the page's own frames go on drawing the same state); with `force`, freeze at the end of `max` s whatever. */
  window.__adv = (kind, arg, max = 400, force = false) => {
    if (S.step !== orig && S.__frozen) { S.step = orig; S.__frozen = false; }
    for (let i = 0; i < max * 60; i++) {
      if (R.phase === 'done' && kind !== 'finish') break;
      orig(1 / 60, { steer: 0, throttle: 1, brake: 0, boost: false, drift: false });
      if (R.phase !== 'grid' && i % 6 === 0 && tests[kind](arg)) { S.step = () => []; S.__frozen = true; return { t: R.t, s: S.speeder.s, place: R.player.place }; }
    }
    if (force) { S.step = () => []; S.__frozen = true; return { forced: true, t: R.t, s: S.speeder.s, place: R.player.place }; }
    return { miss: true, t: R.t, place: R.player.place };
  };
  /** A scene laid out for a picture and then LEFT TO THE DRIVERS: the player and the rivals put on the line before a hard bend of a closed tube (or the corkscrew), going 150 m/s. */
  window.__stage = async (kind, ck) => {
    const { tubeLine } = await import('/src/flight/tubeline.js');
    const L = tubeLine(R.track, S.speeder.P);
    let sb = null, kb = 0;
    if (kind === 'corkscrew') sb = ck.s0 - 30;
    else for (let i = 0; i < L.N; i++) {
      const q = T.tubeAt(i * L.ds), k = Math.hypot(...q.curvature), pc = T.pieces[T.pcAt[q.i]];
      if (q.span.open || Math.abs(q.tangent[2]) > 0.25 || pc.type === 'loop' || k < 1 / 330) continue;
      let ok = true; for (let d = -280; d <= 160 && ok; d += 20) { const qq = T.tubeAt(i * L.ds + d); ok = !qq.span.open && Math.abs(qq.tangent[2]) < 0.3; }
      if (ok && k > kb) { kb = k; sb = i * L.ds; }
    }
    if (sb == null) return null;
    const th = (s) => L.th[Math.round((((s % T.L) + T.L) % T.L) / L.ds) % L.N];
    const ids = R.racers.filter((r) => !r.player).map((r) => r.id), who = (id) => R.racers.find((r) => r.id === id);
    const at = (r, ds, dth, v) => { const s = sb + ds; if (r.player) S.put(s, th(s) + dth, v); else S.putRacer(r.id, s, th(s) + dth, v); r.c.boost = 0.4; r.c.ov = 0; r.ai = null; };
    const lead = kind === 'corkscrew' ? -150 : -190;
    if (kind === 'overtake') {
      R.player.skill = 0.95; at(R.player, lead, 0, 152);
      const slow = who(ids[0]); slow.skill = 0.06; at(slow, lead + 90, 0, 120);
      ids.slice(1).forEach((id, n) => at(who(id), lead - 230 - n * 70, [-0.4, 0.3, 0, 0.5, -0.3, 0.2][n % 6], 150));
    } else {
      const off = [[30, -0.5], [58, 0.45], [84, -0.2], [-24, 0.6], [-52, -0.65], [12, 0.9], [-80, 0.1]];
      R.player.skill = 0.9; at(R.player, lead, 0, 150);
      ids.forEach((id, n) => at(who(id), lead + off[n][0], off[n][1], 150));
    }
    window.__stageT = R.t;
    return { sb, k: kb ? 1 / kb : null };
  };
}
const boot = async () => {
  await p.goto(ADDRESS);
  await p.waitForFunction(() => window.__pilot && window.__pilot.race && window.__pilot.race.active(), null, { timeout: 120000 });
  await p.evaluate(HELPERS);
};

// ── the natural race: the grid, the start, the finish
if (want('grid') || want('start') || want('finish')) {
  await boot();
  await p.evaluate(() => { const S = window.__pilot.race.race; S.race.t = -3.2; S.step = () => []; S.__frozen = true; });
  if (want('grid')) {
    await settle(700); await shot('grid');
    await p.evaluate(() => { const S = window.__pilot.race.race; S.viewName = 'show'; S.showAt = [-25, 0, 8, 14]; });
    await settle(500); await shot('grid-overview');
    await p.evaluate(() => { window.__pilot.race.race.viewName = 'chase'; });
  }
  await p.evaluate(() => { const S = window.__pilot.race.race; S.race.t = -0.05; });
  if (want('start')) {
    const at = await p.evaluate(() => window.__adv('go'));
    console.log('start', JSON.stringify(at)); await p.evaluate(() => { window.__pilot.race.race.look.yaw = 0.3; }); await settle(700); await shot('start'); await p.evaluate(() => { window.__pilot.race.race.look.yaw = 0; });
  }
  if (want('finish')) {
    const at = await p.evaluate(() => window.__adv('finish', null, 600));
    console.log('finish', JSON.stringify(at)); await settle(900); await shot('finish');
  }
}

// ── the scenes laid out before a bend or the corkscrew and left to the drivers
const ckOf = () => p.evaluate(() => {
  const T = window.__pilot.race.race.tube, pc = T.pieces.find((q) => q.type === 'corkscrew');
  if (pc) return { s0: pc.s0, s1: pc.s1 };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; let best = { v: 0, s: 0 }; // (a named track: where the frame rolls most about the line)
  for (let s = 0; s < T.L; s += 12) { let roll = 0; for (let d = 0; d < 120; d += 12) { const a = T.tubeAt(s + d), b = T.tubeAt(s + d + 12); roll += Math.abs(Math.asin(Math.max(-1, Math.min(1, dot(b.normal, a.binormal) - dot(a.normal, b.binormal))))); } if (roll > best.v) best = { v: roll, s }; }
  return { s0: best.s, s1: best.s + 140 };
});
const staged = async (kind, upTo, wide, names) => {
  if (!names.some(want)) return;
  await boot();
  await p.evaluate(() => { window.__pilot.race.race.race.t = -0.05; window.__adv('go'); });
  const ck = kind === 'corkscrew' ? await ckOf() : null;
  const st = await p.evaluate(({ kind, ck }) => window.__stage(kind, ck), { kind, ck });
  console.log(kind, 'staged', JSON.stringify(st));
  if (!st) return;
  const at = await p.evaluate(({ kind, ck, upTo }) => window.__adv(kind, ck, upTo, true), { kind, ck, upTo });
  console.log(kind, JSON.stringify(at));
  await p.evaluate((w) => { const S = window.__pilot.race.race; S.viewName = 'show'; S.showAt = w; }, wide);
  await settle(700); if (want(names[0])) await shot(names[0]);
  await p.evaluate(() => { window.__pilot.race.race.viewName = 'chase'; }); await settle(700);
  if (want(names[1])) await shot(names[1]);
  if (kind === 'bend' && want('gauge-zoom')) await shot('gauge-zoom', { x: 831, y: 297, width: 126, height: 126 }); // (the ring, at 3x of the game's pixels)
};
// ── a pickup taken from the back of the field: what it gave, on the HUD
if (want('power')) {
  await boot();
  await p.evaluate(() => { window.__pilot.race.race.race.t = -0.05; window.__adv('go'); });
  const st = await p.evaluate(() => {
    const S = window.__pilot.race.race, R = S.race, T = R.tube, pk = R.power.find((q) => q.kind === 'over' && Math.abs(q.th) < 1 && !T.tubeAt(q.s).span.open);
    if (!pk) return null;
    S.put(pk.s - 40, pk.th, 150, { view: 'chase' }); R.player.skill = 0.9;
    R.racers.filter((r) => !r.player).forEach((r, n) => S.putRacer(r.id, pk.s + 380 + n * 45, pk.th, 150));
    return { s: pk.s };
  });
  console.log('power staged', JSON.stringify(st));
  if (st) { console.log('power', JSON.stringify(await p.evaluate(() => window.__adv('power', null, 6, true)))); await settle(900); await shot('power-pickup'); }
}
await staged('overtake', 9, [-8, 0, 3.4, 3], ['overtake', 'overtake-hud']);
await staged('bend', 6, [-11, 0, 4.5, 7], ['bend', 'gauge']);
await staged('corkscrew', 5, [-10, 0, 3.6, 6], ['corkscrew', 'corkscrew-hud']);

if (MEASURE) {
  // the frame times with eight racers: a fresh page on the driver, the race run in real time for 70 s
  await boot();
  await p.evaluate(() => { const S = window.__pilot.race.race; S.race.t = -0.05; window.__pilot.race.perfReset(); });
  const t0 = Date.now(), got = [];
  while (Date.now() - t0 < 70000) {
    await p.waitForTimeout(2000);
    got.push(await p.evaluate(() => { const S = window.__pilot.race.race, f = window.__pilot.race.perf(); return { s: S.speeder.s | 0, v: S.speeder.speed | 0, avg: f.avg, p95: f.p95, max: f.max, polys: S.polys, tris: S.racerTris, chunks: S.nChunks, phase: S.race.phase, place: S.player.place, drawn: S.view().models.filter((m) => /^race:(you|r\d)$/.test(m.id)).length }; }));
  }
  const last = got[got.length - 1], polys = got.map((g) => g.polys), tris = got.map((g) => g.tris), drawn = got.map((g) => g.drawn);
  const txt = `tube race with eight racers, ${GPU ? 'GPU' : 'CPU'} path, software renderer, craft ${CRAFT}, world ${WORLD || 'default'}${TUBE_FILE ? `, track ${TUBE_FILE}` : ', the generated tube'}\nworld draw ms: mean of the samples ${(got.reduce((a, g) => a + g.avg, 0) / got.length).toFixed(1)} (each the average of the last 240 frames), the last window avg ${last.avg.toFixed(1)}, p95 ${last.p95.toFixed(1)}, max ${last.max.toFixed(1)} (over ${got.length * 2} s of the race, the player on the driver)\ntube polygons handed to the renderer: avg ${(polys.reduce((a, b) => a + b, 0) / polys.length) | 0}, max ${Math.max(...polys)}; racer triangles: avg ${(tris.reduce((a, b) => a + b, 0) / tris.length) | 0}, max ${Math.max(...tris)}; racers drawn: avg ${(drawn.reduce((a, b) => a + b, 0) / drawn.length).toFixed(1)}\nsamples: ${got.map((g) => `${g.avg.toFixed(0)}ms@${g.s}`).join(' ')}\n`;
  fs.writeFileSync(path.join(OUT, `frame-times${GPU ? '-gpu' : ''}.txt`), txt); console.log(txt);
}
await browser.close(); srv.close();
