// Shapes of all parts, made in code from the same descriptions the physics uses (looks in types.js), and where every copy of them stands in a frame.
// A mesh is cut so that one shape serves many places: an arm is one mesh per body, drawn once per wheel. x forward, y outwards, z up, metres.
import { beltPath, shoes, SHOE } from './core.js';
const PI = Math.PI, ARM = 0, STEEL = 1, RUBBER = 2, ALU = 3, SPRING = 4, IRON = 5, BOLT = 7, MOUNT = 8, TRACK = 10, WHEEL = 11, DAMP = 12, hyp = Math.hypot;

// ---------------------------------------------------------------- mesh writer. Vertex: place, normal, material, length along a spring that does not stretch
class Mesh {
  constructor() { this.v = []; this.i = []; this.soft = false; }
  get n() { return this.v.length / 8; }
  put(p, n, m, w = 0) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], m, w); return this.n - 1; }
  face(ps, m) { const [a, b, c] = ps, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = hyp(...n) || 1, k = this.n; for (const p of ps) this.put(p, n.map(c => c / l), m); for (let j = 2; j < ps.length; ++j) this.i.push(k, k + j - 1, k + j); }
  // profile [radius, along] turned about an axis through o. Walk it counter-clockwise: in from the near end, out, along, and back in
  lathe(o, axis, prof, m, seg = 24, from = 0, span = 2 * PI, spin = 0) {
    const l = hyp(...axis), a = axis.map(c => c / l), t = Math.abs(a[1]) > .9 ? [0, 0, 1] : [0, 1, 0]; let u = [t[1] * a[2] - t[2] * a[1], t[2] * a[0] - t[0] * a[2], t[0] * a[1] - t[1] * a[0]]; const q = hyp(...u); u = u.map(c => c / q); const v = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]];
    for (let k = 1; k < prof.length; ++k) {
      const [r0, s0] = prof[k - 1], [r1, s1, m1] = prof[k], d = hyp(r1 - r0, s1 - s0); if (d < 1e-7) continue; const nr = (s1 - s0) / d, na = -(r1 - r0) / d, b = this.n;
      for (let j = 0; j <= seg; ++j) { const th = from + span * j / seg + spin, c = Math.cos(th), s = Math.sin(th), e = u.map((x, i) => x * c + v[i] * s), N = e.map((x, i) => x * nr + a[i] * na); this.put(o.map((x, i) => x + e[i] * r0 + a[i] * s0), N, m1 ?? m); this.put(o.map((x, i) => x + e[i] * r1 + a[i] * s1), N, m1 ?? m); }
      for (let j = 0; j < seg; ++j) { const p = b + j * 2; if (r0 > 1e-6) this.i.push(p, p + 2, p + 3); if (r1 > 1e-6) this.i.push(p, p + 3, p + 1); }
    }
  }
  rod(o, axis, r, a, b, m, seg = 20, c = Math.min(.005, r * .25)) { this.lathe(o, axis, [[0, a], [r - c, a], [r, a + c], [r, b - c], [r - c, b], [0, b]], m, seg); }
  hex(o, axis, r, h, m = BOLT) { const l = hyp(...axis), a = axis.map(c => c / l), t = Math.abs(a[1]) > .9 ? [1, 0, 0] : [0, 1, 0]; let u = [t[1] * a[2] - t[2] * a[1], t[2] * a[0] - t[0] * a[2], t[0] * a[1] - t[1] * a[0]]; const q = hyp(...u); u = u.map(c => c / q); const v = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]], at = (j, h, k = 1) => { const c = Math.cos(j * PI / 3) * r * k, s = Math.sin(j * PI / 3) * r * k; return o.map((x, i) => x + u[i] * c + v[i] * s + a[i] * h); }; const top = []; for (let j = 0; j < 6; ++j) { this.face([at(j, 0), at(j + 1, 0), at(j + 1, h * .8), at(j, h * .8)], m); this.face([at(j, h * .8), at(j + 1, h * .8), at(j + 1, h, .86), at(j, h, .86)], m); top.push(at(j, h, .86)); } this.face(top, m); }
  box([x, y, z], [a, b, c], m, e = Math.min(.006, Math.min(a, b, c) * .22)) {   // edges broken
    const h = [a / 2, b / 2, c / 2], P = (sx, sy, sz, k) => [x + sx * (h[0] - (k === 0 ? 0 : e)), y + sy * (h[1] - (k === 1 ? 0 : e)), z + sz * (h[2] - (k === 2 ? 0 : e))], go = (ps, out) => { const u = ps[1].map((v, i) => v - ps[0][i]), w = ps[2].map((v, i) => v - ps[0][i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; this.face(n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0 ? ps.reverse() : ps, m); };
    for (const s of [-1, 1]) { go([P(s, -1, -1, 0), P(s, 1, -1, 0), P(s, 1, 1, 0), P(s, -1, 1, 0)], [s, 0, 0]); go([P(-1, s, -1, 1), P(1, s, -1, 1), P(1, s, 1, 1), P(-1, s, 1, 1)], [0, s, 0]); go([P(-1, -1, s, 2), P(1, -1, s, 2), P(1, 1, s, 2), P(-1, 1, s, 2)], [0, 0, s]); }
    for (const s of [-1, 1]) for (const t of [-1, 1]) { go([P(s, t, -1, 0), P(s, t, 1, 0), P(s, t, 1, 1), P(s, t, -1, 1)], [s, t, 0]); go([P(s, -1, t, 0), P(s, 1, t, 0), P(s, 1, t, 2), P(s, -1, t, 2)], [s, 0, t]); go([P(-1, s, t, 1), P(1, s, t, 1), P(1, s, t, 2), P(-1, s, t, 2)], [0, s, t]); for (const q of [-1, 1]) go([P(s, t, q, 0), P(s, t, q, 1), P(s, t, q, 2)], [s, t, q]); }
  }
  // forged arm: the outline wrapped round a few circles [x, z, r], edges broken, a shallow pocket on both faces, a raised boss at every circle
  plate(c, t, y, m, boss = true) {
    const pts = []; for (const [x, z, r] of c) for (let j = 0; j < 28; ++j) { const a = j / 28 * 2 * PI; pts.push([x + r * Math.cos(a), z + r * Math.sin(a), Math.cos(a), Math.sin(a)]); } pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = ps => { const h = []; for (const p of ps) { while (h.length > 1) { const a = h[h.length - 2], b = h[h.length - 1]; if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) <= 1e-12) h.pop(); else break; } h.push(p); } h.pop(); return h; }, O = [...half(pts), ...half([...pts].reverse())], n = O.length, small = Math.min(...c.map(v => v[2])), e = Math.min(.006, t * .2, small * .3), pocket = boss && t >= .03 && small > .024, rim = Math.min(.017, small * .5), deep = Math.min(.014, t * .2);
    const ring = (i, y, N) => O.map(p => this.put([p[0] - p[2] * i, y, p[1] - p[3] * i], N(p), m)), join = (A, B) => { for (let j = 0; j < n; ++j) { const k = (j + 1) % n; this.i.push(A[j], B[j], B[k], A[j], B[k], A[k]); } };
    { const N = p => [p[2], 0, p[3]]; join(ring(0, y - t / 2 + e, N), ring(0, y + t / 2 - e, N)); }
    for (const s of [-1, 1]) {
      const f = y + s * t / 2, J = s > 0 ? join : (A, B) => join(B, A), k = .7071, up = () => [0, s, 0]; J(ring(0, f - s * e, p => [p[2] * k, s * k, p[3] * k]), ring(e, f, p => [p[2] * k, s * k, p[3] * k])); let edge = e, top = f;
      if (pocket) { J(ring(e, f, up), ring(e + rim * .55, f, up)); const q = p => [-p[2] * .75, s * .66, -p[3] * .75]; J(ring(e + rim * .55, f, q), ring(e + rim, f - s * deep, q)); edge = e + rim; top = f - s * deep; }
      const R = ring(edge, top, up), x = c.reduce((a, v) => a + v[0], 0) / c.length, z = c.reduce((a, v) => a + v[1], 0) / c.length, mid = this.put([x, top, z], [0, s, 0], m); for (let j = 0; j < n; ++j) { const k = (j + 1) % n; s > 0 ? this.i.push(mid, R[k], R[j]) : this.i.push(mid, R[j], R[k]); }
      if (boss) for (const [x, z, r] of c) if (r >= .03) this.lathe([x, top, z], [0, s, 0], [[r * .84, 0], [r * .84, deep + .003], [r * .76, deep + .008], [0, deep + .008]], m, 24);
    }
  }
}

// ---------------------------------------------------------------- pieces fixed to one body. o: where that body's frame sits at rest
function solid(M, l, o, w) {
  const at = p => [p[0] - o[0], p[1] - o[1]], [x, z] = l.p ? at(l.p) : [0, 0];
  for (const y of [l.y ?? 0].flat()) switch (l.k) {
    case 'plate': M.plate(l.c.map(c => [...at(c), c[2]]), l.t, y, l.m); break;
    case 'pin': if (l.r > 0) { M.rod([x, y, z], [0, 1, 0], l.r, -l.w / 2, l.w / 2, l.m); if (l.r >= .024) for (const s of [-1, 1]) M.hex([x, y + s * l.w / 2, z], [0, s, 0], l.r * .62, Math.min(.014, l.r * .4)); } break;
    case 'box': M.box([x, y, z], l.s, l.m); break;
    case 'block': M.box([x, y, z], l.s, l.m, .014); break;
    case 'bolt': M.hex([x, y, z], l.down ? [0, 0, -1] : [0, 1, 0], l.r, l.r * .8); break;
    case 'disc': M.rod([x, y, z], [l.d[0], 0, l.d[1]], l.r, -l.t / 2, l.t / 2, l.m, 28); break;
    case 'cap': { const r = l.r; M.lathe([x, y, z], [l.d[0], 0, l.d[1]], [[r * .8, -.03], [r, -.03], [r, .012], [r * .6, .03], [0, .03]], l.m, 28); M.lathe([x, y, z], [l.d[0], 0, l.d[1]], [[0, 0], [r * .8, 0], [r * .8, -.03]], l.m, 28); break; }
    case 'flange': { const r = l.r; M.lathe([x, y, z], [0, 1, 0], [[0, -.035], [r - .006, -.035], [r, -.03], [r, -.002], [r - .006, .004], [r * .7, .004], [r * .62, .03], [0, .03]], l.m, 36); for (let j = 0; j < 8; ++j) { const a = (j + .5) * PI / 4; M.hex([x + Math.cos(a) * r * .84, y + .004, z + Math.sin(a) * r * .84], [0, 1, 0], r * .085, r * .07); } break; }
    case 'bar': { const d = Math.sign(l.to - l.from), L = Math.abs(l.to - l.from); M.lathe([x, l.from, z], [0, d, 0], [[0, -.05], [.046, -.05], [.046, .05], [.03, .09], [.03, L - .09], [.046, L - .05], [.046, L], [0, L]], SPRING, 20); break; }
    case 'rotary': { M.lathe([x, y, z], [0, 1, 0], [[0, -.075], [.05, -.075], [.056, -.05], [.118, -.05], ...[0, 1, 2, 3].flatMap(j => [[.126, -.045 + j * .02], [.126, -.035 + j * .02], [.114, -.033 + j * .02], [.114, -.027 + j * .02]]), [.126, .035], [.118, .042], [0, .042]], DAMP, 36); for (let j = 0; j < 6; ++j) { const a = j * PI / 3; M.hex([x + Math.cos(a) * .09, y - .05, z + Math.sin(a) * .09], [0, -1, 0], .012, .01); } break; }
    case 'tube': {                                                               // barrel with a window on either side, so the spring inside shows
      const a = at(l.a), c = at(l.c), L = hyp(c[0] - a[0], c[1] - a[1]), d = [(c[0] - a[0]) / L, 0, (c[1] - a[1]) / L], r = l.r, q = r - .011, O = [a[0], y, a[1]], e = .05, W = 1.15;
      for (const [s, f] of [[0, e], [L - e, L]]) M.lathe(O, d, [[q, f], [q, s], [r - .003, s], [r + .004, s + .004], [r + .004, f - .004], [r - .003, f], [q, f]], l.m, 32);
      // the lathe starts its turn at y x axis; the windows face +y and -y
      for (const mid of [0, PI]) { M.lathe(O, d, [[q, L - e], [q, e], [r, e], [r, L - e], [q, L - e]], l.m, 14, mid - PI / 2 + W / 2, PI - W); const up = (th, rr, s) => { const u = [d[2], 0, -d[0]], n = [0, 1, 0]; const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]]; return O.map((x, i) => x + d[i] * s + rr * (u[i] * Math.cos(th) + v[i] * Math.sin(th))); }; const t0 = mid - PI / 2 + W / 2, t1 = mid + PI / 2 - W / 2; M.face([up(t0, q, e), up(t0, r, e), up(t0, r, L - e), up(t0, q, L - e)], l.m); M.face([up(t1, r, e), up(t1, q, e), up(t1, q, L - e), up(t1, r, L - e)], l.m); }
      break;
    }
    case 'clamp': { const [a, b, c] = l.s; M.box([x, y, z], [a, b, c], l.m); for (const s of [-1, 1]) for (const t of [-1, 1]) { M.rod([x + s * a * .36, y + t * b * .44, z], [0, 0, 1], .01, 0, .1, l.m, 10); M.hex([x + s * a * .36, y + t * b * .44, z - c / 2], [0, 0, -1], .016, .014); } M.box([x, y, z + .1], [a, b, .02], l.m); break; }
  }
}
// springs are one metre long along z; the last number of a vertex is added after stretching, so wire and seats keep their size
function coil({ r, wire, turns, hand = 1, seat = true }) {
  const M = new Mesh(), A = 14, B = 8, n = Math.round(turns * A); M.soft = true;
  for (let i = 0; i <= n; ++i) { const f = i / n, th = f * turns * 2 * PI * hand, c = Math.cos(th), s = Math.sin(th); for (let j = 0; j < B; ++j) { const a = j / B * 2 * PI, u = Math.cos(a), w = Math.sin(a), q = r - wire + wire * u; M.put([q * c, q * s, f], [u * c, u * s, w], SPRING, wire * w + (wire + .008) * (1 - 2 * f)); } }
  for (let i = 0; i < n; ++i) for (let j = 0; j < B; ++j) { const a = i * B + j, b = i * B + (j + 1) % B, c = a + B, d = b + B; hand > 0 ? M.i.push(a, c, d, a, d, b) : M.i.push(a, d, c, a, b, d); }
  if (seat) for (const e of [0, 1]) { const k = M.n; M.lathe([0, 0, 0], [0, 0, 1], e ? [[0, -.009], [r + .004, -.009], [r + .004, 0], [0, 0]] : [[0, 0], [r + .004, 0], [r + .004, .009], [0, .009]], STEEL, 24); for (let i = k; i < M.n; ++i) { M.v[i * 8 + 7] = M.v[i * 8 + 2]; M.v[i * 8 + 2] = e; } }
  return M;
}
// volute: a strip of plate wound into a cone, wide end at the far end
function volute({ r }) {
  const M = new Mesh(), turns = 4.2, n = 110, t = .0085, h = .085; M.soft = true; const row = [];
  for (let i = 0; i <= n; ++i) { const f = i / n, th = f * turns * 2 * PI, q = r * (.42 + .58 * f), c = Math.cos(th), s = Math.sin(th), lift = (h / 2 + .004) * (1 - 2 * f), e = (rr, w, nr, nz) => M.put([rr * c, rr * s, f], [nr * c, nr * s, nz], SPRING, lift + w); row.push([e(q, -h / 2, 1, 0), e(q, h / 2, 1, 0), e(q, h / 2, 0, 1), e(q - t, h / 2, 0, 1), e(q - t, h / 2, -1, 0), e(q - t, -h / 2, -1, 0), e(q - t, -h / 2, 0, -1), e(q, -h / 2, 0, -1)]); }
  for (let i = 0; i < n; ++i) for (let j = 0; j < 8; j += 2) { const a = row[i], b = row[i + 1]; M.i.push(a[j], b[j], b[j + 1], a[j], b[j + 1], a[j + 1]); }
  for (const e of [0, 1]) { const k = M.n, q = e ? r + .006 : r * .42 + .016; M.lathe([0, 0, 0], [0, 0, 1], e ? [[0, -.01], [q, -.01], [q, 0], [0, 0]] : [[0, 0], [q, 0], [q, .01], [0, .01]], STEEL, 24); for (let i = k; i < M.n; ++i) { M.v[i * 8 + 7] = M.v[i * 8 + 2]; M.v[i * 8 + 2] = e; } }
  return M;
}
const made = f => { const M = new Mesh(); f(M); return M; };
const ramBody = (r, L) => made(M => { M.lathe([0, 0, 0], [0, 0, 1], [[0, .01], [r * .8, .01], [r, .025], [r, L - .03], [r * 1.12, L - .025], [r * 1.12, L - .004], [r * .9, L], [0, L]], DAMP, 24); M.rod([0, 0, 0], [0, 1, 0], r * .85, -r * .6, r * .6, STEEL); });
const ramRod = (r, L) => made(M => { M.rod([0, 0, 0], [0, 0, 1], r * .48, 0, L, ALU, 16); M.rod([0, 0, 0], [0, 1, 0], r * .8, -r * .55, r * .55, STEEL); });
const linkRod = (r, L) => made(M => { M.rod([0, 0, 0], [0, 0, 1], r, 0, L, STEEL, 16); for (const z of [0, L]) M.rod([0, 0, z], [0, 1, 0], r * 1.9, -r * 1.3, r * 1.3, STEEL); });

// ---------------------------------------------------------------- wheels, track
const ringOf = (M, y, r0, r1, t, m, seg = 44, e = .006) => M.lathe([0, y, 0], [0, 1, 0], [[r0, t / 2], [r0, -t / 2], [r1 - e, -t / 2], [r1, -t / 2 + e], [r1, t / 2 - e], [r1 - e, t / 2], [r0, t / 2]], m, seg);
function roadWheel(t, r, w) {
  return made(M => {
    const edge = t.horn === 'edge', W = edge ? .23 : w * .8, gap = edge ? 0 : t.gap ?? Math.max(.1, W * .22), tw = edge ? W : (W - gap) / 2, steel = /churchill|rigid/.test(t.id), big = r > .2, tyre = r * (big ? .15 : .2), rim = r - tyre, hub = Math.max(.045, r * .24);
    for (const s of edge ? [1] : [-1, 1]) {
      const y = s * (edge ? 0 : gap / 2 + tw / 2); if (steel) { ringOf(M, y, rim * .9, r, tw, TRACK); ringOf(M, y + s * tw * .42, rim * .9, r + .012, tw * .16, TRACK); } else ringOf(M, y, rim, r, tw, RUBBER, 48, Math.min(.014, tw * .14)); ringOf(M, y, rim - .014, rim, tw * .92, WHEEL);
      if (edge) {                                                                // five broad spokes on both faces
        for (let j = 0; j < 5; ++j) { const a = PI / 2 + j * 2 * PI / 5; M.plate([[0, 0, hub * 1.05], [Math.cos(a) * rim * .86, Math.sin(a) * rim * .86, r * .13]], W * .5, 0, WHEEL, false); } M.rod([0, 0, 0], [0, 1, 0], hub * 1.15, -W * .44, W * .44, WHEEL, 32); for (const q of [-1, 1]) { M.lathe([0, q * W * .44, 0], [0, q, 0], [[hub * .95, 0], [hub * .9, .02], [hub * .5, .028], [0, .028]], WHEEL, 28); for (let j = 0; j < 6; ++j) { const a = j * PI / 3; M.hex([Math.cos(a) * hub * .72, q * (W * .44 + .018), Math.sin(a) * hub * .72], [0, q, 0], hub * .13, .01); } }
      } else {
        const f = s * tw * .28, out = [[rim - .01, y + f * .2], [rim * .86, y + f], [rim * .62, y + f * .55], [hub * 1.5, y - f * .35], [hub * 1.25, y + f * .6]], k = .012, fwd = out.map(([q, v]) => [q, v * s]);    // pressed dish, seen on both faces
        M.lathe([0, 0, 0], [0, s, 0], fwd.map(([q, v]) => [q, v + k / 2]), WHEEL, 44); M.lathe([0, 0, 0], [0, s, 0], [...fwd].reverse().map(([q, v]) => [q, v - k / 2]), WHEEL, 44);
        const face = y * s + tw * .3; M.lathe([0, 0, 0], [0, s, 0], [[hub * 1.3, 0], [hub * 1.3, face], [hub * 1.1, face + .012], [hub * .78, face + .014], [hub * .7, face + tw * .2], [hub * .3, face + tw * .24], [0, face + tw * .24]], WHEEL, 32);
        const nb = big ? 10 : 6; for (let j = 0; j < nb; ++j) { const a = j / nb * 2 * PI; M.hex([Math.cos(a) * hub * .98, s * (face + .013), Math.sin(a) * hub * .98], [0, s, 0], hub * (big ? .1 : .14), .01); } M.hex([0, s * (face + tw * .24), 0], [0, s, 0], hub * .16, .008);
        if (t.id === 'christie') for (let j = 0; j < 12; ++j) { const a = (j + .5) * PI / 6, c = Math.cos(a), q = Math.sin(a), v = s * (y * s + tw * .27), A = rim * .38, B = rim * .9, n = [-q * .012, c * .012]; for (const z of [1, -1]) M.face((z * s > 0 ? [0, 1, 2, 3] : [3, 2, 1, 0]).map(i => [[A, 1], [B, 1], [B, 1], [A, 1]].map(([R], i) => [c * R + (i > 1 ? 0 : z * n[0]), i > 1 ? v + s * .012 : v - s * .02, q * R + (i > 1 ? 0 : z * n[1])])[i]), WHEEL); }
      }
    }
    if (!edge) M.rod([0, 0, 0], [0, 1, 0], hub * 1.05, -gap / 2 - tw * .5, gap / 2 + tw * .5, WHEEL, 28);
  });
}
function sprocket(r, w, teeth) {
  return made(M => {
    const y = w * .36, R = r - .004, t = .034; for (const s of [-1, 1]) {
      ringOf(M, s * y, r * .62, R, t, TRACK, 48, .004); for (let j = 0; j < teeth; ++j) { const a = j / teeth * 2 * PI, c = Math.cos(a), q = Math.sin(a), p = (rr, k) => [c * rr - q * k, q * rr + c * k], A = .45 * PI * r / teeth, o = [p(R - .01, -A), p(R - .01, A), p(R + SHOE * .5, A * .62), p(R + SHOE * 1.15, A * .25), p(R + SHOE * 1.15, -A * .25), p(R + SHOE * .5, -A * .62)], y0 = s * y - t * .4, y1 = s * y + t * .4; M.face([...o].reverse().map(v => [v[0], y1, v[1]]), TRACK); M.face(o.map(v => [v[0], y0, v[1]]), TRACK); for (let k = 0; k < 6; ++k) { const u = o[k], v = o[(k + 1) % 6]; M.face([[u[0], y0, u[1]], [u[0], y1, u[1]], [v[0], y1, v[1]], [v[0], y0, v[1]]], TRACK); } }
      M.lathe([0, 0, 0], [0, s, 0], [[r * .7, y + t / 2], [r * .7, y + t / 2 + .012], [r * .5, y + t / 2 + .02], [r * .42, y - .02], [r * .3, y + .03], [r * .26, y + .07], [0, y + .075]], WHEEL, 40); M.lathe([0, 0, 0], [0, s, 0], [[0, y - .05], [r * .7, y - .05], [r * .7, y + t / 2]], WHEEL, 40);
      for (let j = 0; j < 12; ++j) { const a = j * PI / 6; M.hex([Math.cos(a) * r * .61, s * (y + t / 2 + .013), Math.sin(a) * r * .61], [0, s, 0], .015, .011); } for (let j = 0; j < 8; ++j) { const a = j * PI / 4; M.hex([Math.cos(a) * r * .34, s * (y + .02), Math.sin(a) * r * .34], [0, s, 0], .011, .014); }
    }
    M.rod([0, 0, 0], [0, 1, 0], r * .5, -y, y, WHEEL, 32);
  });
}
function idler(t, r, w) {
  return made(M => {
    const edge = t.horn === 'edge', W = edge ? .24 : w * .8, gap = edge ? .08 : Math.max(.1, W * .24), tw = (W - gap) / 2, hub = r * .3;
    for (const s of [-1, 1]) { const y = s * (gap / 2 + tw / 2); ringOf(M, y, r * .84, r, tw, TRACK, 44); for (let j = 0; j < 6; ++j) { const a = j * PI / 3; M.plate([[0, 0, hub * .8], [Math.cos(a) * r * .8, Math.sin(a) * r * .8, r * .1]], tw * .34, y, WHEEL, false); } M.lathe([0, y, 0], [0, s, 0], [[hub * 1.05, -tw * .3], [hub * 1.05, tw * .36], [hub * .9, tw * .42], [hub * .55, tw * .44], [0, tw * .5]], WHEEL, 28); for (let j = 0; j < 6; ++j) { const a = (j + .5) * PI / 3; M.hex([Math.cos(a) * hub * .78, y + s * tw * .42, Math.sin(a) * hub * .78], [0, s, 0], hub * .11, .01); } }
    M.rod([0, 0, 0], [0, 1, 0], hub * .9, -W / 2 + .01, W / 2 - .01, WHEEL, 28);
  });
}
const roller = (t, r, w) => made(M => { const edge = t.horn === 'edge', W = edge ? .2 : w * .7, gap = edge ? .02 : Math.max(.1, W * .28), tw = (W - gap) / 2; for (const s of [-1, 1]) { const y = s * (gap / 2 + tw / 2); ringOf(M, y, r * .74, r, tw, r > .065 ? RUBBER : TRACK, 32); M.lathe([0, y, 0], [0, s, 0], [[r * .74, -tw * .3], [r * .74, tw * .2], [r * .4, tw * .3], [r * .36, tw * .48], [0, tw * .5]], WHEEL, 24); M.lathe([0, y, 0], [0, -s, 0], [[r * .74, -.01], [r * .74, tw * .3], [0, tw * .32]], WHEEL, 24); } M.rod([0, 0, 0], [0, 1, 0], r * .4, -W * .4, W * .4, STEEL, 16); });
// one shoe, as long as the pitch. z points away from the wheels; the joints sit at x = +-pitch / 2
function shoe(t, p, w, modern, hi) {
  return made(M => {
    const h = SHOE / 2;
    if (modern) {                                                                // rubber-padded, two pins, tied by end connectors
      for (const s of [-1, 1]) { M.box([0, s * w * .235, -h + .013], [p * .82, w * .41, .026], TRACK); M.box([0, s * w * .235, h - .013], [p * .66, w * .38, .026], RUBBER, .008); M.box([p / 2, s * (w / 2 - .016), -.004], [p * .62, .032, .036], STEEL); M.hex([p / 2, s * w / 2, -.004], [0, s, 0], .011, .007); }
      M.box([0, 0, -h + .012], [p * .7, w * .08, .024], TRACK); for (const x of [-.34, .34]) M.rod([x * p, 0, -.004], [0, 1, 0], .0125, -w / 2 + .004, w / 2 - .004, STEEL, 10);
    } else {                                                                     // cast plate, one pin, a bar that digs in
      M.box([0, 0, -h + .012], [p * .8, w, .024], TRACK); M.box([p * .12, 0, h - .011], [p * .18, w * .98, .024], TRACK); M.box([-p * .2, 0, .006], [p * .12, w * .94, .016], TRACK); const k = 7; for (let j = 0; j < k; ++j) M.box([(j & 1 ? -1 : 1) * p * .42, ((j + .5) / k - .5) * w * .98, -.006], [p * .3, w / k * .86, .032], TRACK); M.rod([p / 2, 0, -.006], [0, 1, 0], .0095, -w / 2 - .006, w / 2 + .006, STEEL, 10);
    }
    const horn = (y, t, a) => { const A = [[-p * .3, -t], [p * .3, -t], [p * .3, t], [-p * .3, t]], B = A.map(([x, v]) => [x * .45, v * .45 + a]), Z = -h, T = -h - hi; for (let j = 0; j < 4; ++j) { const k = (j + 1) % 4; M.face([[A[j][0], y + A[j][1], Z], [B[j][0], y + B[j][1], T], [B[k][0], y + B[k][1], T], [A[k][0], y + A[k][1], Z]], TRACK); } M.face([...B].reverse().map(([x, v]) => [x, y + v, T]), TRACK); };
    if (t.horn === 'edge') for (const s of [-1, 1]) horn(s * (w / 2 - .035), .018, s * .008); else horn(0, .034, 0);
  });
}

// ---------------------------------------------------------------- a whole running gear
export const LEAF = 9;                                                           // straight pieces per leaf
export function assemble(tank, t, g) {
  const meshes = new Map(), rig = tank.rig, w = g.w, keep = (name, f) => { if (!meshes.has(name)) meshes.set(name, f()); return name; }, key = (...a) => a.map(v => typeof v === 'number' ? v.toFixed(4) : v).join('_');
  const units = rig.map(r => r.units.map(u => {
    const fixed = u.bodies.map((o, b) => { const ls = u.looks.filter(l => l.b === b && l.k !== 'leaf'); return ls.length ? keep('b' + JSON.stringify([o, ls]), () => made(M => ls.forEach(l => solid(M, l, o, w)))) : null; }), rest = [];
    for (const l of u.looks) for (const y of [l.y].flat()) {
      if (l.k === 'leaf') { const L = Math.abs(l.to - l.from[0]), d = Math.sign(l.to - l.from[0]), x0 = l.from[0] + d * L * .22; for (let j = 0; j < l.n; ++j) rest.push({ k: 'leaf', y, l, j, x0, d, end: L * .78 * (1 - .62 * j / (l.n - 1) * (j ? 1 : 0)), mesh: keep('leaf' + key(l.w, l.t), () => made(M => { M.box([.5, 0, .5], [1, 1, 1], SPRING, 0); })) }); continue; }
      if (!l.a || l.k === 'tube') continue; const a = l.a, c = l.c, A = u.at(u.F, a), C = u.at(u.F, c), L = hyp(A[0] - C[0], A[1] - C[1]), add = (mesh, o) => rest.push({ y, a, c, mesh, ...o });
      if (l.k === 'coil') {
        const g = l.gap ?? 0, half = l.split ? .5 : 1; for (let j = 0; j < (l.split ? 2 : 1); ++j) add(keep('coil' + key(l.r, l.wire, l.turns * half), () => coil({ r: l.r, wire: l.wire, turns: Math.round(l.turns * half * 2) / 2 })), { from: j * half, to: (j + 1) * half, gap: g }); if (l.inner) add(keep('coil' + key(l.r * .62, l.wire * .72, l.turns * 1.4, -1), () => coil({ r: l.r * .62, wire: l.wire * .72, turns: Math.round(l.turns * 1.4), hand: -1, seat: false })), { from: 0, to: 1, gap: g });
        if (l.rod) { add(keep('sleeve' + key(l.rod, L), () => made(M => M.lathe([0, 0, 0], [0, 0, 1], [[0, 0], [l.rod, 0], [l.rod, L * .55], [l.rod * .7, L * .55]], STEEL, 16))), { rigid: 1 }); add(keep('guide' + key(l.rod, L), () => made(M => M.rod([0, 0, 0], [0, 0, 1], l.rod * .62, 0, L * .6, ALU, 14))), { rigid: -1 }); }
      } else if (l.k === 'volute') add(keep('volute' + key(l.r), () => volute(l)), { from: 0, to: 1, gap: 0 });
      else if (l.k === 'ram') { add(keep('ramA' + key(l.r, L), () => ramBody(l.r, L * .58)), { rigid: 1, damper: 1 }); add(keep('ramB' + key(l.r, L), () => ramRod(l.r, L * .6)), { rigid: -1, damper: 1 }); }
      else if (l.k === 'link') add(keep('link' + key(l.r, L), () => linkRod(l.r, L)), { rigid: 1 });
    }
    return { fixed, rest, u };
  }));
  const a = rig[0], drive = a[a.drive], teeth = g.teeth, p = g.pitch, count = Math.round(beltPath(tank, 0) && shoes(beltPath(tank, 0), a.drive, 10, 0, []) / p);
  const wheelOf = r => keep('wheel' + key(r), () => roadWheel(t, r, w)), free = a.drive === 'rear' ? 'front' : 'rear', hull = -w / 2 - .19, names = { sprocket: keep('sprocket', () => sprocket(drive.r, w, teeth)), idler: keep('idler', () => idler(t, a[free].r, w)), shoe: keep('shoe', () => shoe(t, p, w, g.link, g.horn)) };
  if (a.rollers.length) { names.roller = keep('roller', () => roller(t, a.rollers[0].r, w)); names.post = keep('post', () => made(M => { const r = a.rollers[0].r; M.rod([0, 0, 0], [0, 1, 0], r * .3, hull - .03, w * .36, MOUNT, 16); solid(M, { k: 'flange', p: [0, 0], r: Math.max(.055, r * .9), y: hull, m: MOUNT }, [0, 0]); })); }
  if (a.rollers.some(r => r.seat)) names.axle = keep('axle', () => made(M => solid(M, { k: 'pin', p: [0, 0], r: .024, w: .29, m: STEEL }, [0, 0])));
  names.final = keep('final', () => made(M => { const r = drive.r; M.lathe([0, 0, 0], [0, 1, 0], [[0, hull - .06], [r * .78, hull - .06], [r * .82, hull - .05], [r * .82, hull], [r * .6, hull + .045], [r * .36, hull + .06], [r * .3, -w * .4], [0, -w * .4]], MOUNT, 40); for (let j = 0; j < 12; ++j) { const q = j * PI / 6; M.hex([Math.cos(q) * r * .72, hull + .016, Math.sin(q) * r * .72], [0, 1, 0], .014, .016); } }));
  const link = a.link; if (link) {
    const { H, e0, I0 } = link, y = -w / 2 - .065; names.crank = keep('crank', () => made(M => { const q = ([x, z]) => [x - H[0], z - H[1]]; M.plate([[0, 0, .075], [...q(I0), .06]], .08, y, ARM); M.plate([[0, 0, .07], [...q(e0), .045]], .07, y, ARM); M.rod([0, y - .05, 0], [0, 1, 0], .05, -.12, .1, STEEL); M.rod([q(I0)[0], 0, q(I0)[1]], [0, 1, 0], .05, y, w * .35, STEEL); M.rod([q(e0)[0], y, q(e0)[1]], [0, 1, 0], .028, -.06, .12, STEEL); }));
    names.mount = keep('crankMount', () => made(M => solid(M, { k: 'flange', p: [0, 0], r: .12, y: hull, m: MOUNT }, [0, 0]))); const L = hyp(e0[0] - link.from[0], e0[1] - link.from[1]); names.rod = keep('tie', () => made(M => { M.rod([0, 0, 0], [0, 0, 1], .024, 0, L, STEEL, 16); M.rod([0, 0, 0], [0, 0, 1], .032, L * .36, L * .64, DAMP, 16); for (const z of [0, L]) M.rod([0, 0, z], [0, 1, 0], .046, -.022, .022, STEEL); }));
  } else if (a.crank) {
    const { H, I0 } = a.crank, y = hull + .09, q = [I0[0] - H[0], I0[1] - H[1]]; names.crank = keep('crank', () => made(M => { M.plate([[0, 0, .075], [...q, .06]], .07, y, ARM); M.rod([0, y, 0], [0, 1, 0], .05, -.12, .06, STEEL); M.rod([q[0], 0, q[1]], [0, 1, 0], .05, y, w * .3, STEEL); M.hex([0, y + .06, 0], [0, 1, 0], .034, .014); }));
    names.mount = keep('crankMount', () => made(M => solid(M, { k: 'flange', p: [0, 0], r: .12, y: hull, m: MOUNT }, [0, 0])));
  } else if (a.rail) {
    const { e } = a.rail; names.rail = keep('rail', () => made(M => { for (const s of [-1, 1]) M.plate([[-e[0] * .17 - e[1] * s * .085, -e[1] * .17 + e[0] * s * .085, .022], [e[0] * .17 - e[1] * s * .085, e[1] * .17 + e[0] * s * .085, .022]], .07, hull + .03, MOUNT); M.plate([[-e[0] * .17, -e[1] * .17, .1], [e[0] * .17, e[1] * .17, .1]], .03, hull - .01, MOUNT); }));
    names.stub = keep('stub', () => made(M => { M.plate([[-e[0] * .03, -e[1] * .03, .06], [e[0] * .03, e[1] * .03, .06]], .07, hull + .04, STEEL); M.rod([0, 0, 0], [0, 1, 0], .05, hull, w * .3, STEEL); }));
  } else names.stub = keep('stub', () => made(M => { const r = a[free].r; M.rod([0, 0, 0], [0, 1, 0], .05, hull, w * .3, STEEL); solid(M, { k: 'flange', p: [0, 0], r: r * .55, y: hull, m: MOUNT }, [0, 0]); M.plate([[0, 0, .07], [-Math.sign(a[free].x) * r * .9, .06, .09]], .07, hull + .05, MOUNT); }));
  names.pad = keep('pad', () => made(M => { M.lathe([0, 0, 0], [0, 0, -1], [[0, 0], [.25, 0], [.26, .01], [.26, .05], [0, .05]], MOUNT, 36); M.rod([0, 0, -.05], [0, 0, -1], .07, 0, 1.2, ALU, 20); M.lathe([0, 0, 0], [0, 0, -1], [[.262, .02], [.266, .02], [.266, .04], [.262, .04]], 6, 36); }));
  for (const s of tank.side) for (const q of s.wheels) wheelOf(q.r);
  return { meshes, units, names, wheelOf, count, teeth, pitch: p, spot: new Float32Array(count * 3), free, hull };
}

// every copy of every mesh for this moment, relative to the eye. batch(name, mirrored) returns {n, d}: 12 numbers a copy, three columns and a place
export function place(kit, tank, eye, show, batch) {
  const { R, X, cg } = tank, half = tank.gauge / 2, O = [X[0] - eye[0], X[1] - eye[1], X[2] - eye[2]], { names } = kit;
  const give = (name, s, c0, c1, c2, p) => { const b = batch(name, s < 0), k = b.n++ * 12; if (k + 12 > b.d.length) { const d = new Float32Array(b.d.length * 2); d.set(b.d); b.d = d; } const d = b.d; for (let i = 0; i < 3; ++i) { const r = R[i * 3], q = R[i * 3 + 1], z = R[i * 3 + 2]; d[k + i] = r * c0[0] + q * c0[1] + z * c0[2]; d[k + 3 + i] = r * c1[0] + q * c1[1] + z * c1[2]; d[k + 6 + i] = r * c2[0] + q * c2[1] + z * c2[2]; d[k + 9 + i] = O[i] + r * (p[0] - cg) + q * p[1] + z * p[2]; } };
  for (let sd = 0; sd < 2; ++sd) {
    const s = sd ? -1 : 1, rig = tank.rig[sd], S = tank.side[sd], flat = [0, s, 0], turn = (name, x, z, a) => { const c = Math.cos(a), q = Math.sin(a); give(name, s, [c, 0, q], flat, [-q, 0, c], [x, s * half, z]); };
    // from point a to point b of the side plane, y out from the middle of the track. len: length of the mesh's own z
    const along = (name, a, b, y, k = 0) => { let x = b[0] - a[0], z = b[1] - a[1]; const L = hyp(x, z) || 1; x /= L; z /= L; k ||= L; give(name, s, [z, 0, -x], flat, [x * k, 0, z * k], [a[0], s * (half + y), a[1]]); };
    for (const { fixed, rest, u } of kit.units[sd]) {
      u.F.forEach((f, b) => { if (fixed[b]) turn(fixed[b], u.x + f[0], f[1], f[2]); });
      for (const e of rest) {
        if (e.damper && !show.dampers) continue;
        if (e.k === 'leaf') {                                                    // bent: straight at the root, its tip where the other part holds it
          const { l } = e, f = u.F[l.b], o = u.bodies[l.b], ca = Math.cos(f[2]), sa = Math.sin(f[2]), p = u.at(u.F, l.end), dx = p[0] - f[0], dz = p[1] - f[1], tx = ca * dx + sa * dz + o[0], tz = -sa * dx + ca * dz + o[1] + l.R, span = Math.abs(tx - e.x0), root = l.from, pw = l.R ? 2 : 2.4, bend = d => root[1] + (tz - root[1]) * Math.pow(d / span, pw), at = (x, z) => { const a = x - o[0], b = z - o[1]; return [u.x + f[0] + ca * a - sa * b, f[1] + sa * a + ca * b]; };
          let q = at(root[0], root[1] + e.j * l.t); for (let k = 0; k <= LEAF; ++k) { const d = k ? e.end * k / LEAF : 0, slope = d ? pw * (tz - root[1]) / span * Math.pow(d / span, pw - 1) : 0, n = hyp(1, slope), off = e.j * l.t, r = at(e.x0 + e.d * (d - slope * off / n), bend(d) + off / n), [A, B] = e.d < 0 ? [r, q] : [q, r], x = B[0] - A[0], z = B[1] - A[1], g = hyp(x, z) || 1, h = l.t * .92 / g; give(e.mesh, s, [x * 1.02, 0, z * 1.02], [0, s * l.w, 0], [-z * h, 0, x * h], [A[0], s * (half + e.y), A[1]]); q = r; }
          continue;
        }
        let a = u.at(u.F, e.a), c = u.at(u.F, e.c); a = [a[0] + u.x, a[1]]; c = [c[0] + u.x, c[1]];
        if (e.rigid) { e.rigid > 0 ? along(e.mesh, a, c, e.y, 1) : along(e.mesh, c, a, e.y, 1); continue; }
        const L = hyp(c[0] - a[0], c[1] - a[1]), g = e.gap / L, m = t => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t], v = t => g + (1 - 2 * g) * t; along(e.mesh, m(v(e.from)), m(v(e.to)), e.y);
      }
    }
    const spin = -S.travel, ends = { front: rig.front, rear: rig.rear }, D = ends[rig.drive], I = ends[kit.free];
    turn(names.final, D.x, D.z, 0); for (const r of rig.rollers) turn(r.seat ? names.axle : names.post, r.x, r.z, 0);
    if (rig.link) { const K = rig.link, q = K.turn, c = Math.cos(q), z = Math.sin(q), e = [K.e0[0] - K.H[0], K.e0[1] - K.H[1]], E = [K.H[0] + c * e[0] - z * e[1], K.H[1] + z * e[0] + c * e[1]]; turn(names.crank, K.H[0], K.H[1], q); turn(names.mount, K.H[0], K.H[1], 0); along(names.rod, K.from, E, -rig.w / 2 + .025, 1); } else if (rig.crank) { const { H, turn: q } = rig.crank; turn(names.crank, H[0], H[1], q); turn(names.mount, H[0], H[1], 0); } else { if (rig.rail) turn(names.rail, rig.rail.I0[0], rig.rail.I0[1], 0); turn(names.stub, I.x, I.z, 0); }
    if (show.wheels) {
      for (const w of S.wheels) turn(kit.wheelOf(w.r), w.x, w.z, spin / (w.r + SHOE)); turn(names.idler, I.x, I.z, spin / (I.r + SHOE)); for (const r of rig.rollers) turn(names.roller, r.x, r.z, spin / (r.r + SHOE));
      turn(names.sprocket, D.x, D.z, (rig.drive === 'rear' ? PI : 0) + (spin - kit.pitch / 2) / (D.r + SHOE / 2));
    }
    if (show.track) { const path = beltPath(tank, sd); shoes(path, rig.drive, kit.count, S.travel / kit.pitch, kit.spot); const q = kit.spot; for (let i = 0; i < kit.count; ++i) turn(names.shoe, q[i * 3], q[i * 3 + 1], q[i * 3 + 2]); }
  }
}
