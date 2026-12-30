import { compactGeometry } from '../forest-mobile.js';
import { sidebar, keyTaken } from '../blender-ui/ui.js';
import * as W from './shaders.js';
import SKIN from './materials.js';
import dirt from './dirt.js';

// Mountain Climb in the browser. The renderer is the one of ../forest-path/ (WebGPU); trail, plants and buggy are those of the Unreal version, the physics is its C++ (climb.wasm).
const $ = s => document.querySelector(s), Q = new URLSearchParams(location.search);
const say = (t, p) => { $('#msg').textContent = t; if (p != null) $('#bar i').style.width = p * 100 + '%'; };
const fail = t => { $('#load').hidden = false; $('#load').classList.add('err'); $('#msg').textContent = t; throw new Error(t); };
addEventListener('unhandledrejection', e => { if (!$('#load').hidden) fail('Could not start: ' + (e.reason?.message || e.reason)); });
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), rad = Math.PI / 180;

// ------------------------------------------------ device
if (!navigator.gpu) fail('This page needs WebGPU. Please open it in a current Chrome or Edge.');
const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }) || fail('No WebGPU graphics device found. Please turn on hardware acceleration in the browser.');
const touch = matchMedia('(pointer: coarse)').matches;
const mobile = Q.has('low') || touch || !adapter.features.has('texture-compression-bc');
const lim = adapter.limits, feats = mobile ? [] : ['texture-compression-bc']; if (adapter.features.has('timestamp-query')) feats.push('timestamp-query');
const dev = await adapter.requestDevice({ requiredFeatures: feats, requiredLimits: { maxBufferSize: Math.min(lim.maxBufferSize, 2 ** 30), maxStorageBufferBindingSize: Math.min(lim.maxStorageBufferBindingSize, 2 ** 30) } });
const errors = []; dev.onuncapturederror = e => { if (errors.length < 20) { errors.push(e.error.message); console.error(e.error.message); } };
dev.lost.then(i => { if (i.reason !== 'destroyed') fail('The graphics device was reset. Please reload the page. (' + i.message + ')'); });
const canvas = $('canvas'), ctx = canvas.getContext('webgpu'), fmt = navigator.gpu.getPreferredCanvasFormat();
ctx.configure({ device: dev, format: fmt, alphaMode: 'opaque', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
const BU = GPUBufferUsage, TU = GPUTextureUsage;
const buf = (size, usage) => dev.createBuffer({ size: Math.ceil(size / 4) * 4, usage });
const upload = (data, usage) => { const b = buf(data.byteLength, usage | BU.COPY_DST); const n = data.byteLength & ~3; dev.queue.writeBuffer(b, 0, data.buffer || data, data.byteOffset || 0, n); if (n < data.byteLength) { const t = new Uint8Array(4); t.set(new Uint8Array(data.buffer || data, (data.byteOffset || 0) + n)); dev.queue.writeBuffer(b, n, t); } return b; };

// ------------------------------------------------ assets
const pack = await fetch('data/pack.json').then(r => r.json()), mo = (await import('./meshopt.js')).MeshoptDecoder; await mo.ready;
let got = 0;
async function bin(url, late) { // late: arrives while the scene is running, so no progress and no fatal error
  const r = await fetch('data/' + url + '.gz'); if (!r.ok) { if (late) throw new Error(url + ' ' + r.status); fail('Could not load ' + url); }
  const count = new TransformStream({ transform(v, k) { if (!late) { got += v.length; say('Loading the forest', Math.min(.8, got / pack.first * .8)); } k.enqueue(v); } });
  return new Response(r.body.pipeThrough(count).pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
const dl = { geo: bin('geo.json').then(b => JSON.parse(new TextDecoder().decode(b))), land: bin('land.bin'), g0: bin('geo.0'), base: bin(mobile ? 'tex/mobile.bin' : 'tex/base.bin'), wasm: fetch('climb.wasm').then(r => r.arrayBuffer()).then(b => WebAssembly.compile(b)) };
const [geo, mats] = await Promise.all([dl.geo, fetch('data/materials.json').then(r => r.json())]); Object.assign(mats, SKIN);
const usedMats = new Set([...geo.chunks.map(c => c.mat), ...Object.values(geo.meshes).map(m => m.mat).filter(Boolean), 'M_Ground', 'M_CanopyTurn', 'M_LaurelTurn', 'M_Oak', 'M_FernCalm', 'M_ShrubTurn', 'M_GrassTurn', 'M_Sorrel', 'M_dry_branches_medium_01', 'M_bark_debris_01', 'M_Dead30', 'M_Dead12']);

// ------------------------------------------------ pipelines
const VS = GPUShaderStage.VERTEX, FSg = GPUShaderStage.FRAGMENT, CS = GPUShaderStage.COMPUTE;
const smpA = dev.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 });
const lin = dev.createSampler({ magFilter: 'linear', minFilter: 'linear' }), linW = dev.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat' }), cmp = dev.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' });
const L0 = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: VS | FSg, buffer: {} }] });
const L2 = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: VS, buffer: { hasDynamicOffset: true, minBindingSize: 48 } }, { binding: 1, visibility: VS, buffer: { type: 'read-only-storage' } }] });
const vbl = [{ arrayStride: 20, attributes: [{ shaderLocation: 0, offset: 0, format: 'unorm16x4' }, { shaderLocation: 1, offset: 8, format: 'snorm8x4' }, { shaderLocation: 2, offset: 12, format: 'unorm16x2' }, { shaderLocation: 3, offset: 16, format: 'unorm8x4' }] },
  { arrayStride: 4, stepMode: 'instance', attributes: [{ shaderLocation: 4, offset: 0, format: 'uint32' }] }];
const GF = ['rgba8unorm-srgb', 'rgb10a2unorm', 'rgba8unorm', 'rgba16float'], M = {};
const pipes = Promise.all([...usedMats].map(async name => {
  const m = mats[name], mod = dev.createShaderModule({ code: W.materialModule(m, name), label: name });
  const info = (await mod.getCompilationInfo()).messages.filter(x => x.type === 'error'); if (info.length) { console.error(name, info.map(i => i.lineNum + ': ' + i.message).join('\n')); errors.push(name + ' ' + info[0].message); return; }
  const L1 = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: FSg, sampler: {} }, ...m.tex.map((_, i) => ({ binding: i + 1, visibility: FSg, texture: {} }))] });
  const layout = dev.createPipelineLayout({ bindGroupLayouts: [L0, L1, L2] }), prim = { topology: 'triangle-list', cullMode: 'none', frontFace: 'ccw' };
  const shadow = (bias, slope) => dev.createRenderPipelineAsync({ label: name + ' depth', layout, vertex: { module: mod, entryPoint: 'vsd', buffers: vbl }, fragment: m.mask ? { module: mod, entryPoint: 'fsd', targets: [] } : undefined, primitive: prim, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: bias, depthBiasSlopeScale: slope } });
  const [g, s] = await Promise.all([dev.createRenderPipelineAsync({ label: name, layout, vertex: { module: mod, entryPoint: 'vs', buffers: vbl }, fragment: { module: mod, entryPoint: 'fs', targets: GF.map(format => ({ format })) }, primitive: prim, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' } }), shadow(2, 1.6)]);
  M[name] = { g, s, order: m.mask ? 1 : 0, tex: m.tex, L1 };
}));
const cullMod = dev.createShaderModule({ code: W.CULL });
const LC = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: CS, buffer: { hasDynamicOffset: true } }, { binding: 1, visibility: CS, buffer: { type: 'read-only-storage' } }, { binding: 2, visibility: CS, buffer: { type: 'storage' } }, { binding: 3, visibility: CS, buffer: { type: 'storage' } }] });
const cullP = dev.createComputePipeline({ layout: dev.createPipelineLayout({ bindGroupLayouts: [LC] }), compute: { module: cullMod, entryPoint: 'main' } });

const HDR = 'rgba16float', T = (sampleType = 'float', viewDimension = '2d') => ({ texture: { sampleType, viewDimension } }), UB = { buffer: {} }, RO = { buffer: { type: 'read-only-storage' } }, RW = { buffer: { type: 'storage' } };
function pass(code, entries, target, { fs = 'fs', cs } = {}) {
  const e = Object.entries(entries).map(([b, r]) => ({ binding: +b, visibility: cs ? CS : FSg | VS, ...r })), l = dev.createBindGroupLayout({ entries: e }), module = dev.createShaderModule({ code }), layout = dev.createPipelineLayout({ bindGroupLayouts: [l] });
  // uniform/storage in vertex stage is harmless for read-only bindings used by fullscreen passes
  const mk = cs ? ep => dev.createComputePipeline({ layout, compute: { module, entryPoint: ep } }) : ep => dev.createRenderPipeline({ layout, vertex: { module, entryPoint: 'fsq' }, fragment: { module, entryPoint: ep, targets: [{ format: target }] } });
  const p = cs ? Object.fromEntries(cs.map(c => [c, mk(c)])) : mk(fs);
  return { p, bg: res => dev.createBindGroup({ layout: l, entries: Object.entries(res).map(([b, r]) => ({ binding: +b, resource: r })) }) };
}
const S = { sampler: {} }, SC = { sampler: { type: 'comparison' } };
const Pao = pass(W.AO, { 0: UB, 1: T('depth'), 2: T('unfilterable-float') }, 'rg16float');
const Plight = pass(W.LIGHT.replace('__SEP__', (+(Q.get('sep') ?? .35)).toFixed(3)), { 0: UB, 1: T(), 2: T(), 3: T(), 4: T(), 5: T('depth'), 6: T(), 7: T('depth', '2d-array'), 8: T('depth', '2d-array'), 9: SC, 10: RO, 11: RO, 12: T(), 13: S, 14: T('float', '3d') }, HDR);
const fogL = { 0: UB, 1: { storageTexture: { access: 'write-only', format: HDR, viewDimension: '3d' } }, 2: T('float', '3d'), 3: S, 7: T('depth', '2d-array'), 8: T('depth', '2d-array'), 9: SC, 10: RO, 11: RO };
const Pfog = pass(W.FOG, fogL, null, { cs: ['scatter', 'integrate'] });
const Ptaa = pass(W.TAA, { 0: UB, 1: T(), 2: T(), 3: T(), 4: T('depth'), 5: S, 6: RO }, HDR);
const Pexp = pass(W.EXPO, { 0: T(), 1: RW, 2: RW, 3: UB }, null, { cs: ['hist', 'solve'] });
const Pdown = pass(W.BLOOM, { 0: T(), 1: S }, HDR, { fs: 'down' }), Pup = pass(W.BLOOM, { 0: T(), 1: S }, HDR, { fs: 'up' });
{ // additive upsample
  const module = dev.createShaderModule({ code: W.BLOOM }), l = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: FSg, texture: {} }, { binding: 1, visibility: FSg, sampler: {} }] });
  Pup.p = dev.createRenderPipeline({ layout: dev.createPipelineLayout({ bindGroupLayouts: [l] }), vertex: { module, entryPoint: 'fsq' }, fragment: { module, entryPoint: 'up', targets: [{ format: HDR, blend: { color: { srcFactor: 'constant', dstFactor: 'constant', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'zero' } } }] } });
  Pup.bg = r => dev.createBindGroup({ layout: l, entries: [0, 1].map(b => ({ binding: b, resource: r[b] })) });
}
const Ptone = pass(W.TONE.replace('__SHADOW__', (+(Q.get('dark') ?? .68)).toFixed(3)).replace('__LIGHT__', (+(Q.get('bright') ?? .55)).toFixed(3)), { 0: UB, 1: T(), 2: T(), 3: S, 4: RO, 5: T(), 6: T() }, 'rgba8unorm'), Pleaf = pass(W.LEAF, { 0: T() }, fmt);

// ------------------------------------------------ sky and sun: UE SkyAtmosphere parameters, marched on the CPU
const sunDir = geo.sun.d.map(x => -x), sky = (() => {
  const Rg = 6360, Rt = 6420, bR = [.175287, .409607, 1].map(x => x * .0331), mS = .003996, mE = .00444, oz = [.000650, .001881, .000085];
  const dens = h => [Math.exp(-h / 8), Math.exp(-h / 1.2), Math.max(0, 1 - Math.abs(h - 25) / 15)];
  const ext = d => bR.map((b, i) => b * d[0] + mE * d[1] + oz[i] * d[2]);
  const hit = (h, mu, R) => { const r = Rg + h, b = r * mu, D = R * R - r * r + b * b; return D < 0 ? -1 : -b + Math.sqrt(D); };
  const trans = (h, mu) => { const L = hit(h, mu, Rt), n = 24, o = [0, 0, 0]; for (let i = 0; i < n; i++) { const t = (i + .5) / n * L, r = Rg + h, hh = Math.sqrt(r * r + t * t + 2 * r * t * mu) - Rg; const e = ext(dens(hh)); for (let k = 0; k < 3; k++) o[k] += e[k] * L / n; } return o.map(x => Math.exp(-x)); };
  const E = geo.sun.c.map(c => c * geo.sun.i), mu = sunDir[2];
  const look = d => {
    const z = Math.max(d[2], .002), L = hit(.3, z, Rt), n = 32, c = d[0] * sunDir[0] + d[1] * sunDir[1] + z * sunDir[2], pr = .0596831 * (1 + c * c), g = .8, pm = .1193662 * (1 - g * g) * (1 + c * c) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * c, 1.5)), o = [0, 0, 0], T = [1, 1, 1];
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) ** 2 * L, t1 = ((i + 1) / n) ** 2 * L, t = (t0 + t1) / 2, r = Rg + .3, h = Math.sqrt(r * r + t * t + 2 * r * t * z) - Rg, D = dens(h), e = ext(D), ts = trans(Math.max(h, .01), mu);
      for (let k = 0; k < 3; k++) { const s = bR[k] * D[0], m = mS * D[1], ms = (s + m) * .0795775 * .32 /* multiple scattering + 0.4 ground bounce */; const a = Math.exp(-e[k] * (t1 - t0)); o[k] += T[k] * E[k] * ((s * pr + m * pm) * ts[k] + ms) * (1 - a) / Math.max(e[k], 1e-9); T[k] *= a; }
    } return o;
  };
  const w = 128, h = 64, px = new Float32Array(w * h * 4), sh = Array.from({ length: 9 }, () => [0, 0, 0]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const th = (y + .5) / h * Math.PI, ph = ((x + .5) / w - .5) * 2 * Math.PI, d = [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)], c = look(d); px.set([...c, 1], (y * w + x) * 4);
    if (d[2] < 0) continue; const da = 2 * Math.PI / w * Math.PI / h * Math.sin(th), [X, Y, Z] = d;
    const B = [.282095, .488603 * Y, .488603 * Z, .488603 * X, 1.092548 * X * Y, 1.092548 * Y * Z, .315392 * (3 * Z * Z - 1), 1.092548 * X * Z, .546274 * (X * X - Y * Y)];
    for (let i = 0; i < 9; i++) for (let k = 0; k < 3; k++) sh[i][k] += c[k] * B[i] * da;
  }
  // irradiance/pi SH evaluated with plain polynomials in the shader
  const A = [1, 2 / 3, 2 / 3, 2 / 3, .25, .25, .25, .25, .25], N = [.282095, .488603, .488603, .488603, 1.092548, 1.092548, .315392, 1.092548, .546274];
  const f16 = v => { const f = new Float32Array([v]), i = new Uint32Array(f.buffer)[0], e = (i >> 23 & 255) - 112; return e <= 0 ? 0 : e > 30 ? 0x7bff : e << 10 | i >> 13 & 1023; };
  const tex = dev.createTexture({ size: [w, h], format: HDR, usage: TU.TEXTURE_BINDING | TU.COPY_DST }); dev.queue.writeTexture({ texture: tex }, Uint16Array.from(px, f16), { bytesPerRow: w * 8 }, [w, h]);
  return { view: tex.createView(), sh: sh.map((c, i) => c.map((v, k) => v * A[i] * N[i] * [1, .92, .74][k])), sun: E.map((e, k) => e * trans(.3, mu)[k]) };
})();

const g0 = await dl.g0;
const parts = [...Object.values(geo.meshes), ...geo.chunks].map(m => ({ m, n: 0, lod: m.lod, s: null })); for (const q of parts) q.lod = [];
if (mobile) compactGeometry(pack, parts, g0);
const VB = buf(pack.vb, BU.VERTEX | BU.COPY_DST), IB = buf(pack.ib, BU.INDEX | BU.COPY_DST);
function* putGeo(b) { // pieces of [part, level, new vertices, bytes, bytes], coarse levels first
  const n = new Uint32Array(b, 0, 1)[0], H = new Uint32Array(b, 4, n * 5); let at = 4 + n * 20;
  for (let i = 0; i < H.length; i += 5) {
    const q = parts[H[i]], l = q.m.lod[H[i + 1]], nv = H[i + 2]; if (nv) { const v = new Uint8Array(nv * 20); mo.decodeVertexBuffer(v, nv, 20, new Uint8Array(b, at, H[i + 3])); dev.queue.writeBuffer(VB, (q.m.v + q.n) * 20, v); q.n += nv; } at += H[i + 3];
    const x = new Uint8Array(Math.ceil(l[1] / 2) * 4); mo.decodeIndexBuffer(x.subarray(0, l[1] * 2), l[1], 2, new Uint8Array(b, at, H[i + 4])); dev.queue.writeBuffer(IB, l[0] * 2, x); at += H[i + 4];
    q.lod = [l, ...q.lod]; if (q.s) q.s.lod = q.lod; yield;
  }
}
for (const _ of putGeo(g0));
const textures = {}, small = {}, FM = mobile ? ['rgba8unorm-srgb', 'rg8unorm', 'rgba8unorm', 'r8unorm'] : ['bc7-rgba-unorm-srgb', 'bc5-rg-unorm', 'bc1-rgba-unorm', 'bc4-r-unorm'], BS = mobile ? [4, 2, 4, 1] : [16, 16, 8, 8], block = mobile ? 1 : 4;
function* putMips(t, b, o, [w, h, , f], from, to) { for (let m = from; m < to; m++) { const bw = Math.ceil((w >> m) / block), bh = Math.ceil((h >> m) / block); dev.queue.writeTexture({ texture: t, mipLevel: m }, b, { offset: o, bytesPerRow: bw * BS[f] }, [bw * block, bh * block]); o += bw * bh * BS[f]; yield; } }
const newTex = (w, h, mips, f) => dev.createTexture({ size: [w, h], format: FM[f], mipLevelCount: mips, usage: TU.TEXTURE_BINDING | TU.COPY_DST });
{ // small mips of every texture in one file
  const b = await dl.base; let o = 0; for (const n of pack.tex) { const h = new Uint32Array(b, o, 6), [w, hh, mips, f, skip, len] = h; o += 24; const t = newTex(w >> skip, hh >> skip, mips - skip, f); for (const _ of putMips(t, b, o, [w >> skip, hh >> skip, 0, f], 0, mips - skip)); textures[n] = t.createView(); if (skip) small[n] = { h, t, b: b.slice(o, o + len) }; o += len; }
}
const frameU = buf(1024, BU.UNIFORM | BU.COPY_DST), CSM = mobile ? 1024 : 2048, csmTex = dev.createTexture({ size: [CSM, CSM, 3], format: 'depth32float', usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING });
const ground = dirt({ dev, mobile, lin, bin, frameU, shadow: csmTex.createView({ dimension: '2d-array' }), cmp, origin: -144 }); textures.T_Near = ground.near; textures.T_Far = ground.far;
say('Preparing materials', .82); await pipes; if (errors.length) fail('Shader error: ' + errors[0]);
const bindMat = m => { m.bg = dev.createBindGroup({ layout: m.L1, entries: [{ binding: 0, resource: smpA }, ...m.tex.map((t, i) => ({ binding: i + 1, resource: textures[t] }))] }); }; for (const n in M) bindMat(M[n]);
// the rest of the packed build, after the first picture: a few ms of uploads at a time
const more = { left: pack.geo - 1 + Object.keys(small).length };
async function sharpen() {
  const get = async u => { for (let i = 0; ; i++) try { return await bin(u, true); } catch (e) { if (i === 3) throw e; await new Promise(r => setTimeout(r, 1500 * (i + 1))); } };
  let t0 = performance.now(); const slow = async it => { for (const _ of it) if (performance.now() - t0 > 3) { await new Promise(r => setTimeout(r, 12)); t0 = performance.now(); } };
  const geom = async () => { const f = i => { const p = i < pack.geo ? get('geo.' + i) : null; p?.catch(() => {}); return p; }; let a = f(1), b = f(2); for (let i = 1; i < pack.geo; i++) { await slow(putGeo(await a)); dirtyGroups = true; more.left--; a = b; b = f(i + 2); } };
  const q = pack.tex.filter(n => small[n]), texs = async () => { while (q.length) { const n = q.shift(), { h, t: old, b: sb } = small[n], b = await get(`tex/${n}.bin`), t = newTex(...h); await slow(putMips(t, b, 0, h, 0, h[4])); await slow(putMips(t, sb, 0, h, h[4], h[2])); textures[n] = t.createView(); for (const k in M) if (M[k].tex.includes(n)) bindMat(M[k]); delete small[n]; more.left--; dev.queue.onSubmittedWorkDone().then(() => old.destroy()); } };
  for (const r of await Promise.allSettled([geom(), texs(), texs(), texs()])) if (r.reason) console.warn('Some detail files did not arrive: ' + r.reason.message);
}

// ------------------------------------------------ scene storage
class Arena { // dynamic-offset uniform slots
  constructor(n, stride) { this.st = stride; this.b = buf(n * stride, BU.UNIFORM | BU.COPY_DST); this.free = []; this.top = 0; this.n = n; }
  put(d) { const i = this.free.pop() ?? this.top++; if (i >= this.n) throw new Error('arena full'); dev.queue.writeBuffer(this.b, i * this.st, d); return i; }
  del(i) { this.free.push(i); }
}
const draws = new Arena(4096, 256), drawData = m => new Float32Array([...m.lo, 0, ...m.ps, 0, ...m.ul, ...m.us]);
const idInst = upload(new Float32Array([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, .5, 1e9]), BU.STORAGE), idIdx = upload(new Uint32Array(1), BU.VERTEX);
const drawBG = inst => dev.createBindGroup({ layout: L2, entries: [{ binding: 0, resource: { buffer: draws.b, size: 48 } }, { binding: 1, resource: { buffer: inst } }] });
const staticBG = drawBG(idInst);
const statics = []; // {mat, slot, vb, ib, u32, base, lod, lo, hi, sh, cull}
const addStatic = (m, x) => { const s = { mat: m.mat, slot: draws.put(drawData(m)), lo: m.lo, hi: m.lo.map((v, k) => v + m.ps[k]), cull: 0, sh: true, ...x }; statics.push(s); return s; };
for (const q of parts.slice(-geo.chunks.length)) { const c = q.m; q.s = addStatic(c, { vb: VB, ib: IB, fmt: 'uint16', base: c.v, lod: q.lod, sh: !!c.sh, wind: !!mats[c.mat].wpo }); }

const NV = 4, byMesh = new Map(parts.map(q => [q.m, q])); // cull views: camera, 3 cascades
const groups = new Map(); let visBuf = [], argBuf = [], argTpl, cullBG = null, cullU = buf(256 * 1024, BU.UNIFORM | BU.COPY_DST), dirtyGroups = true;
function group(mesh, mat, sh) {
  const k = mesh + '|' + mat + '|' + (sh ? 1 : 0); let g = groups.get(k);
  if (!g) { const m = geo.meshes[mesh]; if (!m) throw new Error('mesh ' + mesh); g = { mesh: m, mat, sh, cap: 0, n: 0, holes: [], slot: draws.put(drawData(m)), cen: m.lo.map((v, i) => v + m.ps[i] / 2), rad: Math.hypot(...m.ps) / 2 }; groups.set(k, g); dirtyGroups = true; }
  return g;
}
function addInst(g, data) { // returns region
  const n = data.length / 12; let h = g.holes.findIndex(r => r.n >= n), at;
  if (h >= 0) { const r = g.holes[h]; at = r.at; if (r.n > n) g.holes[h] = { at: at + n, n: r.n - n }; else g.holes.splice(h, 1); }
  else {
    if (g.n + n > g.cap) { const cap = Math.ceil(Math.max(g.n + n, g.cap * 1.6, n)), b = buf(cap * 48, BU.STORAGE | BU.COPY_DST | BU.COPY_SRC); if (g.buf) { const e = dev.createCommandEncoder(); e.copyBufferToBuffer(g.buf, 0, b, 0, g.n * 48); dev.queue.submit([e.finish()]); g.old = g.buf; } g.buf = b; g.cap = cap; dirtyGroups = true; }
    at = g.n; g.n += n;
  }
  dev.queue.writeBuffer(g.buf, at * 48, data); return { g, at, n };
}
function delInst(r) { dev.queue.writeBuffer(r.g.buf, r.at * 48, new Float32Array(r.n * 12)); const H = r.g.holes; H.push({ at: r.at, n: r.n }); H.sort((a, b) => a.at - b.at); for (let i = H.length - 1; i > 0; i--) if (H[i - 1].at + H[i - 1].n === H[i].at) { H[i - 1].n += H[i].n; H.splice(i, 1); } const e = H.at(-1); if (e.at + e.n === r.g.n) { r.g.n = e.at; H.pop(); } }
let glist = [];
function rebuildGroups() {
  glist = [...groups.values()].filter(g => g.cap).sort((a, b) => M[a.mat].order - M[b.mat].order || (a.mat < b.mat ? -1 : 1)); let v = 0, a = 0;
  for (const g of glist) { g.vis = v; g.arg = a; g.lods = byMesh.get(g.mesh).lod; g.nl = g.lods.length; v += g.cap * g.nl; a += g.nl * 5; }
  const t = new Uint32Array(a); for (const g of glist) g.lods.forEach((l, i) => t.set([l[1], 0, l[0], g.mesh.v, 0], g.arg + i * 5));
  [...visBuf, ...argBuf].forEach(b => b.destroy()); argTpl?.destroy(); argTpl = upload(t, BU.COPY_SRC);
  visBuf = Array.from({ length: NV }, () => buf(v * 4, BU.STORAGE | BU.VERTEX)); argBuf = Array.from({ length: NV }, () => buf(a * 4, BU.STORAGE | BU.INDIRECT | BU.COPY_DST));
  for (const g of glist) { g.old?.destroy(); g.old = null; g.dbg = drawBG(g.buf); g.cbg = visBuf.map((vb, i) => dev.createBindGroup({ layout: LC, entries: [{ binding: 0, resource: { buffer: cullU, size: 192 } }, { binding: 1, resource: { buffer: g.buf } }, { binding: 2, resource: { buffer: vb } }, { binding: 3, resource: { buffer: argBuf[i] } }] })); }
  if (glist.length * NV * 256 > cullU.size) throw new Error('cull uniforms'); dirtyGroups = false; reset = 1;
}

// ------------------------------------------------ land: soil, rocks above it, masks, plants, trail (build/land.py)
const none = () => 0, m = (await WebAssembly.instantiate(await dl.wasm, { wasi_snapshot_preview1: { fd_close: none, fd_seek: none, fd_write: none } })).exports; m._initialize();
const mem = (T, p, n) => new T(m.memory.buffer, p, n), num = () => mem(Float64Array, m.num(), 64);
const land = await dl.land, LH = JSON.parse(new TextDecoder().decode(new Uint8Array(land, 4, new Uint32Array(land, 0, 1)[0]))), sect = (() => { let o = 4 + new Uint32Array(land, 0, 1)[0]; return LH.len.map(n => { const b = new Uint8Array(land, o, n); o += n; return b; }); })();
const SN = 2305, STEP = 12.5, X0 = LH.origin * 100, Z0 = LH.base * 100, soil = new Int32Array(SN * SN), masks = [];
function undo(b, n, o) { const hi = n * n; for (let j = 0, q = 0; j < n; j++) { let run = 0; for (let i = 0; i < n; i++, q++) { const z = b[q] | b[hi + q] << 8; run += z >>> 1 ^ -(z & 1); o[q] = run + (j ? o[q - n] : 0); } } return o; }
undo(sect[0], SN, soil); { const over = undo(sect[1], LH.side, new Int32Array(LH.side ** 2)), at = m.ground(), top = mem(Uint16Array, at, LH.side ** 2), n = LH.side; let row = new Int32Array(n), next = new Int32Array(n); const wide = (j, o) => { for (let i = 0; i < SN; i++) { const q = j * SN + i; o[i * 2] = soil[q]; if (i < SN - 1) o[i * 2 + 1] = soil[q] + soil[q + 1] >> 1; } return o; }; wide(0, row);
  for (let j = 0; j < SN; j++) { for (let i = 0, q = 2 * j * n; i < n; i++) top[q + i] = row[i] + 2 * over[q + i]; if (j === SN - 1) break; wide(j + 1, next); for (let i = 0, q = (2 * j + 1) * n; i < n; i++) top[q + i] = (row[i] + next[i] >> 1) + 2 * over[q + i]; [row, next] = [next, row]; } }
m.base(LH.origin, LH.base); const MN = 1153; for (let k = 0; k < 6; k++) { const b = sect[2].subarray(k * MN * MN, (k + 1) * MN * MN), o = new Int32Array(MN * MN); for (let j = 0, q = 0; j < MN; j++) { let run = 0; for (let i = 0; i < MN; i++, q++) { run += b[q] >>> 1 ^ -(b[q] & 1); o[q] = run + (j ? o[q - MN] : 0); } } masks.push(o); }
const floats = b => new Float32Array(land.slice(b.byteOffset, b.byteOffset + b.length)), route = floats(sect[4]), RN = route.length / 3, trunk = floats(sect[5]); mem(Float32Array, m.trunks(trunk.length / 4), trunk.length).set(trunk);
const routeAt = s => { const t = ((s % RN) + RN) % RN, i = Math.min(t | 0, RN - 1), j = (i + 1) % RN, a = t - i; return [0, 1, 2].map(k => route[i * 3 + k] * (1 - a) + route[j * 3 + k] * a); };
{ // ground: 16 x 16 squares of 18 m, four levels with skirts; the closest one only along the trail
  const LV = [2, 4, 8, 16], C = 144, verts = [], ix = []; let at = 0; const layout = (LL, start) => { let v = start; return LL.map(s => { const n = C / s + 1, l = { s, n, v }; v += n * n + 4 * n; return l; }); }, all = layout([...LV, 1], 0), size = all.at(-1).v + 145 * 145 + 580, small = all.at(-1).v;
  for (const l of all) { const { n, v, s } = l, o = []; for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = v + j * n + i; o.push(a, a + 1, a + n + 1, a, a + n + 1, a + n); } const sk = v + n * n, edge = [i => i, i => (n - 1) * n + i, i => i * n, i => i * n + n - 1]; edge.forEach((f, e) => { for (let i = 0; i < n - 1; i++) { const a = v + f(i), b = v + f(i + 1), c = sk + e * n + i; o.push(a, b, c, b, c + 1, c); } }); if (o.length & 1) o.push(0); l.first = at; l.count = 6 * (n - 1) ** 2 + 24 * (n - 1); ix.push(o); at += o.length; }
  const gib = upload(Uint16Array.from(ix.flat()), BU.INDEX), close = new Set(); if (!mobile) for (let i = 0; i < RN; i++) for (const dx of [-900, 0, 900]) for (const dy of [-900, 0, 900]) close.add(Math.floor((route[i * 3] + dx - X0) / 1800) + ',' + Math.floor((-route[i * 3 + 1] + dy - X0) / 1800));
  const list = []; let total = 0; for (let q = 0; q < 16; q++) for (let p = 0; p < 16; p++) { const c = close.has(p + ',' + q); list.push({ p, q, c, v: total }); total += c ? size : small; } const gvb = buf(total * 20, BU.VERTEX | BU.COPY_DST);
  const H = (i, j) => soil[clamp(j, 0, SN - 1) * SN + clamp(i, 0, SN - 1)], O8 = new Int8Array(2);
  const sub = new Uint8Array(size * 20), dv = new DataView(sub.buffer); let done = 0;
  for (const c of list) { let lo = 1e9, hi = -1e9; const i0 = c.p * C, j0 = c.q * C;
    const vert = (o, i, j, down) => { const I = i0 + i, J = j0 + j, h = H(I, J), z = Math.max(0, h - down); o *= 20; dv.setUint16(o, Math.round(i / C * 65535), true); dv.setUint16(o + 2, Math.round((C - j) / C * 65535), true); dv.setUint16(o + 4, z, true); dv.setUint16(o + 6, 65535, true); if (h < lo) lo = h; if (h > hi) hi = h;
      const gx = (H(I + 1, J) - H(I - 1, J)) * .2 / 25, gy = -(H(I, J + 1) - H(I, J - 1)) * .2 / 25, l = 1 + Math.abs(gx) + Math.abs(gy); dv.setInt8(o + 8, Math.round(-gx / l * 127)); dv.setInt8(o + 9, Math.round(-gy / l * 127)); dv.setInt8(o + 10, 127); dv.setInt8(o + 11, 0);
      const a = I >> 1, b = J >> 1, a1 = a + (I & 1), b1 = b + (J & 1), M = k => { const m = masks[k]; return (m[b * MN + a] + m[b * MN + a1] + m[b1 * MN + a] + m[b1 * MN + a1]) / 124; }; dv.setUint16(o + 12, M(4) * 65535, true); dv.setUint16(o + 14, M(5) * 65535, true); for (let k = 0; k < 4; k++) dv.setUint8(o + 16 + k, M(k) * 255); };
    for (const { s, n, v } of c.c ? all : all.slice(0, 4)) { for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) vert(v + j * n + i, i * s, j * s, 0); const sk = v + n * n; for (let i = 0; i < n; i++) { vert(sk + i, i * s, 0, 20 * s); vert(sk + n + i, i * s, C, 20 * s); vert(sk + 2 * n + i, 0, i * s, 20 * s); vert(sk + 3 * n + i, C, i * s, 20 * s); } }
    dev.queue.writeBuffer(gvb, c.v * 20, sub, 0, (c.c ? size : small) * 20); const x = X0 + i0 * STEP, y = -(X0 + j0 * STEP) - 1800, d = { mat: 'M_Ground', lo: [x, y, Z0], ps: [1800, 1800, 65535 * .2], ul: [0, 0], us: [1, 1] }, st = addStatic(d, { vb: gvb, ib: gib, fmt: 'uint16', base: c.v, lod: (c.c ? [all[4], ...all.slice(0, 4)] : all.slice(0, 4)).map((l, k) => [l.first, l.count, c.c ? [0, 1.1, 3.4, 9, 24][k] : [0, 3.4, 9, 24][k]]) }); st.lo = [x, y, Z0 + lo * .2 - 60]; st.hi = [x + 1800, y + 1800, Z0 + hi * .2 + 1];
    if (++done % 32 === 0) { say('Building the ground', .85 + .1 * done / 256); await new Promise(r => setTimeout(r)); } }
}
{ // plants
  const kind = [['stone', n => [[n, 'M_Stone']], 7000, 1], ['fir', n => ['trunk', 'bark', 'dead', 'twig'].map(k => n + '_' + k).filter(k => geo.meshes[k]).map(k => [k, geo.meshes[k].mat]), 0, 1], ['broad', (n, k) => [['Curved0' + k, 'M_Oak']], 0, 1], ['crown', () => [['SmallLeaves', 'M_CanopyTurn']], 0, 1], ['bush', () => [['SmallLeaves', 'M_LaurelTurn']], 7000, 1], ['fern', (n, k) => [['Part_0' + k, 'M_FernCalm']], 6500, 1], ['shrub', (n, k) => [['Part_0' + k, 'M_ShrubTurn']], 6000, 1], ['grass', (n, k) => [['Part_0' + k.padStart(2, '0'), 'M_GrassTurn']], 4000, 1], ['sorrel', (n, k) => [['Sorrel' + k, 'M_Sorrel']], 2600, 0], ['duff', (n, k) => [['Duff' + k, 'M_Dead30']], 3000, 0], ['fallen', (n, k) => [['Fallen' + k, 'M_Dead12']], 3000, 0], ['twig', (n, k) => [['dry_branches_medium_01_' + k, 'M_dry_branches_medium_01']], 3500, 1], ['bark', (n, k) => [['bark_debris_01_' + k, 'M_bark_debris_01']], 2600, 0]];
  let o = 0, seed = 7; for (const [name, n] of LH.plants) { const v = new Uint16Array(n * 10); for (let c = 0; c < 10; c++) { let r = 0; for (let i = 0; i < n; i++) { r = r + (sect[3][o + c * n + i] | sect[3][o + (10 + c) * n + i] << 8) & 65535; v[i * 10 + c] = r; } } o += n * 20;
    const [pre, parts_, far, sh] = kind.find(k => name.startsWith(k[0])), a = new Float32Array(n * 12), cull = far ? far * (mobile ? .55 : 1) : 1e9; for (let i = 0; i < n; i++) { const q = v.subarray(i * 10, i * 10 + 10); seed = seed * 16807 % 2147483647; a.set([q[0] / 65535 * 28800 - 14400, q[1] / 65535 * 28800 - 14400, q[2] / 65535 * 9000 - 3000, ...[3, 4, 5, 6].map(k => (q[k] - 32768) / 32767), q[7] / 16384, q[9] / 16384, q[8] / 16384, seed / 2147483647, cull], i * 12); }
    for (const [mesh, mat] of parts_(name, name.slice(pre.length))) addInst(group(mesh, mat, !!sh), a); }
}

// ------------------------------------------------ buggy
const SETS = { // names, ranges and defaults of Settings.cpp
  power: 1, grip: 1, steer: 1, spring: 1, damping: 1, level: 0, down: 0, crawl: 18, rear: 1, four: 1, lock: 1, dirt: 1, voice: 0, seat: 1, far: 7, engine: .7, forest: .65, sens: 1, invert: 1 }, set = { ...SETS }, KEY = 'mountain-climb';
try { for (const [k, v] of Object.entries(JSON.parse(localStorage[KEY] || '{}'))) if (k in set && Number.isFinite(v)) set[k] = v; } catch { } const save = () => { try { localStorage[KEY] = JSON.stringify(set); } catch { } };
const tuneCar = () => { num().set([set.rear, set.four, set.lock, set.spring, set.damping, set.down, set.level, set.steer, set.power, set.grip]); m.setup(); };
const P = { cam: [0, 0, 0], b: null, fov: 74, tfov: 85 }, car = { p: [0, 0, 0], q: [0, 0, 0, 1], speed: 0, gear: 1, rpm: 0, down: 0, slip: 0, over: 0 };
function read() { m.state(); const n = num(); car.p = [n[0], n[1], n[2]]; car.q = [n[3], n[4], n[5], n[6]]; [car.speed, car.gear, car.rpm, car.down, car.slip, car.over, car.bumps, car.fails, car.aid, car.limit, car.full] = n.subarray(7, 18); }
let mark = +(Q.get('s') ?? 0), cut = true; const yawAt = s => { const a = routeAt(s + 1), b = routeAt(s - 1); return Math.atan2(a[1] - b[1], a[0] - b[0]); };
tuneCar(); { const p = routeAt(mark); m.place(p[0], p[1], yawAt(mark)); } read();
const names = new TextDecoder().decode(mem(Uint8Array, m.text(), m.parts())).trim().split('\n'), movers = [], lost = []; names.forEach((n, i) => { for (const k of n === 'Interior' ? [n, 'Seat', 'Driver'] : [n]) { const l = Object.keys(geo.meshes).filter(q => q.startsWith(`B:${k}:`)); if (!l.length) lost.push(k); for (const q of l) movers.push({ i, k, q: byMesh.get(geo.meshes[q]), mat: geo.meshes[q].mat, slot: draws.put(drawData(geo.meshes[q])) }); } }); if (lost.length) errors.push('missing parts ' + lost);
const carBuf = buf(names.length * 96, BU.STORAGE | BU.COPY_DST), carBG = drawBG(carBuf), seq = upload(Uint32Array.from({ length: names.length * 2 }, (_, i) => i), BU.VERTEX), carNow = new Float32Array(names.length * 24); movers.sort((a, b) => a.mat < b.mat ? -1 : 1);
function poseCar() { const n = m.pose(), k = mem(Float32Array, m.mats(), n * 8); for (let i = 0; i < n; i++) { const o = i * 24; carNow.copyWithin(o + 12, o, o + 12); carNow.set(k.subarray(i * 8, i * 8 + 7), o); carNow.set([1, 1, k[i * 8 + 7], .5, 1e9], o + 7); if (cut) carNow.copyWithin(o + 12, o, o + 12); } dev.queue.writeBuffer(carBuf, 0, carNow); }
const close = new Float32Array(48), wheels = []; let speedV = [0, 0, 0]; // where tyres and belly are, for the shade under them
function readWheels() { const a = mem(Float32Array, m.wheels(), 83), v = (i, k) => [a[i * 20 + k], a[i * 20 + k + 1], a[i * 20 + k + 2]]; for (let i = 0; i < 4; i++) { wheels[i] = { on: a[i * 20] > 0, load: a[i * 20 + 1], p: v(i, 2), n: v(i, 5), f: v(i, 8), s: v(i, 11), u: [0, 0, 0], o: [0, 0, 0] }; close.set(v(i, 14), i * 4); close.set(v(i, 17), 16 + i * 4); } speedV = [a[80], a[81], a[82]]; close.set(car.p, 32); [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((x, i) => close.set(Qv(car.q, x), 36 + i * 4)); }
function drawCar(p, mat, cam, lodK, depthOnly) {
  const d = Math.max(20, Math.hypot(cam[0] - car.p[0], cam[1] - car.p[1], cam[2] - car.p[2]) - 220); p.setVertexBuffer(1, seq);
  for (const v of movers) { if (!depthOnly && set.seat === 0 && v.k === 'Driver') continue; mat(v.mat); p.setBindGroup(2, carBG, [v.slot * 256]); let l = v.q.lod[0]; for (const x of v.q.lod) if (x[2] * lodK < d) l = x; p.drawIndexed(l[1], 1, l[0], v.q.m.v, v.i * 2); if (!depthOnly) { tris += l[1] / 3; calls++; } }
}

const lightBuf = buf(144, BU.STORAGE), cellBuf = buf(256 * 64 * 4, BU.STORAGE), noSpots = dev.createTexture({ size: [4, 4, 2], format: 'depth32float', usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING }); // no lamps here
// ------------------------------------------------ targets
const csmV = [0, 1, 2].map(i => csmTex.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 }));
const fog3 = [0, 1, 2].map(() => dev.createTexture({ size: [160, 90, 64], dimension: '3d', format: HDR, usage: TU.STORAGE_BINDING | TU.TEXTURE_BINDING }).createView());
const viewU = Array.from({ length: NV }, () => { const b = buf(416, BU.UNIFORM | BU.COPY_DST); return { b, bg: dev.createBindGroup({ layout: L0, entries: [{ binding: 0, resource: { buffer: b } }] }) }; });
const exB = upload(new Float32Array([5, .06]), BU.STORAGE | BU.COPY_SRC), hiB = buf(256, BU.STORAGE), exU = buf(32, BU.UNIFORM | BU.COPY_DST);
let R = null, reset = 1, scale = +(Q.get('scale') || 1);
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, mobile ? 1.25 : 2), fixed = Q.get('res')?.split('x').map(Number); let w = fixed ? fixed[0] : canvas.clientWidth * dpr, h = fixed ? fixed[1] : canvas.clientHeight * dpr; const mx = +(Q.get('max') || (mobile ? 960 : 2560)), extent = mobile ? Math.max(w, h) : w; if (extent > mx) { h *= mx / extent; w *= mx / extent; } w = Math.max(64, Math.floor(w * scale / 2) * 2); h = Math.max(64, Math.floor(h * scale / 2) * 2); if (R && R.w === w && R.h === h) return;
  R?.all.forEach(t => t.destroy()); canvas.width = w; canvas.height = h; const all = [], t = (format, ww = w, hh = h) => { const x = dev.createTexture({ size: [Math.max(1, ww), Math.max(1, hh)], format, usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING }); all.push(x); return x.createView(); };
  R = { w, h, all, gb: GF.map(f => t(f)), dep: t('depth32float'), ao: t('rg16float', w >> 1, h >> 1), hdr: t(HDR), taa: [t(HDR), t(HDR)], blo: [1, 2, 3, 4, 5, 6].map(i => t(HDR, w >> i, h >> i)), ldr: t('rgba8unorm') }; R.bas = t(HDR, w >> 5, h >> 5);
  const U = { buffer: frameU }, csA = csmTex.createView({ dimension: '2d-array' }), spA = noSpots.createView({ dimension: '2d-array' }), LB = { buffer: lightBuf }, CB = { buffer: cellBuf }, E = { buffer: exB };
  R.bAo = Pao.bg({ 0: U, 1: R.dep, 2: R.gb[1] });
  R.bLight = Plight.bg({ 0: U, 1: R.gb[0], 2: R.gb[1], 3: R.gb[2], 4: R.gb[3], 5: R.dep, 6: R.ao, 7: csA, 8: spA, 9: cmp, 10: LB, 11: CB, 12: sky.view, 13: linW, 14: fog3[2] });
  const fg = (o, h_) => Pfog.bg({ 0: U, 1: o, 2: h_, 3: lin, 7: csA, 8: spA, 9: cmp, 10: LB, 11: CB }); R.bFog = [0, 1].map(i => [fg(fog3[i], fog3[1 - i]), fg(fog3[2], fog3[i])]);
  R.bTaa = [0, 1].map(i => Ptaa.bg({ 0: U, 1: R.hdr, 2: R.taa[1 - i], 3: R.gb[3], 4: R.dep, 5: lin, 6: E })); R.bExp = [0, 1].map(i => Pexp.bg({ 0: R.taa[i], 1: { buffer: hiB }, 2: E, 3: { buffer: exU } }));
  R.bDown = [0, 1].map(i => Pdown.bg({ 0: R.taa[i], 1: lin })); R.bD = R.blo.slice(0, 5).map(b => Pdown.bg({ 0: b, 1: lin })); R.bU = R.blo.map(b => Pup.bg({ 0: b, 1: lin })); R.bBas = Pdown.bg({ 0: R.blo[3], 1: lin });
  R.bTone = [0, 1].map(i => Ptone.bg({ 0: U, 1: R.taa[i], 2: R.blo[0], 3: lin, 4: E, 5: R.gb[3], 6: R.bas })); R.bLeaf = Pleaf.bg({ 0: R.ldr }); reset = 1;
}

function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function norm3(a) { const l = Math.hypot(...a); return a.map(x => x / l); }
// ------------------------------------------------ matrices (column major). Reverse-Z infinite projection.
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const basis = (yaw, pitch) => { const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b); return { f: [cb * ca, cb * sa, sb], r: [-sa, ca, 0], u: [-sb * ca, -sb * sa, cb] }; };
const persp = (b, tx, ty, jx = 0, jy = 0) => { const { f, r, u } = b; const o = new Float32Array(16); for (let i = 0; i < 3; i++) { o[i * 4] = r[i] / tx + f[i] * jx; o[i * 4 + 1] = u[i] / ty + f[i] * jy; o[i * 4 + 2] = 0; o[i * 4 + 3] = f[i]; } o[14] = 5; return o; };
const planesOf = m => { const r = i => [m[i], m[4 + i], m[8 + i], m[12 + i]], w = r(3), P_ = []; for (const [i, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) { const a = r(i), p = i === 2 && s === 1 ? a : w.map((x, k) => x + s * a[k]); const l = Math.hypot(p[0], p[1], p[2]); P_.push(l > 1e-9 ? p.map(x => x / l) : [0, 0, 0, 1e9]); } return P_; };
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const sunB = (() => { const f = geo.sun.d, r = norm3(cross3([0, 0, 1], f)), u = cross3(f, r); return { f, r, u }; })();
const cas = [0, 1, 2].map(() => ({ m: null, cam: [0, 0, 0], ok: false })), splits = [900, 2400, 6000];
function cascade(i, cam, b, tx, ty) {
  const n = i ? splits[i - 1] * .9 : 0, f = splits[i], k = tx * tx + ty * ty, cz = Math.min(f, (f + n) / 2 * (1 + k)), rad = Math.ceil(Math.max(Math.hypot(f - cz, f * Math.sqrt(k)), Math.hypot(cz - n, n * Math.sqrt(k))) / 20) * 20;
  const c = cam.map((v, j) => v + b.f[j] * cz), tex = 2 * rad / CSM, d3 = (a, q) => a[0] * q[0] + a[1] * q[1] + a[2] * q[2];
  const sx = Math.round(d3(c, sunB.r) / tex) * tex, sy = Math.round(d3(c, sunB.u) / tex) * tex, sz = d3(c, sunB.f), ext = 2600 + rad, C = cas[i]; // camera-independent snapped centre
  C.world = { sx, sy, sz, rad, ext }; C.rad = rad; C.ok = true;
}
const casMat = (C, cam) => { const { sx, sy, sz, rad, ext } = C.world, d3 = q => cam[0] * q[0] + cam[1] * q[1] + cam[2] * q[2], o = new Float32Array(16), { f, r, u } = sunB; for (let i = 0; i < 3; i++) { o[i * 4] = r[i] / rad; o[i * 4 + 1] = u[i] / rad; o[i * 4 + 2] = f[i] / (2 * ext); } o[12] = (d3(r) - sx) / rad; o[13] = (d3(u) - sy) / rad; o[14] = (d3(f) - sz + ext) / (2 * ext); o[15] = 1; return o; };

// ------------------------------------------------ frame
const tune = { amb: +(Q.get('amb') ?? .72), bias: +(Q.get('bias') ?? -.75), sky: 1, sunVol: +(Q.get('shaft') ?? 1), sat: +(Q.get('sat') ?? 1.17), sun: +(Q.get('sun') ?? 1), wet: +(Q.get('wet') ?? .2), mist: +(Q.get('mist') ?? .8), lod: +(Q.get('lod') ?? 1) }; let frame = 0, prev = null, stats = { gpu: {} };
const ts = dev.features.has('timestamp-query') ? { q: dev.createQuerySet({ type: 'timestamp', count: 16 }), r: buf(128, BU.QUERY_RESOLVE | BU.COPY_SRC), m: buf(128, BU.MAP_READ | BU.COPY_DST), busy: false } : null; const TN = ['cull', 'shadow', 'gbuffer', 'ao', 'fog', 'light', 'taa', 'post'];
const tw = i => ts && !ts.busy ? { timestampWrites: { querySet: ts.q, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 } } : {};

function writeCull(v, planes, cam, lodK, minpx) { // main-camera relative
  const d = new ArrayBuffer(glist.length * 256), f = new Float32Array(d), u = new Uint32Array(d);
  glist.forEach((g, i) => { const o = i * 64; planes.forEach((p, k) => f.set(p, o + k * 4)); f.set(cam, o + 24); f[o + 27] = lodK; f.set(g.cen, o + 28); f[o + 31] = g.rad; g.lods.forEach((l, k) => f[o + 32 + k] = l[2]); u.set([g.n, g.cap, g.vis, g.arg, g.nl], o + 36); f[o + 41] = minpx; });
  dev.queue.writeBuffer(cullU, v * glist.length * 256, d);
}
function cullPass(e, v, first) { e.copyBufferToBuffer(argTpl, 0, argBuf[v], 0, argTpl.size); const p = e.beginComputePass(first ? tw(0) : {}); p.setPipeline(cullP); glist.forEach((g, i) => { if (!g.n || (v && !g.sh)) return; p.setBindGroup(0, g.cbg[v], [(v * glist.length + i) * 256]); p.dispatchWorkgroups(Math.ceil(g.n / 64)); }); p.end(); }
let tris = 0, calls = 0;
function drawScene(p, v, planes, cam, lodK, depthOnly) {
  p.setBindGroup(0, viewU[v].bg); let cur = null; const list = [];
  for (const s of statics) { if (depthOnly && !s.sh) continue; let out = false, dx = 0; for (const q of planes) { const a = (q[0] > 0 ? s.hi[0] : s.lo[0]) - cam[0], b = (q[1] > 0 ? s.hi[1] : s.lo[1]) - cam[1], c = (q[2] > 0 ? s.hi[2] : s.lo[2]) - cam[2]; if (q[0] * a + q[1] * b + q[2] * c + q[3] < -8) { out = true; break; } } if (out) continue;
    for (let k = 0; k < 3; k++) { const d = Math.max(s.lo[k] - cam[k], 0, cam[k] - s.hi[k]); dx += d * d; } dx = Math.sqrt(dx); if (s.cull && dx > s.cull) continue; let l = s.lod[0]; for (const q of s.lod) if (q[2] * lodK < dx) l = q; list.push([s, l, dx]); }
  list.sort((a, b) => M[a[0].mat].order - M[b[0].mat].order || (a[0].mat === b[0].mat ? a[2] - b[2] : a[0].mat < b[0].mat ? -1 : 1)); p.setVertexBuffer(1, idIdx); let vb = null, ib = null;
  const mat = n => { if (cur !== n) { cur = n; p.setPipeline(depthOnly ? M[n].s : M[n].g); p.setBindGroup(1, M[n].bg); } };
  for (const [s, l] of list) { mat(s.mat); if (vb !== s.vb) { p.setVertexBuffer(0, vb = s.vb); p.setIndexBuffer(ib = s.ib, s.fmt); } p.setBindGroup(2, staticBG, [s.slot * 256]); p.drawIndexed(l[1], 1, l[0], s.base, 0); if (!depthOnly) { tris += l[1] / 3; calls++; } }
  p.setVertexBuffer(0, VB); p.setIndexBuffer(IB, 'uint16'); drawCar(p, mat, cam, lodK, depthOnly);
  for (const g of glist) { if (!g.n || (depthOnly && !g.sh)) continue; mat(g.mat); p.setBindGroup(2, g.dbg, [g.slot * 256]); for (let l = 0; l < g.nl; l++) { p.setVertexBuffer(1, visBuf[v], (g.vis + l * g.cap) * 4, g.cap * 4); p.drawIndexedIndirect(argBuf[v], (g.arg + l * 5) * 4); } }
}
const setView = (v, vp, vpn, pvp, cam, pcam, t, pt) => { const d = new Float32Array(56); d.set(vp); d.set(vpn, 16); d.set(pvp, 32); d.set([...cam, t, ...pcam, pt], 48); if (!v) dev.queue.writeBuffer(viewU[0].b, 224, close); dev.queue.writeBuffer(viewU[v].b, 0, d); };
const fsPass = (e, view, P_, bg, x = {}) => { const p = e.beginRenderPass({ colorAttachments: [{ view, loadOp: x.load || 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }], ...(x.t || {}) }); p.setPipeline(P_); if (x.blend) p.setBlendConstant([x.blend, x.blend, x.blend, 1]); p.setBindGroup(0, bg); p.draw(3); p.end(); };

function render(dt) {
  resize(); if (dirtyGroups) rebuildGroups(); const cam = [...P.cam];
  const b = P.b, tx = Math.tan(P.fov * Math.PI / 360) * Math.min(1, R.w / R.h), ty = tx * R.h / R.w, ji = frame % 8 + 1, jx = (halton(ji, 2) - .5) * 2 / R.w, jy = (halton(ji, 3) - .5) * 2 / R.h;
  const vpn = persp(b, tx, ty), vp = persp(b, tx, ty, jx, jy); if (!prev) prev = { vpn, cam, t: now, j: [0, 0] };
  const lodK = R.w / (2 * tx) / 1.15 * tune.lod, order = frame % 4, todo = [0]; if (frame % 2 === 0 || !cas[1].ok || reset) todo.push(1); if (order === 1 || !cas[2].ok || reset) todo.push(2); // far cascades refresh at 1/2 and 1/4 rate
  const cb = P.b, ctx_ = Math.tan(P.fov * Math.PI / 360) * Math.min(1, R.w / R.h); for (const i of todo) cascade(i, cam, cb, ctx_, ctx_ * R.h / R.w);
  const cm = cas.map(C => casMat(C, cam)), F = new Float32Array(256); let o = 0; const put = (...a) => { F.set(a.flat(), o); o += a.flat().length; };
  F.set(vpn, 16); F.set(prev.vpn, 32); cm.forEach((m, i) => F.set(m, 48 + i * 16)); o = 96;
  put(cam, now, prev.cam, dt, sunDir, 1, sky.sun.map((v, k) => v * tune.sun * [1, 1, .95][k]), splits[2], [R.w, R.h], [jx, jy], [splits[0] * .95, splits[1] * .95, 0, 0], b.f, frame, b.r, tx, b.u, ty); 
  o = 132; for (const c of sky.sh) put(c, 0); put([.12, .15, .125], 0, 3.4e-5 * tune.mist, 2e-4, 250, .5 * 1.37, 0, 75, 0, tune.wet, tune.amb, tune.sky, tune.sunVol, tune.sat, prev.j, reset, .28 * clamp(1 / 60 / Math.max(dt, .004), .4, 1.5));
  dev.queue.writeBuffer(frameU, 0, F); dev.queue.writeBuffer(exU, 0, new Float32Array([dt, frame < 4 ? 1 : 0, -4.18, -3.36, tune.bias, 1.4, .85, 0]));
  setView(0, vp, vpn, prev.vpn, cam, prev.cam, now, prev.t); const pl = planesOf(vp), cp = {};
  writeCull(0, pl, cam, lodK, R.w / tx * .5 / .55); for (const i of todo) { setView(i + 1, cm[i], cm[i], cm[i], cam, cam, now, now); cp[i] = planesOf(cm[i]); writeCull(i + 1, cp[i], cam, lodK * [.6, .45, .3][i], R.w / tx * .5 / 1.6); }
  const e = dev.createCommandEncoder(); cullPass(e, 0, true); for (const i of todo) cullPass(e, i + 1);
  todo.forEach((i, n) => { const p = e.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: csmV[i], depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1 }, ...(n === 0 ? tw(1) : {}) }); drawScene(p, i + 1, cp[i], cam, lodK * [.6, .45, .3][i], true); p.end(); });
  tris = calls = 0; { const p = e.beginRenderPass({ colorAttachments: R.gb.map((view, i) => ({ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] })), depthStencilAttachment: { view: R.dep, depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 0 }, ...tw(2) }); drawScene(p, 0, pl, cam, lodK, false); p.end(); }
  fsPass(e, R.ao, Pao.p, R.bAo, { t: tw(3) }); const h = frame & 1;
  { const p = e.beginComputePass(tw(4)); p.setPipeline(Pfog.p.scatter); p.setBindGroup(0, R.bFog[h][0]); p.dispatchWorkgroups(40, 23, 16); p.setPipeline(Pfog.p.integrate); p.setBindGroup(0, R.bFog[h][1]); p.dispatchWorkgroups(20, 12, 1); p.end(); }
  fsPass(e, R.hdr, Plight.p, R.bLight, { t: tw(5) }); ground.draw(e, R.hdr, R.dep); fsPass(e, R.taa[h], Ptaa.p, R.bTaa[h], { t: tw(6) });
  { const p = e.beginComputePass(); p.setBindGroup(0, R.bExp[h]); p.setPipeline(Pexp.p.hist); p.dispatchWorkgroups(20, 11); p.setPipeline(Pexp.p.solve); p.dispatchWorkgroups(1); p.end(); }
  fsPass(e, R.blo[0], Pdown.p, R.bDown[h]); for (let i = 1; i < 6; i++) fsPass(e, R.blo[i], Pdown.p, R.bD[i - 1]); fsPass(e, R.bas, Pdown.p, R.bBas); for (let i = 5; i > 0; i--) fsPass(e, R.blo[i - 1], Pup.p, R.bU[i], { load: 'load', blend: .5 });
  fsPass(e, R.ldr, Ptone.p, R.bTone[h], { t: tw(7) }); fsPass(e, ctx.getCurrentTexture().createView(), Pleaf.p, R.bLeaf);
  const T_ = ts && !ts.busy; if (T_) { e.resolveQuerySet(ts.q, 0, 16, ts.r, 0); e.copyBufferToBuffer(ts.r, 0, ts.m, 0, 128); } dev.queue.submit([e.finish()]);
  if (T_) { ts.busy = true; ts.m.mapAsync(GPUMapMode.READ).then(() => { const a = new BigUint64Array(ts.m.getMappedRange().slice(0)); ts.m.unmap(); ts.busy = false; TN.forEach((n, i) => { const v = Number(a[i * 2 + 1] - a[i * 2]) / 1e6; if (v >= 0 && v < 200) stats.gpu[n] = (stats.gpu[n] ?? v) * .9 + v * .1; }); stats.gpu.total = Number(a[15] - a[0]) / 1e6; }, () => { ts.busy = false; }); }
  prev = { vpn, cam, t: now, j: [jx, jy] }; reset = 0; frame++;
}

// ------------------------------------------------ camera, as in Drive.cpp
const Qm = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const Qv = (q, v) => { const t = cross3(q, v).map(x => 2 * x), c = cross3(q, t); return v.map((x, i) => x + q[3] * t[i] + c[i]); }, Qs = (a, b, t) => { const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1, q = a.map((x, i) => x * (1 - t) + b[i] * d * t), l = Math.hypot(...q); return q.map(x => x / l); };
const Qyp = (yaw, pitch) => { const a = yaw * rad / 2, b = pitch * rad / 2, y = [0, 0, Math.sin(a), Math.cos(a)], p = [0, -Math.sin(b), 0, Math.cos(b)]; return Qm(y, p); }, axes = q => ({ f: Qv(q, [1, 0, 0]), r: Qv(q, [0, 1, 0]), u: Qv(q, [0, 0, 1]) }), spot = v => { const w = Qv(car.q, [v[0] * 100, -v[1] * 100, v[2] * 100]); return w.map((x, i) => x + car.p[i]); };
const look = { yaw: 0, pitch: 0, quiet: 9, head: null, eye: null }, VIEWS = ['Driver', 'Outside', 'Front wheel'];
function camera(dt) {
  const f = Qv(car.q, [1, 0, 0]), level = Qyp(Math.atan2(f[1], f[0]) / rad, 0); look.quiet += dt; P.fov += ((set.seat === 1 ? 74 : P.tfov) - P.fov) * (cut ? 1 : 1 - Math.exp(-16 * dt));
  if (set.seat !== 1) {
    const lean = set.seat === 0 ? Qs(level, car.q, .75) : car.q; look.yaw = clamp(look.yaw, -150, 150); look.head = cut ? lean : Qs(look.head, lean, 1 - Math.exp(-14 * dt));
    if (set.seat === 0) { P.cam = spot([-.42, 0, 1]); P.b = axes(Qm(look.head, Qyp(look.yaw, -3 + look.pitch))); }
    else { P.b = axes(Qm(look.head, Qyp(152 + look.yaw, -8 + look.pitch))); const a = spot([1.75, .62, -.12]); P.cam = a.map((x, i) => x - P.b.f[i] * 50 * set.far); P.cam[2] = Math.max(P.cam[2], m.at(P.cam[0], P.cam[1]) + 22); }
    cut = false; return;
  }
  look.yaw = ((look.yaw + 180) % 360 + 360) % 360 - 180; if (look.quiet > 1.5 && Math.abs(car.speed) > 1) look.yaw *= Math.exp(-2 * dt);
  look.head = cut ? level : Qs(look.head, level, 1 - Math.exp(-3.5 * dt)); const at = spot([0, 0, .45]), e = look.eye = cut ? at : [at[0], at[1], look.eye[2] + (at[2] - look.eye[2]) * (1 - Math.exp(-6 * dt))]; cut = false;
  const way = Qv(Qm(look.head, Qyp(look.yaw, clamp(-13 + look.pitch, -80, 30))), [1, 0, 0]).map(x => -x), wl = Math.hypot(way[0], way[1]); let far = 100 * set.far * clamp(1.3 * R.h / R.w, 1, 1.7);
  for (let i = 0; i < trunk.length; i += 4) { const x = trunk[i] - e[0], y = trunk[i + 1] - e[1], a = (x * way[0] + y * way[1]) / Math.max(wl * wl, .01); if (a > 280 && a < far + 40 && Math.abs(x * way[1] - y * way[0]) / Math.max(wl, .1) < trunk[i + 3] + 18) far = a - trunk[i + 3] - 20; } // no trunk between the eye and the car
  P.cam = e.map((x, i) => x + way[i] * far); P.cam[2] = Math.max(P.cam[2], m.at(P.cam[0], P.cam[1]) + 60); const d = norm3(e.map((x, i) => x - P.cam[i])); P.b = axes(Qyp(Math.atan2(d[1], d[0]) / rad, Math.asin(d[2]) / rad));
}

// ------------------------------------------------ driving
const keys = new Set(), touchIn = { steer: 0, gas: 0, hand: 0 }; let pedal = 0, auto = Q.has('auto'), gain_ = 0, load = 0, over = 0;
function along(near, reach) { let best = 1e18, s = near; for (let t = near - reach; t <= near + reach; t += .25) { const p = routeAt(t), d = (p[0] - car.p[0]) ** 2 + (p[1] - car.p[1]) ** 2; if (d < best) { best = d; s = t; } } return s; }
function recover() { mark = along(0, RN / 2); const f = Qv(car.q, [1, 0, 0]); let y = yawAt(mark); if (Math.cos(y) * f[0] + Math.sin(y) * f[1] < 0) y += Math.PI; const p = routeAt(mark); m.place(p[0], p[1], y); pedal = 0; cut = true; over = 0; read(); }
function drive(dt) {
  const k = (...a) => +a.some(c => keys.has(c)), pad = [...(navigator.getGamepads?.() ?? [])].find(p => p?.connected && p.mapping === 'standard');
  let steer = k('KeyA', 'ArrowLeft') - k('KeyD', 'ArrowRight') + touchIn.steer, hand = Math.max(k('Space'), touchIn.hand); const go = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), full = k('ShiftLeft', 'ShiftRight'), top = set.crawl * set.power / 3.6, v = car.speed;
  let want = clamp(go + touchIn.gas, -1, 1); if (!full && want > 0 && v > 0) want *= clamp((top - v) / 1.2, 0, 1); if (!full && want < 0 && v < 0) want *= clamp((top * .5 + v) / .8, 0, 1); // W crawls up to the set speed, S half of it backwards, Shift gives everything; both speeds follow the engine power
  pedal = Math.abs(want) < Math.abs(pedal) || want * pedal < 0 ? want : pedal + clamp(want - pedal, -2.5 * dt, 2.5 * dt); let gas = pedal;
  if (pad) { const x = pad.axes[0]; if (Math.abs(x) > .12) steer -= Math.sign(x) * x * x; gas += pad.buttons[7].value - pad.buttons[6].value; hand = Math.max(hand, pad.buttons[0].value); if (Math.abs(pad.axes[2]) > .12) { look.yaw += pad.axes[2] * dt * 120; look.quiet = 0; } const b = pad.buttons.map(q => q.pressed); if (b[3] && !drive.b?.[3]) nextView(); if (b[1] && !drive.b?.[1]) recover(); drive.b = b; }
  if (auto && Math.abs(steer) + Math.abs(gas) > .3) { auto = false; ui.refresh(); }
  if (auto) { mark = along(mark, 6); const cruise = +(Q.get('cruise') || Math.min(1.8 * set.power, 5)), a = routeAt(mark + 4.2), d = Qv([-car.q[0], -car.q[1], -car.q[2], car.q[3]], [a[0] - car.p[0], a[1] - car.p[1], 0]); steer = clamp(Math.atan(2 * 3.5 * Math.sin(Math.atan2(-d[1], d[0])) / 4.2 / (1 + car.aid)) / car.full / car.limit, -1, 1); const miss = cruise - v; gain_ = clamp(gain_ + miss * .4 * dt, -.2, .6); gas = clamp(miss * .55 + gain_, -.4, 1); }
  gas = clamp(gas, -1, 1); m.step(dt, clamp(steer, -1, 1), gas, hand); read(); load += ((Math.abs(gas)) - load) * (1 - Math.exp(-8 * dt)); if (car.over > 2.5) recover(); if (!Number.isFinite(car.p[0] + car.speed)) { const p = routeAt(mark); m.place(p[0], p[1], yawAt(mark)); read(); cut = true; }
}

// ------------------------------------------------ sound: the loops next to the wanted revs are blended, as in Buggy.cpp
const HZ = [78, 94, 112, 132, 152, 82, 150, 188], LOOPS = ['Buggy78', 'Buggy94', 'Buggy112', 'Buggy132', 'Buggy152', 'V882', 'V8150', 'V8188']; let ac = null, snd = null, air = null, muted = false;
async function audio() {
  if (ac) { if (ac.state === 'suspended' && !document.hidden) ac.resume(); return; } ac = new AudioContext(); const loop = async (u, lp) => { const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = await ac.decodeAudioData(await (await fetch(u)).arrayBuffer()); s.loop = true; g.gain.value = 0; let f = null; if (lp) { f = ac.createBiquadFilter(); f.type = 'lowpass'; s.connect(f).connect(g); } else s.connect(g); g.connect(ac.destination); s.start(); return { s, g, f }; };
  try { const [t, ...e] = await Promise.all([loop('data/snd/Tyres.flac'), ...LOOPS.map(n => loop(`data/snd/${n}.flac`, true))]); snd = { t, e }; air = await loop('../forest-path/data/snd/Grove.flac'); } catch (e) { console.warn('sound', e); }
}
function voice() {
  if (!ac) return; const t = ac.currentTime, to = (p, v) => p.setTargetAtTime(v, t, .03), off = document.hidden ? 0 : 1; if (air) to(air.g.gain, set.forest * 1.2 * off); if (!snd) return;
  const rev = clamp((car.rpm - 850) / 5450, 0, 1) ** .8, v8 = set.voice > .5, want = v8 ? 78 + 147 * rev : 74 + 102 * rev, from = v8 ? 5 : 0, end = v8 ? 7 : 4;
  snd.e.forEach((l, i) => { let part = 0; if (i >= from && i <= end) { part = want <= HZ[i] ? i === from ? 1 : (want - HZ[i - 1]) / (HZ[i] - HZ[i - 1]) : i === end ? 1 : (HZ[i + 1] - want) / (HZ[i + 1] - HZ[i]); part = Math.sin(clamp(part, 0, 1) * Math.PI / 2); to(l.s.playbackRate, want / HZ[i]); to(l.f.frequency, 1700 + 10300 * clamp(load + .35 * rev, 0, 1)); } to(l.g.gain, set.engine * part * (.42 + .58 * load + .15 * rev) * off); });
  const roll = Math.min(1, (Math.abs(car.speed) * .1 + car.slip * .12) * car.down * .25); to(snd.t.g.gain, set.engine * .8 * roll * off); to(snd.t.s.playbackRate, .75 + .5 * roll);
}

// ------------------------------------------------ menu and input
const ui = sidebar($('#ui'), 'Mountain Climb'), pct = [0, ' %'], open = on => { document.body.classList.toggle('bare', !on); $('#open').setAttribute('aria-expanded', on); };
const setView_ = v => { set.seat = v; cut = true; look.yaw = look.pitch = 0; save(); }, nextView = () => { setView_((set.seat + 1) % 3); ui.refresh(); };
{
  const slider = (b, n, k, lo, hi, step, tip = '') => ui.slider(b, n, lo * 100, hi * 100, step * 100, () => set[k] * 100, v => { set[k] = v / 100; tuneCar(); save(); }, pct, null, tip);
  const s = ui.category('buggy', 'Buggy'), e = ui.box(s, 'Drive'); slider(e, 'Engine Power', 'power', .3, 5, .05, 'More power, higher top speed'); slider(e, 'Tyre Grip', 'grip', .3, 2.5, .05); slider(e, 'Steering', 'steer', .5, 3, .05); ui.slider(e, 'Speed on W', 5, 60, 1, () => set.crawl, v => { set.crawl = v; save(); }, [0, ' km/h'], null, 'At 100 % engine power. Shift gives full power');
  const c = ui.box(s, 'Suspension'); slider(c, 'Spring Rate', 'spring', .5, 2, .05); slider(c, 'Damping', 'damping', .3, 2.5, .05); slider(c, 'Stay Upright', 'level', 0, 1, .05); slider(c, 'Downforce', 'down', 0, 1, .05);
  const t = ui.box(s, 'Drivetrain'); ui.choice(t, 'Rear', [[0, 'Straight'], [1, 'Auto Steer'], [2, 'Crab']], () => set.rear, v => { set.rear = v; tuneCar(); save(); }); ui.check(t, 'Four-Wheel Drive', () => set.four, v => { set.four = +v; tuneCar(); save(); }); ui.check(t, 'Locked Differentials', () => set.lock, v => { set.lock = +v; tuneCar(); save(); });
  ui.button(ui.row(s), 'Reset Buggy', () => { for (const k of ['power', 'grip', 'steer', 'spring', 'damping', 'level', 'down', 'crawl', 'rear', 'four', 'lock']) set[k] = SETS[k]; tuneCar(); save(); });
  slider(ui.box(s, 'Ground'), 'Flying Dirt', 'dirt', 0, 3, .1);
  const v = ui.category('view', 'View and Sound'), w = ui.box(v, 'View'); ui.choice(w, 'Camera', VIEWS.map((n, i) => [i, n]), () => set.seat, setView_); ui.slider(w, 'Distance', 4, 14, .5, () => set.far, x => { set.far = x; save(); }, [1, ' m']); slider(w, 'Mouse Sensitivity', 'sens', .1, 3, .05); ui.check(w, 'Invert Vertical Look', () => !set.invert, x => { set.invert = +!x; save(); });
  const n = ui.box(v, 'Sound'); ui.expand(n, '', [[0, 'Dune Buggy'], [1, 'V8']], () => set.voice, x => { set.voice = x; save(); }); slider(n, 'Buggy', 'engine', 0, 1, .05); slider(n, 'Forest', 'forest', 0, 1, .05);
  const go = ui.row(ui.drive); go.classList.add('tall'); ui.button(go, () => auto ? '❚❚  Auto Drive' : '▶  Auto Drive', () => { auto = !auto; gain_ = 0; if (auto) mark = along(0, RN / 2); }, () => auto, 'F'); ui.button(go, '↺  Recover', recover, null, 'R'); $('#open').onclick = () => open(document.body.classList.contains('bare'));
}
const HOT = { KeyC: nextView, KeyR: recover, KeyH: () => open(document.body.classList.contains('bare')), KeyF: () => { auto = !auto; gain_ = 0; if (auto) mark = along(0, RN / 2); ui.refresh(); } };
addEventListener('keydown', e => { audio(); if (e.code === 'Tab' && !e.repeat && /^(BODY|CANVAS)$/.test(document.activeElement?.tagName)) { e.preventDefault(); HOT.KeyH(); return; } if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab' || keyTaken(e)) return; if (/^(Arrow|Space)/.test(e.code) && !(e.code === 'Space' && document.activeElement?.tagName === 'BUTTON')) e.preventDefault(); keys.add(e.code); if (!e.repeat) HOT[e.code]?.(); });
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear()); addEventListener('pointerdown', () => audio()); document.addEventListener('visibilitychange', voice);
const stick = $('#stick'), fingers = new Map(), turn = (dx, dy) => { const k = .2 * set.sens; look.yaw += dx * k; look.pitch = clamp(look.pitch - dy * k * (set.invert ? 1 : -1), -60, 60); look.quiet = 0; }, zoom = k => { if (set.seat === 0) P.tfov = clamp(P.tfov * k, 30, 105); else set.far = clamp(set.far * k, 4, 14); ui.refresh(); };
canvas.addEventListener('contextmenu', e => e.preventDefault()); canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY * (e.deltaMode ? 33 : 1), -200, 200) * .00128)); }, { passive: false });
canvas.addEventListener('pointerdown', e => { document.activeElement?.blur(); canvas.setPointerCapture(e.pointerId); const d = e.pointerType === 'touch' && e.clientX < innerWidth * .45 && ![...fingers.values()].some(f => f.drive); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, drive: d }); if (d) stick.style.cssText = `left:${e.clientX}px;top:${e.clientY}px;bottom:auto;opacity:1`; });
canvas.addEventListener('pointermove', e => { const f = fingers.get(e.pointerId); if (!f) return; const dx = e.clientX - f.x, dy = e.clientY - f.y;
  if (f.drive) { const x = e.clientX - f.x0, y = e.clientY - f.y0, d = Math.hypot(x, y), k = Math.min(1, 46 / (d || 1)), soft = v => Math.sign(v) * clamp((Math.abs(v) - 7) / 48, 0, 1); touchIn.steer = -Math.sign(x) * soft(Math.abs(x)) ** 1.4; touchIn.gas = -soft(y); stick.firstElementChild.style.transform = `translate(${x * k}px,${y * k}px)`; }
  else { const o = [...fingers.values()].find(v => !v.drive && v !== f); if (o) zoom(Math.hypot(f.x - o.x, f.y - o.y) / Math.max(20, Math.hypot(e.clientX - o.x, e.clientY - o.y))); else turn(dx, dy); } f.x = e.clientX; f.y = e.clientY; });
const lift = e => { const f = fingers.get(e.pointerId); fingers.delete(e.pointerId); if (f?.drive) { touchIn.steer = touchIn.gas = 0; stick.removeAttribute('style'); stick.firstElementChild.removeAttribute('style'); } }; for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(n, lift);
{ const h = $('#hand'); h.onpointerdown = e => { e.preventDefault(); h.setPointerCapture(e.pointerId); touchIn.hand = 1; }; h.onpointerup = h.onpointercancel = h.onlostpointercapture = () => touchIn.hand = 0; h.oncontextmenu = e => e.preventDefault(); $('#cam').onclick = nextView; $('#fix').onclick = recover; }

// ------------------------------------------------ start
let now = 0, last = performance.now(), ft = [], slow = 0; const hud = $('#hud'); hud.hidden = !Q.has('stats');
function tick(t) {
  requestAnimationFrame(tick); const raw = (t - last) / 1000; last = t; const dt = clamp(raw, .001, .05); if (document.hidden) return; now += dt; const c0 = performance.now(); if (!Q.has('hold')) drive(dt); const c1 = performance.now(); if (window.climb?.eye) { P.cam = climb.eye.cam; P.b = axes(Qyp(climb.eye.yaw, climb.eye.pitch)); P.fov = climb.eye.fov ?? 74; poseCar(); } else { const c = cut; poseCar(); camera(dt); if (c) reset = 1; } readWheels(); if (!Q.has('hold')) ground.tick(dt, now, wheels, car.p, speedV, Qv(car.q, [0, -1, 0]), set.dirt, P.cam); if (frame % 3 === 0) voice();
  try { render(dt); } catch (e) { fail('Rendering error: ' + e.message); }
  ft.push([raw * 1000, performance.now() - c0, c1 - c0]); if (ft.length > 4000) ft.shift(); if (raw < .2 && !Q.has('fixed') && !more.left) { slow = raw > .026 ? slow + raw : Math.max(0, slow - raw * .5); if (slow > 2 && scale > .5) { scale *= .85; slow = 0; } } // a slow graphics card gets fewer pixels
  if (frame % 5 === 0) { const s = Math.abs(car.speed * 3.6).toFixed(0), g = `km/h   ${car.speed < -.6 ? 'R' : 'Gear ' + car.gear}${auto ? '   Auto' : ''}`; if ($('#speed').textContent !== s) $('#speed').textContent = s; if ($('#gear').textContent !== g) $('#gear').textContent = g; }
  if (!hud.hidden && frame % 20 === 0) { const l = ft.slice(-60), a = k => l.reduce((x, y) => x + y[k], 0) / l.length; hud.textContent = `${(1000 / a(0)).toFixed(0)} fps  ${a(0).toFixed(1)} ms  cpu ${a(1).toFixed(1)} physics ${a(2).toFixed(2)}\n${R.w}x${R.h}  static ${(tris / 1e6).toFixed(2)}M / ${calls}\n` + Object.entries(stats.gpu).map(([k, v]) => k + ' ' + v.toFixed(2)).join('  '); }
}
open(!matchMedia('(max-width:900px),(max-height:520px)').matches && !Q.has('bare')); ui.refresh(); P.b = axes(car.q); resize(); requestAnimationFrame(tick); await dev.queue.onSubmittedWorkDone(); await new Promise(r => setTimeout(r, 60)); say('', 1); $('#load').hidden = true; document.body.classList.add('on'); canvas.focus({ preventScroll: true }); ground.start().catch(e => console.warn('Tracks and dirt did not arrive: ' + e.message)); if (!mobile) sharpen();
window.climb = { ground, wheels, drive, route, P, car, set, tune, stats, errors, ft, keys, look, more, m, movers, statics, trunk, routeAt, yawAt, recover, get mark() { return mark = along(mark, 6); }, get auto() { return auto; }, set auto(a) { auto = a; }, get R() { return R; }, get glist() { return glist; }, get frame() { return frame; }, get ready() { return !more.left && frame > 90; }, place(s, y = 0) { const p = routeAt(s); mark = s; m.place(p[0], p[1], yawAt(s) + y); read(); cut = true; }, reset() { reset = 1; ft.length = 0; }, adapter: adapter.info };
