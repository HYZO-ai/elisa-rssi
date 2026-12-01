// Pack d'audit : un seul PDF, en parties, au logo du client.
import { esc, fmtDate, todayISO } from './util.js';
import { S, client, proofsOf, controlsOf, metrics, STATUS_COLOR } from './store.js';
import { reportSections, logoDataURL, isCustomLogo, CSS, doc, pill, exportPDF } from './reports.js';
import { FW, coverage, fwSummary } from './xref.js';
import { soaSection, soaIssues } from './soa.js';
import { verifyChain } from './trail.js';
import { headAnchor } from './views/trail.js';
import { audit } from './store.js';

const t = (rows, head) => `<table class="t"><thead><tr>${head.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;

function xrefSection() {
  const ctl = controlsOf();
  const pc = (p) => (p === null ? '<span class="muted">—</span>' : pill(p + ' %', p >= 80 ? '#30d158' : p >= 50 ? '#ff9f0a' : '#ff453a'));
  let h = '<p class="muted">Correspondance indicative entre les contrôles ELISA et les exigences des référentiels. Conformité = moyenne des contrôles évalués (conforme 100 %, partiel 50 %, non conforme 0 %) ; contrôles non évalués et non applicables exclus.</p>';
  h += t(FW.map((f) => { const s = fwSummary(f.id, ctl); return `<tr><td><b>${esc(f.court)}</b></td><td>${esc(f.nom)}</td><td>${s.linked}/${s.total}</td><td>${pc(s.pct)}</td></tr>`; }), ['Référentiel', 'Intitulé', 'Exigences reliées', 'Conformité']);
  for (const f of FW) {
    h += `<h3 class="g">${esc(f.nom)}</h3>` + t(coverage(f.id, ctl).map((r) => `<tr><td><b>${esc(r.id)}</b></td><td>${esc(r.titre)}</td><td>${r.controls.length || '—'}</td><td>${r.controls.length ? pc(r.pct) : '<span class="muted">Hors questionnaire</span>'}</td></tr>`), ['Réf.', 'Exigence', 'Contrôles', 'Conformité']);
  }
  return h;
}
function docsSection() {
  const cid = client().id; const d = (S.db.docs || []).filter((x) => x.clientId === cid).sort((a, b) => String(a.ref).localeCompare(String(b.ref), 'fr'));
  return d.length ? t(d.map((x) => `<tr><td><b>${esc(x.ref || '—')}</b></td><td>${esc(x.titre)}</td><td>${esc(x.type || '')}</td><td>${esc(x.version)}</td><td>${esc(x.statut)}</td><td>${esc(x.proprietaire || '—')}</td><td>${esc(x.prochaineRevue ? fmtDate(x.prochaineRevue) : '—')}</td></tr>`), ['Réf.', 'Titre', 'Type', 'Version', 'Statut', 'Propriétaire', 'Prochaine revue']) : '<p class="muted">Aucun document au registre.</p>';
}
function trailSection() {
  const a = S.db.audit || []; const v = verifyChain(a); const cid = String(client().id);
  const mine = a.filter((e) => String(e.client) === cid || e.client === '');
  const shown = mine.slice(-1500);
  let h = `<div class="card" style="--c:${v.ok ? '#30d158' : '#ff453a'}"><b>${v.ok ? 'Chaîne d’intégrité vérifiée' : 'CHAÎNE ROMPUE à l’entrée ' + v.brokenAt}</b><div class="m">${a.length} entrée(s) au total, chaînées par SHA-256 (chaque entrée contient l’empreinte de la précédente). ${v.ok ? '' : esc(v.reason)}</div><div class="m">Ancre (n° : empreinte de tête) : <span style="font-family:Consolas,monospace;font-size:7.6pt;word-break:break-all">${esc(headAnchor() || '—')}</span></div><div class="m">Vérification effectuée le ${esc(fmtDate(todayISO()))}.</div></div>`;
  h += `<p class="muted">Entrées relatives à ce client et au système (${shown.length}${mine.length > shown.length ? ' dernières sur ' + mine.length : ''}). Les entrées d’autres clients ne sont pas reproduites : les numéros manquants leur correspondent, la continuité reste vérifiable avec les empreintes.</p>`;
  h += t(shown.map((e) => `<tr><td>${e.n}</td><td style="white-space:nowrap">${esc(new Date(e.ts).toLocaleString('fr-BE'))}</td><td>${esc(e.user)}</td><td>${esc(e.action)}</td><td>${esc(e.detail)}</td><td style="font-family:Consolas,monospace;font-size:7pt">${esc(e.hash.slice(0, 12))}</td></tr>`), ['N°', 'Date', 'Utilisateur', 'Action', 'Détail', 'Empreinte']);
  return h;
}

// Parties du pack : [id, titre, [sections du rapport ou internes]]
export const PARTS = [
  { id: 'synth', titre: 'Synthèse de direction', desc: 'Indicateurs, couverture par domaine, recommandations', secs: ['Synthèse', 'Recommandations proposées — validation RSSI nécessaire', 'Avertissement'] },
  { id: 'scope', titre: 'Périmètre', desc: 'Profil client, cartographie du SI', secs: ['Profil client détaillé', 'Cartographie du SI'] },
  { id: 'conf', titre: 'Conformité', desc: 'Contrôles et preuves, couverture par référentiel', secs: ['Contrôles et preuves', ['Couverture par référentiel', xrefSection]] },
  { id: 'soa', titre: 'Déclaration d’applicabilité (SoA) ISO 27001', desc: 'Mesures de l’Annexe A, exclusions justifiées', secs: [['SoA ISO/IEC 27001:2022', soaSection]] },
  { id: 'risk', titre: 'Risques et plan d’action', desc: 'Registre des risques, actions', secs: ['Registre des risques', 'Plan d’action'] },
  { id: 'proof', titre: 'Preuves et documents', desc: 'Inventaire des preuves, registre documentaire', secs: ['Preuves jointes', ['Registre documentaire', docsSection]] },
  { id: 'trail', titre: 'Traçabilité', desc: 'Suivi des modifications, journal infalsifiable', secs: ['Suivi des modifications d’audit', 'Historique chronologique des changements', ['Journal d’audit infalsifiable', trailSection]] },
];

export async function packHTML(ids) {
  const { c, logo, sections } = await reportSections(); const custom = isCustomLogo(); const m = metrics();
  const by = new Map(sections.map((s) => [s.title, s.html]));
  const parts = PARTS.filter((p) => ids.includes(p.id));
  let n = 0; let body = '';
  parts.forEach((p, i) => {
    body += `<div class="sec"><h1 class="part"><small>Partie ${i + 1}</small>${esc(p.titre)}</h1>`;
    p.secs.forEach((s, j) => {
      const [title, html] = Array.isArray(s) ? [s[0], s[1]()] : [s, by.get(s)];
      if (html == null) return;
      body += `<div class="${j ? 'nxt' : ''}"><h2 class="t"><span>${i + 1}.${j + 1}</span>${esc(title)}</h2>${html}</div>`; n++;
    });
    body += '</div>';
  });
  const toc = `<div class="sec"><h2 class="t">Sommaire</h2><div class="toc">${parts.map((p, i) => `<div><b>${String(i + 1).padStart(2, '0')}</b><span>${esc(p.titre)}<br><small class="muted">${esc(p.desc)}</small></span></div>`).join('')}</div>`
    + `<p class="muted" style="margin-top:8mm">Édité le ${esc(new Date().toLocaleString('fr-BE'))} à partir d’ELISA. Document de travail : les constats et références sont à valider par le RSSI. Les fichiers de preuves ne sont pas inclus (inventaire uniquement).</p></div>`;
  const rows = [['Organisation', c.nom], ['Ville', c.ville], ['Secteur', c.secteur], ['Maturité indicative', m.score + ' / 100'], ['Date', fmtDate(todayISO())]].map(([a, b]) => `<tr><td>${a}</td><td>${esc(b || 'Non renseigné')}</td></tr>`).join('');
  const cover = `<div class="cover">${custom ? `<img class="cl" src="${logo}">` : `<div style="font-size:22pt;font-weight:800;position:relative">${esc(c.nom)}</div>`}<h1>DOSSIER D’AUDIT<br>CYBERSÉCURITÉ</h1><div class="sub">Conformité, risques, preuves et traçabilité</div><table>${rows}</table><div class="foot">CONFIDENTIEL — Document de travail à valider par le RSSI.</div></div>`;
  const css = CSS.replace('content:"ELISA  |  CONFIDENTIEL  |  Document de travail"', `content:"${c.nom.replace(/["\\]/g, '')}  |  CONFIDENTIEL  |  Dossier d’audit"`) + 'h2.t{break-after:avoid}h1.part{break-after:avoid;font-size:22pt;color:#0f2748;margin:0 0 7mm;padding:10mm 0 4mm;border-bottom:3px solid #0a84ff;letter-spacing:-.5px}h1.part small{display:block;font-size:10pt;color:#0a84ff;text-transform:uppercase;letter-spacing:1.2px;margin-bottom:2mm}.nxt{margin-top:9mm}.toc div span{flex:1}';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Dossier d’audit</title><style>${css}</style></head><body>${cover + toc + body}</body></html>`;
}

export async function exportPack(ids) {
  const { missing } = soaIssues();
  audit('export.pack', `Export du pack d’audit (${ids.length} partie(s) : ${ids.join(', ')})`);
  const name = `Dossier_audit_${(client().nom || 'client').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_')}.pdf`;
  await exportPDF(() => packHTML(ids), name);
  return missing.length;
}
