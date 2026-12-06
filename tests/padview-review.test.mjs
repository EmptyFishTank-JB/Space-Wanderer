import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, PADS, GUEST, fitsPad } from '../src/flight/world3d.js';
import { makeCraft, flyStep, craftSize, placeOnPad, placeOnGround, ortho } from '../src/flight/craft.js';
import { stationPad, padView, deg, DOCK_TOL } from '../src/flight/padview.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { stationIn, baseIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';
import { mavisAt } from '../src/space/authored.js';
import { aerostatsOf } from '../src/flight/aerostat.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const D = Math.PI / 180;
function sceneWith(want) {
  const s = fresh('padview-review');
  for (const c of [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 250, data.space)]) {
    if ((!want.station || stationIn(s.space.galaxySeed, c.id, data.space)) && (!want.base || baseIn(s.space.galaxySeed, c.id, data.space))) return systemScene(s.space.galaxySeed, c.id, data.space, 3e6);
  }
  throw new Error('no such system nearby');
}
// a ship of a type over a pad, h m up off it, nose yaw° off its line, rolled roll° and pitched pitch°
function over(sc, type, pad, h, yaw, roll = 0, pitch = 0) {
  const c = makeCraft('ship', [0, 0, 0]);
  c.type = type; c.spec = SHIP_TYPES[type].spec;
  placeOnPad(sc, c, pad.n);
  const F = stationPad(pad).frame, at = (a, b, e) => v3.add(v3.add(v3.mul(F.x, a), v3.mul(F.y, b)), v3.mul(F.z, e));
  c.p = v3.add(pad.c, at(0, 0, h)).map((q) => q / 1000);
  let f = at(Math.cos(yaw * D), Math.sin(yaw * D), 0), u = F.z;
  const rr = v3.cross(u, f);
  u = v3.add(v3.mul(u, Math.cos(roll * D)), v3.mul(rr, Math.sin(roll * D)));
  f = v3.add(v3.mul(f, Math.cos(pitch * D)), v3.mul(u, Math.sin(pitch * D))); u = v3.sub(u, v3.mul(f, v3.dot(u, f)));
  const o = ortho(f, u); c.f = o.f; c.r = o.r; c.u = o.u;
  c.mode = 'normal'; c.dock = pad.n; c.gear = true; c.v = [0, 0, 0]; c.throttle = 0; c.rotCorr = false; // (held tipped: the station's assist not leveling it)
  return c;
}
const down = (sc, c, s = 60) => { for (let i = 0; i < s / 0.05 && c.mode !== 'docked'; i++) flyStep(sc, c, { ...I, up: -0.08 }, 0.05); };

test('a hull tipped within the tolerance docks; tipped past it, it is told so, whatever its shape', () => {
  const sc = sceneWith({ station: true });
  for (const T of Object.values(SHIP_TYPES)) {
    const pad = PADS.find((p) => GUEST.includes(p.n) && fitsPad(craftSize({ spec: T.spec }), p));
    for (const [roll, pitch] of [[12, 0], [0, 10], [-8, -6]]) {
      const c = over(sc, T.id, pad, T.spec.clear * 1000 + 6, 4, roll, pitch);
      down(sc, c);
      assert.equal(c.mode, 'docked', `${T.id}, rolled ${roll}°, pitched ${pitch}°: ${c.msg}`);
      assert.ok(v3.dot(c.u, pad.up) > 1 - 1e-9, 'squared up');
      assert.ok(Math.abs(v3.dot(v3.sub(c.p.map((x) => x * 1000), pad.c), pad.up) - T.spec.clear * 1000) < 1e-6, 'on its gear');
    }
    const c = over(sc, T.id, pad, T.spec.clear * 1000 + 6, 0, 20);
    down(sc, c, 20);
    assert.notEqual(c.mode, 'docked');
    assert.match(c.msg, /Not level with the pad: 20° off, 15° at most/, T.id);
  }
});

test('the angle in the messages is never rounded down into the tolerance', () => {
  assert.equal(deg(15.4 * D), 16);
  assert.equal(deg(15 * D), 15);
  assert.equal(deg(25 * D), 25);
  const sc = sceneWith({ station: true });
  const pad = PADS.find((p) => GUEST.includes(p.n) && fitsPad(craftSize({ spec: SHIP_TYPES.kestrel.spec }), p));
  const c = over(sc, 'kestrel', pad, SHIP_TYPES.kestrel.spec.clear * 1000 + 3, 15.4);
  c.rotCorr = true;
  down(sc, c, 10);
  assert.notEqual(c.mode, 'docked');
  assert.match(c.msg, /16° off its line, 15° at most/);
});

test('a wall pad and a ceiling pad take a ship within the tolerance', () => {
  const sc = sceneWith({ station: true });
  for (const pad of [PADS.find((p) => Math.abs(p.up[1]) > 0.99 && p.size === 'L'), PADS.find((p) => p.up[2] < -0.99 && p.size === 'L')]) {
    assert.ok(pad);
    for (const [yaw, docks] of [[10, true], [-170, true], [30, false]]) {
      const c = over(sc, 'kestrel', pad, SHIP_TYPES.kestrel.spec.clear * 1000 + 3, yaw);
      c.rotCorr = true;
      down(sc, c, 15);
      assert.equal(c.mode === 'docked', docks, `pad ${pad.n}, nose ${yaw}°: ${c.msg}`);
    }
  }
});

test('the pad view reads the gear\'s height, docked only when the game says so, and nothing under an aerostat\'s deck', () => {
  const sc = sceneWith({ station: true });
  const pad = PADS.find((p) => GUEST.includes(p.n) && fitsPad(craftSize({ spec: SHIP_TYPES.kestrel.spec }), p));
  const c = over(sc, 'kestrel', pad, 0, 0);
  placeOnPad(sc, c, pad.n);
  const v = padView(sc, c);
  assert.ok(v.docked && Math.abs(v.p[2] - v.clear) < 1e-6, 'docked, its gear on the deck');
  // a settlement: landed off the pad given (on the next one) is not docked; a stale aerostat clearance doesn't hide it
  const sb = sceneWith({ base: true }), base = sb.bases[0], body = sb.byId[base.bodyId];
  const d = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sb, d, body.id, base.pads[0].nb, base.f);
  d.dockBase = { base: base.id, pad: base.pads[1].n }; d.atBase = null; d.dockSpire = 2; d.spireId = 'nowhere';
  const w = padView(sb, d);
  assert.ok(w && w.kind === 'base' && !w.docked && !w.ok.over, 'landed beside it: not docked, off the pad');
  // an aerostat: tipped 25° is level enough for its pads (as it lands); under its deck is not over it
  const s = fresh('padview-review-air'), at = mavisAt(s.space.galaxySeed, data.space), sa = systemScene(s.space.galaxySeed, at.systemId, data.space, 0), sp = aerostatsOf(sa)[0];
  const e = makeCraft('ship', [0, 0, 0]);
  e.fr = { kind: 'spin', id: sp.body.id }; e.dockSpire = sp.pads[0].n; e.spireId = sp.id; e.mode = 'normal'; e.gear = true;
  const put = (h, tilt) => { e.p = v3.add(sp.pads[0].P, v3.mul(sp.u, h / 1000)); const u = v3.add(v3.mul(sp.u, Math.cos(tilt * D)), v3.mul(sp.r, Math.sin(tilt * D))); const o = ortho(sp.f, u); e.f = o.f; e.r = o.r; e.u = o.u; return padView(sa, e); };
  const tipped = put(40, 25);
  assert.ok(tipped.ok.level && tipped.aligned, 'level enough for an aerostat pad');
  assert.ok(!put(40, 40).ok.level);
  const under = put(-120, 0);
  assert.ok(under && !under.ok.over && !under.aligned, 'under the deck');
  assert.ok(DOCK_TOL.showM >= 120);
});
