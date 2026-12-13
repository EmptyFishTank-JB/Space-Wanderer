// Every browser module parses (node --check as an ES module). The test suite imports only part of the game, so a
// SyntaxError in a file the tests never load (pilot.js, a dev page's script) would otherwise reach the player as a game
// that does not start: a duplicate import name did exactly that once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';

const files = execFileSync('git', ['ls-files', 'src/*.js', 'src/**/*.js', 'dev/*.js', 'editor/*.js', 'sw.js'], { encoding: 'utf8' }).split('\n').filter(Boolean);

test('every browser module parses as an ES module', () => {
  assert.ok(files.length > 100);
  const bad = [];
  for (const f of files) {
    const r = spawnSync(process.execPath, ['--experimental-default-type=module', '--check', f], { encoding: 'utf8' });
    if (r.status !== 0) bad.push(`${f}: ${(r.stderr || '').split('\n').find((l) => /Error/.test(l)) || 'failed'}`);
  }
  assert.deepEqual(bad, []);
});
