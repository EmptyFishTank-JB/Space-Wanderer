// Textures: the game's finishes, in exactly its format (proposals/<id>/materials.json, drawn by
// src/ships/materials.js): { label, tileMeters, palette: { char: '#rrggbb' }, tile: [16 rows of 16 chars] (32 wide
// with projection 'fit', an instrument face laid once across its face; the game's own files also have 64×32 'fit'
// faces and 8×8 tiles, and Codex's pack one-pixel plain colors with no tileMeters, which are read and kept as they
// are), emissive (0..1, it lights itself), alpha (under 1,
// glass) }. A library is { schema, kind: 'texture-library', finishes: { id: finish } }; a design holds its
// own finishes the same way (design.finishes), so every call here that takes a library takes a design too. Edit a
// finish's pixels and palette; add, copy, rename and delete finishes; check them; export a library as a file's text
// and import one (merging, a clashing name renamed); bring in the game's own finishes from a materials.json (copied,
// the source untouched). Pure: no DOM.

export const LIBRARY_KIND = 'texture-library';
export const LIBRARY_SCHEMA = 1;
export const TILE_H = 16;
/** The sizes a tile may be each way (the game's own files have 8×8, 16×16, 32×16 and 64×32). */
export const SIZES = [8, 16, 32, 64];
/** Characters a palette may use, in the order new colors take them. */
export const PALETTE_CHARS = '.#+:-o*=%@&xsdatgcwhkmnpruvyzXSDATGCWHKMNPRUVYZ0123456789$!?~^;<>/|_';
/** A tile may also be a single pixel (a plain color: the pack's finishes have them, the game lays one as it lays any), read and kept. */
const PLAIN = (f) => Array.isArray(f.tile) && f.tile.length === 1 && typeof f.tile[0] === 'string' && f.tile[0].length === 1;
// #rrggbb; the game's own files also have #rrggbbaa (a see-through pixel on a combiner glass), read and kept
const HEX = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
const ID = /^[A-Za-z0-9_-]+$/;

/** A new library, empty or holding copies of the finishes given. */
export const createLibrary = (finishes = {}) => ({ schema: LIBRARY_SCHEMA, kind: LIBRARY_KIND, finishes: copy(finishes) });
const copy = (x) => JSON.parse(JSON.stringify(x));

/** A blank finish: one color all over, 16×16 (32×16 for a 'fit' face) unless sized otherwise. */
export function newFinish({ label = 'New finish', color = '#808080', tileMeters = 1, width = null, height = TILE_H, projection = null, emissive = null, alpha = null } = {}) {
  if (!HEX.test(color)) throw new Error('a color is #rrggbb');
  const w = width ?? (projection === 'fit' ? 32 : 16);
  if (!SIZES.includes(w) || !SIZES.includes(height)) throw new Error(`a tile is ${SIZES.join(', ')} pixels each way`);
  const f = { label: String(label), tileMeters, palette: { '.': color.toLowerCase() }, tile: Array.from({ length: height }, () => '.'.repeat(w)) };
  if (projection === 'fit') f.projection = 'fit';
  if (emissive !== null) f.emissive = emissive;
  if (alpha !== null) f.alpha = alpha;
  return f;
}

// ───── the library ─────
const finishOf = (lib, id) => { const f = lib.finishes[id]; if (!f) throw new Error(`no finish ${id}`); return f; };
export { finishOf as getFinish };
/** A name not yet taken, from `id` (id, id_2, id_3 …). */
export function freeId(lib, id) {
  const base = String(id).replace(/[^A-Za-z0-9_-]+/g, '_') || 'finish';
  if (!lib.finishes[base]) return base;
  let n = 2;
  while (lib.finishes[`${base}_${n}`]) n++;
  return `${base}_${n}`;
}
/** A finish added under `id` (or the next free name after it); the name it got. */
export function addFinish(lib, id, finish) {
  const key = freeId(lib, id);
  lib.finishes[key] = copy(finish);
  return key;
}
/** A copy of a finish under a new name; the name. */
export function duplicateFinish(lib, id, newId = null) {
  const f = finishOf(lib, id), key = freeId(lib, newId || `${id}_copy`);
  lib.finishes[key] = copy(f);
  if (!newId) lib.finishes[key].label = `${f.label} (copy)`;
  return key;
}
/**
 * A finish renamed: { ok } or { ok: false, reason } (a name taken or not allowed). On a design, every face using it
 * follows (pass the design as `lib`).
 */
export function renameFinish(lib, from, to) {
  finishOf(lib, from);
  if (!ID.test(to)) return { ok: false, reason: 'a finish name is letters, digits, _ and -' };
  if (to === from) return { ok: true };
  if (lib.finishes[to]) return { ok: false, reason: `${to} is taken` };
  // keep the order of the library
  lib.finishes = Object.fromEntries(Object.entries(lib.finishes).map(([k, v]) => [k === from ? to : k, v]));
  for (const f of facesOf(lib)) if (f.finish === from) f.finish = to;
  return { ok: true };
}
/**
 * A finish deleted. On a design whose faces use it, refused unless `replaceWith` names another finish for them.
 * { ok } or { ok: false, reason }.
 */
export function deleteFinish(lib, id, { replaceWith = null } = {}) {
  finishOf(lib, id);
  const using = facesOf(lib).filter((f) => f.finish === id);
  if (using.length && !replaceWith) return { ok: false, reason: `${using.length} face(s) use ${id}: name a finish to give them instead` };
  if (replaceWith && (replaceWith === id || !lib.finishes[replaceWith])) return { ok: false, reason: `no finish ${replaceWith} to give them` };
  for (const f of using) f.finish = replaceWith;
  delete lib.finishes[id];
  return { ok: true };
}
/** The faces of a design (any holder of `objects` and `prefabs`); none for a plain library. */
function facesOf(lib) {
  const objs = [...(lib.objects || []), ...(lib.prefabs || []).flatMap((p) => p.objects || [])];
  return objs.flatMap((o) => (o.mesh ? o.mesh.faces : []));
}
/** A finish's label, size of tile, projection, glow and see-through set (any of them). */
export function setFinishProps(finish, { label, tileMeters, projection, emissive, alpha } = {}) {
  if (label !== undefined) finish.label = String(label);
  if (tileMeters !== undefined) { if (!(tileMeters > 0)) throw new Error('tileMeters must be more than zero'); finish.tileMeters = tileMeters; }
  if (projection !== undefined) setProjection(finish, projection);
  for (const [k, v] of [['emissive', emissive], ['alpha', alpha]]) {
    if (v === undefined) continue;
    if (v === null) delete finish[k];
    else { if (!(v >= 0 && v <= 1)) throw new Error(`${k} is between 0 and 1`); finish[k] = v; }
  }
}
/** Laid by the meter (null) or once across its face ('fit'); with `resize`, the tile made 32×16 or 16×16 to suit. */
export function setProjection(finish, projection, { resize = true } = {}) {
  if (projection !== null && projection !== 'fit') throw new Error("a projection is 'fit' or none");
  if (resize) resizeTile(finish, projection === 'fit' ? 32 : 16, 16);
  if (projection === 'fit') finish.projection = 'fit';
  else delete finish.projection;
}
/** The tile made w × h (each 8, 16, 32 or 64): repeated to grow, cut to shrink. */
export function resizeTile(finish, w, h) {
  if (!SIZES.includes(w) || !SIZES.includes(h)) throw new Error(`a tile is ${SIZES.join(', ')} pixels each way`);
  const rows = finish.tile.map((row) => (row.length === w ? row : row.repeat(Math.ceil(w / row.length)).slice(0, w)));
  finish.tile = Array.from({ length: h }, (_, y) => rows[y % rows.length]);
}

// ───── pixels and palette ─────
export const tileSize = (finish) => ({ w: finish.tile[0].length, h: finish.tile.length });
export function getPixel(finish, x, y) { return finish.tile[y][x]; }
const inside = (finish, x, y) => Number.isInteger(x) && Number.isInteger(y) && y >= 0 && y < finish.tile.length && x >= 0 && x < finish.tile[0].length;
/** One pixel set to a palette color (its character). */
export function setPixel(finish, x, y, ch) {
  if (!inside(finish, x, y)) throw new Error(`no pixel ${x}, ${y}`);
  if (!(ch in finish.palette)) throw new Error(`no color ${ch} in the palette`);
  const row = finish.tile[y];
  finish.tile[y] = row.slice(0, x) + ch + row.slice(x + 1);
}
/** One pixel painted a color (#rrggbb), added to the palette if it isn't there; the character used. */
export function paintPixel(finish, x, y, hex) {
  const ch = charFor(finish, hex);
  setPixel(finish, x, y, ch);
  return ch;
}
/**
 * A fill from a pixel: the area of its color touching it (sides, not corners), or with `contiguous: false` every
 * pixel of that color. How many pixels changed.
 */
export function fill(finish, x, y, ch, { contiguous = true } = {}) {
  if (!inside(finish, x, y)) throw new Error(`no pixel ${x}, ${y}`);
  if (!(ch in finish.palette)) throw new Error(`no color ${ch} in the palette`);
  const from = finish.tile[y][x];
  if (from === ch) return 0;
  const rows = finish.tile.map((r) => [...r]), { w, h } = tileSize(finish);
  let n = 0;
  if (!contiguous) {
    for (const r of rows) for (let i = 0; i < r.length; i++) if (r[i] === from) { r[i] = ch; n++; }
  } else {
    const stack = [[x, y]];
    while (stack.length) {
      const [px, py] = stack.pop();
      if (px < 0 || py < 0 || px >= w || py >= h || rows[py][px] !== from) continue;
      rows[py][px] = ch; n++;
      stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
    }
  }
  finish.tile = rows.map((r) => r.join(''));
  return n;
}
/** The character a color has in the palette, added (on the next free character) if it isn't there. */
export function charFor(finish, hex) {
  if (!HEX.test(hex)) throw new Error('a color is #rrggbb');
  const c = hex.toLowerCase(), have = Object.entries(finish.palette).find(([, v]) => v.toLowerCase() === c);
  return have ? have[0] : addPaletteColor(finish, c);
}
/** A palette color changed (every pixel of it with it). */
export function setPaletteColor(finish, ch, hex) {
  if (!(ch in finish.palette)) throw new Error(`no color ${ch} in the palette`);
  if (!HEX.test(hex)) throw new Error('a color is #rrggbb');
  finish.palette[ch] = hex.toLowerCase();
}
/** A color added to the palette, on `ch` or the next free character; the character. */
export function addPaletteColor(finish, hex, ch = null) {
  if (!HEX.test(hex)) throw new Error('a color is #rrggbb');
  const key = ch ?? [...PALETTE_CHARS].find((c) => !(c in finish.palette));
  if (!key || key.length !== 1 || /\s|"|\\/.test(key)) throw new Error('no free character for the color (or one not allowed)');
  if (key in finish.palette) throw new Error(`${key} is already in the palette`);
  finish.palette[key] = hex.toLowerCase();
  return key;
}
/** A palette color taken out, its pixels given another color of the palette. { ok } or { ok: false, reason }. */
export function removePaletteColor(finish, ch, mapTo) {
  if (!(ch in finish.palette)) return { ok: false, reason: `no color ${ch} in the palette` };
  if (Object.keys(finish.palette).length < 2) return { ok: false, reason: 'a palette keeps at least one color' };
  if (mapTo === ch || !(mapTo in finish.palette)) return { ok: false, reason: 'its pixels need another color of the palette' };
  finish.tile = finish.tile.map((r) => r.split(ch).join(mapTo));
  delete finish.palette[ch];
  return { ok: true };
}
/** How many pixels each palette color has. */
export function colorCounts(finish) {
  const n = Object.fromEntries(Object.keys(finish.palette).map((k) => [k, 0]));
  for (const r of finish.tile) for (const c of r) n[c] = (n[c] || 0) + 1;
  return n;
}

// ───── checking ─────
/** What's wrong with a finish for the game, if anything: [text]. */
export function validateFinish(f) {
  const p = [];
  if (!f || typeof f !== 'object') return ['not a finish'];
  if (typeof f.label !== 'string' || !f.label) p.push('no label');
  // (a plain color needs no tile size: the game takes 1)
  if (f.tileMeters !== undefined || (f.projection !== 'fit' && !PLAIN(f))) if (!(typeof f.tileMeters === 'number' && f.tileMeters > 0)) p.push('tileMeters must be a number more than zero');
  if (!f.palette || typeof f.palette !== 'object' || !Object.keys(f.palette).length) p.push('no palette');
  else for (const [k, v] of Object.entries(f.palette)) {
    if (k.length !== 1) p.push(`palette key "${k}" is not one character`);
    if (typeof v !== 'string' || !HEX.test(v)) p.push(`palette color ${k} is not #rrggbb (or #rrggbbaa)`);
  }
  if (f.projection !== undefined && f.projection !== 'fit') p.push("projection is 'fit' or absent");
  if (!Array.isArray(f.tile) || !(SIZES.includes(f.tile.length) || PLAIN(f))) p.push(`tile must be ${SIZES.join(', ')} rows (16 as a rule), or one pixel`);
  else {
    const w = typeof f.tile[0] === 'string' ? f.tile[0].length : 0;
    if (!(SIZES.includes(w) || PLAIN(f)) || f.tile.some((r) => typeof r !== 'string' || r.length !== w)) p.push(`each row must be the same length, ${SIZES.join(', ')} characters (16 as a rule, 32 for a 'fit' face)`);
    const bad = new Set();
    for (const r of f.tile) if (typeof r === 'string') for (const c of r) if (f.palette && !(c in f.palette)) bad.add(c);
    if (bad.size) p.push(`pixels of colors not in the palette: ${[...bad].join(' ')}`);
  }
  for (const k of ['emissive', 'alpha']) if (f[k] !== undefined && !(typeof f[k] === 'number' && f[k] >= 0 && f[k] <= 1)) p.push(`${k} is between 0 and 1`);
  const extra = Object.keys(f).filter((k) => !['label', 'tileMeters', 'palette', 'tile', 'projection', 'emissive', 'alpha'].includes(k));
  if (extra.length) p.push(`fields the game doesn't read: ${extra.join(', ')}`);
  return p;
}
/** A whole library checked: { ok, problems: [{ id, problem }] }. */
export function validateLibrary(lib) {
  const problems = [];
  if (!lib || typeof lib.finishes !== 'object' || !lib.finishes) return { ok: false, problems: [{ id: null, problem: 'no finishes' }] };
  for (const [id, f] of Object.entries(lib.finishes)) {
    if (!ID.test(id)) problems.push({ id, problem: 'a finish name is letters, digits, _ and -' });
    for (const problem of validateFinish(f)) problems.push({ id, problem });
  }
  return { ok: !problems.length, problems };
}

// ───── files ─────
/** The library as a file's text: { schema, kind: 'texture-library', finishes }. */
export function exportLibrary(lib, ids = null) {
  const finishes = ids ? Object.fromEntries(ids.map((id) => [id, finishOf(lib, id)])) : lib.finishes;
  return JSON.stringify({ schema: LIBRARY_SCHEMA, kind: LIBRARY_KIND, finishes }, null, 1);
}
/**
 * Finishes merged in: each new one added; one the same as a finish already there skipped; one under a taken name but
 * different added under the next free name; an unsound one left out with its problems. { added, renamed: { from: to },
 * skipped, rejected: [{ id, problems }] }. With `variants` (finishes from many files, the same name meaning different
 * finishes in some), one the same as one an earlier merge kept under a new name is skipped too (renamed says where it is).
 */
export function mergeFinishes(lib, finishes, { variants = false } = {}) {
  const added = [], renamed = {}, skipped = [], rejected = [];
  for (const [id, f] of Object.entries(finishes || {})) {
    const problems = validateFinish(f).filter((p) => !p.startsWith("fields the game doesn't read"));
    if (problems.length) { rejected.push({ id, problems }); continue; }
    const clean = { ...copy(f) };
    for (const k of Object.keys(clean)) if (!['label', 'tileMeters', 'palette', 'tile', 'projection', 'emissive', 'alpha'].includes(k)) delete clean[k];
    const have = lib.finishes[id], text = JSON.stringify(clean);
    if (have && JSON.stringify(have) === text) { skipped.push(id); continue; }
    // with `variants`, one the same as a finish already kept under a new name for it (id_2, id_3 …) isn't doubled either
    if (variants && have) {
      const base = String(id).replace(/[^A-Za-z0-9_-]+/g, '_') || 'finish';
      const twin = Object.keys(lib.finishes).find((k) => k.startsWith(base + '_') && /^\d+$/.test(k.slice(base.length + 1)) && JSON.stringify(lib.finishes[k]) === text);
      if (twin) { skipped.push(id); renamed[id] = twin; continue; }
    }
    const key = have || !ID.test(id) ? freeId(lib, id) : id;
    lib.finishes[key] = clean;
    if (key !== id) renamed[id] = key;
    added.push(key);
  }
  return { added, renamed, skipped, rejected };
}
/** A library file's text imported (merged; see mergeFinishes): { ok, ...merge } or { ok: false, reason }. */
export function importLibrary(lib, text) {
  let data;
  try { data = typeof text === 'string' ? JSON.parse(text) : text; } catch (e) { return { ok: false, reason: `not JSON: ${e.message}` }; }
  if (!data || data.kind !== LIBRARY_KIND || typeof data.finishes !== 'object' || !data.finishes) return { ok: false, reason: 'not a texture library file' };
  if (data.schema > LIBRARY_SCHEMA) return { ok: false, reason: `made by a newer editor (schema ${data.schema})` };
  return { ok: true, ...mergeFinishes(lib, data.finishes) };
}
/**
 * The game's own finishes brought in from a materials.json ({ format, version, materials }, or the materials map, or
 * its text): copied, the source untouched. { ok, ...merge } or { ok: false, reason }.
 */
export function importGameFinishes(lib, materials) {
  let data = materials;
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { return { ok: false, reason: `not JSON: ${e.message}` }; } }
  let map = data;
  // { format, version, materials } as the ship proposals have it, or a further { materials } inside (the concourse's)
  while (map && map.materials && typeof map.materials === 'object' && !Array.isArray(map.materials.tile)) map = map.materials;
  if (!map || typeof map !== 'object' || !Object.values(map).every((f) => f && Array.isArray(f.tile))) return { ok: false, reason: 'not a materials file' };
  return { ok: true, ...mergeFinishes(lib, copy(map)) };
}
/** Chosen finishes copied from one library (or design) into another (merged). */
export const copyFinishes = (from, to, ids) => mergeFinishes(to, Object.fromEntries(ids.map((id) => [id, finishOf(from, id)])));

// ───── for drawing ─────
const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
/** The tile as RGBA pixels ({ w, h, data: Uint8ClampedArray }), for a canvas (alpha from the finish's alpha). */
export function finishPixels(finish) {
  const { w, h } = tileSize(finish), data = new Uint8ClampedArray(w * h * 4), a = Math.round((finish.alpha ?? 1) * 255);
  finish.tile.forEach((row, y) => [...row].forEach((ch, x) => {
    const hex = finish.palette[ch] || '#ff00ff', c = rgb(hex), i = (y * w + x) * 4;
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = hex.length === 9 ? Math.round((a * parseInt(hex.slice(7, 9), 16)) / 255) : a;
  }));
  return { w, h, data };
}
/** The finish's average color, #rrggbb (what the game shows for a face too far off to show its pixels). */
export function averageColor(finish) {
  const { w, h } = tileSize(finish), s = [0, 0, 0];
  for (const row of finish.tile) for (const ch of row) { const c = rgb(finish.palette[ch] || '#ff00ff'); s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; }
  return '#' + s.map((v) => Math.round(v / (w * h)).toString(16).padStart(2, '0')).join('');
}
