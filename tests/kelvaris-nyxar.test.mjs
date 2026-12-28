// Stage W1 of docs/worlds/kelvaris-nyxar-plan.md: Kelvaris (an ice moon of Mavis 1102), a new ringed outer giant and its
// methane moon Nyxar, one station over Kelvaris, no ports on either world, and everything that was in Gauss 2724 before
// them unchanged. The pinned values were captured from main at 73b7374, before these worlds were added.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { data } from './helpers.mjs';
import { MW1_SEED as SEED } from '../src/space/world.js';
import { mavisAt, KELVARIS, NYXAR, NYXAR_GIANT, keepNextWorld, releaseNextWorlds } from '../src/space/authored.js'; // (keepNextWorld: Gauss 2724 f as generated, before the ice giant: docs/ice-giant)
import { getSystem } from '../src/space/system.js';
import { stationsIn, basesIn } from '../src/space/ports.js';
import { systemScene, v3, wetAt } from '../src/flight/world3d.js';
import { board, ports } from '../src/flight/missions.js';
import { zonesIn } from '../src/flight/conflict.js';
import { poisIn } from '../src/flight/poi.js';
import { gravityCruiseAt } from '../src/flight/traffic.js';
import { ringOf, sitesInSystem } from '../src/flight/rings.js';
import { validSave, unpackSession, packSession, SAVE_VERSION } from '../src/flight/savegame.js';

const sp = data.space, GAUSS = 'mw1:-1.0.0.11', T = 1e6;
const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
const scene = (mt = T) => systemScene(SEED, GAUSS, sp, mt);
const NEW = ['p4k', 'pn', 'pnm'], HALDANE = `stn:${GAUSS}:haldane`;

test('the three bodies: their records', () => {
  assert.equal(mavisAt(SEED, sp).systemId, GAUSS);
  const sys = getSystem(SEED, GAUSS, sp);
  const [k, g, n] = NEW.map((id) => sys.byId[id]);
  for (const b of [k, g, n]) { assert.ok(b.noPorts, `${b.name}: no ports`); assert.equal(sys.bodies.filter((x) => x.authored === b.authored).length, 1); assert.ok(b.about.length > 40); }
  assert.deepEqual([k.name, k.kind, k.parent, k.type, k.radiusKm, k.mass, k.tempK, k.atmosphere, k.landable, k.breathable, k.locked], ['Kelvaris', 'moon', 'p4', 'icy', 5925, 0.78, 190, 'thin', true, false, true]);
  assert.deepEqual([n.name, n.kind, n.parent, n.type, n.radiusKm, n.mass, n.tempK, n.atmosphere, n.landable, n.breathable, n.locked], ['Nyxar', 'moon', 'pn', 'icy', 2900, 0.037, 92, 'thick', true, false, true]);
  assert.deepEqual([g.name, g.kind, g.parent, g.type, g.radiusKm, g.mass, g.atmosphere, g.landable, g.rings, g.ring.inner, g.ring.outer], ['Gauss 2724 g', 'planet', 'star', 'gas_giant', 58000, 95, 'giant', false, true, 1.3, 2.2]);
  assert.ok(Math.abs(k.gravity - 0.9) < 0.01 && Math.abs(n.gravity - 0.18) < 0.005, `${k.gravity} g, ${n.gravity} g`);
  assert.equal(k.liquid.kind, 'water'); assert.equal(n.liquid.kind, 'methane-ethane');
  assert.ok(Math.abs(k.period / 3600 - 28) < 0.1, `Kelvaris: ${k.period / 3600} h`);
  assert.ok(Math.abs(n.period / 86400 - 4) < 0.05, `Nyxar: ${n.period / 86400} d`);
  assert.ok(Math.abs(g.a / 499 - 0.89) < 0.005 && Math.abs(g.period / 86400 - 546) < 4, `the giant: ${g.a / 499} AU, ${g.period / 86400} d`);
});

test('in the sky: on their orbits, Kelvaris between Mavis\'s rings and its first moon, both showing one face to their giant', () => {
  const sc = scene(3600), M = sc.byId.p4;
  for (const [id, parent, W] of [['p4k', 'p4', KELVARIS], ['pnm', 'pn', NYXAR]]) {
    const b = sc.byId[id], P = sc.byId[parent];
    assert.ok(Math.abs(v3.len(v3.sub(b.c, P.c)) - W.orbitKm) < 10, `${b.name} at ${W.orbitKm} km`);
    assert.ok(Math.abs(Math.acos(v3.dot(b.orbit.n, P.axis)) - W.inclRad) < 1e-6, `${b.name} tilted to the rings`);
    const face = (mt) => { const s = scene(mt), B = s.byId[id], to = v3.norm(v3.sub(s.byId[parent].c, B.c)); return v3.dot(to, B.basis[0]) * Math.cos(B.spin) + v3.dot(to, B.basis[1]) * Math.sin(B.spin); };
    const f0 = face(0);
    for (const mt of [3600, 50_000, 200_000]) assert.ok(Math.abs(face(mt) - f0) < 0.02, `${b.name}: the same face at ${mt}`);
    assert.equal(wetAt(b, [1, 0, 0]), false, 'no liquid yet (stage W4)');
  }
  assert.ok(KELVARIS.orbitKm > ringOf(sc, M).outer + sc.byId.p4k.R);
  assert.ok(KELVARIS.orbitKm < v3.len(v3.sub(sc.byId.p4m0.c, M.c)) - sc.byId.p4k.R - sc.byId.p4m0.R);
  const ring = ringOf(sc, sc.byId.pn);
  assert.ok(Math.abs(ring.inner - 1.3 * 58000) < 1 && Math.abs(ring.outer - 2.2 * 58000) < 1);
  assert.ok(NYXAR.orbitKm > ring.outer);
  assert.equal(sc.byId.pn.b.radiusKm, NYXAR_GIANT.radiusKm);
});

test('the stations: the four there were, unchanged, then one over Kelvaris', () => {
  const list = stationsIn(SEED, GAUSS, sp);
  assert.deepEqual(list.slice(0, 4).map((s) => [s.id, s.name, s.body]), [[`stn:${GAUSS}`, 'Quill Terminal', 'p4'], [`stn:${GAUSS}:2`, 'Osei Terminal', 'p4d'], [`stn:${GAUSS}:3`, 'Lindqvist Dock', 'p1'], [`stn:${GAUSS}:4`, 'Tanaka Ring', 'p4m1']]);
  assert.equal(list.length, 5);
  assert.deepEqual([list[4].id, list[4].name, list[4].body, list[4].kind], [HALDANE, 'Haldane Station', 'p4k', 'orbital']);
  const sc = scene(), st = sc.stations[4];
  assert.equal(st.host, 'p4k');
  assert.ok(v3.len(v3.sub(st.c, sc.byId.p4k.c)) > sc.byId.p4k.R + 1000, 'in orbit over it');
});

test('the settlements and their ground, unchanged: none on Kelvaris or Nyxar', () => {
  assert.deepEqual(basesIn(SEED, GAUSS, sp).map((b) => [b.id, b.name, b.body]), [[`base:${GAUSS}`, 'Ibarra Base', 'p0'], [`base:${GAUSS}:2`, 'Vance Camp', 'p2'], [`base:${GAUSS}:3`, 'Ashby Field', 'p4m0'], [`base:${GAUSS}:4`, 'Kowalczyk Camp', 'p4m1'], [`base:${GAUSS}:ocean`, 'Osei Rig', 'p1'], [`base:${GAUSS}:merrow`, 'Port Merrow', 'pw']]);
  const sc = scene();
  assert.equal(hash([sc.stations.slice(0, 4).map((s) => [s.id, s.type, s.off, s.c]), sc.bases.map((b) => [b.id, b.lat, b.lon, b.h])]), '5c36524ad81bfcf2', 'every station and settlement where it was');
});

const CTX = { ores: [{ name: 'Iron', value: 100 }, { name: 'Platinum', value: 900 }], war: { a: 'A', b: 'B' }, nearby: [{ id: 'x', name: 'X', portId: 'p', portName: 'P', d: 5 }], goods: ['Grain', 'Tools'], hold: 16 };
// (each port's board at four hours, without and with the flight's extras, as main had them)
const BOARDS = {
  [`stn:${GAUSS}`]: '1d00b3d359ec24d6 f0faa768c36ce99d 88aa27a1273a49b7 88c0553c3511a235',
  [`stn:${GAUSS}:2`]: 'eb5027c073d37125 e51bfda49cc61469 54d70e6c3edd2f8e 28f4efc404b3639f',
  [`stn:${GAUSS}:3`]: '8ec0d1f018f4cca6 18bb08a2ce3a2250 1acc1ce47306d86b 9928eb6926eaaedd',
  [`stn:${GAUSS}:4`]: 'd6853e26aedcaee1 9a923c6cdcb548f3 c74ece5b17a0a59d 9036ca0d437391c9',
  [`base:${GAUSS}`]: 'f8f74840f7793dd4 7916df4b99c411bb cbdefd642a7d3edd e7da12f9e54a8592',
  [`base:${GAUSS}:2`]: '7434a1fc0145cddb 5f85143f4a397c53 0940dd8842d4be38 e88eb484c63f56c3',
  [`base:${GAUSS}:3`]: 'e3c8f37e8fb2e91d 6ec10877c7f3a923 e68458d3cc1708e5 6349e56e8deb64bf',
  [`base:${GAUSS}:4`]: '56ad3d9bff68a3d8 7b006ecc41fa91ce 24d1e2b3bcc33ea7 2e175c7396231a60',
  [`base:${GAUSS}:ocean`]: '2303e194d9490df3 aec7e350b3bd27e7 d617d9d9e3b08af0 6c6142acb4f6647f',
  [`base:${GAUSS}:merrow`]: 'eb744be0081d29d6 8162e3947e85da57 c701b65e39b6e650 9b0a43482217dccf',
  'spire:sagan': 'f6e2dc88a16e0ca4 4a56c38c5cefa904 e5b619404b4ee2b8 afadcd5a9c99cde7', // (was ed188a66 54f0915d 95248e00 7a093864: the aerostats' boards offer a cloud race and its trial now, docs/cloud-racing; without those entries the old pins hold, checked)
  'spire:huygens': '2b10def7d30c30b5 8e48854fe9eb4ea2 a9bcd9cb8fe5d774 34b6140069fc27af', // (was 1feb58c2 c6674189 331bbe7a 6f524fdf: the cloud race entries added, as above)
};
const boardsOf = (id) => { keepNextWorld(SEED, GAUSS); try { return [0, 1e6, 5e6, 9.9e6].map((mt) => { const s = scene(mt), port = ports(s).find((p) => p.id === id); return [board(s, port, mt), board(s, port, mt, CTX)]; }); } finally { releaseNextWorlds(); } }; // (with Gauss 2724 f as generated: it is an ice giant since, its jobs made for it as it is, every other job as here: tests/ice-giant.test.mjs)

test('the mission boards, unchanged at every port there was', () => {
  for (const [id, want] of Object.entries(BOARDS)) assert.equal(boardsOf(id).map(hash).join(' '), want, id);
  const sc = scene();
  assert.deepEqual(board(sc, ports(sc)[0], T).map((m) => m.title), ['Sample: deep gas, Mavis 1102', 'Salvage: a canister off Mavis 1102', 'Courier: machine parts to Lindqvist Dock', 'Sample: deep gas, Mavis 1102', 'Courier: seed stock to Sagan Spire', 'Survey: Mavis 1102 1']);
});

test('the new station has a board of its own, its work to the other ports; no work goes to the frontier worlds', () => {
  let n = 0;
  for (const [plain, extra] of boardsOf(HALDANE)) {
    for (const m of [...plain, ...extra]) {
      n++;
      assert.notEqual(m.dest && m.dest.id, HALDANE);
      assert.ok(!(m.target && NEW.includes(m.target.bodyId)), `${m.title}`);
    }
  }
  assert.ok(n >= 48, `${n} jobs`);
});

test('the combat zones, signals, resource sites and ships crossing: as they were', () => {
  const sc = scene();
  assert.deepEqual(zonesIn(sc, SEED, sp).map((z) => [z.id, z.name, z.bodyId, hash(z.off)]), [['cz:0', 'Civil War Zone [High Intensity]', 'p4', 'f843d4bfa1525fd9'], ['cz:1', 'Civil War Zone [Low Intensity]', 'p5', '6dcfb5c02e3c998e']]); // (cz:1 moved out from Gauss 2724 f as it grew into an ice giant: its place is by the world's radius; docs/ice-giant. Was 88ccc4aa2ca61bb8)
  assert.deepEqual(poisIn(sc, SEED).map((p) => [p.id, p.kind, p.body, hash(p.off)]), [['poi:0', 'satellite', 'p2', 'c4f221cd2ceedb0d'], ['poi:1', 'satellite', 'p0', 'd7f287cdf2852f28']]);
  // (the sites there were; the new giant's rings add their own)
  assert.deepEqual(sitesInSystem(sc).map((s) => s.id).filter((id) => !id.startsWith('res:pn:')), ['res:p4:0', 'res:belt:belt3:0', 'res:belt:belt3:3', 'res:belt:belt6:1']);
  assert.equal(hash([0, 5e3, 1e6, 5e6].map((mt) => gravityCruiseAt(scene(mt), mt, GAUSS))), 'a9635776e1022af9');
});

test('a save made before these worlds loads and finds its station (SAVE_VERSION unchanged)', () => {
  const saved = JSON.parse(fs.readFileSync(new URL('./fixtures/gauss-pre-kelvaris-flight.json', import.meta.url), 'utf8')); // (packed on main: docked at Osei Terminal, pad 1)
  assert.equal(SAVE_VERSION, 1); assert.equal(saved.v, 1);
  assert.ok(validSave(saved));
  const r = unpackSession(JSON.parse(JSON.stringify(saved)), sp);
  assert.equal(r.scene.station.name, 'Osei Terminal'); assert.equal(r.scene.station.host, 'p4d');
  assert.equal(r.ship.mode, 'docked'); assert.equal(r.ship.dock, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(packSession(r, { flying: 'ship' }))), { ...saved, nextWorld: 'giant' }, 'saved again: the same'); // (and now says it has the ice giant beside Mavis 1102: savegame.js sitsAtNextWorld)
});
