import { h, $, clamp, esc, sleep } from './util.js';
import { icon } from './icons.js';

// ---------- toasts ----------
let toastBox;
export function toast(msg, kind = 'ok', ms = 3200) {
  if (!toastBox) { toastBox = h('div.toasts'); document.body.append(toastBox); }
  const t = h('div.toast.' + kind, { html: icon(kind === 'ok' ? 'check' : kind === 'err' ? 'alert' : 'info') }, h('span', msg));
  toastBox.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, ms);
}

// ---------- popover ----------
let curPop = null;
export function closePop() { if (curPop) { curPop.el.remove(); document.removeEventListener('mousedown', curPop.away, true); document.removeEventListener('keydown', curPop.key, true); window.removeEventListener('blur', curPop.blur); curPop.onClose && curPop.onClose(); curPop = null; } }
export function popover(content, anchor, { onClose, align = 'left', width, matchWidth } = {}) {
  closePop();
  const el = h('div.pop', content);
  document.body.append(el);
  const pos = () => {
    let x, y, w = el.offsetWidth, hgt = el.offsetHeight;
    if (anchor instanceof Element) {
      const r = anchor.getBoundingClientRect();
      if (matchWidth) el.style.minWidth = r.width + 'px';
      if (width) el.style.width = width + 'px';
      w = el.offsetWidth; hgt = el.offsetHeight;
      x = align === 'right' ? r.right - w : r.left; y = r.bottom + 6;
      if (y + hgt > innerHeight - 10) y = Math.max(10, r.top - hgt - 6);
    } else { x = anchor.x; y = anchor.y; if (y + hgt > innerHeight - 10) y = Math.max(10, innerHeight - hgt - 10); }
    x = clamp(x, 10, innerWidth - w - 10);
    el.style.left = x + 'px'; el.style.top = y + 'px';
  };
  pos();
  const away = (e) => { if (!el.contains(e.target) && !(anchor instanceof Element && anchor.contains(e.target))) closePop(); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); } };
  const blur = () => closePop();
  document.addEventListener('mousedown', away, true); document.addEventListener('keydown', key, true); window.addEventListener('blur', blur);
  curPop = { el, away, key, blur, onClose };
  return el;
}
export function menu(items, anchor, opts) {
  const content = items.filter(Boolean).map((it) => it.sep ? h('div.pop-sep') : h('button.pop-item', { class: [it.danger && 'danger', it.on && 'sel-on'].filter(Boolean).join(' '), disabled: it.disabled, onclick: () => { closePop(); it.onClick && it.onClick(); } }, it.icon && h('span', { html: icon(it.icon), style: { display: 'contents' } }), h('span', it.label)));
  return popover(content, anchor, opts);
}

// ---------- Select personnalisé ----------
export function Select({ options, value, onChange, placeholder = 'Choisir…', compact, search }) {
  const opts = () => (typeof options === 'function' ? options() : options).map((o) => (typeof o === 'object' ? o : { value: o, label: o }));
  const label = h('span');
  const btn = h('button.sel-btn', { type: 'button', class: compact ? 'compact' : '' }, label, h('span', { html: icon('chevd'), style: { display: 'contents' } }));
  const root = h('div.sel', btn);
  let val = value;
  const paint = () => { const o = opts().find((x) => x.value === val); label.textContent = o ? o.label : (val || placeholder); label.className = o || val ? '' : 'ph'; };
  paint();
  const open = () => {
    btn.classList.add('open');
    const all = opts(); const list = h('div');
    const draw = (q = '') => { list.replaceChildren(...all.filter((o) => !q || o.label.toLowerCase().includes(q.toLowerCase())).map((o) => h('button.pop-item', { class: o.value === val ? 'sel-on' : '', onclick: () => { val = o.value; paint(); closePop(); onChange && onChange(val); } }, o.label))); };
    draw();
    const content = [];
    let si;
    if (search || all.length > 9) { si = h('input.input', { placeholder: 'Rechercher…', oninput: (e) => draw(e.target.value) }); content.push(h('div.pop-search', si)); }
    content.push(list);
    popover(content, btn, { matchWidth: true, onClose: () => btn.classList.remove('open') });
    si && si.focus();
  };
  btn.addEventListener('click', () => (btn.classList.contains('open') ? closePop() : open()));
  Object.defineProperty(root, 'value', { get: () => val, set: (v) => { val = v; paint(); } });
  return root;
}

export const toggle = (on, onChange) => {
  const t = h('button.toggle', { type: 'button', class: on ? 'on' : '', role: 'switch' });
  t.onclick = () => { t.classList.toggle('on'); onChange && onChange(t.classList.contains('on')); };
  Object.defineProperty(t, 'checked', { get: () => t.classList.contains('on'), set: (v) => t.classList.toggle('on', !!v) });
  return t;
};
export function seg(options, value, onChange) {
  const thumb = h('i.thumb'); const root = h('div.seg', thumb);
  const btns = options.map((o) => { const v = typeof o === 'object' ? o.value : o, l = typeof o === 'object' ? o.label : o; const b = h('button', { type: 'button', onclick: () => set(v, true) }, l); b._v = v; root.append(b); return b; });
  function place() { const b = btns.find((x) => x._v === value); if (!b) return; thumb.style.left = b.offsetLeft + 'px'; thumb.style.width = b.offsetWidth + 'px'; btns.forEach((x) => x.classList.toggle('on', x === b)); }
  function set(v, fire) { value = v; place(); fire && onChange && onChange(v); }
  requestAnimationFrame(() => requestAnimationFrame(place));
  new ResizeObserver(place).observe(root);
  root.set = (v) => set(v, false);
  return root;
}
export const badge = (text, cls = 'b-gray', plain) => h('span.badge', { class: cls + (plain ? ' plain' : '') }, text);
export const field = (label, control, cls = '') => h('div.field', { class: cls }, label && h('label', label), control);
export const btn = (label, { icon: ic, kind = '', onClick, sm, title } = {}) => h('button.btn', { type: 'button', class: [kind, sm && 'sm'].filter(Boolean).join(' '), title, onclick: onClick, html: ic ? icon(ic) : null }, label && h('span', label));
export const ibtn = (ic, title, onClick) => h('button.ibtn', { type: 'button', title, 'aria-label': title, onclick: onClick, html: icon(ic) });
export const empty = (ic, title, sub, action) => h('div.empty', { html: icon(ic) }, h('b', title), sub && h('span', sub), action);

// ---------- modales ----------
export function modal({ title, sub, body, actions = [], wide, onClose, dismiss = true }) {
  const bodyEl = h('div.modal-b', body);
  const foot = h('div.modal-f');
  const m = h('div.modal', { class: wide ? 'wide' : '', role: 'dialog', 'aria-modal': 'true' },
    h('div.modal-h', h('h3', title), sub && h('p', sub)), bodyEl, foot);
  const scrim = h('div.scrim', m);
  let closed = false;
  const prevFocus = document.activeElement;
  const close = async (val) => { if (closed) return; closed = true; scrim.classList.add('out'); document.removeEventListener('keydown', onKey, true); await sleep(190); scrim.remove(); prevFocus && prevFocus.focus && prevFocus.focus(); onClose && onClose(val); };
  const onKey = (e) => {
    if (e.key === 'Escape' && dismiss && !document.querySelector('.pop')) { e.stopPropagation(); close(null); }
    if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON' && !e.target.closest('[data-noenter]') && !document.querySelector('.pop')) { const p = foot.querySelector('.primary'); if (p) { e.preventDefault(); p.click(); } }
  };
  document.addEventListener('keydown', onKey, true);
  if (dismiss) scrim.addEventListener('mousedown', (e) => { if (e.target === scrim) close(null); });
  actions.forEach((a) => foot.append(h('button.btn', { type: 'button', class: a.kind || '', onclick: async (e) => { const bt = e.currentTarget; bt.disabled = true; try { const r = a.onClick ? await a.onClick(m, close) : undefined; if (r !== false && !a.keep) close(r); } finally { bt.disabled = false; } } }, a.label)));
  document.body.append(scrim);
  setTimeout(() => { const f = bodyEl.querySelector('input,textarea,.sel-btn'); (f || foot.querySelector('.primary')) && (f || foot.querySelector('.primary')).focus(); }, 80);
  return { close, el: m, body: bodyEl, foot };
}
export function confirmBox({ title, text, ok = 'Confirmer', danger, cancel = 'Annuler' }) {
  return new Promise((res) => {
    const m = modal({ title, body: h('p', { style: { color: 'var(--fg-2)', lineHeight: 1.55 } }, text), onClose: (v) => res(v === true),
      actions: [{ label: cancel, onClick: () => false === 0 || null }, { label: ok, kind: danger ? 'danger solid' : 'primary', onClick: () => true }] });
    m.foot.firstChild.onclick = () => m.close(false);
  });
}
// Formulaire modal générique
export function formModal({ title, sub, fields, submit = 'Enregistrer', wide, extra, validate }) {
  return new Promise((res) => {
    const ctl = {};
    const grid = h('div.form-grid');
    fields.forEach((f) => {
      let c;
      if (f.type === 'select') c = Select({ options: f.options, value: f.value ?? '', placeholder: f.placeholder, search: f.search });
      else if (f.type === 'textarea') c = h('textarea.textarea', { placeholder: f.placeholder || '', rows: f.rows || 4 }, f.value || '');
      else if (f.type === 'toggle') { c = toggle(!!f.value); const row = h('div.toggle-row', c, h('b', f.label)); ctl[f.key] = c; grid.append(h('div.field', { style: f.full ? { gridColumn: '1/-1' } : {} }, row)); return; }
      else c = h('input.input', { type: f.type || 'text', placeholder: f.placeholder || '', value: f.value ?? '', min: f.min, max: f.max, autocomplete: 'off' });
      ctl[f.key] = c;
      const wrap = field(f.label, c); if (f.full) wrap.style.gridColumn = '1/-1';
      grid.append(wrap);
    });
    const err = h('div.err-line');
    const m = modal({
      title, sub, wide, body: [grid, extra, err], onClose: (v) => res(v || null),
      actions: [{ label: 'Annuler', onClick: () => null }, {
        label: submit, kind: 'primary', keep: true, onClick: async () => {
          const out = {}; fields.forEach((f) => { const c = ctl[f.key]; out[f.key] = f.type === 'toggle' ? c.checked : (f.type === 'number' ? Number(c.value) : (c.value ?? '')); if (typeof out[f.key] === 'string' && f.trim !== false) out[f.key] = out[f.key].trim(); });
          const msg = validate ? validate(out) : null;
          if (msg) { err.textContent = msg; m.el.classList.remove('shake'); void m.el.offsetWidth; m.el.classList.add('shake'); return false; }
          m.close(out); return false;
        },
      }],
    });
  });
}

// ---------- info-bulle de graphique ----------
let tipEl;
export const tip = {
  show(html, x, y) { if (!tipEl) { tipEl = h('div.tip'); document.body.append(tipEl); } tipEl.innerHTML = html; tipEl.classList.add('on'); const w = tipEl.offsetWidth; tipEl.style.left = clamp(x + 14, 8, innerWidth - w - 8) + 'px'; tipEl.style.top = clamp(y + 14, 8, innerHeight - tipEl.offsetHeight - 8) + 'px'; },
  hide() { tipEl && tipEl.classList.remove('on'); },
};
export function bindTip(el, fn) {
  el.addEventListener('mousemove', (e) => { const t = fn(e); if (t) tip.show(t, e.clientX, e.clientY); else tip.hide(); });
  el.addEventListener('mouseleave', () => tip.hide());
}
export const section = (title, hint, actions) => h('div.card-head', h('div.grow', h('h2', title), hint && h('div.hint', hint)), actions);
