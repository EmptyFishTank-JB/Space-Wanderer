// The graphics settings (src/render/graphics.js): the presets set what they say and are recognized again, any other
// mix reads as CUSTOM, a value a row doesn't take is refused, the settings are kept under one key (the render scale
// and the film look under the keys they always had), and AUTO's dynamic resolution steps the right way.
import test from 'node:test';
import assert from 'node:assert/strict';

// a browser's storage, before the modules load (they read it once, as they load)
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const G = await import('../src/render/graphics.js');
const UI = await import('../src/render/ui.js');
const F = await import('../src/render/film.js');

const STYLE = ['upscale', 'sharpen', 'motionBlur', 'grain', 'fringes', 'corners', 'fpsCap']; // (FILM LOOK split into three settings)

test('every row takes values it can name, and every preset sets only rows that take its values', () => {
  for (const r of G.GFX) {
    assert.equal(r.values.length, r.names.length, r.id);
    assert.ok(r.label && r.note, r.id);
    assert.equal(new Set(r.values).size, r.values.length, `${r.id}: no value twice`);
  }
  assert.deepEqual(G.PRESET_NAMES, ['LOW', 'MEDIUM', 'HIGH', 'ULTRA']);
  for (const [name, p] of Object.entries(G.PRESETS)) {
    for (const [id, v] of Object.entries(p)) {
      const row = G.GFX.find((r) => r.id === id);
      assert.ok(row, `${name}: ${id} is a setting`);
      assert.ok(row.values.includes(v), `${name}: ${id} = ${v} is one of its values`);
      assert.ok(!STYLE.includes(id), `${name} leaves ${id}, a matter of taste, alone`);
    }
  }
  // each preset at least as costly as the one before it
  const scale = G.PRESET_NAMES.map((n) => G.PRESETS[n].renderScale);
  for (let i = 1; i < scale.length; i++) assert.ok(scale[i] >= scale[i - 1]);
});

test('a preset round-trips: applied, every setting it has is set, and the settings read back as that preset', () => {
  for (const name of G.PRESET_NAMES) {
    assert.equal(G.applyPreset(name), name);
    for (const [id, v] of Object.entries(G.PRESETS[name])) assert.equal(G.gfx(id), v, `${name}: ${id}`);
    assert.equal(G.presetOf(), name);
  }
  // and stepping goes round them in order
  G.applyPreset('LOW');
  assert.equal(G.stepPreset(1), 'MEDIUM');
  assert.equal(G.stepPreset(-1), 'LOW');
  assert.equal(G.stepPreset(-1), 'ULTRA');
});

test('any setting a preset sets, changed, makes it CUSTOM; the matters of taste never do', () => {
  G.applyPreset('HIGH');
  G.setGfx('upscale', 'smooth'); G.setGfx('sharpen', true); G.setGfx('motionBlur', 2); G.setGfx('grain', 2); G.setGfx('fpsCap', 30); // (grain: FILM LOOK split into three settings)
  assert.equal(G.presetOf(), 'HIGH', 'taste is not a preset matter');
  for (const id of Object.keys(G.PRESETS.HIGH)) {
    G.applyPreset('HIGH');
    G.stepGfx(id, 1);
    assert.equal(G.presetOf(), 'CUSTOM', `${id} changed`);
  }
  // from CUSTOM, stepping the preset lands on one
  assert.equal(G.stepPreset(1), 'LOW');
  assert.equal(G.presetOf({ ...G.gfxAll(), bloom: 2 }), 'CUSTOM');
  assert.equal(G.presetOf({ ...G.PRESETS.ULTRA }), 'ULTRA');
});

test('a value a row does not take is refused, and the setting stays as it was', () => {
  G.applyPreset('MEDIUM');
  const before = G.gfxAll();
  assert.equal(G.setGfx('bloom', 7), before.bloom);
  assert.equal(G.setGfx('aa', 'dlss'), before.aa);
  assert.equal(G.setGfx('renderScale', 2.5), before.renderScale, 'AUTO may pick 2.5, but it is not a setting');
  assert.equal(G.setGfx('renderScale', '2'), before.renderScale, 'a number as text is not the number');
  assert.equal(G.setGfx('shadows', 'yes'), before.shadows);
  assert.equal(G.setGfx('grain', 3), before.grain); // (FILM LOOK split into three settings)
  assert.equal(G.setGfx('raytracing', true), undefined, 'no such setting');
  assert.equal(G.applyPreset('EPIC'), 'MEDIUM', 'no such preset: nothing changed');
  assert.deepEqual(G.gfxAll(), before);
});

test('kept under one key; the render scale and the film look under their own, as before', async () => {
  G.applyPreset('LOW');
  G.setGfx('renderScale', 2); G.setGfx('grain', 0); G.setGfx('bloom', 2); G.setGfx('upscale', 'sharp');
  assert.equal(UI.renderScale(), 2); assert.equal(store.get('space-wanderer.renderScale'), '2');
  assert.equal(F.filmPart('grain'), 0); assert.equal(store.get('space-wanderer.filmGrain'), '0'); // (each film part keeps its own key now)
  const kept = JSON.parse(store.get('space-wanderer.graphics'));
  assert.equal(kept.bloom, 2); assert.equal(kept.upscale, 'sharp'); assert.equal(kept.autoScale, false);
  assert.ok(!('renderScale' in kept) && !('grain' in kept), 'not kept twice'); // (grain: was 'film')
  // AUTO: kept as AUTO, the scale set before it left as it was (for when AUTO's turned off)
  assert.equal(G.setGfx('renderScale', 'auto'), 'auto');
  assert.equal(UI.renderScale(), 2);
  assert.equal(JSON.parse(store.get('space-wanderer.graphics')).autoScale, true);
  // the module loaded afresh (a new visit) reads them all back
  const G2 = await import('../src/render/graphics.js?visit=2');
  assert.equal(G2.gfx('bloom'), 2); assert.equal(G2.gfx('upscale'), 'sharp'); assert.equal(G2.gfx('renderScale'), 'auto');
  // what won't parse, or isn't a value a row takes, is the default
  store.set('space-wanderer.graphics', JSON.stringify({ bloom: 9, aa: 'ssaa', shadows: 'no' }));
  const G3 = await import('../src/render/graphics.js?visit=3');
  assert.equal(G3.gfx('bloom'), 0); assert.equal(G3.gfx('aa'), 'ssaa'); assert.equal(G3.gfx('shadows'), true);
  store.set('space-wanderer.graphics', '{not json');
  const G4 = await import('../src/render/graphics.js?visit=4');
  assert.equal(G4.gfx('aa'), 'off');
  G.setGfx('renderScale', 1); G.setGfx('grain', 1); // (was 'film')
});

test('the render scale and the film look are still set through their own modules, as before', () => {
  assert.deepEqual(UI.RENDER_SCALES, [1, 1.5, 2]); // (the scales past 2X disabled, owner 2026-12-22)
  assert.equal(UI.setRenderScale(2), 2); // (was 3, now disabled)
  assert.equal(G.gfx('renderScale') === 'auto' ? UI.renderScale() : G.gfx('renderScale'), 2); // (was 3)
  assert.equal(UI.setRenderScale(3), 2, 'refused'); // (3X is disabled now, like 5)
  UI.setRenderScale(1);
});

test('AUTO steps down when the frames run long, up when they run short, never past the screen', () => {
  assert.equal(G.autoScale(2, 16, 16.7), 1.5, 'over 90% of the time a frame may take: down');
  assert.equal(G.autoScale(2, 10, 16.7), 2, 'in between: stays');
  assert.equal(G.autoScale(2, 5, 16.7), 2.5, 'under 40%: up');
  assert.equal(G.autoScale(1, 40, 16.7), 1, 'never below 1');
  assert.equal(G.autoScale(3, 1, 16.7), 3, 'never above 3');
  assert.equal(G.autoScale(1.5, 1, 16.7, 1.6), 1.5, 'not past the screen\'s own pixels');
  assert.equal(G.autoScale(3, 1, 16.7, 2), 2, 'a screen too small for the scale held: down to what it can show');
  assert.equal(G.autoScale(2, 8, 33.3), 2.5, 'at 30 a second there is twice the time');
});
