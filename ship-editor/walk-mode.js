import { bakeGeometry } from './model.js';
import { cycleNativePressure } from './native.js';
import { runCircuit, toggleNode } from './wiring.js';
import { inPoly, segDist } from '../src/ships/build.js';
import { axis, controls, keyActions, keyHeld, promptOf, tap } from '../src/ui/controls.js';
import { pad } from '../src/ui/gamepad.js';
import { EYE, EYE_CROUCH, EYE_CRAWL } from '../src/walk/walker.js';

const footActions = ['walk.use','walk.down','walk.crouch','walk.run','walk.plan','walk.shutters','walk.help','walk.pause'];

export function startAssetWalk({project, view, scene, place, prompt, message, plan, hints,
  initialRoom, getLatches, runtimeFor,
  onChange = () => {}, onAuthored = () => '', onExit = () => {}, preview = () => ({})}) {
  const latches = {};
  getLatches ??= () => latches;
  runtimeFor ??= () => runCircuit(project,getLatches());
  const geometry = bakeGeometry(project);
  const rooms = new Map(geometry.rooms.map(r=>[r.id,r]));
  const doors = new Map(project.nodes.filter(n=>n.type==='door' && n.ref?.kind==='portals').map(n=>[n.ref.id,n.id]));
  const nodes = new Map(project.nodes.map(n=>[n.id,n]));
  const requests = new Map(project.links.filter(l=>l.input==='open' && l.output==='on'
    && ['switch','button'].includes(nodes.get(l.from)?.type)).map(l=>[l.to,nodes.get(l.from)]));
  const manualDoors = {};
  const player = { yaw:0, pitch:0, crouch:false };
  const boxes = new Map(geometry.rooms.map(r=>[r.id,geometry.interior.filter(p=>p.room===r.id && p.solid)
    .map(p=>p.collisionBox || p.box).filter(Boolean)]));
  const portals = new Map(geometry.rooms.map(r=>[r.id,geometry.portals.filter(p=>p.a===r.id || p.b===r.id)]));
  const ladders = new Map(geometry.rooms.map(r=>[r.id,geometry.ladders.filter(p=>p.a===r.id || p.b===r.id)]));
  const center = (polygon) => polygon.reduce(([x,y],p)=>[x+p[0]/polygon.length,y+p[1]/polygon.length],[0,0]);
  const centers = new Map(geometry.rooms.map(r=>[r.id,center(r.outline)]));
  const keys = new Set();
  const events = new AbortController();
  const signal = events.signal;
  const touch = {forward:0,side:0};
  const useKey = () => promptOf('walk.use','E');
  const downKey = () => promptOf('walk.down','Q');
  hints.textContent=[
    ['walk.kFwd','W','forward'],['walk.kBack','S','back'],['walk.kLeft','A','strafe left'],['walk.kRight','D','strafe right'],
    ['walk.kRun','Shift','run'],['walk.crouch','C','crouch'],['walk.use','E','use or climb up'],
    ['walk.down','Q','climb down'],['walk.plan','P','deck plan'],['walk.pause','Esc','leave Walk'],
  ].map(([id,key,label])=>promptOf(id,key)+' '+label).join(' · ');
  const bindings = geometry.nativeBindings || [];
  let help = false, planOn = false, shutters, sprint = false, captured = false, drag = null, frame;
  const dist = (x,y) => Math.hypot(x-player.x,y-player.y);
  const clearance = .17;
  let runtime, climb = null, last = 0, drawnRoom, viewOrigin;

  function sync() {
    runtime=runtimeFor();
    const open={...manualDoors};
    for(const lock of bindings.filter(b=>b.kind==='exit')) {
      const state=runtime.nodes[lock.nodes.airlock]?.outputs;
      if(state) Object.assign(open,{[lock.innerPortal]:state.innerOpen,[lock.hatch]:state.outerOpen});
    }
    runtime={...runtime, openDoors:{...open,...runtime.openDoors}, ...(shutters===undefined?{}:{shutters})};
    drawnRoom=null;
  }
  function isOpen(door) {
    return runtime.openDoors[door.id] ?? (door.door || door.seal || doors.has(door.id) ? Boolean(runtime.nodes[doors.get(door.id)]?.outputs.open) : true);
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
      geometry.preview?.stowedVehicles?.some(v=>v.room===r.id && !runtime.nodes[v.node]?.active && solid(v.bounds))) return false;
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
    const choices=geometry.interactions.filter(a=>a.room===player.room && dist(...a.point)<(a.radius || 1.65))
      .map(a=>({a, point:a.point, label:a.label || a.action}));
    for(const p of portals.get(player.room)) {
      const drive=doors.get(p.id), request=requests.get(drive);
      if((!p.door && !p.seal && !drive) || drive && !request || bindings.some(b=>[b.hatch,b.innerPortal].includes(p.id))) continue;
      if(segDist(player.x,player.y,p.segment)>1.5) continue;
      choices.push({door:p,request,point:center(p.segment),label:(isOpen(p)?'Close ':'Open ')+(p.label || 'hatch')});
    }
    const up=nearbyLadder(true);
    if(up) choices.push({ladder:up,point:center(up.outline),label:'climb to '+rooms.get(up.b).name});
    return choices.map(t=>{
      const [x,y]=t.point,d=dist(x,y);
      const front=(Math.cos(player.yaw)*(x-player.x)+Math.sin(player.yaw)*(y-player.y))/Math.max(d,.001);
      return {...t,score:d+(1-front)*1.1};
    }).sort((a,b)=>a.score-b.score)[0];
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
    climb={from:[player.x,player.y,here.floor+EYE],middle,to:[...landing,next.floor+EYE],room:next.id,at:performance.now()};
    drawnRoom=null;
  }
  function interact(t) {
    try {
      if(t.door) {
        if(t.request) toggleNode(getLatches(),t.request.id,t.request.config?.initial);
        else manualDoors[t.door.id]=!isOpen(t.door);
        message.textContent=t.label;
      } else {
        const action=t.a, def=project.actions?.actions?.[action.action];
        const n=nodes.get(def?.node) || project.nodes.find(n=>n.ref?.kind==='interactions' && n.ref.id===action.id);
        const assembly=bindings.find(b=>b.controls?.includes(action.id));
        if(def?.nativeBinding) {
          cycleNativePressure(project,def.nativeBinding,getLatches());
          message.textContent='Pressure cycle completed.';
        } else if(assembly?.kind==='exit' && def?.nativeAction==='exit' && n) {
          toggleNode(getLatches(),n.id,n.config?.initial);
          const effect=runtimeFor().nodes[assembly.nodes.exit]?.outputs;
          message.textContent=effect?.eva?'Exterior access available.':effect?.concourse?'Dock access available.':'Seal conditions block exit.';
        } else if(n) {
          toggleNode(getLatches(),n.id,n.config?.initial);
          message.textContent=n.name+' · '+runtimeFor().nodes[n.id].status;
        } else message.textContent=onAuthored(action.action) || 'No preview circuit assigned.';
      }
      sync();
      onChange();
    } catch(error) { message.textContent=error.message; }
  }

  function command(id) {
    if(id==='walk.pause') { onExit(); return; }
    if(id==='walk.plan') {
      planOn=!planOn;
      if(planOn && document.pointerLockElement===scene) document.exitPointerLock();
    } else if(id==='walk.help') help=!help;
    else if(id==='walk.crouch') player.crouch=!player.crouch;
    else if(id==='walk.run') sprint=!sprint;
    else if(id==='walk.shutters' && geometry.windows.length) {
      shutters=!(shutters ?? runtime.shutters);
      sync();
    }
    else if(!climb && !planOn) {
      if(id==='walk.down') ladder(false);
      if(id==='walk.use') {
        const t=target();
        if(t?.ladder) ladder(true);
        else if(t) interact(t);
      }
    }
    update();
  }
  function update(now=performance.now()) {
    const room=rooms.get(player.room), h=room.use==='duct' ? EYE_CRAWL : player.crouch ? EYE_CROUCH : EYE;
    let position=[player.x,player.y,room.floor+h];
    if(climb) {
      const t=Math.min(1,(now-climb.at)/1500);
      const interpolate=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u);
      const [x,y]=climb.middle;
      const a=[x,y,climb.from[2]], b=[x,y,climb.to[2]];
      position=t<.2 ? interpolate(climb.from,a,t/.2)
        : t<.8 ? interpolate(a,b,(t-.2)/.6) : interpolate(b,climb.to,(t-.8)/.2);
      if(t===1) {
        const yaw=Math.atan2(y-position[1],x-position[0]);
        Object.assign(player,{x:position[0],y:position[1],room:climb.room,yaw});
        climb=null;
      }
    }
    const cameraRoom=rooms.get(player.room);
    if(drawnRoom!==player.room || dist(...viewOrigin)>11) {
      const walkRooms=new Set(geometry.rooms.filter(r=>{
        const [x,y]=centers.get(r.id);
        return Math.abs(cameraRoom.floor-r.floor)<=5.01 && dist(x,y)<30;
      }).map(r=>r.id));
      view.render(project,null,{mode:'orbit',runtime,cutaway:false,grid:false,wires:false,walkGeometry:geometry,walkRooms,...preview()});
      drawnRoom=player.room;
      viewOrigin=[player.x,player.y];
    }
    place.textContent=cameraRoom.name + (cameraRoom.use==='duct'?' · crouched':'');
    const control=target(), down=nearbyLadder(false);
    const tip=climb?'Climbing':[
      control && useKey()+' · '+control.label,
      down && downKey()+' · descend to '+rooms.get(down.a).name,
    ].filter(Boolean).join('   /   ');
    prompt.textContent=tip || 'Click the viewport to look around';
    prompt.hidden=!tip && (captured || planOn || !!touch.panel);
    plan.hidden=!planOn;
    hints.hidden=!help;
    if(planOn) drawPlan(plan,geometry.rooms.filter(r=>Math.abs(r.floor-cameraRoom.floor)<.04),player);
    view.setEye({position,yaw:player.yaw,pitch:player.pitch,room:player.room});
  }

  function enter(spot) {
    const requested=typeof spot==='string' ? spot : spot?.room;
    const r=rooms.get(requested) || rooms.get(geometry.spawn?.room) || geometry.rooms[0];
    const saved=typeof spot==='object' && spot ? spot
      : geometry.spawn?.room===r.id ? geometry.spawn : geometry.preview?.walkSpots?.[r.id];
    const middle=centers.get(r.id);
    const candidates=[...(saved ? [[saved.x,saved.y]] : []),middle];
    for(const corner of r.outline) for(const weight of [.26,.50,.72]) candidates.push(
      middle.map((v,i)=>v+(corner[i]-v)*weight));
    const [x,y]=candidates.find(([x,y])=>clear(r,x,y)) || middle;
    Object.assign(player,{room:r.id,x,y,yaw:saved?.yaw || 0,pitch:0,crouch:false});
    climb=null;
    keys.clear();
    update();
    scene.focus({preventScroll:true});
  }

  function look(dx,dy,sensitivity=.0026) {
    if(planOn || climb) return;
    player.yaw+=dx*sensitivity;
    player.pitch=Math.max(-1.34,Math.min(1.34,player.pitch+dy*sensitivity*(controls.invertWalk?-1:1)));
    update();
  }
  function tick(now) {
    const dt=Math.min(.055,(now-(last || now))/1000);
    last=now;
    pad.poll();
    if(touch.panel) touch.panel.hidden=pad.connected;
    if(pad.connected) for(const id of footActions) if(tap(id) && !signal.aborted) command(id);
    if(signal.aborted) return;
    if(climb) update(now);
    else if(!planOn) {
      const kv=(a,b)=>Number(keyHeld('walk.'+a,keys))-Number(keyHeld('walk.'+b,keys));
      const yaw=kv('kTurnRight','kTurnLeft')*1.9+axis('walk.lookX')*2.4;
      const pitch=axis('walk.lookY')*1.8;
      const f=kv('kFwd','kBack')+touch.forward-axis('walk.moveY'), r=kv('kRight','kLeft')+touch.side+axis('walk.moveX');
      const magnitude=Math.hypot(f,r);
      if(magnitude<.20) sprint=false;
      if(yaw || pitch || magnitude) {
        player.yaw+=yaw*dt;
        player.pitch=Math.max(-1.34,Math.min(1.34,player.pitch+pitch*dt));
        const pace=rooms.get(player.room).use==='duct' ? .6 : player.crouch ? .7 : (sprint || keyHeld('walk.kRun',keys)) ? 3.2 : 1.5;
        const speed=pace*dt/Math.max(1,magnitude), c=Math.cos(player.yaw), s=Math.sin(player.yaw);
        translate((f*c-r*s)*speed,(f*s+r*c)*speed);
        update(now);
      }
    }
    frame=requestAnimationFrame(tick);
  }

  const key=(e)=>e.key.length===1?e.key.toLowerCase():e.key;
  scene.addEventListener('click',()=>{
    if(planOn || document.pointerLockElement===scene || matchMedia('(pointer: coarse)').matches) return;
    scene.focus({preventScroll:true});
    scene.requestPointerLock?.()?.catch(()=>{});
  },{signal});
  document.addEventListener('pointerlockchange',()=>{
    const wasCaptured=captured;
    captured=document.pointerLockElement===scene;
    if(wasCaptured && !captured) {
      keys.clear();
      if(!planOn) {onExit();return;}
    }
    update();
  },{signal});
  scene.addEventListener('pointerdown',e=>{if(e.button===0)drag=[e.clientX,e.clientY];},{signal});
  window.addEventListener('pointerup',()=>{drag=null;},{signal});
  window.addEventListener('pointercancel',()=>{drag=null;},{signal});
  window.addEventListener('mousemove',e=>{
    if(document.pointerLockElement===scene) look(e.movementX,e.movementY);
    else if(drag) {
      look((e.clientX-drag[0])*1.4,(e.clientY-drag[1])*1.4);
      drag=[e.clientX,e.clientY];
    }
  },{signal});
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey || e.altKey || e.metaKey || (document.activeElement!==scene && document.pointerLockElement!==scene)) return;
    const k=key(e);
    keys.add(k);
    const modified=e.shiftKey && k!=='Shift' ? keyActions('walk','shift+'+k) : [];
    const actions=modified.length?modified:keyActions('walk',k);
    if(actions.length) { e.preventDefault(); e.stopPropagation(); }
    if(!e.repeat) for(const id of actions) if(!signal.aborted) command(id);
  },{signal,capture:true});
  window.addEventListener('keyup',e=>keys.delete(key(e)),{signal});
  window.addEventListener('blur',()=>keys.clear(),{signal});
  if(matchMedia('(pointer: coarse)').matches) mountTouchPad();
  sync();
  enter(initialRoom);
  frame=requestAnimationFrame(tick);
  return {
    enter,
    refresh(){sync();update();},
    dispose(){
      events.abort();
      cancelAnimationFrame(frame);
      if(document.pointerLockElement===scene) document.exitPointerLock();
      touch.panel?.remove();
      view.setEye(null);
      plan.hidden=true;
      hints.hidden=true;
    },
  };

  function mountTouchPad() {
    const panel=document.createElement('div');
    panel.className='asset-walk-touch';
    panel.innerHTML='<div class="asset-walk-look" aria-label="Drag to look"></div>'+
      '<div class="asset-walk-stick" aria-label="Move"><span></span></div><div class="asset-walk-buttons"></div>';
    scene.after(panel);
    touch.panel=panel;
    const stick=panel.querySelector('.asset-walk-stick'), knob=stick.firstElementChild;
    const lookPad=panel.querySelector('.asset-walk-look');
    function track(area, move, reset=()=>{}) {
      let previous=null;
      area.addEventListener('pointerdown',e=>{
        area.setPointerCapture(e.pointerId);
        previous=e;
        move(e,e);
      },{signal});
      area.addEventListener('pointermove',e=>{
        if(previous?.pointerId!==e.pointerId) return;
        move(e,previous);
        previous=e;
      },{signal});
      area.addEventListener('lostpointercapture',()=>{previous=null;reset();},{signal});
    }
    track(stick,e=>{
      const {left,top,width}=stick.getBoundingClientRect();
      const x=(e.clientX-left-width/2)/(width*.36), y=(e.clientY-top-width/2)/(width*.36);
      const scale=Math.max(1,Math.hypot(x,y));
      Object.assign(touch,{side:x/scale,forward:-y/scale});
      knob.style.translate=touch.side*25+'px '+(-touch.forward*25)+'px';
    },()=>{touch.forward=touch.side=0;knob.style.translate='0 0';});
    track(lookPad,(e,from)=>look(e.clientX-from.clientX,e.clientY-from.clientY,.006));
    for(const [id,label] of [['use','Use'],['down','Down'],['crouch','Crouch'],['plan','Map'],['pause','Exit']]) {
      const button=document.createElement('button');
      button.type='button';
      button.textContent=label;
      button.addEventListener('click',()=>command('walk.'+id),{signal});
      panel.lastElementChild.append(button);
    }
  }
}

function drawPlan(canvas, rooms, player) {
  const ctx=canvas.getContext('2d'), {width,height}=canvas;
  ctx.fillStyle='#14212bee';
  ctx.fillRect(0,0,width,height);
  if(!rooms.length) return;
  const ext=rooms.flatMap(r=>r.outline);
  const lo=[0,1].map(i=>Math.min(...ext.map(p=>p[i]))), hi=[0,1].map(i=>Math.max(...ext.map(p=>p[i])));
  const scale=Math.min((width-28)/Math.max(1,hi[0]-lo[0]),(height-28)/Math.max(1,hi[1]-lo[1]));
  const p=(x,y)=>[width/2+(x-(lo[0]+hi[0])/2)*scale,height/2+(y-(lo[1]+hi[1])/2)*scale];
  for(const room of rooms) {
    ctx.beginPath();
    for(const [i,pt] of room.outline.entries()) ctx[i===0?'moveTo':'lineTo'](...p(...pt));
    ctx.closePath();
    ctx.fillStyle=room.id===player.room?'#416858':'#233846';
    ctx.strokeStyle='#8da9ac';
    ctx.fill();ctx.stroke();
  }
  const [x,y]=p(player.x,player.y);
  ctx.fillStyle='#ffd297';ctx.fillRect(x-3,y-3,6,6);
  ctx.beginPath();ctx.strokeStyle='#ffd297';ctx.moveTo(x,y);
  ctx.lineTo(x+12*Math.cos(player.yaw),y+12*Math.sin(player.yaw));ctx.stroke();
}
