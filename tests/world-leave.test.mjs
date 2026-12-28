// Leaving a system lets go of what was being made for its worlds (src/flight/world-prep.js leaveWorlds, called through src/render/resource-life.js systemLeft from
// continuum.js commitArrival; docs/crash-memory/README.md): an unfinished job held its half-built plates or maps for the session, and a system's fine maps were only
// let go while it was the live one. The new system's own jobs and every world's base maps stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance } from '../src/flight/world3d.js';
import { prepTick, leaveWorlds, prepJobCount } from '../src/flight/world-prep.js';
import { textureNow, hiTextureJob, textureHasHi, textureReady } from '../src/render/celestial.js';
import { systemLeft } from '../src/render/resource-life.js';

const sceneOf = (id) => { const sc = systemScene(MW1_SEED, id, data.space, 0); advance(sc, 0); return sc; };
const plateWorlds = (sc) => sc.bodies.filter((b) => b.b && b.texSeed !== undefined && b.relief > 0 && b.kind !== 'star');

test('a system left: its unfinished jobs go, the new system\'s stay; its fine maps go, its base maps stay', () => {
  const A = sceneOf('mw1:0.-6.-2.3'), B = sceneOf('real:sol');
  // a few frames of A's worlds being made, with a budget too small to finish them: jobs held
  const w = plateWorlds(A)[0];
  for (let k = 0; k < 3; k++) prepTick(A, [w.c[0] + w.R * 3, w.c[1], w.c[2]], 0.016, { budgetMs: 0.2 });
  const heldA = prepJobCount();
  assert.ok(heldA > 0, 'A has jobs under way');
  // and a fine map of one of A's worlds, built whole
  const hiW = A.bodies.find((b) => b.type === 'earth_like');
  textureNow(hiW.b, hiW.texSeed);
  const g = hiTextureJob(hiW.b, hiW.texSeed); if (g) while (!g.next().done);
  assert.ok(textureHasHi(hiW.b, hiW.texSeed));
  // B's own job begun
  const wb = B.byId.earth;
  prepTick(B, [wb.c[0] + wb.R * 3, wb.c[1], wb.c[2]], 0.016, { budgetMs: 0.2 });
  const before = prepJobCount();
  const r = leaveWorlds(B);
  assert.ok(r.jobs > 0, `A's jobs let go (${r.jobs} of ${before})`);
  assert.ok(prepJobCount() >= 1, 'B\'s job kept');
  assert.equal(textureHasHi(hiW.b, hiW.texSeed), false, 'A\'s fine map let go');
  assert.ok(textureReady(hiW.b, hiW.texSeed), 'A\'s base map kept (a return finds it)');
  assert.deepEqual(leaveWorlds(B), { jobs: 0, hi: 0 }, 'nothing more the second time');
});

test('the switch\'s hook reaches world-prep (systemLeft with the new scene)', () => {
  const A = sceneOf('mw1:0.-6.-2.3'), B = sceneOf('real:sol');
  const w = plateWorlds(A)[1] || plateWorlds(A)[0];
  prepTick(A, [w.c[0] + w.R * 3, w.c[1], w.c[2]], 0.016, { budgetMs: 0.2 });
  assert.ok(prepJobCount() > 0);
  systemLeft('mw1:0.-6.-2.3', 'real:sol', B);
  const left = prepJobCount();
  leaveWorlds(B);
  assert.equal(prepJobCount(), left, 'already let go by the hook');
});
