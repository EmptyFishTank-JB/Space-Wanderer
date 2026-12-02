import { createViewport } from '../../ship-editor/viewport.js';
import { startAssetWalk } from '../../ship-editor/walk-mode.js';
import { loadSurveyor } from './project.js';

const scene = document.querySelector('#scene');
const place = document.querySelector('#place');
const prompt = document.querySelector('#prompt');
const message = document.querySelector('#message');
const viewpoint = document.querySelector('#viewpoint');
const plan = document.querySelector('#plan');
const hints = document.querySelector('#hints');

loadSurveyor().then(project=>{
  const view = createViewport(scene,{resolution:[320,180]});
  const latches={};
  let walk;
  const start = (point) => {
    walk?.dispose();
    walk=startAssetWalk({
      project,view,scene,place,prompt,message,plan,hints,initialRoom:point,getLatches:()=>latches,
      onExit(){
        walk.dispose();
        walk=null;
        place.textContent='Walk paused';
        prompt.hidden=false;
        prompt.textContent='Click to resume';
      },
    });
  };
  const stops = [
    ['Helm',project.geometry.spawn], ['Mess hall',{room:'galley',x:-18.3,y:2.42,yaw:1.1}],
    ['Engineering','engineering'],
    ['HVAC and duct hatch','hvac'],
    ['Beetle bay',{room:'roverbay',x:-21.8,y:-6.8,yaw:-.49}],
    ['Skiff bay',{room:'flyerbay',x:16,y:5.3,yaw:-.6}],
    ['Personnel airlock',{room:'airlock',x:-22.12,y:-19,yaw:-1.57}],
    ['Service spine','corridor_aft'],
    ['Return duct inspection','service-duct-a'],
    ['Main breaker',{room:'engineering',x:-26.87,y:2.86,yaw:1.58}],
  ];
  let point=stops[0][1];
  for (const [i,[label]] of stops.entries()) viewpoint.add(new Option(label,String(i)));
  viewpoint.disabled=false;
  viewpoint.addEventListener('change',()=>{
    point=stops[Number(viewpoint.value)][1];
    if(walk) walk.enter(point);
    else start(point);
  });
  scene.addEventListener('click',()=>{if(!walk) start(point);});
  start(point);
}).catch(error=>{
  place.textContent='Surveyor could not load';
  message.textContent=error.message;
  console.error(error);
});
