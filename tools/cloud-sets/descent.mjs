// The descent strips: orbit 300 km, 50 km, among cirrus (above them at 12 km, then inside), among altocumulus, in a cumulus, under a nimbostratus in rain, on the ground looking up; by day, low sun and dusk.
//   --suns day,low,dusk  --worlds ...  (the places are the weather field's: where each genus dominates, near the sun's height asked)
const SUNS = { day: 0.75, low: 0.3, dusk: 0.07 };
const dom = (v, k, w = 0.5) => { const o = [v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7]]; o[k] = 0; return v[k] - w * Math.max(...o); };
export async function run(c) {
  const suns = c.opt('--suns', 'day,low,dusk').split(',');
  for (const w of c.WORLDS) {
    await c.open(w);
    await c.pose(w.body, 20, 100, 3, 90, 5); await c.frames(4);
    const rows = [];
    for (const sn of suns) {
      const tol = sn === 'dusk' ? 0.05 : 0.1, sun = SUNS[sn];
      const first = async (score) => (await c.spots(w, score, { sun, tol, n: 1 }))[0];
      const ns = await first((v) => (v[3] > 0.5 ? v[3] + 0.3 * v[2] + 0.3 * v[0] : 0)) || await first((v) => (v[8] > 0.4 ? v[8] : 0));
      const ci = await first((v) => (v[0] > 0.5 ? dom(v, 0, 0.3) + 0.3 : 0)), ac = await first((v) => (v[4] > 0.45 ? dom(v, 4, 0.3) + 0.3 : 0)), cu = await first((v) => (v[7] > 0.5 ? v[7] - 0.4 * v[3] + 0.1 : 0));
      const rain = await first((v) => (v[3] > 0.6 ? v[3] : 0));
      console.log(w.name, sn, 'spots', JSON.stringify({ ns: ns && [ns.lat, ns.lon], ci: ci && [ci.lat, ci.lon], ac: ac && [ac.lat, ac.lon], cu: cu && [cu.lat, cu.lon], rain: rain && [rain.lat, rain.lon] }));
      const lcl = (q) => 250 + 2600 * (1 - q.v[9]) ** 1.3 + 700 * 0.7 * (1 - 0.5 * q.v[9]);
      const list = [
        ['300 km', ns || cu, { alt: 300, pitch: -40, back: 330 }], ['50 km', ns || cu, { alt: 50, pitch: -22, back: 110 }],
        ['12 km above cirrus', ci || ns, { alt: 12, pitch: -8, back: 12 }], ['9 km among cirrus', ci || ns, { alt: 9.2, pitch: 3, back: 8 }],
        ['4 km among altocumulus', ac || ns, { alt: 3.9, pitch: 4, back: 5 }], ['in a cumulus', cu || ns, cu ? { alt: (lcl(cu) + 500) / 1000, pitch: 3, back: 0.3 } : { alt: 1.5, pitch: 3, back: 0.3 }],
        ['under nimbostratus', rain || ns, { alt: 0.02, pitch: 8, back: 0 }], ['ground, looking up', cu || ns, { alt: 0.02, pitch: 38, back: 0 }],
      ];
      const files = [], caps = [];
      for (const [name, q, cam] of list) {
        if (!q) continue;
        await c.pose(w.body, q.lat, q.lon, cam.alt, 90, cam.pitch, 0, cam.back);
        await c.frames(5);
        const file = `${w.name}-${sn}-${name.replace(/[ ,]+/g, '-')}.png`;
        await c.shot(file, 2); files.push(file); caps.push(name);
      }
      rows.push({ label: [`${w.name} ${sn}`, `sun ${sun}`], files, captions: caps });
    }
    await c.strip(`${w.name}-descent.png`, rows, 280);
  }
}
