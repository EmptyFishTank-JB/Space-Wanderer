// The pilot's exploration (split out of src/ui/pilot.js; the charts and the data's value are src/flight/explore.js): the full-spectrum scanner's
// panel (tuning, zoom, a scan, its keys, what it shows) and the close passes that map a world.
// Made by scannerOps(pl) (no behavior of its own beyond the code moved here): pl is the pilot's shared object (src/ui/pilot.js), whose getters and setters
// reach the pilot's live state and functions; every name read through it is listed in docs/engine/pilot-split.md.
import { v3 } from '../../flight/world3d.js';
import { starById } from '../../space/galaxy.js';
import { inhabited } from '../../space/ports.js';
import { pad } from '../gamepad.js';
import { axis as caxis, labelOf } from '../controls.js';
import { signalOf, honk, chart, chartOf, worldValue, unsold } from '../../flight/explore.js';
import { getSystem } from '../../space/system.js';

export function scannerOps(pl) {
  const { data, sound, profile, keys } = pl; // (the pilot's own objects, fixed for its life)
  // ───────── exploration: the full-spectrum scanner, close passes that map a world, the data to sell ─────────
  const bodyType = (() => { const cache = new Map(); return (sys, id) => { if (pl.session && sys === pl.session.systemId && pl.session.scene.byId[id]) return pl.session.scene.byId[id].type; if (!cache.has(sys)) cache.set(sys, Object.fromEntries(getSystem(pl.session.seed, sys, data.space).bodies.map((b) => [b.id, b.type]))); return cache.get(sys)[id] || 'rocky'; }; })();
  const firstHere = () => !inhabited(pl.session.seed, starById(pl.session.seed, pl.session.systemId, data.space) || { id: pl.session.systemId, pos: pl.session.scene.sys.pos });
  const scanOpts = () => ({ first: firstHere(), survey: pl.survey() });
  /** The system's worlds as the scanner's signals. */
  const signals = () => pl.session.scene.bodies.filter((b) => b.kind !== 'star').map((b) => ({ ...signalOf(b), b }));
  function fssStep(dt) {
    const F = pl.panel, sig = signals(), held = (n) => keys.has(n);
    const tuneIn = (held('d') || held('ArrowRight') ? 1 : 0) - (held('a') || held('ArrowLeft') ? 1 : 0) + caxis('fss.tune');
    // zoom: Q out, E in (the triggers), the band narrowing round the tuner, and the tuning finer with it
    const zIn = (held('e') ? 1 : 0) - (held('q') ? 1 : 0) + Math.max(0, caxis('fss.zoomIn')) - Math.max(0, caxis('fss.zoomOut'));
    F.zoom = Math.max(1, Math.min(8, (F.zoom || 1) * Math.exp(zIn * 1.6 * dt)));
    const near = sig.find((x) => Math.abs(x.at - F.tune) < 0.05 / F.zoom);
    F.tune = Math.max(0, Math.min(1, F.tune + (tuneIn * (near ? 0.12 : 0.35) * dt) / F.zoom)); // slower as a signal comes in
    if (F.res) {
      const x = sig.find((q) => q.id === F.res.id);
      if (!x || Math.abs(x.at - F.tune) > 0.04) { F.res = null; return; }
      F.res.t += dt * pl.crewFx().scan; // (faster with a navigator)
      if (F.res.t >= 1.2) {
        F.res = null;
        if (chart(profile, pl.session.systemId, x.id, 1, scanOpts())) { pl.comm('Scanner', `Resolved: ${x.b.name}, ${x.label.toLowerCase()}. ${worldValue(x.b.type, 1, scanOpts()).toLocaleString('en-US')} cr of data`); sound.play('beep', { k: 0.8 }); pl.save(); }
      }
    }
  }
  function fssKey(k) {
    const sys = pl.session.systemId, C = chartOf(profile, sys);
    if (k === "'" || k === 'Escape' || k === 'Backspace') { if (pl.panel.help && k !== "'") { pl.panel.help = false; return; } pl.panel = null; return; }
    if (k === 'h' || k === 'help') { pl.panel.help = !pl.panel.help; return; }
    if (k === 't' || k === 'target') {
      // the signal tuned, once resolved: targeted, to fly to
      const x = signals().find((q) => Math.abs(q.at - pl.panel.tune) < 0.03 / (pl.panel.zoom || 1) + 0.01);
      if (!x) return pl.say('Tune to a signal first', 1.4);
      if (!((C && C.bodies[x.id]) >= 1)) return pl.say('Resolve it first: then it can be targeted', 1.6);
      pl.setTarget(x.id); sound.play('beep', { k: 0.6 });
      return pl.say(`Target: ${x.b.name}`, 1.4);
    }
    if (k === ' ' || k === 'Enter') {
      if (!C || !C.honk) {
        honk(profile, sys, scanOpts()); sound.play('scIn');
        const n = signals().length;
        pl.comm('Scanner', `Discovery scan: ${n} signal${n === 1 ? '' : 's'} besides the star${firstHere() ? '. Nobody has charted this system: first discovery' : ''}`);
        pl.save(); return;
      }
      const x = signals().find((q) => Math.abs(q.at - pl.panel.tune) < 0.03);
      if (!x) return pl.say('Tune to a signal first (A/D or the left stick)', 1.6);
      if ((C.bodies[x.id] || 0) >= 1) return pl.say(`${x.b.name}: resolved already`, 1.4);
      pl.panel.res = { id: x.id, t: 0 };
    }
  }
  /** The scanner's view, for panels.js. */
  function fssData() {
    const C = chartOf(profile, pl.session.systemId) || { honk: false, bodies: {} }, sig = signals();
    const focus = sig.reduce((b, x) => (Math.abs(x.at - pl.panel.tune) < (b ? Math.abs(b.at - pl.panel.tune) : 0.05) ? x : b), null);
    const L = labelOf;
    return {
      sysName: pl.session.scene.sys.name, honked: C.honk, tune: pl.panel.tune, prog: pl.panel.res ? pl.panel.res.t / 1.2 : 0, texSeed: pl.session.scene.texSeed, t: pl.session.t,
      signals: sig.map((x) => ({ at: x.at, c: x.c, h: Math.max(3, Math.min(14, Math.log10(x.b.R) * 3)), level: C.bodies[x.id] || 0 })),
      zoom: pl.panel.zoom || 1, help: !!pl.panel.help, keys: pad.connected ? { resolve: L('fss.resolve'), close: L('fss.close'), target: L('fss.target'), help: L('fss.help'), zoom: `${L('fss.zoomOut')}/${L('fss.zoomIn')}`, tune: 'LEFT STICK' } : { resolve: 'SPACE', close: "'", target: 'T', help: 'H', zoom: 'Q/E', tune: 'A/D' },
      focus: focus ? { b: focus.b.b, name: (C.bodies[focus.id] || 0) >= 1 ? focus.b.name : 'Unresolved signal', label: (C.bodies[focus.id] || 0) >= 1 ? focus.label : '', level: C.bodies[focus.id] || 0 } : null,
      resolved: sig.filter((x) => (C.bodies[x.id] || 0) >= 1).length, total: sig.length,
      value: (unsold(profile, bodyType).find((u) => u.sys === pl.session.systemId) || { value: 0 }).value,
      hint: pad.connected ? `${L('fss.resolve')} ${C.honk ? 'RESOLVE' : 'DISCOVERY SCAN'}  LEFT STICK TUNE  ${L('fss.zoomOut')}/${L('fss.zoomIn')} ZOOM  ${L('fss.target')} TARGET  ${L('fss.help')} HELP  ${L('fss.close')} CLOSE` : `SPACE ${C.honk ? 'RESOLVE' : 'DISCOVERY SCAN'}  A/D TUNE  Q/E ZOOM  T TARGET  H HELP  ' CLOSE`,
    };
  }
  /** A close pass over a world maps it: a few seconds low over it, in normal space or slow gravity drive. */
  function mapStepClose(dt) {
    const sh = pl.session.ship, sc = pl.session.scene;
    if (pl.flying !== 'ship' || (sh.mode !== 'normal' && sh.mode !== 'gravity')) { pl.session.mapping = null; return; }
    const w = pl.W(sh).p;
    let best = null;
    for (const b of sc.bodies) { if (b.kind === 'star') continue; const alt = v3.len(v3.sub(w, b.c)) - b.R; if (alt < b.R * 0.6 && (!best || alt / b.R < best.k)) best = { b, k: alt / b.R }; }
    const C = chartOf(profile, pl.session.systemId);
    if (!best || (C && (C.bodies[best.b.id] || 0) >= 2)) { pl.session.mapping = null; return; }
    if (!pl.session.mapping || pl.session.mapping.id !== best.b.id) pl.session.mapping = { id: best.b.id, name: best.b.name, t: 0 };
    pl.session.mapping.t += dt * (sh.mode === 'gravity' ? 0.6 : 1);
    if (pl.session.mapping.t >= 9) {
      chart(profile, pl.session.systemId, best.b.id, 2, scanOpts());
      pl.comm('Scanner', `Mapped: ${best.b.name}. ${worldValue(best.b.type, 2, scanOpts()).toLocaleString('en-US')} cr of data, to sell at a station's cartographics`);
      sound.play('beep', { k: 0.9 }); pl.session.mapping = null; pl.save();
    }
  }
  return { bodyType, scanOpts, fssStep, fssKey, fssData, mapStepClose };
}
