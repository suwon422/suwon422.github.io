// GLSL of the desert. The surface, the dust and the sheets of dirt are those of ../../source/scripts/desert.py, written for WebGL2.
// X forward, Y left, Z up, metres; everything is relative to the eye. All colours stay linear until POST.
export const LT = 512, LEVELS = 7, CELL = .125, SUN = [-.5884, -.5242, .6157];
export const HEAD = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2DArray; precision highp sampler2DArrayShadow; precision highp sampler2D;\n';
export const COMMON = `
const vec3 SUN = vec3(${SUN}), SUNC = vec3(1.53, 1.45, 1.35), AMB = vec3(.085, .118, .165), LOW = vec3(.100, .056, .034), BACK = vec3(.36, .205, .13), AIR = vec3(.060, .084, .120);   // a white card in the sun, under the sky, above the ground (LOW, AIR: for things in the air, as in ALabMode::Light; BACK: for the car and plants, close to sunlit soil)
uniform mat4 cascade[3]; uniform sampler2DArrayShadow shadowMap; uniform vec3 texel;
vec3 sky(vec3 d) {
  float z = max(d.z, 0.), s = max(dot(d, SUN), 0.);
  vec3 c = mix(vec3(.115, .195, .240), vec3(.016, .056, .135), 1. - exp(-z * 6.));
  return c + vec3(1., .85, .65) * (.05 * pow(s, 10.) + .15 * pow(s, 120.));
}
vec3 around(vec3 d, float r) { return mix(vec3(.36, .21, .135), mix(sky(d), vec3(.07, .15, .25), r), smoothstep(-.12 - r, .12 + r, d.z)); }
float tap(vec3 p, int c, float w) { float s = 0.; for (int y = -1; y < 2; ++y) for (int x = -1; x < 2; ++x) s += texture(shadowMap, vec4(p.xy + vec2(x, y) * texel.x * w, float(c), p.z)); return s / 9.; }
float shade(vec3 rel, vec3 n) {                                                  // map 0 holds the car alone, 1 and 2 hold the land and the plants without it: no map may hide what another one shows, or its square is seen moving with the car
  vec3 q = (cascade[0] * vec4(rel + n * .01, 1.)).xyz, a = abs(q - .5); float own = max(a.x, a.y) < .49 ? tap(vec3(q.xy, clamp(q.z, 0., .9999)), 0, 1.4) : 1., one = 1., far = 1.;
  q = (cascade[1] * vec4(rel + n * .05, 1.)).xyz; float k = smoothstep(.22, .48, length(q.xy - .5)); if (k < 1.) one = tap(q, 1, 1.);
  if (k > 0.) { q = (cascade[2] * vec4(rel + n * .25, 1.)).xyz; float e = length(q.xy - .5); if (e < .49) far = mix(tap(q, 2, 1.), 1., smoothstep(.34, .49, e)); }
  return min(own, mix(one, far, k));
}
vec3 light(vec3 rel, vec3 n, vec3 base, float metal, float rough, float f, float ao, float lit) {
  vec3 v = -normalize(rel), h = normalize(v + SUN), F0 = mix(vec3(f), base, metal), dif = base * (1. - metal);
  float nl = max(dot(n, SUN), 0.), nv = max(dot(n, v), 1e-3), nh = max(dot(n, h), 0.), a = max(rough * rough, .02), a2 = a * a, t = nh * nh * (a2 - 1.) + 1.;
  float D = a2 / (3.14159 * t * t), G = .5 / max(mix(2. * nl * nv, nl + nv, a), 1e-3); vec3 F = F0 + (1. - F0) * pow(1. - max(dot(v, h), 0.), 5.);
  vec3 c = nl > 0. ? SUNC * nl * lit * (dif + min(D * G, 40.) * F) : vec3(0.);
  vec3 up = mix(BACK, AMB, .5 + .5 * n.z); vec4 r = rough * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04); vec2 ab = vec2(-1.04, 1.04) * (min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y) + r.zw;
  return c + ao * (dif * up + (F0 * ab.x + ab.y) * around(reflect(-v, n), rough));
}
vec3 haze(vec3 c, vec3 rel) { float d = length(rel); return mix(c, vec3(.150, .200, .240), .75 * (1. - exp(-d * .00035))); }
`;

// ---------------------------------------------------------------- ground
export const GROUND_VS = HEAD + `
layout(location = 0) in ivec4 at;                                                // lattice i, j, level, on the seam to the next ring
uniform highp sampler2DArray height; uniform sampler2D near, mid; uniform ivec2 base; uniform vec2 scale, home, car; uniform vec3 shift; uniform mat4 view, proj;
out vec2 q; out vec3 rel;
void main() {
  int L = at.z + at.w; ivec2 cell = (at.xy << at.z) + base; vec2 h = texelFetch(height, ivec3((cell >> L) & ${LT - 1}, L), 0).rg;
  q = vec2(at.xy << at.z) * ${CELL}; vec2 p = q + home; float e = length(p - car), by = smoothstep(21.5, 8., e), skin = mix(textureLod(mid, p / 204.8, float(L) + 1.).r, .5, smoothstep(70., 92., e));
  if (by > 0.) skin = mix(skin, textureLod(near, p / 51.2, 2.).r, by);
  rel = vec3(q, dot(h, scale) + (skin - .5) * .12 + .02) + shift; gl_Position = proj * view * vec4(rel, 1.);
}`;
export const GROUND_FS = HEAD + COMMON + `
in vec2 q; in vec3 rel; out vec4 o;
uniform sampler2DArray grad, cavity, masks; uniform sampler2D near, mid, land, grains, sandC, gravC, trailC, rockC;                             // grains: the heights of sand, gravel and stones, one channel each
uniform vec2 scale, home, car; uniform float eyeZ, landOn; uniform vec4 under;                                                                   // under: where the car stands, relative to the eye, and its heading
uniform int steps, rays;
float H(vec2 c) { vec3 k = fract(vec3(c.xyx) * .1031); k += dot(k, k.yzx + 33.33); return fract((k.x + k.y) * k.z); }                   // noise that never repeats
float V(vec2 x) { vec2 i = floor(x), f = x - i; f = f * f * (3. - 2. * f); return mix(mix(H(i), H(i + vec2(1, 0)), f.x), mix(H(i + vec2(0, 1)), H(i + 1.), f.x), f.y) * 2. - 1.; }
float F(vec2 x) { return (V(x) + .5 * V(x.yx * 2.13 + 17.3) + .25 * V(x * 4.31 + 5.1)) / 1.2; }
#define sat(x) clamp(x, 0., 1.)
void main() {
  vec2 p = q + home, dx = dFdx(q), dy = dFdy(q); float fp = max(length(dx), length(dy)), fg = sqrt(max(length(dx) * length(dy), 1e-10)), far = length(p - car);
  float lod = clamp(max(log2(max(fp, 1e-4) / ${CELL}), log2(max(far, 1e-3) / 14.)), 0., ${LEVELS - 1}.), l0 = floor(lod), lk = lod - l0, l1 = min(l0 + 1., ${LEVELS - 1}.);
  vec3 u0 = vec3((p / ${CELL} / exp2(l0) + .5) / ${LT}., l0), u1 = vec3((p / ${CELL} / exp2(l1) + .5) / ${LT}., l1);
  vec4 gd = mix(textureLod(grad, u0, 0.), textureLod(grad, u1, 0.), lk); vec2 mk = mix(textureLod(masks, u0, 0.), textureLod(masks, u1, 0.), lk).rg;
  float cav = dot(mix(textureLod(cavity, u0, 0.).rg, textureLod(cavity, u1, 0.).rg, lk), scale), h0 = rel.z + eyeZ, soft = lod;
  if (landOn > 0.) {                                                             // the hills far away: slopes of the whole map at half a metre, finer than what the rings hold out there
    float need = max(log2(max(fp, 1e-4) / .5), 0.), w = landOn * smoothstep(1.7, 2.3, log2(max(far, 1e-3) / 24.)); vec4 g = textureLod(land, (p + .25) / 512., need); gd = mix(gd, vec4(g.xy, 0., 0.), w); mk.r = mix(mk.r, g.z, w); cav = mix(cav, g.w, w); soft = mix(lod, need, w);
  }
  vec3 n = normalize(vec3(-(gd.x * scale.x + gd.z * scale.y), -(gd.y * scale.x + gd.w * scale.y), 1.)); float steep = smoothstep(.84, .66, n.z), rock = max(mk.r, steep) * (1. - mk.g), road = mk.g;
  // marks
  float ec = length(p - car), by = smoothstep(21.5, 8., ec), on = smoothstep(92., 70., ec); vec2 nv = p / 51.2, fv = p / 204.8;
  vec3 T = mix(vec3(.5, 0., 0.), texture(mid, fv).rgb, on), Tr = mix(T, texture(near, nv).rgb, by); float mark = (Tr.r - .5) * .12, fresh = Tr.g, tight = Tr.b;
  float k = .0125 * max(1., fp / .0125), a = k / 51.2, L = log2(max(fp / .0125, 1.)); vec2 g1 = vec2(textureLod(near, nv + vec2(a, 0), L).r - textureLod(near, nv - vec2(a, 0), L).r, textureLod(near, nv + vec2(0, a), L).r - textureLod(near, nv - vec2(0, a), L).r) * .12 / (2. * k);
  float K = .05 * max(1., fp / .05), A = K / 204.8, M = log2(max(fp / .05, 1.)); vec2 g2 = vec2(textureLod(mid, fv + vec2(A, 0), M).r - textureLod(mid, fv - vec2(A, 0), M).r, textureLod(mid, fv + vec2(0, A), M).r - textureLod(mid, fv - vec2(0, A), M).r) * .12 / (2. * K);
  g1 = mix(g2 * 1.5 * on, g1, by) * 1.9; n = normalize(n - vec3(g1, 0.));
  // what lies here: soil, gravel, stones
  float b1 = F(p / 6.7), b2 = F(p / 41. + 9.), b3 = F(p / 2.3 + 31.), big = sat(.5 + .42 * b1 + .42 * b2 + .16 * b3);
  // the scans are 2 m squares: every patch of ground takes its own piece, turned its own way. Patches meet along ragged lines between the grains
  vec2 hp = p / 1.6 + .35 * vec2(V(p * .9), V(p * .9 + 50.)), hq = vec2(hp.x - hp.y * .57735, hp.y * 1.1547), hi = floor(hq), hf = hq - hi; bool up = hf.x + hf.y > 1.; vec3 hw = up ? vec3(hf.x + hf.y - 1., 1. - hf.y, 1. - hf.x) : vec3(1. - hf.x - hf.y, hf.x, hf.y);
  hw = pow(hw, vec3(4)); hw /= hw.x + hw.y + hw.z; float pick = sat(.5 + .62 * V(p * 11.) + .2 * V(p * 29.)); vec2 cell = hi + (pick < hw.x ? vec2(up ? 1. : 0.) : pick < hw.x + hw.y ? vec2(1, 0) : vec2(0, 1));
  float ta = H(cell) * 6.2832; mat2 R = mat2(cos(ta), sin(ta), -sin(ta), cos(ta)); vec2 of = vec2(H(cell + 71.7), H(cell + 133.1)) * 2.;
  float wt = sat(mix(.75, .22, road) + (big - .5) * 1.5 - fresh * .5) * (1. - tight * .8), wg = sat(mix(.6, .45, road) - (big - .5) * 1.2);
  float As = .011 * (1. - .55 * tight) * (1. + .8 * fresh), Ag = .016 * wg * (1. - .7 * tight), At = .027 * wt, Am = As + Ag + At, lg = max(log2(fg) + 9.6, 0.);
  // close to the camera the grains are not a picture: a height field is walked along the view (what is seen) and along the sun (what lies in shadow)
  #define DD(x, b) dot(clamp(textureLod(grains, (R * (x) + of) * .5, lg + b).rgb * vec3(1., 1., 1.7) - vec3(0., 0., .45), 0., 1.), vec3(As, Ag, At))
  vec3 Vw = -normalize(rel); float dc = length(rel.xy) * (1. + .22 * b1), close = smoothstep(46., 10., dc) * (1. - steep), vz = max(dot(Vw, n), .10), sz = max(dot(SUN, n), .06); close *= smoothstep(.03, .14, dot(Vw, n));
  vec2 vd = Vw.xy / vz, sd = SUN.xy / sz, s = p; float h = 0., sh = 1.;
  if (close > 0.) {
    float C = .45 * Am, top = .95 * Am, d = top / float(steps), z = top, z1 = top, h1 = 0.; s = p + vd * (z - C); vec2 s1 = s; h = DD(s, 0.); h1 = h;
    for (int i = 0; i < steps && h < z; ++i) { z1 = z; h1 = h; s1 = s; z -= d; s = p + vd * (z - C); h = DD(s, 0.); }
    float w = sat((z1 - h1) / max((z1 - h1) + (h - z), 1e-6)); s = mix(p, mix(s1, s, w), close); h = DD(s, 0.);
    for (int j = 0; j < rays; ++j) { float t = (top - h) * (float(j) + .6) / float(rays) + .0008; sh = min(sh, 1. - sat((DD(s + sd * t, .5) - h - t) / (.05 * Am + .25 * t))); }
    sh = mix(1., sh, sat(sz * 8.));
  } else h = DD(p, 0.);
  float ep = max(fg * .8, .0012); vec2 g = vec2(DD(s + vec2(ep, 0), 0.) - DD(s - vec2(ep, 0), 0.), DD(s + vec2(0, ep), 0.) - DD(s - vec2(0, ep), 0.)) / (2. * ep); g *= min(1., 1.25 / max(length(g), 1e-4)) * sat(1.5 - fg * 10.);
  #define CC(T) textureGrad(T, (R * s + of) * .5, R * dx * .5, R * dy * .5).rgb
  vec3 cs = CC(sandC) / vec3(.150, .058, .036), cg = CC(gravC) / vec3(.289, .160, .074), ct = CC(trailC) / vec3(.246, .149, .085); float r = sat(h / Am), tr = sat(textureLod(grains, (R * s + of) * .5, lg).b * 1.7 - .45);
  vec3 pale = vec3(.350, .204, .146), dark = vec3(.150, .074, .044), m = mix(cs, cg, sat(wg * 1.1)); m = mix(m, ct * 1.05, sat(At * tr / Am * 5. - .25)); m = mix(vec3(dot(m, vec3(.35, .5, .15))), m, .55); m = pow(max(m, .02), vec3(1.35));
  float loose = sat(fresh * 1.05 + road * .42 * smoothstep(-.55, .75, b1 + .5 * b3) - tight * .15); vec3 c = mix(pale, vec3(.275, .165, .115), 1. - road) * m; c = mix(c, dark * mix(vec3(1.), m, .7), loose); c *= .72 + .5 * big;
  c *= mix(.55, 1.18, smoothstep(.12, .62, r));                                  // hollows hold dark, damp soil
  if (rock > .003) {
    vec3 r1 = mix(mix(textureGrad(rockC, p * .25, dx * .25, dy * .25).rgb, textureGrad(rockC, p.yx * .083 + .37, dx.yx * .083, dy.yx * .083).rgb, .5 + .4 * b1), mix(textureGrad(rockC, vec2(p.y, -h0) * .16, dx.yy * .16, dy.yy * .16).rgb, textureGrad(rockC, vec2(p.x, -h0) * .16, dx.xx * .16, dy.xx * .16).rgb, sat(abs(n.y) * 4. - abs(n.x) * 4. + .5)), smoothstep(.9, .7, n.z));
    r1 = mix(vec3(dot(r1, vec3(.33))), r1, .38) * vec3(1.0, .84, .76); r1 *= r1 / .27; c = mix(c, r1 * (.55 + .6 * big), rock);
  }
  c *= clamp(1. + cav * 4. * exp2(-soft), .6, 1.1) * clamp(1. + mark * 16., .5, 1.15);
  c *= mix(1., mix(.13, 1., sh), close);                                         // far away the small shadows are too small to see
  n = normalize(n - vec3(g, 0.) * (1. - rock * .8));
  vec2 cu = rel.xy - under.xy; cu = vec2(dot(cu, vec2(cos(under.w), sin(under.w))), dot(cu, vec2(-sin(under.w), cos(under.w)))); vec2 bx = max(abs(cu) - vec2(1.75, .55), 0.); float ao = sat(.35 + r * 1.3) * mix(1., .28, exp(-dot(bx, bx) * 2.6) * sat(1.5 - (under.z - rel.z)));      // little sky under the car
  o = vec4(haze(light(rel, n, sat(c), 0., mix(.95, .80, sat(rock + tight * .4)), .018, ao, shade(rel, n)), rel), 1.);
}`;

// ---------------------------------------------------------------- car. Alpha of the picture: 0 = moves with the camera, is not blurred by its motion
export const partVS = n => HEAD + `
layout(location = 0) in vec3 pos; layout(location = 1) in uint mat; layout(location = 2) in vec2 oct; layout(location = 3) in vec2 uvIn; out vec2 uv;
uniform mat4 model, view, proj; uniform vec4 box; uniform vec4 mats[${n * 2}];
out vec3 rel, nor, spot; flat out vec4 tint; flat out vec2 surf; flat out int kind;
void main() {
  uv = uvIn; kind = int(mat & 255u); spot = box.xyz + pos * box.w; rel = (model * vec4(spot, 1.)).xyz; gl_Position = proj * view * vec4(rel, 1.);
  vec3 n = vec3(oct, 1. - abs(oct.x) - abs(oct.y)); if (n.z < 0.) n.xy = (1. - abs(n.yx)) * vec2(n.x < 0. ? -1. : 1., n.y < 0. ? -1. : 1.);
  mat3 m = mat3(model); nor = m * (n / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2]))); tint = mats[kind * 2]; surf = mats[kind * 2 + 1].xy;
}`;
export const partFS = dress => HEAD + COMMON + `
in vec3 rel, nor, spot; flat in vec4 tint; flat in vec2 surf; flat in int kind; out vec4 o; uniform float clear;
${dress}
void main() {
  vec3 n = normalize(gl_FrontFacing ? nor : -nor); vec4 c = tint; float r = surf.x, a = 1., ao = 1.; dress(kind, spot, c, r, a, n, ao);
  if (a < 1.) a = mix(a, 1., pow(1. - abs(dot(n, normalize(rel))), 5.)); o = vec4(light(rel, n, c.rgb, c.a, r, .04, ao * mix(.55, 1., .5 + .5 * n.z), shade(rel, n)), clear > 0. ? a : 0.);
}`;
export const NONE_FS = HEAD + 'void main() {}';

// ---------------------------------------------------------------- bushes and stones
export const PLANT_VS = HEAD + `
layout(location = 0) in vec4 pos; layout(location = 1) in vec2 uv0; layout(location = 2) in vec4 nor0; layout(location = 3) in vec4 at; layout(location = 4) in vec4 how;     // place (relative to the eye) and size; normal.xy, turn, dice
uniform mat4 view, proj; uniform float size; out vec3 rel, nor; out vec2 uv; flat out float dice; out float up;
void main() {
  float c = cos(how.z), s = sin(how.z); mat3 T = mat3(c, s, 0, -s, c, 0, 0, 0, 1); vec3 z = vec3(how.xy, sqrt(max(1. - dot(how.xy, how.xy), .01))), x = normalize(vec3(z.z, 0., -z.x)); mat3 R = mat3(x, cross(z, x), z) * T;
  vec3 l = pos.xyz * size; rel = at.xyz + R * l * at.w; nor = R * nor0.xyz; uv = vec2(0., 1.) + uv0 * vec2(8., -8.); dice = how.w; up = l.z; gl_Position = proj * view * vec4(rel, 1.);
}`;
export const PLANT_FS = HEAD + COMMON + `
in vec3 rel, nor; in vec2 uv; flat in float dice; in float up; out vec4 o; uniform sampler2D leaf, rockC; uniform vec4 tint;                     // tint.a: stone
void main() {
  vec3 n = normalize(gl_FrontFacing ? nor : -nor); float d = fract(dice * 7.3);
  if (tint.a > 0.) { vec3 c = texture(rockC, uv).rgb; c = mix(vec3(dot(c, vec3(.33))), c, .5) * tint.rgb * mix(.65, 1.2, d); o = vec4(haze(light(rel, normalize(nor), c, 0., .9, .02, .8, shade(rel, n)), rel), 1.); return; }
  vec4 t = texture(leaf, uv); float a = clamp((t.a - .5) / max(fwidth(t.a), .05) + .5, 0., 1.); if (a < .05) discard;
  vec3 c = mix(vec3(dot(t.rgb, vec3(.3, .6, .1))), t.rgb, .5) * tint.rgb * mix(.65, 1.2, d); float lit = shade(rel, vec3(0., 0., 1.)), nl = dot(n, SUN), ao = mix(.45, 1., clamp(up * 1.4, 0., 1.));
  o = vec4(haze(c * (SUNC * lit * (max(nl, 0.) + .65 * max(-nl, 0.) * vec3(1.1, 1., .6) + .15) + ao * mix(BACK, AMB, .5 + .5 * n.z) * 1.5), rel), a);
}`;
export const PLANT_DARK = HEAD + 'in vec2 uv; uniform sampler2D leaf; uniform vec4 tint; void main() { if (tint.a == 0. && texture(leaf, uv).a < .4) discard; }';

export const SKY_VS = HEAD + 'uniform mat4 view; uniform vec2 lens; out vec3 d; void main() { vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.; d = transpose(mat3(view)) * vec3(p * lens, -1.); gl_Position = vec4(p, 1., 1.); }';
export const SKY_FS = HEAD + COMMON + 'in vec3 d; out vec4 o; void main() { vec3 v = normalize(d); v.z = max(v.z, .0); o = vec4(sky(v) + vec3(30., 26., 20.) * smoothstep(.99985, .99995, dot(v, SUN)), 1.); }';

// ---------------------------------------------------------------- marks: x y in pixels, u v along the track, fresh, cover
export const STAMP_VS = HEAD + 'layout(location = 0) in vec4 at; layout(location = 1) in vec2 how; out vec2 uv, k; void main() { uv = at.zw; k = how; gl_Position = vec4(at.xy / 2048. - 1., 0., 1.); }';
export const STAMP_FS = HEAD + 'in vec2 uv, k; uniform sampler2D stamp; out vec4 o; void main() { vec4 t = texture(stamp, uv); o = vec4(t.r, t.g * k.x, t.b, t.a * k.y); }';

// ---------------------------------------------------------------- things in the air
const CORNER = 'vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;';
const DARK = `float dark(vec3 rel) { vec3 q = (cascade[0] * vec4(rel, 1.)).xyz, a = abs(q - .5); return max(a.x, max(a.y, a.z)) < .49 ? mix(.12, 1., texture(shadowMap, vec4(q.xy, 0., q.z))) : 1.; }\nvec3 dusty(vec3 c) { return mix(vec3(dot(c, vec3(.3, .6, .1))), c, .72); }\n`;                  // one look at the shadow of the car
const HULL = `uniform mat4 hull;                                                // the car, relative to the eye. Dust is flat pictures: where one cuts through the car, nothing of it may show inside. The same shape as Hull in ../core/dirt.h
float clearOf(vec3 rel) {
  vec3 q = transpose(mat3(hull)) * (rel - hull[3].xyz); float roof = .80 + .40 * smoothstep(-2., -.7, q.x) * (1. - smoothstep(.15, .75, q.x)), y = abs(q.y);
  float g = max(max(max(abs(q.x + .1) - 2.28, y - .92 + .22 * clamp((q.z - .75) / .4, 0., 1.)), max(q.z - roof, .3 * smoothstep(1.3, 1.9, abs(q.x)) - q.z)), min(.5 - length(vec2(abs(q.x) - 1.4, q.z)), y - .55)); return smoothstep(0., .22, g);
}
`;
export const GRAIN_VS = HEAD + COMMON + DARK + `
layout(location = 0) in vec4 at; layout(location = 1) in vec3 way; layout(location = 2) in vec4 col; uniform mat4 view, proj; uniform float px; out vec2 r; flat out vec4 c; flat out float sun;
void main() {
  ${CORNER} float d = length(at.xyz), w = max(at.w, px * d * 1.1), l = max(length(way), 1e-5), b = max(l, w); vec3 y = way / l, x = cross(y, at.xyz / d); x /= max(length(x), 1e-4);
  sun = dark(at.xyz); r = k; c = vec4(dusty(col.rgb), clamp(at.w / w * (l / b) * 1.6, 0., 1.)); gl_Position = at.w > 0. ? proj * view * vec4(at.xyz + .5 * (x * k.x * w + y * k.y * b), 1.) : vec4(2.);
}`;
export const GRAIN_FS = HEAD + COMMON + 'in vec2 r; flat in vec4 c; flat in float sun; out vec4 o; void main() { if (dot(r, r) > 1.) discard; o = vec4(c.rgb * .85 * (SUNC * sun * .85 * clamp(.42 + .4 * r.y, 0., 1.) + AIR * .8 + LOW * .4), c.a); }';
export const CLOD_VS = HEAD + `
layout(location = 0) in vec3 pos; layout(location = 1) in vec4 at; layout(location = 2) in vec3 ang; layout(location = 3) in vec4 col; uniform mat4 view, proj; out vec3 rel; flat out vec3 c;
void main() {
  float a = length(ang) + 1e-4; vec3 n = ang / a, f = fract(col.rgb * 37.7 + at.w * 911.), p = pos * mix(vec3(.35), vec3(.55), f); p = p * cos(a) + cross(n, p) * sin(a) + n * dot(n, p) * (1. - cos(a));
  rel = at.xyz + p * at.w; c = col.rgb; gl_Position = proj * view * vec4(rel, 1.);
}`;
export const CLOD_FS = HEAD + COMMON + 'in vec3 rel; flat in vec3 c; out vec4 o; void main() { vec3 n = normalize(cross(dFdx(rel), dFdy(rel))); o = vec4(light(rel, n, c, 0., .95, .015, .8, shade(rel, n)), 1.); }';
// smoke solver frames, lit from any side
export const DUST_VS = HEAD + `
layout(location = 0) in vec4 at; layout(location = 1) in vec4 how; layout(location = 2) in vec4 col; layout(location = 3) in float sun;             // place, size | turn, mirror, frame, which | colour, cover | sunlight that gets here
uniform mat4 view, proj; out vec2 uv; out float z; out vec3 rel; flat out vec4 c, f; flat out vec3 lx, ly; flat out vec4 lz;
const vec3 SUN = vec3(${SUN});
void main() {
  ${CORNER} vec3 Z = -normalize(at.xyz), X = normalize(cross(vec3(0., 0., 1.), Z)), Y = cross(Z, X); float cs = cos(how.x), sn = sin(how.x); vec3 x = (X * cs + Y * sn) * how.y, y = Y * cs - X * sn;
  uv = vec2(.5 + .5 * k.x, .5 - .5 * k.y); vec3 p = at.xyz + .5 * at.w * (x * k.x + y * k.y); rel = p; vec4 e = view * vec4(p, 1.); z = -e.z; gl_Position = proj * e; if (z < .3 && dot(at.xyz, at.xyz) < 1.) gl_Position = vec4(2.);
  vec3 l = vec3(dot(SUN, x), dot(SUN, y), dot(SUN, Z)), w = l * l; lx = vec3(max(l.x, 0.) * l.x, max(-l.x, 0.) * -l.x, max(l.y, 0.) * l.y); ly = vec3(max(-l.y, 0.) * -l.y, max(l.z, 0.) * l.z, max(-l.z, 0.) * -l.z);
  c = vec4(mix(vec3(dot(col.rgb, vec3(.3, .6, .1))), col.rgb, .8), col.a); f = vec4(how.z, how.w, sun, 0.); lz = vec4(y.z, Z);
}`;
export const DUST_FS = HEAD + COMMON + HULL + `
in vec2 uv; in float z; in vec3 rel; flat in vec4 c, f; flat in vec3 lx, ly; flat in vec4 lz; out vec4 o; uniform sampler2D a0, b0, a1, b1, depth; uniform vec2 lens, size;       // a: right left up + density, b: down front back
float eyeZ(vec2 u) { float d = textureLod(depth, u, 0.).r; return lens.x / (d - lens.y); }
void main() {
  float t = clamp(f.x, 0., 62.98), k0 = floor(t); t -= k0; vec2 q = clamp(uv, .004, .996), u0 = (q + vec2(mod(k0, 8.), floor(k0 / 8.))) / 8., u1 = (q + vec2(mod(k0 + 1., 8.), floor((k0 + 1.) / 8.))) / 8., dx = dFdx(uv) / 8., dy = dFdy(uv) / 8.; vec4 A; vec3 B;
  if (f.y < .5) A = mix(textureGrad(a0, u0, dx, dy), textureGrad(a0, u1, dx, dy), t); else A = mix(textureGrad(a1, u0, dx, dy), textureGrad(a1, u1, dx, dy), t);
  float d = clamp(clamp(smoothstep(0., .55, A.a) * mix(A.a, 1., .35), 0., 1.) * c.a, 0., 1.) * clamp((eyeZ(gl_FragCoord.xy / size) - z) / .7, 0., 1.) * smoothstep(.9, 6.5, z) * clearOf(rel); if (d < .002) discard;
  if (f.y < .5) B = mix(textureGrad(b0, u0, dx, dy), textureGrad(b0, u1, dx, dy), t).rgb; else B = mix(textureGrad(b1, u0, dx, dy), textureGrad(b1, u1, dx, dy), t).rgb;
  float s = pow(clamp(dot(lx, A.rgb) + dot(ly, B), 0., 1.), 1.5) * 1.25, g = .55, ph = mix(1., (1. - g * g) / pow(1. + g * g + 2. * g * dot(SUN, lz.yzw), 1.5), .45);                // dust glows towards the sun
  float w = abs(lz.x), up = mix(B.g, lz.x > 0. ? A.b : B.g, w), dn = mix(B.g, B.r, w);
  o = vec4(c.rgb * .84 * (SUNC * .85 * s * ph * f.z + AIR * (.15 + .85 * up) + LOW * dn * .8) * d, d);
}`;
export const SHEET_VS = HEAD + COMMON + DARK + `
layout(location = 0) in vec4 at; layout(location = 1) in vec4 way; layout(location = 2) in vec4 col; layout(location = 3) in vec2 how; uniform mat4 view, proj; out vec2 uv; out float z; out vec3 rel; flat out vec4 c; flat out vec3 f; flat out vec3 X, Y, Z;
void main() {
  ${CORNER} Z = -normalize(at.xyz); Y = way.xyz / max(length(way.xyz), 1e-4); X = cross(Y, Z); X /= max(length(X), 1e-3); if (at.w < 0.) X = -X; uv = vec2(.5 + .5 * k.x, .5 - .5 * k.y);
  rel = at.xyz + .5 * (X * k.x * abs(at.w) + Y * k.y * way.w); vec4 e = view * vec4(rel, 1.); z = -e.z; gl_Position = proj * e; c = vec4(dusty(col.rgb), col.a); f = vec3(how, dark(at.xyz));
}`;
export const SHEET_FS = HEAD + COMMON + HULL + `
in vec2 uv; in float z; in vec3 rel; flat in vec4 c; flat in vec3 f; flat in vec3 X, Y, Z; out vec4 o; uniform sampler2D spray, depth, haze_; uniform vec2 lens, size;
void main() {
  vec4 t = texture(spray, (clamp(uv, .01, .99) + vec2(mod(f.x, 2.), floor(f.x / 2.))) * .5); float d = textureLod(depth, gl_FragCoord.xy / size, 0.).r, a = clamp(smoothstep(f.y, f.y + .95, t.a) * c.a, 0., 1.) * clamp((lens.x / (d - lens.y) - z) / .18, 0., 1.) * smoothstep(.6, 2.6, z) * clearOf(rel) * (1. - .8 * textureLod(haze_, gl_FragCoord.xy / size, 0.).a); if (a < .002) discard;
  vec2 r = uv * 2. - 1.; vec3 n = normalize(X * r.x - Y * r.y + Z * .8); o = vec4(c.rgb * .95 * (.45 + t.r) * (SUNC * .85 * (.30 + .55 * max(dot(n, SUN), 0.)) * .55 * f.z + AIR * (.7 + .3 * n.z) + LOW * (.6 - .4 * n.z)) * a, a);
}`;

// ---------------------------------------------------------------- the picture
export const FULL_VS = HEAD + 'out vec2 uv; void main() { uv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; gl_Position = vec4(uv * 2. - 1., 0., 1.); }';
export const JOIN_FS = HEAD + `                                                     // half size dust onto the full picture: neighbours at another depth do not count
in vec2 uv; out vec4 o; uniform sampler2D dust, depth; uniform vec2 lens, half_;
float eyeZ(vec2 u) { return lens.x / (textureLod(depth, u, 0.).r - lens.y); }
void main() {
  vec2 p = uv * half_ - .5, i = floor(p), f = p - i; float z = eyeZ(uv), s = 0.; vec4 c = vec4(0.);
  for (int k = 0; k < 4; ++k) { vec2 e = vec2(k & 1, k >> 1), t = (i + e + .5) / half_, b = mix(1. - f, f, e); float w = (b.x * b.y + .002) / (.02 + abs(eyeZ(t) - z) / z); c += textureLod(dust, t, 0.) * w; s += w; }
  o = c / s;
}`;
export const BLUR_FS = HEAD + `                                                     // what the camera's own motion smears during the exposure
in vec2 uv; out vec4 o; uniform sampler2D pic, depth; uniform vec2 lens, tanv; uniform mat4 view, was; uniform vec3 went; uniform float shutter;
void main() {
  vec4 c = texture(pic, uv); float z = min(lens.x / (textureLod(depth, uv, 0.).r - lens.y), 3000.); vec3 r = transpose(mat3(view)) * vec3((uv * 2. - 1.) * tanv, -1.) * z; vec4 b = was * vec4(r + went, 1.); vec2 v = b.w > .01 ? (uv - (b.xy / b.w * .5 + .5)) * shutter : vec2(0.);
  float l = length(v); v *= min(1., .05 / max(l, 1e-5)); vec3 s = c.rgb; float w = 1.; float k = c.a;
  if (k > .01 && l > .0004) for (int i = 1; i <= 9; ++i) for (int j = -1; j < 2; j += 2) { vec4 t = textureLod(pic, uv + v * float(i * j) * (.5 / 9.), 0.); float a = t.a * k; s += t.rgb * a; w += a; }
  o = vec4(s / w, 1.);
}`;
export const DOWN_FS = HEAD + 'in vec2 uv; out vec4 o; uniform sampler2D pic; uniform vec2 px; void main() { o = .25 * (texture(pic, uv + px * vec2(-1, -1)) + texture(pic, uv + px * vec2(1, -1)) + texture(pic, uv + px * vec2(-1, 1)) + texture(pic, uv + px)); }';
export const POST_FS = HEAD + `
in vec2 uv; out vec4 o; uniform sampler2D pic, b1, b2; uniform vec2 px; uniform float seen;
vec3 aces(vec3 c) {
  c = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * c; c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081);
  return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * c, 0., 1.);
}
void main() {
  vec3 c = texture(pic, uv).rgb, m = .25 * (texture(pic, uv + vec2(px.x, 0.)).rgb + texture(pic, uv - vec2(px.x, 0.)).rgb + texture(pic, uv + vec2(0., px.y)).rgb + texture(pic, uv - vec2(0., px.y)).rgb); c = max(c + clamp(c - m, -.25 * m, .25 * m) * .45, 0.);
  c = mix(c, .5 * (texture(b1, uv).rgb + texture(b2, uv).rgb), .045); vec2 e = uv * 2. - 1.; c *= 1. - .11 * dot(e, e); c = max(mix(vec3(dot(c, vec3(.27, .67, .06))), c, 1.22), 0.); c = aces(c * seen); c = pow(c, vec3(1. / 2.2)); o = vec4(clamp((c - .5) * 1.06 + .5, 0., 1.), 1.);
}`;
