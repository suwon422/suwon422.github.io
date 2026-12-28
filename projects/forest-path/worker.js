import { plant, Ground } from './forest.js';
let geo, ground;
onmessage = ({ data }) => {
  if (data.geo) { geo = data.geo; ground = new Ground(geo, data.ground); return; }
  const o = plant(data.index, geo, ground), tr = [];
  for (const [, a] of o.items) tr.push(a.buffer); for (const m of o.meshes) tr.push(m.vb, m.ib);
  postMessage(o, tr);
};
