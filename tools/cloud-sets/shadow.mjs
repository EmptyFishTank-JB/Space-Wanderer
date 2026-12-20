// The ground's shade under the clouds, before and after: the same pose over land under each genus that should darken it (nimbostratus, altostratus, cirrus with cirrostratus, cumulonimbus, cumulus) and over
// clear land, once with the old coarse field of the low deck (?cloudshadow=0) and once with the card's own, from the full weather volume. The looks are switched in the page (the gates read the address a frame).
//   --worlds ...  [--only ns,as,ci,cb,cu,clear]
const KINDS = [
  ['nimbostratus', 'ns', (v) => (v[11] > 40 && v[3] > 0.9 ? v[3] - 0.3 * v[6] : 0), { alt: 0.02, pitch: 6 }],
  ['altostratus', 'as', (v) => (v[11] > 40 && v[2] > 0.9 && v[3] < 0.15 ? v[2] - v[3] : 0), { alt: 0.15, pitch: -3 }],
  ['cirrus and cirrostratus', 'ci', (v) => (v[11] > 40 && v[0] > 0.5 && v[1] > 0.4 && v[2] < 0.2 && v[3] < 0.1 ? v[0] + v[1] : 0), { alt: 0.15, pitch: -3 }],
  ['cumulonimbus', 'cb', (v) => (v[11] > 40 && v[6] > 0.5 && v[3] < 0.3 ? v[6] : 0), { alt: 3, pitch: -8, back: 12 }],
  ['cumulus', 'cu', (v) => (v[11] > 40 && v[7] > 0.5 && v[3] < 0.1 && v[2] < 0.1 ? v[7] : 0), { alt: 0.8, pitch: -8 }],
  ['clear', 'clear', (v) => (v[11] > 40 && v[7] < 0.08 && v[0] < 0.08 && v[2] + v[3] + v[6] < 0.05 && v[1] < 0.05 ? 1 - v[12] : 0), { alt: 0.15, pitch: -3 }],
];
export async function run(c) {
  const only = c.opt('--only', '').split(',').filter(Boolean), setLook = (q) => c.p.evaluate((q) => { const u = new URL(location.href); u.search = (u.search.replace(/[?&]cloudshadow=\w+/g, '') + (q ? '&' + q : '')).replace(/^&/, '?'); history.replaceState(null, '', u.toString()); }, q);
  const stat = [], fieldsOut = {};
  for (const w of c.WORLDS) {
    await c.open(w, '&gpufx=1'); // (the card's own effects: the ground's cloud shade is one of them, on by default on a real card, ?gpufx=1 on this software one)
    await c.pose(w.body, 20, 100, 3, 90, 5); await c.frames(4);
    const rows = [];
    for (const [name, key, score, cam] of KINDS) {
      if (only.length && !only.includes(key)) continue;
      // (--ns-spot lat,lon: the descent's land under nimbostratus, taken at the same place so the pictures can be set side by side)
      const fixed = key === 'ns' && c.opt('--ns-spot', '') ? c.opt('--ns-spot', '').split(',').map(Number) : null;
      const sp = fixed ? { lat: fixed[0], lon: fixed[1], sun: await c.sunAt(w.body, fixed[0], fixed[1]) } : (await c.spots(w, score, { sun: 0.6, tol: 0.4, n: 1 }))[0];
      if (!sp) { console.log(w.name, name, 'no spot'); continue; }
      await c.pose(w.body, sp.lat, sp.lon, cam.alt, 90, cam.pitch, 0, cam.back || 0);
      const files = [], means = [], fields = {};
      for (const [look, q] of [['old', 'cloudshadow=0'], ['new', '']]) {
        await setLook(q); await c.frames(5);
        const file = `${w.name}-shadow-${key}-${look}.png`;
        const buf = await c.shot(file, 2); files.push(file);
        means.push(await c.lumaMean(buf, 0.0, 1.0, 0.5, 1.0)); // (the lower half: the ground)
        fields[look] = await c.p.evaluate(async () => { const { gpuSea } = await import('/src/flight/gpu-sea-draw.js'), S = gpuSea(), b = window.__rend && window.__rend.cloudBuf; return { gpu: S && S.debugShadow ? Array.from(S.debugShadow() || []) : [], coarse: b ? Array.from(b) : [] }; });
      }
      await setLook('');
      await c.pose(w.body, sp.lat, sp.lon, cam.alt, 90, 38, 0, cam.back || 0); await c.frames(4);
      files.push(`${w.name}-shadow-${key}-sky.png`); await c.shot(files[2], 2);
      console.log(w.name, name, `lat ${sp.lat.toFixed(1)} lon ${sp.lon.toFixed(1)} sun ${sp.sun.toFixed(2)} ground luma old ${means[0].toFixed(1)} new ${means[1].toFixed(1)}`);
      // (the fields themselves: the old coarse one (read from the processor's buffer on the old frames) and the card's (read back for this picture only), their means over the nodes the sun reaches)
      const mean = (a) => (a && a.length ? +(a.reduce((x, y) => x + y, 0) / a.length / 255).toFixed(3) : null), lo = (a) => (a && a.length ? +(Math.min(...a) / 255).toFixed(3) : null);
      const fo = { old: mean(fields.old.coarse), new: mean(fields.new.gpu), oldMin: lo(fields.old.coarse), newMin: lo(fields.new.gpu) };
      console.log('   field mean lit', JSON.stringify(fo));
      fieldsOut[`${w.name}:${key}`] = { old: fields.old.coarse, new: fields.new.gpu };
      stat.push({ field: fo, world: w.name, genus: name, lat: sp.lat, lon: sp.lon, sun: sp.sun, groundLumaOld: +means[0].toFixed(1), groundLumaNew: +means[1].toFixed(1) });
      rows.push({ label: [name, `${sp.lat.toFixed(0)}, ${sp.lon.toFixed(0)}`], files, captions: ['old coarse field', 'weather volume', 'the sky overhead'] });
    }
    if (rows.length) await c.strip(`${w.name}-shadow-strip.png`, rows, 400);
  }
  c.fs.writeFileSync(c.path.join(c.OUT, 'shadow.json'), JSON.stringify(stat, null, 1));
  // the fields as pictures: a row a kind, old then new, 49 x 28 nodes each at 8 px a node
  const kinds = Object.keys(fieldsOut);
  if (kinds.length) {
    const b64 = await c.p.evaluate(async ([F, kinds]) => { const S = 8, cv = new OffscreenCanvas(2 * 49 * S + 30, kinds.length * 28 * S + 6 * kinds.length), g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height); g.font = '12px sans-serif'; kinds.forEach((k, r) => { ['old', 'new'].forEach((l, cI) => { const a = F[k][l]; if (!a || !a.length) return; for (let j = 0; j < 28; j++) for (let i = 0; i < 49; i++) { const v = a[j * 49 + i]; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(cI * (49 * S + 30) + i * S, r * (28 * S + 6) + j * S, S, S); } g.fillStyle = '#f0c040'; g.fillText(`${k.split(':')[1]} ${l}`, cI * (49 * S + 30) + 4, r * (28 * S + 6) + 14); }); }); const bl = await cv.convertToBlob({ type: 'image/png' }), u = new Uint8Array(await bl.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }, [fieldsOut, kinds]);
    c.fs.writeFileSync(c.path.join(c.OUT, 'earth1-shadow-fields.png'), Buffer.from(b64, 'base64'));
  }
}
