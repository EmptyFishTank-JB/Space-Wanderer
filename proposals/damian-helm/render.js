import {SpaceRenderer as GameRenderer} from '../../src/flight/render.js?game';
export {CELLS} from '../../src/flight/render.js?game';
import {toBody,fromBody,v3} from '../../src/flight/world3d.js';
import {coords,night,waveSumGLSL,stormSumGLSL,stormCenter,windAt,swell} from './ocean.js';
import {drawFlora} from './flora.js';
import {RainField} from './rain.js';
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
import {WetGlass} from './glass.js';
let layer;
async function prepare(){
 const response=await fetch(new URL('./coast.frag',import.meta.url));
 if(!response.ok)throw Error('Ocean shader unavailable');
 const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl',{antialias:false,alpha:true,premultipliedAlpha:false});
 if(!gl)throw Error('WebGL is required for the coastal survey');
 const pg=gl.createProgram();
 for(const [type,source] of [[gl.VERTEX_SHADER,'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'],[gl.FRAGMENT_SHADER,(await response.text()).replace('WAVE_TRAIN_SUM',waveSumGLSL).replace('STORM_SUM',stormSumGLSL)]]){
 const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));gl.attachShader(pg,s);}
 gl.linkProgram(pg);if(!gl.getProgramParameter(pg,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pg));gl.useProgram(pg);
 gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
 const attr=gl.getAttribLocation(pg,'p');gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
 const locations=new Map();
 function set(key,...v){if(!locations.has(key))locations.set(key,gl.getUniformLocation(pg,key));gl['uniform'+v.length+'fv'](locations.get(key),v);}
 const ripples=gl.createTexture();
 gl.bindTexture(gl.TEXTURE_2D,ripples);
 for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,256,256,0,gl.LUMINANCE,gl.UNSIGNED_BYTE,null);
 layer={gl,set,canvas};
}
prepare().catch(e=>{document.querySelector('#habitat').textContent=e.message;console.error(e);});
export class SpaceRenderer extends GameRenderer{
 render(ctx,o,scale){this.localRain=0;return super.render(ctx,o,scale);}
 dust(o){if(!this.localRain)super.dust(o);}
 sphere(b,o,...rest){
 if(!layer||!b.damian)return super.sphere(b,o,...rest);
 const delta=v3.sub(o.cam.p,b.c),fixed=toBody(b,delta),eye=coords(b,fixed);
 if(eye[2]>9000||Math.hypot(eye[0],eye[1])>86000||v3.dot(fixed,b.basis[0])<0)return super.sphere(b,o,...rest);
 const axes=[v3.mul(b.basis[1],-1),b.axis,b.basis[0]].map(a=>fromBody(b,a)), local=v=>axes.map(a=>v3.dot(v,a));
 const {gl,set,canvas}=layer,R=this.R,w=R.w,h=R.h;
 if(canvas.width!==w||canvas.height!==h||!layer.bytes){canvas.width=w;canvas.height=h;layer.bytes=new Uint8Array(w*h*4);layer.pixels=new Uint32Array(layer.bytes.buffer);gl.viewport(0,0,w,h);}
 const t=o.scene.t,wind=windAt(...eye,t);
 this.localRain=wind.rain;
 const rain=this.rainField??=new RainField();
 rain.advance(eye,t,wind);
 if(wind.rain>0 || rain.hits.length || this.hadRain)
   gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,256,256,gl.LUMINANCE,gl.UNSIGNED_BYTE,rain.map);
 this.hadRain=wind.rain>0 || rain.hits.length>0;
 const shake=wind.rain*(.4+wind.gust)*(reducedMotion.matches?.15:1);
 const yaw=shake*.016*(Math.sin(t*6.2)+Math.sin(t*12.7)),pitch=shake*.022*Math.sin(t*7.9);
 const f=v3.norm(v3.add(local(o.cam.f),v3.add(v3.mul(local(o.cam.r),yaw),v3.mul(local(o.cam.u),pitch))));
 const r=v3.norm(v3.cross(f,local(o.cam.u))),u=v3.norm(v3.cross(r,f));
 // Local survey axes can have either handedness relative to the world basis.
 if(v3.dot(r,local(o.cam.r))<0)for(let i=0;i<3;i++)r[i]*=-1;
 set('rippleOrigin',...rain.origin);
 set('cell',...stormCenter);set('eye',...eye);set('fw',...f);set('rt',...r);set('up',...u);set('time',o.scene.t);set('dusk',Number(night));set('size',w,h);set('lens',R.h/(2*R.focal));
 gl.drawArrays(gl.TRIANGLES,0,3);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,layer.bytes);
 for(let y=0;y<R.h;y++){const row=(h-1-y)*w;R.color.set(layer.pixels.subarray(row,row+w),y*w);}
 for(let i=3;i<R.bytes.length;i+=4)R.bytes[i]=255;
 this.starAt=null; R.depth.fill(0);
 // Use the game raster's depth-tested polygons for each individual plant.
 const old=[R.at,R.f,R.r,R.u];R.look(eye,f,r,u);
 drawFlora(R,o.scene.t,eye);if(wind.rain>0 && eye[2]>swell(eye[0],eye[1],t))rain.draw(R,wind,layer.bytes);const glass=this.wetGlass??=new WetGlass();
 glass.draw(R,o,wind.rain,1000*v3.len(o.craft?.v||[0,0,0]),this.bridgePane?.(o)??o.cockpit);
 R.look(...old);
 }
}
