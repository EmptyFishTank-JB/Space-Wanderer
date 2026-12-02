import { assetGroups, assets } from './asset-library.js';
import { addItem, bakeGeometry, createProject, duplicateItem, getTransform, item, items, refKey, removeItem, setTransform, validateProject } from './model.js';
import { catalog, openingPresets } from './catalog.js';
import { getSurface, materialTile, addMaterial, updateMaterial, resizeMaterial, paintMaterialPixel, materialFromImageData, removeMaterial, resetSurface, setSurface } from './surfaces.js';
import { addNode, connect, disconnect, nodeTypes, removeNode, runCircuit, toggleNode, validateCircuit } from './wiring.js';
import { addExitAssembly, addRoverAssembly, cycleNativePressure, setRoverPayload, validateNativeBindings } from './native.js';
import { beetlePayloadKits } from '../src/flight/models.js';
import { drivePreview, slew, vectorTarget } from './drives.js';
import { addStarterCircuit, exportShip, fetchProposal, moveAssembly, normalize, placeComponent } from './project-files.js';
import { cabinState, stepCabin, useControl } from '../src/ships/controls.js';
import { createViewport } from './viewport.js?v=walk';
import { startAssetWalk } from './walk-mode.js';

const $ = (selector) => document.querySelector(selector);
const geometryKinds = { rooms:'Rooms', portals:'Doors & hatches', windows:'Windows', ladders:'Ladder wells', interior:'Fixtures', exterior:'Hull', interactions:'Controls' };
const storeKey = 'space-wanderer.ship-editor.v1';
const past = [], future = [];
const view = { mode:'orbit', cutaway:false, grid:true, wires:true, room:'', openCanopies: new Set(), roverTerrain: new Map() };
const flight = { forward:0, up:0, roll:0, gear:true, vector:Math.PI/2 };
let project, selected, activeNode, latches = {}, gamePreview, draftDrag, resolver;
let leftPanel='scene', rightPanel='placement', focusKind='rooms', libraryFilter='', surfaceSide='wall', selectedMaterial, paint='#ffc378';
let flightReadout, frame=0, lastAt=0, unsaved=false, loading=false, catalogId=null;
let terrainWheel = 0;
let walking = null, beforeWalk = 'orbit';

const labelOf = (value) => value?.name || value?.label || value?.id || '';
const nameOf = (kind,id) => labelOf(item(project,{kind,id})) || id;
const compact = (number) => Number((number ?? 0).toFixed(3));

function node(tag, text, className) {
  const el=document.createElement(tag);
  if (text != null) el.textContent=text;
  if (className) el.className=className;
  return el;
}
function button(text, fn, className) {
  const el=node('button',text,className);
  el.type='button'; el.addEventListener('click',fn);
  return el;
}
function select(entries, current) {
  const el=node('select');
  for (const [value,text] of entries) {
    const option=node('option',text);
    option.value=value; el.append(option);
  }
  el.value=String(current ?? '');
  return el;
}
function input(type,value,options={}) {
  const el=node('input');
  el.type=type; el.value=value;
  Object.assign(el,options);
  return el;
}
function field(title,control) {
  const el=node('label',null,'field');
  control.setAttribute('aria-label',title);
  el.append(node('span',title),control);
  return el;
}
function check(title,on,change) {
  const el=node('label',null,'check'), control=input('checkbox','');
  control.checked=on;
  control.addEventListener('change',()=>change(control.checked));
  el.append(control,node('span',title)); return el;
}
function number(value,min,step=.01) {
  return input('number',compact(value),{ min,step,required:true });
}
function block(title,target) {
  const el=node('section',null,'section');
  if (title) el.append(node('h3',title));
  target.append(el); return el;
}
function press(element,on) { element.setAttribute('aria-pressed',String(Boolean(on))); }
function message(text,isError=false) {
  $('#status').textContent=text;
  $('#status').classList.toggle('error',isError);
}
function attempt(fn) {
  try { return fn(); }
  catch (error) { message(error.message,true); return null; }
}
function remember(before) {
  past.push(before); if(past.length>45) past.shift();
  future.length=0; unsaved=true;
}
function change(fn, text) {
  stopWalk();
  const before=structuredClone(project);
  try {
    const value=fn(); remember(before);
    render();
    if(text) message(text);
    return value;
  } catch(error) {
    project=before;
    render(); message(error.message,true);
    return null;
  }
}
function undo(redo=false) {
  const source=redo?future:past, dest=redo?past:future;
  if(!source.length) return;
  stopWalk();
  dest.push(project);project=source.pop();
  unsaved=true;
  if (!item(project,selected)) selected=null;
  render(); message(redo?'Change restored':'Change undone');
}
function dialog(title,fields,apply,confirmLabel='Apply') {
  $('#dialog-title').textContent=title;
  $('#dialog-content').replaceChildren(...fields);
  $('#dialog-error').textContent='';
  $('#confirm-dialog').textContent=confirmLabel;
  resolver=apply;
  $('#dialog').showModal();
}
function confirmReplace(fn) {
  if (!unsaved) return fn();
  dialog('Replace the current draft?',[
    node('p','This draft has unsaved edits. Save locally or export it first if you want to keep them.'),
  ],fn,'Replace draft');
}
function currentRoom() {
  const thing=item(project,selected);
  return selected?.kind==='rooms' ? selected.id : thing?.room || thing?.a || view.room || project.geometry.rooms[0]?.id || '';
}

const viewport=createViewport($('#viewport'),{
  resolution:[480,286],
  onSelect(ref) {
    selected=ref && item(project,ref)?ref:null;
    if(selected) focusKind=selected.kind;
    render();
  },
  onDrag(ref,delta,{phase,position}) {
    if(phase==='start'){
      draftDrag={before:structuredClone(project),ref,position:position || getTransform(project,ref)?.position};
    } else if(phase==='move' && draftDrag) {
      attempt(()=>{
        transform(ref,{position:draftDrag.position.map((value,axis)=>value+delta[axis])});
        draw();
      });
    } else if(phase==='end' && draftDrag) {
      if (JSON.stringify(project.transforms)!==JSON.stringify(draftDrag.before.transforms)) remember(draftDrag.before);
      draftDrag=null; render();
    }
  },
});

function transform(ref,patch) {
  const before=getTransform(project,ref);
  const after=setTransform(project,ref,patch);
  if (before && after) moveAssembly(project,ref,before,after,setTransform);
}

function stateForView() {
  const runtime=runCircuit(project,latches);
  if(gamePreview) {
    const state=gamePreview.cabin;
    runtime.cabin=state;
    runtime.shutters=state.shutters==='CLOSED';
    const openDoors={};
    for (const door of project.geometry.portals) {
      if (door.seal==='airlock' || /inner.*hatch/i.test(door.label || '')) openDoors[door.id]=state.inner==='OPEN';
      if (door.seal==='outer' || door.b===null) openDoors[door.id]=state.outer==='OPEN';
    }
    runtime.openDoors=openDoors;
  }
  runtime.concourseLocked = project.actions?.initial?.public_mode === 'RESTRICTED';
  Object.assign(runtime,drivePreview(project,flight));
  return runtime;
}
function draw() {
  if(!project) return;
  if(walking) {walking.refresh();return;}
  viewport.render(project,selected,{...view,runtime:stateForView()});
}

function stopWalk() {
  if(!walking) return;
  walking.dispose();
  walking=null;
  view.mode=beforeWalk;
  $('#walk-overlay').hidden=true;
  $('.stage').classList.remove('walking');
  viewport.setMode(view.mode);
}

function enterWalk() {
  if(walking || !project?.geometry.rooms.length) return;
  beforeWalk=view.mode;
  viewport.setMode('orbit');
  const initial=selected?.kind==='rooms' ? selected.id : view.room || undefined;
  $('#walk-room').replaceChildren(new Option('Go to compartment…',''),
    ...project.geometry.rooms.filter(r=>r.use!=='threshold').map(r=>new Option(labelOf(r),r.id)));
  $('#walk-overlay').hidden=false;
  $('.stage').classList.add('walking');
  walking=startAssetWalk({
    project,view:viewport,scene:$('#viewport'),place:$('#walk-place'),prompt:$('#walk-prompt'),
    plan:$('#walk-plan'),hints:$('#walk-hints'),message:$('#status'),initialRoom:initial,
    getLatches:()=>latches,runtimeFor:stateForView,
    preview:()=>({openCanopies:view.openCanopies,roverTerrain:view.roverTerrain}),
    onExit:()=>{stopWalk();render();},
    onChange:()=>{if(rightPanel==='wiring') renderRight();},
    onAuthored(id){
      const action=project.actions.actions[id];
      if(!action) return '';
      gamePreview ??= {cabin:cabinState({},project.actions)};
      const session=gamePreview, time=performance.now()/1000;
      stepCabin(session.cabin,time);
      const effect=useControl(session.cabin,project.actions,id,{t:time});
      if(session.cabin.cycleTo) setTimeout(()=>{
        if(gamePreview===session){stepCabin(session.cabin,performance.now()/1000);draw();}
      },3050);
      return effect.say || action.label;
    },
  });
  view.mode='walk';
  render();
}
function animateFlight() {
  if(frame) return;
  const step=(at)=>{
    frame=0;
    const target=vectorTarget(flight);
    const dt=lastAt ? Math.min(.06,(at-lastAt)/1000) : .016;
    lastAt=at;
    flight.vector=slew(flight.vector,target,dt);
    if(flightReadout?.isConnected) flightReadout.textContent=`Drive vector ${Math.round(flight.vector*180/Math.PI)}°`;
    draw();
    if(Math.abs(Math.atan2(Math.sin(flight.vector-target),Math.cos(flight.vector-target)))>.004) frame=requestAnimationFrame(step);
    else lastAt=0;
  };
  frame=requestAnimationFrame(step);
}

function render() {
  if(!project) return;
  const name=$('#project-name');
  name.value=project.geometry.ship.name;
  for(const el of document.querySelectorAll('[data-left]')) press(el,el.dataset.left===leftPanel);
  for(const el of document.querySelectorAll('[data-right]')) press(el,el.dataset.right===rightPanel);
  for(const el of document.querySelectorAll('[data-mode]')) press(el,el.dataset.mode===view.mode);
  $('[data-mode="walk"]').disabled=!project.geometry.rooms.length;
  for(const id of ['cutaway','grid','wires','fit']) $('#'+id).disabled=!!walking;
  for (const key of ['cutaway','grid','wires']) press($('#'+key),view[key]);
  $('#undo').disabled=!past.length; $('#redo').disabled=!future.length;
  const thing=item(project,selected);
  $('#selection-status').textContent=thing?labelOf(thing):`${project.geometry.rooms.length} rooms · ${project.geometry.interior.length+project.geometry.exterior.length} parts`;
  renderLeft(); renderRight(); draw();
}

function renderLeft() {
  const target=$('#left-content');
  target.replaceChildren();
  if (leftPanel==='scene') {
    const toolbar=block(null,target);
    const category=select(Object.entries(geometryKinds).map(([key,title])=>[key,`${title} · ${items(project,key).length}`]),focusKind);
    category.addEventListener('change',()=>{ focusKind=category.value; renderLeft(); });
    toolbar.append(field('Scene objects',category), button('Add room',roomDialog,'full'));
    const deck=select([['','All rooms'],...project.geometry.rooms.map(room=>[room.id,room.name])],view.room);
    deck.addEventListener('change',()=>{view.room=deck.value; if(view.room){view.cutaway=true; selected={kind:'rooms',id:view.room}; viewport.focus(selected);}render();});
    toolbar.append(field('Show compartment',deck));
    const list=block(geometryKinds[focusKind],target), entries=node('div',null,'scene-list');
    const visible=items(project,focusKind);
    if(!visible.length) list.append(node('p','No objects in this category.','muted small'));
    for(const entry of visible) {
      const ref={kind:focusKind,id:entry.id};
      const row=button(labelOf(entry),()=>choose(ref),null);
      press(row,selected && refKey(selected)===refKey(ref));
      row.addEventListener('dblclick',()=>viewport.focus(ref));
      entries.append(row);
    }
    list.append(entries);
    const actions=block('Systems',target);
    actions.append(button('Add exit airlock',()=>nativeDialog('exit'),'full'),button('Add SRV bay and rover',()=>nativeDialog('rover'),'full'));
    return;
  }
  const search=input('search',libraryFilter,{placeholder:'Search parts and openings'});
  search.setAttribute('aria-label','Search component library');
  const results=node('div');
  search.addEventListener('input',()=>{ libraryFilter=search.value; drawCatalog(results); });
  target.append(search,results);search.classList.add('full'); drawCatalog(results);
}
function drawCatalog(target) {
  target.replaceChildren();
  const query=libraryFilter.trim().toLowerCase();
  const grouped=new Map();
  for (const entry of [...openingPresets,...catalog]) {
    if(!`${entry.name} ${entry.category} ${entry.description}`.toLowerCase().includes(query)) continue;
    if(!grouped.has(entry.category)) grouped.set(entry.category,[]);
    grouped.get(entry.category).push(entry);
  }
  if(!grouped.size) target.append(node('p','No matching components.','muted'));
  for(const [category,entries] of grouped) {
    const group=node('section',null,'catalog-group');group.append(node('h3',category));
    for(const entry of entries) {
      const action=['portals','windows','ladders'].includes(entry.kind)?()=>openingDialog(entry):()=>placeDialog(entry);
      const control=button(null,action,'library-item');
      control.append(node('strong',entry.name),node('span',entry.description)); group.append(control);
    }
    target.append(group);
  }
}

function choose(ref, moveCamera=false) {
  selected=ref;focusKind=ref.kind;
  if(moveCamera) viewport.focus(ref);
  render();
}
function roomOptions() { return project.geometry.rooms.map(room=>[room.id,room.name]); }
function roomDialog() {
  const name=input('text','New compartment',{required:true,maxLength:72});
  const length=number(4,.3),width=number(3,.3),height=number(2.65,.3);
  const anchor=select([['','At ship origin'],...roomOptions()],currentRoom());
  const location=select([['side','Beside selected room'],['upper','Above selected room']], 'side');
  dialog('Add room',[
    field('Name',name),field('Length · m',length),field('Width · m',width),field('Height · m',height),
    field('Attach to',anchor),field('Placement',location),
  ],()=>{
    const size=[length,width,height].map((el)=>el.valueAsNumber);
    const base=bakeGeometry(project,{shapeOnly:true}).rooms.find((room)=>room.id===anchor.value);
    const position=base && location.value==='upper' ? [
      base.outline.reduce((sum,p)=>sum+p[0],0)/base.outline.length,
      base.outline.reduce((sum,p)=>sum+p[1],0)/base.outline.length,
      base.ceiling+.16,
    ] : undefined;
    const ref=change(()=>({kind:'rooms',id:addItem(project,'rooms',{name:name.value,size,position,near:base?.id})}),'Room placed');
    if(ref){view.cutaway=true;choose(ref,true);return true;}return false;
  },'Place room');
}

function openingDialog(entry) {
  if (!project.geometry.rooms.length) return message('Add a room to place an opening.',true);
  const isDoor=entry.kind==='portals', isWell=entry.kind==='ladders';
  const name=input('text',entry.name,{required:true});
  const a=select(roomOptions(),currentRoom());
  const b=select([...(isDoor&&entry.attributes.pressure?[['outside','Exterior of ship']]:[]),...roomOptions()],
    isDoor&&entry.attributes.pressure?'outside':project.geometry.rooms.find((room)=>room.id!==a.value)?.id);
  const width=number(entry.size[isWell?0:1],.15), height=number(entry.size[isWell?1:2],.15);
  const sill=number(entry.attributes.bottom ?? 0,0);
  const orientation=select([['-y','Port side'],['+y','Starboard side'],['-x','Aft side'],['+x','Fore side']],'-y');
  const edge=select([['','Find a free wall']],'');
  function edges() {
    edge.replaceChildren();
    const room=item(project,{kind:'rooms',id:a.value});
    edge.append(new Option('Find a free wall',''));
    for(let i=0;i<(room?.outline.length || 0);i++) edge.append(new Option(`Wall ${i+1}`,String(i)));
  }
  edges(); a.addEventListener('change',edges);
  const fields=[field('Name',name),field(isWell?'Lower room':'Room',a),field('Clear width · m',width),field(isWell?'Clear depth · m':'Clear height · m',height)];
  if(isDoor || isWell) fields.push(field(isWell?'Upper room':'Opens into',b));
  if(isDoor || !isWell) fields.push(field('Wall',edge));
  if(isWell) fields.push(field('Ladder mounting wall',orientation));
  if(!isDoor && !isWell) fields.push(field('Sill above deck · m',sill));
  dialog(entry.name,fields,()=>{
    const useEdge=edge.value===''?undefined:Number(edge.value);
    const w=width.valueAsNumber,h=height.valueAsNumber;
    const cfg={name:name.value,width:w,height:h,edge:useEdge};
    const ref=change(()=>{
      let options;
      if(isDoor) options={...cfg,a:a.value,b:b.value==='outside'?null:b.value,outerDepth:entry.size[0],seal:b.value==='outside'?'outer':undefined};
      else if(isWell) options={...cfg,a:a.value,b:b.value,size:[w,h],ladderWall:orientation.value};
      else {
        const room=bakeGeometry(project,{shapeOnly:true}).rooms.find((r)=>r.id===a.value);
        const bottom=room.floor+sill.valueAsNumber;
        options={...cfg,room:a.value,bottom,top:bottom+h,material:entry.material,shutter:entry.attributes.shutter};
      }
      const id=addItem(project,entry.kind,options), result={kind:entry.kind,id};
      if(entry.wireType || entry.attributes.shutter) {
        addNode(project,entry.wireType || 'shutters',{name:name.value,ref:result});
      }
      return result;
    },'Opening placed');
    if(ref){view.cutaway=true;choose(ref,true);return true;}return false;
  },'Place opening');
}

function placeDialog(entry) {
  const room=select(roomOptions(),currentRoom());
  if (entry.kind==='interior' && !room.options.length) return message('Add a room before placing an interior fixture.',true);
  const shape=bakeGeometry(project,{shapeOnly:true});
  const hint=entry.kind==='exterior' ? [0,0,Math.max(0,...shape.rooms.map(r=>r.ceiling)) + entry.size[2]/2 + .09] : [0,0,0];
  const xyz=hint.map((v)=>number(v,undefined));
  xyz.forEach((el,i)=>el.setAttribute('aria-label',`Position ${'XYZ'[i]}`));
  const fields=[node('p',entry.description,'muted')];
  if(entry.kind==='interior') fields.push(field('Room',room));
  else fields.push(node('p','Position in ship coordinates, in meters.','muted small'),node('div',null,'numbers'));
  if(entry.kind==='exterior') fields.at(-1).append(...xyz);
  dialog(entry.name,fields,()=>{
    const ref=change(()=>placeComponent(project,entry,room.value,entry.kind==='exterior'?xyz.map((el)=>el.valueAsNumber):undefined),'Component placed');
    if(ref){view.cutaway=entry.kind==='interior';choose(ref,true);return true;}return false;
  },'Place component');
}

function nativeDialog(kind) {
  if(!project.geometry.rooms.length) return message('Add a room before building an exit system or rover bay.',true);
  const room=select(roomOptions(),currentRoom());
  const inner=select([['','Find existing pressure door'],...project.geometry.portals.filter((door)=>door.b).map((door)=>[door.id,labelOf(door)])],'');
  const width=number(kind==='exit'?1.18:2.78,.5), height=number(kind==='exit'?1.95:2.40,.5);
  const kit=select(Object.entries(beetlePayloadKits),'empty');
  const separate=input('checkbox','');
  separate.checked=true;
  const separateLabel=node('label',null,'check');
  separateLabel.append(separate,node('span',kind==='exit'?'Build a separate airlock off this room':'Build a separate bay off this room'));
  const fields=[field('Attach to room',room),separateLabel,field('Hatch width · m',width),field('Hatch height · m',height)];
  if(kind==='exit') fields.splice(1,0,field('Interior hatch',inner));
  else fields.push(field('Rear kit',kit));
  dialog(kind==='exit'?'Add exit airlock':'Add SRV bay and rover',fields,()=>{
    const params={room:room.value,innerPortal:inner.value || undefined,width:width.valueAsNumber,height:height.valueAsNumber,rearKit:kit.value};
    const result=change(()=>{
      if(separate.checked) {
        const adjoining=params.room;
        params.room=addItem(project,'rooms',{
          name:kind==='exit'?'Personnel airlock':'Rover bay',
          size:kind==='exit'?[3.4,3.1,2.65]:[5.9,4.4,3.65],near:adjoining,
        });
        const doorway=addItem(project,'portals',{
          name:kind==='exit'?'Inner pressure door':'Bay access door',
          a:adjoining,b:params.room,width:1.04,height:2.03,seal:'inner',
        });
        if(kind==='exit') params.innerPortal=doorway;
      }
      return kind==='exit'?addExitAssembly(project,params):addRoverAssembly(project,params);
    },'System placed and wired');
    if(result){
      selected={kind:'rooms',id:params.room}; focusKind='rooms'; view.cutaway=true;
      rightPanel='wiring';activeNode=result.nodes?.context;viewport.focus(selected);render();return true;
    }
    return false;
  },'Build system');
}

function renderRight() {
  flightReadout=null;
  const target=$('#right-content');
  target.replaceChildren();
  if(rightPanel==='placement') renderPlacement(target);
  else if(rightPanel==='surface') renderSurface(target);
  else renderWiring(target);
  renderConcourseControls(target);
}

function renderPlacement(target) {
  const thing=item(project,selected);
  if(!thing) {
    target.append(node('h2','No selection'),node('p','Select a part in the model or Scene. Drag to orbit. Drag an axis handle to move the selection. Scroll to zoom.','muted'));
  } else {
    target.append(node('h2',labelOf(thing),'asset-caption'));
    const body=block('Transform',target), pose=getTransform(project,selected);
    const name=input('text',labelOf(thing),{maxLength:90});
    name.addEventListener('change',()=>change(()=>{
      const title=name.value.trim();
      if(!title) throw Error('Enter a name.');
      thing[thing.label?'label':'name']=title;
    },'Object renamed'));
    body.append(field('Name',name));
    const allowed={rotation:selected.kind==='rooms'?[2]:['portals','windows','ladders','interactions'].includes(selected.kind)?[]:[0,1,2]};
    for(const [key,title] of [['position','Position · m'],['rotation','Rotation · °'],['scale','Scale']]) {
      if(!pose) break;
      const numbers=node('div',null,'numbers');
      const controls=pose[key].map((v,i)=>{
        const el=number(v,key==='scale'?.01:undefined);
        el.setAttribute('aria-label',`${title} ${'XYZ'[i]}`);
        el.title='XYZ'[i];
        el.disabled=key==='rotation'&&!allowed.rotation.includes(i);
        el.addEventListener('change',()=>{
          if(controls.some((n)=>!n.checkValidity())) return message('Enter valid transform values.',true);
          change(()=>transform(selected,{[key]:controls.map((n)=>n.valueAsNumber)}),'Transform applied');
        });
        return el;
      });
      numbers.append(...controls);body.append(node('p',title,'fieldset-label'),numbers);
    }
    const row=node('div',null,'row');
    row.append(button('Frame',()=>viewport.focus(selected)),button('Duplicate',()=>{
      const ref=change(()=>{
        const id=duplicateItem(project,selected);
        if(!id) throw Error('Place a new opening to make a second one.');
        return {kind:selected.kind,id};
      },'Object duplicated');
      if(ref) choose(ref);
    }),button('Delete',()=>{
      const ref=selected;
      dialog('Delete '+labelOf(thing)+'?',[node('p','Linked parts and controls associated with this object may also be removed.')],()=>{
        return change(()=>{
          for (const child of project.components?.[ref.id] || []) removeItem(project,child);
          delete project.components[ref.id];
          project.drives=project.drives.filter((drive)=>drive.root?.id!==ref.id);
          removeItem(project,ref);selected=null;
          return true;
        },'Object deleted');
      },'Delete');
    },'danger'));
    const duplicate=row.children[1];
    duplicate.disabled=selected.kind==='rooms' || ['ladders','windows','portals'].includes(selected.kind);
    body.append(row);
    const bindings=Array.isArray(project.geometry.nativeBindings) ? project.geometry.nativeBindings : [];
    const rig=bindings.find((binding)=>binding.suspension && (
      selected.kind==='interior' && binding.roverParts.includes(selected.id) ||
      selected.kind==='interactions' && binding.access?.interaction===selected.id));
    const runtime=rig ? runCircuit(project,latches).nodes : null;
    const deployed=runtime?.[rig?.nodes.rover]?.outputs.deployed;
    const assemblyCanopy=project.components?.[selected.id]?.find((child)=>item(project,child)?.roverCanopy);
    const canopyId=thing.roverCanopy ? thing.id : assemblyCanopy?.id;
    if(canopyId && !deployed) {
      const canopy=block('Cockpit access',target);
      const open=view.openCanopies.has(canopyId);
      canopy.append(button(open ? 'Close canopy' : 'Raise canopy',()=>{
        if(open) view.openCanopies.delete(canopyId);
        else view.openCanopies.add(canopyId);
        render();
      },'full'));
    }
    if(rig) renderRoverTerrain(target,rig,runtime,deployed);
    const bay=selected.kind==='interior' && project.geometry.nativeBindings?.find((binding)=>
      binding.payload && [binding.rover,binding.payload.fixture].includes(selected.id));
    if(bay) {
      const kit=select(Object.entries(beetlePayloadKits),bay.payload.kit);
      kit.addEventListener('change',()=>change(()=>{
        setRoverPayload(project,bay.id,kit.value);
        selected={kind:'interior',id:bay.rover};
      },'Rear kit fitted'));
      block('Rear mount',target).append(field('Rear kit',kit));
    }
  }
  const health=block('Asset checks',target);
  health.append(button('Validate asset',()=>{
    const problems=[...validateProject(project),...validateCircuit(project),...validateNativeBindings(project)];
    const issues=problems.map((entry)=>typeof entry==='string'?entry:entry.message || JSON.stringify(entry));
    if(!issues.length) return message('Geometry, wiring and bindings passed validation.');
    const list=node('ul',null,'list');
    for(const issue of issues) list.append(node('li',issue));
    dialog(`${issues.length} asset checks to review`,[list],()=>true,'Done');
  },'full'));
  renderFlight(target);
}

function useRoverHandle(binding) {
  view.openCanopies.delete(binding.canopy.fixture);
  toggleNode(latches,binding.nodes.entry);
  render();
}

function renderRoverTerrain(target, binding, runtime, deployed) {
  const section=block('Rover suspension and entry',target);
  const { nodes, suspension }=binding;
  const result=runtime[nodes.access];
  section.append(button(deployed ? 'Return to lift' : 'Deploy to terrain',()=>{
    view.openCanopies.delete(binding.canopy.fixture);
    Object.assign(latches,{[nodes.hatchRequest]:!deployed,[nodes.request]:!deployed,[nodes.entry]:false,[nodes.lower]:false});
    render();
  },'full'));
  section.append(button('Use exterior handle',()=>useRoverHandle(binding),'full'));
  section.append(button(runtime[nodes.lower]?.outputs.on ? 'Release lower stance' : 'Lower for access',()=>{
    toggleNode(latches,nodes.lower);
    render();
  },'full'));
  section.append(node('p',result?.status || 'unwired','readout'));
  for(const [group,label] of [['headlights','Headlights'],['floods','Canopy floods']]) {
    const lamp=binding.lighting?.[group];
    if(!lamp) continue;
    section.append(button(`${label} ${runtime[lamp.light]?.outputs.active ? 'on' : 'off'}`,()=>{
      const initial=project.nodes.find((n)=>n.id===lamp.toggle)?.config.initial;
      toggleNode(latches,lamp.toggle,initial);
      render();
    },'full'));
  }
  if(!deployed) return;
  const heights=view.roverTerrain.get(binding.id) || Array(6).fill(0);
  const wheels=select(suspension.wheelStations.map(({index,name})=>[index,name]),terrainWheel);
  const height=input('range',heights[terrainWheel],{min:0,max:.30,step:.01});
  const readout=node('p',`${Math.round(heights[terrainWheel]*100)} cm rise`,'muted small');
  wheels.addEventListener('change',()=>{terrainWheel=Number(wheels.value);renderRight();});
  height.addEventListener('input',()=>{
    heights[terrainWheel]=height.valueAsNumber;
    view.roverTerrain.set(binding.id,heights);
    readout.textContent=`${Math.round(height.valueAsNumber*100)} cm rise`;
    draw();
  });
  section.append(field('Wheel contact',wheels),field('Terrain at tire',height),readout,
    button('Reset terrain',()=>{view.roverTerrain.delete(binding.id);render();},'full'));
}

function renderFlight(target) {
  if(!project.drives.length) return;
  const section=block('Thrust direction',target);
  const panel=node('div',null,'range-wrap');
  const axes=[['forward','Fore / aft'],['up','Up / down'],['roll','Roll']];
  for (const [key,title] of axes) {
    const control=input('range',flight[key],{min:-1,max:1,step:.05});
    control.addEventListener('input',()=>{flight[key]=control.valueAsNumber;animateFlight();});
    panel.append(field(title,control));
  }
  section.append(panel,check('Landing gear down',flight.gear,(on)=>{flight.gear=on;animateFlight();}));
  flightReadout=node('p',`Drive vector ${Math.round(flight.vector*180/Math.PI)}°`,'readout');
  section.append(flightReadout,button('Center controls',()=>{
    Object.assign(flight,{forward:0,up:0,roll:0});animateFlight();renderRight();
  }));
  section.append(node('p','Move the sliders to see the nozzles and exhaust pitch. Roll splits the Latchwing’s port and starboard drives.','muted small'));
}

function renderConcourseControls(target) {
  const panels=project.nodes.filter((entry)=>entry.config?.concourseZone);
  if(!panels.length) return;
  const zone=select(panels.map((entry)=>[entry.id,entry.config.concourseZone]),panels[0].id);
  const condition=select([['open','Open to visitors'],['quiet','Quiet night'],['emergency','Emergency lighting']],'open');
  const preview=node('p','Public spaces are open.','muted small');
  const actions=block('Station operations',target);
  const apply=()=>{
    const modes={open:1,quiet:.45,emergency:1.3};
    const label={open:'Open to visitors',quiet:'Quiet night lighting',emergency:'Emergency lighting'};
    for(const part of panels) {
      const isActive=part.id===zone.value;
      part.config.initial=isActive;
      for(const device of project.nodes.filter((entry)=>entry.name.endsWith(' lighting zone'))){
        if(device.id!==part.id) continue;
        device.config.brightness=modes[condition.value];device.config.mode=condition.value;
      }
      for(const [target,refs] of Object.entries(project.components || {})) {
        const device=project.nodes.find((entry)=>entry.id===target && entry.type==='light');
        if(!device) continue;
        for(const ref of refs) if(ref.id===part.id) device.config={...device.config,enabled:isActive};
      }
    }
    for(const device of project.nodes.filter((entry)=>entry.name.endsWith(' lighting zone'))){
      device.config.brightness=device.id===zone.value?modes[condition.value]:0;
      device.config.enabled=device.id===zone.value;
    }
    preview.textContent=label[condition.value]+' · '+zone.selectedOptions[0].textContent;
    draw();
  };
  zone.addEventListener('change',apply);condition.addEventListener('change',apply);
  actions.append(field('Lighting zone',zone),field('Zone mode',condition),preview);
  apply();
}

function renderSurface(target) {
  const thing=item(project,selected);
  const canEdit=thing && ['rooms','interior','exterior','windows','portals'].includes(selected.kind);
  const surfaceRef=canEdit ? selected.kind==='rooms'?{kind:'room',id:selected.id,surface:surfaceSide}:selected:null;
  const surface=surfaceRef?getSurface(project,surfaceRef):null;
  const options=Object.entries(project.materials).map(([id,mat])=>[id,mat.label || mat.name || id]);
  if(surface) {
    const props=block(labelOf(thing),target);
    if(selected.kind==='rooms') {
      const side=select([['floor','Floor'],['wall','Walls'],['ceiling','Ceiling']],surfaceSide);
      side.addEventListener('change',()=>{surfaceSide=side.value;selectedMaterial=null;renderRight();});
      props.append(field('Room surface',side));
    }
    const selector=select(options,surface.material);
    selector.addEventListener('change',()=>change(()=>{
      setSurface(project,surfaceRef,{material:selector.value});selectedMaterial=selector.value;
    },'Texture assigned'));
    props.append(field('Assigned texture',selector));
    const rotation=number(surface.rotation,undefined,1);
    rotation.addEventListener('change',()=>change(()=>setSurface(project,surfaceRef,{rotation:rotation.valueAsNumber}),'Texture rotated'));
    props.append(field('Texture rotation · °',rotation));
    for(const [key,title] of [['scale','UV scale'],['offset','UV offset']]) {
      const pair=node('div',null,'numbers two');
      const fields=surface[key].map((v,i)=>{
        const el=number(v,key==='scale'?.01:undefined);
        el.setAttribute('aria-label',title+' '+'UV'[i]);
        el.addEventListener('change',()=>change(()=>setSurface(project,surfaceRef,{[key]:fields.map((n)=>n.valueAsNumber)}),'Texture placement updated'));
        return el;
      });
      pair.append(...fields);props.append(node('p',title,'fieldset-label'),pair);
    }
    const row=node('div',null,'row');
    const blankId=Object.hasOwn(project.materials,'untextured')?'untextured':'graphite';
    row.append(button('Clear texture',()=>change(()=>setSurface(project,surfaceRef,{material:blankId}),'Plain material applied')),
      button('Reset surface',()=>change(()=>{resetSurface(project,surfaceRef);selectedMaterial=null;},'Authored surface restored')));
    props.append(row);
  } else {
    target.append(node('p','Select a room, hull part, fixture, door, or window to change its surface.','muted'));
  }
  const atlas=block('Texture library',target);
  const id=selectedMaterial && project.materials[selectedMaterial]?selectedMaterial:surface?.material || options[0]?.[0];
  const material=project.materials[id];
  const atlasSelection=select(options,id);
  atlasSelection.addEventListener('change',()=>{selectedMaterial=atlasSelection.value;renderRight();});
  atlas.append(field('Edit texture',atlasSelection));
  if(material) {
    const tile=materialTile(material);
    if(tile) {
      const controls=node('div',null,'pixel-tools'),canvas=node('canvas',null,'tile');
      canvas.width=tile.width;canvas.height=tile.height;
      canvas.title='Click a texel to paint it';
      canvas.setAttribute('aria-label','Texture tile. Click a pixel to paint.');
      canvas.getContext('2d').putImageData(new ImageData(tile.rgba,tile.width,tile.height),0,0);
      canvas.addEventListener('click',(event)=>{
        const r=canvas.getBoundingClientRect();
        const x=Math.max(0,Math.min(tile.width-1,Math.floor((event.clientX-r.left)/r.width*tile.width)));
        const y=Math.max(0,Math.min(tile.height-1,Math.floor((event.clientY-r.top)/r.height*tile.height)));
        change(()=>paintMaterialPixel(project,id,x,y,paint),'Pixel painted');
      });
      const tools=node('div',null,'stack'), color=input('color',paint);
      color.addEventListener('input',()=>{paint=color.value;});
      tools.append(field('Paint color',color),button('Resize tile',()=>resizeDialog(id,tile)));
      controls.append(canvas,tools);atlas.append(controls);
    }
    const repeat=number(material.tileMeters || 1,.01), projection=select([['repeat','Repeat'],['fit','Fit to surface']],material.projection || 'repeat');
    repeat.addEventListener('change',()=>change(()=>updateMaterial(project,id,{tileMeters:repeat.valueAsNumber}),'Material repeat updated'));
    projection.addEventListener('change',()=>change(()=>updateMaterial(project,id,{projection:projection.value}),'Material projection updated'));
    atlas.append(field('Repeat distance · m',repeat),field('Projection',projection));
  }
  const row=node('div',null,'row');
  const image=input('file','',{accept:'image/*',hidden:true});
  image.addEventListener('change',()=>importTexture(image.files[0],surfaceRef));
  row.append(button('New texture',()=>newTextureDialog(surfaceRef)),button('Import image',()=>image.click()),image,
    button('Remove texture',()=>removeTextureDialog(id),'danger'));
  atlas.append(row,node('p','Atlas edits update every surface using that texture. Import a separate tile to make a variant.','muted texture-note'));
}

function newTextureDialog(ref) {
  const id=input('text','custom-texture',{required:true,pattern:'[a-zA-Z0-9_-]+'});
  const size=number(16,1,1);size.max=64;
  const color=input('color',paint);
  dialog('New texture',[field('Material ID',id),field('Tile size · px',size),field('Base color',color)],()=>change(()=>{
    addMaterial(project,{id:id.value,label:id.value,width:size.valueAsNumber,color:color.value});
    if(ref) setSurface(project,ref,{material:id.value});
    selectedMaterial=id.value;return true;
  },'Texture added'),'Create');
}
function resizeDialog(id,tile) {
  const w=number(tile.width,1,1),h=number(tile.height,1,1);
  w.max=64;h.max=64;
  dialog('Resize texture',[field('Width · px',w),field('Height · px',h)],()=>change(()=>{
    resizeMaterial(project,id,w.valueAsNumber,h.valueAsNumber);return true;
  },'Texture resized'),'Resize');
}
function removeTextureDialog(id) {
  if(!id) return;
  const fallback=select([['','Require no existing uses'],...Object.keys(project.materials).filter(key=>key!==id).map(key=>[key,key])],'');
  dialog('Remove '+id+'?',[field('Replace existing uses with',fallback)],()=>change(()=>{
    removeMaterial(project,id,fallback.value || undefined);selectedMaterial=null;return true;
  },'Texture removed'),'Remove');
}
async function importTexture(file,ref) {
  if(!file) return;
  try {
    const image=await createImageBitmap(file);
    const ratio=Math.min(1,32/Math.max(image.width,image.height));
    const w=Math.max(1,Math.round(image.width*ratio)),h=Math.max(1,Math.round(image.height*ratio));
    const canvas=node('canvas');
    canvas.width=w; canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingEnabled=false;ctx.drawImage(image,0,0,w,h);image.close();
    const title=file.name.replace(/\.[^.]+$/,'');
    const base=title.toLowerCase().replace(/[^a-z0-9_-]+/g,'-').replace(/^-+|-+$/g,'') || 'imported-texture';
    let id=base;
    for(let n=2;Object.hasOwn(project.materials,id);n++) id=base+'-'+n;
    change(()=>{
      addMaterial(project,materialFromImageData(ctx.getImageData(0,0,w,h),{id,label:title,width:w,height:h}));
      if(ref && item(project,selected)) setSurface(project,ref,{material:id});
      selectedMaterial=id;
    },`Texture imported at ${w} × ${h}`);
  } catch(error) {message(error.message,true);}
}

function renderWiring(target) {
  const runtime=runCircuit(project,latches);
  const setup=block('Circuit',target);
  const add=select(Object.entries(nodeTypes).map(([id,type])=>[id,type.label]),'power');
  setup.append(field('Node type',add),button(selected?'Add node to selection':'Add node',()=>change(()=>{
    activeNode=addNode(project,add.value,{ref:selected || undefined});
  },'Node added'),'full'));
  const nodes=block('Nodes',target);
  if(!project.nodes.length) nodes.append(node('p','Add a source and a device, then connect compatible ports.','muted small'));
  const list=node('div',null,'scene-list');
  for(const element of project.nodes) {
    const run=runtime.nodes[element.id], row=button(null,()=>{activeNode=element.id;renderRight();},'node-button');
    row.append(node('span',element.name),node('span',run?.status || element.type,'pill'));
    press(row,activeNode===element.id);list.append(row);
  }
  nodes.append(list);
  const active=project.nodes.find((entry)=>entry.id===activeNode);
  if(active) renderActiveNode(active,runtime,nodes);
  if(project.nodes.length>1) renderLinks(target);
  if(runtime.errors?.length) target.append(node('p',runtime.errors[0]?.message || String(runtime.errors[0]),'danger small'));
  renderGameControls(target);
}

function renderActiveNode(active,runtime,target) {
  const name=input('text',active.name,{maxLength:90});
  name.addEventListener('change',()=>change(()=>{active.name=name.value.trim() || nodeTypes[active.type].label;},'Node renamed'));
  const action=input('text',active.config?.nativeAction || '',{placeholder:'Game action ID'});
  action.addEventListener('change',()=>change(()=>{active.config={...active.config,nativeAction:action.value.trim()};},'Game action binding updated'));
  target.append(field('Node name',name),field('Native action binding',action));
  if(active.type==='context') {
    for(const [key,title] of [['landed','Landed on ground'],['docked','Docked at station'],['groundClear','Ground clear'],['vacuum','Airlock at vacuum']]) {
      target.append(check(title,Boolean(active.config?.[key]),(on)=>change(()=>{
        active.config={...active.config,[key]:on};
        if(on && key==='landed') active.config.docked=false;
        if(on && key==='docked') active.config.landed=false;
      },'Test context updated')));
    }
  }
  if(active.type==='roverMotion') {
    for(const [key,title] of [['parked','Rover parked'],['outside','Player outside']]) {
      target.append(check(title,Boolean(active.config?.[key]),(on)=>change(()=>{
        active.config={...active.config,[key]:on};
      },'Rover context updated')));
    }
  }
  if(['button','switch','power'].includes(active.type)) {
    const key=active.type==='power'?'enabled':'initial';
    const initial=Boolean(active.config?.[key]);
    const current=Object.hasOwn(latches,active.id)?latches[active.id]:initial;
    target.append(button(active.type==='power'?`Power ${current?'on':'off'}`:`Test ${active.type} · ${current?'on':'off'}`,()=>{
      toggleNode(latches,active.id,initial); renderRight(); draw();
    }));
    target.append(check('On when saved project opens',initial,(on)=>change(()=>{
      delete latches[active.id];active.config={...active.config,[key]:on};
    },'Initial state updated')));
  }
  const outputs=Object.entries(runtime.nodes[active.id]?.outputs || {});
  if(outputs.length) target.append(node('p',outputs.map(([port,on])=>`${port} ${on?'●':'○'}`).join(' · '),'readout'));
  for(const system of project.geometry.nativeBindings || []) {
    if(system.kind==='exit' && system.nodes?.context===active.id){
      target.append(button('Cycle chamber pressure',()=>change(()=>{
        cycleNativePressure(project,system.id,latches);
      },'Pressure cycle completed')));
    }
  }
  const row=node('div',null,'row');
  if(active.ref && item(project,active.ref)) row.append(button('Select device',()=>choose(active.ref,true)));
  row.append(button('Remove node',()=>change(()=>{removeNode(project,active.id);activeNode=null;},'Node removed'),'danger'));
  target.append(row);
}

function renderLinks(target) {
  const box=block('Connections',target), linked=node('div',null,'links');
  for(const link of project.links) {
    const row=node('div',null,'link');
    const src=project.nodes.find((n)=>n.id===link.from), dst=project.nodes.find((n)=>n.id===link.to);
    const text=`${src?.name || link.from} / ${link.output} → ${dst?.name || link.to} / ${link.input}`;
    const remove=button('×',()=>change(()=>disconnect(project,link.id),'Connection removed'));
    remove.setAttribute('aria-label','Remove '+text);
    row.append(node('span',text),remove);linked.append(row);
  }
  box.append(linked,button('Connect two ports',linkDialog,'full'),button('Reset test switches',()=>{latches={};render();message('Test switches reset');},'full'));
}

function linkDialog() {
  const source=project.nodes.filter((entry)=>Object.keys(nodeTypes[entry.type]?.outputs || {}).length);
  const target=project.nodes.filter((entry)=>Object.keys(nodeTypes[entry.type]?.inputs || {}).length);
  const from=select(source.map((n)=>[n.id,n.name]),activeNode || source[0]?.id);
  if(!from.value && source.length) from.selectedIndex=0;
  const to=select(target.map((n)=>[n.id,n.name]),target.find((n)=>n.id!==from.value)?.id);
  const output=select([],null), receive=select([],null);
  function ports(kind,id,el) {
    const definition=nodeTypes[project.nodes.find((entry)=>entry.id===id)?.type]?.[kind] || {};
    el.replaceChildren(...Object.entries(definition).map(([key,port])=>new Option(`${port.label} · ${port.kind}`,key)));
  }
  const update=()=>{ports('outputs',from.value,output);ports('inputs',to.value,receive);};
  from.addEventListener('change',update);to.addEventListener('change',update);update();
  dialog('Connect ports',[field('From node',from),field('Output',output),field('To node',to),field('Input',receive)],()=>change(()=>{
    connect(project,from.value,output.value,to.value,receive.value);return true;
  },'Ports connected'),'Connect');
}

function renderGameControls(target) {
  const actions=Object.entries(project.actions.actions || {}).filter(([,value])=>Array.isArray(value.cycle) || value.node || value.nativeBinding);
  if(!actions.length) return;
  const box=block('Game controls',target);
  const picker=select(actions.map(([id,value])=>[id,value.label || id]),actions[0][0]);
  const condition=select([['flight','In flight'],['landed','Landed'],['docked','Docked']],'landed');
  const readout=node('p','Preview the ship’s authored game controls.','muted small');
  const work=button('Use control',()=>{
    const action=project.actions.actions[picker.value];
    if(action.node || action.nativeBinding) {
      attempt(()=>{
        if(action.nativeBinding) {
          cycleNativePressure(project,action.nativeBinding,latches);
          readout.textContent='Pressure cycle completed';
        } else {
          const control=project.nodes.find((entry)=>entry.id===action.node);
          if(!control) throw Error('This control no longer has a circuit node.');
          const on=toggleNode(latches,control.id,Boolean(control.config?.initial));
          readout.textContent=control.name+' · '+(on?'on':'off');
        }
        draw();
      });
      return;
    }
    gamePreview ??= {cabin:cabinState({},project.actions)};
    const now=performance.now()/1000;
    stepCabin(gamePreview.cabin,now);
    const effect=useControl(gamePreview.cabin,project.actions,picker.value,{docked:condition.value==='docked',t:now});
    readout.textContent=effect.say || (effect.helm?'Helm interaction ready':`${picker.selectedOptions[0].textContent} · ${gamePreview.cabin[project.actions.actions[picker.value].state] || 'ready'}`);
    draw();
    if(gamePreview.cabin.cycleTo) {
      const session=gamePreview;
      setTimeout(()=>{
        if(gamePreview!==session) return;
        stepCabin(session.cabin,performance.now()/1000);
        readout.textContent=`Airlock pressure · ${session.cabin.pressure}`;draw();
      },3050);
    }
  });
  box.append(field('Available action',picker),field('Ship condition',condition),work,readout);
}

function setProject(value, entry = null) {
  stopWalk();
  project=value;selected=null;activeNode=null;view.room='';view.cutaway=!!entry?.cutaway;
  view.openCanopies=new Set(entry?.openCanopy ? project.geometry.interior.filter((part)=>part.roverCanopy).map((part)=>part.id) : []);
  view.roverTerrain=new Map();
  terrainWheel=0;
  focusKind=project.geometry.rooms.length ? 'rooms' : 'exterior';
  catalogId=entry?.id ?? null;
  $('#preview-link').disabled=!catalogId;
  past.length=0;future.length=0;latches={};gamePreview=null;selectedMaterial=null;unsaved=false;
  Object.assign(flight,{forward:0,up:0,roll:0,gear:true,vector:Math.PI/2});
  render();viewport.fit();
}
function fresh() {
  const draft=normalize(createProject('Untitled ship'));
  const room=addItem(draft,'rooms',{name:'Main compartment',size:[5,4,2.7]});
  const lamp=catalog.find((entry)=>entry.wireType==='light' && entry.kind==='interior');
  if(lamp){
    const ref=placeComponent(draft,lamp,room,[0,.8,2.4]);addStarterCircuit(draft,ref);
  }
  return draft;
}
function setPreviewAddress(id) {
  const address=new URL(location.href);
  if(id) address.searchParams.set('asset',id);
  else address.searchParams.delete('asset');
  history.replaceState(null,'',address);
}

async function openProposal(id, link=true) {
  loading=true;$('#samples').disabled=true;
  message('Opening '+id+'…');
  try {
    setProject(await fetchProposal(id),assets.get(id));
    if(link) setPreviewAddress(id);
    message('Proposal opened');
  }
  catch(error) {if(!project)setProject(fresh());message(error.message,true);}
  finally {loading=false;$('#samples').disabled=false;}
}
async function importFiles(files) {
  try {
    if(!files.length) return;
    const entries=await Promise.all(Array.from(files,async file=>[file.name.replace(/\.json$/i,''),JSON.parse(await file.text())]));
    const lookup=Object.fromEntries(entries);
    let source=lookup.project || lookup.geometry && {...lookup} || (entries.length===1?entries[0][1]:null);
    if(!source) throw Error('Choose project.json, or geometry.json with optional materials.json and actions.json.');
    const wired=lookup['editor-wiring'];
    if(!lookup.project && wired?.format==='space-wanderer-wiring') {
      source={...source,nodes:wired.nodes || [],links:wired.links || [],drives:wired.drives || [],
        components:wired.components || {}};
    }
    const imported=normalize(source);
    confirmReplace(()=>{setProject(imported);setPreviewAddress(null);message('Asset imported');return true;});
  } catch(error) {message(error.message,true);}
}
function save() {
  attempt(()=>{
    localStorage.setItem(storeKey,JSON.stringify(project));unsaved=false;
    setPreviewAddress(null);
    message('Draft saved in this browser');
  });
}
function download() {
  attempt(()=>{
    const archive=exportShip(project), href=URL.createObjectURL(archive), anchor=node('a');
    anchor.href=href;anchor.download=(project.geometry.ship.name.toLowerCase().replace(/[^a-z0-9_-]+/g,'-').replace(/^-|-$/g,'') || 'ship')+'.zip';
    document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(href),2000);
    message('Asset package exported');
  });
}

$('#dialog-form').addEventListener('submit',(event)=>{
  event.preventDefault();$('#dialog-error').textContent='';
  try {
    if(resolver?.()===false){
      $('#dialog-error').textContent=$('#status').textContent;
      return;
    }
    $('#dialog').close();
  } catch(error){$('#dialog-error').textContent=error.message;}
});
$('#cancel-dialog').addEventListener('click',()=>$('#dialog').close());
$('#dialog').addEventListener('close',()=>{resolver=null;});
$('#left-tabs').addEventListener('click',(event)=>{if(event.target.dataset.left){leftPanel=event.target.dataset.left;render();}});
$('#right-tabs').addEventListener('click',(event)=>{if(event.target.dataset.right){rightPanel=event.target.dataset.right;render();}});
$('#view-mode').addEventListener('click',(event)=>{
  const mode=event.target.dataset.mode;
  if(mode==='walk') return enterWalk();
  if(!mode) return;
  stopWalk();view.mode=mode;viewport.setMode(mode);render();
});
$('#walk-room').addEventListener('change',(e)=>{
  if(e.target.value) walking?.enter(e.target.value);
  e.target.value='';
});
for(const key of ['grid','cutaway','wires']) $('#'+key).addEventListener('click',()=>{view[key]=!view[key];render();});
$('#fit').addEventListener('click',()=>viewport.fit());
$('#undo').addEventListener('click',()=>undo());
$('#redo').addEventListener('click',()=>undo(true));
$('#save').addEventListener('click',()=>{if(project)save();});
$('#export').addEventListener('click',()=>{if(project)download();});
$('#new').addEventListener('click',()=>{if(project&&!loading) confirmReplace(()=>{setProject(fresh());setPreviewAddress(null);message('New draft opened');return true;});});
for (const { label, entries } of assetGroups) {
  const group=document.createElement('optgroup');
  group.label=label;
  for (const entry of entries) group.append(new Option(entry.name,entry.id));
  $('#samples').append(group);
}
$('#preview-link').addEventListener('click',async ()=>{
  try {
    const url=new URL(location.href);
    url.searchParams.set('asset',catalogId);
    await navigator.clipboard.writeText(url.href);
    message('Catalog preview link copied. Export the asset to share edits.');
  } catch {
    setPreviewAddress(catalogId);
    message('Copy the preview URL from the address bar.');
  }
});
$('#samples').addEventListener('change',(event)=>{
  const {value}=event.target;event.target.value='';
  if(value && !loading) confirmReplace(()=>{openProposal(value);return true;});
});
$('#import').addEventListener('click',()=>$('#import-files').click());
$('#import-files').addEventListener('change',(event)=>{importFiles(event.target.files);event.target.value='';});
$('#project-name').addEventListener('change',(event)=>{
  if(project) change(()=>{project.geometry.ship.name=event.target.value.trim() || 'Untitled ship';},'Asset renamed');
});
document.addEventListener('keydown',(event)=>{
  if(event.ctrlKey||event.metaKey){
    const key=event.key.toLowerCase();
    if(key==='s' && project){event.preventDefault();save();}
    else if(key==='z' && !['INPUT','TEXTAREA'].includes(event.target.tagName)){
      event.preventDefault();undo(event.shiftKey);
    }
  }
});
$('#viewport').addEventListener('keydown',(event)=>{
  if(walking || event.key.toLowerCase()!=='e' || event.repeat || !selected) return;
  const binding=project.geometry.nativeBindings?.find((item)=>item.access &&
    (selected.kind==='interactions' && selected.id===item.access.interaction ||
     selected.kind==='interior' && selected.id===item.access.handle));
  if(binding) {event.preventDefault();useRoverHandle(binding);}
});
let stored;
try {stored=localStorage.getItem(storeKey); if(stored) stored=normalize(JSON.parse(stored));}
catch(error){message('Saved draft could not be read. '+error.message,true);stored=null;}
const requestedAsset=new URLSearchParams(location.search).get('asset');
if(requestedAsset) openProposal(requestedAsset);
else if(stored){setProject(stored);message('Saved draft restored');}
else openProposal('latchwing',false);
