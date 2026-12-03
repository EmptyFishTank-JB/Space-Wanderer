// Browser entry point: load data, restore + catch up the traveler, run the
// sim live at 1:1, persist continuously, and open the game: your flight,
// saved as it goes and picked up where you left it, aboard the ship.
// Append ?wanderer for the voyage as it was, the ship flying itself in the
// cameras (a flight there is a sandbox and never touches your saved game).
// Append ?debug to the URL for a developer inspector (not part of the experience), and ?credits=N to top
// your credits up to N for testing (once: the address is tidied after).
import { bootSimulation, LiveRunner } from '../../src/sim/index.js';
import { loadData, fetchJson } from '../../src/load.js';
import { SnapshotStore, MemoryStorage } from '../../src/persist/snapshot.js';
import { IndexedDBJournal, MemoryJournal } from '../../src/persist/journal.js';
import { buildBackup, importVoyage } from '../../src/persist/backup.js';
import { TerrariumRenderer } from '../../src/render/app.js';
import { mountSwitcher } from '../../src/ui/switcher.js';
import { AudioEngine } from '../../src/audio/engine.js';
import { mountSound } from '../../src/ui/sound.js';
import { mountCaptions } from '../../src/ui/captions.js';
import { mountTelemetry } from '../../src/ui/telemetry.js';
import { mountSelection } from '../../src/ui/select.js';
import { setShipModel } from '../../src/render/hull3d.js';
import { mountWalk } from '../../src/ui/walk.js';
import { mountPilot } from '../../src/ui/pilot.js';

function pickStorage() {
  try {
    const k = '__terrarium_probe__';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return localStorage;
  } catch {
    console.warn('terrarium: localStorage unavailable; running without persistence');
    return new MemoryStorage();
  }
}

async function openJournal() {
  try {
    return await IndexedDBJournal.open();
  } catch (err) {
    console.warn('terrarium: IndexedDB unavailable; journal kept in memory', err);
    return new MemoryJournal();
  }
}

async function main() {
  const [data, cameras] = await Promise.all([loadData(), fetchJson('cameras')]);
  // the hull cameras draw the ship from its 3D layout (they fall back to sketches until it loads)
  const ship3d = await fetchJson('ship3d').catch(() => null);
  if (ship3d) setShipModel(ship3d);
  const snapshots = new SnapshotStore(new MemoryStorage(), data);
  const journal = new MemoryJournal();
  const params = new URLSearchParams(location.search);
  const game = !params.has('wanderer');

  // while a long absence is caught up the screen stays dark; say so quietly
  const status = Object.assign(document.createElement('div'), { className: 'boot-status' });
  document.body.appendChild(status);
  const firstVisit = !snapshots.load();
  const { state, plan } = await bootSimulation({
    data, snapshots, journal,
    onProgress: (f) => {
      document.documentElement.style.setProperty('--catchup', String(f));
      status.textContent = `catching up on ship life · ${Math.round(f * 100)}%`;
      status.classList.add('shown');
    },
  });
  status.classList.remove('shown');
  setTimeout(() => status.remove(), 2000);
  if (plan.simulate > 0) console.info(`terrarium: caught up ${(plan.simulate / 3600).toFixed(1)} h of ship life`);

  const listeners = new Set();
  const runner = new LiveRunner({
    state, data,
    onEvents: (evs) => {
      journal.append(evs).catch((e) => console.warn('terrarium: journal write failed', e));
      for (const fn of listeners) fn(evs);
    },
  });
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
  if (walk) try { renderer.pilot = mountPilot({ canvas, data, ship3d, walk, audio, game, storage: new MemoryStorage() }); } catch (e) { console.warn('terrarium: flying is unavailable', e); }
  switcher = mountSwitcher({ director: renderer.director, cameras, canvas, telemetry, selection, walk, feeds: !game });
  mountSound({ audio });
  renderer.start();
  const hint = (textContent, secs = 10) => {
    const el = Object.assign(document.createElement('div'), { className: 'boot-status hint', textContent });
    document.body.appendChild(el);
    setTimeout(() => el.classList.add('shown'), 300);
    setTimeout(() => el.classList.remove('shown'), secs * 1000);
    setTimeout(() => el.remove(), secs * 1000 + 3000);
  };
  // one quiet hint for a first-time viewer of the wanderer, then never again
  if (firstVisit && !game) hint('move the mouse for cameras · W walk the ship · S select things · T telemetry · F fullscreen', 11);
  // the game: straight aboard, as you left it (or the first time, where the voyage has the ship)
  if (game && walk && renderer.pilot) {
    walk.enter(runner.state);
    renderer.pilot.resume(runner.state);
    renderer.pilot.onCameras = () => hint('the wanderer: the ship\'s own voyage, apart from your game · W or Start to go back to it', 9);
    // for testing: ?credits=1000000 tops your credits up to that, once (the address is tidied so a reload doesn't do it again)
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
    const { mountInspector } = await import('../../src/dev/inspector.js');
    mountInspector(window.terrarium);
  }
}

main().catch((err) => console.error('terrarium: boot failed', err));
