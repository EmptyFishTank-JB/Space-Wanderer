// What the HUD has to show in each frame: one state object every concept draws from (the current HUD's fields, and the ones the missing-items list adds,
// marked "new"). The positions come from the frame's own scene, so the radar and the markers agree with the picture. Dev-only.
import { v3, inCam } from './kit-geo.js';
import { CLASSES } from '../../src/flight/traffic.js';

const cls = (id) => CLASSES.find((c) => c.id === id);
const axesOf = (m) => ({ f: m.f, r: m.r, u: m.u });
/** The state for a scene (flight, combat, cruise). */
export function stateFor(sc) {
  const cam = sc.cam, me = { p: cam.p, f: cam.f, r: cam.r, u: cam.u };
  const S = {
    id: sc.id, me, cam, t: 1.3, ship: 'KESTREL', shipCls: 'kestrel',
    mode: 'normal', where: 'NEAR EARTH', place: 'SOL',
    speedKms: 0.11, fwd: 0.42, throttle: 0.45, zone: [0.5, 0.75], boostT: 0, boostCool: 0,
    pips: [4, 4, 4], shield: 1, hull: 0.92, fuel: 0.74, fuelRate: 0, heat: 0.18, cap: 1,
    mass: false, gear: false, scoop: false, lights: false, faOff: false,
    hardpoints: null, fireGroup: 'A', groups: [[], []], kit: null,
    target: null, contacts: [], radarKm: 8, comms: [], toast: null, prompts: [], flags: [],
    route: null, jump: null, mission: null, cargo: null, modules: null, env: null, threats: [], hits: [],
    gunDots: [], lead: null, wingmates: [], clock: '03:41',
  };
  // new: what the missing-items list adds, in every scene
  S.cargo = { used: 36, cap: 48, limpets: 6, items: 'MEDICAL 12 · MACHINERY 18 · SALVAGE 6' };
  S.modules = [{ n: 'SHIELD GEN', k: 1 }, { n: 'THRUSTERS', k: 0.9 }, { n: 'FRAME SHIFT', k: 1 }, { n: 'POWER PLANT', k: 0.95 }, { n: 'SENSORS', k: 1 }, { n: 'LIFE SUPPORT', k: 1 }];
  S.mission = { title: 'DELIVER MEDICAL SUPPLIES', where: 'KOROLEV PORT', left: '2 OF 3 STEPS', time: '2D 4H', col: 'amber', short: 'DELIVER MEDICAL' };
  if (sc.id === 'flight') {
    const st = sc.scene.station, d = v3.len(v3.sub(st.c, cam.p));
    S.where = st.name.toUpperCase(); S.place = 'SOL · EARTH ORBIT';
    S.target = { name: st.name, kind: 'station', kindLabel: 'DRUM STATION', p: st.c, d, hostile: false, R: 0.5, closing: 0.11, eta: d / 0.11, hull: undefined, extra: 'PADS FREE 5 OF 12' };
    S.contacts.push({ p: st.c, kind: 'station', target: true });
    for (const m of sc.models) S.contacts.push({ p: m.p, kind: 'ship', hostile: false, cls: m.cls && m.cls.id });
    S.comms = [{ who: 'korolev port', text: 'you are cleared inbound. pad 4, mind the traffic', age: 3 }, { who: 'heron', text: 'holding at the lane. thanks', age: 9 }];
    S.prompts = ['[B] REQUEST DOCK', '[Y] DOCKING COMPUTER: ON (WITHIN 8 KM)'];
    S.route = { name: 'KEPLER-22', left: 3 };
    S.jump = null; S.speedKms = 0.11; S.mass = true;
    S.env = { g: null };
    S.groups = [[], []];
  }
  if (sc.id === 'combat') {
    S.mode = 'normal'; S.radarKm = 0.5; S.where = 'NEAR EARTH'; S.place = 'SOL · CONFLICT ZONE';
    S.speedKms = 0.19; S.fwd = 0.74; S.throttle = 0.82; S.pips = [2, 4, 6]; S.shield = 0.55; S.hull = 0.78; S.fuel = 0.6; S.heat = 0.62; S.cap = 0.7; S.zone = [0.5, 0.75];
    S.hardpoints = 'DEPLOYED'; S.kit = 'HS 2 · CH 3 · SC 1 · ECM';
    const hostile = { 1: true, 2: true, 4: true }, name = { 0: 'KESTREL', 1: 'COURSER', 2: 'LINNET', 3: 'WREN', 4: 'TERN', 5: 'MULE', 6: 'LATCHWING' };
    sc.models.forEach((m, i) => {
      const dead = i === 5;
      S.contacts.push({ p: m.p, kind: dead ? 'object' : 'ship', hostile: !!hostile[i], cls: m.cls && m.cls.id, target: i === 1, name: name[i] });
      if (!dead && !hostile[i]) S.wingmates.push({ p: m.p, name: name[i], cls: m.cls.id });
    });
    const m1 = sc.models[1], d1 = v3.len(v3.sub(m1.p, cam.p));
    S.target = { name: 'COURSER · KRAEL', kind: 'ship', cls: 'courser', axes: axesOf(m1), kindLabel: 'MULTI-ROLE WANTED', p: m1.p, d: d1, hostile: true, R: 0.02, closing: 0.05, eta: d1 / 0.05, shield: 0.4, hull: 0.8 };
    // behind: a hostile on your tail and a missile lock (new)
    const back = v3.add(cam.p, v3.add(v3.mul(cam.f, -0.14), v3.mul(cam.r, 0.05)));
    S.contacts.push({ p: back, kind: 'ship', hostile: true, cls: 'wren', name: 'WREN' });
    S.threats = [{ v: { x: 0.05, y: 0.01, z: -0.14 }, kind: 'LOCK', name: 'TERN', behind: true }];
    S.groups = [[{ k: 0.7, txt: '70%', c: null, n: 'LASERS' }], [{ k: 0.66, txt: 'HS 2', c: [255, 190, 110], n: 'HEAT SINK' }, { k: 1, txt: 'CH 3', c: [255, 190, 110], n: 'CHAFF' }]];
    S.comms = [{ who: 'wren', text: 'breaking left. cover me', age: 2 }, { who: 'tern', text: 'missile away. pull up', age: 6 }];
    S.toast = 'SHIELDS AT 55%';
    S.lead = { x: 0.60, y: 0.40 }; // share of the layer (set in the picture's terms below)
    S.mission = { title: 'CLEAR THE ZONE', where: 'EARTH CONFLICT ZONE', left: '2 OF 5 DOWN', time: null, col: 'red', short: 'CLEAR THE ZONE' };
    S.modules = [{ n: 'SHIELD GEN', k: 0.55 }, { n: 'THRUSTERS', k: 0.8 }, { n: 'FRAME SHIFT', k: 0.4 }, { n: 'POWER PLANT', k: 0.9 }, { n: 'SENSORS', k: 0.7 }, { n: 'LIFE SUPPORT', k: 1 }];
    S.flags = ['HARDPOINTS DEPLOYED', 'FIRE GROUP A', 'WANTED HERE'];
    S.prompts = [];
    S.hits = [{ side: 'port', age: 0.2 }];
  }
  if (sc.id === 'cruise') {
    S.mode = 'super'; S.where = 'JUPITER SPACE'; S.place = 'SOL · JUPITER';
    S.fwd = 0.72; S.throttle = 0.76; S.zone = [0.54, 0.98]; S.pips = [4, 6, 2]; S.fuel = 0.74; S.fuelRate = 0.78; S.heat = 0.1; S.radarKm = 6e7;
    const B = sc.scene.bodies, by = (id) => B.find((b) => b.id === id), jup = by('jupiter'), d = v3.len(v3.sub(jup.c, cam.p));
    S.speedKms = d / 9; S.target = { name: 'JUPITER', kind: 'planet', kindLabel: 'GAS GIANT', p: jup.c, d, hostile: false, R: jup.R, closing: S.speedKms, eta: 9, extra: 'RADIUS 69,911 KM' };
    for (const b of B) S.contacts.push({ p: b.c, kind: b.kind === 'star' ? 'star' : b.kind === 'moon' ? 'moon' : 'planet', target: b.id === 'jupiter', col: b.kind === 'star' ? [255, 232, 170] : [240, 175, 95] });
    S.route = { name: 'KEPLER-22', left: 3 }; S.jump = { name: 'KEPLER-22', ready: true, dir: v3.norm([0.4, -0.2, 0.3]), aligned: false };
    S.prompts = ['[J] DROP TO NORMAL SPACE'];
    S.comms = [{ who: 'ops', text: 'supercruise lane clear to jupiter', age: 4 }];
    S.mission = { title: 'SURVEY JUPITER AND MOONS', where: 'JUPITER', left: '0 OF 5 SCANNED', time: null, col: 'blue', short: 'SURVEY JUPITER' };
    S.env = { rad: 0.55, radNote: 'RAD 0.55 SV/H' };
  }
  void cls; void inCam;
  return S;
}
