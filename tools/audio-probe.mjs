// The audio probe for the browser-driven play tests (tools/mavis-playtest.mjs, tools/climb-probe.mjs): what the page's Web Audio is doing,
// read once a second or once a step, to find a sound that runs away or a bad value that reaches the audio thread (the climb out of Mavis
// 1102's storm deck crashed the page on the owner's card, 2026-12-28, the AudioContext reporting an error first: README, "The audio's guard").
//
//   await context.addInitScript(AUDIO_PROBE_INIT);        // before the page's own scripts: wraps the Web Audio API
//   await page.evaluate(WRAP_SOUND);                      // once window.__pilot is up: counts the game's sound.play calls by name
//   const r = await readAudioProbe(page);                 // the readings since the last read (and the totals)
//
// What it counts: the nodes made (by kind), the ones alive (a source until it ends, any node until it's garbage collected: a
// FinalizationRegistry), the AudioParam calls (setValueAtTime, the ramps, setTargetAtTime, setValueCurveAtTime, the .value setter) and
// among them every value that is not finite (NaN, Infinity) or outside the param's range (with where it came from), the context's state
// changes and errors, and the JS heap (performance.memory). It changes nothing the page does: each call goes on to the real one.

/** Runs in the page before its scripts (addInitScript). Leaves window.__audioProbe. */
export function AUDIO_PROBE_INIT() {
  if (window.__audioProbe || typeof BaseAudioContext === 'undefined') return;
  const P = (window.__audioProbe = {
    created: {}, live: {}, startedSrc: 0, endedSrc: 0, gcNodes: 0, disconnects: 0,
    paramCalls: 0, curveCalls: 0, nonFinite: 0, outOfRange: 0, samples: [], rangeSamples: [],
    states: [], errors: [], plays: {}, playsTotal: 0, ctxs: 0, last: null, buffers: 0, bufferMB: 0, convolverSets: 0, frames: 0,
  });
  // the frames drawn (a sound set once a frame is set as often as the card draws: uncapped on the owner's card)
  { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (fn) => raf((t) => { P.frames++; return fn(t); }); }
  const reg = typeof FinalizationRegistry === 'function' ? new FinalizationRegistry((kind) => { P.live[kind] = (P.live[kind] || 1) - 1; P.gcNodes++; }) : null;
  const where = () => String(new Error().stack || '').split('\n').slice(3, 7).map((l) => l.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+/, '')).join(' < ');
  const note = (list, x) => { if (list.length < 40) list.push(x); };
  // the nodes: each create* counted, a source's start and end, every node until it's collected
  for (const name of Object.getOwnPropertyNames(BaseAudioContext.prototype)) {
    if (!/^create(?!PeriodicWave|Buffer$)/.test(name) || typeof BaseAudioContext.prototype[name] !== 'function') continue;
    const real = BaseAudioContext.prototype[name], kind = name.slice(6);
    BaseAudioContext.prototype[name] = function (...a) {
      const n = real.apply(this, a);
      P.created[kind] = (P.created[kind] || 0) + 1; P.live[kind] = (P.live[kind] || 0) + 1;
      if (reg) reg.register(n, kind);
      return n;
    };
  }
  { const real = BaseAudioContext.prototype.createBuffer; BaseAudioContext.prototype.createBuffer = function (ch, n, sr) { P.buffers++; P.bufferMB += (ch * n * 4) / 1048576; return real.call(this, ch, n, sr); }; }
  if (typeof ConvolverNode !== 'undefined') { const d = Object.getOwnPropertyDescriptor(ConvolverNode.prototype, 'buffer'); if (d && d.set) Object.defineProperty(ConvolverNode.prototype, 'buffer', { configurable: true, enumerable: d.enumerable, get: d.get, set(b) { P.convolverSets++; d.set.call(this, b); } }); }
  // (an AudioBufferSourceNode has a start of its own, so each prototype that owns one is wrapped)
  for (const C of ['AudioScheduledSourceNode', 'AudioBufferSourceNode', 'OscillatorNode', 'ConstantSourceNode']) {
    const proto = window[C] && window[C].prototype;
    if (!proto || !Object.prototype.hasOwnProperty.call(proto, 'start')) continue;
    const start = proto.start;
    proto.start = function (...a) { P.startedSrc++; this.addEventListener('ended', () => { P.endedSrc++; }, { once: true }); return start.apply(this, a); };
  }
  const disc = AudioNode.prototype.disconnect;
  AudioNode.prototype.disconnect = function (...a) { P.disconnects++; return disc.apply(this, a); };
  // the params: every value checked on its way in
  const check = (param, method, vals) => {
    P.paramCalls++;
    for (const v of vals) {
      if (typeof v === 'number' && !Number.isFinite(v)) { P.nonFinite++; note(P.samples, { method, v: String(v), at: where() }); return; }
    }
    const v = vals[0];
    if (typeof v === 'number' && param && (v < param.minValue || v > param.maxValue)) { P.outOfRange++; note(P.rangeSamples, { method, v, min: param.minValue, max: param.maxValue, at: where() }); }
  };
  const AP = AudioParam.prototype;
  for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues', 'cancelAndHoldAtTime']) {
    const real = AP[m];
    if (typeof real !== 'function') continue;
    AP[m] = function (...a) { if (m.startsWith('cancel')) check(null, m, a); else check(this, m, a); return real.apply(this, a); };
  }
  { const real = AP.setValueCurveAtTime; AP.setValueCurveAtTime = function (curve, t, d) { P.curveCalls++; let bad = false; if (curve) for (const x of curve) if (!Number.isFinite(x)) { bad = true; break; } check(this, 'setValueCurveAtTime', bad ? [NaN, t, d] : [curve && curve.length ? curve[0] : 0, t, d]); return real.call(this, curve, t, d); }; }
  { const d = Object.getOwnPropertyDescriptor(AP, 'value'); Object.defineProperty(AP, 'value', { configurable: true, enumerable: d.enumerable, get: d.get, set(v) { check(this, 'value', [v]); d.set.call(this, v); } }); }
  // the contexts: their state changes and errors (Chrome: "The AudioContext encountered an error from the audio device or the WebAudio renderer")
  for (const C of ['AudioContext', 'webkitAudioContext']) {
    const Real = window[C];
    if (typeof Real !== 'function' || Real.__probed) continue;
    const Probed = class extends Real {
      constructor(...a) {
        super(...a);
        P.ctxs++;
        const t0 = performance.now();
        this.addEventListener('statechange', () => P.states.push({ s: +((performance.now() - t0) / 1000).toFixed(1), state: this.state }));
        this.addEventListener('error', (e) => P.errors.push({ s: +((performance.now() - t0) / 1000).toFixed(1), msg: String((e && (e.message || (e.error && e.error.message))) || 'error event') }));
      }
    };
    Probed.__probed = true;
    window[C] = Probed;
  }
}

/** Runs in the page once window.__pilot is up: the game's one-shots counted by name (and its thunder and Redline calls). */
export function WRAP_SOUND() {
  const P = window.__audioProbe, s = window.__pilot && window.__pilot.sound;
  if (!P || !s || s.__probed) return !!(s && s.__probed);
  s.__probed = true;
  const count = (name) => { P.plays[name] = (P.plays[name] || 0) + 1; P.playsTotal++; };
  const play = s.play; s.play = function (name, o) { count(String(name)); return play.call(this, name, o); };
  const thunder = s.thunder; if (thunder) s.thunder = function (th, o) { count('(thunder)'); return thunder.call(this, th, o); };
  return true;
}

/** The page's JS heap now (MB), exactly (CDP's Performance metrics; performance.memory is rounded and cached unless the browser is told otherwise), or null. */
const cdps = new WeakMap();
export async function preciseHeapMB(page) {
  try {
    let s = cdps.get(page);
    if (!s) { s = await page.context().newCDPSession(page); await s.send('Performance.enable'); cdps.set(page, s); }
    const m = (await s.send('Performance.getMetrics')).metrics, v = (n) => (m.find((x) => x.name === n) || {}).value;
    return { used: +(v('JSHeapUsedSize') / 1048576).toFixed(1), total: +(v('JSHeapTotalSize') / 1048576).toFixed(1), nodes: v('Nodes'), listeners: v('JSEventListeners') };
  } catch { return null; }
}

/** The readings now, and the change since the last read (per second where it's a rate); heap: the exact JS heap (preciseHeapMB). */
export async function readAudioProbe(page) {
  const heap = await preciseHeapMB(page);
  const r = await readRaw(page);
  if (r && heap) { r.heapMB = heap.used; r.heapTotalMB = heap.total; r.domNodes = heap.nodes; r.listeners = heap.listeners; }
  return r;
}
function readRaw(page) {
  return page.evaluate(() => {
    const P = window.__audioProbe;
    if (!P) return null;
    const now = performance.now(), mem = performance.memory;
    const r = {
      heapMB: mem ? +(mem.usedJSHeapSize / 1048576).toFixed(1) : null,
      liveNodes: Object.values(P.live).reduce((a, b) => a + b, 0), liveSources: P.startedSrc - P.endedSrc,
      createdNodes: Object.values(P.created).reduce((a, b) => a + b, 0),
      paramCalls: P.paramCalls, nonFinite: P.nonFinite, outOfRange: P.outOfRange, playsTotal: P.playsTotal, errors: P.errors.length,
      buffers: P.buffers, bufferMB: +P.bufferMB.toFixed(1), convolverSets: P.convolverSets, frames: P.frames,
      ctxState: null,
    };
    try { const a = window.__pilot && window.__pilot.sound && window.__pilot.sound.ctx; r.ctxState = a ? a.state : null; } catch { /* none */ }
    const L = P.last;
    if (L) {
      const s = Math.max(1e-3, (now - L.at) / 1000);
      r.perS = { created: +((r.createdNodes - L.createdNodes) / s).toFixed(1), params: Math.round((r.paramCalls - L.paramCalls) / s), plays: +((r.playsTotal - L.playsTotal) / s).toFixed(1), fps: +((r.frames - L.frames) / s).toFixed(1), bufferMB: +((r.bufferMB - L.bufferMB) / s).toFixed(2) };
      r.playsSince = {}; for (const [k, v] of Object.entries(P.plays)) { const d = v - (L.plays[k] || 0); if (d) r.playsSince[k] = d; }
    }
    P.last = { at: now, createdNodes: r.createdNodes, paramCalls: r.paramCalls, playsTotal: r.playsTotal, plays: { ...P.plays }, frames: r.frames, bufferMB: r.bufferMB };
    return r;
  });
}

/** Everything kept: the totals by kind and name, the first bad values with where they came from, the context's states and errors. */
export async function audioProbeSummary(page) {
  return page.evaluate(() => {
    const P = window.__audioProbe;
    if (!P) return null;
    return { buffers: P.buffers, bufferMB: +P.bufferMB.toFixed(1), convolverSets: P.convolverSets, frames: P.frames, created: P.created, live: P.live, startedSrc: P.startedSrc, endedSrc: P.endedSrc, gcNodes: P.gcNodes, paramCalls: P.paramCalls, curveCalls: P.curveCalls, nonFinite: P.nonFinite, outOfRange: P.outOfRange, nonFiniteSamples: P.samples.slice(0, 12), outOfRangeSamples: P.rangeSamples.slice(0, 12), plays: P.plays, states: P.states, errors: P.errors, contexts: P.ctxs };
  });
}
