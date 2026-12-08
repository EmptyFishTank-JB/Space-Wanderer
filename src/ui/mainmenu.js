// The main menu: the first thing the game shows when it loads (not at ?wanderer, nor with ?skipmenu, which go straight
// on as before). Its pages and items, moving through them, what each item does, and where each sits on the picture.
// Pure: what an item does is an action's name, which the flight (src/ui/pilot.js) carries out with the game's own
// functions (going aboard, the OPTIONS, GRAPHICS and CONTROLS screens, the progress export and import); the backdrop
// and the drawing are src/flight/menuscene.js's.
import { worldStore, chooseWorld } from '../space/world.js';

/** The ship editor's page, from the game's own (a separate page, opened in place of the game). */
export const EDITOR_URL = 'editor/index.html';
/** What SHIP EDITOR says, in place of opening a page that isn't there, in a build without the editor. */
export const EDITOR_MISSING = 'THE SHIP EDITOR ISN\'T IN THIS BUILD YET';
/**
 * Whether the editor's page is there, by the status of a HEAD request for it (0: no answer at all). A server that
 * won't answer a HEAD (405, 501) is given the benefit of the doubt: the page is opened, and it says for itself.
 */
export function editorThere(status) {
  return (status >= 200 && status < 400) || status === 405 || status === 501;
}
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
// main: what the game can do from here. options: the settings screens the pause menu opens, the same ones.
// confirm: a new career, asked first (NO picked to begin with), with the progress export offered before it.
export const MAIN = [
  { id: 'continue', label: 'CONTINUE' },
  { id: 'newCareer', label: 'NEW CAREER' },
  { id: 'editor', label: 'SHIP EDITOR' },
  { id: 'options', label: 'OPTIONS' },
  { id: 'export', label: 'EXPORT PROGRESS' },
  { id: 'import', label: 'IMPORT PROGRESS' },
];
export const OPTIONS = [
  { id: 'general', label: 'GENERAL' },
  { id: 'graphics', label: 'GRAPHICS' },
  { id: 'controls', label: 'CONTROLS' },
  { id: 'fullscreen', label: 'FULLSCREEN' },
  { id: 'back', label: 'BACK' },
];
export const CONFIRM = [
  { id: 'no', label: 'NO, KEEP THIS CAREER' },
  { id: 'exportFirst', label: 'EXPORT PROGRESS FIRST' },
  { id: 'yes', label: 'YES, START OVER' },
];
/** What the confirmation says above its choices. */
export const CONFIRM_TITLE = 'START A NEW CAREER?';
export const CONFIRM_LINES = ['THIS GALAXY\'S CAREER IS CLEARED:', 'CREDITS, SHIPS, MISSIONS, CHARTS.', 'EXPORTED PROGRESS CAN BE IMPORTED', 'AGAIN LATER. SETTINGS ARE KEPT.'];
const PAGES = { main: MAIN, options: OPTIONS, confirm: CONFIRM };

/**
 * A menu, on its first page. newCareer: whether the game can start a new career here (NEW CAREER is left out if not).
 * { page, sel, newCareer, note }: note, a line the menu shows for a while (set by the flight).
 */
export function newMenu({ newCareer = true } = {}) {
  return { page: 'main', sel: 0, newCareer: !!newCareer, note: null };
}
/** The items on the menu's page as it stands. */
export function menuItems(m) {
  const list = PAGES[m.page] || MAIN;
  return m.page === 'main' && !m.newCareer ? list.filter((it) => it.id !== 'newCareer') : list;
}
const indexOf = (m, page, id) => Math.max(0, menuItems({ ...m, page }).findIndex((it) => it.id === id));
/** Back a page: the options and the confirmation to the main page, on the item that opened them. */
function back(m) {
  if (m.page === 'options') { m.page = 'main'; m.sel = indexOf(m, 'main', 'options'); }
  else if (m.page === 'confirm') { m.page = 'main'; m.sel = indexOf(m, 'main', 'newCareer'); }
}
/**
 * A key on the menu (as the pause menu takes them: ArrowUp/ArrowDown step, wrapping; Enter, Space or E choose; Escape
 * or Backspace go back a page). The page and the pick change here; what's to be done, if anything, is returned:
 * 'continue', 'newCareer', 'editor', 'general', 'graphics', 'controls', 'fullscreen', 'export' or 'import'.
 */
export function menuKey(m, k) {
  const items = menuItems(m), N = items.length;
  if (k === 'ArrowUp') { m.sel = (m.sel + N - 1) % N; return null; }
  if (k === 'ArrowDown') { m.sel = (m.sel + 1) % N; return null; }
  if (k === 'Escape' || k === 'Backspace') { back(m); return null; }
  if (k !== 'Enter' && k !== ' ' && k !== 'e') return null;
  const it = items[Math.max(0, Math.min(N - 1, m.sel))];
  switch (it.id) {
    case 'newCareer': m.page = 'confirm'; m.sel = 0; return null; // (NO, to begin with)
    case 'options': m.page = 'options'; m.sel = 0; return null;
    case 'back': case 'no': back(m); return null;
    case 'exportFirst': return 'export'; // (and the question stays, for YES or NO after)
    case 'yes': return 'newCareer';
    default: return it.id; // continue, editor, export, import; general, graphics, controls, fullscreen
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
/** The title block and the list, in picture pixels: the list starts at y0, an item every ROW pixels. */
export const LAYOUT = { x: 18, titleY: 20, y0: 84, row: 11, w: 96, h: 9, confirmY0: 130 };
/** Each item's box on the page as it stands ([x, y, w, h], picture pixels: for the mouse and the highlight). */
export function menuBoxes(m) {
  const L = LAYOUT, y0 = m.page === 'confirm' ? L.confirmY0 : L.y0;
  return menuItems(m).map((it, i) => [L.x - 4, y0 + i * L.row - 2, L.w, L.h]);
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
