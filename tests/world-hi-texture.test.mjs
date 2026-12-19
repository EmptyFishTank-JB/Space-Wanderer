// The fine map of a plate world on the card (celestial.js plateHiGen, gpu-ocean-glsl.js hiWorld, gpu-worlds-glsl.js): the shader
// text and units, the flag the worlds' pass packs for it, the colors it holds, and the memory a world's maps take.
import test from 'node:test';
import assert from 'node:assert/strict';
import { OCEAN_FS } from '../src/flight/gpu-ocean-glsl.js';
import { SAMPLERS as OCEAN_SAMPLERS } from '../src/flight/gpu-ocean-draw.js';
import { WORLDS_FS } from '../src/flight/gpu-worlds-glsl.js';
import { SAMPLERS as WORLDS_SAMPLERS } from '../src/flight/gpu-worlds-draw.js';
import { packRun, FLAG, KIND, hiEntryOf, RUN_FLOATS, ENTRY } from '../src/flight/gpu-worlds.js';
import { terrainJob, terrainFor, startRivers, settleRivers } from '../src/flight/terrain.js';
import { bodyTexture, textureJob, hiTextureJob, textureBytes, HI_W, HI_H, HI_SEA, HI_K } from '../src/render/celestial.js';

const sim = (id, type) => ({ id, type, kind: 'planet', radiusKm: type === 'earth_like' ? 6371 : 4000, atmosphere: 'thick', tempK: 288 });
const drive = (g) => { let r; while (!(r = g.next()).done); return r.value; };

test('the ocean shader reads the fine map: a sampler on its own unit, the height code the map holds, the water depth from it', () => {
  assert.ok(OCEAN_FS.includes('uniform sampler2D uHi;') && OCEAN_FS.includes('uniform vec4 uHiK;'));
  assert.equal(OCEAN_SAMPLERS.uHi, 8);
  assert.equal(new Set(Object.values(OCEAN_SAMPLERS)).size, Object.keys(OCEAN_SAMPLERS).length, 'a unit each');
  assert.ok(OCEAN_FS.includes(`(textureLod(uHi, st, 0.0).a * 255.0 - ${HI_SEA}.0) / ${HI_K}.0`) || OCEAN_FS.includes(`- ${HI_SEA}.0) / ${HI_K}.0`), "the code's level and scale are the map's");
  assert.ok(OCEAN_FS.includes(`const float HIWF = ${HI_W}.0, HIHF = ${HI_H}.0;`));
  assert.ok(/float HID = -1\.0;/.test(OCEAN_FS) && OCEAN_FS.includes('if (HID >= 0.0) dm = min(dm, HID);'), 'the shore shoals by the fine heights');
  assert.ok(!/\bdiscard\b/.test(OCEAN_FS));
  assert.ok(!/\btexture\(uHi/.test(OCEAN_FS), 'explicit levels only: the pass branches per pixel, where implicit derivatives are not defined');
});

test('the worlds pass has the fine map for one world of a run, flagged', () => {
  assert.equal(FLAG.HI, 64); assert.ok(WORLDS_FS.includes('const int HI = 64;') && WORLDS_FS.includes('uniform sampler2D uHi;'));
  assert.equal(WORLDS_SAMPLERS.uHi, 4);
  assert.ok(!/\btexture\(uHi/.test(WORLDS_FS));
  const tex = (hi) => ({ data: new Uint8ClampedArray(3), clouds: null, glow: null, hi });
  const S = (hi) => ({ kind: 'disc', rad: 6371, ocf: 3, ocr: 0, ocu: 0, c2: 8, T0: [1, 0, 0], T1: [0, 1, 0], T2: [0, 0, 1], Ld: [1, 0, 0], tt: 0, cloudOff: 0, CC: [200, 200, 200], seedD: 7, prad: 90, tex: tex(hi), detail: true });
  const hi = { w: HI_W, h: HI_H, rgba: new Uint8Array(4) };
  const run = { entries: [{ kind: KIND.DISC_PLANET, S: S(null), box: [0, 0, 9, 9] }, { kind: KIND.DISC_PLANET, S: S(hi), box: [0, 0, 9, 9] }, { kind: KIND.DISC_PLANET, S: S(hi), box: [0, 0, 9, 9] }] };
  assert.equal(hiEntryOf(run), run.entries[1], 'the first world with one');
  const out = packRun(run, { W: 320, H: 180, FOCAL: 200, cam: { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] } }, [0, 1, 2], new Float64Array(RUN_FLOATS));
  const flags = (i) => out[4 + i * ENTRY * 4 + 1];
  assert.equal(flags(0) & FLAG.HI, 0); assert.equal(flags(1) & FLAG.HI, FLAG.HI); assert.equal(flags(2) & FLAG.HI, 0, 'one fine map a pass');
});

test('the fine map holds the world\'s colors: ocean under the sea\'s code, green land, no blue bleeding onto the shore', () => {
  const b = sim('h1', 'earth_like');
  drive(terrainJob(b, 'hiSys')); const P = terrainFor(b, 'hiSys'); startRivers(P); drive(P.rivJob); settleRivers(P);
  drive(textureJob(b, 'hiSys'));
  const t = bodyTexture(b, 'hiSys'), hi = drive(hiTextureJob(b, 'hiSys'));
  let sea = 0, land = 0, seaBlue = 0, landBlue = 0, shoreBlue = 0, shore = 0;
  for (let j = 0; j < HI_H; j += 2) for (let i = 0; i < HI_W; i += 2) {
    const o = (j * HI_W + i) * 4, code = hi.rgba[o + 3], r = hi.rgba[o], g = hi.rgba[o + 1], bl = hi.rgba[o + 2], blue = bl > r * 1.25 && bl >= g * 0.95;
    if (code < HI_SEA - 60 && r + g + bl < 400) { sea++; // (not the polar sea ice: white)
      if (blue) seaBlue++; } else if (code < HI_SEA) { /* (the shore's water: land color run out under it) */ } else { land++; if (blue) landBlue++; if (code < HI_SEA + 12) { shore++; if (blue) shoreBlue++; } }
  }
  assert.ok(sea > 0.3 * (sea + land) && land > 0.15 * (sea + land), `${sea} deep sea texels, ${land} land`);
  assert.ok(seaBlue / sea > 0.95, `the deep sea is blue (${seaBlue} of ${sea})`);
  assert.ok(landBlue / land < 0.08, `${landBlue} blue land texels (rivers, lakes' shores)`);
  assert.ok(shore > 50 && shoreBlue / shore < 0.25, `the shore's land texels are land-colored (${shoreBlue} of ${shore} blue)`);
});

test('memory: a plate world\'s maps stay well under 16 MB, and a barren world\'s fine map has no sea code', () => {
  const b = sim('h2', 'earth_like'), r = sim('h3', 'rocky');
  for (const w of [b, r]) { drive(terrainJob(w, 'memSys')); const P = terrainFor(w, 'memSys'); if (P.living) { startRivers(P); drive(P.rivJob); settleRivers(P); } drive(textureJob(w, 'memSys')); drive(hiTextureJob(w, 'memSys')); }
  for (const w of [b, r]) {
    const cpu = textureBytes(w, 'memSys'), card = (384 * 192 * 4 * 3 + 384 * 192 * 4) + HI_W * HI_H * 4 * (4 / 3); // (face, aux, depth on the card, plus the fine map with its mips)
    assert.ok(cpu < 4 * 1048576, `${w.id}: ${(cpu / 1048576).toFixed(2)} MB on the processor`);
    assert.ok(cpu + card < 16 * 1048576, `${w.id}: ${((cpu + card) / 1048576).toFixed(2)} MB with the card's copy`);
  }
  const hi = bodyTexture(r, 'memSys').hi;
  assert.ok(hi && hi.rgba[3] === 255 && hi.rgba[(HI_W * 200 + 300) * 4 + 3] === 255, 'no sea on a barren world: the code stays 255');
});
