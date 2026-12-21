// The drives were renamed (supercruise → gravity drive, frame shift drive → warp drive). Saves from before keep loading:
// a flight saved the old way (fixtures/pre-rename-flight.json), controls bound under the old action ids, a profile with
// the old module id. And no player-facing old word is left in src/.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { data } from './helpers.mjs';
import { loadFlight, unpackSession, saveFlight, FLIGHT_KEY } from '../src/flight/savegame.js';
import { migrateFlightSave, migrateControls, migrateProfile, migrateCraft } from '../src/persist/rename-drives.js';
import { MemoryStorage } from '../src/persist/snapshot.js';
import { loadControls, controls, saveControls } from '../src/ui/controls.js';
import { loadProfile } from '../src/flight/career.js';
import { flyStep } from '../src/flight/craft.js';
import { shipModules } from '../src/flight/shipsys.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const OLD = () => JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'pre-rename-flight.json'), 'utf8'));

test('the fixture is a save from before the rename: the old words are in it', () => {
  const o = OLD();
  assert.equal(o.ship.mode, 'super'); assert.equal(o.ship.fsdCool, 431); assert.ok('fsd' in o.ship.off);
});

test('a flight saved before the rename loads, with the new words, and flies on', () => {
  const st = new MemoryStorage();
  st.setItem(FLIGHT_KEY, JSON.stringify(OLD()));
  const o = loadFlight(st);
  assert.ok(o, 'a valid save still');
  assert.equal(o.ship.mode, 'gravity');
  assert.equal(o.ship.warpCool, 431); assert.equal(o.ship.fsdCool, undefined);
  assert.deepEqual(o.ship.off, { warp: false, scoop: true });
  const s = unpackSession(o, data.space);
  assert.equal(s.ship.mode, 'gravity'); assert.equal(s.ship.sc, 1200);
  for (let i = 0; i < 30; i++) flyStep(s.scene, s.ship, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, 1 / 30);
  assert.ok(Number.isFinite(s.ship.p[0]) && s.ship.sc > 0, 'still in gravitational cruise, going');
  // saved again, it is in the new words only
  const out = new MemoryStorage(); saveFlight(o, out);
  assert.ok(!/"super"|fsd/.test(out.getItem(FLIGHT_KEY)));
});

test('unpackSession alone brings an old save up to date too, and a new save is left as it is', () => {
  const s = unpackSession(OLD(), data.space);
  assert.equal(s.ship.mode, 'gravity'); assert.equal(s.ship.warpCool, 431);
  const again = migrateFlightSave(JSON.parse(JSON.stringify(migrateFlightSave(OLD()))));
  assert.deepEqual(again, migrateFlightSave(OLD()), 'idempotent');
  const c = { mode: 'gravity', warpCool: 5, off: { warp: true } };
  assert.deepEqual(migrateCraft({ ...c, off: { ...c.off } }), c);
});

test('controls bound under the old action ids carry over to the new ones', () => {
  const st = new MemoryStorage();
  st.setItem('terrarium.controls', JSON.stringify({ v: 2, kv: 2,
    bind: { 'ship.sc': { mods: [], b: 5 }, 'ship.sconly': { mods: [3], b: 7 } },
    bind2: { 'ship.sc': { mods: [], b: 9 } },
    keys: { 'ship.sc': ['x', null], 'ship.sconly': ['y', 'z'] } }));
  loadControls(st);
  assert.equal(controls.bind['ship.drive'].b, 5);
  assert.equal(controls.bind['ship.gravity'].b, 7); assert.deepEqual(controls.bind['ship.gravity'].mods, [3]);
  assert.equal(controls.bind2['ship.drive'].b, 9);
  assert.deepEqual(controls.keys['ship.drive'], ['x', null]); assert.deepEqual(controls.keys['ship.gravity'], ['y', 'z']);
  assert.ok(!('ship.sc' in controls.bind) && !('ship.sconly' in controls.keys));
  saveControls();
  assert.ok(!/ship\.sc"|ship\.sconly/.test(st.getItem('terrarium.controls')), 'saved again under the new ids');
  const o = migrateControls({ bind: { 'ship.drive': { b: 1 }, 'ship.sc': { b: 2 } } });
  assert.equal(o.bind['ship.drive'].b, 1, 'a new binding is not overwritten by an old one');
});

test('a profile and a ship with the old module id read as the warp core', () => {
  const st = new MemoryStorage();
  st.setItem('terrarium.pilot', JSON.stringify({ v: 1, credits: 77, outfit: {}, wear: { fsd: 0.5, plant: 0.9 } }));
  const p = migrateProfile({ outfit: { fsd: 'x' }, wear: { fsd: 0.5 } });
  assert.deepEqual(p.wear, { warp: 0.5 }); assert.deepEqual(p.outfit, { warp: 'x' });
  const lp = loadProfile(st); assert.equal(lp.credits, 77); assert.deepEqual(lp.wear, { warp: 0.5, plant: 0.9 });
  const mods = shipModules({ outfit: {} }, { hull: 1 }, null);
  assert.ok(mods.some((m) => m.id === 'warp' && m.name === 'Warp drive') && !mods.some((m) => m.id === 'fsd'));
});

// the words a player reads: none of the old ones in src/ (the migration, which names what a save holds, is excepted; so are
// the GLSL variable FSD, the sky's forward-scatter dust, and astronomy's "supergiant")
function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'hd') yield* walk(p); } else if (/\.(js|mjs|json|html|css)$/.test(e.name)) yield p;
  }
}
test('no supercruise, frame shift or FSD text is left in src/', () => {
  const root = path.join(here, '..', 'src'), bad = [];
  for (const f of walk(root)) {
    if (f.endsWith('rename-drives.js')) continue;
    const glsl = /gpu-(sea|ocean)-glsl/.test(f);
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (line.length > 4000) return;
      if (/supercruise|frame[- ]shift/i.test(line) || (!glsl && /\bFSD\b/i.test(line))) bad.push(`${path.relative(root, f)}:${i + 1}: ${line.trim().slice(0, 80)}`);
    });
  }
  assert.deepEqual(bad, []);
});
