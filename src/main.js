// Browser entry point: load data, restore + catch up the traveler, run the
// sim live at 1:1, persist continuously, and open the game: your flight,
// saved as it goes and picked up where you left it, aboard the ship.
// Append ?wanderer for the voyage as it was, the ship flying itself in the
// cameras (a flight there is a sandbox and never touches your saved game).
// In the game the main menu comes first (src/ui/mainmenu.js), the game picked up and held still under it; ?skipmenu
// goes straight aboard as before (the tools and tests use it).
// Append ?debug to the URL for a developer inspector (not part of the experience), and ?credits=N to top
// your credits up to N for testing (once: the address is tidied after).
import { bootSimulation, LiveRunner } from './sim/index.js';
import { workerChunks } from './jobs/sim-jobs.js';
import { loadData, fetchJson } from './load.js';
import { registerTubeTrack, registerTubeFile } from './flight/tubetrack.js';
import { registerWaterFile } from './flight/watertrack.js';
import { trackJsonOf } from './tracks/model.js';
import { SnapshotStore } from './persist/snapshot.js';
import { platform } from './platform.js';
import { setReportPlatform, report as reportBackend } from './render/gpu/backend-ui.js';
import { IndexedDBJournal, MemoryJournal } from './persist/journal.js';
import { buildBackup, importVoyage } from './persist/backup.js';
import { TerrariumRenderer } from './render/app.js';
import { mountSwitcher } from './ui/switcher.js';
import { AudioEngine } from './audio/engine.js';
import { mountSound } from './ui/sound.js';
import { mountCaptions } from './ui/captions.js';
import { mountTelemetry } from './ui/telemetry.js';
import { mountSelection } from './ui/select.js';
import { setShipModel } from './render/hull3d.js';
import { mountWalk } from './ui/walk.js';
import { mountPilot } from './ui/pilot.js';
import { menuAtBoot, takeAboardOnce } from './ui/mainmenu.js';
import { setBubbleClose, bubbleCloseFrom } from './render/bubblefill.js';
import { lockFromAddress } from './flight/tolerances.js';
import { gpuRecovered, live as gfxLive } from './render/graphics.js';
import { gpuWarmState, takeGpuNotice, gpuBuildId } from './render/gpu/context.js';
import { LoadingScreen, loadingWanted, recordKeyOf } from './ui/loading.js';
import { LoadingStation } from './ui/loading-station.js';
import { WARM_LIST, warmItem, prefetchItem, dropPrefetched } from './render/warm-list.js';
import { prepTick } from './flight/world-prep.js';
import { worldOf } from './flight/craft.js';

async function openJournal() {
  try {
    return await IndexedDBJournal.open();
  } catch (err) {
    console.warn('terrarium: IndexedDB unavailable; journal kept in memory', err);
    return new MemoryJournal();
  }
}

// (boot marks for tools/startup-perf.mjs: performance.mark is a no-op in cost terms)
const mark = (n) => { try { performance.mark(n); } catch { /* old browser */ } };

async function main() {
  mark('sw:main'); // (every static module loaded and run)
  setReportPlatform(platform); // (the card's code reports to the desktop shell: the ANGLE backend, electron/backend.js)
  platform.start(); // (the offline cache and its updates; the install prompt is listened for from the moment platform.js loads)
  const [data, cameras] = await Promise.all([loadData(), fetchJson('cameras')]);
  mark('sw:data');
  // the hull cameras draw the ship from its 3D layout (they fall back to sketches until it loads)
  const ship3d = await fetchJson('ship3d').catch(() => null);
  if (ship3d) setShipModel(ship3d);
  const snapshots = new SnapshotStore(platform.storage, data);
  const journal = await openJournal();
  const params = new URLSearchParams(location.search);
  { const bc = bubbleCloseFrom(location.search); if (bc != null) setBubbleClose(bc); } // (?bubbleclose=1.2: the galaxy map's bubble closing radius, ly)
  lockFromAddress(location.search); // (the address's ?bubbleclose= wins over the map's POCKET FILL row: src/flight/tolerances.js)
  const game = !params.has('wanderer');

  // while a long absence is caught up the screen stays dark; say so quietly
  const status = Object.assign(document.createElement('div'), { className: 'boot-status' });
  document.body.appendChild(status);
  const firstVisit = !snapshots.load();
  // (with job workers the time away is lived on one of them (src/jobs/sim-jobs.js: the same loop, the same history) while the page mounts and its loading screen
  // runs: the runner holds play until it lands, the state changed in place a chunk at a time; without, here first, as before)
  const chunks = workerChunks(data);
  let catchPct = 0;
  const { state, plan, catchingUp } = await bootSimulation({
    data, snapshots, journal, runChunk: chunks, defer: !!chunks,
    onProgress: (f) => {
      catchPct = Math.round(f * 100);
      document.documentElement.style.setProperty('--catchup', String(f));
      status.textContent = `catching up on ship life · ${catchPct}%`;
      status.classList.add('shown');
    },
  });
  const caughtUp = () => {
    status.classList.remove('shown');
    setTimeout(() => status.remove(), 2000);
    mark('sw:sim');
    if (plan.simulate > 0) console.info(`terrarium: caught up ${(plan.simulate / 3600).toFixed(1)} h of ship life`);
  };
  if (!catchingUp) caughtUp();

  const listeners = new Set();
  const runner = new LiveRunner({
    state, data, chunker: workerChunks,
    onEvents: (evs) => {
      journal.append(evs).catch((e) => console.warn('terrarium: journal write failed', e));
      for (const fn of listeners) fn(evs);
    },
  });
  if (catchingUp) runner.catchingUp = catchingUp.then(caughtUp, (e) => { console.warn('terrarium: catching up failed', e); caughtUp(); }).finally(() => { runner.catchingUp = null; });
  runner.start();

  // the observation window
  const canvas = document.getElementById('feed');
  let switcher = null;
  let selection = null;
  const audio = new AudioEngine({ data, cameras });
  // the game is the space sim alone: the traveler's log captions, their sounds and the cameras' cycling are the
  // wanderer's (?wanderer), kept for it
  const captions = cameras.captions === false || game ? null : mountCaptions();
  audio.noTraveler = game;
  const telemetry = mountTelemetry({ canvas });
  const renderer = new TerrariumRenderer({
    canvas, runner, data, cameras,
    onFeedChange: (f) => switcher && switcher.setActive(f),
    onFrame: (fr) => {
      try { audio.update(fr); } catch (e) { console.warn('terrarium: audio frame failed', e); }
      if (captions) captions.update(fr);
      renderer.chart = telemetry.on;
      try { telemetry.update(fr); } catch (e) { console.warn('terrarium: telemetry frame failed', e); }
      try { if (selection) selection.update(fr); } catch (e) { console.warn('terrarium: selection frame failed', e); }
    },
  });
  listeners.add((evs) => { renderer.push(evs); audio.push(evs); });
  selection = mountSelection({ canvas, director: renderer.director });
  // walking the ship in first person (W), when the 3D layout has loaded
  let walk = null;
  // stepping in from a room camera puts you in that room
  const cameraRoom = () => { const d = renderer.feed && renderer.director.feedDef(renderer.feed); return d && !d.exterior && !d.rover && !d.port && d.room ? d.room : null; };
  // (in the game you come back to wherever you were standing, not the camera's room)
  try { if (ship3d) walk = mountWalk({ canvas, data, ship3d, wanderer: !game, currentRoom: game ? null : cameraRoom, onChange: (v) => { if (v && selection.on) selection.toggle(false); if (switcher) switcher.setWalking(v); } }); } catch (e) { console.warn('terrarium: walking the ship is unavailable', e); }
  renderer.walk = walk;
  // flying the ship, the skiff and the rover yourself, from the walk: E at the helm, in the flyer bay, in the rover bay
  if (walk) try { renderer.pilot = mountPilot({ canvas, data, ship3d, walk, audio, game }); } catch (e) { console.warn('terrarium: flying is unavailable', e); }
  if (params.has('hudshot') || params.has('speeder') || params.has('racinghub') || params.has('ocean') || params.has('system')) window.__pilot = renderer.pilot; // (the HUD screenshot tool's handle on the game: tools/hud-styles-shots.mjs)
  switcher = mountSwitcher({ director: renderer.director, cameras, canvas, telemetry, selection, walk, feeds: !game });
  mountSound({ audio });
  // the loading screen (src/ui/loading.js): the card's warm-up and the passes once built on first use (src/render/warm-list.js) made ready behind it, the station turning
  // on black over the bar (src/ui/loading-station.js); ?loading=0 never, ?loading=1 even with ?skipmenu
  if (loadingWanted({ game, search: location.search })) {
    let station = null;
    try { station = new LoadingStation(data.space); } catch (e) { console.warn('terrarium: the loading screen\'s station is unavailable', e); }
    let loading = null;
    // (its own item: the station's first picture on the card, which builds the frame's passes and the station's model as the game draws them)
    const stationItem = { id: 'station', name: 'STATION', card: 'worlds', kind: 'shaders', wanted: (e) => !!(station && !station.failed && e.renderer && e.renderer.path === 'gpu'), run: () => true,
      *more() { for (let i = 0; i < 1e6 && station && !station.onCard && !station.failed && loading && loading.shown; i++) yield; } };
    // (and the worlds where the player is: their ground, faces and maps, which the game makes ready a little a frame as they are approached (src/flight/world-prep.js), made
    // ready now with a bigger budget, so the first frames aboard neither build them nor show their coarse stand-ins; on the card's path only: on SOFTWARE the screen is a beat, and the game
    // makes them ready behind play as it always has)
    const placeItem = { id: 'place', name: 'THIS PLACE', card: 'any', kind: 'tables', wanted: (e) => !!(e.renderer && e.renderer.path === 'gpu' && renderer.pilot && renderer.pilot.session && renderer.pilot.session.scene), run: () => true,
      *more() { // (2.5 s at most on the screen: this work is sliced and never stalls play, so what is left is made ready behind it, as the game always has)
        const t0 = performance.now();
        for (let i = 0; i < 20000 && performance.now() - t0 < 2500; i++) {
          const s = renderer.pilot && renderer.pilot.session, c0 = s && s.ship;
          if (!s || !c0 || s.jump) return;
          if (!prepTick(s.scene, worldOf(s.scene, c0).p, 0.016, { targetId: s.target, budgetMs: 12 }).pending) return;
          yield;
        }
      } };
    // (the time away lived on a job worker while the screen is up: the screen stays until it lands, its share on the bar)
    const lifeItem = { id: 'life', name: 'SHIP LIFE', card: 'any', kind: 'tables', wanted: () => !!runner.catchingUp, run: () => true,
      *more() { while (runner.catchingUp) yield; } };
    loading = new LoadingScreen({ warmState: gpuWarmState, list: [stationItem, lifeItem, placeItem, ...WARM_LIST], warmItem, prefetchItem, dropPrefetched, store: platform.storage || (() => { try { return localStorage; } catch { return null; } })(),
      cardKey: (r) => recordKeyOf(r && r.gpu, gpuBuildId()), search: location.search, clock: () => performance.now() });
    renderer.loading = loading;
    if (station && !station.failed) loading.scene = null; // (the station is the graphic: drawn into the picture under the screen's layer)
    if (station) renderer.loadingStation = (ctx, nowMs) => station.draw(ctx, nowMs, { gpu: !!(renderer.loading && renderer.loading.plan.warm.final && gfxLive.renderer && gfxLive.renderer.path === 'gpu'), w: canvas.width, h: canvas.height });
    const skipKey = (e) => { if (!loading.shown) { removeEventListener('keydown', skipKey); return; } if (e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape') { if (loading.skip(performance.now())) { e.preventDefault(); e.stopImmediatePropagation(); } } };
    addEventListener('keydown', skipKey, true);
    window.__loading = loading; // (the probe tools read its report: tools/first-use-probe.mjs)
  }
  mark('sw:mounted');
  renderer.start();
  mark('sw:started');
  const hint = (textContent, secs = 10) => {
    const el = Object.assign(document.createElement('div'), { className: 'boot-status hint', textContent });
    document.body.appendChild(el);
    setTimeout(() => el.classList.add('shown'), 300);
    setTimeout(() => el.classList.remove('shown'), secs * 1000);
    setTimeout(() => el.remove(), secs * 1000 + 3000);
  };
  // the GPU guard: the last start or switch to GPU froze before drawing its frames, so this one is on SOFTWARE (src/render/graphics.js)
  if (gpuRecovered) hint('the GPU renderer froze last time, so the game started on SOFTWARE · OPTIONS › VIDEO › RENDERER to try GPU again', 14);
  // the desktop shell loaded the game again after its page's process died (electron/main.js: out of memory or a crash, docs/crash-memory/README.md)
  { const m = /[?&]pagecrash=([a-z-]+)/.exec(location.search); if (m) hint(`the game's page ${m[1] === 'oom' ? 'ran out of memory' : 'stopped'} and was loaded again from your last save · DEVELOPER › GPU DIAGNOSTICS saves a file to send`, 16); }
  if (/[?&]gpurescue=1\b/.test(location.search)) hint('the game stopped answering while it prepared the GPU, so it was restarted on SOFTWARE · OPTIONS › VIDEO › RENDERER to try GPU again (DEVELOPER › GPU DIAGNOSTICS saves a file to send)', 16);
  // the GPU's shaders are built a step a frame while the processor draws (src/render/gpu/context.js): a line on screen says so, and says when it is done; the watchdog's notices come through here too
  {
    let status = null, was = 'idle';
    setInterval(() => {
      if (renderer.loading && renderer.loading.shown) { // (the loading screen says it all while it is up; the desktop shell still hears how the warm-up went: electron/main.js judges the ANGLE backend by it)
        const w = gpuWarmState();
        if (w.state === 'ready' && was === 'running') reportBackend('warm', { ms: w.ms, skipped: w.skipped, software: false });
        was = w.state; return;
      }
      const w = gpuWarmState(), n = takeGpuNotice();
      if (n) { hint(n.toLowerCase(), 14); try { if (renderer.pilot && renderer.pilot.tell) renderer.pilot.tell(n, 8); } catch { /* the toast is a courtesy */ } }
      if (w.state === 'running') {
        if (!status) { status = Object.assign(document.createElement('div'), { className: 'boot-status hint' }); document.body.appendChild(status); setTimeout(() => status && status.classList.add('shown'), 50); }
        status.textContent = `preparing the GPU shaders ${w.done}/${w.total}${w.label ? ' · ' + w.label : ''} · the processor draws meanwhile`;
        try { if (renderer.pilot && renderer.pilot.tell) renderer.pilot.tell(`PREPARING THE GPU SHADERS ${w.done}/${w.total}: THE PROCESSOR DRAWS MEANWHILE`.toUpperCase(), 1.2); } catch { /* the game's own toast is a courtesy */ }
      } else if (status) { status.remove(); status = null; if (w.state === 'ready' && was === 'running') { reportBackend('warm', { ms: w.ms, skipped: w.skipped, software: false }); hint('the GPU renderer is ready', 3); try { if (renderer.pilot && renderer.pilot.tell) renderer.pilot.tell('GPU RENDERER READY', 3); } catch { /* a courtesy */ } } }
      was = w.state;
    }, 400);
  }
  // one quiet hint for a first-time viewer of the wanderer, then never again
  if (firstVisit && !game) hint('move the mouse for cameras · W walk the ship · S select things · T telemetry · F fullscreen', 11);
  // the game: aboard, as you left it (or the first time, where the voyage has the ship), under the main menu, held still
  // until CONTINUE; straight aboard with ?skipmenu, or when the page has just loaded again into a game it made (a new
  // career, an import, the other galaxy's career)
  if (runner.catchingUp) await runner.catchingUp; // (the ship's life caught up first: a new flight starts where the voyage has the ship; the loading screen runs meanwhile)
  if (game && walk && renderer.pilot) {
    walk.enter(runner.state);
    renderer.pilot.resume(runner.state);
    // a save's own station (docked at it, or the nearest of its system): its built model is fetched and its polygons made now, so the hand-coded drum is never seen swapped for it (src/flight/drumhd.js preloadStation)
    try { const ps = renderer.pilot.session; if (ps && ps.scene && ps.scene.station && ps.at) import('./flight/drumhd.js').then((m) => m.preloadStation(ps.scene.station, null)).catch(() => {}); } catch (e) { /* it loads when first drawn */ }
    const aboardOnce = takeAboardOnce((() => { try { return sessionStorage; } catch { return null; } })());
    if (menuAtBoot({ game, params, aboardOnce })) renderer.pilot.showMenu();
    // under the menu: the worlds where the player is (their ground, faces and maps: src/flight/world-prep.js) made ready in idle time, as the loading screen's THIS PLACE does on
    // the card's path, so CONTINUE's first frames neither build them nor show their coarse stand-ins (docs/engine/startup-perf.md); a slice every ~0.1 s even with no idle time
    if (typeof requestIdleCallback === 'function') {
      const idlePrep = (dl) => {
        const P = renderer.pilot, s = P && P.session, c0 = s && s.ship;
        if (!s || !c0 || s.jump || !P.menuShown) return;
        let r = null;
        try { r = prepTick(s.scene, worldOf(s.scene, c0).p, 0.016, { targetId: s.target, budgetMs: dl.didTimeout ? 4 : Math.max(1, Math.min(8, dl.timeRemaining() - 1)) }); } catch (e) { console.warn('terrarium: idle world prep failed', e); return; }
        if (r && r.pending) requestIdleCallback(idlePrep, { timeout: 100 });
      };
      requestIdleCallback(idlePrep, { timeout: 100 });
    }
    renderer.pilot.onCameras = () => hint('the wanderer: the ship\'s own voyage, apart from your game · W or Start to go back to it', 9);
    // for testing: ?credits=1000000 tops your credits up to that, once (the address is tidied so a reload doesn't do it again)
    // the developer's way to a system: ?system=<id> (a jump to it), and to an ocean station on a water world in it: ?ocean=pad|air|sea (&pad=n &dist=m &alt=m &bearing=deg: where the ship stands, or hangs looking at it)
    if (params.has('system') && !params.has('ocean') && !params.has('speeder') && !params.has('racinghub')) setTimeout(() => { const why = renderer.pilot.devOcean({ system: params.get('system') }); if (why) console.warn('terrarium: no system:', why); }, 900);
    if (params.has('ocean')) setTimeout(() => { const why = renderer.pilot.devOcean({ system: params.get('system'), mode: params.get('ocean'), pad: params.get('pad'), dist: params.get('dist'), alt: params.get('alt'), bearing: params.get('bearing') }); if (why) console.warn('terrarium: no ocean station:', why); }, 900);
    // a Blender-made tube track, if the game ships one (src/flight/tubetrack.js loadTubeJson); without it the tube tracks are generated
    fetch('assets/racing/tube/track.json').then((r) => (r.ok ? r.json() : null)).then((J) => { if (J) registerTubeTrack(J); }).catch(() => {});
    // the Blender-made tube tracks the game knows by name (a race spec's `file`): the Lava Noodle's ride line, loaded when the game is up (it is 350 KB of numbers)
    // (each in an idle moment of its own, one after another: a race needs them, the way to the first picture and the menu does not; docs/engine/startup-perf.md)
    let idleChain = Promise.resolve();
    const whenIdle = (fn) => (idleChain = idleChain.catch(() => {}).then(() => new Promise((ok) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => ok(), { timeout: 3000 }) : setTimeout(ok, 0)))).then(fn));
    const trackFiles = [
    whenIdle(() => import('./tracks/data/the-plunge.js')).then((m) => registerTubeFile('the-plunge', trackJsonOf(m.TRACK), { laps: 1 })).catch(() => {}), // (27 km a lap: one lap by default)
    whenIdle(() => import('./tracks/data/the-plunge-short.js')).then((m) => registerTubeFile('the-plunge-short', trackJsonOf(m.TRACK))).catch(() => {}),
    whenIdle(() => import('./tracks/data/grand-circuit.js')).then((m) => registerTubeFile('grand-circuit', trackJsonOf(m.TRACK))).catch(() => {}), // (41.5 km a lap: the length's default, 2 laps, about 7 to 8 minutes)
    whenIdle(() => import('./tracks/data/lava-noodle.js')).then((m) => registerTubeFile('lava-noodle', trackJsonOf(m.TRACK))).catch(() => {}),
    // a water course made of the trackside kit: its course file (74 KB) now, its pieces (15 MB: assets/props/trackside) only when it is raced (src/flight/trackside.js Kit)
    whenIdle(() => Promise.all(['assets/models/harbor-run/course.json', 'data/harbor-run-pieces.json'].map((u) => fetch(u).then((r) => r.json())))).then(([c, t]) => registerWaterFile('harbor-run', c, t)).catch(() => {})
    ]; // (the developer's ?speeder=tube&tube=<file> waits for them: a big module can load after the 1.2 s)
    // the developer's way onto a speeder track: ?speeder=circuit (or p2p) &world=luna &rivals=4 &effects=1 &seed=x &craft=hover-racer|hover-saucer|hover-sphere|placeholder (dev/speeder.html builds these addresses)
    if (params.has('speeder')) Promise.all(trackFiles).then(() => setTimeout(() => { const why = renderer.pilot.devRace({ system: params.get('system'), storm: params.get('storm') === '1', kind: params.get('speeder'), world: params.get('world'), seed: params.get('seed') ?? 'dev', rivals: params.get('rivals'), effects: params.get('effects'), auto: params.has('auto'), view: params.get('view'), craft: params.get('craft'), difficulty: params.get('difficulty'), hazard: params.get('hazard'), night: params.get('night'), day: params.get('day'), file: params.get('tube') || params.get('water'), laps: params.get('laps') }); if (why) console.warn('terrarium: no speeder track:', why); }, 1200));
    // the developer's way to the racing hub: ?racinghub=1 (the hub open at the first settlement with a venue), =menu (the docked menu with its RACING row), &page=events|tracks|garage|career|disciplines, &world=<a world's id>, &built=1 (a settlement with a built raceway)
    if (params.has('racinghub')) setTimeout(() => { const why = renderer.pilot.devHub({ system: params.get('system'), mode: params.get('racinghub'), page: params.get('page'), world: params.get('world'), built: params.has('built') }); if (why) console.warn('terrarium: no racing hub:', why); }, 1200);
    // the developer's way onto a cloud race: ?cloudrace=sagan|huygens (&rivals=0..5, 0 a time trial; &auto=1 a stand-in flies the ship round the line; &seed=x &laps=n; &mode=hub the racing hub there, &mode=pad only set down on the pad): the ship set down on the aerostat's pad and the race entered (src/ui/pilot/cloudrace.js dev)
    if (params.has('cloudrace')) { window.__pilot = renderer.pilot; setTimeout(() => { const why = renderer.pilot.devCloud({ ap: params.get('cloudrace') || 'sagan', system: params.get('system'), rivals: params.get('rivals'), auto: params.has('auto'), seed: params.get('seed') ?? 'dev', laps: params.get('laps'), mode: params.get('mode') || undefined }); if (why) console.warn('terrarium: no cloud race:', why); }, 1500); }
    // the developer's way onto a dive: ?underwater=racer (the submersible racer afloat on Damian 1020's shelf, by day: src/flight/divedev.js) &view=chase|close|nose &dist=<m out from the coast: the depth> &day=0 (the clock as it is) &step=<s> (a fixed step each frame: tools/underwater-run.mjs)
    if (params.has('underwater')) { window.__pilot = renderer.pilot; setTimeout(() => import('./flight/divedev.js').then((m) => { const why = m.startDive(renderer.pilot, { system: params.get('system'), world: params.get('world'), dist: params.get('dist'), day: params.get('day'), view: params.get('view'), craft: params.get('craft'), step: params.get('step') }); if (why) console.warn('terrarium: no dive:', why); }), 1200); }
    const grant = Number(params.get('credits'));
    if (grant > 0) {
      const now = renderer.pilot.grantCredits(grant);
      params.delete('credits');
      history.replaceState(null, '', location.pathname + (params.toString() ? `?${params}` : '') + location.hash);
      hint(`testing: ${now.toLocaleString('en-US')} cr`, 6);
    }
  }

  // `frozen` stops autosave/pagehide from writing the old voyage over an import in progress
  let frozen = false;
  const save = () => { if (frozen) return; try { snapshots.save(runner.state); } catch (e) { console.warn('terrarium: save failed', e); } };
  setInterval(save, data.config.autosaveSeconds * 1000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); else runner.pump(); });
  window.addEventListener('pagehide', save);

  // Hidden backup shortcuts: Ctrl+Alt+Shift+E export, Ctrl+Alt+Shift+I import.
  window.addEventListener('keydown', async (e) => {
    if (!(e.ctrlKey && e.altKey && e.shiftKey)) return;
    if (e.code === 'KeyE') {
      e.preventDefault();
      save(); // export the latest checkpoint
      const blob = new Blob([buildBackup(runner.state, await journal.exportArchive())], { type: 'application/json' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `terrarium-backup-${Date.now()}.json` });
      a.click();
      URL.revokeObjectURL(a.href);
    } else if (e.code === 'KeyI') {
      e.preventDefault();
      const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/json' });
      input.onchange = async () => {
        runner.stop();
        frozen = true;
        try {
          const { partial } = await importVoyage({ text: await input.files[0].text(), data, snapshots, journal });
          if (partial) console.info('terrarium: imported an older backup; systems were rebuilt from the journal and only recent memories survived');
          location.reload(); // reboot through the normal catch-up path
        } catch (err) {
          console.error('terrarium: import failed; the current voyage is unchanged', err);
          frozen = false;
          runner.start();
        }
      };
      input.click();
    }
  });

  // Devtools handle (read-only by convention: the viewer never steers the traveler).
  window.terrarium = { data, runner, journal, renderer, audio, get state() { return runner.state; }, onEvents: (fn) => listeners.add(fn) };

  if (params.has('walk') && walk && !game) walk.enter(runner.state);

  if (params.has('debug')) {
    const { mountInspector } = await import('./dev/inspector.js');
    mountInspector(window.terrarium);
  }
}

main().catch((err) => console.error('terrarium: boot failed', err));
