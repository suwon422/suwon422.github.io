// Unreal material graphs of the stream forest, written out as WGSL. Vertex wind is shared by the plants.
const bark = (B, tint) => ({ // no vertex colours on these meshes, so the root-collar blend of the original always resolves to bark
  tex: [`T_${B}_Diffuse`, `T_${B}_nor_dx`, `T_${B}_arm`], fns: '',
  body: `let p=in.wp/92.;var w=powv(abs(in.nrm),4.);w/=max(.001,w.x+w.y+w.z);let ux=vec2f(p.y,-p.z);let uy=vec2f(p.x,-p.z);
  o.base=(textureSample(t0,smp,ux).rgb*w.x+textureSample(t0,smp,uy).rgb*w.y+textureSample(t0,smp,p.xy).rgb*w.z)*vec3f(${tint});
  o.n=normalize(vec3f(1.42*((textureSample(t1,smp,ux).xy*w.x+textureSample(t1,smp,uy).xy*w.y+textureSample(t1,smp,p.xy).xy*w.z)*2.-1.),1.));
  o.rough=.14+.68*(textureSample(t2,smp,ux).g*w.x+textureSample(t2,smp,uy).g*w.y+textureSample(t2,smp,p.xy).g*w.z);`, ts: true });
const scan = n => ({ tex: [`T_${n}_Diffuse`, `T_${n}_nor_dx`, `T_${n}_arm`], fns: '', body: 'o.base=textureSample(t0,smp,in.uv).rgb*in.col.rgb;o.n=unpackN(textureSample(t1,smp,in.uv).xy);o.rough=textureSample(t2,smp,in.uv).g;', ts: true });
const gust = k => `let P=in.wp;let T=in.time;let ph=.009*P.x+.005*P.y+.002*P.z;let gust=sin(ph+1.93*T)+.51*sin(ph*2.1+3.07*T);let fl=sin(.137*P.x+.08*P.z+6.2*T+.44*gust);return vec3f(gust+.18*fl,.48*gust+.2*cos(ph+T*3.7),.24*fl)*${k};`;
const grass = (n, k) => ({
  tex: [`T_${n}_diff`, `T_${n}_alpha`, `T_${n}_nor_gl`], fns: '', mask: 'return textureSample(t1,smp,in.uv).r;', clip: .3333, wpo: gust(k), ts: true, foliage: true,
  body: `let A=textureSample(t0,smp,in.uv).rgb;let V=in.rnd;let l=dot(A,vec3f(.27,.61,.12));o.base=mix(A,vec3f(l),.54)*mix(vec3f(1.13,.91,.54),vec3f(.86,.82,.58),V)*(.63+.43*V);
  let n=unpackN(textureSample(t2,smp,in.uv).xy);o.n=normalize(vec3f(n.x,-n.y,1.22*n.z));o.rough=.56;o.spec=.19;o.sss=A*vec3f(.73,.58,.25);` });
const HEM = `fn hem(U:vec2f,b:f32)->vec4f{let x=U.x;let y=abs(2.*U.y-1.);let row=(x-y*(.19+.035*sin(11.*x+b*9.)))*(13.+floor(b*6.))+.36*step(.5,U.y);
  let seed=fract(sin(floor(row)*81.7+floor(b*50.))*491.7);let span=(.66+.32*seed)*ss(-.08,.15,x)*(1.-.77*ss(.62,1.,x));return vec4f(y,row,seed,span);}`;

export default {
  M_trunk_a: bark('japanese_hackberry_bark', '.67,.65,.55'), M_trunk_b: bark('metasequoia_bark', '1.25,.88,.66'), M_trunk_c: bark('pine_bark', '.62,.47,.35'),
  M_dead_tree_trunk: scan('dead_tree_trunk'), M_dry_branches: scan('dry_branches_medium_01'), M_pine_roots: scan('pine_roots_a'),
  M_Lichen: { tex: ['T_jolcham_oak_bark_01_Diffuse', 'T_mossy_rock_Diffuse', 'T_jolcham_oak_bark_01_nor_dx'], fns: '', ts: true,
    body: `let P=in.wp;let N=in.nrm;let q=P/114.;var w=powv(abs(N),3.);w/=max(w.x+w.y+w.z,.001);let b=textureSample(t0,smp,q.xy).rgb*w.z+textureSample(t0,smp,q.yz).rgb*w.x+textureSample(t0,smp,q.xz).rgb*w.y;let m=textureSample(t1,smp,q.xy+q.z*.38).rgb;
    let a=ss(.41,.87,(N.z*.52+.38+sin(q.y*6.+q.x*8.+q.z*2.)*.19+2.3*(m.g-m.r)-b.r)*saturate((395.-P.z+.027*P.x)/166.));o.base=mix(b*vec3f(.65,.45,.29),m*vec3f(.32,.46,.089),a);o.n=unpackN(textureSample(t2,smp,in.uv).xy);o.rough=.53;` },
  M_Leaves: { tex: [], fns: '', foliage: true, wpo: gust(5.2), body: 'o.base=in.col.rgb;o.sss=vec3f(.145,.244,.052);' },
  M_Foliar: { tex: ['T_periwinkle_plant_Diffuse', 'T_periwinkle_plant_Alpha', 'T_periwinkle_plant_nor_dx'], fns: '', mask: 'return textureSample(t1,smp,in.uv).r;', clip: .44, ts: true, foliage: true,
    wpo: 'let P=in.wp;let T=in.time;let V=in.col;let p=P.x*.009+P.y*.005+P.z*.002;let g=sin(p+1.93*T)+.42*sin(2.*p+T*3.1);let f=sin(6.4*T+P.z*.12+P.y*.08);return vec3f(3.1*g+.65*f,1.51*g+.39*f,.85*f)*(V.r*.71+V.g*.29);',
    body: 'let C=textureSample(t0,smp,in.uv).rgb;let V=in.col;o.base=mix(C*vec3f(.68,.83,.68),dot(C,vec3f(.31,.57,.12))*vec3f(.67,.93,.46),.45)*(.73+.52*V.b)*(.72+.34*V.r);o.n=unpackN(textureSample(t2,smp,in.uv).xy);o.rough=.57;o.sss=C*vec3f(.81,1.14,.73)*(.56+.37*V.b);' },
  M_Hemlock: { tex: [], fns: HEM, clip: .38, foliage: true,
    mask: 'let h=hem(in.uv,in.col.b);let ridge=abs(fract(h.y)-.5);let stem=1.-ss(.02,.072,h.x);let taper=saturate(1.-h.x/max(.01,h.w));let shape=step(ridge,.08+.27*sqrt(taper))*step(h.x,h.w)*step(0.,h.y);return max(stem,mix(shape,step(h.x,h.w*.75),ss(.17,.65,fwidth(h.y))));',
    wpo: 'let P=in.wp;let T=in.time;let p=P.x*.009+P.y*.005+P.z*.002;let g=sin(p+1.93*T)+.45*sin(2.*p+3.*T);return in.col.r*vec3f(2.1*g,.94*g,.52*sin(5.*T+P.y*.11));',
    body: 'let b=in.col.b;let h=hem(in.uv,b);let ridge=abs(fract(h.y)-.5);let stem=1.-ss(.02,.072,h.x);let green=mix(vec3f(.022,.047,.014),vec3f(.116,.166,.056),b)*(.64+.48*h.z+.35*h.x)*(.79+.22*in.uv.x);o.base=mix(green*(1.-.48*ridge),vec3f(.08,.047,.019),stem);o.rough=.66;o.sss=vec3f(.11,.19,.045)*(.42+.52*b);' },
  M_Grass: grass('grass_medium_01', 1.6), M_Shrub: grass('shrub_02', 1.9),
  M_Sedge: { tex: [], fns: '', foliage: true, wpo: gust('3.8*in.col.g'), body: 'let W=in.col;let V=in.rnd;o.base=mix(vec3f(.061,.073,.029),vec3f(.24,.18,.073),ss(.46,.98,W.r*.7+V*.3))*(.22+W.g*1.02)*(.68+.53*W.b)*(.79+.45*V);o.rough=.69;o.sss=vec3f(.148,.129,.044)*W.g;' },
  M_Meadow: { tex: [], fns: '', foliage: true, wpo: 'let P=in.wp;let T=in.time;let r=in.col.r;let p=P.x*.013+P.y*.008;return r*r*vec3f(1.7*sin(p+T*1.93)+.56*sin(4.*T+P.z*.12),.75*cos(p+T*2.),.18*sin(5.*T+p));',
    body: 'let V=in.col;o.base=mix(vec3f(.038,.062,.028),vec3f(.203,.167,.061),V.b)*(.37+.8*V.r)*(.61+.56*V.g);o.rough=.73;o.sss=vec3f(.21,.23,.08)*(.22+.72*V.r);' },
  M_WetGranite: { tex: ['T_boulder_01_Diffuse', 'T_mossy_rock_Diffuse', 'T_boulder_01_nor_dx'], fns: `fn tri(t:texture_2d<f32>,p:vec3f,w:vec3f)->vec3f{return textureSample(t,smp,p.yz).rgb*w.x+textureSample(t,smp,p.xz).rgb*w.y+textureSample(t,smp,p.xy).rgb*w.z;}`, wn: true,
    body: `let P=in.wp;let N=in.nrm;let V=in.rnd;let h=P.z;let wet=1.-ss(3.,26.,h+3.*sin(P.y*.2));var w=powv(mix(abs(N),abs(normalize(cross(dpdx(P),dpdy(P))+vec3f(1e-9))),.16),3.);w/=max(.001,w.x+w.y+w.z);
    let m=tri(t1,P/98.,w);let q=.25*sin(P.x*.04+P.y*.02)+.21*cos(P.y*.055-P.z*.017);let cov=ss(.58,1.04,N.z*.76+q+2.7*(m.g-m.r)+.12*V)*ss(12.,45.,h);
    let rock=tri(t0,P/112.,w);let chip=tri(t0,P/26.+vec3f(.35,.73,.21),w);o.base=clamp(.64+chip*3.1,vec3f(.66),vec3f(1.46))*mix(rock*vec3f(.62,.54,.43)*(.83+.28*V)*(1.-.52*wet),m*vec3f(.65,.72,.32),cov*.9);
    let p=P/43.;let x=textureSample(t2,smp,p.yz).xy*2.-1.;let y=textureSample(t2,smp,p.xz).xy*2.-1.;let z=textureSample(t2,smp,p.xy).xy*2.-1.;o.n=N+.88*(vec3f(0.,x)*w.x+vec3f(y.x,0.,y.y)*w.y+vec3f(z,0.)*w.z);o.rough=mix(.32,.79,ss(5.,24.,h));` },
  M_RainTrail: { tex: ['T_mud_forest_Diffuse', 'T_ganges_river_pebbles_Diffuse', 'T_mud_forest_nor_dx', 'T_ganges_river_pebbles_nor_dx'], fns: '', ts: true,
    body: `let P=in.wp;let W=in.col;let wob=.041*sin(P.yx*.027+sin(P.xy*.017));let ua=vec2f(.84*P.x+.54*P.y,.84*P.y-.54*P.x)/98.+wob;let ub=vec2f(-.39*P.x+.92*P.y,.92*P.x+.39*P.y)/163.+.31+wob;let ul=P.xy/39.+wob;let us=P.xy/146.+wob;
    let k=ss(-1.12,1.12,sin(P.x*.023+P.y*.014)+.62*sin(P.y*.047-P.x*.016)+.42*sin(P.x*.059+P.y*.031));let D=1.-ss(-3.,23.,P.z);let gr=1.-ss(-6.,17.,P.z);
    var g=mix(textureSample(t0,smp,ua).rgb,textureSample(t0,smp,ub).rgb,k);let grey=dot(g,vec3f(.3,.57,.13));g*=min(1.,.128/max(.001,grey));
    let soil=mix(g,min(grey,.128)*vec3f(1.18,.94,.7),.76)*(.83+.37*min(.32,textureSample(t0,smp,ul).r))*(.98-.26*W.r)*(.89+.14*W.b)*(1.-.48*D);o.base=mix(soil,textureSample(t1,smp,us).rgb*vec3f(.46,.37,.235),gr);
    let n=mix(unpackN(textureSample(t2,smp,ua).xy).xy,unpackN(textureSample(t2,smp,ub).xy).xy,k)+.49*unpackN(textureSample(t2,smp,ul).xy).xy;o.n=normalize(mix(vec3f(n,1.),unpackN(textureSample(t3,smp,us).xy),gr));o.rough=mix(.84-.08*W.b,.24,D);` },
};
