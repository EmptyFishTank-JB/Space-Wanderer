// The desktop build loads the game again when its page's process dies (electron/backend.js pageGoneAction, electron/main.js; docs/crash-memory/README.md),
// once in two minutes, and the game says why (src/main.js reads ?pagecrash=).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const B = createRequire(import.meta.url)('../electron/backend.js');

test('a crash or running out of memory is loaded again, with the reason in the address', () => {
  assert.deepEqual(B.pageGoneAction('oom', 0, 1e6), { reload: true, url: 'app://game/index.html?pagecrash=oom' });
  assert.equal(B.pageGoneAction('crashed', 0, 1e6).url, 'app://game/index.html?pagecrash=crashed');
  assert.equal(B.pageGoneAction('<x>', 0, 1e6).url, 'app://game/index.html?pagecrash=x', 'only letters and dashes reach the address');
});
test('not loaded again: a clean exit, the hang rescue, a screenshot run, a second death within two minutes', () => {
  assert.equal(B.pageGoneAction('clean-exit', 0, 1e6).reload, false);
  assert.equal(B.pageGoneAction('crashed', 0, 1e6, { hang: true }).reload, false);
  assert.equal(B.pageGoneAction('crashed', 0, 1e6, { shot: true }).reload, false);
  assert.equal(B.pageGoneAction('oom', 1e6, 1e6 + B.PAGE_RELOAD_MS - 1).reload, false);
  assert.equal(B.pageGoneAction('oom', 1e6, 1e6 + B.PAGE_RELOAD_MS + 1).reload, true);
});
test('the shell uses it and the game reads the reason', () => {
  assert.match(fs.readFileSync(new URL('../electron/main.js', import.meta.url), 'utf8'), /render-process-gone[\s\S]{0,200}B\.pageGoneAction/);
  assert.match(fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8'), /pagecrash=\(\[a-z-\]\+\)/);
});
