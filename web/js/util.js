export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// Mini hyperscript : h('div.cls#id', {attrs, onclick}, ...enfants)
export function h(tag, attrs, ...kids) {
  let m = tag.match(/^([a-z0-9-]+)((?:[.#][\w-]+)*)/i);
  const el = document.createElement(m ? m[1] : 'div');
  if (m && m[2]) m[2].replace(/([.#])([\w-]+)/g, (_, k, v) => { if (k === '.') el.classList.add(v); else el.id = v; });
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') v && el.classList.add(...String(v).split(' ').filter(Boolean));
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const ease = { out: (t) => 1 - Math.pow(1 - t, 3), inOut: (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2), back: (t) => { const c = 1.4; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); } };
// Anime une valeur 0→1 ; renvoie une fonction d'annulation
export function tween(ms, fn, easing = ease.out) {
  if (reduced()) { fn(1); return () => {}; }
  let raf, t0 = null, stop = false;
  const step = (t) => { if (stop) return; if (t0 == null) t0 = t; const p = Math.min(1, (t - t0) / ms); fn(easing(p)); if (p < 1) raf = requestAnimationFrame(step); };
  raf = requestAnimationFrame(step);
  return () => { stop = true; cancelAnimationFrame(raf); };
}
export function countUp(el, to, { ms = 1100, suffix = '', decimals = 0 } = {}) {
  const from = 0;
  tween(ms, (p) => { el.textContent = (from + (to - from) * p).toFixed(decimals) + suffix; });
}

// Dates : stockées au format ISO (AAAA-MM-JJ), affichées JJ-MM-AAAA
export const pad = (n) => String(n).padStart(2, '0');
export const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export function parseDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  return null;
}
export const fmtDate = (raw) => { const d = parseDate(raw); return d ? `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}` : (raw || ''); };
export const stamp = () => { const d = new Date(); return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
export const isOverdue = (due) => { const d = parseDate(due); if (!d) return false; const t = new Date(); t.setHours(0, 0, 0, 0); return d < t; };
export const initials = (s) => String(s || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
export const kb = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' Mo' : (n / 1024).toFixed(1) + ' Ko';
export const plural = (n, a, b) => `${n} ${n > 1 ? (b || a + 's') : a}`;

// Enregistrer un fichier : boîte de dialogue native du navigateur si possible
export async function saveFile(blob, name, types) {
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: name, types });
      const w = await handle.createWritable(); await w.write(blob); await w.close();
      return handle.name || name;
    } catch (e) { if (e && e.name === 'AbortError') return null; }
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  return name;
}
export const pickFiles = (multiple = true, accept = '') => new Promise((res) => {
  const i = h('input', { type: 'file', style: { display: 'none' } });
  i.multiple = multiple; if (accept) i.accept = accept;
  i.onchange = () => { res([...i.files]); i.remove(); };
  i.addEventListener('cancel', () => { res([]); i.remove(); });
  document.body.append(i); i.click();
});

// Cellule CSV sûre : guillemets + neutralisation des formules (=, +, -, @, tabulation, retour chariot en tête)
// pour éviter l'injection de formules à l'ouverture dans Excel (CWE-1236, OWASP « CSV Injection »).
export const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
