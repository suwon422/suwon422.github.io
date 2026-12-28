// The endless stream: bed, banks, stones, trees and undergrowth. Port of ForestWalk/Reach.cpp (Canopy) and StreamField.cpp.
// Runs in the worker (generation, water field) and on the main thread (walking).
export const SPAN = 1200;
const { sin, cos, abs, floor, max, min, exp, sqrt, atan2, tanh, trunc, PI } = Math;
const lerp = (a, b, t) => a + (b - a) * t;
export const step = (a, b, x) => { x = min(1, max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

const drift = X => 540 * sin(X / 1130) - 220 * sin(X / 557);
export const center = X => 69 * sin(X / 310) + 32 * sin(X / 146) + drift(X);
export const bank = X => center(X) - 209 + 45 * sin(X / 234) + 19 * cos(X / 83);
export const width = X => 587 + 126 * sin(X / 269) + 98 * cos(X / 481);
const currents = new Map();
export function current(I) { // where this reach breaks over a gravel bar
  let c = currents.get(I); if (c) return c;
  const R = new Rng(Math.imul(I, 73856093) + 617);
  c = { bar: I * 1200 + (I === 0 ? 430 : R.r(342, 855)), strength: I === 0 ? .94 : R.r(.13, 1), spread: R.r(120, 223) };
  if (currents.size > 200) currents.clear(); currents.set(I, c); return c;
}
const phase = (c, X, Y) => X - c.bar + 62 * sin(Y / 81) + 28 * cos(Y / 34);
const riff = (c, X, Y) => c.strength * step(0, 1, 1 - abs(phase(c, X, Y)) / c.spread);
export function height(X, Y, c = current(floor(X / SPAN))) {
  const Off = Y - center(X), Edge = bank(X), W = width(X), D = max(Y - Edge, Edge - W - Y);
  const Rough = .77 * sin(X / 11 + Y / 7) + 1.1 * cos(Y / 19 - X / 23) + .36 * sin(Y / 4 - X / 8);
  const k = step(-104, 90, D); let Land = 0, Bed = 0;
  if (k > 0) {
    const Rise = max(0, Off - 110, -Off - W - 310);
    Land = 46 + 12 * sin(X / 251) + 7 * cos(X / 122) + Rough + Rise * (.32 + .09 * sin(X / 480) + .08 * cos(Y / 201)) + step(45, 186, abs(Off)) * (13 * sin(Y / 58 + X / 71) + 8 * cos(X / 38) + 2 * Rough);
  }
  if (k < 1) Bed = -36 + 15 * riff(c, X, Y) + 7 * cos(Y / 63 + X / 139) + Rough + 9 * cos(X / 86);
  return Bed + (Land - Bed) * k;
}

// UE FRandomStream
const FB = new Float32Array(1), UB = new Uint32Array(FB.buffer);
export class Rng {
  constructor(s) { this.s = s | 0; }
  f() { this.s = (Math.imul(this.s, 196314165) + 907633515) | 0; UB[0] = 0x3F800000 | (this.s >>> 9); return FB[0] - 1; }
  r(a, b) { return a + (b - a) * this.f(); }
  i(a, b) { return a + min(b - a, floor(this.f() * (b - a + 1))); }
}
// quaternions, UE conventions (x,y,z,w)
export const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export function rotator(pitch, yaw, roll) {
  const k = PI / 360, sp = sin(pitch * k), cp = cos(pitch * k), sy = sin(yaw * k), cy = cos(yaw * k), sr = sin(roll * k), cr = cos(roll * k);
  return [cr * sp * sy - sr * cp * cy, -cr * sp * cy - sr * cp * sy, cr * cp * sy - sr * sp * cy, cr * cp * cy + sr * sp * sy];
}
const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };

// ------------------------------------------------ one reach of the stream (ATrailWalker::MakeReach)
const COVER = 2070; // grass
function rules(mesh, scale) { // -> material, cull distance, casts a shadow
  if (mesh.startsWith('SM_rock_moss')) return scale < .075 ? ['M_WetGranite', 1050, 0] : ['M_WetGranite', 5300, 1];
  if (mesh.startsWith('SM_Cedar')) return ['M_trunk_' + 'abc'[mesh.charCodeAt(8) - 48 >> 1], 0, 1];
  if (mesh.startsWith('SM_Hemlock')) return ['M_Hemlock', 7600, 1];
  if (mesh.startsWith('SM_Tuft')) return ['M_Meadow', COVER, 0];
  if (mesh.startsWith('SM_Sedge')) return ['M_Sedge', COVER, 0];
  if (mesh === 'SM_Part_012') return ['M_Shrub', 3100, 0];
  if (mesh.startsWith('SM_Part')) return ['M_Grass', COVER, 0];
  if (mesh.startsWith('SM_Frond')) return ['M_Foliar', 6200, 0];
  if (mesh.startsWith('SM_Twig')) return ['M_trunk_a', 6200, 0];
  if (mesh.startsWith('SM_Pole')) return ['M_Lichen', 9500, 0];
  return { SM_SmallLeaves: ['M_Leaves', 7600, 0], SM_pine_roots_0: ['M_pine_roots', 0, 1], SM_dead_tree_trunk_0: ['M_dead_tree_trunk', 0, 1] }[mesh] || ['M_dry_branches', 1260, 0];
}
export function plant(Index) {
  const X0 = Index * SPAN, cur = current(Index), { bar, strength } = cur, R = new Rng(Math.imul(Index, 2654435761) + 943);
  const H = (x, y) => height(x, y, cur), out = { index: Index, items: new Map(), ground: null, water: null, mask: null, blocks: [] };
  // C++ call arguments are evaluated right to left by MSVC: the angle is drawn first, then the scale, then the mesh
  const put = (mesh, x, y, z, s, yaw, roll = 0, far = 0) => {
    if (typeof s === 'number') s = [s, s, s]; const [mat, near, sh] = rules(mesh, s[0]), cull = far || near, k = mesh + '|' + mat + '|' + cull + '|' + sh;
    let a = out.items.get(k); if (!a) out.items.set(k, a = []); a.push([x, y, z, ...rotator(0, yaw, roll), ...s]);
  };
  const tuft = (x, y, z, s, a) => put('SM_Tuft' + abs(trunc(x + y)) % 7, x, y, z, s, a), grass = () => 'SM_Part_' + String(R.i(6, 10)).padStart(3, '0');
  const rock = (x, y, z, s) => { const a = R.r(0, 360); put('SM_rock_moss_set_01_' + R.i(0, 3), x, y, z, [s, .81 * s, .73 * s], a); };

  const Stones = [];
  for (let i = 0; i < 6; i++) {
    const X = X0 + R.r(160, 1040), Y = bank(X) - width(X) * R.r(.08, .94), S = R.r(.19, .86); rock(X, Y, -S * 24, S); Stones.push([X, Y, S * 60]);
    for (let j = 0; j < 5; j++) { const A = X + R.r(-87, 87), B = Y + R.r(-68, 68), s = R.r(.08, .31); rock(A, B, H(A, B) - 4, s); }
  }
  if (R.f() < .54) {
    const X = X0 + R.r(330, 870), Y = bank(X) - width(X) * .52, Az = R.r(-74, 74); put('SM_dead_tree_trunk_0', X, Y, 6, [1.24, .98, 1], Az);
    for (let j = -6; j <= 6; j++) Stones.push([X + j * 21 * cos(Az * PI / 180), Y + j * 21 * sin(Az * PI / 180), 13]);
  }
  if (strength > .4) {
    const Q = new Rng(Index * 17 + 681);
    for (let j = 0; j < 12; j++) {
      const Y = bank(bar) - width(bar) * (j + Q.f()) / 12, X = bar - 62 * sin(Y / 81) - 28 * cos(Y / 34) + Q.r(-44, 44), S = Q.r(.13, .41);
      put('SM_rock_moss_set_01_' + j % 4, X, Y, -S * 32 - 6, [S, S * .86, S * .78], Q.f() * 360); Stones.push([X, Y, S * 55]);
    }
  }
  out.ground = land(X0, H); out.water = surface(X0, H, cur, Stones); out.mask = barrier(X0, H, cur, Stones);

  const Trunks = [];
  for (let i = 0; i < 155; i++) {
    let X = X0 + R.r(78, 1122), Y = center(X) + R.r(-2950, 2440);
    if (i < 3) { X = X0 + 185 + i * 390 + R.r(-65, 65); Y = center(X) + (R.f() < .29 ? -119 : R.r(125, 213)); }
    else if (Y > bank(X) - width(X) - 89 && Y < center(X) + 225) continue;
    if (Trunks.some(v => (v[0] - X) ** 2 + (v[1] - Y) ** 2 < 44100)) continue; Trunks.push([X, Y]);
    const Z = H(X, Y), S = R.r(1.04, 2.49), T = R.r(.82, 1.61), A = R.r(0, 360), v = 2 * R.i(0, 2) + (i & 1);
    put('SM_Cedar' + v, X, Y, Z - 54 * T, [S, S, T], A); put('SM_Hemlock' + v, X, Y, Z - 54 * T, [S, S, T], A); out.blocks.push([X, Y, 13 * S]);
    if (abs(Y - center(X)) > 1600) continue;
    if (i < 3) put('SM_pine_roots_0', X, Y, Z - 12, [S * .26, S * .26, S * .19], A);
    for (let j = 0; j < 13; j++) { const B = X + R.r(-73, 73), C = Y + R.r(-69, 69), s = R.r(.04, .26); rock(B, C, H(B, C) - s * 27, s); }
  }
  for (let i = 0; i < 68; i++) {
    const X = X0 + R.r(0, 1200), Y = R.f() < .5 ? center(X) + R.r(245, 1540) : bank(X) - width(X) - R.r(50, 990), S = R.r(.43, 2.32) * (i % 5 === 0 ? .85 : .42), k = R.i(0, 3), A = R.r(0, 360);
    put('SM_rock_moss_set_01_' + k, X, Y, H(X, Y) - S * 26, [S, S * (.54 + .31 * sin(A)), S * (.59 + .27 * cos(A))], A);
  }
  for (let i = 0; i < 238; i++) {
    const X = X0 + R.r(0, 1200); let Y = R.f() < .5 ? bank(X) + R.r(-73, 125) : center(X) + R.r(51, 509); if (i % 4 === 0) Y = bank(X) - width(X) + R.r(-308, 47);
    const S = R.r(.52, 1.29);
    for (let j = 0; j < 11; j++) {
      const B = X + R.r(-66, 66), C = Y + R.r(-44, 44), Z = H(B, C); if (Z < -6 || abs(C - center(B)) < 43 + 18 * sin(B / 76)) continue;
      if (i % 6 === 0 || i % 11 === 0) { const s = R.r(.018, .24); rock(B, C, Z - s * 25, s); }
      else { const key = j % 4 ? 'SM_Sedge' + R.i(0, 5) : grass(), a = R.r(0, 360), s = S * R.r(.52, 1.13); put(key, B, C, Z - 2.4, s, a); }
    }
  }
  for (let j = 0; j < 302; j++) { const X = X0 + R.r(0, 1200), Y = center(X) + R.r(-210, 183), S = R.r(.012, .054); if (abs(Y - center(X)) > 44 || j % 3 === 0) rock(X, Y, H(X, Y) - S * 22, S); }
  for (let i = 0; i < 13 && Trunks.length; i++) { // the original draws fallen leaves here and then drops them; keep the random sequence
    const T = Trunks[R.i(0, min(6, Trunks.length - 1))], X = T[0] + R.r(-115, 115), Y = T[1] + R.r(-70, 70), n = R.i(12, 92);
    for (let j = 0; j < n; j++) { const B = X + R.r(-63, 63), C = Y + R.r(-38, 38); if (H(B, C) < 8 || abs(C - center(B)) < 32) continue; R.f(); R.f(); R.f(); }
  }
  for (let i = 0; i < 225; i++) {
    const X = X0 + R.r(0, 1200), D = R.r(320, 5350), Y = i % 2 ? center(X) + D : bank(X) - width(X) - D, Z = H(X, Y), S = R.r(.65, 1.64), A = R.r(0, 360); if (i % 3 && D < 820) continue;
    put('SM_Pole53_0' + i % 5, X, Y, Z - 68, [S, S, S * 1.24], A);
    for (let j = 0; j < 3; j++) {
      const r = R.r(1.92, 3.12) * S, dx = R.r(-74, 74), dy = R.r(-74, 74), tilt = sin(A + j * 13.6), top = Z + S * (288 + j * 176 + 117 * tilt), s = [r * .67, r * .72, r * (1.12 + .24 * tilt)];
      if (D < 1580) for (const p of ['SM_FrondTip', 'SM_TwigTip']) put(p + (i + j) % 3, X, Y, top, s, A + j * 119); else put('SM_SmallLeaves', X + dx, Y + dy, top, s, A + j * 119);
    }
  }
  for (let i = 0; i < 262; i++) {
    const X = X0 + R.r(0, 1200), Y = i % 2 ? center(X) + R.r(187, 2030) : bank(X) - width(X) - R.r(68, 1670), S = R.r(.92, 2.15);
    for (let j = 0; j < 9; j++) {
      const A = X + R.r(-104, 104), B = Y + R.r(-73, 73), Z = H(A, B), s = S * R.r(.54, 1.16), key = i % 5 === 0 ? '' : j % 3 ? grass() : 'SM_Sedge' + i % 6, a = R.r(0, 360);
      if (key) put(key, A, B, Z - 4, s, a); else tuft(A, B, Z - 4, s, a);
    }
    if (i % 3 === 0) for (let j = 0; j < 3; j++) { const B = X + R.r(-60, 60), C = Y + R.r(-66, 66), a = R.r(0, 360), s = S * R.r(.78, 1.48), Z = H(B, C) - 4; if (i % 4) tuft(B, C, Z, s, a); else put('SM_Part_012', B, C, Z, s, a); }
  }
  for (let i = 0; i < 54; i++) {
    const X = X0 + R.r(0, 1200), Y = i % 2 ? center(X) + R.r(290, 1740) : bank(X) - width(X) - R.r(235, 1270), A = R.r(0, 360), S = R.r(.38, 1.12);
    if (i % 5 === 0) for (let n = 0; n < 4; n++) { const B = X + n * 39 * cos(A), C = Y + n * 39 * sin(A), h = S * (1.2 - .24 * n); put('SM_rock_moss_set_01_' + (n + i) % 4, B, C, H(B, C) - h * 18, [h * .81, h * .58, h * (.74 + .24 * cos(i))], A + n * 21); }
    else if (i % 3 === 0) put('SM_dry_branches_medium_01_' + i % 2, X, Y, H(X, Y) - 1, S * 1.4, A);
    const n = R.i(8, 29);
    for (let j = 0; j < n; j++) {
      const D = R.r(16, 161), T = R.r(0, 6.28), B = X + D * cos(T), C = Y + D * sin(T) * .69, Z = H(B, C); if (Z < 25 || abs(C - center(B)) < 136) continue;
      if (j % 4 === 0) { const h = R.r(.037, .32) * S; rock(B, C, Z - 24 * h, h); } else { const a = R.r(0, 360); tuft(B, C, Z - 2, R.r(.84, 2.28) * (1.32 - D * .004), a); }
    }
  }
  for (let i = 0; i < 360; i++) { // clustered ground cover, with a broken margin along both banks
    const X = X0 + R.r(0, 1200), Y = i % 3 ? center(X) + R.r(119, 1640) : bank(X) - width(X) - R.r(80, 1130), style = R.i(0, 6), S = R.r(.82, 1.64), n = R.i(6, 21);
    for (let j = 0; j < n; j++) {
      const B = X + R.r(-116, 116), C = Y + R.r(-84, 84), Z = H(B, C); if (Z < 13 || (C > bank(B) - width(B) && C < center(B) + 79 + 19 * sin(B / 53))) continue;
      const a = R.r(0, 360), s = S * R.r(.63, 1.38); put('SM_Tuft' + (j % 4 ? style : R.i(0, 6)), B, C, Z - 1, s, a);
    }
    if (i % 7 === 0 && H(X, Y) > 19 && abs(Y - center(X)) > 240) for (let j = 0; j < 5; j++) { const B = X + R.r(-48, 48), C = Y + R.r(-53, 53), a = R.r(0, 360); put('SM_Part_012', B, C, H(B, C) - 7, R.r(.95, 2.24), a); }
  }
  const trailZ = (X, Y) => { // height of the drawn triangle, so small props sit on the rendered path
    const B = 15 * floor(X / 15), U = (X - B) / 15, L = drift(B), Rr = drift(B + 15), Row = (Y - lerp(L, Rr, U)) / 15, V = Row - floor(Row), C = 15 * floor(Row), h0 = H(B, L + C), h1 = H(B + 15, Rr + C + 15);
    return V > U ? (1 - V) * h0 + (V - U) * H(B, L + C + 15) + U * h1 : (1 - U) * h0 + (U - V) * H(B + 15, Rr + C) + V * h1;
  };
  for (let i = 0; i < 142; i++) {
    const X = X0 + R.r(0, 1200), Y = center(X) + R.r(-153, 157), A = R.r(0, 360), n = R.i(5, 29);
    for (let j = 0; j < n; j++) {
      const B = X + R.r(-49, 49), C = Y + R.r(-26, 26), Z = trailZ(B, C); if (Z < 19) continue; const E = step(24, 110, abs(C - center(B)));
      if (j === 0 || (j % 8 === 0 && E > .55)) {
        const S = R.r(.14, .34) * (.85 + .47 * E), Az = A + j * 47, r = Az * PI / 180, dx = -sin(r) * 31 * S, dy = cos(r) * 31 * S;
        put('SM_dry_branches_medium_01_' + i % 3, B, C, Z + .28, [S, S, S * .81], Az, -atan2(trailZ(B + dx, C + dy) - trailZ(B - dx, C - dy), 62 * S) * 180 / PI);
      } else { const S = R.r(.008, .046) * (.74 + .87 * E); rock(B, C, Z - S * 12, S); }
    }
  }
  // not in the original: bushes and big tufts on the slopes past its undergrowth, few and cheap, seen from afar. Own random sequence.
  // Cull 107600 = only drawn between about 20 m and 76 m (see CULL): stands in for the grass that has ended by then.
  const F = new Rng(Math.imul(Index, 40503) + 5171);
  for (let i = 0; i < 230; i++) {
    const near = i < 110, X = X0 + F.r(0, 1200), D = near ? F.r(0, 1300) : 1250 + 3900 * F.f() ** 1.3, Y = i % 2 ? center(X) + D + (near ? 210 : 0) : bank(X) - width(X) - D - (near ? 60 : -250), cull = near ? 107600 : 7601, kind = i % 5, S = F.r(.8, 1.35);
    for (let j = 0; j < 4; j++) {
      const B = X + F.r(-170, 170), C = Y + F.r(-150, 150), a = F.r(0, 360), s = S * F.r(.7, 1.3), Z = H(B, C); if (Z < 20 || abs(C - center(B)) < 150) continue;
      if (kind < 2) put('SM_SmallLeaves', B, C, Z + 18 * s, [s, s, s * .9], a, 0, cull); else if (kind === 2) put('SM_Part_012', B, C, Z - 7, s * 1.9, a, 0, cull); else put('SM_Tuft' + F.i(0, 6), B, C, Z - 3, s * 2, a, 0, cull);
    }
  }
  return finish(out);
}

function land(X0, H) {
  const rows = []; for (let y = -6480; y < -1500; y += 60) rows.push(y); for (let y = -1500; y <= 480; y += 15) rows.push(y); for (let y = 540; y <= 6000; y += 60) rows.push(y);
  const L = rows.length, m = mesh('M_RainTrail', 81 * L);
  for (let i = 0; i <= 80; i++) {
    const X = X0 + i * 15, o = drift(X), c = center(X);
    for (let j = 0; j < L; j++) {
      const Y = rows[j] + o, D = abs(Y - c), dx = (H(X + 4, Y) - H(X - 4, Y)) / 8, dy = (H(X, Y + 4) - H(X, Y - 4)) / 8;
      const k = m.v(X, Y, H(X, Y), norm([-dx, -dy, 1]), norm([1, 0, dx]), 0, 0, [step(34, 164, D + 17 * sin(X / 53 + Y / 43)), .56 * step(105, 290, D), .55 + .21 * sin(X / 82 + Y / 48), 1]);
      if (i && j) m.f(k - L - 1, k - L, k, k - L - 1, k, k - 1);
    }
  }
  return m.done();
}
function surface(X0, H, cur, Stones) { // colour: side flow, depth, wake
  const L = 160, m = mesh('water', 121 * L);
  for (let i = 0; i <= 120; i++) {
    const I = i * 10, X = X0 + I, o = drift(X), rim = step(0, 95, min(I, 1200 - I)), bend = .58 * (bank(X + 10) - bank(X - 10)) / 20;
    for (let j = 0; j < L; j++) {
      const row = j * 10 - 1500, Y = row + o, h = H(X, Y), calm = .19 * cos(X / 234) + .09 * sin(Y / 93); let Side = calm, Wake = 0;
      for (const S of Stones) {
        const A = X - S[0], B = Y - S[1], q = A * A + B * B; if (q > 57600) continue;
        const F = S[2] * S[2] / max(q, S[2] * S[2]); Side += 2 * A * B * F / max(q, 1);
        const Curl = (abs(B + 5 * sin(A / 21)) - .81 * S[2] + .11 * A) / 12, Bow = (sqrt(q) - S[2]) / 12; Wake = max(Wake, .88 * exp(-Bow * Bow), A < 0 ? exp(A / 98 - Curl * Curl) : 0);
      }
      Wake *= rim; Side = lerp(calm, Side, rim); const V = riff(cur, X, Y), p = phase(cur, X, Y), Crest = sin(.097 * p + .59 * sin(Y * .115)) + .48 * cos(p * .156 + Y * .13);
      const Z = Wake * (1.47 + .97 * sin(X / 8 + Y / 29)) + .24 * cos(X / 26 + Y / 33) + V * (4.4 * Crest + 5.8 * tanh(p / 38)) + Wake * 1.8;
      Wake = min(1, Wake + V * (.51 + .22 * Crest)); Side -= bend; const c = x => min(1, max(0, x));
      const k = m.v(X, Y, Z, [0, 0, 1], [1, 0, 0], (I / 15 + .5) / 81, ((row + 1500) / 15 + .5) / 107, [c(.5 + .49 * Side), c(-h / 61), c(Wake), 1]);
      if (i && j) m.f(k - L - 1, k - L, k, k - L - 1, k, k - 1);
    }
  }
  return m.done();
}

// ------------------------------------------------ water field: advection and pressure projection on a river-aligned grid, 50 ms steps
const W = 81, V = 107, N = W * V;
function barrier(X0, H, cur, Stones) { // -1 = dry or stone, else how strongly the water breaks
  const M = new Float32Array(N);
  for (let u = 0; u < W; u++) for (let v = 0; v < V; v++) {
    const X = X0 + u * 15, Y = v * 15 - 1500 + drift(X), k = v * W + u; if (H(X, Y) > 0) { M[k] = -1; continue; } M[k] = riff(cur, X, Y) * .65;
    for (const S of Stones) { const gap = Math.hypot(X - S[0], Y - S[1]) - S[2] * .78; if (gap < 0) { M[k] = -1; break; } M[k] = max(M[k], 1 - gap / 31); }
  }
  return M;
}
export class Field {
  constructor(mask) { this.M = mask; this.s = [0, 1].map(() => [new Float32Array(N).fill(-.42), new Float32Array(N), new Float32Array(N)]); this.P = new Float32Array(N); this.D = new Float32Array(N); }
  step(time) {
    const { M, P, D } = this, [[ax, ay, az], [bx, by, bz]] = this.s, out = new Uint8Array(N * 4);
    for (let y = 1; y < V - 1; y++) for (let x = 1; x < W - 1; x++) {
      const k = y * W + x; if (M[k] < 0) { bx[k] = by[k] = bz[k] = 0; continue; }
      const X = min(W - 1.001, max(0, x - ax[k])), Y = min(V - 1.001, max(0, y - ay[k])), i = X | 0, j = Y | 0, u = X - i, v = Y - j, a = j * W + i, w0 = (1 - u) * (1 - v), w1 = u * (1 - v), w2 = (1 - u) * v, w3 = u * v;
      const fx = ax[a] * w0 + ax[a + 1] * w1 + ax[a + W] * w2 + ax[a + W + 1] * w3, fy = ay[a] * w0 + ay[a + 1] * w1 + ay[a + W] * w2 + ay[a + W + 1] * w3;
      bx[k] = fx + .12 * (-.45 - .29 * M[k] - fx); by[k] = .976 * fy + .017 * M[k] * sin(.54 * x + .7 * y + time * 4); bz[k] = .943 * (az[a] * w0 + az[a + 1] * w1 + az[a + W] * w2 + az[a + W + 1] * w3);
    }
    for (let y = 1; y < V - 1; y++) { const a = y * W, b = a + W - 1; bx[a] = bx[a + 1]; by[a] = by[a + 1]; bz[a] = bz[a + 1]; bx[b] = -.45; by[b] = bz[b] = 0; }
    for (let k = W; k < N - W; k++) D[k] = .5 * (bx[k + 1] - bx[k - 1] + by[k + W] - by[k - W]);
    for (let n = 0; n < 6; n++) for (let y = 1; y < V - 1; y++) for (let x = 1; x < W - 1; x++) {
      const k = y * W + x; if (M[k] < 0) continue; const c = P[k];
      P[k] = min(2, max(-2, .25 * ((M[k - 1] < 0 ? c : P[k - 1]) + (M[k + 1] < 0 ? c : P[k + 1]) + (M[k - W] < 0 ? c : P[k - W]) + (M[k + W] < 0 ? c : P[k + W]) - D[k])));
    }
    for (let k = 0; k < N; k++) {
      const x = k % W; out[k * 4] = out[k * 4 + 1] = 128; if (k < W || k >= N - W || !x || x === W - 1 || M[k] < 0) continue;
      const c = P[k], p = j => M[j] < 0 ? c : P[j]; let vx = min(.4, max(-1.15, bx[k] - .5 * (p(k + 1) - p(k - 1)))), vy = min(.73, max(-.73, by[k] - .5 * (p(k + W) - p(k - W))));
      if (M[k + (vx > 0 ? 1 : -1)] < 0) vx = 0; if (M[k + (vy > 0 ? W : -W)] < 0) vy = 0;
      const vz = min(1, bz[k] + max(0, M[k] - .34) * (.28 + .2 * sin(time * 6 + k * .83)) + max(0, -D[k] - .048) * 2.4), B = min(1, min(x, W - 1 - x) / 5);
      bx[k] = vx; by[k] = vy; bz[k] = vz; out[k * 4] = 128 - (vx + .45) * 137 * B; out[k * 4 + 1] = 128 + vy * 165 * B; out[k * 4 + 2] = vz * 255 * B;
    }
    this.s.reverse(); return out;
  }
}

// ------------------------------------------------ packing
const oct = n => { const l = abs(n[0]) + abs(n[1]) + abs(n[2]) || 1; let x = n[0] / l, y = n[1] / l; if (n[2] < 0) { const a = (1 - abs(y)) * (x < 0 ? -1 : 1), b = (1 - abs(x)) * (y < 0 ? -1 : 1); x = a; y = b; } return [Math.round(x * 127), Math.round(y * 127)]; };
function mesh(mat, cap, cull = 0) {
  const P = new Float32Array(cap * 3), U = new Float32Array(cap * 2), A = new Int8Array(cap * 4), C = new Uint8Array(cap * 4), F = []; let n = 0;
  return {
    v(x, y, z, nn, t, u, v, c) { P.set([x, y, z], n * 3); U.set([u, v], n * 2); A.set([...oct(nn), ...oct(t)], n * 4); for (let k = 0; k < 4; k++) C[n * 4 + k] = c[k] * 255 + .5; return n++; },
    f(...a) { for (const i of a) F.push(i); },
    done() {
      const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], ul = [1e9, 1e9], uh = [-1e9, -1e9];
      for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { const v = P[i * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; } for (let k = 0; k < 2; k++) { const v = U[i * 2 + k]; if (v < ul[k]) ul[k] = v; if (v > uh[k]) uh[k] = v; } }
      const ps = hi.map((h, k) => max(h - lo[k], 1e-3)), us = uh.map((h, k) => max(h - ul[k], 1e-5)), b = new ArrayBuffer(n * 20), u16 = new Uint16Array(b), i8 = new Int8Array(b), u8 = new Uint8Array(b);
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) u16[i * 10 + k] = Math.round((P[i * 3 + k] - lo[k]) / ps[k] * 65535); u16[i * 10 + 3] = 65535;
        for (let k = 0; k < 4; k++) { i8[i * 20 + 8 + k] = A[i * 4 + k]; u8[i * 20 + 16 + k] = C[i * 4 + k]; }
        for (let k = 0; k < 2; k++) u16[i * 10 + 6 + k] = Math.round((U[i * 2 + k] - ul[k]) / us[k] * 65535);
      }
      return { mat, cull, n, lo, ps, ul, us, vb: b, ib: Uint32Array.from(F).buffer };
    },
  };
}
function finish(o) { // Map -> [key, Float32Array(12 per instance)]
  let seed = (o.index * 7919) | 0; const r = new Rng(seed);
  o.items = [...o.items].map(([k, l]) => { const a = new Float32Array(l.length * 12); l.forEach((t, i) => { a.set(t, i * 12); a[i * 12 + 10] = r.f(); a[i * 12 + 11] = 1; }); return [k, a]; });
  return o;
}
