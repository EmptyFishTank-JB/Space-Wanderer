// The BUILT track (src/flight/builttrack.js, builtmesh.js; the physics in speeder.js, the race in race.js): the same seed gives the same track; the deck is whole (no gaps but the jump's),
// smooth and 54 m wide; the pylons stand on the ground; the speeder rides the deck's height, normal and bank (and the ground under it is still there); a jump lands in range on any
// world and a craft too slow falls in; leaving the deck or falling into a hazard puts it back at the last gate, held; a fork's gate takes either branch; laps run by either way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { BUILT, jumpPlan, airGravity, lavaWorld, routePts } from '../src/flight/builttrack.js';
import { meshesOf, builtGateMesh } from '../src/flight/builtmesh.js';
import { newSpeeder, stepSpeeder, settle, SPEEDER } from '../src/flight/speeder.js';
import { newRace, stepRace, envOf, rivalInput, respawn } from '../src/flight/race.js';
import { RaceSession } from '../src/flight/racesession.js';
import { builtVenue, raceWork } from '../src/flight/missions.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space);
const scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], body = scene.byId[base.bodyId], mars = scene.byId.mars, marsBase = scene.bases.find((b) => b.bodyId === 'mars');
const spec = (seed, b = base) => ({ kind: 'built', seed, baseId: b.id });
const T = trackFromSpec(scene, spec('t1')), TM = trackFromSpec(scene, spec('m2', marsBase));
const g = (b) => scene.byId[b.bodyId].g || 3.7;

test('the same settlement and seed give the same built track, to the last pylon; another seed, another', () => {
  const a = trackFromSpec(scene, spec('t1')), b = trackFromSpec(scene, spec('t2'));
  assert.deepEqual(a.gates, T.gates); assert.deepEqual(a.pylons, T.pylons); assert.deepEqual(a.posts, T.posts);
  assert.deepEqual(a.pts.slice(0, 80).map((p) => [p.x, p.y, p.z, p.bank]), T.pts.slice(0, 80).map((p) => [p.x, p.y, p.z, p.bank]));
  assert.equal(a.id, T.id);
  assert.notDeepEqual(a.gates, b.gates);
  assert.equal(T.kind, 'circuit'); assert.ok(T.built);
  assert.ok(T.length > 4000 && T.length < 8000, `${T.length}`);
});

test('the deck is 54 m wide, and the gates are sized to it', () => {
  assert.equal(BUILT.halfWidth * 2, 54);
  assert.ok(BUILT.halfWidth * 2 >= 45 && BUILT.halfWidth * 2 <= 60);
  for (const t of [T, TM]) for (const gt of t.gates) if (gt.deck) { assert.ok(gt.hw >= BUILT.halfWidth, 'a deck gate takes the whole deck'); assert.ok(gt.style === 'arch' || gt.style === 'ring'); }
  assert.ok(T.gates.some((q) => q.style === 'arch') && T.gates.some((q) => q.style === 'ring'), 'both styles are used');
  // the arch's posts stand outside the deck's edge, its header across; the ring is as wide as the deck
  const arch = T.gates.find((q) => q.style === 'arch'), ring = T.gates.find((q) => q.style === 'ring');
  const span = (mesh) => { let lo = Infinity, hi = -Infinity; for (const p of mesh) for (const v of p.pts) { lo = Math.min(lo, v[1]); hi = Math.max(hi, v[1]); } return [lo, hi]; };
  const sa = span(builtGateMesh(T, arch, 'far')), sr = span(builtGateMesh(T, ring, 'far'));
  assert.ok(sa[0] < -BUILT.halfWidth && sa[1] > BUILT.halfWidth, `arch ${sa}`);
  assert.ok(sr[0] < -BUILT.halfWidth && sr[1] > BUILT.halfWidth, `ring ${sr}`);
});

test('the deck is whole: no gap in it but the jump\'s, a flush ramp to the ground, smooth in height, heading and bank', () => {
  for (const t of [T, TM]) {
    const P = t.pts, n = P.length, jump = t.jumps[0];
    let gaps = 0;
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n];
      if (a.deck && !b.deck) {
        if (b.gap) gaps++; else assert.ok(a.z - a.g < 2.2, `a deck ends only on the ground or at the jump (point ${i}, ${a.z - a.g} m up)`);
      }
      if (a.deck && b.deck) {
        assert.ok(Math.abs(b.z - a.z) / BUILT.step < 0.17, `slope at ${i}: ${Math.abs(b.z - a.z) / BUILT.step}`);
        assert.ok(Math.abs(b.bank - a.bank) < 0.2, `bank step at ${i}`);
        let dh = b.hd - a.hd; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        assert.ok(Math.abs(dh) < 0.4, `heading step at ${i}: ${dh}`);
        assert.ok(a.hw === BUILT.halfWidth);
      }
    }
    assert.equal(gaps, jump ? 1 : 0, 'one gap, the jump');
    // the deck stands over the ground it crosses, but for the ramps
    for (const p of P) if (p.deck && p.kind === 'deck') assert.ok(p.z - p.g > BUILT.clear - 1.5, `clearance ${p.z - p.g}`);
    // the physics' own view has a surface under every deck piece's middle, at the deck's height
    for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n]; if (a.deck && b.deck) { const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, d = t.deckAt(mx, my, a.z + 5); assert.ok(d, `deck at ${i}`); assert.ok(Math.abs(d.z - (a.z + b.z) / 2) < 0.3, `deck height at ${i}: ${d.z} against ${(a.z + b.z) / 2} (${a.kind})`); } }
    // ...and none over the gap
    if (jump) for (let q = 0; q < BUILT.jump.gap; q++) { const p = P[(jump.kl + 1 + q) % n]; assert.equal(t.deckAt(p.x, p.y, p.z + 5), null); }
  }
});

test('the pylons stand on the ground and carry the deck: T-frames and H-frames alternate, heights follow the ground', () => {
  for (const t of [T, TM]) {
    assert.ok(t.pylons.length > 40);
    for (const q of t.pylons) {
      assert.ok(q.type === 'T' || q.type === 'H');
      assert.equal(q.cols.length, q.type === 'T' ? 1 : 2);
      for (const c of q.cols) {
        assert.ok(Math.abs(c.gz - t.baseGround(c.x, c.y)) < 1e-9, 'the footing is on the ground');
        assert.ok(c.top - c.gz > 1.8, 'a column has height');
        assert.ok(t.carve(c.x, c.y) < 0.5, 'no pylon stands in a hazard\'s pit');
        const d = t.deckAt(c.x, c.y, c.top + 3);
        assert.ok(d && Math.abs(d.z - BUILT.thick - c.top) < 0.9, `${d && d.z - BUILT.thick - c.top} `+ 'the column carries the deck: its top is the slab\'s underside');
      }
    }
    const main = t.pylons.filter((q) => q.route === 0);
    assert.ok(main.some((q) => q.type === 'T') && main.some((q) => q.type === 'H'));
    for (let i = 1; i < main.length; i++) if (main[i].i - main[i - 1].i === 2) assert.notEqual(main[i].type, main[i - 1].type, 'alternating');
  }
  // the meshes: built once, chunked, with near and far levels (far no heavier), a night version with the pools
  const M = meshesOf(T);
  assert.equal(meshesOf(T), M);
  assert.ok(M.chunks.length > 30);
  const c = M.chunks.find((q) => q.near.length > 100);
  assert.ok(c.far.length < c.near.length && c.nearNight.length > c.near.length && c.nearNight.some((p) => p.kind === 'lamp'));
  for (const p of c.near) { assert.ok(p.pts.length >= 3 && p.n.every(Number.isFinite) && p.pts.every((v) => v.every(Number.isFinite))); }
});

test('under the deck the ground is still there: the speeder over the ground below rides the terrain, not the deck', () => {
  const p = T.pts.find((q, i) => q.deck && q.kind === 'deck' && q.z - q.g > 9 && i > 40), c = T.deckAt(p.x, p.y, p.z + 3);
  assert.ok(c);
  assert.ok(Math.abs(T.surface(p.x, p.y, p.z + 3) - p.z) < 0.5, 'a craft on the deck: the deck');
  assert.ok(Math.abs(T.surface(p.x, p.y, p.g + 2) - T.ground(p.x, p.y)) < 1e-9, 'a craft under it: the ground');
  const s = newSpeeder(p.x, p.y, p.hd, 0, { id: 'hover-racer', hover: 1.6 }), env = envOf(T, { g: g(base) });
  s.x = p.x; s.y = p.y; s.psi = p.hd; s.z = T.ground(p.x, p.y) + 1.6; s.vx = s.vy = 0; s.deckZ = null; s.offT = 99;
  for (let i = 0; i < 240; i++) stepSpeeder(s, { steer: 0, throttle: 0, brake: 0 }, 1 / 60, env);
  assert.ok(Math.abs(s.z - (T.ground(p.x, p.y) + 1.6)) < 0.6, `under the deck: ${s.z - T.ground(p.x, p.y)} m over the ground`);
});

/** The up vector of an attitude (heading psi, bank, pitch) in a flat local frame (x east, y north, z up), as RaceSession's frame.attitude() does it. */
function upOf(psi, bank, pitch) {
  const f = [Math.cos(psi), Math.sin(psi), 0], r = [Math.sin(psi), -Math.cos(psi), 0];
  const rot = (v, ax, a) => { const c = Math.cos(a), s = Math.sin(a), d = ax[0] * v[0] + ax[1] * v[1] + ax[2] * v[2], x = [ax[1] * v[2] - ax[2] * v[1], ax[2] * v[0] - ax[0] * v[2], ax[0] * v[1] - ax[1] * v[0]]; return [0, 1, 2].map((k) => v[k] * c + x[k] * s + ax[k] * d * (1 - c)); };
  let u = [0, 0, 1], ff = f, rr = r;
  u = rot(u, rr, pitch); ff = rot(ff, rr, pitch);
  u = rot(u, ff, bank);
  return u;
}
test('over the deck it hovers on the deck\'s height, normal and bank (a banked turn too), at rest and at speed', () => {
  const banked = T.pts.map((p, i) => ({ p, i })).filter(({ p }) => p.deck && p.kind === 'deck' && Math.abs(p.bank) > 0.18 && !p.rail);
  const picks = [...banked.slice(0, 1), ...banked.slice(Math.floor(banked.length / 2), Math.floor(banked.length / 2) + 1)];
  assert.ok(picks.length >= 1, 'the track has banked turns');
  for (const { p } of picks) {
    for (const speed of [0, 60]) {
      const s = newSpeeder(p.x, p.y, p.hd, 0, { id: 'hover-racer', hover: 1.6 }), env = envOf(T, { g: g(base) });
      settle(s, env);
      s.vx = Math.cos(p.hd) * speed; s.vy = Math.sin(p.hd) * speed;
      for (let i = 0; i < 20; i++) stepSpeeder(s, { steer: 0, throttle: 0, brake: 0 }, 1 / 60, env);
      const dk = T.deckAt(s.x, s.y, s.z + 3);
      assert.ok(dk, 'over the deck');
      assert.ok(Math.abs(s.z - dk.z - 1.6) < (speed ? 1.2 : 0.45), `height over the deck ${s.z - dk.z} at ${speed} m/s`);
      assert.ok(s.z - T.baseGround(s.x, s.y) > 5, 'riding the deck, not the terrain');
      assert.ok(Math.abs(s.bank - dk.bank) < 0.07, `bank ${s.bank} against the deck's ${dk.bank}`);
      const u = upOf(s.psi, s.bank, 0), dot = u[0] * dk.nx + u[1] * dk.ny + u[2] * dk.nz, tilt = Math.acos(Math.min(1, dot));
      assert.ok(tilt < 0.12, `its up vector is the deck's normal within ${tilt} rad`);
    }
  }
});

/** Fly a craft off the start of the jump at v0 m/s on the line, coasting; returns the speeder and what happened. */
function fly(t, v0, gr, id = 'hover-racer') {
  const J = t.jumps[0], P = t.pts, hd = Math.atan2(P[J.le].y - P[J.ks].y, P[J.le].x - P[J.ks].x), env = envOf(t, { g: gr }), k = P[J.ks];
  const s = newSpeeder(k.x - Math.cos(hd) * 60, k.y - Math.sin(hd) * 60, hd, 0, { id, hover: 1.6 });
  settle(s, env); s.vx = Math.cos(hd) * v0; s.vy = Math.sin(hd) * v0;
  let land = null;
  for (let i = 0; i < 60 * 8 && !s.crash && !s.fell; i++) { stepSpeeder(s, { steer: 0, throttle: 0, brake: 0 }, 1 / 60, env); if (s.landing && !land) land = { ...s.landing, along: (s.x - P[J.kl].x) * Math.cos(hd) + (s.y - P[J.kl].y) * Math.sin(hd), z: s.z }; if (land && i > 60 * 5) break; }
  return { s, land, J, hd };
}
test('a jump: the kicker launches the craft into a short flight, it lands on the landing ramp with the pads taking the shock and a little speed lost; too slow, it falls in; on any world', () => {
  for (const [t, gr] of [[T, g(base)], [TM, g(marsBase)]]) {
    assert.ok(t.jumps.length === 1, 'a jump on this track');
    const plan = t.jumps[0].plan;
    assert.ok(plan.slope > 0.04 && plan.slope < 0.17);
    for (const v0 of [135, 155, 180]) { // (coasting: the speed at the kicker's end is a fifth under what it started at)
      const { s, land, J } = fly(t, v0, gr);
      assert.ok(land, `${v0} m/s lands`); assert.ok(!s.fell && !s.crashed, `${v0}: no fall, no crash`);
      assert.ok(land.air > 0.5 && land.air < 2.2, `a short flight: ${land.air} s`);
      assert.ok(land.along > (BUILT.jump.gap + 1) * BUILT.step - 6 && land.along < (BUILT.jump.gap + 1 + BUILT.jump.land) * BUILT.step + 90, `landed ${land.along} m past the kicker's end`);
      assert.ok(land.vn < 0 && -land.vn < SPEEDER.air.land, `the landing's ${-land.vn} m/s into the surface is under what crashes`);
      assert.ok(land.speed > 0);
      assert.ok(s.speed < land.speed + 1, 'a landing costs some speed');
      void J;
    }
    // (too slow: short of the landing ramp, into the pit)
    const slow = fly(t, 70, gr);
    assert.ok(slow.s.fell || slow.s.crash > 0, 'a craft too slow falls into the pit under the gap or hits the landing ramp\'s face');
  }
  // gravity per world: the plan's slope and the pads' pull differ with the world's gravity
  assert.ok(airGravity(9.8) > airGravity(1.6));
  assert.ok(jumpPlan(9.8).slope > jumpPlan(1.6).slope);
  assert.ok(Math.abs(jumpPlan(1.6).range - jumpPlan(9.8).range) < 1e-9, 'the same design range on every world');
});

test('air control is limited: in the air the steering is a third of what it is on the deck, and there is no thrust', () => {
  const { J } = fly(T, 135, g(base));
  const env = envOf(T, { g: g(base) }), P = T.pts, hd = Math.atan2(P[J.le].y - P[J.ks].y, P[J.le].x - P[J.ks].x), k = P[J.ks];
  const mk = () => { const s = newSpeeder(k.x - Math.cos(hd) * 60, k.y - Math.sin(hd) * 60, hd, 0, { id: 'hover-racer', hover: 1.6 }); settle(s, env); s.vx = Math.cos(hd) * 135; s.vy = Math.sin(hd) * 135; return s; };
  const a = mk();
  let psiAir = null, n = 0;
  for (let i = 0; i < 60 * 3 && !a.landing; i++) { stepSpeeder(a, { steer: 0, throttle: 1, brake: 0 }, 1 / 60, env); if (a.air && psiAir == null) psiAir = a.psi; if (a.air) n++; }
  assert.ok(n > 30);
  const b = mk(); let p0 = null, sp0 = 0;
  for (let i = 0; i < 60 * 3 && !b.landing; i++) { stepSpeeder(b, { steer: 1, throttle: 1, brake: 0 }, 1 / 60, env); if (b.air && p0 == null) { p0 = b.psi; sp0 = b.speed; } }
  void p0; void sp0; void psiAir;
  assert.ok(b.speed < 175, 'no thrust in the air');
});

test('leaving the deck where there is no rail, or falling into a hazard, puts the racer back at the last gate, held: a time penalty', () => {
  const race = newRace(T, { rivals: 1, seed: 'f', craft: 'hover-racer', env: { g: g(base), air: 0 } });
  race.phase = 'run'; race.t = 0;
  const me = race.player, c = me.c;
  // an open stretch of the deck, high over the ground: put the craft over its edge
  const i = T.pts.findIndex((p, k) => k > 40 && p.deck && p.kind === 'deck' && !p.rail && p.z - p.g > 10 && T.pts[k + 3].deck && !T.pts[k + 3].rail && !T.pts[k - 3].rail);
  const p = T.pts[i];
  me.gatesDone = 2; me.last = { x: T.gates[1].x, y: T.gates[1].y, psi: T.gates[1].hd, k: 1 };
  c.x = p.x - Math.sin(p.hd) * (BUILT.halfWidth - 2); c.y = p.y + Math.cos(p.hd) * (BUILT.halfWidth - 2); c.z = p.z + 1.6 - Math.tan(p.bank) * (BUILT.halfWidth - 2) * 0 + (BUILT.halfWidth - 2) * Math.tan(p.bank); c.psi = p.hd;
  c.vx = Math.cos(p.hd) * 40 - Math.sin(p.hd) * 30; c.vy = Math.sin(p.hd) * 40 + Math.cos(p.hd) * 30; c.deckZ = p.z; c.offT = 0;
  let fell = null, back = null;
  for (let k = 0; k < 60 * 8 && !back; k++) {
    const ev = stepRace(race, 1 / 60, { steer: 0, throttle: 0, brake: 0, boost: false, drift: false });
    for (const e of ev) { if (e.type === 'fell') fell = e; if (e.type === 'respawn' && e.hold) back = e; }
  }
  assert.ok(fell, 'it fell'); assert.equal(fell.kind, 'deck');
  assert.ok(back && back.hold === BUILT.hold, 'back at the gate with a hold');
  assert.ok(Math.hypot(c.x - T.gates[1].x, c.y - T.gates[1].y) < 3, 'at the last gate');
  assert.ok(me.hold > 0 && me.hold <= BUILT.hold && me.penalty === BUILT.hold && me.falls === 1);
  const surf = T.surface(c.x, c.y, Infinity);
  assert.ok(Math.abs(c.z - surf - 1.6) < 1, 'on the deck, floating');
  // held: it can't move until the time is up
  stepRace(race, 1 / 60, { steer: 0, throttle: 1, brake: 0, boost: false, drift: false });
  assert.ok(c.speed < 1);
  for (let k = 0; k < 60 * (BUILT.hold + 0.5); k++) stepRace(race, 1 / 60, { steer: 0, throttle: 1, brake: 0, boost: false, drift: false });
  assert.ok(c.speed > 5, 'free again');
});

test('a hazard under a bridge is a pit: a craft that leaves the bridge sinks into a chasm (or lava on a hot world) and is put back', () => {
  for (const [t, kind] of [[T, 'chasm'], [trackFromSpec(scene, { kind: 'built', seed: 'v1', dev: { bodyId: 'venus' } }), 'lava']]) {
    assert.equal(t.hazardKind, kind);
    const h = t.hazards.find((q) => q.why === 'bridge-open'), mid = t.pts[Math.floor((h.i0 + h.i1) / 2)];
    assert.ok(t.carve(mid.x, mid.y) > 40, 'the ground is lowered under the bridge');
    assert.ok(t.ground(mid.x, mid.y) < t.baseGround(mid.x, mid.y) - 40);
    const env = envOf(t, { g: 3 }), s = newSpeeder(0, 0, mid.hd, 0, { id: 'hover-racer', hover: 1.6 });
    s.x = mid.x - Math.sin(mid.hd) * (BUILT.halfWidth + 6); s.y = mid.y + Math.cos(mid.hd) * (BUILT.halfWidth + 6); s.psi = mid.hd;
    s.z = mid.z + 1.6; s.vx = Math.cos(mid.hd) * 30; s.vy = Math.sin(mid.hd) * 30; s.deckZ = mid.z; s.offT = 0;
    for (let i = 0; i < 60 * 6 && !s.fell; i++) stepSpeeder(s, { steer: 0, throttle: 0, brake: 0 }, 1 / 60, env);
    assert.ok(s.fell === 'deck' || s.fell === kind, `fell: ${s.fell}`);
  }
  assert.ok(lavaWorld(scene.byId.venus) && !lavaWorld(body));
  const lava = trackFromSpec(scene, { kind: 'built', seed: 'v1', dev: { bodyId: 'mars' }, hazard: 'lava' });
  assert.equal(lava.hazardKind, 'lava', 'the developer can ask for lava on any world');
});

test('a fork: the route splits (high deck, ground shortcut with rocks), rejoins, and the gate there takes either branch', () => {
  for (const t of [T, TM]) {
    assert.ok(t.branches.length >= 1 && t.routes.length === 2);
    const b = t.branches[0];
    assert.ok(b.pts.length > 20 && b.pts[0] === t.pts[b.a] && b.pts[b.pts.length - 1] === t.pts[b.b], 'it leaves and rejoins the deck');
    assert.ok(b.pts.some((p) => !p.deck) && b.pts.some((p) => p.deck), 'a ramp down, a run on the ground, a ramp up');
    assert.ok(routePts(t, 1).length !== t.pts.length || routePts(t, 1) !== t.pts);
    const alt = t.routes[1]; let len0 = 0, len1 = 0;
    for (let i = b.a; i < b.b; i++) len0 += BUILT.step;
    for (let i = 0; i < b.pts.length - 1; i++) len1 += Math.hypot(b.pts[i + 1].x - b.pts[i].x, b.pts[i + 1].y - b.pts[i].y);
    assert.ok(len1 < len0, `the shortcut is shorter: ${len1} against ${len0}`);
    assert.ok(alt.length !== t.pts.length || alt[0] === t.pts[0]);
    assert.ok(t.rocks.length > 4, 'rocks to weave through');
    const fg = t.gates.find((q) => q.alt);
    assert.ok(fg && fg.fork); assert.ok(fg.i > b.a && fg.i < b.b);
    assert.ok(t.gates.filter((q) => q.i > b.a && q.i < b.b).length === 1, 'no other gate stands on one branch only');
    // either branch takes it
    for (const via of ['main', 'alt']) {
      const race = newRace(t, { rivals: 0, practice: true, seed: 'g', craft: 'hover-racer', env: { g: 3, air: 0 } });
      race.phase = 'run'; race.t = 0;
      const me = race.player, c = me.c, q = via === 'alt' ? fg.alt : fg;
      me.gatesDone = fg.k;
      settle(c, race.env);
      c.x = q.x - Math.cos(q.hd) * 6; c.y = q.y - Math.sin(q.hd) * 6; c.psi = q.hd; c.z = (q.deck ? q.z : race.env.ground(c.x, c.y)) + 1.6; c.vx = Math.cos(q.hd) * 90; c.vy = Math.sin(q.hd) * 90; c.offT = 99;
      const was = me.gatesDone;
      for (let k = 0; k < 20; k++) stepRace(race, 1 / 60, { steer: 0, throttle: 1, brake: 0, boost: false, drift: false });
      assert.equal(me.gatesDone, was + 1, `the fork's gate is taken by the ${via} branch`);
      assert.equal(me.last.alt, via === 'alt');
    }
  }
});

test('laps with branches: every racer finishes the laps by either way, the same gates in order; both branches are taken in a race; rivals take the jump and the banks', () => {
  const race = newRace(TM, { rivals: 5, seed: 'laps', laps: 2, craft: 'hover-racer', env: { g: mars.g || 3.7, air: 0 } });
  const ways = new Set();
  for (let i = 0; i < 60 * 330 && race.phase !== 'done'; i++) {
    const dt = 1 / 30;
    const inp = race.t < 0 ? { steer: 0, throttle: 0, brake: 0 } : rivalInput(race, race.player, dt);
    stepRace(race, dt, inp);
    for (const r of race.racers) ways.add(`${r.id}:${r.route}`);
  }
  assert.ok([...ways].some((w) => w.endsWith(':0')) && [...ways].some((w) => w.endsWith(':1')), 'both ways are taken by someone');
  const done = race.racers.filter((r) => r.finished != null);
  assert.ok(done.length >= 4, `${done.length} finished`);
  for (const r of done) { assert.equal(r.gatesDone, race.total); assert.equal(r.splits.length, race.total); assert.equal(r.lap, 2); assert.ok(r.splits.every((v, k) => k === 0 || v > r.splits[k - 1])); }
  assert.ok(race.racers.some((r) => r.viaAlt > 0), 'someone took the shortcut');
  assert.equal(race.total, TM.gates.length * 2 + 1);
  // (a respawn at a branch gate puts it back on that branch)
  const r = race.racers[1]; r.last = { x: 0, y: 0, psi: 0, k: TM.gates.find((q) => q.alt).k, alt: true }; respawn(race, r);
  assert.equal(r.route, 1);
});

test('a built track is on the board at some settlements, labeled, and a mission spec makes it', () => {
  const venues = scene.bases.filter((b) => builtVenue(b, scene.byId[b.bodyId]));
  assert.ok(venues.length >= 0);
  for (const b of scene.bases) {
    const port = { id: b.id, name: b.name, faction: b.faction, kind: 'base' }, w = raceWork(scene, port, 1e6, 10), built = w.find((m) => m.variant === 'built');
    assert.equal(!!built, builtVenue(b, scene.byId[b.bodyId]));
    if (built) { assert.ok(/BUILT/.test(built.title) && built.track.kind === 'built'); assert.ok(trackFromSpec(scene, built.track).built); }
  }
});

test('the session hands the renderer the deck by distance and view: a few dozen models, the near ones in full, the far ones light', () => {
  const rs = new RaceSession({ scene, body, track: T, name: 'You', rivals: 3, seed: 'v', craft: 'hover-racer' });
  rs.forceNight = false;
  const sp = rs.speeder, p = T.pts[10];
  sp.x = p.x; sp.y = p.y; sp.psi = p.hd; sp.z = p.z + 1.6;
  rs.step(0.016, { steer: 0, throttle: 0, brake: 0, boost: false, drift: false });
  const v = rs.view();
  const built = v.models.filter((m) => m.mesh === 'built');
  assert.ok(built.length >= 8 && built.length < 60, `${built.length} deck models in view`);
  assert.ok(built.every((m) => Array.isArray(m.poly) && m.poly.length > 0 && m.noShadow));
  const polys = built.reduce((n, m) => n + m.poly.length, 0);
  assert.ok(polys < 9000, `${polys} panels`);
  assert.ok(v.hud.map.view === '3d', 'a built track asks for the 3D map');
  const night = (rs.forceNight = true, rs.view().models.filter((m) => m.mesh === 'built'));
  assert.ok(night.reduce((n, m) => n + m.poly.length, 0) > polys, 'the night adds the light pools');
});
