import { h, fmtDate } from '../util.js';
import { kb } from '../util.js';
import { S, commit, proofsOf, peopleOf, controlsOf, PROOF_CATS, PROOF_STATES } from '../store.js';
import { toast, menu, formModal, ibtn, badge, empty, section, seg } from '../ui.js';
import { exportProof, deleteProof } from './proofkit.js';

const SB = { 'À vérifier': 'b-amber', 'Valide': 'b-green', 'Expirée': 'b-red' };
let cat = 'Toutes';
export default {
  id: 'proofs', title: 'Preuves', icon: 'clip',
  render(ctx) {
    const people = peopleOf(); const ctrl = new Map(controlsOf().map((k) => [k.id, k]));
    const edit = async (p) => {
      const o = await formModal({ title: 'Métadonnées de la preuve', sub: p.nom, fields: [
        { key: 'categorie', label: 'Catégorie', type: 'select', options: PROOF_CATS, value: p.categorie },
        { key: 'dateDoc', label: 'Date du document', type: 'date', value: p.dateDoc },
        { key: 'version', label: 'Version', value: p.version },
        { key: 'statut', label: 'Statut', type: 'select', options: PROOF_STATES, value: p.statut },
        { key: 'resp', label: 'Responsable', type: 'select', options: [{ value: '', label: '— Aucun —' }, ...people.map((x) => ({ value: String(x.id), label: `${x.nom} — ${x.role}` }))], value: p.responsableId ? String(p.responsableId) : '', full: true }] });
      if (o) { p.categorie = o.categorie; p.dateDoc = o.dateDoc; p.version = o.version; p.statut = o.statut; p.responsableId = o.resp ? Number(o.resp) : null; commit(); ctx.rerender(); }
    };
    const rows = proofsOf().filter((p) => cat === 'Toutes' || p.categorie === cat).sort((a, b) => b.id - a.id);
    const tbody = h('tbody', rows.map((p) => { const k = ctrl.get(p.controlId); const who = people.find((x) => x.id === p.responsableId);
      return h('tr', { oncontextmenu: (e) => { e.preventDefault(); menu([{ label: 'Modifier les métadonnées…', icon: 'edit', onClick: () => edit(p) }, { label: 'Exporter une copie…', icon: 'download', onClick: () => exportProof(p) }, { label: 'Supprimer…', icon: 'trash', danger: true, onClick: async () => { if (await deleteProof(p)) ctx.rerender(); } }], { x: e.clientX, y: e.clientY }); } },
        h('td', badge(p.categorie, 'b-blue', true)), h('td', h('div.row', h('b', p.nom), h('span.muted', { style: { fontSize: '12px' } }, kb(p.taille)))), h('td.clip', { style: { maxWidth: '300px' }, title: k ? k.intitule : '' }, k ? k.intitule : '—'),
        h('td', fmtDate(p.dateDoc)), h('td', p.version), h('td', who ? who.nom : h('span.muted', '—')), h('td', badge(p.statut, SB[p.statut])),
        h('td', h('div.row', { style: { gap: '2px' } }, ibtn('edit', 'Modifier', () => edit(p)), ibtn('download', 'Exporter une copie déchiffrée', () => exportProof(p)), ibtn('trash', 'Supprimer', async () => { if (await deleteProof(p)) ctx.rerender(); })))); }));
    return h('div.stack',
      h('div.card.glass', section('Bibliothèque des preuves', 'Documents chiffrés (AES-256-GCM, clé liée à Windows DPAPI). Catégorie, version, responsable et validité sont suivis par client. Les preuves se joignent depuis l’onglet Audit.'),
        h('div.toolbar', seg(['Toutes', ...PROOF_CATS], cat, (v) => { cat = v; ctx.rerender(); }), h('div.grow'), h('span.hint', `${rows.length} document(s)`)),
        rows.length ? h('div.tbl-wrap', h('table.tbl', h('thead', h('tr', ['Catégorie', 'Document', 'Contrôle', 'Date', 'Version', 'Responsable', 'Statut', ''].map((t) => h('th', t)))), tbody)) : empty('clip', 'Aucune preuve', 'Joins des preuves depuis l’onglet Audit (bouton « + » d’un contrôle).')));
  },
};
