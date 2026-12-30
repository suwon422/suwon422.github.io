// WebGL2 view of the desert: ground clipmap with walked grains and pressed marks, the car, plants, everything in the air, and the picture made of it.
// Clipmap, shadow maps and part meshes come from ../../../MECH_SUSPENSION_WEB_01 (render.js).
import * as G from './shaders.js';
const { LT, LEVELS, CELL, SUN: S } = G;
export const look = (eye, to) => {                                               // view rotation only: the eye stays at the origin
  let f = [to[0] - eye[0], to[1] - eye[1], to[2] - eye[2]], l = Math.hypot(...f); f = f.map(v => v / l);
  let r = [f[1], -f[0], 0]; l = Math.hypot(...r) || 1; r = r.map(v => v / l); const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, 0, 0, 0, 1]);
};
export function makeView(canvas, own, dress, skins) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' }); if (!gl) throw Error('This browser does not support WebGL2.');
  if (!gl.getExtension('EXT_color_buffer_float')) throw Error('This graphics card cannot draw to float pictures (EXT_color_buffer_float).');
  const program = (vs, fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); p[t] = h; } gl.linkProgram(p); return p; };
  const finish = p => {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error('Shader error: ' + (gl.getShaderInfoLog(p[gl.VERTEX_SHADER]) || gl.getShaderInfoLog(p[gl.FRAGMENT_SHADER]) || gl.getProgramInfoLog(p)));
    const u = { p }; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name; u[n.replace('[0]', '')] = gl.getUniformLocation(p, n); } return u;
  };
  const pv = G.partVS(own.length), P = Object.fromEntries(Object.entries({ ground: [G.GROUND_VS, G.GROUND_FS], groundDark: [G.GROUND_VS, G.NONE_FS], part: [pv, G.partFS(dress)], partDark: [pv, G.NONE_FS], plant: [G.PLANT_VS, G.PLANT_FS], plantDark: [G.PLANT_VS, G.PLANT_DARK], sky: [G.SKY_VS, G.SKY_FS], stamp: [G.STAMP_VS, G.STAMP_FS], grain: [G.GRAIN_VS, G.GRAIN_FS], clod: [G.CLOD_VS, G.CLOD_FS], dust: [G.DUST_VS, G.DUST_FS], sheet: [G.SHEET_VS, G.SHEET_FS], join: [G.FULL_VS, G.JOIN_FS], blur: [G.FULL_VS, G.BLUR_FS], down: [G.FULL_VS, G.DOWN_FS], post: [G.FULL_VS, G.POST_FS] }).map(([k, a]) => [k, program(...a)]));
  for (const k in P) P[k] = finish(P[k]);

  // ---- textures: every one keeps its unit
  let units = 0; const unit = {}, aniso = gl.getExtension('EXT_texture_filter_anisotropic'), T2 = gl.TEXTURE_2D, TA = gl.TEXTURE_2D_ARRAY;
  const make = (name, target = T2) => { const t = gl.createTexture(); unit[name] = units++; gl.activeTexture(gl.TEXTURE0 + unit[name]); gl.bindTexture(target, t); return t; }, par = (t, o) => { for (const k in o) gl.texParameteri(t, gl['TEXTURE_' + k], gl[o[k]]); };
  for (const [n, f, q] of [['height', gl.RG32F, 'NEAREST'], ['grad', gl.RGBA16F, 'LINEAR'], ['masks', gl.RGBA8, 'LINEAR'], ['cavity', gl.RG16F, 'LINEAR']]) { make(n, TA); gl.texStorage3D(TA, 1, f, LT, LT, LEVELS); par(TA, { MIN_FILTER: q, MAG_FILTER: q }); }
  const size = 2048, sm = make('shadowMap', TA), fbo = () => gl.createFramebuffer(), fb = [0, 1, 2].map(fbo); gl.texStorage3D(TA, 1, gl.DEPTH_COMPONENT24, size, size, 3); par(TA, { COMPARE_MODE: 'COMPARE_REF_TO_TEXTURE', MIN_FILTER: 'LINEAR', MAG_FILTER: 'LINEAR', WRAP_S: 'CLAMP_TO_EDGE', WRAP_T: 'CLAMP_TO_EDGE' });
  fb.forEach((f, i) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, sm, 0, i); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); });
  const N = 4096, marks = ['near', 'mid'].map(n => { const t = make(n), f = fbo(); gl.texStorage2D(T2, 13, gl.RGB10_A2, N, N); par(T2, { MIN_FILTER: 'LINEAR_MIPMAP_LINEAR' }); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, T2, t, 0); gl.clearColor(.5, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.generateMipmap(T2); return { f, u: unit[n] }; });
  make('land'); gl.texStorage2D(T2, 11, gl.RGBA16F, 1024, 1024); par(T2, { MIN_FILTER: 'LINEAR_MIPMAP_LINEAR' }); let landOn = 0;
  const load = async url => { const r = await fetch(url); if (!r.ok) throw Error(url + ' ' + r.status); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); };
  const image = async (name, url, srgb, clamp) => { make(name); const u = unit[name], b = await load(url); gl.activeTexture(gl.TEXTURE0 + u); gl.texImage2D(T2, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, b); gl.generateMipmap(T2); par(T2, { MIN_FILTER: 'LINEAR_MIPMAP_LINEAR', ...(clamp && { WRAP_S: 'CLAMP_TO_EDGE', WRAP_T: 'CLAMP_TO_EDGE' }) }); if (aniso && srgb) gl.texParameterf(T2, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); };
  const packed = async (name, urls) => {                                         // one grey picture per channel
    make(name); const u = unit[name], b = await Promise.all(urls.map(load)), w = b[0].width, h = b[0].height, c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }), o = new Uint8Array(w * h * 4);
    b.forEach((m, k) => { c.globalCompositeOperation = 'copy'; c.drawImage(m, 0, 0); const d = c.getImageData(0, 0, w, h).data; for (let i = k, j = 0; j < d.length; i += 4, j += 4) o[i] = d[j]; }); return [u, w, h, o];
  };
  const put = ([u, w, h, o], clamp) => { gl.activeTexture(gl.TEXTURE0 + u); gl.texImage2D(T2, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, o); gl.generateMipmap(T2); par(T2, { MIN_FILTER: 'LINEAR_MIPMAP_LINEAR', ...(clamp && { WRAP_S: 'CLAMP_TO_EDGE', WRAP_T: 'CLAMP_TO_EDGE' }) }); };
  const puff = async i => {                                                      // right, left, up + density
    make('a' + i); const u = unit['a' + i], [a, d] = await Promise.all([load(`data/puff${i}a.webp`), load(`data/puff${i}d.webp`)]), w = a.width, c = new OffscreenCanvas(w, w).getContext('2d', { willReadFrequently: true }); c.drawImage(a, 0, 0); const o = c.getImageData(0, 0, w, w); c.drawImage(d, 0, 0); const q = c.getImageData(0, 0, w, w).data; for (let j = 0; j < q.length; j += 4) o.data[j + 3] = q[j]; put([u, w, w, new Uint8Array(o.data.buffer)], true);
  };
  const images = () => Promise.all([...['sand', 'grav', 'trail'].map(n => image(n + 'C', `data/${n}_c.webp`, true)), image('rockC', 'data/rock_c.webp', true), packed('grains', ['sand', 'grav', 'trail'].map(n => `data/${n}_h.webp`)).then(p => put(p)), ...['splat', 'roll', 'slide', 'churn'].map(n => image('stamp_' + n, `data/${n}.webp`)), puff(0), puff(1), image('b0', 'data/puff0b.webp', false, true), image('b1', 'data/puff1b.webp', false, true), image('spray', 'data/spray.webp', false, true), image('tall', 'data/tall.webp', true), image('dry', 'data/dry.webp', true)]);

  const skin = async base => {                                                   // the car: colour + occlusion, normal + roughness + metal, one pair a sheet
    make('skin', TA); const u = unit.skin, n = matchMedia('(pointer:coarse)').matches ? 1024 : 2048, b = await Promise.all(skins.flatMap(s => ['_c', '_n'].map(async k => { const r = await fetch(base + s + k + '.webp'); if (!r.ok) throw Error(s + k + ' ' + r.status); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', resizeWidth: n, resizeHeight: n }); })));
    gl.activeTexture(gl.TEXTURE0 + u); gl.texStorage3D(TA, Math.log2(n) - 3, gl.RGBA8, n, n, b.length); b.forEach((m, i) => { gl.texSubImage3D(TA, 0, 0, 0, i, n, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, m); m.close(); }); gl.generateMipmap(TA); par(TA, { MIN_FILTER: 'LINEAR_MIPMAP_LINEAR' }); if (aniso) gl.texParameterf(TA, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  };

  // ---- targets that follow the size of the window: many samples -> one, half size dust, the picture on its way out
  const R = { w: 0 }, scene = fbo(), rbC = gl.createRenderbuffer(), rbD = gl.createRenderbuffer(), samples = Math.min(4, Math.max(0, ...gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)));
  const pic = (name, w, h, fmt, filter = 'LINEAR') => { if (R[name]) gl.deleteTexture(R[name].t); const had = unit[name]; let t; if (had === undefined) t = make(name); else { t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + had); gl.bindTexture(T2, t); } gl.texStorage2D(T2, 1, fmt, w, h); par(T2, { MIN_FILTER: filter, MAG_FILTER: filter, WRAP_S: 'CLAMP_TO_EDGE', WRAP_T: 'CLAMP_TO_EDGE' });
    const f = R[name]?.f ?? fbo(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); if (fmt === gl.DEPTH_COMPONENT24) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, T2, t, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); } else gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, T2, t, 0); R[name] = { t, f, w, h }; };
  const fit = (w, h) => {
    if (R.w === w && R.h === h) return; R.w = w; R.h = h; const h2 = v => Math.max(1, v >> 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene); for (const [rb, f, a] of [[rbC, gl.RGBA16F, gl.COLOR_ATTACHMENT0], [rbD, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) { gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, f, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, a, gl.RENDERBUFFER, rb); }
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER); if (ok !== gl.FRAMEBUFFER_COMPLETE) throw Error('Picture buffer ' + ok);
    pic('hdr', w, h, gl.RGBA16F); pic('depth', w, h, gl.DEPTH_COMPONENT24, 'NEAREST'); pic('half', h2(w), h2(h), gl.RGBA16F, 'NEAREST'); pic('flat', w, h, gl.RGBA16F); pic('b_1', w >> 2, h >> 2, gl.RGBA16F); pic('b_2', w >> 4, h >> 4, gl.RGBA16F); pic('b_3', w >> 6, h >> 6, gl.RGBA16F);
  };

  // ---- ground mesh: nested rings of Q x Q cells, cut in blocks for culling
  const Q = 384, SNAP = 8, B = Q / 4, blocks = [], V = [], I = [];
  for (let L = 0; L < LEVELS; ++L) {
    const top = LEVELS - 1, id = new Int32Array((Q + 1) * (Q + 1)).fill(-1);
    const vert = (i, j) => { const e = L < top && (i === 0 || j === 0 || i === Q || j === Q); if (e) { if (i === 0 || i === Q) j &= ~1; if (j === 0 || j === Q) i &= ~1; } const k = j * (Q + 1) + i; if (id[k] < 0) { id[k] = V.length / 4; V.push(i - Q / 2, j - Q / 2, L, +e); } return id[k]; };
    const tri = (a, b, c) => { if (a !== b && b !== c && a !== c) I.push(a, b, c); };
    for (let y = 0; y < 4; ++y) for (let x = 0; x < 4; ++x) {
      if (L && x > 0 && x < 3 && y > 0 && y < 3) continue; const first = I.length, s = CELL * 2 ** L;
      for (let j = y * B; j < y * B + B; ++j) for (let i = x * B; i < x * B + B; ++i) { const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), d = vert(i, j + 1); if (i + j & 1) { tri(a, b, c); tri(a, c, d); } else { tri(a, b, d); tri(b, c, d); } }
      blocks.push({ first, n: I.length - first, L, x0: (x * B - Q / 2) * s, y0: (y * B - Q / 2) * s, w: B * s });
    }
  }
  const buffer = (d, t = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); return b; }, attr = (i, n, type, norm, stride, at, div = 0) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, type, norm, stride, at); gl.vertexAttribDivisor(i, div); };
  const vao = set => { const a = gl.createVertexArray(); gl.bindVertexArray(a); set(); gl.bindVertexArray(null); return a; }, empty = gl.createVertexArray();
  const gvao = vao(() => { buffer(new Int16Array(V)); buffer(new Uint32Array(I), gl.ELEMENT_ARRAY_BUFFER); gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 4, gl.SHORT, 0, 0); });
  const flow = (stride, set) => { const b = gl.createBuffer(); return { b, stride, n: 0, a: vao(() => { set?.pre?.(); gl.bindBuffer(gl.ARRAY_BUFFER, b); set.at(); }) }; }, fill = (f, data, n) => { f.n = n; if (n) { gl.bindBuffer(gl.ARRAY_BUFFER, f.b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); } };
  const F = gl.FLOAT, stampFlow = flow(24, { at() { attr(0, 4, F, false, 24, 0); attr(1, 2, F, false, 24, 16); } }), dustFlow = flow(64, { at() { for (const i of [0, 1, 2]) attr(i, 4, F, false, 64, i * 16, 1); attr(3, 1, F, false, 64, 48, 1); } }), sheetFlow = flow(64, { at() { for (const i of [0, 1, 2]) attr(i, 4, F, false, 64, i * 16, 1); attr(3, 2, F, false, 64, 48, 1); } }), grainFlow = flow(32, { at() { attr(0, 4, F, false, 32, 0, 1); attr(1, 3, F, false, 32, 16, 1); attr(2, 4, gl.UNSIGNED_BYTE, true, 32, 28, 1); } });
  const lump = (() => {                                                          // a lump: an icosahedron, split once, dented
    const t = (1 + 5 ** .5) / 2, v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]], f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]], o = [];
    const n = p => { const l = Math.hypot(...p), q = p.map(c => c / l), d = 1 + .22 * Math.sin(q[0] * 5.1 + 1) * Math.sin(q[1] * 4.3 + 2) + .16 * Math.sin(q[2] * 7.7 + q[0] * 3); return q.map(c => c * d); }, m = (a, b) => a.map((c, i) => (c + b[i]) / 2);
    for (const [a, b, c] of f.map(t => t.map(i => v[i]))) { const x = m(a, b), y = m(b, c), z = m(c, a); for (const t of [[a, x, z], [x, b, y], [z, y, c], [x, y, z]]) for (const p of t) o.push(...n(p)); } return new Float32Array(o);
  })(), clodFlow = flow(32, { pre() { buffer(lump); attr(0, 3, F, false, 12, 0); }, at() { attr(1, 4, F, false, 32, 0, 1); attr(2, 3, F, false, 32, 16, 1); attr(3, 4, gl.UNSIGNED_BYTE, true, 32, 28, 1); } });

  // ---- meshes: parts of the car, plants
  const unzip = async url => { const r = await fetch(url); if (!r.ok) throw Error(url + ' ' + r.status); return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }, meshes = new Map(), plants = new Map();
  const pack = async url => {
    const u = await unzip(url), hl = new DataView(u.buffer).getUint32(0, true); let p = 4 + hl; const planes = (n, w) => { const o = new Uint8Array(n * w); for (let c = 0; c < w; ++c) { let q = 0; for (let i = 0; i < n; ++i) o[i * w + c] = q = q + u[p++] & 255; } return o; };
    for (const [name, nv, ni, ext, x, y, z, w = 12, iw = 2] of JSON.parse(new TextDecoder().decode(u.subarray(4, 4 + hl)))) { const vb = planes(nv, w), ib = planes(ni, iw); meshes.set(name, { n: ni, wide: iw === 4, box: [x, y, z, ext], vao: vao(() => { buffer(vb); buffer(ib, gl.ELEMENT_ARRAY_BUFFER); attr(0, 3, gl.UNSIGNED_SHORT, true, w, 0); gl.enableVertexAttribArray(1); gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_SHORT, w, 6); attr(2, 2, gl.SHORT, true, w, 8); if (w > 12) attr(3, 2, gl.UNSIGNED_SHORT, true, w, 12); }) }); }
  };
  const garden = { cells: new Map(), out: new Map() }, KIND = ['Tall0', 'Tall1', 'Tall2', 'Tall3', 'Dry0', 'Dry1', 'Dry2', 'Stone0', 'Stone1', 'Stone2', 'Stone3'], REACH = k => k < 4 ? 260 : k < 7 ? 130 : 70;
  const plant = async url => {
    const u = await unzip(url), hl = new DataView(u.buffer).getUint32(0, true), vb = buffer(u.subarray(4 + hl)); let first = 0;
    for (const [name, n, e] of JSON.parse(new TextDecoder().decode(u.subarray(4, 4 + hl)))) { const f0 = first * 16, b = gl.createBuffer(); plants.set(name, { n, e, b, list: new Float32Array(8 * 64), k: 0, tint: /Tall/.test(name) ? [.86, .66, .44, 0] : /Dry/.test(name) ? [1.6, 1.15, .75, 0] : [1.18, .92, .76, 1], leaf: /Tall/.test(name) ? 'tall' : 'dry', vao: vao(() => { gl.bindBuffer(gl.ARRAY_BUFFER, vb); attr(0, 4, gl.SHORT, true, 16, f0); attr(1, 2, gl.SHORT, true, 16, f0 + 8); attr(2, 4, gl.BYTE, true, 16, f0 + 12); gl.bindBuffer(gl.ARRAY_BUFFER, b); attr(3, 4, F, false, 32, 0, 1); attr(4, 4, F, false, 32, 16, 1); }) }); first += n; }
  };
  const sow = d => { for (let i = 0; i < d.length; i += 8) { const k = (Math.floor(d[i + 1] / 16) & 31) * 32 + (Math.floor(d[i] / 16) & 31); if (!garden.cells.has(k)) garden.cells.set(k, []); garden.cells.get(k).push(d.subarray(i, i + 8)); } };
  const gather = (eye, keep, fine) => {                                          // which plants to draw, how detailed
    for (const g of plants.values()) g.k = 0; const ci = Math.floor(eye[0] / 16), cj = Math.floor(eye[1] / 16);
    for (let j = cj - 17; j <= cj + 17; ++j) for (let i = ci - 17; i <= ci + 17; ++i) {
      const c = garden.cells.get((j & 31) * 32 + (i & 31)); if (!c || !keep(i * 16 - eye[0], j * 16 - eye[1], 16)) continue;
      for (const a of c) {
        const x = a[0] + 512 * Math.round((i * 16 + 8 - a[0]) / 512) - eye[0], y = a[1] + 512 * Math.round((j * 16 + 8 - a[1]) / 512) - eye[1], k = a[7], d = Math.hypot(x, y) / (.55 + .45 * Math.min(a[3], 1.6)); if (d > REACH(k)) continue;
        const g = plants.get(KIND[k] + (k > 6 ? d < fine * .6 ? '_0' : d < fine * 2 ? '_1' : '_2' : d < fine * .55 ? '_0' : d < fine * 2 ? '_1' : '_2')); if (!g) continue; if (g.k * 8 + 8 > g.list.length) { const n = new Float32Array(g.list.length * 2); n.set(g.list); g.list = n; }
        g.list.set([x, y, a[2] - eye[2], a[3], a[4], a[5], a[6], fract(a[0] * 7.13 + a[1] * 3.71)], g.k++ * 8);
      }
    }
  }, fract = v => v - Math.floor(v);
  const drawPlants = u => { for (const g of plants.values()) if (g.k) { gl.bindBuffer(gl.ARRAY_BUFFER, g.b); gl.bufferData(gl.ARRAY_BUFFER, g.list.subarray(0, g.k * 8), gl.STREAM_DRAW); gl.uniform1f(u.size, g.e); gl.uniform4fv(u.tint, g.tint); gl.uniform1i(u.leaf, unit[g.leaf]); gl.bindVertexArray(g.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, g.n, g.k); ++stats.draws; stats.tris += g.n / 3 * g.k; } };

  // ---- what never changes
  const mats = new Float32Array(own.length * 8); own.forEach(([r, g, b, m, k, w], i) => { const d = 1 - .38 * w; mats.set([r * d, g * d, b * d, m, Math.min(1, k * (1 + .5 * w)), 0, 0, 0], i * 8); }); gl.useProgram(P.part.p); gl.uniform4fv(P.part.mats, mats);
  const wire = () => { for (const u of Object.values(P)) { gl.useProgram(u.p); for (const n in unit) if (u[n]) gl.uniform1i(u[n], unit[n]); if (u.texel) gl.uniform3f(u.texel, 1 / size, 0, 0); } const set = (u, n, k) => { gl.useProgram(P[u].p); gl.uniform1i(P[u][n], unit[k]); }; set('join', 'dust', 'half'); set('sheet', 'haze_', 'half'); set('blur', 'pic', 'hdr'); set('post', 'pic', 'flat'); set('post', 'b1', 'b_2'); set('post', 'b2', 'b_3'); };
  const sr = [S[1], -S[0], 0].map((v, _, a) => v / Math.hypot(...a)), su = [sr[1] * -S[2] - sr[2] * -S[1], sr[2] * -S[0] - sr[0] * -S[2], sr[0] * -S[1] - sr[1] * -S[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], mod = (a, m) => a - m * Math.floor(a / m);
  const stats = { draws: 0, tris: 0, gpu: 0 }, wide = { at: null, age: 0 }, prev = { eye: null, m: null }; let wired = false, zlo = [0, 0], zhi = [0, 0];
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; ++c) for (let r = 0; r < 4; ++r) for (let k = 0; k < 4; ++k) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2'), asked = [];

  return {
    gl, stats, pack, images, skin, plant, sow, meshes, unit, cut() { prev.eye = null; wide.at = null; },
    range(lo, hi) { zlo = lo; zhi = hi; },
    upload(L, x, y, n, heights, grads, masks, cavity) { for (const [u, f, t, d] of [['height', gl.RG, F, heights], ['grad', gl.RGBA, gl.HALF_FLOAT, grads], ['masks', gl.RGBA, gl.UNSIGNED_BYTE, masks], ['cavity', gl.RG, gl.HALF_FLOAT, cavity]]) if (d) { gl.activeTexture(gl.TEXTURE0 + unit[u]); gl.texSubImage3D(TA, 0, x, y, L, n, n, 1, f, t, d); } },
    // the whole map at half a metre: one 64 x 64 block (slope x, slope y, rock, hollow), or the end of it
    far(x, y, d) { gl.activeTexture(gl.TEXTURE0 + unit.land); if (d) gl.texSubImage2D(T2, 0, x, y, 64, 64, gl.RGBA, F, d); else { gl.generateMipmap(T2); landOn = 1e-3; } },
    // marks: squares to wipe, then triangles by kind, for window w
    print(w, win, dirty, tris) {
      const m = marks[w], s = N / win; gl.bindFramebuffer(gl.FRAMEBUFFER, m.f); gl.viewport(0, 0, N, N); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); if (dirty.length) { gl.enable(gl.SCISSOR_TEST); gl.clearColor(.5, 0, 0, 1); for (const k of dirty) { gl.scissor(k % win * s, Math.floor(k / win) * s, s, s); gl.clear(gl.COLOR_BUFFER_BIT); } gl.disable(gl.SCISSOR_TEST); }
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.useProgram(P.stamp.p);
      for (const [k, n] of [[3, 'churn'], [0, 'splat'], [2, 'slide'], [1, 'roll']]) if (tris[k].length) { fill(stampFlow, tris[k], tris[k].length / 6); gl.uniform1i(P.stamp.stamp, unit['stamp_' + n]); gl.bindVertexArray(stampFlow.a); gl.drawArrays(gl.TRIANGLES, 0, stampFlow.n); }
      gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0 + m.u); gl.generateMipmap(T2); gl.bindVertexArray(null);
    },
    air(dust, sheets, grains, clods) { fill(dustFlow, dust, dust.length / 16); fill(sheetFlow, sheets, sheets.length / 16); fill(grainFlow, grains, grains.length / 8); fill(clodFlow, clods, clods.length / 8); },
    // f: {w, h, eye, to | view, tan, car [x y z yaw], relief, rough, parts [{mesh, m, clear}], steps, rays, blur, seen}
    draw(f) {
      if (!wired) { fit(f.w, f.h); wire(); wired = true; } fit(f.w, f.h); let ask; if (timer && asked.length < 4) { ask = gl.createQuery(); gl.beginQuery(timer.TIME_ELAPSED_EXT, ask); }
      const { eye } = f, cx = Math.round(f.car[0] / SNAP) * SNAP, cy = Math.round(f.car[1] / SNAP) * SNAP, view = f.view ?? look(eye, f.to), asp = f.w / f.h, zn = .06, zf = 4200, proj = new Float32Array([1 / (f.tan * asp), 0, 0, 0, 0, 1 / f.tan, 0, 0, 0, 0, -(zf + zn) / (zf - zn), -1, 0, 0, -2 * zf * zn / (zf - zn), 0]), lens = [-zf * zn / (zf - zn), zf / (zf - zn)];
      const shift = [cx - eye[0], cy - eye[1], -eye[2]], base = [mod(cx / CELL, 4096), mod(cy / CELL, 4096)]; stats.draws = stats.tris = 0;
      const z0 = zlo[0] * f.relief + zlo[1] * f.rough - .5 + shift[2], z1 = zhi[0] * f.relief + zhi[1] * f.rough + .5 + shift[2];
      const cam = (u, v, p) => { gl.useProgram(u.p); gl.uniformMatrix4fv(u.view, false, v); gl.uniformMatrix4fv(u.proj, false, p); };
      const setGround = (u, v, p) => { cam(u, v, p); gl.uniform2iv(u.base, base); gl.uniform2f(u.scale, f.relief, f.rough); gl.uniform3fv(u.shift, shift); gl.uniform2f(u.home, cx, cy); gl.uniform2f(u.car, f.car[0], f.car[1]); gl.bindVertexArray(gvao); }, block = b => { gl.drawElements(gl.TRIANGLES, b.n, gl.UNSIGNED_INT, b.first * 4); ++stats.draws; stats.tris += b.n / 3; };
      const drawParts = (u, glass = false) => {
        for (const { mesh, m, clear = false } of f.parts) {
          const g = meshes.get(mesh); if (!g || clear !== glass) continue; const det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
          gl.frontFace(det < 0 ? gl.CW : gl.CCW); gl.uniformMatrix4fv(u.model, false, m); gl.uniform4fv(u.box, g.box); gl.bindVertexArray(g.vao); gl.drawElements(gl.TRIANGLES, g.n, g.wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0); ++stats.draws; stats.tris += g.n / 3;
        } gl.frontFace(gl.CCW);
      };
      gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.depthFunc(gl.LESS); gl.depthMask(true); gl.disable(gl.BLEND);
      // ---- shadows: 0 the car alone, 1 land and plants around it, 2 the same but wide, drawn anew only when the car has moved on
      const cas = new Float32Array(48); gl.viewport(0, 0, size, size); gl.enable(gl.POLYGON_OFFSET_FILL); const redo = !wide.at || Math.hypot(wide.at[0] - f.car[0], wide.at[1] - f.car[1]) > 12; if (redo) wide.at = [f.car[0], f.car[1], f.car[2]];
      for (const c of [0, 1, 2]) {
        const at = c === 2 ? wide.at : f.car, r = [3.4, 23, 120][c], D = [9, 260, 260][c], st = 2 * r / size, wx = Math.round(dot(at, sr) / st) * st - dot(eye, sr), wy = Math.round(dot(at, su) / st) * st - dot(eye, su), wz = dot([at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]], S);
        const v = new Float32Array([sr[0], su[0], S[0], 0, sr[1], su[1], S[1], 0, sr[2], su[2], S[2], 0, -wx, -wy, -wz, 1]), p = new Float32Array([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -1 / D, 0, 0, 0, 0, 1]);
        for (let k = 0; k < 4; ++k) { const e = k === 3 ? .5 : 0; cas[c * 16 + k * 4] = .5 * v[k * 4] / r + e; cas[c * 16 + k * 4 + 1] = .5 * v[k * 4 + 1] / r + e; cas[c * 16 + k * 4 + 2] = -.5 * v[k * 4 + 2] / D + e; cas[c * 16 + k * 4 + 3] = +(k === 3); }
        if (c === 2 && !redo) continue; gl.bindFramebuffer(gl.FRAMEBUFFER, fb[c]); gl.clear(gl.DEPTH_BUFFER_BIT); gl.polygonOffset(c ? 2 : 1.5, 3); gl.disable(gl.CULL_FACE); if (!c) { cam(P.partDark, v, p); drawParts(P.partDark); }
        if (c) { gather(eye, (x, y, w) => Math.hypot(x + w / 2 + eye[0] - at[0], y + w / 2 + eye[1] - at[1]) < r + 14, c === 1 ? 14 : 0); cam(P.plantDark, v, p); drawPlants(P.plantDark); gl.enable(gl.CULL_FACE); setGround(P.groundDark, v, p); for (const b of blocks) if (b.L < 4) {                     // the land that lies towards the sun, too: hills throw their shade from far away
          const x = b.x0 + shift[0] + b.w / 2, y = b.y0 + shift[1] + b.w / 2, zm = (z0 + z1) / 2, e = b.w / 2, h = (z1 - z0) / 2; if (Math.abs(x * sr[0] + y * sr[1] + zm * sr[2] - wx) < r + e * (Math.abs(sr[0]) + Math.abs(sr[1])) + h * Math.abs(sr[2]) && Math.abs(x * su[0] + y * su[1] + zm * su[2] - wy) < r + e * (Math.abs(su[0]) + Math.abs(su[1])) + h * Math.abs(su[2])) block(b);
        } }
      }
      gl.disable(gl.POLYGON_OFFSET_FILL); gl.enable(gl.CULL_FACE);
      // ---- solid things
      gl.bindFramebuffer(gl.FRAMEBUFFER, scene); gl.viewport(0, 0, f.w, f.h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); for (const k of ['ground', 'part', 'plant', 'clod', 'grain', 'sheet']) if (P[k].cascade) { gl.useProgram(P[k].p); gl.uniformMatrix4fv(P[k].cascade, false, cas); }
      cam(P.part, view, proj); gl.uniform1f(P.part.clear, 0); gl.disable(gl.CULL_FACE); drawParts(P.part); gl.enable(gl.CULL_FACE);
      const planes = [[1 / (f.tan * asp), 0], [-1 / (f.tan * asp), 0], [0, 1 / f.tan], [0, -1 / f.tan]].map(([a, b]) => [0, 1, 2].map(i => a * view[i * 4] + b * view[i * 4 + 1] - view[i * 4 + 2])), seen = (x, y, w, lo = z0, hi = z1) => !planes.some(p => p[0] * (p[0] > 0 ? x + w : x) + p[1] * (p[1] > 0 ? y + w : y) + p[2] * (p[2] > 0 ? hi : lo) < 0);
      if (!f.bare) { gl.disable(gl.CULL_FACE); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); gather(eye, (x, y, w) => seen(x - 2, y - 2, w + 4), 26); cam(P.plant, view, proj); drawPlants(P.plant); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.enable(gl.CULL_FACE); }
      if (clodFlow.n) { cam(P.clod, view, proj); gl.bindVertexArray(clodFlow.a); gl.drawArraysInstanced(gl.TRIANGLES, 0, lump.length / 3, clodFlow.n); }
      if (grainFlow.n) { gl.disable(gl.CULL_FACE); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); cam(P.grain, view, proj); gl.uniform1f(P.grain.px, 2 * f.tan / f.h); gl.bindVertexArray(grainFlow.a); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, grainFlow.n); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.enable(gl.CULL_FACE); }
      setGround(P.ground, view, proj); gl.uniform1f(P.ground.eyeZ, eye[2]); if (landOn) landOn = Math.min(1, landOn + .02); gl.uniform1f(P.ground.landOn, landOn); gl.uniform4f(P.ground.under, f.car[0] - eye[0], f.car[1] - eye[1], f.car[2] - eye[2], f.car[3]); gl.uniform1i(P.ground.steps, f.steps); gl.uniform1i(P.ground.rays, f.rays); for (const b of blocks) if (seen(b.x0 + shift[0], b.y0 + shift[1], b.w)) block(b);
      gl.bindVertexArray(empty); gl.useProgram(P.sky.p); gl.uniformMatrix4fv(P.sky.view, false, view); gl.uniform2f(P.sky.lens, f.tan * asp, f.tan); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.depthFunc(gl.LESS);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.colorMask(true, true, true, false); cam(P.part, view, proj); gl.uniform1f(P.part.clear, 1); gl.disable(gl.CULL_FACE); drawParts(P.part, true); gl.colorMask(true, true, true, true); gl.disable(gl.BLEND);
      for (const [to, bit] of [['hdr', gl.COLOR_BUFFER_BIT], ['depth', gl.DEPTH_BUFFER_BIT]]) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, R[to].f); gl.blitFramebuffer(0, 0, f.w, f.h, 0, 0, f.w, f.h, bit, gl.NEAREST); } gl.bindFramebuffer(gl.FRAMEBUFFER, scene); gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
      // ---- dust at half size, then the sheets of dirt over it
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); const onto = t => { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null); gl.viewport(0, 0, t ? t.w : f.w, t ? t.h : f.h); }, full = () => { gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3); };
      if (dustFlow.n) {
        onto(R.half); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); cam(P.dust, view, proj); gl.uniformMatrix4fv(P.dust.hull, false, f.hull); gl.uniform2fv(P.dust.lens, lens); gl.uniform2f(P.dust.size, R.half.w, R.half.h); gl.bindVertexArray(dustFlow.a); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, dustFlow.n);
        onto(R.hdr); gl.colorMask(true, true, true, false); gl.useProgram(P.join.p); gl.uniform2fv(P.join.lens, lens); gl.uniform2f(P.join.half_, R.half.w, R.half.h); full();
      }
      if (sheetFlow.n) { onto(R.hdr); gl.colorMask(true, true, true, false); cam(P.sheet, view, proj); gl.uniformMatrix4fv(P.sheet.hull, false, f.hull); gl.uniform2fv(P.sheet.lens, lens); gl.uniform2f(P.sheet.size, f.w, f.h); gl.bindVertexArray(sheetFlow.a); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sheetFlow.n); }
      gl.colorMask(true, true, true, true); gl.disable(gl.BLEND);
      // ---- motion of the camera, glow, film
      const now = mul(proj, view), e = prev.eye ?? eye; onto(R.flat); gl.useProgram(P.blur.p); gl.uniform2fv(P.blur.lens, lens); gl.uniform2f(P.blur.tanv, f.tan * asp, f.tan); gl.uniformMatrix4fv(P.blur.view, false, view); gl.uniformMatrix4fv(P.blur.was, false, prev.m && prev.eye ? prev.m : now); gl.uniform3f(P.blur.went, eye[0] - e[0], eye[1] - e[1], eye[2] - e[2]); gl.uniform1f(P.blur.shutter, f.blur); full(); prev.eye = [...eye]; prev.m = now;
      gl.useProgram(P.down.p); for (const [from, to] of [['flat', 'b_1'], ['b_1', 'b_2'], ['b_2', 'b_3']]) { onto(R[to]); gl.uniform1i(P.down.pic, unit[from]); gl.uniform2f(P.down.px, 1 / R[from].w, 1 / R[from].h); full(); }
      onto(null); gl.useProgram(P.post.p); gl.uniform2f(P.post.px, 1 / f.w, 1 / f.h); gl.uniform1f(P.post.seen, f.seen); full(); gl.bindVertexArray(null);
      if (ask) { gl.endQuery(timer.TIME_ELAPSED_EXT); asked.push(ask); } if (asked.length && gl.getQueryParameter(asked[0], gl.QUERY_RESULT_AVAILABLE)) { const q = asked.shift(); if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) { const t = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; stats.gpu += (t - stats.gpu) * (stats.gpu ? .05 : 1); } gl.deleteQuery(q); }
    },
  };
}
