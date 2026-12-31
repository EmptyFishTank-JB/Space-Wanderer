// The gravity-cruise meter says GC (2026-12-31, the owner: "The SC meter needs to be updated as it still says SC instead of GC"): the altitude tape's line
// where the drive engages (hud.js gauge), the VISOR style's readout (hudstyles/visor.js) and the touch button (flytouch.js) name it GC; nothing on screen says
// SC or supercruise any more (the shield cells' "SC n" is another thing and stays). The code's names and the saves' keys are unchanged (ship.drive, sconly,
// mode 'gravity': persist/rename-drives.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { gauge } from '../src/flight/hud.js';

/** A context that takes every call and keeps the strings drawn (the finer font's path: gfx.js text hands each string to ctx.fine). */
function textCtx() {
  const said = [];
  const o = { k: 2, fine: (_c, s) => { said.push(String(s)); }, said };
  return new Proxy(o, { get(t, k) { if (k in t) return t[k]; if (k === 'measureText') return () => ({ width: 1 }); return () => {}; }, set(t, k, v) { t[k] = v; return true; } });
}

test('the altitude tape names the gravity-cruise line GC (a star\'s drop line and a glide\'s end keep theirs)', () => {
  const draw = (g) => { const c = textCtx(); gauge(c, g); return c.said; };
  const body = { R: 29113, kind: 'planet' };
  const said = draw({ min: 120, alt: 400, body });
  assert.ok(said.includes('GC'), said.join('|'));
  assert.ok(!said.includes('SC'), said.join('|'));
  assert.ok(draw({ min: 120, alt: 400, body, star: true }).includes('DROP'));
  assert.ok(draw({ min: 120, alt: 400, body, glideEnd: 5 }).includes('END'));
});

test('nothing on screen says SC or supercruise for the drive', () => {
  const root = new URL('..', import.meta.url).pathname, files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } };
  walk(path.join(root, 'src'));
  const bad = [];
  for (const f of files) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line) || line.length > 4000 || !/SC|cruise/i.test(line)) return; // (comments; the packed models' data lines; lines without the words)
      // (a string that shows "SC" as a word, alone or before a space, or supercruise; the shield cells' `SC ${n}` is another thing)
      for (const m of line.matchAll(/(['"`])((?:(?!\1).)*)\1/g)) { const s = m[2]; if ((/(^|[^A-Za-z.$])SC(\s|$)/.test(s) && !/SC \$\{/.test(s)) || /super ?cruise/i.test(s)) bad.push(`${path.relative(root, f)}:${i + 1}: ${s.slice(0, 60)}`); }
    });
  }
  assert.deepEqual(bad, []);
});
