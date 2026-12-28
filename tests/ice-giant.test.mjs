// The ice giant beside Mavis 1102 (src/space/authored.js ICE_GIANT, looks.js 'mavis_ice'; docs/ice-giant/README.md): the next world out from
// Mavis 1102 in every galaxy, remade as an ice giant with the owner's find's numbers, keeping its name; the other worlds, the ports and every other
// system as they were; a save sitting at the world it was made from keeps that world as generated; its look, its weather and its air's colors.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { ICE_GIANT, MAVIS, mavisAt, iceGiantAt, keepNextWorld, nextWorldKept, releaseNextWorlds, releaseNextWorldsBut, nextWorldOut } from '../src/space/authored.js';
import { getSystem, generateSystem, LS_PER_AU } from '../src/space/system.js';
import { neighbors } from '../src/space/galaxy.js';
import { stationsIn, basesIn } from '../src/space/ports.js';
import { systemScene, advance } from '../src/flight/world3d.js';
import { bodyFacts } from '../src/flight/sysmap.js';
import { weatherOf, cloudBands } from '../src/flight/atmosphere.js';
import { lookOfAny, LOOKS } from '../src/render/looks.js';
import { textureNow } from '../src/render/celestial.js';
import { albedoOf } from '../src/flight/planetshine.js';
import { hasFauna } from '../src/flight/fauna.js';
import { aerostatsOf } from '../src/flight/aerostat.js';
import { sitsAtNextWorld, unpackSession, packSession, validSave } from '../src/flight/savegame.js';
import { migrate, serialize, deserialize } from '../src/persist/snapshot.js';
import { STATE_VERSION } from '../src/sim/index.js';
import { packFrame, UI, FRAME_FLOATS } from '../src/flight/gpu-air.js';
import { MARCH_FS } from '../src/flight/gpu-air-glsl.js';
import { board, ports } from '../src/flight/missions.js';

const sp = data.space, SEEDS = [MW1_SEED, 1, 2, 3, 777, 99, 4242, 31337];
const planetsOut = (sys) => sys.bodies.filter((b) => b.kind === 'planet' && b.parent === 'star').sort((a, b) => a.a - b.a);
const strip = (b) => JSON.parse(JSON.stringify(b));

test('in the Milky Way: the next world out from Mavis 1102 is the ice giant, its name kept, the owner\'s find\'s numbers', () => {
  const at = iceGiantAt(MW1_SEED, sp), sys = getSystem(MW1_SEED, at.systemId, sp), b = sys.byId[at.bodyId], gen = generateSystem(MW1_SEED, at.systemId, sp).byId[at.bodyId];
  assert.equal(at.made, 'remade');
  assert.equal(b.name, gen.name, 'the generated system\'s name for it');
  assert.equal(b.name, 'Gauss 2724 f');
  assert.equal(b.type, 'ice_giant'); assert.equal(b.authored, ICE_GIANT.id); assert.equal(b.look, ICE_GIANT.id);
  assert.equal(b.mass, 10.61); assert.equal(b.radiusKm, 29113); assert.equal(b.tempK, 161);
  assert.ok(Math.abs(b.gravity - 0.51) < 0.005, `0.51 g (${b.gravity})`);
  assert.equal(b.rotS, 16.1 * 3600); assert.equal(b.rings, false); assert.equal(b.landable, false); assert.equal(b.atmosphere, 'giant');
  assert.ok(Math.abs(Math.acos(b.pole[2]) * 180 / Math.PI - 16) < 1e-9, 'tilted 16°');
  // its orbit and its place on it as generated
  assert.equal(b.a, gen.a); assert.equal(b.period, gen.period); assert.equal(b.phase0, gen.phase0);
  const moons = sys.bodies.filter((m) => m.parent === b.id);
  assert.equal(moons.length, 1, 'one moon');
  assert.equal(moons[0].name, `${b.name} 1`);
  assert.ok(moons[0].a * 299792 > b.radiusKm * 5, 'its moon well clear of it');
  // the next world out from Mavis 1102
  const out = planetsOut(sys), i = out.findIndex((x) => x.authored === MAVIS.id);
  assert.equal(out[i + 1].id, b.id);
});

test('in every galaxy: one ice giant, the next world out from Mavis 1102, named for its system', () => {
  for (const seed of SEEDS) {
    const at = iceGiantAt(seed, sp);
    if (!at) continue;
    const sys = getSystem(seed, at.systemId, sp), ice = sys.bodies.filter((b) => b.authored === ICE_GIANT.id);
    assert.equal(ice.length, 1, `seed ${seed}`);
    const out = planetsOut(sys), i = out.findIndex((x) => x.authored === MAVIS.id);
    assert.equal(out[i + 1].id, ice[0].id, `seed ${seed}: next out`);
    assert.ok(ice[0].name.startsWith(`${sys.name} `), ice[0].name);
    assert.equal(new Set(sys.bodies.filter((b) => b.kind === 'planet').map((b) => b.name)).size, sys.bodies.filter((b) => b.kind === 'planet').length, `seed ${seed}: no name twice`);
    assert.equal(sys.bodies.filter((m) => m.parent === ice[0].id).length >= 1, true);
    if (at.made === 'added') assert.equal(nextWorldOut(generateSystem(seed, at.systemId, sp).bodies, generateSystem(seed, at.systemId, sp).byId[mavisAt(seed, sp).bodyId]), null);
  }
  // both ways it's made turn up among these galaxies
  const made = new Set(SEEDS.map((s) => iceGiantAt(s, sp)).filter(Boolean).map((a) => a.made));
  assert.deepEqual([...made].sort(), ['added', 'remade']);
});

test('the other worlds of Mavis\'s system, and every other system, are as they were', () => {
  for (const seed of SEEDS) {
    const at = iceGiantAt(seed, sp);
    const now = strip(getSystem(seed, at.systemId, sp));
    keepNextWorld(seed, at.systemId);
    const was = strip(getSystem(seed, at.systemId, sp));
    releaseNextWorlds();
    const mine = new Set([at.bodyId, `${at.bodyId}i`]);
    const byId = (s) => Object.fromEntries(s.bodies.map((b) => [b.id, b]));
    const A = byId(now), B = byId(was);
    for (const id of Object.keys(B)) {
      if (mine.has(id)) continue;
      if (B[id].parent === at.bodyId) { const { a, period, ...rest } = A[id], { a: a0, period: p0, ...rest0 } = B[id]; assert.deepEqual(rest, rest0, `seed ${seed} ${id}`); assert.ok(a >= a0); continue; } // (a moon of a remade world: out past it, else as it was)
      assert.deepEqual(A[id], B[id], `seed ${seed} ${id}`);
    }
    assert.ok(Object.keys(A).filter((id) => !B[id]).every((id) => mine.has(id)), 'nothing else added');
    assert.deepEqual(now.star, was.star);
  }
  // the systems round it: as generated
  const at = mavisAt(MW1_SEED, sp);
  for (const s of neighbors(MW1_SEED, at.pos, 12, sp).filter((s) => s.id !== at.systemId && !s.real).slice(0, 6)) {
    assert.ok(!getSystem(MW1_SEED, s.id, sp).bodies.some((b) => b.authored === ICE_GIANT.id), s.id);
  }
});

test('the ports stay where they were (as they were before the ice giant: the Milky Way\'s Mavis system)', () => {
  const at = iceGiantAt(MW1_SEED, sp);
  const st = stationsIn(MW1_SEED, at.systemId, sp).map((s) => [s.name, s.body]), bs = basesIn(MW1_SEED, at.systemId, sp).map((s) => [s.name, s.body]);
  // (written down from main at 1fd6eef1, before the ice giant)
  assert.deepEqual(st, [['Quill Terminal', 'p4'], ['Osei Terminal', 'p4d'], ['Lindqvist Dock', 'p1'], ['Tanaka Ring', 'p4m1'], ['Haldane Station', 'p4k']]);
  assert.deepEqual(bs, [['Ibarra Base', 'p0'], ['Vance Camp', 'p2'], ['Ashby Field', 'p4m0'], ['Kowalczyk Camp', 'p4m1'], ['Osei Rig', 'p1'], ['Port Merrow', 'pw']]);
  // and in galaxies where the remade world was a giant already: a station round it as before
  assert.deepEqual(stationsIn(777, iceGiantAt(777, sp).systemId, sp).map((s) => s.body), ['p5', 'p6', 'p5m1', 'p5k']);
});

test('a save sitting at the world it was made from keeps it as generated; one elsewhere, or written since, has the ice giant', () => {
  const at = iceGiantAt(MW1_SEED, sp), base = { v: 1, world: 'milky-way-v1', seed: MW1_SEED, systemId: at.systemId, mt0: 0, t: 10 };
  const craft = (id) => ({ kind: 'ship', fr: { kind: 'spin', id }, p: [1, 0, 0], v: [0, 0, 0], f: [1, 0, 0], u: [0, 0, 1], r: [0, 1, 0], mode: 'landed' });
  assert.equal(sitsAtNextWorld({ ...base, ship: craft(at.bodyId) }, sp), true, 'landed on it');
  assert.equal(sitsAtNextWorld({ ...base, ship: craft('p2'), target: at.bodyId }, sp), true, 'it the target');
  assert.equal(sitsAtNextWorld({ ...base, ship: craft('p2') }, sp, [{ system: at.systemId, target: { bodyId: at.bodyId } }]), true, 'a mission there');
  assert.equal(sitsAtNextWorld({ ...base, ship: craft('p2') }, sp, [{ system: at.systemId, done: true, target: { bodyId: at.bodyId } }]), false, 'a mission done');
  assert.equal(sitsAtNextWorld({ ...base, ship: craft('p2') }, sp), false, 'elsewhere in the system');
  assert.equal(sitsAtNextWorld({ ...base, ship: craft(at.bodyId), nextWorld: 'giant' }, sp), false, 'written since, at the ice giant');
  assert.equal(sitsAtNextWorld({ ...base, ship: craft('p2'), nextWorld: 'kept' }, sp), true, 'written since, kept');
  assert.equal(sitsAtNextWorld({ ...base, systemId: 'mw1:0.0.0.14', ship: craft(at.bodyId) }, sp), false, 'another system');
  // the flight brought back: the world as generated under the craft; saved again it says so; once you've left the system, let go
  const o = { ...base, ship: craft(at.bodyId) };
  assert.ok(validSave(o));
  const s = unpackSession(o, sp);
  assert.equal(s.scene.byId[at.bodyId].type, generateSystem(MW1_SEED, at.systemId, sp).byId[at.bodyId].type);
  assert.notEqual(s.scene.byId[at.bodyId].type, 'ice_giant');
  assert.equal(nextWorldKept(MW1_SEED, at.systemId), true);
  assert.equal(packSession(s).nextWorld, 'kept');
  releaseNextWorldsBut(MW1_SEED, at.systemId);
  assert.equal(nextWorldKept(MW1_SEED, at.systemId), true, 'still in the system');
  releaseNextWorldsBut(MW1_SEED, 'mw1:0.0.0.14');
  assert.equal(nextWorldKept(MW1_SEED, at.systemId), false, 'left it');
  assert.equal(getSystem(MW1_SEED, at.systemId, sp).byId[at.bodyId].type, 'ice_giant');
  const s2 = unpackSession({ ...base, ship: craft('p2') }, sp);
  assert.equal(s2.scene.byId[at.bodyId].type, 'ice_giant');
  assert.equal(packSession(s2).nextWorld, 'giant');
  releaseNextWorlds();
});

test('the voyage\'s snapshot: one from before (version 12) parked at that world keeps it; the version is 13', () => {
  assert.equal(STATE_VERSION, 13);
  const at = iceGiantAt(MW1_SEED, sp);
  const st = fresh('ice-a');
  st.space.systemId = at.systemId; st.ship.flight.mode = 'orbit'; st.ship.flight.at = at.bodyId;
  const old = JSON.parse(serialize(st)); old.version = 12;
  const up = migrate(old.state, 12, data);
  assert.equal(up.version, STATE_VERSION);
  assert.deepEqual(up.space.nextWorldKept, [at.systemId]);
  assert.equal(nextWorldKept(MW1_SEED, at.systemId), true);
  releaseNextWorlds();
  const st2 = fresh('ice-b');
  st2.space.systemId = at.systemId; st2.ship.flight.at = 'p2';
  const up2 = deserialize(serialize(st2).replace(`"version":${STATE_VERSION}`, '"version":12'), data);
  assert.equal(up2.space.nextWorldKept, undefined);
  assert.equal(nextWorldKept(MW1_SEED, at.systemId), false);
});

test('its look: light blue and turquoise, white bands, a few other colors; its weather, an ice giant\'s, colder and hazier than Mavis 1102\'s', () => {
  const at = iceGiantAt(MW1_SEED, sp), sc = systemScene(MW1_SEED, at.systemId, sp, 0), b = sc.byId[at.bodyId], mv = sc.byId[mavisAt(MW1_SEED, sp).bodyId];
  assert.equal(lookOfAny(b.b), LOOKS.mavis_ice);
  const tex = textureNow(b.b, sc.texSeed), d = tex.data, n = d.length / 3;
  const hue = (R, G, B) => { const mx = Math.max(R, G, B), mn = Math.min(R, G, B); if (mx - mn < 0.15 * mx) return -1; const h = mx === R ? ((G - B) / (mx - mn)) % 6 : mx === G ? (B - R) / (mx - mn) + 2 : (R - G) / (mx - mn) + 4; return (h * 60 + 360) % 360; };
  let r = 0, g = 0, bl = 0, white = 0, turq = 0, blue = 0, other = 0;
  for (let i = 0; i < n; i++) {
    const R = d[i * 3], G = d[i * 3 + 1], B = d[i * 3 + 2], h = hue(R, G, B);
    r += R; g += G; bl += B;
    if (R > 185 && G > 210 && B > 215) white++;
    else if (h >= 165 && h < 188) turq++;
    else if (h >= 188 && h < 222) blue++;
    else other++;
  }
  assert.ok(bl / n > r / n + 50 && g / n > r / n + 40, `blue-green overall (${(r / n) | 0}, ${(g / n) | 0}, ${(bl / n) | 0})`);
  assert.ok(white / n > 0.03, `white bands (${(white / n * 100).toFixed(1)}%)`);
  assert.ok(turq / n > 0.08 && blue / n > 0.4, `both turquoise (${(turq / n * 100).toFixed(1)}%) and light blue (${(blue / n * 100).toFixed(1)}%)`);
  assert.ok(other / n > 0.003 && other / n < 0.05, `touches of other colors here and there (${(other / n * 100).toFixed(2)}%)`);
  // its weather and layers
  const W = weatherOf(b), Bi = cloudBands(W, b.g), Bm = cloudBands(weatherOf(mv), mv.g);
  assert.equal(W.id, 'mavis_ice'); assert.equal(W.methane, 1);
  assert.ok(W.referenceTempK < weatherOf(mv).referenceTempK, 'colder');
  assert.ok(Bi.haze.sigma > Bm.haze.sigma * 1.5, 'hazier');
  assert.ok(W.jets[0].eastMS < 0, 'its equator\'s jet retrograde, as an ice giant\'s');
  for (const c of [W.haze, W.deck, W.trough]) assert.ok(c[2] > c[0] + 40, `its air blue (${c})`);
  // no Mavis fauna, no aerostats; planetshine from its own map and albedo
  assert.equal(hasFauna(b), false);
  assert.ok(!aerostatsOf(sc).some((a) => a.body.id === b.id));
  assert.equal(albedoOf(b.b), 0.32);
});

test('the system map and the target panel: its numbers and its own words', () => {
  const at = iceGiantAt(MW1_SEED, sp), sc = systemScene(MW1_SEED, at.systemId, sp, 0);
  advance(sc, 0);
  const f = bodyFacts(sc, sc.byId[at.bodyId], 1), row = (k) => (f.rows.find((r) => r[0] === k) || [])[1];
  assert.equal(f.kind, 'Ice giant'); assert.equal(f.about, ICE_GIANT.about);
  assert.equal(row('EARTH MASSES'), '10.61'); assert.equal(row('RADIUS'), '29,113 KM'); assert.equal(row('GRAVITY'), '0.51 G');
  assert.equal(row('SURFACE TEMP'), '161 K'); assert.equal(row('ROTATION'), '16.1 H'); assert.equal(row('AXIAL TILT'), '16 DEG');
  assert.equal(row('RINGS'), 'NO'); assert.equal(row('MOONS'), '1'); assert.equal(row('LANDFALL'), 'NO'); assert.equal(row('ATMOSPHERE'), 'GIANT');
  assert.equal(row('ORBIT RADIUS'), `${(generateSystem(MW1_SEED, at.systemId, sp).byId[at.bodyId].a / LS_PER_AU).toFixed(2)} AU`);
});

test('the card\'s air: methane takes the red first under an ice giant\'s decks (and only there)', () => {
  const S = { tab: { h0: 0, n: 2, dx0: 0, dn: 2 }, iLow: 1, iMid: 1, cLow: 1, cMid: 1, foot: 1, rollA: 0, rollK: 0, flash: 0, age: 0, ageB: 0, wNow: 1, tw: 0, boil: 0, oA0: 0, oA1: 0, oA2: 0, oB0: 0, oB1: 0, oB2: 0, eR: 0, eG: 0, eB: 0, gcR: 0, gcG: 0, gcB: 0, ambR: 0, ambG: 0, ambB: 0 };
  const A = { S, nbx: 1, nby: 1, step: 4, grid: { gx: 1, gy: 1, G: 4 } };
  const B = { k: 1, top: 78, deck: { mid: -5, up: 8, down: 11, sigma: 4 }, low: { mid: -31, up: 5, down: 6, sigma: 4 }, haze: { mid: 38, up: 4, sigma: 0.02 }, trough: { sigma: 0.1 } };
  const F = { B, R: 70000, dist: 70100, OB: [70100, 0, 0], Lb: [1, 0, 0], hk: 0, tr: [1, 1, 1], hR: 0, hG: 0, hB: 0, gasR: 0, gasG: 0, gasB: 0, T0: [1, 0, 0], T1: [0, 1, 0], T2: [0, 0, 1], O: [70100, 0, 0] };
  const view = { w: 320, h: 180, focal: 200, cam: { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] } };
  const ice = packFrame(A, { ...F, W: LOOKS.mavis_ice.weather }, view, 0.5, new Float32Array(FRAME_FLOATS)), mav = packFrame(A, { ...F, W: LOOKS.mavis.weather }, view, 0.5, new Float32Array(FRAME_FLOATS));
  assert.equal(ice[UI.DR2 * 4 + 2], 1);
  assert.equal(mav[UI.DR2 * 4 + 2], 0);
  assert.ok(MARCH_FS.includes('U_DR2.z'));
});

test('the mission boards: every job as it was; one that falls on the remade world made for it as it is, but no ground samples there', () => {
  const at = iceGiantAt(MW1_SEED, sp), CTX = { ores: [{ name: 'Iron', value: 100 }], war: { a: 'A', b: 'B' }, nearby: [{ id: 'x', name: 'X', portId: 'p', portName: 'P', d: 5 }], goods: ['Grain'], hold: 16 };
  let atIce = 0;
  for (const mt of [0, 1e6, 5e6, 9.9e6]) {
    const sNow = systemScene(MW1_SEED, at.systemId, sp, mt);
    keepNextWorld(MW1_SEED, at.systemId);
    const sWas = systemScene(MW1_SEED, at.systemId, sp, mt);
    releaseNextWorlds();
    for (const port of ports(sWas)) {
      for (const ctx of [null, CTX]) {
        const now = board(sNow, ports(sNow).find((p) => p.id === port.id), mt, ctx), was = board(sWas, port, mt, ctx);
        const keep = was.filter((m) => !(m.kind === 'sample' && m.target && m.target.bodyId === at.bodyId));
        assert.deepEqual(now.map((m) => m.id), keep.map((m) => m.id), `${port.id} at ${mt}`);
        for (let i = 0; i < now.length; i++) {
          if (!(now[i].target && now[i].target.bodyId === at.bodyId)) { assert.deepEqual(now[i], keep[i]); continue; }
          atIce++;
          const off = now[i].target.off;
          if (off) assert.ok(Math.hypot(...off) > ICE_GIANT.radiusKm * 1.3, `${now[i].title}: clear of the giant`);
          assert.notEqual(now[i].kind, 'sample');
        }
      }
    }
  }
  assert.ok(atIce > 0, 'some jobs at the ice giant');
});
