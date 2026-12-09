// Reusable editor assemblies. These add geometry and preview circuits together.
import { addItem, bakeGeometry, getTransform, item, partOffsetPosition, removeItem } from './model.js';
import { addNode, connect, runCircuit } from './wiring.js';
import { catalog } from './catalog.js';
import { beetleCanopy, beetleDrivingPosition, beetleLampGroups, beetlePayloadKits, beetlePayloadSocket } from '../src/flight/models.js';
import { beetleTravel, beetleWheelRadius, beetleWheels } from '../src/flight/beetle-suspension.js';

const xy = (point) => [point[0], point[1]];
const sum = (a, b) => a.map((value, i) => value + b[i]);
const delta = (a, b) => a.map((value, i) => value - b[i]);
const times = (a, k) => a.map((value) => value * k);
const mid = (a, b) => times(sum(a, b), .5);
const unit = (a) => times(a, 1 / (Math.hypot(...a) || 1));
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const dot = (a, b) => a.reduce((value, component, i) => value + component * b[i], 0);
const center = (room) => times(room.outline.reduce(sum, [0, 0]), 1 / room.outline.length);
const roomWithId = (geometry, id) => geometry.rooms.find((room) => room.id === id);
const nativeOf = (project) => Array.isArray(project.geometry.nativeBindings) ? project.geometry.nativeBindings : [];
const namedFixture = (id) => catalog.find((part) => part.id === id);

function inRoom(room, point, margin = 0) {
  return room.outline.every((a, i) => {
    const b = room.outline[(i + 1) % room.outline.length];
    const edge = delta(b, a);
    return cross(edge, delta(point, a)) >= margin * Math.hypot(...edge) - .0001;
  });
}

function wallFrame(room, segment) {
  const middle = mid(...segment);
  const along = unit(delta(segment[1], segment[0]));
  const candidate = [along[1], -along[0]];
  const outward = dot(candidate, delta(middle, center(room))) >= 0 ? candidate : times(candidate, -1);
  return { middle, outward, along: [-outward[1], outward[0]], width: Math.hypot(...delta(...segment)) };
}

function at(frame, distance, side, z) {
  return [...sum(frame.middle, sum(times(frame.outward, distance), times(frame.along, side))), z];
}

function edgeCandidates(room, edge, width) {
  if (Number.isInteger(edge)) return [edge];
  return room.outline.map((a, i) => {
    const b = room.outline[(i + 1) % room.outline.length];
    return { i, length: Math.hypot(...delta(a, b)) };
  }).filter((entry) => entry.length > width + .08).sort((a, b) => b.length - a.length).map((entry) => entry.i);
}

function opening(project, room, options, width, height, positionValid) {
  const choices = edgeCandidates(room, options.edge, width);
  let error;
  for (const edge of choices) {
    const count = project.geometry.portals.length;
    try {
      const id = addItem(project, 'portals', {
        name: options.hatchName, a: room.id, b: null, edge,
        position: options.position, width, height, seal: 'outer', outerDepth: .28,
      });
      const geometry = bakeGeometry(project, { shapeOnly: true });
      const portal = geometry.portals.find((row) => row.id === id);
      const frame = wallFrame(room, portal.segment);
      if (positionValid && !positionValid(frame)) throw new Error('The room needs clear floor space behind the rover hatch.');
      return { id, frame };
    } catch (cause) {
      error = cause;
      project.geometry.portals.splice(count);
    }
  }
  throw error || new Error('Choose an exterior room wall with enough clear width for the hatch.');
}

function addFixture(project, room, frame, label, recipeId, point, solid) {
  const recipe = namedFixture(recipeId);
  const heading = Math.atan2(frame.outward[1], frame.outward[0]) * 180 / Math.PI;
  const roomYaw = getTransform(project, { kind: 'rooms', id: room.id }).rotation[2];
  const rotation = [0, 0, heading - roomYaw];
  const base = addItem(project, 'interior', {
    room: room.id, name: label, position: point, size: recipe.size, material: recipe.material, solid, rotation,
    roverBody: recipe.roverBody,
  });
  const details = recipe.parts.map((part) => {
    const [x, y, z] = part.offset;
    const tip = sum(xy(point), sum(times(frame.outward, x), times(frame.along, y)));
    return addItem(project, 'interior', {
      room: room.id, name: label + ' ' + part.name, position: [...tip, point[2] + z],
      size: part.size, material: part.material, solid: false, rotation, roverTire: part.roverTire, roverCanopy: part.roverCanopy,
      roverWheelIndex: part.roverWheelIndex, roverArm: part.roverArm, roverHandle: part.roverHandle,
    });
  });
  return [base, ...details];
}

function createControl(project, room, label, point, parts, nativeAction, key) {
  const control = addItem(project, 'interactions', {
    name: label, room: room.id, position: point, radius: 1.35, parts,
  });
  const ref = { kind: 'interactions', id: control };
  const action = item(project, ref).action;
  const node = key || addNode(project, 'button', { name: label, ref, config: { nativeAction } });
  Object.assign(project.actions.actions[action], { node, nativeAction, label });
  return { control, node };
}

function panelSide(room, frame) {
  const side = frame.width / 2 + .38;
  if (inRoom(room, xy(at(frame, -.32, side, 0)), .25)) return side;
  if (inRoom(room, xy(at(frame, -.32, -side, 0)), .25)) return -side;
  throw new Error('Leave room beside the airlock for its control panel.');
}

function bindingId(project, kind) {
  let i = 1;
  while (nativeOf(project).some((b) => b.id === kind + '-' + i)) i++;
  return kind + '-' + i;
}

function addBus(project, label, config = {}) {
  return {
    power: addNode(project, 'power', { name: label + ' power' }),
    context: addNode(project, 'context', {
      name: label + ' context', config: { landed: true, docked: false, groundClear: true, vacuum: false, ...config },
    }),
  };
}

function addPowerLinks(project, bus, ids) {
  for (const id of ids) connect(project, bus, 'power', id, 'power');
}

function transact(project, install) {
  const draft = JSON.parse(JSON.stringify(project));
  const assembly = install(draft);
  if (!Array.isArray(draft.geometry.nativeBindings)) draft.geometry.nativeBindings = [];
  draft.geometry.nativeBindings.push(assembly);
  Object.assign(project, draft);
  return assembly;
}

function selectedRoom(project, id) {
  const geometry = bakeGeometry(project, { shapeOnly: true });
  const room = roomWithId(geometry, id) || (!id ? geometry.rooms[0] : null);
  if (!room) throw new Error('Select a room for the assembly.');
  if (room.ceiling - room.floor < 1.82) throw new Error('Choose a room with standing headroom.');
  return { room, geometry };
}

export function addExitAssembly(project, options = {}) {
  return transact(project, (draft) => {
    const { room, geometry } = selectedRoom(draft, options.room);
    const joinsRoom = (p) => p.b && (p.a === room.id || p.b === room.id);
    const inner = (options.innerPortal != null
      ? geometry.portals.find((p) => p.id === options.innerPortal)
      : geometry.portals.find(joinsRoom));
    if (!inner || !joinsRoom(inner)) throw new Error('The lock needs a doorway into another room.');
    const label = options.name || 'Personnel airlock';
    const id = bindingId(draft, 'exit');
    const outer = opening(draft, room, { ...options, hatchName: label + ' collar' }, options.width ?? 1.18, options.height ?? 1.95);
    item(draft, { kind: 'portals', id: inner.id }).seal = 'inner';
    const landmarks = draft.geometry.landmarks ||= {};
    if (options.primary || !landmarks.outerHatchPortalId && !landmarks.outerHatchSegment) {
      landmarks.outerHatchPortalId = outer.id;
    }

    const innerWall = wallFrame(room, inner.segment);
    const side = panelSide(room, outer.frame);
    const cabinets = addFixture(draft, room, outer.frame, label + ' panel', 'bay-controls',
      at(outer.frame, -.17, side, room.floor + 1.28), false);
    const nodes = addBus(draft, label, options.context);
    nodes.airlock = addNode(draft, 'airlock', { name: label + ' interlock', config: { nativeAction: 'useControl' } });
    nodes.inner = addNode(draft, 'door', {
      name: label + ' inner door', ref: { kind: 'portals', id: inner.id }, config: { nativeAction: 'inner_hatch' },
    });
    nodes.outer = addNode(draft, 'door', {
      name: label + ' outer door', ref: { kind: 'portals', id: outer.id }, config: { nativeAction: 'outer_hatch' },
    });
    nodes.exit = addNode(draft, 'exit', {
      name: label + ' exit', config: { nativeAction: 'goOutside' },
    });
    const inside = createControl(draft, room, label + ' inner switch',
      at(innerWall, -.23, .22, room.floor + 1.23), [], 'inner_hatch');
    const other = roomWithId(geometry, inner.a === room.id ? inner.b : inner.a);
    const entry = createControl(draft, other, label + ' entry switch',
      at(innerWall, .23, .22, other.floor + 1.23), [], 'inner_hatch', inside.node);
    const outside = createControl(draft, room, label + ' collar switch',
      at(outer.frame, -.28, side, room.floor + 1.25), cabinets, 'outer_hatch');
    const exit = createControl(draft, room, label + ' exit request',
      at(outer.frame, -.42, 0, room.floor + 1.13), [], 'goOutside');
    const cycle = addItem(draft, 'interactions', {
      name: label + ' pressure cycle', room: room.id,
      position: at(outer.frame, -.28, side, room.floor + 1.50), radius: 1.35, parts: cabinets,
    });
    const cycleAction = item(draft, {kind:'interactions',id:cycle}).action;
    Object.assign(draft.actions.actions[cycleAction], { nativeAction: 'cycle_airlock', nativeBinding: id });
    Object.assign(nodes, { innerRequest: inside.node, outerRequest: outside.node, request: exit.node });
    addPowerLinks(draft, nodes.power, [nodes.airlock, nodes.inner, nodes.outer, nodes.exit, inside.node, outside.node, exit.node]);
    connect(draft, inside.node, 'on', nodes.airlock, 'inner');
    connect(draft, outside.node, 'on', nodes.airlock, 'outer');
    connect(draft, nodes.context, 'vacuum', nodes.airlock, 'vacuum');
    connect(draft, nodes.context, 'docked', nodes.airlock, 'docked');
    connect(draft, nodes.airlock, 'innerOpen', nodes.inner, 'open');
    connect(draft, nodes.airlock, 'outerOpen', nodes.outer, 'open');
    connect(draft, nodes.outer, 'open', nodes.exit, 'hatch');
    connect(draft, nodes.context, 'landed', nodes.exit, 'landed');
    connect(draft, nodes.context, 'docked', nodes.exit, 'docked');
    connect(draft, exit.node, 'on', nodes.exit, 'request');
    return {
      id, kind: 'exit', name: label, room: room.id, hatch: outer.id, innerPortal: inner.id, fixtures: cabinets,
      controls: [inside.control, entry.control, outside.control, exit.control, cycle], nodes,
      hooks: { interlock: 'useControl', docked: 'goConcourse', landed: 'goOutside' },
    };
  });
}

function clearCradle(room, frame, parts) {
  if (![-3.78, -.23].every((depth) => [-1.03, 1.03].every((side) => inRoom(room, xy(at(frame, depth, side, 0)), .07)))) return false;
  return !parts.some((part) => {
    if (part.room !== room.id || !part.solid) return false;
    const box = part.collisionBox || part.box;
    const points = box ? [box[0],box[3]].flatMap((x) =>
      [box[1],box[4]].flatMap((y) => [[x,y,box[2]],[x,y,box[5]]])) : part.vertices || [];
    if (!points.length || points.every((p) => p[2] > room.floor + 1.7) || points.every((p) => p[2] < room.floor)) return false;
    const directions = points.map((p) => delta(xy(p),frame.middle));
    const [x, y] = [frame.outward,frame.along].map((axis) => directions.map((d) => dot(d,axis)));
    return Math.min(...x) < -.23 && Math.max(...x) > -3.78 && Math.min(...y) < 1.13 && Math.max(...y) > -1.13;
  });
}

function fitPayload(project, binding, kit) {
  if (!Object.hasOwn(beetlePayloadKits, kit)) throw Error('Choose a rear kit from the catalog.');
  const rover = { kind: 'interior', id: binding.rover };
  const body = item(project, rover)?.roverBody;
  if (body?.form !== 'beetle') throw Error('This rover needs a Beetle rear mount.');
  const previous = binding.payload?.fixture;
  if (binding.payload?.kit === kit && (!previous || item(project, { kind: 'interior', id: previous }))) return;
  if (previous) {
    removeItem(project, { kind: 'interior', id: previous });
    binding.fixtures = binding.fixtures.filter((id) => id !== previous);
    binding.roverParts = binding.roverParts.filter((id) => id !== previous);
  }
  const offset = sum(times(beetlePayloadSocket, body.scale), [0, 0, body.z]);
  let fixture = null;
  if (kit !== 'empty') {
    const pose = getTransform(project, rover);
    fixture = addItem(project, 'interior', {
      room: binding.room, name: beetlePayloadKits[kit], position: partOffsetPosition(project, rover, offset),
      rotation: pose.rotation, scale: pose.scale, size: [1, 1, .36], material: 'orange', solid: false,
      roverPayload: { kit, scale: body.scale },
    });
    binding.fixtures.push(fixture);
    binding.roverParts.push(fixture);
  }
  binding.payload = { socket: 'beetle-rear-deck', offset, kit, fixture };
  project.components ??= {};
  project.components[binding.rover] = binding.roverParts.filter((id) => id !== binding.rover)
    .map((id) => ({ kind: 'interior', id }));
  if (binding.access) project.components[binding.rover].push({ kind: 'interactions', id: binding.access.interaction });
}

export function setRoverPayload(project, id, kit) {
  const binding = nativeOf(project).find((entry) => entry.id === id && entry.kind === 'rover');
  if (!binding) throw Error('Choose a rover bay with a rear mount.');
  fitPayload(project, binding, kit);
}

export function addRoverAssembly(project, options = {}) {
  return transact(project, (draft) => {
    const { room } = selectedRoom(draft, options.room);
    const existing = bakeGeometry(draft).interior;
    const label = options.name || 'SRV bay';
    const outer = opening(draft, room, { ...options, hatchName: label + ' hatch' },
      options.width ?? 2.78, options.height ?? 2.40, (frame) => clearCradle(room, frame, existing));
    const lift = addFixture(draft, room, outer.frame, label + ' lift', 'srv-lift',
      at(outer.frame, -2, 0, room.floor + .095), false);
    const rover = addFixture(draft, room, outer.frame, label + ' rover', 'srv-rover',
      at(outer.frame, -2, 0, room.floor + .68), true);
    const canopy = rover.find((id) => item(draft, { kind: 'interior', id }).roverCanopy);
    const parts = rover.map((id) => item(draft, { kind: 'interior', id }));
    const handle = parts.find((part) => part.roverHandle);
    const { scale, z } = item(draft, { kind: 'interior', id: rover[0] }).roverBody;
    const cockpit = Object.fromEntries(Object.entries(beetleDrivingPosition)
      .map(([name, point]) => [name, sum(times(point, scale), [0, 0, z])]));
    const cabinets = addFixture(draft, room, outer.frame, label + ' console', 'bay-controls',
      at(outer.frame, -.26, 1.16, room.floor + 1.22), false);
    const nodes = addBus(draft, label, options.context);
    nodes.hatch = addNode(draft, 'door', {
      name: label + ' outer hatch', ref: { kind: 'portals', id: outer.id }, config: { nativeAction: 'bay_hatch' },
    });
    nodes.lift = addNode(draft, 'servo', {
      name: label + ' lift', ref: { kind: 'interior', id: lift[0] }, config: { nativeAction: 'liftPoint' },
    });
    nodes.rover = addNode(draft, 'rover', {
      name: 'SRV deployment', ref: { kind: 'interior', id: rover[0] }, config: { nativeAction: 'boardRover' },
    });
    const open = createControl(draft, room, label + ' hatch switch',
      at(outer.frame, -.43, 1.07, room.floor + 1.25), cabinets, 'bay_hatch');
    const deploy = createControl(draft, room, label + ' deploy or recall',
      at(outer.frame, -.52, 1.03, room.floor + 1.14), cabinets, 'boardRover');
    const board = createControl(draft, room, 'Use exterior boarding handle',
      getTransform(draft, { kind: 'interior', id: handle.id }).position, [handle.id], 'boardBeetleFromOutside');
    const lower = addNode(draft, 'switch', { name: 'Beetle ride height switch',
      config: { nativeAction: 'beetleRideHeight' } });
    const motion = addNode(draft, 'roverMotion', { name: 'Beetle motion context' });
    const access = addNode(draft, 'roverAccess', { name: 'Beetle canopy and ride height',
      ref: { kind: 'interior', id: canopy }, config: { nativeAction: 'beetleAccess' } });
    Object.assign(nodes, { hatchRequest: open.node, request: deploy.node, entry: board.node, lower, motion, access });
    addPowerLinks(draft, nodes.power, [nodes.hatch, nodes.lift, nodes.rover, open.node, deploy.node, board.node, lower, access]);
    connect(draft, open.node, 'on', nodes.hatch, 'open');
    connect(draft, nodes.hatch, 'open', nodes.rover, 'bayOpen');
    connect(draft, nodes.context, 'landed', nodes.rover, 'landed');
    connect(draft, nodes.context, 'groundClear', nodes.rover, 'groundClear');
    connect(draft, deploy.node, 'on', nodes.rover, 'request');
    connect(draft, nodes.rover, 'deployed', nodes.lift, 'extend');
    connect(draft, nodes.rover, 'deployed', access, 'deployed');
    connect(draft, motion, 'parked', access, 'parked');
    connect(draft, motion, 'outside', access, 'outside');
    connect(draft, board.node, 'on', access, 'entry');
    connect(draft, lower, 'on', access, 'lower');
    const lighting = Object.fromEntries(Object.entries(beetleLampGroups).map(([group, source]) => {
      const roof = group === 'floods';
      const fixture = roof ? canopy : rover[0];
      const action = roof ? 'beetleCanopyFloods' : 'beetleHeadlights';
      const toggle = addNode(draft, 'switch', { name: roof ? 'Canopy flood switch' : 'Headlight switch',
        config: { nativeAction: action, initial: !roof } });
      const light = addNode(draft, 'light', { name: roof ? 'Canopy flood lamps' : 'Industrial headlights',
        config: { nativeAction: action } });
      addPowerLinks(draft,nodes.power,[toggle,light]);
      connect(draft,toggle,'on',light,'enable');
      nodes[group + 'Switch'] = toggle;
      nodes[group] = light;
      return [group, { fixture, toggle, light, range: source.range, direction: source.direction,
        spread: source.spread, emitters: source.lenses.map((point) => roof
          ? times(delta(point,beetleCanopy.hinge),scale) : sum(times(point,scale),[0,0,z])) }];
    }));
    const binding = {
      id: bindingId(draft, 'rover'), kind: 'rover', name: label, room: room.id,
      hatch: outer.id, fixtures: [...lift, ...rover, ...cabinets], controls: [open.control, deploy.control, board.control], nodes,
      lift: lift[0], rover: rover[0], liftParts: lift, roverParts: rover,
      canopy: { fixture: canopy, hingeOffset: namedFixture('srv-rover').parts.find((part) => part.roverCanopy).offset,
        axis: [0, -1, 0], openDegrees: beetleCanopy.openDegrees, travelSeconds: beetleCanopy.travelSeconds, accessSide: 'either' },
      cockpit,
      lighting,
      suspension: {
        scale, wheelRadius: beetleWheelRadius * scale, kneel: beetleTravel.kneel * scale,
        kneelSeconds: beetleTravel.kneelSeconds,
        bump: beetleTravel.bump * scale, droop: beetleTravel.droop * scale,
        wheelStations: beetleWheels.map(({ center, pivot, shockMount, name }, index) => ({
          index, name, center: sum(times(center, scale), [0, 0, z]), pivot: sum(times(pivot, scale), [0, 0, z]),
          shockMount: sum(times(shockMount, scale), [0, 0, z]),
          tire: parts.find((part) => part.roverWheelIndex === index).id,
          arm: parts.find((part) => part.roverArm?.index === index).id,
        })),
      },
      access: { handle: handle.id, interaction: board.control, side: 'port', boardOutput: 'boardReady' },
      hooks: { deploy: 'boardRover', recall: 'stow', groundPosition: 'liftPoint' },
    };
    fitPayload(draft, binding, options.rearKit ?? 'empty');
    return binding;
  });
}

export function setNativeContext(project, id, changes) {
  const binding = nativeOf(project).find((entry) => entry?.id === id);
  const node = project.nodes.find((entry) => entry?.id === binding?.nodes?.context && entry.type === 'context');
  if (!node) throw new Error('The assembly needs a ship context node.');
  const values = { ...node.config };
  for (const key of ['landed', 'docked', 'groundClear', 'vacuum']) {
    if (typeof changes?.[key] === 'boolean') values[key] = changes[key];
  }
  if (changes?.docked === true) values.landed = false;
  else if (changes?.landed === true) values.docked = false;
  node.config = values;
  return values;
}

export function cycleNativePressure(project, id, latches = {}) {
  const binding = nativeOf(project).find((entry) => entry?.id === id && entry.kind === 'exit');
  if (!binding?.nodes) throw new Error('Choose a personnel airlock.');
  const runtime = runCircuit(project, latches).nodes;
  const { power, innerRequest, outerRequest, context } = binding.nodes;
  if (!runtime[power]?.outputs.power) throw new Error('The chamber needs power to cycle.');
  if (runtime[innerRequest]?.outputs.on || runtime[outerRequest]?.outputs.on) {
    throw new Error('Close both hatches before cycling the chamber.');
  }
  return setNativeContext(project, id, { vacuum: !runtime[context]?.outputs.vacuum });
}

export function validateNativeBindings(project) {
  const errors = [];
  if (project.geometry.nativeBindings != null && !Array.isArray(project.geometry.nativeBindings)) {
    return ['Native assemblies must be a list.'];
  }
  const knownNodes = new Set((project.nodes || []).map((node) => node?.id));
  for (const binding of nativeOf(project)) {
    if (!binding?.id || !['exit','rover'].includes(binding.kind) || !Array.isArray(binding.controls)
      || !Array.isArray(binding.fixtures) || !binding.nodes || typeof binding.nodes !== 'object') {
      errors.push('A native assembly is incomplete.');
      continue;
    }
    const hatch = item(project, { kind: 'portals', id: binding.hatch });
    if (!hatch || hatch.b != null || hatch.a !== binding.room) errors.push(binding.name + ' needs its outer hatch.');
    if (binding.innerPortal && !item(project, { kind: 'portals', id: binding.innerPortal })) errors.push(binding.name + ' needs its inner hatch.');
    if (binding.controls.some((id) => !item(project, { kind: 'interactions', id }))) errors.push(binding.name + ' has a removed control.');
    if (binding.fixtures.some((id) => !item(project, { kind: 'interior', id }))) errors.push(binding.name + ' has a removed fixture.');
    if (Object.values(binding.nodes).some((id) => !knownNodes.has(id))) errors.push(binding.name + ' has a removed circuit node.');
  }
  return errors;
}
