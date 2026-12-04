import {SpaceRenderer as GameRenderer} from '../../src/flight/render.js?game';
export {CELLS} from '../../src/flight/render.js?game';
import {toBody,fromBody,v3} from '../../src/flight/world3d.js';
import {coords,night,waveSumGLSL,stormSumGLSL,stormCenter} from './ocean.js';
import {drawFlora} from './flora.js';
let layer;
async function prepare(){
 const response=await fetch(new URL('./coast.frag',import.meta.url));
 if(!response.ok)throw Error('Ocean shader unavailable');
 const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl',{antialias:false,alpha:false});
 if(!gl)throw Error('WebGL is required for the coastal survey');
 const pg=gl.createProgram();
 for(const [type,source] of [[gl.VERTEX_SHADER,'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'],[gl.FRAGMENT_SHADER,(await response.text()).replace('WAVE_TRAIN_SUM',waveSumGLSL).replace('STORM_SUM',stormSumGLSL)]]){
 const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));gl.attachShader(pg,s);}
 gl.linkProgram(pg);if(!gl.getProgramParameter(pg,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pg));gl.useProgram(pg);
 gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
 const attr=gl.getAttribLocation(pg,'p');gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
 const locations=new Map();
 function set(key,...v){if(!locations.has(key))locations.set(key,gl.getUniformLocation(pg,key));gl['uniform'+v.length+'fv'](locations.get(key),v);}
 layer={gl,set,canvas};
}
prepare().catch(e=>{document.querySelector('#habitat').textContent=e.message;console.error(e);});
export class SpaceRenderer extends GameRenderer{
 sphere(b,o,...rest){
 if(!layer||!b.damian)return super.sphere(b,o,...rest);
 const delta=v3.sub(o.cam.p,b.c),fixed=toBody(b,delta),eye=coords(b,fixed);
 if(eye[2]>9000||Math.hypot(eye[0],eye[1])>20000||v3.dot(fixed,b.basis[0])<0)return super.sphere(b,o,...rest);
 const axes=[v3.mul(b.basis[1],-1),b.axis,b.basis[0]].map(a=>fromBody(b,a)), local=v=>axes.map(a=>v3.dot(v,a));
 const {gl,set,canvas}=layer,R=this.R,w=R.w,h=R.h;
 if(canvas.width!==w||canvas.height!==h||!layer.bytes){canvas.width=w;canvas.height=h;layer.bytes=new Uint8Array(w*h*4);layer.pixels=new Uint32Array(layer.bytes.buffer);gl.viewport(0,0,w,h);}
 set('cell',...stormCenter);set('eye',...eye);set('fw',...local(o.cam.f));set('rt',...local(o.cam.r));set('up',...local(o.cam.u));set('time',o.scene.t);set('dusk',Number(night));set('size',w,h);set('lens',R.h/(2*R.focal));
 gl.drawArrays(gl.TRIANGLES,0,3);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,layer.bytes);
 for(let y=0;y<R.h;y++){const row=(h-1-y)*w;R.color.set(layer.pixels.subarray(row,row+w),y*w);}
 this.starAt=null; R.depth.fill(0);
 // Use the game raster's depth-tested polygons for each individual plant.
 const old=[R.at,R.f,R.r,R.u];R.look(eye,local(o.cam.f),local(o.cam.r),local(o.cam.u));
 drawFlora(R,o.scene.t,eye);R.look(...old);
 }
}
