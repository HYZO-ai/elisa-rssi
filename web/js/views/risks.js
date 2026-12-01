import { h } from '../util.js';
import { S, nid, commit, risksOf, peopleOf, riskScore, IMPACT_LEVELS, LIKELIHOOD_LEVELS } from '../store.js';
import { toast, menu, confirmBox, formModal, btn, ibtn, badge, field, empty, Select, section } from '../ui.js';
import { riskMatrix } from '../charts.js';

const sBadge = (s) => badge(s + '/25', s >= 15 ? 'b-red' : s >= 8 ? 'b-amber' : 'b-green', true);
export default {
  id: 'risks', title: 'Risques', icon: 'alert',
  render(ctx) {
    const people = peopleOf().map((p) => p.nom);
    const scen = h('input.input', { placeholder: 'Scénario / événement redouté' }), treat = h('input.input', { placeholder: 'Traitement proposé' });
    let ownerOther = '';
    const owner = Select({ options: ['', ...people, 'Autre…'], value: '', placeholder: 'Propriétaire du risque', onChange: async (v) => { if (v === 'Autre…') { const r = await formModal({ title: 'Autre propriétaire', fields: [{ key: 'n', label: 'Nom du propriétaire du risque' }] }); ownerOther = r && r.n ? r.n : ''; owner.value = ownerOther; } } });
    const imp = Select({ options: IMPACT_LEVELS.map((l, i) => ({ value: i + 1, label: `${i + 1} · ${l}` })), value: 3 });
    const vr = Select({ options: LIKELIHOOD_LEVELS.map((l, i) => ({ value: i + 1, label: `${i + 1} · ${l}` })), value: 3 });
    const add = () => {
      if (!scen.value.trim()) return toast('Saisis un scénario.', 'err');
      S.db.risks.push({ id: nid('risk'), clientId: S.clientId, scenario: scen.value.trim(), impact: Number(imp.value), vraisemblance: Number(vr.value), traitement: treat.value.trim(), proprietaire: owner.value === 'Autre…' ? '' : owner.value });
      commit(); toast('Risque ajouté'); ctx.rerender();
    };
    const edit = async (r) => {
      const o = await formModal({ title: 'Modifier un risque', fields: [{ key: 'scenario', label: 'Scénario', value: r.scenario, full: true }, { key: 'impact', label: 'Impact', type: 'select', options: IMPACT_LEVELS.map((l, i) => ({ value: i + 1, label: `${i + 1} · ${l}` })), value: r.impact }, { key: 'vraisemblance', label: 'Vraisemblance', type: 'select', options: LIKELIHOOD_LEVELS.map((l, i) => ({ value: i + 1, label: `${i + 1} · ${l}` })), value: r.vraisemblance }, { key: 'proprietaire', label: 'Propriétaire', value: r.proprietaire }, { key: 'traitement', label: 'Traitement', value: r.traitement, full: true }], validate: (v) => (!v.scenario ? 'Le scénario est obligatoire.' : null) });
      if (o) { Object.assign(r, { ...o, impact: Number(o.impact), vraisemblance: Number(o.vraisemblance) }); commit(); ctx.rerender(); }
    };
    const del = async (r) => { if (await confirmBox({ title: 'Supprimer ce risque ?', text: r.scenario, danger: true, ok: 'Supprimer' })) { S.db.risks = S.db.risks.filter((x) => x.id !== r.id); commit(); ctx.rerender(); } };
    const list = risksOf().sort((a, b) => riskScore(b) - riskScore(a));
    const info = h('div.stack', { style: { gap: '8px', marginTop: '10px' } }, h('div.hint', 'Clique sur une case pour consulter les scénarios.'));
    const matrix = riskMatrix(risksOf(), { impacts: IMPACT_LEVELS, likes: LIKELIHOOD_LEVELS, onPick: (l, i, v) => { info.replaceChildren(h('div', { style: { fontWeight: 700 } }, `${IMPACT_LEVELS[i - 1]} × ${LIKELIHOOD_LEVELS[v - 1]} — ${i * v}/25`), ...(l.length ? l.map((r) => h('div.row', h('span.grow', `#${r.id}  ${r.scenario}`), ibtn('edit', 'Modifier', () => edit(r)))) : [h('div.hint', 'Aucun scénario dans cette case.')])); } });
    return h('div.stack',
      h('div.card.glass', section('Registre des risques — cotation simplifiée', 'Impact et vraisemblance sur cinq niveaux (score de 1 à 25). Cotation indicative, pas une analyse EBIOS RM complète.'),
        h('div.form-grid', field('Scénario', scen), field('Propriétaire', owner), field('Traitement', treat), field('Impact', imp), field('Vraisemblance', vr)),
        h('div.row', { style: { marginTop: '14px' } }, btn('Ajouter le risque', { kind: 'primary', icon: 'plus', onClick: add }))),
      h('div.grid.g-main',
        h('div.card.glass', section('Registre', `${list.length} scénario(s)`), list.length ? h('div.tbl-wrap', h('table.tbl', h('thead', h('tr', ['ID', 'Scénario', 'Impact', 'Vrais.', 'Score', 'Propriétaire', 'Traitement', ''].map((t) => h('th', t)))), h('tbody', list.map((r) => h('tr', { oncontextmenu: (e) => { e.preventDefault(); menu([{ label: 'Modifier cette ligne…', icon: 'edit', onClick: () => edit(r) }, { label: 'Supprimer…', icon: 'trash', danger: true, onClick: () => del(r) }], { x: e.clientX, y: e.clientY }); } },
          h('td.muted', '#' + r.id), h('td', { style: { minWidth: '200px', fontWeight: 560 } }, r.scenario), h('td', IMPACT_LEVELS[r.impact - 1]), h('td', LIKELIHOOD_LEVELS[r.vraisemblance - 1]), h('td', sBadge(riskScore(r))), h('td', r.proprietaire || h('span.muted', '—')), h('td.clip', r.traitement || h('span.muted', '—')), h('td', h('div.row', { style: { gap: '2px' } }, ibtn('edit', 'Modifier', () => edit(r)), ibtn('trash', 'Supprimer', () => del(r))))))))) : empty('alert', 'Aucun risque', 'Ajoute un premier scénario ci-dessus.')),
        h('div.card.glass', section('Matrice interactive 5 × 5'), matrix, info)));
  },
};
