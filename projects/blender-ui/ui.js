// Sidebar in the manner of the Blender add-ons Platform and Track Gen: tall category buttons, a foldable Drive under them, then the chosen category's panel.
// const ui = sidebar(element, title); const body = ui.category('ID', 'Name'); ui.slider(body, ...); ... ui.refresh() redraws every control from the state.
export function sidebar(root, title) {
  const sync = [], bodies = {}, refresh = () => { for (const f of sync) f(); };
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
  const fold = (to, cls, name, open = true) => { const d = el('details', cls), s = el('summary', '', name), b = el('div', 'body'); d.open = open; d.append(s, b); to.append(d); s.onclick = () => setTimeout(() => s.blur()); return b; };
  const top = fold(root, 'panel', title), cats = el('div', 'cats'); top.append(cats); const drive = fold(top, 'panel sub', 'Drive', !matchMedia('(max-width:900px),(max-height:520px)').matches);
  const tool = fold(root, 'panel', ''), name = tool.parentNode.firstChild; root.classList.add('bui');
  const show = id => { for (const k in bodies) { bodies[k][0].hidden = k !== id; bodies[k][1].setAttribute('aria-pressed', k === id); if (k === id) name.textContent = bodies[k][1].textContent; } };
  const button = (to, text, act, on, tip = '') => {
    const b = el('button'); b.type = 'button'; b.title = tip; to.append(b);
    b.onclick = () => { act(); refresh(); b.blur(); }; sync.push(() => { b.textContent = typeof text === 'function' ? text() : text; if (on) b.setAttribute('aria-pressed', !!on()); }); return b;
  };
  const split = (to, label) => { const r = el('div', 'split'); r.append(el('span', '', label)); to.append(r); return r; };
  return {
    sync, refresh, drive, show, button, el,
    category(id, label) { const b = el('button', 'cat', label), d = el('div'); b.type = 'button'; b.onclick = () => { show(id); tool.parentNode.open = true; b.blur(); }; cats.append(b); tool.append(d); bodies[id] = [d, b]; if (Object.keys(bodies).length === 1) show(id); else d.hidden = true; return d; },
    section: (to, label, open = true) => fold(to, 'section', label, open),
    box(to, label) { const b = el('div', 'box'); if (label) b.append(el('h3', '', label)); to.append(b); return b; },
    row(to) { const r = el('div', 'row'); to.append(r); return r; },
    info(to, text) { const p = el('p'); to.append(p); if (typeof text === 'function') sync.push(() => { p.textContent = text(); }); else p.textContent = text; return p; },
    // the value sits inside the bar: drag anywhere on it
    slider(to, label, lo, hi, step, get, set, [digits, unit], done, tip = '') {
      const l = el('label', 'num'), i = el('input'), o = el('output'); l.title = tip; l.append(i, el('span', '', label), o); Object.assign(i, { type: 'range', min: lo, max: hi, step }); to.append(l);
      const draw = () => { i.value = get(); o.textContent = (+get()).toFixed(digits) + unit; l.style.setProperty('--k', (get() - lo) / (hi - lo) * 100 + '%'); };
      i.oninput = () => { set(+i.value); draw(); }; i.onchange = () => done?.(); i.onpointerup = () => i.blur(); sync.push(draw);
    },
    // a whole number that is typed: click it, type, Enter. Arrow up and down step it, Escape leaves it as it was. Only a lowest value
    number(to, label, lo, get, set, tip = '') {
      const l = el('label', 'num typed'), i = el('input'); l.title = tip; l.append(el('span', '', label), i); Object.assign(i, { type: 'text', inputMode: 'numeric', autocomplete: 'off', spellcheck: false }); to.append(l); let live = false;
      const draw = () => { if (!live) i.value = get(); }, put = v => { if (Number.isFinite(v) && (v = Math.max(lo, Math.round(v))) !== get()) { set(v); refresh(); } };
      i.onfocus = () => { live = true; i.select(); }; i.onblur = () => { live = false; if (i.value.trim()) put(+i.value); draw(); };
      i.onkeydown = e => { const d = { ArrowUp: 1, ArrowDown: -1 }[e.code]; if (e.key === 'Enter') i.blur(); else if (e.key === 'Escape') { i.value = get(); i.blur(); } else if (d) { e.preventDefault(); put((+i.value || 0) + d); i.value = get(); i.select(); } }; sync.push(draw);
    },
    // items: [value, name, tip]
    choice(to, label, items, get, set) {
      const s = el('select'); s.ariaLabel = label; for (const [v, n, tip] of items) { const o = new Option(n, v); o.title = tip ?? ''; s.append(o); }
      s.onchange = () => { set(+s.value); refresh(); s.blur(); }; split(to, label).append(s); sync.push(() => { s.value = get(); });
    },
    expand(to, label, items, get, set) { const r = el('div', 'row'); (label ? split(to, label) : to).append(r); for (const [v, n, tip] of items) button(r, n, () => set(v), () => get() === v, tip); },
    check(to, label, get, set, tip = '') { const l = el('label', 'check'), i = el('input'); i.type = 'checkbox'; l.title = tip; l.append(i, label); to.append(l); i.onchange = () => { set(i.checked); refresh(); i.blur(); }; sync.push(() => { i.checked = !!get(); }); },
  };
}
// true when the page must leave this key to a focused control; a driving key takes the focus away instead
export function keyTaken(e) {
  const a = document.activeElement, s = a?.closest?.('select'); if (a?.type === 'range') return /^(Arrow|Home|End|Page)/.test(e.code);
  if (a?.type === 'text') return true; if (!s) return false; if (/^(Arrow|Enter|Escape|Space|Home|End|Page)/.test(e.code)) return true; a.blur(); s.blur(); return false;
}
