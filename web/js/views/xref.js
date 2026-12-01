// Vue « Référentiels » : couverture par référentiel via la correspondance croisée + éditeur de SoA ISO 27001.
import { h } from '../util.js';
import { S, controlsOf, STATUS_BADGE } from '../store.js';
import { badge, btn, toggle, seg, section, empty } from '../ui.js';
import { FW, coverage, fwSummary } from '../xref.js';
import { soaRows, soaIssues, setSoa, setMeta, metaOf, exportSoa, exportSoaCSV } from '../soa.js';

let tab = 'overview', open = null, q = '';
const IMPL_BADGE = { 'Mis en œuvre': 'b-green', 'Partiellement mis en œuvre': 'b-amber', 'Non mis en œuvre': 'b-red', 'Non évalué': 'b-gray', 'Hors questionnaire': 'b-gray', 'Non applicable': 'b-violet', 'Exclue': 'b-violet' };
const pctCol = (p) => (p === null ? 'var(--fg-3)' : p >= 80 ? '#30d158' : p >= 50 ? '#ff9f0a' : '#ff453a');
const bar = (p) => h('div.row', { style: { gap: '8px', alignItems: 'center', minWidth: '130px' } }, h('div.progress', { style: { flex: 1 } }, h('i', { style: { width: (p ?? 0) + '%', background: pctCol(p) } })), h('b', { style: { width: '38px', textAlign: 'right', fontSize: '12.5px' } }, p === null ? '—' : p + ' %'));

function overview(ctx) {
  const controls = controlsOf();
  return h('div.stack',
    h('div.card.glass', section('Un contrôle, plusieurs référentiels', 'Chaque contrôle ELISA est relié aux exigences équivalentes des autres référentiels : tu réponds une fois, la couverture se calcule partout. Correspondance indicative, à valider.'),
      h('div.grid.g3', ...FW.map((f) => { const s = fwSummary(f.id, controls); return h('button.card.glass.tile', { type: 'button', style: { '--kc': pctCol(s.pct) }, onclick: () => { tab = f.id; open = null; ctx.rerender(); } },
        h('b', f.court), h('span.muted', { style: { fontSize: '12px' } }, f.nom), bar(s.pct),
        h('span.hint', `${s.linked}/${s.total} exigences reliées · ${s.assessed} évaluée(s)`)); }))));
}

function fwView(f, ctx) {
  const controls = controlsOf(); const cov = coverage(f.id, controls); const s = fwSummary(f.id, controls);
  const rows = cov.filter((r) => !q || (r.id + ' ' + r.titre).toLowerCase().includes(q.toLowerCase()));
  const input = h('input.input', { placeholder: 'Filtrer les exigences…', value: q, style: { maxWidth: '280px' } });
  input.oninput = () => { q = input.value; ctx.rerender(); setTimeout(() => { const i = document.querySelector('.xfilter'); i && (i.focus(), i.setSelectionRange(q.length, q.length)); }, 0); };
  input.classList.add('xfilter');
  let grp = null; const trs = [];
  for (const r of rows) {
    if (r.groupe !== grp) { grp = r.groupe; trs.push(h('tr.grp', h('td', { colSpan: 4 }, h('b', grp)))); }
    const isOpen = open === f.id + r.id;
    trs.push(h('tr', { class: r.controls.length ? 'clk' : '', onclick: () => { if (!r.controls.length) return; open = isOpen ? null : f.id + r.id; ctx.rerender(); } },
      h('td.muted', { style: { whiteSpace: 'nowrap', fontWeight: 650 } }, r.id), h('td', r.titre), h('td', r.controls.length ? bar(r.pct) : h('span.muted', 'Hors questionnaire')), h('td.muted', r.controls.length + ' contrôle(s)')));
    if (isOpen) trs.push(h('tr', h('td'), h('td', { colSpan: 3 }, h('div.stack', { style: { gap: '6px', padding: '6px 0 10px' } }, ...r.controls.map((c) => h('div.row', { style: { gap: '10px' } }, badge(c.statut, STATUS_BADGE[c.statut], true), h('span', c.intitule), h('span.muted', { style: { fontSize: '12px' } }, c.domaine)))))));
  }
  return h('div.card.glass', section(f.nom, `${s.linked} exigence(s) sur ${s.total} reliées à des contrôles ELISA · conformité moyenne ${s.pct === null ? 'non évaluée' : s.pct + ' %'} (contrôles non évalués et non applicables exclus)`, input),
    h('div.tbl-wrap', h('table.tbl', h('thead', h('tr', ['Réf.', 'Exigence', 'Conformité', 'Contrôles liés'].map((x) => h('th', x)))), h('tbody', trs))));
}

function soaView(ctx) {
  const m = metaOf(); const { missing, excluded, rows } = soaIssues();
  const meta = h('div.grid.g3', ...[['version', 'Version de la SoA'], ['perimetre', 'Périmètre du SMSI'], ['approbateur', 'Approbateur (direction)']].map(([k, l]) => { const i = h('input.input', { value: m[k] || '', placeholder: l }); i.onchange = () => setMeta({ [k]: i.value }); return h('div.field', h('label', l), i); }));
  const tr = []; let grp = null;
  for (const r of rows) {
    if (r.groupe !== grp) { grp = r.groupe; tr.push(h('tr.grp', h('td', { colSpan: 5 }, h('b', grp)))); }
    const just = h('input.input', { value: r.just, placeholder: r.app ? 'Justification d’inclusion (facultatif)' : 'Justification de l’exclusion (obligatoire)', style: r.app || r.just.trim() ? {} : { borderColor: '#ff453a' } });
    just.onchange = () => { setSoa(r.id, { just: just.value }); ctx.rerender(); };
    tr.push(h('tr', h('td', { style: { fontWeight: 650, whiteSpace: 'nowrap' } }, 'A.' + r.id), h('td', r.titre, r.suggestExclude && h('div.hint', { style: { color: '#ff9f0a' } }, 'Tous les contrôles liés sont « non applicables » : exclusion à envisager')),
      h('td', toggle(r.app, (v) => { setSoa(r.id, { app: v }); ctx.rerender(); })), h('td', { style: { minWidth: '260px' } }, just), h('td', badge(r.impl, IMPL_BADGE[r.impl], true))));
  }
  return h('div.stack',
    h('div.card.glass', section('Déclaration d’applicabilité (ISO/IEC 27001:2022)', `${rows.length - excluded} mesure(s) applicable(s), ${excluded} exclue(s)${missing.length ? ' dont ' + missing.length + ' sans justification' : ''}. La mise en œuvre est déduite des contrôles ELISA reliés.`,
      h('div.row', btn('Exporter la SoA (PDF)', { kind: 'primary', icon: 'file', onClick: () => exportSoa() }), btn('CSV', { onClick: () => exportSoaCSV() }))), meta),
    h('div.card.glass', h('div.tbl-wrap', h('table.tbl', h('thead', h('tr', ['Réf.', 'Mesure', 'Applicable', 'Justification', 'Mise en œuvre'].map((x) => h('th', x)))), h('tbody', tr)))));
}

export default {
  id: 'xref', title: 'Référentiels', icon: 'layers',
  render(ctx) {
    const tabs = [{ value: 'overview', label: 'Vue d’ensemble' }, ...FW.map((f) => ({ value: f.id, label: f.court })), { value: 'soa', label: 'SoA' }];
    const f = FW.find((x) => x.id === tab);
    return h('div.stack', h('div.toolbar', seg(tabs, tab, (v) => { tab = v; open = null; q = ''; ctx.rerender(); })),
      tab === 'soa' ? soaView(ctx) : f ? fwView(f, ctx) : overview(ctx));
  },
};
