import {v3} from '../../src/flight/world3d.js';
export const sites={
  reef:{x:0,y:-150,h:19,name:'Tideglass reef',note:'Amber floats mark the submerged reef. Long blades lean into the current.'},
  lagoon:{x:75,y:20,h:13,name:'Lanterntide lagoon',note:'The sheltered lagoon at dusk. Passing close wakes the colonies’ blue light.'},
  shelf:{x:-99,y:-47,h:18,name:'Saltfold shelf',note:'Copper rosettes grow above the wash. Watch their leaves fold as spray crosses the shelf.'},
  orbit:{x:0,y:0,h:800000,name:'Orbital survey',note:'Select a coastal waypoint to visit its habitat.'}
};
export const site=sites[new URLSearchParams(location.search).get('site')]||sites.reef;
export const night=site===sites.lagoon;
export function bed(x,y){
 const ridge=(x+112-19*Math.sin(y*.016))/29;
 return -16+23*Math.exp(-ridge*ridge-((y-85)/156)**2)
 +14*Math.exp(-1*((y-20-15*Math.sin(x*.024))/29)**2-(x/160)**2)
 +2*Math.sin(x*.13+y*.09)*Math.sin(y*.08)*Math.exp(-ridge*ridge);
}
export function swell(x,y,t){
 const shelter=.3+.7/(1+Math.exp((y-42)/20));
 return shelter*(2.2*Math.sin(.049*y+.017*x-t*.92)+.8*Math.sin(.063*x-.03*y-t*.78)+.42*Math.sin(.1*y+.08*x-1.25*t));
}
export function coords(b,p){return [-v3.dot(p,b.basis[1])*1000,v3.dot(p,b.axis)*1000,(v3.len(p)-b.R)*1000];}
export function point(b,x,y,h){return v3.mul(v3.norm(v3.add(v3.mul(b.basis[0],b.R),v3.add(v3.mul(b.basis[1],-x*.001),v3.mul(b.axis,y*.001)))),b.R+h*.001);}
