// Terrain version 4's valley walls (rivers.js shape 2, docs/terrain/stage5 "Valley walls"): the walls of a mountain river on the planet generator's earth5 (the forest view's valley, whose walls
// were planes of one slope with a knife-edged rim, and which the card's gullies striped into terraces) rise from a round foot, round over at the rim and wander; version 3's worlds (Earth, Mars,
// Titan, Tamsin, earth5 on version 3) are the same to the bit as before (heights by their rivers, recorded at main bed159ed); the card's table carries the shape in the seed; and the flora's land
// heights (600 places over the world) no longer make the river network there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { mavisAt } from '../src/space/authored.js';
import { heightSmooth3, riversOf } from '../src/flight/terrain3.js';
import { riversAt, riverList, makeRivers, packRivers, RIVK, RIV_TEXELS, MAX_RIV } from '../src/flight/rivers.js';
import { landHeights } from '../src/flight/flora-place.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';

const scene = (sys, v, mt = 0) => { setDefaultVersion(v); try { const sc = systemScene(MW1_SEED, sys, data.space, mt); advance(sc, mt); return sc; } finally { setDefaultVersion(null); } };
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], nrm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// (heights in km at main bed159ed, by the biggest rivers of each world: on their floors, walls and the ground past them)
const GOLD = {"earth":[[[-0.663962081827,0.429405835534,0.612180514477],0.004],[[-0.664097613861,0.429987451937,0.611625008024],0.004],[[0.761563139532,0.516913992701,-0.390923916711],2.325932071874011],[[0.759762244786,0.51904730556,-0.391600850341],0.4241726014595722],[[0.859265867264,0.434776391142,-0.269502614198],1.7332887587304555],[[0.863837574535,0.427086475434,-0.267173702528],0.15736574750797253],[[-0.201241281015,0.975700886024,0.086658685817],0.2639477859107994],[[-0.205832715544,0.974488715281,0.08946863697],0.7446072979025835]],"mars":[[[-0.563201205088,0.721150774367,-0.403417851882],-4.138140616520333],[[-0.56714215535,0.72157598362,-0.397086735473],-4.417526432671346],[[-0.809975386823,0.258590949384,-0.526374955366],0.3907828158057893],[[-0.808170259396,0.262094468548,-0.527415700738],-0.23467851552839694],[[-0.991184224765,-0.072873681238,0.110649261905],-0.1839907618185717],[[-0.991370386825,-0.071299641974,0.110005077979],0.07191413088653933],[[-0.304339443531,0.510357757856,-0.804308685834],0.09745037479895267],[[-0.310985780741,0.511862178283,-0.80080269394],0.06394549740631067]],"titan":[[[0.99934510444,0.032005960457,-0.016881372164],-0.5079267506903713],[[0.99934238581,0.030167377441,-0.020117784738],-0.5118276474202781],[[0.128883604503,-0.991406922915,-0.022390392711],-0.259973755265777],[[0.125076735534,-0.991942017158,-0.020170394765],-0.2726999872644758],[[0.35786911751,0.066289546803,0.931415799049],-0.08782649408245967],[[0.356904270474,0.074112446168,0.931196374048],-0.06363487656038945],[[0.205977185567,0.97019901063,0.127621623552],-0.18211459396280896],[[0.213365729089,0.968849961161,0.125717216037],0.08668021433681478]],"tamsin":[[[0.107853122017,0.013978653335,-0.994068559669],0.08981376191949579],[[0.098089594907,0.015063386342,-0.995063578754],0.2985410755556213],[[-0.417270290561,-0.076082919278,-0.905592013],1.9469029914049958],[[-0.417029687509,-0.071834800888,-0.90604966813],1.9689289814238915],[[-0.544779214407,-0.132915133184,-0.827978970095],0.4046360803709932],[[-0.542972543141,-0.135226123302,-0.828791115403],0.4081095343943622],[[-0.668664361668,-0.192005372892,-0.71834664906],1.7935344440062806],[[-0.66913752332,-0.197768551029,-0.7163397065],1.8526366015648887]],"earth5 v3":[[[-0.630192794355,0.426796610177,0.648615213732],0.1715461141801732],[[-0.653968119661,0.416599676454,0.631482706054],0.2640457034928306],[[-0.352544823341,0.126272610271,0.927236418305],1.0799402884583107],[[-0.349503361821,0.125533343478,0.928487361115],1.079221295751942],[[0.349205209886,-0.169096957401,0.92166259574],1.8758425842911],[[0.346058910428,-0.167001971618,0.923229967012],1.8662876771300552],[[0.321352866035,-0.039971786421,0.946115527714],1.3953649766274734],[[0.327968529059,-0.037800811772,0.943932064598],1.4988028772804298]]};

test('version 3 worlds with rivers keep their ground to the bit', () => {
  const sol = getSystem(MW1_SEED, 'real:sol', data.space);
  const worlds = { earth: ['real:sol', 'earth', sol.startMt], mars: ['real:sol', 'mars', sol.startMt], titan: ['real:sol', 'titan', sol.startMt], tamsin: [mavisAt(MW1_SEED, data.space).systemId, 'pw', 0], 'earth5 v3': ['mw1:0.-6.-2.3', 'p2', 0] };
  for (const [name, [sys, id, mt]] of Object.entries(worlds)) {
    const body = scene(sys, 3, mt).byId[id];
    for (const R of riversAt(riversOf(body), GOLD[name][0][0], 5, [])) if (R.kind === RIVK.seg) assert.notEqual(R.v, 2, `${name}: a version 3 river has shape 2`);
    for (const [n, h] of GOLD[name]) assert.equal(heightSmooth3(body, n, 4)[0], h, `${name} at ${n}`);
  }
});

test('earth5 on version 4: the forest view\'s valley walls are rounded, not planes with a knife-edged rim', () => {
  const body = scene('mw1:0.-6.-2.3', 4).byId.p2, Rm = body.R * 1000, rv = riversOf(body), n0 = [-0.373058, -0.927345, 0.029303], p = n0.map((v) => v * Rm);
  let best = null;
  for (const Q of riversAt(rv, n0, 50, []).filter((q) => q.size > 1e5)) { const e = sub(Q.b, Q.a), t = Math.max(0, Math.min(1, dot(sub(p, Q.a), e) / dot(e, e))), q = Q.a.map((v, i) => v + e[i] * t), d = Math.hypot(...sub(p, q)); if (!best || d < best.d) best = { Q, q, e, d }; }
  assert.ok(best && best.Q.v === 2 && best.Q.ter === 0, 'the big river near the forest view is a shape 2 valley');
  const td = nrm(best.e), qn = nrm(best.q), sd = nrm(cross(qn, td));
  let maxDs = 0, maxS = 0; const mid = [];
  for (let al = -6000; al <= 6000; al += 1000) {
    const hs = [];
    for (let s = -2500; s <= 2500; s += 25) hs.push(heightSmooth3(body, nrm(qn.map((v, i) => v * Rm + sd[i] * s + td[i] * al)), 25)[0] * 1000);
    const sl = hs.slice(1).map((h, i) => (h - hs[i]) / 25);
    for (let i = 1; i < sl.length; i++) maxDs = Math.max(maxDs, Math.abs(sl[i] - sl[i - 1]));
    for (const v of sl) maxS = Math.max(maxS, Math.abs(v));
    const lo = Math.min(...hs); let k = hs.indexOf(lo); while (k < hs.length - 1 && hs[k] < lo + 150) k++;
    mid.push(Math.abs(sl[Math.min(k, sl.length - 1)]));
  }
  // (version 3's walls here: 0.400 m/m to the third decimal over a kilometer, the rim's slope jumping by 0.39 between two 25 m steps; shape 2's: 0.21 at most, where a hanging side valley's floor
  // meets the wall)
  assert.ok(maxDs < 0.25, `the slope changes by ${maxDs.toFixed(3)} between neighboring 25 m steps`);
  assert.ok(maxS < 0.6, `the steepest wall is ${maxS.toFixed(3)} m/m`);
  const mean = mid.reduce((a, b) => a + b) / mid.length;
  assert.ok(mean > 0.25 && mean < 0.55, `the walls' slope 150 m up: ${mean.toFixed(3)}`);
});

test('the card\'s table carries shape 2 in the seed\'s 23rd bit (the GLSL twin takes it off)', () => {
  const body = scene('mw1:0.-6.-2.3', 4).byId.p2, rv = riversOf(body), list = riversAt(rv, [-0.373058, -0.927345, 0.029303], 50, []).slice(0, 8);
  const data = new Float32Array(MAX_RIV * RIV_TEXELS * 4), mid = list[0].a;
  packRivers(list, mid, data, 0);
  list.forEach((R, i) => { const s = data[i * RIV_TEXELS * 4 + 22]; assert.equal(s >= 4194304, R.kind === RIVK.seg && R.v === 2); assert.equal(s % 4194304, R.seed); });
});

test('the flora\'s land heights make no river network', () => {
  const body = scene('mw1:0.-6.-2.3', 4).byId.p2, rv = riversOf(body), n0 = rv.stats.nodes;
  const L = landHeights(body);
  assert.ok(L.p50 > 0 && L.p85 > L.p50);
  assert.equal(rv.stats.nodes, n0, 'nodes made for the land heights');
});

test('shape 2\'s pruned cell lists are exact: the same records at every point and in every patch list as when every node is made', () => {
  const body = scene('mw1:0.-6.-2.3', 4).byId.p2, rv = riversOf(body);
  const o = { Rm: rv.Rm, seed: rv.seed, kind: rv.kind, dens: rv.dens, sea: rv.sea, ground: rv.ground, fanK: rv.fanK, deltaK: rv.deltaK, canyonK: rv.canyonK, shape: rv.shape };
  assert.equal(rv.shape, 2);
  const all = makeRivers({ ...o, canyons: rv.canyons.map((C) => ({ ...C })), prune: false }), some = makeRivers({ ...o, canyons: rv.canyons.map((C) => ({ ...C })) });
  all.levels.length = some.levels.length = rv.levels.length;
  const ids = (l) => l.map((R) => `${R.id}:${R.z0}:${R.z1}:${R.cw}:${R.reach}:${R.v}`).join(' ');
  let q = 7; const rnd = () => ((q = (q * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const dirs = [[-0.373058, -0.927345, 0.029303], [-0.3725, -0.9276, 0.0301]];
  for (let i = 0; i < 6; i++) { const z = 2 * rnd() - 1, t = 2 * Math.PI * rnd(), r = Math.sqrt(1 - z * z); dirs.push([r * Math.cos(t), r * Math.sin(t), z]); }
  for (const d of dirs) for (const sM of [1.5, 40, 600]) {
    assert.equal(ids(riversAt(some, d, sM, [])), ids(riversAt(all, d, sM, [])), `at ${d.map((x) => x.toFixed(4))}, ${sM} m`);
    const mid = d.map((x) => x * rv.Rm);
    assert.equal(ids(riverList(some, mid, 50 * sM, sM, [])), ids(riverList(all, mid, 50 * sM, sM, [])), `patch list at ${d.map((x) => x.toFixed(4))}, ${sM} m`);
  }
});
