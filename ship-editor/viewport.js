import { bakeGeometry, getTransform, partOffsetPosition } from './model.js';
import { beetleTravel, beetleWheels, solveBeetleStance } from '../src/flight/beetle-suspension.js';
import { beetleCanopy } from '../src/flight/models.js';
import { getSurface, materialTile, surfaceUV } from './surfaces.js';
import {
  chamberFaces, deckThresholds, exteriorFaces, fitCanopy, hatchLeaves, partFaces,
  pressureSeals, rollerShutter, THICKNESS,
} from '../proposals/glassjack/structure.js';

const NEAR = .08;
const FLOOR_EPS = .015;
const TAU = Math.PI * 2;
const AXES = ['#ee8b78', '#78c6df', '#deb26b'];
const clamp = (n,a,b) => Math.max(a, Math.min(b,n));
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const add = (a,b) => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul = (a,n) => [a[0]*n,a[1]*n,a[2]*n];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit = (v) => mul(v,1/(Math.hypot(...v)||1));
const midpoint = (a,b) => mul(add(a,b),.5);
const keyOf = (ref) => ref && `${ref.kind}:${ref.id}`;
const wrap = (n,m) => (n%m+m)%m;
const edge = (a,b,x,y) => (b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]);

function surfaceFor(project, ref, face, channel, source = face) {
  const key = channel ? `room:${ref.id}:${channel}` : ref.id;
  const finish = { ...project.surfaces?.[key], ...source.surface };
  if (source.material !== face.material || !finish.material) finish.material=face.material;
  return finish;
}

function rotationAt(pivot, angle, a, b) {
  const cos=Math.cos(angle),sin=Math.sin(angle);
  return (p)=>{
    const shifted=[...p],u=p[a]-pivot[a],v=p[b]-pivot[b];
    shifted[a]=pivot[a]+u*cos-v*sin;
    shifted[b]=pivot[b]+u*sin+v*cos;
    return shifted;
  };
}

function fitPoint(p,g) {
  if (g.canopyProfile) return fitCanopy(p,g.canopyProfile);
  const r = g.canopyRake;
  if (!r || !Number.isFinite(r.end-r.start) || r.end===r.start) return p;
  const weight = clamp((p[0]-r.start)/(r.end-r.start),0,1);
  const taper=clamp((p[2]-1.05)/1.9,0,1);
  return [p[0]+weight*((r.atDeck ?? r.deck)-(r.perMeter ?? r.rake)*p[2]),
    p[1]*(1-weight*(r.roofTaper || 0)*taper),p[2]];
}

function measure(points) {
  if (!points.length) return { lo:[-3,-2,0],hi:[3,2,2.2] };
  const lo = [...points[0]], hi = [...lo];
  for (const p of points) for (let k=0;k<3;k++) {
    lo[k] = Math.min(lo[k],p[k]);
    hi[k] = Math.max(hi[k],p[k]);
  }
  return {lo,hi};
}

function clipPolygon(points, signed) {
  const out = [];
  for (let i=0;i<points.length;i++) {
    const a=points[i],b=points[(i+1)%points.length],d1=signed(a),d2=signed(b);
    if(d1>=0) out.push(a);
    if((d1>=0)!==(d2>=0)){
      const t=d1/(d1-d2);
      out.push(a.map((x,k)=>x+(b[k]-x)*t));
    }
  }
  return out;
}

function doorPart(portal, pos, material, floor) {
  const hatch = {...portal,bottom:floor,top:floor+portal.height};
  const opened = clamp(Number(pos)||0,0,1);
  const leaves = hatchLeaves(hatch,THICKNESS.pressureDoor,material);
  const faces = leaves.flatMap((l)=>l.faces.map((f)=>({
    ...f, vertices:f.vertices.map((p)=>add(p,mul(l.travel,opened))),
  })));
  const seals=pressureSeals(hatch,THICKNESS.pressureDoor);
  return opened ? faces : faces.concat(seals.map((f)=>({
    ...f,vertices:f.vertices.map((p)=>add(p,[0,0,floor])),
  })));
}

function boxPoints(p) {
  if (p.box) return [p.box.slice(0,3),p.box.slice(3)];
  return p.vertices || [];
}

function armedResult(project,runtime) {
  const states = runtime?.nodes || {};
  const indexed = new Map();
  for (const node of project.nodes || []) {
    if (!node.ref || !states[node.id]) continue;
    const result = {...states[node.id],ref:node.ref,config:node.config || {}};
    indexed.set(keyOf(node.ref),result);
  }
  for(const result of [...indexed.values()]) {
    for(const child of project.components?.[result.ref.id] || []) {
      if(!indexed.has(keyOf(child))) indexed.set(keyOf(child),result);
    }
  }
  return indexed;
}

function travelFor(state) {
  if (!(state?.active && ['servo','door','shutters'].includes(state.type))) return undefined;
  const travel=state.config?.travel;
  if (Array.isArray(travel) && travel.length===3 && travel.every(Number.isFinite)) return travel;
  if (state.type==='shutters') return [0,0,.38];
  return state.type==='door' ? [0,.85,0] : [.35,0,0];
}

function viewAboveDeck(options,floor,activeFloor) {
  return options.mode==='deck' && Number.isFinite(activeFloor) && floor>activeFloor+.01;
}

function enclosureCenter(room,z) {
  return [...room.outline.reduce(([sx,sy],[x,y])=>[
    sx+x/room.outline.length,sy+y/room.outline.length,
  ],[0,0]),z];
}

function roomOutward(room,segment) {
  const [a,b]=segment;
  const n=unit([b[1]-a[1],a[0]-b[0],0]);
  const mid=midpoint([...a,0],[...b,0]);
  return dot(sub(mid,enclosureCenter(room,0)),n)<0 ? mul(n,-1) : n;
}

function canopyTargets(project, options) {
  const targets = new Set(options.openCanopies);
  const states = options.runtime?.nodes || {};
  for (const binding of project?.geometry.nativeBindings || []) {
    if (binding.canopy && states[binding.nodes?.access]?.outputs?.canopy) targets.add(binding.canopy.fixture);
  }
  return targets;
}

function motionAt(motion, now) {
  if (!motion.duration) return motion.to;
  const elapsed = clamp((now - motion.start) / motion.duration, 0, 1);
  const eased = elapsed * elapsed * (3 - 2 * elapsed);
  return motion.from + (motion.to - motion.from) * eased;
}

function travelTo(previous, to, now, seconds, start = now) {
  if (previous?.to === to) return previous;
  const from = previous ? motionAt(previous, now) : to;
  const duration = from === to ? 0 : Math.max(130, seconds * 1000 * Math.abs(from - to));
  return { from, to, start: Math.max(now, start), duration };
}

function roverPreview(project, options) {
  const poses = new Map(), stances = new Map();
  const states = options.runtime?.nodes || {};
  for (const binding of project.geometry.nativeBindings || []) {
    const rig = binding.suspension;
    const deployed = states[binding.nodes?.rover]?.outputs?.deployed;
    const lowered = options.stanceTravel?.get(binding.id);
    if (!rig || (!deployed && !lowered)) continue;
    const terrain = (deployed && options.roverTerrain?.get(binding.id)) || [];
    const stance = solveBeetleStance(terrain.map((height) => height / rig.scale), lowered);
    stances.set(binding.id, stance);
    for (const { index, tire, arm } of rig.wheelStations) {
      const { center, travel } = stance.wheels[index];
      const offset = mul(sub(center, beetleWheels[index].center), rig.scale);
      poses.set(tire, { offset, travel });
      poses.set(arm, { travel });
    }
  }
  return { poses, stances };
}

function nativeTravel(geometry,rooms,options,stances) {
  const states=options.runtime?.nodes || {};
  const offsets=new Map();
  for(const binding of geometry.nativeBindings || []) {
    if(binding.kind!=='rover') continue;
    const hatch=geometry.portals.find((p)=>p.id===binding.hatch);
    const room=rooms.get(binding.room);
    if(!hatch || !room) continue;
    const lowered=states[binding.nodes?.lift]?.active;
    const deployed=states[binding.nodes?.rover]?.outputs?.deployed;
    const n=roomOutward(room,hatch.segment);
    const drop=lowered ? -.40 : 0;
    for(const id of binding.liftParts || []) offsets.set(id,[0,0,drop]);
    const ride = (stances.get(binding.id)?.body || 0) * (binding.suspension?.scale || 0);
    const shift = add(mul(n,deployed ? 4.05 : 0),[0,0,drop + ride]);
    for(const id of binding.roverParts || []) offsets.set(id,shift);
    if(binding.access?.interaction) offsets.set(binding.access.interaction,shift);
  }
  return offsets;
}

function ladderFaces(well) {
  const {lo,hi}=measure(well.outline.map(([x,y])=>[x,y,0]));
  const axis=well.ladderWall?.endsWith('x') ? 0 : 1;
  const rail=1-axis, edge=well.ladderWall?.startsWith('+') ? hi[axis]-.085 : lo[axis]+.085;
  const middle=(lo[rail]+hi[rail])*.5;
  const offset=Math.min(.26,(hi[rail]-lo[rail])*.32);
  const low=well.floor, high=well.ceiling+.19;
  function bar(u,v,z0,z1,material) {
    const a=[],b=[];
    a[axis]=edge-.032;b[axis]=edge+.032;
    a[rail]=middle+u;b[rail]=middle+v;
    return partFaces({ box:[...a,z0,...b,z1], material,bevel:false });
  }
  const face=bar(-offset-.031,-offset+.03,low,high,'terminal_trim')
    .concat(bar(offset-.031,offset+.03,low,high,'terminal_trim'));
  for(let z=low+.24;z<high-.15;z+=.27) {
    face.push(...bar(-offset,offset,z-.022,z+.022,'hazard_bevel'));
  }
  return face;
}

function exhaustFaces({p,d,r}, thrust) {
  const axis=unit(d);
  const right=unit(cross(axis,[0,1,0]));
  const up=cross(axis,right);
  const reach=(1.1+thrust*1.55)*Math.max(.3,r);
  const ring=Array.from({length:8},(_,n)=>{
    const a=n*TAU/8;
    return add(p,mul(add(mul(right,Math.cos(a)),mul(up,Math.sin(a))),r*.9));
  });
  return ring.map((edge,n)=>({
    vertices:[edge,ring[(n+1)%ring.length],add(p,mul(axis,reach))],
    shade:1.1,material:'engine-torch',
  }));
}

function canopyPose(project, ref, angle, shift = [0,0,0]) {
  const origin = partOffsetPosition(project,ref,[0,0,0]);
  const hinge = add(origin,shift);
  const basis = [0,1,2].map((index) => sub(partOffsetPosition(project,ref,[0,1,2].map((i)=>Number(i===index))),origin));
  const dual = basis.map((_,i)=>cross(basis[(i+1)%3],basis[(i+2)%3]));
  const determinant = dot(basis[0],dual[0]);
  if (Math.abs(determinant) < 1e-10) return undefined;
  const rotate = rotationAt([0,0,0],angle,0,2);
  return (point) => {
    const offset = sub(point,hinge);
    const local = rotate(dual.map((axis)=>dot(offset,axis) / determinant));
    return basis.reduce((sum,axis,i)=>add(sum,mul(axis,local[i])),hinge);
  };
}

function compileScene(project, selection, options, { rover, g }) {
  const rooms = g.rooms || [];
  const rmap = new Map(rooms.map((r)=>[r.id,r]));
  const portals = g.portals || [], windows = g.windows || [];
  const moved = armedResult(project,options.runtime);
  const nativeOffsets = nativeTravel(g,rmap,options,rover.stances);
  const lampPower = new Map();
  const canopyPoses = new Map();
  for (const [id, travel] of options.canopyTravel || []) {
    if (!travel) continue;
    const ref = {kind:'interior',id};
    canopyPoses.set(id,canopyPose(project,ref,travel * beetleCanopy.openDegrees * Math.PI / 180,nativeOffsets.get(id)));
  }
  for (const binding of g.nativeBindings || []) for (const lamp of Object.values(binding.lighting || {})) {
    lampPower.set(lamp.fixture, Boolean(options.runtime?.nodes?.[lamp.light]?.outputs.active));
  }
  const focused = options.room && options.room !== 'all' ? options.room : null;
  const visible = (room) => (!options.walkRooms || options.walkRooms.has(room)) && (!focused || room===focused);
  const refByIndex = [null], indexOf = new Map(), faces = [], anchors = [];
  const materialCache = new Map();
  const scenePoints = [];
  const open = options.cutaway !== false && rooms.length>0;
  const ambient = ({ NIGHT:.63, WATCH:1, WORK:1.16 })[options.runtime?.cabin?.lighting] ?? 1;
  const selectedKey = keyOf(selection);
  const fit = (p)=>fitPoint(p,g);
  const lightLevel = new Map();
  if (g.preview?.localLighting) for (const part of g.interior) {
    if (!visible(part.room) || !part.id.endsWith('-work-strip') && !part.id.endsWith('-emergency')) continue;
    if (moved.get('interior:'+part.id)?.active) {
      lightLevel.set(part.room,Math.max(lightLevel.get(part.room) || 0,part.id.endsWith('-emergency') ? .45 : 1.08));
    }
  }
  const fixtureRooms = g.preview?.localLighting ? new Map(g.interior.map((p)=>[p.editorId || p.id,p.room])) : null;

  function index(ref) {
    const k = keyOf(ref);
    if (indexOf.has(k)) return indexOf.get(k);
    const n = refByIndex.length;
    indexOf.set(k,n);
    refByIndex.push(ref);
    return n;
  }

  function getTexture(id) {
    if(materialCache.has(id)) return materialCache.get(id);
    const data = project.materials[id];
    let tile = null;
    if (data) {
      try { tile=materialTile(data); } catch { /* Invalid texture does not erase its component. */ }
    }
    const texture = { data:data || {}, tile };
    materialCache.set(id,texture);
    return texture;
  }

  function addFace(f,ref,{surface,level,shift=[0,0,0],light,cap=Infinity,pose,tone,alpha,bounds=true}={}) {
    if (!f.vertices?.length || f.vertices.length<3) return;
    const source = f.textureVertices || f.vertices;
    const base = source[0];
    const u = unit(sub(source[1],base));
    let n = [0,0,0];
    for (let i=2;i<source.length && !Math.hypot(...n);i++) n=unit(cross(u,sub(source[i],base)));
    if (!Math.hypot(...n)) return;
    const v = unit(cross(n,u));
    const material = surface?.material || f.material || 'steel';
    const {data,tile} = getTexture(material);
    const unitSize = Math.max(.01,Number(data.tileMeters)||1);
    const repeat = data.projection !== 'fit';
    const baseUV = source.map((p)=>{
      const local = sub(p,base);
      return [dot(local,u),dot(local,v)];
    });
    const lo = [Math.min(...baseUV.map((p)=>p[0])),Math.min(...baseUV.map((p)=>p[1]))];
    const hi = [Math.max(...baseUV.map((p)=>p[0])),Math.max(...baseUV.map((p)=>p[1]))];
    const repetitions = typeof f.scale==='number' ? f.scale : 1;
    const transform = surface || {rotation:0,scale:[1,1],offset:[0,0]};
    let vertices = f.vertices.map((p)=>{
      const local=sub(p,base);
      let a=dot(local,u),b=dot(local,v);
      if (repeat) { a=a*repetitions/unitSize; b=b*repetitions/unitSize; }
      else { a=(a-lo[0])/(hi[0]-lo[0]||1); b=1-(b-lo[1])/(hi[1]-lo[1]||1); }
      const [s,t]=surfaceUV(a,b,transform);
      const q=add(p,shift);
      return [...fit(pose ? pose(q) : q),s,t];
    });
    if (Number.isFinite(cap)) vertices=clipPolygon(vertices,(p)=>cap-p[2]);
    if (vertices.length<3 || !vertices.every((p)=>p.every(Number.isFinite))) return;

    let shade = f.shade ?? (.68+Math.abs(n[0])*.08+Math.abs(n[1])*.03+Math.abs(n[2])*.2);
    if(ref && ref.kind!=='exterior') shade*=ambient;
    if (fixtureRooms && ref) {
      const room = ref.kind==='rooms' ? ref.id : ref.kind==='interior' ? fixtureRooms.get(ref.id) : null;
      if (room) shade *= lightLevel.get(room) ?? (rmap.get(room)?.use==='duct' ? .78 : .48);
    }
    const emission = clamp(Number(data.emissive)||0,0,1);
    shade = shade * (1-emission)+emission;
    if (light === true) shade=1.28;
    if (light === false) shade*=fixtureRooms ? .18 : .48;
    if(level!=null) shade*=level;
    const opacity=clamp(alpha ?? data.alpha ?? (material==='glass' ? .3 : material.includes('glass') ? .36 : 1),0,1);
    const colour = data.palette ? Object.values(data.palette).find((p)=>typeof p==='string'&&p.length>=7) : undefined;
    const fallback = tone ?? (typeof colour==='string'&&/^#[0-9a-f]{6}/i.test(colour)
      ? [1,3,5].map((start)=>Number.parseInt(colour.slice(start,start+2),16))
      : [92,118,132]);
    faces.push({vertices,tile,repeat,shade,opacity,fallback,id:ref ? index(ref) : 0,ref});
    if(bounds) scenePoints.push(...vertices.map((p)=>p.slice(0,3)));
  }

  const legacyID = g.landmarks?.outerHatchPortalId || 'outer-hatch';
  const collarParts=new Set(g.landmarks?.outerHatchExteriorParts || []);
  const legacyRoom=g.spots?.outer?.room || rooms.find((r)=>r.id==='airlock')?.id || rooms.at(-1)?.id;
  const outer = g.landmarks?.outerHatchSegment && !portals.some((p)=>p.id===legacyID)
    ? { id:legacyID,room:legacyRoom,outer:true,
      segment:g.landmarks.outerHatchSegment, outerSegment:g.landmarks.outerHatchOuterSegment,
      bottom:g.landmarks.outerHatchBottom ?? 0,top:g.landmarks.outerHatchHeight }
    : null;
  const passage = portals.map((p)=>{
    const bottom=rmap.get(p.a)?.floor ?? 0;
    const exterior=p.b===null || p.seal==='outer';
    let outerSegment;
    if(exterior && rmap.has(p.a)){
      const n=roomOutward(rmap.get(p.a),p.segment);
      outerSegment=p.segment.map((v)=>add([...v,0],mul(n,p.outerDepth ?? .24)).slice(0,2));
    }
    return { ...p,bottom,top:bottom+p.height,outer:exterior,room:p.a,outerSegment };
  });
  const shellPortals = passage.filter((p)=>!p.outer).map((p)=>({...p,height:p.top}));
  const apertures = [...windows.map((w)=>({...w,window:true,outerFaces:[w.id]})),
    ...passage.filter((p)=>p.outer),...(outer ? [outer] : [])];
  if (outer) passage.push(outer);
  const thresholds = passage.length ? deckThresholds(passage.slice(0,-1),passage.at(-1)) : [];
  const ladderWells=g.ladders || [];
  const planes={
    deck:[...(g.deckWindows || []),...ladderWells.map((p)=>({...p,room:p.b,outerFaces:[p.id]}))],
    overhead:[...(g.overheadWindows || []),...ladderWells.map((p)=>({...p,room:p.a,outerFaces:[p.id]}))],
  };
  const deckFloor=options.floor ?? (focused ? rmap.get(focused)?.floor : null);
  for(const room of rooms.filter((r)=>visible(r.id))) {
    if (viewAboveDeck(options,room.floor,deckFloor)) continue;
    const ref={kind:'rooms',id:room.id};
    const cap = open ? room.floor+Math.min(.92,(room.ceiling-room.floor)*.41) : Infinity;
    const subfaces=chamberFaces(room,shellPortals,apertures,thresholds,planes);
    for(const face of subfaces){
      const isLevel = face.vertices.every((p)=>Math.abs(p[2]-face.vertices[0][2])<FLOOR_EPS);
      const z = face.vertices[0][2];
      const band = isLevel && Math.abs(z-room.floor)<FLOOR_EPS ? 'floor'
        : isLevel && Math.abs(z-room.ceiling)<FLOOR_EPS ? 'ceiling'
        : face.material===room.wallMaterial ? 'wall' : null;
      const explicit = band ? room[band+'Surface'] : null;
      const surface=band ? {
        ...surfaceFor(project,ref,face,band),
        material:room[band+'Material'] || face.material,
        ...explicit,
      } : null;
      addFace(face,ref,{surface,cap});
    }
  }
  for(const t of thresholds) {
    if (!t.rooms.some(visible)) continue;
    const ref=outer?.id===t.id ? {kind:'rooms',id:outer.room} : {kind:'portals',id:t.id};
    for(const f of t.faces) addFace(f,ref);
  }
  for(const p of portals) {
    if ((!visible(p.a) && !visible(p.b)) || viewAboveDeck(options,rmap.get(p.a)?.floor,deckFloor)) continue;
    const ref={kind:'portals',id:p.id};
    const runtime=moved.get(keyOf(ref));
    const floor = rmap.get(p.a)?.floor ?? 0;
    const position=options.runtime?.openDoors?.[p.id] ?? runtime?.position;
    if ((p.seal || runtime?.type==='door' || p.door) && !(p.id===legacyID && collarParts.size)) {
      const material = p.material || 'brushed_panel';
      const faces=doorPart(p,position,material,floor);
      for(const f of faces) addFace(f,ref,{surface:f.material===material ? surfaceFor(project,ref,f) : null});
    }
    const center=midpoint([...p.segment[0],floor+.33],[...p.segment[1],floor+.33]);
    anchors.push({ref, point:fit(center), tint:position ? '#82dab0' : '#e1b47a',type:'door'});
  }
  for(const p of ladderWells) {
    if(!visible(p.a) && !visible(p.b)) continue;
    if(viewAboveDeck(options,p.floor,deckFloor)) continue;
    const ref={kind:'ladders',id:p.id};
    for(const f of ladderFaces(p)) addFace(f,ref);
    const {lo,hi}=measure(p.outline.map(([x,y])=>[x,y,p.ceiling]));
    anchors.push({ref,point:fit(midpoint(lo,hi)),tint:'#deb26b',type:'ladder'});
  }
  const hullFacesByID=new Map((g.exterior || []).map((f)=>[f.id,f]));
  const windowByPart=new Map();
  for(const w of windows) {
    if (!visible(w.room) || viewAboveDeck(options,rmap.get(w.room)?.floor,deckFloor)) continue;
    const ref={kind:'windows',id:w.id};
    const state=moved.get(keyOf(ref));
    const [a,b]=w.segment;
    const material=w.material || 'laminated_glass';
    const width=Math.hypot(a[0]-b[0],a[1]-b[1]);
    const panes=(w.outerFaces || []).map((id)=>hullFacesByID.get(id)).filter((p)=>p?.material?.includes('glass'));
    for(const pane of panes) windowByPart.set(pane.id,w);
    if (!panes.length || open) {
      const [from,to]=w.outerSegment || w.segment;
      const bottom=w.outerBottom ?? w.bottom, top=w.outerTop ?? w.top;
      const clear={material,vertices:[[...from,bottom],[...to,bottom],[...to,top],[...from,top]]};
      const geometry=panes.length
        ? panes.filter((p)=>keyOf({kind:'exterior',id:p.editorId || p.id})!==selectedKey).flatMap(partFaces)
        : [clear];
      for(const f of geometry) addFace(f,ref,{surface:{
        ...getSurface(project,ref,f.material),
        material:project.surfaces?.[ref.id]?.material || w.material || f.material,
      }});
    }
    if((state?.type==='shutters' || options.runtime?.shutters!=null) && width>.16) {
      const kit=rollerShutter(w);
      for(const f of kit.fixed) addFace(f,ref);
      if(options.runtime?.shutters ?? state?.position) for(const f of kit.moving) addFace(f,ref);
    }
    anchors.push({ref,point:fit(midpoint([...a,(w.bottom+w.top)/2],[...b,(w.bottom+w.top)/2])),tint:'#88cadf',type:'window'});
  }
  for(const p of g.interior || []) {
    if(!visible(p.room) || viewAboveDeck(options,rmap.get(p.room)?.floor,deckFloor)) continue;
    const ref={kind:'interior',id:p.editorId || p.id};
    const state=moved.get(keyOf(ref));
    const shift=nativeOffsets.get(ref.id) || travelFor(state);
    const light=p.roverLamp && lampPower.has(ref.id) ? lampPower.get(ref.id)
      : state?.type==='light' ? state.active : undefined;
    const level=state?.type==='light' && state.active && Number.isFinite(state.position)
      ? .7+state.position*.3
      : state?.type==='equipment' && !state.active ? .75 : undefined;
    const room=rmap.get(p.room);
    const shell=room ? {depth:.024,facing:enclosureCenter(room,room.floor+1.36),...p} : p;
    const parts=partFaces(shell);
    for(const f of parts) addFace(f,ref,{surface:surfaceFor(project,ref,f,null,p),light,level,shift,pose:canopyPoses.get(ref.id)});
  }

  const exterior=g.exterior || [];
  const localHull=options.walkRooms ? exterior.filter((p)=>p.material?.includes('glass')) : exterior;
  const activeHull=open ? localHull.filter((p)=>keyOf({kind:'exterior',id:p.editorId || p.id})===selectedKey ||
    (collarParts.has(p.id) && visible(legacyRoom))) : localHull;
  const sources=new Map(activeHull.map((p)=>[p.id,p]));
  const hatchState=options.runtime?.outerHatch ?? options.runtime?.openDoors?.[legacyID] ??
    (options.runtime?.cabin ? options.runtime.cabin.outer==='OPEN' : moved.get(keyOf({kind:'portals',id:legacyID}))?.position) ?? 0;
  const hatchPose=hatchState && g.landmarks?.outerHatchHinge
    ? rotationAt(g.landmarks.outerHatchHinge,-1.60*hatchState,0,1) : null;
  const groups=options.runtime?.partGroups || {};
  const drives=options.runtime?.drives || {};
  const drivePoses=new Map(Object.values(drives).filter((d)=>d.transform || d.angle).map((d)=>[
    d.group,d.transform || rotationAt(d.pivot,d.angle,0,2),
  ]));
  const hullShell=exteriorFaces(activeHull.filter((p)=>!collarParts.has(p.id)),rooms);
  const collar=activeHull.filter((p)=>collarParts.has(p.id)).flatMap((p)=>partFaces(p).map((f)=>({...f,source:p.id})));
  for(const f of [...hullShell,...collar]) {
    const source=sources.get(f.source);
    const partRef={kind:'exterior',id:source?.editorId || f.source};
    const pane=windowByPart.get(f.source);
    const ref=pane && keyOf(partRef)!==selectedKey ? {kind:'windows',id:pane.id} : partRef;
    const drivePose=drivePoses.get(groups[partRef.id]);
    const state=moved.get(keyOf(partRef));
    const surface=pane && ref.kind==='windows'
      ? {...source?.surface,...project.surfaces?.[pane.id],material:project.surfaces?.[pane.id]?.material || pane.material || f.material}
      : surfaceFor(project,partRef,f,null,source || f);
    addFace(f,ref,{surface,shift:travelFor(state),
      pose:collarParts.has(f.source) ? hatchPose : drivePose,light:state?.type==='light' ? state.active : undefined});
  }
  if(!open) for(const d of Object.values(drives)) {
    if(d.thrust<.05) continue;
    for(const jet of d.exhausts || []) for(const f of exhaustFaces(jet,d.thrust)) {
      addFace(f,null,{tone:[100,218,245],alpha:Math.min(.32,d.thrust*.29),bounds:false});
    }
  }
  for(const a of g.interactions || []) {
    if(!visible(a.room) || !Array.isArray(a.point) || viewAboveDeck(options,rmap.get(a.room)?.floor,deckFloor)) continue;
    const ref={kind:'interactions',id:a.id};
    anchors.push({ref,point:fit(add(a.point,nativeOffsets.get(a.id) || [0,0,0])),tint:'#dcb177',type:'interaction'});
  }
  for (const binding of g.nativeBindings || []) {
    if (!rover.stances.has(binding.id) || !visible(binding.room)) continue;
    const terrain = options.roverTerrain?.get(binding.id) || [];
    const ride = rover.stances.get(binding.id).body * binding.suspension.scale;
    const hullRef = {kind:'interior',id:binding.rover};
    if (getTransform(project,hullRef)) {
      const shift = nativeOffsets.get(binding.rover);
      const vertices = [[-2.8,-2.6],[9,-2.6],[9,2.6],[-2.8,2.6]].map(([u,v])=>{
        const [x,y] = add(partOffsetPosition(project,hullRef,[u,v,0]),shift);
        return [x,y,rmap.get(binding.room).floor-.213];
      });
      addFace({vertices,material:'ground'},null,{tone:[48,53,55],bounds:false});
    }
    for (const { index, tire } of binding.suspension.wheelStations) {
      const ref = { kind: 'interior', id: tire };
      if (!getTransform(project,ref)) continue;
      const shift = nativeOffsets.get(tire);
      const [x,y] = add(partOffsetPosition(project,ref,rover.poses.get(tire).offset),shift);
      const z = getTransform(project,ref).position[2] + shift[2] - ride - binding.suspension.wheelRadius + (terrain[index] || 0);
      const support = { box:[x-.18,y-.13,z-.06,x+.18,y+.13,z], material:'graphite', bevel:false };
      for (const panel of partFaces(support)) addFace(panel,null,{bounds:false});
    }
  }
  for (const binding of g.nativeBindings || []) {
    const room = rmap.get(binding.room);
    if (!room || !visible(room.id) || viewAboveDeck(options,room.floor,deckFloor)) continue;
    const deployed = rover.stances.has(binding.id);
    const floor = room.floor + (deployed ? -.21 : 0);
    for (const [group, lamp] of Object.entries(binding.lighting || {})) {
      const ref = { kind: 'interior', id: lamp.fixture };
      if (!lampPower.get(lamp.fixture) || !getTransform(project,ref)) continue;
      const travel = group === 'floods' ? options.canopyTravel?.get(lamp.fixture) || 0 : 0;
      const rotate = travel
        ? rotationAt([0,0,0],travel * (binding.canopy?.openDegrees || 0) * Math.PI / 180,0,2) : (v) => v;
      for (const emitter of lamp.emitters) {
        const origin = partOffsetPosition(project,ref,rotate(emitter));
        const end = partOffsetPosition(project,ref,rotate(add(emitter,lamp.direction)));
        const p = add(origin,nativeOffsets.get(lamp.fixture) || [0,0,0]);
        const dir = unit(sub(end,origin));
        if (dir[2] >= -.025) continue;
        const reach = (floor - p[2]) / dir[2];
        if (reach <= 0 || reach > lamp.range) continue;
        const along = unit([dir[0],dir[1],0]);
        const across = [-along[1],along[0],0];
        const center = add(p,mul(dir,reach));
        const width = Math.min(1.75,reach * lamp.spread);
        const ellipse = (size,z) => Array.from({length:16},(_,i)=>{
          const a = i*Math.PI/8;
          const point = add(center,add(mul(along,Math.cos(a)*width*size*1.5),mul(across,Math.sin(a)*width*size)));
          return [point[0],point[1],floor+z];
        });
        for (let layer=0;layer<3;layer++) {
          let vertices = ellipse(1-layer*.21,.008+layer*.002);
          if (!deployed) for (let i=0;i<room.outline.length;i++) {
            const a=room.outline[i],b=room.outline[(i+1)%room.outline.length];
            vertices=clipPolygon(vertices,(point)=>edge(a,b,point[0],point[1]));
          }
          addFace({vertices,material:'lamp-spill'},null,{tone:[254,231,166],alpha:.095,bounds:false});
        }
      }
    }
  }
  if (!scenePoints.length) for(const part of exterior) scenePoints.push(...boxPoints(part).map(fit));
  for(const a of anchors) index(a.ref);

  const nodeByID = new Map((project.nodes || []).map((n)=>[n.id,n]));
  const wires = [];
  const pointOf=(node)=>{
    if(!node?.ref) return null;
    const p = getTransform(project,node.ref)?.position;
    return p ? fit(add(p,nativeOffsets.get(node.ref.id) || [0,0,0])) : null;
  };
  for(const link of project.links || []) {
    const from=pointOf(nodeByID.get(link.from)),to=pointOf(nodeByID.get(link.to));
    if(!from || !to) continue;
    const signal=Boolean(options.runtime?.nodes?.[link.from]?.outputs?.[link.output]);
    wires.push({from,to,signal});
  }
  return {g,faces,refByIndex,indexOf,anchors,wires,nativeOffsets,points:scenePoints,bounds:measure(scenePoints)};
}

function pivotOfFaces(polygons) {
  let total = 0, weighted = [0, 0, 0];
  for (const [a, ...rest] of polygons) for (let i = 1; i < rest.length; i++) {
    const b = rest[i - 1], c = rest[i];
    const area = Math.hypot(...cross(sub(b, a), sub(c, a)));
    weighted = add(weighted, mul(add(add(a, b), c), area / 3));
    total += area;
  }
  return total > 0 ? mul(weighted, 1 / total) : null;
}

function selectionFaces(project, scene, ref) {
  const keys = new Set([keyOf(ref)]);
  for (const child of project.components?.[ref.id] || []) keys.add(keyOf(child));
  if (ref.kind === 'interior') for (const binding of scene.g.nativeBindings || []) {
    const parts = ref.id === binding.rover ? binding.roverParts : ref.id === binding.lift ? binding.liftParts : [];
    for (const id of parts || []) keys.add(keyOf({ kind: 'interior', id }));
  }
  return scene.faces.filter((face) => keys.has(keyOf(face.ref))).map((face) => face.vertices);
}

function selectionPivot(project, scene, ref) {
  if (!ref) return null;
  if (ref.kind === 'rooms') {
    const room = scene.g.rooms.find((item) => item.id === ref.id);
    if (room?.outline.length >= 3) {
      const z = (room.floor + room.ceiling) / 2;
      const pivot = pivotOfFaces([room.outline.map(([x, y]) => [x, y, z])]);
      if (pivot) return fitPoint(pivot, scene.g);
    }
  }
  return pivotOfFaces(selectionFaces(project, scene, ref))
    || scene.anchors.find((anchor) => keyOf(anchor.ref) === keyOf(ref))?.point
    || viewPosition(project, scene, ref);
}

function viewPosition(project, scene, ref) {
  const position = getTransform(project, ref)?.position;
  return position ? fitPoint(position, scene.g) : null;
}

function orbitBasis({ yaw, pitch }) {
  const forward = [Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch)];
  const right = [-Math.sin(yaw), Math.cos(yaw), 0];
  return [forward, right, cross(forward, right)];
}

const walkthroughStars = Array.from({length:420},(_,i)=>{
  const a=i*2.399963229728653, z=1-2*(i+.5)/420, r=Math.sqrt(1-z*z);
  return [r*Math.cos(a),r*Math.sin(a),z];
});

function makeCamera(view,width,height,eye) {
  const [cx,cy,cz] = view.target;
  const focal = Math.min(width,height)*(eye ? .92 : 1.24);
  if(view.mode==='deck'){
    const scale=focal/view.distance;
    const z=cz+Math.max(64,view.distance*4);
    return {
      perspective:false,scale,
      direction:(p)=>[(p[0]-cx)*scale,(p[1]-cy)*scale,z-p[2]],
      screen:(q)=>[width*.5+q[0],height*.5+q[1],q[2]],
      pan:(dx,dy)=>[-dx/scale,-dy/scale,0],
    };
  }
  const [direction,right,up]=orbitBasis(eye || view);
  const position=eye?.position || sub(view.target,mul(direction,view.distance));
  const scale=focal/view.distance;
  return {
    perspective:true,scale,position,
    direction:(p)=>{
      const ray=sub(p,position);
      return [dot(ray,right),dot(ray,up),dot(ray,direction)];
    },
    screen:(q)=>[width*.5+focal*q[0]/q[2],height*.5-focal*q[1]/q[2],q[2]],
    pan:(dx,dy)=>add(mul(right,-dx/scale),mul(up,dy/scale)),
  };
}

function depthSortFaces(scene,camera) {
  const opaque=[], transparent=[];
  for(const face of scene.faces) {
    let vertices=face.vertices.map((p)=>[...camera.direction(p.slice(0,3)),p[3],p[4]]);
    if(camera.perspective) vertices=clipPolygon(vertices,(p)=>p[2]-NEAR);
    if(vertices.length<3) continue;
    const points=vertices.map((q)=>[...camera.screen(q),q[3],q[4]]);
    const depth=vertices.reduce((sum,p)=>sum+p[2],0)/vertices.length;
    (face.opacity>=.99 ? opaque : transparent).push({face,points,depth});
  }
  opaque.sort((a,b)=>a.depth-b.depth);
  transparent.sort((a,b)=>b.depth-a.depth);
  return [...opaque,...transparent];
}

function triangle(a,b,c,face,camera,context) {
  const area=edge(a,b,c[0],c[1]);
  if (Math.abs(area)<.0001) return;
  const { pixels,depth,picks,width,height }=context;
  const minX=Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0])-.5));
  const maxX=Math.min(width-1,Math.floor(Math.max(a[0],b[0],c[0])-.5));
  const minY=Math.max(0,Math.ceil(Math.min(a[1],b[1],c[1])-.5));
  const maxY=Math.min(height-1,Math.floor(Math.max(a[1],b[1],c[1])-.5));
  const inv=1/area;
  const dx0=(b[1]-c[1])*inv;
  const dx1=(c[1]-a[1])*inv;
  const dz=[a[2],b[2],c[2]];
  const k=camera.perspective ? dz.map((d)=>1/d) : [1,1,1];
  const u=[a[3]*k[0],b[3]*k[1],c[3]*k[2]];
  const v=[a[4]*k[0],b[4]*k[1],c[4]*k[2]];
  const tile=face.tile, shade=face.shade, opacity=face.opacity;
  for(let y=minY;y<=maxY;y++){
    let w0=edge(b,c,minX+.5,y+.5)*inv;
    let w1=edge(c,a,minX+.5,y+.5)*inv;
    for(let x=minX;x<=maxX;x++,w0+=dx0,w1+=dx1){
      const w2=1-w0-w1;
      if(w0<-.00001 || w1<-.00001 || w2<-.00001) continue;
      const off=y*width+x;
      const den=w0*k[0]+w1*k[1]+w2*k[2];
      const z=camera.perspective ? 1/den : w0*dz[0]+w1*dz[1]+w2*dz[2];
      if(z >= depth[off]-.00005) continue;
      let alpha=opacity,r=face.fallback[0],g=face.fallback[1],b=face.fallback[2];
      if(tile){
        const tx=(w0*u[0]+w1*u[1]+w2*u[2])/den;
        const ty=(w0*v[0]+w1*v[1]+w2*v[2])/den;
        const U=Math.floor(tx*tile.width),V=Math.floor(ty*tile.height);
        const i=face.repeat ? wrap(U,tile.width) : clamp(U,0,tile.width-1);
        const j=face.repeat ? wrap(V,tile.height) : clamp(V,0,tile.height-1);
        const m=(j*tile.width+i)*4;
        r=tile.rgba[m];g=tile.rgba[m+1];b=tile.rgba[m+2];
        alpha*=tile.rgba[m+3]/255;
      }
      if(alpha<=.01) continue;
      const p=off*4;
      if(alpha>=.99){
        depth[off]=z;
        picks[off]=face.id;
        pixels[p]=r*shade; pixels[p+1]=g*shade; pixels[p+2]=b*shade;
      }else{
        if(alpha>.17 && face.id) picks[off]=face.id;
        pixels[p]=pixels[p]*(1-alpha)+r*shade*alpha;
        pixels[p+1]=pixels[p+1]*(1-alpha)+g*shade*alpha;
        pixels[p+2]=pixels[p+2]*(1-alpha)+b*shade*alpha;
      }
    }
  }
}

function gridLines(ctx,camera,view,bounds,width,height) {
  const step = camera.scale<4 ? 5 : camera.scale<10 ? 2 : 1;
  const reach = Math.min(180,Math.max(20,view.distance*1.66));
  const [x,y]=view.target;
  const bottom = bounds.lo[2]-.08;
  function line(from,to,weight){
    let points=[camera.direction(from),camera.direction(to)];
    if(camera.perspective){
      if(points.every((p)=>p[2]<NEAR)) return;
      if(points[0][2]<NEAR || points[1][2]<NEAR){
        const [a,b]=points;
        const t=(NEAR-a[2])/(b[2]-a[2]);
        const intersection=a.map((v,k)=>v+(b[k]-v)*t);
        points[points[0][2]<NEAR?0:1]=intersection;
      }
    }
    const [a,b]=points.map(camera.screen);
    ctx.strokeStyle=weight===2 ? '#365a69' : weight===1 ? '#273c49' : '#1b2b36';
    ctx.beginPath();
    ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
  }
  for(let i=Math.floor((x-reach)/step)*step;i<x+reach;i+=step) line([i,y-reach,bottom],[i,y+reach,bottom],i===0?2:i%(step*5)===0?1:0);
  for(let i=Math.floor((y-reach)/step)*step;i<y+reach;i+=step) line([x-reach,i,bottom],[x+reach,i,bottom],i===0?2:i%(step*5)===0?1:0);
}

export function createViewport(canvas,{onSelect=()=>{},onDrag=()=>{},onChangeView=()=>{},resolution=[640,380]}={}) {
  canvas.width=resolution[0];
  canvas.height=resolution[1];
  const width=canvas.width,height=canvas.height;
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  if(!ctx) throw new Error('Canvas 2D is required by the viewport.');
  canvas.style.touchAction='none';
  const view={mode:'orbit',distance:21,yaw:2.06,pitch:.66,target:[0,0,1]};
  let project,selection=null,options={},scene=null,compiled=false,prepared;
  const context={width,height,depth:new Float32Array(width*height),picks:new Uint32Array(width*height),pixels:null};
  let pointer=null,requested=0,needsFit=true,handles=[],targets=[];
  let canopyMotion = new Map(), stanceMotion = new Map(), eye = null;

  function schedule(){
    if(!requested) requested=requestAnimationFrame(draw);
  }

  function build(){
    if(!project) return;
    if(!compiled){
      if(!prepared) {
        const rover=roverPreview(project,options);
        prepared={rover,g:(!rover.poses.size && options.walkGeometry) || bakeGeometry(project,{roverPoses:rover.poses})};
      }
      scene=compileScene(project,selection,options,prepared);
      compiled=true;
    }
    if(needsFit) fitBounds();
  }

  function fitBounds(){
    const {lo,hi}=scene.bounds;
    view.target=midpoint(lo,hi);
    const dims = sub(hi,lo);
    if(view.mode==='deck'){
      view.distance=Math.max(3,dims[0]*height/width,dims[1])*1.65;
    }else{
      const focal=Math.min(width,height)*1.24;
      const [heading,right,up]=orbitBasis(view);
      let distance=3.5;
      for(const p of scene.points) {
        const q=sub(p,view.target);
        const fitX=Math.abs(dot(q,right))*focal/(width*.43);
        const fitY=Math.abs(dot(q,up))*focal/(height*.40);
        distance=Math.max(distance,Math.max(fitX,fitY)-dot(q,heading));
      }
      view.distance=distance;
    }
    needsFit=false;
  }

  function overlay(camera){
    targets=[];
    if(options.wires!==false && scene.wires.length){
      ctx.lineWidth=1.35;
      for(const wire of scene.wires){
        const a=camera.direction(wire.from),b=camera.direction(wire.to);
        if(a[2]<NEAR || b[2]<NEAR) continue;
        const s=camera.screen(a),t=camera.screen(b);
        ctx.strokeStyle=wire.signal ? '#81e1b8' : '#6592a9';
        ctx.setLineDash(wire.signal ? [] : [4,3]);
        ctx.beginPath();
        ctx.moveTo(s[0],s[1]);
        ctx.bezierCurveTo(s[0]+(t[0]-s[0])*.55,s[1],s[0]+(t[0]-s[0])*.45,t[1],t[0],t[1]);
        ctx.stroke();
        ctx.fillStyle=ctx.strokeStyle;
        for(const p of [s,t]){
          ctx.beginPath();ctx.arc(p[0],p[1],2.6,0,TAU);ctx.fill();
        }
      }
      ctx.setLineDash([]);
    }
    const selectionKey=keyOf(selection);
    for(const a of scene.anchors) {
      if(a.type==='window' && view.mode!=='deck' && keyOf(a.ref)!==selectionKey && !options.markers) continue;
      const q=camera.direction(a.point);
      if(q[2]<NEAR) continue;
      const [x,y,z]=camera.screen(q);
      const k=Math.floor(y)*width+Math.floor(x);
      if(x<0||x>=width||y<0||y>=height || z>context.depth[k]+.6) continue;
      const isSelected=keyOf(a.ref)===selectionKey;
      const r=isSelected?5:3.3;
      ctx.fillStyle='#13202a';
      ctx.strokeStyle=isSelected?'#f7cf88':a.tint;
      ctx.lineWidth=1;
      ctx.beginPath();
      ctx.moveTo(x,y-r);ctx.lineTo(x+r,y);ctx.lineTo(x,y+r);ctx.lineTo(x-r,y);
      ctx.closePath();ctx.fill();ctx.stroke();
      targets.push({ref:a.ref,x,y,r:r+3});
    }
    handles=[];
    if(!selection || !project) return;
    const trans=getTransform(project,selection);
    if(!trans?.position) return;
    const shift=scene.nativeOffsets.get(selection.id) || [0,0,0];
    const center=fitPoint(add(trans.position,shift),scene.g);
    const centerView=camera.direction(center);
    if(centerView[2]<NEAR) return;
    const a=camera.screen(centerView);
    const handleLength=Math.max(.36,35/camera.scale);
    ctx.lineWidth=1.6;
    for(let axis=0;axis<(view.mode==='deck'?2:3);axis++){
      const base=trans.position.map((x,i)=>i===axis?x+handleLength:x);
      const where=camera.direction(fitPoint(add(base,shift),scene.g));
      if(where[2]<NEAR) continue;
      const b=camera.screen(where);
      if(Math.hypot(b[0]-a[0],b[1]-a[1])<9) continue;
      handles.push({axis,a,b,length:handleLength});
      ctx.strokeStyle=AXES[axis];ctx.fillStyle=AXES[axis];
      ctx.beginPath();ctx.moveTo(...a.slice(0,2));ctx.lineTo(...b.slice(0,2));ctx.stroke();
      ctx.fillRect(b[0]-2.5,b[1]-2.5,5,5);
      ctx.font='10px ui-monospace,monospace';ctx.fillText('XYZ'[axis],b[0]+6,b[1]+4);
    }
    ctx.fillStyle='#f4dda6';ctx.fillRect(a[0]-2,a[1]-2,4,4);
  }

  function updateRoverTargets(next, opts) {
    const active = canopyTargets(next, opts), now = performance.now();
    const states = opts.runtime?.nodes || {};
    const previousCanopies = project === next ? canopyMotion : new Map();
    const previousStances = project === next ? stanceMotion : new Map();
    canopyMotion = new Map();
    stanceMotion = new Map();
    for (const part of next?.geometry.interior || []) {
      if (!part.roverCanopy) continue;
      canopyMotion.set(part.id, travelTo(previousCanopies.get(part.id), Number(active.has(part.id)), now, beetleCanopy.travelSeconds));
    }
    for (const binding of next?.geometry.nativeBindings || []) {
      if (!binding.suspension) continue;
      const fixture = binding.canopy?.fixture;
      const canopy = canopyMotion.get(fixture);
      const deployed = states[binding.nodes?.rover]?.outputs?.deployed;
      const lowerRequested = deployed && states[binding.nodes.access]?.outputs?.lowered;
      const lowered = Number(Boolean(lowerRequested || canopy?.to));
      const previous = previousStances.get(binding.id) ?? (project === next ? { to: 0, duration: 0 } : undefined);
      const seconds = binding.suspension.kneelSeconds ?? beetleTravel.kneelSeconds;
      // Lower before opening for entry. Once the canopy seals, return to ride height.
      const waitForCanopy = !lowered && canopy ? canopy.start + canopy.duration : now;
      const stance = travelTo(previous, lowered, now, seconds, waitForCanopy);
      stanceMotion.set(binding.id, stance);
      if (canopy?.to) {
        canopyMotion.set(fixture, travelTo(previousCanopies.get(fixture), 1, now, beetleCanopy.travelSeconds, stance.start + stance.duration));
      }
    }
  }

  function draw(at){
    requested=0;
    ctx.fillStyle='#101925';
    ctx.fillRect(0,0,width,height);
    if(!project) return;
    const travel = new Map();
    const stanceTravel = new Map();
    let moving = false;
    for (const [id, motion] of canopyMotion) {
      const fraction = motionAt(motion, at);
      travel.set(id, fraction);
      if (options.canopyTravel?.get(id) !== fraction) compiled = false;
      if (fraction !== motion.to) moving = true;
    }
    for (const [id, motion] of stanceMotion) {
      const fraction = motionAt(motion, at);
      stanceTravel.set(id, fraction);
      if (options.stanceTravel?.get(id) !== fraction) {
        prepared = null;
        compiled = false;
      }
      if (fraction !== motion.to) moving = true;
    }
    options.canopyTravel = travel;
    options.stanceTravel = stanceTravel;
    build();
    const camera=makeCamera(view,width,height,eye);
    if (eye) for (const [i,star] of walkthroughStars.entries()) {
      const q=camera.direction(add(eye.position,star));
      if(q[2]<.2) continue;
      const [x,y]=camera.screen(q);
      ctx.fillStyle=i%8===0?'#c5cfcb':'#576671';
      ctx.fillRect(Math.floor(x),Math.floor(y),1,1);
    }
    if(options.grid!==false) gridLines(ctx,camera,view,scene.bounds,width,height);
    const frame=ctx.getImageData(0,0,width,height);
    context.pixels=frame.data;
    context.depth.fill(Infinity);
    context.picks.fill(0);
    for(const p of depthSortFaces(scene,camera)){
      for(let i=1;i<p.points.length-1;i++) triangle(p.points[0],p.points[i],p.points[i+1],p.face,camera,context);
    }
    const id=scene.indexOf.get(keyOf(selection));
    if(id){
      for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
        const p=y*width+x;
        if(context.picks[p]!==id || (context.picks[p-1]===id&&context.picks[p+1]===id&&context.picks[p-width]===id&&context.picks[p+width]===id)) continue;
        const n=p*4; frame.data[n]=236;frame.data[n+1]=194;frame.data[n+2]=125;
      }
    }
    ctx.putImageData(frame,0,0);
    if (!eye) overlay(camera);
    const airflow=scene.g.preview?.airflow;
    if (eye && airflow?.rooms?.includes(eye.room) && options.runtime?.nodes?.[airflow.node]?.active) {
      const duct=scene.g.rooms.find((r)=>r.id===eye.room);
      const {lo,hi}=measure(duct.outline.map(([x,y])=>[x,y,0]));
      const [axis,direction]=airflow.directions?.[eye.room] || [0,1];
      ctx.fillStyle='rgba(189,208,189,.55)';
      for(let i=0;i<22;i++){
        const lateral=[i*.618,i*.381].map((value,k)=>lo[k]+.18+(value%1)*(hi[k]-lo[k]-.36));
        const travel=(i*.618+at*.00022)%1;
        lateral[axis]=lo[axis]+.18+(direction<0?1-travel:travel)*(hi[axis]-lo[axis]-.36);
        const q=camera.direction([...lateral,duct.floor+.25+(i*.273%1)*(duct.ceiling-duct.floor-.55)]);
        if(q[2]<.17) continue;
        const [s,t,z]=camera.screen(q), x=Math.floor(s), y=Math.floor(t);
        if(x>=0 && x<width && y>=0 && y<height && z<context.depth[y*width+x]) ctx.fillRect(x,y,1,1);
      }
      moving=true;
    }
    if(moving) schedule();
  }

  function xy(e) {
    const box=canvas.getBoundingClientRect();
    return [(e.clientX-box.left)*width/(box.width||1),(e.clientY-box.top)*height/(box.height||1)];
  }

  function pick(p){
    const anchor=targets.find((a)=>Math.hypot(a.x-p[0],a.y-p[1])<=a.r);
    if(anchor) return anchor.ref;
    const x=Math.floor(p[0]),y=Math.floor(p[1]);
    if(!scene || x<0||x>=width||y<0||y>=height) return null;
    return scene.refByIndex[context.picks[y*width+x]] || null;
  }

  function dragHandle(p) {
    for(const a of handles){
      const dx=a.b[0]-a.a[0],dy=a.b[1]-a.a[1];
      const len2=dx*dx+dy*dy;
      const t=((p[0]-a.a[0])*dx+(p[1]-a.a[1])*dy)/len2;
      if(t>.28 && t<1.18 && Math.hypot(p[0]-a.a[0]-dx*t,p[1]-a.a[1]-dy*t)<5) return a;
    }
    return null;
  }

  function down(e){
    if(eye) return;
    if(!project || pointer) return;
    const p=xy(e);
    const pan=e.button===1||e.button===2||e.shiftKey;
    const handle=!pan && dragHandle(p);
    const hit=pan ? null : (handle ? selection : pick(p));
    const dragging=hit && (handle||view.mode==='deck');
    const position=dragging ? getTransform(project,hit)?.position : null;
    pointer={id:e.pointerId,start:p,last:p,pan,handle,hit,position,moved:false,delta:[0,0,0],current:position};
    canvas.setPointerCapture?.(e.pointerId);
    canvas.focus({preventScroll:true});
    e.preventDefault();
  }

  function orbitPivot(camera) {
    const selected = selectionPivot(project, scene, selection);
    if (selected && camera.direction(selected)[2] >= NEAR) return selected;
    const modelFits = scene.points.length && scene.points.every((point) => {
      const cameraPoint = camera.direction(point);
      if (cameraPoint[2] < NEAR) return false;
      const [x, y] = camera.screen(cameraPoint);
      return x >= 0 && x <= width && y >= 0 && y <= height;
    });
    if (modelFits) return midpoint(scene.bounds.lo, scene.bounds.hi);
    const depth = context.depth[Math.floor(height / 2) * width + Math.floor(width / 2)];
    if (!Number.isFinite(depth) || depth < NEAR) return view.target;
    return add(camera.position, mul(orbitBasis(view)[0], depth));
  }

  function orbit(pivot, dx, dy) {
    // Rotate the camera and its look target together so the pivot stays on
    // the same screen pixel even when the selected object is off center.
    const offset = sub(view.target, pivot);
    const relative = orbitBasis(view).map((axis) => dot(offset, axis));
    view.yaw += dx * .008;
    view.pitch = clamp(view.pitch + dy * .007, -1.39, 1.43);
    view.target = orbitBasis(view).reduce((point, axis, i) => add(point, mul(axis, relative[i])), pivot);
  }

  function move(e){
    if(!pointer || e.pointerId!==pointer.id) return;
    const p=xy(e),dx=p[0]-pointer.start[0],dy=p[1]-pointer.start[1];
    if(!pointer.moved && Math.hypot(dx,dy)<3) return;
    const first=!pointer.moved;
    pointer.moved=true;
    const camera=makeCamera(view,width,height);
    if(pointer.position){
      if(first){
        onSelect(pointer.hit);
        onDrag(pointer.hit,[0,0,0],{phase:'start',position:pointer.position});
      }
      let delta=[dx/camera.scale,dy/camera.scale,0];
      if(pointer.handle){
        const {axis,a,b,length}=pointer.handle;
        const u=b[0]-a[0],v=b[1]-a[1];
        delta=[0,0,0];
        delta[axis]=(dx*u+dy*v)/(u*u+v*v)*length;
      }
      const snap=Number(options.snap)||0;
      let current=add(pointer.position,delta);
      if(snap>0 && !e.altKey) current=current.map((x,i)=>delta[i] ? Math.round(x/snap)*snap : x);
      pointer.delta=sub(current,pointer.position);
      pointer.current=current;
      onDrag(pointer.hit,pointer.delta,{phase:'move',position:current});
    }else{
      const dx=p[0]-pointer.last[0],dy=p[1]-pointer.last[1];
      if(pointer.pan || view.mode==='deck') view.target=add(view.target,camera.pan(dx,dy));
      else{
        if(first) {
          build();
          pointer.pivot=orbitPivot(makeCamera(view,width,height));
        }
        orbit(pointer.pivot,dx,dy);
      }
      schedule();
    }
    pointer.last=p;
  }

  function end(e){
    if(!pointer || e.pointerId!==pointer.id) return;
    const finished=pointer;
    pointer=null;
    if(finished.position && finished.moved) onDrag(finished.hit,finished.delta,{phase:'end',position:finished.current});
    if(!finished.moved && !finished.pan && e.type!=='pointercancel') onSelect(finished.hit);
  }

  function zoomBy(factor){
    build();
    if(!scene || !(factor>0)) return;
    const span=Math.hypot(...sub(scene.bounds.hi,scene.bounds.lo));
    view.distance=clamp(view.distance*factor,.08,Math.max(380,span*5));
    schedule();
  }

  function wheel(e){
    if(!project || eye) return;
    e.preventDefault();
    const amount=e.deltaY*(e.deltaMode===1?18:e.deltaMode===2?height:1);
    zoomBy(Math.exp(amount*.0015));
    schedule();
  }

  const suppress=(e)=>e.preventDefault();
  canvas.addEventListener('pointerdown',down);
  canvas.addEventListener('pointermove',move);
  canvas.addEventListener('pointerup',end);
  canvas.addEventListener('pointercancel',end);
  canvas.addEventListener('contextmenu',suppress);
  canvas.addEventListener('wheel',wheel,{passive:false});

  return {
    setEye(next){eye=next;schedule();},
    render(next,selected=null,opts={}){
      if(!project && next) needsFit=true;
      if(options.room!==opts.room || options.floor!==opts.floor || options.cutaway!==opts.cutaway) needsFit=true;
      updateRoverTargets(next,opts);
      project=next;
      selection=selected;
      options={ ...opts, canopyTravel: options.canopyTravel, stanceTravel: options.stanceTravel };
      prepared=null;
      if((opts.mode==='orbit'||opts.mode==='deck') && view.mode!==opts.mode){
        view.mode=opts.mode;
        needsFit=true;
      }
      compiled=false;
      schedule();
    },
    setMode(mode){
      if(mode!=='deck'&&mode!=='orbit' || view.mode===mode) return;
      view.mode=mode;
      options={...options,mode};
      compiled=false;
      needsFit=true;
      onChangeView(mode);
      schedule();
    },
    fit(){needsFit=true;schedule();},
    zoom: zoomBy,
    focus(ref){
      if(!project) return;
      build();
      const position=selectionPivot(project,scene,ref);
      if(position){
        view.target=position;
        const points=selectionFaces(project,scene,ref).flat();
        const bounds=measure(points);
        const span=Math.hypot(...sub(bounds.hi,bounds.lo));
        view.distance=points.length ? Math.max(1,span*1.9) : Math.min(view.distance,12);
        schedule();
      }
    },
    destroy(){
      if(requested) cancelAnimationFrame(requested);
      canvas.removeEventListener('pointerdown',down);
      canvas.removeEventListener('pointermove',move);
      canvas.removeEventListener('pointerup',end);
      canvas.removeEventListener('pointercancel',end);
      canvas.removeEventListener('contextmenu',suppress);
      canvas.removeEventListener('wheel',wheel);
    },
  };
}
