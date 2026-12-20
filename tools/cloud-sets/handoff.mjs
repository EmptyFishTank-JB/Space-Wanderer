// The handoffs: 305 / 295 km (the near pass's start) and the volume's cross-fade 120 -> 20 km for the layers and for the old deck: the same ground target seen at each height, the mean and the largest step of the picture
// from one to the next, and the picture's mean luma over the middle 60%.
const HS = [310, 305, 295, 285, 140, 125, 120, 110, 60, 30, 22, 20, 16];
export async function run(c) {
  const out = {};
  for (const look of [['layers', ''], ['old', '&cloudlayers=low']]) {
    for (const w of c.WORLDS) {
      await c.open(w, look[1]);
      await c.pose(w.body, 20, 100, 3, 90, 5); await c.frames(4);
      const sp = (await c.spots(w, (v) => (v[8] > 0.4 && v[8] < 0.9 ? 1 - Math.abs(v[8] - 0.6) : 0), { sun: 0.7, tol: 0.2, n: 1 }))[0];
      if (!sp) continue;
      const bufs = [];
      for (const h of HS) {
        const pitch = 35, back = h / Math.tan(pitch * Math.PI / 180);
        await c.pose(w.body, sp.lat, sp.lon, h, 90, -pitch, 0, back); await c.frames(3);
        bufs.push(await c.shot(`${w.name}-handoff-${look[0]}-${h}.png`, 1));
      }
      const rec = [];
      for (let k = 1; k < bufs.length; k++) rec.push({ from: HS[k - 1], to: HS[k], ...(await c.lumaDiff(bufs[k - 1], bufs[k], 0.2, 0.8, 0.2, 0.8)) });
      console.log(w.name, look[0], JSON.stringify(rec));
      (out[w.name] ||= {})[look[0]] = { spot: [sp.lat, sp.lon], steps: rec };
      await c.strip(`${w.name}-handoff-${look[0]}-strip.png`, [{ label: [w.name, look[0]], files: HS.slice(0, 7).map((h) => `${w.name}-handoff-${look[0]}-${h}.png`), captions: HS.slice(0, 7).map((h) => `${h} km`) }, { label: ['', ''], files: HS.slice(7).map((h) => `${w.name}-handoff-${look[0]}-${h}.png`), captions: HS.slice(7).map((h) => `${h} km`) }], 240);
    }
  }
  c.fs.writeFileSync(c.path.join(c.OUT, 'handoff.json'), JSON.stringify(out, null, 1));
}
