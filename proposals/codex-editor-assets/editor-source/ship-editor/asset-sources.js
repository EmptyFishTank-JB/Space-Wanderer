import { baseMesh, roverMesh } from '../src/flight/models.js';
import { addItem, createProject } from './model.js';
import { addRoverAssembly } from './native.js';

function study(id, name, role) {
  const project = createProject(name);
  Object.assign(project.geometry.ship, { id, role });
  project.geometry.preview = { exteriorOnly: true };
  return project;
}

// Preserve the game's faceted geometry and material colors in editable parts.
function meshParts(project, mesh) {
  return mesh.map((face, index) => {
    const color = '#' + face.c.map((channel) => channel.toString(16).padStart(2, '0')).join('');
    const material = `finish-${face.kind}-${color.slice(1)}`;
    project.materials[material] ??= {
      label: `${face.kind === 'lamp' ? 'Signal light' : face.kind === 'glass' ? 'Glazing' : 'Panel finish'} ${color}`,
      palette: { '.': color }, tile: ['.'], emissive: face.kind === 'lamp' ? .85 : 0,
    };
    const name = face.tag === 'roverTread' ? 'Segmented tread shoe' : face.wheel ? 'Wheel panel' : 'Panel';
    return { id: `panel-${index + 1}`, name, vertices: face.pts, material };
  });
}

export function trailglass(kit) {
  const worklight = kit === 'worklight';
  const project = study(worklight ? 'trailglass-worklight' : 'trailglass',
    worklight ? 'Trailglass SRV · Work Light' : 'Trailglass SRV · Survey',
    'Six-wheel exploration rover with a rear camera and interchangeable roof kit');
  project.geometry.exterior = meshParts(project, roverMesh(kit));
  return project;
}

export function roverBay(kit = 'empty') {
  const project = createProject('Trailglass Beetle · SRV Bay');
  Object.assign(project.geometry.ship, { id: 'srv-bay', role: 'Raised survey rover, lift, hatch, and deployment controls' });
  project.geometry.preview = { interiorOnly: true };
  const room = addItem(project, 'rooms', { name: 'Rover bay', size: [6, 5, 3.65] });
  addRoverAssembly(project, { room, edge: 1, rearKit: kit });
  return project;
}

export function surfaceOutpost() {
  const project = study('surface-outpost', 'Surface Outpost', 'Landing apron, habitat domes, and traffic control');
  project.geometry.exterior = meshParts(project, baseMesh());
  return project;
}

export async function sparStudy() {
  const response = await fetch(new URL('../proposals/spar/spar.json', import.meta.url));
  if (!response.ok) throw Error('Could not open the Spar layout study.');
  const source = await response.json();
  const project = createProject(source.name);
  Object.assign(project.geometry.ship, { id: source.id, role: source.class });
  project.geometry.preview = { interiorOnly: true };
  project.geometry.rooms = source.volumes.map(({ id, name, x, y, z }) => ({
    id, name, outline: [[x[0], y[0]], [x[1], y[0]], [x[1], y[1]], [x[0], y[1]]],
    floor: z[0], ceiling: z[1], floorMaterial: 'deck', wallMaterial: 'bulkhead', ceilingMaterial: 'graphite',
  }));
  const rooms = new Map(project.geometry.rooms.map((room) => [room.id, room]));
  project.geometry.portals = source.openings.map((opening) => {
    const { id, a, b, at, w, h, kind } = opening;
    const first = rooms.get(a), second = rooms.get(b);
    const sideOpening = opening.along === 'y' || ['lock_door', 'hatch'].includes(kind);
    const segment = opening.along === 'y'
      ? [[opening.fromX, at], [opening.toX, at]]
      : sideOpening ? [[at[0] - w / 2, at[1]], [at[0] + w / 2, at[1]]]
        : [[at[0], at[1] - w / 2], [at[0], at[1] + w / 2]];
    return {
      id, a, b: second ? b : null, segment,
      height: Math.min(h || 2, first.ceiling - first.floor, second ? second.ceiling - first.floor : Infinity),
      label: id.replaceAll('_', ' '), door: ['pressure', 'lock_door', 'hatch'].includes(kind),
      ...(second ? {} : { seal: 'outer' }),
    };
  });
  project.geometry.interior = source.modules.filter((part) => part.size?.every((dim) => dim > 0)).map((part) => {
    const [x, y, z] = part.at, [w, d, h] = part.size;
    return { id: part.id, name: part.id.replaceAll('_', ' '), room: part.volume,
      box: [x - w / 2, y - d / 2, z, x + w / 2, y + d / 2, z + h], material: 'steel' };
  });
  return project;
}

const solid = (id, name, box, material, bevel = false) => ({ id, name, box, material, bevel });

export function powerCabinet() {
  const project = study('power-cabinet', 'Power Distribution Cabinet', 'Wall-mounted station and building equipment');
  const parts = [
    solid('body', 'Enamel enclosure', [-.45, -.15, 0, .45, .15, 1.5], 'teal', .04),
    solid('door', 'Service cover', [-.39, -.177, .09, .39, -.149, 1.41], 'graphite', .012),
    solid('screen', 'Bus status display', [-.29, -.191, 1.05, .21, -.176, 1.31], 'cyan'),
    solid('handle', 'Latch lever', [.28, -.25, .49, .33, -.175, .81], 'steel', .008),
    solid('hazard', 'High voltage stripe', [-.31, -.191, .19, .28, -.177, .29], 'stencil'),
  ];
  for (let i = 0; i < 6; i++) {
    const z = .43 + .073 * i;
    parts.push(solid(`grille-${i}`, 'Recessed grille blade', [-.29, -.191, z, .17, -.178, z + .022], 'steel'));
  }
  for (const x of [-.25, 0, .25]) parts.push(solid(`conduit-${x}`, 'Conduit entry', [x - .045, -.035, 1.49, x + .045, .045, 1.72], 'cable'));
  project.geometry.exterior = parts;
  project.components = { body: parts.slice(1).map(({ id }) => ({ id, kind: 'exterior' })) };
  return project;
}

export function lanternCrown() {
  const project = study('lantern-crown-exterior', 'Lantern Crown Station · Exterior Study',
    'Orbital trade port with a segmented habitat crown and industrial docking spine');
  const parts = project.geometry.exterior;
  const add = (...args) => parts.push(solid(...args));
  add('spine', 'Main docking spine', [-540, -43, -39, 500, 43, 39], 'graphite', 10);
  for (const side of [-1, 1]) {
    const y = side * 62, z = side * 50;
    add(`approach-side-${side}`, 'Approach collar upright', [475, y - 14, -61, 590, y + 14, 61], 'steel', 7);
    add(`approach-cap-${side}`, 'Approach collar crossbeam', [475, -48, z - 11, 590, 48, z + 11], 'enamel', 7);
    add(`approach-lamp-${side}`, 'Approach guide light', [590.1, y - 3, -22, 591, y + 3, 22], 'cyan');
  }
  add('reactor', 'Engineering block', [-579, -70, -64, -396, 70, 63], 'steel', 11);
  add('traffic-control', 'Traffic control tower', [340, -27, 40, 440, 27, 92], 'teal', 9);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = 230 - i * 150, y = side * 92;
      add(`arm-${side}-${i}`, 'Dock clamp arm', [x, Math.min(38 * side, y), -18, x + 34, Math.max(38 * side, y), 18], 'steel', 4);
      add(`clamp-${side}-${i}`, 'Dock clamp collar', [x - 10, y - 16, -26, x + 43, y + 16, 26], 'orange', 4);
    }
    for (let i = 0; i < 5; i++) {
      const x = -530 + i * 51;
      add(`radiator-${side}-${i}`, 'Radiator panel', [x, 85 * side - 34, -105, x + 47, 85 * side + 34, -97], 'teal', 1);
    }
    add(`radiator-rail-${side}`, 'Radiator support beam', [-538, 85 * side - 7, -98, -275, 85 * side + 7, -88], 'steel');
    add(`radiator-root-${side}`, 'Radiator root', [-515, Math.min(42 * side, 85 * side) - 6, -96, -490, Math.max(42 * side, 85 * side) + 6, -34], 'graphite', 5);
  }
  const count = 24;
  const point = (i, radius, layer) => {
    const angle = i * 2 * Math.PI / count;
    const y = radius * Math.cos(angle), z = radius * Math.sin(angle);
    return [-40 + layer + z * .24, y, z + 26];
  };
  for (let i = 0; i < count; i++) {
    const j = i + 1;
    const inner = 136, outer = 210, front = 26, back = -26;
    for (const [label, corners, material] of [
      ['forward', [[i, inner, front], [j, inner, front], [j, outer, front], [i, outer, front]], i % 3 ? 'enamel' : 'graphite'],
      ['aft', [[i, outer, back], [j, outer, back], [j, inner, back], [i, inner, back]], 'steel'],
      ['outer', [[i, outer, front], [j, outer, front], [j, outer, back], [i, outer, back]], 'graphite'],
      ['promenade', [[i, inner, back], [j, inner, back], [j, inner, front], [i, inner, front]], i % 3 ? 'orange' : 'teal'],
    ]) parts.push({ id: `crown-${i}-${label}`, name: `Habitat crown · ${label}`, vertices: corners.map((p) => point(...p)), material });
  }
  for (const side of [-1, 1]) add(`transfer-${side}`, 'Lateral transfer spoke',
    [-63, Math.min(side * 38, side * 158), -2, -19, Math.max(side * 38, side * 158), 34], 'steel', 5);
  add('transfer-upper', 'Upper transfer spoke', [-70, -15, 26, -15, 15, 166], 'steel', 5);
  return project;
}
