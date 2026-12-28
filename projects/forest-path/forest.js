// Trail shape, terrain and section scattering. Port of ForestWalk/Range.cpp + Stream.cpp (seed 731).
// Runs in the worker (generation) and on the main thread (walking).
export const SEED = 731, SEAM = 16794, SPAN = 1200, REAR = -3200;
const { sin, cos, abs, floor, max, min, exp, PI } = Math;
export const ease = x => { x = min(1, max(0, x)); return x * x * (3 - 2 * x); };
const clamp = (x, a, b) => min(b, max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
const PH = SEED * .073;

export function center(X) {
  if (X < REAR) return 60 * sin(X / 260) + 330 * (1 - cos((X - REAR) / 945));
  if (X <= 1550) return 60 * sin(X / 260) - .13 * max(0, X - 700);
  const T = X - 1550;
  return C0 + 310 * (sin(T / 930 + PH) - sin(PH)) + 115 * (sin(T / 463 + PH * .7) - sin(PH * .7));
}
const C0 = 60 * sin(1550 / 260) - .13 * 850;

export function height(X, Y) {
  const T = X - 1550, D = abs(Y - center(X));
  const Edge = ease((D - 73 - 12 * sin(.017 * X) - 6 * sin(Y * .05)) / 165);
  const Bank = 104 + 67 * sin(.004 * X + .006 * Y) + 28 * cos(.013 * Y - .009 * X) + .032 * D + 13 * sin(.036 * X + .018 * Y);
  const fine = .68 * sin(.263 * X + .172 * Y) * cos(.31 * Y) + .48 * sin(.4 * Y - .127 * X) + .38 * sin(.516 * X + .11 * Y);
  if (X <= REAR) {
    const Blend = ease((REAR - X) / 650);
    const Rim = ease((D - 74 + 6 * sin(X * .029) + 3 * cos(Y * .07)) / 172);
    const Side = 43 + 27 * sin(.008 * X + .012 * Y) + 19 * cos(.019 * X - .004 * Y);
    const Small = sin(X * .056) * cos(Y * .046) * 5 + sin(X * .14 + Y * .088) * 1.5;
    const Bed = Rim * Side + Small * (.15 + Rim) + .028 * REAR;
    const Rolling = .028 * REAR + 51 * sin((X - REAR) / 630) + 23 * sin((X - REAR) / 318) + Edge * Bank;
    return lerp(Bed, Rolling, Blend) + fine;
  }
  const Base = 163 + .024 * min(T, SEAM - 1550) + 51 * sin(T / 630 + PH) + 23 * sin(T / 318);
  return Base + Edge * Bank + (.9 + 3 * Edge) * sin(.056 * X) * cos(.046 * Y) + fine;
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
export const qrot = (q, v) => { const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; };
export function rotator(pitch, yaw, roll) {
  const k = PI / 360, sp = sin(pitch * k), cp = cos(pitch * k), sy = sin(yaw * k), cy = cos(yaw * k), sr = sin(roll * k), cr = cos(roll * k);
  return [cr * sp * sy - sr * cp * cy, -cr * sp * cy - sr * cp * sy, cr * cp * sy - sr * sp * cy, cr * cp * cy + sr * sp * sy];
}
export function between(n) { // FQuat::FindBetweenNormals(Up, n)
  const w = 1 + n[2]; if (w < 1e-6) return [1, 0, 0, 0];
  const q = [-n[1], n[0], 0, w], l = Math.hypot(...q); return q.map(x => x / l);
}
const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };

export class Ground {
  constructor(geo, buf) { let o = 0; this.g = geo.grids.map(g => { const z = new Float32Array(buf, o, g.nx * g.nd); o += z.byteLength; return { ...g, z }; }); }
  sample(g, X, D) {
    const fx = (X - g.x0) / g.dx, fd = (D - g.d0) / g.dd;
    const i = clamp(floor(fx), 0, g.nx - 2), j = clamp(floor(fd), 0, g.nd - 2), u = clamp(fx - i, 0, 1), v = clamp(fd - j, 0, 1), k = i * g.nd + j;
    return (g.z[k] * (1 - v) + g.z[k + 1] * v) * (1 - u) + (g.z[k + g.nd] * (1 - v) + g.z[k + g.nd + 1] * v) * u;
  }
  // which: 1 = everything the scatter trace hits, 2 = what the walker stands on
  at(X, Y, which = 1) {
    if (X <= REAR || X >= SEAM) return height(X, Y);
    const D = Y - center(X), g = this.g[which];
    if (X > g.x0 && X < g.x1 - g.dx && D > g.d0 && D < g.d1 - g.dd) return this.sample(g, X, D);
    return abs(D) < 4190 ? this.sample(this.g[0], min(X, SEAM - 4), D) : height(X, Y); // the mesh ends at SEAM: the raster column beyond it is empty
  }
}

// ------------------------------------------------ section planting (ATrailWalker::Plant)
export function plant(Index, geo, ground) {
  const Start = SEAM + SPAN * Index, rearTile = Index < -14, scatter = rearTile ? Start : max(Start, 1560);
  const R = new Rng(SEED + Index * 739), G = (x, y) => ground.at(x, y);
  const out = { index: Index, items: new Map(), meshes: [], lights: [], flight: null, trees: 0 };
  // item key: mesh|material|cull|shadow
  const add = (mesh, mat, cull, sh, list) => { if (!list.length) return; const k = mesh + '|' + mat + '|' + cull + '|' + (sh ? 1 : 0); const a = out.items.get(k); if (a) for (const t of list) a.push(t); else out.items.set(k, list); };

  if (Index >= 0 || (rearTile && Start < REAR)) {
    const off = [];
    for (const s of [-1, 1]) {
      for (let d = 0; d <= 372; d += 4) if (d || s === 1) off.push(s * d);
      for (let d = 376; d < 880; d += 14) off.push(s * d);
      for (let d = 880; d < 4100; d += 54) off.push(s * d);
    }
    off.sort((a, b) => a - b);
    const EndX = rearTile ? min(Start + SPAN, REAR) : Start + SPAN, rows = Math.ceil((EndX - Start) / 20), L = off.length;
    const m = mesh('M_LoamMoss', (rows + 1) * L);
    for (let i = 0; i <= rows; i++) {
      const X = min(EndX, Start + i * 20), c = center(X), hc = height(X, c);
      for (let j = 0; j < L; j++) {
        const o = off[j], Y = c * (rearTile ? ease((REAR - X) / 400) : 1) + o, Z = height(X, Y);
        const dzx = height(X + 4, Y) - height(X - 4, Y), dzy = height(X, Y + 4) - height(X, Y - 4);
        const E = ease((abs(o) - 72) / 60), Mix = .28 * sin(X * .051 + Y * .082) + .25 * cos(.023 * X - .033 * Y);
        const k = m.v(X, Y, Z, norm([-8 * dzx, -8 * dzy, 64]), norm([8, 0, dzx]), X / 93 + .045 * sin(Y * .015), (Y - .74 * (Z - hc) * (o < 0 ? 1 : -1)) / 93, [clamp(.26 + Mix + .38 * E, 0, 1), clamp((.37 + Mix) * E, 0, 1), clamp(.8 - .24 * E, 0, 1), 1]);
        if (i && j) m.f(k - L - 1, k, k - 1, k - L - 1, k - L, k);
      }
    }
    out.meshes.push(m.done());
  }

  const SR = new Rng(SEED + Index * 137); let First = 0, Rise = 25;
  const Steps = SR.i(5, 8), Run = Steps * 59;
  for (let X = Start + 180; X < Start + SPAN - Run - 160; X += 45) {
    if (X < 2360 && !rearTile) continue;
    const gain = G(X + Run, center(X + Run)) - G(X, center(X));
    if (gain > Rise) { First = X; Rise = gain; }
  }
  const BaseZ = G(First, center(First)), Lift = clamp(Rise / Steps + 2, 8, 14);
  const fl = First ? { First, Run, Steps, BaseZ, Lift } : null;
  const Deck = (X, Y, soil) => deck(fl, X, Y, soil);
  if (First) {
    out.flight = { ...fl, Rise };
    const m = mesh('M_LoamMoss', (Steps * 10 + 32) * 45);
    for (let k = -4; k <= Steps * 10 + 27; k++) {
      const X = First + k * 5.9;
      for (let j = -22; j <= 22; j++) {
        const Y = center(X) + j * 6, H = Deck(X, Y, G(X, Y));
        const I = m.v(X, Y, H - .85, [0, 0, 1], [1, 0, 0], X / 94, Y / 94, [.55, .08, k % 10 === 0 ? .35 : .77, 1]);
        if (k > -4 && j > -22) m.f(I - 46, I, I - 1, I - 46, I - 45, I);
      }
    }
    out.meshes.push(m.done());
    for (let k = 0; k < Steps; k++) {
      const M = geo.logs[(k + abs(Index)) % geo.logs.length], X = First + k * 59, Y = center(X);
      // MSVC evaluates constructor arguments right to left
      const pz = BaseZ + Lift * (k + 1) - SR.r(5, 9), py = Y + SR.r(-11, 11), yaw = SR.r(-7, 7), sz = SR.r(1.26, 1.51), sy = SR.r(.85, 1.07), sc = SR.r(.86, 1.05);
      add(M.name, M.mat, 0, true, [[X - 3, py, pz, ...qmul(rotator(0, yaw, 0), M.T.slice(3, 7)), M.T[7] * sc, M.T[8] * sy * sc, M.T[9] * sz * sc]]);
    }
  }

  const leaves = geo.groups.find(g => g.h && g.name === 'SM_SmallLeaves');
  {
    const B = new Rng(SEED + Index * 517), S = [];
    for (const side of [-1, 1]) for (let k = 0; k < 12; k++) {
      const X = Start + (k + B.f()) * 100, Y = center(X) + side * B.r(410, 1050), Z = G(X, Y);
      for (let j = 0; j < 8; j++) {
        const z = Z + B.r(-8, 155), y = Y + B.r(-85, 85), x = X + B.r(-90, 90);
        const s = B.r(.85, 1.65), yaw = B.r(0, 360), pit = B.r(-36, 36);
        S.push([x, y, z, ...rotator(pit, yaw, 0), s, s, s]);
      }
    }
    add(leaves.name, leaves.mat, 3650, false, S);
  }
  { // between dead litter and fresh green: moss, sorrel, turning fern and grass on the verge (ForestWalk -Midlayer)
    const M = new Rng(SEED + Index * 3301), patch = (X, Y) => .5 + .27 * sin(.021 * X + .013 * Y) + .23 * sin(.017 * Y - .031 * X + 1.7) * cos(.043 * Y);
    const tries = [48, 53, 53, 210], part = 'SM_Part_01';
    for (let J = 0; J < 11; J++) {
      const kind = J < 3 ? 0 : J < 7 ? 1 : J < 9 ? 2 : 3, L = [];
      const spot = (X, D, up, size, tilt) => {
        const Y = center(X) + D; if (First && X > First - 30 && X < First + Run + 20 && abs(D) < 84) return;
        const N = norm([G(X - 6, Y) - G(X + 6, Y), G(X, Y - 6) - G(X, Y + 6), 12]); if (N[2] < .55) return;
        const b = between(N), t = [b[0] * tilt, b[1] * tilt, b[2] * tilt, 1 + (b[3] - 1) * tilt], l = Math.hypot(...t);
        L.push([X, Y, Deck(X, Y, G(X, Y)) + up, ...qmul(t.map(v => v / l), rotator(0, M.r(-180, 180), 0)), size, size, size * M.r(.85, 1.2)]);
      };
      for (let k = 0; k < tries[kind]; k++) {
        const X = M.r(Start, Start + SPAN), side = M.i(0, 1) ? 1 : -1, U = M.f();
        if (kind === 0) {
          const D = 62 + U * U * 205, rich = patch(X, center(X) + side * D); if (M.f() > .25 + rich) continue;
          for (let j = 3 + floor(7 * rich); j > 0; j--) spot(X + M.r(-24, 24), side * max(56, D + M.r(-20, 20)), -.6, M.r(.7, 1.35), .8);
        } else if (kind === 1) {
          const D = 48 + U * 190; if (M.f() > .2 + patch(X, center(X) + side * D)) continue;
          const W = M.r(9, 30);
          for (let j = floor(W * M.r(1.7, 2.6)); j > 0; j--) { const A = M.r(0, 6.283), q = W * Math.sqrt(M.f()); spot(X + cos(A) * q * 1.3, side * D + sin(A) * q, -.35, M.r(1.3, 2.6), 1); }
        } else if (kind === 2) { const D = 84 + U * U * 330; spot(X, side * D, -3, M.r(.16, .36) * (D > 150 ? 1.35 : 1), .45); }
        else for (let j = M.i(2, 6); j > 0; j--) spot(X + M.r(-22, 22), side * max(56, 58 + U * 165 + M.r(-16, 16)), -1.5, M.r(.26, .62), .6);
      }
      if (kind === 0) add('SM_Sorrel' + J, 'M_Sorrel', 1700, false, L);
      else if (kind === 1) add('SM_moss_01_' + (J - 3), 'M_MossTurn', 1400, false, L);
      else if (kind === 2) add(part + (J === 7 ? 1 : 3), 'M_FernTurn', 2300, true, L);
      else add(part + 0, 'M_GrassTurn', 1900, false, L);
    }
  }
  if (Index === -14) return finish(out);

  for (let k = 0; k < 3; k++) {
    const X = Start + 220 + 390 * k + R.r(-130, 130), Y = center(X) + R.r(-140, 140), pt = k === 1;
    let I = pt ? 52 : R.r(460, 1330), T = [X, Y, G(X, Y)];
    const O = pt ? [0, 0, 375] : [210, -160, 510];
    if (First && k === 0) { const x = First + Run * .46; T = [x, center(x) - 46, BaseZ + Rise * .5]; I = 1550; }
    out.lights.push({ t: pt ? 0 : 1, p: [T[0] + O[0], T[1] + O[1], T[2] + O[2]], d: norm(O.map(x => -x)), i: I, c: pt ? [.86, .96, 1] : [1, .88, .63], r: pt ? 1360 : 1050, ci: 2, co: pt ? 0 : R.r(25, 35), vs: 0, sr: pt ? 85 : 46, sh: false });
  }

  const Trees = []; let grove = false;
  for (let pass = 0; pass < 2; pass++) for (const g of geo.groups) {
    if (!g.h) continue;
    const Id = g.name, Tree = Id.startsWith('SM_Curved') || Id.startsWith('SM_Pole'), Crown = Id === 'SM_SmallLeaves', Fern = Id.startsWith('SM_Part');
    const Rock = Id.startsWith('SM_rock_moss'), Moss = Id.startsWith('SM_moss_'), Branch = Id.includes('dry_branches');
    if (Tree !== (pass === 0)) continue;
    const Count = Tree ? 6 : Crown ? Trees.length * 3 : Fern ? (Id.endsWith('012') ? 38 : 395) : Rock ? 5 : Moss ? 25 : Branch ? 21 : 0;
    const Items = [];
    for (let i = 0; i < Count; i++) {
      const X = R.r(scatter, Start + SPAN), U = R.f();
      const D = Tree ? 193 + U * U * 3020 : Rock ? 133 + U * 1100 : Fern ? 83 + U * U * 685 : Moss ? 95 + U * 310 : 50 + U * 275;
      const Y = center(X) + (R.i(0, 1) ? D : -D); let P;
      if (Crown) { const b = Trees[floor(i / 3)], z = R.r(335, 1060), y = R.r(-190, 190), x = R.r(-190, 190); P = [b[0] + x, b[1] + y, b[2] + z]; }
      else {
        P = [X, Y, G(X, Y)];
        if (Tree) { if (abs(G(X, Y + 19) - G(X, Y - 19)) > 40 || abs(G(X + 19, Y) - G(X - 19, Y)) > 40) continue; Trees.push([...P]); }
        if (Fern && sin(.014 * X + .021 * Y) + cos(.028 * X - .009 * Y) < -.12) continue;
        P[2] -= Tree ? 55 : Rock ? 52 : Fern ? 4 : Moss ? 2 : 0;
      }
      const T = g.examples[R.i(0, g.examples.length - 1)], s = [T[7], T[8], T[9]];
      if (Tree) s[2] = max(1, s[2]);
      const k = Moss ? .8 : Fern ? (Id.endsWith('012') ? .42 : .93) : Crown ? 1.48 : 1;
      Items.push([...P, ...qmul(rotator(0, R.r(0, 360), 0), T.slice(3, 7)), s[0] * k, s[1] * k, s[2] * k]);
    }
    if (Crown) {
      const W = [];
      for (let i = 0; i < 375; i++) {
        const X = R.r(scatter, Start + SPAN), D = R.r(139, 563), Y = center(X) + (R.i(0, 1) ? D : -D);
        if (sin(X * .016 + Y * .021) + cos(Y * .018) < -.75) continue;
        const S = R.r(.24, .67) * clamp(D / 240, .84, 1.6), z = G(X, Y) - S * 8, yaw = R.r(0, 360), pit = R.r(-22, 22);
        W.push([X, Y, z, ...rotator(pit, yaw, 0), S, S, S]);
      }
      if (!grove) {
        grove = true; const Q = new Rng(SEED + Index * 2593);
        for (const B of Trees) {
          const Dist = abs(B[1] - center(B[0]));
          for (let j = 0; j < (Dist > 470 ? 6 : 2); j++) {
            const X = B[0] + Q.r(-115, 115), Y = B[1] + Q.r(-115, 115); if (abs(Y - center(X)) < 192) continue;
            const S = Q.r(.51, 1.27), z = B[2] + Q.r(30, Dist > 510 ? 435 : 220), yaw = Q.r(0, 360), pit = Q.r(-32, 32);
            W.push([X, Y, z, ...rotator(pit, yaw, 0), S, S, S]);
          }
        }
        for (let j = 0; j < 47; j++) {
          const X = Q.r(scatter, Start + SPAN), D = Q.r(104, 245), Y = center(X) + (j % 2 ? D : -D), Z = G(X, Y);
          const S = Q.r(.13, .56) * (.82 + .38 * sin(X * .033 + Y * .015));
          W.push([X, Y, Z - 4, ...rotator(-20, Q.r(0, 360), 0), S, S, S]);
        }
      }
      add(Id, g.mat, 3120, true, W);
    }
    add(Id, Id.startsWith('SM_rock_moss') ? 'M_Moss' : g.mat, Tree ? 7100 : Crown ? 6600 : Rock ? 3300 : 2100, Tree || Crown || Rock, Items);
  }
  out.trees = Trees.length;

  { // surface roots around each trunk
    const near = Trees.filter(b => abs(b[1] - center(b[0])) <= 890);
    const m = mesh('M_RootSoil', near.length * 4 * 13 * 8, 2200);
    for (const B of near) {
      const O = R.r(0, 6.28);
      for (let limb = 0; limb < 4; limb++) {
        const A = O + limb * 1.571 + R.r(-.39, .39), ax = [cos(A), sin(A)], sd = [-sin(A), cos(A)], Len = R.r(34, 87), Wid = R.r(4, 9);
        for (let k = 0; k <= 12; k++) {
          const T = k / 12, Rad = Wid * Math.pow(1.01 - T, 1.23), w = sin(5 * T + limb) * T * 12;
          const x = B[0] + ax[0] * Len * T + sd[0] * w, y = B[1] + ax[1] * Len * T + sd[1] * w;
          const z = G(x, y) + 12 * exp(-14 * T) - Rad * (.74 + .33 * sin(A + T * 6)) - T * T * 16;
          for (let q = 0; q <= 7; q++) {
            const a = q * PI / 7, n = [sd[0] * cos(a), sd[1] * cos(a), sin(a)];
            const I = m.v(x + n[0] * Rad, y + n[1] * Rad, z + n[2] * Rad, n, [ax[0], ax[1], 0], T, q / 7, [1, 1, 1, 1]);
            if (k && q) m.f(I - 9, I - 1, I, I - 9, I, I - 8);
          }
        }
      }
    }
    if (near.length) out.meshes.push(m.done());
  }

  { // recessed outcrops
    const B = geo.meshes.SM_Erratic54, ext = B.ps.map(x => x / 2), cen = B.lo.map((x, i) => x + ext[i]), T = new Rng(SEED + Index * 177), S = [];
    let Side = Index % 3 === 0 ? 1 : -1;
    for (let i = 0; i < 32; i++) {
      let X = (First || Start + 430) + 55 + i * 83, Size = i === 1 ? 106 : 62;
      if (i >= 3) { X = T.r(scatter, Start + SPAN); Side = T.i(0, 1) ? 1 : -1; Size = T.r(21, 65); }
      const Y = center(X) + Side * (i < 3 ? 181 + i * 12 : T.r(133, 209));
      if (i >= 3 && Side * (G(X, Y + 14) - G(X, Y - 14)) < 17) continue;
      const s = [Size / ext[0], Size * .87 / ext[1], Size * .93 / ext[2]], q = rotator(13 + (i % 5) * 7, Index * 71 + i * 115, -17 * Side);
      const c = qrot(q, cen.map((v, k) => v * s[k]));
      S.push([X - c[0], Y - c[1], G(X, Y) - Size * (i < 3 ? .04 : .48) - c[2], ...q, ...s]);
    }
    add('SM_Erratic54', geo.slots.SM_Erratic54, 3400, true, S);
  }

  { // twigs and pebbles
    const S = new Rng(SEED + Index * 1129);
    for (let kind = 0; kind < 6; kind++) {
      const Twig = kind >= 3, Id = (Twig ? 'SM_dry_branches_medium_01_' : 'SM_rock_moss_set_01_') + kind % 3;
      const B = geo.meshes[Id], ext = B.ps.map(x => x / 2), cen = B.lo.map((x, i) => x + ext[i]), L = [];
      for (let k = 0; k < 24; k++) {
        const Anchor = S.r(scatter, Start + SPAN);
        const Offset = S.r(k % 5 ? 62 : 12, 138) * (S.i(0, 1) ? 1 : -1);
        const Count = Twig ? 2 : S.i(4, 11);
        for (let j = 0; j < Count; j++) {
          const X = clamp(Anchor + S.r(-37, 37), scatter, Start + SPAN), D = Offset + S.r(-22, 22), Y = center(X) + D;
          if (First && X > First - 20 && X < First + Run && abs(D) < 72) continue;
          const N = norm([G(X - 6, Y) - G(X + 6, Y), G(X, Y - 6) - G(X, Y + 6), 12]);
          if (N[2] < .64) continue;
          const Rad = Twig ? S.r(8, 33) : j === 0 && abs(D) > 85 ? S.r(7, 17) : S.r(1.6, 5.6), s = Rad / max(ext[0], ext[1]);
          const q = qmul(between(N), rotator(0, S.r(-180, 180), 0)), c = qrot(q, cen.map(v => v * s)), h = ext[2] * s * (Twig ? .34 : -.19);
          L.push([X + N[0] * h - c[0], Y + N[1] * h - c[1], Deck(X, Y, G(X, Y)) + N[2] * h - c[2], ...q, s, s, s]);
        }
      }
      add(Id, geo.slots[Id], Twig ? 1740 : 1460, true, L);
    }
  }

  for (let J = 0; J < 16; J++) { // settled leaves
    const L = [];
    for (let i = 0; i < 2400; i++) {
      let X = R.r(scatter, Start + SPAN), D = R.r(7, 345) + 22 * sin(X * .017);
      if (i >= 1630) {
        D = R.r(58, 167) + 21 * sin(X * .027);
        if (First && i >= 2140) { X = First + 59 * R.i(0, Steps - 1) + R.r(-16, -5); D = R.r(16, 105); }
        else if (i >= 1900) { X = max(scatter, Start + 96 + R.i(0, 4) * 239 + R.r(-80, 80)); D = R.r(49, 98) + 24 * sin(X * .019); }
      } else if (i >= 1320 && Trees.length) {
        const B = Trees[R.i(0, Trees.length - 1)]; if (abs(B[1] - center(B[0])) > 640) continue;
        X = B[0] + R.r(-54, 54); D = abs(B[1] - center(X)) + R.r(-43, 43);
      } else if (i >= 925) {
        if (First && i < 1160) { X = First + 59 * R.i(0, Steps - 1) + R.r(7, 35); D = R.r(5, 88); }
        else D = R.r(60, 155) + 26 * sin(.021 * X);
      }
      const Y = center(X) + (R.i(0, 1) ? D : -D), z0 = G(X, Y);
      const N = norm([G(X - 5, Y) - G(X + 5, Y), G(X, Y - 5) - G(X, Y + 5), 10]);
      if (N[2] < .48) continue;
      const yaw = R.r(-180, 180), pit = R.r(-28, 28), q = qmul(between(N), rotator(pit, yaw, 0));
      const s = J % 4 ? R.r(.83, 1.47) : R.r(.32, .64), z = Deck(X, Y, z0) + (i >= 925 ? R.r(.65, 2.5) : .83);
      L.push([X, Y, z, ...q, s, s, s]);
    }
    const Id = J % 4 ? 'SM_Duff' + J : 'SM_Fallen' + J % 8;
    add(Id, J % 4 === 1 || J % 4 === 2 ? 'M_LeafTurn' : geo.slots[Id], 1260, false, L); // half of the fallen leaves still hold some green
  }
  return finish(out);
}
export function deck(f, X, Y, soil) {
  if (!f || X < f.First - 25 || X > f.First + f.Run + 155) return soil;
  const D = Y - center(X), T = X - f.First, lv = clamp(floor(T / 59) + 1, 0, f.Steps), Top = f.BaseZ + f.Lift * lv + 1.1 * sin(Y * .06 + X * .11);
  return soil + max(0, Top - soil) * ease((121 - abs(D)) / 54) * ease((f.Run + 155 - T) / 163) * ease((T + 25) / 22);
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
