// The drum station (drum2: the chamfered cube, the lifts and bays, the lane lights), photographed in the real game: index.html in headless Chromium (Playwright from $PLAYWRIGHT or
// /opt/node-tools/node_modules/playwright; a software card stands in), the free camera put in the hangar and the board's time set where the
// picture wants it (the game held still, the traffic worked out for that moment). Writes docs/models/drum2/ingame/<name>.png:
//   approach-10km  the drum from 10 km on its axis, the corridor's lights counting in      approach-3km   from 3 km
//   slot           entering the slot, the green and red lights either side                 hangar         inside, the pads clear and wide, the guidance lanes
//   lowering-N     your ship on its pad going down into its bay, four moments              bay            docked: the bay round you (cockpit and chase)
//   lod            the same drum at a run of distances, the LOD crossfade
//   node tools/drum2-shots.mjs [--only approach-10km,...] [--out DIR] [--system ID]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TOOLS_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve(opt('--root', TOOLS_ROOT)); // (--root: another tree of the game, the old drum's, to photograph it the same way)
const XOFF = Number(opt('--xoff', 0)); // (the old drum's front was 350 m nearer the middle: --xoff -350 puts the same cameras the same way from it)
const OUT = path.resolve(opt('--out', path.join(TOOLS_ROOT, 'docs', 'models', 'drum2', 'ingame'))), only = opt('--only', null), SYSTEM = opt('--system', 'mw1:0.-1.-1.4');
const want = (n) => (only ? only.split(',').includes(n) : true);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json' };

import zlib from 'node:zlib';
/** A PNG (8-bit RGB or RGBA, not interlaced) as { w, h, px (RGBA bytes) }: just enough for the LOD measure's frame differences. */
function decodePng(buf) {
  let o = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (o < buf.length) { const len = buf.readUInt32BE(o), type = buf.toString('latin1', o + 4, o + 8), d = buf.subarray(o + 8, o + 8 + len); if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (type === 'IDAT') idat.push(d); o += 12 + len; }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], r = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), row = out.subarray(y * stride, (y + 1) * stride), up = y ? out.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? row[x - bpp] : 0, b = up[x], c = x >= bpp ? up[x - bpp] : 0;
      row[x] = (r[x] + (f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : (() => { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; })())) & 255;
    }
  }
  return { w, h, bpp, px: out };
}
const meanDiff = (A, B) => { let s = 0, n = 0; for (let i = 0; i < A.px.length; i += A.bpp) { s += Math.abs(A.px[i] - B.px[i]) + Math.abs(A.px[i + 1] - B.px[i + 1]) + Math.abs(A.px[i + 2] - B.px[i + 2]); n += 3; } return s / n; };
let chromium;
try { const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs'; ({ chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at)); } catch { console.log('skipped: no Playwright (set PLAYWRIGHT to its index.mjs)'); process.exit(0); }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf); });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
async function open(query = '') {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('page error:', e.message));
  p.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 240)); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&system=${SYSTEM}&effects=1&renderer=gpu&gpuframe=1${query}`);
  await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene && window.__pilot.session.scene.station, null, { timeout: 120000 });
  await p.waitForTimeout(2500);
  return { p, ctx };
}
const shot = async (p, name) => { const file = path.join(OUT, `${name}.png`); await p.screenshot({ path: file }); console.log(path.relative(TOOLS_ROOT, file)); };
/** In the page: the board's moment (session time t), the station busy (load), the traffic worked out, as the game would at that moment. */
const SETUP = `
  window.padsLab = async (o) => {
    const W = await import('/src/flight/world3d.js'), TR = await import('/src/flight/traffic.js'), PB = await import('/src/flight/padboard.js'), C = await import('/src/flight/craft.js');
    const pl = window.__pilot, s = pl.session, sc = s.scene, st = sc.station;
    if (pl.flying !== 'ship') pl.takeHelm();
    // (the ship flying inside the hangar, as the game has it: the hangar's inside is drawn for a ship in it)
    if (!o.keepShip && s.ship.fr.kind !== 'station') { const sh = s.ship, q = C.ortho([-1, 0, 0], [0, 0, 1]); sh.mode = 'normal'; sh.fr = { kind: 'station' }; sh.dock = null; sh.p = [0, 0, -0.25]; sh.f = q.f; sh.r = q.r; sh.u = q.u; sh.v = [0, 0, 0]; sh.gear = false; }
    if (o.load != null) st.load = o.load;
    if (o.t != null) { s.t = o.t; sc.t = o.t; sc.mt = s.mt0 + o.t; W.advance(sc, sc.mt); }
    s.traffic = TR.trafficAt(sc, sc.t, C.padHeld(s.ship));
    return { W, TR, PB, C, pl, s, sc, st };
  };
  /** The free camera at a station-local point (m) looking at another, up as given (station-local). */
  window.padsCam = (L, from, to, up, fov) => {
    const { W, pl, s, sc, st } = L, fr = W.stationFrame(st, sc.t), V = W.v3;
    const w = (q) => W.fromStation(fr, q), d = (q) => V.add(V.add(V.mul(fr.f, q[0]), V.mul(fr.r, q[1])), V.mul(fr.u, q[2]));
    if (!s.fcam) pl.enterFreeCam();
    const f = V.norm(V.sub(w(to), w(from))), u0 = d(up), r = V.norm(V.cross(f, u0)), u = V.cross(r, f);
    Object.assign(s.fcam, { p: w(from), f, r, u, hud: false, note: null, fov: fov || s.fcam.fov });
  };
`;

const LOADED = async (p) => p.evaluate(async () => { try { const M = await import('/src/models/index.js'); await Promise.all(['drum', 'drum-hangar', 'drum-bay-s', 'drum-bay-m', 'drum-bay-l'].map(M.loadHdModel)); return true; } catch (e) { return false; } });
try {
  const { p, ctx } = await open();
  await p.evaluate(SETUP);
  await LOADED(p);
  const at = async (name, from, to, up = [0, 0, 1], fov = 1.0, extra = {}) => {
    from = [from[0] + XOFF, from[1], from[2]]; to = [to[0] + XOFF, to[1], to[2]];
    await p.evaluate(async ({ from, to, up, fov, extra }) => { const L = await window.padsLab({ load: 0.5, t: extra.t ?? 120, keepShip: !!extra.keepShip }); window.padsCam(L, from, to, up, fov); }, { from, to, up, fov, extra });
    await p.waitForTimeout(1800); await shot(p, name);
  };
  if (want('approach-10km')) await at('approach-10km', [10900, 400, 300], [900, 0, 0], [0, 0, 1], 1.0);
  if (want('approach-3km')) await at('approach-3km', [3900, 160, 90], [900, 0, 0], [0, 0, 1], 1.0);
  if (want('approach-1km')) await at('approach-1km', [1900, 330, 230], [900, 0, 0], [0, 0, 1], 1.0);
  if (want('slot')) await at('slot', [1080, 20, 8], [900, 0, 0], [0, 0, 1], 1.2);
  if (want('hangar')) await at('hangar', [700, 0, -40], [-300, 0, -300], [0, 0, 1], 1.2, { keepShip: true });
  if (want('hangar-ceiling')) await at('hangar-ceiling', [600, 0, 40], [-200, 0, 330], [1, 0, 0], 1.2, { keepShip: true });
  if (want('hull-side')) await at('hull-side', [300, 2600, 500], [0, 0, 0], [0, 0, 1], 0.9);
  if (want('hull-back')) await at('hull-back', [-3200, 1500, 900], [-600, 0, 0], [0, 0, 1], 0.9);
  // landing: your ship over its pad, gear down, a few meters up, in the clear hangar
  if (want('landing')) {
    await p.evaluate(async () => {
      const L = await window.padsLab({ load: 0.4, t: 200, keepShip: true }), { W, C, s, sc } = L, sh = s.ship, pad = W.PADS.find((q) => q.face === 6 && q.size === 'M');
      C.placeOnPad(sc, sh, pad.n); sh.mode = 'normal'; sh.dock = pad.n; sh.gear = true;
      sh.p = sh.p.map((x, i) => x + (pad.up[i] * 22) / 1000);
      window.padsCam(L, [pad.c[0] + 130, pad.c[1] + 110, pad.c[2] + 55], [pad.c[0], pad.c[1], pad.c[2] + 10], [0, 0, 1], 0.9);
    });
    await p.waitForTimeout(1800); await shot(p, 'landing');
  }
  // your ship on its pad's lift, e seconds into going down: the hatch opening, the platform on its way, the hatch closing, shut
  if (['lowering-1', 'lowering-2', 'lowering-3', 'lowering-4', 'lowering-5'].some(want)) {
    const frames = [['lowering-1', 1.4], ['lowering-2', 4.2], ['lowering-3', 6.4], ['lowering-4', 9.6], ['lowering-5', 12]];
    for (const [name, e] of frames) {
      if (!want(name)) continue;
      await p.evaluate(async ({ e }) => {
        const L = await window.padsLab({ load: 0.4, t: 200, keepShip: true }), { W, C, s, sc, pl } = L, sh = s.ship, pad = W.PADS[0];
        C.placeOnPad(sc, sh, pad.n); sh.lift = { dir: 'down', t0: sc.t - e, pad: pad.n, p0: sh.p.slice() };
        C.flyStep(sc, sh, {}, 0);
        window.padsCam(L, [pad.c[0] + 230, pad.c[1] + 120, pad.c[2] + 120], [pad.c[0], pad.c[1], pad.c[2] - 12], [0, 0, 1], 0.9);
      }, { e });
      await p.waitForTimeout(1800); await shot(p, name);
    }
  }
  // docked in the bay: a free camera inside it, and the cockpit's own view with the docked menu
  if (want('bay') || want('bay-menu')) {
    await p.evaluate(async () => {
      const L = await window.padsLab({ load: 0.4, t: 200, keepShip: true }), { W, C, s, sc } = L, sh = s.ship, pad = W.PADS[0];
      C.placeOnPad(sc, sh, pad.n, { down: true }); C.flyStep(sc, sh, {}, 0);
      const z = pad.c[2] - (W.STATION.bay.depth.L - W.STATION.bay.deck);
      window.padsCam(L, [pad.c[0] + 82, pad.c[1] + 40, z + 24], [pad.c[0] - 20, pad.c[1] - 10, z + 8], [0, 0, 1], 1.0);
    });
    await p.waitForTimeout(1800); if (want('bay')) await shot(p, 'bay');
    if (want('bay-menu')) {
      await p.evaluate(async () => { const pl = window.__pilot; if (pl.session.fcam) pl.leaveFreeCam('bridge'); });
      await p.waitForTimeout(2500); await shot(p, 'bay-menu');
    }
  }
  // the LOD crossfade measured: a fly-away from 12 km to 1.8 km down the axis; at every distance the drum's own pixels against the finest LOD's (a pop is a step in that
  // distance from the finest picture between two frames), with the crossfade (the game's), a hard switch at the same sizes and a hard switch at the old drum's sizes (120 and 24 px)
  if (want('lod')) {
    const frames = 40, clip = { x: 280, y: 100, width: 400, height: 340 };
    const frame = async (d, i, tag) => {
      await p.evaluate(async ({ d }) => { const L = await window.padsLab({ load: 0.5, t: 120 }); window.padsCam(L, [900 + d, 60, 40], [900, 0, 0], [0, 0, 1], 1.0); }, { d });
      await p.waitForTimeout(600);
      const buf = await p.screenshot({ clip });
      if (tag) fs.writeFileSync(path.join(OUT, `lod-${tag}-${String(i).padStart(2, '0')}.png`), buf);
      return decodePng(buf);
    };
    const dist = (i) => 12000 * Math.pow(1800 / 12000, i / (frames - 1));
    const set = (cfg) => p.evaluate(async (c) => { const H = await import('/src/models/hdm.js'); Object.assign(H.lodSettings, c); (await import('/src/models/index.js')).resetLodMemory(); }, cfg);
    await set({ band: 0.25, scale: 0.0001 });
    const fine = []; for (let i = 0; i < frames; i++) fine.push(await frame(dist(i), i, null));
    const results = [];
    for (const [name, cfg, tag] of [['crossfade (the game)', { band: 0.25, scale: 1 }, 'x'], ['hard switch, same sizes', { band: 0, scale: 1 }, 'h'], ['hard switch, the old drum\'s sizes (120 and 24 px)', { band: 0, scale: 120 / 90 }, 'o']]) {
      await set(cfg);
      const rows = [];
      for (let i = 0; i < frames; i++) {
        const d = dist(i), img = await frame(d, i, tag === 'x' && [8, 14, 18, 22, 26, 30].includes(i) ? tag : null);
        rows.push({ d: Math.round(d), px: +((1800 * 222 * 3) / d / 3).toFixed(1), dev: +meanDiff(img, fine[i]).toFixed(3) });
      }
      const dv = rows.map((r) => r.dev), steps = dv.slice(1).map((v, i) => Math.abs(v - dv[i])), max = Math.max(...steps), at = steps.indexOf(max);
      results.push({ name, cfg, maxDev: Math.max(...dv), maxStep: +max.toFixed(3), at: rows[at + 1].d, rows });
      console.log(name.padEnd(52), `distance from the finest-LOD picture up to ${Math.max(...dv).toFixed(2)}; the biggest step between two frames ${max.toFixed(2)} (at ${rows[at + 1].d} m)`);
    }
    fs.writeFileSync(path.join(OUT, '..', 'lod-flyaway.json'), JSON.stringify(results, null, 1));
    await set({ band: 0.25, scale: 1 });
  }
  await ctx.close();
} finally {
  await browser.close(); srv.close();
}
