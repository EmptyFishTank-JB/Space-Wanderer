// Frame ms on this (software) card, the layers against the old deck and the sheet, at 50 km, 10 km, among the clouds and on the ground: relative numbers (the sheet is 1). The looks are switched in the page
// (the gates read the address a frame, history.replaceState changes it) and measured in turn, twice round, so the load of the machine is shared by all of them.
const LOOKS = [['sheet', '?cloud3d=0'], ['old deck (volume high)', '?cloudlayers=low'], ['old deck (volume low)', '?cloudlayers=low&cloud3d=low'], ['layers (high)', ''], ['layers (low)', '?cloud3d=low']];
export async function run(c) {
  const w = c.WORLDS[0], res = {};
  await c.open(w);
  await c.pose(w.body, 20, 100, 3, 90, 5); await c.frames(4);
  const spot = (await c.spots(w, (v) => (v[7] > 0.4 && v[3] < 0.3 ? v[7] + 0.5 * v[0] : 0), { sun: 0.7, tol: 0.3, n: 1 }))[0];
  if (!spot) return console.log('no spot');
  const poses = [['50 km', 50, -22, 110], ['10 km', 10, -15, 40], ['among clouds', 1.9, 3, 0.3], ['ground', 0.02, 30, 0]];
  const setLook = (q) => c.p.evaluate((q) => { const u = new URL(location.href); u.search = (u.search.replace(/[?&](cloud3d|cloudlayers)=\w+/g, '') + (q ? '&' + q.slice(1) : '')).replace(/^&/, '?'); history.replaceState(null, '', u.toString()); }, q);
  for (const [pn, alt, pitch, back] of poses) {
    await c.pose(w.body, spot.lat, spot.lon, alt, 90, pitch, 0, back); await c.frames(3);
    const acc = {};
    for (let rep = 0; rep < 2; rep++) for (const [name, q] of LOOKS) {
      await setLook(q); await c.frames(3);
      const t = await c.ms(5); (acc[name] ||= []).push(t);
    }
    res[pn] = Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(0)]));
    const base = res[pn].sheet; res[pn].relative = Object.fromEntries(Object.entries(res[pn]).map(([k, v]) => [k, +(v / base).toFixed(2)]));
    console.log('perf', pn, JSON.stringify(res[pn]));
  }
  c.fs.writeFileSync(c.path.join(c.OUT, 'perf.json'), JSON.stringify(res, null, 1));
}
