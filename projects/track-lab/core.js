// Physics of a tracked running gear. No page code: the same file runs in the page, in the workers and in node.
// X forward, Y left, Z up, metres, kilograms, newtons. Each track is a flat mechanism in a side plane of the hull.
//
// A suspension unit is a small mechanism described by its own free coordinates q (angles, mostly). unit.move(q, F) writes the pose of every rigid body into F,
// so links can never stretch. Wheel speeds, lever ratios and spring forces all follow from that one function by differentiating it.
const G = 9.81, clamp = (v, a, b) => v < a ? a : v > b ? b : v, hyp = Math.hypot;
export const COUNT = 7;                                                          // samples along the lower rim of a wheel
const RIM = [-46, -28, -13, 0, 13, 28, 46].map(a => a * Math.PI / 180), SHOE = .05, ACROSS = [-.46, 0, .46], DENSE = [-.49, -.25, 0, .25, .49];

// ---------------------------------------------------------------- unit
export class Unit {
  // def: {x, bodies: [[ox, oz], ...] (0 is the hull), nq, move(q, F), wheels: [[body, [x, z]], ...], spring: {a, b} | {turn} | {of(F, unit)} | null, damper: same | [same, ...] | null, limit: [[lo, hi] | null, ...], stops: [lo, hi] wheel travel when it is not the common one, radii: wheel radii when they differ, looks}
  constructor(def) {
    Object.assign(this, def); const n = this.nq, w = this.wheels.length; this.nw = w; this.q = new Float64Array(n); this.v = new Float64Array(n); this.acc = new Float64Array(n);
    this.F = this.bodies.map(b => [b[0], b[1], 0]); this.T = this.bodies.map(b => [b[0], b[1], 0]); this.w = new Float64Array(w * 2); this.w0 = new Float64Array(w * 2); this.wt = new Float64Array(w * 2);
    this.Jw = Array.from({ length: n }, () => new Float64Array(w * 2)); this.Js = new Float64Array(n); this.dampers = this.damper ? [this.damper].flat() : []; this.Jd = this.dampers.map(() => new Float64Array(n)); this.d = this.dampers.map(() => 0); this.s = 0; this.force = 0; this.fw = new Float64Array(w * 2); this.kw = new Float64Array(w);
    this.move(this.q, this.F); this.s0 = this.measure(this.spring, this.F); this.d0 = this.dampers.map(e => this.measure(e, this.F)); this.seat(this.F, this.w0); this.w.set(this.w0);
  }
  at(F, [b, p]) {                                                                // a point fixed to body b, given where it sits at rest
    const f = F[b], o = this.bodies[b], c = Math.cos(f[2]), s = Math.sin(f[2]), x = p[0] - o[0], z = p[1] - o[1]; return [f[0] + c * x - s * z, f[1] + s * x + c * z];
  }
  measure(e, F) { if (!e) return 0; if (e.of) return e.of(F, this); if (e.turn) return F[e.turn][2] * (e.sign ?? 1); const a = this.at(F, e.a), b = this.at(F, e.b); return -hyp(a[0] - b[0], a[1] - b[1]); }    // grows as the spring is squeezed
  seat(F, out) { for (let i = 0; i < this.nw; ++i) { const p = this.at(F, this.wheels[i]); out[2 * i] = p[0]; out[2 * i + 1] = p[1]; } }
  solve() {                                                                      // pose and all derivatives at q
    const { q, F, T, nq, nw } = this, h = 1e-5; this.move(q, F); this.seat(F, this.w); this.s = this.measure(this.spring, F) - this.s0; this.dampers.forEach((e, k) => { this.d[k] = this.measure(e, F) - this.d0[k]; });
    for (let j = 0; j < nq; ++j) {
      const keep = q[j]; q[j] = keep + h; this.move(q, T); q[j] = keep; this.seat(T, this.wt); const J = this.Jw[j]; for (let k = 0; k < nw * 2; ++k) J[k] = (this.wt[k] - this.w[k]) / h;
      this.Js[j] = this.spring ? (this.measure(this.spring, T) - this.s0 - this.s) / h : 0; for (let k = 0; k < this.dampers.length; ++k) this.Jd[k][j] = (this.measure(this.dampers[k], T) - this.d0[k] - this.d[k]) / h;
    }
    if (nq) this.move(q, F);
  }
}
function linear(A, b, n) {                                                       // small symmetric system in place, n <= 4
  for (let i = 0; i < n; ++i) { const p = A[i * 4 + i] || 1e-9; for (let r = i + 1; r < n; ++r) { const k = A[r * 4 + i] / p; if (!k) continue; for (let c = i; c < n; ++c) A[r * 4 + c] -= k * A[i * 4 + c]; b[r] -= k * b[i]; } }
  for (let i = n - 1; i >= 0; --i) { let v = b[i]; for (let c = i + 1; c < n; ++c) v -= A[i * 4 + c] * b[c]; b[i] = v / (A[i * 4 + i] || 1e-9); }
}

function solve(A, b, n) {                                                        // any small system in place, rows swapped where needed
  for (let i = 0; i < n; ++i) { let p = i; for (let r = i + 1; r < n; ++r) if (Math.abs(A[r * 4 + i]) > Math.abs(A[p * 4 + i])) p = r; if (p !== i) { for (let c = 0; c < n; ++c) { const t = A[i * 4 + c]; A[i * 4 + c] = A[p * 4 + c]; A[p * 4 + c] = t; } const t = b[i]; b[i] = b[p]; b[p] = t; } for (let r = i + 1; r < n; ++r) { const k = A[r * 4 + i] / A[i * 5]; for (let c = i; c < n; ++c) A[r * 4 + c] -= k * A[i * 4 + c]; b[r] -= k * b[i]; } }
  for (let i = n - 1; i >= 0; --i) { for (let c = i + 1; c < n; ++c) b[i] -= A[i * 4 + c] * b[c]; b[i] /= A[i * 5]; }
}

// ---------------------------------------------------------------- vehicle
// rig: {units (one side), front: {x, z, r}, rear, drive: 'front' | 'rear', rollers, r (wheel radius), pitch, width, gauge, idler(units) => [x, z] | null}
// S: {mass, freq, zeta, rebound, friction, prog, bump, droop, tension, grip, power, height, nose, lean, damped}
// ground: {at(x, y), pad(side, wheel) | null}
export class Tank {
  constructor(make, S, ground) {
    this.S = S; this.ground = ground; this.rig = [make(0), make(1)]; const a = this.rig[0]; this.gauge = a.gauge; this.dt = 1 / 400; this.nw = a.units.reduce((n, u) => n + u.nw, 0);
    this.side = this.rig.map((rig, s) => {
      const wheels = rig.units.flatMap((u, k) => Array.from({ length: u.nw }, (_, i) => ({ u, i, r: u.radii?.[i] ?? rig.r, N: 0, x: 0, z: 0, bx: 0, by: 0, on: 0, pen: 0, px: 0, pz: 0, nx: 0, nz: 0, fx: 0, fy: 0, spin: 0 }))).sort((p, q) => (q.u.x + q.u.w0[2 * q.i]) - (p.u.x + p.u.w0[2 * p.i]));
      const end = c => ({ c, N: 0, bx: 0, by: 0, px: 0, pz: 0, nx: 0, nz: 1, fx: 0, fy: 0, on: 0 });
      return { rig, y: (s ? -1 : 1) * rig.gauge / 2, wheels, ends: [end(rig.front), end(rig.rear)], vb: 0, pull: 0, travel: 0, tension: 0, len0: 0, sag: 0, sagV: 0, drive: 0 };
    });
    this.X = [0, 0, 0]; this.V = [0, 0, 0]; this.R = [1, 0, 0, 0, 1, 0, 0, 0, 1]; this.W = [0, 0, 0]; this.A = [0, 0, 0]; this.AW = [0, 0, 0]; this.hold = false; this.time = 0; this.tune(); this.place(0, 0, 0);
  }
  tune() {                                                                       // springs and dampers from ride frequency and damping ratio, through each unit's own lever ratio
    const S = this.S, M = S.mass, sink = G / (2 * Math.PI * S.freq) ** 2; this.M = S.over ? Math.max(S.weight, M * .1) : M; this.mw = Math.min(clamp(M * .0045, 60, 420), .15 * Math.min(M, this.M) / (2 * this.nw)); let cg = 0;
    for (const { rig } of this.side) {
      const us = rig.units, on = us.map((u, k) => !!u.damper && (S.damped === 0 || rig.damped(k, us.length))), parts = us.map(u => u.nw * (u.weight ?? 1)), sum = parts.reduce((a, b) => a + b, 0), W = parts.map(p => M * G / 2 * p / sum), held = parts.reduce((a, b, k) => a + (on[k] ? b : 0), 0) || 1; cg = 0;
      us.forEach((u, k) => {
        u.load = W[k]; u.share = Array(u.nw).fill(1 / u.nw); const n = u.nq;
        if (n) {
          const q = [...u.q]; u.q.fill(0); u.solve(); const A = new Float64Array(16), b = new Float64Array(4);
          for (let j = 0; j < n; ++j) { for (let c = 0; c < n; ++c) for (let i = 0; i < u.nw; ++i) A[j * 4 + c] += u.Jw[j][2 * i + 1] * u.Jw[c][2 * i + 1]; A[j * 5] += 1e-7; for (let i = 0; i < u.nw; ++i) b[j] += u.Jw[j][2 * i + 1]; }
          linear(A, b, n); let ms = 0, md = 0; for (let j = 0; j < n; ++j) ms += u.Js[j] * b[j]; for (const J of u.Jd) { let v = 0; for (let j = 0; j < n; ++j) v += J[j] * b[j]; md += v * v; }    // spring and damper travel for 1 m of all wheels together
          u.ms = ms; u.S0 = ms ? W[k] / ms : 0; u.k = ms ? W[k] / sink / (ms * ms) : 0; u.c = on[k] && md ? 2 * S.zeta * Math.sqrt(W[k] / sink * W[k] / G) * Math.min(sum / held, 2.4) / md : 0; u.rub = Math.abs(u.S0) * S.friction; u.sb = S.bump * ms;
          if (ms && n === u.nw) { const B = new Float64Array(16), N = new Float64Array(4); for (let j = 0; j < n; ++j) { for (let i = 0; i < n; ++i) B[j * 4 + i] = u.Jw[j][2 * i + 1]; N[j] = u.Js[j] / ms; } solve(B, N, n); u.share = [...N.subarray(0, n)]; }    // how the linkage itself divides the load
          u.q.set(q); u.solve();
        }
        for (let i = 0; i < u.nw; ++i) cg += (u.x + u.w0[2 * i]) * u.share[i] * parts[k] / sum;
      });
    }
    this.cg = cg; { const ws = this.side[0].wheels.map(w => w.u.x + w.u.w0[2 * w.i]); this.com = clamp(.21 * (ws[0] - ws[ws.length - 1]), .35, .95 - this.rig[0].r * .2); const us = this.rig[0].units, half = (us.length > 1 ? us[0].x - us[us.length - 1].x : ws[0] - ws[ws.length - 1]) / 2; this.grab = clamp(.7 * half / (this.com + this.rig[0].r), .3, .95); }    // height of the centre of mass above the axles: short light tanks are low too, or they would fall on their nose when braking. grab: how hard the brakes may pull before that, in g
    const L = this.len = Math.abs(this.rig[0].front.x - this.rig[0].rear.x) + .8, w = this.gauge + .6, h = 1.7; this.I = [w * w + h * h, L * L + h * h, L * L + w * w].map(v => this.M / 12 * v);
    this.kt = Math.max(M, this.M) * G / 2 / this.nw / .009; this.ct = 2 * .35 * Math.sqrt(this.kt * this.mw);
  }
  set(s, u) {                                                                    // force of the spring at squeeze s
    const S = this.S, want = this.goal(u), x = s * Math.sign(u.ms) - want * Math.abs(u.ms), k = u.k, S0 = Math.abs(u.S0); let f, d;
    if (u.curve === 'gas') { const g = 1.3 * S0 / k, y = Math.min(x / g, .9), p = (1 - y) ** -1.3; f = S0 * p; d = 1.3 * f / (g * (1 - y)); }
    else { const b = Math.abs(u.sb) || 1, t = Math.max(0, x / b), P = S.prog; f = S0 + k * x * (1 + P * t * t); d = k * (1 + 3 * P * t * t); const e = x - b * (u.solid ?? 1); if (e > 0) { f += 15 * k * e; d += 15 * k; } }    // closed up
    if (f < 0) { f = 0; d = 0; } this.fs = f * Math.sign(u.ms); this.ks = d;
  }
  goal(u) { const S = this.S; return u.curve === 'gas' ? -(S.height + S.nose * (u.x - this.cg) / (this.len / 2) + (this.now ? -1 : 1) * S.lean) : 0; }    // wheel height asked for by the height control, metres
  place(x, y, yaw) {
    const g = this.ground, c = Math.cos(yaw), s = Math.sin(yaw); let top = -1e9; for (let i = -6; i <= 6; ++i) for (const k of [-1, 1]) { const u = i * this.len / 12, v = k * this.gauge / 2, h = g.pad ? g.pad(0, 0) : g.at(x + c * u - s * v, y + s * u + c * v); if (h > top) top = h; }
    this.X = [x - c * 0, y - s * 0, top + this.rig[0].r + SHOE + .02]; this.V = [0, 0, 0]; this.W = [0, 0, 0]; this.A = [0, 0, 0]; this.AW = [0, 0, 0]; this.R = [c, -s, 0, s, c, 0, 0, 0, 1];
    for (const d of this.side) { d.vb = d.drive = d.sag = d.sagV = 0; d.tension = 0; d.len0 = 0; for (const u of d.rig.units) { u.q.fill(0); u.v.fill(0); u.acc.fill(0); u.solve(); } for (const w of [...d.wheels, ...d.ends]) w.bx = w.by = w.N = 0; }
  }
  // hull point (x, z) of side plane y, in the world. The hull's own origin is the centre of mass height above the axle line
  world(x, y, z, o) { const R = this.R, X = this.X, a = x - this.cg; o[0] = X[0] + R[0] * a + R[1] * y + R[2] * z; o[1] = X[1] + R[3] * a + R[4] * y + R[5] * z; o[2] = X[2] + R[6] * a + R[7] * y + R[8] * z; return o; }
  // how far the ground stands above hull point (x, z), at the worst place across the width of the track. o keeps the middle
  sunk(x, y, z, o, lines = ACROSS) {
    const { R, ground, X } = this, w = this.rig[0].w, a = x - this.cg; let d = -1e9; for (const k of lines) { const s = y + k * w, e = ground.at(X[0] + R[0] * a + R[1] * s + R[2] * z, X[1] + R[3] * a + R[4] * s + R[5] * z) - (X[2] + R[6] * a + R[7] * s + R[8] * z); if (e > d) d = e; }
    this.world(x, y, z, o); return d;
  }
  step(c) {                                                                      // c: {v: wanted speed of each belt [left, right], limit: pull limit of each belt, hold}
    const { dt, S, R, V, W, X, mw, ground, M } = this, rise = this.com, F = [0, 0, -M * G], Q = [0, 0, 0], o = [0, 0, 0], gx = -G * R[6], gz = -G * R[8]; this.time += dt;
    // body frame is at the axle line; forces are summed about the centre of mass, which sits `rise` above it
    const tilt = Math.atan2(-R[6], R[8]), ux = [R[0], R[3], R[6]], uy = [R[1], R[4], R[7]], uz = [R[2], R[5], R[8]], cm = [X[0] + uz[0] * rise, X[1] + uz[1] * rise, X[2] + uz[2] * rise];
    const aim = [0, 0, 0], ah = this.A, aw = this.AW, push = (px, py, pz, x, y, z) => { F[0] += x; F[1] += y; F[2] += z; const a = px - cm[0], b = py - cm[1], d = pz - cm[2]; Q[0] += b * z - d * y; Q[1] += d * x - a * z; Q[2] += a * y - b * x; };
    const speed = (p, v) => { const a = p[0] - cm[0], b = p[1] - cm[1], d = p[2] - cm[2]; v[0] = V[0] + W[1] * d - W[2] * b; v[1] = V[1] + W[2] * a - W[0] * d; v[2] = V[2] + W[0] * b - W[1] * a; return v; };
    const v = [0, 0, 0];
    for (let sd = 0; sd < 2; ++sd) {
      this.now = sd; const d = this.side[sd], rig = d.rig, y = d.y, ws = d.wheels, n = ws.length; for (const u of rig.units) { u.solve(); u.fw.fill(0); u.kw.fill(0); }
      for (const w of ws) { w.x = w.u.x + w.u.w[2 * w.i]; w.z = w.u.w[2 * w.i + 1]; w.N = w.pen = 0; w.px = w.x; w.pz = w.z - w.r - SHOE; w.nx = w.nz = 0; let vx = 0, vz = 0; for (let j = 0; j < w.u.nq; ++j) { vx += w.u.Jw[j][2 * w.i] * w.u.v[j]; vz += w.u.Jw[j][2 * w.i + 1] * w.u.v[j]; } w.vx = vx; w.vz = vz; }
      if (rig.idler) { const p = rig.idler(rig.units, d.len0 ? S.take : 0); rig[rig.drive === 'rear' ? 'front' : 'rear'].x = p[0]; rig[rig.drive === 'rear' ? 'front' : 'rear'].z = p[1]; }
      const hit = (w, x, z, nx, nz, pen, k, damp) => {                            // one sample: pen in metres along (nx, nz), which points from the ground to the wheel, hull frame
        speed(o, v); const hx = v[0] * ux[0] + v[1] * ux[1] + v[2] * ux[2] + (w.vx ?? 0), hz = v[0] * uz[0] + v[1] * uz[1] + v[2] * uz[2] + (w.vz ?? 0), f = Math.max(0, k * pen - damp * (hx * nx + hz * nz)); if (f <= 0) return 0;
        w.px = (w.px * w.N + x * f) / (w.N + f); w.pz = (w.pz * w.N + z * f) / (w.N + f); w.nx += nx * f; w.nz += nz * f; w.N += f; return f;
      };
      // road wheels
      for (let i = 0; i < n; ++i) {
        const w = ws[i], rt = w.r + SHOE; if (ground.pad) { w.nx = w.nz = 0; }
        for (let k = 0; k < COUNT; ++k) {
          const a = RIM[k] + tilt, sx = Math.sin(a), sz = -Math.cos(a), x = w.x + rt * sx, z = w.z + rt * sz; const pen = (ground.pad ? ground.pad(sd, i) - this.world(x, y, z, o)[2] : this.sunk(x, y, z, o)) * Math.cos(RIM[k]); if (pen <= 0) continue;
          const f = hit(w, x, z, -sx, -sz, Math.min(pen, .12), this.kt, this.ct * (k === 3 ? 1 : .4)); if (f) { w.u.fw[2 * w.i] -= sx * f; w.u.fw[2 * w.i + 1] -= sz * f; w.u.kw[w.i] += this.kt * sz * sz; w.pen = Math.max(w.pen, pen); }
        }
      }
      // the belt between the wheels carries too, and passes its load to both neighbours
      if (!ground.pad) for (let i = -1; i < n; ++i) {
        const a = i < 0 ? rig.front : ws[i], b = i === n - 1 ? rig.rear : ws[i + 1], ra = a.r + SHOE, rb = b.r + SHOE, dx = b.x - a.x, dz = b.z - a.z, L = hyp(dx, dz), t = (ra - rb) / L, cn = Math.sqrt(Math.max(0, 1 - t * t)), ex = dx / L, ez = dz / L;
        // (ox, oz): outward normal of the line that touches both circles from below
        const ox = -ez * cn + ex * t, oz = ex * cn + ez * t, ax = a.x + ra * ox, az = a.z + ra * oz, bx = b.x + rb * ox, bz = b.z + rb * oz, m = i < 0 || i === n - 1 ? 4 : 2;
        for (let k = 1; k <= m; ++k) {
          const s = k / (m + 1), x = ax + (bx - ax) * s, z = az + (bz - az) * s; const pen = this.sunk(x, y, z, o); if (pen <= 0) continue; const depth = Math.min(.15, pen * Math.max(.3, -oz)), stiff = this.kt * .45;
          const w = i < 0 ? ws[0] : i === n - 1 ? ws[n - 1] : s < .5 ? a : b, f = hit(w, x, z, -ox, -oz, depth, stiff, this.ct * .3); if (!f) continue;
          const give = (w, q) => { w.u.fw[2 * w.i] -= ox * f * q; w.u.fw[2 * w.i + 1] -= oz * f * q; w.u.kw[w.i] += stiff * q * q * oz * oz; };
          if (i < 0) give(ws[0], s); else if (i === n - 1) give(ws[n - 1], 1 - s); else { give(a, 1 - s); give(b, s); }
        }
      }
      // sprocket and idler, fixed to the hull
      for (const e of d.ends) {
        const q = e.c, r = q.r + SHOE, out = e === d.ends[0] ? 1 : -1; e.N = 0; e.px = q.x; e.pz = q.z - r; e.nx = e.nz = 0; if (ground.pad) continue;
        for (let k = 0; k < 8; ++k) { const a = (-.35 + k * .27) * out, sx = Math.sin(a), sz = -Math.cos(a), x = q.x + r * sx, z = q.z + r * sz; const pen = this.sunk(x, y, z, o) * Math.max(.25, Math.cos(a)); if (pen > 0) hit(e, x, z, -sx, -sz, Math.min(pen, .15), this.kt * .8, this.ct); }
      }
      // belt tension: lifts the outer wheels, and grows when the path gets longer
      { let L = 0, px = rig.front.x, pz = rig.front.z; for (let i = 0; i <= n; ++i) { const w = i < n ? ws[i] : rig.rear; L += hyp(w.x - px, w.z - pz); px = w.x; pz = w.z; } if (!d.len0) d.len0 = L; d.tension = Math.max(0, S.tension * S.mass * G + (L - d.len0) * S.mass * 6);
        for (let i = 0; i < n; ++i) { const w = ws[i], a = i ? ws[i - 1] : rig.front, b = i < n - 1 ? ws[i + 1] : rig.rear, la = hyp(a.x - w.x, a.z - w.z), lb = hyp(b.x - w.x, b.z - w.z), z = (a.z - w.z) / la + (b.z - w.z) / lb, x = (a.x - w.x) / la + (b.x - w.x) / lb; if (z > 0) { w.u.fw[2 * w.i] += x * d.tension; w.u.fw[2 * w.i + 1] += z * d.tension; } } }
      // grip: every contact is a small brush that bends, holds, and slides once it is asked for more than its load allows; sideways it gives way earlier, or long vehicles could not turn
      let pull = 0; const mu = .85 * S.grip, kb = this.kt * .35, cb = this.ct * .9;
      for (const w of [...ws, ...d.ends]) {
        w.on = w.N > 0 ? 1 : 0; w.fx = w.fy = 0; if (!w.on) { w.bx *= .9; w.by *= .9; continue; } const l = hyp(w.nx, w.nz) || 1, nx = w.nx / l, nz = w.nz / l, tx = nz, tz = -nx;    // along the ground, forwards
        this.world(w.px, y, w.pz, o); speed(o, v); const vt = (v[0] * ux[0] + v[1] * ux[1] + v[2] * ux[2]) * tx + (v[0] * uz[0] + v[1] * uz[1] + v[2] * uz[2]) * tz - d.vb, vy = v[0] * uy[0] + v[1] * uy[1] + v[2] * uy[2];
        w.bx += vt * dt; w.by += vy * dt; let fx = -kb * w.bx - cb * vt, fy = -kb * w.by - cb * vy; const want = hyp(fx, fy / .55), max = mu * w.N; if (want > max) { const k = max / want; fx *= k; fy *= k; w.bx = clamp(-fx / kb, -.05, .05); w.by = clamp(-fy / kb, -.05, .05); }
        w.fx = fx; w.fy = fy; pull += fx;
        const ax = nx * l + tx * fx, az = nz * l + tz * fx; push(o[0], o[1], o[2], ux[0] * ax + uy[0] * fy + uz[0] * az, ux[1] * ax + uy[1] * fy + uz[1] * az, ux[2] * ax + uy[2] * fy + uz[2] * az);
      }
      // drive
      const want = c.v[sd], lim = c.limit[sd], mb = M * .05, ff = clamp((want - d.vb) * M * 3 + pull, -lim, lim); d.drive = ff; d.pull = pull; d.vb += (ff - pull) / (mb + cb * n * dt) * dt; d.travel += d.vb * dt;
      // the units
      for (const u of rig.units) {
        const m = u.nq; if (!m) continue; const A = this.Am ??= new Float64Array(16), b = this.bm ??= new Float64Array(4); A.fill(0); b.fill(0); let sv = 0; for (let j = 0; j < m; ++j) sv += u.Js[j] * u.v[j];
        this.set(u.s, u); const cf = u.rub / (Math.abs(sv) + .012 * Math.abs(u.ms) + 1e-9); u.force = this.fs; u.fd = 0;
        for (const J of u.Jd) { let dv = 0; for (let j = 0; j < m; ++j) dv += J[j] * u.v[j]; const c = u.c * (sv * u.ms > 0 ? 2 : 2 * S.rebound) / (1 + S.rebound); u.fd -= c * dv; for (let j = 0; j < m; ++j) { b[j] -= c * dv * J[j]; for (let k = 0; k < m; ++k) A[j * 4 + k] += dt * c * J[j] * J[k]; } }
        for (let i = 0; i < u.nw; ++i) {
          const z = u.w[2 * i + 1] - u.w0[2 * i + 1], hi = Math.min(u.stops?.[1] ?? S.bump, u.room[1]), lo = Math.max(u.stops?.[0] ?? -S.droop, u.room[0]), over = z > hi ? z - hi : z < lo ? z - lo : 0; if (over) { const ks = this.kt * (1 + Math.abs(over) * 40); u.fw[2 * i + 1] -= ks * over; u.kw[i] += ks + (over > 0 ? .35 * Math.sqrt(this.kt * M / (2 * this.nw)) : this.ct * .5) / dt; }    // rubber stops: what they swallow they do not give back
          const px = u.x + u.w[2 * i] - this.cg, pz = u.w[2 * i + 1] - rise; u.fw[2 * i] += mw * (gx - (ah[0] + aw[1] * pz)); u.fw[2 * i + 1] += mw * (gz - (ah[2] - aw[1] * px));
        }
        for (let j = 0; j < m; ++j) {
          const Ju = u.Jw[j]; let f = b[j] - this.fs * u.Js[j] - cf * sv * u.Js[j]; for (let i = 0; i < u.nw * 2; ++i) f += u.fw[i] * Ju[i]; const l = u.limit?.[j];
          if (l) { const e = u.q[j] > l[1] ? u.q[j] - l[1] : u.q[j] < l[0] ? u.q[j] - l[0] : 0; if (e) { const kl = this.kt * .05; f -= kl * e + kl * .02 * u.v[j]; A[j * 5] += dt * dt * kl + dt * kl * .02; } }
          let kv = 0; for (let k = 0; k < m; ++k) { const Jk = u.Jw[k]; let mm = 0, kk = this.ks * u.Js[j] * u.Js[k]; for (let i = 0; i < u.nw; ++i) { mm += mw * (Ju[2 * i] * Jk[2 * i] + Ju[2 * i + 1] * Jk[2 * i + 1]); kk += u.kw[i] * Ju[2 * i + 1] * Jk[2 * i + 1]; } A[j * 4 + k] += mm + dt * cf * u.Js[j] * u.Js[k] + dt * dt * kk; kv += kk * u.v[k]; }
          A[j * 5] += mw * .004; b[j] = dt * (f - dt * kv);
        }
        linear(A, b, m); for (let j = 0; j < m; ++j) { u.acc[j] = b[j] / dt; u.v[j] = clamp(u.v[j] + b[j], -60, 60); u.q[j] += u.v[j] * dt; }
        for (let i = 0; i < u.nw; ++i) { let ax = 0, az = 0; for (let j = 0; j < m; ++j) { ax += u.Jw[j][2 * i] * u.acc[j]; az += u.Jw[j][2 * i + 1] * u.acc[j]; } this.world(u.x + u.w[2 * i], y, u.w[2 * i + 1], o); push(o[0], o[1], o[2], -mw * (ux[0] * ax + uz[0] * az), -mw * (ux[1] * ax + uz[1] * az), -mw * (ux[2] * ax + uz[2] * az)); }
      }
      // slack of the upper run, one bouncing mass
      const top = ah[2] * .5; d.sagV += (-d.sag * 180 - d.sagV * 5 + top) * dt; d.sag += d.sagV * dt;
    }
    // extra load pressing the hull down along its own upright axis, steady or growing with the square of the speed
    this.down = S.over ? S.down * 1000 * (S.air ? (this.speed * 3.6 / 60) ** 2 : 1) : 0; if (this.down) { const ws = this.side[0].wheels, a = ws[0].x, b = ws[ws.length - 1].x; this.world(b + (a - b) * S.share, 0, rise, o); push(o[0], o[1], o[2], -uz[0] * this.down, -uz[1] * this.down, -uz[2] * this.down); }
    // hull
    if (this.hold) { V.fill(0); W.fill(0); this.A.fill(0); this.AW.fill(0); this.g = 1; return; }
    const I = this.I, qb = [0, 1, 2].map(k => R[k] * Q[0] + R[3 + k] * Q[1] + R[6 + k] * Q[2]), wb = [0, 1, 2].map(k => R[k] * W[0] + R[3 + k] * W[1] + R[6 + k] * W[2]);
    const al = [(qb[0] - (I[2] - I[1]) * wb[1] * wb[2]) / I[0], (qb[1] - (I[0] - I[2]) * wb[2] * wb[0]) / I[1], (qb[2] - (I[1] - I[0]) * wb[0] * wb[1]) / I[2]];
    // the hull acceleration the wheels feel is smoothed a little: it is one step late
    const a = [F[0] / M, F[1] / M, F[2] / M], h = [0, 1, 2].map(k => R[k] * a[0] + R[3 + k] * a[1] + R[6 + k] * a[2]); for (let k = 0; k < 3; ++k) { this.A[k] += (h[k] - this.A[k]) * .5; this.AW[k] += (al[k] - this.AW[k]) * .5; }
    this.g = 1 + a[2] / G; const X2 = cm; for (let k = 0; k < 3; ++k) { V[k] += a[k] * dt; W[k] += (R[3 * k] * al[0] + R[3 * k + 1] * al[1] + R[3 * k + 2] * al[2]) * dt; X2[k] += V[k] * dt; }
    const wx = W[0] * dt, wy = W[1] * dt, wz = W[2] * dt; for (let k = 0; k < 3; ++k) { const p = R[k], q = R[3 + k], r = R[6 + k]; R[k] = p + wy * r - wz * q; R[3 + k] = q + wz * p - wx * r; R[6 + k] = r + wx * q - wy * p; }
    { let l = hyp(R[0], R[3], R[6]); R[0] /= l; R[3] /= l; R[6] /= l; const t = R[0] * R[1] + R[3] * R[4] + R[6] * R[7]; R[1] -= t * R[0]; R[4] -= t * R[3]; R[7] -= t * R[6]; l = hyp(R[1], R[4], R[7]); R[1] /= l; R[4] /= l; R[7] /= l; R[2] = R[3] * R[7] - R[6] * R[4]; R[5] = R[6] * R[1] - R[0] * R[7]; R[8] = R[0] * R[4] - R[3] * R[1]; }
    for (let k = 0; k < 3; ++k) X[k] = X2[k] - R[3 * k + 2] * rise;
  }
  get yaw() { return Math.atan2(this.R[3], this.R[0]); }
  get pitch() { return Math.asin(clamp(this.R[6], -1, 1)); }
  get roll() { return Math.asin(clamp(this.R[7], -1, 1)); }
  get speed() { return this.V[0] * this.R[0] + this.V[1] * this.R[3] + this.V[2] * this.R[6]; }
  // stick to belts. gas and steer -1..1 (left is +), top speed in m/s. Turns on the spot when standing; in reverse the tail goes where you steer
  control({ gas = 0, steer = 0, hand = 0, target = null, top = 17 }) {
    const S = this.S, M = this.M, v = this.speed, go = target ?? gas * top, slip = (this.side[0].vb + this.side[1].vb) / 2; let want = hand ? 0 : go; const lazy = !hand && target === null && Math.abs(gas) < .02, back = (target === null ? gas < -.02 : go < 0) || (lazy && v < -.5);
    const rate = steer * Math.min(.85, .38 * G / Math.max(.1, Math.abs(v))) * (back ? -1 : 1), lag = rate - this.W[2], bias = (rate * 1.3 + lag * 3) * this.gauge / 2, full = .5 * (M * G + Math.max(0, this.down || 0)) * .95, P = S.power * S.mass / 1000 * 735.5 * .7 / 2, lim = hand ? full * this.grab / .95 : Math.min(full, (P + 2e4) / Math.max(1, Math.abs(slip)));
    if (lazy) want = Math.abs(v) < .4 ? 0 : v * .985; const turning = Math.abs(steer) > .02, reach = turning ? .6 : 3, base = clamp(want, slip - reach, slip + reach), l = hand ? lim : turning ? full : lazy && Math.abs(v) >= .4 ? M * G * .03 : lim;    // in a turn the slowed belt hands its power to the other one
    return { v: [base - bias, base + bias], limit: [l, l] };
  }
}

// ---------------------------------------------------------------- the belt as a line, for the picture and for its length
// the lower run is a string pulled tight between "not through the ground" and "not through a wheel"; the upper run hangs over the rollers
const xs = [], lo = [], hi = [];
export function beltPath(tank, sd) {
  const d = tank.side[sd], { rig, wheels, y } = d, { front: F, rear: B } = rig, h = SHOE * .5, rf = F.r + h, rb = B.r + h, o = [0, 0, 0], g = tank.ground, x0 = F.x + rf, x1 = B.x - rb, out = [];
  xs.length = 0; for (let i = 0; i <= 12; ++i) { const c = Math.cos(i * .155); xs.push(F.x + rf * c, B.x - rb * c); } for (const w of wheels) for (let i = -4; i <= 4; ++i) xs.push(w.x + (w.r + h) * Math.sin(i * .11)); const nx = Math.ceil((x0 - x1) / .07); for (let i = 1; i < nx; ++i) xs.push(x0 + (x1 - x0) * i / nx); xs.sort((a, b) => b - a);
  const n = xs.length, under = (c, r, x) => { const e = x - c.x; return Math.abs(e) >= r ? 1e9 : c.z - Math.sqrt(r * r - e * e); }, over = (c, r, x) => { const e = x - c.x; return Math.abs(e) >= r ? -1e9 : c.z + Math.sqrt(r * r - e * e); };
  for (let i = 0; i < n; ++i) {
    const x = xs[i]; let t = Math.min(under(F, rf, x), under(B, rb, x)), near = 0, best = 9; for (let k = 0; k < wheels.length; ++k) { t = Math.min(t, under(wheels[k], wheels[k].r + h, x)); const e = Math.abs(wheels[k].x - x); if (e < best) { best = e; near = k; } } hi[i] = t;
    let z = -1e9; if (i && i < n - 1) { if (g.pad) { tank.world(x, y, -rig.r, o); if (best < .2) z = (g.pad(sd, near) - o[2]) - rig.r + h; } else { const s = Math.min(t, i > 1 ? lo[i - 1] : t) - h; z = s + tank.sunk(x, y, s, o, DENSE) / Math.max(.4, tank.R[8]) + h; } } lo[i] = Math.min(z, t);
  }
  hi[0] = lo[0] = F.z; hi[n - 1] = lo[n - 1] = B.z;
  for (let a = 0; a < n - 1;) {                                                  // pull the string: go as far as one straight piece reaches, then bend at whatever stops it
    out.push([xs[a], a ? lo.cur : F.z]); const z = a ? lo.cur : F.z; let up = 1e9, dn = -1e9, iu = a + 1, id = a + 1, i = a + 1, next = n - 1, at = B.z;
    for (; i < n; ++i) { const e = Math.max(1e-6, xs[a] - xs[i]), u = (hi[i] - z) / e, l = (lo[i] - z) / e; if (l > up) { next = iu; at = hi[iu]; break; } if (u < dn) { next = id; at = lo[id]; break; } if (u <= up) { up = u; iu = i; } if (l >= dn) { dn = l; id = i; } }
    a = next; lo.cur = at;
  }
  out.push([x1, B.z]); const low = out.length;
  // upper run, rear to front: the convex cover of everything it lies on, then sag in each free span
  const T = Math.max(6e3, d.tension), lin = 9.81 * tank.S.mass * .0052, pts = []; const sup = [[B, rb], ...rig.rollers.map(c => [c, c.r + h]), [F, rf]];
  for (const [c, q] of sup) for (let i = 0; i <= 12; ++i) { const a = Math.PI * (1 - i / 12); pts.push([c.x + q * Math.cos(a), c.z + q * Math.sin(a), c, q]); } pts.sort((a, b) => a[0] - b[0]);
  const H = []; for (const p of pts) { while (H.length > 1) { const a = H[H.length - 2], b = H[H.length - 1]; if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0) H.pop(); else break; } H.push(p); }
  // a hanging span leaves one circle and meets the next one along their own curves, so the track wraps what carries it. Where it would sink into a roller or a wheel, that one carries it too
  const lay = p => { while (out.length > low + 1 && out[out.length - 1][0] > p[0]) out.pop(); out.push(p); }, on = ([, , c, q], s) => { const k = q / hyp(1, s); return [c.x - s * k, c.z + k]; }, span = (a, b) => {
    const L0 = b[0] - a[0]; if (L0 < .12 || a[2] === b[2]) return; const m0 = (b[1] - a[1]) / L0, dip = Math.min(.9, 4 * lin * L0 / (8 * T) * clamp(1 - d.sag * 6, .2, 2)); let best = .002, mid = null;
    for (const c of [...rig.rollers, ...wheels, ...rig.caps]) { const t = (c.x - a[0]) / L0; if (c === a[2] || c === b[2] || t < .04 || t > .96) continue; const deep = c.z + c.r + h - (a[1] + L0 * t * (m0 - dip * (1 - t))); if (deep > best) { best = deep; mid = c; } }
    if (mid) { const q = mid.r + h, p = [mid.x, mid.z + q, mid, q]; span(a, p); lay(p); span(p, b); return; }
    for (let k = 1; k <= 3; ++k) lay(on(a, m0 - dip * k / 3)); const a1 = on(a, m0 - dip), b1 = on(b, m0 + dip), L = b1[0] - a1[0], m = Math.ceil(L / .1);
    for (let k = 1; k < m; ++k) { const t = k / m, x = a1[0] + L * t; lay([x, a1[1] + (b1[1] - a1[1]) * t - dip * L * t * (1 - t)]); }
    for (let k = 3; k > 0; --k) lay(on(b, m0 + dip * k / 3));
  };
  for (let i = 0; i < H.length; ++i) { if (i) { span(H[i - 1], H[i]); lay(H[i]); } }
  return { line: out, low };
}
// n shoes at even steps along the closed line; the first one is turn steps on from the outermost point of the sprocket. All shoes are alike, so only the part of a step counts and nothing jumps when a lap is full. Order and direction are those of the belt when driving forwards: back below, forwards over the top. out: x, z, angle
export function shoes(path, drive, count, turn, out) {
  const p = path.line, n = p.length, acc = [0]; for (let i = 1; i < n; ++i) acc.push(acc[i - 1] + hyp(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const L = acc[n - 1], mark = drive === 'rear' ? acc[path.low - 1] : 0, step = L / count, phase = (turn - Math.floor(turn)) * step; let k = 0;
  const spot = s => { s = ((s % L) + L) % L; if (s < acc[k]) k = 0; while (k < n - 2 && acc[k + 1] < s) ++k; const e = acc[k + 1] - acc[k] || 1, t = (s - acc[k]) / e; return [p[k][0] + (p[k + 1][0] - p[k][0]) * t, p[k][1] + (p[k + 1][1] - p[k][1]) * t]; };
  let a = spot(mark + phase - step / 2); const first = a; for (let i = 0; i < count; ++i) { const b = i === count - 1 ? first : spot(mark + phase + step * (i + .5)); out[i * 3] = (a[0] + b[0]) / 2; out[i * 3 + 1] = (a[1] + b[1]) / 2; out[i * 3 + 2] = Math.atan2(b[1] - a[1], b[0] - a[0]); a = b; }
  return L;
}
export { SHOE };
