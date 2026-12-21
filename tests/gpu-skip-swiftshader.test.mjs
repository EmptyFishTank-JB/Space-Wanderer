// The GPU warm-up's per-pass degradation on a rehearsed real card (headless Chromium on SwiftShader with ?gpureal=1): tools/gpu-skip-probe.mjs boots the game with a pass made too slow or made to throw and checks that the
// rest is on the card, the note, the kept skip, the next start and RETRY SKIPPED GPU PASSES. It takes five minutes of software rendering, so it runs only when asked: SW_E2E=1 node --test tests/gpu-skip-swiftshader.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
test('gpu-skip-probe: the slow pass is left on the processor, the rest runs on the card, and a retry prepares it again', { skip: process.env.SW_E2E === '1' ? false : 'set SW_E2E=1 to run it (five minutes on SwiftShader)', timeout: 900000 }, () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/gpu-skip-probe.mjs'), '--timeout', '300'], { encoding: 'utf8', timeout: 880000 });
  assert.equal(r.status, 0, (r.stdout || '').split('\n').filter((l) => /FAIL/.test(l)).join('\n') + (r.stderr || ''));
  assert.match(r.stdout, /checks held|skipped: no Playwright/);
});
