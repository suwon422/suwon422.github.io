import { compactGeometry, touchControls } from '../forest-mobile.js';
import * as W from './shaders.js';
import { center, Ground, deck, Rng, SEAM, SPAN, between, qmul, rotator } from './forest.js';

const $ = s => document.querySelector(s), Q = new URLSearchParams(location.search);
const say = (t, p) => { $('#msg').textContent = t; if (p != null) $('#bar i').style.width = p * 100 + '%'; };
const fail = t => { $('#load').hidden = false; $('#load').classList.add('err'); $('#msg').textContent = t; throw new Error(t); };
addEventListener('unhandledrejection', e => { if (!$('#load').hidden) fail('Could not start: ' + (e.reason?.message || e.reason)); });
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// ------------------------------------------------ device
if (!navigator.gpu) fail('WebGPU is unavailable. Open this in the latest Chrome or Edge.');
const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }) || fail('No WebGPU adapter found. Enable hardware acceleration in your browser.');
const touch = matchMedia('(pointer: coarse)').matches;
const mobile = touch || !adapter.features.has('texture-compression-bc');
const lim = adapter.limits, feats = mobile ? [] : ['texture-compression-bc']; if (adapter.features.has('timestamp-query')) feats.push('timestamp-query');
const dev = await adapter.requestDevice({ requiredFeatures: feats, requiredLimits: { maxBufferSize: Math.min(lim.maxBufferSize, 2 ** 30), maxStorageBufferBindingSize: Math.min(lim.maxStorageBufferBindingSize, 2 ** 30) } });
const errors = []; dev.onuncapturederror = e => { if (errors.length < 20) { errors.push(e.error.message); console.error(e.error.message); } };
dev.lost.then(i => { if (i.reason !== 'destroyed') fail('Graphics device disconnected. Reload the page. (' + i.message + ')'); });
const canvas = $('canvas'), ctx = canvas.getContext('webgpu'), fmt = navigator.gpu.getPreferredCanvasFormat();
ctx.configure({ device: dev, format: fmt, alphaMode: 'opaque', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
const BU = GPUBufferUsage, TU = GPUTextureUsage;
const buf = (size, usage) => dev.createBuffer({ size: Math.ceil(size / 4) * 4, usage });
const upload = (data, usage) => { const b = buf(data.byteLength, usage | BU.COPY_DST); const n = data.byteLength & ~3; dev.queue.writeBuffer(b, 0, data.buffer || data, data.byteOffset || 0, n); if (n < data.byteLength) { const t = new Uint8Array(4); t.set(new Uint8Array(data.buffer || data, (data.byteOffset || 0) + n)); dev.queue.writeBuffer(b, n, t); } return b; };

// ------------------------------------------------ assets
// data/pack.json exists only in the packed build (tools/pack.mjs): gzip files, meshopt-coded geometry
const pack = await fetch('data/pack.json').then(r => r.ok ? r.json() : null), mo = pack && (await import('./meshopt.js')).MeshoptDecoder; await mo?.ready;
let got = 0; const total = pack?.first || 502e6;
async function bin(url, late) { // late: arrives while the scene is running, so no progress and no fatal error
  const r = await fetch('data/' + url + (pack ? '.gz' : '')); if (!r.ok) { if (late) throw new Error(url + ' ' + r.status); fail('Could not load file: ' + url); }
  const count = new TransformStream({ transform(v, k) { if (!late) { got += v.length; say('Loading the forest', Math.min(.8, got / total * .8)); } k.enqueue(v); } }), body = r.body.pipeThrough(count);
  return new Response(pack ? body.pipeThrough(new DecompressionStream('gzip')) : body).arrayBuffer();
}
const js = async u => (await fetch('data/' + u)).json();
// everything the first picture needs; scene list and ground come first so planting and shaders run during the big downloads
const dl = { geo: pack ? bin('geo.json').then(b => JSON.parse(new TextDecoder().decode(b))) : js('geo.json'), ground: bin('ground.bin') }, lead = Promise.all([dl.geo, dl.ground]);
dl.g0 = lead.then(() => pack ? bin('geo.0') : Promise.all([bin('geo.vb'), bin('geo.ib')])); dl.base = pack && lead.then(() => bin(mobile ? 'tex/mobile.bin' : 'tex/base.bin'));
const [geo, mats] = await Promise.all([dl.geo, js('materials.json')]);
const usedMats = new Set([...geo.chunks.map(c => c.mat), ...geo.groups.map(g => g.mat), ...geo.logs.map(l => l.mat), ...Object.values(geo.slots), 'M_LoamMoss', 'M_RootSoil', 'M_Moss', 'M_Sorrel', 'M_MossTurn', 'M_FernTurn', 'M_GrassTurn', 'M_LeafTurn']);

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
const Plight = pass(W.LIGHT, { 0: UB, 1: T(), 2: T(), 3: T(), 4: T(), 5: T('depth'), 6: T(), 7: T('depth', '2d-array'), 8: T('depth', '2d-array'), 9: SC, 10: RO, 11: RO, 12: T(), 13: S, 14: T('float', '3d') }, HDR);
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
const Ptone = pass(W.TONE, { 0: UB, 1: T(), 2: T(), 3: S, 4: RO, 5: T(), 6: T() }, 'rgba8unorm'), Pleaf = pass(W.LEAF, { 0: T() }, fmt);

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

// ------------------------------------------------ geometry and textures
let gRaw = await dl.ground; if (pack) { const o = new Uint8Array(pack.ground); mo.decodeVertexBuffer(o, o.length / 4, 4, new Uint8Array(gRaw)); gRaw = o.buffer; }
const ground = new Ground(geo, gRaw), worker = new Worker('./worker.js', { type: 'module' }); worker.postMessage({ geo, ground: gRaw });
const need = [], early = [], mid0 = Math.floor((+(Q.get('x') ?? 0) - SEAM) / SPAN); for (let i = -6; i <= 6; i++) need.push(mid0 + i);
let wake = null; worker.onmessage = ({ data }) => { early.push(data); wake?.(); }; for (const index of need) worker.postMessage({ index });
const g0 = await dl.g0;
const parts = [...Object.values(geo.meshes), ...geo.chunks].map(m => ({ m, n: 0, lod: m.lod, s: null })); if (pack) for (const q of parts) q.lod = [];
if (mobile && pack) compactGeometry(pack, parts, g0);
const VB = pack ? buf(pack.vb, BU.VERTEX | BU.COPY_DST) : upload(g0[0], BU.VERTEX), IB = pack ? buf(pack.ib, BU.INDEX | BU.COPY_DST) : upload(g0[1], BU.INDEX);
function* putGeo(b) { // pieces of [part, level, new vertices, bytes, bytes], coarse levels first
  const n = new Uint32Array(b, 0, 1)[0], H = new Uint32Array(b, 4, n * 5); let at = 4 + n * 20;
  for (let i = 0; i < H.length; i += 5) {
    const q = parts[H[i]], l = q.m.lod[H[i + 1]], nv = H[i + 2]; if (nv) { const v = new Uint8Array(nv * 20); mo.decodeVertexBuffer(v, nv, 20, new Uint8Array(b, at, H[i + 3])); dev.queue.writeBuffer(VB, (q.m.v + q.n) * 20, v); q.n += nv; } at += H[i + 3];
    const x = new Uint8Array(Math.ceil(l[1] / 2) * 4); mo.decodeIndexBuffer(x.subarray(0, l[1] * 2), l[1], 2, new Uint8Array(b, at, H[i + 4])); dev.queue.writeBuffer(IB, l[0] * 2, x); at += H[i + 4];
    q.lod = [l, ...q.lod]; if (q.s) q.s.lod = q.lod; yield;
  }
}
if (pack) for (const _ of putGeo(g0));
const textures = {}, small = {}, FM = mobile ? ['rgba8unorm-srgb', 'rg8unorm', 'rgba8unorm', 'r8unorm'] : ['bc7-rgba-unorm-srgb', 'bc5-rg-unorm', 'bc1-rgba-unorm', 'bc4-r-unorm'], BS = mobile ? [4, 2, 4, 1] : [16, 16, 8, 8], block = mobile ? 1 : 4;
function* putMips(t, b, o, [w, h, , f], from, to) { for (let m = from; m < to; m++) { const bw = Math.ceil((w >> m) / block), bh = Math.ceil((h >> m) / block); dev.queue.writeTexture({ texture: t, mipLevel: m }, b, { offset: o, bytesPerRow: bw * BS[f] }, [bw * block, bh * block]); o += bw * bh * BS[f]; yield; } }
const newTex = (w, h, mips, f) => dev.createTexture({ size: [w, h], format: FM[f], mipLevelCount: mips, usage: TU.TEXTURE_BINDING | TU.COPY_DST });
if (pack) { // small mips of every texture in one file
  const b = await dl.base; let o = 0; for (const n of pack.tex) { const h = new Uint32Array(b, o, 6), [w, hh, mips, f, skip, len] = h; o += 24; const t = newTex(w >> skip, hh >> skip, mips - skip, f); for (const _ of putMips(t, b, o, [w >> skip, hh >> skip, 0, f], 0, mips - skip)); textures[n] = t.createView(); if (skip) small[n] = { h, t, b: b.slice(o, o + len) }; o += len; }
} else { // bounded parallel streaming keeps peak memory low
  const q = [...new Set([...usedMats].flatMap(m => mats[m].tex))];
  await Promise.all(Array.from({ length: 6 }, async () => { while (q.length) { const n = q.pop(), b = await bin(`tex/${n}.bin`), h = new Uint32Array(b, 0, 4), t = newTex(...h); for (const _ of putMips(t, b, 16, h, 0, h[2])); textures[n] = t.createView(); } }));
}
say('Preparing shaders', .82); await pipes; if (errors.length) fail('Shader error: ' + errors[0]);
const bindMat = m => { m.bg = dev.createBindGroup({ layout: m.L1, entries: [{ binding: 0, resource: smpA }, ...m.tex.map((t, i) => ({ binding: i + 1, resource: textures[t] }))] }); }; for (const n in M) bindMat(M[n]);
// the rest of the packed build, after the first picture: a few ms of uploads at a time
const more = { left: pack ? pack.geo - 1 + Object.keys(small).length : 0 };
async function sharpen() {
  const get = async u => { for (let i = 0; ; i++) try { return await bin(u, true); } catch (e) { if (i === 3) throw e; await new Promise(r => setTimeout(r, 1500 * (i + 1))); } };
  let t0 = performance.now(); const slow = async it => { for (const _ of it) if (performance.now() - t0 > 3) { await new Promise(r => setTimeout(r, 12)); t0 = performance.now(); } };
  const geom = async () => { const f = i => { const p = i < pack.geo ? get('geo.' + i) : null; p?.catch(() => {}); return p; }; let a = f(1), b = f(2); for (let i = 1; i < pack.geo; i++) { await slow(putGeo(await a)); more.left--; a = b; b = f(i + 2); } for (const l of lights) if (l.done && !spotQ.includes(l)) spotQ.push(l); }; // cached lamp shadows once more, with the full geometry
  const q = pack.tex.filter(n => small[n]), texs = async () => { while (q.length) { const n = q.shift(), { h, t: old, b: sb } = small[n], b = await get(`tex/${n}.bin`), t = newTex(...h); await slow(putMips(t, b, 0, h, 0, h[4])); await slow(putMips(t, sb, 0, h, h[4], h[2])); textures[n] = t.createView(); for (const k in M) if (M[k].tex.includes(n)) bindMat(M[k]); delete small[n]; more.left--; dev.queue.onSubmittedWorkDone().then(() => old.destroy()); } };
  for (const r of await Promise.allSettled([geom(), texs(), texs(), texs()])) if (r.reason) console.warn('Some detail assets could not be loaded: ' + r.reason.message);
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

const NV = 5; // cull views: camera, 3 cascades, spot atlas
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
    if (g.n + n > g.cap) { const cap = Math.ceil(Math.max(g.n + n, g.cap * 1.6, n * 14.5)), b = buf(cap * 48, BU.STORAGE | BU.COPY_DST | BU.COPY_SRC); if (g.buf) { const e = dev.createCommandEncoder(); e.copyBufferToBuffer(g.buf, 0, b, 0, g.n * 48); dev.queue.submit([e.finish()]); g.old = g.buf; } g.buf = b; g.cap = cap; dirtyGroups = true; }
    at = g.n; g.n += n;
  }
  dev.queue.writeBuffer(g.buf, at * 48, data); return { g, at, n };
}
function delInst(r) { dev.queue.writeBuffer(r.g.buf, r.at * 48, new Float32Array(r.n * 12)); const H = r.g.holes; H.push({ at: r.at, n: r.n }); H.sort((a, b) => a.at - b.at); for (let i = H.length - 1; i > 0; i--) if (H[i - 1].at + H[i - 1].n === H[i].at) { H[i - 1].n += H[i].n; H.splice(i, 1); } const e = H.at(-1); if (e.at + e.n === r.g.n) { r.g.n = e.at; H.pop(); } }
let glist = [];
function rebuildGroups() {
  glist = [...groups.values()].filter(g => g.cap).sort((a, b) => M[a.mat].order - M[b.mat].order || (a.mat < b.mat ? -1 : 1)); let v = 0, a = 0;
  for (const g of glist) { g.vis = v; g.arg = a; g.nl = Math.min(4, g.mesh.lod.length); g.lods = g.mesh.lod.slice(0, 3).concat(g.mesh.lod.length > 3 ? [g.mesh.lod[g.mesh.lod.length > 5 ? 5 : g.mesh.lod.length - 1]] : []); if (g.mesh.lod.length > 4) g.lods = [g.mesh.lod[0], g.mesh.lod[1], g.mesh.lod[2], g.mesh.lod[4]]; g.nl = g.lods.length; v += g.cap * g.nl; a += g.nl * 5; }
  const t = new Uint32Array(a); for (const g of glist) g.lods.forEach((l, i) => t.set([l[1], 0, l[0], g.mesh.v, 0], g.arg + i * 5));
  [...visBuf, ...argBuf].forEach(b => b.destroy()); argTpl?.destroy(); argTpl = upload(t, BU.COPY_SRC);
  visBuf = Array.from({ length: NV }, () => buf(v * 4, BU.STORAGE | BU.VERTEX)); argBuf = Array.from({ length: NV }, () => buf(a * 4, BU.STORAGE | BU.INDIRECT | BU.COPY_DST));
  for (const g of glist) { g.old?.destroy(); g.old = null; g.dbg = drawBG(g.buf); g.cbg = visBuf.map((vb, i) => dev.createBindGroup({ layout: LC, entries: [{ binding: 0, resource: { buffer: cullU, size: 192 } }, { binding: 1, resource: { buffer: g.buf } }, { binding: 2, resource: { buffer: vb } }, { binding: 3, resource: { buffer: argBuf[i] } }] })); }
  if (glist.length * NV * 256 > cullU.size) throw new Error('cull uniforms'); dirtyGroups = false; reset = 1;
}

// entrance instances
for (const g of geo.groups) if (g.inst.length) { const a = new Float32Array(g.inst.length * 12); const r = new Rng(g.inst.length * 31); g.inst.forEach((t, i) => { a.set(t, i * 12); a[i * 12 + 10] = r.f(); a[i * 12 + 11] = g.cull || 1e9; }); addInst(group(g.name, g.mat, g.sh), a); }

// lights
const lights = new Set(); geo.lights.forEach(l => lights.add({ ...l, base: true })); let lightBuf = buf(256 * 144, BU.STORAGE | BU.COPY_DST), cellBuf = buf(256 * 64 * 4, BU.STORAGE | BU.COPY_DST), lightsDirty = true, cell0 = 0;
const spotMaps = dev.createTexture({ size: mobile ? [256, 256, 32] : [512, 512, 32], format: 'depth32float', usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING }), spotQ = [];
{ let lay = 0; for (const l of lights) if (l.sh && l.t && lay < 32) { l.lay = lay++; l.m = spotMatrix(l); spotQ.push(l); } }
function spotMatrix(l) { const f = l.d, up0 = Math.abs(f[2]) > .99 ? [1, 0, 0] : [0, 0, 1], r = norm3(cross3(up0, f)), u = cross3(f, r), t = Math.tan((l.co + 1.5) * Math.PI / 180), n = 8, fa = l.r, A = fa / (fa - n), B = -n * A; return new Float32Array([r[0] / t, u[0] / t, f[0] * A, f[0], r[1] / t, u[1] / t, f[1] * A, f[1], r[2] / t, u[2] / t, f[2] * A, f[2], 0, 0, B, 0]); }
function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function norm3(a) { const l = Math.hypot(...a); return a.map(x => x / l); }
function syncLights(cx) {
  const near = [...lights].filter(l => Math.abs(l.p[0] - cx) < 9500).slice(0, 256), d = new Float32Array(near.length * 32), c = new Uint32Array(256 * 64); cell0 = Math.floor(cx / 75) * 75 - 128 * 75;
  near.forEach((l, i) => {
    const co = l.t ? Math.cos(l.co * Math.PI / 180) : -2, ci = Math.cos(l.ci * Math.PI / 180);
    d.set([...l.p, l.r, ...l.d, l.i, ...l.c, l.vs || 0, co, l.t ? 1 / Math.max(ci - co, 1e-3) : 1, l.sr || 0, l.done ? l.lay : -1], i * 32); if (l.m) d.set(l.m, i * 32 + 16);
    let a = l.p[0] - l.r, b = l.p[0] + l.r; if (l.t) { // cone extent along X
      const s = Math.sin(l.co * Math.PI / 180), ex = l.r * Math.sqrt(1 - l.d[0] ** 2) * s; const e = l.p[0] + l.d[0] * l.r * co; a = Math.min(l.p[0], e - ex, l.d[0] < -co ? l.p[0] - l.r : 1e9); b = Math.max(l.p[0], e + ex, l.d[0] > co ? l.p[0] + l.r : -1e9); }
    for (let k = Math.max(0, Math.floor((a - cell0) / 75)); k <= Math.min(255, Math.floor((b - cell0) / 75)); k++) if (c[k * 64] < 63) c[k * 64 + ++c[k * 64]] = i;
  });
  dev.queue.writeBuffer(lightBuf, 0, d); dev.queue.writeBuffer(cellBuf, 0, c); lightsDirty = false; cellAt = cx;
}
let cellAt = 1e9;

// ------------------------------------------------ streaming
const tiles = new Map(), flights = new Map(); let pending = null, queue = [];
worker.onerror = e => fail('Placement error: ' + e.message);
const request = i => { pending = i; worker.postMessage({ index: i }); };
function* install(o) { // spread uploads over frames
  const t = { inst: [], st: [], lights: [] }; tiles.set(o.index, t); if (o.flight) flights.set(o.index, o.flight);
  for (const m of o.meshes) { const vb = upload(m.vb, BU.VERTEX), ib = upload(m.ib, BU.INDEX); t.st.push(addStatic(m, { vb, ib, own: true, fmt: 'uint32', base: 0, lod: [[0, m.ib.byteLength / 4, 0]], cull: m.cull })); }
  for (const l of o.lights) { lights.add(l); t.lights.push(l); } lightsDirty = true; yield;
  let b = 0; for (const [k, a] of o.items) { const [mesh, mat, cull, sh] = k.split('|'), c = +cull || 1e9; for (let i = 11; i < a.length; i += 12) a[i] = c; t.inst.push(addInst(group(mesh, mat, sh === '1'), a)); if ((b += a.byteLength) > 4e5) { b = 0; yield; } }
}
function drop(i) { const t = tiles.get(i); tiles.delete(i); flights.delete(i); for (const r of t.inst) delInst(r); for (const s of t.st) { statics.splice(statics.indexOf(s), 1); draws.del(s.slot); s.vb.destroy(); s.ib.destroy(); } for (const l of t.lights) lights.delete(l); lightsDirty = true; }
let job = null;
function stream() {
  const mid = Math.floor((P.x - SEAM) / SPAN);
  if (job) { if (job.next().done) job = null; return; }
  if (queue.length) { const o = queue.shift(); if (Math.abs(o.index - mid) <= 7 && !tiles.has(o.index)) job = install(o); return; }
  for (const i of tiles.keys()) if (Math.abs(i - mid) > 7) { drop(i); return; }
  if (pending != null) return; let best = null; for (let i = mid - 6; i <= mid + 6; i++) if (!tiles.has(i) && (best == null || Math.abs(i - mid) < Math.abs(best - mid))) best = i; if (best != null) request(best);
}

// ------------------------------------------------ walker
const P = { x: +(Q.get('x') ?? 0), y: 0, z: 0, vx: 0, vy: 0, yaw: +(Q.get('yaw') ?? -4), pitch: +(Q.get('pitch') ?? 7.2), eye: 0, fov: 85, tfov: 85, stride: 0, right: false, air: false, vz: 0, jump: -1, dip: 0, dv: 0 };
const store = JSON.parse(localStorage.getItem('forest731') || '{}'), set = { sens: store.sensV2 ?? .5, vol: store.vol ?? .65, inv: store.inv ?? true };
const floorZ = (x, y) => { let z = ground.at(x, y, 2); const f = flights.get(Math.floor((x - SEAM) / SPAN)) || flights.get(Math.floor((x - SEAM) / SPAN) - 1); return deck(f, x, y, z); };
P.y = Q.has('y') ? +Q.get('y') : P.x ? center(P.x) : 0; P.z = floorZ(P.x, P.y); P.eye = P.z + 142;
const keys = new Set(); let menu = false, locked = false, started = false;
addEventListener('keydown', e => {
  if (e.code === 'Tab' || e.code === 'Escape') { e.preventDefault(); if (started && !e.repeat) toggleMenu(!menu); return; } if (menu) return menuKey(e);
  if (/^(Key[WASD]|Shift|Arrow|Space)/.test(e.code)) e.preventDefault(); keys.add(e.code); if (e.code === 'Space' && !e.repeat && started) P.jump = now;
});
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; $('#hint').hidden = locked || menu || !started; if (!locked) { keys.clear(); if (started && !menu) toggleMenu(true); } }); // Esc frees the mouse without a key event
const lock = again => { if (touch) return; try { canvas.requestPointerLock()?.catch?.(() => { if (!again) setTimeout(() => menu || lock(true), 1300); }); } catch { } }; // browsers refuse for about a second after Esc
canvas.addEventListener('click', () => { if (started && !menu && !touch) { audio(); lock(); } });
document.addEventListener('mousemove', e => { if (menu || !started || !(locked || e.buttons & 1)) return; const k = Math.min(1, P.fov / 85) * .026 * set.sens; P.yaw += e.movementX * k; P.pitch = clamp(P.pitch + (set.inv ? -1 : 1) * e.movementY * k, -85, 85); });
let wheelAcc = 0; addEventListener('wheel', e => { e.preventDefault(); if (menu || !started) return; wheelAcc += e.deltaMode ? e.deltaY * 33 : e.deltaY; while (Math.abs(wheelAcc) >= 50) { const s = Math.sign(wheelAcc); P.tfov = clamp(P.tfov + 5 * s, 30, 105); wheelAcc = Math.abs(wheelAcc) >= 100 ? wheelAcc - 100 * s : 0; } }, { passive: false });

const sensitivity = $('[data-k=sens] input');
const rows = [...document.querySelectorAll('.row')]; let sel = 0;
const save = () => localStorage.setItem('forest731', JSON.stringify({ sensV2: set.sens, vol: set.vol, inv: set.inv }));
const slide = { sens: u => set.sens = clamp(+u.toFixed(2), 0, 1), vol: u => set.vol = clamp(+u.toFixed(2), 0, 1) }; // 0..1 along the field
const act = {
  resume() { toggleMenu(false); audio(); },
  exit() { save(); if (history.length > 1 && document.referrer.startsWith(location.origin)) history.back(); else location.href = '../../'; }, // back() keeps the place on the page they came from
  inv() { set.inv = !set.inv; },
};
function draw() {
  rows.forEach((r, i) => { const k = r.dataset.k; r.classList.toggle('on', i === sel); if (k === 'inv') r.setAttribute('aria-checked', set.inv); if (!slide[k]) return;
    const p = Math.round(set[k] * 100);
    r.querySelector('i').style.width = p + '%';
    if (k === 'sens') { if (document.activeElement !== sensitivity) sensitivity.value = p; }
    else { r.querySelector('b').textContent = p + '%'; r.setAttribute('aria-valuenow', p); } });
  if (gain) gain.gain.value = set.vol;
}
function toggleMenu(v) { menu = v; $('#menu').hidden = !v; $('#hint').hidden = v || locked; if (v) { sel = 0; document.exitPointerLock?.(); keys.clear(); draw(); } else { save(); lock(); } }
function menuKey(e) {
  const k = rows[sel].dataset.k, nudge = d => slide[k]?.(set[k] + d);
  const f = { ArrowUp: () => sel = (sel + rows.length - 1) % rows.length, ArrowDown: () => sel = (sel + 1) % rows.length, ArrowRight: () => nudge(.05), ArrowLeft: () => nudge(-.05), Enter: () => act[k]?.() }[e.code]; if (f) { e.preventDefault(); f(); draw(); }
}
sensitivity.addEventListener('blur', () => {
  if (/^\d+$/.test(sensitivity.value)) slide.sens(Number(sensitivity.value) / 100);
  sensitivity.value = Math.round(set.sens * 100);
  draw(); save();
});
sensitivity.addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.key === 'Escape') sensitivity.value = '';
  if (['Enter', 'Escape', 'Tab'].includes(e.key)) { e.preventDefault(); sensitivity.blur(); }
});
rows.forEach((r, i) => {
  const k = r.dataset.k, f = e => { const q = r.querySelector('u').getBoundingClientRect(); slide[k](clamp((e.clientX - q.left) / q.width, 0, 1)); draw(); };
  r.addEventListener('pointerenter', () => { sel = i; draw(); });
  if (k === 'sens') {
    let start, dragging;
    r.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault(); sensitivity.blur();
      start = e.clientX; dragging = false; r.setPointerCapture(e.pointerId);
    });
    r.addEventListener('pointermove', e => {
      if (!r.hasPointerCapture(e.pointerId) || !(e.buttons & 1)) return;
      if (Math.abs(e.clientX - start) > 3) dragging = true;
      if (dragging) f(e);
    });
    r.addEventListener('pointerup', e => {
      if (!r.hasPointerCapture(e.pointerId)) return;
      if (dragging) save();
      else { sensitivity.focus(); sensitivity.select(); }
    });
  }
  else if (slide[k]) { r.addEventListener('pointerdown', e => { r.setPointerCapture(e.pointerId); f(e); }); r.addEventListener('pointermove', e => { if (e.buttons & 1) f(e); }); }
  else r.addEventListener('click', () => { act[k](); draw(); });
});

// ------------------------------------------------ sound
let ac = null, gain = null, crunch = [], lastS = 0; const fr = new Rng(326);
async function audio() { if (ac) return ac.resume(); ac = new AudioContext(); gain = ac.createGain(); gain.gain.value = set.vol; gain.connect(ac.destination); const load = async n => ac.decodeAudioData(await (await fetch('data/snd/' + n)).arrayBuffer());
  try { const g = ac.createBufferSource(); g.buffer = await load(pack ? 'Grove.flac' : 'Grove.wav'); g.loop = true; const amb = ac.createGain(); amb.gain.value = 1.6; g.connect(amb).connect(gain); g.start(); crunch = await Promise.all([0, 1, 2, 3, 4, 5, 6].map(i => load(`Crunch${i}.wav`))); } catch (e) { console.warn('audio', e); } }
function step(run, k = 1) { if (!crunch.length) return; lastS = (lastS + fr.i(1, crunch.length - 1)) % crunch.length; const s = ac.createBufferSource(), g = ac.createGain(), lp = ac.createBiquadFilter(), t = ac.currentTime; s.buffer = crunch[lastS]; lp.type = 'lowpass'; lp.frequency.value = run ? 1500 : 1150; lp.Q.value = .4; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime((run ? .27 : .19) * k * fr.r(.85, 1.05), t + .03); s.playbackRate.value = fr.r(.82, .95); s.connect(lp).connect(g).connect(gain); s.start(); }

// ------------------------------------------------ loose leaves underfoot
const LR = new Rng(815), litter = []; const litBuf = [];
function placeLeaf(L, x, y, fz) { const z = fz ?? floorZ(x, y) + .5, N = groundN(x, y); L.x = x; L.y = y; L.z = L.rest = z; L.q = qmul(between(N), rotator(L.pit * 0, L.yaw, 0)); }
const groundN = (x, y) => { const n = [floorZ(x - 5, y) - floorZ(x + 5, y), floorZ(x, y - 5) - floorZ(x, y + 5), 10], l = Math.hypot(...n); return n.map(v => v / l); };
function initLitter() { for (let k = 0; k < 8; k++) litBuf.push(new Float32Array(394 * 12)); for (let i = 0; i < 3150; i++) { const x = P.x + LR.r(-720, 940), y = center(x) + LR.r(-93, 93), L = { k: i % 8, i: i >> 3, s: LR.r(.3, .65), yaw: LR.r(-180, 180), pit: 0, roll: 0, rnd: LR.f(), v: null }; placeLeaf(L, x, y); L.z += LR.r(.1, 1.45); litter.push(L); writeLeaf(L); }
  litBuf.forEach((b, k) => { b.reg = addInst(group('SM_Fallen' + k, geo.slots['SM_Fallen' + k], false), b); b.lo = 1e9; b.hi = -1; }); }
function writeLeaf(L) { const b = litBuf[L.k]; b.set([L.x, L.y, L.z, ...L.q, L.s, L.s, L.s, L.rnd, 640], L.i * 12); b.lo = Math.min(b.lo ?? 1e9, L.i); b.hi = Math.max(b.hi ?? -1, L.i); }
let kicks = 0;
function moveLitter(dt, contact, hx, hy) {
  const fx = P.x + hx * 19 - hy * (P.right ? 10 : -10), fy = P.y + hy * 19 + hx * (P.right ? 10 : -10); let moved = 0;
  for (const L of litter) {
    if (!L.v) {
      if ((L.x < P.x - 720 || L.x > P.x + 940) && moved < 500) { let x = L.x; const n = Math.ceil((x < P.x ? P.x - 720 - x : x - P.x - 940) / 1660); x += (x < P.x ? 1 : -1) * 1660 * n; placeLeaf(L, x, center(x) + LR.r(-96, 96)); writeLeaf(L); moved++; }
      if (!contact) continue; const dx = L.x - fx, dy = L.y - fy, d = Math.hypot(dx, dy); if (d > 22 || Math.abs(L.z - P.z) > 20) continue;
      const a = LR.r(36, 134), b = LR.r(23, 113) / (d || 1); L.v = [hx * a + dx * b, hy * a + dy * b, LR.r(44, 145)]; L.spin = LR.r(-540, 540); L.pit = L.roll = 0; kicks++;
    }
    L.v[2] -= 480 * dt; const f = Math.exp(-1.45 * dt); for (let k = 0; k < 3; k++) L.v[k] *= f; L.x += L.v[0] * dt; L.y += L.v[1] * dt; L.z += L.v[2] * dt; L.yaw += L.spin * dt; L.roll += L.spin * .86 * dt; L.pit += Math.sin(now * 15 + L.i) * 205 * dt; L.q = rotator(L.pit, L.yaw, L.roll);
    const z = floorZ(L.x, L.y) + .53; if (L.z <= z && L.v[2] <= 0) { placeLeaf(L, L.x, L.y, z); L.v = null; } writeLeaf(L);
  }
  for (const b of litBuf) if (b.hi >= b.lo) { dev.queue.writeBuffer(b.reg.g.buf, (b.reg.at + b.lo) * 48, b, b.lo * 12, (b.hi - b.lo + 1) * 12); b.lo = 1e9; b.hi = -1; }
}

let now = 0, auto = Q.get('auto'); // auto=walk|run|back : hands-free traverse for checks
function walk(dt) {
  if (Q.has('hold')) return; let f = +(keys.has('KeyW')) - +(keys.has('KeyS')), r = +(keys.has('KeyD')) - +(keys.has('KeyA')), run = keys.has('ShiftLeft') || keys.has('ShiftRight');
  if (auto && started) { const s = auto === 'back' ? -105 : 105; P.yaw = Math.atan2(center(P.x + s) - P.y, s) * 57.29578; P.pitch = -9; f = 1; r = 0; run = auto !== 'walk'; }
  const a = P.yaw * Math.PI / 180, sp = run ? 476 : 228, l = Math.hypot(f, r) || 1, wx = (Math.cos(a) * f - Math.sin(a) * r) / l * sp, wy = (Math.sin(a) * f + Math.cos(a) * r) / l * sp;
  const dx = wx - P.vx, dy = wy - P.vy, dl = Math.hypot(dx, dy), m = Math.min(dl, (P.air ? 600 : 2048) * dt); if (dl > 1e-3) { P.vx += dx / dl * m; P.vy += dy / dl * m; }
  const go = (x, y) => { const d = Math.hypot(x - P.x, y - P.y); if (d < 1e-4 || Math.abs(y - center(x)) > 3900) return false; if (P.air) { if (floorZ(x, y) > P.z + 12) return false; P.x = x; P.y = y; return true; } const s = 8, ux = (x - P.x) / d, uy = (y - P.y) / d; const rise = floorZ(P.x + ux * s, P.y + uy * s) - floorZ(P.x, P.y); if (rise > s * 1.28 && floorZ(P.x + ux * 40, P.y + uy * 40) - P.z > 32) return false; P.x = x; P.y = y; return true; };
  if (P.vx || P.vy) { // straight ahead, else slide along the slope; keep the last side so it does not jitter
    const q = P.side || 1, t = [0, .35 * q, -.35 * q, .7 * q, -.7 * q, 1.05 * q, -1.05 * q, 1.4 * q, -1.4 * q].find(t => { const k = Math.cos(t) * dt, s = Math.sin(t), c = Math.cos(t); return go(P.x + (P.vx * c - P.vy * s) * k, P.y + (P.vx * s + P.vy * c) * k); });
    if (t === undefined) P.vx = P.vy = 0; else P.side = Math.sign(t);
  }
  const fz = floorZ(P.x, P.y); let land = 0; // Space: ~70 cm hop, buffered so a press just before landing still counts
  if (!P.air && now - P.jump < .13 && P.jump >= 0) { P.air = true; P.vz = 370; P.jump = -1; }
  if (P.air) { const lag = (P.eye - P.z - 141) * Math.exp(-dt * 13); P.z += P.vz * dt - 490 * dt * dt; P.vz -= 980 * dt; if (P.z <= fz && P.vz < 0) { land = -P.vz; P.z = fz; P.air = false; P.vz = 0; P.dv = -Math.min(land, 600) * .8; } else P.z = Math.max(P.z, fz); P.eye = P.z + 141 + lag; }
  else { P.z = fz; const ez = P.z + 141; P.eye += (ez - P.eye) * (1 - Math.exp(-dt * 13)); P.eye = clamp(P.eye, ez - 14, ez + 14); }
  P.dv += (-196 * P.dip - 28 * P.dv) * dt; P.dip += P.dv * dt; // knees absorb the landing
  const v = Math.hypot(P.vx, P.vy); let contact = false; if (land) { contact = true; P.stride = 0; step(false, 1.25); } P.stride = v > 20 && !P.air ? P.stride + v * dt : 0; const len = 75 + 41 * clamp((v - 228) / 248, 0, 1); if (P.stride >= len) { P.stride %= len; contact = true; step(run); P.right = !P.right; }
  if (litter.length) moveLitter(dt, contact, v ? P.vx / v : 0, v ? P.vy / v : 0);
}

// ------------------------------------------------ targets
const CSM = mobile ? 1024 : 2048, csmTex = dev.createTexture({ size: [CSM, CSM, 3], format: 'depth32float', usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING }), csmV = [0, 1, 2].map(i => csmTex.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 }));
const fog3 = [0, 1, 2].map(() => dev.createTexture({ size: [160, 90, 64], dimension: '3d', format: HDR, usage: TU.STORAGE_BINDING | TU.TEXTURE_BINDING }).createView());
const frameU = buf(1024, BU.UNIFORM | BU.COPY_DST), viewU = Array.from({ length: NV }, () => { const b = buf(224, BU.UNIFORM | BU.COPY_DST); return { b, bg: dev.createBindGroup({ layout: L0, entries: [{ binding: 0, resource: { buffer: b } }] }) }; });
const exB = upload(new Float32Array([5, .06]), BU.STORAGE | BU.COPY_SRC), hiB = buf(256, BU.STORAGE), exU = buf(32, BU.UNIFORM | BU.COPY_DST);
let R = null, reset = 1, scale = +(Q.get('scale') || 1);
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, mobile ? 1.25 : 2), fixed = Q.get('res')?.split('x').map(Number); let w = fixed ? fixed[0] : canvas.clientWidth * dpr, h = fixed ? fixed[1] : canvas.clientHeight * dpr; const mx = +(Q.get('max') || (mobile ? 960 : 2560)), extent = mobile ? Math.max(w, h) : w; if (extent > mx) { h *= mx / extent; w *= mx / extent; } w = Math.max(64, Math.floor(w * scale / 2) * 2); h = Math.max(64, Math.floor(h * scale / 2) * 2); if (R && R.w === w && R.h === h) return;
  R?.all.forEach(t => t.destroy()); canvas.width = w; canvas.height = h; const all = [], t = (format, ww = w, hh = h) => { const x = dev.createTexture({ size: [Math.max(1, ww), Math.max(1, hh)], format, usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING }); all.push(x); return x.createView(); };
  R = { w, h, all, gb: GF.map(f => t(f)), dep: t('depth32float'), ao: t('rg16float', w >> 1, h >> 1), hdr: t(HDR), taa: [t(HDR), t(HDR)], blo: [1, 2, 3, 4, 5, 6].map(i => t(HDR, w >> i, h >> i)), ldr: t('rgba8unorm') }; R.bas = t(HDR, w >> 5, h >> 5);
  const U = { buffer: frameU }, csA = csmTex.createView({ dimension: '2d-array' }), spA = spotMaps.createView({ dimension: '2d-array' }), LB = { buffer: lightBuf }, CB = { buffer: cellBuf }, E = { buffer: exB };
  R.bAo = Pao.bg({ 0: U, 1: R.dep, 2: R.gb[1] });
  R.bLight = Plight.bg({ 0: U, 1: R.gb[0], 2: R.gb[1], 3: R.gb[2], 4: R.gb[3], 5: R.dep, 6: R.ao, 7: csA, 8: spA, 9: cmp, 10: LB, 11: CB, 12: sky.view, 13: linW, 14: fog3[2] });
  const fg = (o, h_) => Pfog.bg({ 0: U, 1: o, 2: h_, 3: lin, 7: csA, 8: spA, 9: cmp, 10: LB, 11: CB }); R.bFog = [0, 1].map(i => [fg(fog3[i], fog3[1 - i]), fg(fog3[2], fog3[i])]);
  R.bTaa = [0, 1].map(i => Ptaa.bg({ 0: U, 1: R.hdr, 2: R.taa[1 - i], 3: R.gb[3], 4: R.dep, 5: lin, 6: E })); R.bExp = [0, 1].map(i => Pexp.bg({ 0: R.taa[i], 1: { buffer: hiB }, 2: E, 3: { buffer: exU } }));
  R.bDown = [0, 1].map(i => Pdown.bg({ 0: R.taa[i], 1: lin })); R.bD = R.blo.slice(0, 5).map(b => Pdown.bg({ 0: b, 1: lin })); R.bU = R.blo.map(b => Pup.bg({ 0: b, 1: lin })); R.bBas = Pdown.bg({ 0: R.blo[3], 1: lin });
  R.bTone = [0, 1].map(i => Ptone.bg({ 0: U, 1: R.taa[i], 2: R.blo[0], 3: lin, 4: E, 5: R.gb[3], 6: R.bas })); R.bLeaf = Pleaf.bg({ 0: R.ldr }); reset = 1;
}

// ------------------------------------------------ matrices (column major). Reverse-Z infinite projection.
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const basis = (yaw, pitch) => { const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b); return { f: [cb * ca, cb * sa, sb], r: [-sa, ca, 0], u: [-sb * ca, -sb * sa, cb] }; };
const persp = (b, tx, ty, jx = 0, jy = 0) => { const { f, r, u } = b; const o = new Float32Array(16); for (let i = 0; i < 3; i++) { o[i * 4] = r[i] / tx + f[i] * jx; o[i * 4 + 1] = u[i] / ty + f[i] * jy; o[i * 4 + 2] = 0; o[i * 4 + 3] = f[i]; } o[14] = 5; return o; };
const planesOf = m => { const r = i => [m[i], m[4 + i], m[8 + i], m[12 + i]], w = r(3), P_ = []; for (const [i, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) { const a = r(i), p = i === 2 && s === 1 ? a : w.map((x, k) => x + s * a[k]); const l = Math.hypot(p[0], p[1], p[2]); P_.push(l > 1e-9 ? p.map(x => x / l) : [0, 0, 0, 1e9]); } return P_; };
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const sunB = (() => { const f = geo.sun.d, r = norm3(cross3([0, 0, 1], f)), u = cross3(f, r); return { f, r, u }; })();
const cas = [0, 1, 2].map(() => ({ m: null, cam: [0, 0, 0], ok: false })), splits = [620, 1500, 3650];
function cascade(i, cam, b, tx, ty) {
  const n = i ? splits[i - 1] * .9 : 0, f = splits[i], k = tx * tx + ty * ty, cz = Math.min(f, (f + n) / 2 * (1 + k)), rad = Math.ceil(Math.max(Math.hypot(f - cz, f * Math.sqrt(k)), Math.hypot(cz - n, n * Math.sqrt(k))) / 20) * 20;
  const c = cam.map((v, j) => v + b.f[j] * cz), tex = 2 * rad / CSM, d3 = (a, q) => a[0] * q[0] + a[1] * q[1] + a[2] * q[2];
  const sx = Math.round(d3(c, sunB.r) / tex) * tex, sy = Math.round(d3(c, sunB.u) / tex) * tex, sz = d3(c, sunB.f), ext = 2600 + rad, C = cas[i]; // camera-independent snapped centre
  C.world = { sx, sy, sz, rad, ext }; C.rad = rad; C.ok = true;
}
const casMat = (C, cam) => { const { sx, sy, sz, rad, ext } = C.world, d3 = q => cam[0] * q[0] + cam[1] * q[1] + cam[2] * q[2], o = new Float32Array(16), { f, r, u } = sunB; for (let i = 0; i < 3; i++) { o[i * 4] = r[i] / rad; o[i * 4 + 1] = u[i] / rad; o[i * 4 + 2] = f[i] / (2 * ext); } o[12] = (d3(r) - sx) / rad; o[13] = (d3(u) - sy) / rad; o[14] = (d3(f) - sz + ext) / (2 * ext); o[15] = 1; return o; };

// ------------------------------------------------ frame
const tune = { amb: +(Q.get('amb') ?? .46), bias: +(Q.get('bias') ?? -1.3), sky: 1, sunVol: +(Q.get('shaft') ?? 3.8), sat: +(Q.get('sat') ?? 1.17), sun: +(Q.get('sun') ?? 1.3), wet: +(Q.get('wet') ?? 1), mist: +(Q.get('mist') ?? 2.4), lod: +(Q.get('lod') ?? 1) }; let frame = 0, prev = null, stats = { gpu: {} };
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
  p.setVertexBuffer(0, VB); p.setIndexBuffer(IB, 'uint16');
  for (const g of glist) { if (!g.n || (depthOnly && !g.sh)) continue; mat(g.mat); p.setBindGroup(2, g.dbg, [g.slot * 256]); for (let l = 0; l < g.nl; l++) { p.setVertexBuffer(1, visBuf[v], (g.vis + l * g.cap) * 4, g.cap * 4); p.drawIndexedIndirect(argBuf[v], (g.arg + l * 5) * 4); } }
}
const setView = (v, vp, vpn, pvp, cam, pcam, t, pt) => { const d = new Float32Array(56); d.set(vp); d.set(vpn, 16); d.set(pvp, 32); d.set([...cam, t, ...pcam, pt], 48); dev.queue.writeBuffer(viewU[v].b, 0, d); };
const fsPass = (e, view, P_, bg, x = {}) => { const p = e.beginRenderPass({ colorAttachments: [{ view, loadOp: x.load || 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }], ...(x.t || {}) }); p.setPipeline(P_); if (x.blend) p.setBlendConstant([x.blend, x.blend, x.blend, 1]); p.setBindGroup(0, bg); p.draw(3); p.end(); };

function render(dt) {
  resize(); if (dirtyGroups) rebuildGroups(); const cam = [P.x, P.y, P.eye + P.dip]; if (lightsDirty || Math.abs(cellAt - P.x) > 600) syncLights(P.x);
  const b = basis(P.yaw, P.pitch), tx = Math.tan(P.fov * Math.PI / 360) * Math.min(1, R.w / R.h), ty = tx * R.h / R.w, ji = frame % 8 + 1, jx = (halton(ji, 2) - .5) * 2 / R.w, jy = (halton(ji, 3) - .5) * 2 / R.h;
  const vpn = persp(b, tx, ty), vp = persp(b, tx, ty, jx, jy); if (!prev) prev = { vpn, cam, t: now, j: [0, 0] };
  const lodK = R.w / (2 * tx) / 1.15 * tune.lod, order = frame % 4, todo = [0]; if (frame % 2 === 0 || !cas[1].ok || reset) todo.push(1); if (order === 1 || !cas[2].ok || reset) todo.push(2); // far cascades refresh at 1/2 and 1/4 rate
  const cb = basis(P.yaw, P.pitch), ctx_ = Math.tan(Math.max(P.fov, 85) * Math.PI / 360) * Math.min(1, R.w / R.h); for (const i of todo) cascade(i, cam, cb, ctx_, ctx_ * R.h / R.w);
  const cm = cas.map(C => casMat(C, cam)), F = new Float32Array(256); let o = 0; const put = (...a) => { F.set(a.flat(), o); o += a.flat().length; };
  F.set(vpn, 16); F.set(prev.vpn, 32); cm.forEach((m, i) => F.set(m, 48 + i * 16)); o = 96;
  put(cam, now, prev.cam, dt, sunDir, 1, sky.sun.map((v, k) => v * tune.sun * [1.06, 1, .86][k]), 3650, [R.w, R.h], [jx, jy], [splits[0] * .95, splits[1] * .95, 0, 0], b.f, frame, b.r, tx, b.u, ty); 
  o = 132; for (const c of sky.sh) put(c, 0); put([.12, .15, .125], 0, 3.4e-5 * tune.mist, 2e-4, 250, .5 * 1.37, cell0, 75, 256, tune.wet, tune.amb, tune.sky, tune.sunVol, tune.sat, prev.j, reset, .28 * clamp(1 / 60 / Math.max(dt, .004), .4, 1.5));
  dev.queue.writeBuffer(frameU, 0, F); dev.queue.writeBuffer(exU, 0, new Float32Array([dt, frame < 4 ? 1 : 0, -4.18, -3.36, tune.bias, 1.4, .85, 0]));
  setView(0, vp, vpn, prev.vpn, cam, prev.cam, now, prev.t); const pl = planesOf(vp), cp = {};
  writeCull(0, pl, cam, lodK, R.w / tx * .5 / .55); for (const i of todo) { setView(i + 1, cm[i], cm[i], cm[i], cam, cam, now, now); cp[i] = planesOf(cm[i]); writeCull(i + 1, cp[i], cam, lodK * [.6, .45, .3][i], R.w / tx * .5 / 1.6); }
  let spot = null; if (started !== false && spotQ.length && tiles.size > 11) { spot = spotQ[0]; }
  const e = dev.createCommandEncoder(); cullPass(e, 0, true); for (const i of todo) cullPass(e, i + 1);
  todo.forEach((i, n) => { const p = e.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: csmV[i], depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1 }, ...(n === 0 ? tw(1) : {}) }); drawScene(p, i + 1, cp[i], cam, lodK * [.6, .45, .3][i], true); p.end(); });
  if (spot) { spotQ.shift(); const m = spot.m, sp = planesOf(m); setView(4, m, m, m, spot.p, spot.p, 0, 0); writeCull(4, sp, spot.p, 350, 400); cullPass(e, 4); const p = e.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: spotMaps.createView({ dimension: '2d', baseArrayLayer: spot.lay, arrayLayerCount: 1 }), depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1 } }); drawScene(p, 4, sp, spot.p, 350, true); p.end(); spot.done = true; lightsDirty = true; }
  tris = calls = 0; { const p = e.beginRenderPass({ colorAttachments: R.gb.map((view, i) => ({ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] })), depthStencilAttachment: { view: R.dep, depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 0 }, ...tw(2) }); drawScene(p, 0, pl, cam, lodK, false); p.end(); }
  fsPass(e, R.ao, Pao.p, R.bAo, { t: tw(3) }); const h = frame & 1;
  { const p = e.beginComputePass(tw(4)); p.setPipeline(Pfog.p.scatter); p.setBindGroup(0, R.bFog[h][0]); p.dispatchWorkgroups(40, 23, 16); p.setPipeline(Pfog.p.integrate); p.setBindGroup(0, R.bFog[h][1]); p.dispatchWorkgroups(20, 12, 1); p.end(); }
  fsPass(e, R.hdr, Plight.p, R.bLight, { t: tw(5) }); fsPass(e, R.taa[h], Ptaa.p, R.bTaa[h], { t: tw(6) });
  { const p = e.beginComputePass(); p.setBindGroup(0, R.bExp[h]); p.setPipeline(Pexp.p.hist); p.dispatchWorkgroups(20, 11); p.setPipeline(Pexp.p.solve); p.dispatchWorkgroups(1); p.end(); }
  fsPass(e, R.blo[0], Pdown.p, R.bDown[h]); for (let i = 1; i < 6; i++) fsPass(e, R.blo[i], Pdown.p, R.bD[i - 1]); fsPass(e, R.bas, Pdown.p, R.bBas); for (let i = 5; i > 0; i--) fsPass(e, R.blo[i - 1], Pup.p, R.bU[i], { load: 'load', blend: .5 });
  fsPass(e, R.ldr, Ptone.p, R.bTone[h], { t: tw(7) }); fsPass(e, ctx.getCurrentTexture().createView(), Pleaf.p, R.bLeaf);
  const T_ = ts && !ts.busy; if (T_) { e.resolveQuerySet(ts.q, 0, 16, ts.r, 0); e.copyBufferToBuffer(ts.r, 0, ts.m, 0, 128); } dev.queue.submit([e.finish()]);
  if (T_) { ts.busy = true; ts.m.mapAsync(GPUMapMode.READ).then(() => { const a = new BigUint64Array(ts.m.getMappedRange().slice(0)); ts.m.unmap(); ts.busy = false; TN.forEach((n, i) => { const v = Number(a[i * 2 + 1] - a[i * 2]) / 1e6; if (v >= 0 && v < 200) stats.gpu[n] = (stats.gpu[n] ?? v) * .9 + v * .1; }); stats.gpu.total = Number(a[15] - a[0]) / 1e6; }, () => { ts.busy = false; }); }
  prev = { vpn, cam, t: now, j: [jx, jy] }; reset = 0; frame++;
}

// ------------------------------------------------ start
for (let i = 0; i < need.length; i++) { say('Building trails and planting trees', .84 + .15 * i / need.length); if (!early.length) await new Promise(r => wake = r); for (const _ of install(early.shift())); }
worker.onmessage = ({ data: o }) => { pending = null; queue.push(o); };
initLitter(); let last = performance.now(), ft = []; const hud = $('#hud'); hud.hidden = !Q.has('stats');
function tick(t) {
  requestAnimationFrame(tick); const raw = (t - last) / 1000; last = t; const dt = clamp(raw, .001, .05); if (document.hidden) return;
  if (!menu) { now += dt; P.fov += (P.tfov - P.fov) * (1 - Math.exp(-16 * dt)); walk(dt); } stream(); const c0 = performance.now(); try { render(dt); } catch (e) { fail('Rendering error: ' + e.message); }
  ft.push([raw * 1000, performance.now() - c0]); if (ft.length > 4000) ft.shift();
  if (!hud.hidden && frame % 20 === 0) { const l = ft.slice(-60), f = l.reduce((a, x) => a + x[0], 0) / l.length; hud.textContent = `${(1000 / f).toFixed(0)} fps  ${f.toFixed(1)} ms  cpu ${(l.reduce((a, x) => a + x[1], 0) / l.length).toFixed(1)}\n${R.w}x${R.h}  static ${(tris / 1e6).toFixed(2)}M / ${calls}\nx ${P.x.toFixed(0)} y ${P.y.toFixed(0)} z ${P.z.toFixed(0)}  tiles ${tiles.size}\n` + Object.entries(stats.gpu).map(([k, v]) => k + ' ' + v.toFixed(2)).join('  '); }
}
if (touch) touchControls(canvas, P, keys, set, audio, toggleMenu, () => { P.jump = now; });
requestAnimationFrame(tick); await dev.queue.onSubmittedWorkDone(); say('', 1); started = true; $('#load').hidden = true; $('#hint').hidden = false; if (pack && !mobile) sharpen();
window.forest = { more, sky, statics, get glist() { return glist; }, P, set, tune, stats, errors, ft, tiles, keys, flights, get ready() { return !more.left && !spotQ.length && frame > 90; }, get kicks() { return kicks; }, get frame() { return frame; }, reset() { reset = 1; ft.length = 0; }, floorZ, center, walk, setAuto(a) { auto = a; }, setTime(t) { now = t; }, groups: () => glist.length, adapter: adapter.info };
