// Editor-only fixture pass for the Lantern Crown deck proposal.
// The native station rooms and mission systems still require a game adapter.
import { addItem, importProject } from '../../ship-editor/model.js';

export function makeConcourse(source) {
  const project = importProject(source);
  const rooms = new Map(project.geometry.rooms.map((room) => [room.id, room]));
  const bounds = (id) => {
    const room = rooms.get(id);
    const xs = room.outline.map((p) => p[0]);
    const ys = room.outline.map((p) => p[1]);
    return { room, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys),
      cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2 };
  };
  const fixture = (id, room, name, position, size, material, solid = false) =>
    addItem(project, 'interior', { id, room, name, position, size, material, solid });
  const control = (id, room, name, action, position, fixtureId) => {
    const interaction = addItem(project, 'interactions', {
      id, room, name, action, position, radius: 1.25, parts: fixtureId ? [fixtureId] : [],
    });
    project.geometry.interactions.find((entry) => entry.id === interaction).gameplay = {
      binding: `station:${action}`, implementation: 'proposal-only',
    };
  };
  const consoleFor = (id, room, label, action) => {
    const r = bounds(room);
    const deck = r.room.stationDeck ? r.room.floor + 2 : r.room.floor;
    const screen = fixture(`${id}-console`, room, label, [r.cx, r.cy, deck + .9], [.12, 1.6, .9], 'station_teal');
    control(`${id}-control`, room, label, action, [r.cx, r.cy, deck + 1.1], screen);
  };

  // Keep the public passage and all existing game room anchors in the game's
  // current coordinates. Fixtures are placed only inside their mapped rooms.
  for (const id of ['dock-gate', 'atrium', 'transit-hub', 'contracts', 'infirmary', 'outfitter',
    'market', 'gallery', 'bio-center', 'bar', 'staff-lock', 'lounge']) {
    const r = bounds(id);
    fixture(`${id}-ceiling-strip`, id, 'Recessed public light', [r.cx, r.cy, r.room.ceiling - .15],
      [Math.min(3, r.x1 - r.x0 - .8), .2, .08], id === 'staff-lock' ? 'station_teal' : 'station_warm');
  }

  consoleFor('pad-arrivals', 'dock-gate', 'Pad arrivals and traffic panel', 'pad_gate');
  consoleFor('shuttle-board', 'transit-hub', 'Shuttle departure board', 'shuttle_board');
  consoleFor('dispatch-board', 'contracts', 'Contracts and ship broker terminal', 'information_display');
  consoleFor('infirmary-checkin', 'infirmary', 'Medical check-in and emergency call', 'medical');
  consoleFor('armament-lock', 'outfitter', 'Licensed armament and outfitter console', 'armament_exchange');
  consoleFor('market-listings', 'market', 'Station market and ship services', 'freight_manifest');
  consoleFor('gallery-yard-feed', 'gallery', 'Shipyard and docking bay status', 'shipyard');
  consoleFor('bio-intake', 'bio-center', 'Specimen intake and decontamination control', 'bio_center');
  consoleFor('back-current-contact', 'back-alley', 'Undercurrent contact terminal', 'undercurrent_access');

  const bar = bounds('bar');
  fixture('bar-counter', 'bar', 'Bolted service counter', [bar.cx, bar.cy, .56], [1.2, 4.2, 1.12], 'station_wood', true);
  for (let i = 0; i < 3; i++) fixture(`bar-stool-${i}`, 'bar', 'Fixed bar stool',
    [bar.cx + 1.1, bar.y0 + 2.1 + i * 2.2, .42], [.55, .55, .84], 'station_alloy', true);
  const lounge = bounds('lounge');
  for (let i = 0; i < 3; i++) fixture(`lounge-settee-${i}`, 'lounge', 'Bolted traveler settee',
    [lounge.x0 + 4 + i * 6, lounge.cy, .4], [3.2, .9, .8], 'station_wood', true);
  const outfitter = bounds('outfitter');
  for (let i = 0; i < 2; i++) fixture(`armament-case-${i}`, 'outfitter', 'Lockable equipment display',
    [outfitter.x0 + 3 + i * 4, outfitter.cy, 1.05], [1.05, .55, 2.1], 'station_alloy', true);
  const medical = bounds('infirmary');
  fixture('medical-berth', 'infirmary', 'Curtained treatment berth', [medical.cx, medical.cy, .35],
    [2.5, 1.15, .7], 'station_alloy', true);
  const bio = bounds('bio-center');
  fixture('bio-isolator', 'bio-center', 'Sealed sample isolator', [bio.cx, bio.cy, bio.room.floor + 1.05],
    [3.1, 1.1, 2.1], 'glass', false);
  const gallery = bounds('gallery');
  fixture('gallery-guardrail', 'gallery', 'Hangar overlook safety rail', [gallery.x1 - .45, gallery.cy, 1.15],
    [.16, 10.5, 1.1], 'station_alloy', false);

  // The lower service deck is the mission-ready layer: security, utilities,
  // freight, and service access sit beneath the unchanged public plan.
  for (const [room, id, label, action] of [
    ['brig', 'brig-control', 'Station authority and brig control', 'station_security'],
    ['station-authority', 'customs-control', 'Customs and evidence intake', 'station_security'],
    ['electrical', 'breaker-control', 'Electrical zone isolation panel', 'station_power'],
    ['hvac', 'air-control', 'Environmental control console', 'station_hvac'],
    ['plumbing', 'water-control', 'Water and reclamation manifold', 'station_plumbing'],
    ['service-corridor', 'utility-trunk-control', 'Restricted utility trunk access', 'station_security'],
    ['freight-market', 'freight-control', 'Freight manifest terminal', 'freight_manifest'],
    ['shipyard-control', 'yard-control', 'Shipyard cradle controls', 'shipyard'],
  ]) consoleFor(id, room, label, action);

  const brig = bounds('brig');
  for (let i = 0; i < 2; i++) fixture(`brig-cell-${i}`, 'brig', 'Short-stay holding cell',
    [brig.x0 + 3.6 + i * 6.5, brig.cy, brig.room.floor + 1.15], [2.6, 3.6, 2.3], 'station_alloy', true);
  const electrical = bounds('electrical');
  fixture('breaker-cabinet', 'electrical', 'Isolatable deck power breaker cabinet',
    [electrical.cx, electrical.cy + 1.6, electrical.room.floor + 1.25], [1.35, .7, 2.5], 'station_alloy', true);
  const hvac = bounds('hvac');
  fixture('air-handler', 'hvac', 'Serviceable air handler and filter bank',
    [hvac.cx, hvac.cy + 1.5, hvac.room.floor + 1.15], [3.1, 1.5, 2.3], 'station_alloy', true);
  const plumbing = bounds('plumbing');
  fixture('water-manifold', 'plumbing', 'Water reclamation manifold and shutoffs',
    [plumbing.cx, plumbing.cy + 1.5, plumbing.room.floor + 1.1], [3.2, 1.4, 2.2], 'station_alloy', true);
  const alley = bounds('back-alley');
  fixture('alley-service-duct', 'back-alley', 'Exposed service duct trunk', [alley.cx, alley.cy + 2.8, alley.room.floor + 2.1],
    [8, .42, .42], 'graphite', false);
  fixture('alley-contact-baffle', 'back-alley', 'Recessed contact nook divider', [alley.cx, alley.cy - 1.8, alley.room.floor + 1.25],
    [.14, 2.1, 2.5], 'graphite', false);

  project.geometry.ship.name = 'Lantern Crown Station — Public and Service Decks';
  project.geometry.ship.role = 'Walkable public concourse fitted to Space Wanderer’s live station map, with a connected mission-support deck.';
  project.geometry.ship.units = 'game layout units';
  project.station = {
    id: 'lantern-crown',
    concept: 'See station.json for the orbital silhouette and exterior module plan.',
    bindings: 'See bindings.json for live room IDs, mission routes, and game adapter targets.',
    gameImplemented: false,
  };
  return project;
}
