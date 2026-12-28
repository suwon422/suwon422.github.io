import { plant, Field } from './forest.js';
const fields = new Map();
onmessage = ({ data }) => {
  if (data.flow) { // one 50 ms step of the water around the walker
    for (const i of fields.keys()) if (Math.abs(i - data.flow[1]) > 9) fields.delete(i);
    const maps = data.flow.filter(i => fields.has(i)).map(i => [i, fields.get(i).step(data.time)]); postMessage({ maps }, maps.map(m => m[1].buffer)); return;
  }
  const o = plant(data.index), tr = []; fields.set(o.index, new Field(o.mask)); delete o.mask;
  for (const [, a] of o.items) tr.push(a.buffer); for (const m of [o.ground, o.water]) tr.push(m.vb, m.ib);
  postMessage(o, tr);
};
