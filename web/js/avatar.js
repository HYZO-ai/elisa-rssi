// Pastille client : logo si défini (chiffré, déchiffré à la demande, mis en cache), sinon initiales.
import { h, initials } from './util.js';
import { api } from './api.js';

const cache = new Map(); // file -> Promise<objectURL|null>
export const logoURL = (c) => {
  if (!c || !c.logo) return Promise.resolve(null);
  const k = c.logo.file + c.logo.sha256;
  if (!cache.has(k)) cache.set(k, api.getProof(c.logo.file, c.logo.sha256, 'logo').then((b) => URL.createObjectURL(b)).catch(() => { cache.delete(k); return null; }));
  return cache.get(k);
};
export const dropLogoCache = () => { cache.forEach((p) => p.then((u) => u && URL.revokeObjectURL(u))); cache.clear(); };
export const abbr = (c) => (c ? String(c.nom || '?').trim().slice(0, 2).toUpperCase() : '+');

// cls : 'avatar' (listes) ou 'av' (barre du haut) ; size en px (optionnel)
export function clientAvatar(c, cls = 'avatar', size) {
  const el = h('span', { class: cls }, abbr(c));
  if (size) Object.assign(el.style, { width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.38) + 'px' });
  if (c && c.logo) logoURL(c).then((u) => {
    if (!u || !el.isConnected && false) return;
    const img = h('img', { src: u, alt: '' });
    img.onerror = () => { el.classList.remove('has-logo'); el.replaceChildren(abbr(c)); };
    el.classList.add('has-logo'); el.replaceChildren(img);
  });
  return el;
}
