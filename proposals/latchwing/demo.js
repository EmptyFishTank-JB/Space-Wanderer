// Standalone ship proposal viewer. Loads only the files in this folder.
import { THICKNESS, chamberFaces, deckThresholds, exteriorFaces, hatchLeaves, partFaces, pressureSeals, rakePoint, rollerShutter } from './structure.js?v=4';
const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const plan = $('plan').getContext('2d');
const keys = new Set();
const params = new URLSearchParams(location.search);
const m = (x, a, b) => Math.max(a, Math.min(b, x));
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const len = (v) => Math.hypot(...v);
const unit = (v) => v.map((x) => x / (len(v) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a, b, t) => a.map((n, i) => n + (b[i] - n) * t);

async function load(name) {
  const response = await fetch(`${name}?v=4`);
  if (!response.ok) throw new Error(`Could not load ${name}`);
  return response.json();
}

const VERTEX = `
attribute vec3 aPosition;
attribute vec2 aUV;
attribute float aShade;
uniform vec3 uEye,uRight,uUp,uForward,uOffset,uPivot;
uniform vec2 uTurn;
uniform vec4 uRake;
varying vec2 uv;
varying float shade;
varying float worldZ;
void main() {
  vec3 q = aPosition - uPivot;
  vec2 xy = vec2(q.x*uTurn.x - q.y*uTurn.y, q.x*uTurn.y + q.y*uTurn.x);
  vec3 world = vec3(xy,q.z) + uPivot + uOffset;
  float slope = clamp((world.x-uRake.x)/(uRake.y-uRake.x),0.0,1.0);
  world.x += slope * (uRake.z-uRake.w*world.z);
  vec3 p = world - uEye;
  float z = dot(p,uForward);
  gl_Position = vec4(dot(p,uRight)*0.81,dot(p,uUp)*1.44,1.0008*z-0.13,z);
  uv = aUV;
  shade = aShade;
  worldZ = world.z;
}`;
const FRAGMENT = `
precision mediump float;
varying vec2 uv;
varying float shade;
varying float worldZ;
uniform sampler2D uTexture;
uniform float uLight,uGlow,uAlpha,uCut;
uniform vec3 uTint;
void main() {
  if (worldZ < uCut) discard;
  vec3 c = texture2D(uTexture,uv).rgb;
  if (uAlpha < 0.99) c = mix(c,vec3(0.29,0.53,0.61),0.35);
  gl_FragColor = vec4(c * mix(shade*uLight,1.0,uGlow) * uTint,uAlpha);
}`;

function drawSky() {
  const sky = document.createElement('canvas');
  sky.width = 320;
  sky.height = 180;
  const ctx = sky.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 320, 180);
  gradient.addColorStop(0, '#0d1c24');
  gradient.addColorStop(1, '#05080e');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 320, 180);
  let seed = 521;
  const next = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = ['#263745', '#405367', '#6a8591', '#c1c2a1'][Math.floor(next() ** 2.6 * 4)];
    ctx.fillRect(Math.floor(next() * 320), Math.floor(next() * 180), 1, 1);
  }
  ctx.fillStyle = '#486374';
  ctx.beginPath();
  ctx.arc(252, 62, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#12212c';
  ctx.beginPath();
  ctx.arc(257, 57, 19, 0, Math.PI * 2);
  ctx.fill();
  canvas.style.backgroundImage = `url(${sky.toDataURL()})`;
  canvas.style.backgroundSize = '100% 100%';
}

function renderer(materials, rake) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false });
  if (!gl) throw new Error('WebGL is required for the preview');
  function shader(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const { start=0,end=1,atDeck=0,perMeter=0 } = rake || {};
  gl.uniform4fv(gl.getUniformLocation(program,'uRake'),[start,end,atDeck,perMeter]);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.viewport(0, 0, canvas.width, canvas.height);
  const loc = (s) => gl.getUniformLocation(program, 'u' + s);
  const un = Object.fromEntries(['Eye', 'Right', 'Up', 'Forward', 'Offset', 'Pivot', 'Turn', 'Light', 'Glow', 'Alpha', 'Cut', 'Tint'].map((s) => [s, loc(s)]));
  const attrs = ['Position', 'UV', 'Shade'].map((s) => gl.getAttribLocation(program, 'a' + s));
  attrs.forEach((a) => gl.enableVertexAttribArray(a));

  const tex = new Map();
  for (const [id, material] of Object.entries(materials)) {
    const tile = document.createElement('canvas');
    tile.width = material.tile[0].length;
    tile.height = material.tile.length;
    const ctx = tile.getContext('2d');
    material.tile.forEach((row, y) => [...row].forEach((c, x) => {
      ctx.fillStyle = material.palette[c];
      ctx.fillRect(x, y, 1, 1);
    }));
    const image = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, image);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tile);
    const repeating = material.projection !== 'fit' && !material.emissive;
    if (repeating) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, repeating ? gl.NEAREST_MIPMAP_NEAREST : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    tex.set(id, { image, glow: material.emissive || 0, scale: 1 / (material.tileMeters || 1), fit: material.projection === 'fit', alpha: material.alpha ?? (id === 'glass' ? .3 : 1) });
  }

  function build(faces) {
    const groups = new Map();
    for (const f of faces) {
      if (!tex.has(f.material)) throw new Error(`Unknown material: ${f.material}`);
      const g = groups.get(f.material) || [];
      groups.set(f.material, g);
      const original = f.textureVertices || f.vertices;
      const origin = original[0];
      const edge = original.slice(1).map((p) => sub(p,origin)).find((d) => len(d) > 1e-5);
      if (!edge) continue;
      const u = unit(edge);
      const normal = original.slice(2).map((p) => cross(u,sub(p,origin))).find((n) => len(n) > 1e-5);
      if (!normal) continue;
      const n = unit(normal);
      const v = cross(n, u);
      const shade = f.shade ?? faceShade(n);
      const { fit, scale: period } = tex.get(f.material);
      const scale = (f.scale ?? 1) * period;
      const project = (p) => { const local = sub(p, origin); return [dot(local, u), dot(local, v)]; };
      const uv = f.vertices.map(project);
      const reference = fit ? original.map(project) : uv;
      const lo = [0,1].map((k) => Math.min(...reference.map((p) => p[k])));
      const hi = [0,1].map((k) => Math.max(...reference.map((p) => p[k])));
      const coords = (i) => fit
        ? uv[i].map((q, k) => Math.max(.001,Math.min(.999,(k === 0 ? q - lo[k] : hi[k] - q) / (hi[k] - lo[k] || 1))))
        : uv[i].map((q) => q * scale);
      for (let i = 1; i + 1 < f.vertices.length; i++) {
        for (const j of [0, i, i + 1]) g.push(...f.vertices[j], ...coords(j), shade);
      }
    }
    return [...groups].map(([material, values]) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
      return { material, buffer, count: values.length / 6 };
    });
  }

  function frame(camera, entries, light, tint) {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform3fv(un.Eye, camera.eye);
    gl.uniform3fv(un.Right, camera.right);
    gl.uniform3fv(un.Up, camera.up);
    gl.uniform3fv(un.Forward, camera.forward);
    gl.uniform1f(un.Light, light);
    gl.uniform3fv(un.Tint, tint);
    const batches = entries.flatMap(({ mesh, offset = [0,0,0], pivot = [0,0,0], turn = 0, cut = -50 }) => {
      const rotation = [Math.cos(turn), Math.sin(turn)];
      return mesh.map((b) => ({ ...b, offset, pivot, rotation, cut }));
    });
    for (const transparent of [false, true]) {
      gl.depthMask(!transparent);
      for (const b of batches) {
        if ((tex.get(b.material).alpha < 1) !== transparent) continue;
        gl.uniform3fv(un.Offset, b.offset);
        gl.uniform3fv(un.Pivot, b.pivot);
        gl.uniform2fv(un.Turn, b.rotation);
        gl.uniform1f(un.Cut, b.cut);
        gl.uniform1f(un.Glow, tex.get(b.material).glow);
        gl.uniform1f(un.Alpha, tex.get(b.material).alpha);
        gl.bindTexture(gl.TEXTURE_2D, tex.get(b.material).image);
        gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
        gl.vertexAttribPointer(attrs[0], 3, gl.FLOAT, false, 24, 0);
        gl.vertexAttribPointer(attrs[1], 2, gl.FLOAT, false, 24, 12);
        gl.vertexAttribPointer(attrs[2], 1, gl.FLOAT, false, 24, 20);
        gl.drawArrays(gl.TRIANGLES, 0, b.count);
      }
    }
    gl.depthMask(true);
  }

  return { build, frame };
}

function faceShade(n) {
  return 0.65 + Math.abs(n[0]) * 0.10 + Math.abs(n[1]) * 0.04 + Math.abs(n[2]) * 0.22;
}

function segmentRange(a, b, [p, q]) {
  const d = sub(b, a);
  const dd = dot(d, d);
  const t = [p, q].map((x) => dot(sub(x, a), d) / dd);
  if (t.some((x, i) => x < -0.0001 || x > 1.0001 || len(sub(lerp(a, b, x), [p, q][i])) > 0.001)) return null;
  return t.sort((x, y) => x - y).map((x) => m(x, 0, 1));
}

function contains(poly, x, y) {
  let hits = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = poly[i], [c, d] = poly[j];
    if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) hits = !hits;
  }
  return hits;
}

function distanceToSegment(x, y, [a, b]) {
  const d = sub(b, a);
  const t = m(dot(sub([x, y], a), d) / dot(d, d), 0, 1);
  return len(sub([x, y], lerp(a, b, t)));
}

function cameraAt(eye, yaw, pitch) {
  const forward = [Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)];
  const right = [-Math.sin(yaw), Math.cos(yaw), 0];
  return { eye, forward, right, up: cross(forward, right) };
}

async function main() {
  const [g, { materials }, controls] = await Promise.all(['geometry.json', 'materials.json', 'actions.json'].map(load));
  drawSky();
  const gl = renderer(materials,g.canopyRake);
  const fitted = (p) => rakePoint(p,g.canopyRake);
  const state = { ...controls.initial };
  const spawn = { ...g.spawn };
  const walker = { ...spawn, pitch: spawn.pitch || 0 };
  const orrery = { yaw: -.57, pitch: .32, distance: 14, target: [.10, 0, .8] };
  const windows = g.windows || [];
  const outer = {
    room: 'airlock', outer: true, segment: g.landmarks.outerHatchSegment,
    outerSegment: g.landmarks.outerHatchOuterSegment,
    bottom: g.landmarks.outerHatchBottom ?? .12, top: g.landmarks.outerHatchHeight,
  };
  const openings = [...windows.map((p) => ({ ...p, window: true })), outer];
  const thresholds = deckThresholds(g.portals,outer);
  const helmView = { yaw: 0, pitch: -.16 };
  const roomEyes = Object.fromEntries(g.rooms.map((r) => {
    const center = r.outline.reduce((sum, [x,y]) => [sum[0]+x/r.outline.length,sum[1]+y/r.outline.length], [0,0]);
    return [r.id, [...center,r.floor+1.58]];
  }));
  roomEyes.cockpit = g.landmarks.pilotEye;
  const cabinFaces = (parts) => parts.flatMap((p) => partFaces(p.vertices
    ? { depth: .024, facing: roomEyes[p.room], ...p }
    : p));
  const outerParts = new Set(g.landmarks.outerHatchExteriorParts);
  const hull = { mesh: gl.build(exteriorFaces(g.exterior.filter((p) => !outerParts.has(p.id)),g.rooms)) };
  const collarDoor = {
    mesh: gl.build(g.exterior.filter((p) => outerParts.has(p.id)).flatMap(partFaces)),
    pivot: g.landmarks.outerHatchHinge || [-7.10,.98,0],
    turn: 0,
  };
  const moving = new Set(['gantry_bridge','gantry_carriage','gantry_drop','gantry_hook','gantry_hook_tip','clamp_jaw_0','clamp_jaw_1']);
  const panels = {
    center_flight_display: ['pilot', {TRIM:'instrument_trim', APPROACH:'instrument_approach', DIAGNOSTIC:'instruments_diagnostics'}],
    chart_map: ['nav', {LOCAL:'instruments_nav', SALVAGE:'instrument_manifest', ROUTE:'instrument_route'}],
    life_support_screen: ['life', {CREW:'instruments_air', ECO:'nav_green', PURGE:'instrument_diagnostic'}],
    pressure_gauge: ['pressure', {CABIN:'instruments_lock', VACUUM:'instrument_diagnostic'}],
    coolant_gauge: ['coolant', {PRIMARY:'instruments_thermal', BYPASS:'instrument_diagnostic'}],
  };
  const furnishings = g.interior.filter((p) => !moving.has(p.id) && !panels[p.id]);
  const aboard = { mesh: gl.build([...g.rooms.flatMap((room) => chamberFaces(room, g.portals, openings, thresholds)), ...thresholds.flatMap((p) => p.faces), ...cabinFaces(furnishings)]) };
  const cranes = {
    mesh: gl.build(g.interior.filter((p) => moving.has(p.id) && p.id.startsWith('gantry')).flatMap(partFaces)),
    offset: [0, 0, 0],
  };
  const jaws = {
    mesh: gl.build(g.interior.filter((p) => p.id.startsWith('clamp_jaw')).flatMap(partFaces)),
    offset: [0, 0, 0],
  };
  const panelMeshes = g.interior.filter((p) => panels[p.id]).map((p) => {
    const [key, modes] = panels[p.id];
    return [key, Object.fromEntries(Object.entries(modes).map(([mode, material]) =>
      [mode, { mesh: gl.build(cabinFaces([{ ...p, material }])) }]))];
  });
  const hatch = g.portals.find(isHatch);
  const gaskets = { mesh: gl.build(pressureSeals(hatch,THICKNESS.pressureDoor)) };
  const doors = [
    { key: 'inner', progress: 0, parts: doorParts(hatch, THICKNESS.pressureDoor, 'brushed_panel') },
    { key: 'outer', progress: 0, parts: [] },
  ];
  function doorParts(p, width, material) {
    return hatchLeaves(p, width, material).map(({ faces, travel }) => ({ mesh: gl.build(faces), travel, offset: [0,0,0] }));
  }
  const windowsWithShutters = windows.filter((w) => w.room === 'cockpit' && w.shutter !== false);
  const shutterKits = windowsWithShutters.map(rollerShutter);
  const rollerCassettes = { mesh: gl.build(shutterKits.flatMap((s) => s.fixed)) };
  const louvers = shutterKits.map((s) => ({ mesh: gl.build(s.moving), cut: s.cutZ, height: s.height }));
  let shutterProgress = 0;
  const passage = g.rooms.flatMap((room) => room.outline.flatMap((a, i) => {
    const b = room.outline[(i + 1) % room.outline.length];
    const holes = g.portals.filter((p) => p.a === room.id || p.b === room.id)
      .map((p) => segmentRange(a,b,p.segment)).filter(Boolean).sort((p,q) => p[0]-q[0]);
    if (!holes.length) return [];
    const ends = [0,...holes.flat(),1];
    return ends.flatMap((v,k) => k%2 === 0 && ends[k+1]-v > .001
      ? [[lerp(a,b,v),lerp(a,b,ends[k+1])]] : []);
  }));
  const blockers = g.interior.filter((p) => p.solid === true && p.box && p.box[2] < 1.68 && p.box[5] > .12);
  const lamps = Object.fromEntries(g.interactions.map((a) => {
    const [x,y,z] = a.point;
    const b = [x-.035,y-.035,z-.035,x+.035,y+.035,z+.035];
    const lights = ['cyan','amber'].map((material) => ({ mesh: gl.build(partFaces({ box: b, material, bevel: false })) }));
    return [a.id, lights];
  }));
  let mode = ({ hull: 'orbit', helm: 'helm' })[params.get('view')] || 'walk';
  let selected = null;
  let recent = 'Move through the ship and try its systems.';
  let last = -1, currentRoom = '';
  let lastHint = '';
  let lastPlanAt = 0;
  let craneOffset = 0;
  const namedRoom = g.rooms.find((r) => r.id === params.get('room'));
  if (namedRoom && namedRoom.id !== spawn.room) {
    const center = namedRoom.outline.reduce((p, v) => p.map((x, i) => x + v[i] / namedRoom.outline.length), [0, 0]);
    const samples = [center, ...namedRoom.outline.flatMap((p) => [.25,.5,.75].map((u) => lerp(center,p,u)))];
    const spot = samples.find((p) => findRoom(...p)?.id === namedRoom.id && allowed(...p));
    if (spot) Object.assign(walker, { x: spot[0], y: spot[1] });
  }
  setMode(mode);

  function isHatch(p) { return p.id === 'pressure_hatch'; }
  function findRoom(x, y) { return g.rooms.find((room) => contains(room.outline, x, y)); }

  function allowed(x, y) {
    const r = .22;
    for (const [u,v] of [[0,0],[r,0],[-r,0],[0,r],[0,-r],[r*.707,r*.707],[-r*.707,r*.707],[r*.707,-r*.707],[-r*.707,-r*.707]]) {
      if (!findRoom(x + u, y + v)) return false;
    }
    if (passage.some((line) => distanceToSegment(x,y,line) < r + THICKNESS.partition*.5)) return false;
    return !blockers.some(({ box: [x0,y0,,x1,y1] }) => x > x0-r && x < x1+r && y > y0-r && y < y1+r);
  }

  function walkBy(dx, dy) {
    const nx = walker.x + dx, ny = walker.y + dy;
    if (!allowed(nx, ny)) return;
    const past = findRoom(walker.x, walker.y), next = findRoom(nx, ny);
    if (past?.id !== next?.id) {
      const doorway = g.portals.find((p) => ((p.a === next.id && p.b === past.id) || (p.a === past.id && p.b === next.id))
        && distanceToSegment(nx, ny, p.segment) < .10 && p.segment.every((point) => len(sub([nx, ny], point)) > .22));
      if (!doorway || (isHatch(doorway) && doors[0].progress < .92)) return;
    }
    if (doors[0].progress < .92 && distanceToSegment(nx, ny, hatch.segment) < .29) return;
    walker.x = nx;
    walker.y = ny;
  }

  function canSee(a) {
    const start = [walker.x, walker.y];
    const end = a.point.slice(0, 2);
    for (let u = .15; u < .90; u += .15) {
      const room = findRoom(...lerp(start, end, u));
      if (!room || room.id !== a.room) return false;
    }
    return true;
  }

  function target(camera, room) {
    if (!room) return null;
    let best = -Infinity, choice = null;
    for (const a of g.interactions) {
      if (a.room !== room.id) continue;
      const delta = sub(fitted(a.point),camera.eye);
      const distance = len(delta);
      const facing = dot(unit(delta), camera.forward);
      const score = facing - .08 * distance;
      if (distance <= (a.radius ?? 1.55) && facing >= .4 && score > best && canSee(a)) {
        best = score;
        choice = a;
      }
    }
    return choice;
  }

  function interlock(id) {
    if (['crane','nav'].includes(id) && state.bus === 'AUX') return 'Unavailable on the auxiliary bus.';
    if (id === 'crane' && state.clamp === 'LOCKED') return 'Release the cargo clamp before moving the carriage.';
    if (id === 'cargo_clamp' && state.crane !== 'PARKED') return 'Park the carriage before setting the cargo clamp.';
    if (id === 'breaker' && state.bus === 'MAIN' && state.crane !== 'PARKED') return 'Park the carriage before transferring the bus.';
    if (id === 'inner_hatch' && state.inner === 'OPEN' && distanceToSegment(walker.x,walker.y,hatch.segment) < .32) return 'Step clear of the pressure door.';
    if (id === 'inner_hatch' && (state.pressure !== 'CABIN' || state.outer !== 'CLOSED')) return 'Equalize to cabin pressure and close the collar first.';
    if (id === 'cycle_airlock' && (state.inner !== 'CLOSED' || state.outer !== 'CLOSED')) return 'Close both hatches before equalizing.';
    if (id === 'cycle_airlock' && doors.some((d) => d.progress > .03)) return 'Wait for both hatches to finish closing.';
    if (id === 'outer_hatch' && (state.pressure !== 'VACUUM' || state.inner !== 'CLOSED')) return 'Seal the inner hatch and cycle to vacuum first.';
    return '';
  }

  function operate() {
    if (mode === 'helm') {
      const pages = controls.actions.pilot.cycle;
      state.pilot = pages[(pages.indexOf(state.pilot) + 1) % pages.length];
      return;
    }
    if (!selected || mode !== 'walk') return;
    const id = selected.action;
    if (id === 'pilot') { setMode('helm'); return; }
    const a = controls.actions[id];
    const reason = interlock(id);
    if (!reason) {
      const index = a.cycle.indexOf(state[a.state]);
      state[a.state] = a.cycle[(index + 1) % a.cycle.length];
      if (id === 'shutters') refreshShutterButton();
    }
    recent = reason || `${a.label} · ${state[a.state]}`;
    $('message').textContent = recent;
  }

  function renderPlan(room) {
    const [w,h] = [plan.canvas.width, plan.canvas.height];
    const onDeck = (x,y) => fitted([x,y,0]);
    const points = g.rooms.flatMap((r) => r.outline.map((p) => onDeck(...p)));
    const bounds = [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])),
      Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))];
    const scale = Math.min((w-20)/(bounds[2]-bounds[0]), (h-14)/(bounds[3]-bounds[1]));
    const map = (x,y) => {
      const [u,v] = onDeck(x,y);
      return [w/2+(u-(bounds[0]+bounds[2])/2)*scale,h/2+(v-(bounds[1]+bounds[3])/2)*scale];
    };
    plan.fillStyle = '#1c2929';
    plan.fillRect(0,0,w,h);
    for (const r of g.rooms) {
      plan.beginPath();
      r.outline.forEach((p, i) => i ? plan.lineTo(...map(...p)) : plan.moveTo(...map(...p)));
      plan.closePath();
      plan.fillStyle = r.id === room?.id ? '#527572' : '#2e4545';
      plan.fill();
      plan.strokeStyle = '#6d8885';
      plan.stroke();
    }
    plan.strokeStyle = '#75b9c1';
    for (const p of windows) {
      plan.beginPath();
      plan.moveTo(...map(...p.segment[0]));
      plan.lineTo(...map(...p.segment[1]));
      plan.stroke();
    }
    plan.strokeStyle = '#d8b379';
    for (const p of g.portals) {
      plan.strokeStyle = isHatch(p) && state.inner === 'CLOSED' ? '#c98355' : '#d8b379';
      plan.beginPath();
      plan.moveTo(...map(...p.segment[0]));
      plan.lineTo(...map(...p.segment[1]));
      plan.stroke();
    }
    const [u,v] = map(walker.x, walker.y);
    plan.fillStyle = '#ffca72';
    plan.fillRect(u-2,v-2,4,4);
    plan.strokeStyle = '#ffca72';
    plan.beginPath();
    plan.moveTo(u,v);
    const head = map(walker.x + Math.cos(walker.yaw)*1.1, walker.y + Math.sin(walker.yaw)*1.1);
    plan.lineTo(...head);
    plan.stroke();
    plan.fillStyle = '#c2cfc2';
    plan.font = '9px monospace';
    plan.fillText('FWD →',w-36,11);
  }

  function look(dx, dy) {
    if (mode === 'helm') {
      helmView.yaw = m(helmView.yaw + dx,-1.15,1.15);
      helmView.pitch = m(helmView.pitch + dy,-.61,.41);
      return;
    }
    const c = mode === 'walk' ? walker : orrery;
    c.yaw += dx;
    c.pitch = m(c.pitch + dy, mode === 'walk' ? -1.24 : -.9, 1.24);
  }

  function setMode(view) {
    mode = view;
    selected = null;
    $('crosshair').hidden = view !== 'walk';
    $('walk').setAttribute('aria-pressed', String(view === 'walk'));
    $('orbit').setAttribute('aria-pressed', String(view === 'orbit'));
    $('helm').setAttribute('aria-pressed', String(view === 'helm'));
    refreshShutterButton();
    $('controls').textContent = view === 'walk'
      ? 'WASD to walk · Arrow keys or drag to look · E to use a module'
      : view === 'orbit' ? 'Drag or use arrows to orbit · Scroll to zoom' : 'Drag or use arrows to look · E to cycle instrument pages';
    lastHint = '';
    $('hint').textContent = '';
  }

  function refreshShutterButton() {
    const button = $('shutters');
    button.hidden = mode !== 'helm';
    button.textContent = state.shutters === 'OPEN' ? 'Raise shutters' : 'Lower shutters';
  }

  addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (e.target instanceof HTMLButtonElement && (key === ' ' || key === 'enter')) return;
    if (!['w','a','s','d','arrowleft','arrowright','arrowup','arrowdown','e'].includes(key)) return;
    e.preventDefault();
    if (key === 'e' && !e.repeat) operate();
    keys.add(key);
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());
  let pointer = null;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
    pointer = [e.clientX,e.clientY];
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointer) return;
    look((e.clientX-pointer[0])*.007, (pointer[1]-e.clientY)*.007);
    pointer = [e.clientX,e.clientY];
  });
  for (const event of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(event, () => { pointer = null; });
  canvas.addEventListener('wheel', (e) => {
    if (mode !== 'orbit') return;
    e.preventDefault();
    orrery.distance = m(orrery.distance + e.deltaY * .012, 9, 28);
  }, { passive:false });
  $('walk').addEventListener('click', () => setMode('walk'));
  $('orbit').addEventListener('click', () => setMode('orbit'));
  $('helm').addEventListener('click', () => setMode('helm'));
  $('shutters').addEventListener('click', () => {
    state.shutters = state.shutters === 'OPEN' ? 'CLOSED' : 'OPEN';
    refreshShutterButton();
  });
  $('use').addEventListener('click', operate);
  for (const button of document.querySelectorAll('[data-held]')) {
    const key = button.dataset.held;
    button.addEventListener('pointerdown', (e) => { button.setPointerCapture(e.pointerId); keys.add(key); });
    for (const event of ['pointerup','pointercancel','lostpointercapture']) button.addEventListener(event, () => keys.delete(key));
  }

  function paint(now) {
    const dt = last < 0 ? 0 : Math.min(.036,(now-last)/1000);
    last = now;
    const yes = (k) => Number(keys.has(k));
    look((yes('arrowright')-yes('arrowleft')) * 1.65 * dt,(yes('arrowup')-yes('arrowdown')) * 1.35 * dt);
    if (mode === 'walk') {
      const speed = 2.2 * dt, x = Math.cos(walker.yaw), y = Math.sin(walker.yaw);
      const front = yes('w')-yes('s'), side = yes('d')-yes('a');
      const gain = speed / Math.max(1,Math.hypot(front,side));
      const dx = (x*front-y*side)*gain, dy = (y*front+x*side)*gain;
      if (dx) walkBy(dx,0);
      if (dy) walkBy(0,dy);
    }
    const room = findRoom(walker.x,walker.y);
    for (const d of doors) {
      d.progress += ((state[d.key] === 'OPEN' ? 1 : 0)-d.progress)*Math.min(1,dt*7.5);
      for (const part of d.parts) part.offset = part.travel.map((n) => n*d.progress);
    }
    collarDoor.turn = -1.60 * doors[1].progress;
    const movingDoors = [...doors[0].parts,collarDoor];
    if (doors[0].progress < .012 && state.inner === 'CLOSED') movingDoors.push(gaskets);
    shutterProgress = m(shutterProgress + dt*1.45*(state.shutters === 'CLOSED' ? 1 : -1),0,1);
    const shutters = [rollerCassettes];
    if (shutterProgress > 0) {
      for (const slats of louvers) {
        slats.offset = [0,0, -(1-shutterProgress)*slats.height];
        shutters.push(slats);
      }
    }
    if (mode === 'orbit') {
      const { yaw,pitch,distance,target } = orrery;
      const eye = [target[0]+distance*Math.cos(yaw)*Math.cos(pitch),target[1]+distance*Math.sin(yaw)*Math.cos(pitch),target[2]+distance*Math.sin(pitch)];
      gl.frame(cameraAt(eye,yaw+Math.PI,-pitch),[hull,aboard,...movingDoors,...shutters],1.14,[1,.98,.93]);
      $('position').textContent = 'Exterior inspection';
      $('message').textContent = 'Salvage jaw · service spine · twin drive nacelles';
    } else {
      const z = (room?.floor ?? 0) + 1.58;
      const camera = mode === 'helm'
        ? cameraAt(fitted(g.landmarks.pilotEye),helmView.yaw,helmView.pitch)
        : cameraAt(fitted([walker.x,walker.y,z]),walker.yaw,walker.pitch);
      selected = mode === 'walk' ? target(camera,room) : null;
      const light = { WORK: 1.23, WATCH: .98, NIGHT: .58 }[state.lighting] * (state.bus === 'AUX' ? .8 : 1);
      const tint = state.lighting === 'NIGHT' ? [1,.77,.61] : [1,.98,.93];
      const travel = g.landmarks.gantryTravel;
      craneOffset += (({ PARKED:travel.from, INBOARD:travel.to * .45, OUTBOARD:travel.to }[state.crane])-craneOffset)*Math.min(1,dt*4);
      cranes.offset[travel.axis === 'x' ? 0 : 1] = craneOffset;
      jaws.offset[1] = state.clamp === 'RELEASED' ? -.15 : 0;
      const entries = [hull,aboard,cranes,jaws,...movingDoors,...shutters,...panelMeshes.map(([key, modes]) => modes[state[key]])];
      for (const a of g.interactions) entries.push(lamps[a.id][interlock(a.action) ? 1 : 0]);
      gl.frame(camera,entries,light,tint);
      const title = mode === 'helm' ? 'Flight blister · seated' : room?.name || 'Aboard Latchwing';
      const status = mode === 'helm' ? {
        TRIM: `TRIM · Gear down · Service bus ${state.bus.toLowerCase()}`,
        APPROACH: `APPROACH · Collar ${state.outer.toLowerCase()} · Gantry ${state.crane.toLowerCase()}`,
        DIAGNOSTIC: `DIAGNOSTIC · Coolant ${state.coolant.toLowerCase()} · Recycler ${state.life.toLowerCase()} · ${g.landmarks.mounts.filter((m) => m.weaponRated && !m.installed).length} spare mounts`
      }[state.pilot] : recent;
      if ($('position').textContent !== title) $('position').textContent = title;
      if ($('message').textContent !== status) $('message').textContent = status;
      const a = selected && controls.actions[selected.action];
      const hint = a ? `E · ${selected.label || a.label} · ${state[a.state]}` : '';
      if (hint !== lastHint) $('hint').textContent = lastHint = hint;
    }
    if ((room?.id !== currentRoom || now - lastPlanAt > 90) && mode === 'walk') {
      currentRoom = room?.id;
      renderPlan(room);
      lastPlanAt = now;
    }
    requestAnimationFrame(paint);
  }

  $('message').textContent = recent;
  // Read-only values for preview acceptance checks and screenshots.
  window.latchwing = () => ({ mode, room: findRoom(walker.x, walker.y)?.id, x: walker.x, y: walker.y, yaw: walker.yaw, target: selected?.action, shutterProgress, mapHeading: [Math.cos(walker.yaw), Math.sin(walker.yaw)], state: { ...state } });
  requestAnimationFrame(paint);
}

main().catch((error) => {
  $('position').textContent = 'Preview could not open';
  $('message').textContent = error.message;
  console.error(error);
});
