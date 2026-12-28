// WGSL for the forest renderer. World space is Unreal's: centimetres, Z up, left handed.
export const VIEW = /* wgsl */`
struct View{vp:mat4x4f,vpn:mat4x4f,pvp:mat4x4f,cam:vec3f,time:f32,pcam:vec3f,ptime:f32};
struct Draw{lo:vec4f,ps:vec4f,uv:vec4f};
struct Inst{p:vec3f,qx:f32,qyzw:vec3f,sx:f32,syz:vec2f,rnd:f32,cull:f32};
@group(0)@binding(0) var<uniform> view:View;
@group(2)@binding(0) var<uniform> draw:Draw;
@group(2)@binding(1) var<storage,read> insts:array<Inst>;
struct VIn{@location(0) p:vec4f,@location(1) nt:vec4f,@location(2) uv:vec2f,@location(3) col:vec4f,@location(4) i:u32};
fn rot(q:vec4f,v:vec3f)->vec3f{let t=2.*cross(q.xyz,v);return v+q.w*t+cross(q.xyz,t);}
fn unoct(e:vec2f)->vec3f{var n=vec3f(e,1.-abs(e.x)-abs(e.y));let t=saturate(-n.z);n=vec3f(n.x+select(t,-t,n.x>=0.),n.y+select(t,-t,n.y>=0.),n.z);return normalize(n);}
fn ss(a:f32,b:f32,x:f32)->f32{let t=saturate((x-a)/(b-a));return t*t*(3.-2.*t);}
fn powv(v:vec3f,e:f32)->vec3f{return pow(v,vec3f(e));}
fn unpackN(e:vec2f)->vec3f{let q=e*2.-1.;return vec3f(q,sqrt(saturate(1.-dot(q,q))));}
struct MIn{uv:vec2f,wp:vec3f,nrm:vec3f,col:vec4f,lp:vec3f,rnd:f32,time:f32};
`;
export function materialModule(m, name) {
  const tex = m.tex.map((_, i) => `@group(1)@binding(${i + 1}) var t${i}:texture_2d<f32>;`).join('\n');
  return VIEW + `@group(1)@binding(0) var smp:sampler;\n${tex}\n${m.fns}
fn wpo(in:MIn)->vec3f{${m.wpo || 'return vec3f(0.);'}}
struct V2F{@builtin(position) pos:vec4f,@location(0) wp:vec3f,@location(1) n:vec3f,@location(2) t:vec4f,@location(3) uv:vec2f,@location(4) col:vec4f,@location(5) cur:vec3f,@location(6) prv:vec3f,@location(7) lp:vec3f,@location(8)@interpolate(flat) rnd:f32};
@vertex fn vs(v:VIn)->V2F{
  let I=insts[v.i];let q=vec4f(I.qx,I.qyzw);let s=vec3f(I.sx,I.syz);
  let lp=draw.lo.xyz+v.p.xyz*draw.ps.xyz;let w=rot(q,lp*s)+I.p;
  var o:V2F;var m:MIn;m.wp=w;m.lp=lp;m.time=view.time;m.rnd=I.rnd;m.col=v.col;let off=wpo(m);
  ${m.wpo ? 'm.time=view.ptime;let poff=wpo(m);' : 'let poff=off;'}
  o.wp=w+off;let r=w-view.cam+off;o.pos=view.vp*vec4f(r,1.);
  o.cur=(view.vpn*vec4f(r,1.)).xyw;o.prv=(view.pvp*vec4f(w-view.pcam+poff,1.)).xyw;
  o.n=rot(q,unoct(v.nt.xy)/s);o.t=vec4f(rot(q,unoct(v.nt.zw)*s),v.p.w*2.-1.);
  o.uv=draw.uv.xy+v.uv*draw.uv.zw;o.col=v.col;o.lp=lp;o.rnd=I.rnd;return o;}
struct SV{@builtin(position) pos:vec4f,@location(0) uv:vec2f,@location(1) col:vec4f};
@vertex fn vsd(v:VIn)->SV{
  let I=insts[v.i];let q=vec4f(I.qx,I.qyzw);let s=vec3f(I.sx,I.syz);
  let lp=draw.lo.xyz+v.p.xyz*draw.ps.xyz;let w=rot(q,lp*s)+I.p;var m:MIn;m.wp=w;m.lp=lp;m.time=view.time;m.rnd=I.rnd;m.col=v.col;
  var o:SV;o.col=v.col;o.pos=view.vp*vec4f(w-view.cam+wpo(m),1.);o.uv=draw.uv.xy+v.uv*draw.uv.zw;return o;}
${m.mask ? `fn mask(in:MIn)->f32{${m.mask}}
@fragment fn fsd(v:SV){var in:MIn;in.uv=v.uv;in.col=v.col;if(mask(in)<${m.clip}){discard;}}` : ''}
struct Mat{base:vec3f,n:vec3f,rough:f32,spec:f32,ao:f32,sss:vec3f};
struct GB{@location(0) a:vec4f,@location(1) n:vec4f,@location(2) s:vec4f,@location(3) v:vec4f};
@fragment fn fs(v:V2F,@builtin(front_facing) ff:bool)->GB{
  var in:MIn;in.uv=v.uv;in.wp=v.wp;in.nrm=normalize(v.n);in.col=v.col;in.lp=v.lp;in.rnd=v.rnd;in.time=view.time;
  var o:Mat;o.rough=.5;o.spec=.5;o.ao=1.;o.n=vec3f(0.,0.,1.);
  ${m.mask ? `if(mask(in)<${m.clip}){discard;}` : ''}
  {${m.body}}
  let N=in.nrm;let T=normalize(v.t.xyz-N*dot(N,v.t.xyz)+vec3f(1e-6,0,0));let B=cross(N,T)*v.t.w;let sd=select(-1.,1.,ff);
  let n=${m.wn ? 'normalize(o.n)' : 'normalize(T*o.n.x+B*o.n.y+N*o.n.z)*sd'};
  let c=v.cur.xy/v.cur.z;let p=v.prv.xy/v.prv.z;
  var g:GB;g.a=vec4f(saturate(o.base),saturate(o.ao));g.n=vec4f(n*.5+.5,${m.foliage ? '1.' : '0.'});
  g.s=vec4f(sqrt(saturate(o.sss*.5)),saturate(o.rough));g.v=vec4f((c-p)*vec2f(.5,-.5),saturate(o.spec),1.);return g;}
`;
}

export const CULL = /* wgsl */`
struct Inst{p:vec3f,qx:f32,qyzw:vec3f,sx:f32,syz:vec2f,rnd:f32,cull:f32};
struct P{planes:array<vec4f,6>,cam:vec3f,lodK:f32,cen:vec3f,rad:f32,err:vec4f,n:u32,cap:u32,vis:u32,arg:u32,nl:u32,minpx:f32,a:u32,b:u32};
@group(0)@binding(0) var<uniform> P_:P;
@group(0)@binding(1) var<storage,read> insts:array<Inst>;
@group(0)@binding(2) var<storage,read_write> vis:array<u32>;
@group(0)@binding(3) var<storage,read_write> args:array<atomic<u32>>;
fn rot(q:vec4f,v:vec3f)->vec3f{let t=2.*cross(q.xyz,v);return v+q.w*t+cross(q.xyz,t);}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3u){
  let i=id.x;if(i>=P_.n){return;}let I=insts[i];if(I.cull<=0.){return;}
  let s=vec3f(I.sx,I.syz);let ms=max(abs(s.x),max(abs(s.y),abs(s.z)));
  let c=I.p+rot(vec4f(I.qx,I.qyzw),P_.cen*s)-P_.cam;let r=P_.rad*ms+6.;let d=length(c);
  // Unreal fades instances out across the last 550 cm of the cull range; hashing the edge does the same job here
  var far=I.cull;if(far>1e5&&far<1e6){far-=1e5;if(d<1650.+I.rnd*700.){return;}}
  if(d>far-I.rnd*min(550.,far*.3)){return;}
  if(r*P_.minpx<d){return;}
  for(var k=0u;k<6u;k++){if(dot(P_.planes[k].xyz,c)+P_.planes[k].w<-r){return;}}
  var l=0u;let e=max(d-r,1.);
  for(var k=1u;k<P_.nl;k++){if(P_.err[k]*ms*P_.lodK<e){l=k;}}
  let slot=atomicAdd(&args[P_.arg+l*5u+1u],1u);vis[P_.vis+l*P_.cap+slot]=i;}
`;

const FRAME = /* wgsl */`
struct Frame{ivp:mat4x4f,vpn:mat4x4f,pvp:mat4x4f,csm:array<mat4x4f,3>,cam:vec3f,time:f32,pcam:vec3f,dt:f32,
 sun:vec3f,exposure0:f32,sunc:vec3f,shDist:f32,res:vec2f,jit:vec2f,csmr:vec4f,fwd:vec3f,frame:f32,right:vec3f,tanx:f32,up:vec3f,tany:f32,
 sh:array<vec4f,9>,fogc:vec4f,fogp:vec4f,misc:vec4f,tune:vec4f,prevjit:vec2f,reset:f32,mblur:f32};
@group(0)@binding(0) var<uniform> F:Frame;
struct FS{@builtin(position) pos:vec4f,@location(0) uv:vec2f};
@vertex fn fsq(@builtin(vertex_index) i:u32)->FS{let p=vec2f(f32((i<<1u)&2u),f32(i&2u));return FS(vec4f(p*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),p);}
fn ign(p:vec2f)->f32{return fract(52.9829189*fract(dot(p+5.588238*(F.frame%64.),vec2f(.06711056,.00583715))));}
fn ray(uv:vec2f)->vec3f{let n=(uv*vec2f(2.,-2.)+vec2f(-1.,1.)-F.jit);return F.fwd+F.right*n.x*F.tanx+F.up*n.y*F.tany;}
const NEAR=5.;
`;
const SHADOW = /* wgsl */`
fn h2(p:vec2i)->f32{var n=(u32(p.x)*0x9E3779B1u)^(u32(p.y)*0x85EBCA77u);n=(n^(n>>15u))*0x2C1B3C6Du;n=(n^(n>>12u))*0x297A2D39u;return f32((n^(n>>15u))>>8u)/16777216.;}
fn vn(p:vec2f)->f32{let i=vec2i(floor(p));var f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2i(1,0)),f.x),mix(h2(i+vec2i(0,1)),h2(i+vec2i(1,1)),f.x),f.y);}
fn ss_(a:f32,b:f32,x:f32)->f32{let t=saturate((x-a)/(b-a));return t*t*(3.-2.*t);}
fn sunShadow(rel:vec3f,N:vec3f,z:f32,rnd:f32,taps:i32)->f32{
  var c=0;if(z>F.csmr.x){c=1;}if(z>F.csmr.y){c=2;}if(z>F.shDist){return 1.;}
  var p=(F.csm[c]*vec4f(rel+N*(1.+f32(c)*1.6),1.)).xyz;let uv=p.xy*vec2f(.5,-.5)+.5;
  let a=rnd*6.2831;let R=mat2x2f(cos(a),sin(a),-sin(a),cos(a));var s=0.;let tx=1./2048.;
  // a sun 5.2 degrees wide: the edge blurs with the distance to whatever casts it
  let m=F.csm[c];let k=length(vec3f(m[0].x,m[1].x,m[2].x))*.5;let deep=1./length(vec3f(m[0].z,m[1].z,m[2].z));var rad=2.2*tx;
  if(taps>1){var b=0.;var n=0.;for(var i=0;i<8;i++){let fi=f32(i);let o=R*vec2f(cos(fi*2.4),sin(fi*2.4))*sqrt((fi+.5)/8.)*11.*k;let d=textureLoad(csmT,clamp(vec2i((uv+o)*2048.),vec2i(0),vec2i(2047)),c,0);if(d<p.z-.0004){b+=d;n+=1.;}}
    if(n<.5){return 1.;}rad=clamp((p.z-b/n)*deep*.0065,1.5,9.)*k;rad=max(rad,1.6*tx);}
  for(var i=0;i<taps;i++){let fi=f32(i);let r=sqrt((fi+.5)/f32(taps));let o=R*vec2f(cos(fi*2.4),sin(fi*2.4))*r*rad;
    s+=textureSampleCompareLevel(csmT,cmp,uv+o,c,p.z);}
  s/=f32(taps);return mix(s,1.,saturate((z-F.shDist*.9)/(F.shDist*.1)));}
`;
export const AO = FRAME + /* wgsl */`
@group(0)@binding(1) var depT:texture_depth_2d;@group(0)@binding(2) var norT:texture_2d<f32>;
fn vpos(px:vec2i)->vec4f{let q=clamp(px,vec2i(0),vec2i(F.res)-1);let d=textureLoad(depT,q,0);let z=NEAR/max(d,1e-7);return vec4f(ray((vec2f(q)+.5)/F.res)*z,z);}
@fragment fn fs(v:FS)->@location(0) vec4f{
  let px=vec2i(v.pos.xy)*2;let P=vpos(px);if(P.w>9000.){return vec4f(1.,1.,0.,0.);}
  let N=normalize(textureLoad(norT,px,0).xyz*2.-1.);let R=26.;let sr=min(R/(P.w*F.tanx)*F.res.x*.5,F.res.x*.12);
  let a0=ign(v.pos.xy)*6.2831;let j=fract(ign(v.pos.yx+31.)+.5);var o=0.;
  for(var i=0;i<10;i++){let f=(f32(i)+j)/10.;let a=a0+f32(i)*2.39996;let Q=vpos(px+vec2i(vec2f(cos(a),sin(a))*max(sr*sqrt(f)*sqrt(f),2.)));
    let D=Q.xyz-P.xyz;let l=length(D);o+=max(0.,dot(D,N)/max(l,.01)-.12)*saturate(1.-l/(R*1.6));}
  return vec4f(saturate(1.-o/10.*2.6),P.w,0.,0.);}
`;
const LIT = /* wgsl */`
fn dggx(a2:f32,nh:f32)->f32{let d=(nh*a2-nh)*nh+1.;return a2/(3.14159*d*d);}
fn sh(n:vec3f)->vec3f{return max(vec3f(0.),F.sh[0].xyz+F.sh[1].xyz*n.y+F.sh[2].xyz*n.z+F.sh[3].xyz*n.x+F.sh[4].xyz*n.x*n.y+F.sh[5].xyz*n.y*n.z+F.sh[6].xyz*(3.*n.z*n.z-1.)+F.sh[7].xyz*n.x*n.z+F.sh[8].xyz*(n.x*n.x-n.y*n.y));}
fn envB(f0:vec3f,r:f32,nv:f32)->vec3f{let q=r*vec4f(-1.,-.0275,-.572,.022)+vec4f(1.,.0425,1.04,-.04);let a=min(q.x*q.x,exp2(-9.28*nv))*q.x+q.y;return f0*(-1.04*a+q.z)+(1.04*a+q.w)*saturate(50.*f0.g);}
fn sky(d:vec3f)->vec3f{let u=atan2(d.y,d.x)/6.28318+.5;let v=acos(clamp(d.z,-1.,1.))/3.14159;return textureSampleLevel(skyT,lin,vec2f(u,v),0.).rgb;}
fn ambient(n:vec3f)->vec3f{return sh(n)*F.tune.x;}
`;
export const LIGHT = FRAME + /* wgsl */`
@group(0)@binding(1) var g0:texture_2d<f32>;@group(0)@binding(2) var g1:texture_2d<f32>;@group(0)@binding(3) var g2:texture_2d<f32>;@group(0)@binding(4) var g3:texture_2d<f32>;
@group(0)@binding(5) var depT:texture_depth_2d;@group(0)@binding(6) var aoT:texture_2d<f32>;
@group(0)@binding(7) var csmT:texture_depth_2d_array;@group(0)@binding(9) var cmp:sampler_comparison;
@group(0)@binding(12) var skyT:texture_2d<f32>;@group(0)@binding(13) var lin:sampler;@group(0)@binding(14) var fogT:texture_3d<f32>;
` + SHADOW + LIT + /* wgsl */`
struct S{alb:vec3f,f0:vec3f,sss:vec3f,rough:f32,N:vec3f,V:vec3f,fol:bool};
fn brdf(s:S,l:vec3f,spec:f32)->vec3f{ // times pi-free irradiance
  let nl=dot(s.N,l);let NL=saturate(nl);let h=normalize(l+s.V);let nv=saturate(abs(dot(s.N,s.V))+1e-5);let nh=saturate(dot(s.N,h));let vh=saturate(dot(s.V,h));
  let a=max(s.rough*s.rough,.02);let a2=a*a;let vis=.5/(NL*(nv*(1.-a)+a)+nv*(NL*(1.-a)+a)+1e-5);let fc=pow(1.-vh,5.);
  let fr=saturate(50.*s.f0.g)*fc+(1.-fc)*s.f0;var o=NL*(s.alb/3.14159+fr*dggx(a2,nh)*vis*spec);
  if(s.fol){let w=saturate((-nl+.5)/2.25);o+=s.sss*w*dggx(.36,saturate(-dot(s.V,l)));}
  return o;}
fn heightFog(rel:vec3f,dist:f32,start:f32)->f32{ // optical depth past 'start', exponential height falloff
  let k=F.fogp.y;let d=rel/dist;let t=max(dist-start,0.);let z0=F.cam.z+d.z*start-F.fogp.z;let b=F.fogp.x*exp2(-k*z0);let q=k*d.z*t;
  return b*t*select((1.-exp2(-q))/(q*.693147),1.,abs(q)<1e-3);}
@fragment fn fs(v:FS)->@location(0) vec4f{
  let px=vec2i(v.pos.xy);let d=textureLoad(depT,px,0);let r=ray(v.uv);var col:vec3f;var z=1e6;
  let rnd=ign(v.pos.xy);
  if(d<=0.){col=sky(normalize(r))*F.tune.y;}
  else{
    z=NEAR/d;let rel=r*z;let wp=rel+F.cam;let A=textureLoad(g0,px,0);let B=textureLoad(g1,px,0);let C=textureLoad(g2,px,0);let G=textureLoad(g3,px,0);
    var s:S;s.alb=A.rgb;s.N=normalize(B.xyz*2.-1.);s.V=normalize(-rel);s.fol=B.w>.5;s.sss=C.rgb*C.rgb*2.;s.rough=C.a;s.f0=vec3f(.08*G.z);
    var ao=0.;var wt=0.;for(var i=0;i<9;i++){let q=vec2i(i%3-1,i/3-1);let t=textureLoad(aoT,clamp(px/2+q,vec2i(0),vec2i(F.res/2.)-1),0);let w=exp(-abs(t.y-z)*.12)+1e-4;ao+=t.x*w;wt+=w;}
    ao=mix(1.,ao/wt,1.);let aa=min(ao,A.a);
    let sv=sunShadow(rel,s.N*select(1.,sign(dot(s.N,F.sun)+1e-4),s.fol),z,rnd,16);
    if(sv>0.){col=brdf(s,F.sun,1.)*F.sunc*sv;}
    col+=(s.alb*sh(s.N)+select(vec3f(0.),s.sss*sh(-s.N),s.fol))*aa*F.tune.x;
    let R=reflect(-s.V,s.N);let env=sh(R)*F.tune.x;
    col+=env*aa*envB(s.f0,s.rough,saturate(dot(s.N,s.V)));
  }
  // volumetric fog, then analytic height fog behind it
  let dist=min(z,1e6)*length(r);let q=sqrt(saturate((z-4.)/F.misc.x));let f=textureSampleLevel(fogT,lin,vec3f(v.uv,q),0.);
  let hf=exp(-heightFog(r*z,dist,max(F.misc.x*length(r),501.)));col=col*hf+F.fogc.rgb*(1.-hf);
  col=col*f.a+f.rgb;return vec4f(col,1.);}
`;
export const FOG = FRAME + /* wgsl */`
@group(0)@binding(1) var out:texture_storage_3d<rgba16float,write>;@group(0)@binding(2) var hist:texture_3d<f32>;@group(0)@binding(3) var lin:sampler;
@group(0)@binding(7) var csmT:texture_depth_2d_array;@group(0)@binding(9) var cmp:sampler_comparison;
const DIM=vec3f(160.,90.,64.);
` + SHADOW + /* wgsl */`
fn hg(c:f32)->f32{let g=.56;return .0795775*(1.-g*g)/pow(1.+g*g-2.*g*c,1.5);}
// gathers the sunlit haze into broad shafts that run along the sun direction (openings in the canopy, drifting slowly)
fn shaft(p:vec3f)->f32{let r=normalize(cross(vec3f(0.,0.,1.),F.sun));let u=cross(F.sun,r);let q=vec2f(dot(p,r),dot(p,u));
  let n=vn(q/vec2f(105.,150.)+F.time*.012)*.7+vn(q/47.+9.)*.3;return .45+1.35*ss_(.4,.78,n);}
@compute @workgroup_size(4,4,4) fn scatter(@builtin(global_invocation_id) id:vec3u){
  let fr=F.frame%16.;let j=fract(vec3f(.5,.3333,.7)+fr*vec3f(.7549,.5698,.6180));let c=(vec3f(id)+j)/DIM;let n=ign(vec2f(id.xy)+f32(id.z)*7.);
  let z=4.+F.misc.x*pow((f32(id.z)+fract(j.z+n))/DIM.z,2.);let rel=ray(c.xy)*z;let wp=rel+F.cam;let V=normalize(rel);
  let dens=F.fogp.x*exp2(-F.fogp.y*(wp.z-F.fogp.z))*F.fogp.w;var L_=F.sunc*F.tune.z*hg(dot(V,F.sun))*sunShadow(rel,vec3f(0.),z,n,1)*shaft(wp);
  L_+=F.sh[0].xyz*.3;
  var o=vec4f(L_*dens,dens);
  let cz=4.+F.misc.x*pow((f32(id.z)+.5)/DIM.z,2.);let w=ray((vec2f(id.xy)+.5)/DIM.xy)*cz+F.cam-F.pcam;let p=F.pvp*vec4f(w,1.);let uv=p.xy/p.w*vec2f(.5,-.5)+.5;
  let h=vec3f(uv,sqrt(saturate((p.w-4.)/F.misc.x)));if(F.reset<.5&&all(h>vec3f(0.))&&all(h<vec3f(1.))){o=mix(textureSampleLevel(hist,lin,h,0.),o,.08);}
  textureStore(out,id,o);}
@compute @workgroup_size(8,8,1) fn integrate(@builtin(global_invocation_id) id:vec3u){
  var T=1.;var L=vec3f(0.);let l=length(ray((vec2f(id.xy)+.5)/DIM.xy));var z0=4.;
  for(var k=0u;k<64u;k++){let z1=4.+F.misc.x*pow(f32(k+1u)/DIM.z,2.);let s=textureLoad(hist,vec3u(id.xy,k),0);let e=max(s.a,1e-9);let t=exp(-e*(z1-z0)*l);
    L+=T*s.rgb/e*(1.-t);T*=t;textureStore(out,vec3u(id.xy,k),vec4f(L,T));z0=z1;}}
`;
export const TAA = FRAME + /* wgsl */`
@group(0)@binding(1) var cur:texture_2d<f32>;@group(0)@binding(2) var his:texture_2d<f32>;@group(0)@binding(3) var velT:texture_2d<f32>;@group(0)@binding(4) var depT:texture_depth_2d;@group(0)@binding(5) var lin:sampler;
struct EX{v:f32,avg:f32};@group(0)@binding(6) var<storage,read> E:EX;
fn yc(c:vec3f)->vec3f{return vec3f(dot(c,vec3f(.25,.5,.25)),dot(c,vec3f(.5,0.,-.5)),dot(c,vec3f(-.25,.5,-.25)));}
fn rg(c:vec3f)->vec3f{return vec3f(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z);}
fn cat(uv:vec2f)->vec3f{let p=uv*F.res;let c=floor(p-.5)+.5;let f=p-c;let w0=f*(-.5+f*(1.-.5*f));let w1=1.+f*f*(-2.5+1.5*f);let w2=f*(.5+f*(2.-1.5*f));let w3=f*f*(-.5+.5*f);let w12=w1+w2;
  let a=(c-1.)/F.res;let b=(c+w2/w12)/F.res;let d=(c+2.)/F.res;var r=textureSampleLevel(his,lin,b,0.).rgb*w12.x*w12.y;var w=w12.x*w12.y;
  r+=textureSampleLevel(his,lin,vec2f(b.x,a.y),0.).rgb*w12.x*w0.y+textureSampleLevel(his,lin,vec2f(b.x,d.y),0.).rgb*w12.x*w3.y+textureSampleLevel(his,lin,vec2f(a.x,b.y),0.).rgb*w0.x*w12.y+textureSampleLevel(his,lin,vec2f(d.x,b.y),0.).rgb*w3.x*w12.y;
  w+=w12.x*w0.y+w12.x*w3.y+w0.x*w12.y+w3.x*w12.y;return max(r/w,vec3f(0.));}
@fragment fn fs(v:FS)->@location(0) vec4f{
  let px=vec2i(v.pos.xy);let mx=vec2i(F.res)-1;var m1=vec3f(0.);var m2=vec3f(0.);var c=vec3f(0.);var ws=0.;var bd=0.;var bp=px;var lo=vec3f(1e9);var hi=vec3f(-1e9);
  let jp=F.jit*vec2f(.5,-.5)*F.res;
  for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){let q=clamp(px+vec2i(x,y),vec2i(0),mx);var s=textureLoad(cur,q,0).rgb*E.v;s=yc(s/(1.+max(s.r,max(s.g,s.b))));m1+=s;m2+=s*s;lo=min(lo,s);hi=max(hi,s);
    let o=vec2f(f32(x),f32(y))+jp;let w=exp(-2.29*dot(o,o)/1.21);c+=s*w;ws+=w;let d=textureLoad(depT,q,0);if(d>bd){bd=d;bp=q;}}}
  c/=ws;m1/=9.;let sg=sqrt(max(m2/9.-m1*m1,vec3f(0.)));
  var vel=textureLoad(velT,bp,0).xy;if(bd<=0.){let r=ray(v.uv)*1e5;let a=F.vpn*vec4f(r,1.);let b=F.pvp*vec4f(r,1.);vel=(a.xy/a.w-b.xy/b.w)*vec2f(.5,-.5);}
  let uv=v.uv-vel;if(F.reset>.5||any(uv<vec2f(0.))||any(uv>vec2f(1.))){let k=rg(c);return vec4f(max(k,vec3f(0.))/max(1.-max(k.r,max(k.g,k.b)),1e-3)/E.v,1.);}
  var h=cat(uv)*E.v;h=yc(h/(1.+max(h.r,max(h.g,h.b))));
  let ce=m1;let ex=sg*1.35+1e-5;let dl=h-ce;let t=max(abs(dl.x)/ex.x,max(abs(dl.y)/ex.y,abs(dl.z)/ex.z));if(t>1.){h=ce+dl/t;}
  let sp=length(vel*F.res);var o=rg(mix(h,c,mix(.06,.16,saturate(sp/24.))));o=max(o,vec3f(0.));return vec4f(o/max(1.-max(o.r,max(o.g,o.b)),1e-3)/E.v,1.);}
`;
export const EXPO = /* wgsl */`
struct EX{v:f32,avg:f32};struct U{dt:f32,reset:f32,lo:f32,hi:f32,bias:f32,up:f32,down:f32,x:f32};
@group(0)@binding(0) var img:texture_2d<f32>;@group(0)@binding(1) var<storage,read_write> H:array<atomic<u32>,64>;@group(0)@binding(2) var<storage,read_write> E:EX;@group(0)@binding(3) var<uniform> u:U;
@compute @workgroup_size(8,8) fn hist(@builtin(global_invocation_id) id:vec3u){let s=vec2f(textureDimensions(img));let c=textureLoad(img,vec2i((vec2f(id.xy)+.5)/vec2f(160.,88.)*s),0).rgb;
  let l=log2(max(dot(c,vec3f(.3,.59,.11)),1e-6));atomicAdd(&H[u32(clamp((l+12.)*4.,0.,63.))],1u);}
@compute @workgroup_size(1) fn solve(){var h:array<f32,64>;var n=0.;for(var i=0;i<64;i++){h[i]=f32(atomicExchange(&H[i],0u));n+=h[i];}
  var a=n*.52;var b=n*.81;var s=0.;var w=0.;for(var i=0;i<64;i++){var k=h[i];let q=min(k,a);k-=q;a-=q;b-=q;k=min(k,b);b-=k;s+=k*exp2((f32(i)+.5)/4.-12.);w+=k;}
  let avg=s/max(w,1.);let t=clamp(avg/.18/1.2,exp2(u.lo),exp2(u.hi));let cur=select(E.avg,t,u.reset>.5);
  let l=log2(t/cur);let v=cur*exp2(l*(1.-exp(-u.dt*select(u.up,u.down,l<0.))));E.avg=v;E.v=exp2(u.bias)/(1.2*v);}
`;
export const BLOOM = /* wgsl */`
struct FS{@builtin(position) pos:vec4f,@location(0) uv:vec2f};@vertex fn fsq(@builtin(vertex_index) i:u32)->FS{let p=vec2f(f32((i<<1u)&2u),f32(i&2u));return FS(vec4f(p*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),p);}
@group(0)@binding(0) var t:texture_2d<f32>;@group(0)@binding(1) var s:sampler;
@fragment fn down(v:FS)->@location(0) vec4f{let x=1./vec2f(textureDimensions(t));var c=textureSampleLevel(t,s,v.uv,0.)*.25;for(var i=0;i<4;i++){let o=vec2f(f32(i&1)*2.-1.,f32(i>>1)*2.-1.);c+=min(textureSampleLevel(t,s,v.uv+o*x*1.,0.),vec4f(60.))*.125+min(textureSampleLevel(t,s,v.uv+o*x*2.,0.),vec4f(60.))*.0625;}return c;}
@fragment fn up(v:FS)->@location(0) vec4f{let x=1./vec2f(textureDimensions(t));var c=textureSampleLevel(t,s,v.uv,0.)*.25;for(var i=0;i<8;i++){let a=f32(i)*.7854;c+=textureSampleLevel(t,s,v.uv+vec2f(cos(a),sin(a))*x*1.4,0.)*.09375;}return c;}
`;
export const TONE = FRAME + /* wgsl */`
@group(0)@binding(1) var img:texture_2d<f32>;@group(0)@binding(2) var blo:texture_2d<f32>;@group(0)@binding(3) var lin:sampler;struct EX{v:f32,avg:f32};@group(0)@binding(4) var<storage,read> E:EX;@group(0)@binding(5) var velT:texture_2d<f32>;@group(0)@binding(6) var bas:texture_2d<f32>;
const S2A=mat3x3f(.61309732,.07019422,.02061560,.33952285,.91635557,.10956983,.04737928,.01345259,.86981512);
const A2S=mat3x3f(1.70482663,-.13029942,-.02400720,-.62151743,1.14085365,-.12895973,-.08328409,-.01055981,1.15301402);
const Y1=vec3f(.27222872,.67408177,.05368952);
const A1to0=mat3x3f(.69545224,.04479456,-.00552588,.14067870,.85967111,.00402521,.16386907,.09553432,1.00150067);
const A0to1=mat3x3f(1.45143932,-.07655377,.00831615,-.23651075,1.17622970,-.00603245,-.21492857,-.09967593,.99771630);
fn film(a1:vec3f)->vec3f{
  let slope=.88;let toe=.427;let shoulder=.35;let bc=0.;let wc=.04;
  var a=A1to0*a1;let mx=max(a.r,max(a.g,a.b));let mn=min(a.r,min(a.g,a.b));let sat=(max(mx,1e-10)-max(mn,1e-10))/max(mx,.01);
  let ch=sqrt(max(a.b*(a.b-a.g)+a.g*(a.g-a.r)+a.r*(a.r-a.b),0.));let yci=(a.b+a.g+a.r+1.75*ch)/3.;let sx=(sat-.4)/.2;let sq=max(1.-abs(sx*.5),0.);let sg=.5*(1.+sign(sx)*(1.-sq*sq));
  let gg=.05*sg;var gl=0.;if(yci<=2./3.*.08){gl=gg;}else if(yci<.16){gl=gg*(.08/yci-.5);}a*=1.+gl;
  var hue=0.;if(!(a.r==a.g&&a.g==a.b)){hue=57.29578*atan2(1.7320508*(a.g-a.b),2.*a.r-a.g-a.b);}let hw0=smoothstep(0.,1.,1.-abs(2.*hue/135.));a.r+=hw0*hw0*sat*(.03-a.r)*.18;
  var w=max(A0to1*a,vec3f(0.));w=mix(vec3f(dot(w,Y1)),w,.96);
  let ts=1.+bc-toe;let ss=1.+wc-shoulder;let bt=(.18+bc)/ts-1.;let tm=-.744727-.5*log((1.+bt)/(1.-bt))*(ts/slope);let sm=(1.-toe)/slope-tm;let hm=shoulder/slope-sm;
  let lc=log(max(w,vec3f(1e-8)))*.4342945;let st=slope*(lc+sm);var t=-bc+2.*ts/(1.+exp((-2.*slope/ts)*(lc-tm)));var h=(1.+wc)-2.*ss/(1.+exp((2.*slope/ss)*(lc-hm)));
  t=select(st,t,lc<vec3f(tm));h=select(st,h,lc>vec3f(hm));var k=saturate((lc-tm)/(hm-tm));if(hm<tm){k=1.-k;}k=(3.-2.*k)*k*k;var o=mix(t,h,k);return max(mix(vec3f(dot(o,Y1)),o,.93),vec3f(0.));}
fn grade(c0:vec3f)->vec3f{let l=dot(c0,Y1);let c=max(mix(vec3f(l),c0,vec3f(1.01,1.,.97)*.96*F.tune.w),vec3f(0.));return pow(c/.18,vec3f(1.075))*.18*vec3f(1.025,1.015,.96);}
@fragment fn fs(v:FS)->@location(0) vec4f{
  let vl=textureLoad(velT,vec2i(v.pos.xy),0).xy*F.mblur;let ml=length(vl);let mv=vl*min(1.,.0065/max(ml,1e-6));var c=vec3f(0.);
  if(length(mv*F.res)>.75){let j=ign(v.pos.xy)-.5;for(var i=0;i<8;i++){c+=textureSampleLevel(img,lin,v.uv+mv*((f32(i)+j+.5)/8.-.5),0.).rgb;}c/=8.;}else{c=textureLoad(img,vec2i(v.pos.xy),0).rgb;}
  c+=textureSampleLevel(blo,lin,v.uv,0.).rgb*.12;c*=E.v;
  let b=max(dot(textureSampleLevel(bas,lin,v.uv,0.).rgb,vec3f(.3,.59,.11))*E.v,1e-4);if(b>.18){c*=pow(b/.18,.72-1.);}
  let as_=F.res.y/F.res.x;let vp=(v.uv*2.-1.)*vec2f(1.,as_)*sqrt(2./(1.+as_*as_))*.7071*.18*2.;let vm=1./(dot(vp,vp)+1.);c*=vm*vm;
  let o=saturate(A2S*film(grade(S2A*c)));return vec4f(select(1.055*pow(o,vec3f(1./2.4))-.055,o*12.92,o<=vec3f(.0031308)),1.);}
`;
export const LEAF = /* wgsl */`
struct FS{@builtin(position) pos:vec4f,@location(0) uv:vec2f};@vertex fn fsq(@builtin(vertex_index) i:u32)->FS{let p=vec2f(f32((i<<1u)&2u),f32(i&2u));return FS(vec4f(p*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),p);}
@group(0)@binding(0) var t:texture_2d<f32>;
@fragment fn fs(v:FS)->@location(0) vec4f{let p=vec2i(v.pos.xy);let m1=vec2i(textureDimensions(t))-1;let a=textureLoad(t,p,0).rgb;
  let m=(textureLoad(t,min(p+vec2i(1,0),m1),0).rgb+textureLoad(t,max(p-vec2i(1,0),vec2i(0)),0).rgb+textureLoad(t,min(p+vec2i(0,1),m1),0).rgb+textureLoad(t,max(p-vec2i(0,1),vec2i(0)),0).rgb)*.25;
  let g=saturate(max(m.g-m.b,a.g-a.b)*255./14.)*saturate((max(m.g-m.r,a.g-a.r)*255.+7.)/10.);let k=saturate((abs(a.g-m.g)*255.-5.)/30.);return vec4f(mix(a,m,.54*g*k),1.);}
`;

// ------------------------------------------------ the stream: drawn over the lit scene (Unreal material M_OtterRun)
export const WATER = FRAME + /* wgsl */`
@group(0)@binding(1) var depT:texture_depth_2d;@group(0)@binding(2) var old:texture_2d<f32>;@group(0)@binding(3) var rip:texture_2d<f32>;@group(0)@binding(4) var smp:sampler;
@group(0)@binding(7) var csmT:texture_depth_2d_array;@group(0)@binding(9) var cmp:sampler_comparison;@group(0)@binding(12) var skyT:texture_2d<f32>;@group(0)@binding(13) var lin:sampler;@group(0)@binding(14) var fogT:texture_3d<f32>;
struct Draw{lo:vec4f,ps:vec4f,uv:vec4f};@group(1)@binding(0) var<uniform> draw:Draw;@group(1)@binding(1) var simT:texture_2d<f32>;@group(1)@binding(2) var cl:sampler;
` + SHADOW + LIT + /* wgsl */`
struct Run{q:vec2f,u0:vec2f,u1:vec2f,m:f32,a:f32,b:f32,c:f32,d:f32};
fn run(p:vec2f,W:vec3f,T:f32,speed:f32,k:f32,sim:vec2f)->Run{var r:Run;let fl=vec2f(1.,-(W.r-.5)*2.)*speed+sim;
  r.q=p+vec2f(T*k,4.*sin(.034*p.x+T));r.u0=p+vec2f(89.*T,3.*sin(.052*p.x+T))+4.*fl;let v=p+vec2f(62.*T,2.*cos(.043*p.x+T))+3.*fl;r.u1=vec2f(.81*v.x+.586*v.y,-.586*v.x+.81*v.y);
  r.m=.49+.19*sin(.038*p.y+.015*p.x+T);let q=r.q;r.a=sin(q.x*.152+1.37*cos(q.y*.098)+sin(.04*q.x+.1*q.y));r.b=sin(q.x*.268+q.y*.17+.9*sin(q.y*.137+T*1.8));r.c=cos(q.x*.53-q.y*.27+1.55*r.a+.47*r.b);r.d=sin(q.x*.064+q.y*.035+1.2*r.b);return r;}
struct WV{@builtin(position) pos:vec4f,@location(0) rel:vec3f,@location(1) uv:vec2f,@location(2) col:vec3f};
@vertex fn vs(@location(0) p:vec4f,@location(2) uv:vec2f,@location(3) col:vec4f)->WV{
  var w=draw.lo.xyz+p.xyz*draw.ps.xyz;let W=col.rgb;let r=run(w.xy,W,F.time,.53+.39*(1.-W.g)+1.02*W.b,45.,vec2f(0.));w.z+=(.38+1.1*W.b)*(.72*r.d+.38*r.a)+W.b*1.4;
  var o:WV;o.rel=w-F.cam;o.pos=F.vpn*vec4f(o.rel,1.);o.pos=vec4f(o.pos.xy+F.jit*o.pos.w,o.pos.zw);o.uv=draw.uv.xy+uv*draw.uv.zw;o.col=W;return o;}
fn seen(p:vec3f)->vec3f{let q=F.vpn*vec4f(p,1.);return vec3f(q.xy/q.w*vec2f(.5,-.5)+.5,q.w);}
fn behind(uv:vec2f)->f32{return NEAR/max(textureLoad(depT,clamp(vec2i(uv*F.res),vec2i(0),vec2i(F.res)-1),0),1e-7);}
fn mirror(rel:vec3f,R:vec3f,rnd:f32)->vec4f{ // trees and banks reflected from the previous frame
  var t0=0.;var t=9.+8.*rnd;for(var i=0;i<20;i++){let q=seen(rel+R*t);if(q.z<NEAR||any(q.xy<vec2f(0.))||any(q.xy>vec2f(1.))){break;}
    let dz=q.z-behind(q.xy);if(dz>0.&&dz<20.+(t-t0)*1.6){var a=t0;var b=t;for(var k=0;k<5;k++){let m=(a+b)*.5;let s=seen(rel+R*m);if(s.z>behind(s.xy)){b=m;}else{a=m;}}
      let h=rel+R*b;let u=F.pvp*vec4f(h+F.cam-F.pcam,1.);let uv=u.xy/u.w*vec2f(.5,-.5)+.5;if(any(uv<vec2f(0.))||any(uv>vec2f(1.))){break;}
      let e=min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y));return vec4f(textureSampleLevel(old,lin,uv,0.).rgb,saturate(e*12.));}
    t0=t;t*=1.36;}return vec4f(0.);}
@fragment fn fs(v:WV)->@location(0) vec4f{
  let wp=v.rel+F.cam;let p=wp.xy;let W=v.col;let T=F.time;let Sim=textureSample(simT,cl,v.uv).rgb;let r=run(p,W,T,1.12+.42*(1.-W.g)+1.12*W.b,105.,(Sim.xy-.502)*vec2f(2.3,-2.3));
  let n=mix(textureSample(rip,smp,r.u0/141.).xy,textureSample(rip,smp,r.u1/141.).xy,r.m)*2.-1.;let fine=textureSample(rip,smp,r.q/58.).xy*2.-1.;let speed=1.12+.42*(1.-W.g)+1.12*W.b;
  let N=normalize(vec3f((n+.38*fine)*(.104+.32*W.b+.042*speed)+vec2f(.012*r.d,.012*r.a),1.));
  let st=vec2f(.014,.017);let crest=mix(textureSample(rip,smp,r.u0*st).r,textureSample(rip,smp,r.u1*st).r,r.m);let grain=textureSample(rip,smp,(r.q+vec2f(r.a,r.b)*4.)/29.).g;let strands=textureSample(rip,smp,vec2f(r.q.x/46.,r.q.y/39.)+vec2f(.017*r.a,.027*r.c)).r;
  let froth=ss_(.39,.76,crest+.52*(grain-.5)+.37*(strands-.5)+.055*r.b);
  let foam=saturate(ss_(.24,.89,W.b)*(.062+.52*froth)+Sim.b*(.075+.48*froth)*(.68+.55*strands)+.046*ss_(.64,.83,crest));
  let V=normalize(-v.rel);let al=saturate(.12+.37*W.g+.49*pow(saturate(1.-abs(V.z)),5.)+.94*foam);
  let base=mix(mix(vec3f(.029,.049,.032),vec3f(.012,.028,.024),W.g),vec3f(.56,.65,.63),foam);let rough=.085+.11*W.b+.35*foam;let f0=vec3f(.0208);
  let z=v.pos.w;let rnd=ign(v.pos.xy);let sv=sunShadow(v.rel,vec3f(0.,0.,1.),1./z,rnd,8);
  let nl=saturate(dot(N,F.sun));let h=normalize(F.sun+V);let nv=saturate(abs(dot(N,V))+1e-5);let a=max(rough*rough,.03);let vis=.5/(nl*(nv*(1.-a)+a)+nv*(nl*(1.-a)+a)+1e-5);
  var c=base*ambient(N)+F.sunc*sv*nl*(base/3.14159+(f0+(1.-f0)*pow(1.-saturate(dot(V,h)),5.))*dggx(a*a,saturate(dot(N,h)))*vis);
  var R=reflect(-V,N);R.z=abs(R.z)+.01;R=normalize(R);let gap=ss_(.35,.85,vn((p+R.xy*900.)/170.));let far=mix(sh(R)*F.tune.x,sky(R),gap*saturate(R.z*1.6));let m=mirror(v.rel,R,rnd);
  c+=mix(far,m.rgb,m.a)*envB(f0,rough,nv)+vec3f(.072,.084,.082)*foam;
  let f=textureSampleLevel(fogT,lin,vec3f(v.pos.xy/F.res,sqrt(saturate((1./z-4.)/F.misc.x))),0.);return vec4f(c*f.a+f.rgb,al);}
`;
