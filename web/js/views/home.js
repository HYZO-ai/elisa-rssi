import { h, countUp, fmtDate, isOverdue, parseDate } from '../util.js';
import { icon } from '../icons.js';
import { S, client, metrics, domainStats, statusCounts, risksOf, actionsOf, riskScore, STATUS_COLOR, STATUSES, KANBAN_COLOR } from '../store.js';
import { hbars, radar, donut, legend } from '../charts.js';
import { badge, btn, section } from '../ui.js';

function kpi(label, value, { suffix = '', note, color, ic }) {
  const num = h('span', '0'); const v = h('div.val', num); if (suffix) v.append(h('small', suffix));
  countUp(num, value);
  return h('div.card.glass.kpi', { style: { '--kc': color } }, h('div.lbl', h('span.dot', { style: { background: color }, html: icon(ic) }), label), v, h('div.note', note));
}

export default {
  id: 'home', title: 'Accueil', icon: 'home',
  render() {
    const c = client(), m = metrics(), ds = domainStats(), sc = statusCounts();
    const items = STATUSES.map((s) => ({ label: s, value: sc[s], color: STATUS_COLOR[s] }));
    const risks = [...risksOf()].sort((a, b) => riskScore(b) - riskScore(a)).slice(0, 5);
    const open = actionsOf().filter((a) => a.statut !== 'Terminée').sort((a, b) => (parseDate(a.echeance) || 8e15) - (parseDate(b.echeance) || 8e15)).slice(0, 5);
    const el = h('div.stack');
    el.append(
      h('div.grid.g4',
        kpi('Maturité indicative', m.score, { suffix: '/100', note: `${m.conform} conformes · ${m.partial} partiels`, color: '#0a84ff', ic: 'target' }),
        kpi('Couverture évaluée', m.coverage, { suffix: ' %', note: `${m.assessed.length} / ${m.applicable.length} contrôles évalués`, color: '#30d158', ic: 'shield' }),
        kpi('Risques critiques', m.critical, { note: `${m.risks} scénarios · score ≥ 15/25`, color: '#ff453a', ic: 'alert' }),
        kpi('Actions en retard', m.overdue, { note: `${m.done}/${m.actions} actions terminées`, color: '#ff9f0a', ic: 'clock' })),
      h('div.grid.g-main',
        h('div.card.glass', section('Maîtrise par domaine', 'Conformes + ½ partiels, sur les contrôles applicables'), hbars(ds.map((d) => ({ label: d.domain, value: d.maturity * 100, tip: `${d.domain}<small>${d.ok} conformes · ${d.partial} partiels · ${d.ko} non conformes · ${d.unevaluated} à évaluer</small>` })))),
        h('div.card.glass', section('Radar des domaines', '% de contrôles conformes avec preuve'), radar(ds.map((d) => d.domain), ds.map((d) => d.conformPct), { size: 460 }))),
      h('div.grid.g3',
        h('div.card.glass', section('États des contrôles', `${m.ctrls.length} contrôles dans le périmètre`), donut(items, { size: 210, big: m.ctrls.length, small: 'contrôles' }), legend(items.map((i) => ({ ...i, value: i.value })))),
        h('div.card.glass', section('Risques prioritaires', 'Impact × vraisemblance'), risks.length ? h('div.stack', { style: { gap: '12px' } }, risks.map((r) => { const s = riskScore(r); return h('div', h('div.row', h('div.grow', { style: { fontWeight: 600, fontSize: '13px' } }, r.scenario), badge(s + '/25', s >= 15 ? 'b-red' : s >= 8 ? 'b-amber' : 'b-green', true)), h('div.progress', { style: { marginTop: '6px' } }, h('i', { style: { width: '0%', background: s >= 15 ? 'var(--red)' : s >= 8 ? 'var(--amber)' : 'var(--green)' }, 'data-w': s * 4 }))); })) : h('div.muted', 'Aucun risque enregistré.')),
        h('div.card.glass', section('Prochaines échéances', 'Actions ouvertes'), open.length ? h('div.stack', { style: { gap: '10px' } }, open.map((a) => h('div.row', h('div.grow', { style: { minWidth: 0 } }, h('div', { style: { fontWeight: 600, fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, a.action), h('div.muted', { style: { fontSize: '12px' } }, a.responsable || 'Non attribuée')), badge(a.echeance ? fmtDate(a.echeance) : 'Sans date', isOverdue(a.echeance) ? 'b-red' : 'b-gray', true)))) : h('div.muted', 'Aucune action ouverte.'))));
    requestAnimationFrame(() => requestAnimationFrame(() => el.querySelectorAll('.progress>i[data-w]').forEach((i) => (i.style.width = i.dataset.w + '%'))));
    return el;
  },
};
