// The same ground and physics off the main thread: ground blocks, or whole comparison runs.
import { start, block, Field, pilot, route } from './field.js';
import { Tank } from './core.js';
import { TYPES, build } from './types.js';
let ready, kind = 0; const queue = []; let m;
const settle = d => {
  if (d.land) { kind = d.land[0]; m.land(...d.land); if (d.coarse) { const p = m.coarse(); new Float32Array(m.memory.buffer, p, 512 * 512 * 2).set(d.coarse); } return; }
  if (d.block) { const out = block(m, kind, ...d.block); return postMessage({ gen: d.gen, block: d.block, out }, [out]); }
  if (d.run) postMessage({ index: d.index, result: measure(d.run) });
};
function measure({ type, g, S, kind, relief, rough, speed }) {                    // 20 s on the same track, the first 3 s do not count
  const t = TYPES[type], field = new Field(m, kind); field.relief = relief; field.rough = rough; const tank = new Tank(s => build(t, g, s), S, field), dt = tank.dt; tank.place(0, route(kind, 0), Math.atan2(route(kind, 2) - route(kind, 0), 2));
  for (let i = 0; i < 800; ++i) tank.step(tank.control({ hand: 1 }));
  let n = 0, g2 = 0, top = 0, lo = 9, hi = -9, p0 = 9, p1 = -9, s1 = 0, s2 = 0, ok = 1; const q = tank.side.flatMap(s => s.wheels);
  for (let i = 0; i < 8000; ++i) {
    tank.step(pilot(tank, kind, speed)); if (i < 1200) continue; ++n; const a = tank.g - 1; g2 += a * a; top = Math.max(top, Math.abs(a)); const p = tank.pitch * 57.2958; p0 = Math.min(p0, p); p1 = Math.max(p1, p); if (tank.R[8] < .3) ok = 0;
    for (const w of q) { const z = (w.u.w[2 * w.i + 1] - w.u.w0[2 * w.i + 1]) * 1000; lo = Math.min(lo, z); hi = Math.max(hi, z); s1 += w.N; s2 += w.N * w.N; }
  }
  const mean = s1 / n / q.length; return [Math.sqrt(g2 / n), top, 100 * Math.sqrt(Math.max(0, s2 / n / q.length - mean * mean)) / mean, p1 - p0, hi === -9 ? 0 : hi - lo, ok];
}
onmessage = async ({ data: d }) => {
  if (d.module) { ready = start(d.module); m = await ready; queue.splice(0).forEach(settle); return postMessage({ ready: 1 }); }
  m ? settle(d) : queue.push(d);
};
