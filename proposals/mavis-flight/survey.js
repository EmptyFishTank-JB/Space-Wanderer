import { MAVIS } from '../../src/space/authored.js';
import { MAVIS_WEATHER as W, sampleAir, PA_PER_BAR, DEEP_KM } from '../../src/flight/atmosphere.js';

const canvas=document.querySelector('canvas'), field=id=>document.getElementById(id);
const R=MAVIS.radiusKm, gravity=9.81*MAVIS.mass/(R/6371)**2;
const sites=[[.25,1,R*1.13,-1.49],[.1,1,34,-.2],[.59,.8,5,-.08],[-.18,1.34,5,-.08]];
let lat,lon,alt,pitch,yaw,t=0,index=0,pinned=null;
function jump(i){[lat,lon,alt,pitch]=sites[i];yaw=i===0?.16:.72;}
jump(0);
const keys=new Set(), held=new Map();
document.querySelectorAll('[data-site]').forEach(b=>b.onclick=()=>jump(+b.dataset.site));
field('pin').onclick=()=>{pinned=index;};
onkeydown=e=>{
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  const k=e.key.toLowerCase();
  if(/^[1-4]$/.test(k))jump(+k-1);
  if(['w','a','s','d','e','q','shift','arrowleft','arrowright','arrowup','arrowdown'].includes(k)){e.preventDefault();keys.add(k);}
};
onkeyup=e=>keys.delete(e.key.toLowerCase());
onblur=()=>{keys.clear();held.clear();};
for(const b of document.querySelectorAll('[data-key]')){
  b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);held.set(e.pointerId,b.dataset.key);};
  b.onlostpointercapture=e=>held.delete(e.pointerId);
}
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
canvas.onpointerdown=e=>canvas.setPointerCapture(e.pointerId);
canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId)){yaw+=e.movementX*.004;pitch=clamp(pitch-e.movementY*.004,-1.56,1.56);}};
const scale=(v,k)=>v.map(x=>x*k), add=(a,b)=>a.map((x,i)=>x+b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
async function start(){
  const gl=canvas.getContext('webgl',{alpha:false,antialias:false});
  if(!gl)throw Error('Enable WebGL to fly this preview.');
  const program=gl.createProgram(),response=await fetch(new URL('weather.frag',import.meta.url));
  if(!response.ok)throw Error('Cloud shader could not load.');
  for(const [type,source] of [[gl.VERTEX_SHADER,'attribute vec2 pt;void main(){gl_Position=vec4(pt,0.,1.);}'],[gl.FRAGMENT_SHADER,await response.text()]]){
    const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
  }
  gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const pt=gl.getAttribLocation(program,'pt');gl.enableVertexAttribArray(pt);gl.vertexAttribPointer(pt,2,gl.FLOAT,false,0,0);
  const loc={};
  function uniform(name,...values){loc[name]??=gl.getUniformLocation(program,name);gl['uniform'+values.length+'fv'](loc[name],values);}
  for(const key of ['deck','trough','edge','haze'])uniform(key,...scale(W[key],1/255));
  uniform('jets',...W.jets.flatMap(j=>[j.latitude,j.width]));
  uniform('outerRing',MAVIS.rings.inner+MAVIS.rings.widthKm/R);
  let last=performance.now(),hud=0;
  function draw(now){
    const dt=Math.min(.1,(now-last)/1000);last=now;t+=dt;
    const down=k=>Number(keys.has(k)||[...held.values()].includes(k));
    yaw+=(down('arrowright')-down('arrowleft'))*dt;
    pitch=clamp(pitch+(down('arrowup')-down('arrowdown'))*dt,-1.56,1.56);
    const f=down('w')-down('s'),r=down('d')-down('a'),boost=down('shift')?5:1;
    const travel=(4+Math.max(0,alt)*.46)*dt*boost;
    const eastStep=(f*Math.cos(pitch)*Math.sin(yaw)+r*Math.cos(yaw))*travel;
    const northStep=(f*Math.cos(pitch)*Math.cos(yaw)-r*Math.sin(yaw))*travel;
    lon=Math.atan2(Math.sin(lon+eastStep/((R+alt)*Math.cos(lat))),Math.cos(lon+eastStep/((R+alt)*Math.cos(lat))));
    lat=clamp(lat+northStep/(R+alt),-1.566,1.566);
    alt=clamp(alt+(f*Math.sin(pitch)+down('e')-down('q'))*travel,-DEEP_KM,R*3);
    const air=sampleAir(W,gravity,lat,lon,alt,t),speed=Math.hypot(...air.windENU);
    const rough=clamp(.52*air.clouds+.48*speed/105,0,1);
    index=Math.round(rough*100);
    const shake=rough*(matchMedia('(prefers-reduced-motion: reduce)').matches?.15:1);
    const h=yaw+shake*.016*(Math.sin(t*6.2)+Math.sin(t*12.7)),p=pitch+shake*.022*Math.sin(t*7.9);
    const up=[Math.cos(lat)*Math.cos(lon),Math.sin(lat),Math.cos(lat)*Math.sin(lon)];
    const east=[-Math.sin(lon),0,Math.cos(lon)],north=cross(east,up);
    const flat=add(scale(north,Math.cos(h)),scale(east,Math.sin(h)));
    const forward=add(scale(flat,Math.cos(p)),scale(up,Math.sin(p)));
    const right=add(scale(east,Math.cos(h)),scale(north,-Math.sin(h)));
    const sky=add(scale(flat,-Math.sin(p)),scale(up,Math.cos(p)));
    const w=Math.min(720,canvas.clientWidth),height=Math.max(1,Math.round(w*canvas.clientHeight/canvas.clientWidth));
    if(canvas.width!==w||canvas.height!==height){canvas.width=w;canvas.height=height;gl.viewport(0,0,w,height);}
    for(const [name,v] of Object.entries({up,east,north,forward,right,sky,cam:scale(up,1+alt/R),size:[w,height],local:[R*up[2],R*up[1]],wind:[air.windENU[0],air.windENU[1]],vortex:[W.storm.latitude,W.storm.longitude+t*W.storm.driftRadS,W.storm.width]}))uniform(name,...v);
    uniform('alt',alt);uniform('cloud',air.clouds);uniform('t',t);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(now>=hud){
      hud=now+120;field('coords').textContent=[lat,lon].map((x,i)=>Math.abs(x*180/Math.PI).toFixed(2)+'°'+(i?(x<0?'W':'E'):(x<0?'S':'N'))).join('  ');
      field('rough').textContent=index+' / 100';field('diff').textContent=pinned===null?'':((index>=pinned?'+':'')+(index-pinned)+' vs pinned '+pinned);
      field('height').textContent=alt.toLocaleString(undefined,{maximumFractionDigits:1})+' km';
      const bar=air.pressurePa/PA_PER_BAR;field('pressure').textContent=bar<.0001?'< 0.0001 bar':bar.toPrecision(3)+' bar';
      field('temp').textContent=Math.round(air.temperatureK)+' K';field('wind').textContent=speed.toFixed(1)+' m/s';
    }
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
}
start().catch(e=>field('err').textContent=e.message);
