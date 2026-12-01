import { h, fmtDate, isOverdue, todayISO } from '../util.js';
import { S, nid, commit, actionsOf, risksOf, peopleOf, PRIORITIES, KANBAN_STATES, KANBAN_COLOR } from '../store.js';
import { editor, viewer, plainText, hasImages, imageFiles } from './richtext.js';
import { attachManager, attachOf, purgeAttach } from './attach.js';
import { api } from '../api.js';
import { icon } from '../icons.js';
import { toast, menu, modal, confirmBox, formModal, btn, ibtn, badge, field, empty, Select, section, seg } from '../ui.js';

export const PRIO_BADGE = { Critique: 'b-red', Haute: 'b-amber', Moyenne: 'b-blue', Basse: 'b-gray' };
export const STATE_BADGE = { 'À faire': 'b-gray', 'En cours': 'b-blue', 'En retard': 'b-red', 'Bloquée': 'b-amber', 'Terminée': 'b-green' };
export function riskRefOptions() { return ['', ...risksOf().map((r) => `Risque #${r.id} — ${r.scenario}`)]; }
export async function editAction(a, done) {
  const people = peopleOf().map((p) => p.nom); if (a.responsable && !people.includes(a.responsable)) people.push(a.responsable);
  const refs = riskRefOptions(); if (a.reference && !refs.includes(a.reference)) refs.push(a.reference);
  const ed = editor(a.description || '');
  const o = await formModal({ title: 'Modifier une action', wide: true, fields: [
    { key: 'action', label: 'Action', value: a.action, type: 'textarea', rows: 2, full: true },
    { key: 'priorite', label: 'Priorité', type: 'select', options: PRIORITIES, value: a.priorite },
    { key: 'statut', label: 'Statut', type: 'select', options: KANBAN_STATES, value: a.statut },
    { key: 'responsable', label: 'Responsable', type: 'select', options: ['', ...people], value: a.responsable || '' },
    { key: 'echeance', label: 'Échéance', type: 'date', value: a.echeance || '' },
    { key: 'reference', label: 'Référence / risque', type: 'select', options: refs, value: a.reference || '', full: true }],
    extra: h('div.field', { style: { marginTop: '14px' } }, h('label', 'Description'), ed.el), validate: (v) => (!v.action ? 'L’action est obligatoire.' : null) });
  const before = imageFiles(a.description);
  if (!o) { await Promise.all([...ed.uploaded].map((f) => api.delProof(f).catch(() => {}))); return; }
  const desc = ed.get(); const keep = new Set(imageFiles(desc));
  Object.assign(a, o, { description: desc }); commit();
  await Promise.all([...before, ...ed.uploaded].filter((f) => !keep.has(f)).map((f) => api.delProof(f).catch(() => {})));
  done && done();
}
export function viewAction(a, done) {
  const pj = attachOf(a.id);
  const m = modal({ title: 'Action #' + a.id, sub: a.action, wide: true, body: h('div.stack', { style: { gap: '14px' } },
    h('div.row.wrap', badge(a.priorite, PRIO_BADGE[a.priorite]), badge(a.statut, STATE_BADGE[a.statut]), h('span.muted', a.responsable || 'Non attribuée'), h('span.muted', a.echeance ? 'Échéance ' + fmtDate(a.echeance) : ''), h('span.muted', a.reference || '')),
    a.description ? viewer(a.description) : h('div.muted', 'Aucune description.'), pj.length ? h('div.hint', `${pj.length} pièce(s) jointe(s) : ${pj.map((p) => p.nom).join(', ')}`) : null),
    actions: [{ label: 'Pièces jointes', onClick: () => { attachManager(a, done); } }, { label: 'Modifier', kind: 'primary', onClick: () => { editAction(a, done); } }, { label: 'Fermer', onClick: () => null }] });
  return m;
}
export default {
  id: 'actions', title: 'Actions', icon: 'checksq',
  render(ctx) {
    const people = peopleOf().map((p) => p.nom);
    const name = h('input.input', { placeholder: 'Action à réaliser' });
    const owner = Select({ options: ['', ...people], value: '', placeholder: people.length ? 'Responsable' : 'Aucune personne (onglet Personnes)' });
    const due = h('input.input', { type: 'date' });
    const ref = Select({ options: riskRefOptions(), value: '', placeholder: 'Référence / risque' });
    const prio = Select({ options: PRIORITIES, value: 'Haute' });
    const add = () => {
      if (!name.value.trim()) return toast('Saisis une action.', 'err');
      S.db.actions.push({ id: nid('action'), clientId: S.clientId, action: name.value.trim(), priorite: prio.value, responsable: owner.value, echeance: due.value, statut: 'À faire', reference: ref.value });
      commit(); toast('Action ajoutée au plan'); ctx.rerender();
    };
    const del = async (a) => { if (await confirmBox({ title: 'Supprimer cette action ?', text: a.action, danger: true, ok: 'Supprimer' })) { await purgeAttach(a.id); await Promise.all(imageFiles(a.description).map((f) => api.delProof(f).catch(() => {}))); S.db.actions = S.db.actions.filter((x) => x.id !== a.id); commit(); ctx.rerender(); } };
    let filter = 'Toutes';
    const tbody = h('tbody');
    const draw = () => {
      const rows = actionsOf().filter((a) => filter === 'Toutes' || a.statut === filter || (filter === 'En retard' && a.statut !== 'Terminée' && isOverdue(a.echeance))).sort((a, b) => b.id - a.id);
      tbody.replaceChildren(...rows.map((a) => h('tr', { oncontextmenu: (e) => { e.preventDefault(); menu([{ label: 'Modifier cette ligne…', icon: 'edit', onClick: () => editAction(a, ctx.rerender) }, { label: 'Supprimer…', icon: 'trash', danger: true, onClick: () => del(a) }], { x: e.clientX, y: e.clientY }); } },
        h('td.muted', '#' + a.id), h('td', { style: { minWidth: '240px', fontWeight: 560 } }, a.action), h('td.desc-cell', { title: 'Voir la description', onclick: () => viewAction(a, ctx.rerender) }, plainText(a.description) ? h('span', plainText(a.description).slice(0, 140)) : h('span.muted', 'Ajouter…'), hasImages(a.description) && h('span.muted', { html: icon('clip'), style: { width: '14px', marginLeft: '6px', display: 'inline-flex', verticalAlign: 'middle' } })), h('td', badge(a.priorite, PRIO_BADGE[a.priorite])), h('td', a.responsable || h('span.muted', 'Non attribuée')),
        h('td', { style: { whiteSpace: 'nowrap', color: a.statut !== 'Terminée' && isOverdue(a.echeance) ? 'var(--red)' : '', fontWeight: 600 } }, a.echeance ? fmtDate(a.echeance) : h('span.muted', '—')),
        h('td', h('button.cell-btn', { onclick: (e) => menu(KANBAN_STATES.map((s) => ({ label: s, on: a.statut === s, onClick: () => { a.statut = s; commit(); ctx.rerender(); } })), e.currentTarget) }, badge(a.statut, STATE_BADGE[a.statut]))),
        h('td.clip.muted', { style: { fontSize: '12.5px' } }, a.reference || '—'), h('td', h('div.row', { style: { gap: '2px', flexWrap: 'nowrap' } }, h('span.pj-wrap', ibtn('clip', 'Pièces jointes', () => attachManager(a, ctx.rerender)), attachOf(a.id).length ? h('span.pj-count', attachOf(a.id).length) : null), ibtn('edit', 'Modifier', () => editAction(a, ctx.rerender)), ibtn('trash', 'Supprimer', () => del(a)))))));
      if (!rows.length) tbody.append(h('tr', h('td', { colSpan: 9 }, empty('checksq', 'Aucune action', 'Aucune action ne correspond à ce filtre.'))));
    };
    draw();
    const flt = seg(['Toutes', ...KANBAN_STATES], filter, (v) => { filter = v; draw(); });
    return h('div.stack',
      h('div.card.glass', section('Plan d’action SSI — suivi opérationnel'), h('div.form-grid', field('Action à réaliser', name), field('Responsable', owner), field('Échéance', due), field('Référence / risque', ref), field('Priorité', prio)), h('div.row', { style: { marginTop: '14px' } }, btn('Ajouter au plan', { kind: 'primary', icon: 'plus', onClick: add }))),
      h('div.card.glass', h('div.toolbar', flt, h('div.grow'), h('span.hint', 'Clic sur un statut pour le changer · clic droit pour modifier')), h('div.tbl-wrap', h('table.tbl', h('thead', h('tr', ['ID', 'Action', 'Description', 'Priorité', 'Responsable', 'Échéance', 'Statut', 'Référence', ''].map((t) => h('th', t)))), tbody))));
  },
};
