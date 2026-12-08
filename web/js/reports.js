import { esc, fmtDate, saveFile, kb, parseDate, isOverdue, csvCell } from './util.js';
import { api } from './api.js';
import { plainText } from './views/richtext.js';
import { toast } from './ui.js';
import * as st from './store.js';
import { S, CAT, client, metrics, domainStats, statusCounts, controlsOf, risksOf, actionsOf, proofsOf, nodesOf, peopleOf, riskScore, recommendations, quickReport, regulatorySummary, shortRef, ST, STATUSES, STATUS_COLOR, IMPACT_LEVELS, LIKELIHOOD_LEVELS } from './store.js';
import { model, standaloneSVG } from './mapdraw.js';

let logoURL = null, customLogo = false; const clientLogos = new Map();
export const isCustomLogo = () => customLogo;
const blobURL = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
// Logo du client si défini (chiffré, déchiffré à la volée), sinon logo ELISA
export async function logoDataURL() {
  const c = client();
  if (c && c.logo) {
    if (!clientLogos.has(c.logo.file)) { try { clientLogos.set(c.logo.file, await blobURL(await api.getProof(c.logo.file, c.logo.sha256, 'logo'))); } catch { /* logo illisible : repli sur ELISA */ } }
    if (clientLogos.has(c.logo.file)) { customLogo = true; return clientLogos.get(c.logo.file); }
  }
  customLogo = false;
  if (logoURL) return logoURL;
  logoURL = await blobURL(await (await fetch('/assets/logo.png')).blob());
  return logoURL;
}

// ---------- gabarit commun ----------
export const CSS = `
@page{size:A4;margin:17mm 15mm 18mm;@bottom-left{content:"ELISA  |  CONFIDENTIEL  |  Document de travail";font:8pt "Segoe UI",Arial;color:#6b7893}@bottom-right{content:"Page " counter(page);font:8pt "Segoe UI",Arial;color:#6b7893}}
@page:first{margin:0;@bottom-left{content:""}@bottom-right{content:""}}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font:9.4pt/1.5 "Segoe UI",Arial,sans-serif;color:#14203a}
h1,h2,h3{margin:0}
.cover{height:297mm;position:relative;padding:34mm 24mm;background:linear-gradient(160deg,#0d1b34 0%,#12335f 58%,#0a84ff 130%);color:#fff;page-break-after:always;overflow:hidden}
.cover::before{content:"";position:absolute;right:-60mm;top:-40mm;width:170mm;height:170mm;border-radius:50%;background:radial-gradient(circle,rgba(94,92,230,.55),transparent 65%)}
.cover img{height:30mm;position:relative}
.cover img.cl{background:#fff;padding:3mm 5mm;border-radius:3mm;height:24mm;max-width:90mm;object-fit:contain}
.cover h1{font-size:34pt;letter-spacing:-1px;margin-top:34mm;line-height:1.05;position:relative}
.cover .sub{font-size:13pt;opacity:.82;margin-top:5mm;position:relative}
.cover table{margin-top:20mm;border-collapse:collapse;position:relative;min-width:110mm}
.cover td{padding:2.6mm 5mm;background:rgba(255,255,255,.1);border-bottom:1px solid rgba(255,255,255,.14)}
.cover td:first-child{font-size:8.5pt;text-transform:uppercase;letter-spacing:.8px;opacity:.7;width:34mm}
.cover .foot{position:absolute;left:24mm;bottom:20mm;font-size:9pt;opacity:.75}
.sec{page-break-before:always}.sec:first-of-type{page-break-before:auto}
h2.t{font-size:17pt;color:#0f2748;letter-spacing:-.4px;padding-bottom:3mm;margin-bottom:5mm;border-bottom:2px solid #0a84ff}
h2.t span{color:#0a84ff;margin-right:3mm;font-variant-numeric:tabular-nums}
h3.g{font-size:11pt;color:#0a6fd6;margin:6mm 0 3mm;break-after:avoid}
.toc div{display:flex;gap:4mm;padding:2.2mm 0;border-bottom:1px solid #e6ebf4;font-size:11pt}.toc b{color:#0a84ff;width:9mm}
table.t{width:100%;border-collapse:collapse;font-size:8.8pt;margin:2mm 0 4mm}
table.t th{text-align:left;background:#eef3fb;color:#44526f;font-size:7.8pt;text-transform:uppercase;letter-spacing:.5px;padding:2.2mm 2.6mm}
table.t td{padding:2.2mm 2.6mm;border-bottom:1px solid #e6ebf4;vertical-align:top}
table.t tr{break-inside:avoid}
.card{background:#f5f8fd;border:1px solid #dde6f3;border-left:3px solid var(--c,#8e8e93);border-radius:3mm;padding:3mm 4mm;margin-bottom:2.6mm;break-inside:avoid}
.card b{display:block;margin-bottom:1mm}.card .m{color:#5a6784;font-size:8.4pt}
.pill{display:inline-block;padding:.4mm 2.4mm;border-radius:9mm;font-size:7.8pt;font-weight:700;color:#fff;background:var(--c,#8e8e93);white-space:nowrap}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:3mm;margin:3mm 0 5mm}
.kpi{background:#f1f6fd;border-radius:3.5mm;padding:4mm}.kpi small{font-size:7.6pt;text-transform:uppercase;letter-spacing:.7px;color:#5a6784;font-weight:700}.kpi div{font-size:21pt;font-weight:800;margin-top:1mm}
.bar{display:grid;grid-template-columns:48mm 1fr 20mm;gap:3mm;align-items:center;margin:1.6mm 0;font-size:8.8pt}
.bar .tr{height:3mm;border-radius:3mm;background:#e8eef7;overflow:hidden}.bar .tr i{display:block;height:100%;border-radius:3mm;background:linear-gradient(90deg,#0a84ff,#40c8e0)}
.stack{display:flex;height:6mm;border-radius:3mm;overflow:hidden;margin:2mm 0 3mm}
.legend{font-size:8.4pt;color:#44526f;margin-bottom:3mm}.legend span{margin-right:5mm}.legend i{display:inline-block;width:2.6mm;height:2.6mm;border-radius:1mm;margin-right:1.4mm;vertical-align:-.3mm}
.warn{margin-top:6mm;padding:4mm;border-radius:3mm;background:#fff6e5;border:1px solid #f6d99a;color:#7a5200;font-size:8.8pt}
.map{border:1px solid #dde6f3;border-radius:3mm;padding:2mm;margin:2mm 0 4mm;text-align:center}.map svg{max-width:100%;height:auto;max-height:150mm}
p{margin:0 0 2.4mm}.muted{color:#6b7893}
`;
export function doc(title, body) { return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`; }
export const pill = (text, color) => `<span class="pill" style="--c:${color}">${esc(text)}</span>`;
const bar = (label, pct, right) => `<div class="bar"><span>${esc(label)}</span><div class="tr"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div><b style="text-align:right">${esc(right)}</b></div>`;

function cover(title, sub, c, logo) {
  const rows = [['Organisation', c.nom], ['Ville', c.ville], ['Secteur', c.secteur], ['Effectif', c.taille], ['DSI', c.dsi]].map(([a, b]) => `<tr><td>${a}</td><td>${esc(b || 'Non renseigné')}</td></tr>`).join('');
  return `<div class="cover"><img${customLogo ? ' class="cl"' : ''} src="${logo}"><h1>${esc(title)}</h1><div class="sub">${esc(sub)}</div><table>${rows}</table><div class="foot">Édité le ${new Date().toLocaleString('fr-FR')} · CONFIDENTIEL — Document de travail à valider par le RSSI.</div></div>`;
}

// ---------- rapport complet ----------
export async function reportSections() {
  const c = client(), cid = c.id, logo = await logoDataURL();
  const m = metrics(), ds = domainStats(), sc = statusCounts(), ctrls = controlsOf();
  const risks = [...risksOf()].sort((a, b) => riskScore(b) - riskScore(a)), acts = actionsOf(), proofs = proofsOf();
  const byId = new Map(ctrls.map((k) => [k.id, k]));
  const sections = [];
  const S_ = (title, html) => sections.push({ title, html });
  // Profil
  const prof = S.db.profile[cid] || {};
  let ph = `<table class="t"><tbody>${[['Organisation', c.nom], ['Ville', c.ville], ['Secteur', c.secteur], ['Effectif', c.taille], ['DSI', c.dsi], ['NIS2 (déclaré)', c.nis2 ? 'Oui' : 'Non'], ['DORA (déclaré)', c.dora ? 'Oui' : 'Non']].map(([a, b]) => `<tr><td class="muted" style="width:45mm">${a}</td><td><b>${esc(b || 'Non renseigné')}</b></td></tr>`).join('')}</tbody></table>`;
  for (const cat of Object.keys(CAT.PROFILE)) { const rows = CAT.PROFILE[cat].filter((q) => (prof[q] || '').trim()); if (!rows.length) continue; ph += `<h3 class="g">${esc(cat)}</h3><table class="t"><tbody>${rows.map((q) => `<tr><td style="width:80mm">${esc(q)}</td><td><b>${esc(prof[q])}</b></td></tr>`).join('')}</tbody></table>`; }
  ph += '<p class="muted">Applicabilité NIS2 / DORA déclarée par le client ; qualification juridique à confirmer.</p>';
  S_('Profil client détaillé', ph);
  // Cartographie
  const cidR = S.clientId; st.ensureMaps(cidR); const maps = st.mapsOf(cidR);
  let mh = '';
  maps.forEach((mp) => {
    const mm = model(cidR, mp.id); const nodes = mm.nodes; if (!nodes.length && !mm.groups.length) return;
    const sres = standaloneSVG(mm); const ser = sres ? new XMLSerializer().serializeToString(sres.svg).replace(/ width="\d+" height="\d+"/, '') : '';
    const osOf = (n) => n.osVersion || n.osFamily || '';
    const rows = nodes.flatMap((n) => [`<tr><td><b>${esc(n.label)}</b>${st.nodeOutdated(n) ? ' <b style="color:#d70015">⚠ non à jour</b>' : ''}</td><td>${esc(n.kind)}</td><td>${esc(n.vendor || '—')}</td><td>${esc(osOf(n) || '—')}</td><td>${esc(n.zone || '—')}</td><td>${esc(n.exposure || '—')}</td></tr>`,
      ...(st.isHyper(n) ? (n.vms || []).map((vm) => `<tr><td style="padding-left:7mm">↳ ${esc(st.vmRow(n, vm))}${st.vmOutdated(vm) ? ' <b style="color:#d70015">⚠ non à jour</b>' : ''}</td><td>Machine virtuelle</td><td>—</td><td>${esc(vm.os || '—')}</td><td>${esc(n.zone || '—')}</td><td>${esc(n.exposure || '—')}</td></tr>`) : [])]).join('');
    mh += `${maps.length > 1 ? `<h3 class="g">${esc(mp.name)}</h3>` : ''}<div class="map">${ser}</div><h3 class="g">Inventaire des équipements${maps.length > 1 ? ' — ' + esc(mp.name) : ''}</h3><table class="t"><thead><tr><th>Équipement</th><th>Type</th><th>Technologie</th><th>OS</th><th>VLAN</th><th>Exposition</th></tr></thead><tbody>${rows}</tbody></table>`;
  });
  if (!mh) mh = '<p class="muted">Aucun équipement cartographié.</p>';
  S_('Cartographie du SI', mh);
  // Synthèse
  const sumRows = STATUSES.map((s) => ({ s, n: sc[s] }));
  let sh = `<div class="kpis"><div class="kpi"><small>Maturité indicative</small><div>${m.score}/100</div></div><div class="kpi"><small>Couverture évaluée</small><div>${m.coverage} %</div></div><div class="kpi"><small>Risques élevés</small><div>${m.critical}</div></div><div class="kpi"><small>Actions en retard</small><div>${m.overdue}</div></div></div>`;
  sh += `<p>Contrôles : <b>${ctrls.length}</b> · conformes avec preuve : <b>${sc[ST.OK]}</b> · partiels : <b>${sc[ST.PA]}</b> · non conformes : <b>${sc[ST.KO]}</b> · non évalués : <b>${sc[ST.NE]}</b>. Risques documentés : <b>${risks.length}</b> · actions : <b>${acts.length}</b> (terminées : <b>${m.done}</b>).</p>`;
  sh += `<div class="stack">${sumRows.filter((r) => r.n).map((r) => `<div style="flex:${r.n};background:${STATUS_COLOR[r.s]}"></div>`).join('')}</div><div class="legend">${sumRows.map((r) => `<span><i style="background:${STATUS_COLOR[r.s]}"></i>${esc(r.s)} : ${r.n}</span>`).join('')}</div>`;
  sh += '<h3 class="g">Couverture par domaine</h3>' + ds.map((d) => bar(d.domain, d.conformPct, `${d.ok}/${d.applicable} · ${Math.round(d.conformPct)} %`)).join('');
  const reg = regulatorySummary(cid); if (reg.length) sh += '<h3 class="g">Suivi réglementaire — applicabilité déclarée</h3>' + reg.map((l) => `<p${l.sub ? ' style="margin-left:5mm;font-size:8.6pt"' : ''} class="${l.t === 'muted' ? 'muted' : ''}">${esc(l.text)}</p>`).join('');
  S_('Synthèse', sh);
  // Contrôles
  const COL = { [ST.OK]: '#30d158', [ST.PA]: '#ff9f0a', [ST.KO]: '#ff453a', [ST.NE]: '#8e8e93', [ST.NA]: '#5e5ce6' };
  let kh = ''; const groups = {};
  ctrls.forEach((k) => (groups[k.domaine] ||= []).push(k));
  for (const [dom, list] of Object.entries(groups)) {
    kh += `<h3 class="g">${esc(dom)} — ${list.length} contrôle(s)</h3>`;
    kh += list.map((k) => { const np = proofs.filter((p) => p.controlId === k.id).length; return `<div class="card" style="--c:${COL[k.statut]}"><b>${esc(k.intitule)}</b><div class="m">${pill(k.statut, COL[k.statut])} · Réf. ${esc(shortRef(k.ref, k.domaine))}${np ? ` · ${np} preuve(s) jointe(s)` : ''}${k.modifieLe ? ` · Dernière modification : ${esc(k.modifieLe)}` : ''}</div>${k.commentaire ? `<div style="margin-top:1.4mm">${esc(k.commentaire)}</div>` : ''}</div>`; }).join('');
  }
  S_('Contrôles et preuves', kh || '<p class="muted">Aucun contrôle.</p>');
  // Risques
  S_('Registre des risques', risks.length ? `<table class="t"><thead><tr><th>Score</th><th>Scénario</th><th>Impact</th><th>Vrais.</th><th>Propriétaire</th><th>Traitement</th></tr></thead><tbody>${risks.map((r) => { const s = riskScore(r); return `<tr><td>${pill(s + '/25', s >= 15 ? '#ff453a' : s >= 8 ? '#ff9f0a' : '#30d158')}</td><td><b>${esc(r.scenario)}</b></td><td>${IMPACT_LEVELS[r.impact - 1]}</td><td>${LIKELIHOOD_LEVELS[r.vraisemblance - 1]}</td><td>${esc(r.proprietaire || 'Non désigné')}</td><td>${esc(r.traitement || 'Non défini')}</td></tr>`; }).join('')}</tbody></table>` : '<p class="muted">Aucun risque enregistré.</p>');
  // Actions
  const AC = { 'À faire': '#8e8e93', 'En cours': '#0a84ff', 'En retard': '#ff453a', 'Bloquée': '#ff9f0a', 'Terminée': '#30d158' };
  S_('Plan d’action', acts.length ? `<table class="t"><thead><tr><th>Statut</th><th>Priorité</th><th>Action</th><th>Pilote</th><th>Échéance</th><th>Réf.</th></tr></thead><tbody>${acts.map((a) => `<tr><td>${pill(a.statut, AC[a.statut] || '#8e8e93')}</td><td>${esc(a.priorite)}</td><td><b>${esc(a.action)}</b>${plainText(a.description) ? `<div class="muted" style="font-size:8pt;white-space:pre-line;margin-top:1mm">${esc(plainText(a.description).slice(0, 700))}</div>` : ''}</td><td>${esc(a.responsable || 'Non désigné')}</td><td>${esc(a.echeance ? fmtDate(a.echeance) : 'Non fixée')}</td><td>${esc(a.reference || '—')}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Aucune action.</p>');
  // Preuves
  S_('Preuves jointes', proofs.length ? `<p class="muted">Fichiers chiffrés, non inclus dans l’export.</p><table class="t"><thead><tr><th>Document</th><th>Contrôle</th><th>Catégorie</th><th>Version</th><th>Statut</th><th>Ajouté le</th></tr></thead><tbody>${proofs.map((p) => `<tr><td><b>${esc(p.nom)}</b><br><span class="muted">${kb(p.taille)}</span></td><td>${esc((byId.get(p.controlId) || {}).intitule || '—')}</td><td>${esc(p.categorie)}</td><td>${esc(p.version)}</td><td>${esc(p.statut)}</td><td>${esc(p.ajouteLe)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Aucune preuve jointe.</p>');
  // Recos
  const recs = recommendations(cid); const rg = {}; recs.forEach((r) => (rg[r.dom] ||= []).push(r));
  S_('Recommandations proposées — validation RSSI nécessaire', Object.entries(rg).map(([d, l]) => `<h3 class="g">${esc(d)} — ${l.length}</h3>` + l.map((r) => `<div class="card" style="--c:#0a84ff"><b>${esc(r.title)}</b><div>${esc(r.advice)}</div><div class="m">Références : ${esc(r.ref)}</div></div>`).join('')).join('') || '<p class="muted">Aucune recommandation disponible.</p>');
  S_('Avertissement', '<div class="warn"><b>Document de travail.</b> Les références et constats doivent être vérifiés par le RSSI. Les résultats ne constituent ni une certification, ni une attestation de conformité réglementaire. Applicabilité NIS2/DORA déclarée par le client, qualification juridique à confirmer.</div>');
  // Suivi / historique
  const withC = ctrls.filter((k) => k.commentaire || k.modifieLe);
  S_('Suivi des modifications d’audit', withC.length ? `<table class="t"><thead><tr><th>Contrôle</th><th>Dernière modification</th><th>Commentaire</th></tr></thead><tbody>${withC.map((k) => `<tr><td><b>${esc(k.intitule)}</b></td><td style="white-space:nowrap">${esc(k.modifieLe || '—')}</td><td>${esc(k.commentaire || 'Aucun')}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Aucune modification.</p>');
  const hist = S.db.history.filter((x) => x.clientId === cid).sort((a, b) => a.id - b.id);
  S_('Historique chronologique des changements', (hist.length ? `<table class="t"><thead><tr><th>Date</th><th>Contrôle</th><th>Champ</th><th>Avant</th><th>Après</th></tr></thead><tbody>${hist.map((x) => `<tr><td style="white-space:nowrap">${esc(x.at)}</td><td>${esc((byId.get(x.controlId) || {}).intitule || '—')}</td><td>${esc(x.champ)}</td><td>${esc(x.old || '(vide)')}</td><td>${esc(x.new || '(vide)')}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Aucun changement historisé.</p>') + '<p class="muted">L’historique est conservé dans la base chiffrée ; ce n’est pas une piste d’audit infalsifiable.</p>');
  return { c, logo, sections };
}
export async function fullReportHTML() {
  const { c, logo, sections } = await reportSections();
  const toc = `<div class="sec"><h2 class="t">Sommaire</h2><div class="toc">${sections.map((s, i) => `<div><b>${String(i + 1).padStart(2, '0')}</b>${esc(s.title)}</div>`).join('')}</div></div>`;
  return doc('ELISA | Rapport SSI', cover('RAPPORT DE PILOTAGE SSI', 'Diagnostic, conformité, risques et plan de progrès', c, logo) + toc + sections.map((s, i) => `<div class="sec"><h2 class="t"><span>${String(i + 1).padStart(2, '0')}</span>${esc(s.title)}</h2>${s.html}</div>`).join(''));
}

// ---------- recommandations ----------
export function recsHTML() {
  return async () => {
    const c = client(), logo = await logoDataURL(); const recs = recommendations(); const g = {}; recs.forEach((r) => (g[r.dom] ||= []).push(r));
    const body = Object.entries(g).map(([d, l]) => `<h3 class="g">${esc(d)} — ${l.length} recommandation(s)</h3>` + l.map((r) => `<div class="card" style="--c:#0a84ff"><b>${esc(r.title)}</b><div>${esc(r.advice)}</div><div class="m">Références : ${esc(r.ref)}</div></div>`).join('')).join('');
    return doc('Recommandations SSI', cover('RECOMMANDATIONS SSI', 'Document de travail — validation requise', c, logo) + `<div class="sec"><h2 class="t">Recommandations</h2>${body || '<p class="muted">Aucune recommandation disponible.</p>'}</div>`);
  };
}
export function quickHTML() {
  return async () => {
    const c = client(), logo = await logoDataURL(); const L = quickReport();
    const body = L.filter((l) => l.t !== 'title').map((l) => l.t === 'h' ? `<h3 class="g">${esc(l.text)}</h3>` : `<p${l.sub ? ' style="margin-left:5mm;font-size:8.6pt"' : ''} class="${l.t === 'muted' ? 'muted' : ''}" ${l.t === 'warn' ? 'style="color:#c0392b;font-weight:600"' : ''}>${esc(l.text)}</p>`).join('');
    return doc('Synthèse rapide', cover('REVUE RAPIDE', 'Synthèse de direction', c, logo) + `<div class="sec"><h2 class="t">Synthèse — ${esc(c.nom)}</h2>${body}</div>`);
  };
}
// ---------- synthèse comité (1 page) ----------
export function committeeHTML() {
  return async () => {
    const c = client(), logo = await logoDataURL(), m = metrics(), ds = domainStats();
    const notes = []; if (m.critical) notes.push(`${m.critical} risque(s) élevé(s) à examiner en priorité`); if (m.overdue) notes.push(`${m.overdue} action(s) en retard à réaffecter ou replanifier`); if (m.coverage < 100) notes.push(`${m.applicable.length - m.assessed.length} contrôle(s) restant à évaluer`); if (!notes.length) notes.push('Maintenir les contrôles et revoir les preuves périodiquement');
    const css = `@page{size:A4;margin:0}body{margin:0}.hd{background:linear-gradient(135deg,#0d1b34,#12335f);color:#fff;padding:14mm 16mm;display:flex;align-items:center;gap:8mm}.hd img{height:20mm}.hd h1{font-size:20pt}.hd small{opacity:.75;letter-spacing:1px}.bd{padding:10mm 16mm}.co{display:flex;justify-content:space-between;font-weight:700;font-size:13pt;margin-bottom:6mm}.co span{font-weight:500;font-size:9pt;color:#6b7893}h3{font-size:12pt;margin:8mm 0 3mm}.ft{position:absolute;bottom:12mm;left:16mm;right:16mm;font-size:8pt;color:#6b7893;border-top:1px solid #dde6f3;padding-top:3mm;display:flex;justify-content:space-between}li{margin:2mm 0}`;
    return doc('Synthèse comité', `<style>${css}</style><div class="hd"><img src="${logo}"><div><h1>REVUE CYBERSÉCURITÉ</h1><small>SYNTHÈSE COMITÉ · ELISA</small></div></div><div class="bd"><div class="co">${esc(c.nom)}<span>${new Date().toLocaleString('fr-FR')}</span></div><div class="kpis"><div class="kpi"><small>Maturité</small><div style="color:#0a84ff">${m.score}/100</div></div><div class="kpi"><small>Couverture</small><div style="color:#0a84ff">${m.coverage} %</div></div><div class="kpi"><small>Risques élevés</small><div style="color:#ff453a">${m.critical}</div></div><div class="kpi"><small>Actions en retard</small><div style="color:#ff453a">${m.overdue}</div></div></div><h3>MAÎTRISE PAR DOMAINE</h3>${ds.filter((d) => d.applicable).map((d) => bar(d.domain, d.maturity * 100, Math.round(d.maturity * 100) + ' %')).join('')}<h3>POINTS À ARBITRER CETTE SEMAINE</h3><ul>${notes.slice(0, 3).map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div><div class="ft"><span>CONFIDENTIEL — Données déclaratives. Score indicatif, non certification ni preuve de conformité.</span><span>ELISA · 1/1</span></div>`);
  };
}

// ---------- export / texte / CSV ----------
export async function exportPDF(htmlOrFn, filename) {
  const t = toast; t('Génération du PDF…', 'info', 1800);
  try {
    const html = typeof htmlOrFn === 'function' ? await htmlOrFn() : await htmlOrFn;
    let blob;
    try { blob = await api.pdf(html); } catch (e) {
      if (e.status === 501) { const w = window.open('', '_blank'); if (w) { w.document.write(html); w.document.close(); setTimeout(() => w.print(), 600); toast('Moteur PDF indisponible : boîte d’impression ouverte', 'info', 5000); return; } }
      throw e;
    }
    const n = await saveFile(blob, filename, [{ description: 'Document PDF', accept: { 'application/pdf': ['.pdf'] } }]);
    if (n) toast('PDF créé : ' + n);
  } catch (e) { toast(e.message || 'Échec de la génération du PDF', 'err', 6000); }
}
export async function exportText(text, filename) {
  const n = await saveFile(new Blob([text], { type: 'text/plain;charset=utf-8' }), filename, [{ description: 'Texte', accept: { 'text/plain': ['.txt'] } }]);
  if (n) toast('Export réalisé');
}
export function fullReportText() {
  const c = client(), cid = c.id, m = metrics(), sc = statusCounts(), ctrls = controlsOf();
  const L = ['ELISA — RAPPORT DE PILOTAGE SSI', `Organisation : ${c.nom}`, `Ville : ${c.ville || 'Non renseignée'} | DSI : ${c.dsi || 'Non renseigné'}`, `Secteur : ${c.secteur || 'Non renseigné'}  |  Effectif : ${c.taille || 'Non renseigné'}`, `Date : ${fmtDate(new Date().toISOString())}`, '', 'SYNTHESE'];
  L.push(`Contrôles : ${ctrls.length}  |  Conforme avec preuve : ${sc[ST.OK]}  |  Partiels : ${sc[ST.PA]}  |  Non conformes : ${sc[ST.KO]}  |  Non évalués : ${sc[ST.NE]}`, `Risques documentés : ${m.risks}  |  Actions : ${m.actions}  |  Actions terminées : ${m.done}`, '', 'CONTROLES ET PREUVES');
  ctrls.forEach((k) => L.push(`[${k.statut}] ${k.domaine} - ${k.intitule}`, `Réf. ${k.ref}${k.commentaire ? ' | Commentaire : ' + k.commentaire : ''}${k.modifieLe ? ' | Modifié : ' + k.modifieLe : ''}`));
  L.push('', 'HISTORIQUE CHRONOLOGIQUE DES CHANGEMENTS');
  const by = new Map(ctrls.map((k) => [k.id, k.intitule]));
  S.db.history.filter((x) => x.clientId === cid).forEach((x) => L.push(`${x.at} | ${by.get(x.controlId) || ''} | ${x.champ}`, `Avant : ${x.old || '(vide)'} | Après : ${x.new || '(vide)'}`));
  L.push('', 'PROFIL CLIENT DÉTAILLÉ'); Object.entries(S.db.profile[cid] || {}).forEach(([q, a]) => a && L.push(`${q} : ${a}`));
  L.push('', 'REGISTRE DES RISQUES'); [...risksOf()].sort((a, b) => riskScore(b) - riskScore(a)).forEach((r) => L.push(`Score ${riskScore(r)}/25 | ${r.scenario}`, `Propriétaire : ${r.proprietaire || 'Non désigné'} | Traitement : ${r.traitement || 'Non défini'}`));
  L.push('', 'PLAN D ACTION'); actionsOf().forEach((a) => L.push(`[${a.statut}] [${a.priorite}] ${a.action}`, `Pilote : ${a.responsable || 'Non désigné'} | Échéance : ${a.echeance ? fmtDate(a.echeance) : 'Non fixée'} | Réf. : ${a.reference || 'Non précisée'}`));
  const reg = regulatorySummary(cid); if (reg.length) { L.push('', 'SUIVI REGLEMENTAIRE — APPLICABILITE DECLAREE'); reg.forEach((l) => L.push((l.sub ? '  ' : '') + l.text)); }
  L.push('', 'CARTOGRAPHIE - INVENTAIRE DES ÉQUIPEMENTS'); nodesOf().forEach((n) => L.push(`${n.label} | ${n.kind} | ${n.vendor} | Zone ${n.zone} | Exposition ${n.exposure}`));
  L.push('', 'RECOMMANDATIONS PROPOSEES - VALIDATION RSSI NECESSAIRE'); recommendations().forEach((r) => L.push(`${r.dom} : ${r.title}`, r.advice, 'Réf. : ' + r.ref));
  L.push('', 'AVERTISSEMENT', 'Document de travail. Les références et constats doivent être vérifiés par le RSSI.', 'Les résultats ne constituent pas une certification ni une attestation de conformité réglementaire.');
  return L.join('\n');
}
export async function exportCSV() {
  const q = csvCell;
  const rows = [['Action', 'Description', 'Priorité', 'Responsable', 'Échéance', 'Statut', 'Référence'], ...actionsOf().map((a) => [a.action, plainText(a.description), a.priorite, a.responsable, a.echeance ? fmtDate(a.echeance) : '', a.statut, a.reference])];
  const n = await saveFile(new Blob(['﻿' + rows.map((r) => r.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'Plan_actions.csv', [{ description: 'CSV', accept: { 'text/csv': ['.csv'] } }]);
  if (n) toast('Export CSV réalisé');
}
