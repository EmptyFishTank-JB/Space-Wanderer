import {bed,swell,night} from './ocean.js';
import {pack} from '../../src/walk/raster.js';

let seed=1020;
function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
const plants=[];
for(let i=0;i<1800;i++){
 const x=random()*470-220,y=random()*390-130,z=bed(x,y);
 let kind;
 if(z>1.5&&z<6.8)kind='salt';
 else if(z<-.9&&z>-11&&y<60)kind='kelp';
 else if(y>42&&y<190&&Math.sin(x*.09+y*.05)>.39)kind='lantern';
 if(kind)plants.push({kind,x,y,z,size:1.3+random()*2.7,phase:random()*6.28});
}
function color(c,k){return {color:pack(c.map(v=>Math.min(255,v*k)))};}
export function drawFlora(R,t,eye){
 for(const {kind,x,y,z,size:s,phase} of plants){
 const h=swell(x,y,t)+.12,base=kind==='salt'?z:h;
 const screen=R.project([x,y,base+2]);if(!screen||screen.z>260||screen.x < -40||screen.x>R.w+40||screen.y< -30||screen.y>R.h+30)continue;
 // A ridge between the eye and the specimen hides even luminous colonies.
 let blocked=false;
 for(let j=1;j<10;j++){const q=j/10;if(bed(eye[0]+q*(x-eye[0]),eye[1]+q*(y-eye[1]))>eye[2]+q*(base+2-eye[2])){blocked=true;break;}}
 if(blocked)continue;
 const poly=(pts,c,k=1)=>R.poly(pts,null,color(c,k));
 if(kind==='lantern'){
 const drift=Math.sin(t*.21+phase)*1.4;
 const glow=Math.max(.12,1-Math.hypot(eye[0]-x,eye[1]-y)/120)*(.77+.23*Math.sin(phase+t*2));
 for(let i=0;i<6;i++){
 const a=i*1.047+phase,b=a+1.047;
 poly([[x+drift,y,base+.6],[x+drift+s*Math.cos(a),y+s*Math.sin(a),base+.18],[x+drift+s*.94*Math.cos(b),y+s*.94*Math.sin(b),base+.18]], [62,240,218],.28+glow*.9);
 }
 continue;
 }
 const salt=kind==='salt';if(salt&&h>z+1)continue;
 const spray=Math.max(0,Math.cos(y*.049+x*.017-t*.92));
 for(let i=0;i<(salt?6:3);i++){
 const a=phase+i*(salt?1.047:2.094),dx=Math.cos(a),dy=Math.sin(a);
 const spread=s*(salt?(1-.58*spray):1.6),lift=s*(salt?.58+spray*.9:.78);
 const p=[x,y,base+.12],mx=x+dx*spread*.6,my=y+dy*spread*.6;
 const wide=s*(salt?.31:.19),lean=salt?0:Math.sin(t*.92-phase)*.85+1.4;
 const l=[mx-dy*wide,my+dx*wide,base+lift],r=[mx+dy*wide,my-dx*wide,base+lift];
 const tip=[x+dx*spread+lean,y+dy*spread,base+lift*(salt?1.23:.44)];
 const c=salt?[219,111,71]:[46,130,81];
 poly([p,l,tip],c,.77);poly([p,tip,r],c,1.12);
 if(!salt){const k=.29*s,mid=[mx,my,base+lift+k];
 poly([[mx-k,my,base+lift],[mx,my+k,base+lift],[mx+k,my,base+lift],mid],[231,188,77]);
 poly([[mx-k,my,base+lift],mid,[mx,my-k,base+lift]],[153,118,57]);}
 }
 }
}
