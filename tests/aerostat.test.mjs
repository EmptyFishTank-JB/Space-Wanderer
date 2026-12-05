// The Cloud Spire over Mavis 1102 (aerostat.js): there, high in the air, fixed to the world's turning frame; its pads
// land on; its tower and envelope are solid; its model detailed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { spireOf, spireContact, spireMesh, SPIRE, SAGAN } from '../src/flight/aerostat.js';

const setup = () => { const s = fresh('spire-a'), seed = s.space.galaxySeed, at = mavisAt(seed, data.space); return systemScene(seed, at.systemId, data.space, 0); };
const craftAt = (sp, x, y, z, v = [0, 0, 0]) => ({ p: sp.L(x, y, z), v, gear: true, u: sp.u, spec: { clear: 0.003 } });

test('Sagan Spire hangs over Mavis 1102, high in its air', () => {
  const sp = spireOf(setup());
  assert.ok(sp && sp.name === SAGAN.name);
  assert.ok(Math.abs(v3.len(sp.P) - sp.body.R - SAGAN.altKm) < 1e-6);
  assert.equal(sp.pads.length, 4);
  assert.ok(spireMesh().length > 2000, 'detailed');
});

test('a ship comes down gear down and slow onto a pad and lands; the tower and the envelope keep it out', () => {
  const sp = spireOf(setup()), pad = { x: Math.cos(Math.PI / 4) * SPIRE.pad.d, y: Math.sin(Math.PI / 4) * SPIRE.pad.d };
  const c = craftAt(sp, pad.x, pad.y, SPIRE.pad.top + 1, v3.mul(sp.u, -0.002));
  const hit = spireContact(sp, c, {});
  assert.ok(hit && hit.landed && hit.pad === 1);
  // too fast: no landing, bounced
  const c2 = craftAt(sp, pad.x, pad.y, SPIRE.pad.top + 1, v3.mul(sp.u, -0.03));
  assert.equal(spireContact(sp, c2, {}), null); assert.ok(v3.dot(c2.v, sp.u) > 0);
  // into the tower's side: pushed back out of it
  const c3 = craftAt(sp, 30, 0, 100);
  spireContact(sp, c3, {});
  const d = v3.sub(c3.p, sp.P), r = Math.hypot(v3.dot(d, sp.f), v3.dot(d, sp.r)) * 1000;
  assert.ok(r >= SPIRE.tower.r, `outside the tower: ${r}`);
  // into the envelope: out of it
  const c4 = craftAt(sp, 60, 20, SPIRE.env.z + 30);
  spireContact(sp, c4, {});
  const z4 = v3.dot(v3.sub(c4.p, sp.P), sp.u) * 1000, x4 = Math.hypot(v3.dot(v3.sub(c4.p, sp.P), sp.f), v3.dot(v3.sub(c4.p, sp.P), sp.r)) * 1000;
  assert.ok((x4 / SPIRE.env.rx) ** 2 + ((z4 - SPIRE.env.z) / SPIRE.env.rz) ** 2 >= 0.99);
});

test('docking at the spire: a pad cleared when near, the spire a port of its own, and the boarding tube to the pad', async () => {
  const { requestDocking } = await import('../src/flight/craft.js');
  const { ports } = await import('../src/flight/missions.js');
  const { tubeMesh } = await import('../src/flight/aerostat.js');
  const scene = setup(), sp = spireOf(scene);
  const c = { ...craftAt(sp, -900, 0, 300), fr: { kind: 'spin', id: sp.body.id }, mode: 'normal', f: sp.f, r: sp.r };
  const r = requestDocking(scene, c);
  assert.match(r, /Sagan Spire: cleared for pad \d/);
  assert.ok(c.dockSpire >= 1 && c.dockSpire <= 4);
  assert.match(requestDocking(scene, c), /Already cleared/);
  const far = { ...c, p: sp.L(-20000, 0, 0), dockSpire: null };
  assert.doesNotMatch(requestDocking(scene, far), /Sagan/, 'too far: not the spire');
  assert.ok(ports(scene).some((p) => p.id === 'spire:sagan' && p.name === 'Sagan Spire'));
  assert.ok(tubeMesh(1, 1).length > tubeMesh(1, 0.2).length, 'the tube grows out');
});
