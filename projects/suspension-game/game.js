import { makeView } from '../suspension-lab/render.js';
import { sidebar, keyTaken } from '../blender-ui/ui.js';

// The game version (v0.3) of the suspension lab. Renderer, parts, textures and the ground worker are those of ../suspension-lab/.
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
const FRONT = 1, REAR = 2, MAPS = ['Proving Ground', 'Road', 'Dirt Trail', 'Rock Field', 'Mountain'], LAB = '../suspension-lab/';
const VIEWS = [['Chase', [.1, 0, .35], 0, -14, 6.4, 0], ['Three-Quarter', [.1, 0, .25], 28, -15, 6.6, 0], ['Front Left Wheel', [1.3, .55, -.12], 128, -8, 2.3, 1], ['Front Axle', [1.35, 0, -.05], 166, -10, 3.3, 1], ['Rear Left Wheel', [-1.35, .55, -.12], 52, -8, 2.3, 1], ['Rear Axle', [-1.4, 0, -.05], -14, -10, 3.3, 1], ['Side', [0, 0, -.05], 90, -3, 5.2, 1], ['Top', [0, 0, 0], 0, -88, 6, 1], ['Below', [0, 0, -.1], 25, 9, 3.6, 1]];

const $ = s => document.querySelector(s), Q = new URLSearchParams(location.search), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), rad = Math.PI / 180;
const DIALS = [['Downforce', 'down', 0, 100, 'Presses the car down harder the faster it goes'], ['Stay Upright', 'level', 0, 100, 'Keeps the car level when it tips or jumps'], ['Steering', 'steer', 50, 300, 'Steers faster and further'], ['Engine Power', 'power', 30, 300, 'Pulls away harder'], ['Grip', 'grip', 30, 250, 'Tyres stick harder. Low values feel like ice']], REST = { down: 0, level: 0, steer: 1, power: 1, grip: 1 };      // five overrides, not physics: Dials.h
const S = { f: 0, r: 9, ...REST }, U = { map: 2, rough: 1, relief: 1, stone: .5, speed: 25, time: 1, pilot: false, menu: true, view: 0 };
const canvas = $('canvas'), coarse = matchMedia('(pointer:coarse)').matches, low = Q.has('low') ? Q.get('low') !== '0' : coarse;
const die = e => { console.error(e); $('#load').hidden = false; $('#load').classList.add('err'); $('#msg').textContent = e.message ?? e; };
const bar = (t, k) => { $('#msg').textContent = t; $('#bar i').style.width = k * 100 + '%'; };

// ---------------------------------------------------------------- physics module and its workers
bar('Loading physics', .05);
let view; try { view = makeView(canvas, low, true); } catch (e) { die(e); throw e; }
const none = () => 0, code = await fetch('game.wasm').then(r => { if (!r.ok) throw Error('game.wasm ' + r.status); return r.arrayBuffer(); }).then(b => WebAssembly.compile(b)).catch(e => { die(e); throw e; });
const m = (await WebAssembly.instantiate(code, { wasi_snapshot_preview1: { fd_close: none, fd_seek: none, fd_write: none } })).exports; m._initialize();
const mem = (T, p, n) => new T(m.memory.buffer, p, n), num = () => mem(Float64Array, m.num(), 256), send = () => num().set([S.f, S.r, S.down, S.level, S.steer, S.power, S.grip]);
const spawn = () => { const w = new Worker(LAB + 'worker.js', { type: 'module' }); w.postMessage({ module: code }); w.onerror = e => die(Error('Worker error: ' + e.message)); return w; };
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
  if (!same) { land.rough = U.rough; land.relief = U.relief; }
  m.land(a.kind, a.stone, land.relief, land.rough); land.have = [[], [], []];
  const lo = [1e9, 1e9], hi = [-1e9, -1e9];
  for (const { block: [, i, j], out } of a.coarse) { put(out); show(3, i, j); m.coarse_put(i, j); const h = new Float32Array(out, 0, 8192); for (let k = 0; k < 8192; ++k) { const c = k & 1; if (h[k] < lo[c]) lo[c] = h[k]; if (h[k] > hi[c]) hi[c] = h[k]; } }
  view.range([lo[0], lo[1] - 1], [hi[0], hi[1] + 1]);
  for (let L = 4; L < 7; ++L) { m.mip(L); const p = m.big(), n = 512 * 512; view.upload(L, 0, 0, 512, mem(Float32Array, p, n * 2), mem(Uint16Array, p + n * 8, n * 4), mem(Uint8Array, p + n * 16, n * 4), null); }
  stream(a.x, a.y);
  for (const { block: [, i, j], out } of a.close) { put(out); show(0, i, j); m.feed(wrap(i, 64), wrap(j, 64)); }
  const done = new Set(a.close.map(d => d.block.join())); land.queue = land.queue.filter(b => !done.has(b.join())); pump();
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
const car = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, gear: 1, fails: 0 }; let list = [], first = true, cut = true;
function read() { m.state(+land.loading); [car.x, car.y, car.z, car.yaw, car.speed, car.gear, car.fails, car.up] = num(); }
function dress() {
  const n = m.parts(), t = new TextDecoder().decode(mem(Uint8Array, m.text(), n)); list = t.trim().split('\n').map(l => ({ mesh: l.split(' ')[1] }));
  const need = [LAB + `data/${KINDS[S.f][0]}F.gz`, LAB + `data/${KINDS[S.r][0]}R.gz`, LAB + 'data/common.gz']; return Promise.all(need.map(view.pack)).catch(e => note('Could not load the parts. ' + e.message));
}
function rebuild() { send(); m.setup(); m.rebuild(); read(); return dress(); }
function home() { send(); m.setup(); m.home(); read(); cut = true; return dress(); }
const tune = () => { send(); m.tune(); };
const setKind = (end, k) => { S[end] = k; rebuild(); refresh(); };
const stepKind = (end, d) => { let k = S[end]; do k = wrap(k + d, 15); while (!(KINDS[k][3] & (end === 'f' ? FRONT : REAR))); setKind(end, k); };
const setMap = k => { U.map = k; build(); refresh(); }, stepMap = d => setMap(wrap(U.map + d, 5));

// ---------------------------------------------------------------- menu
const ui = sidebar($('#ui'), 'Suspension Game'), { refresh } = ui;
const fits = side => KINDS.flatMap((k, i) => k[3] & side ? [[i, k[1], k[2]]] : []);
const nextView = (d = 1) => setView(wrap(U.view + d, VIEWS.length)), setView = k => { U.view = k; cam.yaw = cam.pitch = 0; cam.zoom = 1; cut = true; }, slow = () => { U.time = U.time < 1 ? 1 : .2; }, menu = on => { U.menu = on; document.body.classList.toggle('bare', !on); $('#open').setAttribute('aria-expanded', on); };
{
  const s = ui.category('susp', 'Suspension');
  for (const [end, name, side] of [['f', 'Front', FRONT], ['r', 'Rear', REAR]]) { const b = ui.box(s, name + ' Suspension'); ui.choice(b, 'Type', fits(side), () => S[end], v => setKind(end, v)); ui.info(b, () => KINDS[S[end]][2]); }
  const d = ui.category('mine', 'Override'), b = ui.box(d); for (const [n, k, lo, hi, what] of DIALS) { ui.slider(b, n, lo, hi, 5, () => S[k] * 100, v => { S[k] = v / 100; tune(); }, [0, ' %']); ui.info(b, what); }
  ui.button(ui.row(d), 'Reset to Default', () => { Object.assign(S, REST); tune(); });
  const g = ui.box(ui.category('land', 'Terrain'), 'Ground'); ui.choice(g, 'Map', MAPS.map((n, i) => [i, n]), () => U.map, setMap);
  ui.slider(g, 'Roughness', 0, 2.5, .01, () => U.rough, v => U.rough = v, [2, ' x']); ui.slider(g, 'Relief', 0, 1.5, .01, () => U.relief, v => U.relief = v, [2, ' x']); ui.slider(g, 'Stone Size', .2, 1.1, .01, () => U.stone, v => U.stone = v, [2, ' m'], build);
  const v = ui.box(ui.category('see', 'View')); ui.choice(v, 'Camera', VIEWS.map((k, i) => [i, k[0]]), () => U.view, setView); ui.check(v, 'Slow Motion', () => U.time < 1, slow, 'T');
  const go = ui.row(ui.drive); go.classList.add('tall'); ui.button(go, () => U.pilot ? '❚❚  Auto Drive' : '▶  Auto Drive', () => U.pilot = !U.pilot, () => U.pilot, 'F'); ui.button(go, '↺  Recover', () => { if (!land.loading) rebuild(); }, null, 'R');
  ui.slider(ui.drive, 'Speed', 5, 90, 1, () => U.speed, v => U.speed = v, [0, ' km/h']); ui.button(ui.row(ui.drive), 'Back to Start', () => { if (!land.loading) home(); }, null, 'Backspace');
  $('#open').onclick = () => menu(!U.menu);
}
const set = (e, t) => { if (e.textContent !== t) e.textContent = t; };
function dash() { set($('#speed'), Math.abs(car.speed * 3.6).toFixed(0)); set($('#gear'), land.loading ? 'Building terrain' : `km/h   ${car.speed < -.6 ? 'R' : 'Gear ' + car.gear}${U.pilot ? '   Auto' : ''}${U.time < 1 ? '   Slow Motion' : ''}`); }
let noteAt; const note = t => { $('#note').textContent = t; $('#note').hidden = false; clearTimeout(noteAt); noteAt = setTimeout(() => $('#note').hidden = true, 5000); };
// ---------------------------------------------------------------- input
const keys = new Set(), touch = { steer: 0, gas: 0, hand: 0 }, cam = { yaw: 0, pitch: 0, zoom: 1, head: 0, z: 0 };
const HOT = { KeyC: () => nextView(), KeyV: () => nextView(-1), KeyT: slow, KeyH: () => menu(!U.menu), KeyF: () => U.pilot = !U.pilot, KeyR: rebuild, Backspace: home, Digit1: () => stepKind('f', 1), Digit2: () => stepKind('r', 1), Digit3: () => stepMap(1) };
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
let held = 0;                                                                    // gamepad buttons, as in the Unreal version
function pad(p) {
  const acts = { 1: HOT.KeyR, 2: HOT.KeyF, 3: HOT.KeyC, 9: HOT.KeyH, 12: HOT.Digit3, 14: HOT.Digit1, 15: HOT.Digit2 }; let now = 0;
  for (const b in acts) if (p.buttons[b]?.pressed) { now |= 1 << b; if (!(held & 1 << b) && !(land.loading && (b == 1 || b > 13))) { acts[b](); refresh(); } } held = now;
}
function controls(dt) {
  const k = (...a) => +a.some(c => keys.has(c)), c = { steer: k('KeyA', 'ArrowLeft') - k('KeyD', 'ArrowRight') + touch.steer, gas: k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') + touch.gas, hand: Math.max(k('Space'), touch.hand) };
  for (const p of navigator.getGamepads?.() ?? []) if (p?.connected && p.mapping === 'standard') {
    const x = p.axes[0]; if (Math.abs(x) > .12) c.steer -= Math.sign(x) * x * x; c.gas += p.buttons[7].value - p.buttons[6].value; c.hand = Math.max(c.hand, +p.buttons[0].pressed); if (Math.abs(p.axes[2]) > .12) cam.yaw -= p.axes[2] * dt * 120; pad(p); break;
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
  eye[2] = Math.max(eye[2], m.peek(eye[0], eye[1]) + .22);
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
  const c = controls(dt), step = .7 * dt, hold = land.loading;
  land.rough += clamp(U.rough - land.rough, -step, step); land.relief += clamp(U.relief - land.relief, -step / 2, step / 2); m.shape(land.relief, land.rough);    // the floor never jumps into the tyres
  if (!hold) {
    const p0 = performance.now(), pilot = U.pilot && Math.abs(c.steer) + Math.abs(c.gas) < .02; if (!m.step(Math.min(dt, .05) * U.time, c.steer, c.gas, 0, c.hand, +pilot, U.speed / 3.6)) { cut = true; dress(); }
    perf.phys += (performance.now() - p0 - perf.phys) * .05;
  }
  read(); if (!land.want) stream(car.x, car.y);
  const tan = camera(dt), n = m.pose(+hold, ...eye), M = mem(Float32Array, m.mats(), n * 16), parts = list.map((p, i) => ({ mesh: p.mesh, m: M.subarray(i * 16, i * 16 + 16) }));
  view.draw({ w: res.w, h: res.h, dpr: res.dpr, eye, to: at, tan, car: [car.x, car.y, car.z], kind: land.map, relief: land.relief, rough: land.rough, parts, lineCount: 0 });
  if (++tick % 4 === 0) dash(); perf.cpu += (performance.now() - t0 - perf.cpu) * .05; ++perf.frames;
}
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); die(Error('The graphics device was reset. Please reload the page.')); });

// ---------------------------------------------------------------- start
for (const [k, v] of Q) { if (k === 'map') U.map = clamp(+v | 0, 0, 4); if (k === 'view') U.view = clamp(+v | 0, 0, 8); for (const [e, s] of [['f', FRONT], ['r', REAR]]) if (k === e && KINDS[+v]?.[3] & s) S[e] = +v; if (k === 'pilot') { U.pilot = true; if (+v) U.speed = clamp(+v, 5, 90); } }
menu(!matchMedia('(max-width:900px),(max-height:520px)').matches); refresh();
try {
  bar('Loading parts and materials', .15); const goods = Promise.all([view.images(LAB + 'data/'), view.pack(LAB + `data/${KINDS[S.f][0]}F.gz`), view.pack(LAB + `data/${KINDS[S.r][0]}R.gz`), view.pack(LAB + 'data/common.gz')]);
  build(); await goods; await new Promise(r => { const t = setInterval(() => { if (!land.loading) { clearInterval(t); r(); } }, 15); });
  first = false; $('#load').hidden = true; document.body.classList.add('on'); last = performance.now(); requestAnimationFrame(frame);
} catch (e) { die(e); }
window.lab = { S, U, m, car, land, view, perf, res, cam, setKind, setMap, rebuild, home, refresh, nextView, menu, ui };
