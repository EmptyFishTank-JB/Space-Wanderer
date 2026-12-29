// Your own system on the galaxy map is picked like any other (owner, 2026-12-29: "fix not being able to select the current system"). It was never among
// the map's stars (galaxy-map.js galaxyData skipped it, exemptIds leaves it out), so nothing could pick it: the sight on your own stem said "No star there",
// a click on its dot or its foot picked nothing, the keys stepped past it, the search picked it with no facts in the side panel. Now it is among the stars,
// last (isHere), placed by drawMwStars for the sight and the mouse but drawn only as yours (panels.js: its stem, foot, cross and name), not again as a star:
//  - Node: drawMwStars gives it a foot and a dot, the sight snaps to it, the card's deck never gets a slot for it, and the bubbles' and haze's lists skip it;
//  - the real game (SwiftShader in Chromium; skipped where Playwright is not installed): pad A on the sight over your stem, a mouse click on its dot and on
//    its foot, the down arrow and the search each pick it, the side panel says "You are here", a second tap lets it go, a held Enter plots no route, B
//    bookmarks it and 2 opens its system map.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { drawMwStars } from '../src/flight/galmw.js';
import { mapView, project, microTier, pickAt, bubbleStars, bubbleItems } from '../src/flight/galview.js';
import { MAP_PICK_R } from '../src/flight/panels.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** A map frame round where you are (at the origin, a star of the map's own: isHere) and a neighbor, the camera over your stem. */
function frame() {
  const mk = (id, pos, extra = {}) => ({ id, pos, cls: 'G', color: [255, 230, 180], d: Math.hypot(...pos), fuel: 0.1, reach: true, inhabited: true, faction: 'meridian', name: id, lines: null, raw: {}, vis: 1, ...extra });
  const here = mk('home', [0, 0, 2], { exempt: true, isHere: true, d: 0 }), other = mk('next', [5, 3, -1]);
  const cam = { focus: [0, 0, 0], yaw: 0.45, pitch: 0.55, dist: 14 }, v = mapView(cam, { w: 426, h: 240 });
  const gal = { here: { id: 'home', name: 'Home', pos: here.pos, faction: 'meridian', pop: 1 }, hereShown: true, stars: [other, here], mw: { view: v, tier: microTier(cam.dist), planeZ: v.planeZ, stemR: 30, markR: 0, marker: 'off', laneA: 0 } };
  const R = { x0: 0, y0: 0, w: 426, h: 240, data: new Float32Array(426 * 240 * 4), gpu: null }; // (a processor's buffer, as galmap-distance-fade.test.mjs draws into)
  return { gal, ui: { cam, sel: -1 }, here, other, R, v };
}

test('drawMwStars places your own system (a foot for the sight, a dot for the mouse) and draws nothing of it', () => {
  const { gal, ui, here, other, R, v } = frame();
  const P = (p) => project(v, p); // (the map's own projection)
  const fine = [];
  drawMwStars(R, gal, ui, null, P, v.planeZ, fine);
  assert.ok(here.foot && here.at, 'a foot on the grid and a dot');
  assert.ok(gal.mwFoot.includes(here), 'among the feet the sight looks through');
  assert.ok(!gal.mwAt.includes(here), 'not among the drawn stars (its name and marks are drawn as yours)');
  assert.ok(!gal.mwBub.includes(here), 'no second bubble or haze sphere for it');
  assert.equal(pickAt(gal.stars, here.foot[0], here.foot[1], MAP_PICK_R), here, 'the sight over its foot picks it');
  assert.equal(pickAt(gal.stars, here.at[0], here.at[1], MAP_PICK_R, true), here, 'a click on its dot picks it');
  assert.ok(other.foot, 'the other star placed as before');
});

test("the bubbles' and the haze's lists leave your own system's pickable record out (it is added once, as yours)", () => {
  const { gal, here } = frame();
  assert.ok(!bubbleStars(gal, true).includes(here));
  const items = bubbleItems(gal);
  assert.equal(items.filter((s) => s.pos === gal.here.pos || s.pos === here.pos).length, 1, 'where you are: one sphere');
});

test('the real game: your own system picked by the pad, the mouse, the keys and the search', { timeout: 900000 }, async (t) => {
  let chromium, launchOptions;
  try {
    ({ loadChromium: chromium, launchOptions } = await import(pathToFileURL(path.join(ROOT, 'tools/browser-launch.mjs')).href));
    chromium = await chromium();
  } catch { t.skip('no Playwright here'); return; }
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/json', '.bin': 'application/octet-stream' };
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(buf); });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  let browser;
  try { browser = await chromium.launch(launchOptions(false)); } catch (e) { srv.close(); t.skip(`no browser: ${e.message}`); return; }
  try {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    // (a standard controller the page sees once __padOn is set: its A pressed and let go by __padSet)
    await ctx.addInitScript(() => {
      try { localStorage.setItem('space-wanderer.uiSize', '1'); } catch { /* fine */ }
      const pad = { id: 'Test pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
      window.__padOn = false;
      const real = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : () => [];
      navigator.getGamepads = () => (window.__padOn ? [pad] : real());
      window.__padSet = (b, on) => { pad.buttons[b] = { pressed: on, touched: on, value: on ? 1 : 0 }; pad.timestamp++; };
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(300000);
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&hudshot=1&loading=0`);
    await p.waitForFunction(() => window.__pilot);
    await p.waitForTimeout(3000);
    await p.evaluate(() => window.__pilot.takeHelm());
    await p.waitForFunction(() => window.__pilot.session && window.__pilot.session.scene);
    await p.keyboard.press('3');
    await p.waitForFunction(() => { const P = window.__pilot.panel; return P && P.kind === 'galaxy' && P.gal && P.gal.stars.length > 20 && P.selId; });
    const st = () => p.evaluate(() => { const pl = window.__pilot, P = pl.panel, id = pl.session.scene.sys.id, g = P.gal, h = g.stars.find((s) => s.id === id), sel = g.stars[P.sel]; return { here: id, selId: P.selId, picked: P.selId === id && !!sel && sel.id === id, at: h && h.at, foot: h && h.foot, lines: sel && sel.lines ? sel.lines : null }; });
    const home = async () => { await p.keyboard.press('h'); await p.waitForTimeout(2500); };
    const unpick = () => p.evaluate(() => { window.__pilot.panel.selId = null; window.__pilot.panel.unpicked = true; });
    const toClient = (q) => p.evaluate(async (q) => { const UI = await import('/src/render/ui.js'), rc = document.querySelector('canvas').getBoundingClientRect(); return [rc.left + (q[0] / (UI.LW / UI.K)) * rc.width, rc.top + (q[1] / (UI.LH / UI.K)) * rc.height]; }, q);
    const click = async (q) => { const [x, y] = await toClient(q); await p.mouse.click(x, y); await p.waitForTimeout(400); };
    const padA = async () => { await p.evaluate(() => window.__padSet(0, true)); await p.waitForTimeout(120); await p.evaluate(() => window.__padSet(0, false)); await p.waitForTimeout(400); };
    const isPicked = (s, how) => { assert.ok(s.picked, `${how}: your own system picked (${s.selId} for ${s.here})`); assert.ok(s.lines && s.lines.includes('You are here'), `${how}: its facts in the side panel`); };
    // the pad: H brings the sight onto your own stem, A picks it, A again lets it go
    await p.evaluate(() => { window.__padOn = true; }); await p.waitForTimeout(500);
    await home();
    await padA(); isPicked(await st(), 'pad A on the sight');
    await padA(); assert.equal((await st()).selId, null, 'a second tap lets it go');
    await p.evaluate(() => { window.__padOn = false; }); await p.waitForTimeout(500);
    // the mouse: on its dot (and again, letting it go), on its foot
    await unpick(); await home();
    let s = await st(); assert.ok(s.at && s.foot, 'its dot and its foot placed on the map');
    await click(s.at); isPicked(await st(), 'a click on its dot');
    await click((await st()).at); assert.equal((await st()).selId, null, 'clicked again: let go');
    await unpick(); await home();
    await click((await st()).foot); isPicked(await st(), 'a click on its stem foot');
    // the keys: the down arrow steps to the star nearest where stepping began (the camera on you: your own system)
    await unpick(); await home();
    await p.evaluate(() => { window.__pilot.panel.stepFrom = null; });
    await p.keyboard.press('ArrowDown'); await p.waitForTimeout(400);
    isPicked(await st(), 'the down arrow');
    // a held Enter on it: no route to where you are; B bookmarks it
    const route0 = await p.evaluate(() => JSON.stringify(window.__pilot.session.route || null));
    await p.keyboard.down('Enter'); await p.waitForTimeout(1500); await p.keyboard.up('Enter'); await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => JSON.stringify(window.__pilot.session.route || null)), route0, 'no route plotted to where you are');
    assert.ok((await st()).picked, 'still picked after the hold');
    await p.keyboard.press('b'); await p.waitForTimeout(300);
    assert.ok(await p.evaluate(() => (window.__pilot.profile.bookmarks || []).some((b) => b.sys === window.__pilot.session.scene.sys.id)), 'bookmarked');
    // the search: its own name
    await unpick();
    const name = await p.evaluate(() => window.__pilot.session.scene.sys.name);
    await p.keyboard.press('/'); await p.waitForTimeout(200);
    for (const ch of name.toLowerCase().replace(/[^a-z0-9 ]/g, '').slice(0, 12)) await p.keyboard.press(ch === ' ' ? 'Space' : ch);
    await p.keyboard.press('Enter'); await p.waitForTimeout(1500);
    isPicked(await st(), 'the search');
    // its system map, from the pick
    await p.keyboard.press('2'); await p.waitForTimeout(300);
    assert.deepEqual(await p.evaluate(() => ({ kind: window.__pilot.panel && window.__pilot.panel.kind, sysId: window.__pilot.panel && window.__pilot.panel.sysId })), { kind: 'map', sysId: s.here });
    await ctx.close();
  } finally { await browser.close(); srv.close(); }
});
