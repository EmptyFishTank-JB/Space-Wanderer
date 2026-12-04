import {controls} from '../../src/ui/controls.js';
import {mountPilot as mount} from '../../src/ui/pilot.js?game';
import {ortho} from '../../src/flight/craft.js';
import {v3} from '../../src/flight/world3d.js';
import {site,point} from './ocean.js';
export function mountPilot(options){
 const pilot=mount(options),resume=pilot.resume;
 Object.assign(controls.keys,{'ship.kYawLeft':['ArrowLeft'],'ship.kYawRight':['ArrowRight'],'ship.kRollLeft':['a'],'ship.kRollRight':['d'],'ship.kPitchUp':['ArrowUp'],'ship.kPitchDown':['ArrowDown']});
 pilot.resume=state=>{
   const result=resume(state),s=pilot.session;
   if(!s)return result;
   const b=s.scene.bodies.find(b=>b.type==='water_world')||s.scene.bodies.find(b=>b.kind==='planet');
   const fields={type:'water_world',name:'LV-DAMIAN 1020',landable:false,atmosphere:'thick'};
   Object.assign(b,fields,{damian:true,seas:true,relief:0,rings:false});Object.assign(b.b,fields,{rings:false,look:'water_world'});
   const c=s.ship;
   Object.assign(c,{fr:{kind:'spin',id:b.id},p:point(b,site.x,site.y,site.h),mode:'normal',dock:null,gear:false,throttle:0,v:[0,0,0],rot:[0,0,0]});
   Object.assign(c,ortho(v3.add(b.axis,v3.mul(b.basis[0],site.h>10000?-2:-.17)),b.basis[0]));
   s.at=null;s.target=b.id;pilot.takeHelm(state);
   document.querySelector('#habitat').textContent=site.name;
   document.querySelector('#field').textContent=site.note;
   return result;
 };
 return pilot;
}
