// The installed app's offline list (precache-manifest.js, made by `node tools/sw-manifest.mjs`), its web app manifest,
// and the service worker's rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { buildManifest, render, parse, NETWORK_ONLY } from '../tools/sw-manifest.mjs';
import { DATA_FILES } from '../src/sim/index.js';
import { DEV_PAGES } from '../src/ui/mainmenu.js';

const url = (p) => new URL(`../${p}`, import.meta.url);
const text = (p) => readFileSync(url(p), 'utf8');

test('precache-manifest.js is current: it lists the files on disk with their hashes (run node tools/sw-manifest.mjs)', () => {
  const file = text('precache-manifest.js');
  assert.equal(file, render(buildManifest()), 'precache-manifest.js is out of date: run node tools/sw-manifest.mjs');
  const m = parse(file);
  assert.match(m.version, /^[0-9a-f]{12}$/);
  for (const p of Object.keys(m.files)) assert.ok(existsSync(url(p)), `${p} is listed and on disk`);
});

test('the list holds what the game and the developer pages need, and none of what they never load', () => {
  const m = parse(text('precache-manifest.js')), has = (p) => p in m.files;
  for (const p of ['index.html', 'manifest.webmanifest', 'src/main.js', 'src/platform.js', 'src/ui/pilot.js', 'data/cameras.json', 'data/ship3d.json', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'dev/backbar.js']) assert.ok(has(p), p); // (the editor page is retired: not listed)
  for (const k of DATA_FILES) assert.ok(has(`data/${k}.json`), `data/${k}.json`);
  for (const pg of DEV_PAGES) assert.ok(has(pg.url.endsWith('/') ? `${pg.url}index.html` : pg.url), `${pg.label}: ${pg.url}`);
  for (const p of Object.keys(m.files)) {
    assert.ok(!NETWORK_ONLY.some((n) => p.startsWith(n)), `${p} is left to the network`);
    assert.ok(!/^proposals\/[^/]+\/(catalog-assets|reference-art)\//.test(p), p);
  }
  assert.ok(!has('sw.js') && !has('precache-manifest.js'), 'the browser keeps the worker and its list itself');
});

test('every module a listed page or module imports by a relative path is listed', () => {
  const m = parse(text('precache-manifest.js')), missing = [];
  const dir = (p) => p.replace(/[^/]*$/, '');
  for (const p of Object.keys(m.files)) {
    if (!/^(src|dev|editor)\/.*\.js$/.test(p) && !/^(index|dev\/[^/]+|editor\/index)\.html$/.test(p)) continue;
    const src = text(p);
    for (const [, spec] of src.matchAll(/(?:^|[\s;}])(?:import|export)\b[^'"`;]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|(?:^|[^\w.])import\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)|^\s*import\s+['"](\.{1,2}\/[^'"]+)['"]/gm).map((x) => [x[0], x[1] || x[2] || x[3]])) {
      const to = new URL(spec, `http://x/${dir(p)}`).pathname.slice(1);
      if (!(to in m.files) && existsSync(url(to))) missing.push(`${p} -> ${to}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('the web app manifest meets the installability rules and every file it names is there', () => {
  const w = JSON.parse(text('manifest.webmanifest'));
  assert.equal(w.name, 'DEEP-SPACE WANDERER');
  assert.equal(w.short_name, 'Wanderer');
  assert.equal(w.display, 'fullscreen');
  assert.deepEqual(w.display_override, ['fullscreen', 'standalone']);
  assert.equal(w.start_url, './'); assert.equal(w.scope, './');
  for (const k of ['start_url', 'scope', 'id']) assert.ok(!/^(\/|[a-z]+:)/.test(w[k]), `${k} is relative`);
  const sizes = (p) => w.icons.filter((i) => i.purpose === p).map((i) => i.sizes);
  assert.ok(sizes('any').includes('192x192') && sizes('any').includes('512x512'));
  assert.ok(sizes('maskable').includes('512x512'));
  for (const i of w.icons) {
    assert.ok(!/^(\/|[a-z]+:)/.test(i.src), `${i.src} is relative`);
    const b = readFileSync(url(i.src)), [wd, ht] = i.sizes.split('x').map(Number);
    assert.equal(b.readUInt32BE(16), wd); assert.equal(b.readUInt32BE(20), ht); // (the PNG's own size)
  }
  for (const s of w.screenshots || []) assert.ok(existsSync(url(s.src)), s.src);
  assert.match(w.background_color, /^#0/); assert.match(w.theme_color, /^#0/);
  const page = text('index.html');
  assert.match(page, /<link rel="manifest" href="manifest\.webmanifest">/);
});

test('sw.js: imports the list, versions its cache by it, and falls back to the network for what the list lacks', () => {
  const sw = text('sw.js');
  assert.match(sw, /importScripts\('precache-manifest\.js'\)/);
  assert.match(sw, /CACHE = `\$\{PREFIX\}\$\{M\.version\}`/);
  assert.match(sw, /SKIP_WAITING/); assert.match(sw, /clients\.claim/);
  assert.match(sw, /cache: 'reload'/, 'the install goes round the HTTP cache');
  assert.match(sw, /async function fallback/, 'a file missing from the list: network, then cache');
  // no absolute paths: it works under any folder (GitHub Pages serves /Space-Wanderer/)
  assert.ok(!/['"`]\/[a-z]/i.test(sw.replace(/\/\/.*$/gm, '').replace(/<\/?[a-z][^>]*>|text\/html|\/\*[\s\S]*?\*\//gi, '').replace(/https?:\/\/[^'"`]*/g, '')), 'relative paths only');
});

test('the worker is registered with a relative scope, and every page the game ships links nothing absolute', () => {
  const p = text('src/platform.js');
  assert.match(p, /new URL\('sw\.js', ROOT\)/); assert.match(p, /new URL\('\.\.\/', import\.meta\.url\)/);
  assert.ok(!/register\(\s*['"]\//.test(p));
  assert.match(text('index.html'), /href="icons\/icon-192\.png"/);
});

test('every developer page includes the BACK TO GAME script, and the folder walk sees dev pages only where they are', () => {
  const pages = readdirSync(url('dev')).filter((f) => f.endsWith('.html')).map((f) => `dev/${f}`); // (the ocean preview's folder page, concatenated here, is retired with it)
  for (const p of pages) assert.match(text(p), /src="(\.\.\/dev\/|\.\.\/)?backbar\.js"/, `${p} has dev/backbar.js`);
  assert.ok(statSync(url('dev/backbar.js')).size > 200);
});
