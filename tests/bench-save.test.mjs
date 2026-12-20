// Where the report goes (src/bench/save.js through src/platform.js): the desktop build writes a file in the user data folder through the preload's
// files API and offers to open its folder; a browser downloads it; a platform that cannot save says so and nothing throws.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElectronPlatform, createWebPlatform, downloadText } from '../src/platform.js';
import { saveReport, showReportFolder, canShowFolder, reportText } from '../src/bench/save.js';
import { buildReport, reportFileName } from '../src/bench/report.js';

const REP = buildReport({ startedAt: new Date('2026-12-21T10:00:00Z'), scenes: [{ id: 'deep-space', name: 'DEEP SPACE', seconds: 10, frames: [16, 17, 16], cpu: [2, 2, 2] }] });
const NOW = new Date(2026, 11, 21, 10, 0, 0);
const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
const webEnv = (extra = {}) => ({ localStorage: store(), navigator: {}, document: { documentElement: {}, addEventListener() {} }, window: { addEventListener() {}, matchMedia: () => ({ matches: false }), location: { search: '' } }, ...extra });
function fakeApi({ ok = true } = {}) {
  const calls = { save: [], folder: 0 }, disk = store();
  return { calls, api: { storage: disk, fullscreen: {}, files: { save: async (name, text) => { calls.save.push([name, text]); return ok ? { ok: true, path: `C:\\Users\\p\\AppData\\Roaming\\space-wanderer\\reports\\${name}` } : { ok: false }; }, showFolder: async () => { calls.folder++; return { ok: true }; } } } };
}

test('Electron: the report is sent to the shell\'s files API under its dated name, and the path comes back', async () => {
  const { api, calls } = fakeApi(), p = createElectronPlatform(api, webEnv());
  const r = await saveReport(REP, p, NOW);
  assert.equal(r.ok, true); assert.equal(r.where, 'file'); assert.equal(r.name, reportFileName(NOW)); assert.ok(r.path.endsWith(r.name));
  assert.equal(calls.save.length, 1); assert.equal(calls.save[0][0], r.name);
  assert.deepEqual(JSON.parse(calls.save[0][1]), REP, 'the text is the report, as JSON');
  assert.equal(calls.save[0][1], reportText(REP));
});

test('Electron: the folder can be offered and opened; a failing shell says not ok and nothing throws', async () => {
  const { api, calls } = fakeApi(), p = createElectronPlatform(api, webEnv());
  assert.equal(canShowFolder(p), true);
  assert.deepEqual(await showReportFolder(p), { ok: true }); assert.equal(calls.folder, 1);
  const bad = createElectronPlatform(fakeApi({ ok: false }).api, webEnv());
  assert.equal((await saveReport(REP, bad, NOW)).ok, false);
  const gone = createElectronPlatform({ storage: store(), files: { save: () => { throw new Error('shell gone'); }, showFolder: () => { throw new Error('gone'); } } }, webEnv());
  assert.equal((await saveReport(REP, gone, NOW)).ok, false); assert.deepEqual(await showReportFolder(gone), { ok: false });
  const old = createElectronPlatform({ storage: store() }, webEnv()); // (an older shell without a files API)
  assert.equal((await saveReport(REP, old, NOW)).ok, false);
});

test('a browser: the report is a download of a Blob through an anchor with the dated name', async () => {
  const made = []; let clicked = 0, revoked = 0;
  const doc = { documentElement: {}, addEventListener() {}, body: { appendChild() {} }, createElement: (tag) => { const a = { tag, click() { clicked++; }, remove() {} }; made.push(a); return a; } };
  class FakeBlob { constructor(parts, o) { this.parts = parts; this.type = o.type; } }
  const URLo = { createObjectURL: (b) => { URLo.last = b; return 'blob:fake'; }, revokeObjectURL() { revoked++; } };
  const p = createWebPlatform(webEnv({ document: doc, URL: URLo, Blob: FakeBlob }));
  assert.equal(p.name, 'web');
  const r = await saveReport(REP, p, NOW);
  assert.deepEqual([r.ok, r.where, r.path], [true, 'download', reportFileName(NOW)]);
  assert.equal(made[0].download, reportFileName(NOW)); assert.equal(made[0].href, 'blob:fake'); assert.equal(clicked, 1);
  assert.equal(URLo.last.type, 'application/json'); assert.equal(JSON.parse(URLo.last.parts[0]).format, REP.format);
  assert.equal(canShowFolder(p), false, 'a browser has no folder to open');
  assert.deepEqual(await showReportFolder(p), { ok: false });
});

test('downloadText says not ok where the page has no document or no Blob, and never throws', async () => {
  assert.equal((await downloadText({}, 'x.json', '{}')).ok, false);
  assert.equal((await downloadText({ document: { createElement() { throw new Error('no'); } }, URL: {}, Blob: class {} }, 'x.json', '{}')).ok, false);
});

test('a platform with no way to save: not ok, no throw', async () => {
  assert.equal((await saveReport(REP, null, NOW)).ok, false);
  assert.equal((await saveReport(REP, {}, NOW)).ok, false);
});

test('the shell side: the preload exposes files.save and files.showFolder, main.js handles both, writes only a plain file name into <user data>/reports', () => {
  const pre = readFileSync(new URL('../electron/preload.js', import.meta.url), 'utf8'), main = readFileSync(new URL('../electron/main.js', import.meta.url), 'utf8');
  assert.match(pre, /files: \{[\s\S]*sw:files:save[\s\S]*sw:files:folder/);
  assert.match(main, /ipcMain\.handle\('sw:files:save'/); assert.match(main, /ipcMain\.handle\('sw:files:folder'/);
  assert.match(main, /path\.join\(app\.getPath\('userData'\), 'reports'\)/);
  assert.match(main, /path\.basename/); assert.match(main, /\[A-Za-z0-9\._-\]/, 'a whitelist of file-name characters');
  assert.match(main, /shell\.openPath/);
  // the name check as written: the report's own names pass it, a path does not
  const safe = (n) => { const b = (n || '').split(/[\\/]/).pop(); return /^[A-Za-z0-9._-]{1,120}$/.test(b) && !b.startsWith('.') ? b : null; };
  assert.equal(safe(reportFileName(NOW)), reportFileName(NOW)); assert.equal(safe('../../x.json'), 'x.json'); assert.equal(safe('..'), null); assert.equal(safe('a b.json'), null);
});
