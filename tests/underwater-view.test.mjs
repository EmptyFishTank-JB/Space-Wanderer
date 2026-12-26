// The view under the sea (card only; src/flight/gpu-under.js, gpu-under-glsl.js): under the WAVES at the mission's time, not the mean level; the lens's dome and the split frame at the waterline; the waves seen
// from below (the sea's own biggest, laid out round the eye); the water's optics by world (its palette's shallows, a shallow floor's murk, the pitch-black deep); deterministic, nothing read back, and nothing drawn
// for an eye clear of the water (so every picture above the water is the same to the byte: tools/underwater-shots.mjs --against before shows it in the game).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, atLatLon, v3, wetAt, bedDepthM } from '../src/flight/world3d.js';
import { seaSample } from '../src/flight/sea.js';
import { typePalette } from '../src/render/celestial.js';
import { planUnder, wavesAt, waterOf, blackDepthM, UH, UNDER_FLOATS, NWAVE, DOME } from '../src/flight/gpu-under.js';
import { UNDER_FS } from '../src/flight/gpu-under-glsl.js';

const earth = () => { const sc = systemScene(MW1_SEED, 'mw1:-1.-7.3.2', data.space, 0); return sc.byId.p4; };
const damian = () => { const at = mavisAt(MW1_SEED, data.space), sc = systemScene(MW1_SEED, at.systemId, data.space, 0); return sc.bodies.find((b) => b.b && b.b.authored === 'damian'); };
/** A wet spot of a world (deep water) and a camera there looking along the horizon. */
function spot(body) {
  for (let k = 0; k < 2000; k++) {
    const n = atLatLon(body, 0.31 + (k % 7) * 0.05, 0.7 + k * 0.013);
    if (!wetAt(body, n) || !((bedDepthM(body, n) ?? 0) > 60)) continue;
    const f = v3.norm(v3.cross(n, [0, 1, 0])), r = v3.cross(f, n), u = v3.cross(r, f);
    return { n, f, r, u };
  }
  throw new Error('no deep water');
}
const VIEW = { W: 320, H: 180, focal: 250 };
const cam = (body, S, hM, mt) => ({ body, eyeB: v3.mul(S.n, body.R + hM / 1000), fB: S.f, rB: S.r, uB: S.u, Lb: v3.norm([0.3, 0.8, 0.2]), skyC: [90, 130, 200], atmo: 1, t: mt % 3600, mt, pal: typePalette(body.b), floorM: 200 });

test('under the waves, not the mean level: a trough is air, a crest over the eye is water, the dome splits the frame only near the surface', () => {
  const body = earth(), S = spot(body);
  // a moment with a real wave over the spot: a crest (the sea over its mean) and a trough (under it)
  let crest = null, trough = null;
  for (let mt = 1000; mt < 1400 && !(crest && trough); mt += 0.5) {
    const h = seaSample(body, S.n, mt, {}).h;
    if (!crest && h > 0.35) crest = { mt, h };
    if (!trough && h < -0.35) trough = { mt, h };
  }
  assert.ok(crest && trough, 'the sea has waves taller than 35 cm there');
  assert.equal(planUnder(cam(body, S, 20, crest.mt), VIEW), null, 'well over the waves: nothing drawn');
  assert.equal(planUnder(cam(body, S, trough.h + 0.3 + DOME * 2, trough.mt), VIEW), null, 'in a trough, under the mean level but over the water: nothing drawn (the old pass drew the sea there)');
  const P = planUnder(cam(body, S, crest.h - 0.3 - DOME * 2, crest.mt), VIEW);
  assert.ok(P && P.hE > 0 && P.hW < 0 && !P.straddle, 'over the mean level but under a crest: under the water, the whole frame');
  const at = planUnder(cam(body, S, crest.h + 0.02, crest.mt), VIEW, new Float32Array(UNDER_FLOATS));
  assert.ok(at && at.straddle, 'the eye 2 cm over the crest: the dome in the water, the frame split');
  const deep = planUnder(cam(body, S, -40, crest.mt), VIEW);
  assert.ok(deep && !deep.straddle && Math.abs(deep.depth - (40 + crest.h)) < 1e-6, 'deep: the depth under the waves there');
});

test('the block: the waves round the eye (at most sixteen, their sum there kept), the star bent into the water, the same bytes for the same moment', () => {
  const body = earth(), S = spot(body), mt = 5432.1;
  const a = new Float32Array(UNDER_FLOATS), b = new Float32Array(UNDER_FLOATS);
  const P = planUnder(cam(body, S, -12, mt), VIEW, a);
  planUnder(cam(body, S, -12, mt), VIEW, b);
  assert.ok(P && P.waves > 4 && P.waves <= NWAVE);
  assert.deepEqual([...a], [...b], 'deterministic: the same moment, the same block');
  const k = (j, i = 0) => a[j * 4 + i];
  let sum = 0, amp = 0;
  for (let i = 0; i < NWAVE; i++) { const j = UH.WV + i; sum += k(j, 2) * Math.sin(k(j, 3)); amp += k(j, 2); assert.ok(k(j, 2) >= 0 && k(j, 3) >= 0 && k(j, 3) < 6.2832); }
  assert.ok(Math.abs(k(UH.SEA, 2) - sum) < 1e-3, 'the waves\' sum at the eye, so the shader\'s surface passes through the sea\'s height there');
  assert.ok(k(UH.SEA, 3) >= amp, 'their reach');
  const lw = [k(UH.LW), k(UH.LW, 1), k(UH.LW, 2)], sun = [k(UH.SUN), k(UH.SUN, 1), k(UH.SUN, 2)];
  assert.ok(Math.abs(Math.hypot(...lw) - 1) < 1e-5 && lw[2] >= sun[2], 'the star\'s light bent toward the vertical in the water');
  assert.ok(Math.acos(lw[2]) <= Math.asin(1 / 1.333) + 1e-6, 'never further from it than the critical angle');
  // the tallest waves the shader sums are the sea's: the swell's trains and the wind sea's top waves
  const W = wavesAt(body, S.n, mt, [1, 0, 0], [0, 1, 0]);
  assert.ok(W.length <= NWAVE && W[0].a >= W[1].a);
  assert.equal(planUnder(cam(body, S, -12, mt + 0.5), VIEW, b) && [...a].join() === [...b].join(), false, 'a later moment moves the waves');
});

test('the water by world: the palette\'s shallows tint it (Damian\'s teal against an Earth\'s blue), a shallow floor makes it murkier, red goes first, the deep is pitch black', () => {
  const e = earth(), d = damian();
  const we = waterOf(e, typePalette(e.b)), wd = waterOf(d, typePalette(d.b));
  assert.ok(wd.scatter[0] / wd.scatter[1] < 0.6 * (we.scatter[0] / we.scatter[1]), 'Damian\'s water a clear teal: far less red in it');
  const blue = waterOf(e, { shallow: [40, 96, 150] }); // (the real Earth's look, looks.js EARTH_PAL: bluer shallows than a generated world's)
  assert.ok(blue.scatter[1] / blue.scatter[2] < we.scatter[1] / we.scatter[2], 'a bluer palette, bluer water');
  assert.ok(wd.kc[2] < we.kc[2], 'a water world\'s open ocean clearer');
  for (const w of [we, wd]) assert.ok(w.kc[0] > w.kc[1] && w.kc[1] > w.kc[2] && w.kd[0] > w.kd[1], 'red goes first, then green, blue last');
  const sh = waterOf(e, typePalette(e.b), 3), op = waterOf(e, typePalette(e.b), 300);
  assert.ok(sh.kc.every((k, i) => k > op.kc[i] * 1.5), 'over 3 m of water: much murkier');
  assert.ok(op.kc.every((k, i) => Math.abs(k - we.kc[i]) < 0.002), 'over 300 m: the open water\'s');
  assert.ok(sh.scatter[0] > op.scatter[0] && sh.scatter[2] < op.scatter[2], 'and greener');
  const bd = blackDepthM(we.kd);
  assert.ok(bd > 200 && bd < 800, `no light of the star's left past ${bd.toFixed(0)} m`);
  assert.deepEqual(waterOf(e), waterOf(e), 'without a palette or a floor: the constants as they were');
});

test('the shader: the waves, the split at the waterline with its meniscus, the caustics on the floor, the pitch-black deep; the frame untouched over the line; nothing read back', () => {
  const used = new Set([...UNDER_FS.matchAll(/UH_([A-Z]+)/g)].map((m) => m[1]));
  for (const k of used) assert.ok(k in UH, `UH_${k} is in the layout`);
  assert.ok(/for \(int i = 0; i < NW; i\+\+\)/.test(UNDER_FS) && /#define NW 16/.test(UNDER_FS), 'the sixteen waves summed');
  assert.ok(/fwidth\(hq\)/.test(UNDER_FS) && /men/.test(UNDER_FS), 'the waterline anti-aliased over a pixel, the meniscus');
  assert.ok(/oColor = base; oDepth = zEncode\(zb\); return;/.test(UNDER_FS), 'over the line the frame is left as it was');
  assert.ok(/zOut = vl \/ \(tS \+ D\)/.test(UNDER_FS), 'the water\'s underside stands in the depth: the star\'s glare is hidden behind it, seen only through the window');
  assert.ok(/1\.7769/.test(UNDER_FS) && /reflect\(/.test(UNDER_FS), 'Snell\'s window and the mirror outside it');
  assert.ok(/dBlack/.test(UNDER_FS) && !/vec3\(1\.2, 3\.0, 8\.0\)/.test(UNDER_FS), 'no light floor in the deep');
  assert.ok(/cross\(vx \/ zx - Pc, vy \/ zy - Pc\)/.test(UNDER_FS), 'the caustics on faces by their normal from the depth');
  for (const f of ['src/flight/gpu-under-draw.js', 'src/flight/gpu-under-glsl.js', 'src/flight/gpu-under.js']) {
    const src = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.ok(!/readPixels|getBufferSubData|getSyncParameter|toCpu|Math\.random|Date\.now/.test(src.replace(/\/\/.*$/gm, '')), `${f}: no readback, nothing but the mission's time`);
  }
});
