// Export des notes : fichier texte ou document PDF (HTML rendu par le moteur PDF local).
import { esc } from './util.js';
import { localSummary } from './notesum.js';

const SECTIONS = [
  ['key', 'Points clés'], ['actions', 'Actions à mener'], ['decisions', 'Décisions'], ['questions', 'Questions ouvertes'],
  ['deadlines', 'Échéances et dates'], ['meetings', 'Réunions et rendez-vous'], ['attention', 'Points d’attention'],
  ['budget', 'Budget et chiffres'], ['ideas', 'Idées à creuser'], ['done', 'Déjà fait'],
];
const meta = (it) => [it.prio, it.who && '@' + it.who, it.date].filter(Boolean).join(' · ');
const nowFR = () => new Date().toLocaleString('fr-FR');

// Nom de fichier sûr (Windows) : « Notes_<libellé>_<date>.ext »
export function notesFilename(label, ext, d = new Date()) {
  const base = String(label || 'Notes').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'Notes';
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `Notes_${base}_${day}.${ext}`;
}

// clientName(n) : libellé du client d'une note (ou '' pour une note générale)
export function notesText(notes, { title = 'Notes', clientName = () => '', summary = true } = {}) {
  const L = [`ELISA — ${title.toUpperCase()}`, `Export du ${nowFR()} · ${notes.length} note(s)`, ''];
  notes.forEach((n, i) => {
    const c = clientName(n);
    L.push('='.repeat(72), `${i + 1}. ${n.titre || 'Note sans titre'}${n.epingle ? '  [épinglée]' : ''}`,
      [c && `Client : ${c}`, n.creeLe && `Créée le ${n.creeLe}`, n.modifieLe && `Modifiée le ${n.modifieLe}`].filter(Boolean).join(' · '), '-'.repeat(72));
    L.push(String(n.texte || '').replace(/\r\n?/g, '\n').trim() || '(note vide)', '');
  });
  if (summary && notes.some((n) => String(n.texte || '').trim())) {
    const s = localSummary(notes);
    L.push('='.repeat(72), 'CLASSEMENT AUTOMATIQUE', '='.repeat(72));
    SECTIONS.forEach(([k, t]) => {
      if (!s[k] || !s[k].length) return;
      L.push('', `${t} (${s[k].length})`);
      s[k].forEach((it) => { const m = meta(it); L.push(`  - ${it.text}${m ? '  [' + m + ']' : ''}`); });
    });
    L.push('');
  }
  L.push('Document de travail — généré localement par ELISA.');
  return L.join('\r\n');
}

const CSS = `@page{size:A4;margin:16mm 15mm 18mm;@bottom-left{content:"ELISA  |  Notes  |  CONFIDENTIEL";font:8pt "Segoe UI",Arial;color:#6b7893}@bottom-right{content:"Page " counter(page);font:8pt "Segoe UI",Arial;color:#6b7893}}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font:9.6pt/1.55 "Segoe UI",Arial,sans-serif;color:#14203a}
.hd{display:flex;align-items:center;gap:6mm;padding-bottom:5mm;margin-bottom:6mm;border-bottom:2px solid #0a84ff}
.hd img{height:14mm;max-width:50mm;object-fit:contain}.hd h1{font-size:19pt;margin:0;color:#0f2748;letter-spacing:-.4px}.hd small{color:#6b7893;font-size:8.6pt}
.note{border:1px solid #dde6f3;border-radius:3mm;margin:0 0 5mm;break-inside:auto}
.note h2{font-size:12pt;margin:0;padding:3mm 4mm;background:#eef3fb;border-radius:3mm 3mm 0 0;color:#0f2748;break-after:avoid}
.note h2 span{color:#0a84ff;margin-right:2mm}.note .m{font-size:8pt;color:#5a6784;padding:1.6mm 4mm;border-bottom:1px solid #e6ebf4}
.note .b{padding:3mm 4mm;white-space:pre-wrap;word-wrap:break-word;font-family:inherit}
.pin{display:inline-block;font-size:7pt;font-weight:700;color:#fff;background:#ff9f0a;border-radius:9mm;padding:.3mm 2mm;margin-left:2mm;vertical-align:2px}
h3{font-size:13pt;color:#0f2748;margin:8mm 0 3mm;padding-bottom:2mm;border-bottom:2px solid #0a84ff;break-after:avoid}
h4{font-size:10pt;color:#0a6fd6;margin:4mm 0 1.5mm;break-after:avoid}
ul{margin:0 0 2mm;padding-left:6mm}li{margin:.8mm 0}li em{color:#5a6784;font-style:normal;font-size:8.4pt}
.ft{margin-top:8mm;font-size:8pt;color:#6b7893}`;

export function notesHTML(notes, { title = 'Notes', clientName = () => '', summary = true, logo = '' } = {}) {
  const body = notes.map((n, i) => {
    const c = clientName(n);
    const m = [c && `Client : ${esc(c)}`, n.creeLe && `Créée le ${esc(n.creeLe)}`, n.modifieLe && `Modifiée le ${esc(n.modifieLe)}`].filter(Boolean).join(' · ');
    return `<div class="note"><h2><span>${i + 1}.</span>${esc(n.titre || 'Note sans titre')}${n.epingle ? '<i class="pin">ÉPINGLÉE</i>' : ''}</h2>${m ? `<div class="m">${m}</div>` : ''}<div class="b">${esc(String(n.texte || '').replace(/\r\n?/g, '\n').trim() || '(note vide)')}</div></div>`;
  }).join('');
  let sum = '';
  if (summary && notes.some((n) => String(n.texte || '').trim())) {
    const s = localSummary(notes);
    sum = '<h3>Classement automatique</h3>' + SECTIONS.filter(([k]) => s[k] && s[k].length).map(([k, t]) => `<h4>${t} (${s[k].length})</h4><ul>${s[k].map((it) => { const mm = meta(it); return `<li>${esc(it.text)}${mm ? ` <em>— ${esc(mm)}</em>` : ''}</li>`; }).join('')}</ul>`).join('');
  }
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body><div class="hd">${logo ? `<img src="${esc(logo)}" alt="">` : ''}<div><h1>${esc(title)}</h1><small>Export du ${esc(nowFR())} · ${notes.length} note(s)</small></div></div>${body}${sum}<div class="ft">Document de travail — généré localement par ELISA.</div></body></html>`;
}
