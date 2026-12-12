// The four factions' emblems, small pixel icons in each faction's color, as data: one grid per size (7, 9 and 15
// pixels square), drawn with three tones of the faction's color: '#' the color itself, '+' a lighter one (lit parts),
// 'o' a darker one (shade), '.' nothing. All four are original designs:
//   meridian: the Meridian Compact: a ring (the world) with one line run clean through it, a meridian standing over
//             the two poles, a lit pole at the top.
//   lantern:  the Free Lantern Worlds: a hanging lantern, its handle over a cap, dark glass round a bright flame.
//   hale:     the Hale Survey Directorate: a survey mark, a triangulation pyramid with the measured point lit in it.
//   cobalt:   the Cobalt Reach Cooperative: a cut crystal block, three faces, the lit top face up.
import { px } from './gfx.js';

/** The factions' colors (the galaxy map's faction rings, bubbles and these emblems use the same). */
export const FACTION_COLORS = { meridian: [120, 200, 255], lantern: [255, 205, 110], hale: [160, 240, 160], cobalt: [200, 150, 255] };
export const EMBLEM_SIZES = [7, 9, 15];

const A = (s) => s.trim().split('\n').map((r) => r.trim());
export const EMBLEMS = {
  meridian: {
    name: 'Meridian Compact',
    7: A(`
...+...
..###..
.#.#.#.
.#.#.#.
.#.#.#.
..###..
...#...`),
    9: A(`
....+....
...###...
..#.#.#..
.#..#..#.
.#..#..#.
.#..#..#.
..#.#.#..
...###...
....#....`),
    15: A(`
.......+.......
.....##+##.....
...###o#o###...
..##.o.#.o.##..
..#.o..#..o.#..
.##.o..#..o.##.
.#..o..#..o..#.
.#..o.+++.o..#.
.#..o..#..o..#.
.##.o..#..o.##.
..#.o..#..o.#..
..##.o.#.o.##..
...###o#o###...
.....#####.....
.......#.......`),
  },
  lantern: {
    name: 'Free Lantern Worlds',
    7: A(`
..###..
.#...#.
.#####.
.#o+o#.
.#o+o#.
.#####.
..#.#..`),
    9: A(`
...###...
..#...#..
..#####..
.#ooooo#.
.#oo+oo#.
.#o+++o#.
..#ooo#..
.#######.
..#...#..`),
    15: A(`
.....#####.....
....#.....#....
....#.....#....
...#########...
..###########..
...#ooo+ooo#...
...#oo+++oo#...
...#o+++++o#...
...#oo+++oo#...
...#ooo+ooo#...
....#ooooo#....
..###########..
...#########...
.....#...#.....
....##...##....`),
  },
  hale: {
    name: 'Hale Survey Directorate',
    7: A(`
...#...
..#.#..
..#.#..
.#.+.#.
.#...#.
#.....#
#######`),
    9: A(`
....#....
...#.#...
...#.#...
..#...#..
..#.+.#..
.#.....#.
.#.....#.
#.......#
#########`),
    15: A(`
.......#.......
.......#.......
......#.#......
......#.#......
.....#...#.....
.....#...#.....
....#..+..#....
....#.+++.#....
...#...+...#...
...#.......#...
..#.........#..
..#.........#..
.#...........#.
.#...........#.
###############`),
  },
  cobalt: {
    name: 'Cobalt Reach Cooperative',
    7: A(`
..###..
.#+++#.
##+++##
#.###.#
#..#..#
.#.#.#.
..###..`),
    9: A(`
...###...
.##+++##.
##+++++##
#.##+##.#
#...#...#
#...#...#
.#..#..#.
..##.##..
....#....`),
    15: A(`
.......#.......
.....##+##.....
...##+++++##...
.##+++++++++##.
##+++++++++++##
#.##+++++++##.#
#...##+++##...#
#.....###.....#
#......#......#
#......#......#
#......#......#
.##....#....##.
...##..#..##...
.....#####.....
.......#.......`),
  },
};
export const EMBLEM_FACTIONS = Object.keys(EMBLEMS);

/** The emblem size (7, 9 or 15 px) for a size the map has room for (px across): 0 when it's too small to read. */
export const emblemSizeFor = (room) => (room < 6.5 ? 0 : room < 8.5 ? 7 : room < 13 ? 9 : 15);

const TONE = { '#': (c) => c, '+': (c) => c.map((v) => Math.round(v + (255 - v) * 0.55)), o: (c) => c.map((v) => Math.round(v * 0.5)) };
/** An emblem's pixels: [[dx, dy, [r, g, b]]], from its top left corner, in the faction's color (or `color`). null for an unknown faction or size. */
export function emblemPixels(faction, size, color) {
  const e = EMBLEMS[faction], rows = e && e[size];
  if (!rows) return null;
  const c = color || FACTION_COLORS[faction], out = [];
  rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] !== '.') out.push([x, y, TONE[row[x]](c)]); });
  return out;
}
/**
 * Draws a faction's emblem (size 7, 9 or 15, or 0 / unknown for nothing) with its top left corner at (x, y), at alpha `a`;
 * a one-pixel dark outline round it when `outline` is set so it reads over stars. Returns whether anything was drawn.
 */
export function drawEmblem(ctx, faction, x, y, size, a = 1, outline = true) {
  const pix = emblemPixels(faction, size);
  if (!pix) return false;
  x = Math.round(x); y = Math.round(y);
  if (outline) {
    const have = new Set(pix.map(([dx, dy]) => dy * 32 + dx + 33));
    for (const [dx, dy] of pix) for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (!have.has((dy + oy) * 32 + dx + ox + 33)) px(ctx, [4, 6, 12], x + dx + ox, y + dy + oy, a * 0.6);
  }
  for (const [dx, dy, c] of pix) px(ctx, c, x + dx, y + dy, a);
  return true;
}
