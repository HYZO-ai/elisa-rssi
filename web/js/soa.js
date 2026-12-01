// Déclaration d’applicabilité (SoA) ISO/IEC 27001:2022 : données, vérifications et rendu PDF.
import { esc, todayISO, fmtDate, saveFile, csvCell } from './util.js';
import { S, client, proofsOf, commit, audit } from './store.js';
import { coverage, implStatus } from './xref.js';
import { exportPDF, logoDataURL, isCustomLogo } from './reports.js';
import { toast, confirmBox } from './ui.js';

export const soaOf = (cid = S.clientId) => ((S.db.soa || (S.db.soa = {}))[cid] || (S.db.soa[cid] = {}));
export const metaOf = () => { const o = soaOf(); return o._meta || (o._meta = { version: '1.0', perimetre: '', approbateur: '' }); };
export function setSoa(id, patch) { const o = soaOf(); o[id] = { app: true, just: '', ...(o[id] || {}), ...patch }; commit(); }
export function setMeta(patch) { Object.assign(metaOf(), patch); commit(); }

// Lignes de la SoA : une par mesure de l’Annexe A, avec décision, justification et statut de mise en œuvre déduit des contrôles liés
export function soaRows() {
  const o = soaOf(); const proofs = proofsOf();
  return coverage('iso').map((r) => {
    const s = o[r.id] || {}; const app = s.app !== false;
    const allNA = r.controls.length > 0 && r.controls.every((c) => c.statut === 'Non applicable (justifié)');
    const np = proofs.filter((p) => r.controls.some((c) => c.id === p.controlId)).length;
    return { ...r, app, just: s.just || '', suggestExclude: allNA && app, impl: app ? implStatus(r) : 'Exclue', nproofs: np };
  });
}
export const soaIssues = () => { const rows = soaRows(); return { missing: rows.filter((r) => !r.app && !r.just.trim()), excluded: rows.filter((r) => !r.app).length, rows }; };
const DEFAULT_INC = 'Retenue : mesure nécessaire au traitement des risques et au respect des exigences applicables.';

export function soaCSV() {
  const q = csvCell;
  const rows = soaRows();
  return '﻿' + ['Mesure;Intitulé;Applicable;Justification;Mise en œuvre;Contrôles ELISA liés;Preuves', ...rows.map((r) => [r.id, r.titre, r.app ? 'Oui' : 'Non', r.just || (r.app ? DEFAULT_INC : ''), r.impl, r.controls.length, r.nproofs].map(q).join(';'))].join('\r\n');
}
export async function exportSoaCSV() { const n = await saveFile(new Blob([soaCSV()], { type: 'text/csv;charset=utf-8' }), `SoA_${(client().nom || 'client').replace(/[^A-Za-z0-9]+/g, '_')}.csv`); if (n) toast('SoA exportée (CSV)'); }

const CSS = `@page{size:A4 landscape;margin:14mm 12mm 16mm;@bottom-left{content:"SoA ISO/IEC 27001:2022 — CONFIDENTIEL";font:8pt "Segoe UI",Arial;color:#6b7893}@bottom-right{content:"Page " counter(page) " / " counter(pages);font:8pt "Segoe UI",Arial;color:#6b7893}}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;font:9pt/1.45 "Segoe UI",Arial,sans-serif;color:#14203a}
.hd{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0a84ff;padding-bottom:4mm;margin-bottom:5mm}.hd img{max-height:14mm;max-width:50mm;object-fit:contain}.hd small{color:#6b7893;text-align:right;font-size:8.5pt}
h1{font-size:20pt;margin:0 0 1mm;color:#0f2748;letter-spacing:-.4px}.sub{color:#5a6784;margin-bottom:4mm}
table.meta{border-collapse:collapse;width:100%;margin:2mm 0 4mm}table.meta td{padding:1.6mm 3mm;border:1px solid #cfd8e8}table.meta td:nth-child(odd){background:#eef3fb;font-weight:700;color:#44526f;width:16%}
.kpis{display:flex;gap:3mm;margin:3mm 0 5mm}.kpi{flex:1;background:#f1f6fd;border-radius:3mm;padding:3mm 4mm}.kpi small{font-size:7.4pt;text-transform:uppercase;letter-spacing:.6px;color:#5a6784;font-weight:700}.kpi div{font-size:18pt;font-weight:800}
h2{font-size:11.5pt;color:#0a6fd6;margin:5mm 0 2mm;break-after:avoid}
table.t{width:100%;border-collapse:collapse;font-size:8.2pt}table.t th{background:#e3ecf8;color:#44526f;text-align:left;font-size:7.4pt;text-transform:uppercase;letter-spacing:.4px;padding:2mm}table.t td{padding:1.8mm 2mm;border-bottom:1px solid #dde6f3;vertical-align:top}table.t tr{break-inside:avoid}
.id{font-weight:700;white-space:nowrap}.no{background:#fff3f1}.pill{display:inline-block;padding:.3mm 2mm;border-radius:6mm;font-size:7.4pt;font-weight:700;color:#fff;white-space:nowrap}
.sign{margin-top:8mm;break-inside:avoid}.sign table{border-collapse:collapse;width:60%}.sign td,.sign th{border:1px solid #cfd8e8;padding:3mm;text-align:left;font-size:8.6pt}
.note{margin-top:5mm;font-size:8pt;color:#6b7893}`;
const COL = { 'Mis en œuvre': '#30d158', 'Partiellement mis en œuvre': '#ff9f0a', 'Non mis en œuvre': '#ff453a', 'Non évalué': '#8e8e93', 'Hors questionnaire': '#8e8e93', 'Non applicable': '#5e5ce6', 'Exclue': '#5e5ce6' };
export async function soaHTML() {
  const c = client(); const logo = await logoDataURL(); const custom = isCustomLogo(); const m = metaOf(); const rows = soaRows();
  const app = rows.filter((r) => r.app), exc = rows.filter((r) => !r.app); const done = app.filter((r) => r.impl === 'Mis en œuvre').length, part = app.filter((r) => r.impl === 'Partiellement mis en œuvre').length;
  let body = ''; let grp = '';
  for (const r of rows) {
    if (r.groupe !== grp) { if (grp) body += '</tbody></table>'; grp = r.groupe; body += `<h2>${esc(grp)}</h2><table class="t"><thead><tr><th style="width:9mm">Réf.</th><th style="width:62mm">Mesure</th><th style="width:20mm">Applicable</th><th>Justification</th><th style="width:34mm">Mise en œuvre</th><th style="width:34mm">Références ELISA</th></tr></thead><tbody>`; }
    body += `<tr class="${r.app ? '' : 'no'}"><td class="id">A.${esc(r.id)}</td><td>${esc(r.titre)}</td><td><b>${r.app ? 'Oui' : 'Non'}</b></td><td>${esc(r.just || (r.app ? DEFAULT_INC : '— justification à renseigner —'))}</td><td><span class="pill" style="background:${COL[r.impl] || '#8e8e93'}">${esc(r.impl)}</span></td><td>${r.controls.length ? `${r.controls.length} contrôle(s)${r.nproofs ? ' · ' + r.nproofs + ' preuve(s)' : ''}` : '—'}</td></tr>`;
  }
  body += '</tbody></table>';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>SoA ISO 27001</title><style>${CSS}</style></head><body>
<div class="hd">${custom ? `<img src="${logo}">` : `<b style="font-size:15pt;color:#0f2748">${esc(c.nom)}</b>`}<small>${esc(c.nom)}<br>Version ${esc(m.version)} — ${esc(fmtDate(todayISO()))}</small></div>
<h1>Déclaration d’applicabilité (SoA)</h1><div class="sub">ISO/IEC 27001:2022 — Annexe A (93 mesures)</div>
<table class="meta"><tr><td>Organisation</td><td>${esc(c.nom)}</td><td>Périmètre du SMSI</td><td>${esc(m.perimetre || 'À renseigner')}</td></tr><tr><td>Version</td><td>${esc(m.version)}</td><td>Approbateur</td><td>${esc(m.approbateur || 'À renseigner')}</td></tr></table>
<div class="kpis"><div class="kpi"><small>Mesures applicables</small><div>${app.length}</div></div><div class="kpi"><small>Mesures exclues</small><div>${exc.length}</div></div><div class="kpi"><small>Mises en œuvre</small><div>${done}</div></div><div class="kpi"><small>Partiellement</small><div>${part}</div></div></div>
${exc.length ? `<h2>Mesures exclues et justification</h2><table class="t"><thead><tr><th style="width:12mm">Réf.</th><th style="width:80mm">Mesure</th><th>Justification de l’exclusion</th></tr></thead><tbody>${exc.map((r) => `<tr class="no"><td class="id">A.${esc(r.id)}</td><td>${esc(r.titre)}</td><td>${esc(r.just || '— justification à renseigner —')}</td></tr>`).join('')}</tbody></table>` : '<p class="sub">Aucune mesure de l’Annexe A n’est exclue.</p>'}
${body}
<div class="sign"><h2>Approbation</h2><table><tr><th>Rôle</th><th>Nom</th><th>Date</th><th>Signature</th></tr><tr><td>RSSI</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr><tr><td>Direction</td><td>${esc(m.approbateur)}&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr></table></div>
<p class="note">La mise en œuvre est déduite de l’état des contrôles ELISA liés à chaque mesure (correspondance indicative). Une mesure « Hors questionnaire » n’est couverte par aucun contrôle ELISA : son état doit être évalué séparément.</p></body></html>`;
}
export async function exportSoa() {
  const { missing, excluded } = soaIssues();
  if (missing.length && !(await confirmBox({ title: 'Exclusions sans justification', text: `${missing.length} mesure(s) exclue(s) sur ${excluded} n’ont pas de justification (${missing.slice(0, 6).map((r) => 'A.' + r.id).join(', ')}${missing.length > 6 ? '…' : ''}). Une SoA doit justifier chaque exclusion. Exporter quand même ?`, ok: 'Exporter quand même' }))) return false;
  audit('export.soa', `Export de la SoA ISO 27001 (${excluded} exclusion(s), ${missing.length} sans justification)`);
  await exportPDF(soaHTML, `SoA_ISO27001_${(client().nom || 'client').replace(/[^A-Za-z0-9]+/g, '_')}.pdf`);
  return true;
}

// Version « section » de la SoA, au gabarit du rapport (utilisée par le pack d'audit)
export function soaSection() {
  const m = metaOf(); const rows = soaRows();
  const app = rows.filter((r) => r.app), exc = rows.filter((r) => !r.app);
  const done = app.filter((r) => r.impl === 'Mis en œuvre').length, part = app.filter((r) => r.impl === 'Partiellement mis en œuvre').length;
  const pl = (t) => `<span class="pill" style="--c:${COL[t] || '#8e8e93'}">${esc(t)}</span>`;
  let h = `<table class="t"><tbody><tr><td><b>Version</b></td><td>${esc(m.version)}</td><td><b>Périmètre du SMSI</b></td><td>${esc(m.perimetre || 'À renseigner')}</td></tr><tr><td><b>Approbateur</b></td><td>${esc(m.approbateur || 'À renseigner')}</td><td><b>Date</b></td><td>${esc(fmtDate(todayISO()))}</td></tr></tbody></table>`;
  h += `<div class="kpis"><div class="kpi"><small>Applicables</small><div>${app.length}</div></div><div class="kpi"><small>Exclues</small><div>${exc.length}</div></div><div class="kpi"><small>Mises en œuvre</small><div>${done}</div></div><div class="kpi"><small>Partiellement</small><div>${part}</div></div></div>`;
  h += exc.length ? `<h3 class="g">Mesures exclues et justification</h3><table class="t"><thead><tr><th>Réf.</th><th>Mesure</th><th>Justification</th></tr></thead><tbody>${exc.map((r) => `<tr><td><b>A.${esc(r.id)}</b></td><td>${esc(r.titre)}</td><td>${esc(r.just || '— justification à renseigner —')}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Aucune mesure exclue.</p>';
  let grp = '';
  for (const r of rows) {
    if (r.groupe !== grp) { if (grp) h += '</tbody></table>'; grp = r.groupe; h += `<h3 class="g">${esc(grp)}</h3><table class="t"><thead><tr><th>Réf.</th><th>Mesure</th><th>Appl.</th><th>Justification</th><th>Mise en œuvre</th></tr></thead><tbody>`; }
    h += `<tr><td><b>A.${esc(r.id)}</b></td><td>${esc(r.titre)}</td><td>${r.app ? 'Oui' : 'Non'}</td><td>${esc(r.just || (r.app ? 'Retenue.' : '—'))}</td><td>${pl(r.impl)}</td></tr>`;
  }
  return h + '</tbody></table><p class="muted">Mise en œuvre déduite de l’état des contrôles ELISA liés (correspondance indicative).</p>';
}
