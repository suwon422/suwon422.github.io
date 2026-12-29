import { makeView } from './render.js';

// ---------------------------------------------------------------- names, from the Unreal version
const KINDS = [
  ['DW', '더블 위시본', 'Double Wishbone', '위아래 암 길이 차이로 캠버를 조절. 롤할 때 바깥 타이어를 세워 줌', 3],
  ['PR', '푸시로드 위시본', 'Pushrod Wishbone', '위시본과 같은 바퀴 궤적. 로커로 스프링을 안쪽에 눕혀 눌릴수록 단단해짐', 3],
  ['MP', '맥퍼슨 스트럿', 'MacPherson Strut', '윗암 대신 스트럿이 방향을 잡음. 간단하고 넓지만 롤 때 캠버 보정이 약함', 3],
  ['TA', '트레일링 암', 'Trailing Arm', '차체 옆축으로 회전. 캠버와 토가 안 변하는 대신 롤하면 바퀴도 같이 기움', 3],
  ['LA', '리딩 암', 'Leading Arm', '앞에서 뒤로 뻗지 않고 앞으로 뻗은 암. 제동 때 앞이 들리려 함', 1],
  ['DT', '더블 트레일링', 'Double Trailing Arm', '짧은 평행 암 두 개. 비틀에 쓰인 형식. 스트로크가 짧고 캠버 변화 없음', 1],
  ['ST', '세미 트레일링', 'Semi-Trailing Arm', '비스듬한 축으로 회전. 눌리면 캠버와 토인이 같이 생김', 2],
  ['SA', '스윙 액슬', 'Swing Axle', '반축이 통째로 스윙. 캠버 변화가 가장 큼. 들리면 바퀴가 안으로 말림', 3],
  ['TB', '트윈 I빔', 'Twin I-Beam', '긴 I빔 두 개가 교차. 스윙 액슬보다 완만하지만 캠버와 토가 움직임', 1],
  ['ML', '멀티링크 5', 'Multi-Link (5)', '링크 5개로 캠버, 토, 궤적을 따로 설계. 눌리면 약한 토인', 2],
  ['PH', '리지드 3링크+파나르', 'Solid Axle 3-Link + Panhard', '좌우가 한 축. 파나르 로드 때문에 상하로 움직이면 축이 옆으로 조금 밀림', 3],
  ['FL', '리지드 4링크', 'Solid Axle 4-Link', '윗링크 두 개를 모아 옆힘까지 받음. 좌우 비틀림이 크고 파나르가 필요 없음', 3],
  ['LS', '리지드 판스프링', 'Solid Axle Leaf Spring', '판스프링이 스프링이자 링크. 튼튼하고 단순하지만 축이 무거움', 3],
  ['TW', '토션 빔', 'Twist Beam', '두 트레일링 암을 비틀리는 빔으로 연결. 독립과 리지드의 중간', 2],
  ['DD', '드디옹 (와트)', 'De Dion (Watt)', '바퀴는 한 축으로 묶고 디퍼렌셜은 차체에. 가벼운 리지드. 와트 링크로 직선 이동', 2],
];
const FRONT = 1, REAR = 2, MAPS = ['시험장', '도로', '흙길', '바위밭', '산악', '4축 가진기'], BENCH = 5, DIFF = ['열림', 'LSD', '잠금'];
const VIEWS = [['추적', [.1, 0, .25], 28, -15, 6.6, 0], ['앞 왼쪽 바퀴', [1.3, .55, -.12], 128, -8, 2.3, 1], ['앞 축', [1.35, 0, -.05], 166, -10, 3.3, 1], ['뒤 왼쪽 바퀴', [-1.35, .55, -.12], 52, -8, 2.3, 1], ['뒤 축', [-1.4, 0, -.05], -14, -10, 3.3, 1], ['옆', [0, 0, -.05], 90, -3, 5.2, 1], ['위', [0, 0, 0], 0, -88, 6, 1], ['아래', [0, 0, -.1], 25, 9, 3.6, 1]];
const KEYS = ['f', 'r', 'strut', 'equal', 'assist', 'axles', 'centre', 'freqF', 'freqR', 'zeta', 'arbF', 'arbR', 'drive', 'down', 'level', 'steer', 'power', 'grip'];      // the order Read() in lab.cpp expects

const $ = s => document.querySelector(s), Q = new URLSearchParams(location.search), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), rad = Math.PI / 180;
const S = { f: 0, r: 9, strut: 0, equal: 0, assist: 1, axles: 1, centre: 1, freqF: 1.55, freqR: 1.7, zeta: .34, arbF: 9, arbR: 5, drive: .45, down: 0, level: 0, steer: 1, power: 1, grip: 1 };
const DIALS = [['다운포스', 'down', 0, 100, '빠를수록 차를 땅에 꾹 누름'], ['안 뒤집힘', 'level', 0, 100, '기울거나 튕겨 올라도 똑바로 세움'], ['조향 민감도', 'steer', 50, 300, '핸들이 더 빨리, 더 확 꺾임'], ['엔진 파워', 'power', 30, 300, '더 세게 튀어 나감'], ['접지력', 'grip', 30, 250, '타이어가 땅에 더 달라붙음. 낮추면 빙판']], REST = { down: 0, level: 0, steer: 1, power: 1, grip: 1 };      // five overrides, not physics: Dials.h
const U = { map: 0, rough: 1, relief: 1, stone: .5, speed: 25, time: 1, pilot: false, paused: false, lines: false, panel: true, view: 0, post: 0, amp: 60, freq: 1 };
const canvas = $('canvas'), coarse = matchMedia('(pointer:coarse)').matches, low = Q.has('low') ? Q.get('low') !== '0' : coarse;
const die = e => { console.error(e); $('#load').hidden = false; $('#load').classList.add('err'); $('#msg').textContent = e.message ?? e; };
const bar = (t, k) => { $('#msg').textContent = t; $('#bar i').style.width = k * 100 + '%'; };

// ---------------------------------------------------------------- physics module and its workers
bar('물리 불러오는 중', .05);
let view; try { view = makeView(canvas, low); } catch (e) { die(e); throw e; }
const none = () => 0, code = await fetch('lab.wasm').then(r => { if (!r.ok) throw Error('lab.wasm ' + r.status); return r.arrayBuffer(); }).then(b => WebAssembly.compile(b)).catch(e => { die(e); throw e; });
const m = (await WebAssembly.instantiate(code, { wasi_snapshot_preview1: { fd_close: none, fd_seek: none, fd_write: none } })).exports; m._initialize();
const mem = (T, p, n) => new T(m.memory.buffer, p, n), num = () => mem(Float64Array, m.num(), 256), send = () => num().set(KEYS.map(k => +S[k]));
const spawn = () => { const w = new Worker('worker.js', { type: 'module' }); w.postMessage({ module: code }); w.onerror = e => die(Error('계산 작업 오류: ' + e.message)); return w; };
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
      if (first) bar('지형 만드는 중', .3 + .65 * (a.coarse.length + a.close.length) / 100);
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
  const need = [`data/${KINDS[S.f][0]}F.gz`, `data/${KINDS[S.r][0]}R.gz`, 'data/common.gz']; return Promise.all(need.map(view.pack)).catch(e => note('부품을 불러오지 못했습니다. ' + e.message));
}
function rebuild() { send(); m.setup(); m.rebuild(); read(); return dress(); }
function home() { send(); m.setup(); m.home(); read(); cut = true; return dress(); }
const tune = () => { send(); m.tune(); };
const setKind = (end, k) => { S[end] = k; rebuild(); refresh(); };
const nextKind = end => { let k = S[end]; do k = (k + 1) % 15; while (!(KINDS[k][4] & (end === 'f' ? FRONT : REAR))); setKind(end, k); };
const setMap = k => { U.map = k; build(); refresh(); };

// ---------------------------------------------------------------- comparison runs
const results = []; let measuring = '';
function measure(all) {
  if (measuring || land.loading || land.map === BENCH) return;
  const runs = all ? KINDS.map((k, i) => ({ ...S, f: k[4] & FRONT ? i : S.f, r: k[4] & REAR ? i : S.r })) : [{ ...S }], out = Array(runs.length), n = Math.min(runs.length, clamp(cores - 2, 1, 6)); let at = 0, done = 0;
  const args = [land.map, U.stone, land.relief, land.rough], map = MAPS[land.map]; measuring = `측정 중 0/${runs.length}`; refresh();
  for (let k = 0; k < n; ++k) {
    const w = spawn(), go = () => { if (at < runs.length) { const index = at++; w.postMessage({ index, run: KEYS.map(k => +runs[index][k]) }); } else w.terminate(); };
    w.postMessage({ land: args });
    w.onmessage = ({ data: d }) => {
      if (d.ready) return go(); const s = runs[d.index], [g, load, camber, travel, roll, air, ok] = d.result;
      out[d.index] = { name: `${KINDS[s.f][1]} / ${KINDS[s.r][1]}${s.strut ? ' [직선]' : ''}${Object.keys(REST).some(k => s[k] !== REST[k]) ? ' [내 맘대로]' : ''}${ok ? '' : ' (전복)'}`, map, v: [g, load, camber, travel, roll, air] };
      measuring = `측정 중 ${++done}/${runs.length}`; go();
      if (done === runs.length) { if (all) results.length = 0; results.push(...out); while (results.length > 15) results.shift(); measuring = ''; table(); }
      refresh();
    };
  }
}
const COLS = [['진동', v => v.toFixed(3) + ' g'], ['접지 변동', v => v.toFixed(1) + ' %'], ['캠버 폭', v => v.toFixed(2) + '°'], ['이동 폭', v => v.toFixed(0) + ' mm'], ['최대 롤', v => v.toFixed(1) + '°'], ['뜬 시간', v => v.toFixed(1) + ' %']];
function table() {
  $('#table').hidden = !results.length; if (!results.length) return;
  const lo = COLS.map((_, c) => Math.min(...results.map(r => r.v[c]))), hi = COLS.map((_, c) => Math.max(...results.map(r => r.v[c]))), mix = k => `rgb(${[[89, 217, 128], [255, 148, 52]].reduce((a, b) => a.map((v, i) => Math.round(v + (b[i] - v) * k)))})`;
  $('#table table').innerHTML = `<thead><tr><th>앞 / 뒤<th>지형${COLS.map(c => `<th>${c[0]}`).join('')}</thead><tbody>` + results.map(r => `<tr><td>${r.name}<td>${r.map}${r.v.map((v, c) => `<td${results.length > 1 && c < 5 ? ` style="color:${mix((v - lo[c]) / Math.max(1e-6, hi[c] - lo[c]))}"` : ''}>${COLS[c][1](v)}`).join('')}`).join('') + '</tbody>';
}

// ---------------------------------------------------------------- panel
const sync = [];                                                                 // each control redraws itself from the state
const refresh = () => { for (const f of sync) f(); };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const button = (to, text, act, on, title) => {
  const b = el('button'); b.type = 'button'; if (title) b.title = title; to.append(b);
  b.onclick = () => { act(); refresh(); b.blur(); }; sync.push(() => { b.textContent = typeof text === 'function' ? text() : text; if (on) b.setAttribute('aria-pressed', !!on()); }); return b;
};
const slider = (to, name, lo, hi, step, get, set, unit, done) => {
  const l = el('label', 'slide'), i = el('input'), o = el('output'); l.append(el('span', '', name), i, o); Object.assign(i, { type: 'range', min: lo, max: hi, step }); to.append(l);
  const draw = () => { i.value = get(); o.textContent = (+get()).toFixed(unit[0]) + unit[1]; i.style.setProperty('--k', (get() - lo) / (hi - lo) * 100 + '%'); };
  i.oninput = () => { set(+i.value); draw(); }; i.onchange = () => { done?.(); }; i.onpointerup = () => i.blur(); sync.push(draw);
};
{
  const D = el('div', 'mine'), hd = el('h2', '', '내 맘대로'); $('#mine').append(D); D.append(hd); button(hd, '기본값', () => { Object.assign(S, REST); tune(); });
  for (const [n, k, lo, hi, what] of DIALS) { slider(D, n, lo, hi, 5, () => S[k] * 100, v => { S[k] = v / 100; tune(); }, [0, ' %']); D.append(el('p', '', what)); }
}
const row = (id, n) => { const r = el('div', 'grid g' + n); $(id).append(r); return r; };
for (const [end, side] of [['f', FRONT], ['r', REAR]]) {
  const g = row('#' + end, 2); KINDS.forEach((k, i) => { if (k[4] & side) button(g, k[1], () => setKind(end, i), () => S[end] === i, k[2]); });
  const p = el('p'); $('#' + end).append(p); sync.push(() => { p.textContent = `${KINDS[S[end]][2]}. ${KINDS[S[end]][3]}`; });
}
{
  const g = row('#maps', 3); MAPS.forEach((n, i) => button(g, n, () => setMap(i), () => U.map === i));
  const a = el('div'), b = el('div'); $('#maps').append(a, b); sync.push(() => { a.hidden = U.map === BENCH; b.hidden = U.map !== BENCH; });
  slider(a, '거칠기', 0, 2.5, .01, () => U.rough, v => U.rough = v, [2, ' x']); slider(a, '굴곡', 0, 1.5, .01, () => U.relief, v => U.relief = v, [2, ' x']);
  slider(a, '돌 크기', .2, 1.1, .01, () => U.stone, v => U.stone = v, [2, ' m'], () => { if (U.map !== BENCH) build(); });
  const post = () => m.post(U.post, U.amp / 1000, U.freq), h = el('div', 'grid g5'); b.append(h); ['상하', '롤', '피치', '비틀림', '한 바퀴'].forEach((n, i) => button(h, n, () => { U.post = i; post(); }, () => U.post === i));
  slider(b, '진폭', 0, 120, 1, () => U.amp, v => { U.amp = v; post(); }, [0, ' mm']); slider(b, '주파수', .2, 12, .1, () => U.freq, v => { U.freq = v; post(); }, [1, ' Hz']); post();
}
{
  const g = row('#mode', 2); button(g, '실제 링크', () => { S.strut = 0; rebuild(); }, () => !S.strut); button(g, '일반 게임식 (직선)', () => { S.strut = 1; rebuild(); }, () => S.strut);
  button(g, '무게 똑같이', () => { S.equal = +!S.equal; rebuild(); }, () => S.equal); button(g, '주행 보조', () => { S.assist = +!S.assist; tune(); }, () => S.assist);
  button(g, () => '좌우 디퍼: ' + DIFF[S.axles], () => { S.axles = (S.axles + 1) % 3; tune(); }, () => S.axles); button(g, () => '앞뒤 디퍼: ' + DIFF[S.centre], () => { S.centre = (S.centre + 1) % 3; tune(); }, () => S.centre);
  const t = $('#tune'), s = (n, k, lo, hi, step, u) => slider(t, n, lo, hi, step, () => S[k], v => { S[k] = v; tune(); }, u);
  s('앞 스프링', 'freqF', .9, 3.2, .01, [2, ' Hz']); s('뒤 스프링', 'freqR', .9, 3.2, .01, [2, ' Hz']); s('감쇠비', 'zeta', .05, 1, .01, [2, '']); s('앞 스태빌라이저', 'arbF', 0, 40, 1, [0, ' N/mm']); s('뒤 스태빌라이저', 'arbR', 0, 40, 1, [0, ' N/mm']); s('앞 구동 비율', 'drive', 0, 1, .01, [2, '']);
}
const slow = () => { U.time = U.time > .5 ? .2 : U.time > .1 ? .05 : 1; }, nextView = (d = 1) => { U.view = (U.view + d + VIEWS.length) % VIEWS.length; cam.yaw = cam.pitch = 0; cam.zoom = 1; cut = true; };
{
  const g = row('#see', 2); button(g, '자동 주행', () => U.pilot = !U.pilot, () => U.pilot, 'F'); button(g, '링크·힘 표시', () => U.lines = !U.lines, () => U.lines, 'L');
  slider($('#see'), '자동 주행 속도', 3, 90, 1, () => U.speed, v => U.speed = v, [0, ' km/h']);
  const h = row('#see', 2); button(h, () => `시간 ${(U.time * 100).toFixed(0)} %`, slow, () => U.time < 1, 'T'); button(h, () => '카메라: ' + VIEWS[U.view][0], () => nextView(), null, 'C');
  button(h, '제자리 복구', rebuild, null, 'R'); button(h, '출발점으로', home, null, 'Backspace');
  const c = row('#compare', 2); const one = button(c, () => measuring || '이 조합 측정', () => measure(false), () => measuring), all = button(c, '15종 전부 비교', () => measure(true)); sync.push(() => { one.disabled = all.disabled = !!measuring || land.loading || U.map === BENCH; });
}
$('#clear').onclick = () => { results.length = 0; table(); };
const cells = []; { const t = $('#nums'), h = el('tr'); h.append(el('th'), ...['앞좌', '앞우', '뒤좌', '뒤우'].map(n => el('th', '', n))); t.append(h); ['이동 mm', '하중 kN', '캠버 °', '토인 °', '스프링 kN', '슬립 %'].forEach((n, r) => { const tr = el('tr'); tr.append(el('th', '', n)); for (let i = 0; i < 4; ++i) { const d = el('td'); tr.append(d); cells.push([d, i, r]); } t.append(tr); }); }
function numbers() {
  const n = car.n, bench = U.map === BENCH, set = (e, t) => { if (e.textContent !== t) e.textContent = t; };
  set($('#speed'), land.loading ? '지형 만드는 중' : bench ? '4축 가진기' : `${Math.abs(car.speed * 3.6).toFixed(0)} km/h`);
  set($('#gear'), land.loading || bench ? (U.paused ? '일시정지' : '') : `${car.speed < -.6 ? 'R' : n[6]}단  ${n[7].toFixed(0)} rpm${U.paused ? '  일시정지' : U.pilot ? '  자동' : ''}`.replace('R단', 'R'));
  if (!U.panel) return;
  for (const [d, i, r] of cells) { set(d, (n[25 + i * 7 + r] + 0).toFixed([0, 1, 2, 2, 1, 0][r]).replace(/^-(0\.?0*)$/, '$1')); d.className = n[24 + i * 7] ? '' : 'air'; }
  const c = v => S.strut ? '지면' : v.toFixed(0) + ' mm';
  set($('#more'), `롤 ${n[8].toFixed(1)}°  피치 ${n[9].toFixed(1)}°  횡가속 ${n[10].toFixed(2)} g\n롤센터 (평지 추정)  앞 ${c(n[11])}  뒤 ${c(n[12])}\n상하 진동 ${n[13].toFixed(2)} g  접지력 변동 ${n[14].toFixed(0)} %  (최근 2초)\n총 ${n[15].toFixed(0)} kg  스프링 아래  앞 ${n[16].toFixed(0)}  뒤 ${n[17].toFixed(0)} kg`);
}
let noteAt; const note = t => { $('#note').textContent = t; $('#note').hidden = false; clearTimeout(noteAt); noteAt = setTimeout(() => $('#note').hidden = true, 5000); };
const panel = on => { U.panel = on; document.body.classList.toggle('bare', !on); };
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { const again = U.panel && document.body.dataset.tab === b.dataset.tab; document.body.dataset.tab = b.dataset.tab; panel(!again); tabs(); });
const tabs = () => document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', U.panel && document.body.dataset.tab === b.dataset.tab));

// ---------------------------------------------------------------- input
const keys = new Set(), touch = { steer: 0, gas: 0, hand: 0 }, cam = { yaw: 0, pitch: 0, zoom: 1, head: 0, z: 0 };
const HOT = { KeyC: () => nextView(), KeyV: () => nextView(-1), KeyT: slow, KeyP: () => U.paused = !U.paused, KeyL: () => U.lines = !U.lines, KeyH: () => { panel(!U.panel); tabs(); }, KeyF: () => U.pilot = !U.pilot, KeyR: rebuild, Backspace: home, Digit1: () => nextKind('f'), Digit2: () => nextKind('r'), Digit3: () => setMap((U.map + 1) % 6) };
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab') return; if (document.activeElement?.type === 'range' && /^Arrow|Home|End|Page/.test(e.code)) return;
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
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); die(Error('그래픽 장치가 초기화되었습니다. 페이지를 새로고침하세요.')); });

// ---------------------------------------------------------------- start
for (const [k, v] of Q) { if (k === 'map') U.map = clamp(+v | 0, 0, 5); if (k === 'view') U.view = clamp(+v | 0, 0, 7); for (const [e, s] of [['f', FRONT], ['r', REAR]]) if (k === e && KINDS[+v]?.[4] & s) S[e] = +v; if (k === 'pilot') { U.pilot = true; if (+v) U.speed = clamp(+v, 3, 90); } if (k === 'lines') U.lines = true; }
document.body.dataset.tab = 'susp'; panel(!matchMedia('(max-width:900px),(max-height:520px)').matches); tabs(); refresh();
try {
  bar('부품과 재질 불러오는 중', .15); const goods = Promise.all([view.images('data/'), view.pack(`data/${KINDS[S.f][0]}F.gz`), view.pack(`data/${KINDS[S.r][0]}R.gz`), view.pack('data/common.gz')]);
  build(); await goods; await new Promise(r => { const t = setInterval(() => { if (!land.loading) { clearInterval(t); r(); } }, 15); });
  first = false; $('#load').hidden = true; document.body.classList.add('on'); last = performance.now(); requestAnimationFrame(frame);
} catch (e) { die(e); }
window.lab = { S, U, m, car, land, view, perf, res, results, cam, setKind, setMap, measure, rebuild, home, refresh, nextView, panel };
