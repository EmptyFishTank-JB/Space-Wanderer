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
    this.spawnCredit+=dt*760*wind.rain;
    while(this.spawnCredit>=1){
      this.spawnCredit--;
      const height=6+Math.random()*21;
      const x=eye[0]+(Math.random()-.5)*64-wind.east*.75;
      const y=eye[1]+(Math.random()-.5)*64-wind.north*.75;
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
    for(const d of this.drops){
      const head=[d.x,d.y,d.z],p=R.project(head);
      if(!p || p.z<.4 || p.x<0 || p.x>=R.w || p.y<0 || p.y>=R.h)continue;
      const sample=((R.h-1-Math.floor(p.y))*R.w+Math.floor(p.x))*4;
      // The ocean pass stores near-surface ray distance in its alpha channel.
      if(depth[sample+3]<255 && Math.hypot(d.x-R.at[0],d.y-R.at[1],d.z-R.at[2])>depth[sample+3]*.5+.25)continue;
      const grow=Math.min(1,d.age/.12), width=Math.max(.009,p.z/R.focal*.55)*grow;
      const length=.013*grow;
      const rim=head.map((v,i)=>v+R.r[i]*width);
      const left=head.map((v,i)=>v-R.r[i]*width);
      const tail=[d.x-wind.east*length,d.y-wind.north*length,d.z+d.speed*length];
      R.poly([left,rim,tail],null,dropMaterial);
    }
  }
}
