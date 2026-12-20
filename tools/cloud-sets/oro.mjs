// Clouds banking on a range with a dry lee side: a ridge the weather field lifts the wind over (lift), in a calm part of the system (a low system intensity, so the front's own genera are not over everything): the
// windward slope's nimbostratus bank and the lee's clear, dry air, from 50 km and from 10 km, abeam from 2.6 km, and the field itself (terrain, the banks' cover, humidity) as three small maps round the range.
export async function run(c) {
  for (const w of c.WORLDS) {
    await c.open(w);
    await c.pose(w.body, 20, 100, 3, 90, 5); await c.frames(4);
    const G = await c.grid(w);
    const sp = await c.spots(w, (v) => (v[14] > 0.5 && v[11] > 1800 && v[9] > 0.4 && v[8] < 0.45 ? v[14] * Math.min(1, v[11] / 3500) * (1 - v[8]) : 0), { sun: 0.65, tol: 0.3, n: 2, sep: 20 });
    const rec = [];
    for (let k = 0; k < sp.length; k++) {
      const q = sp[k], i = Math.round((q.lon / 360) * G.nx - 0.5), j = Math.round(((q.lat - G.lat0) / (G.lat1 - G.lat0)) * G.ny - 0.5);
      const side = (di) => { const v = G.cell(((i + di) % G.nx + G.nx) % G.nx, j); return { terrain: Math.round(v[11]), system: +v[8].toFixed(2), hum: +v[9].toFixed(2), lift: +v[14].toFixed(2), lee: +v[15].toFixed(2), nimbostratus: +v[3].toFixed(2), altostratus: +v[2].toFixed(2), altocumulus: +v[4].toFixed(2), cumulus: +v[7].toFixed(2) }; };
      rec.push({ lat: q.lat, lon: q.lon, sun: q.sun, west: side(-2), windward: side(-1), at: side(0), lee: side(1), east: side(2) });
      console.log(w.name, 'range at', q.lat.toFixed(1), q.lon.toFixed(1), JSON.stringify(rec[k]));
      for (const [tag, alt, pitch, back] of [['50km', 50, -24, 120], ['10km', 10, -9, 75], ['abeam', 2.6, -2, 60]]) {
        await c.pose(w.body, q.lat, q.lon, alt, 0, pitch, 0, back); await c.frames(5); await c.shot(`${w.name}-orographic-${k + 1}-${tag}.png`, 2);
      }
      // the field round the range, from the card: terrain, nimbostratus + altostratus, humidity (lon -15..+15, lat -9..+9 deg)
      const nx = 120, ny = 72, g = await c.wxGrid(w.body, q.lat - 9, q.lat + 9, q.lon - 15, q.lon + 15, nx, ny, 0.7);
      const b64 = await c.p.evaluate(([g, nx, ny]) => {
        const cv = new OffscreenCanvas(nx * 3 * 3 + 8, ny * 3), x = cv.getContext('2d'), im = x.createImageData(nx * 3, ny * 3);
        const panel = (p, f) => { im.data.fill(255); for (let y = 0; y < ny; y++) for (let xx = 0; xx < nx; xx++) { const v = g.slice(((ny - 1 - y) * nx + xx) * 16, ((ny - 1 - y) * nx + xx) * 16 + 16), [r, gg, b] = f(v); for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) { const o = ((y * 3 + dy) * nx * 3 + xx * 3 + dx) * 4; im.data[o] = r; im.data[o + 1] = gg; im.data[o + 2] = b; } } x.putImageData(im, p * (nx * 3 + 4), 0); };
        panel(0, (v) => { const t = Math.min(1, Math.max(0, v[11] / 5000)); return [40 + 200 * t, 60 + 150 * t, 80 + 40 * t]; });
        panel(1, (v) => [30 + 220 * Math.min(1, v[3] + 0.4 * v[2]), 40 + 200 * Math.min(1, v[3]), 60 + 180 * Math.min(1, v[3] * 0.3 + v[4])]);
        panel(2, (v) => [30, 40 + 200 * v[9], 60 + 160 * v[9] * (1 - v[15])]);
        return cv.convertToBlob({ type: 'image/png' }).then(async (b) => { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); });
      }, [Array.from(g), nx, ny]);
      c.fs.writeFileSync(c.path.join(c.OUT, `${w.name}-orographic-${k + 1}-field.png`), Buffer.from(b64, 'base64'));
    }
    c.fs.writeFileSync(c.path.join(c.OUT, `${w.name}-orographic.json`), JSON.stringify(rec, null, 1));
  }
}
