// The flora's follow-ups (docs/flora/README.md): trunks are solid for the Beetle and a suit on foot, a ship clears the plants under its hull, the pine's crown and the agave's rosette,
// the land heights sampled in slices, and the near grass stood on the ground as the card draws it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, relief, v3, atLatLon } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { bodyTexture } from '../src/render/celestial.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { makeCraft, flyStep, placeOnGround } from '../src/flight/craft.js';
import { parseFlora } from '../src/flight/flora-assets.js';
import { pickPlant, landHeights, warmLand } from '../src/flight/flora-place.js';
import { Flora, INST } from '../src/flight/flora.js';
import { SOLID, solidsNear, floraShown, clearedBy, syncFloraPads, boxHit, CLEAR_FROM, CLEAR_ALL } from '../src/flight/flora-collide.js';
import { groundGrids } from '../src/flight/ground.js';
import { planGround, packGround, SH } from '../src/flight/gpu-ground.js';
import { grassGround, groundAt, GRASS_RINGS, RING_N } from '../src/flight/flora-ground.js';
import { MESH_VS, IMP_VS, GRASS_VS, CELLS as GCELLS } from '../src/flight/gpu-flora-glsl.js';
import { CELLS } from '../src/flight/ground.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const D = Math.PI / 180, DT = 1 / 60;
const assets = () => parseFlora(JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/flora/flora.json'), 'utf8')), fs.readFileSync(path.join(ROOT, 'assets/flora/flora.bin')));
const solEarth = (ver = null) => {
  setDefaultVersion(ver);
  const sys = getSystem(MW1_SEED, 'real:sol', data.space), sc = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt); advance(sc, sys.startMt);
  setDefaultVersion(null);
  const body = sc.byId.earth;
  return { sc, body, tex: bodyTexture(body.b, body.texSeed) };
};
const spot = (body, lat, lon, up = 0.02) => { const d = atLatLon(body, lat * D, lon * D); return v3.mul(d, body.R + relief(body, d) + up); };
const flatM = (a, b) => { const n = v3.norm(a), d = v3.sub(b, a); return v3.len(v3.sub(d, v3.mul(n, v3.dot(d, n)))) * 1000; };

test('the solid table is the flora file\'s own heights and reaches; grass, flowers, ferns and cushions are not in it', () => {
  const A = assets();
  for (const [id, s] of Object.entries(SOLID)) {
    const sp = A.species.get(id);
    assert.equal(s.v.length, sp.variants.length, id);
    sp.variants.forEach((v, k) => { assert.ok(Math.abs(v.h - s.v[k][0]) < 0.011 && Math.abs(v.r - s.v[k][1]) < 0.011, `${id} v${k}: ${v.h}, ${v.r}`); });
    assert.ok(s.trunk > 0.1 && s.trunk < 2, id);
  }
  for (const id of ['grass', 'tussock', 'wildflowers', 'fern', 'cushion', 'heather', 'reeds', 'barrel', 'agave', 'tumbleweed']) assert.ok(!SOLID[id], `${id} is passable`);
});

test('what is solid is what is drawn: the trunks near a place are the near list\'s own solid plants, on terrain versions 1 and 2', () => {
  for (const ver of [1, 2]) {
    const { body, tex } = solEarth(ver);
    const eyeB = spot(body, 50.5, 10);
    const r = new SpaceRenderer(), sink = { rocks: [], plants: [] };
    r.detail(body, eyeB, [0, 0, 1], { land: [90, 120, 60] }, { t: 0 }, 0.02, tex, { sink });
    floraShown(true);
    const got = solidsNear(body, eyeB, 40);
    const want = sink.plants.filter((p) => { const pk = pickPlant(body, p.it); return pk && SOLID[pk.id] && flatM(eyeB, p.it.G) < 39; });
    assert.ok(want.length >= 3, `v${ver}: ${want.length} solid plants near`);
    for (const p of want) assert.ok(got.some((g) => v3.len(v3.sub(g.G, p.it.G)) < 1e-9), `v${ver}: a drawn ${pickPlant(body, p.it).id} is solid`);
    for (const g of got) if (flatM(eyeB, g.G) < 39) assert.ok(want.some((p) => v3.len(v3.sub(g.G, p.it.G)) < 1e-9), `v${ver}: a solid ${g.id} is drawn`);
    // nothing solid where the flora is not what is drawn (the processor's plants, ?flora=0)
    floraShown(false);
    assert.equal(solidsNear(body, eyeB, 40).length, 0);
  }
});

/** A trunk near the place with a clear run of 25 m up to it from the south, and a craft put there facing it. */
function facing(sc, body, kind, dist) {
  const eyeB = spot(body, 50.5, 10);
  for (const s of solidsNear(body, eyeB, 80)) {
    const n = v3.norm(s.G), north = v3.norm(v3.sub(body.basis[2], v3.mul(n, v3.dot(body.basis[2], n))));
    const at = (m) => v3.norm(v3.sub(s.G, v3.mul(north, m / 1000)));
    let clear = true;
    for (let m = 3; m <= dist + 5 && clear; m += 2) if (solidsNear(body, v3.mul(at(m), v3.len(s.G)), 3).some((o) => v3.len(v3.sub(o.G, s.G)) > 1e-9)) clear = false;
    if (!clear) continue;
    const c = makeCraft(kind, [0, 0, 0]);
    placeOnGround(sc, c, body.id, at(dist), north);
    return { c, s, north };
  }
  return null;
}
const along = (c, s, north) => v3.dot(v3.sub(c.p, s.G), north) * 1000; // (m past the trunk: negative short of it)

test('a suit on foot walks into a trunk and no further; with the flora not drawn it walks on', () => {
  const { sc, body } = solEarth(1);
  floraShown(true);
  const f = facing(sc, body, 'suit', 8);
  assert.ok(f, 'a trunk with a clear way to it');
  for (let i = 0; i < 600; i++) flyStep(sc, f.c, { fwd: 1, side: 0, yaw: 0, run: true }, DT);
  assert.ok(flatM(f.c.p, f.s.G) > f.s.r + 0.29, `out of the trunk: ${flatM(f.c.p, f.s.G)}`);
  floraShown(false);
  const g = makeCraft('suit', [0, 0, 0]);
  placeOnGround(sc, g, body.id, v3.norm(v3.sub(f.s.G, v3.mul(f.north, 0.008))), f.north);
  for (let i = 0; i < 360; i++) flyStep(sc, g, { fwd: 1, side: 0, yaw: 0, run: true }, DT);
  assert.ok(along(g, f.s, f.north) > 5, `through: ${along(g, f.s, f.north)}`);
});

test('the Beetle drives into a trunk and stops there, or is turned past it: its hull is never in the wood', () => {
  const { sc, body } = solEarth(1);
  floraShown(true);
  const f = facing(sc, body, 'rover', 22);
  assert.ok(f, 'a trunk with a clear way to it');
  const c = f.c, [hl] = c.spec.box, bx = c.spec.boxC[0];
  let hit = false, deepest = 0;
  for (let i = 0; i < 900; i++) {
    c.throttle = 0.3; flyStep(sc, c, { yaw: 0, up: 0, brake: false, pitch: 0, roll: 0 }, DT);
    if (c.impact > 0) hit = true;
    const d = v3.sub(f.s.G, c.p), h = boxHit(v3.dot(d, c.f) * 1000, v3.dot(d, c.r) * 1000, f.s.r, bx, hl, c.spec.box[1]);
    if (h) deepest = Math.max(deepest, h.depth);
  }
  assert.ok(hit, 'it met the tree');
  assert.ok(deepest < 0.35, `never far into it: ${deepest} m`);
  floraShown(false);
});

test('the box against a trunk: clear, a face, a corner, the middle inside', () => {
  assert.equal(boxHit(6, 0, 0.5, 0, 4, 2), null);
  assert.deepEqual(boxHit(4.3, 0, 0.5, 0, 4, 2), { depth: 0.5 - (4.3 - 4), nx: 1, ny: 0 });
  const c = boxHit(4.2, 2.2, 0.5, 0, 4, 2);
  assert.ok(c && c.nx > 0.6 && c.ny > 0.6);
  assert.equal(boxHit(1, 1.9, 0.3, 0, 4, 2).ny, 1);
});

test('a ship down clears the tall plants under its hull and no others; coming down it clears them as it nears; gone, they stand again', () => {
  const { sc, body } = solEarth(1);
  floraShown(true);
  const c = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sc, c, body.id, v3.norm(spot(body, 50.5, 10)), body.basis[2]);
  syncFloraPads(sc, [c, undefined]);
  assert.equal(body.floraPads.length, 1);
  assert.equal(body.floraPads[0].k, 1);
  const G = (x, y) => v3.add(c.p, v3.mul(v3.add(v3.mul(c.f, x), v3.mul(c.r, y)), 0.001));
  assert.equal(clearedBy(body, G(0, 0), 15, 6), 1, 'a tree under the middle');
  assert.equal(clearedBy(body, G(70, 30), 15, 6), 1, 'and under the far corner');
  assert.equal(clearedBy(body, G(0, 0), 0.6, 0.5), 0, 'the grass and flowers stay');
  assert.equal(clearedBy(body, G(120, 0), 15, 6), 0, 'a tree well ahead stands');
  assert.equal(solidsNear(body, c.p, 30).length, 0, 'nothing solid under it');
  // coming down
  const up = v3.norm(c.p);
  c.mode = 'normal';
  const at = (m) => { c.p = v3.mul(up, body.R + relief(body, up) + c.spec.clear + m / 1000); syncFloraPads(sc, [c]); return body.floraPads[0] ? body.floraPads[0].k : 0; };
  assert.equal(at(CLEAR_FROM + 5), 0);
  const mid = at((CLEAR_FROM + CLEAR_ALL) / 2);
  assert.ok(mid > 0.45 && mid < 0.55, `${mid}`);
  assert.equal(at(5), 1);
  c.fr = { kind: 'star' };
  syncFloraPads(sc, [c]);
  assert.equal(body.floraPads.length, 0);
  floraShown(false);
  for (const src of [MESH_VS, IMP_VS]) assert.ok(src.includes('underShip('), 'the card leaves them out too');
});

test('the pine\'s crown is full and the agave a flat rosette of broad leaves; a plant wider than tall takes its level by its width', () => {
  const A = assets();
  for (const v of A.species.get('pine').variants) assert.ok(v.lods[0].count / 3 > 1400 && v.lods[0].count / 3 <= 3000, `${v.lods[0].count / 3} triangles`);
  for (const v of A.species.get('agave').variants) assert.ok(v.h < 0.6 * v.r, `${v.h} m tall, ${v.r} m round`);
  const F = new Flora(A), { body } = solEarth();
  const d = atLatLon(body, 33 * D, -112 * D), G = v3.mul(d, body.R + relief(body, d));
  globalThis.__floraOnly = 'agave';
  const it = { G, nn: d, h1: 0.5, h2: 0.001, h3: 0.2 };
  const N = F.nearFrame(body, [{ rel: [15, 0, 0], it, dist: 15 }], 0, 222, () => true);
  delete globalThis.__floraOnly;
  assert.equal(N.nImp, 0, 'still a mesh at 15 m');
});

test('the land heights sampled a slice at a time are the same ones; the far gathering waits for them in slices', () => {
  const { body, tex } = solEarth(1);
  const whole = landHeights(body);
  body._floraLand = null;
  let slices = 1;
  while (!warmLand(body, 0)) slices++;
  assert.ok(slices > 30, `${slices} slices`);
  assert.equal(body._floraLand.p50, whole.p50); assert.equal(body._floraLand.p85, whole.p85);
  body._floraLand = null;
  const F = new Flora(assets()), eyeB = spot(body, 50.5, 10, 0.03);
  assert.equal(F.farFrame(body, eyeB, tex, 0.1), false);
  assert.ok(!body._floraLand, 'not all in one slice');
  let frames = 0;
  while (!F.farFrame(body, eyeB, tex, 5) && frames < 3000) frames++;
  assert.ok(F.far.n > 500);
  assert.equal(F.far.buf.length, F.far.n * INST);
});

test('the grass stands on the ground as drawn: groundAt is on the rings\' own triangles, the geomorph included', () => {
  assert.equal(GCELLS, CELLS);
  const { body, tex } = solEarth(1);
  const n = atLatLon(body, 46.56 * D, 9.08 * D), alt = 0.002, eyeB = v3.mul(n, body.R + relief(body, n) + alt);
  const grids = groundGrids(body, n, alt), plan = planGround({ body, tex, grids, eyeB, nearAlt: alt, rockC: [1, 1, 1], lamps: [], crisp: true });
  assert.ok(plan.ok);
  const slots = plan.slots.map((s, k) => ({ ...s, layer: k }));
  const block = packGround({ body, eyeB, overG: alt, fB: [0, 0, 1], rB: [1, 0, 0], uB: [0, 1, 0], Lb: [0, 0, 1], landC: [0, 0, 0], lamps: [] }, { W: 320, H: 180, focal: 160, fx: 20 }, { slots });
  const morph = block.slice(SH.MORPH * 4, (SH.MORPH + slots.length) * 4);
  for (const m of [null, morph]) {
    const G = grassGround(body, slots, m);
    // (the first ring's vertices and its triangles' middles lie on the surface groundAt gives)
    const s = slots[0], crisp = !!m;
    const vert = (v) => {
      const i = v % RING_N, j = (v / RING_N) | 0, T = s.S.T;
      let lift = 0;
      if (crisp) {
        const t = s.S.idx.findIndex((x) => x === v), k = t % 3, o = ((t / 3) | 0) * 17;
        const sm = (a, b, x) => { const q = Math.max(0, Math.min(1, (x - a) / (b - a))); return q * q * (3 - 2 * q); };
        let w = sm(4.5, 7, Math.max(Math.abs(i - 8 - m[0]), Math.abs(j - 8 - m[1])));
        if (m[2] >= 0) w = Math.max(w, sm(11.8, 23.6, m[2]));
        lift = (T[(o + 12) * 4 + k] - T[(o + 7) * 4 + k]) * w;
      }
      return [0, 1, 2].map((z) => s.vx[v * 3 + z] + s.g.dir[v * 3 + z] * lift);
    };
    let worst = 0, checked = 0;
    for (let j = 1; j < 15; j++) for (let i = 1; i < 15; i++) {
      const a = j * RING_N + i, tri = [a, a + 1, a + RING_N + 1].map(vert);
      for (const w of [[1 / 3, 1 / 3, 1 / 3], [0.6, 0.2, 0.2], [0.1, 0.45, 0.45]]) {
        const p = [0, 1, 2].map((z) => w[0] * tri[0][z] + w[1] * tri[1][z] + w[2] * tri[2][z]);
        const up = v3.norm(v3.add(v3.mul(eyeB, 1000), p)), q = v3.add(p, v3.mul(up, 0.7)); // (from over it)
        const r = groundAt(G, q);
        assert.ok(r);
        worst = Math.max(worst, v3.len(v3.sub(r, p))); checked++;
      }
    }
    assert.ok(worst < 0.01, `${checked} points, at most ${worst} m off the mesh (${crisp ? 'morphed' : 'plain'})`);
  }
  assert.equal(groundAt(grassGround(body, [], null), [0, 0, 0]), null);
  assert.ok(GRASS_VS.includes('onGround(') && GRASS_VS.includes(`uRing[${GRASS_RINGS * 4}]`));
});
