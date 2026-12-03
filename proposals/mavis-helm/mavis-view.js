// Draw only the weather layer into the exterior raster. The ship, helm, HUD and
// nearby objects are composed by the normal game render path afterwards.
import { condensate } from './storm.js';
import { airAt, MAVIS_WEATHER as profile } from '../../src/flight/atmosphere.js';
import { v3, toBody, fromBody } from '../../src/flight/world3d.js';

let layer, loading;
async function createLayer() {
  const response = await fetch(new URL('./mavis.frag', import.meta.url));
  if (!response.ok) throw Error('Weather shader unavailable');
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', {antialias:false, premultipliedAlpha:false});
  if (!gl) throw Error('Atmospheric cloud graphics require WebGL');
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER,'attribute vec2 p; void main(){gl_Position=vec4(p,0.,1.);}'],[gl.FRAGMENT_SHADER,await response.text()]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader,source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const p=gl.getAttribLocation(program,'p'); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p,2,gl.FLOAT,false,0,0);
  const locations=new Map();
  function set(name,...v) {
    if (!locations.has(name)) locations.set(name,gl.getUniformLocation(program,name));
    gl['uniform'+v.length+'fv'](locations.get(name),v);
  }
  for (const key of ['deck','trough','edge','haze']) set(key,...profile[key].map(x=>x/255));
  set('jets',...profile.jets.flatMap(j=>[j.latitude,j.width]));
  return {gl,canvas,set};
}
export function paintMavis(raster,o,body,focal) {
  const delta=v3.sub(o.cam.p,body.c);
  if (v3.len(delta)>body.R*3) return;
  if (!layer) {
    loading ??= createLayer().then(x=>{layer=x;}).catch(error=>{
      console.warn(error);
      const hud=document.getElementById('weather');
      if (hud) hud.after(document.createTextNode(' · Basic graphics'));
    });
    return;
  }
  const {canvas,gl,set}=layer;
  const w=Math.min(224,raster.w), h=Math.round(w*raster.h/raster.w);
  if (canvas.width!==w || canvas.height!==h) {
    canvas.width=w; canvas.height=h; layer.bytes=new Uint8Array(w*h*4);
    layer.colors=new Uint32Array(layer.bytes.buffer); gl.viewport(0,0,w,h);
  }
  const fixed=toBody(body,delta), air=airAt(body,fixed,o.scene.mt);
  o.weatherOpacity = 1-Math.exp(-air.pressurePa/100000*(3+16*air.clouds));
  o.weatherMotion = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 :
    Math.min(1, .52 * air.clouds + .48 * Math.hypot(...air.windENU) / 105);
  const axes=[body.basis[0],body.axis,body.basis[1]].map(a=>fromBody(body,a));
  const project=v=>axes.map(a=>v3.dot(v,a));
  const up=v3.norm(delta), east=v3.norm(v3.cross(body.axis,up)), north=v3.cross(up,east);
  for(const [key,v] of Object.entries({cam:v3.mul(delta,1/body.R),up,east,north,forward:o.cam.f,right:o.cam.r,sky:o.cam.u,lightDir:v3.norm(v3.mul(body.c,-1))})) set(key,...project(v));
  const n=project(up), storm=profile.storm;
  const event = o.discharge;
  const age = event ? o.t-event.time : 1;
  const strength = event ? Math.exp(-age*4.8)*(1-Math.exp(-age*35)) : 0;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  set('flash', strength*(reduced ? .18 : 1));
  set('bolt', ...(event ? project(fromBody(body,v3.norm(v3.sub(event.position,fixed)))) : [0,1,0]));
  set('ice',condensate(air)); set('pressure',Math.min(8,air.pressurePa/100000));
  set('alt',air.altKm); set('cloud',air.clouds); set('wind',...air.windENU.slice(0,2));
  set('local',body.R*n[2],body.R*n[1]); set('vortex',storm.latitude,storm.longitude+storm.driftRadS*o.scene.mt,storm.width);
  set('size',w,h); set('lens',raster.h/(2*focal)); set('outerRing',body.b.ring.outer);
  set('offset',(o.scene.mt*.00003)%(2*Math.PI)); set('t',o.t);
  gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES,0,3);
  gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,layer.bytes);
  for(let y=0;y<raster.h;y++){
    const row=(h-1-Math.floor(y*h/raster.h))*w;
    for(let x=0;x<raster.w;x++){
      const color=layer.colors[row+Math.floor(x*w/raster.w)];
      const alpha=color>>>24, index=y*raster.w+x;
      if(alpha===255) raster.color[index]=color;
      else if(alpha){
        const dst=raster.color[index], k=alpha/255;
        const channel=shift=>Math.round(((dst>>>shift)&255)*(1-k)+((color>>>shift)&255)*k);
        raster.color[index]=(255<<24)|(channel(16)<<16)|(channel(8)<<8)|channel(0);
      }
    }
  }
}
