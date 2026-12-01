import { addItem, bakeGeometry, getTransform, importProject, item } from './model.js';
import { addNode, connect } from './wiring.js';
import { assets } from './asset-library.js';
import { starterMaterials } from './surfaces.js';

function restoreRoverTires(project) {
  const { interior, nativeBindings } = project.geometry;
  const assemblies = Array.isArray(nativeBindings) ? nativeBindings : [];
  const groups = assemblies.filter((binding) => binding?.kind === 'rover')
    .map(({ rover, roverParts }) => [rover, roverParts || []]);
  for (const fixture of interior) {
    if (fixture.template !== 'srv-rover') continue;
    const parts = project.components[fixture.id] || [];
    groups.push([fixture.id, parts.filter((ref) => ref.kind === 'interior').map(({ id }) => id)]);
  }
  for (const [root, parts] of groups) {
    const ref = { kind: 'interior', id: root };
    const fixture = item(project, ref);
    if (!fixture) continue;
    const center = getTransform(project, ref);
    const room = getTransform(project, { kind: 'rooms', id: fixture.room });
    const yaw = (center.rotation[2] + (room?.rotation[2] ?? 0)) * Math.PI / 180;
    for (const id of parts) {
      const tireRef = { kind: 'interior', id };
      const tire = item(project, tireRef);
      if (!tire?.box || tire.roverTire || !/rover tire$/i.test(tire.name || '')) continue;
      const [x, y] = getTransform(project, tireRef).position;
      const side = (y - center.position[1]) * Math.cos(yaw) - (x - center.position[0]) * Math.sin(yaw);
      tire.roverTire = side < 0 ? -1 : 1;
    }
  }
}

export function normalize(source) {
  const project = importProject(source);
  project.materials = { ...structuredClone(starterMaterials), ...project.materials };
  if (source.drives) project.drives = structuredClone(source.drives);
  if (source.components) project.components = structuredClone(source.components);
  project.drives ??= [];
  project.components ??= {};
  restoreRoverTires(project);
  return project;
}

async function proposalFiles({ id, projectFile }) {
  if (projectFile) {
    const url = new URL(`../proposals/${id}/project.json`, import.meta.url);
    const response = await fetch(url);
    if (!response.ok) throw Error(`Could not open ${id}/project.json.`);
    return response.json();
  }

  const files = await Promise.all(['geometry', 'materials', 'actions'].map(async (name) => {
    const url = new URL(`../proposals/${id}/${name}.json`, import.meta.url);
    const response = await fetch(url);
    if (!response.ok) {
      if (response.status === 404 && name !== 'geometry') return [name, undefined];
      throw new Error(`Could not open ${id}/${name}.json.`);
    }
    return [name, await response.json()];
  }));
  return Object.fromEntries(files);
}

export async function fetchProposal(id) {
  const entry = assets.get(id);
  if (!entry) throw Error(`Unknown catalog asset: ${id}.`);
  let project = normalize(entry.load ? await entry.load() : await proposalFiles(entry));
  if (entry.prepare) {
    const prepared = await entry.prepare(project);
    if (prepared) project = normalize(prepared);
  }
  project.geometry.assetType = entry.type;
  return project;
}

export function placeComponent(project, template, room, position) {
  const { kind, name, size, material, id: templateId } = template;
  const id = addItem(project, kind, { name, size, material, room, position, roverBody: template.roverBody });
  const ref = { kind, id };
  const anchor = getTransform(project, ref).position;
  const children = [];
  const moving = [];
  for (const detail of template.parts || []) {
    const part = addItem(project, kind, { ...detail, name: `${name} · ${detail.name}`, room,
      position: anchor.map((value, axis) => value + detail.offset[axis]), solid: detail.solid ?? false });
    children.push({ kind, id: part });
    if (detail.moving) moving.push(part);
  }
  if (children.length) project.components[id] = children;
  if (template.pivot) {
    project.drives.push({
      id, name, parts: moving, root: ref,
      mountPosition: [...anchor],
      pivot: anchor.map((value, axis) => value + template.pivot[axis]),
      exhaust: [anchor[0] - .72, anchor[1], anchor[2]],
      minAngle: -template.travelDegrees, maxAngle: template.travelDegrees, radius: .18,
    });
  }
  if (template.wireType) {
    const node = addNode(project, template.wireType, { name, ref, config: template.nativeAction ? { nativeAction: template.nativeAction } : {} });
    // Register the real game interaction where the template declares one. Its node
    // remains editable independently in the editor's wiring inspector.
    if (kind === 'interior' && ['switch','button'].includes(template.wireType)) {
      const control = addItem(project, 'interactions', {
        name, room, position:[...anchor], action:template.nativeAction, parts:[id,...children.map((child)=>child.id)],
      });
      const entry = item(project,{kind:'interactions',id:control});
      entry.editorNode = node;
      project.actions.actions[entry.action].node = node;
      children.push({kind:'interactions',id:control});
      project.components[id]=children;
    }
  }
  item(project,ref).template = templateId;
  return ref;
}

function posePoint(point, before, after) {
  // Inverse of the initial XYZ Euler pose, then apply the new pose.
  const rotate = ([a,b,c], axis, angle) => {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    if (axis === 0) return [a,b*cos-c*sin,b*sin+c*cos];
    if (axis === 1) return [a*cos+c*sin,b,-a*sin+c*cos];
    return [a*cos-b*sin,a*sin+b*cos,c];
  };
  const rad = Math.PI / 180;
  // Scale is expressed in the part's local axes.
  let local = point.map((value, axis) => value - before.position[axis]);
  for (const axis of [2,1,0]) local = rotate(local, axis, -before.rotation[axis] * rad);
  local = local.map((value, i) => value * after.scale[i] / before.scale[i]);
  for (const axis of [0,1,2]) local = rotate(local, axis, after.rotation[axis] * rad);
  return local.map((value, i) => value + after.position[i]);
}

export function moveAssembly(project, ref, before, after, setTransform) {
  const children = project.components?.[ref.id] || [];
  for (const child of children) {
    const pose = getTransform(project, child);
    if (!pose) continue;
    setTransform(project, child, {
      position: posePoint(pose.position, before, after),
      rotation: pose.rotation.map((value, i) => value + after.rotation[i] - before.rotation[i]),
      scale: pose.scale.map((value, i) => value * after.scale[i] / before.scale[i]),
    });
  }
  for (const drive of project.drives || []) {
    if (drive.root?.id !== ref.id) continue;
    drive.pivot = posePoint(drive.pivot, before, after);
    drive.exhaust = posePoint(drive.exhaust, before, after);
    drive.mountPosition = [...after.position];
    drive.mountRotation = [...after.rotation];
  }
}

export function addStarterCircuit(project, fixture) {
  const supply = addNode(project,'power',{name:'Main cabin bus'});
  const control = addNode(project,'switch',{name:'Light switch',config:{initial:true,nativeAction:'lighting'}});
  const light = project.nodes.find((node) => node.ref?.id === fixture.id && node.type === 'light')?.id ||
    addNode(project,'light',{name:'Cabin light',ref:fixture});
  connect(project,supply,'power',control,'power');
  connect(project,supply,'power',light,'power');
  connect(project,control,'on',light,'enable');
}

/** Build a portable, dependency-free ZIP using the standard stored entry format. */
export function zipFiles(files) {
  const encoder = new TextEncoder();
  const table = Uint32Array.from({length:256},(_,value)=>{
    for(let i=0;i<8;i++) value=(value>>>1)^((value&1)?0xedb88320:0);
    return value;
  });
  const crc32 = (bytes) => {
    let crc=0xffffffff;
    for(const byte of bytes) crc=table[(crc^byte)&255]^(crc>>>8);
    return (crc^0xffffffff)>>>0;
  };
  const locals=[], central=[];
  let offset=0, directorySize=0;
  for(const [name,value] of Object.entries(files)){
    const filename=encoder.encode(name), bytes=encoder.encode(value), crc=crc32(bytes);
    const header=new Uint8Array(30+filename.length), entry=new Uint8Array(46+filename.length);
    const local=new DataView(header.buffer), dir=new DataView(entry.buffer);
    local.setUint32(0,0x04034b50,true); local.setUint16(4,20,true);
    local.setUint32(14,crc,true); local.setUint32(18,bytes.length,true); local.setUint32(22,bytes.length,true);
    local.setUint16(26,filename.length,true); header.set(filename,30);
    dir.setUint32(0,0x02014b50,true); dir.setUint16(4,20,true); dir.setUint16(6,20,true);
    dir.setUint32(16,crc,true); dir.setUint32(20,bytes.length,true); dir.setUint32(24,bytes.length,true);
    dir.setUint16(28,filename.length,true); dir.setUint32(42,offset,true); entry.set(filename,46);
    locals.push(header,bytes); central.push(entry);
    offset+=header.length+bytes.length; directorySize+=entry.length;
  }
  const end=new Uint8Array(22), e=new DataView(end.buffer);
  e.setUint32(0,0x06054b50,true);e.setUint16(8,central.length,true);e.setUint16(10,central.length,true);
  e.setUint32(12,directorySize,true);e.setUint32(16,offset,true);
  return new Blob([...locals,...central,end],{type:'application/zip'});
}

export function exportShip(project) {
  const format = (value) => JSON.stringify(value,null,2)+'\n';
  const geometry = bakeGeometry(project);
  return zipFiles({
    'project.json':format(project),
    'geometry.json':format(geometry),
    'materials.json':format({schema:1,materials:project.materials}),
    'actions.json':format(project.actions),
    'editor-wiring.json':format({
      format:'space-wanderer-wiring',version:1,nodes:project.nodes,links:project.links,
      surfaces:project.surfaces,drives:project.drives,components:project.components,
      nativeBindings:geometry.nativeBindings || project.geometry.nativeBindings,
      ladderWells:geometry.shafts,
    }),
  });
}
