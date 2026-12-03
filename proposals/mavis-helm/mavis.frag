precision highp float;
uniform vec2 size;
uniform float flash,ice,pressure;
uniform vec3 bolt;
uniform float lens, offset;
uniform vec3 lightDir;
uniform vec3 cam, east, north, up, forward, right, sky;
uniform vec3 deck,trough,edge,haze;
uniform vec4 jets;
uniform vec3 vortex;
uniform float t,alt,cloud,rough,outerRing;
uniform vec2 local,wind;
float hash(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
float noise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+1.),f.x),f.y),f.z);}
float fb(vec3 p){return noise(p)*.56+noise(p*2.06)*.28+noise(p*4.13)*.12+noise(p*8.3)*.04;}
void main(){vec2 uv=(2.*gl_FragCoord.xy-size)/size.y;
vec3 ray=normalize(forward+lens*(uv.x*right+uv.y*sky)),sun=lightDir;
float b=dot(cam,ray),disc=b*b-dot(cam,cam)+1.,hit=1e5;
vec3 c=vec3(.019,.033,.052)+step(.9985,hash(floor(ray*740.)))*.48;
if(disc>0. && b<0. || alt<0.){
hit=max(0.,-b-sqrt(max(0.,disc)));vec3 n=normalize(cam+hit*ray);
float lat=asin(n.y),lon=atan(n.z,n.x),off=.018*sin(2.*lon-offset);
vec2 sep=vec2(atan(sin(lon-vortex.y),cos(lon-vortex.y))*cos(lat)/1.5,lat-vortex.x)/vortex.z;
float storm=exp(-dot(sep,sep)),swirl=storm*sin(length(sep)*22.+atan(sep.y,sep.x)*2.);
vec3 p=n*vec3(8.,32.,8.);p.x+=.002*t*sin(lat*12.);
float grain=fb(p+2.*fb(p*.5)),y=lat-off+.021*(grain-.5)+.012*swirl;
float bands=max(exp(-pow(abs(y-jets.x)/jets.y,2.)),exp(-pow(abs(y-jets.z)/jets.w,2.)));
vec3 paint=mix(deck,trough,bands*.89);
paint=mix(paint,edge,.6*smoothstep(.45,.85,grain+.23*swirl)*bands);
paint*=.76+.42*grain+.12*sin(95.*y+7.*grain);
float limb=pow(1.-max(0.,dot(n,-ray)),3.);
c=mix(paint*(.22+.85*max(0.,dot(n,sun))),haze,limb*.7);}
float ring=-cam.y/ray.y;vec3 rp=cam+ring*ray;float r=length(rp.xz);
if(ring>0. && ring<hit && r>1.3 && r<outerRing)c=mix(c,vec3(.65,.51,.45),.15+.27*noise(vec3(r*64.,0,0))+.1*sin(68.*r));
float coverage=1.;
float air=1.-smoothstep(28.,175.,alt);
if(air>.001){vec3 d=vec3(dot(ray,east),dot(ray,up),dot(ray,north));
vec3 bg=mix(deck*.28,haze*.94,smoothstep(-.32,.62,d.y));
vec3 origin=vec3(local.x,alt,local.y)*.075;
origin.xz-=wind*t*.000075;
vec3 fog=vec3(0.);float trans=1.;
for(int i=0;i<15;i++){float dist=.18+float(i)*(.22+.044*float(i));
vec3 q=origin+d*dist;float n=fb(q+vec3(.016*t,0.,0.));
float den=smoothstep(.53-cloud*.25,.76,n)*(.18+cloud*.32);
fog+=trans*den*mix(mix(trough,deck,.45)*.64,mix(edge,deck,.37)*.96,smoothstep(.3,.74,n+.13*d.y));trans*=1.-den;}
// Nearby wind-stretched condensate adds parallax against the distant cloud banks.
vec3 mist=fog+trans*bg;
for(int i=0;i<5;i++){
 float reach=.12+.21*float(i);
 vec3 v=(origin+d*reach)*vec3(1.8,16.,8.);
 v.x-=wind.x*t*.017; v.z-=wind.y*t*.017;
 float veil=smoothstep(.65,.91,noise(v+2.*noise(v*.24)));
 mist=mix(mist,edge*.95,veil*cloud*.21);
}
// Extinction increases along grazing paths and with the column of gas overhead.
float column=pressure*(3.+cloud*16.)/max(.09,d.y);
air=max(air,1.-exp(-column));
vec3 across=normalize(cross(bolt,abs(dot(bolt,up))>.94 ? east : up));
float bx=dot(ray,across), by=dot(ray,cross(across,bolt));
float kink=.013*sin(79.*by)+.006*sin(197.*by);
float channel=exp(-190.*abs(bx-kink))*exp(-10.*abs(by));
float fork=exp(-230.*abs(bx-kink-.4*by))*smoothstep(0.,.04,by)*exp(-18.*abs(by));
float facing=max(0.,dot(ray,bolt));
mist+=vec3(.75,.77,1.)*flash*(.07+.7*pow(facing,12.)+(channel+fork)*pow(facing,64.));
// Wind-driven ice flecks pass through a near-field volume in tangent coordinates.
for(int i=0;i<3;i++){
 float reach=.7+float(i)*.65;
 vec3 cell=d*reach*13.+mod(origin*40.,256.)-vec3(wind.x*.19,-7.,wind.y*.19)*t;
 vec3 seed=floor(cell);vec3 drift=normalize(vec3(wind.x,-36.,wind.y)+vec3(.001));
 vec3 point=fract(cell)-.5; point-=drift*clamp(dot(point,drift),-.33,.33);
 float shard=(1.-smoothstep(.035,.14,length(point)))*step(.69,hash(seed));
 mist+=vec3(.62,.69,.72)*shard*ice;
}
if(hit==1e5){c=mist;coverage=air;}else c=mix(c,mist,air);}
if (air<.001 && (hit==1e5 || (ring>0. && ring<hit && r>1.3 && r<outerRing))) discard;
gl_FragColor=vec4(c,coverage);}
