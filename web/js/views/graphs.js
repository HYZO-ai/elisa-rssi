import { h } from '../util.js';
import { statusCounts, domainStats, metrics, trend12, STATUSES, STATUS_COLOR } from '../store.js';
import { stackedBar, hbars, donut, legend, lineChart } from '../charts.js';
import { section } from '../ui.js';
import { pad } from '../util.js';

export default {
  id: 'graphs', title: 'Graphiques', icon: 'chart',
  render() {
    const sc = statusCounts(), ds = domainStats(), m = metrics();
    const items = STATUSES.map((s) => ({ label: s, value: sc[s], color: STATUS_COLOR[s] }));
    const tr = trend12();
    return h('div.stack',
      h('div.card.glass', h('p.hint', 'Les graphiques présentent les états saisis. « Non évalué » est distinct de « Non conforme ».')),
      h('div.grid.g-main',
        h('div.card.glass', section('Répartition des états des contrôles', `${m.ctrls.length} contrôles dans le périmètre`), stackedBar(items), legend(items), h('div', { style: { height: '10px' } })),
        h('div.card.glass', section('Vue d’ensemble'), donut(items, { size: 190, thick: 24, big: m.verified + ' %', small: 'conformes / évalués' }))),
      h('div.card.glass', section('Couverture documentée par domaine', 'Contrôles conformes avec preuve ÷ contrôles applicables'), hbars(ds.map((d) => ({ label: d.domain, value: d.conformPct, color: 'linear-gradient(90deg,#1fb89a,#40c8e0)', tip: `${d.domain}<small>${d.ok}/${d.applicable} conformes avec preuve</small>` })), { right: (r) => { const d = ds.find((x) => x.domain === r.label); return `${d.ok}/${d.applicable} · ${Math.round(r.value)} %`; } })),
      h('div.card.glass', section('Évolution de la conformité', '12 derniers mois — reconstituée depuis l’historique des changements d’état'), lineChart(tr.series.map((p) => ({ date: p.date, value: p.rate })), { fmt: (d, long) => long ? d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : `${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}` }), !tr.hasHistory && h('div.dir-note', { style: { color: 'var(--amber)' } }, 'Aucun changement historisé : la courbe reflète seulement la situation actuelle. Les périodes sans données ne prouvent pas une conformité passée.')));
  },
};
