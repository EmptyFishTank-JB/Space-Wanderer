// The pilot's system map (split out of src/ui/pilot.js; the drawing and the pure parts are src/flight/sysmap.js): what it shows (this system's or
// another's, the marks, the bookmarks) and the lines that describe a world or a port, its views (the chart, the flat orrery, the 3D orrery), the
// pan, the zoom about a point, the focus on a world or a port and back, and a frame of the chart and of the focus.
// Made by systemMapOps(pl) (no behavior of its own beyond the code moved here): pl is the pilot's shared object (src/ui/pilot.js), whose getters and setters
// reach the pilot's live state and functions; every name read through it is listed in docs/engine/pilot-split.md.
import { systemScene, v3, solid, stationById, stationsOf } from '../../flight/world3d.js';
import { aerostatById, kindOf } from '../../flight/aerostat.js';
import { dirToWorld } from '../../flight/craft.js';
import { portIn, worldFocus, focusInto, focusBack, ZOOM_LO, ZOOM_HI, CHART_ZLO, CHART_ZHI, zoomNotch, panAbout } from '../../flight/sysmap.js';
import { axis as caxis } from '../controls.js';
import * as UI from '../../render/ui.js';
import { relicLabel, relicKnown } from '../../flight/charon.js';
import { fmtDist } from '../../flight/hud.js';
import { chartOf } from '../../flight/explore.js';
import { factionName } from '../../flight/career.js';
import { board, nextStep } from '../../flight/missions.js';
import { bookmarksIn } from '../../flight/bookmarks.js';
import { stormLines } from '../../flight/storm-finder.js';

export function systemMapOps(pl) {
  const { data, sound, profile, keys } = pl; // (the pilot's own objects, fixed for its life)
  /** A world or port in another system, for its map (from the galaxy map). */
  /** A belt's or a companion star's lines (they're not worlds), or null. */
  function describeOther(it) {
    if (it.kind === 'signal') {
      // a signal source (the DSCF Charon): what it is called is what you know of it
      const r = it.relic, known = relicKnown(profile, (pl.panel && pl.panel.sysId) || pl.session.systemId, r.id), au = Math.hypot(r.p[0], r.p[1], r.p[2]) / 149597870.7;
      return [relicLabel(r, known), 'signal source, at rest', `${au.toFixed(2)} AU from the Sun`, known ? 'a dark derelict, a faint beacon repeating' : 'close in to make it out', 'no docking'];
    }
    if (it.kind === 'belt') { const au = it.belt.a / 499; return [it.name, it.belt.shape === 'group' ? 'small bodies' : it.belt.shape === 'shell' ? 'a shell of icy bodies' : it.belt.authored === 'sol' && it.belt.ice && it.belt.shape !== 'trojan' ? 'a belt of icy bodies' : 'asteroid belt', `${au < 100 ? au.toFixed(2) : Math.round(au).toLocaleString('en-US')} AU from the star`, it.belt.ice ? 'ice and rock' : 'rock and metal: good mining', 'no landing: rubble', ...(it.belt.about ? [it.belt.about] : [])]; }
    if (it.kind === 'companion') return [it.name, `${it.comp.cls} class companion star`, `${Math.round(it.comp.sepAU).toLocaleString('en-US')} AU out`, 'too far to fly to: a bright star in the sky'];
    if (it.kind === 'storm') { const sc = (pl.panel && pl.panel.otherScene) || pl.session.scene, b = sc.byId[it.bodyId]; return b ? stormLines(b, it.storm) : [it.name]; } // (a giant's storm, where the weather has it now: storm-finder.js)
    return null;
  }
  function describeIn(sc, it) {
    const o = describeOther(it);
    if (o) return o;
    if (it.port || it.kind === 'aerostat') return [it.name, it.kind === 'aerostat' ? 'aerostat' : it.base ? 'settlement' : 'station', `in ${sc.sys.name}`];
    const b = it.b, sim = b.b || {};
    const lines = [b.name, b.kind === 'star' ? `${sim.cls || ''} star` : `${String(b.type).replace(/_/g, ' ')}${sim.classLabel ? ` · ${sim.classLabel}` : b.kind === 'moon' ? ' moon' : ''}`, `radius ${Math.round(b.R).toLocaleString('en-US')} km`];
    if (b.kind !== 'star') { lines.push(`gravity ${(b.g / 9.81).toFixed(2)} g`); if (b.atmosphere) lines.push(`${b.atmosphere} atmosphere`); if (b.rings) lines.push('rings'); lines.push(solid(b) ? 'can land' : 'no ground: a giant'); }
    return lines;
  }
  function describe(it) {
    const o = describeOther(it);
    if (o && it.kind === 'storm') { const ti = pl.targetInfo(it.id), here = pl.W(pl.session[pl.flying] || pl.session.ship).p; return ti ? [...o, fmtDist(v3.len(v3.sub(ti.p, here)))] : o; } // (and how far it is)
    if (o) return o;
    const sc = pl.session.scene, here = pl.W(pl.session[pl.flying] || pl.session.ship).p;
    if (it.kind === 'aerostat') {
      const sp = aerostatById(sc, String(it.id).slice(6)), ti = pl.targetInfo(it.id);
      return [it.name, sp ? kindOf(sp).label : 'aerostat', `over the clouds of ${sp ? sp.body.name : 'its world'}`, sp ? `${sp.altKm} km over the cloud tops` : '', sp ? `${sp.pads.length} pads; request docking within 8 km` : '', ti ? fmtDist(v3.len(v3.sub(ti.p, here))) : ''];
    }
    if (it.port) {
      const pt = pl.portList().find((p) => p.id === (it.base ? it.id : (stationById(sc, it.id) || sc.station).id));
      const work = board(sc, pt, sc.mt, pl.missionCtx()).length;
      return [it.name, it.base ? 'settlement' : 'station', `${factionName(pt.faction)}`, pt.label, `${work} jobs on the board`, fmtDist(v3.len(v3.sub(pl.portPoint(pt.id), here)))];
    }
    const b = it.b, sim = b.b || {};
    const lines = [b.name, b.kind === 'star' ? `${sim.cls || ''} star` : `${String(b.type).replace(/_/g, ' ')}${sim.classLabel ? ` · ${sim.classLabel}` : b.kind === 'moon' ? ' moon' : ''}`];
    lines.push(`radius ${Math.round(b.R).toLocaleString('en-US')} km`);
    if (b.kind !== 'star') {
      lines.push(`gravity ${(b.g / 9.81).toFixed(2)} g`);
      if (b.atmosphere) lines.push(`${b.atmosphere} atmosphere`);
      if (b.rings) lines.push('rings');
      lines.push(solid(b) ? 'can land' : 'no ground: a giant');
      const moons = sc.bodies.filter((m) => m.b && m.b.parent === b.id).length;
      if (moons) lines.push(`${moons} moon${moons > 1 ? 's' : ''}`);
      for (const st of stationsOf(sc)) if (st.host === b.id) lines.push(`${st.name} in orbit`);
      for (const base of sc.bases) if (base.bodyId === b.id) lines.push(`${base.name} on the ground`);
    }
    lines.push(fmtDist(Math.max(0, v3.len(v3.sub(b.c, here)) - b.R)));
    return lines;
  }
  function mapData() {
    if (pl.panel && pl.panel.sysId && pl.panel.sysId !== pl.session.scene.sys.id) {
      // another system's map, opened from the galaxy map: its worlds as they are now, nothing of yours there
      if (!pl.panel.otherScene) pl.panel.otherScene = systemScene(pl.session.seed, pl.panel.sysId, data.space, pl.session.scene.mt);
      const o = pl.panel.otherScene;
      const bm = new Set(bookmarksIn(profile, pl.panel.sysId).map((b) => b.id));
      return { scene: o, ship: null, marks: [], bookmarked: bm, describe: (it) => [...describeIn(o, it), ...(bm.has(it.id) ? ['Bookmarked'] : [])], other: true, charted: (chartOf(profile, pl.panel.sysId) || { bodies: {} }).bodies };
    }
    const sc = pl.session.scene, c = pl.session[pl.flying] || pl.session.ship, w = pl.W(c);
    const marks = pl.missionsHere().map((m) => { const ns = nextStep(sc, m, pl.portPoint); return ns && ns.p ? { p: ns.p } : null; }).filter(Boolean);
    const bm = new Set(bookmarksIn(profile, sc.sys.id).map((b) => b.id));
    return { scene: sc, ship: { p: w.p, f: w.f, v: c.v && c.fr ? dirToWorld(sc, c.fr, c.v) : null }, marks, known: pl.knownBody, bookmarked: bm, describe: (it) => [...describe(it), ...(bm.has(it.id) ? ['Bookmarked'] : [])], charted: (chartOf(profile, sc.sys.id) || { bodies: {} }).bodies };
  }

  /** The system map's views: the chart (the default), the orrery (flat, on a log scale) and the system in 3D, to scale; the one last used kept with the record. */
  const MAP_VIEWS = ['chart', 'orrery', '3d'];
  const mapView = () => (MAP_VIEWS.includes(profile.mapView) ? profile.mapView : 'chart');
  /** Whether the map's selector is locked at the middle of the view (src/flight/mapsight.js): every view but a port's own (which has nothing to pick). There the sticks, the keys and the mouse's drag move the view under it. */
  const lockedView = () => !!pl.panel && pl.panel.kind === 'map' && !(pl.panel.focus && pl.panel.focus.kind === 'port');
  /** The 3D orrery's look-at point slid over the system's plane by dx along the camera's right and dy ahead of it (km). */
  function panOrrery(o3, dx, dy) {
    if (!o3 || !o3.at) return;
    const c = Math.cos(o3.yaw), s = Math.sin(o3.yaw), lim = o3.maxD || Infinity;
    o3.at[0] += c * dx - s * dy; o3.at[1] += s * dx + c * dy;
    const l = Math.hypot(o3.at[0], o3.at[1]);
    if (l > lim) { o3.at[0] *= lim / l; o3.at[1] *= lim / l; }
    pl.panel.follow = false; pl.panel.panAt = pl.now(); // (the camera stays where it's put: the pick is whatever the reticle is over)
  }
  /** A world's view's middle slid by dv (radii of the world; the camera's right and up make it): the frame lets go, what it held folded into the slide. */
  function panFocus(F, dv) {
    if (F.frame != null || (F.mid && v3.len(F.mid) > 1e-6)) { F.pan = v3.add(F.pan || [0, 0, 0], F.mid || [0, 0, 0]); F.mid = [0, 0, 0]; F.off = [0, 0, 0]; F.fOn = null; F.frame = null; F.loose = true; }
    F.pan = v3.add(F.pan || [0, 0, 0], dv); F.seek = false; F.idle = 0; pl.panel.panAt = pl.now();
  }
  /** A world's view's camera axes (right, up), as the drawing has them. */
  function focusAxes(F) {
    const cp = Math.cos(F.pitch), f = v3.mul([cp * Math.sin(F.yaw), -cp * Math.cos(F.yaw), Math.sin(F.pitch)], -1), r = v3.norm(v3.cross(f, [0, 0, 1]));
    return { r, u: v3.cross(r, f) };
  }
  /**
   * Zoom the system map's view (the chart or the orrery) by k about a point on screen (at: [x, y], the pointer or the
   * cursor; else the pick, where it's in view; else the view's middle), what's there staying there; notch: a step of
   * the wheel or a key (k > 1 in), to the next of the zooms a notch apart (zoomNotch), so in and out again comes back.
   * The chart zoomed all the way in, zooming in again goes into the pick (or the world under the pointer).
   */
  function mapZoom(k, at = null, under = null, notch = false) {
    if (mapView() === '3d') {
      // the camera in toward the pick, or out; in as close as it comes, on into the pick's own view
      const o3 = pl.panel.o3;
      if (!o3) return;
      if (k > 1 && (pl.panel.follow !== false || (pl.panel.cur && pl.panel.cur.tid != null))) pl.panel.follow = true; // (zooming in brings the camera round to the pick, so long as it's the one under the reticle or the camera is following it)
      if (k > 1 && o3.dist <= (o3.minD || 0) * 1.02) return focusOn(under || (pl.panel.items || [])[pl.panel.sel || 0]);
      o3.dist = Math.max(o3.minD || 0, Math.min(o3.maxD || Infinity, o3.dist / k));
      return;
    }
    const chart = mapView() === 'chart', key = chart ? 'czoom' : 'ozoom', lo = chart ? CHART_ZLO : 0.5, hi = chart ? CHART_ZHI : 8;
    const z0 = pl.panel[key] || 1, z1 = notch ? zoomNotch(z0, k > 1 ? 1 : -1, lo, hi) : Math.max(lo, Math.min(hi, z0 * k));
    if (z1 === z0) { if (k > 1) focusOn(under || (pl.panel.items || [])[pl.panel.sel || 0]); return; }
    // the point under the pointer (or the cursor, or the pick in view, or the middle) stays put
    const W = UI.UW, H = UI.UH, pk = !at && (pl.panel.items || [])[pl.panel.sel || 0], seen = pk && pk.at && pk.at[0] >= 0 && pk.at[0] <= W - 108 && pk.at[1] >= 14 && pk.at[1] <= H - 18;
    const ax = at ? at[0] : seen ? pk.at[0] : (W - 108) / 2, ay = at ? at[1] : seen ? pk.at[1] : H / 2, f = z1 / z0;
    if (chart && pl.panel.scroll != null) { pl.panel.scroll = panAbout(pl.panel.scroll, ax, z0, z1); pl.panel.panY = panAbout(pl.panel.panY, ay, z0, z1); }
    if (!chart) { const cx0 = Math.round((W - 112) / 2), cy0 = Math.round(H / 2) + 6, Cx = cx0 - (pl.panel.scroll || 0), Cy = cy0 - (pl.panel.panY || 0); pl.panel.scroll = cx0 - ax + (ax - Cx) * f; pl.panel.panY = cy0 - ay + (ay - Cy) * f; }
    pl.panel[key] = z1; pl.panel.follow = false;
  }
  /**
   * Zoom the system map into a world or a moon, to turn it and read it (back from a moon's view: its planet's); a port:
   * the world it's at, the port picked there (zoomed on in, its own view).
   */
  function focusOn(it) {
    if (!it) return;
    // a world or a moon; a port: the world it's at (the chart's items know theirs; the orrery's, and an aerostat from a
    // bookmark, are found)
    const sc = mapData().scene, port = it.b ? null : portIn(sc, it.id);
    const id = it.id === 'star' || it.kind === 'star' ? null : it.b ? it.id : it.host && it.host.b ? it.host.id : port && port.body ? port.body.id : null;
    if (!id || !sc.byId[id]) return pl.say('Pick a world or a moon to zoom in on', 1.4);
    pl.panel.focus = worldFocus(sc, id, port ? port.id : null);
    if (port) pl.panel.focus.seek = true; // (round the far side, or on the ground, the world turns to bring it round)
    pl.panel.mhold = null;
    sound.play('beep', { k: 0.4 });
  }
  /** In a world's view: into a moon or a port round it, its own view. Whether it went. */
  function zoomInto(id) {
    const F = pl.panel.focus, th = (pl.panel.things || []).find((x) => x.id === id);
    if (!F || !th || th.kind === 'world') return false;
    const next = focusInto(mapData().scene, F, id);
    if (!next) return false;
    pl.panel.focus = next; pl.panel.mhold = null;
    sound.play('beep', { k: 0.4 });
    return true;
  }
  /** Back one level: a moon's view to its planet's, a port's to its world's, a world's to the whole system. */
  function zoomBack() {
    pl.panel.focus = focusBack(pl.panel.focus); pl.panel.mhold = null;
    sound.play('beep', { k: 0.3 });
  }
  /** The chart, each frame: moved about by the right stick, or the arrows with Shift held. */
  function chartStep(dt) {
    const kk = (n) => keys.has(n), sh = kk('Shift');
    pl.mapHoldStep();
    // the triggers zoom (all the way in, a fresh pull of the right one goes into the pick)
    const zIn = caxis('map.zoomIn') - caxis('map.zoomOut');
    if (Math.abs(zIn) > 0.1) {
      const view = mapView(), chart = view === 'chart', hi = chart ? CHART_ZHI : 8, key = chart ? 'czoom' : 'ozoom';
      const full = view === '3d' ? pl.panel.o3 && pl.panel.o3.dist <= (pl.panel.o3.minD || 0) * 1.02 : (pl.panel[key] || 1) >= hi;
      // (the pick as the pull began: what a zoom all the way in goes into, whatever slides by on the way)
      if (pl.panel.rtPick == null) pl.panel.rtPick = ((pl.panel.items || [])[pl.panel.sel || 0] || {}).id ?? null;
      const held = (pl.panel.items || []).find((it) => it.id === pl.panel.rtPick) || (pl.panel.items || [])[pl.panel.sel || 0];
      if (zIn > 0 && full) { if (!pl.panel.rtFocused) { pl.panel.rtFocused = true; focusOn(held); } }
      else {
        // (with the cursor, about the cursor: what's under it stays under it, so the pick doesn't wander)
        const C = pl.panel.cursorOn && pl.panel.cur && pl.panel.cur.dx != null ? pl.panel.cur : null;
        mapZoom(Math.exp(zIn * (view === '3d' ? 2.2 : 1.4) * dt), C && view !== '3d' ? [C.dx, C.dy] : null, held);
      }
    } else { pl.panel.rtFocused = false; pl.panel.rtPick = null; }
    if (mapView() === '3d' && pl.panel.o3) {
      // the 3D view: WASD and the right stick turn the camera round its look-at point; Shift and the arrows and the left stick move it over the system's plane
      const kk2 = (n) => keys.has(n), sh2 = kk2('Shift'), o3 = pl.panel.o3;
      const yawIn = (kk2('d') ? 1 : 0) - (kk2('a') ? 1 : 0) + caxis('map.orbitX');
      const pitchIn = (kk2('w') ? 1 : 0) - (kk2('s') ? 1 : 0) - caxis('map.orbitY');
      const panX = (sh2 ? (kk2('ArrowRight') ? 1 : 0) - (kk2('ArrowLeft') ? 1 : 0) : 0) + caxis('map.moveX'), panY = (sh2 ? (kk2('ArrowUp') ? 1 : 0) - (kk2('ArrowDown') ? 1 : 0) : 0) - caxis('map.moveY');
      o3.yaw += yawIn * 1.6 * dt; o3.pitch = Math.max(-1.45, Math.min(1.45, o3.pitch + pitchIn * 1.2 * dt));
      if (Math.abs(yawIn) + Math.abs(pitchIn) > 0.05) pl.panel.panAt = pl.now(); // (turning moves what's under the reticle too)
      if (Math.abs(panX) + Math.abs(panY) > 0.12 && o3.at) {
        const sp = o3.dist * 0.5 * dt;
        panOrrery(o3, panX * sp, panY * sp);
        o3.at[2] *= Math.exp(-dt * 3); // (over the plane)
      }
      return;
    }
    // the chart and the flat orrery: either stick (or the arrows with Shift held) moves the view under the selector, locked at the middle
    const cl = (v) => Math.max(-1, Math.min(1, v));
    const x = cl(caxis('map.orbitX') + caxis('map.moveX') + (sh ? (kk('ArrowRight') ? 1 : 0) - (kk('ArrowLeft') ? 1 : 0) : 0));
    const y = cl(caxis('map.orbitY') + caxis('map.moveY') + (sh ? (kk('ArrowDown') ? 1 : 0) - (kk('ArrowUp') ? 1 : 0) : 0));
    if (Math.abs(x) + Math.abs(y) < 0.15) return;
    pl.panel.scroll = (pl.panel.scroll || 0) + x * 150 * dt; pl.panel.panY = (pl.panel.panY || 0) + y * 150 * dt;
    pl.panel.follow = false; pl.panel.panAt = pl.now(); // (the selector picks what passes under it)
  }
  /**
   * A world in focus (or a port), each frame: turned by the held keys and the sticks, zoomed by the triggers; left
   * alone, it turns slowly. In a world's view, zoomed all the way in, a fresh pull of the right trigger goes into the
   * pick (a moon, a port); held out past the farthest, back one level.
   */
  function focusStep(dt) {
    const F = pl.panel.focus;
    if (!F) return;
    const kk = (n) => keys.has(n);
    const lock = F.kind !== 'port', sh = kk('Shift') && lock, ls = lock ? 0 : 1; // (a world's view: the left stick and Shift and the arrows move the view's middle, the cursor locked there; a port's view has none, and its stick turns it)
    const yawIn = (!sh && kk('ArrowRight') || kk('d') ? 1 : 0) - (!sh && kk('ArrowLeft') || kk('a') ? 1 : 0) + caxis('map.orbitX') + ls * caxis('map.moveX');
    const pitchIn = (!sh && kk('ArrowUp') || kk('w') ? 1 : 0) - (!sh && kk('ArrowDown') || kk('s') ? 1 : 0) - caxis('map.orbitY') - ls * caxis('map.moveY');
    if (lock) {
      const panX = (sh ? (kk('ArrowRight') ? 1 : 0) - (kk('ArrowLeft') ? 1 : 0) : 0) + caxis('map.moveX'), panY = (sh ? (kk('ArrowUp') ? 1 : 0) - (kk('ArrowDown') ? 1 : 0) : 0) - caxis('map.moveY');
      if (Math.abs(panX) + Math.abs(panY) > 0.12) { const A = focusAxes(F), k = (140 * dt) / Math.max(20, F.rpx || 60); panFocus(F, v3.add(v3.mul(A.r, panX * k), v3.mul(A.u, panY * k))); }
      if (Math.abs(yawIn) + Math.abs(pitchIn) > 0.05) pl.panel.panAt = pl.now();
    }
    const zIn = caxis('map.zoomIn') - caxis('map.zoomOut');
    pl.mapHoldStep();
    pl.wpHoldStep();
    F.yaw += yawIn * 1.6 * dt;
    F.pitch = Math.max(-1.45, Math.min(1.45, F.pitch + pitchIn * 1.2 * dt));
    if (Math.abs(zIn) > 0.1) {
      // (the pull as it began: its pick, and whether it began zoomed all the way in already)
      const full = (F.zoom || 1) >= ZOOM_HI;
      if (pl.panel.rtPick == null) { pl.panel.rtPick = F.pick ?? null; pl.panel.rtFull = full && zIn > 0; }
      if (zIn > 0 && full && pl.panel.rtFull) { if (!pl.panel.rtFocused) { pl.panel.rtFocused = true; if (zoomInto(pl.panel.rtPick)) return; } }
      else {
        F.zoom = Math.max(ZOOM_LO, Math.min(ZOOM_HI, (F.zoom || 1) * Math.exp(zIn * 1.4 * dt)));
        // held out past the farthest: back one level
        // (one level a pull: the view it goes back to zooms out to its farthest and waits there till the trigger's let go)
        if (zIn < -0.5 && F.zoom <= ZOOM_LO && !pl.panel.outBacked) { F.outT = (F.outT || 0) + dt; if (F.outT > 0.35) { F.outT = 0; pl.panel.outBacked = true; zoomBack(); return; } } else F.outT = 0;
      }
    } else { pl.panel.rtFocused = false; pl.panel.rtPick = null; pl.panel.rtFull = false; pl.panel.outBacked = false; }
    const turning = Math.abs(yawIn) + Math.abs(pitchIn) > 0.05 || (pl.panel.fdrag && pl.panel.fdrag.moved > 3);
    F.idle = turning || Math.abs(zIn) > 0.05 ? 0 : (F.idle || 0) + dt;
    if (turning) F.seek = false;
    if (F.seek && F.seekTo) {
      // the selector's pick round the far side: the world turns to bring it round
      const dy = Math.atan2(Math.sin(F.seekTo.yaw - F.yaw), Math.cos(F.seekTo.yaw - F.yaw)), dp = F.seekTo.pitch - F.pitch, k = Math.min(1, dt * 4);
      F.yaw += dy * k; F.pitch += dp * k;
      if (Math.abs(dy) < 0.02 && Math.abs(dp) < 0.02) F.seek = false;
      F.idle = 0;
    } else if (F.idle > 2.5) F.yaw += 0.12 * dt;
  }
  /** A map key as if no side panel were open (the pad's Y functions work over the filters, route settings and bookmarks too); the panel stays as it was. */
  function mapPlain(k) {
    const P = pl.panel, was = { fp: P.fp, rs: P.rs, bm: P.bm };
    P.fp = P.rs = P.bm = false;
    pl.panelKey(k);
    Object.assign(P, was);
  }
  return { describe, mapData, MAP_VIEWS, mapView, lockedView, panOrrery, panFocus, focusAxes, mapZoom, focusOn, zoomInto, zoomBack, chartStep, focusStep, mapPlain };
}
