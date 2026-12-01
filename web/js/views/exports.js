import { h, countUp, saveFile, pickFiles, todayISO, pad } from '../util.js';
import { icon } from '../icons.js';
import { api } from '../api.js';
import { backup, restore, manualBackup } from './backup.js';
import { client, metrics, domainStats, risksOf, actionsOf, riskScore, trend12, statusCounts, STATUSES, STATUS_COLOR, flush } from '../store.js';
import { toast, confirmBox, modal, btn, seg, section, badge } from '../ui.js';
import { donut, legend, hbars, lineChart, radar, riskMatrix } from '../charts.js';
import { exportSoa, exportSoaCSV } from '../soa.js';
import { PARTS, exportPack } from '../pack.js';
import { exportPDF, fullReportHTML, committeeHTML, exportText, fullReportText, exportCSV } from '../reports.js';

const stamp = () => { const d = new Date(); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`; };
const safe = (s) => String(s || 'client').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');

function tile(ic, title, text, onClick, accent) {
  const t = h('button.tile.card.glass', { type: 'button', style: { '--kc': accent || 'var(--accent)' }, onclick: async () => { t.classList.add('busy'); try { await onClick(); } finally { t.classList.remove('busy'); } } },
    h('span.tile-ic', { html: icon(ic) }), h('b', title), h('span', text));
  return t;
}

async function choosePack() {
  const on = new Set(PARTS.map((p) => p.id));
  const rows = PARTS.map((p) => { const cb = h('input', { type: 'checkbox', checked: true, onchange: () => (cb.checked ? on.add(p.id) : on.delete(p.id)) }); return h('label.row', { style: { gap: '12px', padding: '8px 0', cursor: 'pointer', alignItems: 'flex-start' } }, cb, h('span', h('b', p.titre), h('div.hint', p.desc))); });
  await modal({ title: 'Pack d’audit (PDF unique)', sub: 'Un seul PDF avec le logo du client, en parties. Choisis ce qu’il contient.', body: h('div', ...rows, h('div.hint', { style: { marginTop: '10px' } }, 'Les fichiers de preuves ne sont pas inclus (inventaire uniquement). Le journal ne reprend que les entrées du client et du système.')),
    actions: [{ label: 'Annuler' }, { label: 'Générer le PDF', kind: 'primary', onClick: async () => { if (!on.size) { toast('Choisis au moins une partie', 'err'); return false; } const ids = PARTS.map((p) => p.id).filter((i) => on.has(i)); setTimeout(() => exportPack(ids), 200); } }] });
}

// ---------- Vue Direction ----------
function openDirection() {
  const c = client(); const root = h('div.dir');
  const tabs = ['Vue exécutive', 'Risques prioritaires', 'Projets et actions', 'Tendance annuelle'];
  const body = h('div.dir-body');
  const close = () => { root.classList.add('out'); setTimeout(() => root.remove(), 250); document.removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc);
  const draw = (i) => {
    const m = metrics(), ds = domainStats(), sc = statusCounts();
    const items = STATUSES.map((s) => ({ label: s, value: sc[s], color: STATUS_COLOR[s] }));
    const k = (lbl, v, suf, col) => { const n = h('span', '0'); countUp(n, v); return h('div.card.kpi', { style: { '--kc': col } }, h('div.lbl', lbl), h('div.val', n, suf && h('small', suf))); };
    let el;
    if (i === 0) el = h('div.stack', h('div.grid.g4', k('Maturité indicative', m.score, '/100', '#0a84ff'), k('Couverture évaluée', m.coverage, ' %', '#30d158'), k('Risques critiques', m.critical, '', '#ff453a'), k('Actions en retard', m.overdue, '', '#ff9f0a')),
      h('div.grid.g-main', h('div.card', section('Maîtrise par domaine'), hbars(ds.map((d) => ({ label: d.domain, value: d.maturity * 100 })))), h('div.card', section('États des contrôles'), donut(items, { size: 230, big: m.ctrls.length, small: 'contrôles' }), legend(items))));
    else if (i === 1) { const r = [...risksOf()].sort((a, b) => riskScore(b) - riskScore(a)); el = h('div.grid.g-main', h('div.card', section('Matrice des risques'), riskMatrix(risksOf(), {})), h('div.card', section('Top risques'), h('div.stack', { style: { gap: '14px' } }, r.slice(0, 6).map((x) => h('div.row', h('div.grow', x.scenario, h('div.hint', x.proprietaire || 'Non désigné')), badge(riskScore(x) + '/25', riskScore(x) >= 15 ? 'b-red' : riskScore(x) >= 8 ? 'b-amber' : 'b-green')))))); }
    else if (i === 2) { const a = actionsOf(); const by = ['À faire', 'En cours', 'En retard', 'Bloquée', 'Terminée'].map((s) => ({ label: s, value: a.filter((x) => x.statut === s).length, color: { 'À faire': '#8e8e93', 'En cours': '#0a84ff', 'En retard': '#ff453a', 'Bloquée': '#ff9f0a', 'Terminée': '#30d158' }[s] })); el = h('div.grid.g-main', h('div.card', section('Avancement du plan d’action', `${m.done}/${m.actions} terminées`), donut(by, { size: 230, big: m.actions ? Math.round(100 * m.done / m.actions) + ' %' : '—', small: 'terminé' }), legend(by)), h('div.card', section('Actions critiques ouvertes'), h('div.stack', { style: { gap: '12px' } }, a.filter((x) => x.statut !== 'Terminée' && ['Critique', 'Haute'].includes(x.priorite)).slice(0, 6).map((x) => h('div.row', h('div.grow', x.action, h('div.hint', (x.responsable || 'Non désigné'))), badge(x.statut, x.statut === 'En retard' ? 'b-red' : 'b-blue')))))); }
    else { const tr = trend12(); el = h('div.card', section('Conformité sur 12 mois', 'Contrôles conformes avec preuve ÷ applicables'), lineChart(tr.series.map((p) => ({ date: p.date, value: p.rate })), { w: 1100, ht: 380 }), !tr.hasHistory && h('div.dir-note', 'Pas encore d’historique de changements : la courbe reste plate jusqu’aux prochaines évaluations.')); }
    body.replaceChildren(el); el.classList.add('enter');
  };
  const sg = seg(tabs.map((t, i) => ({ value: i, label: t })), 0, draw);
  root.append(h('div.dir-h', h('img', { src: '/assets/logo.png' }), h('h1', c.nom, h('small', 'Vue Direction')), h('div.spacer', { style: { flex: 1 } }), sg, btn('Fermer', { icon: 'x', onClick: close })), body);
  document.body.append(root); draw(0);
}

export default {
  id: 'exports', title: 'Exports', icon: 'download',
  render() {
    const c = client(); const base = safe(c.nom);
    return h('div.stack',
      h('div.card.glass', section('Livrables', 'Rapports pour la direction, le comité et les équipes. Les PDF sont générés localement.')),
      h('div.grid.g3.tiles',
        tile('file', 'Rapport complet (PDF)', 'Couverture, sommaire, cartographie, contrôles, risques, plan d’action, historique.', () => exportPDF(fullReportHTML, `Rapport_SSI_${base}.pdf`), '#0a84ff'),
        tile('chart', 'Synthèse comité (PDF, 1 page)', 'Indicateurs clés, maîtrise par domaine, points à arbitrer.', () => exportPDF(committeeHTML(), `Synthese_comite_${base}.pdf`), '#5e5ce6'),
        tile('shield', 'Déclaration d’applicabilité (SoA) ISO 27001', 'SoA générée (PDF) : 93 mesures de l’Annexe A, état de mise en œuvre et justification des exclusions.', () => exportSoa(), '#0a84ff'),
        tile('list', 'SoA ISO 27001 (CSV)', 'Mêmes données, éditables dans Excel.', () => exportSoaCSV(), '#0a84ff'),
        tile('list', 'Plan d’action (CSV)', 'Séparateur point-virgule, compatible Excel.', () => exportCSV(), '#30d158'),
        tile('file', 'Rapport (texte)', 'Version brute, sans mise en forme.', () => exportText(fullReportText(), `Rapport_SSI_${base}.txt`), '#8e8e93'),
        tile('target', 'Vue Direction', 'Présentation plein écran animée, 4 vues.', () => openDirection(), '#ff9f0a'),
        tile('download', 'Sauvegarde de la base', 'Archive chiffrée de la base de données.', () => backup('db'), '#40c8e0'),
        tile('file', 'Pack d’audit (PDF unique)', 'Tout le dossier en un PDF au logo du client : synthèse, conformité, SoA, risques, preuves, journal.', () => choosePack(), '#ff375f')),
      h('div.card.glass', section('Sauvegarde et restauration', 'Les archives restent chiffrées et liées à ce compte Windows (clé DPAPI) : elles ne se restaurent que sur ce poste, avec ce compte.'),
        h('div.row.wrap', btn('Sauvegarde complète (base + preuves)', { icon: 'download', onClick: () => manualBackup() }), btn('Restaurer une archive…', { icon: 'upload', onClick: restore }))));
  },
};
