import { fetchJson, loadData } from '../../src/load.js';
import { inPoly } from '../../src/ships/build.js';
import { buildWorld } from '../../src/walk/world.js';
import { setShipModel, shipModel } from '../../src/render/hull3d.js';
import { createProject } from '../../ship-editor/model.js';
import { addNode, connect } from '../../ship-editor/wiring.js';
import { beetleMesh, skiffMesh } from "../../src/flight/models.js";
import { station } from "../../src/ship3d/geometry.js";
import { exteriorFaces } from "../latchwing/structure.js";
import { addExitAssembly } from '../../ship-editor/native.js';

const mid = ([a, b]) => (a + b) / 2;
const rect = (x, y, s = 0) => {
  const [a,b] = x, [c,d] = y;
  return s ? [[a+s,c],[b-s,c],[b,c+s],[b,d-s],[b-s,d],[a+s,d],[a,d-s],[a,c+s]]
    : [[a,c],[b,c],[b,d],[a,d]];
};

function finish(label, colors, pattern, { size = 32, tileMeters = 1, emissive = 0, projection } = {}) {
  return {
    label, palette: Object.fromEntries(colors.map((color, i) => [i, color])),
    tile: Array.from({length:size}, (_, y) => Array.from({length:size}, (_, x) =>
      String(pattern(x, y, size, ((x * 17 ^ y * 29 ^ x * y * 3) >>> 0) % 19))).join('')),
    tileMeters, emissive, ...(projection ? { projection } : {}),
  };
}

function materials() {
  const metal = (x,y,n,j) => x === 0 || y === 0 ? 2 : x === 1 || y === 1 ? 1 : j === 0 ? 3 : 0;
  const textile = (x,y,n,j) => Math.min(x,y,n-1-x,n-1-y) < 2 ? 2 : x === 2 || y === 2 ? 1 : j < 3 ? 3 : 0;
  const screen = (x,y,n,j) => x < 2 || y < 2 || x > n-3 || y > n-3 ? 2
    : y === 5 || x === 5 && y > 8 && y < 20 || y % 4 === 0 && x > 7 && x < 13 + y % 7 ? 1 : j === 0 ? 3 : 0;
  return {
    survey_cream: finish('Warm ivory baked enamel', ['#aaa69a','#c6bfad','#777770','#918b7c'],metal),
    survey_oxide: finish('Oxide red inspection panels', ['#945144','#bc7861','#583b37','#ad5e4d'],metal),
    survey_hull: finish('Blue gray ceramic hull armor', ['#455563','#697884','#26333e','#50606d'],metal,{tileMeters:2.8}),
    survey_frame: finish('Graphite structural alloy', ['#354047','#596468','#262d33','#444f55'],metal),
    survey_deck: finish('Embossed resilient deck', ['#424748','#555c5a','#303639','#4a5050'],
      (x,y,n,j) => x === 0 || y === 0 ? 2 : (x+y) % 8 === 0 && x % 7 < 4 ? 1 : j === 1 ? 3 : 0,{tileMeters:.70}),
    survey_pad: finish('Quilted acoustic wall padding', ['#a19579','#c2b195','#635b4e','#91856d'],textile,{projection:'fit'}),
    survey_pad_green: finish('Sage instrument bay padding', ['#657269','#899487','#414b45','#717e71'],textile,{projection:'fit'}),
    survey_screen: finish('Phosphor instrument display', ['#153838','#9ce6b7','#0b191f','#457b69'],screen,{projection:'fit',emissive:.67}),
    survey_amber: finish('Amber bus readout', ['#543622','#ffc382','#191820','#a9754e'],screen,{projection:'fit',emissive:.7}),
    survey_lamp: finish('Warm diffused work light',['#ffe4b7','#fff2d8','#bb966d','#e7d0aa'],metal,{emissive:.95}),
    survey_emergency: finish('Amber emergency light',['#d37648','#ffc184','#965035','#db9361'],metal,{emissive:.86}),
    survey_copper: finish('Brushed coolant conduit',['#875c46','#a77958','#593d35','#99674c'],metal),
    survey_liner: finish('Bead blasted duct liner',['#5d6869','#889494','#394647','#6d7977'],metal,{tileMeters:.55}),
    survey_duct: finish('Galvanized ventilation casing',['#7a8176','#a8afa0','#424b46','#69766e'],metal,{tileMeters:1.25}),
    survey_duct_band: finish('Green ventilation couplers',['#4c7366','#719181','#2b413b','#88917a'],metal),
  };
}

export async function loadSurveyor() {
  const [ship, data] = await Promise.all([fetchJson('ship3d'), loadData()]);
  return makeSurveyor(ship, data);
}

export function makeSurveyor(ship, data) {
  const project = createProject('Surveyor · Refit');
  const g = project.geometry;
  project.components = {};
  Object.assign(project.materials, materials());
  Object.assign(g.ship, { id:'surveyor-refit', role:'Long-range survey and expedition ship' });
  const legacy = buildWorld(ship, data);
  const rooms = new Map();
  const dims = new Map();
  const inhabited = new Set(['bridge','lounge','galley','quarters','paxlounge','study','cabin_a','cabin_b','cabin_c','medbay','isolation']);
  const passage = (r) => /corridor|passage|gallery|fwd_|cross_/.test(r.id);
  function room(id, name, x, y, floor, ceiling, bevel = 0, type = 'work') {
    const entry = {id,name,outline:rect(x,y,bevel),floor,ceiling,
      floorMaterial:'survey_deck',wallMaterial:type==='duct'?'survey_liner':'survey_cream',ceilingMaterial:'survey_frame', use:type};
    g.rooms.push(entry); rooms.set(id,entry); dims.set(id,{x,y});
    return entry;
  }
  for (const r of Object.values(legacy.rooms)) {
    if(r.id==='lift:freight_lift') continue;
    room(r.id,r.name,r.x,r.y,r.z[0],r.id==='roverbay'?-.35:r.z[1],passage(r) ? .11 : .17,
      passage(r)?'passage':inhabited.has(r.id)?'habitation':'work');
  }

  const freight=legacy.shafts.find(s=>s.id==='freight_lift');
  for(const stop of freight.stops) {
    const r=rooms.get(stop);
    room('freight-'+stop,'Freight lift landing',freight.x,freight.y,r.floor,r.ceiling,.08);
  }

  const box = (id, name, r, x, y, z, material, solid = false, bevel = .065) => {
    g.interior.push({id,name,room:r.id,box:[x[0],y[0],z[0],x[1],y[1],z[1]],material,solid,bevel,edgeMaterial:'survey_frame'});
    return id;
  };
  function beam(id,name,r,a,b,radius,material,sides=8) {
    const d=b.map((v,i)=>v-a[i]), l=Math.hypot(...d), [x,y,z]=d.map(v=>v/l);
    const t=Math.hypot(x,y);
    const u=t>0?[-y/t,x/t,0]:[1,0,0];
    const v=[y*u[2]-z*u[1],z*u[0]-x*u[2],x*u[1]-y*u[0]];
    const ring = (p,i) => p.map((q,k)=>q+radius*(u[k]*Math.cos(i*2*Math.PI/sides)+v[k]*Math.sin(i*2*Math.PI/sides)));
    for(let i=0;i<sides;i++) g.interior.push({id:id+'-'+i,name,room:r.id,
      vertices:[ring(a,i),ring(a,i+1),ring(b,i+1),ring(b,i)],depth:0,material,solid:false});
  }
  function switchPlate(id,r,[x,y,z],axis) {
    const dx=axis===0 ? .048 : .123, dy=axis===1 ? .048 : .123;
    const plate=box(id+'-plate','Beveled switch faceplate',r,[x-dx,x+dx],[y-dy,y+dy],[z-.122,z+.122],'survey_frame',false,.024);
    box(id+'-rocker','Inset amber switch rocker',r,[x-dx*.61,x+dx*.61],[y-dy*.61,y+dy*.61],[z-.046,z+.055],'survey_oxide',false,.012);
    return plate;
  }
  function group(root, children) {
    project.components[root]=children.map(id=>({kind:'interior',id}));
  }
  function control(id, name, r, point, node, parts = []) {
    g.interactions.push({id,label:name,room:r.id,point,action:id,parts,radius:1.65});
    project.actions.actions[id]={label:name,node};
    const target=project.nodes.find(n=>n.id===node);
    if(target && !target.ref) target.ref={kind:'interactions',id};
  }
  const node = (type,id,name,kind,ref,config) => addNode(project,type,{id,name,ref:ref?{kind,id:ref}:undefined,config});
  const mains=node('power','reactor-feed','Reactor electrical feed');
  const reserve=node('power','emergency-feed','Emergency battery');
  const breaker=node('switch','distribution-breaker','Main breaker','interior','engineering-monitor-bezel',{initial:true});
  const bus=node('relay','ship-bus','Main distribution bus');
  const mainState=node('not','main-down','Main bus isolated');
  connect(project,mains,'power',breaker,'power');
  connect(project,mains,'power',bus,'power');
  connect(project,breaker,'on',bus,'enable');
  connect(project,breaker,'on',mainState,'in');

  function portal(id,a,b,segment,door=true) {
    const p={id,a:a.id,b:b.id,segment,height:Math.min(2.18,a.ceiling-a.floor,b.ceiling-b.floor),label:door?b.name:'Passage',door,hatchFrame:door ? .17 : .085,material:'survey_oxide'};
    g.portals.push(p);
    return p;
  }
  // Preserve each door's original center. The old plan has gaps between
  // compartments, which get their own lined threshold volumes.
  for (const [i,d] of legacy.doors.entries()) {
    const a=rooms.get(d.a),b=rooms.get(d.b==='lift:freight_lift'?'freight-'+d.a:d.b);
    const n=d.n, axis=n[0] ? 0 : 1, tangent=1-axis, k=['x','y'][tangent];
    const limits=[dims.get(a.id)[k],dims.get(b.id)[k]];
    const center=d.at[tangent];
    const half=Math.min(d.w/2,center-Math.max(...limits.map(v=>v[0]))-.19,Math.min(...limits.map(v=>v[1]))-center-.19);
    const span=(v,h=half)=>[-h,h].map(q=>axis===0?[v,center+q]:[center+q,v]);
    const pa=d.at[axis]+n[axis]*d.gap/2, pb=d.at[axis]-n[axis]*d.gap/2;
    let first;
    if (d.gap>.015) {
      const widthHalf=half+.055, along=[center-widthHalf,center+widthHalf], across=[Math.min(pa,pb),Math.max(pa,pb)];
      const neck=room('threshold-'+i,'Hatch passage',...(axis===0?[across,along]:[along,across]),d.z,Math.min(a.ceiling,b.ceiling),0,'threshold');
      first=portal('bulkhead-'+i,a,neck,span(pa),true);
      portal('passage-'+i,neck,b,span(pb),false);
    } else first=portal('bulkhead-'+i,a,b,span(pa));
    first.label=a.name+' / '+b.name;
    const sw=node('switch','door-request-'+i,first.label+' request',null,null,{initial:true});
    const actuator=node('door','door-drive-'+i,first.label,'portals',first.id);
    connect(project,reserve,'power',sw,'power');
    connect(project,reserve,'power',actuator,'power');
    connect(project,sw,'on',actuator,'open');
    for (const [j,r] of [a,b].entries()) {
      const sign=j===0?1:-1;
      const away=d.at.map((p,k)=>p+n[k]*sign*(.14+d.gap/2));
      const panel=[1,-1].map(side=>away.map((p,k)=>p+(k===tangent?side*(half+.23):0))).find(p=>inPoly(r.outline,...p));
      const id='hatch-control-'+i+'-'+j;
      const at=panel || d.at.map((p,k)=>p+n[k]*sign*(.49+d.gap/2));
      const point=[...at,d.z+1.25];
      const parts=panel?[switchPlate(id,r,point,axis)]:[];
      control(id,'Cycle '+first.label,r,point,sw,parts);
    }
  }

  for (const s of legacy.shafts.filter(s=>s.kind==='ladder' && s.stops.length>1)) {
    const x=[s.x[0]+.06,s.x[1]-.035], y=[s.y[0]+.06,s.y[1]-.035];
    for (let i=0;i<s.stops.length-1;i++) {
      const a=rooms.get(s.stops[i]), b=rooms.get(s.stops[i+1]);
      g.ladders.push({id:s.id+'-'+i,name:s.name,a:a.id,b:b.id,outline:rect(x,y),floor:a.floor,ceiling:b.floor,ladderWall:s.ladderWall});
    }
  }

  for(let i=0;i<freight.stops.length-1;i++) {
    const a=rooms.get('freight-'+freight.stops[i]), b=rooms.get('freight-'+freight.stops[i+1]);
    g.ladders.push({id:'freight-service-'+i,name:'Freight shaft service ladder',a:a.id,b:b.id,
      outline:rect([-9.38,-8.34],[-4.82,-3.62]),floor:a.floor,ceiling:b.floor,ladderWall:'-x'});
  }

  function monitor(r,id,x,y,z,accent) {
    // Screen faces into the room from the positive-Y bulkhead.
    const mount=box(id+'-mount','Monitor mounting bracket',r,[x-.41,x+.41],[y+.10,y+.23],[z-.22,z+.21],'survey_frame');
    const shell=box(id+'-case','Cast instrument housing',r,[x-.54,x+.54],[y-.08,y+.16],[z-.31,z+.31],'survey_frame',false,.045);
    const bezel=box(id+'-bezel','Beveled upper monitor bezel',r,[x-.49,x+.49],[y-.16,y-.065],[z+.204,z+.267],'survey_oxide',false,.013);
    const display=box(id+'-display','Recessed phosphor screen',r,[x-.43,x+.43],[y-.126,y-.105],[z-.203,z+.205],accent,false,.004);
    const lens=box(id+'-hood','Glare hood',r,[x-.51,x+.51],[y-.22,y-.080],[z+.22,z+.29],'survey_frame',false,.014);
    for(const side of [-1,1]) box(id+'-rail-'+side,'Raised monitor side frame',r,[x+side*.475-.029,x+side*.475+.029],[y-.18,y-.105],[z-.245,z+.245],'survey_frame',false,.012);
    box(id+'-lip','Screen lower control lip',r,[x-.50,x+.50],[y-.195,y-.102],[z-.272,z-.218],'survey_frame',false,.013);
    group(shell,[mount,bezel,display,lens]);
    return display;
  }

  for (const r of g.rooms.filter(r=>r.use!=='threshold')) {
    const {x,y}=dims.get(r.id), z=r.floor;
    const mx=mid(x),my=mid(y);
    const lampY=['corridor_aft','corridor_fore','fwd_main'].includes(r.id) ? my-.57 : my;
    const light=box(r.id+'-work-strip','Recessed ceiling diffuser',r,[mx-.53,mx+.53],[lampY-.11,lampY+.11],[r.ceiling-.11,r.ceiling-.071],'survey_lamp');
    const emergency=box(r.id+'-emergency','Battery path marker',r,[mx-.17,mx+.17],[my+.21,my+.30],[r.ceiling-.12,r.ceiling-.074],'survey_emergency');
    const work=node('light',r.id+'-work-light',r.name+' work lights','interior',light);
    const back=node('light',r.id+'-egress-light',r.name+' emergency lights','interior',emergency);
    const sw=node('switch',r.id+'-lighting-switch',r.name+' light switch',null,null,{initial:true});
    connect(project,bus,'power',sw,'power'); connect(project,bus,'power',work,'power');
    connect(project,sw,'on',work,'enable'); connect(project,reserve,'power',back,'power'); connect(project,mainState,'out',back,'enable');
    const northDoors=g.portals.filter(p=>(p.a===r.id||p.b===r.id)&&p.segment.every(q=>Math.abs(q[1]-y[1])<.015));
    const panelX=[x[0]+.38,x[1]-.38,mx].find(p=>northDoors.every(o=>o.segment.every(q=>q[0]<p-.25)||o.segment.every(q=>q[0]>p+.25)));
    const lightPos=panelX===undefined?[mx,my,z+1.32]:[panelX,y[1]-.115,z+1.32];
    const lightParts=panelX===undefined?[light]:[switchPlate(r.id+'-lighting',r,lightPos,1),light];
    control(r.id+'-lighting','Toggle work lights',r,lightPos,sw,lightParts);
    if(r.use==='passage') {
      for(const [i,v] of [.18,.36].entries()) {
        const section=[x[0]+.28,x[1]-.28];
        if(section[1]>section[0]+.5) beam(r.id+'-line-'+i,i?'Coolant return':'Overhead cable rail',r,
          [section[0],y[1]-v,r.ceiling-.36-i*.18],[section[1],y[1]-v,r.ceiling-.36-i*.18],.07,
          i?'survey_copper':'survey_frame');
      }
      if (y[1]-y[0]<3.4 && x[1]-x[0]>3.6) for(const side of [-1,1]) {
        const wall=side<0?y[0]:y[1];
        const a=x[0]+.25,b=x[1]-.25;
        const bottom=r.ceiling-.65, top=r.ceiling-.013;
        g.interior.push({id:r.id+'-ceiling-haunch-'+side,name:'Sloped corridor service shoulder',room:r.id,
          vertices:[[a,wall-side*.045,bottom],[b,wall-side*.045,bottom],[b,wall-side*.39,top],[a,wall-side*.39,top]],
          material:'survey_frame',solid:false,depth:.055});
        beam(r.id+'-haunch-rail-'+side,'Shoulder pipe mounting rail',r,[a,wall-side*.085,bottom],[b,wall-side*.085,bottom],.041,'survey_oxide');
      }
      for (const side of [-1,1]) box(r.id+'-deck-rail-'+side,'Recessed deck service track',r,
        [x[0]+.18,x[1]-.18],[my+side*.27-.024,my+side*.27+.024],[z+.005,z+.035],'survey_frame',false,.007);
      continue;
    }
    if (r.id==='hvac') continue;
    // Furnish the rear wall away from its doors and glazing. Pads stand off
    // the wall on panel rails and use fabric texture around a beveled shell.
    const openings=g.portals.filter(p=>p.a===r.id||p.b===r.id).filter(p=>p.segment.every(pt=>Math.abs(pt[1]-y[1])<.01));
    const clear = (p,w) => openings.every(o=>o.segment.every(v=>v[0]<p-w-.16) || o.segment.every(v=>v[0]>p+w+.16));
    const padMat=r.use==='habitation'?'survey_pad':'survey_pad_green';
    for(let i=0;i<Math.floor((x[1]-x[0]-.65)/.86);i++){
      const px=x[0]+.68+i*.86;
      if(!clear(px,.36)) continue;
      box(r.id+'-pad-'+i,'Beveled removable wall cushion',r,[px-.35,px+.35],[y[1]-.175,y[1]-.036],[z+.53,z+1.63],padMat,false,.039);
      box(r.id+'-rail-'+i,'Pad mounting track',r,[px-.36,px+.36],[y[1]-.141,y[1]-.039],[z+.44,z+.51],'survey_frame');
    }
    const cx=[mx,x[0]+.8,x[1]-.8].find(p=>clear(p,.65));
    if(cx===undefined) continue;
    const dy=y[1]-.42;
    const bank=monitor(r,r.id+'-monitor',cx,dy,z+1.67,r.use==='habitation'?'survey_amber':'survey_screen');
    box(r.id+'-bulkhead-backplate','Bulkhead anchor plate',r,[cx-.29,cx+.29],[dy+.22,y[1]-.009],[z+1.48,z+1.87],'survey_frame',false,.028);
    const station=box(r.id+'-desk',r.name+' workstation',r,[cx-.69,cx+.69],[dy-.54,dy+.23],[z+.85,z+1.02],'survey_cream',true,.085);
    for(const side of [-1,1]) box(r.id+'-desk-pedestal-'+side,'Bolted workstation pedestal',r,
      [cx+side*.48-.14,cx+side*.48+.14],[dy-.41,dy+.17],[z,z+.85],'survey_frame',true);
    const sw2=node('switch',r.id+'-equipment-switch',r.name+' equipment switch',null,null,{initial:true});
    const device=node('light',r.id+'-equipment',r.name+' station display','interior',bank);
    connect(project,bus,'power',sw2,'power'); connect(project,bus,'power',device,'power'); connect(project,sw2,'on',device,'enable');
    control(r.id+'-operate','Toggle '+r.name.toLowerCase()+' station',r,[cx,dy-.62,z+1.18],sw2,[station,bank]);
  }

  fitFeatured();
  fitVentilation();
  fitEquipment();
  finishExterior();
  return project;

  function fitFeatured() {
    const bridge=rooms.get('bridge'), z=bridge.floor;
    const helm=box('helm-desk','Cantilevered pilot console',bridge,[-21.9,-20.2],[-1.18,1.18],[z+.83,z+1.07],'survey_frame',true,.11);
    box('helm-base','Hull-bolted console foot',bridge,[-20.86,-20.46],[-.52,.52],[z,z+.83],'survey_oxide',true,.08);
    box('helm-bucket','Pilot bucket seat',bridge,[-23.03,-22.29],[-.39,.39],[z+.40,z+.59],'survey_pad_green',true,.05);
    box('helm-back','Pilot seat armored back',bridge,[-23.19,-22.99],[-.39,.39],[z+.54,z+1.39],'survey_frame',true,.047);
    box('helm-seat-rail','Seat rail and swivel',bridge,[-22.99,-22.40],[-.26,.26],[z,z+.40],'survey_frame');
    const nav=box('helm-display','Recessed helm nav display',bridge,[-21.54,-20.69],[-.36,.36],[z+1.075,z+1.114],'survey_screen');
    for(const side of [-1,1]) {
      box('helm-keypad-'+side,'Helm tactile switch bank',bridge,[-21.76,-21.11],[side*.73-.22,side*.73+.22],[z+1.07,z+1.13],'survey_amber');
      box('helm-rim-'+side,'Raised console edge',bridge,[-21.9,-20.2],[side*1.14-.045,side*1.14+.045],[z+1.065,z+1.15],'survey_frame');
    }
    const helmLight=node('light','helm-light','Flight deck instruments','interior',nav);
    const helmSwitch=node('switch','helm-switch','Helm power',null,null,{initial:true});
    connect(project,bus,'power',helmLight,'power'); connect(project,bus,'power',helmSwitch,'power'); connect(project,helmSwitch,'on',helmLight,'enable');
    control('helm-power','Toggle helm instruments',bridge,[-22.04,0,z+1.1],helmSwitch,[helm,nav]);

    const galley=rooms.get('galley'), gz=galley.floor;
    box('mess-table','Chamfered mess table',galley,[-17.2,-15.8],[3.3,5.55],[gz+.78,gz+.9],'survey_cream',true,.055);
    box('mess-stand','Through-deck table mount',galley,[-16.88,-16.12],[3.79,5.03],[gz,gz+.78],'survey_frame',true,.1);
    for(const x of [-17.7,-15.3]) {
      box('mess-seat-'+x,'Padded mess bench',galley,[x-.22,x+.22],[3.3,5.51],[gz+.36,gz+.51],'survey_pad',true,.032);
      box('mess-seat-stand-'+x,'Bench service plinth',galley,[x-.17,x+.17],[3.45,5.35],[gz,gz+.36],'survey_frame',true,.045);
    }
    for (const [i,y] of [3.52,4.51,5.50,6.49,7.48].entries()) {
      box('mess-acoustic-'+i,'Full height upholstered mess bulkhead pad',galley,[-18.99,-18.81],[y-.45,y+.45],[gz+.55,gz+2.45],
        i===2?'survey_pad_green':'survey_pad',false,.04);
    }
    for(const x of [-18.1,-17.05,-16,-14.95]) box('mess-locker-'+x,'Pull-out galley compartment',galley,
      [x-.48,x+.48],[7.55,8.17],[gz,gz+1.08],'survey_oxide',true,.085);

    const eng=rooms.get('engineering');
    const cabinet=box('bus-breaker-pedestal','Bolted main bus cabinet',eng,[-27.14,-26.63],[4.08,4.75],[0,1.54],'survey_oxide',true,.078);
    const lever=box('bus-breaker-lever','Insulated breaker handle',eng,[-26.99,-26.78],[3.95,4.08],[1.16,1.39],'survey_frame',false,.022);
    const breakerPart=project.nodes.find(n=>n.id===breaker);
    breakerPart.ref={kind:'interior',id:lever};
    control('main-breaker','Isolate or restore main power',eng,[-26.90,3.82,1.27],breaker,[cabinet,lever]);
    beam('bus-overhead','Overhead main power feed',eng,[-26.89,4.42,1.54],[-26.89,4.42,2.87],.10,'survey_copper');
    for(const [i,y] of [-3.75,-2.32,2.35].entries()) {
      box('eng-plinth-'+i,'Machinery mounting pallet',eng,[-30.5,-28.1],[y-.45,y+.45],[0,.29],'survey_frame',true,.071);
      box('eng-pump-'+i,'Coolant circulation pump housing',eng,[-30.28,-28.38],[y-.38,y+.38],[.29,1.03],'survey_oxide',true,.13);
      beam('eng-manifold-'+i,'Coolant supply with riser',eng,[-30.03,y,1.03],[-30.03,y,2.67],.14,'survey_copper');
      beam('eng-header-'+i,'Overhead coolant header',eng,[-30.03,y,2.67],[-26,y,2.67],.13,'survey_copper');
      for(const x of [-29.7,-28.9,-28.6]) box('eng-pump-grille-'+i+'-'+x,'Raised pump cooling fin',eng,[x-.042,x+.042],[y-.33,y+.33],[1.025,1.17],'survey_frame',false,.021);
    }

    const hvac=rooms.get('hvac'), f=hvac.floor;
    const duct=room('service-duct-a','Air return trunk',[-30,-27],[12,15.35],f,f+1.86,.10,'duct');
    const elbow=room('service-duct-b','Air return bend',[-27,-24.5],[13.05,15.35],f,f+1.86,.10,'duct');
    const inlet=portal('return-service-hatch',hvac,duct,[[-29.35,12],[-28.05,12]],true);
    inlet.label='Air return service hatch';
    inlet.material='survey_duct_band';
    portal('return-bend-opening',duct,elbow,[[-27,13.38],[-27,15.01]],false);
    const air=node('switch','return-fan-switch','Air handler fan',null,null,{initial:true});
    connect(project,bus,'power',air,'power');
    const ductLatch=node('switch','return-hatch-switch','Return duct hatch switch');
    const shutter=node('door','return-hatch-drive','Return duct access hatch','portals',inlet.id);
    connect(project,reserve,'power',ductLatch,'power'); connect(project,reserve,'power',shutter,'power');
    connect(project,ductLatch,'on',shutter,'open');
    const access=[-27.78,11.91,1.18], exitControl=[-27.78,12.09,1.18];
    control('return-access','Cycle return duct hatch',hvac,access,ductLatch,[switchPlate('return-access',hvac,access,1)]);
    control('return-exit','Cycle return duct hatch',duct,exitControl,ductLatch,[switchPlate('return-exit',duct,exitControl,1)]);
    const fanPanel=box('fan-controls-cabinet','Bulkhead-mounted air handler control cabinet',hvac,
      [-27.02,-25.94],[11.50,11.99],[.06,1.42],'survey_frame',true,.06);
    box('fan-monitor-mount','Air handler screen bulkhead bracket',hvac,[-26.87,-26.09],[11.81,11.985],
      [1.43,1.92],'survey_frame',false,.041);
    const fanFace=monitor(hvac,'fan-controls',-26.48,11.69,1.70,'survey_screen');
    const fan=node('light','return-fan-live','Air handler status','interior',fanFace);
    connect(project,bus,'power',fan,'power'); connect(project,air,'on',fan,'enable');
    const fanSwitch=[-26.48,11.46,1.30];
    control('return-fan','Toggle air circulation',hvac,fanSwitch,air,
      [switchPlate('fan-switch',hvac,fanSwitch,1),fanFace,fanPanel]);
    for(const d of [duct,elbow]) {
      const {x,y}=dims.get(d.id);
      for(const side of [0,1]) {
        const y0=side?y[1]-.18:y[0]+.18;
        beam(d.id+'-flange-'+side,'Radiused duct corner liner',d,[x[0]+.12,y0,d.ceiling-.15],[x[1]-.12,y0,d.ceiling-.15],.15,'survey_liner');
      }
      for (const px of [x[0]+.43,x[1]-.43]) {
        box(d.id+'-rib-'+px,'Folded duct seam reinforcement',d,[px-.043,px+.043],[y[0]+.10,y[1]-.10],
          [d.ceiling-.13,d.ceiling-.014],'survey_duct_band',false,.029);
      }
      const mountY=y[1]-.125;
      box(d.id+'-lamp-channel','Beveled inspection light channel',d,[mid(x)-.64,mid(x)+.64],[mountY-.105,y[1]-.009],
        [.43,.68],'survey_frame',false,.040);
      const strip=box(d.id+'-strip','Recessed duct inspection light',d,[mid(x)-.57,mid(x)+.57],[mountY-.112,mountY-.099],
        [.493,.612],'survey_lamp',false,.006);
      const lamp=node('light',d.id+'-light','Duct inspection light','interior',strip);
      connect(project,reserve,'power',lamp,'power');
    }
    box('return-plenum','Recessed return filter plenum',elbow,[-24.69,-24.52],[13.44,14.95],[.16,1.62],'survey_frame',false,.085);
    for(let i=0;i<10;i++) {
      const height=.29+i*.126;
      box('return-filter-vane-'+i,'Removable air return louver',elbow,[-24.77,-24.65],[13.56,14.83],
        [height,height+.043],'survey_duct',false,.016);
    }
    g.preview = {
      localLighting:true,
      airflow:{rooms:[duct.id,elbow.id],node:fan,directions:{[duct.id]:[1,-1],[elbow.id]:[0,-1]}},
      walkSpots:{
        hvac:{x:-28.69,y:10.85,yaw:Math.PI/2},
        'service-duct-a':{x:-29.12,y:12.57,yaw:1.32},
        'service-duct-b':{x:-26.27,y:14.14,yaw:0},
        engineering:{x:-25.5,y:.2,yaw:2.6},
        corridor_aft:{x:-19.8,y:.1,yaw:3.08},
      },
    };

    const airlock=rooms.get('airlock');
    addExitAssembly(project,{room:airlock.id, edge:0, width:1.30, height:2.13, primary:true});
    Object.assign(g,project.geometry);
    project.geometry=g;
    const exit=g.nativeBindings.find(b=>b.kind==='exit');
    const collar=g.portals.find(p=>p.id===exit.hatch);
    const entry=g.interactions.find(p=>p.id.includes('airlock-entry-switch'));
    if(entry) {
      const pass=g.portals.find(p=>p.a===entry.room || p.b===entry.room && p.a!==airlock.id);
      if(pass) entry.room=pass.a===entry.room ? pass.b : pass.a;
    }
    // The personnel lock is inboard of its original sloped hull opening.
    collar.outerDepth=8.0;
    const [[jx,wall],[kx]]=collar.segment;
    const bounds=[Math.min(jx,kx),Math.max(jx,kx)], outer=wall-collar.outerDepth;
    for(const side of [0,1]) {
      const xx=bounds[side]+(side ? .08 : -.08);
      box('eva-collar-wall-'+side,'Beveled boarding collar sidewall',airlock,
        [xx-.086,xx+.086],[outer,wall-.015],[-.03,collar.height+.15],'survey_frame',false,.035);
      beam('eva-guide-'+side,'Collar handrail',airlock,[xx+(side?-.12:.12),wall-.06,1.00],
        [xx+(side?-.12:.12),outer+.12,1.00],.034,'survey_cream');
    }
    box('eva-collar-deck','Flush docking collar tread',airlock,[bounds[0]-.16,bounds[1]+.16],[outer,wall-.004],[-.14,0],'survey_deck',false,.025);
    box('eva-collar-overhead','Docking collar overhead',airlock,[bounds[0]-.17,bounds[1]+.17],[outer,wall-.015],
      [collar.height+.036,collar.height+.19],'survey_frame',false,.04);
    for(const b of g.nativeBindings) {
      const ownBus=b.nodes.power;
      for(const link of project.links) if(link.from===ownBus) link.from=bus;
    }

    bayLift('roverbay','rover_lift','Beetle',beetleMesh('survey','lab'),[-15.5,-10.25]);
    bayLift('flyerbay','skiff_doors','Survey skiff',skiffMesh(),[20,0],.72);
    g.spawn={room:'bridge',x:-24.96,y:-1.36,yaw:.21};
  }

  function fitVentilation() {
    // Sleeves continue at the same elevation through the lined hatch thresholds.
    function run(id,r,axis,span,cross,{diffusers=[],supports=[]}={}) {
      const top=r.ceiling-.13, bottom=top-.33;
      const along=(name,label,range,width,z,mat,bevel)=>{
        const side=[cross-width/2,cross+width/2];
        return box(id+'-'+name,label,r,axis===0?range:side,axis===0?side:range,z,mat,false,bevel);
      };
      along('casing','Chamfered supply air trunk',span,.46,[bottom,top],'survey_duct',.064);
      for(const [i,at] of supports.entries()) {
        along('flange-'+i,'Banded air duct coupling',[at-.052,at+.052],.492,[bottom-.019,top+.019],'survey_duct_band',.043);
        along('hanger-'+i,'Ceiling hanger and mounting shoe',[at-.034,at+.034],.33,[top,r.ceiling-.012],'survey_frame',.024);
      }
      for(const [i,at] of diffusers.entries()) {
        along('register-'+i,'Recessed supply register',[at-.25,at+.25],.358,[bottom-.034,bottom+.016],'survey_frame',.019);
        for(let slot=0;slot<6;slot++) {
          const edge=at-.18+slot*.072;
          along('vane-'+i+'-'+slot,'Supply register vane',[edge-.013,edge+.013],.275,[bottom-.046,bottom-.029],'survey_duct_band',.007);
        }
      }
    }
    const hvac=rooms.get('hvac'), engineering=rooms.get('engineering');
    const plant=box('supply-air-handler','Floor-mounted air handler and filter cabinet',hvac,[-28.96,-27.12],[8.78,9.68],
      [hvac.floor,2.49],'survey_duct',true,.082);
    for(const x of [-28.72,-28.36,-28.00,-27.64,-27.28]) {
      box('air-filter-'+x,'Air handler filter drawer and handle',hvac,[x-.15,x+.15],[8.70,8.82],[1.12,2.08],
        'survey_duct_band',false,.034);
      box('air-filter-grip-'+x,'Raised filter drawer pull',hvac,[x-.068,x+.068],[8.64,8.71],[1.57,1.65],
        'survey_frame',false,.019);
    }
    const neck=box('supply-air-handler-neck','Air handler outlet transition',hvac,[-27.86,-27.14],[8.88,9.64],[2.47,3.11],
      'survey_duct_band',false,.084);
    group(plant,[neck]);
    box('return-air-handler-rise','Return air riser and inspection collar',hvac,[-28.93,-28.16],[9.08,9.66],[2.48,3.15],
      'survey_duct_band',false,.073);
    run('plant-return',hvac,1,[9.34,11.965],-28.55,{supports:[9.82,10.90]});
    box('plant-return-neck','Bulkhead return takeoff above the service hatch',hvac,[-28.83,-28.27],[11.71,11.99],[1.97,3.23],
      'survey_duct',false,.062);
    run('plant-supply',hvac,1,[6,9.38],-27.5,{supports:[6.49,8.18]});
    run('plant-sleeve',rooms.get('threshold-53'),1,[5.5,6],-27.5);
    run('engineering-feed',engineering,1,[.30,5.5],-27.5,{supports:[1.04,3.72,5.10]});
    box('engineering-duct-elbow','Supply air 90-degree elbow',engineering,[-27.74,-27.23],[-.28,.34],[2.94,3.28],
      'survey_duct_band',false,.070);
    run('engineering-supply',engineering,0,[-27.25,-24.2],-.04,{supports:[-26.61],diffusers:[-25.27]});
    run('engineering-sleeve',rooms.get('threshold-9'),0,[-24.2,-24],-.04);
    run('service-spine-supply',rooms.get('corridor_aft'),0,[-24,-10],-.04,
      {supports:[-23.77,-20.08,-16.42,-12.76,-10.25],diffusers:[-22.96,-20.93,-17.32,-13.53,-11.46]});
    run('spine-forward-sleeve',rooms.get('threshold-11'),0,[-10,-9.8],-.04);
    run('forward-spine-supply',rooms.get('fwd_main'),0,[-9.8,12],-.04,
      {supports:[-9.56,-6.12,-2.38,1.36,5.10,8.84,11.79],diffusers:[-8.44,-4.64,-.92,3.28,7.08,10.71]});
    run('living-spine-branch',rooms.get('corridor_fore'),0,[-23.75,-10.25],-.04,
      {supports:[-23.41,-20.43,-16.89,-13.20,-10.57],diffusers:[-22.24,-18.85,-15.16,-11.34]});
    run('mess-supply-branch',rooms.get('galley'),1,[1.32,8.64],-18.39,
      {supports:[1.59,4.22,7.95],diffusers:[2.75,5.24,7.33]});
  }

  function bayLift(roomId,shaftId,label,mesh,[cx,cy],scale=1) {
    const r=rooms.get(roomId), shaft=ship.shafts.find(p=>p.id===shaftId);
    const {x,y}=shaft, z=r.floor;
    const id=box(shaftId+'-platform',label+' beveled belly platform',r,x.map((v,i)=>v+(i?-.016:.016)),y.map((v,i)=>v+(i?-.016:.016)),[z-.23,z],
      'survey_frame',false,.038);
    (g.deckWindows ||= []).push({id:shaftId+'-reveal',room:roomId,outline:rect(x,y),z,outerFaces:[id]});
    const lowest=Math.min(...mesh.flatMap(f=>f.pts.map(p=>p[2])));
    const vehiclePoints=mesh.flatMap(f=>f.pts.map(([a,b,c])=>[cx+a*scale,cy+b*scale,z+(c-lowest)*scale]));
    const bounds=[0,1,2].map(i=>Math.min(...vehiclePoints.map(p=>p[i])))
      .concat([0,1,2].map(i=>Math.max(...vehiclePoints.map(p=>p[i]))));
    (g.preview.stowedVehicles ||= []).push({room:roomId,node:shaftId+'-servo',bounds});
    const children=mesh.map((face,i)=>{
      const part=shaftId+'-vehicle-'+i;
      const finish=face.kind==='glass'?'survey_glass':face.kind==='lamp'?'survey_lamp':face.kind==='int'?'survey_frame':i%17<3?'survey_oxide':'survey_hull';
      g.interior.push({id:part,name:label,room:roomId,vertices:face.pts.map(([a,b,c])=>[cx+a*scale,cy+b*scale,z+(c-lowest)*scale]),material:finish,depth:0,solid:false});
      return part;
    });
    for(const px of [x[0]+.24,x[1]-.24]) for(const py of [y[0]+.20,y[1]-.20])
      beam(shaftId+'-jack-'+px+'-'+py,'Guide screw',r,[px,py,shaft.z[0]],[px,py,z+.35],.09,'survey_copper');
    const request=node('switch',shaftId+'-request',label+' lift lever');
    const limit=node('context',shaftId+'-ground','Landing and ground clearance',null,null,{landed:true,groundClear:true});
    const clear=node('and',shaftId+'-clear',label+' landed and clear');
    const permit=node('and',shaftId+'-permit',label+' descent interlock');
    const servo=node('servo',shaftId+'-servo',label+' lift motor','interior',id,{travel:[0,0,shaft.z[0]-z]});
    const beacon=box(shaftId+'-status','Lift travel indicator',r,[x[0]-.16,x[0]-.055],[y[1]-.21,y[1]-.11],[z+.06,z+.25],'survey_emergency');
    const warn=node('light',shaftId+'-warning',label+' lift in motion indicator','interior',beacon);
    group(id,children);
    connect(project,bus,'power',request,'power'); connect(project,bus,'power',servo,'power');
    connect(project,limit,'landed',clear,'a'); connect(project,limit,'groundClear',clear,'b');
    connect(project,request,'on',permit,'a'); connect(project,clear,'out',permit,'b');
    connect(project,permit,'out',servo,'extend'); connect(project,reserve,'power',warn,'power'); connect(project,servo,'extended',warn,'enable');
    const panel=monitor(r,shaftId+'-panel',x[0]-.48,y[1]+.85,z+1.49,'survey_amber');
    control(shaftId+'-use','Lower or raise '+label+' platform',r,[x[0]-.48,y[1]+.24,z+1.27],request,[panel,id]);
  }

  function fitEquipment() {
    for(const y of [-2.42,0,2.42]) {
      const r=rooms.get('bridge');
      beam('bridge-mullion-'+y,'Windscreen pressure mullion',r,[-19.64,y,10.70],[-19.64,y+.19,12.71],.083,'survey_frame');
    }
    for(const id of ['hydro','biolab','xeno','lab','workshop','mapping','medbay','quarters','cabin_a','cabin_b','cabin_c','hold','coldstore','datacore','comms','waterplant','powerroom','refinery']) {
      const r=rooms.get(id),{x,y}=dims.get(id),z=r.floor;
      let a=x[0]+.6,b=y[0]+.56;
      const onPort=g.portals.filter(p=>p.a===id||p.b===id).filter(p=>p.segment.every(v=>Math.abs(v[1]-y[0])<.015));
      const maxX=x[1]-1.3;
      if(onPort.some(p=>p.segment.some(q=>q[0]>a-.4&&q[0]<a+2.1))) a= Math.min(maxX,a+2.4);
      if(onPort.some(p=>p.segment.some(q=>q[0]>a-.4&&q[0]<a+1.6))) continue;
      const add=(suffix,name,dx,dy,dz,mat,solid=true,bevel=.06)=>box(id+'-kit-'+suffix,name,r,
        dx.map(v=>a+v),dy.map(v=>b+v),dz.map(v=>z+v),mat,solid,bevel);
      if(id==='quarters'||id.startsWith('cabin_')||id==='medbay') {
        add('plinth','Tapered berth chassis',[0,2.04],[0,.82],[0,.59],'survey_frame');
        add('cushion',id==='medbay'?'Medical examination cushion':'Bunk mattress',[.03,2],[.035,.785],[.59,.73],'survey_pad_green');
        add('headrest','Raised upholstered headrest',[1.61,1.96],[.10,.72],[.73,.81],'survey_pad',false);
        add('kit','Compartment under berth',[.16,.94],[-.03,.04],[.15,.51],'survey_oxide',false);
      } else if(['hydro','biolab','xeno','lab','workshop','mapping'].includes(id)) {
        const growth=id==='hydro'||id==='biolab';
        add('bench',growth?'Cultivation bed frame':'Hull-mounted laboratory bench',[0,1.80],[0,.77],[0,.88],'survey_frame',true,.085);
        add('top','Beveled worktop',[-.03,1.83],[-.03,.80],[.87,.97],'survey_cream');
        for(let j=0;j<4;j++) {
          const t=.18+j*.42;
          add('tray-'+j,growth?'Seed cassette':'Sample custody canister',[t,t+.28],[.16,.62],[.97,growth?1.08:1.19],growth?'survey_pad_green':'survey_oxide',false);
        }
        for(const dx of [.035,1.72]) add('support-'+dx,'Overbench frame upright',[dx,dx+.055],[.64,.70],[.97,1.67],'survey_frame',false);
        add('hood','Louvered inspection hood',[.02,1.78],[.13,.76],[1.66,1.78],'survey_frame',false);
        const light=add('strip','Task light recessed into hood',[.10,1.70],[.24,.57],[1.626,1.665],'survey_lamp',false);
        const task=node('light',id+'-task','Bench task lights','interior',light);
        connect(project,bus,'power',task,'power');
        const sw=id+'-equipment-switch';
        if(project.nodes.some(n=>n.id===sw)) connect(project,sw,'on',task,'enable');
      } else if(['hold','coldstore'].includes(id)) {
        for(let j=0;j<3;j++) {
          add('crate-'+j,'Shock mounted transfer case',[0,1.36],[0,.79],[.09+j*.47,.49+j*.47],j===1?'survey_oxide':'survey_hull');
          add('lock-'+j,'Recessed transfer latch',[.53,.81],[-.05,.008],[.22+j*.47,.37+j*.47],'survey_frame',false);
        }
      } else {
        for(let j=0;j<3;j++) {
          const offset=j*.515;
          add('rack-'+j,'Service rack with separate chassis',[offset,offset+.48],[0,.74],[0,1.86],'survey_frame');
          for(let k=0;k<4;k++) add('drawer-'+j+'-'+k,'Pull-out system cartridge',
            [offset+.04,offset+.43],[.721,.762],[.27+k*.34,.49+k*.34],k===1?'survey_oxide':'survey_hull',false);
        }
        beam(id+'-supply','Raised service bus conduit',r,[a+.09,b+.33,z+1.91],[a+1.49,b+.33,z+1.91],.07,'survey_copper');
      }
    }
  }

  function finishExterior() {
    project.materials.survey_glass={ label:'Pressure glazing',palette:{x:'#4f889b'},tile:['x'],alpha:.26 };
    setShipModel(ship);
    const model=shipModel();
    // Retain the pressure hull's proportions and all exterior equipment.
    const exterior=model.tris.filter(t=>t.kind!=='window').map((t,i)=>({
      id:'survey-shell-'+i,name:model.parts[t.id]?.name || 'Hull panel',
      vertices:[t.a,t.b,t.c],material:t.kind==='glass'?'survey_glass':t.kind==='gear'?'survey_frame':
        t.kind==='radiator'?'survey_copper':t.kind==='nozzle'?'survey_frame':i%23<2?'survey_oxide':'survey_hull',
    }));
    const cutters=ship.shafts.filter(s=>['rover_lift','skiff_doors'].includes(s.id)).map(s=>({
      outline:rect(s.x,s.y),floor:s.z[0]-.5,ceiling:s.z[1]+.01,
    }));
    const airlock=g.portals.find(p=>p.id===g.landmarks.outerHatchPortalId);
    const [a,b]=airlock.segment;
    cutters.push({outline:rect([Math.min(a[0],b[0]),Math.max(a[0],b[0])],[-31,a[1]+.025]),floor:-.04,ceiling:airlock.height});
    const bridge=rooms.get('bridge');
    const segment=[[-19.5,-3.65],[-19.5,3.65]];
    g.windows.push({id:'survey-windscreen',room:bridge.id,label:'Bridge forward glazing',segment,bottom:10.72,top:12.69,
      outerSegment:segment.map(([,y])=>[-19.42,y]),material:'survey_glass',outerFaces:['bridge-pane-a','bridge-pane-b']});
    cutters.push({outline:rect([-19.54,-15.8],[-3.65,3.65]),floor:10.71,ceiling:12.70});
    for(const roomId of ['lounge','galley']) {
      const r=rooms.get(roomId),{x,y}=dims.get(roomId),xx=mid(x);
      const line=[[xx-2.1,y[1]],[xx-.88,y[1]]], outerY=y[1]+.28;
      const bottom=r.floor+1.91,top=r.floor+2.60,id=roomId+'-pane';
      g.windows.push({id:roomId+'-viewport',room:roomId,label:r.name+' viewport',segment:line,bottom,top,
        outerSegment:line.map(([x])=>[x,outerY]),material:'survey_glass',outerFaces:[id]});
      cutters.push({outline:rect([xx-2.12,xx-.86],[y[1]-.035,11.8]),floor:bottom,ceiling:top});
    }
    g.exterior=exteriorFaces(exterior,cutters).map((face,i)=>({id:'hull-'+i,name:exterior[Number(face.source.slice(13))]?.name||'Hull panel',
      vertices:face.vertices,material:face.material,depth:0}));
    for(const w of g.windows) {
      const [[x0,y0],[x1,y1]]=w.outerSegment;
      for(const [i,id] of w.outerFaces.entries()) {
        const end=w.outerFaces.length===1?1:.5+i*.5, start=w.outerFaces.length===1?0:i*.5;
        const point=(t,z)=>[x0+(x1-x0)*t,y0+(y1-y0)*t,z];
        g.exterior.push({id,name:w.label,material:'survey_glass',depth:0,vertices:[point(start,w.bottom),point(end,w.bottom),point(end,w.top),point(start,w.top)]});
      }
    }
    for(const side of [-1,1]) for(const [i,x] of [-54,-42,-30,-18,-6,6,18,30,42].entries()) {
      const part=ship.hull.parts.find(p=>p.id==='main'), s=station(part.stations,x);
      const zz=s.zt+.06, y=side*(s.b*.71);
      g.exterior.push({id:'dorsal-access-'+side+'-'+i,name:'Dorsal bolted access panel',box:[x-.93,y-.40,zz-.16,x+.93,y+.40,zz+.07],
        material:i%3===0?'survey_oxide':'survey_frame',edgeMaterial:'survey_hull',bevel:.047});
      if(i%2===0) g.exterior.push({id:'dorsal-waypoint-'+side+'-'+i,name:'Exterior access lamp',box:[x+.27,y-.07,zz+.075,x+.79,y+.07,zz+.115],material:'survey_lamp',bevel:.015});
    }
  }
}
