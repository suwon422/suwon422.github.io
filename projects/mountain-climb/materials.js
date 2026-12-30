// Surfaces of the trail: WGSL of material.py and make.py of the Unreal version. Projected from world position, so nothing stretches.
const FN = `
fn hs(i:vec2f)->f32{return fract(sin(dot(i,vec2f(127.1,311.7)))*43758.5453);}
fn ns(p:vec2f)->f32{let i=floor(p);var f=p-i;f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2f(1.,0.)),f.x),mix(hs(i+vec2f(0.,1.)),hs(i+1.),f.x),f.y);}
fn cloud(p:vec2f)->f32{return .55*ns(p)+.28*ns(p*2.13+7.1)+.17*ns(p*4.37+3.7);}
fn lum(c:vec3f)->f32{return dot(c,vec3f(.3,.59,.11));}
fn tri(t:texture_2d<f32>,p:vec3f,w:vec3f,s:f32)->vec3f{return textureSample(t,smp,p.yz*s).rgb*w.x+textureSample(t,smp,p.xz*s+.37).rgb*w.y+textureSample(t,smp,p.xy*s+.71).rgb*w.z;}
fn nrm(t:texture_2d<f32>,u:vec2f)->vec2f{return textureSample(t,smp,u).xy*2.-1.;}
fn trin(t:texture_2d<f32>,p:vec3f,w:vec3f,s:f32)->vec3f{let y=nrm(t,p.xz*s+.37);return w.x*vec3f(0.,nrm(t,p.yz*s))+w.y*vec3f(y.x,0.,y.y)+w.z*vec3f(nrm(t,p.xy*s+.71),0.);}
fn mossy(t:texture_2d<f32>,p:vec3f,w:vec3f)->vec4f{let m=mix(tri(t,p,w,.95),tri(t,p,w,2.9),.5);let l=lum(m);return vec4f(mix(m,l*vec3f(.62,1.10,.36),.6)*ss(-.02,.22,l),l);}
fn mh(a:texture_2d<f32>,b:texture_2d<f32>,nu:vec2f,fu:vec2f,o:vec2f,l:f32,k:f32)->f32{return mix(textureSampleLevel(b,smp,fu+o*5.5/281.6,max(l-2.4,0.)).r*.18,textureSampleLevel(a,smp,nu+o/51.2,l).r,k);}
`;
// what the tyres left here (dirt.js) and how close tyres and belly are; the same sums as COMMON in material.py
const marks = (a, b) => `
let mq=vec2f(p.x,-p.y);let nu=mq/51.2;let fu=(mq+140.8)/281.6;let mpx=51.2/f32(textureDimensions(t${a}).x);let mb=1.-ss(17.,21.,max(abs(mq.x-view.car[8].x*.01),abs(mq.y+view.car[8].y*.01)));let mo=max(length(in.wp-view.cam)*1e-6,mpx);let ml=log2(mo/mpx);
let face=saturate(n.z*2.2-.7);let mk=mix(vec3f(.5,0.,0.),mix(textureSample(t${b},smp,fu).rgb,textureSample(t${a},smp,nu).rgb,mb),face);let ex=vec2f(mo,0.);let ey=vec2f(0.,mo);
let mg=vec2f(mh(t${a},t${b},nu,fu,ex,ml,mb)-mh(t${a},t${b},nu,fu,-ex,ml,mb),mh(t${a},t${b},nu,fu,ey,ml,mb)-mh(t${a},t${b},nu,fu,-ey,ml,mb))*.12/(2.*mo)*face;let mbump=vec3f(-mg.x,mg.y,0.);
var kn=1.;var kw=1.;for(var i=0;i<4;i++){let q=(in.wp-view.car[i].xyz)*.01;let A=view.car[i+4].xyz;let e=dot(q,A);let d=length(max(vec2f(abs(e)-.24,length(q-e*A)-.66),vec2f(0.)));kn*=1.-.72*exp(-d/.045);kw*=1.-.62*exp(-d/.24);}
{let q=(in.wp-view.car[8].xyz)*.01;let l=vec3f(dot(q,view.car[9].xyz),dot(q,view.car[10].xyz),dot(q,view.car[11].xyz));let e=max(abs(l.xy+vec2f(.05,0.))-vec2f(1.6,.75),vec2f(0.));kw*=1.-.60*exp(-dot(e,e)/.20)*ss(0.,.3,-l.z)*exp(-max(-l.z-.9,0.)/.8);}`;
const TOP = 'let p=in.wp*.01;let n=in.nrm;var w=pow(abs(n),vec3f(5.));w/=w.x+w.y+w.z;';
const pair = (...k) => k.flatMap(n => ['T_' + n, 'T_' + n + '_N']);
const GROUND = TOP + marks(9, 10) + `
let bare=in.col.x;let litter=in.col.y;let green=in.col.z;let rut=in.col.w;let clay=in.uv.x;let rocky=in.uv.y;
let a=p.xy;let r=vec2f(.8*p.x-.6*p.y,.6*p.x+.8*p.y);let big=cloud(a/3.7);let mid=cloud(r/.9);
let S1=textureSample(t0,smp,a/2.3).rgb;let S2=textureSample(t0,smp,r/5.1).rgb;let soil=mix(S1,S2,.4)*vec3f(.90,.95,1.)*mix(.36,.88,saturate(big*.7+mid*.5-.1));
let L1=textureSample(t2,smp,a/1.35).rgb;let L2=textureSample(t4,smp,r/1.5).rgb;let dry=ss(.42,.60,cloud(r/2.6)+.15*(mid-.5));
var leaf=mix(L1,L2,dry);let ll=lum(leaf);leaf=mix(leaf,ll*vec3f(1.16,.98,.80),.5)*vec3f(.92,.94,1.)*mix(.40,.74,big);
let cover=ss(-.10,.10,litter*1.22+(mid-.5)*.75+(big-.5)*.75+(cloud(r/.23)-.5)*.35-.85*(1.-saturate(ll*5.5)));var col=mix(soil,leaf,cover);
let slope=mix(nrm(t1,a/2.3)*1.1,mix(nrm(t3,a/1.35),nrm(t5,r/1.5),dry),cover);
let M1=textureSample(t8,smp,a/1.1).rgb;let gm=ss(.45,.72,green*(.45+.9*mid)+.12*(big-.5))*(1.-rut);col=mix(col,mix(M1,lum(M1)*vec3f(.64,1.08,.38),.6)*mix(.32,.70,mid),gm*.85);
let K=tri(t6,p,w,.62);let K2=tri(t6,p,w,1.9);let kl=lum(K)*.7+lum(K2)*.3;var red=mix(K,K2,.35);red=mix(red,kl*vec3f(1.22,.98,.80),.62)*mix(.55,1.02,saturate(big*.6+mid*.55-.08));
let km=ss(.35,.65,clay+.35*(mid-.5)-.25*cover*(1.-saturate(1.6*(1.-n.z))));var bump=vec3f(slope*.75,0.)*(1.-km)+trin(t7,p,w,.62)*km;col=mix(col,red,km);
col=mix(col,lum(K2)*vec3f(.62,.52,.42),ss(.45,.9,rocky+.3*(mid-.5))*(1.-cover)*(1.-km)*.55);
let pack=rut*(1.-km*.5)*ss(.25,.6,big*.5+mid*.5+.12);col*=mix(1.,.62,pack);bump*=mix(1.,.6,pack);col*=mix(.84,1.12,cloud(a/9.));
let damp=ss(.42,.72,cloud(a/2.9+11.3)*.7+mid*.3)*mix(1.,.7,cover);col*=mix(1.,.70,damp);bump*=mix(1.,.8,damp*(1.-cover));
// tyre tracks: leaves pressed under, damp soil out, dark and smooth where it is packed, crumbs beside it
let mark=saturate(mk.y*1.6);let low=saturate((.5-mk.x)*4.);let high=saturate((mk.x-.52)*5.);let torn=mix(S1,S2,.35)*vec3f(.86,.80,.74)*mix(.24,.40,mid);col=mix(col,torn,mark*.92)*(1.-.45*low)*(1.-.25*mk.z)*(1.+.35*high*mark);bump=bump*(1.-.65*mk.z*mark)+mbump*2.1;
o.n=n+bump;o.rough=saturate(mix(mix(mix(.80,.68,cover),.48,pack*.75)-.26*damp+.06*(mid-.5),mix(.74,.40,mk.z),mark));o.ao=mix(.72,1.,saturate(lum(col)*7.+mark))*(1.-.45*low)*kw*kn;col*=mix(1.,kn,.8);o.spec=.35;o.base=mix(vec3f(lum(col)),col,.90);`;
const rock = stone => { const [A, B] = stone ? ['.9', '2.7'] : ['.34', '1.3']; return TOP + marks(6, 7) + (stone ? 'let wear=0.;let moss=ss(.45,.9,n.z)*.45*step(.45,in.rnd);let rise=.3;let tone=in.rnd;' : 'let wear=in.col.x;let moss=in.col.y;let rise=in.col.z-.3;let tone=in.col.w;') + `
let c1=tri(t0,p,w,${A});let c2=tri(t0,p,w,${B});let c3=tri(t2,p,w,.42);let l1=lum(c1);let l2=lum(c2);let big=cloud(p.xy/1.3+p.z*.8+tone*9.);let mid=cloud(p.xy/.31+p.z*2.6);
var col=mix(vec3f(.028,.027,.024),vec3f(.205,.192,.168),ss(.10,.75,l1*.75+l2*.35+.16*(big-.5)))*mix(.80,1.18,tone);col=mix(col,col*c1/max(l1,.02),.45);
let lm=ss(.17,.27,c3.g-c3.b*.6+.05*(big-.5))*ss(.40,.62,big+.1*(mid-.5))*(1.-wear);col=mix(col,mix(vec3f(.16,.18,.13),vec3f(.29,.30,.24),mid),lm*.55);
let drip=ss(.52,.75,cloud(vec2f(dot(p.xy,vec2f(.8,.6))*3.1,p.z*.35)))*saturate(1.2-abs(n.z)*1.7);col*=mix(1.,.58,drip);
var bump=trin(t1,p,w,${A})*1.15+trin(t1,p,w,${B})*.7+trin(t3,p,w,.42)*.6;
let m=mossy(t4,p,w);let ms=ss(.56,.70,moss+.50*(mid-.5)+.55*(big-.5)+1.6*(m.w-.12)-.10*l2);col=mix(col,m.rgb*mix(.24,.64,mid*.6+big*.4),ms*.92);bump=mix(bump,bump*.35+trin(t5,p,w,.95)+trin(t5,p,w,2.9)*.9,ms);
let wr=ss(.25,.8,wear+.3*(l1-.35));col=mix(col,vec3f(.24,.215,.185)*mix(.6,1.2,l2),wr*.6);col=mix(col,vec3f(.075,.058,.045),ss(.35,.9,wear)*ss(.48,.72,cloud(p.xy/.42+3.))*.62);
let foot=1.-ss(0.,.30,rise+.16*(mid-.5)+.10*(big-.5));col=mix(col,vec3f(.062,.043,.030),foot*.85);bump*=1.-.4*foot;
let wet=ss(.40,.66,big*.75+.25*mid)*(1.-ms*.8)*(1.-.6*wr);col*=mix(1.,.66,wet);bump*=mix(1.,.75,wet);
let mud=saturate(mk.y*1.5)*ss(.25,.6,mid*.6+l2*.9+mk.y*.35);col=mix(col,vec3f(.060,.043,.030)*mix(.7,1.25,l2),mud*.72);bump=bump*(1.-.35*mud)+mbump*.22;
o.n=n+bump;o.rough=saturate(mix(mix(mix(.70,.80,ms),.62,wr)-.18*drip-.27*wet,.58,mud));o.ao=mix(.7,1.,saturate(l1*2.2))*kw*kn;col*=mix(1.,kn,.8);o.spec=.35;o.base=mix(vec3f(lum(col)),col,1.+.06*ms);`; };
const WOOD = TOP + marks(4, 5) + `
let thick=in.col.y;let rise=in.col.z-.3;let big=cloud(p.xy/.8+p.z);let mid=cloud(p.xy/.17+p.z*4.);let isLog=ss(.155,.175,thick);let b1=tri(t0,p,w,1.7);let l=lum(b1);
var col=mix(b1,mix(vec3f(.085,.062,.044),vec3f(.33,.25,.175),ss(.04,.34,l+.1*(mid-.5))),mix(.80,.35,isLog));var bump=trin(t1,p,w,1.7)*mix(.65,1.1,isLog);
let m=mossy(t2,p,w);let ms=ss(.44,.70,(n.z*.5+.32)*mix(.62,1.02,isLog)+.5*(big-.5)+.2*(mid-.5));col=mix(col,m.rgb*mix(.38,.92,mid),ms*.90);bump=mix(bump,trin(t3,p,w,.95)+trin(t3,p,w,2.9)*.8,ms);
let foot=1.-ss(0.,.055,rise+.04*(mid-.5));col=mix(col,vec3f(.055,.038,.027),foot*.75);col=mix(col,vec3f(.058,.041,.029),saturate(mk.y*1.4)*.6);col*=mix(1.,kn,.8);o.n=n+bump;o.rough=mix(.68,.80,ms);o.ao=mix(.6,1.,saturate(l*4.))*kw*kn;o.spec=.35;o.base=col;`;
const bark = k => ({ tex: pair('Fir_' + k), fns: '', ts: true, body: 'let c=textureSample(t0,smp,in.uv).rgb;let l=dot(c,vec3f(.3,.59,.11));o.base=mix(c,l*vec3f(1.06,1.,.92),.30)*mix(.78,1.12,in.rnd);o.n=unpackN(textureSample(t1,smp,in.uv).xy);o.rough=.74;o.spec=.3;' });
const dead = (k, clip) => ({ tex: [`T_LeafSet0${k}_alpha`, `T_LeafSet0${k}_Diffuse`], fns: '', foliage: true, ts: true, mask: 'return textureSample(t0,smp,in.uv).x;', clip,
  body: 'let R=in.rnd;let l=dot(textureSample(t1,smp,in.uv).rgb,vec3f(.3,.59,.11));var t=mix(vec3f(.20,.105,.050),vec3f(.40,.27,.15),R);t=mix(t,vec3f(.34,.27,.07),step(.86,fract(R*7.3)));o.base=t*mix(.32,1.,saturate(l*3.2));o.sss=o.base*.35;o.rough=.62;o.spec=.2;' });
const sheet = (k, tint = '') => ({ tex: [`T_Sheet${k}`, `T_Sheet${k}_M`, `T_Sheet${k}_N`], fns: '', ts: true, moving: true, body: `let m=textureSample(t1,smp,in.uv);o.base=textureSample(t0,smp,in.uv).rgb${tint};o.ao=max(m.r,.4);o.rough=m.g;o.metal=m.b;o.n=unpackN(textureSample(t2,smp,in.uv).xy);` });
const list = {
  M_Ground: { tex: pair('Mud', 'Leaf', 'Dry', 'Clay').concat('T_Moss', 'T_Near', 'T_Far'), fns: FN, body: GROUND, wn: true },
  M_Rock: { tex: pair('Rock', 'Lich', 'Moss').concat('T_Near', 'T_Far'), fns: FN, body: rock(false), wn: true }, M_Stone: { tex: pair('Rock', 'Lich', 'Moss').concat('T_Near', 'T_Far'), fns: FN, body: rock(true), wn: true },
  M_Wood: { tex: pair('Fir_trunk_a', 'Moss').concat('T_Near', 'T_Far'), fns: FN, body: WOOD, wn: true }, M_Branch: bark('bark'), M_TrunkA: bark('trunk_a'), M_TrunkB: bark('trunk_b'), M_Dead30: dead('30', .4), M_Dead12: dead('12', .4),
  // twigs are ribbons along the stems; the needles are cut out here. uv = needle number along the stem, -1..1 across
  M_Needle: { tex: [], foliage: true, wn: true, clip: .5, fns: 'fn row(u:vec2f)->vec2f{let r=u.x*.6-abs(u.y)*3.4+.43*step(0.,u.y);let f=fwidth(r);let k=exp2(max(0.,ceil(log2(f*1.7))));return vec2f(r/k,k);}',
    mask: 'let a=abs(in.uv.y);let q=row(in.uv);let h=fract(sin(floor(q.x)*81.7+step(0.,in.uv.y)*17.)*491.7);return max(step(a,.03*min(q.y,2.)),step(abs(fract(q.x)-.5),(.27-.20*a*a)*(1.+.12*min(q.y,4.)))*step(a,.5+.5*h));', // coarser needles where they would be thinner than a pixel
    wpo: 'let P=in.wp;let T=in.time;let g=sin(P.x*.009+P.y*.005+1.93*T)+.45*sin(P.x*.018+P.y*.01+3.*T);return vec3f(1.6*g,.8*g,.4*sin(5.*T+P.y*.05))*smoothstep(0.,300.,in.lp.z);',
    body: 'let R=in.rnd;let a=abs(in.uv.y);let q=row(in.uv);let h=fract(sin(floor(q.x)*37.1+in.col.z*90.)*271.3);let c=mix(vec3f(.115,.150,.045),vec3f(.170,.196,.072),h)*(.72+.42*a);let l=dot(c,vec3f(.3,.59,.11));let g=mix(c,l*mix(vec3f(.72,1.18,.42),vec3f(1.,1.16,.40),R),.45)*mix(.85,1.25,R)*(.8+.4*in.col.z);let st=1.-ss(.03,.08,a);o.base=mix(g,vec3f(.07,.045,.025),st);o.sss=l*vec3f(1.25,1.75,.38)*mix(.9,1.5,R)*(1.-st);o.n=in.nrm;o.rough=.55;o.spec=.3;o.ao=.55+.45*a;' },
  M_Spring: { tex: [], fns: '', moving: true, body: 'o.base=vec3f(.074,.075,.074);o.rough=.36;o.metal=.9;' },
};
for (let k = 1; k < 5; k++) { list['M_Sheet' + k] = sheet(k); list['M_Driver' + k] = sheet(k, '*vec3f(2.5,2.4,2.2)+vec3f(.13,.125,.11)'); }
export default list;
