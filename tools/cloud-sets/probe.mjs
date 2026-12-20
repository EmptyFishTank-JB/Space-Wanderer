// One picture: --pose lat,lon(deg),alt km,heading deg,pitch deg [--sun elevation: searches the longitude for it] [--name file]
export async function run(c) {
  const w = c.WORLDS[0];
  await c.open(w);
  let [lat, lon, alt, head, pitch] = c.opt('--pose', '20,100,3,90,5').split(',').map(Number);
  const sun = c.opt('--sun', '');
  if (sun !== '') { let best = 0, bd = 9; for (let k = 0; k < 72; k++) { const l = k * 5, d = Math.abs((await c.sunAt(w.body, lat, l)) - +sun); if (d < bd) { bd = d; best = l; } } lon = best; }
  await c.pose(w.body, lat, lon, alt, head, pitch);
  await c.frames(6);
  const t = await c.ms(3);
  await c.shot(c.opt('--name', 'probe.png'), 2);
  console.log('probe', w.name, { lat, lon, alt, head, pitch }, 'sun', (await c.sunAt(w.body, lat, lon)).toFixed(2), 'ms', t.toFixed(0));
}
