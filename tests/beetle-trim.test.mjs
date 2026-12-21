// The Trailglass Beetle's trim renders whole (docs/vehicles/beetle/trim-fix/): the importer keeps a face under the area threshold when one of its edges is long (a thin strip is a
// line on screen), so the dash's top trim has no gaps. Read from the export itself, against the packed levels.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KEEP_AREA, KEEP_EDGE, keepFace, longestEdge } from '../tools/beetle-import.mjs';
import { MANIFEST } from '../src/vehicles/data/trailglass-beetle.js';

const file = 'assets/vehicles/trailglass-beetle/geometry.json';
test('keepFace: a thin long strip is kept, a small bolt is not, glass tiles stay out', () => {
  assert.ok(KEEP_EDGE >= 0.01 && KEEP_EDGE <= 0.02);
  assert.equal(keepFace('outside', 1e-5, 0.001, false), true, 'by default every face is kept (the owner\'s decision: the card draws the model whole)');
  assert.equal(keepFace('outside', 1e-5, 0.001, false, true), false, 'a thinning path drops a sub-pixel face');
  assert.equal(keepFace('outside', 1e-5, 0.5, false, true), true, 'a 50 cm strip with no area');
  assert.equal(keepFace('inside', 1e-5, KEEP_EDGE, false, true), true, 'an edge exactly at the threshold');
  assert.equal(keepFace('outside', 1e-5, 0.005, false, true), false, 'a 5 mm bolt face');
  assert.equal(keepFace('outside', KEEP_AREA.outside, 0.001, false, true), true, 'big enough by area');
  assert.equal(keepFace('outside', 1e-5, 0.08, true, true), false, 'a glass tile');
});
test('the packed levels hold every face of the export, the dash trim among them', { skip: !fs.existsSync(file) }, () => {
  const g = JSON.parse(fs.readFileSync(file, 'utf8')), V = g.vertices, S = g.scale;
  const glass = new Set(MANIFEST.materials.filter((m) => m.kind === 'glass').map((m) => m.name));
  const near = MANIFEST.levels.find((l) => l.name === 'near'), have = new Map(near.parts.map((p) => [p.name, p.nf + p.ns]));
  // the trim: the shell and the window frames' faces that were under the area threshold and over the edge (the strips that were left out)
  let strips = 0;
  for (const name of ['shell', 'window_frames']) {
    const p = g.parts.find((q) => q.name === name);
    let kept = 0;
    for (const f of [...p.faces, ...(p.sheets || [])]) {
      if (glass.has(g.materials[f[0]])) continue;
      if (longestEdge(V, S, f) >= KEEP_EDGE) kept++;
    }
    assert.ok(have.get(name) >= kept, `${name}: ${have.get(name)} faces packed, ${kept} have a long edge`);
    strips += kept;
  }
  const total = (name) => g.parts.filter((q) => (name === 'near' ? ['outside', 'wheels', 'springs', 'hooks'] : ['inside', 'frit']).includes(q.group)).reduce((n, q) => n + q.faces.length + (q.sheets || []).length, 0);
  assert.equal(near.nface, total('near'), 'the near level is the whole export');
  assert.equal(MANIFEST.levels.find((l) => l.name === 'inside').nface, total('inside'), 'the inside is whole too');
  assert.ok(strips > 1000, `the trim parts have many long-edged faces: ${strips}`);
  // a long-edged, tiny-area face of the shell, in particular, is in the level: its part holds more than the area rule alone gave
  const area = (f) => { const P = (i) => [V[f[i] * 3] / S, V[f[i] * 3 + 1] / S, V[f[i] * 3 + 2] / S], o = P(1); let x = 0, y = 0, z = 0; for (let i = 2; i < f.length - 1; i++) { const a = P(i), b = P(i + 1), u = [a[0] - o[0], a[1] - o[1], a[2] - o[2]], w = [b[0] - o[0], b[1] - o[1], b[2] - o[2]]; x += u[1] * w[2] - u[2] * w[1]; y += u[2] * w[0] - u[0] * w[2]; z += u[0] * w[1] - u[1] * w[0]; } return Math.hypot(x, y, z) / 2; };
  const shell = g.parts.find((q) => q.name === 'shell'), byArea = shell.faces.filter((f) => area(f) >= KEEP_AREA.outside).length;
  assert.ok(have.get('shell') > byArea, `shell: ${have.get('shell')} faces, ${byArea} by area alone`);
});
