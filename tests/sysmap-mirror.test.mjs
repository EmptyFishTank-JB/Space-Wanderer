// The system map's view of a settlement is not mirrored: its frame is right-handed (forward x right = up, as the flight's
// is), the camera of its own view takes right = ahead x up as the flight's does, the pad numbers painted on the apron read
// left to right as the pads lie, and pad 1 is the westmost (from the south, north up, the row reads 1 2 3 4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { basesIn } from '../src/space/ports.js';
import { systemScene, v3, rotate } from '../src/flight/world3d.js';
import { portFrame, portIn } from '../src/flight/sysmap.js';
import { baseMesh } from '../src/flight/models.js';

const s = fresh('sysmap-mirror'), seed = s.space.galaxySeed;
const systems = [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 120, data.space)].filter((c) => basesIn(seed, c.id, data.space).length >= 1).slice(0, 6);

test('a settlement\'s frame in the port view is right-handed, and the port camera\'s right is ahead x up', () => {
  assert.ok(systems.length >= 2);
  for (const c of systems) {
    const sc = systemScene(seed, c.id, data.space, 4e6);
    for (const base of sc.bases) {
      const P = portIn(sc, base.id), { mesh, view } = portFrame(sc, P, 0);
      assert.ok(v3.dot(v3.cross(mesh[0], mesh[1]), mesh[2]) > 0.999, `${base.id}: forward x right = up`);
      for (const [yaw, pitch] of [[0, 0.5], [2.1, 0.9], [3.14159, 1.3]]) {
        const cp = Math.cos(pitch), o = v3.add(v3.add(v3.mul(view[0], cp * Math.cos(yaw)), v3.mul(view[1], cp * Math.sin(yaw))), v3.mul(view[2], Math.sin(pitch)));
        const f = v3.mul(o, -1), r = v3.norm(v3.cross(f, view[2])), u = v3.cross(r, f);
        assert.ok(v3.dot(v3.cross(f, u), r) > 0.999, 'right = ahead x up');
      }
    }
  }
});

test('the pads\' numbers lie where the pads do (the apron\'s y is west), pad 1 the westmost: from the south the row reads 1 2 3 4', () => {
  const ring = baseMesh().filter((p) => p.tag === 'padring');
  const yOf = (n) => { const q = ring.filter((p) => p.pad === n).flatMap((p) => p.pts); return q.reduce((a, p) => a + p[1], 0) / q.length; };
  for (const c of systems) {
    const sc = systemScene(seed, c.id, data.space, 4e6);
    for (const base of sc.bases) {
      const body = sc.byId[base.bodyId], pos = (pad) => v3.mul(pad.nb, body.R);
      const view = [base.f, base.r, base.u], at = base.pads.map((pd) => v3.dot(v3.sub(pos(pd), pos({ nb: base.nb })), base.r) * 1000);
      // (the model's y is the base's r: west) each pad's model position is the one it has on the ground, to a meter
      base.pads.forEach((pd, i) => assert.ok(Math.abs(at[i] - yOf(pd.n)) < 1.5, `${base.id} pad ${pd.n}: ${at[i].toFixed(1)} m vs ${yOf(pd.n).toFixed(1)} m`));
      // seen from the south (in the body's own frame: the camera on the south side, looking north), the picture's right is east, so pad 4 is to the right of pad 1
      const f = v3.mul(v3.add(v3.mul(view[0], -Math.cos(1.3)), v3.mul(view[2], Math.sin(1.3))), -1), r = v3.norm(v3.cross(f, view[2]));
      assert.ok(v3.dot(r, v3.sub(pos(base.pads[3]), pos(base.pads[0]))) > 0, `${base.id}: 4 right of 1`);
    }
  }
});
