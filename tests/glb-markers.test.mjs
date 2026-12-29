// What a .glb carries besides its faces (src/models/glb/bake.js; assets/stations/SPIRE_HANDOVER.md 4-5): empties as markers by name (land_N facing its
// X axis, spawn_, link_, door_, npc_, seat_, light_, cam_), real lights, col_* nodes as collision (floors, ramps, doors, solids: a box and triangles),
// moving parts kept apart on their hinges (and riding their parents), kit pieces by name; and the folder's manifest (manifest.js) with its checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { make, boxPrim, placed, yawR } from './glb-fixtures.mjs';
import { buildManifest } from '../src/models/glb/manifest.js';

const near = (a, b, e = 1e-4) => a.every((v, i) => Math.abs(v - b[i]) < e);

async function station(up = 'y') {
  return make((w) => {
    const m = w.material({ name: 'm', base: [1, 1, 1, 1] }), col = w.material({ name: 'col', base: [1, 0, 1, 1] });
    const lift = w.node({ name: 'pad_1_lift', mesh: w.mesh('lift', [{ ...boxPrim([0, 0, -0.5], [10, 10, 0.5], up), mat: m }]), ...placed(up, yawR(0), [100, 0, -2]), children: [] });
    const hatch = w.node({ name: 'pad_1_hatch_L', mesh: w.mesh('hatch', [{ ...boxPrim([5, 0, 0], [5, 10, 0.2], up), mat: m }]), ...placed(up, yawR(0), [0, 0, 1]) });
    w.json.nodes[lift].children = [hatch];
    return [
      w.node({ name: 'deck', mesh: w.mesh('deck', [{ ...boxPrim([0, 0, -1], [200, 200, 1], up), mat: m }]) }), lift,
      w.node({ name: 'land_1', ...placed(up, yawR(Math.PI / 2), [100, 0, 0.5]) }),
      w.node({ name: 'spawn_hangar_1', ...placed(up, yawR(Math.PI), [90, 5, -20]) }),
      w.node({ name: 'link_hangar_1_outside', ...placed(up, yawR(0), [100, 0, -1]) }),
      w.node({ name: 'npc_bar_1.001', ...placed(up, yawR(0), [3, 4, 0]) }),
      w.node({ name: 'cam_overview', ...placed(up, yawR(0), [0, -300, 100]) }),
      w.node({ name: 'light_pad_1', ...placed(up, yawR(0), [100, 10, 5]), extras: { color: [1, 0.8, 0.6], watts: 200 } }),
      w.node({ name: 'lamp_big', ...placed(up, yawR(0), [0, 0, 30]), light: { type: 'spot', color: [1, 1, 1], intensity: 500, range: 50 } }),
      w.node({ name: 'col_floor_hangar_1', mesh: w.mesh('cf', [{ ...boxPrim([95, 0, -20.25], [15, 15, 0.25], up), mat: col }]) }),
      w.node({ name: 'col_ramp_1', mesh: w.mesh('cr', [{ ...boxPrim([0, 0, 0], [1, 1, 1], up), mat: col }]) }),
      w.node({ name: 'col_door_hangar_1_1', mesh: w.mesh('cd', [{ ...boxPrim([80, 0, -18.5], [0.1, 1.2, 1.5], up), mat: col }]) }),
      w.node({ name: 'col_tank_1', mesh: w.mesh('ct', [{ ...boxPrim([0, 0, 0], [1, 2, 3], up), mat: col }]), ...placed(up, yawR(Math.PI / 2), [50, 50, 3]) }),
      w.node({ name: 'kit_seat', mesh: w.mesh('seat', [{ ...boxPrim([0, 0, 0.4], [0.3, 0.3, 0.4], up), mat: m }]), translation: [0, 0, 0] }),
    ];
  }, { sceneExtras: up === 'z' ? { up: 'Z' } : undefined });
}

for (const up of ['y', 'z']) test(`markers by name, facing their X axis, in the game frame (+${up.toUpperCase()}-up file)`, async () => {
  const A = (await station(up)).asset, by = (n) => A.markers.find((m) => m.name === n);
  const land = by('land_1');
  assert.equal(land.kind, 'land');
  assert.ok(near(land.p, [100, 0, 0.5]));
  assert.ok(near(land.f, [0, 1, 0]), `a quarter turn: facing starboard ${land.f}`);
  assert.ok(near(land.u, [0, 0, 1]));
  assert.ok(near(land.r, [-1, 0, 0]), `its starboard: aft ${land.r}`);
  assert.ok(Math.abs(land.yaw - Math.PI / 2) < 1e-6);
  assert.equal(by('spawn_hangar_1').kind, 'spawn');
  assert.equal(by('link_hangar_1_outside').kind, 'link');
  assert.equal(by('npc_bar_1.001').kind, 'npc');
  assert.equal(by('npc_bar_1.001').base, 'npc_bar_1', 'Blender\'s duplicate suffix off');
  assert.equal(by('cam_overview').kind, 'cam');
  assert.equal(by('light_pad_1').kind, 'light');
  assert.deepEqual(by('light_pad_1').extras.color, [1, 0.8, 0.6]);
  const lamp = by('lamp_big');
  assert.equal(lamp.kind, 'light');
  assert.equal(lamp.light.type, 'spot');
  assert.equal(lamp.light.intensity, 500);
});

test('col_* nodes are collision, never drawn: floors and ramps with their faces, doors and solids as boxes turned with their nodes', async () => {
  const A = (await station()).asset, by = (n) => A.collision.find((c) => c.name === n);
  assert.equal(A.collision.length, 4);
  assert.equal(by('col_floor_hangar_1').kind, 'floor');
  assert.equal(by('col_ramp_1').kind, 'ramp');
  assert.equal(by('col_door_hangar_1_1').kind, 'door');
  const tank = by('col_tank_1');
  assert.equal(tank.kind, 'solid');
  assert.ok(near(tank.c, [50, 50, 3]));
  // its 1 x 2 x 3 half sizes along its own axes, turned a quarter: its long horizontal side now along the game's x
  const xAxis = tank.ax.findIndex((a) => Math.abs(a[0]) > 0.99);
  assert.ok(Math.abs(tank.h[xAxis] - 2) < 1e-4, `${tank.h} ${JSON.stringify(tank.ax)}`);
  assert.equal(by('col_floor_hangar_1').tris.length, 12 * 9);
  assert.ok(!A.chunks.some((c) => c.tris === 12 && Math.abs(c.center[2] + 20.25) < 1e-3), 'not among the drawn faces');
});

test('moving parts: their own meshes on their own origins, a child riding its parent; kit pieces kept by name', async () => {
  const A = (await station()).asset;
  const lift = A.parts.find((p) => p.base === 'pad_1_lift'), hatch = A.parts.find((p) => p.base === 'pad_1_hatch_L');
  assert.ok(lift && hatch);
  assert.ok(near(lift.t, [100, 0, -2]));
  assert.ok(near(hatch.t, [100, 0, -1]), 'the hatch in the set\'s frame, where its parent put it');
  assert.equal(hatch.parent, lift.name);
  assert.equal(A.meshes[lift.mesh].tris, 12);
  assert.equal(A.instances.length, 1);
  assert.equal(A.meshes[A.instances[0].mesh].kit, 'kit_seat');
  assert.equal(A.stats.staticTris, 12, 'only the deck is static');
});

test('the manifest: levels by name, zones with their boxes, links split where both halves are zones, doors found beside them; the handover\'s checks', async () => {
  const zone = (name, x0, linkTo, extra = []) => make((w) => {
    const m = w.material({ name: 'm', base: [1, 1, 1, 1] });
    return [w.node({ name: `${name}_room`, mesh: w.mesh('r', [{ ...boxPrim([x0 + 10, 0, 2], [10, 5, 2]), mat: m }]) }), w.node({ name: `spawn_${name}`, translation: [x0 + 10, 0, 0] }),
      w.node({ name: `col_floor_${name}`, mesh: w.mesh('f', [{ ...boxPrim([x0 + 10, 0, -0.25], [10, 5, 0.25]), mat: m }]) }),
      ...linkTo.map(([b, x]) => w.node({ name: `link_${name}_${b}`, translation: [x, 0, 1] })), ...extra.map((f) => f(w))];
  });
  const files = [
    { file: 'zone_pad_1.glb', asset: (await zone('pad_1', 0, [['corridor_a_1', 20]], [(w) => w.node({ name: 'door_corridor_a_1_1', translation: [20, 1, 0] })])).asset },
    { file: 'zone_corridor_a_1.glb', asset: (await zone('corridor_a_1', 20, [['pad_1', 20], ['bad_name', 40]])).asset },
    { file: 'exterior_far.glb', asset: (await make((w) => [w.node({ name: 'x', mesh: w.mesh('x', [{ ...boxPrim([0, 0, 0], [100, 100, 100]), mat: w.material({ name: 'm', base: [1, 1, 1, 1] }) }]) })])).asset },
  ];
  const { manifest: M, problems, report } = buildManifest(files, { name: 'test' });
  assert.deepEqual(M.exterior.map((x) => x.file), ['exterior_far.glb']);
  assert.deepEqual(M.zones.map((z) => z.name).sort(), ['corridor_a_1', 'pad_1']);
  assert.equal(M.links.length, 1, 'the link named twice (from each side) kept once; the bad one left out');
  assert.equal(M.links[0].door, 'door_corridor_a_1_1');
  assert.ok(problems.some((p) => /bad_name/.test(p)));
  assert.ok(problems.some((p) => /only 1 of the 3 exterior levels/.test(p)));
  assert.ok(problems.some((p) => /exterior_far\.glb: 12 triangles, under the handover's 2000/.test(p)), 'a level under its budget: said, as a note');
  assert.ok(report.length >= 3);
});
