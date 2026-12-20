// Flying into a cumulus: 14 frames along a straight path through the middle of a cell (found in the cumulus field itself), the frame-to-frame difference of each pair (mean and max of the channel's difference), and the
// same pairs for the old deck (?cloudlayers=low) and for a step the size of the whole move.
export async function run(c) {
  const w = c.WORLDS[0];
  for (const look of ['', '&cloudlayers=low']) {
    await c.open(w, look);
    await c.pose(w.body, 20, 100, 3, 90, 5); await c.frames(4);
    const sp = await c.spots(w, (v) => (v[7] > 0.55 && v[3] < 0.2 && v[6] < 0.1 ? v[7] : 0), { sun: 0.7, tol: 0.25, n: 1 });
    if (!sp.length) { console.log('no cumulus spot'); continue; }
    const q = sp[0];
    const cell = { lat: q.lat, lon: q.lon };
    const lcl = 250 + 2600 * (1 - q.v[9]) ** 1.3 + 490 * (1 - 0.5 * q.v[9]);
    console.log(w.name, look || 'layers', 'cell', JSON.stringify(cell), 'lcl', Math.round(lcl));
    const names = [], dists = [4.0, 3.0, 2.2, 1.6, 1.1, 0.75, 0.45, 0.2, 0.0, -0.2, -0.45, -0.75, -1.1, -1.6];
    // (the film grain's own frame-to-frame difference: two pictures of one pose)
    await c.pose(w.body, cell.lat, cell.lon, (lcl + 450) / 1000, 90, 2, 0, dists[0]); await c.frames(4);
    const g1 = await c.shot(`${w.name}-entry-grain-a.png`, 1), g2 = await c.shot(`${w.name}-entry-grain-b.png`, 1), grain = await c.lumaDiff(g1, g2);
    console.log('grain floor', JSON.stringify(grain));
    const bufs = [];
    for (let k = 0; k < dists.length; k++) {
      await c.pose(w.body, cell.lat, cell.lon, (lcl + 450) / 1000, 90, 2, 0, dists[k]);
      await c.frames(4);
      const f = `${w.name}-entry${look ? '-old' : ''}-${String(k + 1).padStart(2, '0')}.png`;
      bufs.push(await c.shot(f, 1)); names.push(f);
    }
    const diffs = []; for (let k = 1; k < bufs.length; k++) diffs.push(await c.lumaDiff(bufs[k - 1], bufs[k]));
    console.log(w.name, look || 'layers', 'frame-to-frame', JSON.stringify(diffs));
    c.fs.writeFileSync(c.path.join(c.OUT, `${w.name}-entry${look ? '-old' : ''}.json`), JSON.stringify({ cell, lclM: lcl, dists, grain, diffs }, null, 1));
    await c.strip(`${w.name}-entry${look ? '-old' : ''}-strip.png`, [{ label: [w.name, look ? 'old deck' : 'layers'], files: names.slice(0, 7), captions: dists.slice(0, 7).map((d) => `${d} km`) }, { label: ['', ''], files: names.slice(7), captions: dists.slice(7).map((d) => `${d} km`) }], 240);
  }
}
