import { makeView } from './render.js';
import { sidebar, keyTaken } from '../blender-ui/ui.js';

// ---------------------------------------------------------------- names, from the Unreal version
const KINDS = [
  ['DW', 'Double Wishbone', 'Unequal upper and lower arms set the camber. Keeps the outer tyre upright in roll', 3],
  ['PR', 'Pushrod Wishbone', 'Same wheel path as a wishbone. A rocker lays the spring inboard, stiffer as it compresses', 3],
  ['MP', 'MacPherson Strut', 'A strut replaces the upper arm. Simple and roomy, but weak camber control in roll', 3],
  ['TA', 'Trailing Arm', 'Swings on a crosswise axis. Camber and toe stay fixed, but the wheels lean with the body', 3],
  ['LA', 'Leading Arm', 'The arm reaches forward to the wheel. The nose tends to lift under braking', 1],
  ['DT', 'Double Trailing Arm', 'Two short parallel arms, as on the Beetle. Short travel, no camber change', 1],
  ['ST', 'Semi-Trailing Arm', 'Swings on a slanted axis. Compression adds camber and toe-in together', 2],
  ['SA', 'Swing Axle', 'The whole half shaft swings. Largest camber change, the wheel tucks under when it lifts', 3],
  ['TB', 'Twin I-Beam', 'Two long crossed beams. Gentler than a swing axle, but camber and toe still move', 1],
  ['ML', 'Multi-Link (5)', 'Five links set camber, toe and path separately. Slight toe-in under compression', 2],
  ['PH', 'Solid 3-Link + Panhard', 'Both wheels share one axle. The Panhard rod shifts it slightly sideways as it moves', 3],
  ['FL', 'Solid 4-Link', 'Two angled upper links also take side force. Lots of twist, no Panhard rod needed', 3],
  ['LS', 'Solid Leaf Spring', 'The leaf is both spring and link. Tough and simple, but a heavy axle', 3],
  ['TW', 'Twist Beam', 'Two trailing arms joined by a beam that twists. Halfway between independent and solid', 2],
  ['DD', 'De Dion (Watt)', 'One axle ties the wheels, the diff stays on the body. Lighter solid axle, moves straight', 2],
];
const FRONT = 1, REAR = 2, MAPS = ['Proving Ground', 'Road', 'Dirt Trail', 'Rock Field', 'Mountain', '4-Post Rig'], BENCH = 5, DIFF = ['Open', 'LSD', 'Locked'];
const VIEWS = [['Chase', [.1, 0, .25], 28, -15, 6.6, 0], ['Front Left Wheel', [1.3, .55, -.12], 128, -8, 2.3, 1], ['Front Axle', [1.35, 0, -.05], 166, -10, 3.3, 1], ['Rear Left Wheel', [-1.35, .55, -.12], 52, -8, 2.3, 1], ['Rear Axle', [-1.4, 0, -.05], -14, -10, 3.3, 1], ['Side', [0, 0, -.05], 90, -3, 5.2, 1], ['Top', [0, 0, 0], 0, -88, 6, 1], ['Below', [0, 0, -.1], 25, 9, 3.6, 1]];
const KEYS = ['f', 'r', 'strut', 'equal', 'assist', 'axles', 'centre', 'freqF', 'freqR', 'zeta', 'arbF', 'arbR', 'drive', 'down', 'level', 'steer', 'power', 'grip'];      // the order Read() in lab.cpp expects

const $ = s => document.querySelector(s), Q = new URLSearchParams(location.search), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), rad = Math.PI / 180;
const S = { f: 0, r: 9, strut: 0, equal: 0, assist: 1, axles: 1, centre: 1, freqF: 1.55, freqR: 1.7, zeta: .34, arbF: 9, arbR: 5, drive: .45, down: 0, level: 0, steer: 1, power: 1, grip: 1 };
const DIALS = [['Downforce', 'down', 0, 100, 'Presses the car down harder the faster it goes'], ['Stay Upright', 'level', 0, 100, 'Keeps the car level when it tips or jumps'], ['Steering', 'steer', 50, 300, 'Steers faster and further'], ['Engine Power', 'power', 30, 300, 'Pulls away harder'], ['Grip', 'grip', 30, 250, 'Tyres stick harder. Low values feel like ice']], REST = { down: 0, level: 0, steer: 1, power: 1, grip: 1 };      // five overrides, not physics: Dials.h
const U = { map: 0, rough: 1, relief: 1, stone: .5, speed: 25, time: 1, pilot: false, paused: false, lines: false, panel: true, view: 0, post: 0, amp: 60, freq: 1 };
const canvas = $('canvas'), coarse = matchMedia('(pointer:coarse)').matches, low = Q.has('low') ? Q.get('low') !== '0' : coarse;
const die = e => { console.error(e); $('#load').hidden = false; $('#load').classList.add('err'); $('#msg').textContent = e.message ?? e; };
const bar = (t, k) => { $('#msg').textContent = t; $('#bar i').style.width = k * 100 + '%'; };

// ---------------------------------------------------------------- physics module and its workers
bar('Loading physics', .05);
let view; try { view = makeView(canvas, low); } catch (e) { die(e); throw e; }
const none = () => 0, code = await fetch('lab.wasm').then(r => { if (!r.ok) throw Error('lab.wasm ' + r.status); return r.arrayBuffer(); }).then(b => WebAssembly.compile(b)).catch(e => { die(e); throw e; });
const m = (await WebAssembly.instantiate(code, { wasi_snapshot_preview1: { fd_close: none, fd_seek: none, fd_write: none } })).exports; m._initialize();
const mem = (T, p, n) => new T(m.memory.buffer, p, n), num = () => mem(Float64Array, m.num(), 256), send = () => num().set(KEYS.map(k => +S[k]));
const spawn = () => { const w = new Worker('worker.js', { type: 'module' }); w.postMessage({ module: code }); w.onerror = e => die(Error('Worker error: ' + e.message)); return w; };
const cores = navigator.hardwareConcurrency || 4, crew = Array.from({ length: clamp(cores - 2, 2, 6) }, spawn);

// ---------------------------------------------------------------- ground: 64 x 64 blocks made by the workers, for the picture and for the tyres alike
const T = 64, land = { gen: 0, map: -1, relief: 1, rough: 1, want: null, queue: [], have: [], loading: true, busy: new Map(crew.map(w => [w, 0])) };
const wrap = (v, n) => ((v % n) + n) % n, blockSize = L => 8 * 2 ** L;
const near = (L, x, y, r) => { const s = blockSize(L), cx = Math.round(x / s), cy = Math.round(y / s), o = []; for (let j = cy - r; j < cy + r; ++j) for (let i = cx - r; i < cx + r; ++i) o.push([L, i, j]); return o; };
function put(out) { mem(Uint8Array, m.tile_out(), 98304).set(new Uint8Array(out)); }
function show(L, i, j) {
  const p = m.tile_out(); view.upload(L, wrap(i, 8) * T, wrap(j, 8) * T, T, mem(Float32Array, p, 8192), mem(Uint16Array, p + 32768, 16384), mem(Uint8Array, p + 65536, 16384), mem(Uint16Array, p + 81920, 8192));
}
function pump() {
  for (let round = 0; round < 2; ++round) for (const w of crew) if (land.busy.get(w) <= round && land.queue.length) { land.busy.set(w, land.busy.get(w) + 1); w.postMessage({ gen: land.gen, block: land.queue.shift() }); }
}
function build() {
  land.gen++; land.queue = []; land.loading = true; const kind = U.map;
  if (kind === BENCH) return settle({ kind });
  for (const w of crew) w.postMessage({ land: [kind, U.stone, 1, 1] });
  land.want = { kind, stone: U.stone, coarse: [], close: [], stage: 0, x: kind === land.map ? car.x : 0, y: kind === land.map ? car.y : 0 };
  for (let j = 0; j < 8; ++j) for (let i = 0; i < 8; ++i) land.queue.push([3, i, j]);
  pump();
}
for (const w of crew) w.onmessage = ({ data: d }) => {
  if (d.ready) return; land.busy.set(w, land.busy.get(w) - 1);
  if (d.gen === land.gen) {
    const [L, i, j] = d.block, a = land.want;
    if (a) {
      (a.stage ? a.close : a.coarse).push(d);
      if (first) bar('Building terrain', .3 + .65 * (a.coarse.length + a.close.length) / 100);
      if (!a.stage && a.coarse.length === 64) {                                  // the whole map at 1 m is in: the workers need it for the shading of the finer blocks
        a.stage = 1; const c = new Float32Array(512 * 512 * 2);
        for (const { block: [, x, y], out } of a.coarse) { const h = new Float32Array(out, 0, 8192); for (let r = 0; r < T; ++r) c.set(h.subarray(r * 128, r * 128 + 128), ((y * T + r) * 512 + x * T) * 2); }
        for (const v of crew) v.postMessage({ land: [a.kind, a.stone, 1, 1], coarse: c });
        land.queue = near(0, a.x, a.y, 3);
      } else if (a.stage && a.close.length === 36) settle(a);
    } else if (land.have[L]?.[wrap(j, 8) * 8 + wrap(i, 8)] === i + ',' + j) {
      put(d.out); show(L, i, j); if (!L) m.feed(wrap(i, 64), wrap(j, 64));
    }
  }
  pump();
};
function settle(a) {                                                             // swap the finished ground in
  const same = a.kind === land.map; land.map = a.kind; land.want = null;
  if (same) land.rough = land.rough; else { land.rough = U.rough; land.relief = U.relief; }
  m.land(a.kind, a.stone ?? .5, land.relief, land.rough); land.have = [[], [], []];
  if (a.kind === BENCH) { const z = new Uint8Array(512 * 512 * 8); for (let L = 0; L < 7; ++L) view.upload(L, 0, 0, 512, new Float32Array(z.buffer), new Uint16Array(z.buffer.slice(0)), z.subarray(0, 1 << 20), null); view.range([0, 0], [0, 0]); }
  else {
    const lo = [1e9, 1e9], hi = [-1e9, -1e9];
    for (const { block: [, i, j], out } of a.coarse) { put(out); show(3, i, j); m.coarse_put(i, j); const h = new Float32Array(out, 0, 8192); for (let k = 0; k < 8192; ++k) { const c = k & 1; if (h[k] < lo[c]) lo[c] = h[k]; if (h[k] > hi[c]) hi[c] = h[k]; } }
    view.range([lo[0], lo[1] - 1], [hi[0], hi[1] + 1]);
    for (let L = 4; L < 7; ++L) { m.mip(L); const p = m.big(), n = 512 * 512; view.upload(L, 0, 0, 512, mem(Float32Array, p, n * 2), mem(Uint16Array, p + n * 8, n * 4), mem(Uint8Array, p + n * 16, n * 4), null); }
    stream(a.x, a.y);
    for (const { block: [, i, j], out } of a.close) { put(out); show(0, i, j); m.feed(wrap(i, 64), wrap(j, 64)); }
    const done = new Set(a.close.map(d => d.block.join())); land.queue = land.queue.filter(b => !done.has(b.join())); pump();
  }
  land.loading = false; if (same) rebuild(); else home(); refresh();
}
function stream(x, y) {                                                          // keep 8 x 8 blocks of levels 0-2 around the car; a rough stand-in shows until the real block arrives
  const add = [];
  for (let L = 0; L < 3; ++L) for (const [, i, j] of near(L, x, y, 4)) {
    const k = wrap(j, 8) * 8 + wrap(i, 8), id = i + ',' + j; if (land.have[L][k] === id) continue;
    land.have[L][k] = id; m.fill(L, i, j); show(L, i, j); add.push([L, i, j]);
  }
  if (!add.length) return;
  const far = ([L, i, j]) => { const s = blockSize(L); return Math.hypot((i + .5) * s - x, (j + .5) * s - y) / 2 ** L + L * 6; };
  land.queue = [...land.queue, ...add].filter(([L, i, j]) => land.have[L][wrap(j, 8) * 8 + wrap(i, 8)] === i + ',' + j).sort((a, b) => far(a) - far(b)); pump();
}

// ---------------------------------------------------------------- vehicle
const car = { x: 0, y: 0, z: 0, yaw: 0, n: [] }; let list = [], first = true, cut = true;
function read() { m.state(+U.paused); const n = num().slice(0, 60); Object.assign(car, { x: n[0], y: n[1], z: n[2], yaw: n[3], speed: n[4], fast: n[5], n }); }
function dress() {
  const n = m.parts(), t = new TextDecoder().decode(mem(Uint8Array, m.text(), n)); list = t.trim().split('\n').map(l => ({ mesh: l.split(' ')[1] }));
  const need = [`data/${KINDS[S.f][0]}F.gz`, `data/${KINDS[S.r][0]}R.gz`, 'data/common.gz']; return Promise.all(need.map(view.pack)).catch(e => note('Could not load the parts. ' + e.message));
}
function rebuild() { send(); m.setup(); m.rebuild(); read(); return dress(); }
function home() { send(); m.setup(); m.home(); read(); cut = true; return dress(); }
const tune = () => { send(); m.tune(); };
const setKind = (end, k) => { S[end] = k; rebuild(); refresh(); };
const nextKind = end => { let k = S[end]; do k = (k + 1) % 15; while (!(KINDS[k][3] & (end === 'f' ? FRONT : REAR))); setKind(end, k); };
const setMap = k => { U.map = k; build(); refresh(); };

// ---------------------------------------------------------------- comparison runs
const results = []; let measuring = '';
function measure(all) {
  if (measuring || land.loading || land.map === BENCH) return;
  const runs = all ? KINDS.map((k, i) => ({ ...S, f: k[3] & FRONT ? i : S.f, r: k[3] & REAR ? i : S.r })) : [{ ...S }], out = Array(runs.length), n = Math.min(runs.length, clamp(cores - 2, 1, 6)); let at = 0, done = 0;
  const args = [land.map, U.stone, land.relief, land.rough], map = MAPS[land.map]; measuring = `Measuring 0/${runs.length}`; refresh();
  for (let k = 0; k < n; ++k) {
    const w = spawn(), go = () => { if (at < runs.length) { const index = at++; w.postMessage({ index, run: KEYS.map(k => +runs[index][k]) }); } else w.terminate(); };
    w.postMessage({ land: args });
    w.onmessage = ({ data: d }) => {
      if (d.ready) return go(); const s = runs[d.index], [g, load, camber, travel, roll, air, ok] = d.result;
      out[d.index] = { name: `${KINDS[s.f][1]} / ${KINDS[s.r][1]}${s.strut ? ' [Straight]' : ''}${Object.keys(REST).some(k => s[k] !== REST[k]) ? ' [Override]' : ''}${ok ? '' : ' (Rolled)'}`, map, v: [g, load, camber, travel, roll, air] };
      measuring = `Measuring ${++done}/${runs.length}`; go();
      if (done === runs.length) { if (all) results.length = 0; results.push(...out); while (results.length > 15) results.shift(); measuring = ''; table(); }
      refresh();
    };
  }
}
const COLS = [['Vibration', v => v.toFixed(3) + ' g'], ['Load Var.', v => v.toFixed(1) + ' %'], ['Camber Range', v => v.toFixed(2) + '°'], ['Travel Range', v => v.toFixed(0) + ' mm'], ['Max Roll', v => v.toFixed(1) + '°'], ['Airborne', v => v.toFixed(1) + ' %']];
function table() {
  $('#table').hidden = !results.length; if (!results.length) return;
  const lo = COLS.map((_, c) => Math.min(...results.map(r => r.v[c]))), hi = COLS.map((_, c) => Math.max(...results.map(r => r.v[c]))), mix = k => `rgb(${[[89, 217, 128], [255, 148, 52]].reduce((a, b) => a.map((v, i) => Math.round(v + (b[i] - v) * k)))})`;
  $('#table table').innerHTML = `<thead><tr><th>Front / Rear<th>Map${COLS.map(c => `<th>${c[0]}`).join('')}</thead><tbody>` + results.map(r => `<tr><td>${r.name}<td>${r.map}${r.v.map((v, c) => `<td${results.length > 1 && c < 5 ? ` style="color:${mix((v - lo[c]) / Math.max(1e-6, hi[c] - lo[c]))}"` : ''}>${COLS[c][1](v)}`).join('')}`).join('') + '</tbody>';
}

// ---------------------------------------------------------------- panel
const ui = sidebar($('#ui'), 'Suspension Lab'), { refresh, el } = ui;
const fits = side => KINDS.flatMap((k, i) => k[3] & side ? [[i, k[1], k[2]]] : []);
const nextView = (d = 1) => setView((U.view + d + VIEWS.length) % VIEWS.length), setView = k => { U.view = k; cam.yaw = cam.pitch = 0; cam.zoom = 1; cut = true; }, slow = () => { U.time = U.time > .5 ? .2 : U.time > .1 ? .05 : 1; };
{
  const s = ui.category('susp', 'Suspension');
  for (const [end, name, side] of [['f', 'Front', FRONT], ['r', 'Rear', REAR]]) { const b = ui.box(s, name + ' Suspension'); ui.choice(b, 'Type', fits(side), () => S[end], v => setKind(end, v)); ui.info(b, () => KINDS[S[end]][2]); }
  const d = ui.category('mine', 'Override'), b = ui.box(d); for (const [n, k, lo, hi, what] of DIALS) { ui.slider(b, n, lo, hi, 5, () => S[k] * 100, v => { S[k] = v / 100; tune(); }, [0, ' %']); ui.info(b, what); }
  ui.button(ui.row(d), 'Reset to Default', () => { Object.assign(S, REST); tune(); });
  const g = ui.category('land', 'Terrain'), shape = ui.box(g, 'Ground'), bench = ui.box(g, 'Rig');
  ui.choice(shape, 'Map', MAPS.map((n, i) => [i, n]), () => U.map, setMap); const a = el('div'); shape.append(a); ui.sync.push(() => { a.hidden = U.map === BENCH; bench.hidden = U.map !== BENCH; });
  ui.slider(a, 'Roughness', 0, 2.5, .01, () => U.rough, v => U.rough = v, [2, ' x']); ui.slider(a, 'Relief', 0, 1.5, .01, () => U.relief, v => U.relief = v, [2, ' x']);
  ui.slider(a, 'Stone Size', .2, 1.1, .01, () => U.stone, v => U.stone = v, [2, ' m'], () => { if (U.map !== BENCH) build(); });
  const post = () => m.post(U.post, U.amp / 1000, U.freq); ui.expand(bench, '', ['Heave', 'Roll', 'Pitch', 'Twist', 'Single'].map((n, i) => [i, n]), () => U.post, i => { U.post = i; post(); });
  ui.slider(bench, 'Amplitude', 0, 120, 1, () => U.amp, v => { U.amp = v; post(); }, [0, ' mm']); ui.slider(bench, 'Frequency', .2, 12, .1, () => U.freq, v => { U.freq = v; post(); }, [1, ' Hz']); post();

  const h = ui.category('mode', 'Physics'), w = ui.box(h, 'Wheel Motion'), x = ui.box(h, 'Differential'), y = ui.box(h, 'Assist');
  ui.expand(w, '', [[0, 'Real Links', 'Wheels follow the path the links give'], [1, 'Typical Game', 'Wheels only move up and down']], () => S.strut, v => { S.strut = v; rebuild(); }); ui.info(w, () => S.strut ? 'Wheels only move up and down. All types feel nearly the same' : 'Wheels follow the path the links give. Every type differs');
  ui.check(w, 'Equal Mass', () => S.equal, v => { S.equal = +v; rebuild(); }, 'Same wheel-side mass for all, so only the layout differs');
  for (const [n, k] of [['Axles', 'axles'], ['Centre', 'centre']]) ui.expand(x, n, DIFF.map((t, i) => [i, t]), () => S[k], v => { S[k] = v; tune(); }); ui.info(x, 'Open: a lifted wheel spins freely. LSD: partly tied. Locked: fully tied');
  ui.check(y, 'Driving Assist', () => S.assist, v => { S.assist = +v; tune(); }, 'Catches slides, wheelspin and locked brakes');

  const t = ui.category('tune', 'Setup'), q = (to, n, k, lo, hi, step, u) => ui.slider(to, n, lo, hi, step, () => S[k], v => { S[k] = v; tune(); }, u);
  const t1 = ui.box(t, 'Springs and Dampers'), t2 = ui.box(t, 'Anti-Roll Bars'), t3 = ui.box(t, 'Drivetrain'); q(t1, 'Front Spring', 'freqF', .9, 3.2, .01, [2, ' Hz']); q(t1, 'Rear Spring', 'freqR', .9, 3.2, .01, [2, ' Hz']); q(t1, 'Damping Ratio', 'zeta', .05, 1, .01, [2, '']);
  q(t2, 'Front', 'arbF', 0, 40, 1, [0, ' N/mm']); q(t2, 'Rear', 'arbR', 0, 40, 1, [0, ' N/mm']); q(t3, 'Front Drive Share', 'drive', 0, 1, .01, [2, '']);

  const v = ui.box(ui.category('see', 'View')); ui.choice(v, 'Camera', VIEWS.map((k, i) => [i, k[0]]), () => U.view, setView); ui.expand(v, 'Time', [[1, '100 %'], [.2, '20 %'], [.05, '5 %']], () => U.time, k => U.time = k);
  ui.check(v, 'Show Links and Forces', () => U.lines, k => U.lines = k, 'L'); ui.check(v, 'Paused', () => U.paused, k => U.paused = k, 'P');

  const n = ui.category('info', 'Info'), live = ui.section(n, 'Live Values'), c = ui.section(n, 'Auto Drive Comparison'); live.append($('#nums'), $('#more')); ui.info(c, 'Drives the same track for 20 s and compares');
  const cr = ui.row(c), one = ui.button(cr, () => measuring || 'This Setup', () => measure(false)), all = ui.button(cr, 'All 15 Types', () => measure(true)); ui.sync.push(() => { one.disabled = all.disabled = !!measuring || land.loading || U.map === BENCH; });
  const go = ui.row(ui.drive); go.classList.add('tall'); ui.button(go, () => U.pilot ? '❚❚  Auto Drive' : '▶  Auto Drive', () => U.pilot = !U.pilot, () => U.pilot, 'F'); ui.button(go, '↺  Recover', rebuild, null, 'R');
  ui.slider(ui.drive, 'Speed', 3, 90, 1, () => U.speed, v => U.speed = v, [0, ' km/h']); ui.button(ui.row(ui.drive), 'Back to Start', home, null, 'Backspace');
  $('#open').onclick = () => panel(!U.panel);
}
$('#clear').onclick = () => { results.length = 0; table(); };
const cells = []; { const t = $('#nums'), h = el('tr'); h.append(el('th'), ...['FL', 'FR', 'RL', 'RR'].map(n => el('th', '', n))); t.append(h); ['Travel mm', 'Load kN', 'Camber °', 'Toe-in °', 'Spring kN', 'Slip %'].forEach((n, r) => { const tr = el('tr'); tr.append(el('th', '', n)); for (let i = 0; i < 4; ++i) { const d = el('td'); tr.append(d); cells.push([d, i, r]); } t.append(tr); }); }
function numbers() {
  const n = car.n, bench = U.map === BENCH, set = (e, t) => { if (e.textContent !== t) e.textContent = t; };
  set($('#speed'), land.loading ? 'Building terrain' : bench ? '4-Post Rig' : `${Math.abs(car.speed * 3.6).toFixed(0)} km/h`);
  set($('#gear'), land.loading || bench ? (U.paused ? 'Paused' : '') : `${car.speed < -.6 ? 'R' : 'Gear ' + n[6]}  ${n[7].toFixed(0)} rpm${U.paused ? '  Paused' : U.pilot ? '  Auto' : ''}`);
  if (!U.panel) return;
  for (const [d, i, r] of cells) { set(d, (n[25 + i * 7 + r] + 0).toFixed([0, 1, 2, 2, 1, 0][r]).replace(/^-(0\.?0*)$/, '$1')); d.className = n[24 + i * 7] ? '' : 'air'; }
  const c = v => S.strut ? 'ground' : v.toFixed(0) + ' mm';
  set($('#more'), `Roll ${n[8].toFixed(1)}°  Pitch ${n[9].toFixed(1)}°  Lateral ${n[10].toFixed(2)} g\nRoll centre (flat ground)\n  Front ${c(n[11])}  Rear ${c(n[12])}\nVibration ${n[13].toFixed(2)} g  Load variation ${n[14].toFixed(0)} %  (last 2 s)\nTotal ${n[15].toFixed(0)} kg\nUnsprung  Front ${n[16].toFixed(0)} kg  Rear ${n[17].toFixed(0)} kg`);
}
let noteAt; const note = t => { $('#note').textContent = t; $('#note').hidden = false; clearTimeout(noteAt); noteAt = setTimeout(() => $('#note').hidden = true, 5000); };
const panel = on => { U.panel = on; document.body.classList.toggle('bare', !on); $('#open').setAttribute('aria-expanded', on); };

// ---------------------------------------------------------------- input
const keys = new Set(), touch = { steer: 0, gas: 0, hand: 0 }, cam = { yaw: 0, pitch: 0, zoom: 1, head: 0, z: 0 };
const HOT = { KeyC: () => nextView(), KeyV: () => nextView(-1), KeyT: slow, KeyP: () => U.paused = !U.paused, KeyL: () => U.lines = !U.lines, KeyH: () => panel(!U.panel), KeyF: () => U.pilot = !U.pilot, KeyR: rebuild, Backspace: home, Digit1: () => nextKind('f'), Digit2: () => nextKind('r'), Digit3: () => setMap((U.map + 1) % 6) };
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab') return; if (keyTaken(e)) return;
  if (/^(Arrow|Space|Backspace)/.test(e.code) && !(e.code === 'Space' && document.activeElement?.tagName === 'BUTTON')) e.preventDefault();
  keys.add(e.code); if (!e.repeat && HOT[e.code] && !(land.loading && /KeyR|Backspace|Digit[12]/.test(e.code))) { HOT[e.code](); refresh(); }
});
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => { keys.clear(); });
const stick = $('#stick'), fingers = new Map(), turn = (dx, dy) => { cam.yaw += dx * .28; cam.pitch = clamp(cam.pitch + dy * .2, -80, 80); }, zoom = k => cam.zoom = clamp(cam.zoom * k, .25, 6);
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY * (e.deltaMode ? 33 : 1), -200, 200) * .00128)); }, { passive: false });
canvas.addEventListener('pointerdown', e => {
  document.activeElement?.blur(); canvas.setPointerCapture(e.pointerId); const drive = e.pointerType === 'touch' && e.clientX < innerWidth * .45 && ![...fingers.values()].some(f => f.drive);
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, drive }); if (drive) stick.style.cssText = `left:${e.clientX}px;top:${e.clientY}px;bottom:auto;opacity:1`;
});
canvas.addEventListener('pointermove', e => {
  const f = fingers.get(e.pointerId); if (!f) return; const dx = e.clientX - f.x, dy = e.clientY - f.y;
  if (f.drive) {                                                                 // one thumb: sideways steers, up and down is the throttle, both by amount
    const x = e.clientX - f.x0, y = e.clientY - f.y0, d = Math.hypot(x, y), k = Math.min(1, 46 / (d || 1)), soft = v => Math.sign(v) * clamp((Math.abs(v) - 7) / 48, 0, 1);
    touch.steer = -Math.sign(x) * soft(Math.abs(x)) ** 1.4; touch.gas = -soft(y); stick.firstElementChild.style.transform = `translate(${x * k}px,${y * k}px)`;
  } else {
    const o = [...fingers.values()].filter(v => !v.drive && v !== f)[0];
    if (o) zoom(Math.hypot(f.x - o.x, f.y - o.y) / Math.max(20, Math.hypot(e.clientX - o.x, e.clientY - o.y))); else turn(-dx, -dy);
  }
  f.x = e.clientX; f.y = e.clientY;
});
const lift = e => { const f = fingers.get(e.pointerId); fingers.delete(e.pointerId); if (f?.drive) { touch.steer = touch.gas = 0; stick.removeAttribute('style'); stick.firstElementChild.removeAttribute('style'); } };
for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(n, lift);
{ const h = $('#hand'); h.onpointerdown = e => { e.preventDefault(); h.setPointerCapture(e.pointerId); touch.hand = 1; }; h.onpointerup = h.onpointercancel = h.onlostpointercapture = () => touch.hand = 0; h.oncontextmenu = e => e.preventDefault(); $('#cam').onclick = () => { nextView(); refresh(); }; $('#fix').onclick = () => { if (!land.loading) rebuild(); }; }
function controls(dt) {
  const k = (...a) => +a.some(c => keys.has(c)), c = { steer: k('KeyA', 'ArrowLeft') - k('KeyD', 'ArrowRight') + touch.steer, gas: k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') + touch.gas, hand: Math.max(k('Space'), touch.hand) };
  for (const p of navigator.getGamepads?.() ?? []) if (p?.connected && p.mapping === 'standard') {
    const x = p.axes[0]; if (Math.abs(x) > .12) c.steer -= Math.sign(x) * x * x; c.gas += p.buttons[7].value - p.buttons[6].value; c.hand = Math.max(c.hand, +p.buttons[0].pressed); if (Math.abs(p.axes[2]) > .12) cam.yaw -= p.axes[2] * dt * 120; break;
  }
  c.steer = clamp(c.steer, -1, 1); c.gas = clamp(c.gas, -1, 1); return c;
}

// ---------------------------------------------------------------- camera and frame
const eye = [0, 0, 0], at = [0, 0, 0];
function camera(dt) {
  const [, off, vy, vp, dist, stiff] = VIEWS[U.view], head = car.yaw / rad, turnTo = d => wrap(d + 180, 360) - 180, asp = canvas.width / canvas.height;
  cam.head = cut ? head : cam.head + turnTo(head - cam.head) * (1 - Math.exp(-dt * (stiff ? 14 : 3.5)));
  const c = Math.cos(car.yaw), s = Math.sin(car.yaw), z = car.z + off[2]; at[0] = car.x + c * off[0] - s * off[1]; at[1] = car.y + s * off[0] + c * off[1]; cam.z = at[2] = cut ? z : cam.z + (z - cam.z) * (1 - Math.exp(-dt * (stiff ? 9 : 6))); cut = false;
  const y = (cam.head - vy + cam.yaw) * rad, p = clamp(vp + cam.pitch, -89, 60) * rad, d = dist * cam.zoom * clamp(1.25 / asp, 1, 1.75);
  eye[0] = at[0] - Math.cos(p) * Math.cos(y) * d; eye[1] = at[1] - Math.cos(p) * Math.sin(y) * d; eye[2] = at[2] - Math.sin(p) * d;
  if (land.map !== BENCH) eye[2] = Math.max(eye[2], m.peek(eye[0], eye[1]) + .22); else eye[2] = Math.max(eye[2], .1);
  return Math.tan(31 * rad) / clamp(asp, 1.1, 16 / 9);
}
const res = { k: 1, slow: 0, w: 0, h: 0 }, perf = { ms: 16.7, phys: 0, cpu: 0, frames: 0 };
function size() {
  const w = innerWidth, h = innerHeight, d = Math.min(devicePixelRatio, 2, Math.sqrt((low ? 1.3e6 : 3.7e6) / (w * h))) * res.k; res.dpr = d;
  if (res.w !== Math.round(w * d) || res.h !== Math.round(h * d)) { canvas.width = res.w = Math.round(w * d); canvas.height = res.h = Math.round(h * d); }
}
let last = 0, tick = 0;
function frame(now) {
  requestAnimationFrame(frame); const raw = now - last, dt = clamp(raw / 1000, 0, .1), t0 = performance.now(); last = now;
  if (raw < 1500) { perf.ms += (raw - perf.ms) * (1 - Math.exp(-raw / 300)); res.slow = perf.ms > 24 ? res.slow + raw : 0; if (res.slow > 1500 && res.k > .55 && !Q.has('fixed')) { res.k *= .85; res.slow = 0; } } size();
  const c = controls(dt), step = .7 * dt, hold = land.loading || U.paused;
  if (land.map !== BENCH) { land.rough += clamp(U.rough - land.rough, -step, step); land.relief += clamp(U.relief - land.relief, -step / 2, step / 2); m.shape(land.relief, land.rough); }    // the floor never jumps into the tyres
  if (!hold) {
    const p0 = performance.now(), pilot = U.pilot && Math.abs(c.steer) + Math.abs(c.gas) < .02; if (!m.step(Math.min(dt, .05) * U.time, c.steer, c.gas, 0, c.hand, +pilot, U.speed / 3.6)) { cut = true; dress(); }
    perf.phys += (performance.now() - p0 - perf.phys) * .05;
  }
  read(); if (land.map !== BENCH && !land.want) stream(car.x, car.y);
  const tan = camera(dt), n = m.pose(+hold, ...eye), M = mem(Float32Array, m.mats(), n * 16), parts = list.map((p, i) => ({ mesh: p.mesh, m: M.subarray(i * 16, i * 16 + 16) }));
  if (land.map === BENCH) for (let i = 0; i < 4; ++i) parts.push({ mesh: 'Pad', m: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, (i < 2 ? 1.38 : -1.42) - eye[0], (i % 2 ? -.85 : .85) - eye[1], car.n[18 + i] - eye[2], 1]) });
  const count = U.lines ? m.lines(+hold, ...eye) : 0, bench = land.map === BENCH;
  view.draw({ w: res.w, h: res.h, dpr: res.dpr, eye, to: at, tan, car: [car.x, car.y, car.z], kind: land.map, relief: bench ? 0 : land.relief, rough: bench ? 0 : land.rough, parts, lines: count && mem(Float32Array, m.segs(), count * 8), lineCount: count });
  if (++tick % 6 === 0) numbers(); perf.cpu += (performance.now() - t0 - perf.cpu) * .05; ++perf.frames;
}
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); die(Error('The graphics device was reset. Please reload the page.')); });

// ---------------------------------------------------------------- start
for (const [k, v] of Q) { if (k === 'map') U.map = clamp(+v | 0, 0, 5); if (k === 'view') U.view = clamp(+v | 0, 0, 7); for (const [e, s] of [['f', FRONT], ['r', REAR]]) if (k === e && KINDS[+v]?.[3] & s) S[e] = +v; if (k === 'pilot') { U.pilot = true; if (+v) U.speed = clamp(+v, 3, 90); } if (k === 'lines') U.lines = true; }
panel(!matchMedia('(max-width:900px),(max-height:520px)').matches); refresh();
try {
  bar('Loading parts and materials', .15); const goods = Promise.all([view.images('data/'), view.pack(`data/${KINDS[S.f][0]}F.gz`), view.pack(`data/${KINDS[S.r][0]}R.gz`), view.pack('data/common.gz')]);
  build(); await goods; await new Promise(r => { const t = setInterval(() => { if (!land.loading) { clearInterval(t); r(); } }, 15); });
  first = false; $('#load').hidden = true; document.body.classList.add('on'); last = performance.now(); requestAnimationFrame(frame);
} catch (e) { die(e); }
window.lab = { S, U, m, car, land, view, perf, res, results, cam, setKind, setMap, measure, rebuild, home, refresh, nextView, panel, ui };
