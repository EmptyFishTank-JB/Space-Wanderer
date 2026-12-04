import {swell} from './ocean.js';
import {pack} from '../../src/walk/raster.js';

const textureSize=256, patchMeters=64;
const dropMaterial={color:pack([161,186,190])};
export class RainField {
  constructor(){
    this.drops=[];
    this.hits=[];
    this.map=new Uint8Array(textureSize*textureSize);
    this.spawnCredit=0;
    this.previous=null;
  }
  advance(eye,t,wind){
    const old=this.previous;
    const reset=!old || t<old.t || t-old.t>2 || Math.hypot(...eye.map((v,i)=>v-old.eye[i]))>70;
    this.velocity=old && t>old.t && !reset ? eye.map((v,i)=>(v-old.eye[i])/(t-old.t)) : [0,0,0];
    let dt=reset ? 1 : t-old.t;
    this.previous={eye,t};
    if(reset){this.drops.length=0;this.hits.length=0;this.spawnCredit=0;}
    while(dt>.00001){
      const step=Math.min(.075,dt);
      this.step(eye,t-dt+step,step,wind);
      dt-=step;
    }
    this.origin=[Math.floor(eye[0])-32,Math.floor(eye[1])-32];
    this.map.fill(0);
    for(const hit of this.hits)this.stamp(hit,t-hit.t);
  }
  step(eye,t,dt,wind){
    this.spawnCredit+=dt*(760+Math.min(2600,Math.hypot(...this.velocity)*12))*wind.rain;
    while(this.spawnCredit>=1){
      this.spawnCredit--;
      // Seed incoming air ahead of a moving observer, including at eye level.
      const lead=Math.random()*.25;
      const height=(Math.random()-.32)*30+lead*this.velocity[2];
      const x=eye[0]+(Math.random()-.5)*64+lead*this.velocity[0]-wind.east*.26;
      const y=eye[1]+(Math.random()-.5)*64+lead*this.velocity[1]-wind.north*.26;
      const z=eye[2]+height;
      if(z>swell(x,y,t))this.drops.push({x,y,z,age:0,speed:9+Math.random()*5});
    }
    this.drops=this.drops.filter(d=>{
      const oldX=d.x,oldY=d.y,oldZ=d.z;
      d.age+=dt;
      d.x+=wind.east*dt;d.y+=wind.north*dt;d.z-=d.speed*dt;
      const gap=d.z-swell(d.x,d.y,t);
      if(gap<=0){
        const oldGap=oldZ-swell(oldX,oldY,t-dt);
        const f=Math.max(0,Math.min(1,oldGap/(oldGap-gap || 1)));
        this.hits.push({x:oldX+(d.x-oldX)*f,y:oldY+(d.y-oldY)*f,t:t-dt+dt*f});
        return false;
      }
      return d.age<5 && Math.abs(d.x-eye[0])<65 && Math.abs(d.y-eye[1])<65 && d.z>eye[2]-55;
    });
    this.hits=this.hits.filter(hit=>t-hit.t<.8);
  }
  stamp(hit,age){
    // A brief dimple gives way to an expanding, fading capillary ring.
    const density=textureSize/patchMeters;
    const x=(hit.x-this.origin[0])*density,y=(hit.y-this.origin[1])*density;
    const r=.45+age*4.8, spread=Math.ceil(r+1);
    for(let j=Math.max(0,Math.floor(y)-spread);j<Math.min(textureSize,y+spread+1);j++)
      for(let i=Math.max(0,Math.floor(x)-spread);i<Math.min(textureSize,x+spread+1);i++){
        const edge=Math.abs(Math.hypot(i+.5-x,j+.5-y)-r);
        if(edge>=1)continue;
        const n=j*textureSize+i;
        this.map[n]=Math.min(255,this.map[n]+225*(1-age/.8)*(1-edge));
      }
  }
  draw(R,wind,depth){
    for(const hit of this.hits){
      const age=this.previous.t-hit.t;
      if(age>.20 || Math.hypot(hit.x-R.at[0],hit.y-R.at[1])>32)continue;
      const h=swell(hit.x,hit.y,this.previous.t),q=R.project([hit.x,hit.y,h+.12]);
      if(!q || q.z<.5 || q.x<0 || q.y<0 || q.x>=R.w || q.y>=R.h)continue;
      const D=depth[((R.h-1-Math.floor(q.y))*R.w+Math.floor(q.x))*4+3];
      if(D<255 && Math.hypot(hit.x-R.at[0],hit.y-R.at[1],h-R.at[2])>D*.5+.5)continue;
      const radius=.055+age*.95,lift=age*(4.5-20*age);
      for(let k=0;k<3;k++){
        const az=k*2.094+hit.x,dx=Math.cos(az),dy=Math.sin(az);
        R.poly([[hit.x+dx*radius-.055,hit.y+dy*radius,h+.04],
                [hit.x+dx*radius+.055,hit.y+dy*radius,h+.04],
                [hit.x+dx*radius*1.5,hit.y+dy*radius*1.5,h+lift+.05]],null,dropMaterial);
      }
    }
    for(const d of this.drops){
      const head=[d.x,d.y,d.z],p=R.project(head);
      if(!p || p.z<.4 || p.x<0 || p.x>=R.w || p.y<0 || p.y>=R.h)continue;
      const sample=((R.h-1-Math.floor(p.y))*R.w+Math.floor(p.x))*4;
      // The ocean pass stores near-surface ray distance in its alpha channel.
      if(depth[sample+3]<255 && Math.hypot(d.x-R.at[0],d.y-R.at[1],d.z-R.at[2])>depth[sample+3]*.5+.25)continue;
      const grow=Math.min(1,d.age/.12), width=Math.max(.009,p.z/R.focal*.88)*grow;
      const length=.019*grow;
      const rim=head.map((v,i)=>v+R.r[i]*width);
      const left=head.map((v,i)=>v-R.r[i]*width);
      const tail=[d.x-(wind.east-this.velocity[0])*length,d.y-(wind.north-this.velocity[1])*length,d.z+(d.speed+this.velocity[2])*length];
      R.poly([left,rim,tail],null,dropMaterial);
    }
  }
}
