import * as W from './shaders.js';
// What the tyres do to the forest floor: tracks in two pictures that the ground reads (Tracks.cpp) and soil, leaves and dust in the air (Dirt.cpp, MakeDirt.cpp of the Unreal version). Centimetres and Unreal axes; tracks in metres with y turned over.
const SIDE = 3.2, WIN = 16, CELLS = 88, STRIP = 4.8, FAR = 281.6, NEAR = 51.2, TF = 'rgb10a2unorm', CLEAN = [.5, 0, 0, 1];
const wrap = (a, n) => ((a % n) + n) % n, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, R = Math.random;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = Math.hypot;

export default function dirt({ dev, mobile, lin, bin, frameU, shadow, cmp, origin }) {
  const BU = GPUBufferUsage, TU = GPUTextureUsage, N = mobile ? 2048 : 4096, FS = GPUShaderStage.FRAGMENT, VS = GPUShaderStage.VERTEX, module = dev.createShaderModule({ code: W.TRACK });
  const levels = n => Math.floor(Math.log2(n)) + 1, tex = (w, h, format, mipLevelCount) => dev.createTexture({ size: [w, h], format, mipLevelCount, usage: TU.TEXTURE_BINDING | TU.RENDER_ATTACHMENT | TU.COPY_DST });
  const L1 = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: FS, texture: {} }, { binding: 1, visibility: FS, sampler: {} }] }), layout = dev.createPipelineLayout({ bindGroupLayouts: [L1] }), bare = dev.createPipelineLayout({ bindGroupLayouts: [] });
  const smooth = dev.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeV: 'repeat' }), one = { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' };
  const half = Object.fromEntries([TF, 'rgba8unorm'].map(format => [format, dev.createRenderPipeline({ layout, vertex: { module, entryPoint: 'full' }, fragment: { module, entryPoint: 'half', targets: [{ format }] } })])), wipe = dev.createRenderPipeline({ layout: bare, vertex: { module, entryPoint: 'full' }, fragment: { module, entryPoint: 'clean', targets: [{ format: TF }] } });
  const stampP = dev.createRenderPipeline({ layout, vertex: { module, entryPoint: 'strip', buffers: [{ arrayStride: 20, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32' }] }] }, fragment: { module, entryPoint: 'stamp', targets: [{ format: TF, blend: { color: one, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }] } });
  const mipped = (t, format) => { const n = t.mipLevelCount, v = Array.from({ length: n }, (_, i) => t.createView({ baseMipLevel: i, mipLevelCount: 1 })), bg = v.map(resource => dev.createBindGroup({ layout: L1, entries: [{ binding: 0, resource }, { binding: 1, resource: lin }] }));
    return { t, v, mips(e, [x0, y0, x1, y1] = [0, 0, t.width, t.height]) { for (let i = 1; i < n; i++) { const w = Math.max(1, t.width >> i), h = Math.max(1, t.height >> i), a = clamp((x0 >> i) - 1, 0, w - 1), b = clamp((y0 >> i) - 1, 0, h - 1), c = clamp((x1 >> i) + 2, a + 1, w), d = clamp((y1 >> i) + 2, b + 1, h); const p = e.beginRenderPass({ colorAttachments: [{ view: v[i], loadOp: 'load', storeOp: 'store' }] }); p.setPipeline(half[format]); p.setBindGroup(0, bg[i - 1]); p.setScissorRect(a, b, c - a, d - b); p.draw(3); p.end(); } } }; };
  const near = mipped(tex(N, N, TF, levels(N)), TF), far = mipped(tex(N, N, TF, levels(N)), TF);
  { const e = dev.createCommandEncoder(); for (const t of [near, far]) for (const view of t.v) e.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: CLEAN }] }).end(); dev.queue.submit([e.finish()]); }

  // ---- tracks
  let stamps = null, soil = null, laid = 0; const cells = new Map(), held = Array(WIN * WIN).fill(null), live = [[], [], []], wide = [[], [], []], trail = [0, 1, 2, 3].map(() => ({ on: false })); let wait = 0;
  // seg: ends of the older edge, of the newer one, place on the stamp, strength at both, stamp (0 splat, 1 slide, 2 roll)
  const box = s => [Math.min(s[0], s[2], s[4], s[6]), Math.min(s[1], s[3], s[5], s[7]), Math.max(s[0], s[2], s[4], s[6]), Math.max(s[1], s[3], s[5], s[7])];
  function put(s) {
    laid++; const b = box(s); live[s[12]].push(s); wide[s[12]].push(s);
    for (let j = Math.floor(b[1] / SIDE); j <= Math.floor(b[3] / SIDE); j++) for (let i = Math.floor(b[0] / SIDE); i <= Math.floor(b[2] / SIDE); i++) { const k = i + ',' + j; let l = cells.get(k); if (!l) cells.set(k, l = []); if (l.length > 700) l.splice(0, 100); l.push(s); }
  }
  const splat = (x, y, r, k) => { const t = R() * 6.283, a = Math.cos(t) * r, b = Math.sin(t) * r; put([x - a + b, y - b - a, x + a + b, y + b - a, x - a - b, y - b + a, x + a - b, y + b + a, 0, 1, k, k, 0]); };
  const tri = (o, s, dx, dy, k) => { const v = (i, u, w, a) => o.push((s[i] + dx) * k, (s[i + 1] + dy) * k, u, w, a); v(0, 0, s[8], s[10]); v(2, 1, s[8], s[10]); v(6, 1, s[9], s[11]); v(0, 0, s[8], s[10]); v(6, 1, s[9], s[11]); v(4, 0, s[9], s[11]); };
  const VB = dev.createBuffer({ size: 4 << 20, usage: BU.VERTEX | BU.COPY_DST });
  function print(e, T, jobs, rect) { // jobs: [scissor or null, wipe it first, segments by stamp, dx, dy, clip units per metre]
    const v = [], runs = []; for (const [sc, wash, segs, place, k] of jobs) { const r = []; segs.forEach((l, i) => { const at = v.length / 5; for (const s of l) for (const [dx, dy] of place(s)) if (v.length < 1e6) tri(v, s, dx, dy, k); const n = v.length / 5 - at; if (n) r.push([i, at, n]); }); if (r.length || wash) runs.push([sc, wash, r]); }
    if (!runs.length) return; if (v.length) dev.queue.writeBuffer(VB, 0, new Float32Array(v));
    const p = e.beginRenderPass({ colorAttachments: [{ view: T.v[0], loadOp: 'load', storeOp: 'store' }] }); p.setVertexBuffer(0, VB); for (const [sc, wash, r] of runs) { if (sc) p.setScissorRect(...sc); else p.setScissorRect(0, 0, N, N); if (wash) { p.setPipeline(wipe); p.draw(3); } p.setPipeline(stampP); for (const [i, at, n] of r) { p.setBindGroup(0, stamps[i]); p.draw(n, 1, at); } } p.end(); T.mips(e, rect);
  }
  const flush = (T, ...a) => { const e = dev.createCommandEncoder(); print(e, T, ...a); dev.queue.submit([e.finish()]); }, px = N / NEAR;
  function pictures(dt, cx, cy) {
    const I = Math.floor(cx / SIDE), J = Math.floor(cy / SIDE), jobs = [], cp = N / WIN, group = l => [0, 1, 2].map(k => l.filter(s => s[12] === k)); let rect = [N, N, 0, 0]; const grow = (a, b, c, d) => { rect = [Math.min(rect[0], a), Math.min(rect[1], b), Math.max(rect[2], c), Math.max(rect[3], d)]; };
    // the sharp picture follows the car: squares that come in are wiped, and what is known of them drawn again
    for (let j = J - 7; j <= J + 7; j++) for (let i = I - 7; i <= I + 7; i++) { const wi = wrap(i, WIN), wj = wrap(j, WIN), k = i + ',' + j, h = held[wj * WIN + wi]; if (h === k) continue; held[wj * WIN + wi] = k; const old = cells.get(k); if (!h && !old) continue; const r = [wi * cp, wj * cp, cp, cp]; grow(r[0], r[1], r[0] + cp, r[1] + cp); jobs.push([r, true, group(old || []), () => [[(wi - i) * SIDE, (wj - j) * SIDE]], 1 / NEAR]); }
    if (live.some(l => l.length)) jobs.push([null, false, live.map(l => l.splice(0)), s => { const b = box(s), x = -Math.floor(b[0] / NEAR) * NEAR, y = -Math.floor(b[1] / NEAR) * NEAR, o = []; for (const dx of b[2] + x > NEAR ? [x, x - NEAR] : [x]) for (const dy of b[3] + y > NEAR ? [y, y - NEAR] : [y]) { o.push([dx, dy]); grow(Math.max(0, (b[0] + dx) * px), Math.max(0, (b[1] + dy) * px), Math.min(N, (b[2] + dx) * px), Math.min(N, (b[3] + dy) * px)); } return o; }, 1 / NEAR]);
    if (jobs.length) flush(near, jobs, rect);
    wait += dt; if (wait > .3 && wide.some(l => l.length)) { wait = 0; const f = N / FAR; let r = [N, N, 0, 0]; for (const l of wide) for (const s of l) { const b = box(s); r = [Math.min(r[0], (b[0] + FAR / 2) * f), Math.min(r[1], (b[1] + FAR / 2) * f), Math.max(r[2], (b[2] + FAR / 2) * f), Math.max(r[3], (b[3] + FAR / 2) * f)]; } flush(far, [[null, false, wide.map(l => l.splice(0)), () => [[FAR / 2, FAR / 2]], 1 / FAR]], r); }
  }
  function track(w, i, soft, dt) {
    const t = trail[i]; if (!w.on) { t.on = false; return; } const x = w.p[0] / 100, y = -w.p[1] / 100, fl = len(w.f[0], w.f[1]) || 1, fx = w.f[0] / fl, fy = -w.f[1] / fl, slip = len(...w.s) / 100, press = Math.min(1, .45 + w.load * .55) * soft, sl = ss(.8, 4, slip) * press, ro = press * (1 - .8 * ss(.8, 4, slip));
    if (!t.on) Object.assign(t, { on: true, v: R(), x: x - fx * .16, y: y - fy * .16, l: [x - fx * .16 - fy * .28, y - fy * .16 + fx * .28], r: [x - fx * .16 + fy * .28, y - fy * .16 - fx * .28], ro: 0, sl: 0, way: 0 });
    const dx = x - t.x, dy = y - t.y, l = len(dx, dy); if (l > 3) { t.on = false; return; }
    t.way += dt * slip * soft; if (t.way > .8) { t.way = 0; const b = .3 + 1.2 * R(), s = 1.2 * R() - .6; splat(x - fx * b - fy * s, y - fy * b + fx * s, .18 + .32 * R(), (.3 + .5 * R()) * soft); } // crumbs that come down behind a spinning wheel
    if (l < .1) return; const ex = dx / l, ey = dy / l, a = Math.min(1, Math.abs(ex * fy - ey * fx)), h = .28 * (Math.sqrt(1 - a * a) + 1.1 * a) * (1 + .12 * sl), L = [x - ey * h, y + ex * h], Q = [x + ey * h, y - ex * h], v = t.v + l / STRIP; // a tyre that goes sideways sweeps its length
    if (t.ro + ro > .03) put([...t.l, ...t.r, ...L, ...Q, t.v, v, t.ro, ro, 2]); if (t.sl + sl > .03) put([...t.l, ...t.r, ...L, ...Q, t.v, v, t.sl, sl, 1]); Object.assign(t, { v, x, y, l: L, r: Q, ro, sl });
  }

  // ---- in the air. One row of numbers per piece; kinds as in W.AIR
  const GRAIN = 0, CLOD = 1, LEAF = 2, SPRAY = 3, DUST = 4, MOST = mobile ? [2500, 350, 60, 90, 60] : [14000, 1800, 260, 420, 260], ST = 24, bag = MOST.map(n => ({ n: 0, a: new Float32Array(n * ST) })), OUT = MOST.reduce((a, b) => a + b), out = new Float32Array(OUT * 16), owed = [0, 0, 0, 0, 0], was = [null, null, null, null], stuck = [0, 0, 0, 0], heavy = [0, 0, 0, 0], burst = [0, 0, 0, 0]; let count = 0, thrown = 0;
  const airB = dev.createBuffer({ size: OUT * 64, usage: BU.VERTEX | BU.COPY_DST }), airM = dev.createShaderModule({ code: W.AIR }); let airP = null, airBG = null, pics = null;
  const airL = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: VS | FS, buffer: {} }, { binding: 1, visibility: FS, texture: { sampleType: 'depth' } }, { binding: 2, visibility: FS, texture: {} }, { binding: 3, visibility: FS, texture: {} }, { binding: 4, visibility: FS, sampler: {} }, { binding: 7, visibility: VS, texture: { sampleType: 'depth', viewDimension: '2d-array' } }, { binding: 9, visibility: VS, sampler: { type: 'comparison' } }] });
  const ball = () => { let x, y, z, d; do { x = 2 * R() - 1; y = 2 * R() - 1; z = 2 * R() - 1; d = x * x + y * y + z * z; } while (d > 1); return [x, y, z]; };
  function born(kind, W4, share, kin, loose, dt) {
    const B = bag[kind]; if (B.n >= MOST[kind]) return; const free = R() < loose, k = free ? [R(), R(), R()] : kin[Math.floor(R() * kin.length)], pick = (free ? R() : k[2]) * share[3]; let i = 0; while (i < 3 && pick >= share[i]) i++; const w = W4[i]; if (!w.on) return;
    const t = R(), q = was[i] || w.p, U = w.u, O = w.o, F = w.n, T = len(...U), b = ball(), c = ball(), d = R(), e = R(), g = R(), o = B.n++ * ST, a = B.a, base = [0, 1, 2].map(j => w.p[j] + (q[j] - w.p[j]) * t); let m, size, life, drag = 0, spread;
    if (kind === DUST) { m = j => U[j] * (.1 + .5 * d * d) + O[j] * (.15 + .75 * e) + b[j] * (40 + .14 * T) + (j === 2 ? 12 + 48 * g : 0); size = .7 + .6 * d; life = 1.4 + 2.8 * e * e; spread = 20; }
    else if (kind === SPRAY) { m = j => U[j] * (.3 + .6 * k[0]) + O[j] * (.3 + .8 * k[1]) + b[j] * (22 + .1 * T) + F[j] * (55 + 130 * k[2] + .22 * T * k[1]); size = .6 + .65 * g; life = .35 + .45 * e; spread = 7; }
    else if (kind === LEAF) { m = j => U[j] * (.25 + .55 * k[0]) + O[j] * (.3 + 1.2 * k[1]) + b[j] * (50 + .16 * T) + (j === 2 ? 110 + 210 * k[2] : 0); size = 2.6 + 2.6 * d; life = 3 + 4 * e; spread = 14; }
    else { m = j => U[j] * (.28 + .85 * k[0]) + O[j] * (.2 + 1.1 * k[1]) + b[j] * (14 + (free ? .25 : .05) * T) + F[j] * (60 + k[2] * k[2] * (250 + .6 * T)); if (kind === GRAIN) { size = .6 + 1.5 * d ** 3; life = .7 + 1.5 * e; drag = .9 - .6 * d; spread = 6; } else { size = 1.5 + 7.5 * d ** 5; life = 3 + 5 * e; drag = .15; spread = 9; } }
    a[o] = base[0] + (k[0] - .5) * 34 + c[0] * spread; a[o + 1] = base[1] + (k[1] - .5) * 34 + c[1] * spread; a[o + 2] = base[2] + 3 + 9 * k[2] + Math.abs(c[2]) * spread; a[o + 3] = m(0); a[o + 4] = m(1); a[o + 5] = m(2); a[o + 6] = R() * dt; a[o + 7] = life; a[o + 8] = size; a[o + 9] = drag; a[o + 10] = g; a[o + 11] = F[0]; a[o + 12] = F[1]; a[o + 13] = F[2]; a[o + 14] = dot(base, F); a[o + 15] = R() * 6.28; a[o + 16] = R() * 6.28; a[o + 17] = R() * 6.28; a[o + 18] = 22 * R() - 11; a[o + 19] = 22 * R() - 11; a[o + 20] = Math.floor(R() * 4); a[o + 21] = d;
  }
  function fly(dt, now, eye) {
    count = 0; for (const kind of [CLOD, GRAIN, LEAF, SPRAY, DUST]) { const B = bag[kind], a = B.a;
      for (let i = 0; i < B.n; i++) { const o = i * ST, age = a[o + 6] += dt, life = a[o + 7]; if (age > life) { a.copyWithin(o, (B.n - 1) * ST, B.n * ST); B.n--; i--; continue; }
        const na = age / life; let vx = a[o + 3], vy = a[o + 4], vz = a[o + 5];
        if (kind === DUST) { const k = Math.exp(-dt * (1.5 + 4 * Math.exp(-age * 1.6))), f = 26 * Math.exp(-age * .4), ax = 14 + Math.sin(a[o + 1] * .011 + age * .9 + a[o + 15]) * f, ay = 9 + Math.sin(a[o] * .012 - age * .8 + a[o + 16]) * f, az = 26 * Math.exp(-age * 1.2) - 9; vx = ax + (vx - ax) * k; vy = ay + (vy - ay) * k; vz = az + (vz - az) * k; }
        else if (kind === LEAF) { const k = Math.exp(-dt * 2.4), ax = 40 * Math.sin(age * 3.1 + a[o + 15]), ay = 40 * Math.sin(age * 2.7 + a[o + 16]), az = -95 + 35 * Math.sin(age * 4.3 + a[o + 17]); vx = ax + (vx - ax) * k; vy = ay + (vy - ay) * k; vz = az + (vz - az) * k; }
        else { const k = Math.exp(-dt * (kind === SPRAY ? 1 : a[o + 9])); vx *= k; vy *= k; vz = vz * k - 980 * dt; }
        let x = a[o] + vx * dt, y = a[o + 1] + vy * dt, z = a[o + 2] + vz * dt; const nx = a[o + 11], ny = a[o + 12], nz = a[o + 13];
        if (kind < SPRAY) { const deep = a[o + 14] - x * nx - y * ny - z * nz + (kind === LEAF ? 1.2 : a[o + 8] * .35); if (deep > 0) { x += nx * deep; y += ny * deep; z += nz * deep; if (kind === LEAF) { vx *= .5; vy *= .5; vz *= .5; } else { const v = vx * nx + vy * ny + vz * nz, h = Math.max(-v * .14 - 22, 0); vx = (vx - nx * v) * .55 + nx * h; vy = (vy - ny * v) * .55 + ny * h; vz = (vz - nz * v) * .55 + nz * h; } } else if (kind !== GRAIN) { a[o + 15] += a[o + 18] * dt; a[o + 16] += a[o + 19] * dt; } } // damp soil stays where it lands
        a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = vx; a[o + 4] = vy; a[o + 5] = vz;
        const q = count++ * 16, g = a[o + 10], sp = len(vx, vy, vz) + 1e-3, shy = .25 + .75 * ss(120, 520, len(x - eye[0], y - eye[1], z - eye[2])); let s = a[o + 8], long = 0, c0 = 0, c1 = 0, c2 = 0, al = 1;
        const mix = (t, l, h, k = 1) => { c0 = (l[0] + (h[0] - l[0]) * t) * k; c1 = (l[1] + (h[1] - l[1]) * t) * k; c2 = (l[2] + (h[2] - l[2]) * t) * k; };
        if (kind === GRAIN) { s *= Math.min(1, 6 - 6 * na) * shy; long = s * clamp(sp * .0036, 1, 3); mix(g * g, [.040, .028, .021], [.125, .094, .070]); }
        else if (kind === CLOD) { s *= Math.min(1, 8 - 8 * na) * shy; mix(g * g, [.042, .030, .022], [.110, .083, .062]); }
        else if (kind === LEAF) { s *= Math.min(1, 6 - 6 * na) * shy; mix(g, [.13, .068, .032], [.33, .22, .11]); }
        else if (kind === SPRAY) { long = (20 + 80 * age) * s * shy; s *= (14 + 38 * age) * shy; mix(Math.min(1, na * 1.2), [.050, .036, .027], [.105, .080, .060], .85 + .3 * g); al = Math.min(1, age * 30) * (1 - na) * .62; }
        else { s *= 38 + 150 * (1 - Math.exp(-age * 1.5)) + 22 * age; mix(1 - Math.exp(-age * .9), [.100, .082, .066], [.185, .162, .138]); al = (.55 + .45 * g) * (.62 * Math.exp(-age * 1.5) + .10 * Math.exp(-age * .4)) * Math.min(1, age * 14) * (1 - na) * (1 - .5 * na); }
        out[q] = x; out[q + 1] = y; out[q + 2] = z; out[q + 3] = s; const f = long / sp; if (kind === CLOD || kind === LEAF) { out[q + 4] = a[o + 15]; out[q + 5] = a[o + 16]; out[q + 6] = a[o + 17]; } else { out[q + 4] = vx * f; out[q + 5] = vy * f; out[q + 6] = vz * f; } out[q + 7] = kind; out[q + 8] = c0; out[q + 9] = c1; out[q + 10] = c2; out[q + 11] = al; out[q + 12] = kind === DUST ? 2 + 60 * (1 - Math.exp(-age * .8)) : a[o + 20]; out[q + 13] = kind === SPRAY ? -.05 + na * .5 : a[o + 15]; out[q + 14] = a[o + 21]; out[q + 15] = na;
      } }
    if (count) dev.queue.writeBuffer(airB, 0, out, 0, count * 16);
  }
  const under = p => { const i = clamp(Math.round((p[0] / 100 - origin) / .25), 0, 1152), j = clamp(Math.round((-p[1] / 100 - origin) / .25), 0, 1152), v = soil[j * 1153 + i]; return [(v & 15) / 15, (v >> 4) / 15]; };
  // w: the four wheels as climb.cpp gives them, v: velocity of the car, left: its left side
  function tick(dt, now, w, car, v, left, amount, eye) {
    if (!stamps || !soil) return; const sp = len(...v) / 100, D = [], S = [], L = []; let sd = 0, ss_ = 0, sl = 0; const move = w.map((q, i) => was[i] ? len(q.p[0] - was[i][0], q.p[1] - was[i][1], q.p[2] - was[i][2]) : 1e9);
    for (let i = 0; i < 4; i++) { const q = w[i], jump = move[i] > 200 * Math.max(1, sp * dt); if (jump) was[i] = null; const [here, leaf] = q.on ? under(q.p) : [0, 0]; stuck[i] = Math.max(here, stuck[i] * Math.exp(-dt * (q.on ? Math.min(sp, 6) * .6 : .2))); const soft = Math.max(here, .16 * stuck[i]); let dirt = 0, dust = 0, le = 0; // damp soil stays in the tread and comes off on the first metres of rock
      if (q.load > 1.8 && heavy[i] < 1.1 && sp > 2 && !jump) burst[i] = Math.max(burst[i], Math.min((q.load - 1.4) * .8, 2)); heavy[i] += (q.load - heavy[i]) * (1 - Math.exp(-dt * 14));
      if (q.on) { const slide = Math.min(len(...q.s) / 100, 18), bite = Math.min(q.load, 3) ** .7, cut = Math.max(slide - .35, 0), B = burst[i], s = i % 2 ? -1 : 1, side = s * (.30 + .05 * sp + .07 * slide + 2 * B) * 100;
        dirt = bite * soft * (Math.min(cut / 3.2, 2.4) + .2 * ss(2, 11, sp)) + B * soft; dust = bite * soft * (.55 * (Math.min(sp, 22) / 13) ** 1.5 + Math.min(cut / 6, 1)) + B * 1.3 * soft; le = bite * leaf * (Math.min(cut / 2.4, 1.6) + .5 * ss(1.5, 9, sp)) + B * leaf;
        q.u = q.s.map((x, k) => x * .85 + v[k] * .13 + q.n[k] * (16 * slide + 90 * B)); q.o = left.map(x => x * side); }
      D.push(sd += dust); S.push(ss_ += dirt); L.push(sl += le); burst[i] *= Math.exp(-dt / .11); track(q, i, clamp(Math.max(1.5 * here, .75 * stuck[i]), 0, 1), dt); }
    thrown += ss_ * dt; const lo = mobile ? .3 : 1, rate = [Math.min(ss_ * 5200, 13000) * amount * lo, Math.min(ss_ * 420, 1100) * amount * lo, Math.min(sl * 50, 170) * amount * lo, Math.min(ss_ * 150, 620) * amount * lo, Math.min(sd * 30, 95) * Math.min(amount, Math.sqrt(amount)) * lo], loose = [.3, .25, .6, .35, 1], clumps = [5, 2, 3, 3, 3];
    rate.forEach((r, k) => { owed[k] = Math.min(owed[k] + r * dt, MOST[k]); const n = Math.floor(owed[k]); owed[k] -= n; if (n) { const kin = Array.from({ length: clumps[k] }, () => [R(), R(), R()]), sh = k === LEAF ? L : k === DUST ? D : S; for (let i = 0; i < n; i++) born(k, w, sh, kin, loose[k], dt); } });
    fly(dt, now, eye); for (let i = 0; i < 4; i++) was[i] = w[i].on ? w[i].p : null; pictures(dt, car[0] / 100, -car[1] / 100);
  }
  function draw(e, target, depth) {
    if (!count || !airP) return; if (airBG?.d !== depth) { airBG = dev.createBindGroup({ layout: airL, entries: [{ binding: 0, resource: { buffer: frameU } }, { binding: 1, resource: depth }, { binding: 2, resource: pics[0] }, { binding: 3, resource: pics[1] }, { binding: 4, resource: smooth }, { binding: 7, resource: shadow }, { binding: 9, resource: cmp }] }); airBG.d = depth; }
    const p = e.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }] }); p.setPipeline(airP); p.setBindGroup(0, airBG); p.setVertexBuffer(0, airB); p.draw(6, count); p.end();
  }
  async function start() { // arrives after the first picture
    const pic = async n => { const r = await fetch(`data/dirt/${n}.webp`); if (!r.ok) throw Error(n + ' ' + r.status); const k = mobile ? 2 : 1, blob = await r.blob(), o = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }; let b = await createImageBitmap(blob, o); if (k > 1) b = await createImageBitmap(b, { ...o, resizeWidth: b.width / k, resizeHeight: b.height / k, resizeQuality: 'medium' });
      const t = tex(b.width, b.height, 'rgba8unorm', levels(Math.min(b.width, b.height))); dev.queue.copyExternalImageToTexture({ source: b }, { texture: t, premultipliedAlpha: false }, [b.width, b.height]); const e = dev.createCommandEncoder(); mipped(t, 'rgba8unorm').mips(e); dev.queue.submit([e.finish()]); return t.createView(); };
    const ap = dev.createRenderPipelineAsync({ layout: dev.createPipelineLayout({ bindGroupLayouts: [airL] }), vertex: { module: airM, entryPoint: 'vs', buffers: [{ arrayStride: 64, stepMode: 'instance', attributes: [0, 1, 2, 3].map(i => ({ shaderLocation: i, offset: i * 16, format: 'float32x4' })) }] }, fragment: { module: airM, entryPoint: 'fs', targets: [{ format: 'rgba16float', blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }] } });
    const [a, b, c, spray, puff, map, P] = await Promise.all([...['splat', 'slide', 'roll', 'spray', 'puff'].map(pic), bin('soil.bin', true), ap]); const m = new Uint8Array(map); for (let j = 0, q = 0; j < 1153; j++) { let x = 0, y = 0; for (let i = 0; i < 1153; i++, q++) { x = x + m[q] & 15; y = y + (m[q] >> 4) & 15; m[q] = x | y << 4; } }
    pics = [spray, puff]; airP = P; stamps = [a, b, c].map(resource => dev.createBindGroup({ layout: L1, entries: [{ binding: 0, resource }, { binding: 1, resource: smooth }] })); soil = m;
  }
  return { near: near.t.createView(), far: far.t.createView(), start, tick, draw, get state() { return { laid, count, thrown, ready: !!soil, bags: bag.map(b => b.n) }; } };
}
