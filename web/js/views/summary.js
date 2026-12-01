import { h } from '../util.js';
import { quickReport, linesToText, client } from '../store.js';
import { btn, section } from '../ui.js';
import { ring } from '../charts.js';
import { exportPDF, quickHTML, exportText } from '../reports.js';

export default {
  id: 'summary', title: 'Synthèse', icon: 'file',
  render(ctx) {
    const L = quickReport();
    const body = h('div.prose');
    const intro = L.filter((l) => l.t === 'text' && !l.sub).slice(0, 5);
    let mode = 'intro';
    const intro1 = h('div.stack', { style: { gap: '4px' } });
    L.forEach((l, i) => {
      if (l.t === 'title') return;
      if (l.t === 'h') { body.append(h('h3', l.text)); return; }
      if (l.t === 'dom') { body.append(h('div.dom-row', ring(l.pct, { size: 54 }), h('div', h('b', l.domain), h('p', { style: { margin: '2px 0 0' } }, l.text)))); return; }
      body.append(h('p', { class: l.t === 'warn' ? 'warn' : l.t === 'good' ? 'good' : l.t === 'muted' ? 'hint' : '', style: l.sub ? { marginLeft: '18px', fontSize: '13px' } : {} }, l.text));
    });
    return h('div.stack',
      h('div.card.glass', h('div.row.wrap', h('div.grow', h('h2', 'Revue rapide — synthèse de direction'), h('div.hint', 'Les pourcentages représentent la couverture des contrôles documentés, pas un taux légal de conformité ni une charge de travail.')),
        btn('Actualiser', { icon: 'refresh', onClick: ctx.rerender }), btn('Exporter en texte', { icon: 'file', onClick: () => exportText(linesToText(L), 'Synthese_RSSI_rapide.txt') }), btn('Exporter en PDF', { icon: 'download', kind: 'primary', onClick: () => exportPDF(quickHTML(), 'Synthese_RSSI_rapide.pdf') }))),
      h('div.card.glass', h('div', { style: { fontSize: '17px', fontWeight: 700, marginBottom: '6px' } }, 'Vue consolidée — ' + client().nom), body));
  },
};
