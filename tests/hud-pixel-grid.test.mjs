// The one HUD pixel grid (docs/hud/pixel-grid/README.md): the steps UI SIZE offers at each render scale and what a new
// player gets, the layer's size in texels, every rectangle of every HUD style on whole texels (and no canvas paths),
// the finer font keeping the 4 x 5 cell, strokes a texel thick, the dithered ramps, and the HUD's elements drawing in
// their own boxes wherever they are put.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft } from '../src/flight/craft.js';
import * as UI from '../src/render/ui.js';
import { rect, textWidth, pixelEllipse, WIDE_GLYPHS } from '../src/render/gfx.js';
import { gridContext, text, glyphTexels, fontAt, fineAt } from '../src/flight/hudfont.js';
import { polyFill, dithered } from '../src/flight/hudgrid.js';
import { element, drawElement, elementCanvas, MARGIN } from '../src/flight/hudelements.js';
import { STYLES, drawHudAny } from '../src/flight/hudstyles/index.js';

/** A 2D context that keeps its fills in texels (through its transform), and refuses anything soft. */
function recorder() {
  const rects = [], images = [], soft = [];
  let T = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const stack = [];
  const g = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: true, canvas: {},
    save() { stack.push({ ...T }); }, restore() { T = stack.pop() || T; },
    setTransform(a, b, c, d, e, f) { T = { a, b, c, d, e, f }; }, resetTransform() { this.setTransform(1, 0, 0, 1, 0, 0); }, getTransform: () => ({ ...T }),
    translate(x, y) { T = { ...T, e: T.e + x * T.a, f: T.f + y * T.d }; }, scale(x, y) { T = { ...T, a: T.a * x, d: T.d * y }; }, rotate() { soft.push('rotate'); }, transform() { soft.push('transform'); },
    fillRect(x, y, w, h) { rects.push({ x: x * T.a + T.e, y: y * T.d + T.f, w: w * T.a, h: h * T.d, c: this.fillStyle }); },
    drawImage(img, x, y, w = img.width, h = img.height) { images.push({ x: x * T.a + T.e, y: y * T.d + T.f, w: w * T.a, h: h * T.d }); },
    putImageData() {},
  };
  for (const k of ['beginPath', 'arc', 'ellipse', 'lineTo', 'moveTo', 'fill', 'stroke', 'clip', 'createLinearGradient', 'createRadialGradient']) g[k] = () => { soft.push(k); return { addColorStop() {} }; };
  return { g, rects, images, soft };
}
const whole = (v) => Math.abs(v - Math.round(v)) < 1e-6;
const onGrid = (r) => whole(r.x) && whole(r.y) && whole(r.x + r.w) && whole(r.y + r.h);
globalThis.OffscreenCanvas ??= class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return { putImageData() {} }; } };
globalThis.ImageData ??= class { constructor(d, w, h) { this.data = d; this.width = w; this.height = h; } };
const restore = () => { UI.setHudStyle('classic'); UI.setUiSize(UI.UI_DEFAULT); UI.layoutUi(320, 180, 1, 1); };

test('UI SIZE steps with the render scale: FINE at 1x, a new player at 100% at 1x and on the finer font from 1.5x', () => {
  assert.deepEqual(UI.hudSteps(1, 6), [0.5, 1]);
  assert.deepEqual(UI.hudSteps(1.5, 6), [1, 1.5]);
  assert.deepEqual(UI.hudSteps(2, 6), [1, 1.5, 2]);
  assert.deepEqual(UI.hudSteps(3, 6), [1, 1.5, 2, 2.5, 3]);
  assert.deepEqual(UI.hudSteps(1, 1), [1], 'a screen with a pixel a picture pixel has no FINE');
  for (const [rs, k] of [[1, 1], [1.5, 1.5], [2, 1.5], [2.5, 2], [3, 2]]) assert.equal(UI.pickK(rs, UI.UI_DEFAULT, false, 6), k, `new at ${rs}x`);
  assert.equal(UI.pickK(1, 0.7, true, 6), 0.5, 'a saved 70% takes FINE at 1x');
  assert.equal(UI.pickK(1, 1, true, 6), 1);
  assert.equal(UI.pickK(2, 0.5, true, 6), 1);
});

test('the layer is the picture\'s own texels: UK and K give the render scale, the panels fit, FINE twice as fine', () => {
  try {
    for (const [w, h] of [[1280, 720], [1920, 1080], [1366, 768], [3840, 2160]]) for (const rs of [1, 1.5, 2, 2.5, 3]) for (const pw of [320, 420]) for (const size of [0.3, 0.5, 0.7, 1]) {
      const s = Math.min(w / pw, h / 180), used = Math.min(rs, s);
      UI.setUiSize(size); UI.layoutUi(Math.round(pw * s), Math.round(180 * s), s, used);
      const fine = UI.uiStep() === 0.5, g = fine ? used * 2 : used, tag = `${w}x${h} rs ${rs} w ${pw} size ${size}`;
      assert.equal(UI.LW, Math.round((Math.round(pw * s) / s) * g), tag); assert.equal(UI.LH, Math.round((Math.round(180 * s) / s) * g), tag);
      assert.ok(Math.abs(UI.UK * UI.K - g) < 1e-9, `${tag}: a picture pixel is the grid's texels`);
      assert.ok(fine ? UI.K === 1 : UI.HUD_KS.includes(UI.K) && UI.K <= used + 1e-9, tag);
      assert.ok(UI.UW >= 320 && UI.UH >= 180, `${tag}: ${UI.UW}x${UI.UH}`);
    }
    UI.setUiSize(1); UI.layoutUi(1920, 1080, 6, 2);
    assert.deepEqual([UI.K, UI.UW, UI.UH], [2, 320, 180]);
    UI.stepUiSize(-1); assert.deepEqual([UI.K, UI.UW, UI.UH], [1.5, 426, 240]);
    UI.stepUiSize(-1); assert.equal(UI.K, 1); UI.stepUiSize(-1); assert.equal(UI.K, 1, 'no further');
  } finally { restore(); }
});

test('the finer font keeps the 4 x 5 cell at every scale, and a button\'s glyph is in even blocks', () => {
  for (const k of UI.HUD_KS) {
    const { g, rects } = recorder(); gridContext(g, k);
    const s = 'THE QUICK BROWN FOX JUMPS OVER 0123456789';
    text(g, s, 10, 10, [255, 255, 255]);
    assert.ok(rects.every(onGrid), `${k}: whole texels`);
    if (!fineAt(k)) continue;
    assert.equal(fontAt(k).adv, 4 * k, `${k}: a glyph's advance is 4 units`);
    for (const ch of s) assert.ok(glyphTexels(ch, k).every(([x, y]) => x < fontAt(k).w && y < fontAt(k).h), `${k}: ${ch} in its cell`);
    assert.ok(fontAt(k).h <= 5 * k + 1e-9);
    for (const ch of Object.keys(WIDE_GLYPHS)) {
      const r = recorder(); gridContext(r.g, k);
      const end = text(r.g, ch, 10, 10, [255, 255, 255]);
      assert.equal(end - 10, textWidth(ch) + 1, `${k}: as wide as textWidth says`);
      assert.equal(new Set(r.rects.map((q) => `${q.w}x${q.h}`)).size, 1, `${k}: every block alike`);
      assert.ok(onGrid(r.rects[0]));
    }
  }
});

test('one-unit strokes and ellipses are a texel thick where the grid is finer; short steps and dots stay whole', () => {
  const { g, rects } = recorder(); gridContext(g, 2); g.hair = 2;
  rect(g, [1, 2, 3], 4, 4, 10, 1); rect(g, [1, 2, 3], 4, 4, 1, 10); rect(g, [1, 2, 3], 4, 4, 2, 1);
  assert.deepEqual(rects.map((r) => [r.w, r.h]), [[20, 1], [1, 20], [4, 2]]);
  rects.length = 0; pixelEllipse(g, [1, 2, 3], 50, 50, 20, 10);
  assert.ok(rects.reduce((n, r) => n + r.w * r.h, 0) > 60 && rects.every((r) => r.h === 1 && onGrid(r))); // (edited 2026-12-28, docs/deep-giant-perf/: the outline's pixels in a row now go as one run a texel tall, the same texels; was every rect 1 x 1)
});

test('polygons fill in whole texels, and the ramps go through the ordered dither', () => {
  const { g, rects, soft } = recorder(); gridContext(g, 1.5);
  polyFill(g, [255, 0, 0], [[10, 10], [20, 12], [12, 22]]);
  assert.ok(rects.length > 10 && rects.every(onGrid));
  assert.equal(soft.length, 0);
  // a half step of alpha: some texels of the 4 x 4 pattern take the step below, the rest the step above
  const got = new Set();
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) got.add(dithered([10, 6, 2, 1 / 32], i, j)[3]);
  assert.deepEqual([...got].sort(), [0, 1 / 16]);
});

const sc = (() => { const s = fresh('hud-pixel-grid'); return systemScene(s.space.galaxySeed, s.space.systemId, data.space, 2e6); })();
function opts(kind, over = {}) {
  const c = makeCraft('ship', v3.add(sc.station ? sc.station.c : [0, 0, 0], [5, 0, 0]), [1, 0, 0], [0, 0, 1]);
  c.fr = { kind: 'star' }; c.pips = [4, 2, 6]; c.v = [0.05, 0, 0]; c.throttle = 0.4; c.hardpoints = true; c.lights = true; c.gear = true; c.cap = 0.5;
  if (kind === 'cruise') { c.mode = 'gravity'; c.sc = 40; c.scLim = 80; }
  if (kind === 'combat') { c.shield = 0.3; c.hull = 0.5; c.heat = 0.8; }
  return {
    scene: sc, craft: c, cam: { p: c.p, f: c.f, r: c.r, u: c.u }, nose: c, t: 1, craftWorld: c.p, radarK: 1, marks: [], prompts: ['B REQUEST DOCKING'], kit: 'HS 2  CH 3',
    blips: kind === 'combat' ? [{ p: v3.add(c.p, [-1, 0.5, 0]), kind: 'ship', hostile: true, f: [1, 0, 0] }] : [],
    comms: [{ who: 'port', text: 'you are cleared inbound, pad four', age: 2 }], target: { name: 'Korolev Port', kind: 'station', kindLabel: 'Drum station', p: v3.add(c.p, [20, 3, 0]) },
    hardpoints: 'DEPLOYED', fireGroup: 'A', help: null, toast: 'SHIELDS AT 30%', ...over,
  };
}

test('every HUD style, calm, cruise and combat, at every step: every rectangle on whole texels, no canvas paths or gradients', () => {
  try {
    for (const rs of [1, 1.5, 2, 3]) for (const k of UI.hudSteps(rs, 6)) for (const st of ['classic', ...Object.keys(STYLES)]) for (const kind of ['calm', 'cruise', 'combat']) {
      UI.setUiSize(k / rs); UI.layoutUi(1920, 1080, 6, rs); UI.setHudStyle(st);
      const { g, rects, images, soft } = recorder();
      gridContext(g, UI.K);
      assert.equal(drawHudAny(g, opts(kind)), st);
      const tag = `${st} ${kind} rs ${rs} k ${k}`, off = rects.find((r) => !onGrid(r)) || images.find((r) => !onGrid(r));
      assert.ok(rects.length > 100, tag);
      assert.ok(!off, `${tag}: ${JSON.stringify(off)}`);
      assert.deepEqual(soft, [], tag);
      assert.equal(g.hair, 0, `${tag}: the thin strokes are the HUD's own`);
    }
  } finally { restore(); }
});

test('the classic HUD\'s instruments are elements: each draws in its own box, and the same wherever it is put', () => {
  try {
    UI.setUiSize(1); UI.layoutUi(1920, 1080, 6, 2);
    const got = [], { g } = recorder(); gridContext(g, UI.K);
    drawHudAny(g, opts('combat', { hudSink: (ctx, el) => got.push(el) }));
    const ids = got.map((e) => e.id);
    for (const id of ['mode', 'flags', 'band', 'radar', 'speed', 'power', 'ship', 'status', 'heat', 'compass', 'target', 'msgpanel']) assert.ok(ids.includes(id), `${id}: ${ids}`); // (the comms, prompts, message and banner moved into one element, the message panel: src/flight/msgpanel.js)
    for (const el of got.filter((e) => e.id !== 'banner')) {
      const at = recorder(); gridContext(at.g, 2); at.g.hair = 2; drawElement(at.g, el);
      const own = recorder();
      elementCanvas(el, 2, (w, h) => ({ width: w, height: h, getContext: () => own.g }));
      const dx = (el.x - MARGIN) * 2, dy = (el.y - MARGIN) * 2;
      assert.ok(own.rects.length + own.images.length > 0, el.id);
      assert.equal(own.rects.length, at.rects.length, el.id);
      own.rects.forEach((r, i) => { const s = at.rects[i]; assert.ok(Math.abs(r.x + dx - s.x) <= 1 && Math.abs(r.y + dy - s.y) <= 1 && Math.abs(r.w - s.w) <= 1, `${el.id}: moved whole ${JSON.stringify([r, s])}`); });
      for (const r of [...own.rects, ...own.images]) assert.ok(r.x >= -1 && r.y >= -1 && r.x + r.w <= (el.w + MARGIN * 2) * 2 + 1 && r.y + r.h <= (el.h + MARGIN * 2) * 2 + 1, `${el.id}: in its box ${JSON.stringify(r)} of ${el.w}x${el.h}`);
    }
  } finally { restore(); }
});

test('an element is a box and a function of where the box is', () => {
  const seen = [];
  drawElement({}, element('x', 3, 4, 5, 6, (ctx, x, y) => seen.push(x, y)));
  assert.deepEqual(seen, [3, 4]);
});
