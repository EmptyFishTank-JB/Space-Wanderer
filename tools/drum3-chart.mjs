// The LOD fly-away of the drum as a chart (docs/models/drum3/lod-flyaway.svg), from the measures tools/drum3-shots.mjs --only lod writes: for every distance of a fly-away from 12 km to 1.8 km,
// how far the drum's own pixels are from the finest LOD's picture (of 255), for the crossfade (the game), a hard switch at the same sizes, and the drum2 crossfade before this pass.
//   node tools/drum3-chart.mjs [out.svg]
import fs from 'node:fs';
const root = new URL('../docs/models/', import.meta.url);
const read = (f) => JSON.parse(fs.readFileSync(new URL(f, root), 'utf8'));
const now = read('drum3/lod-flyaway.json'), before = read('drum2/lod-flyaway.json');
const series = [['drum3 crossfade (the game)', now[0], '#e07a2c'], ['drum3 hard switch, same sizes', now[1], '#7a8aa0'], ['drum2 crossfade (before)', before[0], '#3a7bd5']];
const W = 760, H = 380, L = 56, R = 16, T = 28, B = 48, maxY = 24, xs = (d) => L + ((Math.log(12000) - Math.log(d)) / (Math.log(12000) - Math.log(1800))) * (W - L - R), ys = (v) => H - B - (v / maxY) * (H - T - B);
let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="sans-serif" font-size="11"><rect width="${W}" height="${H}" fill="#14171c"/>`;
for (let v = 0; v <= maxY; v += 4) svg += `<line x1="${L}" x2="${W - R}" y1="${ys(v)}" y2="${ys(v)}" stroke="#2b313a"/><text x="${L - 6}" y="${ys(v) + 4}" fill="#9aa4b2" text-anchor="end">${v}</text>`;
for (const d of [12000, 8000, 5000, 3000, 2000]) svg += `<line x1="${xs(d)}" x2="${xs(d)}" y1="${T}" y2="${H - B}" stroke="#2b313a"/><text x="${xs(d)}" y="${H - B + 16}" fill="#9aa4b2" text-anchor="middle">${d / 1000} km</text>`;
svg += `<text x="${L}" y="16" fill="#e8ecf1" font-size="13">The drum's LOD fly-away: distance of its pixels from the finest LOD's (of 255), 12 km to 1.8 km</text>`;
series.forEach(([name, s, col], i) => {
  svg += `<polyline fill="none" stroke="${col}" stroke-width="2" points="${s.rows.map((r) => `${xs(r.d).toFixed(1)},${ys(r.dev).toFixed(1)}`).join(' ')}"/>`;
  svg += `<text x="${L + 8}" y="${H - B - 8 - i * 14}" fill="${col}">${name}: biggest step between frames ${s.maxStep.toFixed(2)} (at ${s.at} m)</text>`;
});
svg += '</svg>\n';
fs.writeFileSync(process.argv[2] || new URL('drum3/lod-flyaway.svg', root), svg);
console.log(series.map(([n, s]) => `${n}: max step ${s.maxStep}`).join('\n'));
