// The main menu: the first thing the game shows when it loads (not at ?wanderer, nor with ?skipmenu, which go straight
// on as before). Its pages and items, moving through them, what each item does, and where each sits on the picture.
// Pure: what an item does is an action's name, which the flight (src/ui/pilot.js) carries out with the game's own
// functions (going aboard, the options' AUDIO, VIDEO, GAME and CONTROLS screens, the progress export and import, the
// developer pages); the backdrop
// and the drawing are src/flight/menuscene.js's.
import { worldStore, chooseWorld } from '../space/world.js';
import { MENU_SCENES } from '../flight/menustages.js';

/** The ship editor's page, from the game's own (a separate page, opened in place of the game). */
export const EDITOR_URL = 'editor/index.html';
/** What SHIP EDITOR says, in place of opening a page that isn't there, in a build without the editor. */
export const EDITOR_MISSING = 'THE SHIP EDITOR ISN\'T IN THIS BUILD YET';
/**
 * Whether a page is there, by the status of a HEAD request for it (0: no answer at all). A server that won't answer
 * a HEAD (405, 501) is given the benefit of the doubt: the page is opened, and it says for itself.
 */
export function pageThere(status) {
  return (status >= 200 && status < 400) || status === 405 || status === 501;
}
export const editorThere = pageThere;
/**
 * The developer pages the DEVELOPER page links to, in its order: each its item's id and label, its address (from the
 * game's own, a separate page opened in place of the game) and the line shown while it's picked. Descriptions are in
 * the pixel font's letters and 38 columns at most (what fits the shade down the menu's left).
 */
export const DEV_PAGES = [
  { id: 'audioTests', label: 'AUDIO TESTS', url: 'dev/audio.html', desc: 'HEAR THE GAME\'S SOUNDS ON THEIR OWN' },
  { id: 'editor', label: 'SHIP EDITOR', url: EDITOR_URL, desc: 'BUILD SHIPS, STATIONS AND PARTS' },
  { id: 'gallery', label: 'FEED GALLERY', url: 'dev/gallery.html', desc: 'CAMERA FEEDS FROM STAGED SCENARIOS' },
  { id: 'tester', label: 'SHIP TESTER', url: 'dev/tester.html', desc: 'ANY ROOM, ACTIVITY OR SCENE, RUN LIVE' },
  { id: 'faunaCalls', label: 'FAUNA CALLS', url: 'dev/fauna-calls.html', desc: 'MAVIS 1102\'S CREATURES AND THEIR CALLS' },
  { id: 'oceanPreview', label: 'OCEAN PREVIEW', url: 'dev/ocean-preview/', desc: 'FLY OVER CODEX\'S DAMIAN COAST' },
  { id: 'ship3d', label: 'SHIP LAYOUT', url: 'dev/ship3d.html', desc: 'THE SURVEY SHIP\'S 3D ARRANGEMENT' },
  { id: 'aliens', label: 'ALIEN GALLERY', url: 'dev/aliens.html', desc: 'EVERY SPECIES, IN EVERY VIEW' },
  { id: 'gpuParity', label: 'GPU PARITY', url: 'dev/gpu-parity.html', desc: 'GPU PICTURE AGAINST THE PROCESSOR\'S' },
];
/** What a developer page says, in place of opening a page that isn't there (the editor's own wording kept). */
export const devMissing = (page) => (page.id === 'editor' ? EDITOR_MISSING : `${page.label} ISN'T IN THIS BUILD YET`);
/** The developer page an item (by id) opens, or undefined. */
export const devPage = (id) => DEV_PAGES.find((p) => p.id === id);
/** The address's parameter that goes straight aboard, the menu passed by (the tools and tests use it). */
export const SKIP_PARAM = 'skipmenu';
/**
 * Set (in the tab's session storage) just before the page reloads itself into a game it has just made (a new career,
 * an import, the other galaxy's career): that load goes straight aboard, once, as it did before there was a menu.
 */
export const ABOARD_ONCE_KEY = 'space-wanderer.aboardOnce';

/** Whether the menu comes up at boot: in the game, unless the address skips it or the page reloaded into a new game. */
export function menuAtBoot({ game = true, params = new URLSearchParams(), aboardOnce = false } = {}) {
  return !!game && !params.has(SKIP_PARAM) && !aboardOnce;
}
/** Read and clear the once-only "straight aboard" mark (a store with getItem and removeItem: the session storage). */
export function takeAboardOnce(store) {
  try { const v = store && store.getItem(ABOARD_ONCE_KEY); if (v) store.removeItem(ABOARD_ONCE_KEY); return !!v; } catch { return false; }
}
/** Set it, for the reload that comes next. */
export function markAboardOnce(store) {
  try { if (store) store.setItem(ABOARD_ONCE_KEY, '1'); } catch { /* a private window: the menu shows, that's all */ }
}

// ── the pages ──
// main: what the game can do from here. options: the settings (the pause menu's the same, as its own page). savedata:
// the progress export and import. developer: the developer pages. confirm: a new career, asked first (NO picked to
// begin with), with the progress export offered before it.
export const MAIN = [
  { id: 'continue', label: 'CONTINUE' },
  { id: 'newCareer', label: 'NEW CAREER' },
  { id: 'options', label: 'OPTIONS' },
  { id: 'developer', label: 'DEVELOPER' },
];
export const OPTIONS = [
  { id: 'audio', label: 'AUDIO' },
  { id: 'video', label: 'VIDEO' },
  { id: 'game', label: 'GAME' },
  { id: 'controls', label: 'CONTROLS' },
  { id: 'savedata', label: 'SAVE DATA' },
  { id: 'fullscreen', label: 'FULLSCREEN' },
  { id: 'back', label: 'BACK' },
];
export const SAVEDATA = [
  { id: 'export', label: 'EXPORT PROGRESS' },
  { id: 'import', label: 'IMPORT PROGRESS' },
  { id: 'back', label: 'BACK' },
];
/** The MENU SCENES item, last on the developer page before BACK: a numbered list of the backdrops (its own page: SCENES). */
export const SCENES_ITEM = { id: 'scenes', label: 'MENU SCENES', desc: `PICK THE MENU'S BACKDROP: ${MENU_SCENES.length} SCENES` };
export const DEVELOPER = [...DEV_PAGES.map((p) => ({ id: p.id, label: p.label, url: p.url })), SCENES_ITEM, { id: 'back', label: 'BACK' }];
/** The scene list's items: each scene numbered, the one showing marked, then BACK (cur: the showing scene's index). */
export const sceneItems = (cur = -1) => [...MENU_SCENES.map((s, i) => ({ id: `scene:${i}`, label: `${String(i + 1).padStart(2, '0')} ${s.label}${i === cur ? ' <' : ''}` })), { id: 'back', label: 'BACK' }];
/** The id of a scene item ('scene:7') as the scene's index, or null. */
export const sceneOfAction = (a) => (typeof a === 'string' && /^scene:\d+$/.test(a) && Number(a.slice(6)) < MENU_SCENES.length ? Number(a.slice(6)) : null);
export const CONFIRM = [
  { id: 'no', label: 'NO, KEEP THIS CAREER' },
  { id: 'exportFirst', label: 'EXPORT PROGRESS FIRST' },
  { id: 'yes', label: 'YES, START OVER' },
];
/** Each page's heading (the main page has none: the game's name is its). */
export const PAGE_TITLES = { options: 'OPTIONS', savedata: 'SAVE DATA', developer: 'DEVELOPER' };
/** What the confirmation says above its choices. */
export const CONFIRM_TITLE = 'START A NEW CAREER?';
export const CONFIRM_LINES = ['THIS GALAXY\'S CAREER IS CLEARED:', 'CREDITS, SHIPS, MISSIONS, CHARTS.', 'EXPORTED PROGRESS CAN BE IMPORTED', 'AGAIN LATER. SETTINGS ARE KEPT.'];
const PAGES = { main: MAIN, options: OPTIONS, savedata: SAVEDATA, developer: DEVELOPER, confirm: CONFIRM, scenes: null };
/** Where each page's BACK (or Escape) goes, and which item of that page it comes back to. */
const PARENT = { options: ['main', 'options'], developer: ['main', 'developer'], confirm: ['main', 'newCareer'], savedata: ['options', 'savedata'], scenes: ['developer', 'scenes'] };

/**
 * A menu, on its first page. newCareer: whether the game can start a new career here (NEW CAREER is left out if not).
 * root: the page it starts on ('main'; the pause menu's options are the same pages from 'options', where BACK leaves
 * the menu altogether: menuKey returns 'leave'). { page, sel, newCareer, root, note }: note, a line the menu shows for
 * a while (set by the flight).
 */
export function newMenu({ newCareer = true, root = 'main' } = {}) {
  return { page: root, sel: 0, newCareer: !!newCareer, root, note: null, scene: null }; // (scene: the backdrop showing, an index, set by the flight: the scene list marks it)
}
/** The items on the menu's page as it stands. */
export function menuItems(m) {
  if (m.page === 'scenes') return sceneItems(m.scene == null ? -1 : m.scene);
  const list = PAGES[m.page] || MAIN;
  return m.page === 'main' && !m.newCareer ? list.filter((it) => it.id !== 'newCareer') : list;
}
const indexOf = (m, page, id) => Math.max(0, menuItems({ ...m, page }).findIndex((it) => it.id === id));
/** Back a page, on the item that opened it; from the menu's root page: 'leave' (the pause menu's options close). */
function back(m) {
  if (m.page === m.root) return m.root === 'main' ? null : 'leave';
  const [to, item] = PARENT[m.page] || [m.root, null];
  m.page = to; m.sel = item ? indexOf(m, to, item) : 0;
  return null;
}
/** The developer page picked (by the item), or null. */
export function pickedDevPage(m) {
  if (m.page !== 'developer') return null;
  const it = menuItems(m)[m.sel];
  return (it && devPage(it.id)) || null;
}
/**
 * A key on the menu (as the pause menu takes them: ArrowUp/ArrowDown step, wrapping; Enter, Space or E choose; Escape
 * or Backspace go back a page). The page and the pick change here; what's to be done, if anything, is returned:
 * 'continue', 'newCareer', 'audio', 'video', 'game', 'controls', 'fullscreen', 'export', 'import', 'leave', or a
 * developer page's id ('editor', 'audioTests', 'gallery'...: DEV_PAGES), or 'scene:N' (a scene on the MENU SCENES list: the
 * page goes back to the first, and the flight switches the backdrop).
 */
export function menuKey(m, k) {
  const items = menuItems(m), N = items.length;
  if (k === 'ArrowUp') { m.sel = (m.sel + N - 1) % N; return null; }
  if (k === 'ArrowDown') { m.sel = (m.sel + 1) % N; return null; }
  if (k === 'Escape' || k === 'Backspace') return back(m);
  if (k !== 'Enter' && k !== ' ' && k !== 'e') return null;
  const it = items[Math.max(0, Math.min(N - 1, m.sel))];
  switch (it.id) {
    case 'newCareer': m.page = 'confirm'; m.sel = 0; return null; // (NO, to begin with)
    case 'options': case 'developer': case 'savedata': m.page = it.id; m.sel = 0; return null;
    case 'scenes': m.page = 'scenes'; m.sel = m.scene != null ? m.scene : 0; return null; // (on the scene showing)
    case 'back': case 'no': return back(m);
    case 'exportFirst': return 'export'; // (and the question stays, for YES or NO after)
    case 'yes': return 'newCareer';
    default:
      // a scene picked: back to the menu's first page (on DEVELOPER, where it came from), the scene named for the flight to switch to
      if (sceneOfAction(it.id) != null) { m.page = 'main'; m.sel = indexOf(m, 'main', 'developer'); }
      return it.id; // continue, export, import; audio, video, game, controls, fullscreen; a developer page
  }
}
/** The pointer over an item: it becomes the pick. */
export function menuHover(m, i) { if (i >= 0 && i < menuItems(m).length) m.sel = i; }
/** A click on an item: picked and chosen (what menuKey's Enter returns). */
export function menuClick(m, i) {
  if (!(i >= 0 && i < menuItems(m).length)) return null;
  m.sel = i;
  return menuKey(m, 'Enter');
}

// ── where it's drawn: on the 320×180 picture, the menu down its left side under the game's name ──
/**
 * The title block and the list, in picture pixels: the list starts at y0, an item every ROW pixels. The developer
 * page, with its eleven items, is set tighter (dev), the picked page's description on the line under it (descY); the
 * scene list (sixteen rows) tighter still (scenes), the title block kept over it and no foot under it.
 */
export const LAYOUT = { x: 18, titleY: 20, y0: 84, row: 11, w: 96, h: 9, confirmY0: 130, dev: { y0: 70, row: 9 }, scenes: { y0: 60, row: 7, h: 6, w: 140 }, descY: 166 };
/** Where a page's list starts and how far apart its items are. */
export function pageLayout(m) {
  const L = LAYOUT;
  return m.page === 'confirm' ? { y0: L.confirmY0, row: L.row } : m.page === 'developer' ? L.dev : m.page === 'scenes' ? L.scenes : { y0: L.y0, row: L.row };
}
/** Each item's box on the page as it stands ([x, y, w, h], picture pixels: for the mouse and the highlight). */
export function menuBoxes(m) {
  const L = LAYOUT, P = pageLayout(m), { y0, row } = P;
  return menuItems(m).map((it, i) => (P.h ? [L.x - 4, y0 + i * row - 1, P.w, P.h] : [L.x - 4, y0 + i * row - 2, L.w, row - 2]));
}
/** The item under a point (picture pixels), or -1. */
export function menuAt(m, x, y) {
  return menuBoxes(m).findIndex((b) => x >= b[0] && x < b[0] + b[2] && y >= b[1] && y < b[1] + b[3]);
}

// ── a new career ──
/**
 * The keys a career keeps in its galaxy's store (src/space/world.js worldStore): the pilot's record (credits, ranks,
 * missions, the fleet, the charts) and the flight. Nothing else: the controls, the graphics and the other galaxy's
 * career are left as they are.
 */
export const CAREER_KEYS = ['terrarium.pilot', 'terrarium.flight'];
/**
 * Clear a galaxy's career (store: that galaxy's, worldStore's), so the next load starts one afresh the way a first
 * visit does (src/ui/pilot.js resume: no saved flight, a new one where the game starts a career; a new pilot's record).
 */
export function clearCareer(store) {
  for (const k of CAREER_KEYS) { try { store.removeItem(k); } catch { /* nothing to clear */ } }
}
/**
 * NEW CAREER (root: the whole local store; world: the galaxy the game is playing in, world.js chosenWorld): that
 * galaxy's career cleared, and the galaxy chosen, so the next load starts the new career in the same galaxy. (An old
 * galaxy's career from before there was a choice has no world key: the old galaxy is played because its saves are
 * there, and with them cleared the next load would go to the Milky Way, the old galaxy out of reach.)
 */
export function startNewCareer(root, world) {
  clearCareer(worldStore(root, world));
  chooseWorld(world, root);
}
