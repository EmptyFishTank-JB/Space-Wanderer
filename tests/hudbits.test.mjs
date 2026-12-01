// Small things on the HUD and in the views: the star named, and the like.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { systemScene } from '../src/flight/world3d.js';
import { neighbors } from '../src/space/galaxy.js';

const space = JSON.parse(readFileSync(new URL('../data/space.json', import.meta.url)));

test('the star goes by its system\'s name, the primary " A" where a companion is " B"', () => {
  let alone = 0, pair = 0;
  for (const s of neighbors(7, [0, 0, 0], 20, space).slice(0, 40)) {
    const sc = systemScene(7, s.id, space, 0);
    if (sc.sys.star.companion) { pair++; assert.equal(sc.star.name, `${sc.sys.name} A`); } else { alone++; assert.equal(sc.star.name, sc.sys.name); }
  }
  assert.ok(alone && pair, `${alone} alone, ${pair} with a companion`);
});

test('the reticle: a cross, a dot or none, as the options set it', async () => {
  const { RETICLES, reticle, setReticle } = await import('../src/flight/hud.js');
  assert.deepEqual(RETICLES, ['cross', 'dot', 'off']);
  setReticle('dot'); assert.equal(reticle(), 'dot');
  setReticle('off'); assert.equal(reticle(), 'off');
  setReticle('nonsense'); assert.equal(reticle(), 'cross', 'anything else is the cross');
});
