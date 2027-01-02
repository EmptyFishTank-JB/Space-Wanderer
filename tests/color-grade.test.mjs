// Color grading by place and mood, and the eye's auto exposure on the card (src/render/grade.js, src/flight/grade-context.js, src/render/hdr-look.js; docs/color-grade/README.md):
// the grades as data, their mixing and easing, the pass's twin (black stays black, neutral is no pass), the contexts worked out from a scene, the shader's numbers and its place in
// the frame's end, the settings rows, and the eye's meter as a chain down to 1 x 1 on a stand-in card (a byte frame too, for the walk's cover). The pictures: tools/grade-shots.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GRADES, NEUTRAL, toVec, fromVec, gradeTarget, gradeUniform, gradeRgb, GradeMix, whiteBalance, walkGrade, GRADE_STRENGTH, EXPO_KNEE } from '../src/render/grade.js';
import { gradeState, setGradeAlert, gradeAlert, sunsetK, nightK, giantKind, lightKey, INTERIOR_KEY } from '../src/flight/grade-context.js';
import { EYE, eyeMeter, eyeAdapt } from '../src/render/hdr-look.js';
import { FS } from '../src/render/gpu/compose-gl.js';
import { GpuPost, SMALL_FS, eyeChain } from '../src/render/gpu/post-gl.js';
import { GpuFrame } from '../src/render/gpu/frame.js';
import * as G from '../src/render/graphics.js';
import { GRAPHICS_ROWS } from '../src/flight/panels.js';

const close = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

test('the grades are data, each with every part and within sane bounds', () => {
  for (const [k, g] of Object.entries(GRADES)) {
    assert.deepEqual(Object.keys(g).sort(), Object.keys(NEUTRAL).sort(), k);
    assert.ok(Math.abs(g.temp) <= 1 && Math.abs(g.tint) <= 1, `${k}: temp and tint in -1..1`);
    assert.ok(g.sat >= 0.4 && g.sat <= 1.3 && g.contrast >= 0.8 && g.contrast <= 1.25, `${k}: saturation and contrast`);
    for (const c of [0, 1, 2]) {
      assert.ok(Math.abs(g.shadows[c]) <= 0.05, `${k}: the shadows' tint is a touch`);
      assert.ok(g.mids[c] >= 0.8 && g.mids[c] <= 1.2 && g.highs[c] >= 0.8 && g.highs[c] <= 1.1, `${k}: midtones and highlights`);
    }
    assert.deepEqual(fromVec(toVec(g)), g);
  }
  for (const k of ['space', 'iceGiant', 'iceGiantDeep', 'mavis', 'mavisDeep', 'sunset', 'night', 'underwater', 'underwaterDeep', 'jump', 'alert', 'walkShip', 'walkStation']) assert.ok(GRADES[k], k);
  assert.ok(GRADES.iceGiantDeep.sat < GRADES.iceGiant.sat && GRADES.iceGiant.temp < 0, 'the ice giant cold, grayer deeper');
  assert.ok(GRADES.mavis.temp > 0 && GRADES.sunset.temp > 0 && GRADES.night.temp < 0 && GRADES.underwater.tint < 0, 'Mavis and the sunset warm, the night cool, the water green-blue');
  assert.ok(GRADES.underwaterDeep.sat < GRADES.underwater.sat);
});

test('the pass\'s twin: neutral is no pass, black stays black, white stays near white, every grade monotonic in light', () => {
  assert.equal(gradeUniform(toVec(NEUTRAL), 1), null, 'neutral: no pass');
  assert.equal(gradeUniform(toVec(GRADES.mavis), 0), null, 'strength 0: no pass');
  assert.ok(gradeUniform(toVec(NEUTRAL), 1, true), 'the eye taken: a pass even at neutral');
  const wb = whiteBalance(0.4, -0.2);
  assert.ok(close(wb[0] * 0.2126 + wb[1] * 0.7152 + wb[2] * 0.0722, 1, 1e-12), 'the white balance keeps luminance');
  const n = gradeUniform(toVec(NEUTRAL), 1, true);
  for (const v of [0, 17, 64, 128, 200, 255]) gradeRgb(v, v, v, n).forEach((x) => assert.ok(Math.abs(x * 255 - v) < 1e-6, `neutral is identity at ${v}`));
  for (const [k, g] of Object.entries(GRADES)) {
    const u = gradeUniform(toVec(g), 1);
    assert.deepEqual(gradeRgb(0, 0, 0, u), [0, 0, 0], `${k}: black stays black (space and its stars)`);
    const w = gradeRgb(255, 255, 255, u);
    assert.ok(Math.min(...w) > 0.78 && Math.max(...w) <= 1, `${k}: white stays near white (${w.map((x) => x.toFixed(2))})`);
    let last = -1;
    for (let v = 0; v <= 255; v += 5) { const y = gradeRgb(v, v, v, u).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0); assert.ok(y >= last - 1e-9, `${k}: brighter in, brighter out at ${v}`); last = y; }
  }
  const half = gradeUniform(toVec(GRADES.mavis), GRADE_STRENGTH[1]), full = gradeUniform(toVec(GRADES.mavis), GRADE_STRENGTH[2]);
  const a = gradeRgb(120, 120, 120, half), b = gradeRgb(120, 120, 120, full);
  assert.ok(a[0] - a[2] > 0 && b[0] - b[2] > a[0] - a[2], 'SUBTLE warms less than FULL');
});

test('the pass\'s exposure: 1 changes nothing, over 1 brighter with the brights rolled off to white (never clipping harder), under 1 darker', () => {
  const u = gradeUniform(toVec(NEUTRAL), 1, true);
  for (const v of [10, 90, 180, 255]) assert.ok(Math.abs(gradeRgb(v, v, v, u, 1)[0] * 255 - v) < 1e-6);
  for (const e of [1.2, 1.6, 2]) {
    assert.ok(close(gradeRgb(255, 255, 255, u, e)[0], 1, 1e-9), `white is still white at ${e}`);
    let last = -1;
    for (let v = 0; v <= 255; v += 3) { const y = gradeRgb(v, v, v, u, e)[0]; assert.ok(y >= last && y <= 1); last = y; }
    assert.ok(gradeRgb(60, 60, 60, u, e)[0] > 60 / 255, 'the dark opened up');
    assert.ok(gradeRgb(250, 250, 250, u, e)[0] < 1, 'nothing under white clipped');
  }
  assert.ok(gradeRgb(200, 200, 200, u, 0.6)[0] < 200 / 255);
  assert.ok(FS.grade.includes(EXPO_KNEE.toFixed(3)) && FS.grade.includes(EYE.eMin.toFixed(3)) && FS.grade.includes(EYE.eMax.toFixed(3)), 'the shader carries the twin\'s numbers');
});

test('the contexts mix in layers: space under all, an interior over the weather, the jump over all, the alert a subtle tint on whatever holds', () => {
  assert.deepEqual(gradeTarget({}), toVec(GRADES.space));
  assert.deepEqual(gradeTarget({ walk: 'concourse:a' }), toVec(GRADES.walkStation));
  assert.deepEqual(gradeTarget({ night: 1, walk: 'ship' }), toVec(GRADES.walkShip), 'inside, the night outside does not grade the hall');
  assert.deepEqual(gradeTarget({ night: 1, walk: 'ship', jump: 1 }), toVec(GRADES.jump));
  const h = gradeTarget({ sunset: 0.5 }), s = toVec(GRADES.space), ss = toVec(GRADES.sunset);
  h.forEach((x, i) => assert.ok(close(x, (s[i] + ss[i]) / 2, 1e-12), 'half way'));
  const deep = gradeTarget({ giant: { kind: 'ice', k: 1, deep: 1 } });
  assert.deepEqual(deep, toVec(GRADES.iceGiantDeep));
  assert.deepEqual(gradeTarget({ giant: { kind: 'mavis', k: 1, deep: 0 } }), toVec(GRADES.mavis));
  assert.deepEqual(gradeTarget({ under: { k: 1, deep: 1 } }), toVec(GRADES.underwaterDeep));
  const al = gradeTarget({ alert: 1 });
  al.forEach((x, i) => assert.ok(Math.abs(x - s[i]) <= Math.abs(toVec(GRADES.alert)[i] - toVec(NEUTRAL)[i]) * 0.5 + 1e-12, 'the alert: half its own difference, on top'));
  assert.equal(walkGrade(null), null); assert.equal(walkGrade('keel:sagan'), 'walkCarrier'); assert.equal(walkGrade('promenade'), 'walkAerostat'); assert.equal(walkGrade('moonpool:x'), 'walkUndersea'); assert.equal(walkGrade('somewhere-new'), 'walkShip');
});

test('the grade eases: snapped at first and after a gap, toward its target with its time constant, held by a still clock', () => {
  const M = new GradeMix(1, 1), a = [0, 0], b = [1, 2];
  assert.deepEqual(M.step(a, 0), a);
  assert.deepEqual(M.step(a, 0), a, 'a still clock');
  const v = M.step(b, 500);
  assert.ok(close(v[0], 1 - Math.exp(-0.5), 1e-12) && close(v[1], 2 * (1 - Math.exp(-0.5)), 1e-12));
  for (let t = 500; t < 8000; t += 16) M.step(b, t);
  assert.ok(close(M.v[0], 1, 1e-3));
  assert.deepEqual(M.step(a, 10000), a, 'after a gap: snapped');
  M.snap(); assert.deepEqual(M.step(b, 10016), b, 'snapped by hand (the tools\' pictures)');
});

/** A scene: the star at the origin, a body at (1e8, 0, 0) km. */
const body = (o) => ({ id: 'w', kind: 'planet', c: [1e8, 0, 0], R: 6000, type: 'earth_like', atmosphere: 'thick', b: { authored: null }, ...o });
const camAt = (b, dir, altKm) => { const n = Math.hypot(...dir), d = dir.map((x) => x / n); return { p: b.c.map((c, i) => c + d[i] * (b.R + altKm)), f: [0, 1, 0], r: [1, 0, 0], u: [0, 0, 1] }; };

test('the contexts from a scene: a giant\'s air (ice, Mavis, any other), a sunset and the night side on a world with air, the night over an airless one, the water, the walk, the jump', () => {
  const ice = body({ type: 'ice_giant', R: 25000, atmosphere: 'giant' });
  let s = gradeState({ scene: { bodies: [ice] }, cam: camAt(ice, [-1, 0.3, 0], 100) });
  assert.equal(s.giant.kind, 'ice'); assert.ok(s.giant.k > 0.9 && s.giant.deep === 0);
  s = gradeState({ scene: { bodies: [ice] }, cam: camAt(ice, [-1, 0.3, 0], -200) });
  assert.ok(s.giant.deep === 1, 'deep in it');
  assert.equal(gradeState({ scene: { bodies: [ice] }, cam: camAt(ice, [-1, 0, 0], 5000) }).giant, null, 'outside its air');
  assert.equal(giantKind({ type: 'gas_giant', b: { authored: 'mavis' } }), 'mavis'); assert.equal(giantKind({ type: 'gas_giant', b: {} }), 'warm');
  const w = body();
  // (the star's direction from the world is -x: a camera on its -x face has it overhead, on its +y face at the horizon, on its +x face below)
  assert.ok(gradeState({ scene: { bodies: [w] }, cam: camAt(w, [-1, 0, 0], 0.05) }).sunset === 0, 'noon: no sunset');
  s = gradeState({ scene: { bodies: [w] }, cam: camAt(w, [-0.04, 1, 0], 0.05) });
  assert.ok(s.sunset > 0.9 && s.night === 0, `the star at the horizon: a sunset (${JSON.stringify(s)})`);
  s = gradeState({ scene: { bodies: [w] }, cam: camAt(w, [1, 0.3, 0], 0.05) });
  assert.ok(s.night > 0.99 && s.sunset === 0, 'midnight');
  assert.equal(gradeState({ scene: { bodies: [w] }, cam: camAt(w, [1, 0.3, 0], 20000) }).night, 0, 'far off: no night grade');
  const moon = body({ atmosphere: 'none', R: 1700 });
  s = gradeState({ scene: { bodies: [moon] }, cam: camAt(moon, [1, 0, 0], 1) });
  assert.ok(s.night > 0.99 && s.sunset === 0, 'an airless world\'s night: no sunset');
  assert.ok(sunsetK(0.05) > 0.9 && sunsetK(0.5) === 0 && sunsetK(-0.3) === 0 && nightK(-0.5) === 1 && nightK(0.1) === 0);
  s = gradeState({ scene: { bodies: [] }, cam: camAt(w, [1, 0, 0], 1) }, 40);
  assert.ok(s.under.k === 1 && s.under.deep > 0.3 && s.under.deep < 1);
  assert.equal(gradeState({ gradeWalk: 'keel:x' }).walk, 'keel:x');
  assert.ok(close(gradeState({ jump: { jv: { sceneK: 0.25 } } }).jump, 0.75, 1e-12));
});

test('the alert: handed over by the HUD, forgotten half a second after it stops saying', () => {
  setGradeAlert(0.8, 1000);
  assert.equal(gradeAlert(1200), 0.8);
  assert.equal(gradeAlert(1600), 0, 'no HUD drawn (on foot): no alert');
  setGradeAlert(NaN, 2000); assert.equal(gradeAlert(2001), 0);
});

test('the grade pass sits after the tone curve and before the palette, never on the aft camera\'s view; COLOR GRADING and AUTO EXPOSURE are rows with an OFF', () => {
  const src = fs.readFileSync(new URL('../src/flight/render-post.js', import.meta.url), 'utf8');
  const tail = src.slice(src.indexOf('  gpuTail('), src.indexOf('  hdrLook('));
  const iTone = tail.indexOf('if (tu && !hdr && !cover) C.tone(G2, tu);'), iFeed = tail.indexOf('if (P.feed) { merge();'), iGrade = tail.indexOf('this.colorGradeOnCard('), iQuant = tail.indexOf('if (quant && C.quant(G2, quant))');
  assert.ok(iTone > 0 && iTone < iGrade && iFeed < iGrade && iGrade < iQuant, 'tone, the aft camera\'s return, the grade, the palette');
  assert.ok(!/\n  gradeOnCard\(o, C/.test(src), 'not named over the alien air\'s gradeOnCard');
  for (const [id, off] of [['grade', 0], ['autoExposure', false]]) {
    const row = G.GFX.find((r) => r.id === id);
    assert.ok(row && row.values.includes(off), id); // (its note's fit: tests/graphics-screen.test.mjs)
    assert.ok(GRAPHICS_ROWS.includes(id));
    for (const p of Object.values(G.PRESETS)) assert.ok(id in p, `${id} in every preset`);
  }
  assert.equal(GRAPHICS_ROWS.indexOf('grade'), GRAPHICS_ROWS.indexOf('tone') + 1);
});

/** A stand-in card (tests/hdr-look.test.mjs's): every call recorded. */
function standIn() {
  const calls = [], consts = { NO_ERROR: 0, RGBA8: 1, RGBA16F: 30, RGBA32F: 31, R32F: 7, DEPTH_COMPONENT32F: 2, COLOR_ATTACHMENT0: 10, COLOR_ATTACHMENT1: 11, NONE: 0, FRAMEBUFFER_COMPLETE: 5, FRAMEBUFFER: 3, TEXTURE0: 100, UNSIGNED_BYTE: 21, FLOAT: 22 };
  const gl = new Proxy(consts, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'checkFramebufferStatus') return () => 5;
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return () => true;
      return (...a) => { calls.push([String(k), a]); return {}; };
    },
  });
  return { gl, calls };
}

test('the eye\'s meter: a chain to 1 x 1 on the card (every pixel into 80 x 45 blocks, at most 16 x 9, the eye), nothing read back; on a byte frame only when asked (the walk\'s cover)', () => {
  for (const s of [1, 1.5, 2, 2.5, 3, 4, 6]) {
    const [mw, mh, k, dw, dh] = eyeChain(Math.round(320 * s), Math.round(180 * s));
    assert.ok(mw <= 80 && mh <= 45 && k <= 8 && dw <= EYE.cells[0] && dh <= EYE.cells[1], `scale ${s}: ${[mw, mh, k, dw, dh]}`);
  }
  for (const mode of ['hdr', 'ldr']) {
    const S = standIn(), X = new GpuPost({ gl: S.gl, generation: 1, zMode: 'float', colorMode: mode, canvas: {} }), F = new GpuFrame(S.gl, 'float', mode);
    F.size(640, 360); F.deferred = true; F.where = 'gpu'; S.calls.length = 0;
    const e = X.eye(F, 0.016, mode === 'ldr');
    assert.ok(e && S.calls.filter(([n]) => n === 'drawArrays').length === 3, `${mode}: the meter, its step down, the eye`);
    assert.ok(!S.calls.some(([n]) => n === 'readPixels'), 'no readback');
    const vp = S.calls.filter(([n]) => n === 'viewport').map(([, a]) => `${a[2]}x${a[3]}`);
    assert.deepEqual(vp, ['80x45', '16x9', '1x1']);
  }
  assert.ok(SMALL_FS.eyeMeter.includes('uB.x') && SMALL_FS.eyeDown.includes('uK.x') && SMALL_FS.eyeAdapt.includes('textureSize(uA, 0)'));
});

test('the eye\'s meter counts every pixel: a small bright thing moving across a dim view barely moves it (the old sparse samples could miss it or catch it)', () => {
  const w = 320, h = 180, at = (dx) => {
    const rgb = new Float32Array(w * h * 3).fill(0.05);
    for (let y = 80; y < 83; y++) for (let x = 100 + dx; x < 103 + dx; x++) rgb.fill(4, (y * w + x) * 3, (y * w + x) * 3 + 3);
    return eyeMeter(rgb, w, h);
  };
  const Ls = [0, 1, 2, 3, 5, 7].map((d) => at(d).L), lo = Math.min(...Ls), hi = Math.max(...Ls);
  assert.ok(hi / lo < 1.01, `L steady as the dot moves: ${Ls.map((x) => x.toFixed(5))}`);
  assert.equal(eyeMeter(new Float32Array(w * h * 3), w, h).cover, 0, 'black: nothing lit');
});

test('the eye adapts to the light itself: a settled view as drawn, a dim hangar to sunlight dazzles then settles quickly, sunlight to the hangar goes dark and opens slowly', () => {
  // (the measured pictures: the station's lit hall L 0.139, p4's sunlit plain L 0.101, both in the dead band: only the light key tells them apart)
  const hall = { L: 0.139, cover: 1, key: INTERIOR_KEY }, sun = { L: 0.101, cover: 0.72, key: 1 };
  let st = eyeAdapt(null, hall.L, hall.cover, hall.key, 0.016);
  assert.ok(close(st.e, 1, 1e-9), 'snapped and settled: the hall as drawn');
  const run = (from, to, secs) => { let s = from; const out = []; for (let t = 0; t < secs; t += 0.125) { s = eyeAdapt(s, to.L, to.cover, to.key, 0.125); out.push(s.e); } return { s, out }; };
  const o = run(st, sun, 8);
  assert.ok(o.out[0] > 1.8, `out into the sun: dazzled (${o.out[0].toFixed(2)})`);
  assert.ok(o.out[8] < o.out[0] && o.out[16] < 1.25 && Math.abs(o.out[o.out.length - 1] - 1) < 0.02, `and settled: ${[0, 8, 16, 63].map((i) => o.out[i].toFixed(2))}`);
  const b = run(o.s, hall, 16);
  assert.ok(b.out[0] < 0.6, `back in: dark (${b.out[0].toFixed(2)})`);
  const up = b.out.findIndex((e) => e > 0.9), down = o.out.findIndex((e) => e < 1.1);
  assert.ok(up > down, `the dark opens slower (${up} steps) than the dazzle settles (${down})`);
  const space = eyeAdapt(eyeAdapt(null, 0.1, 1, INTERIOR_KEY, 0.016), 3, 0.01, 1, 0.125);
  assert.ok(close(space.e, 1, 1e-9), 'deep space, little lit: no dazzle, the stars as they are');
  for (const L of [1e-5, 0.01, 0.2, 5, 60]) for (const c of [0, 0.5, 1]) { const e = eyeAdapt({ eAbs: 1, La: Math.log(1e-4) }, L, c, 1, 0.1).e; assert.ok(e >= EYE.eMin && e <= EYE.eMax); }
  const A = SMALL_FS.eyeAdapt;
  for (const v of [EYE.adaptIn.toFixed(3), EYE.adaptOut.toFixed(3), EYE.trans.toFixed(3), EYE.eMin.toFixed(3), EYE.eMax.toFixed(3), Math.log(EYE.transMax).toFixed(4)]) assert.ok(A.includes(v), v);
});

test('the light key: sunlight and space 1, an interior or a hangar its lamps\' share, dimmer at night, under water and deep in a giant', () => {
  assert.equal(lightKey({ night: 0 }), 1);
  assert.equal(lightKey({ walk: 'ship', night: 1 }), INTERIOR_KEY);
  assert.equal(lightKey({ night: 0 }, true), INTERIOR_KEY);
  assert.ok(lightKey({ night: 1 }) < 0.5 && lightKey({ night: 0, under: { k: 1, deep: 1 } }) < 0.2 && lightKey({ night: 0, giant: { k: 1, deep: 1 } }) < 0.5);
  const w = body();
  assert.equal(gradeState({ scene: { bodies: [w] }, cam: camAt(w, [-1, 0, 0], 0.05) }).key, 1);
});

test('where the walk ends its own picture (no glass in view) it is graded too, before its palette, with the one shared mix and eye clock', async () => {
  const wc = fs.readFileSync(new URL('../src/walk/walk-card.js', import.meta.url), 'utf8');
  assert.ok(wc.indexOf('gradeWalkEnd(X, C, F, fx.quant)') > 0 && wc.indexOf('gradeWalkEnd(') < wc.indexOf('C.quant(F, fx.quant)'), 'graded before the palette');
  const rp = fs.readFileSync(new URL('../src/flight/render-post.js', import.meta.url), 'utf8');
  assert.ok(rp.includes('GRADE_MIX.step(') && rp.includes('eyeDtNow()'), 'the flight\'s end on the same mix and clock');
  const { eyeDtNow, EYE_CLOCK } = await import('../src/flight/grade-end.js');
  EYE_CLOCK.t = null; assert.equal(eyeDtNow(1000), 0); assert.equal(eyeDtNow(1250), 0.25);
  const { setGradePlace, gradePlace } = await import('../src/flight/grade-context.js');
  setGradePlace('concourse:a', 100); assert.equal(gradePlace(300), 'concourse:a'); assert.equal(gradePlace(700), null, 'forgotten when not said');
});
