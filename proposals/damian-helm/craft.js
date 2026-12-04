export * from '../../src/flight/craft.js?game';
import {flyStep as fly,ortho} from '../../src/flight/craft.js?game';
import {coords,swell,bed} from './ocean.js';
import {v3} from '../../src/flight/world3d.js';
export function flyStep(scene,c,input,dt){
 fly(scene,c,input,dt);
 const b=scene.byId[c.fr.id];
 if(!b?.damian||c.fr.kind!=='spin'||c.mode!=='normal')return;
 const [x,y,h]=coords(b,c.p),t=scene.t;
 if(Math.hypot(x,y)>20000||v3.dot(c.p,b.basis[0])<0)return;
 const height=(dx,dy)=>Math.max(bed(x+dx,y+dy),swell(x+dx,y+dy,t)+3);
 const hull=c.spec.clear*1000,level=height(0,0)+hull;
 // The stock water contact lifts the hull to mean sea level in a trough.
 // Accept that contact too, so the hull follows the trough down.
 if(h>Math.max(level+1.8,hull+2.01)||input.up>0)return;
 const up=v3.norm(c.p),radius=b.R+level*.001;
 c.p=v3.mul(up,radius); c.v=v3.sub(c.v,v3.mul(up,v3.dot(c.v,up)));
 const slopeX=(height(18,0)-height(-18,0))/36,slopeY=(height(0,36)-height(0,-36))/72;
 const normal=v3.norm(v3.add(up,v3.sub(v3.mul(b.basis[1],slopeX),v3.mul(b.axis,slopeY))));
 const target=v3.norm(v3.sub(c.f,v3.mul(normal,v3.dot(c.f,normal))));
 Object.assign(c,ortho(v3.lerp(c.f,target,Math.min(1,dt*2)),v3.lerp(c.u,normal,Math.min(1,dt*2))));
}
