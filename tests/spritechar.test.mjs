// Sprite-set characters (src/render/spritechar.js): the manifest, the frame chosen by viewer-relative yaw and elevation (wraparound,
// hysteresis), the anchor at the feet, animation timing, no mirroring unless declared symmetric, and the test set loaded and drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url'; // (for the Python script's path below: a file URL's .pathname is `/C:/...` on Windows, which no file opens)
import { decodePng } from '../tools/png.mjs';
import { renderTestSet } from '../tools/make-test-sprites.mjs';
import { Raster, pack } from '../src/walk/raster.js';
import { parseManifest, SpriteSet, yawIndex, elevIndex, relativeYaw, relativeElevation, frameAt, pickFrame, cardCorners, drawSpriteChar, registerSpriteSet, spriteSetOf } from '../src/render/spritechar.js';

const DIR = new URL('../assets/sprites/test-figure/', import.meta.url);
const manifestJson = JSON.parse(fs.readFileSync(new URL('manifest.json', DIR), 'utf8'));
const loadSet = (json = manifestJson) => {
  const m = parseManifest(json);
  const sheets = m.sheets.map((s) => { const p = decodePng(fs.readFileSync(new URL(s.color, DIR))); return { w: p.w, h: p.h, data: new Uint32Array(p.data.buffer.slice(p.data.byteOffset, p.data.byteOffset + p.data.byteLength)) }; });
  return new SpriteSet(m, sheets);
};
const clone = (o) => JSON.parse(JSON.stringify(o));
const TAU = Math.PI * 2;

test('the manifest parses: frame, anchor, yaws, bands, actions with their rects', () => {
  const m = parseManifest(JSON.stringify(manifestJson));
  assert.equal(m.id, 'test-figure');
  assert.equal(m.facing, '+x');
  assert.equal(m.yaws, 8); assert.equal(m.yawsRendered, 8); assert.equal(m.symmetric, false);
  assert.deepEqual(m.elevations, [-25, 0, 30, 60, 85]);
  assert.ok(m.frame.w > 0 && m.frame.h > 0 && m.anchor.x === m.frame.w / 2 && m.anchor.y < m.frame.h);
  assert.equal(m.actions.idle.frames, 4); assert.equal(m.actions.walk.frames, 6);
  assert.equal(m.actions.walk.rects.length, 5 * 8 * 6);
  assert.equal(m.actions.walk.loop, true);
});

test('a bad manifest is refused, saying why', () => {
  const bad = (f, re) => { const j = clone(manifestJson); f(j); assert.throws(() => parseManifest(j), re); };
  bad((j) => { j.format = 'x'; }, /format/);
  bad((j) => { j.facing = '-x'; }, /facing/);
  bad((j) => { j.elevations = [30, 0]; }, /ascending/);
  bad((j) => { j.actions.walk.rects.pop(); }, /rects/);
  bad((j) => { j.actions.walk.rects[0] = [0, 99999, 0]; }, /off its sheet/);
  bad((j) => { j.anchor.y = j.frame.h + 5; }, /anchor/);
  bad((j) => { delete j.actions.idle.loop; }, /loop/);
  // fewer yaws rendered than the figure has, without declaring it symmetric
  bad((j) => { j.yawsRendered = 5; }, /not declared symmetric/);
});

test('yaw: nearest of N, with wraparound (the viewer round the figure, + toward its right hand)', () => {
  assert.equal(yawIndex(0, 8), 0);
  assert.equal(yawIndex(Math.PI / 2, 8), 2); // its right side
  assert.equal(yawIndex(Math.PI, 8), 4); // its back
  assert.equal(yawIndex(-Math.PI / 2, 8), 6); // its left side
  assert.equal(yawIndex(TAU - 0.05, 8), 0); // just short of a full turn: still the front
  assert.equal(yawIndex(-0.05, 8), 0);
  assert.equal(yawIndex(TAU * 3 + 0.1, 8), 0);
  assert.equal(yawIndex((TAU / 8) * 7.4, 8), 7);
  assert.equal(yawIndex((TAU / 8) * 7.6, 8), 0); // across the seam
  assert.equal(yawIndex(TAU / 32 - 0.001, 16), 0);
  assert.equal(yawIndex(TAU / 32 + 0.001, 16), 1);
});

test('yaw: hysteresis keeps the last one near a boundary, wrapping round the seam too', () => {
  const step = TAU / 8;
  // 0.55 steps: nearest is 1, but coming from 0 it stays (inside the margin)
  assert.equal(yawIndex(step * 0.55, 8, 0), 0);
  assert.equal(yawIndex(step * 0.55, 8, null), 1);
  assert.equal(yawIndex(step * 0.7, 8, 0), 1); // far enough past
  assert.equal(yawIndex(step * 0.45, 8, 1), 1); // and back the other way
  assert.equal(yawIndex(step * 0.3, 8, 1), 0);
  // the seam between 7 and 0
  assert.equal(yawIndex(step * 7.55, 8, 7), 7);
  assert.equal(yawIndex(step * 7.55, 8, 0), 0);
  assert.equal(yawIndex(step * 7.7, 8, 7), 0);
  // a jitter across the boundary does not flicker
  let prev = 0, flips = 0;
  for (let i = 0; i < 100; i++) { const k = yawIndex(step * (0.5 + Math.sin(i) * 0.05), 8, prev); if (k !== prev) flips++; prev = k; }
  assert.ok(flips <= 1, `${flips} flips`);
});

test('elevation: the nearest band, the ends held, hysteresis', () => {
  const B = [-25, 0, 30, 60, 85];
  assert.equal(elevIndex(0, B), 1);
  assert.equal(elevIndex(-60, B), 0); assert.equal(elevIndex(89, B), 4);
  assert.equal(elevIndex(14, B), 1); assert.equal(elevIndex(16, B), 2);
  assert.equal(elevIndex(16, B, 1), 1); // 16 is nearer 30, but inside the margin of the one before
  assert.equal(elevIndex(20, B, 1), 2);
  assert.equal(elevIndex(14, B, 2), 2); assert.equal(elevIndex(10, B, 2), 1);
});

test('the viewer-relative angles: yaw is + toward the figure\'s right, elevation is seen from its middle', () => {
  const at = [2, 3, 0];
  assert.ok(Math.abs(relativeYaw(0, at, [2, 8, 0]) - Math.PI / 2) < 1e-9); // eye on +y, figure facing +x: its right
  assert.ok(Math.abs(relativeYaw(Math.PI / 2, at, [2, 8, 0])) < 1e-9); // facing it: front
  assert.ok(Math.abs(Math.abs(relativeYaw(Math.PI, at, [-4, 3, 0]))) < 1e-9); // facing -x, the eye out on -x: front
  assert.ok(Math.abs(relativeElevation(at, [2, 8, 0.88], 1.76)) < 1e-9);
  assert.ok(Math.abs(relativeElevation(at, [2, 8, 0.88 + 5], 1.76) - 45) < 1e-9);
  assert.ok(relativeElevation(at, [2, 8, -4], 1.76) < -30);
});

test('animation timing: a loop wraps, a one-shot holds its last frame', () => {
  const loop = { frames: 6, fps: 8, loop: true }, once = { frames: 4, fps: 10, loop: false };
  assert.equal(frameAt(loop, 0), 0); assert.equal(frameAt(loop, 0.124), 0); assert.equal(frameAt(loop, 0.126), 1);
  assert.equal(frameAt(loop, 6 / 8 - 0.001), 5); assert.equal(frameAt(loop, 6 / 8), 0); assert.equal(frameAt(loop, (6 / 8) * 3 + 0.2), frameAt(loop, 0.2));
  assert.equal(frameAt(once, 0.35), 3); assert.equal(frameAt(once, 100), 3);
  assert.equal(frameAt(once, -1), 0);
});

test('the test set loads; the frame follows the viewer; the visor is on the front, the pack on the back', () => {
  const set = loadSet();
  const at = [0, 0, 0], eye = (az, e = 0, d = 4) => [Math.cos(az) * Math.cos(e) * d, Math.sin(az) * Math.cos(e) * d, 0.88 + Math.sin(e) * d];
  const visor = (tex) => { let n = 0; for (const p of tex.data) { const r = p & 255, g = (p >>> 8) & 255, b = (p >>> 16) & 255; if ((p >>> 24) && r > 170 && g > 150 && b < 110) n++; } return n; };
  const front = pickFrame(set, { action: 'idle', t: 0, facing: 0, at, eye: eye(0) }), back = pickFrame(set, { action: 'idle', t: 0, facing: 0, at, eye: eye(Math.PI) });
  assert.equal(front.yaw, 0); assert.equal(back.yaw, 4); assert.equal(front.elev, 1);
  assert.ok(visor(front.tex) > 3, 'the visor shows from the front');
  assert.equal(visor(back.tex), 0, 'and not from behind');
  // turn the figure instead of the eye: the same
  const turned = pickFrame(set, { action: 'idle', t: 0, facing: Math.PI / 2, at, eye: eye(Math.PI / 2) });
  assert.equal(turned.yaw, 0);
  // the right side: the viewer on the figure's right (+y for a figure facing +x)
  assert.equal(pickFrame(set, { action: 'idle', t: 0, facing: 0, at, eye: eye(Math.PI / 2) }).yaw, 2);
  // elevation bands: above and below
  assert.equal(pickFrame(set, { action: 'walk', t: 0, facing: 0, at, eye: eye(0, 1.0) }).elev, 3); // 57 degrees: the 60 band
  assert.equal(pickFrame(set, { action: 'walk', t: 0, facing: 0, at, eye: eye(0, -0.45) }).elev, 0); // -26
  // an action it lacks falls back to idle
  assert.equal(pickFrame(set, { action: 'shoot', t: 0, facing: 0, at, eye: eye(0) }).action, 'idle');
  // the state keeps the hysteresis between calls
  const st = {};
  pickFrame(set, { action: 'idle', t: 0, facing: 0, at, eye: eye(0.0), state: st });
  assert.equal(pickFrame(set, { action: 'idle', t: 0, facing: 0, at, eye: eye(TAU / 8 * 0.53), state: st }).yaw, 0);
  assert.equal(pickFrame(set, { action: 'idle', t: 0, facing: 0, at, eye: eye(TAU / 8 * 0.9), state: st }).yaw, 1);
});

test('the walk frame advances with time at its fps', () => {
  const set = loadSet(), at = [0, 0, 0], eye = [4, 0, 0.88];
  const f = (t) => pickFrame(set, { action: 'walk', t, facing: 0, at, eye }).frame;
  assert.equal(f(0), 0); assert.equal(f(1 / 8 + 0.001), 1); assert.equal(f(5 / 8 + 0.001), 5); assert.equal(f(6 / 8 + 0.001), 0);
  assert.notEqual(set.frame('walk', 1, 0, 0).tex, set.frame('walk', 1, 0, 1).tex);
});

test('the anchor is at the feet: the lowest solid row of an upright frame, and the card stands on the spot', () => {
  const set = loadSet(), m = set.m, { tex } = set.frame('idle', 1, 0, 0);
  let low = -1, top = tex.h;
  for (let y = 0; y < tex.h; y++) for (let x = 0; x < tex.w; x++) if (tex.data[y * tex.w + x] >>> 24) { low = Math.max(low, y); top = Math.min(top, y); }
  assert.ok(Math.abs(low + 1 - m.anchor.y) <= 1, `feet at row ${low + 1}, anchor ${m.anchor.y}`);
  assert.ok(Math.abs((m.anchor.y - top) / m.ppm - m.height) < 0.1, 'and its top a height above');
  // the corners: level view, the anchor pixel lands exactly on `at`, the picture's bottom is below it by what is under the anchor
  const at = [3, -2, 0.5], [bl, br, tr, tl] = cardCorners(m, at, [0, 1], [1, 0], 0);
  assert.ok(Math.abs(tl[2] - (at[2] + m.anchor.y / m.ppm)) < 1e-9 && Math.abs(bl[2] - (at[2] - (m.frame.h - m.anchor.y) / m.ppm)) < 1e-9);
  assert.ok(Math.abs((br[1] - bl[1]) - m.frame.w / m.ppm) < 1e-9);
  const k = m.anchor.x / m.frame.w; // the anchor's column: bl + k (br - bl) is above `at`
  assert.ok(Math.abs(bl[1] + k * (br[1] - bl[1]) - at[1]) < 1e-9 && Math.abs(bl[0] - at[0]) < 1e-9);
  // looking down 60 degrees, the card is tipped back square to the ray (its up leans away from the eye), the feet still on the spot
  const [b2, , , t2] = cardCorners(m, at, [0, 1], [1, 0], 60);
  assert.ok(t2[0] < at[0] && t2[2] > at[2], 'the top leans away from the eye');
  const feet = [b2[0] + (t2[0] - b2[0]) * ((m.frame.h - m.anchor.y) / m.frame.h), b2[2] + (t2[2] - b2[2]) * ((m.frame.h - m.anchor.y) / m.frame.h)];
  assert.ok(Math.abs(feet[0] - at[0]) < 1e-9 && Math.abs(feet[1] - at[2]) < 1e-9);
});

test('no mirroring unless the manifest declares the figure symmetric (and rendered half the yaws)', () => {
  const set = loadSet();
  for (let y = 0; y < 8; y++) assert.equal(set.frame('idle', 1, y, 0).mirror, false);
  // symmetric, but all eight rendered: still never mirrored
  const all = clone(manifestJson); all.symmetric = true;
  const s2 = loadSet(all);
  for (let y = 0; y < 8; y++) assert.equal(s2.mirrored(y), false);
  // symmetric with half the yaws: 0..4 as drawn, 5..7 the flips of 3..1
  const half = clone(manifestJson); half.symmetric = true; half.yawsRendered = 5;
  for (const a of Object.values(half.actions)) a.rects = a.rects.filter((_, i) => (Math.floor(i / a.frames) % 8) < 5); // (rects were laid out for 8: keep yaws 0..4 of each band; the layout is re-indexed below)
  const rect = (name, band, yaw, f) => manifestJson.actions[name].rects[(band * 8 + yaw) * manifestJson.actions[name].frames + f];
  for (const [name, a] of Object.entries(half.actions)) { a.rects = []; for (let b = 0; b < 5; b++) for (let y = 0; y < 5; y++) for (let f = 0; f < a.frames; f++) a.rects.push(rect(name, b, y, f)); }
  const s3 = loadSet(half);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((y) => s3.mirrored(y)), [false, false, false, false, false, true, true, true]);
  const a = s3.frame('idle', 1, 6, 0), b = s3.frame('idle', 1, 2, 0);
  assert.equal(a.mirror, true); assert.equal(a.tex, b.tex, 'yaw 6 is yaw 2 flipped (the same picture, drawn reversed)');
  assert.equal(s3.frame('idle', 1, 2, 0).mirror, false);
  assert.equal(pickFrame(s3, { action: 'idle', t: 0, facing: 0, at: [0, 0, 0], eye: [0, -4, 0.88] }).mirror, true); // the viewer on its left
  // and the same set without the declaration is refused
  const cheat = clone(half); cheat.symmetric = false;
  assert.throws(() => parseManifest(cheat), /not declared symmetric/);
});

test('the test set is drawn through the walk raster, with its depth test and alpha test', () => {
  const set = loadSet(), R = new Raster(), at = [0, 0, 0], eye = [-4, 0, 1.0];
  const view = () => R.begin({ at: eye, yaw: 0, pitch: -0.05 });
  const camR = [0, 1];
  view();
  const pick = drawSpriteChar(R, set, { action: 'walk', t: 0.3, facing: Math.PI, at, eye, camR, tag: 7 }); // facing -x: toward the eye
  assert.ok(pick && pick.yaw === 0, 'turned to the eye: the front');
  const drawn = () => { let n = 0; for (const c of R.color) if (c) n++; return n; };
  const n1 = drawn();
  assert.ok(n1 > 300, `the figure is on the screen (${n1} pixels)`);
  // a hole stays a hole: the corners of the card are not drawn
  assert.equal(R.color[0], 0);
  // a wall between the eye and the figure hides it
  view();
  const WALL = pack([1, 2, 3]);
  R.poly([[-2, -3, -1], [-2, 3, -1], [-2, 3, 4], [-2, -3, 4]], null, { color: WALL });
  drawSpriteChar(R, set, { action: 'walk', t: 0.3, facing: Math.PI, at, eye, camR });
  let other = 0;
  for (const c of R.color) if (c && c !== (WALL | 0) && c !== (WALL >>> 0)) other++;
  assert.equal(other, 0, 'the figure is behind the wall');
  // and one drawn behind the figure does not hide it
  view();
  R.poly([[2, -3, -1], [2, 3, -1], [2, 3, 4], [2, -3, 4]], null, { color: WALL });
  drawSpriteChar(R, set, { action: 'walk', t: 0.3, facing: Math.PI, at, eye, camR });
  other = 0;
  for (const c of R.color) if (c && c !== (WALL | 0) && c !== (WALL >>> 0)) other++;
  assert.ok(other > 300, 'the figure is in front of the wall');
  // seen from above, the card changes band
  const high = [-1, 0, 5];
  R.begin({ at: high, yaw: 0, pitch: -Math.atan2(5 - 0.88, 1) });
  assert.ok(drawSpriteChar(R, set, { action: 'idle', t: 0, facing: Math.PI, at, eye: high, camR }).elev >= 3);
});

test('a registered set is what the walk finds by id; an unknown id is null (the old drawing stays)', () => {
  const set = loadSet();
  registerSpriteSet(set);
  assert.equal(spriteSetOf('test-figure'), set);
  assert.equal(spriteSetOf('no-such-set'), null);
});

test('the shipped test set is what the generator writes', () => {
  const { manifest, sheets } = renderTestSet();
  assert.deepEqual(JSON.parse(JSON.stringify(manifest)), manifestJson);
  sheets.forEach((s, i) => { const p = decodePng(fs.readFileSync(new URL(`sheet-${i}.png`, DIR))); assert.equal(p.w, s.w); assert.equal(p.h, s.h); assert.ok(Buffer.from(p.data).equals(Buffer.from(s.data)), `sheet ${i}`); });
});

test('the walk renderer imports the sprite path, and the Blender script is valid Python', () => {
  assert.match(fs.readFileSync(new URL('../src/walk/render.js', import.meta.url), 'utf8'), /spriteSetOf/);
  const py = spawnSync('python3', ['-c', 'import ast,sys; ast.parse(open(sys.argv[1]).read())', fileURLToPath(new URL('../tools/blender/render_sprites.py', import.meta.url))]); // (fileURLToPath, not .pathname: the Windows drive path)
  if (py.error) return; // (no python here)
  assert.equal(py.status, 0, String(py.stderr));
});
