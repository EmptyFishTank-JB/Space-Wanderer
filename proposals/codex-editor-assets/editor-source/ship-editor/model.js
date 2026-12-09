// The editor keeps its source proposal and the draft transforms separate.
// Baking produces native, world-space proposal geometry without mutating either.
import { starterMaterials } from './surfaces.js';
import { beetleArmMesh, beetleCanopy, beetlePayloadMesh, roverMesh, roverWheelMesh } from '../src/flight/models.js';
import { beetleWheels } from '../src/flight/beetle-suspension.js';

const FORMAT = 'space-wanderer-editor';
const VERSION = 1;
const EPS = 1e-5;
const kinds = ['exterior','interior','rooms','portals','windows','interactions','ladders'];
const xyz = (value, fallback) => fallback.map((component,i) => asNumber(value?.[i],component));
const asNumber = (value, fallback) => value === null || value === '' || !Number.isFinite(Number(value)) ? fallback : Number(value);
const clone = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const center = (points) => points.reduce((out,p) => out.map((v,i) => v + (p[i] ?? 0)/points.length),[0,0,0]);
const midpoint = (a,b) => a.map((v,i) => (v+b[i])/2);
const clamp = (n, a, b) => Math.min(Math.max(n,a),b);
const len = (a) => Math.hypot(...a);
const sub = (a,b) => a.map((v,i) => v-b[i]);
const plus = (a,b) => a.map((v,i) => v+b[i]);
const scaled = (a,s) => a.map((v) => v*s);
const dot = (a,b) => a.reduce((sum,v,i) => sum+v*b[i],0);
const cross2 = (a,b) => a[0]*b[1]-a[1]*b[0];
const pair = (a) => [a[0],a[1]];
const near = (a,b,tolerance = EPS) => len(sub(a,b)) < tolerance;
const round = (n) => Number(n.toFixed(7));
const rounded = (a) => a.map(round);
const xy = (p,z=0) => [p[0],p[1],z];
const list = (a) => Array.isArray(a) ? a : [];
const slug = (name) => String(name || 'item').toLowerCase().trim().replace(/[^a-z0-9_-]+/g,'-').replace(/^-+|-+$/g,'') || 'item';
const unique = (id, used) => {
  let out = id;
  for (let i = 2; used.has(out); i++) out = id+'-'+i;
  return out;
};
export const refKey = ({kind,id}) => kind+':'+id;

const palette = starterMaterials;
let tireMesh;

function wheelPanels(box, side) {
  tireMesh ??= roverWheelMesh();
  const middle = midpoint(box.slice(0, 3), box.slice(3));
  const [length, width, height] = sub(box.slice(3), box.slice(0, 3));
  const radiusScale = Math.min(length, height) / 1.28;
  return tireMesh.map(({ pts, tag }) => ({
    tag,
    vertices: pts.map(([x, y, z]) => [
      middle[0] + x * radiusScale,
      middle[1] + side * (y - .04) * width / .62,
      middle[2] + z * radiusScale,
    ]),
  }));
}

function roverPanels(mesh, box, scale, z, paint) {
  const middle = midpoint(box.slice(0, 3), box.slice(3));
  return mesh.map(({ pts, c, kind, tag, roverLamp }) => {
    const material = tag === 'roverScreen' ? 'cyan' : tag === 'roverUpholstery' ? 'rubber'
      : kind === 'glass' ? 'glass' : kind === 'lamp' ? 'light'
      : c[0] === 183 ? paint : c[0] >= 140 ? 'steel' : 'graphite';
    return { material, roverLamp, vertices: pts.map((point) => plus(middle, plus(scaled(point, scale), [0, 0, z]))) };
  });
}

function canopyPanels(box, scale, travel) {
  const mesh = roverMesh('survey', 'beetle').filter((face) => face.tag === 'beetleCanopy')
    .map((face) => ({ ...face, pts: face.pts.map((point) =>
      applyRotation(sub(point, beetleCanopy.hinge), [0, -beetleCanopy.openDegrees * travel, 0])) }));
  return roverPanels(mesh, box, scale, 0, 'graphite');
}

function actionPack(value) {
  if (value?.actions) return clone(value);
  return {format:'space-wanderer-actions',version:1,state:{},actions:clone(value || {})};
}

export function createProject(name = 'Untitled ship') {
  const title = String(name || 'Untitled ship').trim() || 'Untitled ship';
  return {
    format:FORMAT,version:VERSION,
    geometry:{
      schema:1,
      ship:{id:slug(title),name:title,role:'',manufacturer:'',sizeClass:'small',units:'meters',axes:{x:'fore',y:'starboard',z:'up'}},
      ...Object.fromEntries(kinds.map((kind) => [kind,[]])),
      landmarks:{mounts:[]},spawn:null,
    },
    materials:clone(palette), actions:actionPack(), nodes:[],links:[],transforms:{},surfaces:{},
  };
}

export function importProject(input) {
  const source = typeof input === 'string' ? JSON.parse(input) : input;
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw Error('Select a proposal or an editor project.');
  if (source.format === FORMAT && source.version !== VERSION) throw Error('This editor project version is unsupported.');
  const geometry = source.geometry || source;
  if (!geometry.ship && !kinds.some((kind) => Array.isArray(geometry[kind]))) throw Error('This file has no ship geometry.');
  const project = createProject(geometry.ship?.name);
  project.geometry = { ...project.geometry,...clone(geometry),ship:{...project.geometry.ship,...clone(geometry.ship)} };
  for (const kind of kinds) project.geometry[kind] = list(project.geometry[kind]);
  const materials = source.materials?.materials || source.materials;
  if (materials && typeof materials === 'object') project.materials = {...clone(palette),...clone(materials)};
  project.actions = actionPack(source.actions);
  project.nodes = clone(list(source.nodes));
  project.links = clone(list(source.links));
  project.transforms = clone(source.transforms || {});
  project.surfaces = clone(source.surfaces || {});
  if (geometry === source) {
    for (const k of ['format','version','materials','actions','nodes','links','surfaces','transforms']) delete project.geometry[k];
  }
  return project;
}

export function items(project, kind) {
  if (kind === 'nodes' || kind === 'links') return project[kind];
  return project.geometry[kind] || [];
}

export function item(project, ref) {
  return ref ? items(project,ref.kind).find((v) => v.id === ref.id) || null : null;
}

function roomRecord(project,id) { return item(project,{kind:'rooms',id}); }
function recordPosition(project,kind,value) {
  if (Array.isArray(value.box)) return midpoint(value.box.slice(0,3),value.box.slice(3));
  if (Array.isArray(value.vertices)) return center(value.vertices);
  if (Array.isArray(value.outline)) return xy(center(value.outline),(value.floor + value.ceiling)/2);
  if (Array.isArray(value.segment)) {
    const z = kind === 'windows' ? (value.top + value.bottom)/2
      : (roomRecord(project,value.a)?.floor || 0) + value.height/2;
    return xy(midpoint(...value.segment),z);
  }
  return xyz(value.point || value.position || [value.x,value.y,0],[0,0,0]);
}

function ownPose(project,ref,data = item(project,ref)) {
  const base = recordPosition(project,ref.kind,data);
  const current = project.transforms[refKey(ref)] || {};
  return {
    position:xyz(current.position,base),
    rotation:xyz(current.rotation,[0,0,0]),
    scale:xyz(current.scale,[1,1,1]).map((v) => clamp(v,.01,100)),
  };
}

function applyRotation(vec, r) {
  const [x,y,z] = vec;
  const [[cx,sx],[cy,sy],[cz,sz]] = r.map((v) => [Math.cos(v*Math.PI/180),Math.sin(v*Math.PI/180)]);
  const yz = [y*cx-z*sx,y*sx+z*cx];
  const xz = [x*cy+yz[1]*sy,-x*sy+yz[1]*cy];
  return [xz[0]*cz-yz[0]*sz,xz[0]*sz+yz[0]*cz,xz[1]];
}

function moving(project,ref,data = item(project,ref)) {
  const base = recordPosition(project,ref.kind,data);
  const pose = ownPose(project,ref,data);
  const apply = (p) => plus(pose.position,applyRotation(sub(p,base).map((v,i) => v*pose.scale[i]),pose.rotation));
  const undo = (p) => {
    let v = sub(p,pose.position);
    for (let i = 2; i >= 0; i--) v = applyRotation(v,[0,1,2].map((j) => i === j ? -pose.rotation[i] : 0));
    return plus(base,v.map((q,i) => q/pose.scale[i]));
  };
  return {apply,undo,pose,identity:near(base,pose.position) && near(pose.rotation,[0,0,0]) && near(pose.scale,[1,1,1])};
}

function roomTransform(project,id) {
  const ref = {kind:'rooms',id};
  const room = item(project,ref);
  return room ? moving(project,ref,room) : null;
}

function parentId(kind, value) {
  return ['interior','windows','interactions'].includes(kind) ? value.room : ['portals','ladders'].includes(kind) ? value.a : null;
}

export function getTransform(project, ref) {
  const v = item(project,ref);
  if (!v) return null;
  const pose = ownPose(project,ref,v);
  const parent = roomTransform(project,parentId(ref.kind,v));
  if (parent) pose.position = rounded(parent.apply(pose.position));
  return pose;
}

export function partOffsetPosition(project, ref, offset) {
  const part = item(project, ref);
  const point = moving(project, ref, part).apply(plus(recordPosition(project, ref.kind, part), offset));
  const room = roomTransform(project, parentId(ref.kind, part));
  return room ? room.apply(point) : point;
}

export function setTransform(project, ref, update) {
  const v = item(project,ref);
  if (!v) return null;
  const before = getTransform(project,ref);
  const rotation = xyz(update?.rotation,before.rotation);
  if (['rooms','portals','windows','ladders'].includes(ref.kind)) {
    rotation[0] = rotation[1] = 0;
    if (ref.kind !== 'rooms') rotation[2] = 0;
  }
  const parent = roomTransform(project,parentId(ref.kind,v));
  const position = xyz(update?.position,before.position);
  project.transforms[refKey(ref)] = {
    position:rounded(parent ? parent.undo(position) : position),
    rotation:rounded(rotation),
    scale:xyz(update?.scale,before.scale).map((n) => round(clamp(n,.01,100))),
  };
  return getTransform(project,ref);
}

const edges = (outline) => outline.map((p,i) => [p,outline[(i+1)%outline.length]]);
const at = (a,v,t) => plus(a,scaled(v,t));

function wallsTogether(a,b) {
  const shared = [];
  for (const [p,q] of edges(a.outline)) {
    const e = sub(q,p), length = len(e);
    if (length < EPS) continue;
    const unit = scaled(e,1/length);
    for (const [r,s] of edges(b.outline)) {
      if (Math.abs(cross2(unit,sub(r,p))) > EPS || Math.abs(cross2(unit,sub(s,p))) > EPS) continue;
      if (dot(unit,sub(s,r)) > 0) continue; // The rooms must face opposite sides.
      const range = [r,s].map((x) => dot(unit,sub(x,p))).sort((x,y) => x-y);
      const lo = Math.max(0,range[0]), hi = Math.min(length,range[1]);
      if (hi-lo > EPS) shared.push([at(p,unit,lo),at(p,unit,hi)]);
    }
  }
  return shared;
}

function segmentContains(wall, point, tolerance = EPS) {
  const [p,q] = wall, v = sub(q,p), l = len(v);
  if (l < EPS) return false;
  const unit = scaled(v,1/l), d = sub(point,p), t = dot(unit,d);
  return Math.abs(cross2(unit,d)) <= tolerance && t >= -tolerance && t <= l+tolerance;
}
const fitting = (wall,seg,tolerance) => seg.every((p) => segmentContains(wall,p,tolerance));

function exposedWalls(room,others,selected = edges(room.outline)) {
  const covered = others.filter((r) => r.id !== room.id && Math.abs(r.floor-room.floor) < .03)
    .flatMap((r) => wallsTogether(room,r));
  return selected.flatMap((wall) => {
    const [p,q] = wall, v = sub(q,p), length = len(v);
    if (length < EPS) return [];
    const axis = scaled(v,1/length);
    const reserved = covered.filter((s) => fitting(wall,s,.008))
      .map((s) => s.map((x) => dot(axis,sub(x,p))).sort((a,b) => a-b)).sort((a,b) => a[0]-b[0]);
    const free = [];
    let cursor = 0;
    for (const [left,right] of [...reserved,[length,length]]) {
      if (left-cursor > .05) free.push([at(p,axis,cursor),at(p,axis,left)]);
      cursor = Math.max(cursor,right);
    }
    return free;
  });
}

function freeOpening(walls, openings, width, preferred) {
  let best;
  for (const wall of walls) {
    const [p,q] = wall, v = sub(q,p), length = len(v);
    if (length < width + .1) continue;
    const unit = scaled(v,1/length);
    const relevant = openings.filter((s) => s?.length === 2 && fitting(wall,s,.006));
    const reserved = relevant.map((s) => s.map((spot) => dot(unit,sub(spot,p))).sort((a,b) => a-b)).sort((a,b) => a[0]-b[0]);
    let cursor = .045;
    for (const [left,right] of [...reserved,[length-.045,length]]) {
      if (left-.06-cursor >= width - EPS) {
        const target = preferred ? dot(unit,sub(preferred,p)) : length/2;
        const middle = clamp(target,cursor+width/2,left-.06-width/2);
        const spot = at(p,unit,middle);
        const score = preferred ? len(sub(spot,preferred)) : -(left-cursor);
        if (!best || score < best.score) best = {score,segment:[at(p,unit,middle-width/2),at(p,unit,middle+width/2)].map(rounded)};
      }
      cursor = Math.max(cursor,right+.06);
    }
  }
  return best?.segment || null;
}

function unroundedRoom(project,r) {
  const t = roomTransform(project,r.id);
  return {...r,outline:r.outline.map((p) => pair(t.apply(xy(p,r.floor)))),floor:t.apply([0,0,r.floor])[2],ceiling:t.apply([0,0,r.ceiling])[2]};
}

function snapOpening(seg, walls, width) {
  const preferred = midpoint(...seg);
  let best;
  for (const [a,b] of walls) {
    const v = sub(b,a), length = len(v);
    if (length < .1) continue;
    const unit = scaled(v,1/length);
    const span = clamp(width,.1,length);
    const mid = clamp(dot(unit,sub(preferred,a)),span/2,length-span/2);
    const spot = at(a,unit,mid);
    const score = len(sub(spot,preferred));
    if (!best || score < best.score) {
      const order = dot(unit,sub(seg[1],seg[0])) < 0 ? -1 : 1;
      best = {score,segment:[at(a,unit,mid-order*span/2),at(a,unit,mid+order*span/2)]};
    }
  }
  return best?.segment || seg;
}

function defaultMaterial(project, preferred) {
  return preferred && project.materials[preferred] ? preferred : Object.keys(project.materials)[0] || 'graphite';
}

function worldOpenings(project) {
  return bakeGeometry(project,{shapeOnly:true});
}

function rectangularWell(lower,upper,width,length,preferred) {
  const bounds2 = (r) => [0,1].map((i) => [Math.min(...r.outline.map((p) => p[i])),Math.max(...r.outline.map((p) => p[i]))]);
  const a = bounds2(lower), b = bounds2(upper);
  const limit = a.map(([lo,hi],i) => [Math.max(lo,b[i][0]),Math.min(hi,b[i][1])]);
  if (limit[0][1]-limit[0][0] < width || limit[1][1]-limit[1][0] < length) return null;
  const box = (x,y) => [[x-width/2,y-length/2],[x+width/2,y-length/2],[x+width/2,y+length/2],[x-width/2,y+length/2]];
  const fits = (outline) => outline.every((p) => [lower,upper].every((r) => insideConvex(r.outline,p)));
  if (preferred) return fits(box(...preferred)) ? box(...preferred) : null;
  for (const u of [.5,.35,.65,.2,.8]) for (const v of [.5,.35,.65,.2,.8]) {
    const [x,y] = [u,v].map((t,i) => limit[i][0]+t*(limit[i][1]-limit[i][0]));
    if (fits(box(x,y))) return box(x,y);
  }
  return null;
}

export function addItem(project, kind, options = {}) {
  if (![...kinds,'nodes','links'].includes(kind)) throw Error('Unknown editor item type.');
  const out = items(project,kind);
  const used = new Set([...kinds,'nodes','links'].flatMap((k) => items(project,k).map((o) => o.id)));
  const simple = {exterior:'hull panel',interior:'fixture',rooms:'cabin',portals:'door',windows:'window',interactions:'control',ladders:'ladder well',nodes:'node',links:'link'}[kind];
  const title = options.name || options.label || simple;
  const id = unique(options.id ? slug(options.id) : slug(title),used);
  let value;
  let base = null;
  const provided = Array.isArray(options.position) ? xyz(options.position,[0,0,0]) : null;
  if (kind === 'rooms') {
    const [length,width,height] = xyz(options.size,[4,3,2.65]).map((v) => Math.max(.3,v));
    const neighbor = roomRecord(project,options.near);
    const anchor = neighbor ? unroundedRoom(project,neighbor) : null;
    const px = anchor ? Math.max(...anchor.outline.map((p) => p[0]))+length/2 : 0;
    const py = anchor ? center(anchor.outline)[1] : 0;
    const [x,y] = provided || [px,py,0];
    const floor = asNumber(options.floor,provided?.[2] ?? anchor?.floor ?? 0);
    let outline = options.outline ? clone(options.outline) : [[x-length/2,y-width/2],[x+length/2,y-width/2],[x+length/2,y+width/2],[x-length/2,y+width/2]].map(rounded);
    if (anchor && !provided && !options.outline) {
      const available = exposedWalls(anchor,project.geometry.rooms.map((r) => unroundedRoom(project,r)));
      const prefer = ([p,q]) => {
        const delta = sub(q,p), span = len(delta);
        return delta[1]/span + .06*Math.min(span,width);
      };
      available.sort((a,b) => prefer(b)-prefer(a));
      if (!available.length) throw Error('This room has no free wall. Choose a different room or place one at the origin.');
      const [a,b] = available[0], delta = sub(b,a), unit = scaled(delta,1/len(delta));
      const normal = [unit[1],-unit[0]], mid = midpoint(a,b);
      const left = at(mid,unit,-width/2), right = at(mid,unit,width/2);
      outline = [left,at(left,normal,length),at(right,normal,length),right].map(rounded);
    }
    value = {id,name:title,outline,floor,ceiling:Math.max(floor+.3,asNumber(options.ceiling,floor+height)),
      floorMaterial:defaultMaterial(project,options.floorMaterial || 'deck'),wallMaterial:defaultMaterial(project,options.wallMaterial || 'bulkhead')};
    if (options.ceilingMaterial) value.ceilingMaterial = defaultMaterial(project,options.ceilingMaterial);
    base = {rotation:options.rotation,scale:options.scale};
  } else if (kind === 'portals') {
    const a = roomRecord(project,options.a), b = roomRecord(project,options.b);
    const outer = options.b === null || options.seal === 'outer';
    if (!a || (!outer && (!b || a.id === b.id))) throw Error('Choose a room for an exterior hatch or two rooms that share a wall.');
    const ar = unroundedRoom(project,a), br = outer ? null : unroundedRoom(project,b);
    if (!outer && Math.abs(ar.floor-br.floor) > .03) throw Error('A doorway needs rooms on the same floor.');
    const width = Math.max(.2,asNumber(options.width,1));
    const edgeList = edges(ar.outline);
    const selected = Number.isInteger(options.edge) ? [edgeList[options.edge]].filter(Boolean) : edgeList;
    const shared = outer
      ? exposedWalls(ar,project.geometry.rooms.map((r) => unroundedRoom(project,r)),selected)
      : wallsTogether(ar,br).filter((w) => selected.some((edge) => fitting(edge,w,.008)));
    const occupied = worldOpenings(project);
    const openings = [...occupied.portals.filter((door) => [door.a,door.b].some((r) => r === a.id || r === b?.id)),
      ...occupied.windows.filter((w) => [a.id,b?.id].includes(w.room))];
    const segment = options.segment || freeOpening(shared,openings.map((door) => door.segment),width,provided && pair(provided));
    if (!segment || !shared.some((wall) => fitting(wall,segment,.006))) throw Error(outer
      ? 'The room has no clear exterior wall for a hatch of this width.'
      : 'These rooms have no clear shared wall for a doorway of this width.');
    const transform = roomTransform(project,a.id);
    value = {id,a:a.id,b:outer ? null : b.id,segment:segment.map((p) => pair(transform.undo(xy(p,ar.floor)))),
      height:clamp(asNumber(options.height,2.1),.3,Math.min(ar.ceiling,br?.ceiling ?? Infinity)-ar.floor)/transform.pose.scale[2],label:title};
    if (outer) {
      value.seal = 'outer';
      value.outerDepth = clamp(asNumber(options.outerDepth,.24),.015,12);
      if (options.exteriorParts) value.exteriorParts = clone(options.exteriorParts);
      if (options.gameplay !== undefined) value.gameplay = clone(options.gameplay);
    } else if (options.seal) value.seal = options.seal;
    if (options.material) value.material = defaultMaterial(project,options.material);
    value.door = options.door !== false;
  } else if (kind === 'ladders') {
    const a = roomRecord(project,options.a), b = roomRecord(project,options.b);
    if (!a || !b || a.id === b.id) throw Error('Choose a lower room and an upper room for the ladder well.');
    const ar = unroundedRoom(project,a), br = unroundedRoom(project,b);
    if (br.floor < ar.ceiling-.03 || br.floor <= ar.floor+.3) throw Error('The upper room needs a floor at or above the lower room ceiling.');
    const [width,length] = xyz(options.size,[1.02,1.02,0]).map((v) => Math.max(.55,v));
    const outline = rectangularWell(ar,br,width,length,provided && pair(provided));
    if (!outline) throw Error('The ladder well needs enough matching floor area on both decks.');
    const transform = roomTransform(project,a.id);
    value = {id,name:title,a:a.id,b:b.id,outline:outline.map((p) => pair(transform.undo(xy(p,ar.floor)))),
      floor:a.floor,ceiling:transform.undo([0,0,br.floor])[2],
      ladderWall:['-x','+x','-y','+y'].includes(options.ladderWall) ? options.ladderWall : '-y'};
  } else if (kind === 'windows') {
    const r = roomRecord(project,options.room) || project.geometry.rooms[0];
    if (!r) throw Error('Add a room before placing a window.');
    const world = unroundedRoom(project,r);
    const transform = roomTransform(project,r.id);
    const wallList = edges(world.outline);
    const choice = Number.isInteger(options.edge) ? [wallList[options.edge]].filter(Boolean) : wallList;
    const occupants = worldOpenings(project);
    const reserved = [...occupants.windows.filter((w) => w.room === r.id),...occupants.portals.filter((w) => w.a === r.id || w.b === r.id)];
    const width = Math.max(.15,asNumber(options.width,1.12));
    const segment = options.segment || freeOpening(choice,reserved.map((w) => w.segment),width,provided && pair(provided));
    if (!segment || !choice.some((wall) => fitting(wall,segment,.006))) throw Error('Choose a room wall with enough free space for the window.');
    const bottom = clamp(asNumber(options.bottom,world.floor+1.06),world.floor,world.ceiling-.15);
    const top = clamp(asNumber(options.top,bottom+.85),bottom+.15,world.ceiling);
    value = {id,room:r.id,label:title,segment:segment.map((p) => pair(transform.undo(xy(p,world.floor)))),
      bottom:transform.undo([0,0,bottom])[2],top:transform.undo([0,0,top])[2],
      material:defaultMaterial(project,options.material || 'glass')};
    if (options.frame !== undefined) value.frame = options.frame;
    if (options.shutter !== undefined) value.shutter = options.shutter;
  } else if (kind === 'interactions') {
    const r = roomRecord(project,options.room) || project.geometry.rooms[0];
    if (!r) throw Error('Add a room before placing a control.');
    const t = roomTransform(project,r.id);
    const location = provided ? rounded(t.undo(provided)) : xy(center(r.outline),r.floor+1.25);
    const action = options.action || id;
    value = {id,room:r.id,label:title,point:location,action,radius:Math.max(.1,asNumber(options.radius,1.4)),parts:clone(list(options.parts))};
    if (!project.actions.actions[action]) project.actions.actions[action] = {label:title,description:'Configure this interaction in the game.'};
  } else if (kind === 'nodes' || kind === 'links') {
    value = {...clone(options),id,label:title};
    if (provided) value.position = provided;
  } else {
    const r = roomRecord(project,options.room) || project.geometry.rooms[0];
    if (kind === 'interior' && !r) throw Error('Add a room before placing a fixture.');
    const dims = xyz(options.size,kind === 'exterior' ? [2.4,1.2,.32] : [1.1,.65,.78]).map((v) => Math.max(.02,v));
    const p = provided || (kind === 'interior' ? xy(center(unroundedRoom(project,r).outline),unroundedRoom(project,r).floor+dims[2]/2) : [0,0,0]);
    const location = kind === 'interior' ? roomTransform(project,r.id).undo(p) : p;
    const box = [...location.map((v,i) => v-dims[i]/2),...location.map((v,i) => v+dims[i]/2)];
    value = {id,name:title,material:defaultMaterial(project,options.material || 'steel')};
    if (options.vertices) value.vertices = clone(options.vertices);
    else value.box = clone(options.box || box);
    if (kind === 'interior') {
      value.room = r.id;
      value.solid = options.solid !== false;
    }
    for (const attr of ['bevel','depth','facing','motion','edgeMaterial','shade','solid','texture','textureRef','surface',
      'roverTire','roverBody','roverPayload','roverCanopy','roverArm','roverWheelIndex','roverHandle']) {
      if (options[attr] !== undefined) value[attr] = clone(options[attr]);
    }
    base = {position:p,rotation:options.rotation,scale:options.scale};
  }
  out.push(value);
  if (base && (options.rotation || options.scale)) setTransform(project,{kind,id},base);
  return id;
}

function cleanGraph(project, removed) {
  const targets = new Set(project.nodes.map((node) => node.id));
  for (const node of project.nodes) if (node.ref && removed.has(node.ref.id)) delete node.ref;
  project.links = project.links.filter((link) => ![link.from,link.to,link.source,link.target].some((endpoint) => {
    const id = typeof endpoint === 'object' ? endpoint?.id : endpoint;
    return removed.has(id) && !targets.has(id);
  }));
}

export function removeItem(project, ref) {
  const existing = item(project,ref);
  if (!existing) return false;
  const g = project.geometry;
  const removed = new Set();
  const remove = (kind,id) => {
    const found = items(project,kind);
    const n = found.findIndex((v) => v.id === id);
    if (n < 0) return;
    found.splice(n,1);
    removed.add(id);
    delete project.transforms[refKey({kind,id})];
    delete project.surfaces[id];
    delete project.surfaces[refKey({kind,id})];
    for (const suffix of ['floor','wall','ceiling','frame']) delete project.surfaces[[kind === 'rooms' ? 'room' : kind,id,suffix].join(':')];
  };
  function closeGlass(ids) {
    for (const p of g.exterior) if (list(ids).includes(p.id)) {
      p.material = defaultMaterial(project,'graphite');
      delete project.surfaces[p.id];
      delete project.surfaces[refKey({kind:'exterior',id:p.id})];
    }
  }
  if (ref.kind === 'rooms') {
    for (const kind of ['interior','interactions','windows','portals','ladders']) for (const p of [...g[kind]]) {
      if (p.room !== ref.id && p.a !== ref.id && p.b !== ref.id) continue;
      if (kind === 'windows') closeGlass(p.outerFaces);
      remove(kind,p.id);
    }
    for (const k of ['overheadWindows','deckWindows','walkGuards']) if (g[k]) {
      for (const w of g[k].filter((p) => p.room === ref.id)) closeGlass(w.outerFaces);
      g[k] = g[k].filter((p) => p.room !== ref.id);
    }
    if (g.spawn?.room === ref.id) {
      const next = g.rooms.find((p) => p.id !== ref.id);
      g.spawn = next ? {room:next.id,x:center(next.outline)[0],y:center(next.outline)[1],yaw:0} : null;
    }
  }
  if (ref.kind === 'windows') closeGlass(existing.outerFaces);
  remove(ref.kind,ref.id);
  if (removed.has(g.landmarks?.outerHatchPortalId)) {
    for (const k of ['outerHatchPortalId','outerHatchSegment','outerHatchOuterSegment','outerHatchBottom',
      'outerHatchHeight','outerHatchHinge','outerHatchExteriorParts','dockingCollar']) delete g.landmarks[k];
    if (g.spots) delete g.spots.outer;
  }
  if (g.shafts) g.shafts = g.shafts.filter((s) => !removed.has(s.id) && !list(s.opensTo).some((id) => removed.has(id)));
  for (const w of [...g.windows,...list(g.overheadWindows),...list(g.deckWindows)]) if (w.outerFaces) {
    w.outerFaces = w.outerFaces.filter((id) => !removed.has(id));
  }
  for (const i of g.interactions) if (i.parts) i.parts = i.parts.filter((id) => !removed.has(id));
  for (const m of list(g.landmarks?.mounts)) {
    if (m.parts) m.parts = m.parts.filter((id) => !removed.has(id));
    for (const k of ['plate','internalPart','serviceRoom']) if (removed.has(m[k])) delete m[k];
  }
  if (g.landmarks?.outerHatchExteriorParts) g.landmarks.outerHatchExteriorParts = g.landmarks.outerHatchExteriorParts.filter((id) => !removed.has(id));
  cleanGraph(project,removed);
  return true;
}

export function duplicateItem(project, ref, offset) {
  const old = item(project,ref);
  if (!old) return null;
  const out = items(project,ref.kind);
  const title = (old.name || old.label || old.id) + ' copy';
  const pose = getTransform(project,ref);
  if (ref.kind === 'portals' || ref.kind === 'windows') {
    return addItem(project,ref.kind,{
      ...old,id:old.id+'-copy',name:title,segment:undefined,position:pose.position,
      width:len(sub(old.segment[1],old.segment[0]))*pose.scale[0],
    });
  }
  const used = new Set([...kinds,'nodes','links'].flatMap((k) => items(project,k).map((p) => p.id)));
  const id = unique(old.id+'-copy',used);
  const next = {...clone(old),id};
  if (next.name) next.name = title;
  if (next.label) next.label = title;
  out.push(next);
  const shiftedOutline = ref.kind === 'rooms' ? unroundedRoom(project,old).outline : null;
  const move = offset || (shiftedOutline
    ? [Math.max(...shiftedOutline.map((p) => p[0]))-Math.min(...shiftedOutline.map((p) => p[0]))+.4,0,0]
    : [.35,.35,0]);
  if (ref.kind !== 'links') setTransform(project,{kind:ref.kind,id},{...pose,position:plus(pose.position,move)});
  const baseSurface = project.surfaces[old.id];
  if (baseSurface) project.surfaces[id] = clone(baseSurface);
  for (const k of ['floor','wall','ceiling']) {
    const source = project.surfaces['room:'+old.id+':'+k];
    if (ref.kind === 'rooms' && source) project.surfaces['room:'+id+':'+k] = clone(source);
  }
  return id;
}

const faceIndices = [[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]];
function corners(box) {
  const pts = [];
  for (const x of [0,1]) for (const y of [0,1]) for (const z of [0,1]) pts.push([box[x*3],box[y*3+1],box[z*3+2]]);
  return pts;
}

function bounds(points) {
  const first = points[0];
  if (!first) return null;
  const lo = [...first], hi = [...first];
  for (const p of points.slice(1)) for (let i = 0; i < 3; i++) {
    lo[i] = Math.min(lo[i],p[i]); hi[i] = Math.max(hi[i],p[i]);
  }
  return [rounded(lo),rounded(hi)];
}

function warpGeometryPoint(p,g) {
  const r = g.canopyRake || g.canopyProfile;
  if (!r || !(r.end > r.start)) return p;
  const s = clamp((p[0]-r.start)/(r.end-r.start),0,1);
  const taper = clamp((p[2]-1.05)/1.9,0,1);
  return [p[0]+s*((r.atDeck ?? r.deck)-(r.perMeter ?? r.rake)*p[2]),p[1]*(1-s*(r.roofTaper || 0)*taper),p[2]];
}

export function bakeGeometry(project,{shapeOnly=false, openCanopies, canopyTravel, roverPoses} = {}) {
  const base = project.geometry;
  const g = clone(base);
  const transforms = new Map();
  for (const r of base.rooms) transforms.set(r.id,roomTransform(project,r.id));
  const sourceRooms = new Map(base.rooms.map((r) => [r.id,r]));
  const surface = (part,kind) => project.surfaces[part.id] || project.surfaces[refKey({kind,id:part.id})];
  const mapPart = (kind,p) => {
    const ref = {kind,id:p.id};
    const transform = moving(project,ref,p);
    const parent = transforms.get(parentId(kind,p));
    return {
      identity:transform.identity && (!parent || parent.identity),
      aligned:near(transform.pose.rotation,[0,0,0]) && (!parent || near(parent.pose.rotation,[0,0,0])),
      pose:transform.pose,
      apply:parent ? (v) => parent.apply(transform.apply(v)) : transform.apply,
    };
  };
  const finalRooms = new Map();
  g.rooms = base.rooms.map((r) => {
    const t = transforms.get(r.id);
    const v = {...clone(r)};
    if (!t.identity) {
      v.outline = r.outline.map((p) => rounded(pair(t.apply(xy(p,r.floor)))));
      v.floor = round(t.apply([0,0,r.floor])[2]);
      v.ceiling = round(t.apply([0,0,r.ceiling])[2]);
    }
    for (const k of ['floor','wall','ceiling']) {
      const cover = project.surfaces['room:'+r.id+':'+k];
      if (!cover) continue;
      if (cover.material) v[k+'Material'] = cover.material;
      v[k+'Surface'] = clone(cover);
    }
    finalRooms.set(r.id,v);
    return v;
  });
  g.portals = base.portals.map((p) => {
    const t = mapPart('portals',p);
    const a = finalRooms.get(p.a), b = finalRooms.get(p.b);
    const v = clone(p);
    if (!(t.identity && (!p.b || transforms.get(p.b)?.identity))) {
      const floor = sourceRooms.get(p.a)?.floor || 0;
      const seg = p.segment.map((k) => pair(t.apply(xy(k,floor))));
      const walls = a && b ? wallsTogether(a,b) : a && !p.b ? exposedWalls(a,[...finalRooms.values()]) : [];
      v.segment = snapOpening(seg,walls,len(sub(seg[1],seg[0]))).map(rounded);
      v.height = round(Math.min(t.apply([0,0,floor+p.height])[2]-t.apply([0,0,floor])[2],
        (a?.ceiling ?? Infinity)-(a?.floor ?? 0),(b?.ceiling ?? Infinity)-(b?.floor ?? 0)));
    }
    const coat = surface(p,'portals');
    if (coat?.material) v.material = coat.material;
    if (coat) v.surface = clone(coat);
    return v;
  });
  g.windows = base.windows.map((p) => {
    const t = mapPart('windows',p);
    const v = clone(p);
    if (!t.identity) {
      const room = finalRooms.get(p.room);
      const oldFloor = sourceRooms.get(p.room)?.floor || 0;
      const seg = p.segment.map((v2) => pair(t.apply(xy(v2,oldFloor))));
      v.segment = (room ? snapOpening(seg,edges(room.outline),len(sub(seg[1],seg[0]))) : seg).map(rounded);
      v.bottom = round(clamp(t.apply(xy(p.segment[0],p.bottom))[2],room?.floor ?? -Infinity,(room?.ceiling ?? Infinity)-.15));
      v.top = round(clamp(t.apply(xy(p.segment[0],p.top))[2],v.bottom+.15,room?.ceiling ?? Infinity));
      // Exterior opaque faces were authored for the old opening. Clear the
      // link when moving a port so a stale cut isn't presented as aligned.
      for (const k of ['outerFaces','outerSegment','outerBottom','outerTop','normal']) delete v[k];
    }
    const coat = surface(p,'windows');
    if (coat?.material) v.material = coat.material;
    if (coat) v.surface = clone(coat);
    return v;
  });
  if (shapeOnly) return g;

  g.ladders = base.ladders.map((p) => {
    const t = mapPart('ladders',p), v = clone(p);
    if (!t.identity) v.outline = p.outline.map((pt) => rounded(pair(t.apply(xy(pt,p.floor)))));
    v.floor = finalRooms.get(p.a)?.floor ?? p.floor;
    v.ceiling = finalRooms.get(p.b)?.floor ?? p.ceiling;
    return v;
  });
  if (g.ladders.length) {
    const authored = new Set(g.ladders.map((p) => p.id));
    g.shafts = [...list(g.shafts).filter((s) => !authored.has(s.id)),...g.ladders.map((p) => ({
      id:p.id,name:p.name,kind:'ladder',
      x:[Math.min(...p.outline.map((pt) => pt[0])),Math.max(...p.outline.map((pt) => pt[0]))],
      y:[Math.min(...p.outline.map((pt) => pt[1])),Math.max(...p.outline.map((pt) => pt[1]))],
      z:[p.floor,finalRooms.get(p.b)?.ceiling ?? p.ceiling],opensTo:[p.a,p.b],ladderWall:p.ladderWall,
    }))];
  }

  const expandedParts = new Map(), partMaps = new Map();
  const reserved = new Set([...g.exterior,...g.interior].map((p) => p.id));
  const sealedOuter = new Set([
    ...base.windows.flatMap((w,i) => !g.windows[i].outerFaces ? list(w.outerFaces) : []),
    ...['overheadWindows','deckWindows'].flatMap((key) =>
      list(base[key]).flatMap((w) => transforms.get(w.room)?.identity === false ? list(w.outerFaces) : [])),
  ]);
  for (const kind of ['exterior','interior']) {
    g[kind] = base[kind].flatMap((p) => {
      const t = mapPart(kind,p), next = clone(p), coat = surface(p,kind);
      partMaps.set(p.id,t);
      if (coat) {
        next.surface = clone(coat);
        if (coat.material) next.material = coat.material;
      }
      if (kind === 'exterior' && sealedOuter.has(p.id)) next.material = defaultMaterial(project,'graphite');
      const body = next.roverBody;
      const payload = next.roverPayload;
      const arm = beetleWheels[next.roverArm?.index] && Number.isFinite(next.roverArm.scale) && next.roverArm.scale > 0
        ? next.roverArm : null;
      const tire = next.roverTire === -1 || next.roverTire === 1;
      const equipped = Number.isFinite(payload?.scale) && payload.scale > 0 && ['cargo', 'passenger', 'lab'].includes(payload.kit);
      const modeled = Number.isFinite(body?.scale) && body.scale > 0 && Number.isFinite(body.z);
      const canopy = Number.isFinite(next.roverCanopy?.scale) && next.roverCanopy.scale > 0;
      const pose = roverPoses?.get(p.id);
      if (next.box && (tire || modeled || equipped || canopy || arm)) {
        const panels = tire ? wheelPanels(next.box, next.roverTire)
          : arm ? roverPanels(beetleArmMesh(arm.index, pose?.travel)
            .map((face) => ({ ...face, pts: face.pts.map((point) => sub(point, beetleWheels[arm.index].center)) })),
          next.box, arm.scale, 0, 'orange')
          : canopy ? canopyPanels(next.box, next.roverCanopy.scale, canopyTravel?.get(p.id) ?? Number(openCanopies?.has(p.id) || false))
          : equipped ? roverPanels(beetlePayloadMesh(payload.kit), next.box, payload.scale, 0, next.material)
          : roverPanels(roverMesh('survey', body.form)
            .filter((face) => !face.wheel && !(body.separateCanopy && face.tag === 'beetleCanopy')
              && !(body.separateArms && face.tag === 'beetleArm')),
          next.box, body.scale, body.z, next.material);
        const collisionBox = next.solid ? bounds(corners(next.box).map((v) => rounded(t.apply(v)))).flat() : null;
        delete next.box;
        delete next.roverTire;
        delete next.roverBody;
        delete next.roverPayload;
        delete next.roverCanopy;
        delete next.roverArm;
        delete next.roverWheelIndex;
        const faces = panels.map(({ tag, vertices, material, roverLamp }, i) => {
          const id = i === 0 ? p.id : unique(p.id + '-panel-' + (i + 1), reserved);
          reserved.add(id);
          const finish = material || (tag === 'roverHub' ? 'steel' : tag === 'roverTread' ? 'graphite' : next.material);
          const collision = i === 0 && collisionBox;
          return { ...next, id, editorId: p.id, depth: 0, solid: Boolean(collision),
            ...(collision ? { collisionBox } : {}),
            ...(roverLamp ? { roverLamp } : {}),
            material: coat?.material || finish, vertices: vertices.map((v) =>
              rounded(t.apply(tire && pose ? plus(v, pose.offset) : v))) };
        });
        expandedParts.set(p.id, faces.map((f) => f.id));
        return faces;
      }
      if (t.identity) return [next];
      if (next.facing) next.facing = rounded(t.apply(next.facing));
      if (Array.isArray(next.vertices)) {
        next.vertices = next.vertices.map((v) => rounded(t.apply(v)));
        return [next];
      }
      if (!next.box) return [next];
      const pts = corners(next.box).map((v) => rounded(t.apply(v)));
      const bb = bounds(pts).flat();
      if (t.aligned) return [{...next,box:bb}];
      delete next.box;
      delete next.bevel;
      const faces = faceIndices.map((indices,i) => {
        const suffix = i === 0 ? p.id : unique(p.id+'-face-'+(i+1),reserved);
        reserved.add(suffix);
        return {...next,id:suffix,editorId:p.id,vertices:indices.map((j) => pts[j]),
          ...(p.solid ? {solid:i===0,collisionBox:i===0 ? bb : undefined} : {})};
      });
      expandedParts.set(p.id,faces.map((f) => f.id));
      return faces;
    });
  }

  const expand = (ids) => list(ids).flatMap((id) => expandedParts.get(id) || [id]);
  g.interactions = base.interactions.map((p) => {
    const t = mapPart('interactions',p);
    const v = clone(p);
    if (!t.identity) v.point = rounded(t.apply(p.point));
    if (v.parts) v.parts = expand(v.parts);
    return v;
  });
  if (base.spawn && transforms.has(base.spawn.room)) {
    const r = sourceRooms.get(base.spawn.room), t = transforms.get(r.id);
    if (!t.identity) {
      const [x,y] = t.apply([base.spawn.x,base.spawn.y,r.floor]);
      g.spawn = {...base.spawn,x:round(x),y:round(y),yaw:round((base.spawn.yaw || 0)+t.pose.rotation[2]*Math.PI/180)};
    }
  }

  for (const key of ['overheadWindows','deckWindows','walkGuards']) for (const w of list(g[key])) {
    const t = transforms.get(w.room);
    if (!t || t.identity) continue;
    const z = w.z ?? sourceRooms.get(w.room)?.floor ?? 0;
    w.outline = w.outline.map((p) => rounded(pair(t.apply(xy(p,z)))));
    if (w.z !== undefined) w.z = round(t.apply([0,0,z])[2]);
    for (const k of ['outerFaces','outerOutline']) delete w[k];
  }

  if (g.landmarks) {
    const lm = g.landmarks;
    const ends = new Set(['dockingCollar','outerHatchHinge','noseWorkLight']);
    for (const [name,value] of Object.entries(lm)) {
      if (ends.has(name) || !Array.isArray(value) || value.length !== 3 || value.some((v) => !Number.isFinite(v))) continue;
      const r = base.rooms.find((r2) => insideConvex(r2.outline,pair(value)) && value[2]>=r2.floor-EPS && value[2]<=r2.ceiling+EPS);
      if (r && !transforms.get(r.id).identity) lm[name] = rounded(transforms.get(r.id).apply(value));
    }
    const hatch = base.rooms.find((r) => lm.outerHatchSegment && edges(r.outline).some((e) => fitting(e,lm.outerHatchSegment,.006)));
    if (hatch && !transforms.get(hatch.id).identity) {
      const t = transforms.get(hatch.id), bottom = lm.outerHatchBottom ?? hatch.floor;
      for (const k of ['outerHatchSegment','outerHatchOuterSegment']) if (lm[k]) lm[k] = lm[k].map((p) => rounded(pair(t.apply(xy(p,bottom)))));
      lm.outerHatchBottom = round(t.apply([0,0,bottom])[2]);
      if (lm.outerHatchHeight !== undefined) lm.outerHatchHeight = round(lm.outerHatchHeight*t.pose.scale[2]);
      for (const k of ['outerHatchHinge','dockingCollar']) if (lm[k]) lm[k] = rounded(t.apply(lm[k]));
    }
    if (lm.outerHatchExteriorParts) lm.outerHatchExteriorParts = expand(lm.outerHatchExteriorParts);
    for (const m of list(lm.mounts)) {
      const t = partMaps.get(m.plate);
      if (t && !t.identity && m.point) m.point = rounded(t.apply(m.point));
      if (m.parts) m.parts = expand(m.parts);
    }
  }
  const outers = g.portals.filter((p) => !p.b && p.seal === 'outer');
  const primary = outers.find((p) => p.id === g.landmarks?.outerHatchPortalId) || outers[0];
  if (primary) {
    const r = finalRooms.get(primary.a);
    const wall = r && edges(r.outline).find((w) => fitting(w,primary.segment,.008));
    if (wall) {
      const lm = g.landmarks ||= {};
      const direction = sub(wall[1],wall[0]);
      const d = len(direction);
      const normal = [direction[1]/d,-direction[0]/d];
      const segment = dot(direction,sub(primary.segment[1],primary.segment[0])) < 0 ? [...primary.segment].reverse() : primary.segment;
      const far = segment.map((p) => rounded(at(p,normal,primary.outerDepth ?? .24)));
      const opening = midpoint(...segment), collar = midpoint(...far);
      const inside = at(opening,normal,-.62);
      const baseOuter = base.landmarks?.outerHatchPortalId === primary.id ? base.landmarks : null;
      lm.outerHatchPortalId = primary.id;
      lm.outerHatchSegment = clone(segment);
      lm.outerHatchOuterSegment = far;
      lm.outerHatchBottom = r.floor;
      lm.outerHatchHeight = round(r.floor + primary.height);
      lm.outerHatchHinge = rounded(xy(far[1],r.floor));
      lm.dockingCollar = rounded(xy(collar,r.floor + primary.height/2));
      lm.outerHatchExteriorParts = expand(primary.exteriorParts || baseOuter?.outerHatchExteriorParts);
      g.spots = {...g.spots,outer:{room:r.id,x:round(inside[0]),y:round(inside[1])}};
    }
  }
  const verts = g.exterior.flatMap((p) => p.box ? corners(p.box) : list(p.vertices)).map((p) => warpGeometryPoint(p,g));
  const bb = bounds(verts);
  if (bb) {
    const size = sub(bb[1],bb[0]);
    g.ship.bounds = bb;
    g.ship.dimensions = {length:round(size[0]),beam:round(size[1]),height:round(size[2])};
    g.ship.sizeClass = size[0]<=36 && size[1]<=26 ? 'small' : size[0]<=76 && size[1]<=46 ? 'medium' : 'large';
  } else {
    delete g.ship.bounds;
    delete g.ship.dimensions;
  }
  return g;
}

function polygonArea(points) {
  return edges(points).reduce((sum,[a,b]) => sum+cross2(a,b),0)/2;
}
function insideConvex(points,p) {
  return edges(points).every(([a,b]) => cross2(sub(b,a),sub(p,a)) >= -EPS);
}
function convex(points) {
  return points.length >= 3 && polygonArea(points) > EPS
    && edges(points).every(([a,b]) => len(sub(a,b)) > EPS && points.every((p) => cross2(sub(b,a),sub(p,a)) >= -EPS));
}
function overlapArea(a,b) {
  let clipped = a;
  for (const [p,q] of edges(b)) {
    const side = (r) => cross2(sub(q,p),sub(r,p));
    const out = [];
    for (const [x,y] of edges(clipped)) {
      const c = side(x), d = side(y);
      if (c >= -EPS) out.push(x);
      if ((c < 0) !== (d < 0)) out.push(at(x,sub(y,x),c/(c-d)));
    }
    clipped = out;
  }
  return clipped.length > 2 ? Math.max(0,polygonArea(clipped)) : 0;
}

export function validateProject(project) {
  let g;
  try { g = bakeGeometry(project); }
  catch (error) { return ['Geometry could not be read: '+error.message]; }
  const messages = [];
  const rooms = new Map(g.rooms.map((r) => [r.id,r]));
  const names = new Set(), faces = new Set([...g.exterior,...g.interior].map((p) => p.id));
  for (const k of kinds) for (const v of g[k]) {
    if (!v.id) messages.push('An item in '+k+' has no ID.');
    else if (names.has(v.id)) messages.push('Duplicate item ID: '+v.id+'.');
    names.add(v.id);
  }
  if (!g.rooms.length && !g.preview?.exteriorOnly) messages.push('Add a room for the walkable interior.');
  // A station deck plan can be previewed without a ship hull; its outer
  // station silhouette and traffic envelope live in the station proposal.
  if (!g.exterior.length && !g.stationBindings && !g.preview?.interiorOnly) {
    messages.push('Add exterior geometry to define the hull and pad size.');
  }
  const usable = g.rooms.filter((r) => {
    const name = r.name || r.id;
    if (convex(r.outline) && r.ceiling-r.floor >= .3) return true;
    messages.push(name+' needs a convex counterclockwise footprint and a ceiling above its floor.');
    return false;
  });
  for (let i = 0; i < usable.length; i++) for (const b of usable.slice(i+1)) {
    const a = usable[i];
    if (a.ceiling>b.floor+EPS && b.ceiling>a.floor+EPS && overlapArea(a.outline,b.outline)>.002) {
      messages.push((a.name || a.id)+' and '+(b.name || b.id)+' overlap.');
    }
  }
  for (const p of g.portals) {
    const a = rooms.get(p.a), b = rooms.get(p.b);
    const label = p.label || p.id;
    if (p.seal === 'outer' && !p.b) {
      if (!a || !edges(a.outline).some((w) => fitting(w,p.segment,.008))) messages.push(label+' is off its exterior wall.');
      else if ([...rooms.values()].some((r) => r.id !== a.id && wallsTogether(a,r).some((w) => fitting(w,p.segment,.008)))) {
        messages.push(label+' opens into another room. Use an interior door there.');
      }
      if (len(sub(...p.segment)) < .48 || p.height < 1.75) messages.push(label+' may be too narrow or low for a walking character.');
    } else if (!a || !b || a.id === b.id) messages.push(label+' needs two different rooms.');
    else if (Math.abs(a.floor-b.floor)>.03 || !wallsTogether(a,b).some((w) => fitting(w,p.segment,.008))) messages.push(label+' is off its shared wall or joins different floor levels.');
    else if (len(sub(...p.segment)) < .48 || p.height < 1.75) messages.push(label+' may be too narrow or low for a walking character.');
  }
  for (const w of g.ladders) {
    const lower = rooms.get(w.a), upper = rooms.get(w.b);
    if (!lower || !upper || upper.floor < lower.ceiling-.03 || !convex(w.outline)
      || w.outline.some((p) => !insideConvex(lower.outline,p) || !insideConvex(upper.outline,p))) {
      messages.push((w.name || w.id)+' does not fit both decks.');
    }
  }
  for (const w of g.windows) {
    const r = rooms.get(w.room);
    const label = w.label || w.id;
    if (!r || !edges(r.outline).some((wall) => fitting(wall,w.segment,.008))) messages.push(label+' is off its room wall.');
    else if (w.bottom < r.floor-EPS || w.top > r.ceiling+EPS || w.top <= w.bottom) messages.push(label+' is outside its room height.');
    if (g.exterior.length && (!w.outerFaces?.length || w.outerFaces.some((id) => !faces.has(id)))) {
      messages.push(label+' needs matching exterior glazing and a hull opening.');
    }
  }
  for (const p of g.interior) if (!rooms.has(p.room)) messages.push((p.name || p.id)+' references a missing room.');
  for (const p of [...g.exterior,...g.interior]) {
    if (!project.materials[p.material]) messages.push((p.name || p.id)+' uses an unknown material.');
    if (!p.box && !p.vertices?.length) messages.push((p.name || p.id)+' has no visible shape.');
    if (p.box && p.box.slice(3).some((q,i) => !Number.isFinite(q) || q<=p.box[i])) messages.push((p.name || p.id)+' needs positive box dimensions.');
  }
  for (const p of g.interactions) {
    const room = rooms.get(p.room), label = p.label || p.id;
    if (!room) messages.push(label+' references a missing room.');
    else if (!insideConvex(room.outline,pair(p.point)) || p.point[2]<room.floor-EPS || p.point[2]>room.ceiling+EPS) messages.push(label+' sits outside its room.');
    if (!project.actions?.actions?.[p.action]) messages.push(label+' needs an action definition.');
    if (list(p.parts).some((id) => !faces.has(id))) messages.push(label+' references a missing fixture.');
  }
  return [...new Set(messages)];
}
