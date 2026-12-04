precision highp float;
uniform vec3 eye,fw,rt,up;
uniform vec2 size,cell;
uniform sampler2D impacts;
uniform vec2 rippleOrigin;
uniform float lens,time,dusk;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*4375.545);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float fb(vec2 p){return .55*noise(p)+.27*noise(2.04*p)+.13*noise(4.1*p)+.05*noise(8.2*p);}
float bed(vec2 p){float x=p.x,y=p.y,r=(x+112.-19.*sin(y*.016))/29.;
return -16.-140.*min(1.,dot(p,p)/4e6)+23.*exp(-r*r-pow(abs(y-85.)/156.,2.))+14.*exp(-pow(abs(y-20.-15.*sin(x*.024))/29.,2.)-x*x/25600.)+2.*sin(x*.13+y*.09)*sin(y*.08)*exp(-r*r);}
float exposure(vec2 p){
 vec2 lee=(p-vec2(75.,35.))/vec2(215.,125.);
 float fetch=.5+.5*cos(dot(p-vec2(790.,-690.),vec2(.0019,.0011)));
 float front=.5+.5*sin(dot(p,vec2(.0017,-.0023))-time*.009);
 return (.27+.66*fetch+.39*front)*(1.-.89*exp(-dot(lee,lee)));
}
float wave(vec2 p){vec2 q=p-cell;
 float k=1.-smoothstep(0.,1.,length(q/vec2(35200.,29600.)));
 return exposure(p)*(WAVE_TRAIN_SUM)+k*(STORM_SUM);}
float top(vec2 p){return max(bed(p),wave(p)+.11*sin(dot(p,vec2(.46,.27))-time*2.2));}
// Sample billowing cloud volumes along the view ray in world coordinates.
// Horizontal wind advects a common cloud field past both eye and sun rays.
float cloudMass(vec2 p){
 vec2 moving=(p-cell-time*vec2(27.,-18.))*.0013;
 return smoothstep(.23,.77,fb(moving)+.10*noise(moving*3.3));
}
float bank(vec3 d,vec3 center,vec3 radii){
 vec3 start=(eye-center)/radii, ray=d/radii;
 float range=max(0.,-dot(start,ray)/dot(ray,ray));
 vec3 point=start+ray*range;
 float billow=fb(point.xy*4.+point.z*2.+time*.012);
 return 1.-smoothstep(.74,1.03,length(point)-.61*(billow-.5));
}
vec3 sky(vec3 d){
 vec3 horizon=mix(vec3(.79,.85,.77),vec3(.51,.34,.47),dusk), zenith=mix(vec3(.13,.49,.64),vec3(.065,.073,.19),dusk);
 vec3 col=mix(horizon,zenith,pow(max(0.,d.z),.54));
 vec2 p=d.xy/max(.045,d.z+.065)*2.;
 float n=fb(p-time*vec2(.0016,.0037));float clouds=smoothstep(.47,.69,n)*smoothstep(-.035,.14,d.z);
 col=mix(col,mix(vec3(.73,.75,.73),vec3(1.,.94,.81),smoothstep(.46,.67,n)),clouds*(1.-dusk*.57));
 vec3 sun=normalize(vec3(-.63,1.,.32));float b=max(0.,dot(d,sun));col+=vec3(.38,.28,.15)*pow(b,96.)+vec3(.6)*smoothstep(.999,.9998,b);
 vec3 core=vec3(cell+vec2(1100.*sin(time*.003),650.*sin(time*.004)),0.);
 float anvil=bank(d,core+vec3(350.,100.,1950.),vec3(28800.,22400.,1680.));
 float cloud=bank(d,core+vec3(0.,0.,1100.),vec3(20400.,17200.,1500.));
 float veil=bank(d,core+vec3(0.,0.,400.),vec3(16960.,14400.,900.));
 float billows=fb(d.xy*6.+d.z*13.+vec2(time*.013,0.));
 col=mix(col,mix(vec3(.23,.27,.35),vec3(.77,.81,.80),billows),anvil);
 col=mix(col,mix(vec3(.085,.13,.19),vec3(.39,.43,.46),billows),cloud);
 return mix(col,mix(vec3(.16,.205,.25),vec3(.34,.39,.42),fb(vec2(d.x*39.+d.z*5.,d.z*2.)+time*.009)),veil*(.67+.25*billows));}
void main(){vec2 uv=(2.*gl_FragCoord.xy-size)/size.y;vec3 d=normalize(fw+lens*(rt*uv.x+up*uv.y));
vec3 col=sky(d);float dist=0.;bool hit=false;
// Skip empty air above the highest shelf before tracing nearby waves.
if(d.z<0.)dist=max(0.,(eye.z-54.)/-d.z);
if(d.z<.90){for(int i=0;i<96;i++){vec3 p=eye+d*dist;float gap=p.z-top(p.xy);if(dist>3800.)break;if(gap<.09){hit=true;break;}
dist+=max(.16,gap/(max(0.,-d.z)+.55+(.85*(1.-smoothstep(32000.,68000.,length(eye.xy-cell))))));}}
// At distance, individual wave crests are subpixel. Intersect mean sea level.
if(!hit && d.z<0.){float sea=eye.z/-d.z;if(sea>0. && sea<20000.){dist=sea;hit=true;}}
if(hit){vec3 q=eye+d*dist;vec2 p=q.xy;float floorH=bed(p),w=wave(p),deep=w-floorH;
 vec3 n=normalize(vec3(top(p-vec2(.35,0))-top(p+vec2(.35,0)),top(p-vec2(0,.35))-top(p+vec2(0,.35)),.7));
 float grain=fb(p*.5);vec3 sun=normalize(vec3(-.63,1.,.32));
 if(deep<0.){col=mix(vec3(.15,.20,.21),vec3(.67,.55,.37),grain*.7+.22*sin(floorH*2.3+grain));col*=.68+.43*max(0.,dot(n,sun));}
 else{n.xy+=.045*vec2(sin(dot(p,vec2(.81,.37))-time*3.),sin(dot(p,vec2(.42,-.55))+time*2.));n=normalize(n);
 vec2 stamp=(p-rippleOrigin)/64.;
 if(all(greaterThan(stamp,vec2(.008))) && all(lessThan(stamp,vec2(.992)))){
   vec2 stepUV=vec2(1./256.,0.);
   n.xy+=.53*vec2(texture2D(impacts,stamp-stepUV).r-texture2D(impacts,stamp+stepUV).r,
                   texture2D(impacts,stamp-stepUV.yx).r-texture2D(impacts,stamp+stepUV.yx).r);
   n=normalize(n);
 }
 vec3 refl=reflect(d,n);float fres=pow(1.-max(0.,dot(n,-d)),3.);
 col=mix(vec3(.019,.22,.34),vec3(.055,.65,.57),exp(-deep*.12));
 col*=.76+.36*grain+.28*n.y;
 col=mix(col,sky(refl),.08+.68*fres);
 col+=vec3(1.,.86,.57)*pow(max(0.,dot(refl,sun)),96.);
 float lace=fb(p*.44+time*.12)+.2*sin(deep*3.+grain*4.-time);
 float foam=(1.-smoothstep(.1,2.4,deep))*smoothstep(.26,.64,lace)+smoothstep(.85,2.1,w)*(1.-smoothstep(3.,12.,deep))*smoothstep(.45,.69,lace);
 // Streaks stretch along the local wind. Their broken tips drift downwind
 // independently of the long cross-swell.
 float storm=1.-smoothstep(6800.,24000.,length(p-cell));
 float force=exposure(p)+storm*.85;
 float bearing=1.16+.30*sin(dot(p,vec2(.0008,-.0011))-time*.006);
 bearing=mix(bearing,-.63+.17*sin(time*.43+p.x*.0004),storm);
 vec2 wind=vec2(cos(bearing),sin(bearing));
 vec2 streak=vec2(dot(p,wind)-time*(2.+4.*force+12.*storm),dot(p,vec2(-wind.y,wind.x)));
 float threads=smoothstep(.51,.78,noise(streak*vec2(.056,.56)));
 float caps=smoothstep(.75,3.9,w)*smoothstep(.42,.98,force);
 foam+=threads*(.18*caps+.015*force)*(1.-smoothstep(360.,1600.,dist));
 col=mix(col,vec3(.86,.96,.85),clamp(foam,0.,1.));}
 col*=mix(vec3(1.),vec3(.39,.43,.61),dusk);
 col=mix(col,sky(vec3(d.xy,0.)),1.-exp(-dist*.00017));}
// Rain stays over the cell, with clear air outside the rain curtain.
 float rain=(1.-smoothstep(6800.,24000.,length(eye.xy-cell)))*(1.-smoothstep(1600.,2500.,eye.z));
 if(rain>0.){
   // March through slanted, drifting rain shafts; near crests stay legible.
   float span=hit?min(dist,4200.):4200.;
   float optical=0.;
   for(int i=0;i<5;i++){
     vec3 pos=eye+d*(span*(float(i)+.5)/5.);
     float density=cloudMass(pos.xy+vec2(.75,-.55)*pos.z);
     optical+=(.14+1.7*density)*(1.-smoothstep(1700.,3100.,pos.z));
   }
   float haze=1.-exp(-optical*span*.00022);
   vec3 receiver=hit?eye+d*dist:eye+d*1200.;
   float shadow=cloudMass(receiver.xy+vec2(-640.,1020.));
   col*=1.-rain*(.17+.53*shadow);
   col=mix(col,vec3(.13,.19,.23),rain*(.09+.80*haze));
   float immersion=wave(eye.xy)-eye.z;
   if(immersion>0.)col=mix(col,vec3(.018,.12,.14)+.052*fb(uv*7.+time),smoothstep(0.,2.5,immersion));
 }
 gl_FragColor=vec4(col,hit?min(1.,dist/127.5):1.);}
