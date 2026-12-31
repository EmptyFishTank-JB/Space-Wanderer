// The pilot.js split (docs/engine/pilot-split.md): src/ui/pilot.js is the coordinator, and each subsystem it was split into is a module of
// src/ui/pilot/ made by a factory, xxxOps(pl), that reaches the pilot's live state and functions through the `pl` object's getters and setters.
// These tests pin the layout, the wiring (every name a module reads through pl has a getter, every name it assigns a setter, and what a module
// captures once at its call already exists then), and what pilot.js still exposes to the developer hooks and tests (window.__pilot).
// The pilot is a closure over the DOM, so it is read as text here, as docked-menu.test.mjs does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const P = read('src/ui/pilot.js');
/** The modules and their factories, in the order they were split out (consts.js has constants only). */
const MODULES = {
  'travel.js': 'travelOps', 'freecam.js': 'freeCamOps', 'waypoints.js': 'waypointOps', 'scanner.js': 'scannerOps', 'galaxy-map.js': 'galaxyMapOps',
  'combat.js': 'combatOps', 'port.js': 'portOps', 'onfoot.js': 'onFootOps', 'view.js': 'viewOps', 'hud.js': 'hudOps', 'system-map.js': 'systemMapOps',
  'panels.js': 'panelsOps', 'panel-keys.js': 'panelKeyOps',
  'redline.js': 'redlineOps', // (added with the Redline Burn's module, as docs/engine/pilot-split.md asks of a new one)
  'cloudrace.js': 'cloudRaceOps', // (added with gas giant cloud racing: a module made the way the doc's "Where the hooks go" says)
};
const src = (f) => read(`src/ui/pilot/${f}`);
const plStart = P.indexOf('\n  const pl = Object.defineProperties({}, Object.getOwnPropertyDescriptors({\n'), plBlock = P.slice(plStart, P.indexOf('\n  }));\n', plStart)); // (pl is its literal copied onto a plain object, for fast properties: docs/engine/cpu-frame2.md)
const getters = new Set([...plBlock.matchAll(/get (\w+)\(\)/g)].map((m) => m[1]));
const setters = new Set([...plBlock.matchAll(/set (\w+)\(/g)].map((m) => m[1]));

test('the layout: src/ui/pilot/ holds the constants and one module a subsystem, each a factory pilot.js imports and calls once with pl', () => {
  assert.deepEqual(readdirSync(new URL('../src/ui/pilot/', import.meta.url)).sort(), ['consts.js', ...Object.keys(MODULES)].sort());
  assert.match(P, /^import \{ [^}]+ \} from '\.\/pilot\/consts\.js';/m, 'the constants come from consts.js');
  assert.ok(plStart > 0, 'pilot.js has the pl object');
  for (const [file, factory] of Object.entries(MODULES)) {
    const s = src(file);
    assert.match(s, new RegExp(`^export function ${factory}\\(pl\\) \\{`, 'm'), `${file} exports ${factory}(pl)`);
    assert.ok(P.includes(`import { ${factory} } from './pilot/${file}';`), `pilot.js imports ${factory}`);
    assert.equal(P.split(`${factory}(pl)`).length - 1, 1, `pilot.js calls ${factory} once`);
    assert.ok(P.indexOf(`${factory}(pl)`) > plStart, `${factory} is called after pl exists`);
    // (a module never imports the coordinator, nor another subsystem: what it needs of them comes through pl)
    for (const m of s.matchAll(/^import .* from '([^']+)';/gm)) assert.ok(!/^\.\.\/pilot\.js$/.test(m[1]) && !(/^\.\/[\w-]+\.js$/.test(m[1]) && m[1] !== './consts.js'), `${file} imports ${m[1]}`);
  }
});

test('the wiring: every name a module reads through pl has a getter, every name it assigns a setter', () => {
  for (const file of Object.keys(MODULES)) {
    const s = src(file);
    for (const [, name] of s.matchAll(/\bpl\.(\w+)/g)) assert.ok(getters.has(name), `${file}: pl.${name} has a getter in pilot.js`);
    for (const [, name] of s.matchAll(/\bpl\.(\w+)\s*(?:[-+*/|&]?=(?!=)|\+\+|--)/g)) assert.ok(setters.has(name), `${file}: pl.${name} is assigned, and has a setter in pilot.js`);
  }
});

test('what a module captures once at its call (const { ... } = pl) is a parameter of mountPilot or a const declared before the call', () => {
  const params = /export function mountPilot\(\{([^)]*)\}\)/.exec(P)[1].split(',').map((x) => x.split('=')[0].split(':').pop().trim()).filter(Boolean); // (the bindings: storage: store = ... binds store)
  for (const [file, factory] of Object.entries(MODULES)) {
    const m = /^ {2}const \{ ([\w, ]+) \} = pl;/m.exec(src(file));
    if (!m) continue;
    const call = P.indexOf(`${factory}(pl)`);
    for (const name of m[1].split(', ')) {
      if (params.includes(name)) continue;
      const decl = P.search(new RegExp(`(?:const |, )${name} = `));
      assert.ok(decl > 0 && decl < call, `${file}: ${name} is declared before ${factory}(pl) (it is read once there)`);
      assert.match(P.slice(P.lastIndexOf('\n', decl) + 1, decl + 7), /^ {2}const /, `${file}: ${name} is a const (never reassigned)`);
    }
  }
});

test('pilot.js still exposes what the developer hooks and the tests use (window.__pilot)', () => {
  const at = P.lastIndexOf('\n  return {\n'), block = P.slice(at, P.indexOf('\n  };\n}', at));
  assert.ok(at > 0, 'the returned object');
  const has = (name) => new RegExp(`(?<![\\w.$'"])(?:get |set )?${name}(?=\\s*[:,(\\n])`).test(block);
  const KEYS = ['session', 'flying', 'panel', 'start', 'end', 'resume', 'saveGame', 'takeHelm', 'game', 'tell', 'runBenchmark', 'bench', 'showMenu', 'menuShown', 'mainMenu',
    'menuKey', 'onCameras', 'grantCredits', 'pause', 'boardSkiff', 'boardRover', 'goOutside', 'enterInterior', 'goConcourse', 'step', 'renderer', 'profile', 'accept', 'setTarget',
    'press', 'race', 'startRace', 'devRace', 'devOcean', 'devSubCam', 'walkUI', 'hub', 'hubPanel', 'devHub', 'sound', 'targetAhead', 'spawnPirates', 'fire', 'interdict', 'goSite',
    'siteRun', 'dev', 'continuum', 'keys', 'stick', 'freeCam', 'enterFreeCam', 'leaveFreeCam', 'dockMenu', 'dockKey', 'wp',
    // dev, continuum and wp's own
    'landing', 'roverWalk', 'frameOn', 'stats', 'beetleOn', 'roverBt', 'setView', 'go', 'hold', 'holdArrival', 'sceneK', 'picture', 'state', 'marks', 'drop', 'clear', 'active', 'open', 'info', 'opts'];
  for (const k of KEYS) assert.ok(has(k), `__pilot.${k}`);
  assert.match(block, /get session\(\) \{ return session; \}/);
  assert.match(block, /get flying\(\) \{ return flying; \}/);
  assert.match(P, /^export \{ rankOf, relief, altitude \};/m);
});
