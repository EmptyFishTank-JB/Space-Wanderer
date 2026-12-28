// The owner, 2026-12-26: "Leave the Mavis fauna alone for now." Mavis 1102's creatures (the Aero-glint, the Vesper Ray, the Keelhook, the Knockbell)
// are pinned as main draws and moves them: their source files byte for byte, their meshes at every frame of their animations, and where a seeded
// population puts them round each aerostat at three times. A change to any of them fails here; if the owner asks for one, change the pins with it.
// (New Mavis models live only as a preview outside the game: assets/fauna/mavis-preview/, docs/fauna/README.md.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene } from '../src/flight/world3d.js';
import { aerostatsOf } from '../src/flight/aerostat.js';
import { faunaMesh, faunaNear, faunaPop, faunaStep, faunaRng, FLAP_FRAMES } from '../src/flight/fauna.js';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const round = (k, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);

/** The files that make Mavis's creatures, with the SHA-256 main had (2026-12-26, 72f6998). */
const FILES = {
  'src/flight/fauna.js': null, 'src/flight/fauna/shape.js': null, 'src/flight/fauna/glint.js': null, 'src/flight/fauna/vesper.js': null, 'src/flight/fauna/keelhook.js': null,
  'src/flight/fauna/manta.js': null, 'src/flight/fauna/driftbell.js': null, 'src/flight/fauna/veilbell.js': null, 'src/flight/fauna/hookbeetle.js': null,
  'src/flight/fauna/archive/knockbell-procedural.js': null, 'src/fauna/knockbell-motion.js': null, 'src/fauna/knockbell-pose.js': null, 'src/fauna/data/knockbell.js': null,
  'assets/fauna/knockbell/geometry.json': null, 'assets/fauna/knockbell/geometry-lod1.json': null, 'assets/fauna/knockbell/materials.json': null, 'src/flight/gpu-skin.js': null,
};
const PINS = {
  'src/flight/fauna.js': 'ef3962627cb01f95151b7c4dd75bd6e0e6db3135f7350696072e41b8a00bb652', // (owner 2026-12-28: fauna spawn more often, ROAM/SPAWN, and ride the wind, SWAY)
  'src/flight/fauna/shape.js': 'b6b69ef00146f4d53aca2743400e01fbc3a011f5a4f54fd48d2a516ff568895e',
  'src/flight/fauna/glint.js': 'bcf70dfe63713e0eb9ff7d895d1c88facfc60e5695939c334883642a7a8adf71',
  'src/flight/fauna/vesper.js': '89c7cdb61f522b079c8de0703594ef93a6a9b36130bd01182196c3aa159dd7d6',
  'src/flight/fauna/keelhook.js': 'a993b7e13b99720d6ceee23e786129e24495e684ca8924853b4c6d3d02954f17',
  'src/flight/fauna/manta.js': 'ecc0b3ac3a5491bf10aed1bd1ee9c5c2ffc7dcae4bb5a6d54e3f60b3065e27c4',
  'src/flight/fauna/driftbell.js': '4ad1f2359bf8d388e2a28f88b91d6c1f8719b1e2214f4c1a935159678d64c659',
  'src/flight/fauna/veilbell.js': '7d211831e10b18966f782b73fc8ada72bece0cae16a9100ee3dcf03e1b50a658',
  'src/flight/fauna/hookbeetle.js': 'b643c81a7b2bcb9b876be4159cae2927b5da25ad2e4cca54ec6adc76ece7271e',
  'src/flight/fauna/archive/knockbell-procedural.js': '07154a3cd36a98c3e2a283853f5d5c040dcc0eff5061fc2082c8a2add49fdfeb',
  'src/fauna/knockbell-motion.js': 'c0e22ae8885635a6163deb8a2e7cbfd253b15459d7e1051167ed66b863d0bcea',
  'src/fauna/knockbell-pose.js': 'dacfddbe3659c26cc008b40fa1d82d541f4d47247663e384b9fcfe2dd9608763',
  'src/fauna/data/knockbell.js': '183eb42ecbdb301c5c6270560e2b5ff63c19083cad1e57c0cffb25db08b08a36',
  'assets/fauna/knockbell/geometry.json': '07a2fe06bf6fd59099b20ac3d9ceb8a032f952a461ace3a530993e8385993123',
  'assets/fauna/knockbell/geometry-lod1.json': '5c037e5702c82176d37e52e1a7daecdfdb49526208b3a9a56c244df32724b2a1',
  'assets/fauna/knockbell/materials.json': 'd791e313302d414b1713826a70e579d3846878bc8beecf81893f8faea9b70550',
  'src/flight/gpu-skin.js': '81a556361d4bfe0cba434dfd6a47801e50099caccf94868d3ea6034733e212f8',
};
for (const k of Object.keys(FILES)) FILES[k] = PINS[k];
const MESHES = '75d4f433707a937e1a13ab5116cf06c017594660ae43d0415ee627cec5eaf9b6', MOTION = '1d3b46547a88dc4d3b8cde111dd734a78d8fd9a3736a6f837fd31c117b21c5ae'; // (owner 2026-12-28: more roaming groups, all riding the wind, so the population differs; meshes unchanged)

test('Mavis fauna: every source file as main had it', () => {
  for (const [f, want] of Object.entries(FILES)) assert.equal(sha(fs.readFileSync(new URL(`../${f}`, import.meta.url))), want, `${f} changed: the Mavis fauna is to be left alone (owner, 2026-12-26)`);
});

test('Mavis fauna: every kind\'s mesh at every frame of its animation, as main draws it', () => {
  const h = crypto.createHash('sha256');
  for (const sp of ['glint', 'glintAdult', 'vesper', 'keelhook', 'knockbell']) for (let f = 0; f < FLAP_FRAMES; f++) h.update(JSON.stringify(faunaMesh(sp, f), round));
  assert.equal(h.digest('hex'), MESHES);
});

test('Mavis fauna: a seeded population round each aerostat, at three times, where main puts it', () => {
  const at = mavisAt(MW1_SEED, data.space), sc = systemScene(MW1_SEED, at.systemId, data.space, 0), mavis = aerostatsOf(sc)[0].body, h = crypto.createHash('sha256');
  for (const sp of aerostatsOf(sc)) for (const t of [0, 30, 412.5]) { const pop = faunaPop(faunaRng(5)); faunaStep(pop, sc, mavis, sp.P, t, t); h.update(JSON.stringify(faunaNear(sc, mavis, sp.P, t, 3, t, pop), round)); }
  assert.equal(h.digest('hex'), MOTION);
});
