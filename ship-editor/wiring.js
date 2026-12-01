/** Boolean wiring for the ship editor. Links carry either bus power or a control signal. */
const power = (label = 'Power') => ({ label, kind: 'power', initial: false });
const signal = (label, initial = false) => ({ label, kind: 'signal', initial });
const type = (label, inputs, outputs, defaults = {}) => ({ label, inputs, outputs, defaults });

export const nodeTypes = {
  power: type('Power supply', {}, { power: power() }, { enabled: true }),
  switch: type('Switch', { power: power() }, { on: signal('On') }, { initial: false }),
  button: type('Button', { power: power() }, { on: signal('Pressed') }, { initial: false }),
  relay: type('Relay', { power: power(), enable: signal('Enable') }, { power: power() }),
  and: type('AND gate', { a: signal('A'), b: signal('B') }, { out: signal('Out') }),
  or: type('OR gate', { a: signal('A'), b: signal('B') }, { out: signal('Out') }),
  not: type('NOT gate', { in: signal('In') }, { out: signal('Out') }),
  seal: type('Seal interlock', { request: signal('Request'), sealed: signal('Sealed') }, {
    allow: signal('Allow'), blocked: signal('Blocked'),
  }),
  light: type('Light', { power: power(), enable: signal('Enable', true) }, { active: signal('Lit') }),
  door: type('Pressure door', { power: power(), open: signal('Open') }, {
    open: signal('Open'), sealed: signal('Sealed'),
  }),
  shutters: type('Shutters', { power: power(), close: signal('Close') }, {
    closed: signal('Closed'), open: signal('Open'),
  }),
  equipment: type('Equipment', { power: power(), enable: signal('Enable', true) }, { active: signal('Active') }),
  servo: type('Servo', { power: power(), extend: signal('Extend') }, {
    extended: signal('Extended'), retracted: signal('Retracted'),
  }),
  context: type('Ship context', {}, {
    landed: signal('Landed'), docked: signal('Docked'), groundClear: signal('Ground clear'), vacuum: signal('Vacuum'),
  }, { landed: false, docked: false, groundClear: false, vacuum: false }),
  airlock: type('Airlock controller', {
    power: power(), inner: signal('Inner request'), outer: signal('Outer request'),
    vacuum: signal('Chamber at vacuum'), docked: signal('Docked'),
  }, {
    innerOpen: signal('Inner open'), outerOpen: signal('Outer open'), sealed: signal('Sealed'), blocked: signal('Blocked'),
  }, { nativeAction: 'airlock' }),
  exit: type('Ship exit', {
    power: power(), hatch: signal('Hatch open'), landed: signal('Landed'),
    docked: signal('Docked'), request: signal('Exit request'),
  }, {
    eva: signal('EVA'), concourse: signal('Concourse'), blocked: signal('Blocked'),
  }, { nativeAction: 'exit' }),
  rover: type('Rover deployment', {
    power: power(), landed: signal('Landed'), bayOpen: signal('Bay open'),
    groundClear: signal('Ground clear'), request: signal('Deploy request'),
  }, {
    ready: signal('Ready'), deployed: signal('Deployed'), blocked: signal('Blocked'),
  }, { nativeAction: 'rover' }),
  roverMotion: type('Rover motion context', {}, {
    parked: signal('Parked'), outside: signal('Player outside'),
  }, { parked: true, outside: true }),
  roverAccess: type('Rover boarding and height controller', {
    power: power(), deployed: signal('On ground'), parked: signal('Parked'), outside: signal('Player outside'),
    entry: signal('Boarding handle'), lower: signal('Lower stance'),
  }, {
    canopy: signal('Canopy open'), lowered: signal('Lowered'), boardReady: signal('Boarding ready'),
    driveAllowed: signal('Drive allowed'), blocked: signal('Request blocked'),
  }),
};

const own = (obj, key) => Object.hasOwn(obj, key) ? obj[key] : undefined;
const idString = (id) => typeof id === 'string' && id.trim().length > 0;
const description = (n) => n.name || n.id;
const record = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

function nextId(prefix, items) {
  const used = new Set(items.map((item) => item?.id));
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `${prefix}-${uuid}`;
  let index = items.length + 1;
  while (used.has(`${prefix}-${index}`)) index++;
  return `${prefix}-${index}`;
}

export function addNode(project, kind, options = {}) {
  const definition = own(nodeTypes, kind);
  if (!definition) throw new Error(`Unknown node type “${kind}”.`);
  if (project.nodes == null) project.nodes = [];
  if (!Array.isArray(project.nodes)) throw new Error('Project nodes must be an array.');
  if (options.config !== undefined && !record(options.config)) throw new Error('Node settings must be an object.');
  if (options.ref != null && (!record(options.ref) || !idString(options.ref.kind) || !idString(options.ref.id))) {
    throw new Error('A reference needs a kind and an ID.');
  }
  const id = options.id ?? nextId(kind, project.nodes);
  if (!idString(id) || project.nodes.some((node) => node?.id === id)) throw new Error(`Invalid or duplicate node ID “${id}”.`);
  const name = typeof options.name === 'string' && options.name.trim() ? options.name.trim() : definition.label;
  const node = { id, name, type: kind, config: { ...definition.defaults, ...options.config } };
  if (options.ref) node.ref = { kind: options.ref.kind, id: options.ref.id };
  project.nodes.push(node);
  return id;
}

export function removeNode(project, id) {
  if (!Array.isArray(project.nodes)) return false;
  const count = project.nodes.length;
  project.nodes = project.nodes.filter((node) => node?.id !== id);
  if (count === project.nodes.length) return false;
  if (Array.isArray(project.links)) {
    project.links = project.links.filter((link) => link?.from !== id && link?.to !== id);
  }
  return true;
}

function matchPorts(from, output, to, input) {
  const a = own(nodeTypes, from.type);
  const b = own(nodeTypes, to.type);
  const source = a && own(a.outputs, output);
  const destination = b && own(b.inputs, input);
  if (!source) return `“${description(from)}” has no output named “${output}”.`;
  if (!destination) return `“${description(to)}” has no input named “${input}”.`;
  if (source.kind !== destination.kind) {
    return `Connect ${source.kind} outputs to ${source.kind} inputs. “${description(to)}” needs ${destination.kind} at “${input}”.`;
  }
  return '';
}

function reaches(links, start, goal) {
  const outgoing = new Map();
  for (const link of links) {
    if (!link) continue;
    const destinations = outgoing.get(link.from) || [];
    destinations.push(link.to);
    outgoing.set(link.from, destinations);
  }
  const pending = [start];
  const seen = new Set();
  while (pending.length) {
    const id = pending.pop();
    if (id === goal) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const destination of outgoing.get(id) || []) pending.push(destination);
  }
  return false;
}

export function connect(project, from, output, to, input) {
  if (!idString(from) || !idString(to)) throw new Error('Choose nodes at both ends of the connection.');
  const nodes = Array.isArray(project.nodes) ? project.nodes : [];
  const source = nodes.find((node) => node?.id === from);
  const target = nodes.find((node) => node?.id === to);
  if (!source || !target) throw new Error('Choose nodes at both ends of the connection.');
  const error = matchPorts(source, output, target, input);
  if (error) throw new Error(error);
  if (project.links == null) project.links = [];
  if (!Array.isArray(project.links)) throw new Error('Project links must be an array.');
  const original = project.links.find((link) => link?.to === to && link.input === input);
  if (original?.from === from && original.output === output) throw new Error('That connection already exists.');
  if (original) throw new Error(`“${description(target)}” already has a connection at “${input}”.`);
  if (reaches(project.links, to, from)) throw new Error('That connection would create a feedback loop.');
  const id = nextId('link', project.links);
  project.links.push({ id, from, output, to, input });
  return id;
}

export function disconnect(project, id) {
  if (!Array.isArray(project.links)) return false;
  const count = project.links.length;
  project.links = project.links.filter((link) => link?.id !== id);
  return count !== project.links.length;
}

/** Work a switch or button in the preview. Supply its configured initial value when it starts on. */
export function toggleNode(latches, id, initial = false) {
  if (!record(latches) || !idString(id)) throw new Error('A preview node needs a latch record and an ID.');
  const current = own(latches, id);
  const next = !(typeof current === 'boolean' ? current : initial === true);
  Object.defineProperty(latches, id, { value: next, enumerable: true, configurable: true, writable: true });
  return next;
}

function network(project) {
  const errors = [];
  const nodes = new Map();
  const incoming = new Map();
  const outgoing = new Map();
  const seenLinks = new Set();
  if (!Array.isArray(project?.nodes)) errors.push('Project nodes must be an array.');
  if (!Array.isArray(project?.links)) errors.push('Project links must be an array.');

  for (const [i, node] of (Array.isArray(project?.nodes) ? project.nodes : []).entries()) {
    if (!idString(node?.id)) {
      errors.push(`Node ${i + 1} needs an ID.`);
      continue;
    }
    if (nodes.has(node.id)) {
      errors.push(`Node ID “${node.id}” is used twice.`);
      continue;
    }
    if (!own(nodeTypes, node.type)) {
      errors.push(`Node “${description(node)}” has unknown type “${node.type}”.`);
      continue;
    }
    if (node.config !== undefined && !record(node.config)) errors.push(`Node “${description(node)}” needs a settings object.`);
    if (node.ref != null && (!record(node.ref) || !idString(node.ref.kind) || !idString(node.ref.id))) {
      errors.push(`Node “${description(node)}” has an incomplete reference.`);
    }
    nodes.set(node.id, node);
    incoming.set(node.id, new Map());
    outgoing.set(node.id, []);
  }

  for (const [i, link] of (Array.isArray(project?.links) ? project.links : []).entries()) {
    if (!idString(link?.id)) {
      errors.push(`Connection ${i + 1} needs an ID.`);
      continue;
    }
    if (seenLinks.has(link.id)) {
      errors.push(`Connection ID “${link.id}” is used twice.`);
      continue;
    }
    seenLinks.add(link.id);
    const source = nodes.get(link.from);
    const target = nodes.get(link.to);
    if (!source || !target) {
      errors.push(`Connection “${link.id}” refers to a missing node.`);
      continue;
    }
    const error = matchPorts(source, link.output, target, link.input);
    if (error) {
      errors.push(error);
      continue;
    }
    const inputs = incoming.get(link.to);
    if (inputs.has(link.input)) {
      errors.push(`“${description(target)}” has multiple connections at “${link.input}”.`);
      continue;
    }
    inputs.set(link.input, link);
    outgoing.get(link.from).push(link.to);
  }

  const remaining = new Map([...incoming].map(([id, inputs]) => [id, inputs.size]));
  const order = [...nodes.keys()].filter((id) => remaining.get(id) === 0);
  for (let i = 0; i < order.length; i++) {
    for (const to of outgoing.get(order[i])) {
      const count = remaining.get(to) - 1;
      remaining.set(to, count);
      if (count === 0) order.push(to);
    }
  }
  const blocked = [...remaining].filter(([, count]) => count > 0).map(([id]) => id);
  if (blocked.length) {
    const names = blocked.map((id) => `“${description(nodes.get(id))}”`).join(', ');
    errors.push(`Feedback loop leaves these nodes without a stable input: ${names}.`);
  }
  return { nodes, incoming, order, blocked, errors };
}

export function validateCircuit(project) {
  return network(project).errors;
}

function initialPorts(ports) {
  return Object.fromEntries(Object.entries(ports).map(([name, port]) => [name, port.initial]));
}

function latch(latches, node, key, fallback) {
  const saved = own(latches, node.id);
  if (typeof saved === 'boolean') return saved;
  const configured = record(node.config) ? own(node.config, key) : undefined;
  return typeof configured === 'boolean' ? configured : fallback;
}

function evaluate(node, inputs, latches) {
  const { power: powered, enable } = inputs;
  switch (node.type) {
    case 'power': {
      const on = latch(latches, node, 'enabled', true);
      return { outputs: { power: on }, active: on, status: on ? 'online' : 'offline' };
    }
    case 'switch':
    case 'button': {
      const on = powered && latch(latches, node, 'initial', false);
      return { outputs: { on }, active: on, status: powered ? on ? 'on' : 'off' : 'unpowered' };
    }
    case 'relay': {
      const on = powered && enable;
      return { outputs: { power: on }, active: on, status: on ? 'energized' : 'idle' };
    }
    case 'and':
    case 'or':
    case 'not': {
      let on = !inputs.in;
      if (node.type === 'and') on = inputs.a && inputs.b;
      if (node.type === 'or') on = inputs.a || inputs.b;
      return { outputs: { out: on }, active: on, status: on ? 'high' : 'low' };
    }
    case 'seal': {
      const allow = inputs.request && inputs.sealed;
      const blocked = inputs.request && !inputs.sealed;
      return { outputs: { allow, blocked }, active: allow, status: allow ? 'clear' : blocked ? 'blocked' : 'idle' };
    }
    case 'light':
    case 'equipment': {
      const active = powered && enable;
      const brightness = Math.max(0, Math.min(1.3, Number(node.config?.brightness ?? 1) || 0));
      return { outputs: { active }, active, position: active ? brightness : 0, status: active ? 'active' : powered ? 'idle' : 'unpowered' };
    }
    case 'door': {
      const open = powered && inputs.open;
      return { outputs: { open, sealed: !open }, active: open, status: open ? 'open' : 'sealed' };
    }
    case 'shutters': {
      const closed = powered && inputs.close;
      return { outputs: { closed, open: !closed }, active: closed, status: closed ? 'closed' : 'open' };
    }
    case 'servo': {
      const extended = powered && inputs.extend;
      return { outputs: { extended, retracted: !extended }, active: extended, status: extended ? 'extended' : 'retracted' };
    }
    case 'context': {
      const config = record(node.config) ? node.config : {};
      const docked = own(config, 'docked') === true;
      const outputs = {
        landed: !docked && own(config, 'landed') === true,
        docked,
        groundClear: own(config, 'groundClear') === true,
        vacuum: own(config, 'vacuum') === true,
      };
      const active = outputs.landed || outputs.docked;
      return { outputs, active, status: outputs.docked ? 'docked' : outputs.landed ? 'landed' : 'in flight' };
    }
    case 'airlock': {
      const innerOpen = powered && inputs.inner && !inputs.outer && !inputs.vacuum;
      const outerOpen = powered && inputs.outer && !inputs.inner && (inputs.vacuum || inputs.docked);
      const sealed = !innerOpen && !outerOpen;
      const blocked = (inputs.inner && !innerOpen) || (inputs.outer && !outerOpen);
      return {
        outputs: { innerOpen, outerOpen, sealed, blocked },
        active: !sealed, status: innerOpen ? 'inner open' : outerOpen ? 'outer open' : blocked ? 'blocked' : 'sealed',
      };
    }
    case 'exit': {
      const open = powered && inputs.hatch;
      const concourse = open && inputs.request && inputs.docked;
      const eva = open && inputs.request && inputs.landed && !inputs.docked;
      const active = eva || concourse;
      const blocked = inputs.request && !active;
      const available = open && (inputs.landed || inputs.docked);
      return {
        outputs: { eva, concourse, blocked }, active,
        status: concourse ? 'concourse' : eva ? 'EVA' : blocked ? 'blocked' : available ? 'ready' : 'unavailable',
      };
    }
    case 'rover': {
      const ready = powered && inputs.landed && inputs.bayOpen && inputs.groundClear;
      const deployed = ready && inputs.request;
      const blocked = inputs.request && !ready;
      return {
        outputs: { ready, deployed, blocked }, active: deployed,
        status: deployed ? 'deployed' : blocked ? 'blocked' : ready ? 'ready' : 'stowed',
      };
    }
    case 'roverMotion': {
      const parked = node.config?.parked === true, outside = node.config?.outside === true;
      return { outputs: { parked, outside }, active: parked, status: parked ? 'parked' : 'moving' };
    }
    case 'roverAccess': {
      const allowed = powered && inputs.deployed && inputs.parked;
      const canopy = allowed && inputs.outside && inputs.entry;
      const lowered = allowed && (inputs.lower || canopy);
      const boardReady = canopy && lowered;
      const driveAllowed = powered && inputs.deployed && !canopy && !lowered;
      const blocked = inputs.entry && !boardReady || inputs.lower && !lowered;
      return { outputs: { canopy, lowered, boardReady, driveAllowed, blocked },
        active: boardReady || lowered, status: boardReady ? 'board from outside' : lowered ? 'access height' : blocked ? 'blocked' : 'ride height' };
    }
  }
}

export function runCircuit(project, latches = {}) {
  const graph = network(project);
  const state = Object.create(null);
  const flags = record(latches) ? latches : {};
  const base = (node) => {
    const definition = own(nodeTypes, node.type);
    const configured = record(node.config) ? own(node.config, 'nativeAction') : undefined;
    const nativeAction = typeof configured === 'string' ? configured : definition.defaults.nativeAction;
    return { id: node.id, type: node.type, ref: node.ref, nativeAction };
  };
  for (const id of graph.order) {
    const node = graph.nodes.get(id);
    const definition = own(nodeTypes, node.type);
    const inputs = initialPorts(definition.inputs);
    for (const [port, link] of graph.incoming.get(id)) {
      inputs[port] = state[link.from].outputs[link.output] === true;
    }
    const result = evaluate(node, inputs, flags);
    state[id] = { ...base(node), inputs, ...result, position: result.position ?? Number(result.active) };
  }
  for (const id of graph.blocked) {
    const node = graph.nodes.get(id);
    const definition = own(nodeTypes, node.type);
    state[id] = {
      ...base(node), inputs: initialPorts(definition.inputs), outputs: initialPorts(definition.outputs),
      active: false, position: 0, status: 'feedback loop',
    };
  }
  return { nodes: state, errors: graph.errors };
}
