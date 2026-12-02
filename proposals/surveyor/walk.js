import { bakeGeometry } from '../../ship-editor/model.js';
import { cycleNativePressure } from '../../ship-editor/native.js';
import { createViewport } from '../../ship-editor/viewport.js';
import { runCircuit, toggleNode } from '../../ship-editor/wiring.js';
import { inPoly, segDist } from '../../src/ships/build.js';
import { loadSurveyor } from './project.js';

const scene = document.querySelector('#scene');
const place = document.querySelector('#place');
const prompt = document.querySelector('#prompt');
const message = document.querySelector('#message');
const viewpoint = document.querySelector('#viewpoint');
const moveKeys = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','ControlLeft','ControlRight']);
const keys = new Set();

loadSurveyor().then(start).catch((error)=>{
  place.textContent='Surveyor could not load';
  message.textContent=error.message;
  console.error(error);
});

function start(project) {
  const geometry = bakeGeometry(project);
  const rooms = new Map(geometry.rooms.map(r=>[r.id,r]));
  const doors = new Map(project.nodes.filter(n=>n.type==='door' && n.ref?.kind==='portals').map(n=>[n.ref.id,n.id]));
  const nodes = new Map(project.nodes.map(n=>[n.id,n]));
  const latches = {};
  const view = createViewport(scene,{resolution:[320,180]});
  const player = { ...geometry.spawn, pitch:.08, crouch:false };
  const boxes = new Map(geometry.rooms.map(r=>[r.id,geometry.interior.filter(p=>p.room===r.id && p.solid && p.box).map(p=>p.box)]));
  const portals = new Map(geometry.rooms.map(r=>[r.id,geometry.portals.filter(p=>p.a===r.id || p.b===r.id)]));
  const ladders = new Map(geometry.rooms.map(r=>[r.id,geometry.ladders.filter(p=>p.a===r.id || p.b===r.id)]));
  const center = (polygon) => polygon.reduce(([x,y],p)=>[x+p[0]/polygon.length,y+p[1]/polygon.length],[0,0]);
  const centers = new Map(geometry.rooms.map(r=>[r.id,center(r.outline)]));
  const dist = (x,y) => Math.hypot(x-player.x,y-player.y);
  const clearance = .17;
  let runtime, climb = null, last = 0, drawnRoom, viewOrigin;

  const stops = [
    ['Helm',geometry.spawn], ['Mess hall',{room:'galley',x:-18.3,y:2.42,yaw:1.1}],
    ['Engineering',{room:'engineering',x:-25.5,y:.2,yaw:2.6}],
    ['HVAC and duct hatch',{room:'hvac',x:-28.6,y:10.9,yaw:1.85}],
    ['Beetle bay',{room:'roverbay',x:-21.8,y:-6.8,yaw:-.49}],
    ['Skiff bay',{room:'flyerbay',x:16,y:5.3,yaw:-.6}],
    ['Personnel airlock',{room:'airlock',x:-22.12,y:-19,yaw:-1.57}],
    ['Service spine',{room:'corridor_aft',x:-19.8,y:.1,yaw:3.08}],
    ['Return duct inspection',{room:'service-duct-a',x:-29.12,y:12.42,yaw:1.31}],
    ['Main breaker',{room:'engineering',x:-26.87,y:2.86,yaw:1.58}],
  ];
  for (const [i,[label]] of stops.entries()) viewpoint.add(new Option(label,String(i)));
  viewpoint.disabled=false;
  viewpoint.addEventListener('change',()=>{
    Object.assign(player,stops[Number(viewpoint.value)][1],{pitch:0});
    climb=null;
    keys.clear();
    update();
    scene.focus();
  });

  function sync() {
    runtime=runCircuit(project,latches);
    const lock=geometry.nativeBindings.find(b=>b.kind==='exit');
    const state=lock && runtime.nodes[lock.nodes.airlock]?.outputs;
    runtime.openDoors=state ? { [lock.innerPortal]:state.innerOpen, [lock.hatch]:state.outerOpen } : {};
    drawnRoom=null;
  }
  function isOpen(door) {
    return runtime.openDoors[door.id] ?? (door.door ? Boolean(runtime.nodes[doors.get(door.id)]?.outputs.open) : true);
  }
  function clear(r,x,y) {
    if(!inPoly(r.outline,x,y)) return false;
    const atOpenPortal=portals.get(r.id).some(p=>{
      if(!p.b || !isOpen(p)) return false;
      const [[ax,ay],[bx,by]]=p.segment, dx=bx-ax,dy=by-ay, w=Math.hypot(dx,dy);
      const s=((x-ax)*dx+(y-ay)*dy)/w;
      return s>clearance && s<w-clearance && segDist(x,y,p.segment)<clearance+.10;
    });
    if(!atOpenPortal && r.outline.some((p,i)=>segDist(x,y,[p,r.outline[(i+1)%r.outline.length]])<clearance)) return false;
    const solid=([a,b,z,c,d,h])=>h>r.floor+.20 && z<r.floor+1.55 && x>a-clearance && x<c+clearance && y>b-clearance && y<d+clearance;
    if(boxes.get(r.id).some(solid) ||
      geometry.preview.stowedVehicles?.some(v=>v.room===r.id && !runtime.nodes[v.node]?.active && solid(v.bounds))) return false;
    if(ladders.get(r.id).some(l=>l.b===r.id && inPoly(l.outline,x,y))) return false;
    return !geometry.deckWindows?.some(w=>w.room===r.id &&
      runtime.nodes[w.id.replace('-reveal','-servo')]?.active && inPoly(w.outline,x,y));
  }
  function translate(dx,dy) {
    const r=rooms.get(player.room);
    const next=[r,...portals.get(r.id).filter(p=>p.b && isOpen(p)).map(p=>rooms.get(p.a===r.id?p.b:p.a))];
    for (const [x,y] of [[player.x+dx,player.y+dy],[player.x+dx,player.y],[player.x,player.y+dy]]) {
      const room=next.find(other=>clear(other,x,y));
      if(room) { Object.assign(player,{room:room.id,x,y}); return; }
    }
  }
  function target() {
    return geometry.interactions.filter(a=>a.room===player.room && dist(...a.point)<(a.radius || 1.65))
      .map(a=>{
        const [x,y]=a.point, d=dist(x,y), front=(Math.cos(player.yaw)*(x-player.x)+Math.sin(player.yaw)*(y-player.y))/Math.max(d,.001);
        return {a,score:d+(1-front)*1.1};
      }).sort((a,b)=>a.score-b.score)[0]?.a;
  }
  function nearbyLadder(up) {
    return ladders.get(player.room).find(p=>(up ? p.a : p.b)===player.room && dist(...center(p.outline))<1.45);
  }
  function ladder(up) {
    const p=nearbyLadder(up);
    if(!p || climb) return;
    const next=rooms.get(up ? p.b : p.a), here=rooms.get(player.room), middle=center(p.outline);
    const landing=Array.from({length:8},(_,i)=>middle.map((v,k)=>v+1.12*Math[k?'sin':'cos'](i*Math.PI/4))).find(([x,y])=>clear(next,x,y));
    if(!landing) { message.textContent='Landing is obstructed.'; return; }
    climb={from:[player.x,player.y,here.floor+1.59],middle,to:[...landing,next.floor+1.59],room:next.id,at:performance.now()};
    drawnRoom=null;
  }
  function interact() {
    if(climb) return;
    const action=target();
    if(!action) return;
    const def=project.actions.actions[action.action], node=nodes.get(def?.node);
    if(!node) return;
    const assembly=geometry.nativeBindings.find(b=>b.controls.includes(action.id));
    // Chamber cycling is mechanical in the preview. The controller supplies
    // the interlock state for both doors.
    try {
      if (assembly && def.nativeAction==='exit') {
        const result=runtime.nodes[assembly.nodes.exit]?.outputs;
        message.textContent=result?.eva?'Exterior access available.':result?.concourse?'Dock access available.':'Seal conditions block exit.';
      } else {
        toggleNode(latches,node.id,node.config?.initial);
        sync();
        message.textContent=action.label+' · '+runtime.nodes[node.id].status;
      }
    } catch(error) { message.textContent=error.message; }
  }

  function update(now=performance.now()) {
    const room=rooms.get(player.room), h=player.crouch || room.use==='duct' ? .96 : 1.59;
    let position=[player.x,player.y,room.floor+h];
    if(climb) {
      const t=Math.min(1,(now-climb.at)/1500);
      const interpolate=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u);
      const [x,y]=climb.middle;
      const a=[x,y,climb.from[2]], b=[x,y,climb.to[2]];
      position=t<.2 ? interpolate(climb.from,a,t/.2)
        : t<.8 ? interpolate(a,b,(t-.2)/.6) : interpolate(b,climb.to,(t-.8)/.2);
      if(t===1) { Object.assign(player,{x:position[0],y:position[1],room:climb.room}); climb=null; }
    }
    const cameraRoom=rooms.get(player.room);
    if(drawnRoom!==player.room || dist(...viewOrigin)>11) {
      const walkRooms=new Set(geometry.rooms.filter(r=>{
        const [x,y]=centers.get(r.id);
        return Math.abs(cameraRoom.floor-r.floor)<=5.01 && dist(x,y)<30;
      }).map(r=>r.id));
      view.render(project,null,{mode:'orbit',runtime,cutaway:false,grid:false,wires:false,walkGeometry:geometry,walkRooms});
      drawnRoom=player.room;
      viewOrigin=[player.x,player.y];
    }
    place.textContent=cameraRoom.name + (cameraRoom.use==='duct'?' · crouched':'');
    const control=target(), up=nearbyLadder(true), down=nearbyLadder(false);
    const tip=climb?'Climbing':[
      control && 'E · '+control.label, up && 'R · climb to '+rooms.get(up.b).name, down && 'F · descend to '+rooms.get(down.a).name,
      cameraRoom.id==='airlock' && 'C · cycle chamber pressure',
    ].filter(Boolean).join('   /   ');
    prompt.textContent=tip;
    prompt.hidden=!tip;
    view.setEye({position,yaw:player.yaw,pitch:player.pitch,room:player.room});
  }

  function tick(now) {
    const dt=Math.min(.04,(now-last)/1000);
    last=now;
    if(climb) update(now);
    else if(keys.size) {
      player.yaw+=((keys.has('ArrowRight')?1:0)-(keys.has('ArrowLeft')?1:0))*dt*1.8;
      player.pitch=Math.max(-1.34,Math.min(1.34,player.pitch+((keys.has('ArrowDown')?1:0)-(keys.has('ArrowUp')?1:0))*dt*1.5));
      player.crouch=keys.has('ControlLeft') || keys.has('ControlRight');
      const pace=player.crouch || rooms.get(player.room).use==='duct' ? 1.25 : 3.65;
      const f=(Number(keys.has('KeyW'))-Number(keys.has('KeyS')))*pace*dt;
      const r=(Number(keys.has('KeyD'))-Number(keys.has('KeyA')))*pace*dt;
      if(f || r) translate(f*Math.cos(player.yaw)-r*Math.sin(player.yaw),f*Math.sin(player.yaw)+r*Math.cos(player.yaw));
      update(now);
    }
    requestAnimationFrame(tick);
  }

  scene.addEventListener('click',()=>{
    scene.focus();
    const lock=scene.requestPointerLock?.();
    lock?.catch(()=>{});
  });
  document.addEventListener('mousemove',(e)=>{
    if(document.pointerLockElement!==scene) return;
    player.yaw+=e.movementX*.0032;
    player.pitch=Math.max(-1.34,Math.min(1.34,player.pitch+e.movementY*.0032));
    update();
  });
  window.addEventListener('keydown',(e)=>{
    if(document.activeElement!==scene && document.pointerLockElement!==scene) return;
    if(moveKeys.has(e.code)) { e.preventDefault(); keys.add(e.code); }
    if(e.repeat) return;
    if(e.code==='KeyE') interact();
    if(e.code==='KeyR') ladder(true);
    if(e.code==='KeyF') ladder(false);
    if(e.code==='KeyC' && player.room==='airlock') {
      try {
        cycleNativePressure(project,geometry.nativeBindings[0].id,latches);
        sync();
        message.textContent='Chamber cycled. Check pressure before opening.';
      } catch(error) { message.textContent=error.message; }
    }
    update();
  });
  window.addEventListener('keyup',(e)=>{keys.delete(e.code); if(e.code.startsWith('Control')){player.crouch=false;update();}});
  window.addEventListener('blur',()=>keys.clear());
  sync();
  update();
  requestAnimationFrame(tick);
}
