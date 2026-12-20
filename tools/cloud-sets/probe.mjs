// One picture: --pose lat,lon(deg),alt km,heading deg,pitch deg [--sun elevation: searches the longitude for it] [--name file]
export async function run(c) {
  const w = c.WORLDS[0];
  await c.open(w, c.opt('--extra', ''));
  let [lat, lon, alt, head, pitch] = c.opt('--pose', '20,100,3,90,5').split(',').map(Number);
  const sun = c.opt('--sun', '');
  if (sun !== '') { let best = 0, bd = 9; for (let k = 0; k < 72; k++) { const l = k * 5, d = Math.abs((await c.sunAt(w.body, lat, l)) - +sun); if (d < bd) { bd = d; best = l; } } lon = best; }
  await c.pose(w.body, lat, lon, alt, head, pitch);
  await c.p.evaluate((m) => { window.__c3dbg = +m; }, c.opt('--dbg', '0'));
  await c.frames(6);
  if (c.args.includes('--shade')) console.log('shade', JSON.stringify(await c.p.evaluate(async () => { const { gpuSea } = await import('/src/flight/gpu-sea-draw.js'), S = gpuSea(), a = S && S.debugShadow ? S.debugShadow() : null; return { err: S && S.error, fails: S && S.fails, shade: !!(S && S.shade), n: a && a.length, min: a && Math.min(...a), mean: a && a.reduce((x, y) => x + y, 0) / a.length, fx: window.__rend && window.__rend.stats && window.__rend.stats.gpuGround && window.__rend.stats.gpuGround.fx }; })));
  const t = await c.ms(3);
  await c.shot(c.opt('--name', 'probe.png'), 2);
  console.log('probe', w.name, { lat, lon, alt, head, pitch }, 'sun', (await c.sunAt(w.body, lat, lon)).toFixed(2), 'ms', t.toFixed(0));
}
