// Summarizes a V8 .cpuprofile (from tools/scene-perf.mjs --profile): self time by function and inclusive time by function, as ranked lists.
//   node tools/profile-summary.mjs file.cpuprofile [--top 25] [--skip-ms 0] [--spikes 30]   (--spikes N: the frames (runs of samples inside bench/live.js frame()) over N ms of JS, drawImage waits left out, and what they spent it on)
//     (--skip-ms drops the first N ms of samples: warm-up compiles)
import fs from 'node:fs';
const a = process.argv.slice(2), f = a[0], top = Number(a[a.indexOf('--top') + 1]) || 25, skip = a.includes('--skip-ms') ? Number(a[a.indexOf('--skip-ms') + 1]) * 1000 : 0;
const p = JSON.parse(fs.readFileSync(f, 'utf8')), byId = new Map(p.nodes.map((n) => [n.id, n])), parent = new Map();
for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
const GAME = a.includes('--game'); // (--game: the frame is the game's own requestAnimationFrame callback, src/render/app.js frame(), as tools/golden-run.mjs --profile records it)
const isFrame = (c) => c.functionName === 'frame' && (GAME ? /render\/app\.js/ : /bench\/live\.js/).test(c.url);
const frameOnly = a.includes('--frame-only'); // (only the samples inside bench/live.js frame(), the card-waiting calls left out: the frame's own JS)
const WAIT0 = /^(drawImage|getError|finish|readPixels|getImageData|\(program\)|\(idle\))$/;
const inFrame0 = (n) => { for (let id = n.id; id; id = parent.get(id)) { const c = byId.get(id).callFrame; if (isFrame(c)) return true; } return false; };
const self = new Map(), incl = new Map(); let total = 0, t = 0;
const key = (n) => { const c = n.callFrame; return `${c.functionName || '(anon)'} ${c.url.replace(/^.*\/src\//, 'src/')}:${c.lineNumber + 1}`; };
for (let i = 0; i < p.samples.length; i++) {
  const dt = p.timeDeltas[i]; t += dt; if (t < skip) continue;
  const n = byId.get(p.samples[i]); if (frameOnly && (WAIT0.test(n.callFrame.functionName) || !inFrame0(n))) continue;
  total += dt; const k = key(n); self.set(k, (self.get(k) || 0) + dt);
  const seen = new Set(); for (let id = n.id; id; id = parent.get(id)) { const kk = key(byId.get(id)); if (!seen.has(kk)) { seen.add(kk); incl.set(kk, (incl.get(kk) || 0) + dt); } }
}
const show = (m, title) => { console.log(`\n== ${title} (total ${(total / 1000).toFixed(0)} ms)`); [...m].sort((x, y) => y[1] - x[1]).slice(0, top).forEach(([k, v]) => console.log(`${(v / 1000).toFixed(0).padStart(7)} ms ${(100 * v / total).toFixed(1).padStart(5)}%  ${k}`)); };
show(self, 'self'); show(incl, 'inclusive');

// the frames over a limit: runs of consecutive samples under live.js frame(), the card-waiting calls (drawImage, getError, ...) not counted
const sp = a.indexOf('--spikes') >= 0 ? Number(a[a.indexOf('--spikes') + 1]) * 1000 : 0;
if (sp) {
  const WAIT = /^(drawImage|getError|finish|readPixels|getImageData|\(program\)|\(idle\))$/;
  const inFrame = (n) => { for (let id = n.id; id; id = parent.get(id)) { const c = byId.get(id).callFrame; if (isFrame(c)) return true; } return false; };
  let run = null; const runs = [];
  for (let i = 0; i < p.samples.length; i++) {
    const n = byId.get(p.samples[i]), dt = p.timeDeltas[i];
    if (inFrame(n)) { if (!run) { run = { ms: 0, self: new Map(), at: 0 }; runs.push(run); } if (!WAIT.test(n.callFrame.functionName)) { run.ms += dt; const k = key(n); run.self.set(k, (run.self.get(k) || 0) + dt); } }
    else run = null;
  }
  const big = runs.filter((r) => r.ms >= sp).sort((x, y) => y.ms - x.ms);
  console.log(`\n== ${runs.length} frames in the profile, ${big.length} over ${sp / 1000} ms of JS`);
  for (const r of big.slice(0, 12)) { console.log(`-- ${(r.ms / 1000).toFixed(0)} ms`); [...r.self].sort((x, y) => y[1] - x[1]).slice(0, 6).forEach(([k, v]) => console.log(`   ${(v / 1000).toFixed(0).padStart(5)} ms  ${k}`)); }
}
