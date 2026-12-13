// "BACK TO GAME": one shared script for every developer page (dev/*.html, the ship editor). In the installed app (its own
// window, no browser back button) the page shows a small fixed button, and Escape or a controller's B goes the same way: back
// to the game's main menu, on the DEVELOPER list, with the page it came from picked. In a browser tab, where the browser's
// back button is, nothing shows (add ?backbar to see it there). A page that needs Escape for itself says so:
// <script type="module" src="backbar.js" data-esc="off"> keeps the button and the pad's B but leaves Escape alone.
const ROOT = new URL('../', import.meta.url);

/** The game's address that opens the main menu on the DEVELOPER list, the page it was left from named (its address under the game's folder). */
export function gameUrl(here = location.pathname) {
  const from = decodeURIComponent(here).slice(decodeURIComponent(ROOT.pathname).length).replace(/index\.html$/, '');
  const u = new URL('./', ROOT);
  u.searchParams.set('menu', 'developer');
  if (from) u.searchParams.set('from', from);
  return u.href;
}

const inApp = () => {
  try {
    return /[?&]backbar\b/.test(location.search) || ['standalone', 'fullscreen', 'minimal-ui'].some((m) => matchMedia(`(display-mode: ${m})`).matches) || !!navigator.standalone;
  } catch { return false; }
};

function mount() {
  const me = document.currentScript || document.querySelector('script[src$="backbar.js"]');
  const escOn = !(me && me.dataset && me.dataset.esc === 'off');
  const go = () => location.assign(gameUrl());
  if (!inApp()) return;
  const a = document.createElement('a');
  a.href = gameUrl();
  a.textContent = '◀ BACK TO GAME';
  a.setAttribute('aria-label', 'Back to the game\'s main menu');
  a.style.cssText = 'position:fixed;top:6px;left:6px;z-index:2147483647;padding:4px 9px;font:11px/1.2 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.06em;color:#bff5dc;background:rgba(8,14,12,.82);border:1px solid rgba(150,240,190,.55);border-radius:3px;text-decoration:none;cursor:pointer;opacity:.8';
  a.addEventListener('mouseenter', () => { a.style.opacity = '1'; });
  a.addEventListener('mouseleave', () => { a.style.opacity = '.8'; });
  a.addEventListener('focus', () => { a.style.opacity = '1'; });
  document.body.appendChild(a);
  if (escOn) {
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      go();
    });
  }
  // a controller's B (button 1 of the standard layout), polled only while a controller is connected
  let timer = null, was = false;
  const poll = () => {
    const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
    const on = [...pads].some((p) => p && p.buttons[1] && p.buttons[1].pressed);
    if (on && !was) go();
    was = on;
  };
  const watch = () => { if (!timer) timer = setInterval(poll, 90); };
  window.addEventListener('gamepadconnected', watch);
  if (navigator.getGamepads && [...navigator.getGamepads()].some(Boolean)) watch();
}

if (typeof document !== 'undefined') {
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
}
