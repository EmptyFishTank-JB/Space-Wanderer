// The ANGLE backend on the page's side: the backend named in a renderer string, the DEVELOPER page's GRAPHICS BACKEND entry (menu, line, pick, wiring), the reports sent to the shell,
// and that the desktop shell (electron/main.js, preload.js) wires the choice, the fallback and the IPC.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { angleBackendOf, backendLine, backendName, nextPick, reportGpu, setReportPlatform, report } from '../src/render/gpu/backend-ui.js';
import { DEVELOPER, BACKEND_ITEM, newMenu, menuItems, menuKey } from '../src/ui/mainmenu.js';
import { createElectronPlatform, createWebPlatform } from '../src/platform.js';
import { gpuDiagnosticsText, describeGl } from '../src/render/gpu/diagnostics.js';
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('the backend is named from the renderer string', () => {
  assert.equal(angleBackendOf('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti (0x00002486) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'D3D11');
  assert.equal(angleBackendOf('ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060 Ti/PCIe/SSE2, OpenGL 4.5.0 NVIDIA 560.94)'), 'OpenGL');
  assert.equal(angleBackendOf('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'), 'SwiftShader');
  assert.equal(angleBackendOf('ANGLE (AMD, AMD Radeon RX 6800 XT, Vulkan 1.3)'), 'Vulkan');
  assert.equal(angleBackendOf('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'), 'Metal');
  assert.equal(angleBackendOf('Mesa llvmpipe'), '');
  assert.equal(angleBackendOf(null), '');
});

test('GPU diagnostics say the backend (OpenGL now, not the driver\'s last word) and what the shell chose', () => {
  const gl = { getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1, UNMASKED_VENDOR_WEBGL: 2 }), getParameter: (p) => (p === 1 ? 'ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060 Ti/PCIe/SSE2, OpenGL 4.5.0 NVIDIA 560.94)' : 'x'), getSupportedExtensions: () => [], getShaderPrecisionFormat: () => ({ precision: 23 }), RENDERER: 0, VENDOR: 0, VERSION: 0, SHADING_LANGUAGE_VERSION: 0 };
  assert.equal(describeGl(gl).angleBackend, 'OpenGL');
  const text = gpuDiagnosticsText(undefined, { current: 'gl', source: 'default', vendor: 'nvidia', pinned: null, next: 'gl' });
  assert.match(text, /backend:\s+chosen gl \(default\); vendor nvidia; pick auto; next start gl/);
  assert.ok(!/chosen/.test(gpuDiagnosticsText(undefined, null)));
  assert.match(read('src/render/gpu/diagnostics.js'), /gpuBackend\.status\(\)/, 'the saved file asks the shell');
});

test('DEVELOPER has GRAPHICS BACKEND (before RETRY, above BACK); pressing it returns its action', () => {
  assert.equal(BACKEND_ITEM.label, 'GRAPHICS BACKEND');
  const i = DEVELOPER.findIndex((x) => x.id === 'gpuBackend');
  assert.ok(i > 0 && DEVELOPER[i].label === 'GRAPHICS BACKEND' && DEVELOPER.at(-1).id === 'back');
  assert.equal(DEVELOPER.filter((x) => x.id === 'gpuBackend').length, 1);
  const m = newMenu(); m.sel = menuItems(m).findIndex((x) => x.id === 'developer'); menuKey(m, 'Enter');
  assert.equal(m.page, 'developer');
  m.sel = menuItems(m).findIndex((x) => x.id === 'gpuBackend'); assert.ok(m.sel >= 0);
  assert.equal(menuKey(m, 'Enter'), 'gpuBackend');
});

test('the line under the row and the pick cycle', () => {
  const st = { current: 'gl', source: 'default', applies: true, vendor: 'nvidia', pinned: null, next: 'gl', options: ['auto', 'gl', 'd3d11', 'd3d11on12', 'vulkan', 'swiftshader'] };
  assert.equal(backendLine(null), 'GRAPHICS BACKEND: THE BROWSER CHOOSES (DESKTOP BUILD ONLY)');
  assert.equal(backendLine(st, 'OpenGL'), 'BACKEND OPENGL, PICK AUTO');
  assert.match(backendLine({ ...st, pinned: 'd3d11' }, 'OpenGL'), /BACKEND OPENGL, PICK D3D11: D3D11 AFTER A RESTART/);
  assert.match(backendLine({ ...st, applies: false, current: 'default' }, ''), /THIS SYSTEM/);
  assert.deepEqual([null, 'gl', 'd3d11', 'd3d11on12', 'vulkan', 'swiftshader'].map((p) => nextPick({ ...st, pinned: p })), ['gl', 'd3d11', 'd3d11on12', 'vulkan', 'swiftshader', 'auto']);
  assert.equal(backendName('swiftshader'), 'SOFTWARE'); assert.equal(backendName('gl'), 'OPENGL');
  assert.match(read('src/ui/pilot.js'), /RESTART TO APPLY/);
  assert.match(read('src/ui/pilot.js'), /angleBackendOf\(gfxLive\.renderer\.gpu\)/, 'the VIDEO RENDERER note shows the backend');
});

test('reports reach the shell through the platform, and are a no-op without one', () => {
  const got = [];
  const api = { storage: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: () => 0 }, fullscreen: { get: async () => false, set: async () => false }, quit() {},
    gpu: { status: async () => ({ current: 'gl' }), set: async (n) => ({ ok: true, pinned: n }), report: (k, d) => got.push([k, d]) } };
  const p = createElectronPlatform(api, {});
  reportGpu(p, 'no-webgl2', null); setReportPlatform(p); report('warm', { ms: 20700, skipped: 0 });
  assert.deepEqual(got, [['no-webgl2', null], ['warm', { ms: 20700, skipped: 0 }]]);
  assert.doesNotThrow(() => { reportGpu(null, 'x'); reportGpu({}, 'x'); reportGpu({ gpuBackend: { report() { throw new Error('boom'); } } }, 'x'); });
  const web = createWebPlatform({ location: { search: '' } });
  assert.doesNotThrow(() => web.gpuBackend.report('x'));
  return Promise.all([p.gpuBackend.status().then((s) => assert.equal(s.current, 'gl')), p.gpuBackend.set('d3d11').then((s) => assert.equal(s.pinned, 'd3d11')), web.gpuBackend.status().then((s) => assert.equal(s, null))]);
});

test('the shell: backend chosen before ready from backend.js, fallback and relaunch on a GPU crash, the IPC, logging', () => {
  const main = read('electron/main.js'), pre = read('electron/preload.js');
  assert.match(main, /require\('\.\/backend\.js'\)/);
  assert.ok(main.indexOf('B.chooseBackend') < main.indexOf('app.whenReady'), 'chosen before app.ready');
  assert.match(main, /B\.switchesFor\(choice\.backend\)/);
  assert.ok(!/appendSwitch\('use-angle', 'd3d11'\)/.test(main), 'no fixed d3d11 any more');
  assert.match(main, /app\.relaunch\(/); assert.match(main, /--sw-relaunched/);
  assert.match(main, /app\.on\('child-process-gone'[\s\S]*backendFailed\(/);
  assert.match(main, /backendFailed\('hang', false\)/, 'the watchdog\'s restart is a failure');
  assert.match(main, /app\.getGPUInfo\('basic'\)/); assert.match(main, /B\.vendorOf/);
  for (const ch of ['sw:gpu:backend', 'sw:gpu:set', 'sw:gpu:report']) { assert.ok(main.includes(ch), `main handles ${ch}`); assert.ok(pre.includes(ch), `preload sends ${ch}`); }
  assert.match(main, /gpuLog\(`backend decision:/); assert.match(main, /gpuLog\(`backend \$\{choice\.backend\} failed/);
  assert.match(read('src/render/gpu/context.js'), /reportBackend\('no-webgl2'/); assert.match(read('src/render/gpu/context.js'), /webglcontextcreationerror/);
  assert.match(read('src/main.js'), /reportBackend\('warm'/);
});

test('the package carries electron/backend.js (main.js requires it)', () => {
  assert.ok(JSON.parse(read('electron/electron-builder.json')).files.includes('backend.js'));
});
