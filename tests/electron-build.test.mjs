// The Windows build on every push (.github/workflows/windows-build.yml) and the packaging it runs (electron/): the workflow's triggers, runner, steps, caches and
// artifact; electron-builder's Windows target (an unsigned zip the player unpacks and runs); Steam staying optional; and the file list carrying what the game loads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { buildFileList, LAZY_ASSETS } from '../electron/build-files.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const wf = read('.github/workflows/windows-build.yml'), cfg = JSON.parse(read('electron/electron-builder.json')), pkg = JSON.parse(read('electron/package.json'));

test('the workflow runs on pushes to main and by hand, on windows-latest with Node 22', () => {
  assert.match(wf, /^on:\n  push:\n    branches: \[main\]\n  workflow_dispatch:/m);
  assert.match(wf, /runs-on: windows-latest/); assert.match(wf, /node-version: 22/);
  assert.match(wf, /timeout-minutes: \d+/, 'a time limit, so a stuck build does not run for hours');
});

test('it makes the manifest, installs cleanly and builds the Windows package, in the electron folder', () => {
  assert.ok(wf.indexOf('node tools/sw-manifest.mjs') > 0);
  assert.ok(wf.indexOf('node tools/sw-manifest.mjs') < wf.indexOf('npm run dist:win'), 'the manifest first');
  assert.match(wf, /working-directory: electron\n\s+run: \|\n\s+npm ci\n\s+npm run dist:win/);
  assert.match(wf, /CSC_IDENTITY_AUTO_DISCOVERY: "false"/);
});

test('the commit is recorded for the benchmark\'s report before the package is built (build-info.json, ignored by git, carried by the file list)', () => {
  assert.ok(wf.indexOf('build-info.json') > 0 && wf.indexOf('build-info.json') < wf.indexOf('npm run dist:win'));
  assert.match(wf, /GITHUB_SHA/); assert.match(read('.gitignore'), /^build-info\.json$/m);
  assert.match(read('electron/preload.js'), /versions: \{ electron: process\.versions\.electron/);
});

test('npm and electron-builder\'s downloads are cached, keyed on the lock file', () => {
  assert.match(wf, /cache: npm/); assert.match(wf, /cache-dependency-path: electron\/package-lock\.json/);
  assert.match(wf, /actions\/cache@v4/); assert.match(wf, /electron-builder\\Cache/); assert.match(wf, /electron\\Cache/);
  assert.match(wf, /hashFiles\('electron\/package-lock\.json'\)/);
  assert.ok(existsSync(new URL('../electron/package-lock.json', import.meta.url)), 'npm ci needs the lock file');
});

test('the artifact is the zip, named with the short commit, kept 14 days', () => {
  assert.match(wf, /name: space-wanderer-windows-\$\{\{ steps\.sha\.outputs\.short \}\}/);
  assert.match(wf, /GITHUB_SHA::7/); assert.match(wf, /path: electron\/dist\/\*\.zip/); assert.match(wf, /retention-days: 14/); assert.match(wf, /if-no-files-found: error/);
});

test('the unit tests run on Linux as their own job: the fast files only, named', () => {
  assert.match(wf, /tests:\n    runs-on: ubuntu-latest/);
  const line = /run: node --test (.*)\n/.exec(wf)[1];
  for (const f of line.split(' ').filter((x) => x.startsWith('tests/') && !x.includes('*'))) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
  assert.ok(!/tests\/\*\.test\.mjs/.test(line), 'not the 20-minute full suite');
});

test('electron-builder: Windows is an unsigned x64 zip (a folder to unpack and run), no signing, nothing published', () => {
  assert.deepEqual(cfg.win.target, [{ target: 'zip', arch: ['x64'] }]);
  assert.equal(cfg.win.signAndEditExecutable, false); assert.equal(cfg.forceCodeSigning, false); assert.equal(cfg.publish, null);
  assert.match(cfg.win.artifactName, /\.zip$|\.\$\{ext\}$/); assert.match(cfg.win.artifactName, /win-x64/);
  assert.equal(pkg.scripts['dist:win'], 'node build-files.mjs --stage && electron-builder --win --config electron-builder.json');
  assert.ok(cfg.extraResources.some((r) => r.from === 'stage/game' && r.to === 'game'), 'the game rides along as resources/game');
});

test('Steam stays optional: off unless SW_STEAM=1, steamworks.js not a dependency, its absence only turns it off', () => {
  const main = read('electron/main.js');
  assert.match(main, /process\.env\.SW_STEAM !== '1'\) return/);
  assert.match(main, /catch \(e\) \{ steam = null; steamNote = 'unavailable/);
  assert.ok(!('steamworks.js' in { ...pkg.dependencies, ...pkg.devDependencies }), 'a CI build needs no Steam SDK');
  assert.ok(!/SW_STEAM|STEAM_APPID/.test(wf.replace(/^\s*#.*$/gm, '')), 'and no app ID (comments aside)');
});

test('the file list carries the game\'s models and the CI build-info, and nothing of dev/ or proposals/', () => {
  const list = buildFileList({ dev: false });
  for (const f of ['index.html', 'src/main.js', 'src/models/hd/drum.js', 'src/models/hd/courser.js', 'src/bench/live.js', 'src/bench/scenes.js', 'data/ship3d.json']) assert.ok(list.includes(f), f);
  assert.ok(!list.some((f) => f.startsWith('dev/') || f.startsWith('proposals/')));
  assert.ok(LAZY_ASSETS.includes('build-info.json'));
});
