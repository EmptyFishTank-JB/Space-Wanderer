// proposals/spar/spar.json read as a ship proposal the editor can open. It is its own format, not a geometry.json:
// volumes (rooms as boxes: x, y and z ranges and a floor), openings between them, the cockpit's controls and modules
// (boxes at a point with a size). It holds no hull, so what comes of it is the pressurized interior: each volume a
// room (its floor, walls and ceiling built as the game builds a room), each opening a doorway (a pressure door, an
// arch, a step, a curtain, a hatch), each module a fitting box in its volume, finished in the file's own palette. The
// cockpit's controls and the openings' kinds have no shape to give and stay in spar.json, which is kept with the
// design and written back with it. The frame is the game's (x fore, y starboard, z up, meters), as proposal.js reads
// it. Pure: no DOM.

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const range = (a) => Array.isArray(a) && a.length === 2 && a.every(finite) && a[1] > a[0];
const hexOf = (c) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const plain = (label, c) => ({ label, tileMeters: 1, palette: { '.': hexOf(c) }, tile: ['.'] });

/** How a floor is finished, from its name, in the file's own palette: [palette color, finish name]. */
const FLOOR = (name) => (/grating/.test(name) ? 'soot' : /tie_down|plate|diamond/.test(name) ? 'plate' : /pad/.test(name) ? 'cloth' : /tile/.test(name) ? 'data' : 'plate');
/** The finish a module is painted by what it does. */
const PAINT = (m) => (/screen|terminal|fault_list|camera/.test(`${m.id} ${m.interact}`) ? 'data' : /breaker|valve|dump|handle|cycle|cabinet/.test(`${m.id} ${m.interact}`) ? 'warn' : /sleep|locker|pantry|sit|hang|bunk/.test(`${m.id} ${m.interact}`) ? 'cloth' : /reactor|heat|plate|spout/.test(`${m.id} ${m.interact}`) ? 'amber' : /suit|fabricator/.test(m.id) ? 'soot' : 'plate');

/**
 * spar.json (parsed) as { ok, geometry, materials } (a proposal's geometry.json and materials.json, for importProposal),
 * or { ok: false, reason }.
 */
export function sparProposal(spar) {
  if (!spar || typeof spar !== 'object' || !Array.isArray(spar.volumes)) return { ok: false, reason: 'not a spar.json (no volumes)' };
  const palette = spar.palette && typeof spar.palette === 'object' ? spar.palette : {};
  const vols = spar.volumes.filter((v) => v && typeof v.id === 'string' && range(v.x) && range(v.y) && range(v.z));
  if (!vols.length) return { ok: false, reason: 'no volume with an x, y and z range' };
  const byId = new Map(vols.map((v) => [v.id, v]));
  const used = new Set(['plate', 'soot', 'cloth', 'data', 'warn', 'amber', 'lamp', 'glass']);
  const materials = {};
  for (const k of used) materials[k] = plain(`${k[0].toUpperCase()}${k.slice(1)} (Spar's palette)`, palette[k] || [128, 128, 128]);
  materials.bulkhead = plain('Bulkhead plate', palette.plate || [92, 78, 62]);
  const rooms = vols.map((v) => {
    const floorMaterial = `floor_${v.floor || 'plate'}`;
    if (!materials[floorMaterial]) materials[floorMaterial] = plain(`Floor: ${String(v.floor || 'plate').replace(/_/g, ' ')}`, palette[FLOOR(String(v.floor || ''))] || [92, 78, 62]);
    return {
      id: v.id, name: v.name || v.id, outline: [[v.x[0], v.y[0]], [v.x[1], v.y[0]], [v.x[1], v.y[1]], [v.x[0], v.y[1]]],
      floor: v.z[0], ceiling: v.z[1], floorMaterial, wallMaterial: 'bulkhead', role: v.role,
    };
  });
  // the openings: a doorway in the wall between two volumes (or out of one)
  const portals = [];
  for (const o of Array.isArray(spar.openings) ? spar.openings : []) {
    if (!o || typeof o.id !== 'string' || !byId.has(o.a)) continue;
    const a = byId.get(o.a), b = o.b !== 'outside' && byId.has(o.b) ? o.b : null;
    let segment = null;
    if (o.along === 'y' && finite(o.at) && finite(o.fromX) && finite(o.toX)) segment = [[o.fromX, o.at], [o.toX, o.at]];
    else if (Array.isArray(o.at) && o.at.length >= 2 && finite(o.w)) {
      const [x, y] = o.at, hw = o.w / 2, onX = a.x.some((q) => Math.abs(q - x) < 1e-6) && y > a.y[0] - 1e-6 && y < a.y[1] + 1e-6;
      segment = onX ? [[x, y - hw], [x, y + hw]] : [[x - hw, y], [x + hw, y]];
    }
    if (!segment) continue;
    const rise = Array.isArray(o.at) && finite(o.at[2]) ? o.at[2] : 0;
    portals.push({ id: o.id, a: o.a, b, segment, height: Math.min((finite(o.h) ? o.h : 2) + rise, a.z[1] - a.z[0] + 0), label: o.kind ? `${o.kind}` : o.id });
  }
  // the modules: a box at a point (its middle in x and y, its base in z)
  const interior = [];
  for (const m of Array.isArray(spar.modules) ? spar.modules : []) {
    if (!m || typeof m.id !== 'string' || !byId.has(m.volume) || !Array.isArray(m.at) || !Array.isArray(m.size) || !m.at.every(finite) || !m.size.every(finite)) continue;
    const [x, y, z] = m.at, [sx, sy, sz] = m.size, h = sz > 0 ? sz : 0.04;
    interior.push({ id: m.id, room: m.volume, name: m.id.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), material: PAINT(m), box: [x - sx / 2, y - sy / 2, z, x + sx / 2, y + sy / 2, z + h], solid: true });
  }
  const lo = [Math.min(...vols.map((v) => v.x[0])), Math.min(...vols.map((v) => v.y[0])), Math.min(...vols.map((v) => v.z[0]))];
  const hi = [Math.max(...vols.map((v) => v.x[1])), Math.max(...vols.map((v) => v.y[1])), Math.max(...vols.map((v) => v.z[1]))];
  const ship = {
    id: spar.id || 'spar', name: spar.name || 'Spar', role: spar.class || '', manufacturer: '', sizeClass: 'medium', axes: { x: 'fore', y: 'starboard', z: 'up' }, units: 'meters',
    design: 'Interior only: read from spar.json (volumes, openings, modules); the hull is not in that file', bounds: [lo, hi], dimensions: { length: hi[0] - lo[0], beam: hi[1] - lo[1], height: hi[2] - lo[2] }, revision: 1,
  };
  const geometry = { schema: 1, ship, exterior: [], rooms, portals, windows: [], interior, interactions: [], spawn: null, landmarks: {} };
  return { ok: true, geometry, materials: { format: 'spar-materials', version: 1, materials }, report: { rooms: rooms.length, portals: portals.length, modules: interior.length } };
}
