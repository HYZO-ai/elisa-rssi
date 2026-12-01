// Traitement de texte intégré : mise en forme, tableaux, images chiffrées, références, sommaire, enregistrement automatique.
import { h, debounce } from '../util.js';
import { icon } from '../icons.js';
import { api } from '../api.js';
import { toast, modal, popover, closePop, field, formModal } from '../ui.js';
import { hydrate, preview, IMG_LIMIT } from './richtext.js';

// ---------- nettoyage strict (liste blanche) ----------
const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'BLOCKQUOTE', 'PRE', 'HR']);
const OK_TAGS = new Set([...BLOCK, 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'SUB', 'SUP', 'SPAN', 'A', 'CODE', 'IMG', 'MARK']);
const DROP = /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|META|LINK|TITLE|HEAD|FORM|INPUT|BUTTON|SELECT|TEXTAREA|SVG|CANVAS|VIDEO|AUDIO|NOSCRIPT|XML|O:P)$/;
const FILE_RE = /^[a-f0-9]{32}\.elp$/;
const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*[\d.]+\s*)?\))$/i;
const SIZE_KW = { 'xx-small': 7, 'x-small': 8, small: 10, medium: 11, large: 14, 'x-large': 18, 'xx-large': 24, 'xxx-large': 32 };

function cleanStyle(el) {
  const s = el.style, out = [];
  const color = s.color, bg = s.backgroundColor, ta = s.textAlign, fs = s.fontSize, fw = s.fontWeight, fi = s.fontStyle, td = s.textDecorationLine || s.textDecoration;
  if (color && COLOR_RE.test(color)) out.push('color:' + color);
  if (bg && COLOR_RE.test(bg)) out.push('background-color:' + bg);
  if (/^(left|center|right|justify)$/.test(ta) && el.tagName !== 'SPAN') out.push('text-align:' + ta);
  if (fs) { let pt = SIZE_KW[fs]; const m = /^([\d.]+)(pt|px)$/.exec(fs); if (m) pt = m[2] === 'px' ? Math.round(parseFloat(m[1]) * 0.75) : Math.round(parseFloat(m[1])); if (pt && pt >= 7 && pt <= 40) out.push('font-size:' + pt + 'pt'); }
  if (/^(bold|700|800|900)$/.test(fw)) out.push('font-weight:700');
  if (fi === 'italic') out.push('font-style:italic');
  if (/underline/.test(td || '')) out.push('text-decoration:underline'); else if (/line-through/.test(td || '')) out.push('text-decoration:line-through');
  return out.join(';');
}

export function sanitizeDoc(html) {
  const doc = new DOMParser().parseFromString('<body>' + (html || '') + '</body>', 'text/html');
  const walk = (node) => {
    [...node.childNodes].forEach((n) => {
      if (n.nodeType === 3) return;
      if (n.nodeType !== 1) { n.remove(); return; }
      let tag = n.tagName;
      if (DROP.test(tag)) { n.remove(); return; }
      if (tag === 'FONT') { // anciennes balises (Word, execCommand)
        const sp = document.createElement('span'); const c = n.getAttribute('color'); if (c) sp.style.color = c;
        const sz = n.getAttribute('size'); if (sz) sp.style.fontSize = ({ 1: 8, 2: 10, 3: 12, 4: 14, 5: 18, 6: 24, 7: 32 }[sz] || 12) + 'pt';
        while (n.firstChild) sp.append(n.firstChild); n.replaceWith(sp); walk(sp.parentNode); return;
      }
      if (!OK_TAGS.has(tag)) { walk(n); n.replaceWith(...n.childNodes); return; }
      const keep = {};
      if (tag === 'IMG') {
        const f = n.getAttribute('data-file'), s = n.getAttribute('data-sha');
        if (!FILE_RE.test(f || '') || !/^[a-f0-9]{64}$/.test(s || '')) {
          // image collée (data:) : conservée telle quelle le temps du traitement, remplacée par un blob chiffré ensuite
          const src = n.getAttribute('src') || '';
          if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src) && src.length < 14e6) { n.setAttribute('data-pending', '1'); [...n.attributes].forEach((a) => { if (!['src', 'data-pending'].includes(a.name)) n.removeAttribute(a.name); }); return; }
          n.remove(); return;
        }
        keep['data-file'] = f; keep['data-sha'] = s; keep['data-name'] = (n.getAttribute('data-name') || 'image').slice(0, 80);
        const w = n.getAttribute('data-w'); if (/^(25|50|75|100)$/.test(w || '')) keep['data-w'] = w;
        const al = n.getAttribute('data-al'); if (/^(left|center|right)$/.test(al || '')) keep['data-al'] = al;
      } else if (tag === 'A') {
        const href = (n.getAttribute('href') || '').trim();
        if (/^(https?:\/\/|mailto:)/i.test(href)) keep.href = href.slice(0, 600); else if (/^#[\w-]{1,60}$/.test(href)) keep.href = href;
        if (!keep.href) { walk(n); n.replaceWith(...n.childNodes); return; }
      } else if (tag === 'SPAN' && /^(doc|ctl):[\w-]{1,40}$/.test(n.getAttribute('data-ref') || '')) {
        keep['data-ref'] = n.getAttribute('data-ref'); keep['data-label'] = (n.getAttribute('data-label') || n.textContent || '').slice(0, 160); keep.contenteditable = 'false';
      } else if (tag === 'DIV' && n.hasAttribute('data-toc')) { keep['data-toc'] = '1'; keep.contenteditable = 'false'; n.innerHTML = ''; }
      else if (tag === 'HR' && n.getAttribute('data-pb')) keep['data-pb'] = '1';
      else if ((tag === 'TD' || tag === 'TH')) {
        const cs = parseInt(n.getAttribute('colspan') || '1', 10), rs = parseInt(n.getAttribute('rowspan') || '1', 10);
        if (cs > 1 && cs <= 20) keep.colspan = String(cs); if (rs > 1 && rs <= 50) keep.rowspan = String(rs);
      }
      const st = (tag === 'IMG' || tag === 'HR') ? '' : cleanStyle(n);
      [...n.attributes].forEach((a) => n.removeAttribute(a.name));
      Object.entries(keep).forEach(([k, v]) => n.setAttribute(k, v));
      if (st) n.setAttribute('style', st);
      if (tag === 'A') { n.setAttribute('rel', 'noopener noreferrer'); n.setAttribute('target', '_blank'); }
      if (!n.hasAttribute('data-toc')) walk(n);
    });
  };
  walk(doc.body);
  // supprime les commentaires conditionnels et nœuds vides hérités de Word
  const it = doc.createNodeIterator(doc.body, NodeFilter.SHOW_COMMENT); let c; const kill = []; while ((c = it.nextNode())) kill.push(c); kill.forEach((x) => x.remove());
  return doc.body.innerHTML;
}

export const docText = (html) => { const d = new DOMParser().parseFromString('<body>' + (html || '').replace(/<\/(p|div|li|h[1-4]|blockquote|tr)>|<br\s*\/?>/gi, '$&\n') + '</body>', 'text/html'); return d.body.textContent.replace(/\n{3,}/g, '\n\n').trim(); };
export const docImages = (html) => [...new DOMParser().parseFromString('<body>' + (html || '') + '</body>', 'text/html').querySelectorAll('img[data-file]')].map((i) => i.getAttribute('data-file')).filter((f) => FILE_RE.test(f));

// ---------- sommaire ----------
export function buildToc(root) {
  const hs = [...root.querySelectorAll('h1,h2,h3')].filter((x) => !x.closest('[data-toc]'));
  const cnt = [0, 0, 0]; const lines = [];
  hs.forEach((x) => { const l = +x.tagName[1] - 1; cnt[l]++; for (let i = l + 1; i < 3; i++) cnt[i] = 0; const n = cnt.slice(0, l + 1).filter(Boolean).join('.'); const tx = (x.textContent || '').trim().replace(/[<>&]/g, ''); lines.push(`<div data-lvl="${l}">${/^(\d+(\.\d+)*[.)]?\s|annexe)/i.test(tx) ? '' : n + '&nbsp;&nbsp;'}${tx}</div>`); });
  return `<p><b>Sommaire</b></p>` + (lines.join('') || '<div><i>Aucun titre dans le document.</i></div>');
}
export function refreshToc(root) { root.querySelectorAll('[data-toc]').forEach((t) => { t.innerHTML = buildToc(root); }); }

// ---------- éditeur ----------
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">${d}</svg>`;
const ALIGN = { l: svg('<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>'), c: svg('<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>'), r: svg('<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>'), j: svg('<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>') };
const COLORS = ['#000000', '#434343', '#7f7f7f', '#c00000', '#e36c09', '#f2b705', '#2e7d32', '#0a84ff', '#5e5ce6', '#b5179e'];
const HILITE = ['#fff2a8', '#ffd6a5', '#ffc9c9', '#c8f7c5', '#c9e7ff', '#e5d4ff', '#e0e0e0'];

export function createEditor({ html, onChange, refs }) {
  const uploaded = new Set();
  const ed = h('div.doc-page', { contenteditable: 'true', spellcheck: 'true', 'data-noenter': '1', lang: 'fr', 'data-ph': 'Commence à écrire, colle un document (Word, web…) ou insère une image…' });
  ed.innerHTML = sanitizeDoc(html);
  const info = h('span.doc-status');
  let lastRange = null;
  const saveRange = () => { const s = getSelection(); if (s.rangeCount && ed.contains(s.anchorNode)) lastRange = s.getRangeAt(0).cloneRange(); };
  document.addEventListener('selectionchange', saveRange);
  const restore = () => { ed.focus(); if (lastRange) { const s = getSelection(); s.removeAllRanges(); s.addRange(lastRange); } };
  const changed = () => { refreshToc(ed); stats(); onChange && onChange(); };
  const cmd = (c, v) => { restore(); document.execCommand('styleWithCSS', false, true); document.execCommand(c, false, v); saveRange(); changed(); };
  const stats = debounce(() => { const t = ed.innerText || ''; const w = (t.match(/\S+/g) || []).length; info.textContent = `${w} mot${w > 1 ? 's' : ''} · ${t.length} caractères`; }, 300);

  // images
  async function uploadImage(file) {
    if (!/^image\/(png|jpe?g|gif|webp)$/.test(file.type)) { toast('Format d’image non pris en charge (PNG, JPEG, GIF, WebP).', 'err', 5000); return null; }
    if (file.size > IMG_LIMIT) { toast('Image trop volumineuse (10 Mo maximum).', 'err'); return null; }
    const r = await api.addProof(file); uploaded.add(r.file);
    return { file: r.file, sha: r.sha256, name: (file.name || 'image').replace(/[^\w. -]/g, '').slice(0, 60) || 'image' };
  }
  async function insertImage(file) {
    try {
      const u = await uploadImage(file); if (!u) return;
      restore(); document.execCommand('insertHTML', false, `<img data-file="${u.file}" data-sha="${u.sha}" data-name="${u.name}" data-w="75">`);
      await hydrate(ed); changed();
    } catch (e) { toast(e.message, 'err'); }
  }
  // remplace les images « data: » (collées depuis Word / une page) par des blobs chiffrés
  async function convertPending(root) {
    for (const img of [...root.querySelectorAll('img[data-pending]')]) {
      try {
        const blob = await (await fetch(img.getAttribute('src'))).blob();
        const u = await uploadImage(new File([blob], 'image-collee.' + (blob.type.split('/')[1] || 'png'), { type: blob.type }));
        if (!u) { img.remove(); continue; }
        img.removeAttribute('src'); img.removeAttribute('data-pending'); img.setAttribute('data-file', u.file); img.setAttribute('data-sha', u.sha); img.setAttribute('data-name', u.name); img.setAttribute('data-w', '75');
      } catch { img.remove(); }
    }
  }
  ed.addEventListener('paste', async (e) => {
    const cd = e.clipboardData; if (!cd) return;
    e.preventDefault();
    const imgs = [...cd.files].filter((f) => /^image\//.test(f.type));
    const htmlData = cd.getData('text/html');
    if (htmlData && !(imgs.length && !/<(p|div|span|table|h\d|ul|ol|b|i|a)\b/i.test(htmlData))) {
      const tmp = h('div'); tmp.innerHTML = sanitizeDoc(htmlData.replace(/^[\s\S]*?<!--StartFragment-->|<!--EndFragment-->[\s\S]*$/g, ''));
      await convertPending(tmp);
      restore(); document.execCommand('insertHTML', false, tmp.innerHTML); await hydrate(ed); changed(); return;
    }
    if (imgs.length) { for (const f of imgs) await insertImage(f); return; }
    const t = cd.getData('text/plain'); if (t) { restore(); document.execCommand('insertText', false, t); changed(); }
  });
  ed.addEventListener('drop', (e) => { const imgs = [...(e.dataTransfer?.files || [])].filter((f) => /^image\//.test(f.type)); if (imgs.length) { e.preventDefault(); imgs.forEach(insertImage); } });
  ed.addEventListener('input', changed);
  ed.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      const li = getSelection().anchorNode; const inList = li && (li.nodeType === 1 ? li : li.parentElement).closest('li');
      const cell = li && (li.nodeType === 1 ? li : li.parentElement).closest('td,th');
      if (inList) { e.preventDefault(); document.execCommand(e.shiftKey ? 'outdent' : 'indent'); changed(); }
      else if (cell) { e.preventDefault(); const cells = [...cell.closest('table').querySelectorAll('td,th')]; const i = cells.indexOf(cell) + (e.shiftKey ? -1 : 1); if (cells[i]) { const r = document.createRange(); r.selectNodeContents(cells[i]); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } else if (!e.shiftKey) { tableOp('addRow'); } }
    }
  });
  // clic sur image : barre d'ajustement ; clic sur référence : ouverture
  let imgBar = null;
  const closeImgBar = () => { imgBar && imgBar.remove(); imgBar = null; ed.querySelectorAll('img.sel').forEach((i) => i.classList.remove('sel')); };
  ed.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest && t.closest('a[href]') && (e.ctrlKey || e.metaKey)) { window.open(t.closest('a').href, '_blank', 'noopener'); return; }
    if (t.tagName === 'IMG') {
      closeImgBar(); t.classList.add('sel');
      const set = (k, v) => () => { if (v == null) t.removeAttribute(k); else t.setAttribute(k, v); changed(); };
      imgBar = h('div.img-bar', ...[['25', '25 %'], ['50', '50 %'], ['75', '75 %'], ['100', '100 %']].map(([v, l]) => h('button', { type: 'button', class: t.getAttribute('data-w') === v ? 'on' : '', onclick: (ev) => { set('data-w', v)(); ev.currentTarget.parentNode.querySelectorAll('button').forEach((b) => b.classList.remove('on')); ev.currentTarget.classList.add('on'); } }, l)),
        h('i'), ...[['left', 'gauche'], ['center', 'centré'], ['right', 'droite']].map(([v, l]) => h('button', { type: 'button', onclick: set('data-al', v) }, l)),
        h('i'), h('button', { type: 'button', onclick: () => { preview(t); } }, 'Agrandir'), h('button.danger', { type: 'button', onclick: () => { closeImgBar(); t.remove(); changed(); } }, 'Supprimer'));
      const r = t.getBoundingClientRect(); imgBar.style.left = Math.max(10, r.left) + 'px'; imgBar.style.top = Math.max(60, r.top - 44) + 'px';
      document.body.append(imgBar); e.stopPropagation(); return;
    }
    closeImgBar();
    const ref = t.closest && t.closest('[data-ref]');
    if (ref && (e.ctrlKey || e.metaKey) && refs && refs.open) refs.open(ref.getAttribute('data-ref'));
  });
  ed.addEventListener('scroll', closeImgBar);
  document.addEventListener('mousedown', (e) => { if (imgBar && !imgBar.contains(e.target) && e.target.tagName !== 'IMG') closeImgBar(); }, true);

  // tableaux
  function curCell() { const n = (getSelection().anchorNode && (lastRange ? lastRange.startContainer : getSelection().anchorNode)); const el = n && (n.nodeType === 1 ? n : n.parentElement); return el && ed.contains(el) ? el.closest('td,th') : null; }
  function tableOp(op) {
    restore(); const cell = curCell(); if (!cell) { toast('Place le curseur dans une cellule du tableau.', 'info'); return; }
    const row = cell.parentElement, table = row.closest('table'), idx = [...row.children].indexOf(cell);
    const mk = (tag) => { const c = document.createElement(tag); c.innerHTML = '<br>'; return c; };
    if (op === 'addRow' || op === 'addRowAbove') { const nr = document.createElement('tr'); [...row.children].forEach(() => nr.append(mk('td'))); row.parentNode.insertBefore(nr, op === 'addRow' ? row.nextSibling : row); }
    else if (op === 'addCol' || op === 'addColLeft') table.querySelectorAll('tr').forEach((r) => { const ref = r.children[idx]; const c = mk(r.children[0] && r.children[0].tagName === 'TH' && r.parentNode.tagName !== 'TBODY' || (ref && ref.tagName === 'TH') ? 'th' : 'td'); r.insertBefore(c, op === 'addCol' ? (ref ? ref.nextSibling : null) : ref); });
    else if (op === 'delRow') { if (table.rows.length <= 1) table.remove(); else row.remove(); }
    else if (op === 'delCol') { if (row.children.length <= 1) table.remove(); else table.querySelectorAll('tr').forEach((r) => r.children[idx] && r.children[idx].remove()); }
    else if (op === 'delTable') table.remove();
    else if (op === 'header') { [...row.children].forEach((c) => { const n = document.createElement(c.tagName === 'TH' ? 'td' : 'th'); n.innerHTML = c.innerHTML; for (const a of c.attributes) n.setAttribute(a.name, a.value); c.replaceWith(n); }); }
    changed();
  }
  async function insertTable() {
    const r = await formModal({ title: 'Insérer un tableau', fields: [{ key: 'rows', label: 'Lignes', type: 'number', value: 3, min: 1, max: 30 }, { key: 'cols', label: 'Colonnes', type: 'number', value: 3, min: 1, max: 10 }, { key: 'head', label: 'Première ligne en en-tête', type: 'toggle', value: true, full: true }], submit: 'Insérer' });
    if (!r) return; const R = Math.max(1, Math.min(30, r.rows | 0)), C = Math.max(1, Math.min(10, r.cols | 0));
    let t = '<table><tbody>'; for (let i = 0; i < R; i++) { t += '<tr>' + Array.from({ length: C }, () => (r.head && i === 0 ? '<th><br></th>' : '<td><br></td>')).join('') + '</tr>'; }
    restore(); document.execCommand('insertHTML', false, t + '</tbody></table><p><br></p>'); changed();
  }
  async function insertLink() {
    const sel = getSelection().toString() || (lastRange ? lastRange.toString() : '');
    const r = await formModal({ title: 'Insérer un lien', fields: [{ key: 'url', label: 'Adresse (https://… ou mailto:…)', placeholder: 'https://' }, { key: 'text', label: 'Texte affiché', value: sel }], validate: (v) => (/^(https?:\/\/|mailto:)/i.test(v.url) ? null : 'L’adresse doit commencer par https://, http:// ou mailto:') });
    if (!r) return; restore();
    if (sel && !r.text) document.execCommand('createLink', false, r.url);
    else document.execCommand('insertHTML', false, `<a href="${r.url.replace(/"/g, '%22')}">${(r.text || r.url).replace(/[<>&]/g, '')}</a>&nbsp;`);
    changed();
  }
  async function insertRef() {
    const items = (refs && refs.list ? refs.list() : []);
    if (!items.length) { toast('Aucun élément à référencer pour le moment.', 'info'); return; }
    const q = h('input.input', { placeholder: 'Rechercher un document, un contrôle…' }); const list = h('div.ref-list');
    let m;
    const draw = () => { const v = q.value.toLowerCase(); list.replaceChildren(...items.filter((i) => (i.label + ' ' + i.group).toLowerCase().includes(v)).slice(0, 80).map((i) => h('button.pop-item', { type: 'button', onclick: () => { m.close(); restore(); document.execCommand('insertHTML', false, `<span data-ref="${i.id}" data-label="${i.label.replace(/["<>&]/g, '')}" contenteditable="false">${i.label.replace(/[<>&]/g, '')}</span>&nbsp;`); changed(); } }, h('span.badge.plain', i.group), h('span', i.label)))); if (!list.children.length) list.append(h('div.muted', { style: { padding: '10px' } }, 'Aucun résultat')); };
    q.oninput = draw; draw();
    m = modal({ title: 'Insérer une référence', sub: 'Document du registre, contrôle ou exigence : Ctrl+clic ouvre le document cité.', body: [q, list], actions: [{ label: 'Annuler', onClick: () => null }] });
  }
  const insertHTML = (s) => { restore(); document.execCommand('insertHTML', false, s); changed(); };

  // barre d'outils
  const b = (ic, title, fn, txt, extra) => h('button.tb', { type: 'button', title, 'aria-label': title, onmousedown: (e) => e.preventDefault(), onclick: fn, class: extra || '', html: txt || icon(ic) });
  const sep = () => h('i.tb-sep');
  const menuBtn = (label, title, items, w) => { const bt = h('button.tb.wide', { type: 'button', title, onmousedown: (e) => e.preventDefault(), onclick: () => popover(items.map((it) => h('button.pop-item', { type: 'button', onmousedown: (e) => e.preventDefault(), onclick: () => { closePop(); it.fn(); } }, it.html ? h('span', { html: it.html }) : it.label)), bt, { width: w || 210 }) }, label, h('span', { html: icon('chevd'), style: { display: 'contents' } })); return bt; };
  const colorBtn = (title, ic, set, cmdName, palette) => { const bt = h('button.tb', { type: 'button', title, onmousedown: (e) => e.preventDefault(), html: ic, onclick: () => popover(h('div.palette', ...palette.map((c) => h('button', { type: 'button', style: { background: c }, title: c, onmousedown: (e) => e.preventDefault(), onclick: () => { closePop(); cmd(cmdName, c); } })), h('button.pal-x', { type: 'button', onmousedown: (e) => e.preventDefault(), onclick: () => { closePop(); cmd(cmdName, cmdName === 'foreColor' ? '#000000' : 'transparent'); } }, 'Aucune')), bt) }); return bt; };
  const fmtBlock = (tag) => () => cmd('formatBlock', tag);
  const styleMenu = menuBtn('Style', 'Style de paragraphe', [
    { html: '<span style="font-size:14px">Texte normal</span>', fn: fmtBlock('P') }, { html: '<b style="font-size:20px">Titre 1</b>', fn: fmtBlock('H1') }, { html: '<b style="font-size:17px">Titre 2</b>', fn: fmtBlock('H2') }, { html: '<b style="font-size:15px">Titre 3</b>', fn: fmtBlock('H3') },
    { html: '<i>Citation / remarque</i>', fn: fmtBlock('BLOCKQUOTE') }, { html: '<code>Bloc de code</code>', fn: fmtBlock('PRE') }]);
  const sizeMenu = menuBtn('Taille', 'Taille du texte', [8, 9, 10, 11, 12, 14, 16, 18, 24, 32].map((n) => ({ label: n + ' pt', fn: () => { restore(); document.execCommand('styleWithCSS', false, false); document.execCommand('fontSize', false, '7'); ed.querySelectorAll('font[size="7"]').forEach((f) => { const sp = document.createElement('span'); sp.style.fontSize = n + 'pt'; while (f.firstChild) sp.append(f.firstChild); f.replaceWith(sp); }); changed(); } })), 120);
  const tableMenu = menuBtn(icon('table') + ' Tableau', 'Tableau', [
    { label: 'Insérer un tableau…', fn: insertTable }, { label: 'Ligne en dessous', fn: () => tableOp('addRow') }, { label: 'Ligne au-dessus', fn: () => tableOp('addRowAbove') }, { label: 'Colonne à droite', fn: () => tableOp('addCol') }, { label: 'Colonne à gauche', fn: () => tableOp('addColLeft') },
    { label: 'Basculer la ligne en en-tête', fn: () => tableOp('header') }, { label: 'Supprimer la ligne', fn: () => tableOp('delRow') }, { label: 'Supprimer la colonne', fn: () => tableOp('delCol') }, { label: 'Supprimer le tableau', fn: () => tableOp('delTable') }], 240);
  tableMenu.innerHTML = icon('table') + '<span>Tableau</span>' + icon('chevd');
  const insMenu = menuBtn('Insérer', 'Insérer', [
    { label: 'Image…', fn: () => { const i = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', multiple: true, style: { display: 'none' } }); i.onchange = async () => { for (const f of i.files) await insertImage(f); i.remove(); }; document.body.append(i); i.click(); } },
    { label: 'Lien…', fn: insertLink }, { label: 'Référence (document, contrôle)…', fn: insertRef }, { label: 'Sommaire automatique', fn: () => insertHTML('<div data-toc="1" contenteditable="false">' + buildToc(ed) + '</div><p><br></p>') },
    { label: 'Ligne de séparation', fn: () => insertHTML('<hr><p><br></p>') }, { label: 'Saut de page', fn: () => insertHTML('<hr data-pb="1"><p><br></p>') }, { label: 'Date du jour', fn: () => insertHTML(new Date().toLocaleDateString('fr-FR') + '&nbsp;') }], 250);
  const bar = h('div.doc-bar',
    b('', 'Annuler (Ctrl+Z)', () => cmd('undo'), '↶'), b('', 'Rétablir (Ctrl+Y)', () => cmd('redo'), '↷'), sep(), styleMenu, sizeMenu, sep(),
    b('', 'Gras (Ctrl+B)', () => cmd('bold'), '<b>G</b>'), b('', 'Italique (Ctrl+I)', () => cmd('italic'), '<i>I</i>'), b('', 'Souligné (Ctrl+U)', () => cmd('underline'), '<u>S</u>'), b('', 'Barré', () => cmd('strikeThrough'), '<s>B</s>'),
    b('', 'Exposant', () => cmd('superscript'), 'x<sup>2</sup>'), b('', 'Indice', () => cmd('subscript'), 'x<sub>2</sub>'),
    colorBtn('Couleur du texte', '<b style="border-bottom:3px solid #c00000;line-height:1">A</b>', null, 'foreColor', COLORS), colorBtn('Surlignage', '<b style="background:#fff2a8;padding:0 3px;border-radius:3px">ab</b>', null, 'hiliteColor', HILITE), sep(),
    b('', 'Aligner à gauche', () => cmd('justifyLeft'), ALIGN.l), b('', 'Centrer', () => cmd('justifyCenter'), ALIGN.c), b('', 'Aligner à droite', () => cmd('justifyRight'), ALIGN.r), b('', 'Justifier', () => cmd('justifyFull'), ALIGN.j), sep(),
    b('list', 'Liste à puces', () => cmd('insertUnorderedList')), b('', 'Liste numérotée', () => cmd('insertOrderedList'), '<b style="font-size:12px">1.</b>'), b('', 'Diminuer le retrait', () => cmd('outdent'), '⇤'), b('', 'Augmenter le retrait', () => cmd('indent'), '⇥'), sep(),
    tableMenu, insMenu, b('', 'Effacer la mise en forme', () => cmd('removeFormat'), '<span style="font-size:12px">Tx</span>'));
  stats();
  const get = () => { const c = ed.cloneNode(true); c.querySelectorAll('img').forEach((i) => i.removeAttribute('src')); c.querySelectorAll('img.sel').forEach((i) => i.classList.remove('sel')); c.querySelectorAll('[data-pending]').forEach((i) => i.remove()); return sanitizeDoc(c.innerHTML); };
  const wrap = h('div.doc-editor', bar, h('div.doc-canvas', ed), h('div.doc-foot', info));
  hydrate(ed); refreshToc(ed);
  return { el: wrap, page: ed, get, uploaded, info, focus: () => ed.focus(), destroy: () => { document.removeEventListener('selectionchange', saveRange); closeImgBar(); }, refreshToc: () => refreshToc(ed) };
}

// Affichage lecture seule (aperçu de version)
export function docViewer(html) { const el = h('div.doc-page.readonly'); el.innerHTML = sanitizeDoc(html); refreshToc(el); hydrate(el); el.addEventListener('click', (e) => { if (e.target.tagName === 'IMG' && e.target.src) preview(e.target); }); return el; }
