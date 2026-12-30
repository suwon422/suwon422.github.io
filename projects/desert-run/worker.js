// Runs the physics module off the main thread: ground blocks, and the draw of bushes and stones.
let m;
const buf = (T, p, n) => new T(m.memory.buffer, p, n);
onmessage = async ({ data: d }) => {
  if (d.module) {
    const none = () => 0;
    m = (await WebAssembly.instantiate(d.module, { wasi_snapshot_preview1: { fd_close: none, fd_seek: none, fd_write: none } })).exports;
    m._initialize(); return postMessage({ ready: 1 });
  }
  if (d.land) { m.land(...d.land); if (d.coarse) { const p = m.coarse(); buf(Float32Array, p, 512 * 512 * 2).set(d.coarse); } return; }
  if (d.far) { m.surface(2, ...d.far); m.hills(); const o = new Float32Array(16384); o.set(buf(Float32Array, buf(Float64Array, m.num(), 1)[0], 16384)); return postMessage({ far: d.far, out: o }, [o.buffer]); }
  if (d.scatter) { const n = m.scatter(), p = buf(Float64Array, m.num(), 1)[0]; return postMessage({ plants: buf(Float32Array, p, n * 8).slice() }); }
  if (d.block) {
    const [L, i, j] = d.block; m.surface(L, i, j); const p = m.tile_out(), out = m.memory.buffer.slice(p, p + 98304);
    return postMessage({ gen: d.gen, block: d.block, out }, [out]);
  }

};
