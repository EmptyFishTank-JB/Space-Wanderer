// Mining: what a rock holds, richer at the busier sites, and the beam finding the nearest rock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rockContent, beamHit, ORES, MINE_RANGE } from '../src/flight/mining.js';
import { OUTFIT, outfitK, fit, newProfile } from '../src/flight/career.js';

const rock = (seed, r = 0.08) => ({ id: `r${seed}`, seed, r, p: [0, 0, 0] });

test('a rock holds one ore, the same every time, and a bigger rock gives up more', () => {
  const a = rockContent(rock(12345)), b = rockContent(rock(12345));
  assert.deepEqual(a, b);
  assert.ok(ORES.includes(a.ore) && a.pct >= 8 && a.pct <= 60 && a.yield >= 1 && a.yield <= 6);
  let small = 0, big = 0;
  for (let s = 1; s < 400; s++) { small += rockContent(rock(s, 0.03)).yield; big += rockContent(rock(s, 0.25)).yield; }
  assert.ok(big > small * 1.5, `${big} fragments from the big rocks, ${small} from the small`);
});

test('the richer the site, the more precious and rare ore', () => {
  const tally = (intensity) => { let rich = 0; for (let s = 1; s < 3000; s++) if (rockContent(rock(s * 7919), intensity).ore.tier > 0) rich++; return rich; };
  const low = tally('Low'), haz = tally('Hazardous');
  assert.ok(haz > low * 1.3, `${haz} rich rocks at a hazardous site, ${low} at a low one`);
});

test('the beam stops at the first rock in its way, within its reach', () => {
  const rocks = [{ id: 'far', p: [0.4, 0, 0], r: 0.05 }, { id: 'near', p: [0.2, 0, 0], r: 0.05 }, { id: 'aside', p: [0.1, 0.3, 0], r: 0.05 }];
  const h = beamHit([0, 0, 0], [1, 0, 0], rocks);
  assert.equal(h.rock.id, 'near');
  assert.ok(Math.abs(h.t - 0.15) < 1e-9);
  assert.deepEqual(h.n.map((v) => Math.round(v * 1000) / 1000), [-1, 0, 0]);
  assert.equal(beamHit([0, 0, 0], [0, 0, 1], rocks), null, 'nothing that way');
  assert.equal(beamHit([0, 0, 0], [1, 0, 0], [{ id: 'x', p: [MINE_RANGE + 0.2, 0, 0], r: 0.05 }]), null, 'out of reach');
});

test('a mining laser can be bought at outfitting', () => {
  const p = newProfile();
  p.credits = 10000;
  assert.ok(OUTFIT.mining.some((o) => o.id === 'mining'));
  assert.match(fit(p, 'mining', 'mining'), /Fitted: Mining laser/);
  assert.equal(p.outfit.mining, 'mining');
  assert.equal(outfitK(p).mining, 1);
});
