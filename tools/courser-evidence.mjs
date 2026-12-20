// The Courser's evidence pictures (docs/models/courser/): crops of the concept render (ref/), and side-by-sides of the concept, the Blender render and the game's 320 x 180 at the same
// angle (compare-*.png), the game's old HD Courser against the new one (old-vs-new-*.png). Composed in a page, nearest-neighbor for the 320 x 180 shots.
//
//   node tools/courser-evidence.mjs      (after the turntable, tools/hd-model-shots.mjs --scale 1 --out docs/models/courser/new320, and ... --out docs/models/courser/new)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), D = path.join(ROOT, 'docs/models/courser');
const at = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright/index.mjs';
const { chromium } = await import(at.startsWith('/') ? pathToFileURL(at).href : at);
const url = (f, t = 'image/png') => `data:${t};base64,${fs.readFileSync(f).toString('base64')}`;
const concept = url(path.join(ROOT, 'assets/concepts/ships/small-civilian-aged-multi-purpose-001.webp'), 'image/webp');
const tt = (v) => url(path.join(ROOT, `docs/models/hd/turntable-courser-${v}.png`));
const g1 = (n) => url(path.join(D, `new320/game-${n}-hd.png`)), g3 = (n) => url(path.join(D, `new/game-${n}-hd.png`)), old = (n) => url(path.join(D, `old/game-${n}-old.png`));
const CROPS = { A: [180, 112, 1200, 675], B: [700, 380, 800, 450], C: [700, 130, 800, 450], D: [230, 380, 800, 450] };
const ROWS = [
  { name: 'hero', crop: 'A', blender: tt('concept'), game: g1('hero'), label: 'the whole ship, from above and ahead' },
  { name: 'flank', crop: 'B', blender: tt('side'), game: g1('hero-side'), label: 'the flank: wing, gun pod, leg' },
  { name: 'rear', crop: 'C', blender: tt('aft'), game: g1('hero-rear'), label: 'the engines and the back' },
  { name: 'nose', crop: 'D', blender: tt('front'), game: g1('hero'), label: 'the nose: canopy, chin guns, the leg' },
];
const PAIRS = [['chase', old('chase'), g3('chase')], ['chase-aft', old('chase-aft'), g3('chase-aft')], ['close', old('close'), g3('close')], ['landed', old('landed'), g3('landed')], ['under', old('under'), g3('under')],
  ['yard', url(path.join(D, 'old/yard-courser-old.png')), url(path.join(D, 'new/yard-courser-hd.png'))]];
const browser = await chromium.launch(), p = await (await browser.newContext()).newPage();
const out = await p.evaluate(async ({ concept, CROPS, ROWS, PAIRS }) => {
  const load = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
  const cv = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const C = await load(concept), res = {};
  for (const [k, [x, y, w, h]] of Object.entries(CROPS)) { const c = cv(w, h); c.getContext('2d').drawImage(C, x, y, w, h, 0, 0, w, h); res[`ref/concept-${k}.png`] = c.toDataURL(); }
  const W = 480, H = 270, lab = (g, t, x, y) => { g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x, y, W, 18); g.fillStyle = '#fff'; g.font = '12px sans-serif'; g.fillText(t, x + 6, y + 13); };
  for (const r of ROWS) {
    const [c, b, gm] = await Promise.all([res[`ref/concept-${r.crop}.png`], r.blender, r.game].map(load));
    const o = cv(W * 3, H), g = o.getContext('2d');
    g.drawImage(c, 0, 0, W, H); lab(g, `the concept render: ${r.label}`, 0, 0);
    g.drawImage(b, 0, 0, b.width, b.height, W, 0, W, H); lab(g, 'Blender (Cycles, the baked atlas)', W, 0);
    g.imageSmoothingEnabled = false; g.drawImage(gm, 0, 0, gm.width, gm.height, W * 2, 0, W, H); lab(g, 'in the game, the card, 320 x 180 (shown 1.5x)', W * 2, 0);
    res[`compare-${r.name}.png`] = o.toDataURL();
  }
  for (const [n, a, b] of PAIRS) {
    const [A, B] = await Promise.all([a, b].map(load)), w = n === 'yard' ? 384 : 480, h = n === 'yard' ? 216 : 270;
    const o = cv(w * 2, h), g = o.getContext('2d'); g.imageSmoothingEnabled = n === 'yard' ? false : true;
    g.drawImage(A, 0, 0, w, h); g.drawImage(B, w, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(0, 0, w * 2, 18); g.fillStyle = '#fff'; g.font = '12px sans-serif'; g.fillText('before (the first HD Courser)', 6, 13); g.fillText('after', w + 6, 13);
    res[`old-vs-new-${n}.png`] = o.toDataURL();
  }
  return res;
}, { concept, CROPS, ROWS, PAIRS });
fs.mkdirSync(path.join(D, 'ref'), { recursive: true });
for (const [f, d] of Object.entries(out)) fs.writeFileSync(path.join(D, f), Buffer.from(d.split(',')[1], 'base64'));
console.log(Object.keys(out).join('\n'));
await browser.close();
