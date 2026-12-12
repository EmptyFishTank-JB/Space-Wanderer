// The game's own mouse cursors, in its pixel style: a pointer for the menus
// and the maps (green, outlined dark), and a crosshair for looking about.
// (in the menus and option screens, body.menuptr, the pointer is the menus' own morphing cursor, src/ui/ptrcursor.js: none here.)
// Drawn once into small images and set on the game's canvas by CSS; the menus
// show the pointer whenever they're open (body.menu), even while the cursor
// would otherwise hide.
const GREEN = '#96f0be', DARK = '#081012';
// each a pixel map: X the outline, G the fill, . clear
const ARROW = [
  'X..........',
  'XX.........',
  'XGX........',
  'XGGX.......',
  'XGGGX......',
  'XGGGGX.....',
  'XGGGGGX....',
  'XGGGGGGX...',
  'XGGGGGGGX..',
  'XGGGGXXXXX.',
  'XGGXGX.....',
  'XGX.XGX....',
  'XX..XGX....',
  '.....XGX...',
  '.....XX....',
];
const CROSS = [
  '.....XXX.....',
  '.....XGX.....',
  '.....XGX.....',
  '.....XGX.....',
  'XXXX.....XXXX',
  'XGGG.....GGGX',
  'XXXX..G..XXXX',
  '.............',
  '.....XGX.....',
  '.....XGX.....',
  '.....XGX.....',
  '.....XXX.....',
];
/** A pixel map drawn at k screen pixels a pixel, as a PNG data URL. */
function image(map, k) {
  const h = map.length, w = map[0].length, c = document.createElement('canvas');
  c.width = w * k; c.height = h * k;
  const g = c.getContext('2d');
  map.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '.') return; g.fillStyle = ch === 'X' ? DARK : GREEN; g.fillRect(x * k, y * k, k, k); }));
  return c.toDataURL('image/png');
}
let done = false;
/** Set the cursors on the game's canvas (#feed), once. */
export function installCursors() {
  if (done || typeof document === 'undefined') return;
  done = true;
  const k = (globalThis.devicePixelRatio || 1) >= 1.5 ? 3 : 2;
  const arrow = image(ARROW, k), cross = image(CROSS, k), cx = Math.floor((CROSS[0].length * k) / 2), cy = Math.floor((CROSS.length * k) / 2);
  const st = document.createElement('style');
  st.textContent = `#feed { cursor: url(${arrow}) 0 0, default; }
body.walking #feed { cursor: url(${cross}) ${cx} ${cy}, crosshair; }
body.menu #feed, body.menu.passive #feed, body.menu.walking #feed { cursor: url(${arrow}) 0 0, default !important; }
/* (more specific than the menu's arrow above whatever else the body is: walking, passive; the main menu is both) */
html body.menuptr #feed, html body.menuptr.menu #feed, html body.menuptr.menu.passive #feed, html body.menuptr.menu.walking #feed, html body.menuptr.menu.passive.walking #feed { cursor: none !important; }`;
  document.head.appendChild(st);
}
