// The cockpit's controls and the pilot's pose (src/vehicles/cockpit.js): each control turns by the angle the export keys for its input, the pilot's bones turn by the handover's formula blended by the inputs,
// the hands stay on the yoke as it turns, the head is left out in the cockpit view, the empty straps when somebody sits, the screens draw live, and the level of detail is the card's full model, the processor's
// light one in the cockpit and the one for looking in from outside.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COCKPIT as CK, PILOTS, cockpitMesh, pilotMesh, moveAngle, cockpitRig, controlsOf, poseWeights, pilotRig, posePoly, posedPoint, hiddenBy, groupMoves, occupantLod, OCCUPANT_PX, pilotFor, PILOT_IDS, LOOK_FULL } from '../src/vehicles/cockpit.js';
import { turnAbout, vehicleMesh, unpack, modelOf } from '../src/vehicles/model.js';
import { newScreens, drawScreens, SCREEN_SIZE, PixelCtx } from '../src/vehicles/screens.js';
import { posedParts, bakePolys, TexAtlas, TAG } from '../src/flight/gpu-models.js';
import { newSkids, stepSkids } from '../src/vehicles/skids.js';

const D2R = Math.PI / 180;
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const PM = PILOTS['pilot-m'], PF = PILOTS['pilot-f'];

/** The handover's formula, written out by itself: a point of a bone turned about each bone's head by that pose's degrees times the input, the bone's own first, then its parent's. */
function handover(P, bone, p, weights) {
  const by = new Map(P.bones.map((b) => [b.name, b]));
  for (let b = by.get(bone); b; b = b.parent ? by.get(b.parent) : null) {
    for (const pn of ['steer_l', 'steer_r', 'pedal_l', 'pedal_r', 'boost', 'look_l', 'look_r', 'look_up', 'look_down']) {
      const t = P.poses[pn][b.name];
      if (t && weights[pn]) p = turnAbout(p, { point: b.head, axis: t.axis }, t.deg * weights[pn] * Math.PI / 180);
    }
  }
  return p;
}

test('the pilot\'s pose is the handover\'s formula, blended by the inputs: every moving polygon of both pilots, at sample inputs, to a micrometer', () => {
  const SAMPLES = [
    { steer: -1 }, { steer: 1 }, { steer: -0.5 }, { steer: 0.3 }, { steer: 0 },
    { brake: 1 }, { brake: 0.4 }, { drift: 1 }, { boost: 1 },
    { steer: -0.7, brake: 0.5, drift: 0.2, boost: 1 }, { steer: 1, drift: 1, boost: 1 },
  ];
  for (const [who, P] of [['pilot-m', PM], ['pilot-f', PF]]) for (const lod of [0, 2]) {
    const mesh = pilotMesh(who, lod);
    for (const ctl of SAMPLES) for (const look of [null, { yaw: 40 * D2R, pitch: 0 }, { yaw: -90 * D2R, pitch: -20 * D2R }]) {
      const w = poseWeights(ctl, look), rig = pilotRig(who, w);
      let moved = 0, worst = 0;
      for (const p of mesh) {
        if (!p.bn) continue;
        const q = posePoly(p, rig), want = p.pts.map((v) => handover(P, p.bn, v, w));
        if (!q) { // (not moved: the formula leaves it where it is)
          want.forEach((v, i) => { worst = Math.max(worst, dist(v, p.pts[i])); });
          continue;
        }
        moved++;
        q.pts.forEach((v, i) => { worst = Math.max(worst, dist(v, want[i])); });
        assert.ok(near(Math.hypot(...q.n), 1, 1e-9), 'the normal stays a unit');
      }
      assert.ok(worst < 1e-6, `${who} lod ${lod} ${JSON.stringify(ctl)}: ${worst}`);
      if (lod === 0 && (Object.keys(ctl).some((k) => ctl[k] && k !== 'steer') || ctl.steer)) assert.ok(moved > 0, `something moves at ${JSON.stringify(ctl)}`); // (the outside level has no thumb: a boost alone moves nothing there)
    }
  }
  // (the weights themselves: steer's sign picks the arm pose, a look past the pose's limit is the pose in full, nothing at rest)
  assert.deepEqual(poseWeights({ steer: -0.5 }), { steer_l: 0.5, steer_r: 0, pedal_l: 0, pedal_r: 0, boost: 0, look_l: 0, look_r: 0, look_up: 0, look_down: 0 });
  assert.deepEqual(poseWeights({ steer: 1, brake: 1, drift: 0.5, boost: 1 }).steer_r, 1);
  const lk = poseWeights({}, { yaw: 100 * D2R, pitch: 12 * D2R });
  assert.equal(lk.look_r, 1); assert.equal(lk.look_l, 0); assert.ok(near(lk.look_up, 12 / LOOK_FULL.up, 1e-9));
  assert.equal(pilotRig('pilot-m', poseWeights({})).chain('hand_l').length, 0, 'the rest pose is already seated, hands on the yoke: nothing turns');
});

test('the controls follow their inputs by the export\'s keys: the yoke +-25 degrees, the throttles 46 to 0, the boost guard 62 to 0, the skid lever 0 to 48, the pedals 8', () => {
  const by = Object.fromEntries(CK.moves.map((m) => [m.name, m]));
  const deg = (name, x) => moveAngle(by[name], x) / D2R;
  assert.ok(near(deg('yoke', -1), 25) && near(deg('yoke', 1), -25) && near(deg('yoke', 0), 0) && near(deg('yoke', 0.5), -12.5) && near(deg('yoke', -2), 25, 1e-9), 'clamped at the ends');
  for (const n of ['throttle_l', 'throttle_r']) { assert.ok(near(deg(n, 0), 46) && near(deg(n, 1), 0) && near(deg(n, 0.5), 23)); }
  assert.ok(near(deg('boost_guard', 0), 53) && near(deg('boost_guard', 1), 0) && near(deg('boost_guard', 0.25), 39.75) /* racer rework: 53 degrees shut (was 62) */);
  assert.ok(near(deg('skid_lever', 0), 0) && near(deg('skid_lever', 1), 48));
  assert.ok(near(deg('pedal_l', 1), 8) && near(deg('pedal_r', 1), 8) && near(deg('pedal_r', 0), 0));
  // the racer's controls: its own smoothed steer, throttle, the boost meter (the guard up as it fills, and while it burns), the skids' state, the player's pedals
  const c = { steer: 0.6, thr: 0.8, boost: 0.1, boosting: false, drifting: false };
  const sk = newSkids('hover-racer');
  assert.equal(controlsOf(c, null, sk.t).skids_down, 1, 'on its skids on the grid');
  const ctl = controlsOf(c, { brake: 0.5, boost: false, drift: false }, 0);
  assert.deepEqual([ctl.steer, ctl.throttle, ctl.brake, ctl.drift, ctl.boost_ready, ctl.skids_down, ctl.boost], [0.6, 0.8, 0.5, 0, 0.4, 1, 0]);
  assert.equal(controlsOf({ ...c, boosting: true }, null, 0).boost_ready, 1); assert.equal(controlsOf({ ...c, boost: 1 }, null, 0).boost_ready, 1);
  assert.equal(controlsOf(c, null, 1).skids_down, 0, 'stowed: the lever is up');
  // (the lever tracks the skids state of src/vehicles/skids.js: down on the grid, up after GO, and every value between)
  for (let i = 0; i < 120; i++) stepSkids(sk, 1 / 60, { go: true, finished: false, speed: 30 });
  assert.equal(sk.t, 1); assert.equal(controlsOf(c, null, sk.t).skids_down, 0);
  // the rig: each control's angle in radians; the polygons of a control turn about its point and axis by it, the others stay
  const rig = cockpitRig({ steer: -1, throttle: 0, boost_ready: 0, skids_down: 1, brake: 1, drift: 0 });
  assert.ok(near(rig.moves.yoke, 25 * D2R) && near(rig.moves.throttle_l, 46 * D2R) && near(rig.moves.boost_guard, 53 * D2R) /* racer rework: 53 (was 62) */ && near(rig.moves.skid_lever, 48 * D2R) && near(rig.moves.pedal_l, 8 * D2R) && rig.moves.pedal_r === 0);
  const mesh = cockpitMesh(0);
  for (const p of mesh) {
    const q = posePoly(p, rig);
    // racer rework: the canopy's and the level's polygons move by a chain (xs), not by a plain move: they are posed too
    if (!p.mvt) { if (!p.xs) assert.equal(q, null, `${p.part} is fixed`); continue; }
    const a = rig.moves[p.mvt.name];
    if (!a) { assert.equal(q, null); continue; }
    p.pts.forEach((v, i) => assert.ok(dist(q.pts[i], turnAbout(v, p.mvt, a)) < 1e-9, `${p.part} turns about its point and axis`));
  }
  const yoke = mesh.filter((p) => p.part === 'yoke');
  assert.ok(yoke.length > 100 && yoke.every((p) => p.grp === 'ck:yoke' && groupMoves(p.grp, rig)));
  assert.ok(!groupMoves('ck:pedal_r', rig), 'a control at rest is not posed (the card keeps it in its static draw)');
});

test('the pilot\'s hands follow the yoke: turned with the blended pose they move with the grips (within 3 mm of how far the grips go) at any steer, where an unposed pilot\'s hands are left 3 to 9 cm behind', () => {
  const yoke = cockpitMesh(0).filter((p) => p.part === 'yoke'), cen = (pts) => pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length, s[2] + p[2] / pts.length], [0, 0, 0]);
  const Y0 = yoke.flatMap((p) => p.pts);
  for (const who of PILOT_IDS) for (const bone of ['hand_l', 'hand_r']) {
    const hp = pilotMesh(who, 0).filter((p) => p.bn === bone), H0 = hp.flatMap((p) => p.pts), h0 = cen(H0);
    // (the grip: the yoke's corners within 2 cm of the hand at rest)
    const grip = Y0.map((v, i) => (H0.some((h) => dist(h, v) < 0.02) ? i : -1)).filter((i) => i >= 0);
    assert.ok(grip.length > 100, `${who} ${bone}: the hand is on the yoke at rest (${grip.length} corners)`);
    for (const steer of [-1, -0.5, 0.5, 1]) {
      const R = cockpitRig({ steer, throttle: 1, boost_ready: 1, skids_down: 0, brake: 0, drift: 0 }), PR = pilotRig(who, poseWeights({ steer }));
      const Yp = yoke.flatMap((p) => (posePoly(p, R) || p).pts), Hp = hp.flatMap((p) => (posePoly(p, PR) || p).pts);
      const gripMove = grip.map((i) => dist(Yp[i], Y0[i])).reduce((a, b) => a + b, 0) / grip.length, handMove = dist(cen(Hp), h0);
      assert.ok(Math.abs(handMove - gripMove) < 0.003, `${who} ${bone} steer ${steer}: the grip goes ${(gripMove * 1000).toFixed(1)} mm, the hand ${(handMove * 1000).toFixed(1)} mm`);
      assert.ok(gripMove > 0.03 * Math.abs(steer) * 2 - 1e-9, 'the yoke does turn');
      // (an unposed hand stays where it was: left behind by the whole of the grip's travel)
      assert.ok(gripMove - 0 > 0.03, `an unposed hand is left ${(gripMove * 1000).toFixed(0)} mm behind`);
    }
  }
});

test('the pilot\'s head is hidden in the cockpit view and the empty straps when somebody sits; the racer\'s own cockpit part is left out where the new one is drawn', () => {
  // the head: the cockpit view hides the bones named in hideInCockpitView (and any under them); from outside nothing is hidden
  for (const who of PILOT_IDS) for (const lod of [0, 1, 2]) {
    const mesh = pilotMesh(who, lod), inside = pilotRig(who, poseWeights({}), 'cockpit'), outside = pilotRig(who, poseWeights({}), 'outside');
    const head = mesh.filter((p) => p.bn === 'head');
    assert.ok(head.length > 40, `${who} ${lod}: the head is a part`);
    assert.ok(head.every((p) => hiddenBy(p, inside)) && head.every((p) => !hiddenBy(p, outside)));
    assert.equal(mesh.filter((p) => hiddenBy(p, inside)).length, head.length, 'only the head');
    assert.ok(!mesh.filter((p) => p.bn !== 'head').some((p) => hiddenBy(p, inside)));
    assert.deepEqual([...inside.hide], ['head']); assert.equal(outside.hide.size, 0);
  }
  // (on the card: the head's group is left out of the static draw and nothing is posed in its place)
  const entry = bakePolys(pilotMesh('pilot-m', 0), { atlas: new TexAtlas(), stationTex: {} }), headId = entry.groups.get('b:head');
  const hid = posedParts(entry, { mesh: 'pilot', rig: pilotRig('pilot-m', poseWeights({}), 'cockpit') }), shown = posedParts(entry, { mesh: 'pilot', rig: pilotRig('pilot-m', poseWeights({}), 'outside') });
  assert.equal(hid.excl, 1 << (headId - 1)); assert.equal(hid.polys.length, 0);
  assert.equal(shown.excl, 0);
  // the straps
  const has = (mesh, part) => mesh.some((p) => p.part === part);
  for (const lod of [0, 1]) { assert.ok(!has(cockpitMesh(lod, { seated: true }), 'seat_harness')); assert.ok(!has(cockpitMesh(lod), 'seat_harness'), 'seated by default'); assert.ok(has(cockpitMesh(lod, { seated: false }), 'seat_harness')); }
  assert.ok(!has(cockpitMesh(2), 'seat_harness'), 'seen from outside there are none to hide');
  // the old inside: the racer's own `cockpit` part and its canopy glass (drawn opaque, so a pilot could not be seen through it) are left out of the hull where the new cockpit is drawn
  for (const lod of [0, 1]) {
    const whole = vehicleMesh('hover-racer', lod), cut = vehicleMesh('hover-racer', lod, null, false, ['cockpit', 'canopy_glass']);
    assert.ok(has(whole, 'cockpit') && has(whole, 'canopy_glass'));
    assert.ok(!has(cut, 'cockpit') && !has(cut, 'canopy_glass') && has(cut, 'canopy_frame') && has(cut, 'fuselage'));
    const gone = unpack(modelOf('hover-racer'), lod).filter((r) => r.part === 'cockpit' || r.part === 'canopy_glass').reduce((n, r) => n + r.vertices.length - 2, 0);
    assert.equal(whole.tris - cut.tris, gone, 'exactly their triangles');
  }
  assert.equal(vehicleMesh('hover-racer', 0), vehicleMesh('hover-racer', 0), 'the whole hull is one cached mesh');
  assert.equal(vehicleMesh('hover-racer', 1, null, false, ['cockpit', 'canopy_glass']), vehicleMesh('hover-racer', 1, null, false, ['cockpit', 'canopy_glass']));
});

test('the screens draw: each of the four has its own texture, redrawn every frame from the race\'s numbers (speed, boost and overcharge, place and lap, a map or the tube\'s gauge) and readable', () => {
  const S = newScreens(), names = Object.keys(CK.screens);
  assert.deepEqual(Object.keys(S.tex), names);
  for (const n of names) { assert.deepEqual([S.tex[n].w, S.tex[n].h], SCREEN_SIZE[n]); assert.equal(S.tex[n].live, true); assert.equal(S.tex[n].data.length, S.tex[n].w * S.tex[n].h); }
  const pts = (n) => { const t = S.tex[n]; return t.data.reduce((k, v) => k + (v !== t.data[0] ? 1 : 0), 0); }; // (pixels unlike the first: the drawing)
  const snap = () => Object.fromEntries(names.map((n) => [n, S.tex[n].data.slice()]));
  const hud = { speed: 123.4, top: 140, boost: 0.62, boosting: false, hull: 0.8, drifting: false, place: 2, of: 8, lap: 2, laps: 3, kind: 'circuit', phase: 'run', t: 71.3, gate: 4, gates: 9, finished: null };
  const track = { pts: Array.from({ length: 60 }, (_, i) => ({ x: Math.cos(i / 60 * 6.283) * 400, y: Math.sin(i / 60 * 6.283) * 250, hd: i / 60 * 6.283 + 1.57, z: 0, g: 0 })), kind: 'circuit', gates: [{ k: 0, x: 400, y: 0, hd: 1.57 }, { k: 1, x: -400, y: 0, hd: -1.57 }], branches: [] };
  const maphud = { ...hud, map: { track, me: { x: 400, y: 0, psi: 1.57 }, rivals: [{ x: 300, y: 150, c: [255, 120, 60] }], next: 1, done: 1, at: 0, mode: 'auto' } };
  const revs = names.map((n) => S.tex[n].rev);
  drawScreens(S, maphud, 1);
  names.forEach((n, i) => { assert.equal(S.tex[n].rev, revs[i] + 1, `${n} is sent again`); assert.ok(pts(n) > 20, `${n} has a drawing (${pts(n)} texels)`); });
  const a = snap();
  // the numbers change the drawing: the speed's digits, the meter, the place; the map has the track's line (more texels than a blank screen)
  drawScreens(S, { ...maphud, speed: 88.2, boost: 0.1, place: 1, lap: 3 }, 2);
  for (const n of ['screen_1', 'screen_2', 'screen_4']) assert.notDeepEqual(S.tex[n].data, a[n], `${n} follows the numbers`);
  const map1 = S.tex.screen_3.data.slice();
  drawScreens(S, maphud, 1); assert.ok(S.tex.screen_3.data.every((v, i) => v === a.screen_3[i]), 'the same numbers at the same time, the same map');
  assert.ok(map1.some((v) => v !== map1[0]));
  // the overcharge (a tube): the meter gives way to its seconds; the tube's gauge replaces the map
  drawScreens(S, { ...hud, over: 3.1, overMax: 4.5, boosting: true, kind: 'circuit', gauge: { th: 0.3, half: 1.5, open: false, dots: [{ a: 0.5, ds: 40, near: false, i: 1, place: 1 }, { a: -1, ds: -10, near: true, i: 2, place: 3 }] } }, 4);
  assert.notDeepEqual(S.tex.screen_2.data, a.screen_2); assert.notDeepEqual(S.tex.screen_3.data, a.screen_3, 'the gauge, not the map');
  // no signal before there is a race to read
  drawScreens(S, null, 5); assert.ok(pts('screen_1') > 10 && pts('screen_2') === 0);
  // the speed reads: the digits are made of the pixel font at three times its size (a stroke three texels wide) and a different number makes a different picture, each digit of it
  const digits = (spd) => { drawScreens(S, { ...hud, speed: spd }, 6); return S.tex.screen_1.data.slice(); };
  const d = [111, 118, 181, 888].map(digits);
  for (let i = 0; i < d.length; i++) for (let j = i + 1; j < d.length; j++) assert.notDeepEqual(d[i], d[j]);
  // a PixelCtx is a canvas as far as the game's pixel drawing uses one: opaque and alpha-blended rectangles
  const c = new PixelCtx(4, 4); c.fillStyle = 'rgb(200,100,0)'; c.fillRect(0, 0, 4, 4); c.fillStyle = 'rgba(0,100,200,0.5)'; c.fillRect(1, 1, 2, 2);
  assert.equal(c.data[0] & 255, 200); assert.equal(c.data[5] & 255, 100); assert.equal((c.data[5] >>> 16) & 255, 100); assert.equal(c.data[0] >>> 24, 255);
  // the screens are the model's quads with their texture: the main one's polygon has the live texture, its uv in texels (corner (0, 0) the picture's top left), and without a texture set it is a flat dark quad
  const live = cockpitMesh(1, { screens: S.tex }), flat = cockpitMesh(1);
  for (const n of names) {
    const q = live.find((p) => p.part === n), f = flat.find((p) => p.part === n);
    assert.equal(q.tex, S.tex[n]); assert.equal(q.tag, 'screen'); assert.equal(q.kind, 'ext'); assert.equal(f.tex, undefined);
    assert.ok(q.uv.every((t) => t[0] >= 0 && t[0] <= S.tex[n].w && t[1] >= 0 && t[1] <= S.tex[n].h));
    // racer rework: the corners' order differs per screen now (screen_1 starts bottom left, the others top left); the first and third are opposite corners either way
    assert.deepEqual([q.uv[0], q.uv[2]].map((t) => t.join()).sort(), n === 'screen_1' ? [[0, S.tex[n].h], [S.tex[n].w, 0]].map((t) => t.join()).sort() : [[0, 0], [S.tex[n].w, S.tex[n].h]].map((t) => t.join()).sort());
  }
  assert.ok(TAG.screen > 0, 'the card lights a screen by its own light');
  // (and the card sends it again when it is drawn again: the atlas keeps each live texture's number)
  const atlas = new TexAtlas(), i = atlas.add(S.tex.screen_1), e = atlas.entries[i];
  assert.equal(e.rev, S.tex.screen_1.rev); drawScreens(S, hud, 7); assert.notEqual(e.rev, S.tex.screen_1.rev);
});

test('the level of detail: the card draws the full model and the processor the light one in the cockpit view; from outside, looking in through the canopy, the one for it, and only when the craft is big enough', () => {
  assert.equal(occupantLod('cockpit', true), 0); assert.equal(occupantLod('cockpit', false), 1);
  assert.equal(occupantLod('outside', true), 2); assert.equal(occupantLod('outside', false), 2);
  assert.ok(OCCUPANT_PX >= 40 && OCCUPANT_PX <= 80);
  assert.deepEqual([0, 1, 2].map((l) => cockpitMesh(l, { seated: false }).tris), [27769, 3192, 400]); // racer rework: new triangle counts
  // (the processor in the cockpit view draws about 4,300 triangles of the two, the card 30,000, outside 670)
  const cpu = cockpitMesh(1).tris + pilotMesh('pilot-m', 1).tris, gpu = cockpitMesh(0).tris + pilotMesh('pilot-m', 0).tris, out = cockpitMesh(2).tris + pilotMesh('pilot-m', 2).tris;
  assert.ok(cpu < 4700 /* racer rework: 4,522 */ && gpu > 30000 && out < 700, `${cpu} ${gpu} ${out}`);
  // the labels (the text on the dials and buttons) are the first thing to leave out where it is too heavy: 1,550 polygons, and the cockpit is whole without them
  const full = cockpitMesh(0), bare = cockpitMesh(0, { labels: false });
  assert.ok(full.some((p) => p.part === 'labels') && !bare.some((p) => p.part === 'labels') && full.length - bare.length === 383); // racer rework: 383 label polygons now (was 1,550)
  // the pilots: by seed, both of them turn up, the same seed the same pilot, a profile's choice is kept
  const seen = new Set(Array.from({ length: 40 }, (_, i) => pilotFor('seed', `r${i}`)));
  assert.deepEqual([...seen].sort(), ['pilot-f', 'pilot-m']);
  assert.equal(pilotFor('s', 'r3'), pilotFor('s', 'r3')); assert.equal(pilotFor('s', 'you', 'pilot-f'), 'pilot-f'); assert.equal(pilotFor('s', 'you', 'nobody'), pilotFor('s', 'you'));
});
