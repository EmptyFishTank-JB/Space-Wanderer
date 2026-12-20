// The gallery: one picture a genus, at the place the weather field (on the card: GpuSea.debugWeather) says that genus dominates, in daylight. Labeled, and a contact sheet.
const G = [
  // genus, field index or fn, camera: alt km, pitch deg, heading, back km
  ['stratus', (v) => v[12] * v[13], { alt: 1.7, pitch: -5, back: 6 }],
  ['stratocumulus', (v) => v[12] * (1 - v[13]), { alt: 2.6, pitch: -5, back: 6 }],
  ['cumulus', (v) => v[7], { alt: 1.2, pitch: 3, back: 4 }],
  ['cumulonimbus', (v) => v[6], { alt: 5.5, pitch: 6, back: 26 }],
  ['altocumulus', (v) => v[4], { alt: 0.02, pitch: 32, back: 0 }],
  ['altostratus', (v) => v[2], { alt: 0.02, pitch: 'sun', sunOff: 6, head: 'sun', back: 0 }],
  ['nimbostratus', (v) => v[3], { alt: 0.02, pitch: 8, back: 0 }],
  ['cirrus', (v) => v[0], { alt: 0.02, pitch: 45, head: 0, back: 0 }],
  ['cirrocumulus', (v) => v[5], { alt: 0.02, pitch: 44, back: 0 }],
  ['cirrostratus', (v) => v[1], { alt: 0.02, pitch: 'sun', sunOff: 0, head: 'sun', back: 0 }],
];
const OTHERS = { stratus: [], stratocumulus: [] };
export async function run(c) {
  const sel = c.opt('--genera', '').split(',').filter(Boolean), found = [];
  for (const w of c.WORLDS) {
    await c.open(w);
    await c.pose(w.body, 20, 100, 3, 90, 5);
    await c.frames(4);
    const nx = 144, ny = 56, lat0 = -70, lat1 = 70, shots = [];
    const g = await c.wxGrid(w.body, lat0, lat1, 0, 360, nx, ny, 0.7);
    const cell = (i, j) => g.slice((j * nx + i) * 16, (j * nx + i) * 16 + 16);
    const covers = (v) => ({ stratus: v[12] * v[13], stratocumulus: v[12] * (1 - v[13]), cumulus: v[7], cumulonimbus: v[6], altocumulus: v[4], altostratus: v[2], nimbostratus: v[3], cirrus: v[0], cirrocumulus: v[5], cirrostratus: v[1] });
    for (const [name, fn, cam] of G) {
      if (sel.length && !sel.includes(name)) continue;
      const cand = [];
      for (let j = 2; j < ny - 2; j++) for (let i = 0; i < nx; i++) {
        const v = cell(i, j), cv = covers(v); let other = 0; for (const [k, x] of Object.entries(cv)) if (k !== name) other = Math.max(other, x);
        const cvv = fn(v); if (cvv < (name === 'cirrocumulus' ? 0.12 : name === 'stratus' ? 0.1 : 0.35)) continue;
        const wet = v[11] < 1; // (sea or lowland)
        cand.push({ score: cvv - 0.55 * other + 0.001 * (wet ? 1 : 0), lat: lat0 + ((j + 0.5) / ny) * (lat1 - lat0), lon: ((i + 0.5) / nx) * 360, cv });
      }
      cand.sort((a, b) => b.score - a.score);
      let pick = null;
      for (const cd of cand.slice(0, 80)) { const sun = await c.sunAt(w.body, cd.lat, cd.lon); if (sun > (name === 'stratus' ? 0.25 : 0.4)) { pick = { ...cd, sun }; break; } }
      if (!pick) { console.log(w.name, name, 'no daylit spot', cand.length); continue; }
      await c.pose(w.body, pick.lat, pick.lon, cam.alt, cam.head ?? 90, cam.pitch, cam.sunOff || 0, cam.back);
      await c.frames(5);
      const file = `${w.name}-gallery-${name}.png`;
      await c.shot(file, 2);
      if (c.args.includes('--dbg')) { await c.p.evaluate(() => { window.__c3dbg = 1; }); await c.shot(file.replace('.png', '-dbg.png'), 2); await c.p.evaluate(() => { window.__c3dbg = 0; }); }
      console.log(w.name, name, `lat ${pick.lat.toFixed(1)} lon ${pick.lon.toFixed(1)} sun ${pick.sun.toFixed(2)} cover ${JSON.stringify(Object.fromEntries(Object.entries(pick.cv).map(([k, x]) => [k, +x.toFixed(2)])))}`);
      shots.push({ name, file, lat: pick.lat, lon: pick.lon, sun: pick.sun, cover: pick.cv });
    }
    found.push({ world: w.name, shots });
    c.fs.writeFileSync(c.path.join(c.OUT, `${w.name}-gallery.json`), JSON.stringify(shots, null, 1));
  }
}
