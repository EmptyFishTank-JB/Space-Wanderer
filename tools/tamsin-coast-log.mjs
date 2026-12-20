// Height along an approach to Tamsin's nearest coast from Port Merrow: the walk from 6 km out at sea in to 6 km inland, every 500 m: wetAt, relief() (what the ship collides with),
// seaBedAt (the visual floor) and the port's own height. Run before and after a terrain change to see a cliff at the shore.
//   node tools/tamsin-coast-log.mjs > docs/worlds/tamsin-cliff/coast-log-after.txt
import { data } from '../tests/helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, relief, wetAt, seaBedAt, v3 } from '../src/flight/world3d.js';

const at = mavisAt(MW1_SEED, data.space), scene = systemScene(MW1_SEED, at.systemId, data.space, 0);
const body = scene.byId.pw, site = scene.bases.find((b) => b.city);
const e = v3.norm(v3.cross([0, 1, 0], site.nb)), f = v3.cross(site.nb, e);
const mv = (a, d) => { const t = v3.add(v3.mul(e, Math.cos(a)), v3.mul(f, Math.sin(a))); return v3.norm(v3.add(v3.mul(site.nb, Math.cos(d / body.R)), v3.mul(t, Math.sin(d / body.R)))); };
console.log(`Tamsin: relief ${body.relief.toFixed(2)} km, port at ${(site.h * 1000).toFixed(0)} m`);
let best = null;
for (let a = 0; a < 72; a++) for (let d = 0; d <= 450; d += 1) if (wetAt(body, mv((a / 72) * Math.PI * 2, d))) { if (!best || d < best.d) best = { a: (a / 72) * Math.PI * 2, d }; break; }
console.log(`nearest sea: ${best ? best.d + ' km from the port' : 'none within 450 km'}`);
if (best) {
  console.log('km-from-port  wet  relief(m)  seabed(m)');
  let worst = 0, prev = null;
  for (let d = best.d - 6; d <= best.d + 6; d += 0.5) {
    const n = mv(best.a, d), h = relief(body, n) * 1000, sb = seaBedAt(body, n), r = prev == null ? 0 : Math.abs(h - prev);
    worst = Math.max(worst, r); prev = h;
    console.log(`${d.toFixed(1).padStart(8)} ${wetAt(body, n) ? 'sea ' : 'land'} ${h.toFixed(0).padStart(9)} ${sb == null ? '     n/a' : (sb * 1000).toFixed(0).padStart(9)}`);
  }
  console.log(`biggest step between 500 m samples: ${worst.toFixed(0)} m`);
}
