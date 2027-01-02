// Zero readbacks on the card path (docs/DECISIONS.md; docs/gpu-everything/readback-hunt.md): a normal frame of the game calls nothing that brings anything back from the
// card or waits for it. Checked three ways:
//  - the readback watch (src/render/gpu/readback-watch.js) counts every such call on a card's context made inside the game's frame, whoever made it, and the frame's own
//    counts (stats.gpuFrame.readbacks, what the shot and cost tools print) take them in; gl-check.js asks the card for errors a bounded number of times per pass;
//  - every call site in src/ of an API that can read back or wait (readPixels, getBufferSubData, fenceSync, clientWaitSync, getSyncParameter, gl.finish, getError,
//    getImageData, toDataURL, toBlob, convertToBlob, createImageBitmap) is one of those listed here with why it is not a normal frame's; a new one fails until it is
//    looked at and listed;
//  - the real game on the card path (renderer=gpu&gpuframe=1, SwiftShader in Chromium; skipped where Playwright is not installed), in open flight: its frames, after
//    settling, call none of those APIs (tools/readback-hunt-lib.mjs huntProbe), their stats.gpuFrame says 0 readbacks, and a readPixels slipped into a frame is counted there.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readbackWatch, watchGl, quiet, frameBegin, frameEnd, takeStrays, strayReadbacks, noteReadback, cpuContext } from '../src/render/gpu/readback-watch.js';
import { glError, setGlCheck, resetGlCheck, GL_CHECK_BUDGET, GL_CHECK_DRAWS } from '../src/render/gpu/gl-check.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('the readback watch counts a card context\'s readbacks and waits inside the frame only, and not those made quietly', () => {
  takeStrays();
  const calls = [];
  const gl = { readPixels: () => calls.push('rp'), getBufferSubData: () => calls.push('bs'), clientWaitSync: () => 0, getSyncParameter: () => 0, finish: () => {}, getError: () => 0, drawArrays: () => {} };
  watchGl(watchGl(gl)); // (twice: wrapped once)
  gl.readPixels(); // (outside a frame: a tool's, not counted)
  frameBegin();
  gl.readPixels(); gl.getBufferSubData(); gl.clientWaitSync(); gl.getSyncParameter(); gl.finish(); gl.getError(); gl.drawArrays();
  quiet(() => gl.readPixels()); // (the frame's own trip, counted by frame.js)
  noteReadback('cardToCpu', 'a test');
  frameEnd();
  assert.deepEqual(calls, ['rp', 'rp', 'bs', 'rp'], 'every call still reaches the context');
  const s = takeStrays();
  assert.deepEqual({ ...s, sites: undefined }, { readPixels: 1, bufferReads: 1, waits: 3, glErrors: 1, cardToCpu: 1, cardReads: 0, sites: undefined });
  assert.equal(strayReadbacks(s), 3, 'a readPixels, a buffer read and a copy into a processor canvas: three readbacks');
  assert.ok(s.sites.some(([k]) => k.startsWith('readPixels ')) && s.sites.some(([k]) => k === 'cardToCpu a test'));
  assert.equal(strayReadbacks(takeStrays()), 0, 'taken: counting starts again');
  assert.equal(readbackWatch.inFrame, false);
  assert.equal(cpuContext({ getContextAttributes: () => ({ willReadFrequently: true }) }), true);
  assert.equal(cpuContext({ getContextAttributes: () => ({ willReadFrequently: false }) }), false);
  assert.equal(cpuContext(null), false);
});

test('a pass whose key changes every frame (a box\'s size in a climb) asks the card for errors a bounded number of times', () => {
  resetGlCheck(); setGlCheck(false);
  let asked = 0;
  const gl = { NO_ERROR: 0, getError: () => { asked++; return 0; }, isContextLost: () => false }, pass = {};
  for (let i = 0; i < 2000; i++) glError(pass, gl, `${100 + i}x${50 + (i % 7)}`);
  assert.equal(asked, GL_CHECK_BUDGET, 'the budget, not a draw in every frame');
  // (an error found starts the pass's counting again: it is asked about until clean again)
  let err = 1282;
  const gl2 = { NO_ERROR: 0, getError: () => { asked++; const e = err; err = 0; return e; }, isContextLost: () => false };
  asked = 0;
  const p2 = {};
  for (let i = 0; i < 100; i++) glError(p2, gl2, 'k');
  assert.equal(asked, GL_CHECK_DRAWS + 2, 'the first draws, the error, the drain after it, and the draws after it'); // (+2, not +1: a found error now drains the flags left with it, one more ask: gl-check.js, docs/engine/gl-probe.md)
  setGlCheck(null); resetGlCheck();
});

// Every call site in src/ of an API that can read back or wait, file -> { api: count }, each with why it is not part of a normal frame. A new site fails here until it is
// looked at (is it in a frame? does it read the card?) and listed.
const KNOWN = {
  'src/flight/flora-assets.js': { createImageBitmap: 1 }, // the plants' atlas decoded from its PNG once, at load (a fetched file, not a canvas)
  'src/render/spritechar.js': { createImageBitmap: 1, getImageData: 1 }, // a sprite sheet decoded once at load, read from a canvas of its own
  'src/flight/gpu-air-draw.js': { getError: 1 }, // warm(): the shader tried once when built
  'src/flight/gpu-air-hd.js': { finish: 1 }, // o.finish: the timing tools' option only
  'src/flight/gpu-models-draw.js': { getError: 2 }, // the atlas allocated once in the warm-up (an allocation that may fail)
  'src/flight/gpu-rings-draw.js': { getError: 1 }, // warm()
  'src/flight/gpu-under-draw.js': { getError: 1 }, // warm()
  'src/flight/gpu-sea-draw.js': { readPixels: 3 }, // debugWaves, debugShadow, debugWeather: tools and tests only
  'src/flight/hud.js': { getImageData: 1 }, // a world's painted surface read once per target and color for its hologram (a processor canvas), cached
  'src/render/app.js': { getImageData: 2 }, // the processor's own effects on a canvas kept in memory (picturePasses, the motion blur's 8 x 8 likeness): never on the card's canvas, readback-watch counts it if so
  'src/render/celestial.js': { getImageData: 1 }, // the processor's star disc on the cameras' canvases (the processor's renderer)
  'src/render/eva.js': { getImageData: 1 }, // the EVA camera's heat shimmer (a processor feed)
  'src/render/feed.js': { getImageData: 1 }, // the cameras' privacy mosaic (a processor feed)
  // ('src/render/gpu/bubbles-gl.js' was listed here: removed 2026-12-29 with the bubble view)
  'src/render/gpu/compose-gl.js': { getError: 1 }, // warm()
  'src/render/gpu/frame-hdr.js': { readPixels: 1, getError: 1 }, // probeHdr: once, when the card is made
  'src/flight/water-reflect-view.js': { readPixels: 2 }, // (added with the water reflections: reflectCapture, the shot tool's --debug pictures only, never in a frame)
  'src/render/gpu/frame.js': { readPixels: 6 }, // toCpu (a frame the processor must finish: counted in stats.gpuFrame.readbacks) and capture (a screenshot)
  'src/render/gpu/gl-probe.js': { getError: 1 }, // (added with the GL probe: ?glprobe=1 only, dev, a getError after every call; off, nothing is wrapped. Its calls go through the prototype, so the pattern does not count them)
  'src/render/gpu/gl-check.js': { getError: 2 }, // glError (a pass's first draws, bounded: GL_CHECK_BUDGET) and drainGl before a one-time check
  'src/render/gpu/haze-gl.js': { finish: 1 }, // opts.finish: timing tools only
  'src/render/gpu/mapgeo-gl.js': { finish: 1 }, // opts.finish: timing tools only
  'src/render/gpu/post-gl.js': { readPixels: 2, getError: 2 }, // readSnapshot (a card trouble's way out), the eye read for the tools; warm() twice
  'src/ui/cursor.js': { toDataURL: 1 }, // the mouse cursor's picture made once
  'src/ui/pilot/view.js': { getImageData: 1 }, // the Beetle's aft camera read at 10 Hz on the processor's path only (on the card it is a texture: rearCard)
  'src/walk/interior-gl.js': { getError: 1 }, // warm()
  'src/walk/textures.js': { getImageData: 4 }, // the interior's textures made once from canvases of their own
};
const API = { readPixels: /\.readPixels\(/g, getBufferSubData: /\.getBufferSubData\(/g, clientWaitSync: /\.clientWaitSync\(/g, fenceSync: /\.fenceSync\(/g, getSyncParameter: /\.getSyncParameter\(/g, finish: /\bgl\.finish\(\)/g, getError: /\.getError\(\)/g, toDataURL: /\.toDataURL\(/g, toBlob: /\.toBlob\(/g, convertToBlob: /\.convertToBlob\(/g, createImageBitmap: /\bcreateImageBitmap\(/g, getImageData: /\.getImageData\(/g };

test('every call in src/ that can read back from the card or wait for it is a known one, outside the normal frame', () => {
  const found = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.js') && !p.endsWith('readback-watch.js')) {
        const s = fs.readFileSync(p, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
        for (const [k, re] of Object.entries(API)) { const n = (s.match(re) || []).length; if (n) (found[path.relative(ROOT, p).split(path.sep).join('/')] ||= {})[k] = n; }
      }
    }
  };
  walk(path.join(ROOT, 'src'));
  const extra = [];
  for (const [f, apis] of Object.entries(found)) for (const [k, n] of Object.entries(apis)) if (n > ((KNOWN[f] || {})[k] || 0)) extra.push(`${f}: ${k} x${n} (known ${(KNOWN[f] || {})[k] || 0})`);
  assert.deepEqual(extra, [], 'a new call that can read back or wait: keep it out of the frame (or move the work to the card), then list it in KNOWN with why');
});

test('a normal frame on the card path calls nothing that reads back or waits, and a readPixels slipped into one is counted in its stats', { timeout: 900000 }, async (t) => {
  let chromium, launchOptions, huntProbe;
  try {
    ({ loadChromium: chromium, launchOptions } = await import(pathToFileURL(path.join(ROOT, 'tools/browser-launch.mjs')).href));
    ({ huntProbe } = await import(pathToFileURL(path.join(ROOT, 'tools/readback-hunt-lib.mjs')).href));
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
    const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('space-wanderer.uiSize', '1'); localStorage.setItem('space-wanderer.hudStyle', 'classic'); } catch { /* fine */ } });
    await ctx.addInitScript(huntProbe);
    // (the game's own account of each frame, read when its callback ends: the most readbacks and readPixels any frame said it made)
    await ctx.addInitScript(() => {
      const G = (window.__gf = { frames: 0, readbacks: 0, readPixels: 0, waits: 0, strayReadPixels: 0, on: false });
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => raf((ts) => { try { cb(ts); } finally { try { const g = G.on && window.__pilot && window.__pilot.dev.stats().gpuFrame; if (g) { G.frames++; G.readbacks = Math.max(G.readbacks, g.readbacks || 0); G.readPixels = Math.max(G.readPixels, g.readPixels || 0); G.waits = Math.max(G.waits, g.waits || 0); G.strayReadPixels += (g.strays && g.strays.readPixels) || 0; } } catch { /* fine */ } } });
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(600000);
    await p.goto(`http://127.0.0.1:${srv.address().port}/?skipmenu=1&renderer=gpu&gpuframe=1&system=mw1:0.-1.-1.4`);
    await p.waitForFunction(() => window.__pilot && window.__pilot.session && window.__pilot.session.scene, null, { timeout: 600000 });
    const on = await p.waitForFunction(() => window.__pilot.dev.frameOn(), null, { timeout: 300000 }).then(() => true, () => false);
    if (!on) { t.skip('the card frame did not come on (no WebGL2 here)'); return; }
    // (open flight over p4, the chase view: tools/gpu-audit.mjs flyAt's)
    await p.evaluate(async () => {
      const W = await import('/src/flight/world3d.js'), pl = window.__pilot, s = pl.session, body = s.scene.byId.p4, sh = s.ship, V = W.v3;
      if (s.fcam) pl.leaveFreeCam();
      if (pl.flying !== 'ship') pl.takeHelm();
      const sun = V.norm(V.mul(body.c, -1)), side = V.norm(V.cross(sun, [0, 0, 1])), out = V.norm(V.add(sun, V.mul(side, 0.6)));
      sh.dock = null; s.inside = false; s.look = null; s.noEncounters = true;
      sh.fr = { kind: 'spin', id: body.id }; sh.mode = 'normal'; sh.gear = false; sh.throttle = 0;
      const P = V.mul(W.toBody(body, out), body.R * 2.5), f = V.norm(V.mul(P, -1)), r = V.norm(V.cross(f, [0, 0, 1])), u = V.cross(r, f);
      sh.p = P; sh.v = V.mul(f, 0.3); Object.assign(sh, { f, r, u });
      pl.dev.setView('ship', 'chase');
    });
    await p.waitForTimeout(5000);
    await p.evaluate(() => { window.__hunt.start(); window.__gf.on = true; });
    await p.waitForFunction(() => window.__hunt.frames >= 30, null, { timeout: 300000, polling: 500 });
    const rep = await p.evaluate(() => window.__hunt.stop()), gf = await p.evaluate(() => ({ ...window.__gf }));
    const bad = rep.rows.filter((r) => r.inFrame > 0 && (r.kind === 'readback'
      ? !(r.api === 'drawImage' && /^card \d+x\d+ into maybe card/.test(r.extra)) && !(r.api === 'getImageData' && /^cpu /.test(r.extra) && !/holds a card picture/.test(r.extra))
      : ['finish', 'clientWaitSync', 'getSyncParameter', 'fenceSync', 'getBufferSubData', 'getQueryParameter'].includes(r.api)));
    assert.deepEqual(bad.map((r) => `${r.kind} ${r.api} [${r.extra}] @ ${r.site} x${r.inFrame}`), [], 'nothing read back or waited for in a normal frame');
    const errs = rep.rows.filter((r) => r.api === 'getError' && r.inFrame > 0).reduce((n, r) => n + r.frames, 0);
    assert.ok(errs <= Math.ceil(rep.frames * 0.1), `getError in ${errs} of ${rep.frames} frames: the passes ask only for their first draws (gl-check.js)`);
    assert.ok(gf.frames > 0, 'the card\'s frame drew');
    assert.equal(gf.readbacks, 0, 'stats.gpuFrame.readbacks: 0 in every frame');
    assert.equal(gf.readPixels, 0, 'stats.gpuFrame.readPixels: 0 in every frame');
    // (a readPixels slipped into the frame by something that is not the frame's own: the frame's counts see it)
    const caught = await p.evaluate(async () => {
      const C = await import('/src/render/gpu/context.js'), RP = await import('/src/flight/render-post.js'), gl = C.gpuDevice().gl, G = RP.GraphicsRenderer.prototype, render = G.render;
      let left = 1;
      G.render = function (...a) { if (left > 0) { left--; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); } return render.apply(this, a); };
      window.__gf.strayReadPixels = 0; window.__gf.readbacks = 0;
      const f0 = window.__gf.frames;
      while (window.__gf.frames < f0 + 4) await new Promise((ok) => setTimeout(ok, 100));
      G.render = render;
      return { strays: window.__gf.strayReadPixels, readbacks: window.__gf.readbacks };
    });
    assert.ok(caught.strays >= 1 && caught.readbacks >= 1, `the slipped readPixels counted in stats.gpuFrame (${JSON.stringify(caught)})`);
  } finally { await browser.close(); srv.close(); }
});
