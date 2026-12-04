// Normalized pane coordinates stay fixed to the bridge as the player looks around.
import {pack} from '../../src/walk/raster.js';

const toggle=document.querySelector('#wipers');
window.addEventListener('keydown',event=>{
  if(event.code==='KeyJ' && !event.repeat && !event.ctrlKey && !event.metaKey &&
      (document.pointerLockElement || event.target===document.body || event.target.id==='feed')){
    toggle.checked=!toggle.checked;
    event.stopImmediatePropagation();
    event.preventDefault();
  }
},true);

export class WetGlass {
  constructor(){this.beads=[];this.credit=0;this.phase=0;}
  draw(R,o,rain,speed,ck){
    const dt=Math.max(0,Math.min(.2,o.t-(this.last??o.t)));
    this.last=o.t;
    this.credit+=dt*rain*(44+Math.min(90,speed*.35));
    while(this.credit>=1){
      this.credit--;
      this.beads.push({x:Math.random()*3-1.5,y:Math.random()*2.2-1.2,
        age:0,size:.004+Math.random()**2*.018,cling:.25+Math.random()*1.7});
    }
    const on=toggle.checked && !!ck;
    const angle=p=>1.52+1.18*Math.cos(p);
    const prior=angle(this.phase);
    if(on)this.phase+=dt*4;
    else if(this.phase%(2*Math.PI)>.001)this.phase=Math.min(Math.ceil(this.phase/(2*Math.PI))*2*Math.PI,this.phase+dt*4);
    const blade=angle(this.phase),pivot=.73;
    // Refraction is drawn into the exterior image before cabin geometry and HUD.
    const axes=ck||o.cam,offset=ck?.off||[0,0,0];
    R.look([0,0,0],o.cam.f,o.cam.r,o.cam.u);
    const pane=(x,y)=>axes.f.map((v,i)=>v*(4+offset[0])+axes.r[i]*(4*x+offset[1])+axes.u[i]*(-4*y+offset[2]));
    this.beads=this.beads.filter(b=>{
      b.age+=dt;
      if(b.age>b.cling){b.y+=dt*(.09+8*b.size);b.x+=dt*(.024+.014*Math.sin(14*b.y));}
      const polar=Math.atan2(pivot-b.y,b.x);
      if(ck && prior!==blade && Math.hypot(b.x,pivot-b.y)<1.46 &&
         polar>=Math.min(prior,blade)-.035 && polar<=Math.max(prior,blade)+.035)return false;
      if(b.age>9 || b.y>1.2)return false;
      const q=R.project(pane(b.x,b.y));if(!q || q.z<.4)return true;
      const radius=Math.max(1,Math.min(R.h*.06,R.focal*4*b.size/q.z))*Math.min(1,b.age*6);
      const tail=b.age>b.cling?2.9:1.2;
      for(let y=Math.max(0,Math.floor(q.y-radius*tail));y<Math.min(R.h,q.y+radius);y++){
        const dy=(y-q.y)/radius;
        const width=dy<-.5?Math.max(0,.29*(1+dy/tail)):Math.sqrt(Math.max(0,1-dy*dy));
        for(let x=Math.max(0,Math.ceil(q.x-radius*width));x<Math.min(R.w,q.x+radius*width);x++){
          const dx=(x-q.x)/radius;
          const sx=Math.max(0,Math.min(R.w-1,Math.round(x+radius*dx*1.8)));
          const sy=Math.max(0,Math.min(R.h-1,Math.round(y+radius*(dy+.3))));
          const pixel=R.color[sy*R.w+sx], shine=(dx+.29)**2+(dy+.35)**2<.13?48:dy>.6?-24:7;
          R.color[y*R.w+x]=pack([(pixel&255)+shine,(pixel>>8&255)+shine,(pixel>>16&255)+shine+3]);
        }
      }
      return true;
    });
    if(ck && (on || prior!==blade)){
      const arm=(r,w)=>pane(r*Math.cos(blade)+w*Math.sin(blade),pivot-r*Math.sin(blade)+w*Math.cos(blade));
      R.poly([arm(.05,-.008),arm(1.46,-.014),arm(1.46,.014),arm(.05,.008)],null,{color:pack([32,40,43])});
    }
  }
}
