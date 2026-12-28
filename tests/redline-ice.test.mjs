// The Redline Burn in the ice giant beside Mavis 1102 (src/flight/redline.js; docs/redline/README.md "Other giants"): its gravity is
// a quarter of Mavis 1102's, so the drive holds far deeper and the danger zone there is the hull's rating, not the drive's grip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { iceGiantAt } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, v3, atLatLon } from '../src/flight/world3d.js';
import { makeCraft, ortho, flyStep } from '../src/flight/craft.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { airAt, PA_PER_BAR } from '../src/flight/atmosphere.js';
import { deepAir, redlineView } from '../src/flight/redline.js';

const at = iceGiantAt(MW1_SEED, data.space);
const scene = () => { const sc = systemScene(MW1_SEED, at.systemId, data.space, 1e6); sc.t = 0; sc.mt = 1000; return sc; };
function shipAt(sc, depth) {
  const b = sc.byId[at.bodyId], c = makeCraft('ship', [0, 0, 0]);
  Object.assign(c, { type: 'survey', spec: SHIP_TYPES.survey.spec, ratedBar: SHIP_TYPES.survey.ratedBar, hull: 1, fuel: 1, heat: 0.2, gear: false });
  const n = atLatLon(b, 0.27, 1.0), o = ortho(v3.cross(n, [0, 0, 1]), n);
  Object.assign(c, { fr: { kind: 'spin', id: b.id }, p: v3.mul(n, b.R - depth), f: o.f, r: o.r, u: o.u, v: [0, 0, 0], mode: 'normal', throttle: 0 });
  return { c, b };
}
const fly = (sc, c, secs, at = {}) => { const dt = 1 / 30, m = Object.entries(at).map(([k, f]) => [+k, f]); for (let i = 0; i < secs * 30; i++) { sc.t += dt; for (const x of m) if (x[1] && sc.t >= x[0]) { x[1](c); x[1] = null; } flyStep(sc, c, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, dt); if ((c.hull ?? 1) <= 0) break; } };
const barAt = (b, depth) => airAt(b, v3.mul(atLatLon(b, 0.27, 1.0), b.R - depth), 1000).pressurePa / PA_PER_BAR;

test('the ice giant: the drive holds well past where it fails in Mavis 1102 (6 bar), and the zone begins near the hull\'s rating', () => {
  const sc = scene(), b = sc.byId[at.bodyId], c = shipAt(sc, 0).c;
  assert.equal(b.type, 'ice_giant');
  assert.ok(b.g < 8, `g ${b.g}`);
  const zoneKm = [...Array(400)].map((_, i) => i).find((d) => deepAir(c, barAt(b, d), b.g).zone), bar = barAt(b, zoneKm);
  assert.ok(bar > 8 && bar <= SHIP_TYPES.survey.ratedBar, `the zone from ${bar.toFixed(1)} bar (${zoneKm} km down)`);
  assert.ok(deepAir(c, 6.5, b.g).grip > 0.2, 'the drive still has grip at 6.5 bar');
});

test('the ice giant: in the zone the HUD offers the burn, and a lit burn climbs out and is cut', () => {
  const sc = scene(), b = sc.byId[at.bodyId];
  const zoneKm = [...Array(400)].map((_, i) => i).find((d) => deepAir(shipAt(sc, 0).c, barAt(b, d), b.g).zone);
  const { c } = shipAt(sc, zoneKm + 4); // (just inside the zone, under the hull's rating)
  fly(sc, c, 1);
  const v = redlineView(c, sc.t);
  assert.ok(v && v.zone, 'in the zone');
  assert.ok(c.redline.margin && c.redline.margin.level !== 'red', `margin ${c.redline.margin && c.redline.margin.level}`);
  const d0 = v3.len(c.p) - b.R;
  fly(sc, c, 60, { 1.5: (x) => { x.rlAsk = 'toggle'; } });
  assert.ok(c.redline.t > 0, 'it burned');
  assert.equal(c.redline.on, false, 'and it was cut');
  assert.ok(c.redline.ctx && c.redline.ctx.safe, 'out of danger');
  assert.ok(v3.len(c.p) - b.R > d0 + 0.3, `climbed from ${d0.toFixed(1)} to ${(v3.len(c.p) - b.R).toFixed(1)} km`);
  // past the hull's rating, a quarter of Mavis 1102's gravity means a long climb (the air's scale height is four times
  // as tall): the margin says red, honestly
  const sc2 = scene(), deep = shipAt(sc2, 200).c;
  fly(sc2, deep, 1);
  assert.equal(deep.redline.margin.level, 'red');
});
