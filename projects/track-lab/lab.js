import { makeView } from './render.js';
import { start, block, Field, pilot, route, COURSE, RIG } from './field.js';
import { Tank } from './core.js';
import { TYPES, shape, settings, build } from './types.js';
import { assemble, place } from './parts.js';
import { sidebar, keyTaken } from '../blender-ui/ui.js';

const MAPS = ['Track Course', 'Road', 'Dirt Trail', 'Rock Field', 'Mountain', 'Post Rig'], POSTS = ['Heave', 'Roll', 'Pitch', 'Wave', 'Twist', 'Single'], GROUND = '../suspension-lab/';
// name, offset from the middle of the hull (times half the length, half the width, metres), heading, pitch, distance per metre of length, steady
const VIEWS = [['Chase', [0, 0, .5], 32, -16, 1.75, 0], ['Side', [0, 0, .25], 90, -4, 1.32, 1], ['Close Side', [.32, 1, .15], 78, -7, .55, 1], ['Inside', [.25, .6, .15], -62, -14, .62, 1], ['Front', [1, 0, .2], 160, -12, .85, 1], ['Rear', [-1, 0, .2], 20, -12, .85, 1], ['Top', [0, 0, 0], 0, -88, 1.5, 1], ['Below', [0, 0, 0], 35, 12, 1, 1]];
const $ = s => document.querySelector(s), Q = new URLSearchParams(location.search), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), rad = Math.PI / 180;
const U = { type: 0, map: 0, rough: 1, relief: 1, stone: .5, speed: 20, time: 1, pilot: false, paused: false, lines: false, paths: false, pick: 1, roll: 1, panel: true, view: 0, post: 3, amp: 90, freq: .6, wheel: 1, hold: false, track: true, wheels: true };
const setups = TYPES.map(t => ({ g: shape(t), S: settings(t) })), cur = () => TYPES[U.type], g = () => setups[U.type].g, S = () => setups[U.type].S;
const canvas = $('canvas'), coarse = matchMedia('(pointer:coarse)').matches, low = Q.has('low') ? Q.get('low') !== '0' : coarse;
const die = e => { console.error(e); $('#load').hidden = false; $('#load').classList.add('err'); $('#msg').textContent = e.message ?? e; };
const bar = (t, k) => { $('#msg').textContent = t; $('#bar i').style.width = k * 100 + '%'; };

// ---------------------------------------------------------------- ground module and workers
bar('Loading ground', .05);
let view; try { view = makeView(canvas, low); } catch (e) { die(e); throw e; }
const code = await fetch(GROUND + 'lab.wasm').then(r => { if (!r.ok) throw Error('lab.wasm ' + r.status); return r.arrayBuffer(); }).then(b => WebAssembly.compile(b)).catch(e => { die(e); throw e; });
const m = await start(code), mem = (T, p, n) => new T(m.memory.buffer, p, n);
const spawn = () => { const w = new Worker('worker.js', { type: 'module' }); w.postMessage({ module: code }); w.onerror = e => die(Error('Worker error: ' + e.message)); return w; };
const cores = navigator.hardwareConcurrency || 4, crew = Array.from({ length: clamp(cores - 2, 2, 6) }, spawn);

// 64 x 64 blocks made by the workers, for the picture and for the belts alike
const T = 64, land = { gen: 0, map: -1, relief: 1, rough: 1, want: null, queue: [], have: [], loading: true, busy: new Map(crew.map(w => [w, 0])) };
let field = new Field(m, COURSE), tank = null, kit = null, first = true, cut = true;
const wrap = (v, n) => ((v % n) + n) % n, blockSize = L => 8 * 2 ** L;
const near = (L, x, y, r) => { const s = blockSize(L), cx = Math.round(x / s), cy = Math.round(y / s), o = []; for (let j = cy - r; j < cy + r; ++j) for (let i = cx - r; i < cx + r; ++i) o.push([L, i, j]); return o; };
function put(out) { mem(Uint8Array, m.tile_out(), 98304).set(new Uint8Array(out)); }
function show(L, i, j) { const p = m.tile_out(); view.upload(L, wrap(i, 8) * T, wrap(j, 8) * T, T, mem(Float32Array, p, 8192), mem(Uint16Array, p + 32768, 16384), mem(Uint8Array, p + 65536, 16384), mem(Uint16Array, p + 81920, 8192)); }
function pump() { for (let round = 0; round < 2; ++round) for (const w of crew) if (land.busy.get(w) <= round && land.queue.length) { land.busy.set(w, land.busy.get(w) + 1); w.postMessage({ gen: land.gen, block: land.queue.shift() }); } }
function ground() {
  land.gen++; land.queue = []; land.loading = true; const kind = U.map; if (kind === RIG) return settle({ kind });
  for (const w of crew) w.postMessage({ land: [kind, U.stone, 1, 1] }); const same = kind === land.map && tank;
  land.want = { kind, stone: U.stone, coarse: [], close: [], stage: 0, x: same ? tank.X[0] : 0, y: same ? tank.X[1] : route(kind, 0) };
  for (let j = 0; j < 8; ++j) for (let i = 0; i < 8; ++i) land.queue.push([3, i, j]); pump();
}
for (const w of crew) w.onmessage = ({ data: d }) => {
  if (d.ready) return; land.busy.set(w, land.busy.get(w) - 1);
  if (d.gen === land.gen) {
    const [L, i, j] = d.block, a = land.want;
    if (a) {
      (a.stage ? a.close : a.coarse).push(d); if (first) bar('Building terrain', .3 + .65 * (a.coarse.length + a.close.length) / 100);
      if (!a.stage && a.coarse.length === 64) {                                  // the whole map at 1 m is in: the workers need it for the shading of the finer blocks
        a.stage = 1; const c = new Float32Array(512 * 512 * 2); for (const { block: [, x, y], out } of a.coarse) { const h = new Float32Array(out, 0, 8192); for (let r = 0; r < T; ++r) c.set(h.subarray(r * 128, r * 128 + 128), ((y * T + r) * 512 + x * T) * 2); }
        for (const v of crew) v.postMessage({ land: [a.kind, a.stone, 1, 1], coarse: c }); land.queue = near(0, a.x, a.y, 3);
      } else if (a.stage && a.close.length === 36) settle(a);
    } else if (land.have[L]?.[wrap(j, 8) * 8 + wrap(i, 8)] === i + ',' + j) { put(d.out); show(L, i, j); if (!L) field.feed(i, j, d.out); }
  }
  pump();
};
function settle(a) {                                                             // swap the finished ground in
  const same = a.kind === land.map; land.map = a.kind; land.want = null; if (!same) { land.rough = U.rough; land.relief = U.relief; } land.have = [[], [], []];
  if (a.kind === RIG) { const z = new Uint8Array(512 * 512 * 8); for (let L = 0; L < 7; ++L) view.upload(L, 0, 0, 512, new Float32Array(z.buffer), new Uint16Array(z.buffer.slice(0)), z.subarray(0, 1 << 20), null); view.range([0, 0], [0, 0]); }
  else {
    m.land(a.kind, a.stone, land.relief, land.rough); field = new Field(m, a.kind); field.relief = land.relief; field.rough = land.rough; const lo = [1e9, 1e9], hi = [-1e9, -1e9];
    for (const { block: [, i, j], out } of a.coarse) { put(out); show(3, i, j); m.coarse_put(i, j); const h = new Float32Array(out, 0, 8192); for (let k = 0; k < 8192; ++k) { const c = k & 1; if (h[k] < lo[c]) lo[c] = h[k]; if (h[k] > hi[c]) hi[c] = h[k]; } }
    view.range([lo[0], lo[1] - 1], [hi[0], hi[1] + 1]);
    for (let L = 4; L < 7; ++L) { m.mip(L); const p = m.big(), n = 512 * 512; view.upload(L, 0, 0, 512, mem(Float32Array, p, n * 2), mem(Uint16Array, p + n * 8, n * 4), mem(Uint8Array, p + n * 16, n * 4), null); }
    stream(a.x, a.y); for (const { block: [, i, j], out } of a.close) { put(out); show(0, i, j); field.feed(i, j, out); }
    const done = new Set(a.close.map(d => d.block.join())); land.queue = land.queue.filter(b => !done.has(b.join())); pump();
  }
  land.loading = false; rebuild(same); refresh();
}
function stream(x, y) {                                                          // keep 8 x 8 blocks of levels 0-2 around the tank; a rough stand-in shows until the real block arrives
  const add = []; for (let L = 0; L < 3; ++L) for (const [, i, j] of near(L, x, y, 4)) { const k = wrap(j, 8) * 8 + wrap(i, 8), id = i + ',' + j; if (land.have[L][k] === id) continue; land.have[L][k] = id; m.fill(L, i, j); show(L, i, j); add.push([L, i, j]); }
  if (!add.length) return; const far = ([L, i, j]) => { const s = blockSize(L); return Math.hypot((i + .5) * s - x, (j + .5) * s - y) / 2 ** L + L * 6; };
  land.queue = [...land.queue, ...add].filter(([L, i, j]) => land.have[L][wrap(j, 8) * 8 + wrap(i, 8)] === i + ',' + j).sort((a, b) => far(a) - far(b)); pump();
}

// ---------------------------------------------------------------- the post rig: one post under every wheel
const rig = { t: 0, amp: 0, at: () => 0 };
function posts(sd, i) {
  const s = tank.side[sd], n = s.wheels.length, w = s.wheels[i], x = (w.u.x + w.u.w0[2 * w.i] - tank.cg) / tank.len * 2, a = rig.amp, p = rig.t, e = sd ? -1 : 1, base = .6 + (w.u.w0[2 * w.i + 1] - w.r + tank.rig[0].r);
  return base + a * [() => Math.sin(p), () => e * Math.sin(p), () => x * Math.sin(p), () => Math.sin(p - i * Math.PI * 2 / Math.max(3, n * .6)), () => e * x * Math.sin(p), () => sd === 0 && i === clamp(U.wheel, 1, n) - 1 ? 1 - Math.cos(p) : 0][U.post]();
}
const world = { at: (x, y) => land.map === RIG ? 0 : field.at(x, y), get pad() { return land.map === RIG && tank ? posts : null; } };

// ---------------------------------------------------------------- vehicle
function rebuild(stay = true) {                                                  // new parts; same place if asked
  const old = tank, s = old && stay && land.map !== RIG ? [old.X[0], old.X[1], old.yaw] : land.map === RIG ? [0, 0, 0] : [0, route(land.map, 0), Math.atan2(route(land.map, 2) - route(land.map, 0), 2)];
  tank = null; tank = new Tank(sd => build(cur(), g(), sd), S(), world); tank.place(...s); tank.hold = false; kit = assemble(tank, cur(), g()); view.setMeshes(kit.meshes); rig.amp = 0; rig.t = 0; cut ||= !stay; settleDown();
}
function settleDown() { const t = rig.amp; rig.amp = 0; for (let i = 0; i < 700; ++i) tank.step({ v: [0, 0], limit: [1e9, 1e9] }); rig.amp = t; vib.length = 0; }
const vib = [];                                                                  // the last 2 s of hull acceleration
const home = () => { rebuild(false); cut = true; }, tune = () => tank?.tune();
const setType = k => { U.type = (k + TYPES.length) % TYPES.length; if (!land.loading) rebuild(); fresh(); refresh(); }, setMap = k => { U.map = k; ground(); refresh(); };

// ---------------------------------------------------------------- comparison runs
const results = []; let measuring = '';
function measure(all) {
  if (measuring || land.loading || land.map === RIG) return; const runs = all ? TYPES.map((_, i) => i) : [U.type], out = Array(runs.length), n = Math.min(runs.length, clamp(cores - 2, 1, 6)), map = MAPS[land.map], speed = U.speed; let at = 0, done = 0;
  const job = { kind: land.map, relief: land.relief, rough: land.rough, speed: speed / 3.6 }; measuring = `Measuring 0/${runs.length}`; refresh();
  for (let k = 0; k < n; ++k) {
    const w = spawn(), go = () => { if (at < runs.length) { const index = at++, type = runs[index]; w.postMessage({ index, run: { ...job, type, g: { ...setups[type].g }, S: { ...setups[type].S } } }); } else w.terminate(); }; w.postMessage({ land: [land.map, U.stone, 1, 1] });
    w.onmessage = ({ data: d }) => {
      if (d.ready) return go(); const i = runs[d.index], t = TYPES[i], base = { ...shape(t), ...settings(t) }, now = { ...setups[i].g, ...setups[i].S }, v = [...d.result], ok = v.pop(); out[d.index] = { name: t.name + (Object.keys(base).some(k => JSON.stringify(base[k]) !== JSON.stringify(now[k])) ? ' [Changed]' : '') + (ok ? '' : ' (Rolled)'), map: `${map}, ${speed} km/h`, v };
      measuring = `Measuring ${++done}/${runs.length}`; go(); if (done === runs.length) { if (all) results.length = 0; results.push(...out); while (results.length > 15) results.shift(); measuring = ''; table(); } refresh();
    };
  }
}
const COLS = [['Vibration', v => v.toFixed(3) + ' g'], ['Peak', v => v.toFixed(1) + ' g'], ['Load Var.', v => v.toFixed(0) + ' %'], ['Pitch Range', v => v.toFixed(1) + '°'], ['Travel Range', v => v.toFixed(0) + ' mm']];
function table() {
  $('#table').hidden = !results.length; if (!results.length) return; const lo = COLS.map((_, c) => Math.min(...results.map(r => r.v[c]))), hi = COLS.map((_, c) => Math.max(...results.map(r => r.v[c]))), mix = k => `rgb(${[[89, 217, 128], [255, 148, 52]].reduce((a, b) => a.map((v, i) => Math.round(v + (b[i] - v) * k)))})`;
  $('#table table').innerHTML = `<thead><tr><th>Type<th>Map${COLS.map(c => `<th>${c[0]}`).join('')}</thead><tbody>` + results.map(r => `<tr><td>${r.name}<td>${r.map}${r.v.map((v, c) => `<td${results.length > 1 && c < 4 ? ` style="color:${mix((v - lo[c]) / Math.max(1e-6, hi[c] - lo[c]))}"` : ''}>${COLS[c][1](v)}`).join('')}`).join('') + '</tbody>';
}

// ---------------------------------------------------------------- panel
const ui = sidebar($('#ui'), 'Track Lab'), { refresh, el } = ui, only = (e, f) => ui.sync.push(() => { e.hidden = !f(cur()); });
const setView = k => { U.view = k; cam.yaw = cam.pitch = 0; cam.zoom = 1; cut = true; }, nextView = (d = 1) => setView((U.view + d + VIEWS.length) % VIEWS.length), slow = () => { U.time = U.time > .5 ? .2 : U.time > .1 ? .05 : 1; };
const fresh = () => { U.pick = clamp(U.pick, 1, g().n); U.roll = clamp(U.roll, 1, Math.max(1, g().rc)); U.wheel = clamp(U.wheel, 1, tank?.side[0].wheels.length ?? 1); };
{
  const t = ui.category('tune', 'Vehicle'), c = ui.category('gear', 'Parts'), s = ui.category('susp', 'Suspension'), b = ui.box(s, 'Track Suspension'); ui.choice(b, 'Type', TYPES.map((t, i) => [i, t.name, t.text]), () => U.type, setType); ui.info(b, () => `${cur().group}, as on the ${cur().on}`); ui.info(b, () => cur().text);
  { const e = b.querySelector('select'), G = (label, v) => { const o = document.createElement('optgroup'); o.label = label; o.append(...[...e.options].filter(p => !!TYPES[p.value].variant === v)); e.append(o); }; G('Main Types', false); G('Variants', true); }
  // length sliders show millimetres and keep metres. Everything below the line is built again when it moves
  const mm = (to, name, lo, hi, step, get, set, tip) => ui.slider(to, name, lo, hi, step, () => get() * 1000, v => set(v / 1000), [0, ' mm'], null, tip);
  TYPES.forEach((t, i) => {                                                      // the sliders a type has depend on its parts
    const q = ui.box(s, 'Arms'), G = () => setups[i].g, go = k => v => { G()[k] = v; if (U.type === i) rebuild(); }; only(q, c => c === t && (t.arm || t.lever)); const base = { torsion: [.42, .19], hydro: [.42, .19], christie: [.24, .06], churchill: [.155, .085] }[t.id];
    if (base) { const L = Math.hypot(...base), A = Math.atan2(...base) / rad; mm(q, 'Arm Length', Math.round(L * (t.id === 'churchill' ? 950 : 700)), Math.round(L * (t.id === 'churchill' ? 1120 : 1300)), 1, () => G().arm * L, v => go('arm')(v / L), 'From the axle of the road wheel to the hinge on the hull'); ui.slider(q, 'Arm Angle', Math.round(A - 20), Math.round(A + 20), 1, () => A + G().ang, v => go('ang')(v - A), [0, '°'], null, 'From the axle to the hinge: 0 is straight up, 90 is level'); }
    if (t.lever) ui.slider(q, 'Spring Lever', .8, 1.25, .01, () => G().lever, go('lever'), [2, ' x'], null, 'Moves the point where the arm works the spring');
    if (t.way) ui.expand(q, 'Arms', [[1, 'Trailing'], [-1, 'Leading']], () => G().way, go('way'));
  });
  ui.button(ui.row(s), 'Reset This Type', () => { const t = cur(); Object.assign(g(), shape(t)); Object.assign(S(), settings(t)); rebuild(); });

  {                                                                              // the running gear, in the manner of the Track Gen add-on
    const f = (k, v) => { g()[k] = v; rebuild(); }, m = (to, name, k, lo, hi, step = 5, tip) => mm(to, name, lo, hi, step, () => g()[k], v => f(k, v), tip), moved = (to, o) => ui.info(to, () => { const e = tank && o(tank.rig[0]), v = e ? Math.max(0, ...[e].flat().map(e => e.moved)) : 0; return v > .006 ? `Kept clear of the other parts: moved ${Math.round(v * 1000)} mm` : ''; });
    const a = ui.box(c, 'Sprocket'); ui.expand(a, 'Position', [[false, 'Rear'], [true, 'Front']], () => g().front, v => f('front', v)); ui.number(a, 'Teeth', 5, () => g().teeth, v => f('teeth', v), 'With the pitch of the track they set the size'); m(a, 'Offset X', 'sx', 300, 1600, 10, 'Outwards from the last road wheel'); m(a, 'Height', 'sz', -100, 1400, 10, 'Above the axles of the road wheels'); moved(a, r => r[r.drive]);
    const b = ui.box(c, 'Idler'); m(b, 'Radius', 'ir', 100, 500); m(b, 'Offset X', 'ix', 300, 1600, 10, 'Outwards from the last road wheel'); m(b, 'Height', 'iz', -100, 1400, 10, 'Above the axles of the road wheels'); moved(b, r => r[r.drive === 'rear' ? 'front' : 'rear']);
    ui.expand(b, 'Motion', [[0, 'Fixed'], [1, 'Crank'], [2, 'Slide']], () => tank?.rig[0].motion ?? 0, v => f('motion', v)); const tie = ui.row(b); ui.button(tie, 'Tied to First Arm', () => f('motion', 3), () => tank?.rig[0].motion === 3, 'A rod from the first arm turns the crank of the idler, so the track stays tight'); ui.sync.push(() => { tie.hidden = !cur().idler || g().front; });
    const k = el('div'), l = el('div'), z = el('div'); b.append(k, l, z); m(k, 'Pivot X', 'px', -200, 200, 1); m(k, 'Pivot Z', 'pz', -300, 300, 1); ui.slider(l, 'Slide Angle', -90, 90, 1, () => g().slide, v => f('slide', v), [0, '°'], null, '0 is outwards, 90 is up'); mm(z, 'Tension', -150, 150, 1, () => S().take, v => { S().take = v; }, 'Moves the idler: outwards pulls the track tight, inwards lets it hang'); ui.sync.push(() => { const v = tank?.rig[0].motion; k.hidden = v !== 1; l.hidden = v !== 2; z.hidden = v !== 1 && v !== 2; });
    const w = ui.box(c, 'Road Wheels'); TYPES.forEach((t, i) => { const e = el('div'); w.append(e); only(e, c => c === t); ui.number(e, /Bogie/.test(t.group) ? 'Bogies' : 'Count', 1, () => setups[i].g.n, v => f('n', v)); mm(e, 'Radius', Math.round(t.size * 700), Math.round(t.size * 1250), 1, () => setups[i].g.r, v => f('r', v)); mm(e, 'Spacing', Math.round(t.step * 900), Math.round(t.step * 1500), 1, () => setups[i].g.sp * t.step, v => f('sp', v / t.step)); });
    ui.info(w, () => { const r = tank?.rig[0]; return !r ? '' : (r.spaced > 1.001 ? `Spaced out ${Math.round((r.spaced - 1) * 100)} % so the wheels do not touch. ` : '') + (cur().id !== 'rigid' && (r.room[1] < S().bump - .008 || -r.room[0] < S().droop - .008) ? `Room for ${Math.round(r.room[1] * 1000)} mm up and ${Math.round(-r.room[0] * 1000)} mm down` : ''); });
    const x = ui.box(c, 'Single Wheel or Bogie'), one = (k, d) => () => g().units[U.pick - 1]?.[k] ?? d, put = k => v => { (g().units[U.pick - 1] ??= {})[k] = v; rebuild(); }; ui.number(x, 'Number from the Front', 1, () => U.pick, v => { U.pick = clamp(v, 1, g().n); }); mm(x, 'Offset X', -300, 300, 1, one('x', 0), put('x'), 'Forwards'); const arm = el('div'); x.append(arm); only(arm, c => c.arm); ui.slider(arm, 'Arm Length', .7, 1.3, .01, one('arm', 1), put('arm'), [2, ' x']); ui.slider(arm, 'Arm Angle', -20, 20, 1, one('ang', 0), put('ang'), [0, '°'], null, 'Added to the angle of all arms'); const flip = el('div'); x.append(flip); only(flip, c => c.way); ui.expand(flip, 'Arm', [[1, 'Same'], [-1, 'Flipped']], one('way', 1), put('way')); ui.button(ui.row(x), 'Reset All Single Changes', () => f('units', {}));
    const o = ui.box(c, 'Return Rollers'); ui.number(o, 'Count', 0, () => g().rc, v => f('rc', v)); m(o, 'Radius', 'rr', 40, 250); m(o, 'Height', 'rz', 250, 1500, 5, 'Above the axles of the road wheels'); m(o, 'Offset X', 'rx', -500, 500, 5, 'Forwards, all of them'); const rl = el('div'); o.append(rl); ui.sync.push(() => { rl.hidden = !g().rc; }); ui.number(rl, 'Number from the Front', 1, () => U.roll, v => { U.roll = clamp(v, 1, Math.max(1, g().rc)); }); mm(rl, 'Its Offset X', -500, 500, 5, () => g().rolls[U.roll - 1] ?? 0, v => { g().rolls[U.roll - 1] = v; rebuild(); }); moved(o, r => r.rollers); ui.info(o, () => tank && tank.rig[0].rollers.length < g().rc ? `There is room for ${tank.rig[0].rollers.length}` : '');
    const h = ui.box(c, 'Track'); ui.expand(h, 'Link', [[0, 'Single Pin'], [1, 'Double Pin']], () => g().link, v => f('link', v)); mm(h, 'Pitch', 70, 260, 1, () => g().pitch, v => f('pitch', v), 'Length of one shoe'); TYPES.forEach((t, i) => { const e = el('div'); h.append(e); only(e, c => c === t); mm(e, 'Shoe Width', Math.round(t.wide * (t.horn ? 950 : 750)), Math.round(t.wide * 1300), 1, () => setups[i].g.w, v => f('w', v)); }); m(h, 'Horn Height', 'horn', 0, 120, 1); m(h, 'Distance Between Tracks', 'gauge', 1600, 3400, 10, 'From middle to middle'); ui.info(h, () => kit ? `${kit.count} shoes per side` : '');
    ui.button(ui.row(c), 'Reset Parts', () => { const e = shape(cur()); for (const k of ['arm', 'ang', 'lever', 'way']) e[k] = g()[k]; Object.assign(g(), e); S().take = 0; rebuild(); });
  }

  const q = (to, n, k, lo, hi, step, u, tip) => ui.slider(to, n, lo, hi, step, () => S()[k], v => { S()[k] = v; tune(); }, u, null, tip), moves = c => c.id !== 'rigid';
  const t1 = ui.box(t, 'Springs'), t2 = ui.box(t, 'Dampers'), t3 = ui.box(t, 'Height Control'), t4 = ui.box(t, 'Body and Drive'); only(t1, moves); only(t2, moves); only(t3, c => c.height);
  q(t1, 'Spring', 'freq', .6, 3, .01, [2, ' Hz'], 'How fast the hull bounces on its springs. Higher is stiffer'); q(t1, 'Stiffens', 'prog', 0, 4, .05, [2, ''], 'How much stiffer the spring gets near full travel'); q(t1, 'Bump Travel', 'bump', .03, .45, .005, [3, ' m']); q(t1, 'Rebound Travel', 'droop', .02, .3, .005, [3, ' m']);
  q(t2, 'Damping Ratio', 'zeta', 0, 1, .01, [2, '']); q(t2, 'Rebound Share', 'rebound', .5, 4, .05, [2, ' x'], 'Damping on the way out compared with the way in'); q(t2, 'Dry Friction', 'friction', 0, .3, .005, [3, ''], 'Rubbing leaves, pads and volutes');
  const ends = el('div'); t2.append(ends); only(ends, c => c.ends); ui.expand(ends, 'Damped', [[1, 'As Built'], [0, 'All Wheels']], () => S().damped, v => { S().damped = v; tune(); }); ui.info(t2, () => settings(cur()).zeta ? cur().ends ? 'The real one has shock absorbers only at the ends' : 'The real one has shock absorbers on every unit' : 'The real one has no shock absorbers, only friction. Raise the ratio to see what they would do');
  q(t3, 'Height', 'height', -.12, .12, .005, [3, ' m']); q(t3, 'Nose Up', 'nose', -.12, .12, .005, [3, ' m']); q(t3, 'Lean', 'lean', -.1, .1, .005, [3, ' m']);
  ui.slider(t4, 'Mass', 4, 70, .5, () => S().mass / 1000, v => { S().mass = v * 1000; tune(); }, [1, ' t'], null, 'The springs are fitted to this mass'); q(t4, 'Track Tension', 'tension', 0, .2, .005, [3, ' x'], 'Share of the vehicle weight'); q(t4, 'Grip', 'grip', .3, 2, .01, [2, ' x']); q(t4, 'Engine Power', 'power', 5, 50, 1, [0, ' hp/t']);

  const t5 = ui.box(t, 'Override'), load = el('div'); ui.check(t5, 'Override Weight and Load', () => S().over, v => { S().over = v; tune(); }, 'The springs stay as they are, so the tank sinks or rises with the load'); t5.append(load); ui.sync.push(() => { load.hidden = !S().over; });
  ui.number(load, 'Weight (kg)', 500, () => S().weight, v => { S().weight = Math.max(v, Math.ceil(S().mass * .1)); tune(); }, 'Real weight, from a tenth of the mass the springs are made for'); ui.number(load, 'Downforce (kN)', 0, () => S().down, v => { S().down = v; }, '10 kN presses like one more tonne'); ui.expand(load, 'Acts', [[0, 'Always'], [1, 'With Speed']], () => S().air, v => { S().air = v; }); ui.slider(load, 'On the Front', 0, 100, 1, () => S().share * 100, v => { S().share = v / 100; }, [0, ' %'], null, 'Where the downforce presses: 50 is the middle');
  ui.info(load, () => `${S().air ? 'Downforce is full at 60 km/h and grows with the square of the speed. ' : ''}The springs stay made for ${(S().mass / 1000).toFixed(1)} t`);

  const l = ui.category('land', 'Terrain'), form = ui.box(l, 'Ground'), bench = ui.box(l, 'Rig'); ui.choice(form, 'Map', MAPS.map((n, i) => [i, n]), () => U.map, setMap); const a = el('div'); form.append(a); ui.sync.push(() => { a.hidden = U.map === RIG; bench.hidden = U.map !== RIG; });
  ui.info(form, () => ['Logs, uneven logs, washboard, step, trench, ramp and long waves, every 128 m. The lanes to the sides repeat one of them', 'Paved, with bends', 'Loose surface with ruts and holes', 'Open ground with stones', 'Steep and rough', 'One post under every wheel'][U.map]);
  ui.slider(a, 'Roughness', 0, 2.5, .01, () => U.rough, v => U.rough = v, [2, ' x']); const r = el('div'); a.append(r); ui.sync.push(() => { r.hidden = U.map === COURSE; }); ui.slider(r, 'Relief', 0, 1.5, .01, () => U.relief, v => U.relief = v, [2, ' x']); ui.slider(r, 'Stone Size', .2, 1.1, .01, () => U.stone, v => U.stone = v, [2, ' m'], () => { if (U.map !== RIG) ground(); });
  ui.choice(bench, 'Motion', POSTS.map((n, i) => [i, n]), () => U.post, i => { U.post = i; rig.amp = 0; }); const pick = el('div'); bench.append(pick); ui.sync.push(() => { pick.hidden = U.post !== 5; }); ui.number(pick, 'Wheel', 1, () => U.wheel, v => { U.wheel = clamp(v, 1, tank.side[0].wheels.length); });
  ui.slider(bench, 'Amplitude', 0, 200, 1, () => U.amp, v => U.amp = v, [0, ' mm']); ui.slider(bench, 'Frequency', .1, 8, .1, () => U.freq, v => U.freq = v, [1, ' Hz']); ui.check(bench, 'Hold Hull', () => U.hold, v => U.hold = v, 'The hull stays still, so only the mechanism moves');

  const v = ui.box(ui.category('see', 'View')); ui.choice(v, 'Camera', VIEWS.map((k, i) => [i, k[0]]), () => U.view, setView); ui.expand(v, 'Time', [[1, '100 %'], [.2, '20 %'], [.05, '5 %']], () => U.time, k => U.time = k);
  ui.check(v, 'Show Track', () => U.track, k => U.track = k, 'K'); ui.check(v, 'Show Wheels', () => U.wheels, k => U.wheels = k, 'J'); ui.check(v, 'Show Links and Forces', () => U.lines, k => U.lines = k, 'L'); ui.check(v, 'Show Wheel Travel', () => U.paths, k => U.paths = k, 'M. The line each axle follows from full rebound to full bump'); ui.check(v, 'Paused', () => U.paused, k => U.paused = k, 'P');

  const n = ui.category('info', 'Info'), live = ui.section(n, 'Live Values'), runs = ui.section(n, 'Auto Drive Comparison'); live.append($('#nums'), $('#more')); ui.info(runs, 'Drives the same track for 20 s at the set speed and compares');
  const cr = ui.row(runs), one = ui.button(cr, () => measuring || 'This Type', () => measure(false)), all = ui.button(cr, `All ${TYPES.length} Types`, () => measure(true)); ui.sync.push(() => { one.disabled = all.disabled = !!measuring || land.loading || U.map === RIG; });
  const go = ui.row(ui.drive); go.classList.add('tall'); ui.button(go, () => U.pilot ? '❚❚  Auto Drive' : '▶  Auto Drive', () => U.pilot = !U.pilot, () => U.pilot, 'F'); ui.button(go, '↺  Recover', () => rebuild(), null, 'R');
  ui.slider(ui.drive, 'Speed', 3, 60, 1, () => U.speed, v => U.speed = v, [0, ' km/h']); ui.button(ui.row(ui.drive), 'Back to Start', home, null, 'Backspace'); $('#open').onclick = () => panel(!U.panel);
}
$('#clear').onclick = () => { results.length = 0; table(); };
let cells = [], cellsFor = null;
function numbers() {
  const set = (e, t) => { if (e.textContent !== t) e.textContent = t; }, bench = land.map === RIG;
  set($('#speed'), land.loading ? 'Building terrain' : bench ? MAPS[RIG] : `${Math.abs(tank.speed * 3.6).toFixed(0)} km/h`); set($('#gear'), `${cur().name}${U.paused ? '  Paused' : U.pilot && !bench ? '  Auto' : ''}`); if (!U.panel || !tank) return;
  if (cellsFor !== tank) {
    cellsFor = tank; cells = []; const t = $('#nums'), h = el('tr'), h2 = el('tr'); t.textContent = ''; h.append(el('th')); for (const n of ['Left', 'Right']) { const e = el('th', '', n); e.colSpan = 2; h.append(e); } h2.append(el('th', '', 'Wheel'), ...['mm', 'kN', 'mm', 'kN'].map(n => el('th', '', n))); t.append(h, h2);
    tank.side[0].wheels.forEach((_, i) => { const tr = el('tr'); tr.append(el('th', '', i + 1)); for (const s of [0, 1]) for (const k of [0, 1]) { const d = el('td'); tr.append(d); cells.push([d, s, i, k]); } t.append(tr); });
  }
  for (const [d, s, i, k] of cells) { const w = tank.side[s].wheels[i]; set(d, k ? (w.N / 1000).toFixed(1) : ((w.u.w[2 * w.i + 1] - w.u.w0[2 * w.i + 1]) * 1000).toFixed(0).replace('-0', '0')); d.className = w.N > 0 ? '' : 'air'; }
  const g2 = Math.sqrt(vib.reduce((a, b) => a + b * b, 0) / Math.max(1, vib.length)), f = (v, n = 1) => v.toFixed(n).replace(/^-(0\.?0*)$/, '$1'); set($('#more'), `mm  travel, kN  ground load\nPitch ${f(tank.pitch / rad)}°  Roll ${f(tank.roll / rad)}°\nVibration ${f(g2, 2)} g  (last 2 s)\nTrack tension  ${f(tank.side[0].tension / 1000)} / ${f(tank.side[1].tension / 1000)} kN\nShoes ${kit.count} per side  Sprocket ${kit.teeth} teeth\nTotal ${f(tank.M / 1000)} t${tank.down > 50 ? `  Downforce ${f(tank.down / 1000)} kN` : ''}`);
}
let noteAt; const note = t => { $('#note').textContent = t; $('#note').hidden = false; clearTimeout(noteAt); noteAt = setTimeout(() => $('#note').hidden = true, 5000); };
const panel = on => { U.panel = on; document.body.classList.toggle('bare', !on); $('#open').setAttribute('aria-expanded', on); };

// ---------------------------------------------------------------- input
const keys = new Set(), touch = { steer: 0, gas: 0, hand: 0 }, cam = { yaw: 0, pitch: 0, zoom: 1, head: 0, z: 0 };
const HOT = { KeyC: () => nextView(), KeyV: () => nextView(-1), KeyT: slow, KeyP: () => U.paused = !U.paused, KeyL: () => U.lines = !U.lines, KeyM: () => U.paths = !U.paths, KeyK: () => U.track = !U.track, KeyJ: () => U.wheels = !U.wheels, KeyH: () => panel(!U.panel), KeyF: () => U.pilot = !U.pilot, KeyR: () => rebuild(), Backspace: home, Digit1: () => setType(U.type - 1), Digit2: () => setType(U.type + 1), Digit3: () => setMap((U.map + 1) % 6) };
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab') return; if (keyTaken(e)) return; if (/^(Arrow|Space|Backspace)/.test(e.code) && !(e.code === 'Space' && document.activeElement?.tagName === 'BUTTON')) e.preventDefault();
  keys.add(e.code); if (!e.repeat && HOT[e.code] && !(land.loading && /KeyR|Backspace|Digit[12]/.test(e.code))) { HOT[e.code](); refresh(); }
});
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => { keys.clear(); });
const stick = $('#stick'), fingers = new Map(), turn = (dx, dy) => { cam.yaw += dx * .28; cam.pitch = clamp(cam.pitch + dy * .2, -80, 80); }, zoom = k => cam.zoom = clamp(cam.zoom * k, .2, 5);
canvas.addEventListener('contextmenu', e => e.preventDefault()); canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY * (e.deltaMode ? 33 : 1), -200, 200) * .00128)); }, { passive: false });
canvas.addEventListener('pointerdown', e => {
  document.activeElement?.blur(); canvas.setPointerCapture(e.pointerId); const drive = e.pointerType === 'touch' && e.clientX < innerWidth * .45 && ![...fingers.values()].some(f => f.drive);
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, drive }); if (drive) stick.style.cssText = `left:${e.clientX}px;top:${e.clientY}px;bottom:auto;opacity:1`;
});
canvas.addEventListener('pointermove', e => {
  const f = fingers.get(e.pointerId); if (!f) return; const dx = e.clientX - f.x, dy = e.clientY - f.y;
  if (f.drive) {                                                                 // one thumb: sideways steers, up and down is the throttle, both by amount
    const x = e.clientX - f.x0, y = e.clientY - f.y0, d = Math.hypot(x, y), k = Math.min(1, 46 / (d || 1)), soft = v => Math.sign(v) * clamp((Math.abs(v) - 7) / 48, 0, 1); touch.steer = -Math.sign(x) * soft(Math.abs(x)) ** 1.4; touch.gas = -soft(y); stick.firstElementChild.style.transform = `translate(${x * k}px,${y * k}px)`;
  } else { const o = [...fingers.values()].filter(v => !v.drive && v !== f)[0]; if (o) zoom(Math.hypot(f.x - o.x, f.y - o.y) / Math.max(20, Math.hypot(e.clientX - o.x, e.clientY - o.y))); else turn(-dx, -dy); }
  f.x = e.clientX; f.y = e.clientY;
});
const lift = e => { const f = fingers.get(e.pointerId); fingers.delete(e.pointerId); if (f?.drive) { touch.steer = touch.gas = 0; stick.removeAttribute('style'); stick.firstElementChild.removeAttribute('style'); } };
for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(n, lift);
{ const h = $('#hand'); h.onpointerdown = e => { e.preventDefault(); h.setPointerCapture(e.pointerId); touch.hand = 1; }; h.onpointerup = h.onpointercancel = h.onlostpointercapture = () => touch.hand = 0; h.oncontextmenu = e => e.preventDefault(); $('#cam').onclick = () => { nextView(); refresh(); }; $('#fix').onclick = () => { if (!land.loading) rebuild(); }; }
function controls(dt) {
  const k = (...a) => +a.some(c => keys.has(c)), c = { steer: k('KeyA', 'ArrowLeft') - k('KeyD', 'ArrowRight') + touch.steer, gas: k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') + touch.gas, hand: Math.max(k('Space'), touch.hand) };
  for (const p of navigator.getGamepads?.() ?? []) if (p?.connected && p.mapping === 'standard') { const x = p.axes[0]; if (Math.abs(x) > .12) c.steer -= Math.sign(x) * x * x; c.gas += p.buttons[7].value - p.buttons[6].value; c.hand = Math.max(c.hand, +p.buttons[0].pressed); if (Math.abs(p.axes[2]) > .12) cam.yaw -= p.axes[2] * dt * 120; break; }
  c.steer = clamp(c.steer, -1, 1); c.gas = clamp(c.gas, -1, 1); return c;
}

// ---------------------------------------------------------------- camera and frame
const eye = [0, 0, 0], at = [0, 0, 0];
function camera(dt) {
  const [, off, vy, vp, dist, stiff] = VIEWS[U.view], yaw = tank.yaw, head = yaw / rad, turnTo = d => wrap(d + 180, 360) - 180, asp = canvas.width / canvas.height; cam.head = cut ? head : cam.head + turnTo(head - cam.head) * (1 - Math.exp(-dt * (stiff ? 14 : 3.5)));
  const c = Math.cos(yaw), s = Math.sin(yaw), a = off[0] * tank.len / 2, b = off[1] * tank.gauge / 2, z = tank.X[2] + off[2]; at[0] = tank.X[0] + c * a - s * b; at[1] = tank.X[1] + s * a + c * b; cam.z = at[2] = cut ? z : cam.z + (z - cam.z) * (1 - Math.exp(-dt * (stiff ? 9 : 6))); cut = false;
  const y = (cam.head - vy + cam.yaw) * rad, p = clamp(vp + cam.pitch, -89, 60) * rad, d = dist * tank.len * cam.zoom * clamp(1.25 / asp, 1, 1.75); eye[0] = at[0] - Math.cos(p) * Math.cos(y) * d; eye[1] = at[1] - Math.cos(p) * Math.sin(y) * d; eye[2] = at[2] - Math.sin(p) * d;
  eye[2] = Math.max(eye[2], world.at(eye[0], eye[1]) + .2); return Math.tan(31 * rad) / clamp(asp, 1.1, 16 / 9);
}
const res = { k: 1, slow: 0, w: 0, h: 0 }, perf = { ms: 16.7, phys: 0, cpu: 0, frames: 0 };
function size() {
  const w = innerWidth, h = innerHeight, d = Math.min(devicePixelRatio, 2, Math.sqrt((low ? 1.3e6 : 3.7e6) / (w * h))) * res.k; res.dpr = d; if (res.w !== Math.round(w * d) || res.h !== Math.round(h * d)) { canvas.width = res.w = Math.round(w * d); canvas.height = res.h = Math.round(h * d); }
}
// links and forces: 0 links, 1 springs, 2 joints, 3 dampers, 4 loads
const segs = new Float32Array(8 * 2000); let segN = 0; const pa = [0, 0, 0], pb = [0, 0, 0];
function seg(a, ay, b, by, c, w) { if (segN >= 2000) return; tank.world(a[0], ay, a[1], pa); tank.world(b[0], by, b[1], pb); segs.set([pa[0] - eye[0], pa[1] - eye[1], pa[2] - eye[2], c, pb[0] - eye[0], pb[1] - eye[1], pb[2] - eye[2], w], segN++ * 8); }
function skeleton() {
  segN = 0; for (const s of tank.side) for (const u of s.rig.units) {
    const P = (b, p) => { const q = u.at(u.F, [b, p]); return [q[0] + u.x, q[1]]; }, y = s.y, dots = new Map();
    for (const l of u.looks) {
      if (l.k === 'plate' && l.b) for (let i = 1; i < l.c.length; ++i) seg(P(l.b, l.c[i - 1]), y, P(l.b, l.c[i]), y, 0, 4); else if (l.k === 'leaf') seg(P(l.b, l.from), y, P(...l.end), y, 1, 5); else if (l.k === 'bar') seg(P(1, l.p), y, P(1, l.p), -y, 1, 4); else if (l.a && l.k !== 'tube') seg(P(...l.a), y, P(...l.c), y, l.k === 'ram' ? 3 : l.k === 'link' ? 0 : 1, 5);
    }
    u.bodies.forEach((o, b) => { if (b) dots.set(u.F[b][0].toFixed(3) + u.F[b][1].toFixed(3), P(b, o)); }); for (const q of dots.values()) seg(q, y, q, y, 2, 9);
  }
  for (const s of tank.side) for (const w of s.wheels) if (w.N > 0) { const k = .4 / (S().mass * 9.81 / tank.nw / 2) / (Math.hypot(w.nx, w.nz) || 1) * w.N; seg([w.px, w.pz], s.y, [w.px + w.nx * k, w.pz + w.nz * k], s.y, 4, 5); }
  return segN;
}
function travel() {                                                              // the line of every axle inside its stops, its two ends and the place it has at rest
  if (!U.lines) segN = 0; for (const s of tank.side) for (const u of s.rig.units) for (const [i, p] of u.path.entries()) {
    const z0 = u.w0[2 * i + 1], lo = Math.max(u.stops?.[0] ?? -S().droop, u.room[0]) - .008, hi = Math.min(u.stops?.[1] ?? S().bump, u.room[1]) + .008, q = p.filter(([, z]) => z - z0 >= lo && z - z0 <= hi), y = s.y * (1 + .34 * cur().wide / tank.gauge * 2); if (!q.length) continue;
    for (let k = 1; k < q.length; ++k) seg(q[k - 1], y, q[k], y, 1, 4); for (const e of [q[0], q[q.length - 1]]) seg(e, y, e, y, 1, 9); seg([u.x + u.w0[2 * i], z0], y, [u.x + u.w0[2 * i], z0], y, 2, 9);
  }
  return segN;
}
const batches = new Map(), batch = (name, mirrored) => { const k = (mirrored ? '-' : '+') + name; return batches.get(k) ?? batches.set(k, { name, mirrored, n: 0, d: new Float32Array(480) }).get(k); }, shown = { track: true, wheels: true, dampers: true };
let last = 0, tick = 0, owed = 0, kitOf = null;
function frame(now) {
  requestAnimationFrame(frame); const raw = now - last, dt = clamp(raw / 1000, 0, .1), t0 = performance.now(); last = now; if (raw < 1500) { perf.ms += (raw - perf.ms) * (1 - Math.exp(-raw / 300)); res.slow = perf.ms > 24 ? res.slow + raw : 0; if (res.slow > 1500 && res.k > .55 && !Q.has('fixed')) { res.k *= .85; res.slow = 0; } } size();
  if (!tank) return; const c = controls(dt), dz = .7 * dt, still = land.loading || U.paused, bench = land.map === RIG; if (!bench) { land.rough += clamp(U.rough - land.rough, -dz, dz); land.relief += clamp(U.relief - land.relief, -dz / 2, dz / 2); field.rough = land.rough; field.relief = land.relief; }    // the floor never jumps into the belts
  if (!still) {
    const p0 = performance.now(), auto = U.pilot && Math.abs(c.steer) + Math.abs(c.gas) < .02; owed = Math.min(owed + Math.min(dt, .05) * U.time, .05); tank.hold = bench && U.hold;
    while (owed >= tank.dt) { owed -= tank.dt; if (bench) { rig.amp += clamp(U.amp / 1000 - rig.amp, -.15 * tank.dt, .15 * tank.dt); rig.t += U.freq * 2 * Math.PI * tank.dt; tank.step({ v: [0, 0], limit: [1e9, 1e9] }); } else tank.step(auto ? pilot(tank, land.map, U.speed / 3.6) : tank.control(c)); if (vib.push(tank.g - 1) > 800) vib.shift(); }
    if (!(Math.abs(tank.X[2]) < 1e4) || (tank.R[8] < .1 && Math.abs(tank.speed) < .3)) { rebuild(); } perf.phys += (performance.now() - p0 - perf.phys) * .05;
  }
  if (!bench && !land.want) stream(tank.X[0], tank.X[1]); const tan = camera(dt); if (kitOf !== kit) { kitOf = kit; batches.clear(); } for (const b of batches.values()) b.n = 0;
  shown.track = U.track; shown.wheels = U.wheels; place(kit, tank, eye, shown, batch); if (bench) for (const [k, s] of tank.side.entries()) s.wheels.forEach((w, i) => { const b = batch('pad', false), o = b.n++ * 12; if (o + 12 > b.d.length) { const d = new Float32Array(b.d.length * 2); d.set(b.d); b.d = d; } const e = Math.min(1, tank.rig[0].r / .26); tank.world(w.x, s.y, w.z, pa); b.d.set([e, 0, 0, 0, 1, 0, 0, 0, 1, pa[0] - eye[0], pa[1] - eye[1], posts(k, i) - eye[2]], o); });
  view.draw({ w: res.w, h: res.h, dpr: res.dpr, eye, to: at, tan, car: tank.X, kind: land.map, relief: bench ? 0 : land.relief, rough: bench ? 0 : land.rough, batches: batches.values(), lines: (U.lines ? skeleton() : 0) + (U.paths ? travel() : 0) ? segs.subarray(0, segN * 8) : null, lineCount: U.lines || U.paths ? segN : 0 });
  if (++tick % 6 === 0) numbers(); perf.cpu += (performance.now() - t0 - perf.cpu) * .05; ++perf.frames;
}
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); die(Error('The graphics device was reset. Please reload the page.')); });

// ---------------------------------------------------------------- start
for (const [k, v] of Q) { if (k === 'map') U.map = clamp(+v | 0, 0, 5); if (k === 'view') U.view = clamp(+v | 0, 0, VIEWS.length - 1); if (k === 'type') { const i = TYPES.findIndex(t => t.id === v); U.type = i >= 0 ? i : clamp(+v | 0, 0, TYPES.length - 1); } if (k === 'pilot') { U.pilot = true; if (+v) U.speed = clamp(+v, 3, 60); } if (k === 'lines') U.lines = true; }
panel(!matchMedia('(max-width:900px),(max-height:520px)').matches); refresh();
try {
  bar('Loading materials', .15); const goods = view.images(GROUND + 'data/'); ground(); await goods; await new Promise(r => { const t = setInterval(() => { if (!land.loading) { clearInterval(t); r(); } }, 15); });
  first = false; $('#load').hidden = true; document.body.classList.add('on'); refresh(); last = performance.now(); requestAnimationFrame(frame);
} catch (e) { die(e); }
window.lab = { U, TYPES, setups, get tank() { return tank; }, get kit() { return kit; }, land, view, perf, res, results, cam, rig, setType, setMap, setView, measure, rebuild, home, refresh, panel, ui };
