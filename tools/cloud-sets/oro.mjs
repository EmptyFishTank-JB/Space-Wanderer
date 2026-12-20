// Clouds banking on a range with a dry lee side: a ridge the weather field lifts the wind over (lift), the camera abeam of it looking along the crest: the windward bank on one side, the lee clear.
export async function run(c) {
  for (const w of c.WORLDS) {
    await c.open(w);
    await c.pose(w.body, 20, 100, 3, 90, 5); await c.frames(4);
    const G = await c.grid(w);
    const sp = await c.spots(w, (v) => (v[14] > 0.55 && v[11] > 1500 && v[9] > 0.45 ? v[14] * v[9] * Math.min(1, v[11] / 3500) : 0), { sun: 0.6, tol: 0.3, n: 2, sep: 20 });
    const rec = [];
    for (let k = 0; k < sp.length; k++) {
      const q = sp[k], i = Math.round((q.lon / 360) * G.nx - 0.5), j = Math.round(((q.lat - G.lat0) / (G.lat1 - G.lat0)) * G.ny - 0.5);
      const side = (di) => { const v = G.cell(((i + di) % G.nx + G.nx) % G.nx, j); return { terrain: Math.round(v[11]), hum: +v[9].toFixed(2), lift: +v[14].toFixed(2), lee: +v[15].toFixed(2), nimbostratus: +v[3].toFixed(2), altocumulus: +v[4].toFixed(2), altostratus: +v[2].toFixed(2), map: +v[12].toFixed(2) }; };
      const wind = Math.sign(side(0).lift) || 1;
      rec.push({ lat: q.lat, lon: q.lon, west: side(-2), at: side(0), east: side(2) });
      console.log(w.name, 'range at', q.lat.toFixed(1), q.lon.toFixed(1), JSON.stringify(rec[k]));
      await c.pose(w.body, q.lat, q.lon, 2.6, 0, -2, 0, 70); await c.frames(5); await c.shot(`${w.name}-orographic-${k + 1}-abeam.png`, 2);
      await c.pose(w.body, q.lat, q.lon, 28, 0, -22, 0, 150); await c.frames(5); await c.shot(`${w.name}-orographic-${k + 1}-oblique.png`, 2);
    }
    c.fs.writeFileSync(c.path.join(c.OUT, `${w.name}-orographic.json`), JSON.stringify(rec, null, 1));
  }
}
