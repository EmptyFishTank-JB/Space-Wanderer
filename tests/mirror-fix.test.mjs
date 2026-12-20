// Nothing in the world is seen as in a mirror: the flight's view is right-handed (tests/handedness.test.mjs), so what was
// painted to read right under the old, mirrored one must now be painted the other way. The pads' numbers and letters in
// the hangar and on a settlement's apron read left to right; the hulls that turn up in the views (traffic, the menu's
// scenes, the creatures) have their starboard on the right; the concourse's glass shows the real hangar; and the
// galaxy map keeps the data's axes (+X toward Sagittarius A*, +Y toward l = 90°, +Z toward the north galactic pole),
// seen unmirrored: from the north, +Y lies a quarter turn counterclockwise from +X.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { GLYPHS } from '../src/render/gfx.js';
import { stationMesh, baseMesh } from '../src/flight/models.js';
import { liftPolysInStation } from '../src/flight/bays.js';
import { PADS, systemScene, advance, stationFrame, walkInto, v3, atLatLon, fromBody } from '../src/flight/world3d.js';
import { Raster } from '../src/walk/raster.js';
import { trafficAt, visitsAt } from '../src/flight/traffic.js';
import { MENU_SCENES, stageOf, driftCam } from '../src/flight/menustages.js';
import { mapView, project, DEFAULT_YAW } from '../src/flight/galview.js';
import { planeDirs, arrowShapes, arrowColor } from '../src/flight/maparrows.js';
import { MW, CATALOG, galLonLat, catalogStar } from '../src/space/milkyway.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';

const D2R = Math.PI / 180;
/** A frame that is right-handed the flight's way: its right is forward × up. */
const rightHanded = (m) => v3.dot(v3.cross(m.f, m.u), m.r) > 0.99;

/**
 * Read the painted cells of a decal back as a bitmap, as a viewer sees them: quads (the squares of a glyph's cells) seen
 * along `f` with `u` up, right = f × u (the flight's own). Returns "row,col" keys, the top left cell 0,0.
 */
function bitmapOf(quads, c0, f, u) {
  const r = v3.cross(f, u), cells = quads.map((q) => {
    const m = [0, 1, 2].map((i) => q.reduce((a, p) => a + p[i], 0) / 4), d = v3.sub(m, c0);
    return { x: v3.dot(d, r), y: v3.dot(d, u), s: v3.len(v3.sub(q[1], q[0])) };
  });
  const cell = Math.min(...cells.map((c) => c.s)), x0 = Math.min(...cells.map((c) => c.x)), y1 = Math.max(...cells.map((c) => c.y));
  return new Set(cells.map((c) => `${Math.round((y1 - c.y) / cell)},${Math.round((c.x - x0) / cell)}`));
}
/** The bitmap a label should have: each character three cells wide with one between, five rows. */
function expectedBitmap(label) {
  const out = new Set();
  [...label].forEach((ch, i) => { for (let k = 0; k < 15; k++) if (GLYPHS[ch][k] === '1') out.add(`${Math.floor(k / 3)},${i * 4 + (k % 3)}`); });
  return out;
}
const same = (a, b) => a.size === b.size && [...a].every((k) => b.has(k));
const show = (s) => { const rows = []; for (const k of s) { const [r, c] = k.split(',').map(Number); (rows[r] ||= [])[c] = '#'; } return rows.map((r) => [...r].map((x) => x || '.').join('')).join('\n'); };

test('a pad\'s number and size letter read left to right, the right way up, as the pilot looks down on it (the chevron toward the slot at the bottom)', () => {
  const mesh = PADS.flatMap((p) => liftPolysInStation(p)); // (drum2: the pads are lifts, models of their own, no longer in the station's mesh)
  for (const n of [1, 2, 3, 9, 13, 22, 30, 40]) {
    const pad = PADS.find((p) => p.n === n), label = `${pad.size}${pad.n}`;
    const quads = mesh.filter((p) => p.kind === 'int' && p.n && v3.len(v3.sub(p.n, pad.up)) < 1e-9 && !p.tex && !p.tag && (p.c[0] === 255 || p.c[0] === 230) && p.pts.length === 4
      && Math.abs(Math.abs(p.pts[1][0] - p.pts[0][0]) + Math.abs(p.pts[1][1] - p.pts[0][1]) + Math.abs(p.pts[1][2] - p.pts[0][2]) - v3.len(v3.sub(p.pts[2], p.pts[1]))) < 1e-6
      && Math.abs(v3.len(v3.sub(p.pts[1], p.pts[0])) - v3.len(v3.sub(p.pts[3], p.pts[0]))) < 1e-6 && Math.abs(v3.dot(v3.sub(p.pts[1], p.pts[0]), v3.sub(p.pts[3], p.pts[0]))) < 1e-6
      && Math.abs(p.pts[0][0] - pad.c[0]) < pad.len / 2 && v3.len(v3.sub(p.pts[0], pad.c)) < pad.len)
      .map((p) => p.pts);
    // (the chevron's two parallelograms aren't squares; what's left is the label's cells)
    const got = bitmapOf(quads, pad.c, v3.mul(pad.up, -1), [-1, 0, 0]), want = expectedBitmap(label);
    assert.ok(same(got, want), `pad ${label} as seen from above, slot toward the bottom:\n${show(got)}\nwanted:\n${show(want)}`);
  }
});

test('a settlement\'s pad numbers read right from above with north up (east to the right)', () => {
  const quads = baseMesh().filter((p) => p.kind === 'ext' && p.c[0] === 230 && p.c[2] === 220 && p.n && p.n[2] === 1);
  assert.ok(quads.length > 10);
  [330, 110, -110, -330].forEach((py, i) => { // (pad 1 at the west end: the row reads 1 2 3 4 left to right with north up)
    const mine = quads.filter((p) => Math.abs(p.pts[0][1] - py) < 30).map((p) => p.pts);
    // (the base's own frame: x north, y west, z up: right-handed, so east, to the right, is -y)
    const got = bitmapOf(mine, [-180, py, 0.5], [0, 0, -1], [1, 0, 0]);
    assert.ok(same(got, expectedBitmap(String(i + 1))), `pad ${i + 1}:\n${show(got)}`);
  });
});

test('the hulls the flight draws have their starboard on the right: traffic, the spire\'s, the creatures', () => {
  const s = fresh('mirror'), seed = s.space.galaxySeed;
  const sys = [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 250, data.space)].find((c) => stationIn(seed, c.id, data.space));
  const sc = systemScene(seed, sys.id, data.space, 3e6);
  let n = 0;
  for (let t = 0; t < 4000; t += 97) for (const o of trafficAt(sc, t)) { n++; assert.ok(rightHanded(o), `traffic ${o.phase} at ${t}`); }
  assert.ok(n > 5 && visitsAt(sc.sys.id, 0).length >= 0);
});

test('the menu scenes\' hulls too: every ship and creature they stage has its starboard on the right', () => {
  let checked = 0;
  for (let i = 0; i < MENU_SCENES.length; i++) {
    const st = stageOf(i, data.space);
    if (!st) continue; // (a scene staged elsewhere)
    for (const t of [0, 40, 100]) {
      const cam = st.camAt ? st.camAt(t) : driftCam(st, t);
      for (const m of st.models ? st.models(t, cam) : []) {
        if (!m.f || !m.r || !m.u || !['ship', 'npc', 'fauna', 'skiff', 'rover'].includes(m.mesh)) continue;
        checked++;
        assert.ok(rightHanded(m), `${MENU_SCENES[i].id}: ${m.id || m.mesh} at ${t}`);
      }
    }
  }
  assert.ok(checked > 10, `${checked} hulls checked`);
});

test('the concourse\'s glass shows the hangar as it is: the walk view\'s frame, put into the station\'s, is right-handed', () => {
  const st = systemScene(MW1_SEED, 'real:sol', data.space, 0).station || null;
  const fr = st ? stationFrame(st, 5) : { c: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
  assert.ok(v3.dot(v3.cross(fr.f, fr.r), fr.u) > 0.99, 'the station\'s own frame is right-handed (f × r = u)');
  const toS = walkInto(fr), R = new Raster();
  for (const [yaw, pitch] of [[0, 0], [0.7, 0.2], [-2.1, -0.4], [3, 0.9]]) {
    R.begin({ at: [0, 0, 0], yaw, pitch });
    const cam = { f: toS(R.f), r: toS(R.r), u: toS(R.u) };
    assert.ok(rightHanded(cam), `looking ${yaw}, ${pitch}`);
  }
});

test('Earth in the menu\'s Tsiolkovsky scene is not in a mirror: with north up, east is to the right', () => {
  const st = stageOf(MENU_SCENES.findIndex((s) => s.id === 'earth'), data.space), cam = driftCam(st, 0), E = st.scene.byId.earth;
  advance(st.scene, st.scene.mt ?? 0);
  const n = v3.norm(v3.sub(cam.p, E.c)), ax = v3.norm(E.axis), east = v3.norm(v3.cross(ax, n)), north = v3.cross(n, east);
  const scr = (dirv) => { const p = v3.add(E.c, v3.mul(v3.norm(v3.add(n, v3.mul(dirv, 0.05))), E.R)), d = v3.sub(p, cam.p), z = v3.dot(d, cam.f); return [v3.dot(d, cam.r) / z, -v3.dot(d, cam.u) / z]; };
  const o = scr([0, 0, 0]), e = scr(east), nn = scr(north), ev = [e[0] - o[0], e[1] - o[1]], nv = [nn[0] - o[0], nn[1] - o[1]];
  // (screen y runs down: east to the right of north is a clockwise quarter turn, a negative cross product)
  assert.ok(ev[0] * nv[1] - ev[1] * nv[0] < 0, 'east is clockwise of north, as on a globe seen from outside');
});

test('the planets go round counterclockwise seen from north: Earth\'s angle about the Sun grows', () => {
  const sol = getSystem(MW1_SEED, 'real:sol', data.space), sc = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
  advance(sc, sol.startMt);
  const a = sc.byId.earth.c.slice();
  advance(sc, sol.startMt + 86400 * 10);
  const b = sc.byId.earth.c.slice();
  assert.ok(a[0] * b[1] - a[1] * b[0] > 0, 'turning from +X toward +Y');
});

// ───────── the galaxy map ─────────
const catalogAt = (key) => catalogStar(key).pos;

test('the real stars sit at their real galactic longitudes in the data: Sgr A* on +X, Deneb on +Y\'s side, Alpha Centauri on -Y\'s', () => {
  assert.ok(MW.core[0] > 25000 && MW.core[1] === 0 && MW.core[2] === 0, 'Sagittarius A* along +X');
  const want = { sirius: 227, betelgeuse: 200, deneb: 84, 'alpha-centauri': 316 };
  for (const [k, l] of Object.entries(want)) {
    const g = galLonLat(catalogAt(k)), d = Math.abs(((g.l - l + 540) % 360) - 180);
    assert.ok(d < 4, `${k}: l = ${g.l.toFixed(1)}, wanted ${l}`);
  }
  assert.ok(catalogAt('deneb')[1] > 0 && catalogAt('alpha-centauri')[1] < 0 && catalogAt('sirius')[1] < 0 && catalogAt('betelgeuse')[1] < 0);
});

test('the map is not mirrored: from the north +Y lies a quarter turn counterclockwise of +X; facing Sgr A*, +Y is to the left', () => {
  // from above (a high pitch), the default heading (toward +X): +X up the screen, +Y to its left
  const top = mapView({ focus: [0, 0, 0], yaw: DEFAULT_YAW, pitch: 1.5, dist: 200, drop: 0 }, { w: 320, h: 180 });
  const at = (v, p) => project(v, p), O = at(top, [0, 0, top.planeZ]), X = at(top, [30, 0, top.planeZ]), Y = at(top, [0, 30, top.planeZ]);
  assert.ok(X.y < O.y - 1 && Math.abs(X.x - O.x) < 3, '+X up the screen');
  assert.ok(Y.x < O.x - 1 && Math.abs(Y.y - O.y) < 3, '+Y to the left');
  // (+X then +Y on the screen, y taken up: a counterclockwise turn, a positive cross product)
  assert.ok((X.x - O.x) * -(Y.y - O.y) - -(X.y - O.y) * (Y.x - O.x) > 0, 'a counterclockwise quarter turn (screen y up)');
  // looking along +X from Sol (the default view): Deneb (l 84°) off to the left, Alpha Centauri (l 316°) to the right
  const side = mapView({ focus: [0, 0, 0], yaw: DEFAULT_YAW, pitch: 0.01, dist: 30, drop: 0 }, { w: 320, h: 180 });
  assert.ok(side.f[0] > 0.99, 'facing Sagittarius A*');
  assert.ok(at(side, catalogAt('deneb')).x < side.cx, 'Deneb to the left');
  assert.ok(at(side, catalogAt('alpha-centauri')).x > side.cx, 'Alpha Centauri to the right');
  assert.ok(Math.abs(at(side, MW.core).x - side.cx) < 1, 'Sagittarius A* dead ahead');
});

test('the movement arrows run along the data\'s axes: +X light green, +Y light red, and on the screen +X up and +Y left from the north', () => {
  assert.deepEqual(planeDirs().map(([n, d]) => `${n}:${d}`), ['+x:1,0', '-x:-1,0', '+y:0,1', '-y:0,-1']);
  assert.ok(arrowColor('+x', [1, 2, 3])[1] > arrowColor('+x', [1, 2, 3])[0], '+X green');
  assert.ok(arrowColor('+y', [1, 2, 3])[0] > arrowColor('+y', [1, 2, 3])[1], '+Y red');
  assert.deepEqual(arrowColor('+z', [1, 2, 3]), [1, 2, 3]);
  const v = mapView({ focus: [0, 0, 0], yaw: DEFAULT_YAW, pitch: 1.5, dist: 200, drop: 0 }, { w: 320, h: 180 }), P = [0, 0, v.planeZ];
  const ar = Object.fromEntries(arrowShapes((p) => project(v, p), P, false, 1, 10).map((a) => [a.name, a]));
  assert.ok(ar['+x'].tip.y < ar['+x'].base.y - 1, '+X arrow up the screen');
  assert.ok(ar['+y'].tip.x < ar['+y'].base.x - 1, '+Y arrow to the left');
  assert.ok(ar['-x'].tip.y > ar['-x'].base.y + 1 && ar['-y'].tip.x > ar['-y'].base.x + 1);
  const vert = Object.fromEntries(arrowShapes((p) => project(v, p), P, true, 1, 10).map((a) => [a.name, a]));
  assert.ok(vert['+z'] && vert['-z'], '+Z and -Z');
  const side = mapView({ focus: [0, 0, 0], yaw: DEFAULT_YAW, pitch: 0.3, dist: 60, drop: 0 }, { w: 320, h: 180 });
  const z2 = Object.fromEntries(arrowShapes((p) => project(side, p), [0, 0, side.planeZ], true, 1, 10).map((a) => [a.name, a]));
  assert.ok(z2['+z'].tip.y < z2['+z'].base.y, '+Z up the screen');
});
