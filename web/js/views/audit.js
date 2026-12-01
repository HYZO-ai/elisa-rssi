import { h, debounce, stamp } from '../util.js';
import { icon } from '../icons.js';
import { CAT, S, controlsOf, proofsOf, setControlStatus, setControlComment, AUDIT_LABELS, AUDIT_DISPLAY, STATUS_BADGE, STATUS_COLOR, ST, shortRef, metrics } from '../store.js';
import { badge, btn, menu, modal, section, Select, bindTip, empty, seg, tip } from '../ui.js';
import { proofManager } from './proofkit.js';
import { esc } from '../util.js';

import { mappingOf, FW } from '../xref.js';
function xrefChips(k) {
  const m = mappingOf(k); if (!m) return null;
  const n = Object.values(m).reduce((a, v) => a + v.length, 0); if (!n) return null;
  const tt = FW.filter((f) => m[f.id].length).map((f) => f.court + ' : ' + m[f.id].join(', ')).join('\n');
  return h('div', { style: { marginTop: '4px' } }, h('button.xchip', { type: 'button', title: tt + '\n(correspondance indicative)', onclick: () => modal({ title: 'Correspondance entre référentiels', sub: k.intitule, body: h('div.xmap', ...FW.filter((f) => m[f.id].length).map((f) => h('div.xrow', h('b', f.court), h('span', m[f.id].map((id) => { const r = f.reqs.find((x) => x[0] === id); return id + (r ? ' — ' + r[1] : ''); }).join(' ; '))))), actions: [{ label: 'Fermer', kind: 'primary' }] }) }, n + ' réf. croisées'));
}
const filt = { q: '', dom: 'Tous', st: 'Tous' };
function commentEditor(k, done) {
  const ta = h('textarea.textarea', { rows: 8, placeholder: 'Constat, justification, références documentaires…' }, k.commentaire || '');
  const info = h('span.hint', 'Enregistrement automatique');
  const save = () => { setControlComment(k.id, ta.value); info.textContent = 'Enregistré ✓'; };
  ta.addEventListener('input', () => { info.textContent = 'Saisie…'; sched(); });
  const sched = debounce(save, 650);
  modal({ title: 'Commentaire du contrôle', sub: k.intitule, body: [ta, info], onClose: () => { save(); done(); }, actions: [{ label: 'Fermer', kind: 'primary', onClick: () => null }] });
}
function historyView(k) {
  const rows = S.db.history.filter((x) => x.controlId === k.id).sort((a, b) => b.id - a.id);
  modal({ title: 'Historique des changements', sub: k.intitule, wide: true, body: rows.length ? h('div.tbl-wrap', h('table.tbl', h('thead', h('tr', ['Date', 'Champ', 'Avant', 'Après'].map((t) => h('th', t)))), h('tbody', rows.map((x) => h('tr', h('td.muted', x.at), h('td', x.champ), h('td.clip', x.old || '(vide)'), h('td.clip', x.new || '(vide)')))))) : empty('clock', 'Aucun changement historisé'), actions: [{ label: 'Fermer', kind: 'primary', onClick: () => null }] });
}
export default {
  id: 'audit', title: 'Audit', icon: 'shield',
  render(ctx) {
    const all = controlsOf(); const m = metrics();
    const doms = ['Tous', ...CAT.DOMAINS, ...(all.some((k) => k.domaine === 'NIS2') ? ['NIS2'] : []), ...(all.some((k) => k.domaine === 'DORA') ? ['DORA'] : [])];
    const tbody = h('tbody'); const count = h('span.hint');
    const draw = () => {
      const q = filt.q.toLowerCase();
      const rows = all.filter((k) => (filt.dom === 'Tous' || k.domaine === filt.dom) && (filt.st === 'Tous' || AUDIT_DISPLAY[k.statut] === filt.st) && (!q || (k.intitule + ' ' + k.domaine + ' ' + (k.commentaire || '')).toLowerCase().includes(q))).sort((a, b) => a.domaine.localeCompare(b.domaine) || a.id - b.id);
      count.textContent = `${rows.length} contrôle(s) affiché(s)`;
      tbody.replaceChildren(...rows.map((k) => {
        const np = proofsOf().filter((p) => p.controlId === k.id);
        const stBtn = h('button.cell-btn', { onclick: (e) => menu(AUDIT_LABELS.map((l) => ({ label: l, on: AUDIT_DISPLAY[k.statut] === l, onClick: () => { setControlStatus(k.id, l); draw(); } })), e.currentTarget) }, badge(AUDIT_DISPLAY[k.statut], STATUS_BADGE[k.statut]), h('span', { html: icon('chevd'), style: { width: '13px', color: 'var(--fg-3)', display: 'inline-flex' } }));
        const pb = h('button.proof-btn', { html: icon('clip') + '', onclick: () => proofManager(k, () => draw()) }, h('span', '+  ' + np.length));
        bindTip(pb, () => np.length ? `Preuves chiffrées : ${np.length}<small>${np.slice(0, 5).map((p) => '• ' + esc(p.nom.slice(0, 44))).join('<br>')}${np.length > 5 ? `<br>… et ${np.length - 5} autre(s)` : ''}<br>Métadonnées uniquement — jamais déchiffrées au survol</small>` : 'Aucune preuve<small>Clique pour en ajouter</small>');
        const cm = h('span.cmt', { class: k.commentaire ? '' : 'empty-c', title: k.commentaire || '', onclick: () => commentEditor(k, draw) }, k.commentaire || 'Ajouter un commentaire…');
        return h('tr', { oncontextmenu: (e) => { e.preventDefault(); menu([{ label: 'Ajouter une preuve…', icon: 'clip', onClick: () => proofManager(k, draw) }, { label: 'Commenter…', icon: 'edit', onClick: () => commentEditor(k, draw) }, { label: 'Historique des changements…', icon: 'clock', onClick: () => historyView(k) }], { x: e.clientX, y: e.clientY }); } },
          h('td', h('span.dom-tag', k.domaine)), h('td', { style: { minWidth: '280px', fontWeight: 560 } }, k.intitule), h('td', stBtn), h('td', pb), h('td', cm), h('td.muted', { style: { fontSize: '12px', whiteSpace: 'nowrap' } }, k.modifieLe || '—'), h('td.muted', { style: { fontSize: '12.5px' }, title: k.ref }, shortRef(k.ref, k.domaine), xrefChips(k)));
      }));
      if (!rows.length) tbody.append(h('tr', h('td', { colSpan: 7 }, empty('search', 'Aucun contrôle', 'Aucun résultat avec ces filtres.'))));
    };
    const search = h('div.search', h('span', { html: icon('search'), style: { display: 'contents' } }), h('input.input', { placeholder: 'Rechercher un contrôle, un domaine, un commentaire…', value: filt.q, oninput: (e) => { filt.q = e.target.value; draw(); } }));
    const domSel = Select({ options: doms, value: filt.dom, compact: true, onChange: (v) => { filt.dom = v; draw(); } });
    const stSel = Select({ options: ['Tous', ...AUDIT_LABELS], value: filt.st, compact: true, onChange: (v) => { filt.st = v; draw(); } });
    draw();
    return h('div.stack',
      h('div.card.glass', h('div.row.wrap', h('div.grow', h('h2', 'Audit — états et preuves'), h('div.hint', 'Clique sur un état pour le changer, sur « + » pour joindre une preuve chiffrée, sur un commentaire pour l’éditer. Enregistrement automatique · clic droit pour l’historique.')),
        h('div', { style: { minWidth: '210px' } }, h('div.row', h('b', { style: { fontSize: '22px' } }, m.coverage + ' %'), h('span.hint', 'évalués')), h('div.progress', { style: { marginTop: '6px' } }, h('i', { style: { width: m.coverage + '%' } }))))),
      h('div.card.glass', h('div.toolbar', search, domSel, stSel, h('div.grow'), count), h('div.tbl-wrap', { style: { maxHeight: 'calc(100vh - 340px)', minHeight: '300px' } }, h('table.tbl', h('thead', h('tr', ['Domaine', 'Contrôle', 'État', 'Preuves', 'Commentaire', 'Horodatage', 'Référence'].map((t) => h('th', t)))), tbody))));
  },
};
