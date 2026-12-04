import {controls} from '../../src/ui/controls.js';
import {mountPilot as mount} from '../../src/ui/pilot.js?game';
import {ortho} from '../../src/flight/craft.js';
import {advance,v3} from '../../src/flight/world3d.js';
import {site,point} from './ocean.js';
export function mountPilot(options){
 const pilot=mount(options),resume=pilot.resume;
 Object.assign(controls.keys,{'ship.kYawLeft':['ArrowLeft'],'ship.kYawRight':['ArrowRight'],'ship.kRollLeft':['a'],'ship.kRollRight':['d'],'ship.kPitchUp':['ArrowUp'],'ship.kPitchDown':['ArrowDown']});
 pilot.resume=state=>{
   const result=resume(state),s=pilot.session;
   if(!s)return result;
   let b=s.scene.bodies.find(b=>b.type==='water_world')||s.scene.bodies.find(b=>b.kind==='planet');
   const fields={type:'water_world',name:'LV-DAMIAN 1020',landable:false,atmosphere:'thick'};
   if(!b){
     const sc=s.scene,id='damian',planet={...fields,id,kind:'planet',parent:'star',a:500,
       phase0:0,period:31557600,radiusKm:6400,radius:6400/299792.458};
     sc.sys={...sc.sys,bodies:[...sc.sys.bodies,planet],byId:{...sc.sys.byId,[id]:planet}};
     b={...fields,id,kind:'planet',b:planet,R:6400,period:86400,g:.0098,
       axis:sc.star.axis,basis:sc.star.basis,seed:1020,texSeed:sc.texSeed};
     sc.bodies.push(b);sc.byId[id]=b;advance(sc,sc.mt);
   }
   Object.assign(b,fields,{damian:true,seas:true,relief:0,rings:false});Object.assign(b.b,fields,{rings:false,look:'water_world'});
   const c=s.ship;
   Object.assign(c,{fr:{kind:'spin',id:b.id},p:point(b,site.x,site.y,site.h),mode:'normal',dock:null,gear:false,throttle:0,v:[0,0,0],rot:[0,0,0]});
   Object.assign(c,ortho(v3.add(b.axis,v3.mul(b.basis[0],site.h>10000?-2:(site.pitch??-.17))),b.basis[0]));
   s.at=null;s.target=b.id;pilot.takeHelm(state);
   document.querySelector('#habitat').textContent=site.name;
   document.querySelector('#field').textContent=site.note;
   return result;
 };
 // The Surveyor renders its seated bridge through the same window pass used on foot.
 let seatedEye;
 pilot.renderer.bridgePane=o=>{
   const walk=options.walk;
   if(o.cockpit)return o.cockpit;
   if(walk.place!=='ship' || o.craft?.kind!=='ship')return null;
   if(pilot.flying && (pilot.flying!=='ship' || pilot.session.views.ship!=='bridge'))return null;
   const eye=walk.here.walker.eye;
   if(pilot.flying==='ship')seatedEye=eye.slice();
   if(!seatedEye)return null;
   return {f:o.frameToWorld(o.craft.f),r:o.frameToWorld(o.craft.r),u:o.frameToWorld(o.craft.u),
     off:seatedEye.map((v,i)=>v-eye[i])};
 };
 enableMouseHelm(options.canvas,pilot);
 return pilot;
}

// Embedded browsers can decline pointer lock. In that case use cursor position
// relative to the activation click as a virtual stick, including after mouseup.
function enableMouseHelm(canvas, pilot) {
 const atHelm = () => pilot.flying === 'ship' && !pilot.panel;
 let origin = null;
 function release() {
   origin = null;
   pilot.stick.fill(0);
 }
 canvas.addEventListener('click', event => {
   if (event.button !== 0 || !atHelm()) return;
   if (document.pointerLockElement === canvas) return;
   origin = [event.clientX, event.clientY];
   event.stopImmediatePropagation();
   try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch {}
 }, true);
 canvas.addEventListener('mousemove', event => {
   if (!origin || document.pointerLockElement === canvas || event.buttons) return;
   if (!atHelm()) return release();
   const radius = Math.max(45, canvas.clientHeight * .2);
   const clamp = value => Math.max(-1, Math.min(1, value));
   pilot.stick[0] = clamp((event.clientX-origin[0])/radius);
   pilot.stick[1] = clamp((origin[1]-event.clientY)/radius)*(controls.invertFly ? -1 : 1);
 });
 document.addEventListener('pointerlockchange', () => {
   if (!document.pointerLockElement) release();
 });
 window.addEventListener('keydown', event => { if(event.key==='Escape') release(); }, true);
 window.addEventListener('blur', release);
 document.addEventListener('pointerdown', event => { if(event.target!==canvas && origin) release(); });
}
