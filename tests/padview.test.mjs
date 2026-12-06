import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, PADS, GUEST, fitsPad } from '../src/flight/world3d.js';
import { makeCraft, flyStep, craftSize, placeOnPad, placeOnGround, ortho } from '../src/flight/craft.js';
import { padState, stationPad, padView, frameOf, DOCK_TOL } from '../src/flight/padview.js';
import { stationIn, baseIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';
import { mavisAt } from '../src/space/authored.js';
import { aerostatsOf } from '../src/flight/aerostat.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const D = Math.PI / 180;
function sceneWith(want) {
  const s = fresh('padview-tests');
  for (const c of [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 250, data.space)]) {
    if ((!want.station || stationIn(s.space.galaxySeed, c.id, data.space)) && (!want.base || baseIn(s.space.galaxySeed, c.id, data.space))) return systemScene(s.space.galaxySeed, c.id, data.space, 3e6);
  }
  throw new Error('no such system nearby');
}
// a ship over its pad: x along the pad, y across it, h up off it (m), its nose yaw° off the pad's line, tipped tilt°
function overPad(sc, c, pad, x, y, h, yaw, tilt = 0) {
  placeOnPad(sc, c, pad.n);
  const F = stationPad(pad).frame, at = (a, b, e) => v3.add(v3.add(v3.mul(F.x, a), v3.mul(F.y, b)), v3.mul(F.z, e));
  c.p = v3.add(pad.c, at(x, y, h)).map((q) => q / 1000);
  const f = at(Math.cos(yaw * D), Math.sin(yaw * D), 0), u = v3.add(v3.mul(F.z, Math.cos(tilt * D)), v3.mul(F.y, Math.sin(tilt * D)));
  const o = ortho(f, u); c.f = o.f; c.r = o.r; c.u = o.u;
  c.mode = 'normal'; c.dock = pad.n; c.gear = true; c.v = v3.mul(pad.up, -0.0015); c.throttle = 0;
}
// (coming down gently, the thrusters easing it down)
const settle = (sc, c) => { for (let i = 0; i < 160 && c.mode !== 'docked'; i++) flyStep(sc, c, { ...I, up: -0.25 }, 0.05); };

test('lying along the pad, either end to its chevron: within the tolerance it docks, the clamps squaring it up', () => {
  const sc = sceneWith({ station: true });
  for (const [yaw, docks] of [[0, true], [12, true], [-13, true], [180, true], [-170, true], [166, true], [25, false], [-20, false], [90, false], [160, false]]) {
    const c = makeCraft('ship', [0, 0, 0]), pad = PADS.find((p) => GUEST.includes(p.n) && fitsPad(craftSize(c), p));
    overPad(sc, c, pad, 4, -3, c.spec.clear * 1000 + 0.4, yaw);
    settle(sc, c);
    assert.equal(c.mode === 'docked', docks, `nose ${yaw}°: ${c.msg}`);
    if (docks) {
      // squared to the pad's line, the end it was nearer, and level
      assert.ok(Math.abs(Math.abs(c.f[0]) - 1) < 1e-9 && Math.sign(c.f[0]) === (Math.abs(yaw) > 90 ? -1 : 1));
      assert.ok(v3.dot(c.u, pad.up) > 1 - 1e-9);
    } else assert.match(c.msg, new RegExp(`Turn to lie along the pad: ${Math.round(Math.min(Math.abs(yaw), 180 - Math.abs(yaw)))}° off`));
  }
});

test('tipped over the pad, the station\'s flight assist levels the ship and it docks; not level, it does not', () => {
  const sc = sceneWith({ station: true });
  for (const tilt of [10, 25]) {
    const c = makeCraft('ship', [0, 0, 0]), pad = PADS.find((p) => GUEST.includes(p.n) && fitsPad(craftSize(c), p));
    overPad(sc, c, pad, 0, 0, c.spec.clear * 1000 + 3, 5, tilt);
    settle(sc, c);
    assert.equal(c.mode, 'docked', `tipped ${tilt}°: ${c.msg}`);
  }
  // held off level (the pad's own check, as the dashboard reads it)
  const pad = { frame: frameOf([0, 0, 0], [1, 0, 0], [0, 0, 1]), len: 80, wid: 50 };
  for (const [tilt, ok] of [[10, true], [14, true], [16, false], [30, false]]) assert.equal(padState(pad, [0, 0, 3], [1, 0, 0], [0, Math.sin(tilt * D), Math.cos(tilt * D)]).ok.level, ok, `${tilt}°`);
});

test('the tolerance holds on a pad on the wall and on the ceiling as on the floor', () => {
  const sc = sceneWith({ station: true });
  for (const pad of [PADS.find((p) => GUEST.includes(p.n) && Math.abs(p.up[1]) > 0.99), PADS.find((p) => p.up[2] < -0.99 && p.size !== 'S')].filter(Boolean)) {
    for (const [yaw, docks] of [[8, true], [30, false]]) {
      const c = makeCraft('ship', [0, 0, 0]);
      if (!fitsPad(craftSize(c), pad)) continue;
      overPad(sc, c, pad, 0, 0, c.spec.clear * 1000 + 0.4, yaw);
      settle(sc, c);
      assert.equal(c.mode === 'docked', docks, `pad ${pad.n}, nose ${yaw}°: ${c.msg}`);
    }
  }
});

test('padState reads where you are over the pad and how you are turned', () => {
  const pad = { frame: frameOf([0, 0, 0], [1, 0, 0], [0, 0, 1]), len: 80, wid: 50 };
  const s = padState(pad, [10, -5, 30], [Math.cos(20 * D), Math.sin(20 * D), 0], [0, 0, 1]);
  assert.deepEqual(s.p.map((x) => Math.round(x)), [10, -5, 30]);
  assert.ok(Math.abs(s.yaw - 20 * D) < 1e-9 && !s.ok.yaw && s.ok.level && s.ok.over && !s.aligned);
  const back = padState(pad, [0, 0, 5], [-1, 0.1, 0], [0, 0, 1]);
  assert.ok(back.back && back.ok.yaw && back.aligned, 'the other way round lies along it too');
  assert.ok(!padState(pad, [45, 0, 5], [1, 0, 0], [0, 0, 1]).ok.over, 'past its end');
  // a round pad asks no heading, only that you're over it and level
  const round = { frame: pad.frame, round: 58 }, r = padState(round, [30, 30, 10], [0, 1, 0], [0, 0, 1]);
  assert.ok(r.ok.yaw && r.ok.over && r.aligned);
  assert.ok(!padState(round, [45, 45, 10], [0, 1, 0], [0, 0, 1]).ok.over);
});

test('the pad view comes up within its distance of the pad you were given, and only then', () => {
  const sc = sceneWith({ station: true });
  const c = makeCraft('ship', [0, 0, 0]), pad = PADS.find((p) => GUEST.includes(p.n) && fitsPad(craftSize(c), p));
  overPad(sc, c, pad, 0, 0, DOCK_TOL.showM - 20, 0);
  const v = padView(sc, c);
  assert.ok(v && v.kind === 'station' && v.n === pad.n && v.size === pad.size);
  assert.ok(Math.abs(v.p[2] - (DOCK_TOL.showM - 20)) < 1e-6 && Math.abs(v.dist - (DOCK_TOL.showM - 20)) < 1e-6);
  overPad(sc, c, pad, 0, 0, DOCK_TOL.showM + 20, 0);
  assert.equal(padView(sc, c), null, 'too far');
  c.dock = null;
  overPad(sc, c, pad, 0, 0, 40, 0); c.dock = null;
  assert.equal(padView(sc, c), null, 'no pad given');
  placeOnPad(sc, c, pad.n);
  const on = padView(sc, c);
  assert.ok(on.docked && on.aligned && on.gear);
});

test('a settlement\'s pad and an aerostat\'s show too, round, asking no heading', () => {
  const sc = sceneWith({ base: true }), base = sc.bases[0], body = sc.byId[base.bodyId], q = base.pads[1];
  const c = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sc, c, body.id, q.nb, base.r); // (facing across the settlement's own north)
  c.mode = 'normal'; c.gear = true; c.p = v3.mul(v3.norm(c.p), body.R + base.h + 0.06);
  c.dockBase = { base: base.id, pad: q.n };
  const v = padView(sc, c);
  assert.ok(v && v.kind === 'base' && v.round > 0 && v.ok.yaw && v.ok.over, JSON.stringify(v && v.p));
  assert.ok(Math.abs(v.p[2] - 60) < 5, 'its height off the pad');
  // an aerostat's
  const s = fresh('padview-air'), at = mavisAt(s.space.galaxySeed, data.space), sa = systemScene(s.space.galaxySeed, at.systemId, data.space, 0), sp = aerostatsOf(sa)[0];
  const d = makeCraft('ship', [0, 0, 0]);
  d.fr = { kind: 'spin', id: sp.body.id }; d.p = v3.add(sp.pads[0].P, v3.mul(sp.u, 0.1)); const o = ortho(sp.f, sp.u); d.f = o.f; d.r = o.r; d.u = o.u;
  d.dockSpire = sp.pads[0].n; d.spireId = sp.id; d.mode = 'normal';
  const w = padView(sa, d);
  assert.ok(w && w.kind === 'aerostat' && w.n === sp.pads[0].n && Math.abs(w.p[2] - 100) < 1 && w.ok.over);
});
