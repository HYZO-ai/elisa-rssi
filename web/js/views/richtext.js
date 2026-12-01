// Éditeur de texte riche (description d'action) : texte mis en forme + images collées, stockées chiffrées.
import { h } from '../util.js';
import { icon } from '../icons.js';
import { api } from '../api.js';
import { toast, modal, ibtn } from '../ui.js';

const OK_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI', 'P', 'BR', 'DIV', 'H3', 'H4', 'CODE', 'PRE', 'BLOCKQUOTE', 'IMG', 'SPAN']);
const FILE_RE = /^[a-f0-9]{32}\.elp$/;
export const IMG_LIMIT = 10 * 1024 * 1024;

// Nettoyage strict : balises autorisées, aucun attribut sauf ceux des images
export function sanitize(html) {
  const doc = new DOMParser().parseFromString('<body>' + (html || '') + '</body>', 'text/html');
  const walk = (node) => {
    [...node.childNodes].forEach((n) => {
      if (n.nodeType === 3) return;
      if (n.nodeType !== 1 || !OK_TAGS.has(n.tagName)) { if (n.nodeType === 1 && /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED)$/.test(n.tagName)) n.remove(); else { walk(n); n.replaceWith(...n.childNodes); } return; }
      if (n.tagName === 'IMG') {
        const f = n.getAttribute('data-file'), s = n.getAttribute('data-sha'), nm = n.getAttribute('data-name') || 'image';
        if (!FILE_RE.test(f || '') || !/^[a-f0-9]{64}$/.test(s || '')) { n.remove(); return; }
        [...n.attributes].forEach((a) => n.removeAttribute(a.name)); n.setAttribute('data-file', f); n.setAttribute('data-sha', s); n.setAttribute('data-name', nm.slice(0, 80)); return;
      }
      [...n.attributes].forEach((a) => n.removeAttribute(a.name)); walk(n);
    });
  };
  walk(doc.body); return doc.body.innerHTML;
}
export const imageFiles = (html) => [...new DOMParser().parseFromString('<body>' + (html || '') + '</body>', 'text/html').querySelectorAll('img[data-file]')].map((i) => i.getAttribute('data-file')).filter((f) => FILE_RE.test(f));
export const plainText = (html) => { const d = new DOMParser().parseFromString('<body>' + (html || '').replace(/<\/(p|div|li|h3|h4|blockquote)>|<br\s*\/?>/gi, '$&\n') + '</body>', 'text/html'); return d.body.textContent.replace(/\n{3,}/g, '\n\n').trim(); };
export const hasImages = (html) => /<img /i.test(html || '');

const urls = new Map();
export async function hydrate(root) {
  await Promise.all([...root.querySelectorAll('img[data-file]')].map(async (img) => {
    const k = img.dataset.file; img.alt = img.dataset.name || 'image'; img.loading = 'lazy';
    try { if (!urls.has(k)) urls.set(k, URL.createObjectURL(await api.getProof(k, img.dataset.sha, img.dataset.name || 'image'))); img.src = urls.get(k); }
    catch { img.alt = 'Image indisponible'; img.classList.add('broken'); }
  }));
}
export function preview(img) {
  const big = h('img', { src: img.src, alt: img.alt, style: { maxWidth: '100%', maxHeight: '75vh', display: 'block', margin: '0 auto', borderRadius: '12px' } });
  modal({ title: img.dataset.name || 'Image', wide: true, body: big, actions: [{ label: 'Fermer', kind: 'primary', onClick: () => null }] });
}
export function viewer(html) {
  const el = h('div.rt.rt-view'); el.innerHTML = sanitize(html); hydrate(el);
  el.addEventListener('click', (e) => { if (e.target.tagName === 'IMG' && e.target.src) preview(e.target); });
  return el;
}

// Éditeur : retourne { el, get(), uploaded }
export function editor(html) {
  const uploaded = new Set();
  const ed = h('div.rt.rt-edit', { contenteditable: 'true', 'data-noenter': '1', spellcheck: 'true', 'data-ph': 'Décris le pourquoi, le comment, les étapes, les contacts… Colle des images (Ctrl+V) ou glisse-les ici.' });
  ed.innerHTML = sanitize(html); hydrate(ed);
  const cmd = (c, v) => { ed.focus(); document.execCommand(c, false, v); };
  async function addImage(file) {
    if (!/^image\//.test(file.type)) return toast('Seules les images sont acceptées ici (utilise les pièces jointes pour les autres fichiers).', 'err', 5000);
    if (file.size > IMG_LIMIT) return toast('Image trop volumineuse (10 Mo maximum).', 'err');
    try {
      const r = await api.addProof(file); uploaded.add(r.file);
      const name = file.name && file.name !== 'image.png' ? file.name : 'capture.png';
      ed.focus();
      document.execCommand('insertHTML', false, `<img data-file="${r.file}" data-sha="${r.sha256}" data-name="${name.replace(/[^\w. -]/g, '')}"><br>`);
      hydrate(ed);
    } catch (e) { toast(e.message, 'err'); }
  }
  ed.addEventListener('paste', (e) => {
    const cd = e.clipboardData; if (!cd) return;
    const imgs = [...cd.files].filter((f) => /^image\//.test(f.type));
    e.preventDefault();
    if (imgs.length) { imgs.forEach(addImage); return; }
    const t = cd.getData('text/plain'); if (t) document.execCommand('insertText', false, t);
  });
  ed.addEventListener('drop', (e) => { const imgs = [...(e.dataTransfer?.files || [])].filter((f) => /^image\//.test(f.type)); if (imgs.length) { e.preventDefault(); imgs.forEach(addImage); } });
  ed.addEventListener('dblclick', (e) => { if (e.target.tagName === 'IMG' && e.target.src) preview(e.target); });
  const tbtn = (ic, title, fn, txt) => h('button.ibtn', { type: 'button', title, 'aria-label': title, onmousedown: (e) => e.preventDefault(), onclick: fn, html: txt || icon(ic) });
  const tb = h('div.rt-bar', tbtn('', 'Gras', () => cmd('bold'), '<b>G</b>'), tbtn('', 'Italique', () => cmd('italic'), '<i>I</i>'), tbtn('', 'Souligné', () => cmd('underline'), '<u>S</u>'),
    tbtn('', 'Titre', () => cmd('formatBlock', 'H4'), '<b>T</b>'), tbtn('list', 'Liste à puces', () => cmd('insertUnorderedList')), tbtn('', 'Liste numérotée', () => cmd('insertOrderedList'), '<b style="font-size:12px">1.</b>'),
    tbtn('', 'Code', () => cmd('formatBlock', 'PRE'), '<b style="font-size:12px">&lt;/&gt;</b>'),
    tbtn('clip', 'Insérer une image', () => { const i = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' } }); i.onchange = () => { [...i.files].forEach(addImage); i.remove(); }; document.body.append(i); i.click(); }));
  const wrap = h('div.rt-wrap', tb, ed);
  const get = () => { const c = ed.cloneNode(true); c.querySelectorAll('img').forEach((i) => i.removeAttribute('src')); const out = sanitize(c.innerHTML); return plainText(out) || hasImages(out) ? out : ''; };
  return { el: wrap, get, uploaded };
}
