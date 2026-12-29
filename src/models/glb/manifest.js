// A folder of .glb files (assets/stations/SPIRE_HANDOVER.md 7: exterior_far / _mid / _near.glb, zone_<name>.glb, kit.glb, markers.glb) as the
// manifest the game streams it by (view.js GlbSet): which file is which level, each zone's box and size, the links between zones, the doors on them;
// and a check of the export against the handover (budgets, names, markers), which tools/glb-manifest.mjs prints. Pure: given the baked assets.
import { zoneName, parseLink } from './zones.js';

/** The handover's triangle budgets (after modifiers), by file kind. */
export const HANDOVER_BUDGET = { exterior_far: [2000, 5000], exterior_mid: [30000, 50000], exterior_near: [150000, 300000], zone: [0, 300000] };

/**
 * The manifest: files [{ file, asset (bake.js's) }], opts { name, up, yawDeg, lodM }. Returns { manifest, report: [lines], problems: [lines] }.
 */
export function buildManifest(files, opts = {}) {
  const by = (re) => files.filter((f) => re.test(f.file));
  const levelFiles = ['exterior_near', 'exterior_mid', 'exterior_far'].map((k) => files.find((f) => new RegExp(`(^|/)${k}\\.glb$`, 'i').test(f.file))).filter(Boolean);
  const singles = levelFiles.length ? levelFiles : by(/\.glb$/i).filter((f) => !/(^|\/)(zone_|kit\.glb|markers\.glb)/i.test(f.file)).slice(0, 1);
  const zones = by(/(^|\/)zone_[^/]+\.glb$/i), kit = files.find((f) => /(^|\/)kit\.glb$/i.test(f.file)), mk = files.find((f) => /(^|\/)markers\.glb$/i.test(f.file));
  const report = [], problems = [];
  const zoneList = zones.map((f) => ({ name: zoneName(f.file), file: f.file, lo: f.asset.lo.map(r3), hi: f.asset.hi.map(r3), tris: f.asset.stats.drawnTris, uniqueTris: f.asset.stats.uniqueTris, bytes: f.asset.stats.bytes }));
  const names = zoneList.map((z) => z.name);
  // every marker of every file, the links among them (a link may be in either zone's file, or in markers.glb: kept once)
  const allMarkers = files.flatMap((f) => f.asset.markers.map((m) => ({ ...m, file: f.file })));
  const doors = [...allMarkers.filter((m) => m.kind === 'door'), ...files.flatMap((f) => f.asset.parts.filter((p) => /^door_/i.test(p.base)).map((p) => ({ name: p.base, p: p.t })))];
  const links = [], seen = new Set();
  for (const m of allMarkers.filter((q) => q.kind === 'link')) {
    if (seen.has(m.base)) continue;
    seen.add(m.base);
    const ab = parseLink(m.base, names);
    if (!ab) { problems.push(`${m.file}: ${m.name} names no two zones (zones: ${names.join(', ') || 'none'})`); continue; }
    const pair = [...ab].sort().join('|');
    if (links.some((L) => L.pair === pair && Math.hypot(L.p[0] - m.p[0], L.p[1] - m.p[1], L.p[2] - m.p[2]) < 3)) continue; // (the same doorway named from both sides: link_A_B and link_B_A)
    let door = null, dd = 4;
    for (const d of doors) { const x = Math.hypot(d.p[0] - m.p[0], d.p[1] - m.p[1], d.p[2] - m.p[2]); if (x < dd) { dd = x; door = d.name.replace(/\.\d{3,}$/, ''); } }
    links.push({ name: m.base, pair, p: m.p.map(r3), ...(door ? { door } : {}) });
  }
  const radius = Math.max(0, ...singles.map((f) => f.asset.radius));
  const manifest = {
    format: 'glb-set', version: 1, name: opts.name || 'glb', up: opts.up || 'auto', yawDeg: opts.yawDeg || 0,
    exterior: singles.map((f) => ({ file: f.file, tris: f.asset.stats.drawnTris, bytes: f.asset.stats.bytes })), lodM: opts.lodM || [2000, 15000], radius: r3(radius),
    ...(kit ? { kit: kit.file } : {}), ...(mk ? { markers: mk.file } : {}),
    zones: zoneList, links: links.map(({ pair, ...L }) => L),
  };
  // the check against the handover
  const budget = (f, kind) => {
    const [lo, hi] = HANDOVER_BUDGET[kind], t = f.asset.stats.drawnTris;
    report.push(`${f.file.padEnd(28)} ${String(t).padStart(9)} triangles drawn (${f.asset.stats.uniqueTris} stored), ${(f.asset.stats.bytes / 1048576).toFixed(1)} MB on the card, ${f.asset.stats.instances} instances, ${f.asset.markers.length} markers, ${f.asset.collision.length} col_*`);
    if (t > hi) problems.push(`${f.file}: ${t} triangles, over the handover's ${hi}`);
    if (t < lo) problems.push(`${f.file}: ${t} triangles, under the handover's ${lo} (fine if it reads; the budget is a ceiling)`);
  };
  for (const f of levelFiles) budget(f, f.file.match(/exterior_(near|mid|far)/i)[0].toLowerCase());
  for (const f of zones) budget(f, 'zone');
  if (kit) report.push(`${kit.file.padEnd(28)} ${kit.asset.meshes.length} kit meshes (${kit.asset.meshes.filter((m) => m.kit).length} named kit_*)`);
  if (levelFiles.length && levelFiles.length < 3) problems.push(`only ${levelFiles.length} of the 3 exterior levels`);
  for (const z of zoneList) {
    if (!allMarkers.some((m) => m.kind === 'spawn' && m.base.toLowerCase() === `spawn_${z.name}`.toLowerCase())) problems.push(`zone ${z.name}: no spawn_${z.name} marker`);
    if (!links.some((L) => L.name.includes(z.name))) problems.push(`zone ${z.name}: no link_ marker joins it to another zone`);
    const f = zones.find((q) => zoneName(q.file) === z.name);
    if (!f.asset.collision.some((c) => c.kind === 'floor' || c.kind === 'ramp')) problems.push(`zone ${z.name}: no col_floor_* / col_ramp_*: nothing to walk on`);
  }
  const ups = new Set(files.map((f) => f.asset.up));
  if (ups.size > 1) problems.push(`the files were read with different up axes (${[...ups].join(', ')}): give manifest.json an "up"`);
  report.push(`zones ${zoneList.length}, links ${links.length}, exterior radius ${r3(radius)} m, up ${[...ups].join('/')}`);
  return { manifest, report, problems };
}
const r3 = (v) => Math.round(v * 1000) / 1000;
