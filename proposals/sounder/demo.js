// Standalone ship proposal viewer. Loads only the files in this folder.
import { THICKNESS, chamberFaces, deckThresholds, exteriorFaces, fitCanopy, flatShutter, hatchLeaves, partFaces, pressureSeals, rollerShutter } from '../glassjack/structure.js';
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
  const response = await fetch(name);
  if (!response.ok) throw new Error(`Could not load ${name}`);
  return response.json();
}

const VERTEX = `
attribute vec3 aPosition;
attribute vec2 aUV;
attribute float aShade;
uniform vec3 uEye,uRight,uUp,uForward,uOffset,uPivot;
uniform vec2 uTurn;
uniform vec4 uCanopy;
uniform float uRoofTaper;

varying vec2 uv;
varying float shade;
varying vec2 clipPosition;
void main() {
  vec3 q = aPosition - uPivot;
  vec2 xy = vec2(q.x*uTurn.x - q.y*uTurn.y, q.x*uTurn.y + q.y*uTurn.x);
  vec3 world = vec3(xy,q.z) + uPivot + uOffset;
  float canopy = clamp((world.x-uCanopy.x)/(uCanopy.y-uCanopy.x),0.0,1.0);
  world.x += canopy*(uCanopy.z-uCanopy.w*world.z);
  world.y *= 1.0-canopy*uRoofTaper*clamp((world.z-1.05)/1.9,0.0,1.0);
  vec3 p = world - uEye;
  float z = dot(p,uForward);
  gl_Position = vec4(dot(p,uRight)*0.81,dot(p,uUp)*1.44,1.0008*z-0.13,z);
  uv = aUV;
  shade = aShade;
  clipPosition = world.xz;
}`;
const FRAGMENT = `
precision mediump float;
varying vec2 uv;
varying float shade;
varying vec2 clipPosition;
uniform sampler2D uTexture;
uniform float uLight,uGlow,uAlpha,uCut,uLimit;
uniform vec3 uTint;
void main() {
  if (clipPosition.y < uCut || clipPosition.x > uLimit) discard;
  vec4 texel = texture2D(uTexture,uv);
  if (texel.a < 0.01) discard;
  vec3 c = texel.rgb;
  if (uAlpha < 0.40) c = mix(c,vec3(0.29,0.53,0.61),0.35);
  gl_FragColor = vec4(c * mix(shade*uLight,1.0,uGlow) * uTint,uAlpha*texel.a);
}`;

function makeSky() {
  const ctx = $('sky').getContext('2d');
  const gradient = ctx.createLinearGradient(0,0,320,180);
  gradient.addColorStop(0,'#12222a');
  gradient.addColorStop(1,'#070e17');
  let seed = 2209;
  const next = () => ((seed = (Math.imul(1664525,seed)+1013904223) >>> 0)/2**32);
  const stars = Array.from({ length:1300 }, () => {
    const roll = next()*Math.PI*2, z = next()*2-1, rho = Math.sqrt(1-z*z);
    return { p:[rho*Math.cos(roll),rho*Math.sin(roll),z], tone:Math.floor(next()**2.3*5) };
  });
  const tones = ['#293b56','#4c627c','#768ba9','#a9bad0','#ecdab6'];
  const planet = unit([.84,.44,-.26]);
  const moon = unit([.72,-.59,.37]);
  const project = (p,c) => {
    const depth = dot(p,c.forward);
    if (depth < .075) return null;
    return [160+129.6*dot(p,c.right)/depth,90-129.6*dot(p,c.up)/depth,depth];
  };

  function disk(camera, direction, scale, palette) {
    const loc = project(direction,camera);
    if (!loc) return;
    const [rawX,rawY,depth] = loc, r = Math.min(150,Math.round(scale/depth));
    const x = Math.round(rawX), y = Math.round(rawY);
    if (x+r<0 || x-r>320 || y+r<0 || y-r>180) return;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x,y,r,0,2*Math.PI);
    ctx.clip();
    for (let i = -r; i < r; i += 2) {
      const latitude = i/r;
      const width = 2*Math.sqrt(r*r-i*i);
      const colour = Math.min(palette.length-1,Math.max(0,Math.floor((.5+.33*Math.cos(latitude*21)+.14*Math.sin(latitude*52))*palette.length)));
      ctx.fillStyle = palette[colour];
      ctx.fillRect(x-width/2-1,y+i,width+2,3);
    }
    const shade = ctx.createLinearGradient(x-r,y-r,x+r,y+r);
    shade.addColorStop(.12,'#b6d8f226');
    shade.addColorStop(.48,'#0000');
    shade.addColorStop(.86,'#030914dd');
    ctx.fillStyle = shade;
    ctx.fillRect(x-r,y-r,r*2,r*2);
    ctx.restore();
  }

  return (camera) => {
    ctx.fillStyle = gradient;
    ctx.fillRect(0,0,320,180);
    for (const star of stars) {
      const xy = project(star.p,camera);
      if (!xy || xy[0]<0 || xy[0]>=320 || xy[1]<0 || xy[1]>=180) continue;
      ctx.fillStyle = tones[star.tone];
      ctx.fillRect(Math.floor(xy[0]),Math.floor(xy[1]),1,1);
    }
    disk(camera,planet,35,['#424b58','#675f62','#857569','#b9a389','#c9b99a']);
    disk(camera,moon,9,['#747f90','#8691a1','#909ba6','#a0abb6']);
  };
}

function renderer(materials, profile) {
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
  const {start=0,end=1,deck=0,rake=0,roofTaper=0} = profile || {};
  gl.uniform4fv(gl.getUniformLocation(program,'uCanopy'),[start,end,deck,rake]);
  gl.uniform1f(gl.getUniformLocation(program,'uRoofTaper'),roofTaper);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.viewport(0, 0, canvas.width, canvas.height);
  const loc = (s) => gl.getUniformLocation(program, 'u' + s);
  const un = Object.fromEntries(['Eye', 'Right', 'Up', 'Forward', 'Offset', 'Pivot', 'Turn', 'Light', 'Glow', 'Alpha', 'Cut', 'Limit', 'Tint'].map((s) => [s, loc(s)]));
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
    const batches = entries.flatMap(({ mesh, offset = [0,0,0], pivot = [0,0,0], turn = 0, cut = -50, limit = 50 }) => {
      const rotation = [Math.cos(turn), Math.sin(turn)];
      return mesh.map((b) => ({ ...b, offset, pivot, rotation, cut, limit }));
    });
    for (const transparent of [false, true]) {
      gl.depthMask(!transparent);
      for (const b of batches) {
        if ((tex.get(b.material).alpha < 1) !== transparent) continue;
        gl.uniform3fv(un.Offset, b.offset);
        gl.uniform3fv(un.Pivot, b.pivot);
        gl.uniform2fv(un.Turn, b.rotation);
        gl.uniform1f(un.Cut, b.cut);
        gl.uniform1f(un.Limit,b.limit);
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
  const drawSky = makeSky();
  const gl = renderer(materials,g.canopyProfile);
  const fitted = (p) => fitCanopy(p,g.canopyProfile);
  const state = { ...controls.initial };
  const spawn = { ...g.spawn };
  const walker = { ...spawn, pitch: spawn.pitch || 0 };
  const orbitDefault = { yaw:-.79,pitch:.63,distance:24,target:[0,0,.83] };
  const orrery = { ...orbitDefault };
  const mounts = g.landmarks.mounts.filter((p) => ['hardpoint','utility'].includes(p.kind));
  for (const mount of mounts) $('mount').add(new Option(mount.name || mount.id,mount.id));
  let selectedMount = null;
  const windows = g.windows || [];
  const outer = {
    room: 'airlock', outer: true, segment: g.landmarks.outerHatchSegment,
    outerSegment: g.landmarks.outerHatchOuterSegment,
    bottom: g.landmarks.outerHatchBottom ?? .12, top: g.landmarks.outerHatchHeight,
  };
  const openings = [...windows.map((p) => ({ ...p, window: true })), outer];
  const thresholds = deckThresholds(g.portals,outer);
  const helmView = { yaw:0,pitch:-.14 };
  const horizontal = { deck:g.deckWindows || [],overhead:g.overheadWindows || [] };
  const walkGuards = g.walkGuards || horizontal.deck;
  const roomEyes = Object.fromEntries(g.rooms.map((r) => {
    const center = r.outline.reduce((sum, [x,y]) => [sum[0]+x/r.outline.length,sum[1]+y/r.outline.length], [0,0]);
    return [r.id, [...center,r.floor+1.58]];
  }));
  roomEyes.cockpit = g.landmarks.pilotEye;
  const cabinFaces = (parts) => parts.flatMap((p) => partFaces(p.vertices
    ? { facing:roomEyes[p.room], ...p, depth:materials[p.material]?.alpha ? 0 : (p.depth ?? .024) }
    : p));
  const outerParts = new Set(g.landmarks.outerHatchExteriorParts);
  const hull = { mesh: gl.build(exteriorFaces(g.exterior.filter((p) => !outerParts.has(p.id)),g.rooms)) };
  const collarDoor = {
    mesh: gl.build(g.exterior.filter((p) => outerParts.has(p.id)).flatMap(partFaces)),
    pivot: g.landmarks.outerHatchHinge || [-7.10,.98,0],
    turn: 0,
  };
  const panels = {
    pilot_combiner: ['pilot', {FLIGHT:'sounder_combiner_amber',APPROACH:'sounder_combiner_teal',SYSTEMS:'combiner_systems'}],
    navigator_combiner: ['navigator',{ROUTE:'sounder_combiner_teal',SURVEY:'sounder_combiner_amber',CARGO:'combiner_systems'}],
    pilot_screen: ['pilot', {FLIGHT:'instrument_trim',APPROACH:'instrument_approach',SYSTEMS:'instruments_power_bus'}],
    navigator_screen: ['navigator', {ROUTE:'sounder_nav',SURVEY:'instruments_sensors',CARGO:'sounder_manifest'}],
    manifest_face: ['manifest', {CARGO:'sounder_manifest',MASS:'instrument_manifest',DELIVERY:'sounder_nav'}],
    hoist_status: ['hoist', {STOWED:'sounder_hoist',LOADING:'instruments_utility',INBOARD:'instrument_approach'}],
    bench_tester: ['bench', {CHECK:'sounder_workbench',DIAGNOSTIC:'instruments_diagnostics',CALIBRATE:'instruments_thermal'}],
    lock_cycle_screen: ['pressure', {CABIN:'instruments_lock',VACUUM:'instrument_diagnostic'}],
    lock_exit_status: ['outer', {CLOSED:'instruments_lock',OPEN:'instrument_approach'}],
    shutter_screen: ['shutters', {OPEN:'sounder_canopy',CLOSED:'instruments_diagnostics'}],
    clamp_screen: ['clamp', {LOCKED:'instruments_load',RELEASED:'sounder_manifest'}],
    coolant_meter: ['coolant', {PRIMARY:'instruments_thermal',BYPASS:'instrument_diagnostic'}],
    environment_display: ['life', {CREW:'instruments_air',ECO:'instrument_trim'}],
  };
  const fixtures = g.interior.filter((p) => !panels[p.id] && !p.motion);
  const stations = g.rooms.flatMap((room) => chamberFaces(room,g.portals,openings,thresholds,horizontal));
  const aboard = { mesh:gl.build([...stations,...thresholds.flatMap((t) => t.faces),...cabinFaces(fixtures)]) };
  const moving = Object.fromEntries(['hoist','clamp'].map((key) => [key,{
    mesh:gl.build(cabinFaces(g.interior.filter((part) => part.motion === key))),offset:[0,0,0],
  }]));
  const panelMeshes = g.interior.filter((p) => panels[p.id]).map((p) => {
    const [key, modes] = panels[p.id];
    return [key, Object.fromEntries(Object.entries(modes).map(([mode, material]) =>
      [mode, { mesh:gl.build(cabinFaces([{ ...p,material }])) }]))];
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
  const flatCovers = [horizontal.overhead,horizontal.deck].flatMap((panes,i) => panes.map((p) => {
    const cover = flatShutter(p,i === 0);
    return { mesh:gl.build(cover.moving),min:cover.min,max:cover.max,limit:cover.min };
  }));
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
  let mode = ({ hull:'orbit',walk:'walk',helm:'helm',nav:'nav' })[params.get('view')] || (params.has('room') ? 'walk' : 'helm');
  let selected = null;
  let recent = 'Move through the ship and try its systems.';
  let last = -1, currentRoom = '';
  let lastHint = '';
  let lastPlanAt = 0;
  const namedRoom = g.rooms.find((r) => r.id === params.get('room'));
  if (namedRoom && namedRoom.id !== spawn.room) {
    const center = namedRoom.outline.reduce((p, v) => p.map((x, i) => x + v[i] / namedRoom.outline.length), [0, 0]);
    const samples = [center, ...namedRoom.outline.flatMap((p) => [.25,.5,.75].map((u) => lerp(center,p,u)))];
    const spot = samples.find((p) => findRoom(...p)?.id === namedRoom.id && allowed(...p));
    if (spot) Object.assign(walker, { x: spot[0], y: spot[1] });
  }
  setMode(mode);

  function isHatch(p) { return p.seal === 'inner' || p.id === 'pressure_hatch'; }
  function findRoom(x, y) { return g.rooms.find((room) => contains(room.outline, x, y)); }

  function allowed(x, y) {
    const r = .22;
    for (const [u,v] of [[0,0],[r,0],[-r,0],[0,r],[0,-r],[r*.707,r*.707],[-r*.707,r*.707],[r*.707,-r*.707],[-r*.707,-r*.707]]) {
      const room = findRoom(x+u,y+v);
      if (!room || walkGuards.some((p) => p.room === room.id && contains(p.outline,x+u,y+v))) return false;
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
    if (['hoist','workbench'].includes(id) && state.bus === 'AUX') return 'Unavailable on auxiliary power.';
    if (id === 'hoist' && state.clamp === 'LOCKED') return 'Release the cargo clamps before moving the gantry.';
    if (id === 'hoist' && len(sub(moving.clamp.offset,g.landmarks.clampTravel)) > .05) return 'Wait for the clamps to finish releasing.';
    const gantryParked = state.hoist === 'STOWED' && len(sub(moving.hoist.offset,g.landmarks.hoistTravel.STOWED)) < .06;
    if (id === 'cargo_clamp' && !gantryParked) return 'Stow the gantry before changing the clamps.';
    if (id === 'breaker' && state.bus === 'MAIN' && !gantryParked) return 'Stow the gantry before transferring power.';
    if (id === 'inner_hatch' && state.inner === 'OPEN' && distanceToSegment(walker.x,walker.y,hatch.segment) < .32) return 'Step clear of the pressure door.';
    if (id === 'inner_hatch' && (state.pressure !== 'CABIN' || state.outer !== 'CLOSED')) return 'Equalize to cabin pressure and close the collar first.';
    if (id === 'cycle_airlock' && (state.inner !== 'CLOSED' || state.outer !== 'CLOSED')) return 'Close both hatches before equalizing.';
    if (id === 'cycle_airlock' && doors.some((d) => d.progress > .03)) return 'Wait for both hatches to finish closing.';
    if (id === 'outer_hatch' && (state.pressure !== 'VACUUM' || state.inner !== 'CLOSED')) return 'Seal the inner hatch and cycle to vacuum first.';
    return '';
  }

  function seated() { return mode === 'helm' || mode === 'nav'; }

  function operate() {
    if (seated()) {
      const key = mode === 'nav' ? 'navigator' : 'pilot';
      const pages = controls.actions[key].cycle;
      state[key] = pages[(pages.indexOf(state[key]) + 1) % pages.length];
      return;
    }
    if (!selected || mode !== 'walk') return;
    const id = selected.action;
    if (id === 'pilot' || id === 'navigator') {
      setMode(id === 'pilot' ? 'helm' : 'nav');
      return;
    }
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
    const points = g.rooms.flatMap((r) => r.outline.map(([x,y]) => fitted([x,y,r.floor])));
    const bounds = [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])),
      Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))];
    const scale = Math.min((w-20)/(bounds[2]-bounds[0]), (h-14)/(bounds[3]-bounds[1]));
    const map = (x,y) => {
      const [u,v] = fitted([x,y,0]);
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
    plan.fillStyle = '#305d78';
    for (const p of horizontal.deck) {
      plan.beginPath();
      p.outline.forEach((point,i) => i ? plan.lineTo(...map(...point)) : plan.moveTo(...map(...point)));
      plan.closePath();
      plan.fill();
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
    const marker = seated()
      ? { point: (mode === 'nav' ? g.landmarks.navigatorEye : g.landmarks.pilotEye), yaw:helmView.yaw }
      : { point:[walker.x,walker.y,0], yaw:walker.yaw };
    const [x,y] = marker.point;
    const [u,v] = map(x,y);
    plan.fillStyle = '#ffca72';
    plan.fillRect(u-2,v-2,4,4);
    plan.strokeStyle = '#ffca72';
    plan.beginPath();
    plan.moveTo(u,v);
    const head = map(x + Math.cos(marker.yaw)*1.7,y + Math.sin(marker.yaw)*1.7);
    plan.lineTo(...head);
    plan.stroke();
    plan.fillStyle = '#c2cfc2';
    plan.font = '9px monospace';
    plan.fillText('FWD →',w-36,11);
  }

  function look(dx, dy) {
    if (seated()) {
      helmView.yaw = m(helmView.yaw + dx,-2.95,2.95);
      helmView.pitch = m(helmView.pitch + dy,-1.44,1.44);
      return;
    }
    const c = mode === 'walk' ? walker : orrery;
    c.yaw += dx;
    c.pitch = m(c.pitch + dy, mode === 'walk' ? -1.24 : -.9, 1.24);
  }

  function setMode(view) {
    if (mode !== view && (view === 'helm' || view === 'nav')) Object.assign(helmView,{yaw:0,pitch:-.14});
    mode = view;
    selected = null;
    $('crosshair').hidden = view !== 'walk';
    $('mount-marker').hidden = view !== 'orbit' || !selectedMount;
    $('walk').setAttribute('aria-pressed', String(view === 'walk'));
    $('orbit').setAttribute('aria-pressed', String(view === 'orbit'));
    $('helm').setAttribute('aria-pressed', String(view === 'helm'));
    $('nav').setAttribute('aria-pressed', String(view === 'nav'));
    refreshShutterButton();
    $('seat-controls').hidden = !seated();
    $('walk-controls').hidden = view !== 'walk';
    $('orbit-controls').hidden = view !== 'orbit';
    $('controls').textContent = view === 'walk'
      ? 'WASD to walk · Arrow keys or drag to look · E to use a module'
      : view === 'orbit' ? 'Drag or use arrows to orbit · Scroll to zoom' : 'Drag or use arrows to look · E to cycle instrument pages';
    lastHint = '';
    $('hint').textContent = '';
  }

  function refreshShutterButton() {
    const button = $('shutters');
    button.setAttribute('aria-pressed',String(state.shutters === 'CLOSED'));
    button.textContent = state.shutters === 'OPEN' ? 'Close shutters' : 'Open shutters';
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
    orrery.distance = m(orrery.distance + e.deltaY * .012,selectedMount ? 4.5 : 12,48);
  }, { passive:false });
  $('walk').addEventListener('click', () => setMode('walk'));
  $('orbit').addEventListener('click', () => setMode('orbit'));
  $('helm').addEventListener('click', () => setMode('helm'));
  $('nav').addEventListener('click', () => setMode('nav'));
  $('shutters').addEventListener('click', () => {
    state.shutters = state.shutters === 'OPEN' ? 'CLOSED' : 'OPEN';
    refreshShutterButton();
  });
  $('use').addEventListener('click',operate);
  $('page').addEventListener('click',operate);
  for (const button of document.querySelectorAll('[data-pitch]')) {
    button.addEventListener('click',() => {
      helmView.pitch = Number(button.dataset.pitch);
      helmView.yaw = Number(button.dataset.yaw || 0);
    });
  }
  $('mount').addEventListener('change',(event) => {
    selectedMount = mounts.find((p) => p.id === event.target.value) || null;
    Object.assign(orrery,orbitDefault);
    $('mount-marker').hidden = !selectedMount;
    if (!selectedMount) return;
    const [x,y,z] = selectedMount.point;
    orrery.target = fitted(selectedMount.point);
    orrery.distance = 9.4;
    orrery.yaw = Math.atan2(y,x*.32);
    orrery.pitch = z > 1.65 ? .58 : z < .28 ? -.43 : .24;
  });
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
    for (const panel of flatCovers) {
      if (shutterProgress <= 0) continue;
      panel.limit = panel.min+(panel.max-panel.min)*shutterProgress;
      shutters.push(panel);
    }
    const cockpitPanels = panelMeshes.map(([key,options]) => options[state[key]]);
    const destinations = {
      hoist:g.landmarks.hoistTravel?.[state.hoist] || [0,0,0],
      clamp:state.clamp === 'RELEASED' ? (g.landmarks.clampTravel || [0,0,0]) : [0,0,0],
    };
    const equipment = Object.entries(moving).map(([key,part]) => {
      part.offset = lerp(part.offset,destinations[key],Math.min(1,dt*3.4));
      return part;
    });
    if (mode === 'orbit') {
      const { yaw,pitch,distance,target } = orrery;
      const eye = [target[0]+distance*Math.cos(yaw)*Math.cos(pitch),target[1]+distance*Math.sin(yaw)*Math.cos(pitch),target[2]+distance*Math.sin(pitch)];
      const camera = cameraAt(eye,yaw+Math.PI,-pitch);
      drawSky(camera);
      gl.frame(camera,[hull,aboard,...movingDoors,...shutters,...cockpitPanels,...equipment],1.17,[1,1,1.03]);
      const title = selectedMount?.name || (selectedMount ? selectedMount.id : 'Exterior inspection');
      const summary = selectedMount?.description || (selectedMount
        ? [selectedMount.kind === 'hardpoint' ? 'Armored hardpoint cradle' : 'Utility attachment',selectedMount.serviceRoom && ('Service access · '+selectedMount.serviceRoom)].filter(Boolean).join(' · ')
        : 'Four capped hardpoints · Two utility mounts');
      if ($('position').textContent !== title) $('position').textContent = title;
      if ($('message').textContent !== summary) $('message').textContent = summary;
    } else {
      const z = (room?.floor ?? 0) + 1.58;
      const eye = mode === 'nav' ? g.landmarks.navigatorEye : g.landmarks.pilotEye;
      const camera = seated()
        ? cameraAt(fitted(eye),helmView.yaw,helmView.pitch)
        : cameraAt(fitted([walker.x,walker.y,z]),walker.yaw,walker.pitch);
      selected = mode === 'walk' ? target(camera,room) : null;
      const light = { WORK: 1.23, WATCH: .98, NIGHT: .58 }[state.lighting] * (state.bus === 'AUX' ? .8 : 1);
      const tint = state.lighting === 'NIGHT' ? [1,.77,.61]
        : ['galley','berth'].includes(room?.id) && !seated() ? [1,.95,.83] : [1,.99,.95];
      const entries = [hull,aboard,...movingDoors,...shutters,...cockpitPanels,...equipment];
      for (const a of g.interactions) entries.push(lamps[a.id][interlock(a.action) ? 1 : 0]);
      drawSky(camera);
      gl.frame(camera,entries,light,tint);
      const title = seated() ? (mode === 'nav' ? 'Navigator station' : 'Pilot station') : room?.name || 'Aboard Sounder';
      const status = mode === 'helm' ? {
        FLIGHT:`FLIGHT · Gear down · Bridge shutters ${state.shutters.toLowerCase()}`,
        APPROACH:`APPROACH · Medium pad · Collar ${state.outer.toLowerCase()}`,
        SYSTEMS:`SYSTEMS · ${state.bus} bus · Coolant ${state.coolant.toLowerCase()}`,
      }[state.pilot] : mode === 'nav' ? {
        ROUTE:'ROUTE · Departure check · Approach chart',
        SURVEY:'SURVEY · Active scanner and surface bearings',
        CARGO:`CARGO · Clamps ${state.clamp.toLowerCase()} · Gantry ${state.hoist.toLowerCase()}`,
      }[state.navigator] : recent;
      if ($('position').textContent !== title) $('position').textContent = title;
      if ($('message').textContent !== status) $('message').textContent = status;
      const a = selected && controls.actions[selected.action];
      const hint = a ? `E · ${selected.label || a.label} · ${state[a.state]}` : '';
      if (hint !== lastHint) $('hint').textContent = lastHint = hint;
    }
    if (room?.id !== currentRoom || now - lastPlanAt > 90) {
      currentRoom = room?.id;
      renderPlan(seated() ? g.rooms.find((r) => r.id === 'cockpit') : room);
      lastPlanAt = now;
    }
    requestAnimationFrame(paint);
  }

  $('message').textContent = recent;
  // Read-only values for preview acceptance checks and screenshots.
  window.sounder = () => ({ mode, helmPitch:helmView.pitch,helmYaw:helmView.yaw,mount:selectedMount?.id, room: findRoom(walker.x, walker.y)?.id, x: walker.x, y: walker.y, yaw: walker.yaw, target: selected?.action, shutterProgress, mapHeading: [Math.cos(walker.yaw), Math.sin(walker.yaw)], state: { ...state } });
  requestAnimationFrame(paint);
}

main().catch((error) => {
  $('position').textContent = 'Preview could not open';
  $('message').textContent = error.message;
  console.error(error);
});
