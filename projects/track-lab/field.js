// Ground. Five maps come from the terrain module of the Suspension Lab; the course for tracks is written here. Both give blocks in the same layout:
// 64 x 64 samples of height (base, rough: float32), slope (half x 4), masks (stone, road, height: bytes) and cavity (half x 2).
export const CELL = .125, T = 64, BLOCK = 98304, COURSE = 0, RIG = 5;
const wrap = (v, n) => v - n * Math.floor(v / n), smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer), half = v => { f32[0] = v; const b = u32[0], s = b >>> 16 & 0x8000, e = (b >>> 23 & 255) - 112; return e <= 0 ? s : e > 30 ? s | 0x7c00 : s | e << 10 | b >>> 13 & 1023; };

// ---------------------------------------------------------------- course: obstacles one after another every 128 m on the middle lane, and lanes of one kind to the sides
const log = (x, c, r, h) => { const d = Math.abs(x - c) / r; return d < 1 ? h * Math.sqrt(1 - d * d) : 0; }, step = (x, a, b, h) => x > a && x < b ? h : 0, ramp = (x, a, up, flat, h) => x < a || x > a + 2 * up + flat ? 0 : Math.min(1, (x - a) / up, (a + 2 * up + flat - x) / up) * h, rolling = (x, a, b, l, h) => x > a && x < b ? h * .5 * (1 - Math.cos((x - a) / l * 2 * Math.PI)) : 0;
const LANES = {
  0: (x, y) => log(x, 12, .3, .14) + log(x, 19, .45, .24) + (x > 26 && x < 38 ? log(wrap(x - 26 + (y > 0 ? 0 : 1.5), 3), 1, .45, .2) : 0) + rolling(x, 44, 56, 1.5, .11) + step(x, 62, 67, .3) - step(x, 75, 76.3, .6) + ramp(x, 83, 4.5, 3, 1.2) + rolling(x, 101, 119, 6, .5),
  1: x => log(wrap(x, 4), 2, .3, .16), '-1': (x, y) => log(wrap(x + (y > 0 ? 0 : 1.5), 3), 1.5, .45, .22), 2: x => rolling(x, 0, 128, 1.6, .12), '-2': x => step(wrap(x, 12), 5, 9, .35), 3: x => rolling(x, 0, 128, 8, .7), '-3': x => -step(wrap(x, 10), 5, 6.4, .7),
};
export function course(x, y) {
  y = wrap(y + 256, 512) - 256; const k = Math.round(y / 12), f = LANES[k]; if (!f || (k && wrap(x, 128) < 8)) return 0; const v = y - k * 12, e = smooth(4.2, 3.8, Math.abs(v)); return e ? f(wrap(x, 128), v) * e : 0;
}
function courseBlock(L, ti, tj) {
  const out = new ArrayBuffer(BLOCK), H = new Float32Array(out, 0, 8192), G = new Uint16Array(out, 32768, 16384), A = new Uint8Array(out, 65536, 16384), C = new Uint16Array(out, 81920, 8192), s = CELL * 2 ** L, n = T + 2, q = new Float32Array(n * n);
  for (let j = 0; j < n; ++j) for (let i = 0; i < n; ++i) { const x = (ti * T + i - 1) * s, y = (tj * T + j - 1) * s; if (!L) q[j * n + i] = course(x, y); else { let v = 0; for (let b = -1; b < 2; ++b) for (let a = -1; a < 2; ++a) v += course(x + a * s / 2, y + b * s / 2) * (a ? .25 : .5) * (b ? .25 : .5); q[j * n + i] = v; } }
  for (let j = 0; j < T; ++j) for (let i = 0; i < T; ++i) { const k = j * T + i, c = (j + 1) * n + i + 1, h = q[c]; H[k * 2 + 1] = h; G[k * 4 + 1] = 0; G[k * 4 + 2] = half((q[c + 1] - q[c - 1]) / (2 * s)); G[k * 4 + 3] = half((q[c + n] - q[c - n]) / (2 * s)); const b = Math.abs(h) > .004; A[k * 4] = b ? 150 : 0; A[k * 4 + 1] = b ? 60 : 255; A[k * 4 + 2] = Math.min(255, Math.max(0, h * 60 * 255)); A[k * 4 + 3] = 255; C[k * 2 + 1] = half(Math.min(0, h) * .3); }
  return out;
}
export const start = async code => { const none = () => 0, m = (await WebAssembly.instantiate(code, { wasi_snapshot_preview1: { fd_close: none, fd_seek: none, fd_write: none } })).exports; m._initialize(); return m; };
// one block of one map. The module must have been told which map with m.land
export function block(m, kind, L, i, j) { if (kind === COURSE) return courseBlock(L, i, j); m.surface(L, i, j); const p = m.tile_out(); return m.memory.buffer.slice(p, p + BLOCK); }

// heights for the physics: the finest blocks, made when somebody steps on them
export class Field {
  constructor(m, kind) { this.m = m; this.kind = kind; this.relief = this.rough = 1; this.tiles = new Map(); this.key = -1; this.last = null; }
  feed(i, j, out) { const k = wrap(j, 64) * 64 + wrap(i, 64); this.tiles.set(k, new Float32Array(out, 0, 8192)); if (this.tiles.size > 900) this.tiles.delete(this.tiles.keys().next().value); this.key = -1; }
  tile(k) { if (k === this.key) return this.last; let t = this.tiles.get(k); if (!t) { this.feed(k & 63, k >> 6, block(this.m, this.kind, 0, k & 63, k >> 6)); t = this.tiles.get(k); } this.key = k; return this.last = t; }
  h(i, j) { i &= 4095; j &= 4095; const t = this.tile((j >> 6) * 64 + (i >> 6)), q = ((j & 63) * 64 + (i & 63)) * 2; return this.relief * t[q] + this.rough * t[q + 1]; }
  at(x, y) { const u = x / CELL, v = y / CELL, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j; return (this.h(i, j) * (1 - a) + this.h(i + 1, j) * a) * (1 - b) + (this.h(i, j + 1) * (1 - a) + this.h(i + 1, j + 1) * a) * b; }
}

// where the automatic driver goes: along the road where there is one, straight on otherwise
export const route = (kind, x) => kind === 1 || kind === 2 || kind === 4 ? 26 * (Math.sin(x * .0122718) * .7 + (Math.sin(x * .0245437 + 1) - .841471) * .3) : 0;
export function pilot(tank, kind, speed) {
  const x = tank.X[0], y = tank.X[1], v = Math.abs(tank.speed), far = 5 + v * .9, e = Math.atan2(route(kind, x + far) - y, far) - tank.yaw; return tank.control({ target: speed, steer: Math.max(-1, Math.min(1, Math.atan2(Math.sin(e), Math.cos(e)) * 2.2)) });
}
