import {v3} from '../../src/flight/world3d.js';
export const sites={
  reef:{x:0,y:-150,h:19,name:'Tideglass reef',note:'Amber floats mark the submerged reef. Long blades lean into the current.'},
  lagoon:{x:75,y:20,h:13,name:'Lanterntide lagoon',note:'The sheltered lagoon at dusk. Passing close wakes the colonies’ blue light.'},
  shelf:{x:-99,y:-47,h:18,name:'Saltfold shelf',note:'Copper rosettes grow above the wash. Watch their leaves fold as spray crosses the shelf.'},
  reach:{x:790,y:-690,h:22,name:'Windward Reach',note:'Fly north toward the reef to cross the edge of the rough water. Look across the crests for streaks of drifting foam.'},
  storm:{x:4000,y:42000,h:20,pitch:0,name:'Blackwater squall',note:'Wind-driven rain and crossing seas. Hold R to climb above the crest line.'},
  lookout:{x:4000,y:9500,h:54,pitch:0,name:'Clearwater approach',note:'Clear air. The Blackwater rain edge is 8.5 km ahead and its center is 32.5 km ahead. Stay on the starting heading to fly into the rain.'},
  orbit:{x:0,y:0,h:800000,name:'Orbital survey',note:'Select a coastal waypoint to visit its habitat.'}
};
export const site=sites[new URLSearchParams(location.search).get('site')]||sites.reef;
export const night=site===sites.lagoon;
export function bed(x,y){
 const ridge=(x+112-19*Math.sin(y*.016))/29;
 return -16-140*Math.min(1,(x*x+y*y)/4e6)+23*Math.exp(-ridge*ridge-((y-85)/156)**2)
 +14*Math.exp(-1*((y-20-15*Math.sin(x*.024))/29)**2-(x/160)**2)
 +2*Math.sin(x*.13+y*.09)*Math.sin(y*.08)*Math.exp(-ridge*ridge);
}
// Deep-water dispersion. Neighboring wavelengths travel at slightly different
// speeds, so high sets gather and disperse even with steady local wind.
const trains = [
  // wavelength (m), travel angle from east (rad), amplitude (m), initial phase
  [196, .93, 2.7, .3], [168, 1.04, 2.1, 2.2], [132, .85, 1.55, 4.7],
  [88, 2.13, 1.0, .8], [51, 1.19, .75, 3.1], [27, 1.32, .38, 5.2]
].map(([length, angle, amplitude, phase]) => {
  const k = 2 * Math.PI / length;
  return {kx:k*Math.cos(angle), ky:k*Math.sin(angle), omega:Math.sqrt(9.81*k), amplitude, phase};
});

// Shared wave coefficients keep plants, water contact and rendered crests in phase.
export const waveSumGLSL = trains.map(({kx,ky,omega,amplitude,phase}) =>
  `${amplitude.toFixed(4)}*sin(dot(p,vec2(${kx.toFixed(10)},${ky.toFixed(10)}))-time*${omega.toFixed(10)}+${phase.toFixed(4)})`
).join('+');

export function exposure(x,y,t){
  // The reef casts a short lee. Offshore a persistent windward fetch is crossed
  // by slower traveling pressure bands, giving neighboring regions distinct seas.
  const lee = Math.exp(-(((x-75)/215)**2 + ((y-35)/125)**2));
  const fetch = .5+.5*Math.cos((x-790)*.0019+(y+690)*.0011);
  const front = .5+.5*Math.sin(x*.0017-y*.0023-t*.009);
  return (.27+.66*fetch+.39*front)*(1-.89*lee);
}
// The compact rain core and its broader swell field share this fixed storm center.
export const stormCenter = [4000,42000];
export function stormWeight(x,y){
  const r=Math.hypot((x-stormCenter[0])/35200,(y-stormCenter[1])/29600);
  const k=Math.max(0,Math.min(1,1-r));
  return k*k*(3-2*k);
}
const stormTrains=[
  [19, .007, -.015, .40, .9],
  [13,-.004, -.021, .46, 1.6],
  [ 7, .020, -.014, .49, 2.4]
];
export const stormSumGLSL=stormTrains.map(([a,kx,ky,w,phase])=>
  `${a.toFixed(1)}*cos(dot(q,vec2(${kx},${ky}))-time*${w}+${phase})`).join('+');
export function swell(x,y,t){
  let height=0;
  for(const {kx,ky,omega,amplitude,phase} of trains)
    height+=amplitude*Math.sin(x*kx+y*ky-t*omega+phase);
  let stormSea=0;
  const weight=stormWeight(x,y);
  if(weight>0) for(const [a,kx,ky,w,phase] of stormTrains)
    stormSea+=a*Math.cos((x-stormCenter[0])*kx+(y-stormCenter[1])*ky-t*w+phase);
  return height*exposure(x,y,t)+weight*stormSea;
}
export function coords(b,p){return [-v3.dot(p,b.basis[1])*1000,v3.dot(p,b.axis)*1000,(v3.len(p)-b.R)*1000];}
export function point(b,x,y,h){return v3.mul(v3.norm(v3.add(v3.mul(b.basis[0],b.R),v3.add(v3.mul(b.basis[1],-x*.001),v3.mul(b.axis,y*.001)))),b.R+h*.001);}

export function windAt(x,y,h,t){
  const r=Math.hypot(x-stormCenter[0],y-stormCenter[1]);
  const fade=Math.max(0,Math.min(1,(24000-r)/17200));
  const rain=fade*fade*(3-2*fade)*Math.max(0,Math.min(1,(2500-h)/900));
  const gust=.5+.3*Math.sin(t*.83+x*.0007)+.2*Math.sin(t*2.2-y*.001);
  const speed=rain*(21+17*gust);
  const angle=-.63+.17*Math.sin(t*.43+x*.0004);
  return {rain,gust,east:speed*Math.cos(angle),north:speed*Math.sin(angle)};
}
