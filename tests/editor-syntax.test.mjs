// The editor page's own modules (src/editor/ui/) need a browser to run, so the other tests never load them: a slip
// there (a stray quote in a string) stops the page from loading while every test passes. Each is checked here as
// Node parses it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

test('every module of the editor page parses', () => {
  const dir = new URL('../src/editor/ui/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
  assert.ok(files.length > 5);
  for (const f of files) {
    try { execFileSync(process.execPath, ['--check', new URL(f, dir).pathname], { stdio: 'pipe' }); }
    catch (e) { assert.fail(`${f}: ${String(e.stderr).split('\n').slice(0, 5).join(' ')}`); }
  }
});
