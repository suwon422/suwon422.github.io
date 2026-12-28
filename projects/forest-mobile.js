// Pack only the coarse geometry already in geo.0. Later desktop LODs keep their original offsets.
export function compactGeometry(pack, parts, data) {
  const header = new Uint32Array(data, 4, new Uint32Array(data, 0, 1)[0] * 5);
  const counts = new Uint32Array(parts.length);
  let indices = 0, vertices = 0;
  for (let i = 0; i < header.length; i += 5) {
    const id = header[i], level = parts[id].m.lod[header[i + 1]];
    counts[id] += header[i + 2];
    level[0] = indices;
    indices += level[1] + (level[1] & 1);
  }
  parts.forEach(({ m }, i) => { m.v = vertices; vertices += counts[i]; });
  pack.vb = vertices * 20;
  pack.ib = indices * 2;
  pack.geo = 1;
}

export function touchControls(canvas, player, keys, settings, audio, toggleMenu, jump) {
  const controls = document.createElement('div');
  controls.id = 'controls';
  controls.innerHTML = '<button id="pause">Menu</button><button id="hop">Jump</button><div id="stick"><i></i></div>';
  document.body.append(controls);
  const hint = document.querySelector('#hint'), stick = controls.querySelector('#stick');
  hint.textContent = 'Left: Move   /   Right: Look';
  let move, look;
  const release = () => {
    move = look = null;
    keys.clear();
    stick.removeAttribute('style');
    stick.firstChild.removeAttribute('style');
  };
  controls.querySelector('#pause').onclick = () => { release(); toggleMenu(true); };
  controls.querySelector('#hop').onpointerdown = e => { e.preventDefault(); audio(); jump(); };
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || !document.querySelector('#menu').hidden) return;
    e.preventDefault(); audio(); hint.hidden = true;
    const point = { id: e.pointerId, x: e.clientX, y: e.clientY };
    if (point.x < canvas.clientWidth / 2 && !move) {
      move = point;
      stick.style.cssText = 'left:' + move.x + 'px;top:' + move.y + 'px;bottom:auto';
    } else if (!look) look = point;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (move?.id === e.pointerId) {
      const x = e.clientX - move.x, y = e.clientY - move.y, d = Math.hypot(x, y);
      const radius = Math.min(1, 30 / (d || 1)), edge = Math.max(7, d * .38);
      stick.firstChild.style.transform = 'translate(' + x * radius + 'px,' + y * radius + 'px)';
      for (const [key, active] of [['KeyW', y < -edge], ['KeyS', y > edge], ['KeyA', x < -edge], ['KeyD', x > edge], ['ShiftLeft', d > 68]]) {
        if (active) keys.add(key); else keys.delete(key);
      }
    } else if (look?.id === e.pointerId) {
      const k = settings.sens * 180 / Math.min(canvas.clientWidth, canvas.clientHeight);
      player.yaw += (e.clientX - look.x) * k;
      player.pitch = Math.max(-85, Math.min(85, player.pitch + (e.clientY - look.y) * k * (settings.inv ? -1 : 1)));
      look.x = e.clientX; look.y = e.clientY;
    }
  });
  canvas.addEventListener('lostpointercapture', e => {
    if (look?.id === e.pointerId) look = null;
    if (move?.id === e.pointerId) {
      move = null; keys.clear();
      stick.removeAttribute('style'); stick.firstChild.removeAttribute('style');
    }
  });
  window.addEventListener('blur', release);
}
