// Runs the same physics module off the main thread: ground blocks, or whole comparison runs.
let m;
const buf = (T, p, n) => new T(m.memory.buffer, p, n);
onmessage = async ({ data: d }) => {
  if (d.module) {
    const none = () => 0;
    m = (await WebAssembly.instantiate(d.module, { wasi_snapshot_preview1: { fd_close: none, fd_seek: none, fd_write: none } })).exports;
    m._initialize(); return postMessage({ ready: 1 });
  }
  if (d.land) { m.land(...d.land); if (d.coarse) { const p = m.coarse(); buf(Float32Array, p, 512 * 512 * 2).set(d.coarse); } return; }
  if (d.block) {
    const [L, i, j] = d.block; m.surface(L, i, j); const p = m.tile_out(), out = m.memory.buffer.slice(p, p + 98304);
    return postMessage({ gen: d.gen, block: d.block, out }, [out]);
  }
  if (d.run) { buf(Float64Array, m.num(), 256).set(d.run); m.measure(); postMessage({ index: d.index, result: [...buf(Float64Array, m.num(), 7)] }); }
};
