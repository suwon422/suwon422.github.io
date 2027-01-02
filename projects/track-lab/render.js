// WebGL2 view of the track lab, from the one of the Suspension Lab: a ground clipmap that reads the height samples the belts roll on, parts drawn many at a time, two shadow maps, sky and debug lines.
// X forward, Y left, Z up, metres. Everything is drawn relative to the eye.
const LT = 512, LEVELS = 7, CELL = .125;
const LOOK = {                                                                   // per map: course, road, trail, rocks, mountain, rig
  asphalt: [1, 1, 0, 0, 0, 1], gravel: [.5, .15, .35, .75, .55, .5], grid: [1, 0, 0, 0, 0, 1], lines: [0, 1, 0, 0, 0, 0],
};
// colour, metal, roughness, wear: Arm Steel Rubber Alu Spring Iron Mark Bolt Mount Lever Track Wheel Damper
export const MATS = [[.030, .085, .19, .25, .42, .55], [.50, .50, .51, 1, .30, .5], [.017, .017, .018, 0, .82, .6], [.58, .59, .60, 1, .40, .45], [.80, .19, .012, .1, .34, .35], [.24, .22, .21, 1, .46, .6], [.52, .018, .012, .1, .33, .3], [.60, .50, .30, 1, .36, .3], [.17, .185, .17, .3, .52, .5], [.02, .26, .19, .25, .42, .5], [.25, .235, .215, .6, .50, .6], [.30, .32, .25, .1, .52, .5], [.62, .43, .035, .1, .36, .35]];
const LINES = [[60, 200, 255], [255, 210, 60], [255, 255, 255], [255, 140, 255], [255, 90, 40], [90, 255, 90], [255, 60, 60]];

const COMMON = `
const vec3 SUN = vec3(-.0643, -.0823, .9945), SUNC = vec3(3.0, 2.74, 2.4);
uniform mat4 cascade[2]; uniform highp sampler2DArrayShadow shadowMap; uniform vec2 texel; uniform float seen;
vec3 sky(vec3 d) {
  float z = max(d.z, 0.), s = max(dot(d, SUN), 0.);
  vec3 c = mix(vec3(.20, .32, .44), vec3(.10, .23, .38), 1. - exp(-z * 4.2));
  c = mix(c, vec3(.06, .15, .30), .5 * exp(-z * 9.));
  return c + vec3(1., .82, .6) * (.10 * pow(s, 12.) + .22 * pow(s, 90.));
}
vec3 around(vec3 d, float r) {                                                   // blurred surroundings for reflections
  float k = smoothstep(-.12 - r, .12 + r, d.z);
  return mix(vec3(.15, .105, .075), mix(sky(d), vec3(.18, .29, .42), r), k);
}
float tap(vec3 p, int c) {
  float s = 0.; for (int y = -1; y < 2; ++y) for (int x = -1; x < 2; ++x) s += texture(shadowMap, vec4(p.xy + vec2(x, y) * texel[c], float(c), p.z));
  return s / 9.;
}
float shade(vec3 rel, vec3 n) {
  vec3 q = (cascade[0] * vec4(rel + n * .006, 1.)).xyz, a = abs(q - .5);
  if (max(a.x, max(a.y, a.z)) < .49) return tap(q, 0);
  q = (cascade[1] * vec4(rel + n * .05, 1.)).xyz; a = abs(q - .5); float e = max(a.x, a.y);
  if (e < .5 && a.z < .5) return mix(tap(q, 1), 1., smoothstep(.42, .49, e));
  return 1.;
}
vec3 light(vec3 rel, vec3 n, vec3 base, float metal, float rough, float f, float ao) {
  vec3 v = -normalize(rel), h = normalize(v + SUN), F0 = mix(vec3(f), base, metal), dif = base * (1. - metal);
  float nl = max(dot(n, SUN), 0.), nv = max(dot(n, v), 1e-3), nh = max(dot(n, h), 0.), a = max(rough * rough, .02), a2 = a * a, t = nh * nh * (a2 - 1.) + 1.;
  float D = a2 / (3.14159 * t * t), G = .5 / max(mix(2. * nl * nv, nl + nv, a), 1e-3);
  vec3 F = F0 + (1. - F0) * pow(1. - max(dot(v, h), 0.), 5.);
  vec3 c = nl > 0. ? SUNC * nl * shade(rel, n) * (dif + min(D * G, 40.) * F) : vec3(0.);
  vec3 up = mix(vec3(.12, .085, .06), vec3(.22, .32, .45), .5 + .5 * n.z);
  vec4 r = rough * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04); vec2 ab = vec2(-1.04, 1.04) * (min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y) + r.zw;
  return c + ao * (dif * up + (F0 * ab.x + ab.y) * around(reflect(-v, n), rough));
}
vec3 film(vec3 c) { c *= seen; c = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14); return pow(clamp(c, 0., 1.), vec3(1. / 2.2)); }
vec3 haze(vec3 c, vec3 rel) { float d = length(rel); return mix(c, sky(normalize(vec3(rel.xy, max(rel.z, .02 * d)))), 1. - exp(-pow(d * .00105, 1.35))); }
`;
const HEAD = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2DArray;\n';

const GROUND_VS = HEAD + `
layout(location = 0) in ivec4 at;                                                // lattice i, j, level, on the seam to the next ring
uniform highp sampler2DArray height; uniform ivec2 base; uniform vec2 scale; uniform vec3 shift; uniform mat4 view; uniform mat4 proj; uniform float drop;
out vec2 q; out vec3 rel;
void main() {
  int L = at.z + at.w; ivec2 cell = (at.xy << at.z) + base; vec2 h = texelFetch(height, ivec3((cell >> L) & ${LT - 1}, L), 0).rg;
  q = vec2(at.xy << at.z) * ${CELL}; rel = vec3(q, dot(h, scale)) + shift; gl_Position = proj * view * vec4(rel, 1.);
}`;
const GROUND_FS = HEAD + COMMON + `
in vec2 q; in vec3 rel; out vec4 o;
uniform highp sampler2DArray grad, cavity; uniform highp sampler2DArray masks; uniform sampler2D gravelC, soilC, gravelN, soilN;
uniform vec2 scale, home, off[5]; uniform vec4 look; uniform float lane;
void main() {
  vec2 p = q + home; float fp = max(length(dFdx(q)), length(dFdy(q))), far = max(abs(q.x), abs(q.y));
  // level of detail: what the pixel needs, but never finer than what is loaded there
  float lod = clamp(max(log2(max(fp, 1e-4) / ${CELL}), log2(max(far, 1e-3) / 12.9)), 0., ${LEVELS - 1}.), l0 = floor(lod), k = lod - l0, l1 = min(l0 + 1., ${LEVELS - 1}.);
  vec3 u0 = vec3((p / ${CELL} / exp2(l0) + .5) / ${LT}., l0), u1 = vec3((p / ${CELL} / exp2(l1) + .5) / ${LT}., l1);
  vec4 g = mix(textureLod(grad, u0, 0.), textureLod(grad, u1, 0.), k), mk = mix(textureLod(masks, u0, 0.), textureLod(masks, u1, 0.), k);
  float cav = dot(mix(textureLod(cavity, u0, 0.).rg, textureLod(cavity, u1, 0.).rg, k), scale);
  vec3 n = normalize(vec3(-(g.x * scale.x + g.z * scale.y), -(g.y * scale.x + g.w * scale.y), 1.));
  float steep = smoothstep(.80, .62, n.z), rock = max(mk.r, steep), road = mk.g * (1. - steep);
  vec2 g1 = q * .42 + off[0], g15 = q * .294 + off[1]; mat2 turn = mat2(.8, .6, -.6, .8); vec2 r = turn * q, g3 = r * .02691 + off[2], g4 = r * .3159 + off[3];
  vec3 gr = texture(gravelC, g1).rgb, so = texture(soilC, g15).rgb, big = texture(soilC, g3).rgb, gr2 = texture(gravelC, g4).rgb;
  gr *= gr; so *= so; big *= big; gr2 *= gr2;
  float var = .72 + .9 * dot(big, vec3(.33));
  vec3 dirt = vec3(.50, .47, .43) * mix(so * 1.15, gr, clamp(look.y + (dot(gr2, vec3(.33)) - .2) * 1.2, 0., 1.)) * var;
  vec3 stone = mix(vec3(.17, .163, .155), vec3(.095, .092, .092), clamp(big.g * 3., 0., 1.)) * (.45 + 1.9 * dot(gr2, vec3(.333)));
  vec3 tar = vec3(.052, .053, .056) * (.75 + 1.6 * dot(gr, vec3(.33))) * (.8 + .5 * var), way = mix(gr * vec3(.62, .56, .49) * var, tar, look.x);
  vec3 c = mix(mix(dirt, stone, rock), way, road);
  c *= clamp(1. + cav * 9., .45, 1.15);
  vec2 w = abs(fract(p - .5) - .5), fw = max(fwidth(q), .012); float ln = clamp(1. - min(w.x / fw.x, w.y / fw.y), 0., 1.) * clamp(1.2 - fp * 6., 0., 1.);
  c = mix(c, mix(c, vec3(.15, .095, .05), mk.b * (1. - mk.r)), look.z); c = mix(c, vec3(.20, .21, .22), ln * look.z * .55);
  if (look.w > 0.) {
    float X = p.x, tr = 26. * (sin(X * .0122718) * .7 + (sin(X * .0245437 + 1.) - .841471) * .3), sl = 26. * (cos(X * .0122718) * .7 * .0122718 + cos(X * .0245437 + 1.) * .3 * .0245437);
    float y = p.y - 512. * floor(p.y / 512. + .5), ds = (y - tr) / sqrt(1. + sl * sl), a = max(fwidth(q.y), .01), mark = clamp((.06 - abs(abs(ds) - 3.55)) / a + .5, 0., 1.) + clamp((.06 - abs(ds)) / a + .5, 0., 1.) * step(fract((q.x + lane) / 9.), .4);
    c = mix(c, vec3(.62, .62, .58) * (.6 + dot(gr, vec3(1.))), clamp(mark, 0., 1.) * road * .85);
  }
  vec2 a = texture(gravelN, g1).xy * 2. - 1., b = texture(soilN, g15).xy * 2. - 1., e = texture(gravelN, g4).xy * 2. - 1.;
  vec2 d = mix(mix(b, a, look.y), e * 1.3, rock); d = mix(d, a * mix(1., .35, look.x), road); d *= clamp(1.3 - fp * 8., 0., 1.);
  n = normalize(n + vec3(d.x, -d.y, 0.) * .9);
  float rough = mix(mix(max(.9 - .9 * look.y, .75), .78, rock), .72, road * look.x);
  o = vec4(film(haze(light(rel, n, clamp(c, 0., 1.), 0., rough, .02, 1.), rel)), 1.);
}`;
const PART_VS = HEAD + `
layout(location = 0) in vec3 pos; layout(location = 1) in vec3 n; layout(location = 2) in vec2 extra;    // material, length along a spring that does not stretch
layout(location = 3) in vec3 a; layout(location = 4) in vec3 b; layout(location = 5) in vec3 c; layout(location = 6) in vec3 at;
uniform mat4 view, proj; uniform float soft; uniform vec4 mats[26];
out vec3 rel, nor; flat out vec4 tint; flat out vec2 surf;
void main() {
  float k = length(c); rel = a * pos.x + b * pos.y + c * (pos.z + soft * extra.y / k) + at; gl_Position = proj * view * vec4(rel, 1.);
  nor = a * (n.x / dot(a, a)) + b * (n.y / dot(b, b)) + c * (n.z / (soft > 0. ? k : k * k));
  int i = int(extra.x) * 2; tint = mats[i]; surf = mats[i + 1].xy;
}`;
const PART_FS = HEAD + COMMON + `
in vec3 rel, nor; flat in vec4 tint; flat in vec2 surf; out vec4 o;
void main() { o = vec4(film(light(rel, normalize(nor), tint.rgb, tint.a, surf.x, .04, 1.)), 1.); }`;
const NONE_FS = HEAD + 'void main() {}';
const SKY_VS = HEAD + 'uniform mat4 view; uniform vec2 lens; out vec3 d; void main() { vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.; d = transpose(mat3(view)) * vec3(p * lens, -1.); gl_Position = vec4(p, 1., 1.); }';
const SKY_FS = HEAD + COMMON + 'in vec3 d; out vec4 o; void main() { vec3 v = normalize(d); v.z = max(v.z, .02); vec3 c = sky(v); c += vec3(9., 8., 6.) * smoothstep(.99985, .99995, dot(v, SUN)); o = vec4(film(c), 1.); }';
const LINE_VS = HEAD + `
layout(location = 0) in vec4 a; layout(location = 1) in vec4 b; uniform mat4 view, proj; uniform vec2 px; uniform vec3 tints[7]; flat out vec3 c;
void main() {
  vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1); vec4 p = proj * view * vec4(a.xyz, 1.), r = proj * view * vec4(b.xyz, 1.); c = tints[int(a.w)];
  p.w = max(p.w, .05); r.w = max(r.w, .05); vec2 s = p.xy / p.w, e = r.xy / r.w, d = (e - s) / px; bool dot_ = a.xyz == b.xyz;
  if (dot_) { gl_Position = vec4(s + (k * 2. - 1.) * b.w * .62 * px, 0., 1.); return; }
  d = length(d) > 1e-4 ? normalize(d) : vec2(1., 0.); vec2 side = vec2(-d.y, d.x); float w = max(1.1, b.w * .005 * proj[1][1] / px.y / mix(p.w, r.w, k.x));
  gl_Position = vec4(mix(s, e, k.x) + side * (k.y * 2. - 1.) * w * px, 0., 1.);
}`;
const LINE_FS = HEAD + 'flat in vec3 c; out vec4 o; void main() { o = vec4(c, 1.); }';

export const look = (eye, to) => {                                               // view rotation only: the eye stays at the origin
  let f = [to[0] - eye[0], to[1] - eye[1], to[2] - eye[2]], l = Math.hypot(...f); f = f.map(v => v / l);
  let r = [f[1], -f[0], 0]; l = Math.hypot(...r) || 1; r = r.map(v => v / l); const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, 0, 0, 0, 1]);
};

export function makeView(canvas, low, lean = low) {                              // lean: about half the ground triangles
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw Error('This browser does not support WebGL2.');
  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); p[t] = h; }
    gl.linkProgram(p); return p;
  };
  const finish = p => {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error('Shader error: ' + (gl.getShaderInfoLog(p[gl.VERTEX_SHADER]) || gl.getShaderInfoLog(p[gl.FRAGMENT_SHADER]) || gl.getProgramInfoLog(p)));
    const u = { p }; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name; u[n.replace('[0]', '')] = gl.getUniformLocation(p, n); } return u;
  };
  const [ground, groundDark, part, partDark, skyP, lineP] = [[GROUND_VS, GROUND_FS], [GROUND_VS, NONE_FS], [PART_VS, PART_FS], [PART_VS, NONE_FS], [SKY_VS, SKY_FS], [LINE_VS, LINE_FS]].map(a => program(...a)).map(finish);

  // ---- textures
  const layers = (unit, fmt, filter) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, fmt, LT, LT, LEVELS); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, filter); return unit; };
  const H = layers(0, gl.RG32F, gl.NEAREST), GR = layers(1, gl.RGBA16F, gl.LINEAR), AU = layers(2, gl.RGBA8, gl.LINEAR), CV = layers(3, gl.RG16F, gl.LINEAR);
  const SM = 4, size = low ? 1024 : 2048, sm = gl.createTexture(), fb = [0, 1].map(() => gl.createFramebuffer());
  gl.activeTexture(gl.TEXTURE0 + SM); gl.bindTexture(gl.TEXTURE_2D_ARRAY, sm); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT24, size, size, 2);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.CLAMP_TO_EDGE);
  fb.forEach((f, i) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, sm, 0, i); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); }); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const image = async (unit, url) => {
    const r = await fetch(url); if (!r.ok) throw Error(url); const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, b); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, low ? 4 : 8);
  };
  const images = base => Promise.all(['gravel_c', 'soil_c', 'gravel_n', 'soil_n'].map((n, i) => image(5 + i, base + n + '.webp')));

  // ---- ground mesh: nested rings of Q x Q cells, cut in blocks for culling
  const Q = lean ? 256 : 384, SNAP = lean ? 4 : 8, B = Q / 4, blocks = [], V = [], I = [];
  for (let L = 0; L < LEVELS - (low ? 1 : 0); ++L) {
    const top = LEVELS - (low ? 2 : 1), id = new Int32Array((Q + 1) * (Q + 1)).fill(-1);
    const vert = (i, j) => { const e = L < top && (i === 0 || j === 0 || i === Q || j === Q); if (e) { if (i === 0 || i === Q) j &= ~1; if (j === 0 || j === Q) i &= ~1; } const k = j * (Q + 1) + i; if (id[k] < 0) { id[k] = V.length / 4; V.push(i - Q / 2, j - Q / 2, L, +e); } return id[k]; };
    const tri = (a, b, c) => { if (a !== b && b !== c && a !== c) I.push(a, b, c); };
    for (let y = 0; y < 4; ++y) for (let x = 0; x < 4; ++x) {
      if (L && x > 0 && x < 3 && y > 0 && y < 3) continue; const first = I.length, s = CELL * 2 ** L;
      for (let j = y * B; j < y * B + B; ++j) for (let i = x * B; i < x * B + B; ++i) { const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), d = vert(i, j + 1); if (i + j & 1) { tri(a, b, c); tri(a, c, d); } else { tri(a, b, d); tri(b, c, d); } }
      blocks.push({ first, n: I.length - first, L, x0: (x * B - Q / 2) * s, y0: (y * B - Q / 2) * s, w: B * s });
    }
  }
  const vao = (data, index, set) => { const a = gl.createVertexArray(); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); if (index) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); } set(); gl.bindVertexArray(null); return a; };
  const gvao = vao(new Int16Array(V), new Uint32Array(I), () => { gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 4, gl.SHORT, 0, 0); });
  const empty = gl.createVertexArray(), lineBuf = gl.createBuffer(), lvao = gl.createVertexArray();
  gl.bindVertexArray(lvao); gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf); gl.bufferData(gl.ARRAY_BUFFER, 65536, gl.DYNAMIC_DRAW); for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); } gl.bindVertexArray(null);

  // ---- parts: {v: 8 numbers a vertex, i, soft}, drawn once per copy
  const meshes = new Map();
  const setMeshes = list => {
    for (const g of meshes.values()) { gl.deleteVertexArray(g.vao); g.bufs.forEach(b => gl.deleteBuffer(b)); } meshes.clear();
    for (const [name, M] of list) {
      const a = gl.createVertexArray(), bufs = [0, 1, 2].map(() => gl.createBuffer()); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, bufs[0]); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(M.v), gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufs[1]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(M.i), gl.STATIC_DRAW);
      [[3, 0], [3, 12], [2, 24]].forEach(([n, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, o); }); gl.bindBuffer(gl.ARRAY_BUFFER, bufs[2]); for (let i = 0; i < 4; ++i) { gl.enableVertexAttribArray(3 + i); gl.vertexAttribPointer(3 + i, 3, gl.FLOAT, false, 48, i * 12); gl.vertexAttribDivisor(3 + i, 1); } gl.bindVertexArray(null); meshes.set(name, { n: M.i.length, soft: +M.soft, vao: a, bufs });
    }
  };

  const mats = new Float32Array(MATS.length * 8); MATS.forEach(([r, g, b, m, k, w], i) => { const d = 1 - .38 * w; mats.set([r * d, g * d, b * d, m, Math.min(1, k * (1 + .5 * w)), 0, 0, 0], i * 8); });    // the scan the wear came from is constant
  gl.useProgram(part.p); gl.uniform4fv(part.mats, mats); gl.useProgram(lineP.p); gl.uniform3fv(lineP.tints, LINES.flat().map(v => v / 255));
  gl.useProgram(ground.p); for (const [n, u] of [['height', H], ['grad', GR], ['masks', AU], ['cavity', CV], ['gravelC', 5], ['soilC', 6], ['gravelN', 7], ['soilN', 8]]) gl.uniform1i(ground[n], u);
  gl.useProgram(groundDark.p); gl.uniform1i(groundDark.height, H); for (const u of [ground, part]) { gl.useProgram(u.p); gl.uniform1i(u.shadowMap, SM); }
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);

  const S = [-.0643, -.0823, .9945], sr = [S[1], -S[0], 0].map((v, _, a) => v / Math.hypot(...a)), su = [sr[1] * -S[2] - sr[2] * -S[1], sr[2] * -S[0] - sr[0] * -S[2], sr[0] * -S[1] - sr[1] * -S[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], ID = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const stats = { draws: 0, tris: 0 };
  let zlo = [0, 0], zhi = [0, 0];

  return {
    gl, stats, images, setMeshes, snap: SNAP,
    range(lo, hi) { zlo = lo; zhi = hi; },                                       // heights of the whole map, for culling
    // one block of the clipmap (or a whole layer), from the buffers of the physics module
    upload(L, x, y, n, heights, grads, masks, cavity) {
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      for (const [u, f, t, d] of [[H, gl.RG, gl.FLOAT, heights], [GR, gl.RGBA, gl.HALF_FLOAT, grads], [AU, gl.RGBA, gl.UNSIGNED_BYTE, masks], [CV, gl.RG, gl.HALF_FLOAT, cavity]]) if (d) { gl.activeTexture(gl.TEXTURE0 + u); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x, y, L, n, n, 1, f, t, d); }
    },
    // f: {w, h, eye, to, tan (half vertical), car, kind, relief, rough, batches: [{name, mirrored, n, d}], lines, lineCount}
    draw(f) {
      const { eye } = f, cx = Math.round(f.car[0] / SNAP) * SNAP, cy = Math.round(f.car[1] / SNAP) * SNAP, view = look(eye, f.to), asp = f.w / f.h, zn = .06, zf = 4200, proj = new Float32Array([1 / (f.tan * asp), 0, 0, 0, 0, 1 / f.tan, 0, 0, 0, 0, -(zf + zn) / (zf - zn), -1, 0, 0, -2 * zf * zn / (zf - zn), 0]);
      const shift = [cx - eye[0], cy - eye[1], -eye[2]], mod = (a, m) => a - m * Math.floor(a / m), base = [mod(cx / CELL, 4096), mod(cy / CELL, 4096)]; stats.draws = stats.tris = 0;
      const z0 = Math.min(0, zlo[0] * f.relief + zlo[1] * f.rough) - .5 + shift[2], z1 = Math.max(0, zhi[0] * f.relief + zhi[1] * f.rough) + .5 + shift[2];
      const setGround = (u, v, p) => { gl.useProgram(u.p); gl.uniformMatrix4fv(u.view, false, v); gl.uniformMatrix4fv(u.proj, false, p); gl.uniform2iv(u.base, base); gl.uniform2f(u.scale, f.relief, f.rough); gl.uniform3fv(u.shift, shift); gl.bindVertexArray(gvao); };
      const setParts = (u, v, p) => { gl.useProgram(u.p); gl.uniformMatrix4fv(u.view, false, v); gl.uniformMatrix4fv(u.proj, false, p); };
      // a mirrored copy belongs to the right side; each mesh keeps one buffer, so the copies of both sides go in together, left first
      const sets = new Map(); for (const b of f.batches) if (b.n) { const s = sets.get(b.name) ?? sets.set(b.name, [null, null]).get(b.name); s[+b.mirrored] = b; }
      for (const [name, s] of sets) { const g = meshes.get(name), n = (s[0]?.n ?? 0) + (s[1]?.n ?? 0); gl.bindBuffer(gl.ARRAY_BUFFER, g.bufs[2]); gl.bufferData(gl.ARRAY_BUFFER, n * 48, gl.DYNAMIC_DRAW); let o = 0; for (const b of s) if (b) { gl.bufferSubData(gl.ARRAY_BUFFER, o, b.d, 0, b.n * 12); o += b.n * 48; } }
      const drawParts = u => {
        for (const [name, s] of sets) {
          const g = meshes.get(name); gl.uniform1f(u.soft, g.soft); gl.bindVertexArray(g.vao); gl.bindBuffer(gl.ARRAY_BUFFER, g.bufs[2]); let o = 0;
          s.forEach((b, side) => { if (!b) return; for (let i = 0; i < 4; ++i) gl.vertexAttribPointer(3 + i, 3, gl.FLOAT, false, 48, o + i * 12); gl.frontFace(side ? gl.CW : gl.CCW); gl.drawElementsInstanced(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0, b.n); o += b.n * 48; ++stats.draws; stats.tris += g.n / 3 * b.n; });
        } gl.frontFace(gl.CCW);
      };
      // ---- shadows: 0 the car, 1 the ground around it
      const cas = new Float32Array(32), car = [f.car[0] - eye[0], f.car[1] - eye[1], f.car[2] - eye[2]]; gl.viewport(0, 0, size, size); gl.enable(gl.POLYGON_OFFSET_FILL);
      for (const c of [0, 1]) {
        const R = c ? (lean ? 15 : 23) : 4.7, D = c ? 60 : 12, st = 2 * R / size, wx = Math.round(dot(f.car, sr) / st) * st - dot(eye, sr), wy = Math.round(dot(f.car, su) / st) * st - dot(eye, su), wz = dot(car, S);
        const v = new Float32Array([sr[0], su[0], S[0], 0, sr[1], su[1], S[1], 0, sr[2], su[2], S[2], 0, -wx, -wy, -wz, 1]), p = new Float32Array([1 / R, 0, 0, 0, 0, 1 / R, 0, 0, 0, 0, -1 / D, 0, 0, 0, 0, 1]);
        for (let k = 0; k < 4; ++k) { cas[c * 16 + k * 4] = .5 * v[k * 4] / R + (k === 3 ? .5 : 0); cas[c * 16 + k * 4 + 1] = .5 * v[k * 4 + 1] / R + (k === 3 ? .5 : 0); cas[c * 16 + k * 4 + 2] = -.5 * v[k * 4 + 2] / D + (k === 3 ? .5 : 0); cas[c * 16 + k * 4 + 3] = k === 3 ? 1 : 0; }
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb[c]); gl.clear(gl.DEPTH_BUFFER_BIT); gl.polygonOffset(c ? 2 : 1.5, c ? 3 : 3);
        gl.disable(gl.CULL_FACE); if (!c) { setParts(partDark, v, p); drawParts(partDark); } gl.enable(gl.CULL_FACE);
        if (c) { setGround(groundDark, v, p); for (const b of blocks) if (!b.L) { gl.drawElements(gl.TRIANGLES, b.n, gl.UNSIGNED_INT, b.first * 4); ++stats.draws; stats.tris += b.n / 3; } }
      }
      gl.disable(gl.POLYGON_OFFSET_FILL); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, f.w, f.h); gl.clear(gl.DEPTH_BUFFER_BIT);
      // ---- picture
      const seen = .8; for (const u of [ground, part, skyP]) { gl.useProgram(u.p); gl.uniform1f(u.seen, seen); if (u.cascade) { gl.uniformMatrix4fv(u.cascade, false, cas); gl.uniform2f(u.texel, 1 / size, 1 / size); } }
      setParts(part, view, proj); drawParts(part);
      setGround(ground, view, proj); gl.uniform4f(ground.look, LOOK.asphalt[f.kind], LOOK.gravel[f.kind], LOOK.grid[f.kind], LOOK.lines[f.kind]); gl.uniform2f(ground.home, mod(cx, 512), mod(cy, 512)); gl.uniform1f(ground.lane, mod(cx, 9));
      const tx = .8 * cx - .6 * cy, ty = .6 * cx + .8 * cy; gl.uniform2fv(ground.off, [cx * .42, cy * .42, cx * .294, cy * .294, tx * .02691, ty * .02691, tx * .3159, ty * .3159].map(v => mod(v, 1)));
      const planes = [[1 / (f.tan * asp), 0], [-1 / (f.tan * asp), 0], [0, 1 / f.tan], [0, -1 / f.tan]].map(([a, b]) => [0, 1, 2].map(i => a * view[i * 4] + b * view[i * 4 + 1] - view[i * 4 + 2]));
      for (const b of blocks) {
        const x0 = b.x0 + shift[0], y0 = b.y0 + shift[1];
        if (planes.some(p => p[0] * (p[0] > 0 ? x0 + b.w : x0) + p[1] * (p[1] > 0 ? y0 + b.w : y0) + p[2] * (p[2] > 0 ? z1 : z0) < 0)) continue;
        gl.drawElements(gl.TRIANGLES, b.n, gl.UNSIGNED_INT, b.first * 4); ++stats.draws; stats.tris += b.n / 3;
      }
      gl.bindVertexArray(empty); gl.useProgram(skyP.p); gl.uniformMatrix4fv(skyP.view, false, view); gl.uniform2f(skyP.lens, f.tan * asp, f.tan); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.depthMask(true); gl.depthFunc(gl.LESS);
      if (f.lineCount) {
        gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.useProgram(lineP.p); gl.uniformMatrix4fv(lineP.view, false, view); gl.uniformMatrix4fv(lineP.proj, false, proj); gl.uniform2f(lineP.px, 2 * f.dpr / f.w, 2 * f.dpr / f.h);
        gl.bindVertexArray(lvao); gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, f.lines); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, f.lineCount); gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
      }
      gl.bindVertexArray(null);
    },
  };
}
