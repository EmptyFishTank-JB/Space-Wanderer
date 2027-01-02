// Mavis 1102's 3D lightning (docs/lightning/), pictured with the game's own flight renderer on the card at render scale 1 (dev/giant-shots.html, 320 x 180):
//   a strip of one bolt over time (its leader, the stroke, each re-strike and the dim between), and single frames of each kind from inside the storm, between the decks,
//   over the decks and at the Sagan Spire's height. Each picture's frame time (the median of a few) and the frame's syncs and readbacks as the game counts them.
//
//   And the superbolts and the sprites and elves they set off (tle3d.js): a superbolt from inside the main deck and from over the tops, a sprite and an elf from 60 and 150 km
//   up and from a low orbit (500 km) over the storm, at night, each with its twin with nothing (-off), and a strip of a superbolt and its sprite and elf over time.
//
//   And (2026-12-30) the ice giant's deep flashes far below (a far glow, a nearer one, the channel crossing the gap, a superbolt), walking lightning (a spider's walk over time,
//   from between the decks and from inside the deck, a megaflash's, the ice giant's), and the deck's hidden flashes (frames with no 3D flash: what the old flickers became).
//
//   And (2027-01-02, the owner's "the points where it changes direction show as little bright dots") the channel as one ribbon: --only ribbon pictures a near bolt, a far
//   one, one entering the deck overhead, a spider mid-walk, a re-strike and the afterglow, each name prefixed by --tag (before / after: the same frames before and after a change);
//   --bolt real draws the research's look (?bolt=real in the game), classic the earlier look, its dots gone (the tool's default, for the before pictures; the game's default is real since 2027-01-02).
//
//   node tools/lightning-shots.mjs [--out docs/lightning] [--only strip|views|super|tle|tlestrip|ice|walk|glow|ribbon|ribboncost] [--tag after] [--bolt classic|real] [--reps 3] [--rounds 6]
//   --realgpu (or SW_REAL_GPU=1): the machine's own card (tools/browser-launch.mjs); else SwiftShader, whose times say only how the work is spread.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, decodePng } from './png.mjs';
import { loadChromium, launchOptions, realGpu } from './browser-launch.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const outDir = path.resolve(opt('--out', path.join(ROOT, 'docs/lightning'))), only = opt('--only', null), reps = +opt('--reps', 3), tag = opt('--tag', 'after');
fs.mkdirSync(outDir, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(buf);
  });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const chromium = await loadChromium(), real = realGpu(args), browser = await chromium.launch(launchOptions(real));
const p = await (await browser.newContext({ viewport: { width: 1000, height: 600 } })).newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await p.goto(`http://127.0.0.1:${srv.address().port}/dev/giant-shots.html?gpu=1&bolt=${opt('--bolt', 'classic')}`); // (--bolt real: the research's look, lightning3d.js BOLT)
await p.waitForFunction(() => window.giantShotsReady, null, { timeout: 240000 });

const save = (name, url) => { const f = path.join(outDir, `${name}.png`); fs.writeFileSync(f, Buffer.from(url.split(',')[1], 'base64')); return f; };
/** One picture: view (giant-shots VIEWS name), flash { kind, dist, seed, age }. Returns { file, ms, readbacks, syncs, segs, plan }. */
async function shot(name, view, flash, giant = 'mavis') {
  const r = await p.evaluate(async ([view, flash, reps, giant]) => {
    const o = await window.giantShots.shot(`${giant}:${view}`, { flash, reps, warm: 1 });
    const R = window.giantShots.renderers[giant], q = R.bolts && R.bolts[0];
    return { ...o, segs: R.stats.flashSegs || 0, tleSegs: R.stats.tleSegs || 0, plan: q && q.plan ? q.plan.strokes.map((s) => s.t) : null, cc: q && q.plan ? q.plan.strokes.map((s) => s.cc) : null, end: q && q.plan ? q.plan.end : null, tle: q && q.tle ? q.tle.map((e) => ({ type: e.type, at: e.at, end: e.end, hold: e.hold || 0 })) : null, night: q && q.night, kind: q && q.kind, lead: q && q.hitStep ? q.hitStep / q.rate : null, len: q && q.len, kc: q && q.kc ? q.kc.map((k) => k.at) : null };
  }, [view, flash, reps, giant]);
  if (r.error) throw new Error(`${name}: ${r.error}`);
  const file = save(name, r.url);
  return { file, ms: r.ms, readbacks: r.readbacks, syncs: r.syncs, segs: r.segs, tleSegs: r.tleSegs, plan: r.plan, cc: r.cc, end: r.end, tle: r.tle, night: r.night, lead: r.lead, len: r.len, kc: r.kc };
}
/** Pictures (files) as one strip, `cols` across, written to name.png; the frames removed. */
function stripOf(name, files, cols = 4) {
  const imgs = files.map((f) => decodePng(fs.readFileSync(f))), w = imgs[0].w, h = imgs[0].h, rowsN = Math.ceil(imgs.length / cols);
  const out = { w: w * cols, h: h * rowsN, data: new Uint8Array(w * cols * h * rowsN * 4) };
  for (let i = 3; i < out.data.length; i += 4) out.data[i] = 255; // (the cells left over black, not clear)
  imgs.forEach((im, i) => {
    const ox = (i % cols) * w, oy = Math.floor(i / cols) * h;
    for (let y = 0; y < h; y++) out.data.set(im.data.subarray(y * w * 4, (y + 1) * w * 4), ((oy + y) * out.w + ox) * 4);
  });
  const f = path.join(outDir, `${name}.png`);
  fs.writeFileSync(f, encodePng(out));
  for (const x of files) fs.unlinkSync(x);
  return f;
}
const rows = [];
const log = (name, r, what) => { rows.push({ name, ...r }); console.log(`${name.padEnd(28)} ${r.ms.toFixed(1).padStart(7)} ms  segs ${String(r.segs).padStart(4)}  tle ${String(r.tleSegs ?? 0).padStart(4)}  readbacks ${r.readbacks ?? '-'}  ${what}`); };

// ── the strip: one bolt down from the main deck, seen from between the decks, over time ──
if (!only || only === 'strip') {
  const base = { kind: 'down', dist: 20, seed: 11 };
  const first = await shot('strip-probe', 'nbetween', { ...base, age: 0.004 });
  fs.unlinkSync(first.file);
  const st = first.plan, lead = first.lead;
  const ages = [-0.66 * lead, -0.33 * lead, -0.05 * lead, 0.004, 0.035, 0.07];
  for (let i = 1; i < st.length; i++) ages.push(st[i] - 0.02, st[i] + 0.004, st[i] + 0.04);
  const files = [];
  let k = 0;
  for (const a of ages) {
    const nm = `strip-${String(++k).padStart(2, '0')}`, r = await shot(nm, 'nbetween', { ...base, age: a });
    log(nm, r, `age ${(a * 1000).toFixed(0)} ms from the first stroke (leader ${(lead * 1000).toFixed(0)} ms, ${r.len.toFixed(1)} km; strokes at ${st.map((x) => (x * 1000).toFixed(0)).join(', ')} ms)`);
    files.push(r.file);
  }
  // (the strip as one picture: 4 across, each 320 x 180)
  const imgs = files.map((f) => decodePng(fs.readFileSync(f))), cols = 4, w = imgs[0].w, h = imgs[0].h, rowsN = Math.ceil(imgs.length / cols);
  const out = { w: w * cols, h: h * rowsN, data: new Uint8Array(w * cols * h * rowsN * 4) };
  imgs.forEach((im, i) => {
    const ox = (i % cols) * w, oy = Math.floor(i / cols) * h;
    for (let y = 0; y < h; y++) out.data.set(im.data.subarray(y * w * 4, (y + 1) * w * 4), ((oy + y) * out.w + ox) * 4);
  });
  fs.writeFileSync(path.join(outDir, 'strip.png'), encodePng(out));
  for (const f of files) fs.unlinkSync(f);
  console.log(`strip: ${path.join(outDir, 'strip.png')} (${files.length} frames, left to right, top to bottom)`);
}

// ── the kinds, from where you'd see them ──
if (!only || only === 'views') {
  const V = [
    ['night-between-down', 'nbetween', { kind: 'down', dist: 18, seed: 5, age: 0.004 }, 'night, between the decks (-20 km): a bolt from the main deck down to the NH4SH deck, the first stroke'],
    ['night-between-crawl', 'nbetweenup', { kind: 'crawl', dist: 12, seed: 8, age: 0.004 }, 'night, between the decks: a crawler along the main deck\'s base overhead'],
    ['night-between-crawl-leader', 'nbetweenup', { kind: 'crawl', dist: 12, seed: 8, age: -0.25 }, 'the same crawler 250 ms before its stroke: its leader creeping out'],
    ['night-inside-intra', 'ninside', { kind: 'intra', dist: 2.5, seed: 3, age: 0.004 }, 'night, inside the main deck (+2 km): an intra-cloud flash, the cloud lit from inside'],
    ['night-inside-down', 'ninside', { kind: 'down', dist: 6, seed: 4, age: 0.004 }, 'night, inside the main deck: a bolt 6 km off, hidden but for its light'],
    ['night-tops-intra', 'ntops', { kind: 'intra', dist: 22, seed: 6, age: 0.004 }, 'night, over the decks (+25 km): an intra-cloud flash under the tops: a glow'],
    ['night-tops-deep', 'ntops', { kind: 'deep', dist: 70, seed: 9, age: 0.004 }, 'night, over the decks: a deep flash in the water deck, glowing up through everything'],
    ['night-spire-crawl', 'nspire', { kind: 'crawl', dist: 36, seed: 12, age: 0.004 }, 'night, at the Sagan Spire\'s height (+18 km): a crawler under the tops'],
    ['night-water-deep', 'nwater', { kind: 'deep', dist: 30, seed: 2, age: 0.004 }, 'night, down at the water deck (-47 km): a deep flash'],
    ['day-between-down', 'between', { kind: 'down', dist: 18, seed: 5, age: 0.004 }, 'by day, between the decks: the same bolt'],
    ['day-flash', 'flash', null, 'by day, the old flash view (+6 km), now a 3D bolt 25 km off'],
    ['night-between-quiet', 'nbetween', { kind: 'down', dist: 7, seed: 5, age: 2 }, 'night, between the decks, the flash over (the cost without)'],
  ];

  const OFF = new Set(['night-between-crawl', 'night-inside-intra', 'night-inside-down', 'night-tops-intra', 'night-tops-deep', 'night-spire-crawl', 'night-water-deep']);
  for (const [nm, view, flash, what] of V) {
    log(nm, await shot(nm, view, flash), what);
    // (and the same view with the flash over, to see what it lit)
    if (OFF.has(nm)) log(`${nm}-off`, await shot(`${nm}-off`, view, { ...flash, age: 3 }), 'the same, the flash over');
  }
}
// ── superbolts: from inside the main deck and from over the tops (and between the decks), each with its twin with nothing ──
if (!only || only === 'super') {
  const V = [
    ['night-inside-super', 'ninside', { kind: 'super', dist: 20, seed: 4, age: 0.004, tle: 'none' }, 'night, inside the main deck (+2 km): a superbolt in the water deck 20 km off, its first stroke'],
    ['night-inside-super-cc', 'ninside', { kind: 'super', dist: 20, seed: 4, age: 0.12, tle: 'none' }, 'the same, 120 ms on: its continuing current still glowing'],
    ['night-between-super', 'nbetween', { kind: 'super', dist: 22, seed: 4, age: 0.004, tle: 'none' }, 'night, between the decks (-20 km): the same superbolt'],
    ['night-tops-super', 'ntops', { kind: 'super', dist: 70, seed: 9, age: 0.004, tle: 'none' }, 'night, over the decks (+25 km): a superbolt 70 km off, the deck lit from below (compare night-tops-deep)'],
  ];
  for (const [nm, view, flash, what] of V) {
    log(nm, await shot(nm, view, flash), what);
    if (!nm.endsWith('-cc')) log(`${nm}-off`, await shot(`${nm}-off`, view, { ...flash, age: 3 }), 'the same, the flash over');
  }
}

// ── sprites and elves: from 60 and 150 km up and from a low orbit, at night, over a superbolt 700-900 km off ──
if (!only || only === 'tle') {
  const V = [
    ['night-high60-sprite', 'nhigh60', { kind: 'super', dist: 700, seed: 21, tle: 'sprite' }, 'night, 60 km over the 1 bar level: a sprite over a superbolt 700 km off'],
    ['night-high150-sprite', 'nhigh150', { kind: 'super', dist: 700, seed: 21, tle: 'sprite' }, 'night, 150 km up: the same sprite'],
    ['night-orbit-sprite', 'norbit', { kind: 'super', dist: 900, seed: 21, tle: 'sprite' }, 'night, a low orbit (500 km) over the storm: the same sprite, from above'],
    ['night-high150-elf', 'nhigh150', { kind: 'super', dist: 700, seed: 22, tle: 'elf' }, 'night, 150 km up: an elf over a superbolt'],
    ['night-orbit-elf', 'norbit', { kind: 'super', dist: 900, seed: 22, tle: 'elf' }, 'night, a low orbit (500 km): the same elf, from above'],
  ];
  for (const [nm, view, flash, what] of V) {
    // (the moment: a sprite in its hold, the elf its first frame)
    const pr = await shot(`${nm}-probe`, view, { ...flash, age: 0.004 });
    fs.unlinkSync(pr.file);
    const ev = pr.tle.find((e) => e.type === flash.tle), age = ev.at + (ev.type === 'elf' ? 0.012 : 0.015);
    log(nm, await shot(nm, view, { ...flash, age }), `${what} (at ${(age * 1000).toFixed(0)} ms; night ${(pr.night ?? 1).toFixed(2)})`);
    log(`${nm}-off`, await shot(`${nm}-off`, view, { ...flash, age: 3 }), 'the same, all over');
  }
}

// ── the strip: a superbolt, its elf and its sprite, from 150 km up, over time ──
if (!only || only === 'tlestrip') {
  const base = { kind: 'super', dist: 700, seed: 23, tle: 'both' }, view = 'nhigh150';
  const pr = await shot('tlestrip-probe', view, { ...base, age: 0.004 });
  fs.unlinkSync(pr.file);
  const sp = pr.tle.find((e) => e.type === 'sprite'), st = pr.plan;
  const ages = [-0.3 * pr.lead, 0.0005, 0.017, 0.034, sp.at + 0.004, sp.at + 0.02, sp.at + sp.hold + 0.02, sp.at + sp.hold + 0.08, sp.at + sp.hold + 0.2];
  for (let i = 1; i < Math.min(st.length, 4); i++) ages.push(st[i] + 0.004);
  ages.push(pr.end + 0.05);
  const files = [];
  let k = 0;
  for (const a of ages.sort((x, y) => x - y)) {
    const nm = `tlestrip-${String(++k).padStart(2, '0')}`, r = await shot(nm, view, { ...base, age: a });
    log(nm, r, `age ${(a * 1000).toFixed(0)} ms (strokes at ${st.map((x) => (x * 1000).toFixed(0)).join(', ')} ms; elf at 0; sprite at ${(sp.at * 1000).toFixed(0)} ms, held ${(sp.hold * 1000).toFixed(0)} ms)`);
    files.push(r.file);
  }
  console.log(`tle strip: ${stripOf('tle-strip', files)} (${files.length} frames, left to right, top to bottom)`);
}
// ── the ice giant beside Mavis 1102: its deep flashes far below (lightning3d.js GIANT_LIGHTNING), looking down from between its decks and across the gap from the water deck ──
if (!only || only === 'ice') {
  const V = [
    ['ice-below-deep-far', 'nbelow', { kind: 'deep', dist: 220, seed: 9, age: 0.004 }, 'the ice giant at night, between the decks (-40 km), looking down: a deep flash 220 km off in the water deck, a far glow'],
    ['ice-below-deep-near', 'nbelow', { kind: 'deep', dist: 70, seed: 9, age: 0.004 }, 'the same, a deep flash 70 km off'],
    ['ice-below-gap', 'nbelow', { kind: 'gap', dist: 60, seed: 5, age: 0.004 }, 'the same: a channel crossing the gap from the NH4SH deck to the water deck, 60 km off'],
    ['ice-gap-across', 'ngap', { kind: 'gap', dist: 45, seed: 5, age: 0.004 }, 'down at the water deck (-94 km) looking across the gap: the same kind of channel 45 km off'],
    ['ice-below-super', 'nbelow', { kind: 'super', dist: 160, seed: 4, age: 0.004, tle: 'none' }, 'between the decks looking down: a superbolt 160 km off in the water deck'],
    ['ice-tops-deep', 'ntops', { kind: 'deep', dist: 240, seed: 9, age: 0.004 }, 'over the ice giant\'s decks (+50 km) at night: a deep flash 240 km off glowing up through everything'],
  ];
  for (const [nm, view, flash, what] of V) {
    log(nm, await shot(nm, view, flash, 'ice'), what);
    log(`${nm}-off`, await shot(`${nm}-off`, view, { ...flash, age: 3 }, 'ice'), 'the same, the flash over');
  }
}
// ── walking lightning: a spider's walk over time (overhead from between the decks), the same from inside the deck, a megaflash's walk, and the ice giant's ──
if (!only || only === 'walk') {
  const walkStrip = async (nm, view, base, giant, n = 8) => {
    const pr = await shot(`${nm}-probe`, view, { ...base, age: 0.004 }, giant);
    fs.unlinkSync(pr.file);
    const ages = [];
    for (let i = 0; i < n - 3; i++) ages.push(-pr.lead * (1 - (i + 0.5) / (n - 3)));
    // (a recoil caught as it flashes, then the first stroke and after)
    const kc = (pr.kc || []).map((a) => a - pr.lead).filter((a) => a < -0.05);
    if (kc.length) ages.splice(Math.min(ages.length - 1, 2), 1, kc[Math.floor(kc.length / 2)] + 0.006);
    ages.push(0.004, 0.06, pr.end + 0.05);
    const files = [];
    let k = 0;
    for (const a of ages.sort((x, y) => x - y)) {
      const f = `${nm}-${String(++k).padStart(2, '0')}`, r = await shot(f, view, { ...base, age: a }, giant);
      log(f, r, `age ${(a * 1000).toFixed(0)} ms from the first stroke (the walk ${(pr.lead * 1000).toFixed(0)} ms over ${pr.len.toFixed(0)} km)`);
      files.push(r.file);
    }
    console.log(`${nm}: ${stripOf(nm, files)} (${files.length} frames, left to right, top to bottom)`);
  };
  await walkStrip('walk-spider-strip', 'nbetweenup', { kind: 'spider', dist: 10, seed: 6 }, 'mavis');
  await walkStrip('walk-spider-inside-strip', 'ninside', { kind: 'spider', dist: 14, seed: 6 }, 'mavis');
  await walkStrip('walk-mega-strip', 'nbetweenup', { kind: 'mega', dist: 12, seed: 3 }, 'mavis');
  await walkStrip('walk-ice-spider-strip', 'nbetweenup', { kind: 'spider', dist: 35, seed: 11 }, 'ice');
}
// ── the deck's hidden flashes (lightning3d.js cloudGlows): frames with no 3D flash in them, from inside the deck and between the decks, at a few moments ──
if (!only || only === 'glow') {
  for (const [view, giant] of [['ninside', 'mavis'], ['nbetweenup', 'mavis'], ['ninside', 'ice']]) {
    const files = [];
    for (let i = 0; i < 8; i++) {
      const nm = `glow-${giant}-${view}-${i + 1}`, r = await shot(nm, view, { kind: 'intra', dist: 3000, seed: 1, age: 3 + i * 0.137 }, giant);
      log(nm, r, `the hidden flashes only (the one flash put 3000 km off and over), ${giant} ${view}, +${(i * 137)} ms`);
      files.push(r.file);
    }
    console.log(`glow strip: ${stripOf(`glow-${giant}-${view}-strip`, files)}`);
  }
}
// ── the channel as one ribbon (docs/lightning/README.md "The channel as a ribbon"): the owner's views, before and after (--tag) ──
if (only === 'ribbon') {
  const V = [
    ['near', 'nbetween', { kind: 'down', dist: 4, seed: 5, age: 0.004 }, 'a bolt 4 km off, between the decks, its first stroke'],
    ['far', 'nbetween', { kind: 'down', dist: 40, seed: 11, age: 0.004 }, 'a bolt 40 km off, between the decks'],
    ['deck', 'nbetweenup', { kind: 'down', dist: 9, seed: 7, age: 0.004 }, 'looking up: a bolt 9 km off where its channel leaves the main deck\'s base'],
    ['spider', 'nbetweenup', { kind: 'spider', dist: 10, seed: 6, age: -0.6 }, 'a spider walking along the deck\'s base overhead, mid-walk'],
    ['restrike', 'nbetween', { kind: 'down', dist: 12, seed: 5, age: null }, 'the same channel re-struck: the second stroke, 4 ms in'],
    ['afterglow', 'nbetween', { kind: 'down', dist: 12, seed: 5, age: null }, 'after the last stroke: the channel cooling'],
    ['inside', 'ninside', { kind: 'down', dist: 5, seed: 4, age: 0.004 }, 'inside the main deck: a bolt 5 km off, seen through cloud'],
  ];
  for (const [nm, view, flash, what] of V) {
    let f = flash;
    if (flash.age == null) {
      const pr = await shot(`${tag}-${nm}-probe`, view, { ...flash, age: 0.004 });
      fs.unlinkSync(pr.file);
      const st = pr.plan, last = st[st.length - 1];
      f = { ...flash, age: nm === 'restrike' ? st[1] + 0.004 : last + 0.07 };
    }
    log(`${tag}-${nm}`, await shot(`${tag}-${nm}`, view, f), `${what} (age ${(f.age * 1000).toFixed(0)} ms)`);
  }
}
// ── the ribbon's cost: each view with its flash and with it over, in turns (--rounds, default 6), the median difference the lightning's own (frame times: SwiftShader's
// here, whose spread is large; the card's with --realgpu) ──
if (only === 'ribboncost') {
  const rounds = +opt('--rounds', 6), med = (a) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
  for (const [nm, view, flash] of [['near', 'nbetween', { kind: 'down', dist: 4, seed: 5 }], ['far', 'nbetween', { kind: 'down', dist: 40, seed: 11 }], ['deck', 'nbetweenup', { kind: 'down', dist: 9, seed: 7 }], ['inside', 'ninside', { kind: 'down', dist: 5, seed: 4 }]]) {
    const on = [], off = [];
    let segs = 0;
    for (let i = 0; i < rounds; i++) {
      const a = await shot(`${tag}-cost-on`, view, { ...flash, age: 0.004 }), b = await shot(`${tag}-cost-off`, view, { ...flash, age: 3 });
      on.push(a.ms); off.push(b.ms); segs = a.segs;
      fs.unlinkSync(a.file); fs.unlinkSync(b.file);
    }
    const d = on.map((x, i) => x - off[i]);
    console.log(`${tag}-cost-${nm}`.padEnd(24), `with ${med(on).toFixed(1)} ms, without ${med(off).toFixed(1)} ms, the lightning's ${med(d).toFixed(2)} ms (median of ${rounds} pairs; pieces ${segs})`);
    rows.push({ name: `${tag}-cost-${nm}`, ms: med(d), on: med(on), off: med(off), segs });
  }
}
// (with --only, the rows of the rest kept from the last full run, this run's put in their place)
const jf = path.join(outDir, 'shots.json'), mine = rows.map(({ file, ...r }) => ({ ...r, file: file ? path.relative(outDir, file) : null })); // (the cost rows have no picture)
let kept = [];
if (only && fs.existsSync(jf)) { try { const was = JSON.parse(fs.readFileSync(jf, 'utf8')); if (was.real === real) kept = (was.rows || []).filter((r) => !mine.some((m) => m.name === r.name)); } catch { kept = []; } }
fs.writeFileSync(jf, JSON.stringify({ real, rows: [...kept, ...mine] }, null, 1));
console.log(real ? 'the machine\'s own card' : 'SwiftShader (not a card: times are not the game\'s)');
if (errors.length) console.log(`page errors:\n${[...new Set(errors)].join('\n')}`);
await browser.close();
srv.close();
