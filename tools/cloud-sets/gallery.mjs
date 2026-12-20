// The gallery: one picture a genus, at the place the weather field (on the card: GpuSea.debugWeather) says that genus dominates, in daylight. Labeled, and a contact sheet.
const G = [
  // genus, field index or fn, camera: alt km, pitch deg, heading, back km
  ['stratus', (v) => v[12] * v[13], { alt: 1.7, pitch: -5, back: 6 }],
  ['stratocumulus', (v) => v[12] * (1 - v[13]), { alt: 3.4, pitch: -13, back: 9 }],
  ['cumulus', (v) => v[7], { alt: 0.7, pitch: 10, back: 2 }],
  ['cumulonimbus', (v) => v[6], { alt: 3.2, pitch: 12, back: 30 }],
  ['altocumulus', (v) => v[4], { alt: 0.02, pitch: 32, back: 0 }],
  ['altostratus', (v) => v[2], { alt: 0.02, pitch: 'sun', sunOff: 6, head: 'sun', back: 0 }],
  ['nimbostratus', (v) => v[3], { alt: 0.02, pitch: 8, back: 0 }],
  ['cirrus', (v) => v[0], { alt: 0.02, pitch: 45, head: 0, back: 0 }],
  ['cirrocumulus', (v) => v[5], { alt: 0.02, pitch: 44, head: 0, back: 0 }],
  ['cirrostratus', (v) => v[1], { alt: 0.02, pitch: 'sun', sunOff: 0, head: 'sun', back: 0 }],
];
import { fileURLToPath } from 'node:url';
// the genera that would hide this one from its camera (a low camera looks up through the low and mid layers; a high one down on the lower): the search keeps these small
const BLOCK = {
  stratus: ['nimbostratus', 'cumulonimbus'], stratocumulus: ['nimbostratus', 'altostratus', 'cumulonimbus', 'stratus', 'cumulus'], cumulus: ['nimbostratus', 'altostratus', 'stratus', 'stratocumulus'],
  cumulonimbus: ['nimbostratus', 'altostratus', 'stratus', 'stratocumulus'], altocumulus: ['nimbostratus', 'altostratus', 'stratus', 'stratocumulus', 'cumulus', 'cumulonimbus', 'cirrostratus', 'cirrus'],
  altostratus: ['nimbostratus', 'stratus', 'stratocumulus', 'cumulus', 'cumulonimbus', 'altocumulus'], nimbostratus: ['cumulonimbus'],
  cirrus: ['nimbostratus', 'altostratus', 'altocumulus', 'stratus', 'stratocumulus', 'cumulus', 'cumulonimbus', 'cirrostratus'],
  cirrocumulus: ['nimbostratus', 'altostratus', 'altocumulus', 'stratus', 'stratocumulus', 'cumulus', 'cumulonimbus', 'cirrostratus', 'cirrus'],
  cirrostratus: ['nimbostratus', 'altostratus', 'altocumulus', 'stratus', 'stratocumulus', 'cumulus', 'cumulonimbus'],
};
// (the places the weather field chose the first time, kept so a picture is the same spot at every revision: --research looks again; a spot is { lat, lon, sun, cover } by world and genus)
let SPOTS = fileURLToPath(new URL('./gallery-spots.json', import.meta.url)); // (--spots old: the places of the first gallery, kept for the old-next-to-new sheet; the pictures are named -gallery-old-)
export async function run(c) {
  const old = c.opt('--spots', '') === 'old';
  if (old) SPOTS = fileURLToPath(new URL('./gallery-spots-old.json', import.meta.url));
  const kept = c.fs.existsSync(SPOTS) ? JSON.parse(c.fs.readFileSync(SPOTS, 'utf8')) : {}, again = c.args.includes('--research');
  const sel = c.opt('--genera', '').split(',').filter(Boolean), found = [];
  for (const w of c.WORLDS) {
    await c.open(w);
    await c.pose(w.body, 20, 100, 3, 90, 5);
    await c.frames(4);
    const nx = 144, ny = 56, lat0 = -70, lat1 = 70, shots = [];
    kept[w.name] ||= {};
    const need = G.some(([n]) => (!sel.length || sel.includes(n)) && (again || !kept[w.name][n]));
    const g = need ? await c.wxGrid(w.body, lat0, lat1, 0, 360, nx, ny, 0.7) : null;
    const cell = (i, j) => g.slice((j * nx + i) * 16, (j * nx + i) * 16 + 16);
    const covers = (v) => ({ stratus: v[12] * v[13], stratocumulus: v[12] * (1 - v[13]), cumulus: v[7], cumulonimbus: v[6], altocumulus: v[4], altostratus: v[2], nimbostratus: v[3], cirrus: v[0], cirrocumulus: v[5], cirrostratus: v[1] });
    for (const [name, fn, cam] of G) {
      if (sel.length && !sel.includes(name)) continue;
      let pick = again ? null : kept[w.name][name] || null;
      if (!pick) {
      const cand = [];
      for (let j = 2; j < ny - 2; j++) for (let i = 0; i < nx; i++) {
        const v = cell(i, j), cv = covers(v); let other = 0; for (const k of BLOCK[name] || []) other = Math.max(other, cv[k] * (k === 'cirrus' && name === 'cirrostratus' ? 0.5 : 1));
        const cvv = fn(v); if (cvv < (name === 'cirrocumulus' ? 0.12 : name === 'stratus' ? 0.1 : 0.35)) continue;
        const wet = v[11] < 1; // (sea or lowland)
        cand.push({ score: cvv - 1.4 * other + 0.001 * (wet ? 1 : 0), lat: lat0 + ((j + 0.5) / ny) * (lat1 - lat0), lon: ((i + 0.5) / nx) * 360, cv });
      }
      cand.sort((a, b) => b.score - a.score);
      for (const cd of cand.slice(0, 80)) { const sun = await c.sunAt(w.body, cd.lat, cd.lon); if (sun > (name === 'stratus' ? 0.25 : 0.4)) { pick = { ...cd, sun }; break; } }
      if (!pick) { console.log(w.name, name, 'no daylit spot', cand.length); continue; }
      kept[w.name][name] = pick;
      }
      await c.pose(w.body, pick.lat, pick.lon, cam.alt, cam.head ?? 90, cam.pitch, cam.sunOff || 0, cam.back);
      await c.frames(5);
      const file = `${w.name}-gallery-${old ? 'old-' : ''}${name}.png`;
      await c.shot(file, 2);
      for (const dm of c.opt('--dbg', '').split(',').filter(Boolean)) { await c.p.evaluate((m) => { window.__c3dbg = +m; }, dm); await c.shot(file.replace('.png', `-dbg${dm}.png`), 2); await c.p.evaluate(() => { window.__c3dbg = 0; }); }
      console.log(w.name, name, `lat ${pick.lat.toFixed(1)} lon ${pick.lon.toFixed(1)} sun ${pick.sun.toFixed(2)} cover ${JSON.stringify(Object.fromEntries(Object.entries(pick.cv).map(([k, x]) => [k, +x.toFixed(2)])))}`);
      shots.push({ name, file, lat: pick.lat, lon: pick.lon, sun: pick.sun, cover: pick.cv });
    }
    found.push({ world: w.name, shots });
    c.fs.writeFileSync(c.path.join(c.OUT, `${w.name}-gallery.json`), JSON.stringify(shots, null, 1));
    c.fs.writeFileSync(SPOTS, JSON.stringify(kept, null, 1));
  }
}
