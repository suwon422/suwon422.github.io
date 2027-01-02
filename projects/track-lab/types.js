// The suspension types: which pieces exist, what is hinged to what, and what the spring and the damper act between.
// Lengths are in metres, seen from the side, +x forward, +z up, z = 0 on the axle line at rest. Every point is given where it sits at rest. y runs outwards from the middle of the track.
// A unit is drawn from the same list of bodies the physics moves, so a picture can never show a joint the physics does not have.
import { Unit, SHOE } from './core.js';

export const GAUGE = 2.5;
const turn = (p, o, a) => { const c = Math.cos(a), s = Math.sin(a), x = p[0] - o[0], z = p[1] - o[1]; return [o[0] + c * x - s * z, o[1] + s * x + c * z]; };
const put = (f, o, a) => { f[0] = o[0]; f[1] = o[1]; f[2] = a; }, deg = Math.PI / 180, flip = ([a, b]) => [-a, b], mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
// materials, see render.js
const ARM = 0, STEEL = 1, MOUNT = 8, LEVER = 9;
// plate: forged arm around a chain of circles [x, z, r]. pin: round bar across the vehicle. box: block. tube: barrel along the side plane, with a window. y: one place or several
const plate = (b, c, t, y, m = ARM, o) => ({ k: 'plate', b, c, t, y, m, ...o }), pin = (b, p, r, w, y = 0, m = STEEL) => ({ k: 'pin', b, p, r, w, y, m }), box = (b, p, s, y = 0, m = MOUNT) => ({ k: 'box', b, p, s, y, m });
// drawn between two bodies: coil, volute, ram, link
const soft = (k, a, c, y, o) => ({ k, a, c, y, ...o });
// where an arm is hinged: P0 as built, made longer and turned about the wheel
const hinge = (g, [a, b]) => { const L = Math.hypot(a, b) * g.arm, t = Math.atan2(a, b) + (g.ang ?? 0) * deg; return [L * Math.sin(t), L * Math.cos(t)]; };
const side = g => -g.w / 2 - .065, hull = g => -g.w / 2 - .19;                     // the plane of the arms just inside the track, and the side of the hull

// ---------------------------------------------------------------- one wheel on one arm
// P: hinge on the hull. Positive q lifts the wheel whichever way the arm points
function arm(x, P, d) {
  const s = P[0] > 0 ? -1 : 1; return new Unit({ x, nq: 1, bodies: [[0, 0], P], move(q, F) { put(F[1], P, s * q[0]); }, wheels: [[1, [0, 0]]], ...d, spring: d.spring ?? { turn: 1, sign: s }, damper: d.damper === undefined ? { turn: 1, sign: s } : d.damper });
}
const swing = (P, g, r1 = .088, r2 = .07, t = .1) => { const y = side(g), h = hull(g); return [plate(1, [[...P, r1], [0, 0, r2]], t, y), pin(1, P, r1 * .6, y - h + .1, (y + h) / 2), pin(1, [0, 0], .042, g.w * .8 - y * .2, y * .35), { k: 'flange', b: 0, p: P, r: r1 * 1.45, y: h, m: MOUNT }]; };

function torsion(x, g, i, n) {
  const [a, b] = hinge(g, [.42, .19]), P = [a * g.way, b], h = hull(g), damped = i < 2 || i === n - 1, tie = g.tied && !i;
  return arm(x, P, { kind: 'bar', looks: [...swing(P, g), ...(tie ? [pin(1, [P[0] * .57, P[1] * .53], .028, .1, side(g) + .055)] : []), { k: 'bar', b: 1, p: P, from: h, to: -g.gauge - h }, { k: 'flange', b: 0, p: P, r: .1, y: -g.gauge - h, m: MOUNT }, ...(damped ? [{ k: 'rotary', b: 0, p: P, y: h - .05 }, pin(1, P, .066, .03, h + .035)] : [])] });
}
// the arm itself is the cylinder: a short rod from a pin fixed to the hull beside the hinge pushes the piston along it
function hydro(x, g) {
  const P = hinge(g, [.42, .19]), L = Math.hypot(...P), u = [-P[0] / L, -P[1] / L], v = [-u[1], u[0]], off = .085, rod = .15 * g.arm, E = [P[0] - v[0] * off, P[1] - v[1] * off], reach = Math.sqrt(rod * rod - off * off), K = [P[0] + u[0] * reach, P[1] + u[1] * reach], y = side(g), s = -1;
  return arm(x, P, {
    curve: 'gas', kind: 'gas', bodies: [[0, 0], P, K], move(q, F) { const a = s * q[0]; put(F[1], P, a); const c = Math.cos(a), t = Math.sin(a), ux = c * u[0] - t * u[1], uz = t * u[0] + c * u[1], ex = E[0] - P[0], ez = E[1] - P[1], along = ex * ux + ez * uz, across = ex * -uz + ez * ux, d = along + Math.sqrt(Math.max(1e-6, rod * rod - across * across)); put(F[2], [P[0] + ux * d, P[1] + uz * d], a); },
    looks: [{ k: 'tube', b: 1, a: mix(P, [0, 0], .2), c: mix(P, [0, 0], .82), r: .082, y, m: ARM, open: 1 }, plate(1, [[...P, .1], [...mix(P, [0, 0], .26), .075]], .035, [y - .07, y + .07]), plate(1, [[0, 0, .078], [...mix(P, [0, 0], .78), .07]], .12, y), pin(1, [0, 0], .042, g.w * .8 - y * .2, y * .35), pin(1, P, .05, y - hull(g) + .1, (y + hull(g)) / 2),
      { k: 'flange', b: 0, p: P, r: .15, y: hull(g), m: MOUNT }, pin(0, E, .026, .17, y - .02), { k: 'disc', b: 2, p: K, d: u, r: .066, t: .05, y, m: STEEL }, { k: 'disc', b: 2, p: [K[0] + u[0] * .07, K[1] + u[1] * .07], d: u, r: .066, t: .02, y, m: 12 }, soft('link', [0, E], [2, K], y, { r: .024 })],
  });
}
// T-34: the coil stands on the arm close to the wheel and leans forwards into the hull. The first wheel has a separate crank on the inner end of its shaft and two coils, one inside the other
function christie(x, g, i) {
  const P = hinge(g, [.24, .06]), first = i === 0, y = side(g), h = hull(g), A = first ? [P[0] - .17 * g.lever, P[1] + .01] : [-.02 * g.lever, .055], H = first ? [A[0] + .03, .7] : [.22, .655], ys = h - .1;
  return arm(x, P, {
    kind: 'coil', damper: { a: [1, A], b: [0, H] }, spring: { a: [1, A], b: [0, H] }, looks: [...swing(P, g), ...(first ? [plate(1, [[...P, .07], [...A, .045]], .06, ys), pin(1, P, .045, .2, h - .04)] : [plate(1, [[0, 0, .06], [...A, .045]], .05, y), pin(1, A, .03, y - ys + .1, (y + ys) / 2)]),
      soft('coil', [1, A], [0, H], ys, { r: .072, wire: .0135, turns: first ? 9 : 13, rod: .02, ...(first ? { inner: 1 } : { split: 1 }) }), { k: 'cap', b: 0, p: H, d: [H[0] - A[0], H[1] - A[1]], r: .085, y: ys, m: MOUNT }, pin(0, H, .03, .2, ys, MOUNT), box(0, [H[0], H[1]], [.12, .03, .14], h + .01)],
  });
}
// Churchill: rocks on a fulcrum beside the wheel. The last station has no spring at all, it only keeps the track tight
function shortcoil(x, g, i, n) {
  const P = hinge({ ...g, arm: Math.min(1.12, Math.max(.95, g.arm)) }, [.155, .085]), H = [.03, .32], A = [0, .05], up = i && i < n - 1 ? 0 : .035, last = i === n - 1;
  if (last) return new Unit({
    x, nq: 1, weight: .15, kind: 'none', stops: [-.051, .002], bodies: [[0, 0], [P[0], P[1] + up]], move(q, F) { put(F[1], [P[0], P[1] + up], -q[0]); }, wheels: [[1, [0, up]]], spring: null, damper: null,    // may hang down, but rests on a stop
    looks: [plate(1, [[P[0], P[1] + up, .044], [0, up, .05]], .07, 0), plate(1, [[0, up, .046], [-.01, up + .075, .03]], .06, 0), pin(1, [P[0], P[1] + up], .026, .13), pin(1, [0, up], .028, g.w * .84), box(0, [-.005, up + .2], [.08, .09, .185]), box(0, [.02, .34], [.28, g.w * .55, .035]), plate(0, [[P[0], P[1] + up, .045], [P[0], .32, .05]], .02, [-.05, .05], MOUNT)],
  });
  const lift = ([a, b]) => [a, b + up], Q = lift(P);
  return new Unit({
    x, nq: 1, weight: i ? 1 : .35, kind: 'coil', stops: i ? undefined : [-.05, .04], bodies: [[0, 0], Q], move(q, F) { put(F[1], Q, -q[0]); }, wheels: [[1, [0, up]]], spring: { a: [1, lift(A)], b: [0, H] }, damper: { a: [1, lift(A)], b: [0, H] },
    looks: [plate(1, [[...Q, .044], [0, up, .05]], .07, 0), plate(1, [[...Q, .036], [Q[0] + .045, Q[1] + .012, .022]], .06, 0), pin(1, Q, .026, .13), pin(1, [0, up], .028, g.w * .84), { k: 'disc', b: 1, p: lift([.002, .054]), d: [.03, .3], r: .066, t: .016, y: 0, m: STEEL },
      soft('coil', [1, lift(A)], [0, H], 0, { r: .058, wire: .0115, turns: 6, inner: 1, rod: .014, gap: .012 }), box(0, [.02, .34], [.28, g.w * .55, .035]), plate(0, [[...Q, .045], [Q[0], .32, .05]], .02, [-.05, .05], MOUNT)],
  });
}

// ---------------------------------------------------------------- two wheels, two arms, one spring
// both arms hinge on the hull bracket; q = [front arm, rear arm], each positive when its wheel goes up
const pair = (P, d) => { const A = [P[0], P[1]], B = [-P[0], P[1]]; return new Unit({ nq: 2, solid: .7, bodies: [[0, 0], A, B, ...(d.more ?? [])], ...d, move(q, F) { put(F[1], A, q[0]); put(F[2], B, -q[1]); d.then?.(F, this); } }); };

// VVSS: the arms do not touch the spring. They straddle the wheels, and so does the lever above them: their tops rub on the two ends of that ONE rigid lever; the middle of that lever carries the spring seat, which only slides up and down
function vvss(x, g) {
  const w = .445 * g.sp, P = [.062, .081], c = .32 * g.lever, zc = .116, top = .286, roof = .586, O = [0, top], k = .15, hy = -.25;
  return pair(P, {
    x, kind: 'volute', more: [O, O], wheels: [[1, [w, 0]], [2, [-w, 0]]], spring: { of: F => F[4][1] }, damper: { of: F => F[4][1] },
    then(F, u) {                                                                 // seat height h and lever tilt a from the two rubbing points: each end of the lever stays on the face of its arm
      let h = F[3][1], a = F[3][2]; if (!(Math.abs(h - top) < .4)) h = top; const f = [1, 2].map(b => { const s = b === 1 ? 1 : -1, t = F[b][2], p = u.at(F, [b, [s * c, zc]]); return [p[0], p[1], -Math.sin(t), Math.cos(t), s]; });
      for (let k = 0; k < 4; ++k) {
        const r = f.map(([px, pz, nx, nz, s]) => { const C = Math.cos(a), S = Math.sin(a), ex = s * c, ez = zc - top, x = C * ex - S * ez, z = S * ex + C * ez; return [(x - px) * nx + (h + z - pz) * nz, nz, -z * nx + x * nz]; });
        const [[e0, a0, b0], [e1, a1, b1]] = r, D = a0 * b1 - a1 * b0; h -= (e0 * b1 - e1 * b0) / D; a -= (a0 * e1 - a1 * e0) / D;
      }
      F[3][0] = 0; F[3][1] = h; F[3][2] = a; F[4][0] = 0; F[4][1] = h; F[4][2] = 0;
    },
    looks: [
      ...[1, 2].flatMap(b => { const s = b === 1 ? 1 : -1; return [plate(b, [[s * P[0], P[1], .052], [s * w, 0, .05]], .04, [-k, k]), plate(b, [[s * P[0], P[1], .045], [s * c, zc - .045, .034]], .04, [-k, k]), pin(b, [s * P[0], P[1]], .034, .42), pin(b, [s * w, 0], .032, .4), box(b, [s * c, zc - .014], [.12, .05, .026], [-k, k], STEEL)]; }),
      plate(3, [[0, top - .012, .042], [c, zc + .016, .016]], .036, [-k, k], LEVER), plate(3, [[0, top - .012, .042], [-c, zc + .016, .016]], .036, [-k, k], LEVER), pin(3, [0, top - .012], .028, .35), pin(3, [c, zc + .016], .0155, .05, [-k, k], LEVER), pin(3, [-c, zc + .016], .0155, .05, [-k, k], LEVER),
      box(4, [0, top + .032], [.3, .15, .028], 0, STEEL), box(4, [0, top + .01], [.07, .1, .05], 0, STEEL), ...[-.08, .08].map(v => soft('volute', [4, [v, top + .046]], [0, [v, roof]], 0, { r: .072 })),
      box(0, [0, roof + .035], [.4, .22, .07]), ...[-.185, .185].map(v => box(0, [v, .43], [.026, .22, .31])), plate(0, [[P[0], P[1], .056], [-P[0], P[1], .056]], .045, [-.215, .215], MOUNT), box(0, [0, .33], [.13, .035, .5], hy), box(0, [0, .33], [.3, .03, .58], hy - .03), ...[-.1, .1].flatMap(v => [.1, .33, .56].map(z => ({ k: 'bolt', b: 0, p: [v, z], y: hy - .01, r: .017 }))),
      plate(0, [[-.1, roof + .05, .04], [-.13, .76, .034]], .03, [-.125, .125], MOUNT, { seat: 1 }),
    ],
  });
}
// HVSS and Horstmann: each arm is a bell crank. Their upper horns squeeze one horizontal spring between them; nothing ties that spring to the hull
function cranks(x, g, o) {
  const w = o.w * g.sp, P = o.P, up = p => [p[0], P[1] + (p[1] - P[1]) * g.lever], A = up(o.A), D = o.D && up(o.D), y = o.y, seat = [A[0] - o.seat, A[1]], f = b => b === 1 ? v => v : flip, B = o.B;
  return pair(P, {
    x, kind: o.kind, more: [A, flip(A)], then(F, u) { const p = u.at(F, [1, A]), q = u.at(F, [2, flip(A)]), a = Math.atan2(p[1] - q[1], p[0] - q[0]); put(F[3], p, a); put(F[4], q, a); }, wheels: [[1, [w, 0]], [2, [-w, 0]]],    // the seats swivel on the arm pins, so the spring always stays straight
    spring: { a: [1, A], b: [2, flip(A)] }, damper: D ? { a: [1, D], b: [2, flip(D)] } : g.damps ? [1, 2].map(b => ({ a: [0, f(b)(B[0])], b: [b, f(b)(B[1])] })) : null,
    looks: [...[1, 2].flatMap(b => { const q = f(b); return [
      plate(b, [[...q(P), .066], [...q([w, 0]), .062]], .09, y), plate(b, [[...q(P), .06], [...q(D ?? A), .04], [...q([w * .86, .02]), .04]], .065, y), pin(b, q(P), .042, .26, y), pin(b, q([w, 0]), .038, g.w * .84 - y, y / 2), plate(b + 2, [[...q(A), .05], [...q(seat), .03]], .11, y, LEVER), pin(b, q(A), .028, .16, y),
      ...(!D && g.damps ? [soft('ram', [0, q(B[0])], [b, q(B[1])], y + .125, { r: .032 }), pin(0, q(B[0]), .022, .15, y + .08), pin(b, q(B[1]), .022, .15, y + .08), plate(0, [[...q(B[0]), .035], [...q([.05, B[0][1] + .02]), .045]], .03, y + .05, MOUNT)] : [])]; }),
      ...(o.kind === 'volute' ? [-.085, .085].map(v => soft('volute', [3, seat], [4, flip(seat)], y + v, { r: .078, twin: 1 })) : [soft('coil', [3, seat], [4, flip(seat)], y, { r: .088, wire: .0165, turns: 8, inner: 1, rod: .02 })]),
      ...(D ? [soft('ram', [1, D], [2, flip(D)], y, { r: .036 }), pin(1, D, .022, .12, y), pin(2, flip(D), .022, .12, y)] : []),
      plate(0, [[...P, .082], [...flip(P), .082], [0, P[1] + .02, .09]], .035, [y - .085, y + .085], MOUNT), box(0, [0, (P[1] + o.tall) / 2], [o.foot, .05, o.tall - P[1] + .24], y - .155), box(0, [0, P[1]], [P[0] * 1.6, .1, .09], y - .09), ...[-1, 1].flatMap(s => [.02, .5, .98].map(t => ({ k: 'bolt', b: 0, p: [s * (o.foot / 2 - .03), P[1] - .08 + t * (o.tall - P[1] + .16)], y: y - .128, r: .017 })))],
  });
}
// Panzer IV: the leaf pack is bolted under the front arm and reaches back under the hinge; a roller on the rear arm presses up against its tip. No part of it is fixed to the hull
function leafpair(x, g) {
  const w = .25 * g.sp, P = [.05, .03], Q = [-.05, .03], root = [w * .88, -.088], R = .025, rl = [-.24 * g.lever, root[1] - R - .005], y = side(g) - .01, h = hull(g);
  return new Unit({
    x, nq: 2, solid: .8, kind: 'leaf', limit: [[-.22, 9], [-.22, 9]], bodies: [[0, 0], P, Q], move(q, F) { put(F[1], P, q[0]); put(F[2], Q, -q[1]); }, wheels: [[1, [w, 0]], [2, [-w, 0]]], damper: { of: F => F[1][2] - F[2][2] },
    spring: { of(F, u) { const p = u.at(F, [2, rl]); return turn(p, F[1], -F[1][2])[1]; } },                 // height of the roller seen from the front arm: that is how far the leaf is bent
    looks: [plate(1, [[...P, .048], [w, 0, .062]], .075, y), plate(2, [[...Q, .048], [-w, 0, .062]], .075, y), ...[1, 2].map(b => pin(b, [b === 1 ? w : -w, 0], .036, g.w * .8 - y * .2, y * .35)), pin(1, P, .034, .16, y - .05), pin(2, Q, .034, .16, y - .05), { k: 'flange', b: 0, p: [0, P[1]], r: .135, y: h - .02, m: MOUNT }, box(0, [0, P[1] + .15], [.2, .05, .12], h), { k: 'block', b: 0, p: [w * .9, .215], s: [.1, .11, .08], y, m: 2 }, box(0, [w * .9, .265], [.12, .26, .025], y - .06),
      box(1, [root[0], root[1] + .004], [.095, .125, .07], y, STEEL), plate(1, [[w, 0, .05], [root[0], root[1] + .03, .035]], .1, y), ...[-.032, .032].map(v => ({ k: 'bolt', b: 1, p: [root[0] + v, root[1] - .038], y, r: .014, down: 1 })), plate(2, [[-w * .9, -.02, .04], [...rl, .034]], .02, [y - .058, y + .058]), pin(2, rl, R, .09, y), pin(2, rl, .013, .15, y),
      { k: 'leaf', b: 1, from: [root[0] + .05, root[1]], to: rl[0] - .03, n: 5, y, w: .08, t: .0088, end: [2, rl], R: R + .005 }],
  });
}

// Panzer 38(t): one ordinary leaf pack for two wheels. Its middle is clamped in a saddle that rocks on the hull, and its two ends only rest on pads on the arms. Both wheels up: it bends. One up, one down: it just rocks
function leafspring(x, g) {
  const w = .425 * g.sp, P = [.07, -.05], c = .33 * g.lever, pad = .125, r = .02, O = [0, pad + r], y = side(g), h = hull(g), D = 12;
  return pair(P, {
    x, kind: 'leaf', more: [O], wheels: [[1, [w, 0]], [2, [-w, 0]]], damper: [{ turn: 1 }, { turn: 2, sign: -1 }], spring: { of: (F, u) => (u.at(F, [1, [c, pad]])[1] + u.at(F, [2, [-c, pad]])[1]) / 2 },
    then(F, u) { const a = u.at(F, [1, [c, pad]]), b = u.at(F, [2, [-c, pad]]); put(F[3], O, Math.atan2(a[1] - b[1], a[0] - b[0])); },
    looks: [...[1, 2].flatMap(b => { const s = b === 1 ? 1 : -1; return [plate(b, [[s * P[0], P[1], .06], [s * w, 0, .065]], .075, y), plate(b, [[s * (c - .02), -.015, .045], [s * c, pad - .03, .026]], .06, y), pin(b, [s * c, pad], r, .1, y), pin(b, [s * w, 0], .04, g.w * .8 - y * .2, y * .35), pin(b, [s * P[0], P[1]], .052, .04, y + .045, D), pin(b, [s * P[0], P[1]], .036, .15, y - .075)]; }),
      ...[1, -1].map(s => ({ k: 'leaf', b: 3, from: O, to: s * (c + .035), n: 7, y, w: .08, t: .0095, end: [s > 0 ? 1 : 2, [s * c, pad]], R: r })), box(3, [0, O[1] - .012], [.11, .12, .02], y, STEEL), box(3, [0, O[1] + .084], [.11, .12, .03], y, STEEL), ...[-.04, .04].flatMap(v => [-.05, .05].map(q => ({ k: 'bolt', b: 3, p: [v, O[1] + .1], y: y + q, r: .012 }))), ...[-.052, .052].map(v => box(3, [0, O[1] + .035], [.1, .012, .1], y + v, STEEL)),
      plate(3, [[0, O[1] + .09, .03], [0, O[1] + .125, .034]], .05, y, STEEL), pin(0, [0, O[1] + .125], .02, .2, y - .05), plate(0, [[0, O[1] + .125, .045], [0, .02, .09]], .04, h + .02, MOUNT), plate(0, [[P[0], P[1], .075], [-P[0], P[1], .075], [0, .02, .08]], .05, h + .03, MOUNT), { k: 'flange', b: 0, p: [0, .06], r: .15, y: h - .01, m: MOUNT }],
  });
}

// ---------------------------------------------------------------- more than one level
// a beam with a wheel at each end, hinged in the middle at B
const beam = (b, B, h, g, y = 0) => [plate(b, [[...B, .048], [B[0] + h, 0, .04]], y ? .035 : .07, y), plate(b, [[...B, .048], [B[0] - h, 0, .04]], y ? .035 : .07, y), pin(b, B, .03, y ? .34 : .18), pin(b, [B[0] + h, 0], .026, y ? .36 : g.w * .8), pin(b, [B[0] - h, 0], .026, y ? .36 : g.w * .8)], ROCK = [-20 * deg, 20 * deg], LESS = [-12 * deg, 12 * deg];

// Vickers / T-26: a cast box rocks on the hull. One pair of wheels hangs on the box itself, the other on the end of leaf springs bolted to the box
function vickers(x, g) {
  const P = [0, .32], h = .197 * g.sp, B1 = [.395 * g.sp, .043], B2 = [-.395 * g.sp, .043], y = 0, hy = hull(g);
  return new Unit({
    x, nq: 4, kind: 'leaf', bodies: [[0, 0], P, B2, B1, B2], limit: [[-9 * deg, 9 * deg], [-.06, .07], LESS, LESS],
    move(q, F) { const a = q[0]; put(F[1], P, a); put(F[2], turn([B2[0], B2[1] + q[1]], P, a), a); put(F[3], turn(B1, P, a), q[2]); put(F[4], F[2], q[3]); },
    wheels: [[3, [B1[0] + h, 0]], [3, [B1[0] - h, 0]], [4, [B2[0] + h, 0]], [4, [B2[0] - h, 0]]], spring: { of(F) { return turn(F[2], F[1], -F[1][2])[1]; } }, damper: { of(F) { return turn(F[2], F[1], -F[1][2])[1]; } },
    // as on the real one the beams run outside the wheels, in pairs, and the casting straddles them. Casting and leaves pass above the wheels
    looks: [plate(1, [[...P, .078], [.22, .31, .06]], .24, 0), plate(1, [[.22, .31, .055], [B1[0], .24, .05], [B1[0], B1[1], .046]], .03, [-.182, .182]), plate(1, [[.2, .315, .05], [.3 * g.sp, .295, .03]], .39, 0), pin(1, B1, .032, .4), pin(1, P, .05, .3, 0), { k: 'flange', b: 0, p: P, r: .12, y: hy, m: MOUNT }, pin(0, P, .062, -hy - .1, (hy - .1) / 2, MOUNT),
      { k: 'leaf', b: 1, from: [.15, .262], to: B2[0] + .005, n: 7, y: [-.062, .062], w: .07, t: .0088, end: [2, [B2[0], .262]], R: 0 }, { k: 'clamp', b: 1, p: [.085, .249], s: [.11, .22, .02], y: 0, m: STEEL }, plate(2, [[B2[0], B2[1], .046], [B2[0], .25, .034]], .03, [-.182, .182], LEVER), box(2, [B2[0], .252], [.06, .36, .018], 0, LEVER), pin(2, B2, .032, .4, 0, LEVER), ...beam(3, B1, h, g, [-.145, .145]), ...beam(4, B2, h, g, [-.145, .145])],
  });
}
// Ha-Go: a beam with two wheels hangs on a bell crank whose hinge lies further out. When the beam rises, the top of the crank pulls a rod out of a tube on the hull, and a washer on the rod squeezes the coil against the end of that tube. s: 1 front, -1 rear
function hago(x, g, s) {
  const f = p => s > 0 ? p : flip(p), h = .4 * g.sp, P = f([.367, .215]), B = f([0, .083]), A = f([.487 - .367 + .367, .215 + .21 * g.lever]), z = A[1], K = f([-.66, z]), stop = f([-.3, z]), L = Math.abs(A[0] - K[0]), y = side(g) - .02, hy = hull(g);
  return new Unit({
    x, nq: 2, kind: 'coil', bodies: [[0, 0], P, B, K], limit: [null, ROCK], wheels: [[2, [h, 0]], [2, [-h, 0]]], spring: { of: F => F[3][0] * s }, damper: { of: F => F[3][0] * s },
    move(q, F) { const a = -s * q[0]; put(F[1], P, a); put(F[2], turn(B, P, a), q[1]); const p = turn(A, P, a); put(F[3], [p[0] - s * Math.sqrt(L * L - (p[1] - z) ** 2), z], 0); },
    looks: [plate(1, [[...P, .066], [...B, .05]], .065, y), plate(1, [[...P, .066], [...A, .04]], .065, y), pin(1, P, .04, .2, y - .04), { k: 'flange', b: 0, p: P, r: .11, y: hy - .01, m: MOUNT }, pin(1, B, .032, -y + .12, y / 2 + .02), ...beam(2, B, h, g), pin(1, A, .024, .15, y),
      { k: 'tube', b: 0, a: stop, c: f([-.79, z]), r: .078, y, m: MOUNT, open: 1 }, { k: 'disc', b: 0, p: stop, d: [1, 0], r: .09, t: .03, y, m: MOUNT }, ...[-.36, -.72].map(v => box(0, f([v, z]), [.05, .1, .12], y - .1)), { k: 'disc', b: 3, p: K, d: [1, 0], r: .058, t: .022, y, m: STEEL }, soft('link', [3, K], [1, A], y, { r: .016, eye: 1 }), soft('coil', [3, [K[0] + s * .012, z]], [0, [stop[0] - s * .016, z]], y, { r: .054, wire: .011, turns: 12 })],
  });
}
// Valentine: the big wheel sits on a primary arm; a secondary arm is hinged on the primary, not on the hull, and carries a beam with two smaller wheels. One spring with the damper inside spreads the two arms. s: 1 big wheel in front, -1 behind
function slow(x, g, s) {
  const f = p => s > 0 ? p : flip(p), e = g.sp, r = g.r * .8115, low = r - g.r, P = f([.12, .12]), W = f([.62 * e, 0]), H = f([-.02, .07]), R = f([-.305 * e, -.005]), w1 = f([-.305 * e + .275 * e, low]), w2 = f([-.305 * e - .275 * e, low]), A = f([.05, .195 + .3 * g.lever]), C = f([-.42 * e, .195]), y1 = side(g) - .04, y2 = y1 + .085, ys = y2 - .02, hy = hull(g) - .05;
  return new Unit({
    x, nq: 3, kind: 'coil', bodies: [[0, 0], P, H, R], limit: [null, null, ROCK], radii: [g.r, r, r], wheels: [[1, W], [3, w1], [3, w2]], spring: { a: [1, A], b: [2, C] }, damper: { a: [1, A], b: [2, C] },
    move(q, F) { const a = s * q[0], b = a - s * q[1]; put(F[1], P, a); const h = turn(H, P, a); put(F[2], h, b); const o = turn([h[0] + R[0] - H[0], h[1] + R[1] - H[1]], h, b); put(F[3], o, q[2]); },
    looks: [plate(1, [[...P, .08], [...W, .065]], .07, y1), plate(1, [[...P, .075], [...A, .045]], .07, y1), plate(1, [[...P, .075], [...H, .055]], .07, y1), pin(1, P, .05, .22, y1 - .05), { k: 'flange', b: 0, p: P, r: .13, y: hy, m: MOUNT }, pin(1, W, .042, g.w * .42 - y1, (g.w * .42 + y1) / 2), pin(1, H, .034, .11, (y1 + y2) / 2 - .01),
      plate(2, [[...H, .055], [...R, .05]], .06, y2, LEVER), plate(2, [[...R, .05], [...C, .042]], .06, y2, LEVER), plate(2, [[...H, .05], [...mix(R, C, .5), .035]], .05, y2, LEVER), pin(2, R, .022, .14 - y2, y2 / 2), pin(1, A, .026, .17, (y1 + ys) / 2 + .02), pin(2, C, .026, .07, ys),
      plate(3, [[...R, .05], [...w1, .042]], .07, 0), plate(3, [[...R, .05], [...w2, .042]], .07, 0), pin(3, w1, .03, g.w * .8), pin(3, w2, .03, g.w * .8), soft('coil', [2, C], [1, A], ys, { r: .07, wire: .0135, turns: 9, gap: .05, inside: 1 }), soft('ram', [2, C], [1, A], ys, { r: .034 })],
  });
}
// no suspension at all: the axle is bolted to the frame
const fixed = (x, g) => new Unit({ x, nq: 0, kind: 'none', bodies: [[0, 0]], move() { }, wheels: [[0, [0, 0]]], spring: null, damper: null, looks: [pin(0, [0, 0], .03, g.w * .86), plate(0, [[0, 0, .05], [0, .17, .06]], .05, 0, MOUNT), box(0, [0, .22], [.355 * g.sp, .1, .07])] });

// ---------------------------------------------------------------- the list
// size: wheel radius, wide: track width, step: distance between units (or wheels), n: units per side, lo, hi: allowed n, front / rear: sprocket and idler as [x past the outer wheel, z, r], top: return rollers [count, z of the track, r]
const even = (n, step) => Array.from({ length: n }, (_, i) => ((n - 1) / 2 - i) * step), spread = (gaps, k) => { const x = [0]; for (const d of gaps) x.push(x[x.length - 1] - d * k); const m = x[x.length - 1] / 2; return x.map(v => v - m); }, halves = (i, n) => i < n / 2 ? 1 : -1;
export const TYPES = [
  { id: 'torsion', name: 'Torsion Bar', on: 'M1 Abrams', text: 'Each wheel has its own arm. A steel bar across the hull twists as the spring, so the two sides sit slightly apart. The first arm also moves the idler to keep the track tight', group: 'Independent', mass: 55, size: .32, wide: .6, step: .78, n: 7, drive: 'rear', front: [.86, .3, .28], rear: [-.8, .36, .31], top: [2, .84, .1], freq: 1.15, zeta: .3, bump: .36, droop: .16, prog: 0, damped: 1, ends: [2, 1], arm: 1, way: 1, lo: 4, hi: 9, idler: true, skew: .13, make: torsion },
  { id: 'hydro', name: 'Hydropneumatic', on: 'K2', text: 'The arm is a cylinder. Its piston squeezes gas as the spring, and oil through a valve is the damper. Stiffens as it closes, and the crew can raise, lower and tilt the tank', group: 'Independent', mass: 55, size: .33, wide: .58, step: .9, n: 6, drive: 'rear', front: [.82, .34, .28], rear: [-.82, .38, .31], top: [3, .88, .1], freq: 1.1, zeta: .38, bump: .33, droop: .17, prog: 0, damped: 0, arm: 1, lo: 3, hi: 8, height: true, make: hydro },
  { id: 'christie', name: 'Coil Spring (Christie)', on: 'T-34', text: 'Independent arms with long coil springs leaning inside the hull. Large wheels carry the slack track on their tops. No shock absorbers as built', group: 'Independent', mass: 30, size: .415, wide: .5, step: .92, gaps: [.927, 1.029, .9, .9], n: 5, drive: 'rear', front: [.84, .2, .27], rear: [-.88, .22, .32], top: [0, 0, 0], freq: 1, zeta: 0, bump: .2, droop: .1, prog: 0, damped: 0, arm: 1, lever: 1, lo: 3, hi: 7, rub: .06, make: christie },
  { id: 'plain', name: 'Leaf Spring', on: 'Panzer 38(t)', text: 'One ordinary leaf spring for two wheels. Its middle rocks on the hull and its ends rest on the two arms. Friction discs in the arm hubs are the dampers', group: 'Paired Bogie', mass: 9.7, size: .3875, wide: .293, step: 1.76, n: 2, drive: 'front', front: [.74, .34, .29], rear: [-.72, .2, .27], top: [2, .86, .1], freq: 1.5, zeta: .3, bump: .1, droop: .075, prog: .5, damped: 0, lever: 1, lo: 2, hi: 4, rub: .1, make: leafspring },
  { id: 'vvss', name: 'VVSS', on: 'M4 Sherman', text: 'Two arms push up the two ends of one rigid lever. Its middle lifts a seat under upright volute springs, so the pair shares one spring', group: 'Paired Bogie', mass: 31, size: .254, wide: .42, horn: 'edge', step: 1.48, n: 3, drive: 'front', front: [.68, .42, .33], rear: [-.66, .2, .28], top: [3, .85, .09], seat: -.13, freq: 1.55, zeta: 0, bump: .15, droop: .075, prog: 2, damped: 0, lever: 1, lo: 2, hi: 5, rub: .14, wheel: 'spoke', make: vvss },
  { id: 'hvss', name: 'HVSS', on: 'M4A3E8 Sherman', text: 'Two bell cranks squeeze horizontal volute springs between their horns. A shock absorber joins the same two arms right above', group: 'Paired Bogie', mass: 34, size: .26, wide: .58, step: 1.48, n: 3, drive: 'front', front: [.68, .44, .33], rear: [-.66, .24, .28], top: [5, .86, .08], freq: 1.3, zeta: .28, bump: .17, droop: .09, prog: 1.5, damped: 0, lever: 1, lo: 2, hi: 5, make: (x, g) => cranks(x, g, { w: .422, P: [.083, .182], A: [.239, .368], D: [.427, .5], seat: .075, kind: 'volute', y: side(g) - .08, tall: .42, foot: .22 }) },
  { id: 'hago', name: 'Bell Crank', on: 'Type 95 Ha-Go', text: 'A beam with two wheels hangs on a bell crank. As the beam rises, the crank pulls a rod out of a tube on the hull, and the rod squeezes the coil inside', group: 'Linked Bogies', mass: 7.4, size: .285, wide: .28, step: 1.586, n: 2, drive: 'front', front: [.66, .3, .27], rear: [-.64, .12, .26], top: [2, .76, .09], freq: 1.25, zeta: 0, bump: .15, droop: .11, prog: .5, damped: 0, lever: 1, lo: 2, hi: 4, rub: .08, make: (x, g, i, n) => hago(x, g, halves(i, n)) },
  { id: 'vickers', name: 'Articulated Leaf', on: 'T-26 / Vickers 6-Ton', text: 'A cast arm rocks on the hull. Two wheels hang on the casting, two on the tips of the leaf springs bolted to it, so four wheels share the load', group: 'Linked Bogies', mass: 10, size: .15, wide: .28, step: 1.6, n: 2, drive: 'front', front: [.62, .36, .27], rear: [-.58, .2, .23], top: [4, .68, .1], freq: 1.6, zeta: 0, bump: .12, droop: .1, prog: .5, damped: 0, lo: 2, hi: 4, rub: .14, make: vickers },
  { id: 'rigid', name: 'Rigid', on: 'Mark I', text: 'Axles bolted straight to the frame. Nothing moves, so every bump reaches the hull. The yardstick for all the others', group: 'No Suspension', mass: 28, size: .14, wide: .5, step: .37, n: 11, drive: 'rear', front: [.5, .5, .3], rear: [-.48, .46, .33], top: [5, .86, .05], freq: 1, zeta: 0, bump: .05, droop: .05, prog: 0, damped: 0, lo: 7, hi: 13, tension: .03, make: fixed },
  // close relatives of the ones above
  { variant: 1, id: 'churchill', name: 'Short Coil', on: 'Churchill', text: 'Many small wheels on short arms, each with its own stubby coil. The load spreads well, but there is little travel. The last wheel has no spring and only keeps the track tight', group: 'Independent', mass: 39, size: .127, wide: .5, gap: .15, step: .37, n: 11, drive: 'rear', front: [.52, .5, .3], rear: [-.5, .46, .33], top: [5, .92, .05], freq: 1.8, zeta: 0, bump: .076, droop: .05, prog: 1, damped: 0, arm: 1, lo: 5, hi: 13, rub: .06, tension: .025, make: shortcoil },
  { variant: 1, id: 'horstmann', name: 'Horstmann', on: 'Centurion', text: 'The same opposed cranks with nested coil springs, bolted on as one outside unit. Only the first and last units have shock absorbers, from the bracket to each arm', group: 'Paired Bogie', mass: 51, size: .4, wide: .58, step: 1.88, n: 3, drive: 'rear', front: [.92, .38, .3], rear: [-.92, .42, .33], top: [4, 1, .09], freq: 1.35, zeta: .26, bump: .158, droop: .06, prog: 1, damped: 1, ends: [1, 1], lever: 1, lo: 2, hi: 4, make: (x, g, i, n) => cranks(x, { ...g, damps: i === 0 || i === n - 1 }, { w: .43, P: [.12, .08], A: [.235, .4], B: [[.33, .5], [.36, .07]], seat: .04, kind: 'coil', y: side(g) - .06, tall: .5, foot: .26 }) },
  { variant: 1, id: 'leaf', name: 'Leaf Bogie', on: 'Panzer IV', text: 'The leaf spring is bolted under the front arm. A roller on the rear arm pushes up against its free end, so the two arms bend it between them', group: 'Paired Bogie', mass: 25, size: .235, wide: .4, step: 1, n: 4, drive: 'front', front: [.74, .4, .34], rear: [-.72, .24, .29], top: [4, .8, .1], freq: 1.6, zeta: 0, bump: .075, droop: .045, prog: .5, damped: 0, lever: 1, lo: 2, hi: 6, rub: .14, make: leafpair },
  { variant: 1, id: 'slow', name: 'Slow Motion', on: 'Valentine', text: 'A big wheel on a primary arm, two smaller ones on a beam under a secondary arm. The secondary hangs on the primary, and one spring with the damper inside it pushes the two apart', group: 'Linked Bogies', mass: 17, size: .305, wide: .36, step: 1.76, n: 2, drive: 'rear', front: [.68, .28, .27], rear: [-.68, .32, .29], top: [3, .82, .08], freq: 1.4, zeta: .22, bump: .15, droop: .09, prog: .5, damped: 0, lever: 1, lo: 2, hi: 4, make: (x, g, i, n) => slow(x, g, halves(i, n)) },
];

// g: everything about the layout that can be changed. Lengths in metres, heights above the axles at rest, offsets outwards from the last wheel.
// r, n, sp: wheel radius, count, spacing. arm, ang, lever, way: arm length, its angle, spring lever, direction. front: sprocket in front. teeth and pitch set the size of the sprocket
// sx, sz / ix, iz, ir: sprocket and idler. motion: 0 fixed, 1 crank, 2 slide, 3 tied to the first arm; px, pz: pivot of the crank, slide: angle. rc, rr, rz, rx: return rollers. link: 1 double pin. units, rolls: changes of single ones
const clean = v => Math.round(v * 1e4) / 1e4;
export const shape = t => {
  const front = t.drive === 'front', [s, i] = front ? [t.front, t.rear] : [t.rear, t.front], near = t.mass > 20 ? .165 : t.mass > 12 ? .13 : .1, teeth = Math.max(9, Math.round(2 * Math.PI * (s[2] + SHOE / 2) / near));
  return { r: t.size, n: t.n, sp: 1, arm: 1, ang: 0, lever: 1, way: 1, w: t.wide, gauge: GAUGE, front, teeth, pitch: clean(2 * Math.PI * (s[2] + SHOE / 2) / teeth), sx: Math.abs(s[0]), sz: s[1], ix: Math.abs(i[0]), iz: i[1], ir: i[2], motion: t.idler ? 3 : 0, px: .033, pz: .171, slide: 0,
    rc: t.top[0], rr: t.top[2] || .09, rz: clean((t.top[1] || t.size * 2 + .12) - (t.top[2] || .09)), rx: 0, link: /torsion|hydro|horstmann|vvss|hvss/.test(t.id) ? 1 : 0, horn: clean(Math.min(.085, t.size * .34)), units: {}, rolls: {} };
};
// puts every wheel of a unit at the same lift and returns where they end up
function lift(u, z) {
  u.q.fill(0);
  for (let it = 0; it < 14; ++it) { let off = 0; u.solve(); for (let i = 0; i < u.nw; ++i) { const e = Math.min(u.stops?.[1] ?? 9, Math.max(u.stops?.[0] ?? -9, z)) - (u.w[2 * i + 1] - u.w0[2 * i + 1]); let d = 1e-6; for (let n = 0; n < u.nq; ++n) d += u.Jw[n][2 * i + 1] ** 2; off = Math.max(off, Math.abs(e)); for (let j = 0; j < u.nq; ++j) { const l = u.limit?.[j]; u.q[j] += .8 * e * u.Jw[j][2 * i + 1] / d; if (l) u.q[j] = Math.min(l[1], Math.max(l[0], u.q[j])); } } if (off < 5e-4) break; }
  u.solve(); return Array.from({ length: u.nw }, (_, i) => [u.x + u.w[2 * i], u.w[2 * i + 1]]);
}
// outline of the parts of a unit in its present pose, as circles [x, z, r]. band: only what lies within this distance of the middle of the track
function outline(u, band = 9, only = -1) {
  const out = [], put = (b, p, r) => { const q = u.at(u.F, [b, p]); out.push([q[0] + u.x, q[1], r]); };
  for (const l of u.looks) {
    if (l.seat || (only >= 0 && l.b !== only) || l.k === 'bar' || [l.y ?? 0].flat().every(y => Math.abs(y) - (l.t ?? l.w ?? l.s?.[1] ?? .1) / 2 > band)) continue;
    if (l.k === 'plate') for (let i = 1; i < l.c.length; ++i) for (let k = 0; k <= 4; ++k) { const a = l.c[i - 1], c = l.c[i], t = k / 4; put(l.b, mix(a, c, t), a[2] + (c[2] - a[2]) * t); }
    else if (l.s) { const [a, , c] = l.s, r = Math.min(a, c) / 2, n = Math.ceil(Math.max(a, c) / (2 * r)); for (let k = 0; k < n; ++k) { const o = ((k + .5) / n - .5) * (Math.max(a, c) - 2 * r) * (n > 1 ? n / (n - 1) : 0); put(l.b, a > c ? [l.p[0] + o, l.p[1]] : [l.p[0], l.p[1] + o], r * 1.1); } }
    else if (l.k === 'leaf') put(l.b, l.from, .05);
    else if (l.p) put(l.b, l.p, l.r ?? .126); else if (l.a && l.k !== 'tube') for (let k = 0; k <= 4; ++k) { const a = u.at(u.F, l.a), c = u.at(u.F, l.c), t = k / 4; out.push([u.x + a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, l.r]); }
  }
  return out;
}
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export function build(t, g, sd = 0) {
  const tied = g.motion === 3 && !!t.idler && !g.front && (g.units[0]?.way ?? 1) * g.way > 0; g = { ...g, tied };
  const skew = (t.skew ?? 0) * (sd ? -.5 : .5), make = sp => (t.gaps?.length === g.n - 1 ? spread(t.gaps, sp) : even(g.n, t.step * sp)).map((x, i) => { const e = g.units[i]; return t.make(x + skew + (e?.x ?? 0), e ? { ...g, sp, arm: g.arm * (e.arm ?? 1), ang: g.ang + (e.ang ?? 0), way: g.way * (e.way ?? 1) } : { ...g, sp }, i, g.n); });
  // nothing may run through anything else: wheels that do not fit are spaced out, then the travel is cut where two would meet
  let units, sp = g.sp, ws; for (let k = 0; k < 40; ++k, sp *= 1.02) { units = make(sp); ws = units.flatMap((u, k) => Array.from({ length: u.nw }, (_, i) => ({ k, i, r: u.radii?.[i] ?? g.r, at: [u.x + u.w0[2 * i], u.w0[2 * i + 1]] }))).sort((a, b) => b.at[0] - a.at[0]); if (!ws.every((w, i) => !i || apart(w.at, ws[i - 1].at) > w.r + ws[i - 1].r + .004)) continue; const ends = [0, -.6 * t.droop, .6 * t.bump].map(z => units.map(u => u.nq ? lift(u, z) : [[u.x + u.w0[0], u.w0[1]]])); if (ws.every((w, i) => !i || ends.every(p => ends.every(q => apart(p[w.k][w.i], q[ws[i - 1].k][ws[i - 1].i]) > w.r + ws[i - 1].r + .003)))) break; }
  const step = .015, paths = new Map(), at = n => { if (!paths.has(n)) paths.set(n, units.map(u => u.nq ? lift(u, n * step) : [[u.x + u.w0[0], u.w0[1]]])); return paths.get(n); }, pos = (w, n) => at(n)[w.k][w.i], up = Math.ceil(t.bump / step), a = ws[0], b = ws[ws.length - 1];
  const solid = [0, up, -Math.ceil(t.droop / step)].flatMap(n => { at(n); return units.flatMap(u => { if (u.nq) lift(u, n * step); return outline(u); }); });
  // sprocket and idler: kept outside the last wheel over its whole travel
  const end = (w, s, x, z, r, gap) => { let d = Math.max(x, w.r - r + .03); for (let k = 0; k < 200 && (Array.from({ length: up + 1 }, (_, n) => n).some(n => apart([w.at[0] + s * d, z], pos(w, n)) < w.r + r + gap) || solid.some(c => apart([w.at[0] + s * d, z], c) < c[2] + r + gap / 2)); ++k) d += .01; return { x: w.at[0] + s * d, z, r, moved: d - x }; };
  const sprocket = (w, s) => end(w, s, g.sx, g.sz, g.teeth * g.pitch / (2 * Math.PI) - SHOE / 2, .07), idler = (w, s) => end(w, s, g.ix, g.iz, g.ir, .02), front = g.front ? sprocket(a, 1) : idler(a, 1), rear = g.front ? idler(b, -1) : sprocket(b, -1);
  // return rollers: evenly spread, or on the brackets where the real one has them there, then to the nearest place that is free of brackets, arms and lifted wheels
  const rollers = [], free = c => apart(c, [front.x, front.z]) > c[2] + front.r + .07 && apart(c, [rear.x, rear.z]) > c[2] + rear.r + .07 && rollers.every(o => apart(c, [o.x, o.z]) > c[2] + o.r + .01) && solid.every(o => apart(c, o) > c[2] + o[2] + .012) && ws.every(w => { for (let n = 0; n <= up; ++n) if (apart(c, pos(w, n)) < w.r + c[2] + .012) return false; return true; });
  let full = 0; for (let i = 0; i < g.rc; ++i) {
    const x0 = (t.seat !== undefined && g.rc === g.n ? units[i].x + t.seat : front.x + (rear.x - front.x) * (i + 1) / (g.rc + 1)) + g.rx + (g.rolls[i] ?? 0); let x = x0, z = g.rz, ok = false;
    search: for (let h = 0; h < 30; ++h) for (let k = 0; k < 60; ++k) { x = x0 + (k & 1 ? 1 : -1) * Math.ceil(k / 2) * .012; z = g.rz + h * .02; if (x < front.x && x > rear.x && free([x, z, g.rr])) { ok = true; break search; } }
    if (!ok) { if (++full > 2) break; continue; }    // no room left
    rollers.push({ x, z, r: g.rr, seat: t.seat !== undefined && Math.hypot(x - x0, z - t.top[1] + t.top[2]) < .006 && g.rc === g.n && !g.rx && !g.rolls[i], moved: Math.hypot(x - x0, z - g.rz) });
  }
  const fits = (n, lo, hi) => ws.every((w, i) => { const p = pos(w, n); for (const o of [ws[i - 1], ws[i + 1]]) if (o) for (let m = lo; m <= hi; ++m) if (apart(p, pos(o, m)) < w.r + o.r + .002) return false; for (const [e, c] of [[front, g.front ? .065 : .01], [rear, g.front ? .01 : .065], ...rollers.map(r => [r, .004])]) if (apart(p, [e.x, e.z]) < w.r + e.r + c) return false; return true; });
  let lo = 0, hi = 0; if (units.some(u => u.nq)) for (let k = 0, A = 1, B = 1; k < 32 && (A || B); ++k) { if (A && hi < 30 && fits(hi + 1, lo, hi + 1)) ++hi; else A = 0; if (B && lo > -20 && fits(lo - 1, lo - 1, hi)) --lo; else B = 0; }
  for (const [k, u] of units.entries()) { u.room = [Math.min(-.005, lo * step), Math.max(.005, hi * step)]; u.path = Array.from({ length: u.nw }, (_, i) => Array.from({ length: hi - lo + 1 }, (_, n) => at(lo + n)[k][i])); u.q.fill(0); u.solve(); }
  const caps = units.flatMap(u => outline(u, g.w / 2, 0)).filter(c => c[1] + c[2] > g.r).map(([x, z, r]) => ({ x, z, r })), rig = { units, front, rear, rollers, caps, drive: g.front ? 'front' : 'rear', r: g.r, w: g.w, gauge: g.gauge, room: [lo * step, hi * step], spaced: sp / g.sp, damped: (k, n) => k < (t.ends?.[0] ?? n) || k >= n - (t.ends?.[1] ?? 0) };
  const c = g.front ? rear : front, out = g.front ? -1 : 1, I0 = [c.x, c.z]; rig.motion = tied ? 3 : g.motion === 3 ? 0 : g.motion;
  if (rig.motion === 1) { const H = [I0[0] + out * g.px, I0[1] + g.pz], L = apart(H, I0) || 1, s = Math.sign((I0[1] - H[1]) * -out) || 1; rig.crank = { H, I0, turn: 0 }; rig.idler = (u, take) => turn(I0, H, rig.crank.turn = s * take / L); }    // outwards tightens
  else if (rig.motion === 2) { const e = [out * Math.cos(g.slide * deg), Math.sin(g.slide * deg)]; rig.rail = { I0, e }; rig.idler = (u, take) => [I0[0] + e[0] * take, I0[1] + e[1] * take]; }
  else if (tied) {                                                               // the idler sits on a crank; a rod of fixed length ties that crank to the first road arm
    const P = units[0].bodies[1], H = [c.x - .15, c.z + .13], eye = [1, [P[0] * .57, P[1] * .53]], e0 = [c.x - .22, c.z], p0 = [units[0].x + eye[1][0], eye[1][1]], rod = apart(e0, p0), h = apart(e0, H), a0 = Math.atan2(e0[1] - H[1], e0[0] - H[0]);
    rig.link = { H, e0, I0, turn: 0, eye, from: p0 };
    rig.idler = units => { const u = units[0], p = u.at(u.F, eye); p[0] += u.x; const dx = p[0] - H[0], dz = p[1] - H[1], D = Math.hypot(dx, dz), c = Math.min(1, Math.max(-1, (h * h + D * D - rod * rod) / (2 * h * D))), base = Math.atan2(dz, dx), s = [base + Math.acos(c), base - Math.acos(c)], near = v => Math.abs(Math.atan2(Math.sin(v - a0), Math.cos(v - a0))), a = near(s[0]) < near(s[1]) ? s[0] : s[1], q = Math.max(-.6, Math.min(.6, Math.atan2(Math.sin(a - a0), Math.cos(a - a0)))); rig.link.turn = q; rig.link.from = p; return turn(I0, H, q); };
  }
  return rig;
}
export const settings = t => ({ mass: t.mass * 1000, freq: t.freq, zeta: t.zeta, rebound: 1.6, friction: t.rub ?? .04, prog: t.prog, bump: t.bump, droop: t.droop, tension: t.tension ?? .05, grip: 1, power: 22, height: 0, nose: 0, lean: 0, damped: t.damped, take: 0, over: false, weight: t.mass * 1000, down: 0, air: 0, share: .5 });
