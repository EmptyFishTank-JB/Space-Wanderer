// The gate: ?models=hd (the default) and ?models=classic, a model not loaded yet, and the hand-coded mesh as the fallback everywhere (the card's entry,
// the shipyard's preview, the processor's meshes, which never change).
import test from 'node:test';
import assert from 'node:assert/strict';
import { meshOf } from '../src/flight/gpu-models.js';
import * as M from '../src/flight/models.js';
import { modelsMode, setModelsMode, hdOn, hdModel, hdMeshOf, hdPreviewFaces, loadHdModel, HD_SHIPS } from '../src/models/index.js';

const withSearch = (q, fn) => { const had = Object.getOwnPropertyDescriptor(globalThis, 'location'); Object.defineProperty(globalThis, 'location', { value: { search: q }, configurable: true }); try { return fn(); } finally { if (had) Object.defineProperty(globalThis, 'location', had); else delete globalThis.location; } };
test.afterEach(() => setModelsMode(null));

test('the default is hd; ?models=classic gives the old meshes; anything else is hd', () => {
  setModelsMode(null);
  assert.equal(modelsMode(), 'hd'); assert.equal(hdOn(), true);
  assert.equal(withSearch('?models=classic', () => modelsMode()), 'classic');
  assert.equal(withSearch('?skipmenu=1&models=classic&x=1', () => modelsMode()), 'classic');
  assert.equal(withSearch('?models=hd', () => modelsMode()), 'hd');
  assert.equal(withSearch('?models=whatever', () => modelsMode()), 'hd');
  assert.equal(withSearch('?xmodels=classic', () => modelsMode()), 'hd', 'the parameter\'s own name');
  setModelsMode('classic'); assert.equal(modelsMode(), 'classic', 'set by code (a test, a settings screen) over the address');
  setModelsMode('nonsense'); assert.equal(modelsMode(), 'hd');
});

test('classic: no model answers, the card\'s entry and the preview give the hand-coded mesh', async () => {
  await loadHdModel('courser');
  setModelsMode('classic');
  assert.equal(hdModel('courser'), null); assert.equal(hdMeshOf({ mesh: 'courser' }, { dm: 40, focal: 230 }), null); assert.equal(hdPreviewFaces('courser'), null);
  const r = meshOf({ id: 's', mesh: 'courser' }, M, { dm: 40, focal: 230 });
  assert.equal(r.src, M.shipTypeMesh('courser')); assert.equal(r.label, 'courser');
  setModelsMode('hd');
  assert.ok(hdModel('courser')); assert.ok(hdPreviewFaces('courser').length > 1000);
});

test('hd before the module has loaded: the hand-coded mesh, then the built one', async () => {
  // a fresh registry state: the base's tower has not been asked for in this process
  setModelsMode('hd');
  const first = hdMeshOf({ mesh: 'base' }, { dm: 100, focal: 230 }, M);
  if (first === null) { assert.equal(meshOf({ id: 'b', mesh: 'base' }, M, { dm: 100, focal: 230 }).label, 'base'); await loadHdModel('control-tower'); }
  assert.match(meshOf({ id: 'b', mesh: 'base' }, M, { dm: 100, focal: 230 }).label, /^base:hd/);
});

test('the hand-coded meshes themselves never change (what the processor and the holograms draw)', () => {
  setModelsMode('hd');
  const c = M.courserMesh();
  assert.ok(c.length < 400 && c.every((f) => f.pts && f.c), 'a few hundred polygons, no texture'); assert.equal(M.shipTypeMesh('courser'), c);
  assert.ok(!c.some((f) => f.tex));
  assert.deepEqual(HD_SHIPS, ['courser']);
});

test('a module that fails to load leaves the hand-coded mesh (and does not throw)', async () => {
  const { HD_MODULES } = await import('../src/models/index.js');
  HD_MODULES.broken = () => Promise.reject(new Error('no such file'));
  assert.equal(await loadHdModel('broken'), null);
  assert.equal(hdModel('broken'), null);
  delete HD_MODULES.broken;
});
