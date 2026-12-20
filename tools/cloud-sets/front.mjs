// A front: from orbit (the layered sequence across a system) and from the ground (four stations along a line toward the system: cirrus -> cirrostratus -> altostratus -> nimbostratus passing overhead).
export async function run(c) {
  for (const w of c.WORLDS) {
    await c.open(w);
    await c.pose(w.body, 20, 100, 3, 90, 5); await c.frames(4);
    const G = await c.grid(w), W = G.nx;
    // a row where the system's intensity rises through 0.3 .. 0.85 within 14 cells, in the mid latitudes, in daylight
    const lines = [];
    for (let j = 6; j < G.ny - 6; j++) {
      const lat = G.latOf(j); if (Math.abs(lat) < 20 || Math.abs(lat) > 62) continue;
      for (let i0 = 0; i0 < W; i0++) {
        const s = (d) => G.cell((i0 + d) % W, j)[8];
        if (s(0) > 0.3 || s(14) < 0.85) continue;
        let mono = 0; for (let d = 1; d <= 14; d++) mono += Math.max(0, s(d) - s(d - 1));
        const tot = s(14) - s(0);
        lines.push({ score: tot - 0.5 * (mono - tot), i0, j, lat, lon: G.lonOf(i0) });
      }
    }
    lines.sort((a, b) => b.score - a.score);
    // (in daylight, the middle of the line well lit: the pictures are of day)
    const top = lines.slice(0, 120), suns = top.length ? await c.sunMany(w.body, top.map((q) => [q.lat, G.lonOf((q.i0 + 7) % W)])) : [];
    let best = null; top.forEach((q, k) => { if (!best && suns[k] > 0.45) best = q; });
    if (!best) { console.log('no front line found'); continue; }
    // (a finer row across the line: 200 samples over 40 degrees of longitude)
    const lon0 = best.lon - 1, fine = await c.wxGrid(w.body, best.lat, best.lat + 0.4, lon0, lon0 + 42, 200, 2, 0.7), fcell = (k) => fine.slice(k * 16, k * 16 + 16);
    const stations = [0.3, 0.46, 0.64, 0.86].map((target) => { let bi = 0, bd = 9; for (let k = 0; k < 200; k++) { const v = fcell(k)[8]; if (Math.abs(v - target) < bd) { bd = Math.abs(v - target); bi = k; } } return bi; });
    console.log(w.name, 'front line lat', best.lat.toFixed(1), 'from lon', best.lon.toFixed(1), 'stations at', stations);
    const files = [], caps = [], recs = [];
    for (let k = 0; k < 4; k++) {
      const v = fcell(stations[k]), lon = lon0 + (stations[k] / 200) * 42;
      await c.pose(w.body, best.lat, lon, 0.02, 90, 42); await c.frames(5);
      const f = `${w.name}-front-station-${k + 1}.png`; await c.shot(f, 2); files.push(f);
      caps.push(`s ${v[8].toFixed(2)}: ci ${v[0].toFixed(2)} cs ${v[1].toFixed(2)} as ${v[2].toFixed(2)} ns ${v[3].toFixed(2)}`); recs.push({ station: k + 1, lon, sys: v[8], cirrus: v[0], cirrostratus: v[1], altostratus: v[2], nimbostratus: v[3] });
    }
    await c.strip(`${w.name}-front-ground-sequence.png`, [{ label: [`${w.name} front`, 'ground, looking up'], files, captions: caps }], 400);
    // from orbit: the camera over the system's far side, looking back down at the line
    const mid = (best.i0 + 7) % W;
    await c.pose(w.body, best.lat, G.lonOf(mid), 290, 90, -34, 0, 330); await c.frames(6); await c.shot(`${w.name}-front-orbit.png`, 2);
    await c.pose(w.body, best.lat, G.lonOf(mid), 60, 90, -16, 0, 150); await c.frames(6); await c.shot(`${w.name}-front-60km.png`, 2);
    c.fs.writeFileSync(c.path.join(c.OUT, `${w.name}-front.json`), JSON.stringify({ line: best, stations: recs }, null, 1));
  }
}
