// The weather field of a world on the card (GpuSea.debugWeather): per genus statistics and a map (lat -85..85, lon 0..360): system, humidity, instability, then the genera's cover.
const NAMES = ['cirrus', 'cirrostratus', 'altostratus', 'nimbostratus', 'altocumulus', 'cirrocumulus', 'cumulonimbus', 'cumulus', 'system', 'humidity', 'instability', 'terrain m', 'map cover', 'stratus share', 'lift', 'lee'];
export async function run(c) {
  const out = {};
  for (const w of c.WORLDS) {
    await c.open(w);
    await c.pose(w.body, 20, 100, 3, 90, 5);
    await c.frames(4);
    const nx = 192, ny = 96, g = await c.wxGrid(w.body, -85, 85, 0, 360, nx, ny, +c.opt('--sun', '0.7'));
    if (!g) { console.log('no debugWeather'); continue; }
    const st = {};
    NAMES.forEach((n, k) => { let s = 0, mx = -1e9, mn = 1e9, big = 0; for (let i = 0; i < nx * ny; i++) { const v = g[i * 16 + k]; s += v; mx = Math.max(mx, v); mn = Math.min(mn, v); if (v > 0.3) big++; } st[n] = { mean: +(s / (nx * ny)).toFixed(3), min: +mn.toFixed(2), max: +mx.toFixed(2), over03: +(big / (nx * ny)).toFixed(3) }; });
    console.log(w.name, JSON.stringify(st));
    out[w.name] = { nx, ny, st };
    const png = await c.p.evaluate(([g, nx, ny]) => {
      const rows = [[8, 9, 10], [0, 1, 2], [3, 4, 5], [6, 7, 12]], cv = document.createElement('canvas'); cv.width = nx * 2; cv.height = ny * 2; const x = cv.getContext('2d'), im = x.createImageData(nx * 2, ny * 2);
      rows.forEach((ch, pi) => { const ox = (pi & 1) * nx, oy = (pi >> 1) * ny; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = ((ny - 1 - j) * nx + i) * 16, o = ((oy + j) * nx * 2 + ox + i) * 4; for (let q = 0; q < 3; q++) im.data[o + q] = Math.max(0, Math.min(255, g[k + ch[q]] * 255)); im.data[o + 3] = 255; } });
      x.putImageData(im, 0, 0); return cv.toDataURL('image/png').split(',')[1];
    }, [g, nx, ny]);
    c.fs.writeFileSync(c.path.join(c.OUT, `${w.name}-weather-map.png`), Buffer.from(png, 'base64'));
    c.fs.writeFileSync(c.path.join(c.OUT, `${w.name}-weather-grid.json`), JSON.stringify({ nx, ny, lat: [-85, 85], lon: [0, 360], names: NAMES, sun: +c.opt('--sun', '0.7'), data: Array.from(g, (v) => +v.toFixed(3)) }));
  }
  c.fs.writeFileSync(c.path.join(c.OUT, 'weather-stats.json'), JSON.stringify(out, null, 1));
}
