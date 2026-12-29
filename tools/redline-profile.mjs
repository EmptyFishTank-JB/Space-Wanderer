// The deep-giant frame profile, for tools/redline-run.mjs --profile (docs/deep-giant-perf/README.md): the survey ship held deep in Mavis 1102's air
// (40 to 84 km under the 1-bar level, as the Redline Burn scenarios fly it), every frame of the game's own loop cut into its parts, with the
// navigation grid off and on:
//   - the renderer's parts (tools/drive-profile-parts.mjs: sky, worlds, models, clouds, weather, layers, post...) on the section timer
//     (src/bench/section-timer.js): their processor ms and, where the card has timer queries (a real card; not SwiftShader), their card ms;
//   - the game's own processor work by module function (the air samples, the gusts, the burn and its margin, the flight step, the fauna, the
//     HUD and its grid, the lightning, the aerostats, the worlds' preparation): each function's self time and its calls a frame. The page's
//     modules are served with those functions wrapped (profileTransform: only for this run; the game's files are not touched);
//   - with --cpuprofile, V8's sampling profile of each leg, the top functions by self time inside the game's frame.
// Two kinds of leg at each place: 'held' (the clock frozen inside the frame, as the scenarios' frame times are measured: the step runs with no
// time passing) and 'live' (the game's own clock: the flight steps by each frame's time).
// Loaded by Node (redline-run.mjs); its page parts are strings and functions handed to the page.

/** The module functions timed, by file: [file, [function names], section]. Only `export function` declarations can be wrapped (their binding is the module's own). */
export const FN_SECTIONS = [
  ['/src/flight/atmosphere.js', ['sampleAir', 'airAt', 'turbulenceAt', 'windShear'], 'air'],
  ['/src/flight/giant-gusts.js', ['gustAt', 'gustShakeCam'], 'gusts'],
  ['/src/flight/redline.js', ['redlineTick', 'redlineAir', 'redlineView', 'redlineSteer', 'redlineAccel'], 'redline'],
  ['/src/flight/redline.js', ['escapeMargin'], 'margin'],
  ['/src/flight/redline-air.js', ['roughAir'], 'redline'],
  ['/src/flight/craft.js', ['flyStep'], 'craft'],
  ['/src/flight/fauna.js', ['faunaStep', 'faunaNear', 'membersOf', 'vesperRaysNear', 'faunaGroupsNear', 'vesperPodsNear', 'groupAt'], 'fauna'],
  ['/src/flight/hudstyles/index.js', ['drawHudAny'], 'hud'],
  ['/src/flight/hud.js', ['gridSky'], 'grid'],
  ['/src/flight/lightning.js', ['boltStart', 'boltGrow', 'growBolt', 'thunderOf', 'hiddenThunder'], 'lightning'],
  ['/src/flight/aerostat.js', ['aerostatsOf', 'aerostatNear', 'spireWorld'], 'aerostats'],
  ['/src/flight/world-prep.js', ['prepTick'], 'prep'],
];

/** A served module's text with its listed functions wrapped for the profile (globalThis.__profWrap, made by PROFILE_INIT), or the text as it was. */
export function profileTransform(urlPath, text) {
  const mine = FN_SECTIONS.filter(([f]) => f === urlPath);
  if (!mine.length) return text;
  const lines = [];
  for (const [, names, section] of mine) {
    for (const n of names) {
      if (!new RegExp(`export (async )?function ${n}\\s*\\(`).test(text)) continue; // (renamed or not a declaration: skipped, the rest go on)
      lines.push(`${n} = globalThis.__profWrap(${JSON.stringify(section)}, ${JSON.stringify(n)}, ${n});`);
    }
  }
  return lines.length ? `${text}\n;if (globalThis.__profWrap) { ${lines.join(' ')} }\n` : text;
}

/**
 * The page's side (an init script): __profWrap (each wrapped call's self time, by section and by function, and its count; nested calls take their
 * own time out of their caller's), the rAF frames on the section timer (window.__dgp.timer, set later), the calls that wait on the card (their
 * time out of the frame's JS, as tools/drive-profile.mjs does it) and the readbacks.
 */
export function profileInit() {
  // (the real clock, taken before the run's hold freezes performance.now inside the frame)
  const pn = performance.now.bind(performance), now = () => pn();
  const D = (window.__dgp = { now, on: false, timer: null, frames: [], card: [], last: 0, wait: 0, fn: {}, fnCalls: {}, sec: {}, stack: [] });
  window.__profWrap = (section, name, f) => {
    if (typeof f !== 'function' || f.__profOf) return f;
    const key = `${section}:${name}`;
    const w = function (...a) {
      if (!D.on) return f.apply(this, a);
      const t0 = now(), S = D.stack;
      S.push(0);
      try { return f.apply(this, a); } finally {
        const all = now() - t0, inner = S.pop(), self = all - inner;
        if (S.length) S[S.length - 1] += all;
        D.fn[key] = (D.fn[key] || 0) + self; D.fnCalls[key] = (D.fnCalls[key] || 0) + 1;
        D.sec[section] = (D.sec[section] || 0) + self;
      }
    };
    w.__profOf = f;
    return w;
  };
  const wrapWait = (proto, name) => { const f = proto && proto[name]; if (!f) return; proto[name] = function (...a) { const t = now(); try { return f.apply(this, a); } finally { D.wait += now() - t; } }; };
  wrapWait(CanvasRenderingContext2D.prototype, 'drawImage'); wrapWait(CanvasRenderingContext2D.prototype, 'getImageData');
  // (the page's picture is put on an OffscreenCanvas's 2D context (card-picture.js): its drawImage is where the frame waits for the card, so it is a wait too)
  if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') { wrapWait(OffscreenCanvasRenderingContext2D.prototype, 'drawImage'); wrapWait(OffscreenCanvasRenderingContext2D.prototype, 'getImageData'); }
  // (the 2D drawing a frame asks for, by call: every fillRect and drawImage is an op the browser's GPU process replays, the same thread that runs the card's calls)
  D.ops = { fill: 0, draw: 0 };
  D.opSites = new Map();
  const site = () => { const L = (new Error().stack || '').split('\n').slice(2).map((l) => (l.match(/\/(src\/[^?#)\s]+?):(\d+):\d+/) || [])).filter((m) => m[1] && !/hudfont\.js$/.test(m[1])); return L.slice(0, 2).map((m) => `${m[1].replace('src/', '')}:${m[2]}`).join(' < ') || '?'; };
  const count = (proto, name, k) => { const f = proto && proto[name]; if (!f) return; proto[name] = function (...a) { const n = ++D.ops[k]; if (D.sites && D.on && k === 'fill' && (n & 15) === 0) { const w = site(); D.opSites.set(w, (D.opSites.get(w) || 0) + 16); } return f.apply(this, a); }; }; // (--opsites: every 16th fillRect's caller kept)
  for (const P of [CanvasRenderingContext2D.prototype, typeof OffscreenCanvasRenderingContext2D !== 'undefined' ? OffscreenCanvasRenderingContext2D.prototype : null]) { count(P, 'fillRect', 'fill'); count(P, 'drawImage', 'draw'); }
  if (typeof WebGL2RenderingContext !== 'undefined') for (const n of ['readPixels', 'finish', 'getError', 'getSyncParameter', 'clientWaitSync']) wrapWait(WebGL2RenderingContext.prototype, n);
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => {
    const T = D.timer;
    if (!T || !D.on) return cb(ts);
    const t0 = now(), w0 = D.wait, ops0 = { ...D.ops }, fn0 = { ...D.sec }, calls0 = { ...D.fnCalls }, self0 = { ...D.fn };
    T.beginFrame(D.frames.length);
    try { cb(ts); } finally {
      const r = T.endFrame();
      if (r && Object.keys(r.calls).length) {
        const st = window.__pilot && window.__pilot.dev && window.__pilot.dev.stats ? window.__pilot.dev.stats() : null, gf = st && st.gpuFrame;
        const d = (A, B) => { const o = {}; for (const k of Object.keys(A)) { const v = A[k] - (B[k] || 0); if (v) o[k] = v; } return o; };
        D.frames.push({ tag: r.tag, gap: D.last ? t0 - D.last : 0, js: Math.max(0, now() - t0 - (D.wait - w0)), wait: D.wait - w0, cpu: r.cpu, fn: d(D.sec, fn0), self: d(D.fn, self0), calls: d(D.fnCalls, calls0), card: !!(gf && gf.tail), readPixels: gf ? gf.readPixels || 0 : -1, syncs: gf && gf.syncs ? gf.syncs.length : 0, fx: D.fx ? D.fx() : null, ops: { fill: D.ops.fill - ops0.fill, draw: D.ops.draw - ops0.draw } });
        D.last = t0;
      }
      for (const c of T.poll()) D.card.push(c);
    }
  });
}

/** The places profiled: the Redline Burn scenarios' (km under the 1-bar level, lat, lon in rad). */
export const SPOTS = [
  { id: 'deep40', depth: 40, lat: 0.27, lon: 1.0 },
  { id: 'storm68', depth: 68, lat: 0.272, lon: 0.798 },
  { id: 'deep84', depth: 84, lat: -0.4, lon: 2.0 },
];

const q = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const r2 = (x) => Math.round(x * 100) / 100;
const mean = (a) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);

/**
 * The legs, on the page p (the game loaded, held as redline-run.mjs holds it), with place(o) (redline-run's: the ship put deep). opts: { real, seconds,
 * spots (ids), grids ([false, true]), modes (['held', 'live']), cpuprofile (a folder, or ''), shots (a folder for each leg's last picture, or ''),
 * ctx (the browser context, for the CDP profiler), summarize, log, fs, path }. Returns { card: timer queries on?, legs: [...] }.
 */
export async function runProfile(p, place, opts) {
  const { real, seconds = 8, cpuprofile = '', ctx, summarize, log = console.log, fs, path } = opts;
  const spots = SPOTS.filter((s) => !opts.spots || opts.spots.includes(s.id));
  const grids = opts.grids || [false, true], modes = opts.modes || ['held', 'live'];
  const avail = await p.evaluate(async (finish) => {
    const { createSectionTimer } = await import('/src/bench/section-timer.js'), { gpuDevice } = await import('/src/render/gpu/context.js'), P = await import('/tools/drive-profile-parts.mjs');
    const dev = gpuDevice(), D = window.__dgp, T = createSectionTimer({ gl: dev && dev.gl, now: () => D.now() - D.wait });
    const done = await P.wrapParts(T, window.__pilot);
    D.timer = T;
    // (--finish: the card made to finish before every part is entered or left, so the time it takes lands in the part that asked for the work: SwiftShader's card split by part)
    if (finish && dev && dev.gl) {
      // (a one-pixel read from a little framebuffer of the tool's own: gl.finish does not make Chrome's SwiftShader do the work, a read does; quiet: not the game's readback)
      const gl = dev.gl, en = T.enter, lv = T.leave, px = new Uint8Array(4), fb = gl.createFramebuffer(), tx = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tx); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.bindTexture(gl.TEXTURE_2D, null);
      const was = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tx, 0); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was);
      const fin = () => { const w0 = D.wait, rb = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), tb = gl.getParameter(gl.TEXTURE_BINDING_2D); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb); (window.__swReadbackQuiet || ((f) => f()))(() => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rb); void tb; D.wait = w0; };
      T.enter = (...a) => { fin(); return en(...a); }; T.leave = (...a) => { fin(); return lv(...a); };
    } // (its wait not taken off: it is the part's card work here)
    // (the lightning's share of the frame: the lights in the march, the stretches drawn, the bolts alive; a flash caught when the clock is held stays lit every frame)
    const GA = (await import('/src/flight/gpu-air-draw.js')).gpuAir;
    D.fx = () => { const R = window.__pilot.renderer, S = (R && R.stats) || {}, A = GA(); return { lights: A ? A.flashN || 0 : 0, segs: (S.flashSegs || 0) + (S.tleSegs || 0), bolts: R && R.bolts ? R.bolts.length : 0, air: S.gpuAir ? S.gpuAir.layers || 1 : 0 }; };
    return { card: T.available, wrapped: done.length };
  }, !!opts.finish);
  if (opts.opsites) await p.evaluate(() => { window.__dgp.sites = true; });
  log(`profile: card times ${avail.card ? 'on (timer queries)' : 'unavailable (no timer queries: SwiftShader; processor times only)'}; renderer parts wrapped: ${avail.wrapped}`);
  const legs = [];
  for (const spot of spots) {
    for (const grid of grids) {
      for (const mode of modes) {
        await place({ depth: spot.depth, lat: spot.lat, lon: spot.lon, pitch: 0 });
        await p.evaluate(async ([grid, mode]) => {
          const G = await import('/src/render/graphics.js');
          G.setGfx('navGrid', grid);
          window.__still = mode === 'held';
          window.__stillAt = undefined;
          if (mode === 'live') window.__pilot.session.ship.throttle = 0.6;
        }, [grid, mode]);
        // the first step at the place (the burn's state, the margin, the fauna's groups made), then a warm second unrecorded
        await p.evaluate(() => window.__pilot.step(1 / 30));
        await p.waitForTimeout(real ? 1500 : 4000);
        let cdp = null;
        if (cpuprofile && ctx) { cdp = await ctx.newCDPSession(p); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
        const i0 = await p.evaluate(() => { const D = window.__dgp; D.opSites.clear(); D.on = true; D.last = 0; return D.frames.length; });
        await p.waitForTimeout(seconds * 1000);
        await p.evaluate(() => { window.__dgp.on = false; });
        let prof = null;
        if (cdp) { prof = (await cdp.send('Profiler.stop')).profile; await cdp.detach().catch(() => {}); }
        await p.waitForTimeout(real ? 300 : 800); // (the last frames' card queries come in)
        const got = await p.evaluate((i0) => { const D = window.__dgp, fr = D.frames.slice(i0), tags = new Set(fr.map((f) => f.tag)); return { fr, card: D.card.filter((c) => tags.has(c.tag)), alt: (() => { const s = window.__pilot.session, sh = s.ship, b = s.scene.byId[sh.fr.id]; return Math.hypot(...sh.p) - b.R; })() }; }, i0);
        const L = legOf(spot.id, grid, mode, got, summarize);
        if (opts.opsites) L.opSites = await p.evaluate((n) => [...window.__dgp.opSites].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => [k, Math.round(v / Math.max(1, n))]), L.frames + 1);
        if (opts.shots) { fs.mkdirSync(opts.shots, { recursive: true }); L.shot = path.join(opts.shots, `profile-${spot.id}-${grid ? 'grid' : 'nogrid'}-${mode}.png`); await p.screenshot({ path: L.shot }); }
        if (prof) { L.top = topFunctions(prof); if (fs) { fs.mkdirSync(cpuprofile, { recursive: true }); fs.writeFileSync(path.join(cpuprofile, `${spot.id}-${grid ? 'grid' : 'nogrid'}-${mode}.cpuprofile`), JSON.stringify(prof)); } }
        // (and with the grid on, the nose pitched 60 degrees up: the dome's lines overhead, as the quiet grid in a giant's air keeps them)
        if (opts.shots && grid && mode === 'held') {
          await place({ depth: spot.depth, lat: spot.lat, lon: spot.lon, pitch: 60 });
          await p.evaluate(() => { window.__still = true; window.__stillAt = undefined; window.__pilot.step(1 / 30); });
          await p.waitForTimeout(real ? 600 : 2500);
          L.shotUp = path.join(opts.shots, `profile-${spot.id}-grid-up.png`); await p.screenshot({ path: L.shotUp });
        }
        printLeg(L, log);
        legs.push(L);
      }
    }
  }
  await p.evaluate(async () => { (await import('/src/render/graphics.js')).setGfx('navGrid', false); window.__still = true; }); // (back to the default: off)
  return { card: avail.card, legs };
}

function legOf(spot, grid, mode, { fr, card, alt }, summarize) {
  const frames = fr.slice(1), gaps = frames.map((f) => f.gap).filter((g) => g > 0), js = frames.map((f) => f.js);
  const parts = summarize(frames.map((f) => f.cpu)), cardS = summarize(card.map((c) => c.card)), fn = summarize(frames.map((f) => f.fn)), self = summarize(frames.map((f) => f.self));
  const calls = {};
  for (const f of frames) for (const [k, v] of Object.entries(f.calls)) calls[k] = (calls[k] || 0) + v;
  const L = { spot, grid, mode, alt: r2(alt), frames: frames.length, gap: { median: r2(q(gaps, 0.5)), p90: r2(q(gaps, 0.9)) }, js: { median: r2(q(js, 0.5)), mean: r2(mean(js)), p90: r2(q(js, 0.9)) },
    wait: r2(mean(frames.map((f) => f.wait))), readbacks: frames.reduce((s, f) => s + Math.max(0, f.readPixels), 0), syncFrames: frames.filter((f) => f.syncs > 0).length, cardFrames: frames.filter((f) => f.card).length,
    ops: (() => { const o = frames.map((f) => f.ops).filter(Boolean); return o.length ? { fill: Math.round(mean(o.map((x) => x.fill))), draw: Math.round(mean(o.map((x) => x.draw))) } : null; })(),
    flash: (() => { const fx = frames.map((f) => f.fx).filter(Boolean); return fx.length ? { lit: fx.filter((x) => x.lights > 0 || x.segs > 0).length, lights: r2(mean(fx.map((x) => x.lights))), segs: r2(mean(fx.map((x) => x.segs))), bolts: r2(mean(fx.map((x) => x.bolts))), airLayers: r2(mean(fx.map((x) => x.air || 0))) } : null; })(),
    card: card.length ? { frames: card.length, median: r2(q(card.map((c) => c.total), 0.5)), p90: r2(q(card.map((c) => c.total), 0.9)) } : null, parts: {}, sections: {}, functions: {} };
  for (const k of new Set([...Object.keys(parts), ...Object.keys(cardS)])) L.parts[k] = { cpu: parts[k] ? r2(parts[k].mean) : 0, card: cardS[k] ? r2(cardS[k].mean) : null };
  for (const [k, v] of Object.entries(fn)) L.sections[k] = r2(v.mean);
  for (const [k, v] of Object.entries(self)) L.functions[k] = { ms: Math.round(v.mean * 1000) / 1000, calls: Math.round((calls[k] || 0) / Math.max(1, frames.length) * 10) / 10 };
  return L;
}

function printLeg(L, log) {
  log(`\n${L.spot} grid ${L.grid ? 'ON' : 'off'} ${L.mode}: ${L.frames} frames at ${L.alt.toFixed(1)} km  frame gap median ${L.gap.median} p90 ${L.gap.p90} ms  JS median ${L.js.median} mean ${L.js.mean} p90 ${L.js.p90}  waiting on the card ${L.wait} ms/frame  readbacks ${L.readbacks}  sync frames ${L.syncFrames}${L.card ? `  card median ${L.card.median} p90 ${L.card.p90}` : ''}${L.cardFrames < L.frames ? `  (only ${L.cardFrames} of ${L.frames} frames were the card's)` : ''}`);
  if (L.ops) log(`  2D ops a frame: fillRect ${L.ops.fill}, drawImage ${L.ops.draw}`);
  if (L.opSites) log(`  fillRect by caller (a frame, sampled):  ${L.opSites.map(([k, v]) => `${k} ${v}`).join(', ')}`);
  if (L.flash) log(`  lightning: ${L.flash.lit} of ${L.frames} frames lit, lights in the march ${L.flash.lights} a frame, stretches drawn ${L.flash.segs}, bolts alive ${L.flash.bolts}, the air's layers on the card ${L.flash.airLayers} (0: not on the card)`);
  log(`  renderer parts (ms a frame):  ${Object.entries(L.parts).sort((a, b) => (b[1].cpu + (b[1].card || 0)) - (a[1].cpu + (a[1].card || 0))).map(([k, v]) => `${k} ${v.cpu.toFixed(2)}${v.card == null ? '' : `/${v.card.toFixed(2)} card`}`).join(', ')}`);
  log(`  game sections (self ms a frame):  ${Object.entries(L.sections).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ')}`);
  log(`  functions (self ms, calls a frame):  ${Object.entries(L.functions).slice(0, 14).map(([k, v]) => `${k} ${v.ms.toFixed(3)} x${v.calls}`).join(', ')}`);
  if (L.top) log(`  V8 top (self ms over the leg, in the frame):  ${L.top.slice(0, 16).map(([k, ms]) => `${k} ${ms.toFixed(0)}`).join(', ')}`);
}

/** A V8 .cpuprofile's samples inside the game's frame (src/render/app.js frame), by function (self time), less the calls that wait on the card. */
export function topFunctions(prof) {
  const byId = new Map(prof.nodes.map((n) => [n.id, n])), parent = new Map();
  for (const n of prof.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const WAIT = /^(drawImage|getError|finish|readPixels|getImageData|\(program\)|\(idle\))$/, inFrame = new Map();
  const frameOf = (id) => { if (inFrame.has(id)) return inFrame.get(id); let v = false; for (let k = id; k; k = parent.get(k)) { const c = byId.get(k).callFrame; if (c.functionName === 'frame' && /render\/app\.js/.test(c.url)) { v = true; break; } } inFrame.set(id, v); return v; };
  const fns = new Map();
  let idle = 0, gc = 0;
  for (let i = 0; i < prof.samples.length; i++) {
    const n = byId.get(prof.samples[i]), dt = (prof.timeDeltas[i] || 0) / 1000;
    if (n && n.callFrame.functionName === '(garbage collector)') gc += dt;
    if (n && /^\((program|idle)\)$/.test(n.callFrame.functionName)) idle += dt;
    if (!n || WAIT.test(n.callFrame.functionName) || !frameOf(n.id)) continue;
    const c = n.callFrame, k = `${c.functionName || '(anon)'} ${(c.url || '').replace(/^.*\/(src|tools)\//, '')}:${c.lineNumber + 1}`;
    fns.set(k, (fns.get(k) || 0) + dt);
  }
  const out = [...fns].sort((a, b) => b[1] - a[1]).slice(0, 40);
  out.unshift(['(gc, all)', gc], ['(program and idle, all)', idle]);
  return out;
}
