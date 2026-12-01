// Registre documentaire : éditeur type Word (politiques, procédures…) + espace de fichiers « Autres documents ».
// Tout est chiffré : le contenu des documents vit dans la base chiffrée, les images et fichiers sont des blobs AES-256-GCM.
import { h, esc, debounce, pad, todayISO, fmtDate, isOverdue, parseDate, kb, pickFiles, saveFile } from '../util.js';
import { api } from '../api.js';
import { S, nid, commit, flush, client, controlsOf } from '../store.js';
import { toast, modal, menu, confirmBox, formModal, Select, seg, badge, ibtn, btn, empty, section } from '../ui.js';
import { icon } from '../icons.js';
import { createEditor, sanitizeDoc, buildToc, docViewer } from './wordproc.js';
import { buildDocx } from '../docx.js';
import { THEMES, CATS, generate } from '../docgen.js';
import { exportPDF, logoDataURL } from '../reports.js';

const TYPES = ['Politique', 'Procédure', 'Charte', 'Standard', 'Instruction', 'Plan', 'Autre'];
const PREFIX = { Politique: 'POL', Procédure: 'PRO', Charte: 'CHA', Standard: 'STD', Instruction: 'INS', Plan: 'PLA', Autre: 'DOC' };
const STATUTS = ['Brouillon', 'En relecture', 'Approuvé', 'Obsolète'];
const SB = { 'Brouillon': 'b-gray', 'En relecture': 'b-amber', 'Approuvé': 'b-green', 'Obsolète': 'b-red' };
const CLASSES = ['Public', 'Interne', 'Confidentiel', 'Secret'];
const LIMIT = 20 * 1024 * 1024;
const FILE_RE = /data-file="([a-f0-9]{32}\.elp)"/g;

let navAt = 0, tab = 'pol', openId = null, folder = null, q = '', fType = 'Tous', fStatut = 'Tous', fq = '';

const docsOf = () => S.db.docs.filter((d) => d.clientId === S.clientId);
const filesIn = (html) => [...String(html || '').matchAll(FILE_RE)].map((m) => m[1]);
const docFiles = (d) => new Set([...filesIn(d.html), ...(d.versions || []).flatMap((v) => filesIn(v.html))]);
function usedFiles(except) { const s = new Set(); S.db.docs.forEach((d) => { if (d !== except) docFiles(d).forEach((f) => s.add(f)); }); return s; }
async function purgeFiles(cands, except) { const used = usedFiles(except); await Promise.all([...cands].filter((f) => !used.has(f)).map((f) => api.delProof(f).catch(() => {}))); }
const nextRef = (type) => { const p = PREFIX[type] || 'DOC'; const n = Math.max(0, ...docsOf().filter((d) => (d.ref || '').startsWith(p + '-')).map((d) => parseInt(d.ref.slice(p.length + 1), 10) || 0)) + 1; return `${p}-${String(n).padStart(3, '0')}`; };
const plusYear = (iso) => { const d = parseDate(iso) || new Date(); d.setFullYear(d.getFullYear() + 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const bump = (v) => { const m = /^(\d+)\.(\d+)$/.exec(v || ''); return m ? `${m[1]}.${+m[2] + 1}` : (v ? v + '.1' : '1.0'); };
const safeName = (s) => String(s || 'document').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120);

export function newDoc(o) {
  const d = { id: nid('doc'), clientId: S.clientId, type: 'Politique', ref: '', titre: 'Nouveau document', version: '0.1', statut: 'Brouillon', proprietaire: '', approbateur: '', dateApprobation: '', prochaineRevue: '', classification: 'Interne', html: '', creeLe: todayISO(), modifieLe: todayISO(), theme: '', versions: [], ...o };
  if (!d.ref) d.ref = nextRef(d.type);
  S.db.docs.push(d); return d;
}
async function deleteDoc(d) {
  if (!(await confirmBox({ title: 'Supprimer le document', text: `Supprimer « ${d.titre} » et son historique de versions ? Les images associées seront effacées.`, danger: true, ok: 'Supprimer' }))) return false;
  const f = docFiles(d); S.db.docs = S.db.docs.filter((x) => x !== d); commit(); await purgeFiles(f); return true;
}

export default {
  id: 'docs', title: 'Registre documentaire', icon: 'folder', sub: 'Politiques, procédures et documents chiffrés',
  render(ctx) {
    if (openId) { const d = S.db.docs.find((x) => x.id === openId && x.clientId === S.clientId); if (d) return editorPage(ctx, d); openId = null; }
    const top = seg([{ value: 'pol', label: 'Politique et procédure' }, { value: 'oth', label: 'Autres documents' }], tab, (v) => { tab = v; ctx.rerender(); });
    const secure = h('span.badge.plain.b-green', { title: 'Contenu des documents et fichiers chiffrés (AES-256-GCM), clé protégée par Windows DPAPI', html: icon('shieldx') }, h('span', 'Chiffré'));
    const body = tab === 'pol' ? policyList(ctx) : filesPanel(ctx);
    return h('div.stack', h('div.row', top, h('div.grow'), secure), body);
  },
};

// ---------- liste des politiques / procédures ----------
function policyList(ctx) {
  const all = docsOf();
  const over = all.filter((d) => d.statut !== 'Obsolète' && d.prochaineRevue && isOverdue(d.prochaineRevue)).length;
  const k = (label, v, color, note) => h('div.card.glass.kpi', { style: { '--kc': color } }, h('div.lbl', label), h('div.val', String(v)), h('div.note', note));
  const rows = all.filter((d) => (fType === 'Tous' || d.type === fType) && (fStatut === 'Tous' || d.statut === fStatut) && (!q || (d.titre + ' ' + d.ref + ' ' + d.proprietaire).toLowerCase().includes(q.toLowerCase()))).sort((a, b) => a.ref.localeCompare(b.ref, 'fr', { numeric: true }));
  const open = (d) => { openId = d.id; ctx.rerender(); };
  const create = async () => {
    const o = await formModal({ title: 'Nouveau document', fields: [{ key: 'titre', label: 'Titre', placeholder: 'Ex. Politique de gestion des accès', full: true }, { key: 'type', label: 'Type', type: 'select', options: TYPES, value: 'Politique' }, { key: 'proprietaire', label: 'Propriétaire', value: (client() || {}).dsi || '' }], submit: 'Créer', validate: (v) => (v.titre ? null : 'Le titre est requis') });
    if (!o) return; const d = newDoc({ titre: o.titre, type: o.type, proprietaire: o.proprietaire }); commit(); open(d);
  };
  const row = (d) => {
    const late = d.statut !== 'Obsolète' && d.prochaineRevue && isOverdue(d.prochaineRevue);
    return h('tr', { class: 'clickable', style: { cursor: 'pointer' }, onclick: () => open(d), oncontextmenu: (e) => { e.preventDefault(); menu([{ label: 'Ouvrir', icon: 'edit', onClick: () => open(d) }, { label: 'Dupliquer', icon: 'file', onClick: () => { const c = newDoc({ ...d, id: undefined, ref: '', titre: d.titre + ' (copie)', statut: 'Brouillon', version: '0.1', versions: [], dateApprobation: '', creeLe: todayISO() }); c.id = nid('doc'); commit(); ctx.rerender(); toast('Document dupliqué'); } }, { label: 'Supprimer…', icon: 'trash', danger: true, onClick: async () => { if (await deleteDoc(d)) ctx.rerender(); } }], { x: e.clientX, y: e.clientY }); } },
      h('td', { style: { whiteSpace: 'nowrap' } }, h('b', d.ref)), h('td', { style: { maxWidth: '380px' } }, h('div', { style: { fontWeight: 600 } }, d.titre)), h('td', badge(d.type, 'b-blue', true)), h('td', d.version), h('td', badge(d.statut, SB[d.statut])),
      h('td', d.proprietaire || h('span.muted', '—')), h('td', d.prochaineRevue ? (late ? badge(fmtDate(d.prochaineRevue) + ' · en retard', 'b-red') : fmtDate(d.prochaineRevue)) : h('span.muted', '—')), h('td', { style: { whiteSpace: 'nowrap' } }, fmtDate(d.modifieLe)),
      h('td', { onclick: (e) => e.stopPropagation() }, ibtn('trash', 'Supprimer', async () => { if (await deleteDoc(d)) ctx.rerender(); })));
  };
  const search = h('div.search', { style: { minWidth: '220px' } }, h('span', { html: icon('search') }), h('input.input', { placeholder: 'Rechercher un document…', value: q, oninput: (e) => { q = e.target.value; clearTimeout(search._t); search._t = setTimeout(() => { ctx.rerender(); const i = document.querySelector('.search .input'); if (i) { i.focus(); i.setSelectionRange(q.length, q.length); } }, 250); } }));
  return h('div.stack',
    h('div.grid-4', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: '14px' } },
      k('Documents', all.length, '#0a84ff', `${all.filter((d) => d.type === 'Politique').length} politique(s) · ${all.filter((d) => d.type === 'Procédure').length} procédure(s)`),
      k('Approuvés', all.filter((d) => d.statut === 'Approuvé').length, '#30d158', 'validés par la direction'),
      k('Revues en retard', over, over ? '#ff453a' : '#30d158', over ? 'à réviser en priorité' : 'tout est à jour'),
      k('Brouillons / relecture', all.filter((d) => d.statut === 'Brouillon' || d.statut === 'En relecture').length, '#ff9f0a', 'à finaliser')),
    h('div.card.glass', section('Politiques et procédures', 'Rédige directement dans ELISA (mise en forme, images, tableaux, références), avec enregistrement automatique, versions, export Word et PDF.',
      h('div.row', btn('Générateur', { icon: 'sparkle', onClick: () => generator(ctx, open) }), btn('Nouveau document', { kind: 'primary', icon: 'plus', onClick: create }))),
      h('div.toolbar', search, h('div', { style: { width: '170px' } }, Select({ options: [{ value: 'Tous', label: 'Tous les types' }, ...TYPES], value: fType, onChange: (v) => { fType = v; ctx.rerender(); } })), h('div', { style: { width: '170px' } }, Select({ options: [{ value: 'Tous', label: 'Tous les statuts' }, ...STATUTS], value: fStatut, onChange: (v) => { fStatut = v; ctx.rerender(); } })), h('div.grow'), h('span.hint', `${rows.length} document(s)`)),
      rows.length ? h('div.tbl-wrap', h('table.tbl', h('thead', h('tr', ['Réf.', 'Titre', 'Type', 'Version', 'Statut', 'Propriétaire', 'Prochaine revue', 'Modifié', ''].map((t) => h('th', t)))), h('tbody', rows.map(row))))
        : empty('file', all.length ? 'Aucun résultat' : 'Aucun document', all.length ? 'Modifie la recherche ou les filtres.' : 'Crée un document ou utilise le Générateur pour produire des politiques et procédures à partir de modèles.', all.length ? null : h('div.row', btn('Générateur', { icon: 'sparkle', onClick: () => generator(ctx, open) }), btn('Nouveau document', { kind: 'primary', icon: 'plus', onClick: create })))));
}

// ---------- générateur ----------
function generator(ctx, open) {
  const c = client() || {}; const sel = new Set(); const done = new Set(docsOf().map((d) => d.theme + '|' + d.type));
  const list = h('div', { 'data-noenter': '1', style: { maxHeight: '380px', overflow: 'auto', display: 'grid', gap: '10px', paddingRight: '4px' } });
  let filter = '';
  const count = h('span.hint');
  const upd = () => { count.textContent = sel.size ? `${sel.size} document(s) sélectionné(s)` : 'Aucun document sélectionné'; };
  const match = (t) => !filter || (t.titre + ' ' + t.cat + ' ' + (t.pro ? t.pro.titre : '')).toLowerCase().includes(filter);
  const box = (t, kd, label, exists) => {
    const key = t.id + '|' + kd;
    return h('label.row', { style: { gap: '8px', cursor: 'pointer' } }, h('input', { type: 'checkbox', checked: sel.has(key), onchange: (e) => { e.target.checked ? sel.add(key) : sel.delete(key); upd(); } }), h('span', label), exists && badge('déjà généré', 'b-gray', true));
  };
  const draw = () => {
    list.replaceChildren(...CATS.map((cat) => {
      const ts = THEMES.filter((t) => t.cat === cat && match(t));
      if (!ts.length) return null;
      return h('div', h('div.nav-group', { style: { padding: '2px 4px' } }, cat), ...ts.map((t) => h('div', { style: { padding: '9px 12px', borderRadius: '12px', background: 'var(--field)', border: '1px solid var(--hair)', display: 'grid', gap: '6px' } },
        h('div.row', h('b.grow', t.titre), t.legal && badge('juridique', 'b-amber', true)),
        h('div.row', { style: { gap: '18px', flexWrap: 'wrap', fontSize: '13px' } }, box(t, 'politique', 'Politique', done.has(t.id + '|Politique')), t.pro ? box(t, 'procedure', 'Procédure : ' + t.pro.titre.replace(/^Procédure (de |d’)/i, ''), done.has(t.id + '|Procédure')) : h('span.muted', 'Pas de procédure dans ce thème')))));
    }).filter(Boolean));
    if (!list.children.length) list.append(h('div.muted', { style: { padding: '14px' } }, 'Aucun thème ne correspond à ce mot-clé.'));
  };
  const s = h('input.input', { placeholder: 'Filtrer par mot-clé (télétravail, IA, sauvegarde, accès…)', oninput: (e) => { filter = e.target.value.toLowerCase(); draw(); } });
  draw(); upd();
  modal({ title: 'Générateur de politiques et procédures', sub: `Coche les documents à créer : ELISA génère des brouillons ciblés, avec les parties à compléter surlignées, pour ${c.nom || 'ce client'}${c.nis2 ? ' (références NIS2 incluses)' : ''}${c.dora ? ' (références DORA incluses)' : ''}.`, wide: true,
    body: [h('div.stack', { style: { gap: '12px' } }, h('div.row', s, count), list, h('p.hint', { style: { fontSize: '12px' } }, 'Génération locale à partir de modèles, sans envoi de données. Ce sont des bases de travail : à adapter et faire valider (juridique, RH, DPO) avant approbation.'))],
    actions: [{ label: 'Annuler', onClick: () => null }, { label: 'Générer', kind: 'primary', onClick: () => {
      if (!sel.size) { toast('Coche au moins un document', 'err'); return false; }
      const made = [];
      for (const t of THEMES) for (const kd of ['politique', 'procedure']) { if (!sel.has(t.id + '|' + kd)) continue; const g = generate(t.id, kd, { nom: c.nom, secteur: c.secteur, taille: c.taille, dsi: c.dsi, ville: c.ville, nis2: c.nis2, dora: c.dora }); if (g) made.push(newDoc({ type: g.type, theme: g.theme, titre: g.titre, html: g.html, proprietaire: c.dsi || '' })); }
      commit(); toast(`${made.length} document(s) généré(s)`); if (made.length === 1) open(made[0]); else ctx.rerender(); } }] });
}

// ---------- page d'édition ----------
function editorPage(ctx, d) {
  let timer = null, dirty = false;
  const status = h('span.doc-status');
  const stamp = () => { const n = new Date(); return `${pad(n.getHours())}:${pad(n.getMinutes())}`; };
  const refs = {
    list: () => [...docsOf().filter((x) => x.id !== d.id).map((x) => ({ id: 'doc:' + x.id, label: `${x.ref} — ${x.titre}`, group: 'Documents du registre' })), ...controlsOf().map((c) => ({ id: 'ctl:' + c.id, label: `${c.ref ? c.ref + ' — ' : ''}${c.intitule}`.slice(0, 110), group: 'Contrôles (' + c.domaine + ')' }))],
    open: async (id) => { if (id.startsWith('doc:')) { const t = S.db.docs.find((x) => x.id === Number(id.slice(4))); if (t) { await save(); openId = t.id; ctx.rerender(); } } else ctx.go('audit'); },
  };
  const save = async () => { clearTimeout(timer); if (!dirty) return; dirty = false; d.html = ed.get(); d.modifieLe = todayISO(); commit(true); await flush(); status.textContent = 'Enregistré à ' + stamp(); status.classList.remove('busy'); };
  const touch = () => { dirty = true; status.textContent = 'Modifications en cours…'; status.classList.add('busy'); clearTimeout(timer); timer = setTimeout(save, 900); };
  const ed = createEditor({ html: d.html, onChange: touch, refs });
  const meta = (k, v) => { d[k] = v; d.modifieLe = todayISO(); commit(true); status.textContent = 'Enregistré à ' + stamp(); };
  const inp = (k, ph, type = 'text') => h('input.input', { type, value: d[k] || '', placeholder: ph || '', oninput: (e) => meta(k, e.target.value) });
  const dateIn = (k) => h('input.input', { type: 'date', value: d[k] || '', onchange: (e) => meta(k, e.target.value) });
  const statSel = Select({ options: STATUTS, value: d.statut, compact: true, onChange: (v) => { meta('statut', v); if (v === 'Approuvé') { if (!d.dateApprobation) { d.dateApprobation = todayISO(); aDate.value = d.dateApprobation; } if (!d.prochaineRevue) { d.prochaineRevue = plusYear(d.dateApprobation); rDate.value = d.prochaineRevue; } commit(true); } } });
  const aDate = dateIn('dateApprobation'), rDate = dateIn('prochaineRevue');
  const titleIn = h('input.input.doc-title', { value: d.titre, placeholder: 'Titre du document', oninput: (e) => meta('titre', e.target.value) });
  const field = (l, c) => h('div.field', h('label', l), c);
  const metaGrid = h('div.doc-meta', field('Référence', inp('ref')), field('Type', Select({ options: TYPES, value: d.type, compact: true, onChange: (v) => meta('type', v) })), field('Version', inp('version')), field('Statut', statSel), field('Classification', Select({ options: CLASSES, value: d.classification, compact: true, onChange: (v) => meta('classification', v) })),
    field('Propriétaire', inp('proprietaire', 'Nom ou fonction')), field('Approbateur', inp('approbateur', 'Nom ou fonction')), field('Date d’approbation', aDate), field('Prochaine revue', rDate));

  const exportMeta = () => ({ titre: d.titre, ref: d.ref, version: d.version, statut: d.statut, proprietaire: d.proprietaire, approbateur: d.approbateur, dateApprobation: fmtDate(d.dateApprobation), prochaineRevue: fmtDate(d.prochaineRevue), classification: d.classification, org: (client() || {}).nom || '', versions: [...(d.versions || []).map((v) => ({ version: v.version, date: v.date, note: v.note })), { version: d.version, date: fmtDate(d.modifieLe), note: 'Version en cours' }] });
  const doWord = async () => { await save(); try { toast('Génération du fichier Word…', 'info', 1800); const blob = await buildDocx({ ...exportMeta(), logo: await logoDataURL() }, d.html); const n = await saveFile(blob, safeName(`${d.ref} - ${d.titre}`) + '.docx', [{ description: 'Document Word', accept: { 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'] } }]); if (n) toast('Word créé : ' + n); } catch (e) { toast('Export Word impossible : ' + (e.message || e), 'err', 6000); } };
  const doPdf = async () => { await save(); await exportPDF(() => pdfHTML(d, exportMeta()), safeName(`${d.ref} - ${d.titre}`) + '.pdf'); };
  const doVersion = async () => {
    await save();
    const o = await formModal({ title: 'Nouvelle version', sub: `Archive la version ${d.version} (contenu figé) et passe à la suivante.`, fields: [{ key: 'note', label: `Résumé des modifications de la version ${d.version}`, type: 'textarea', rows: 3, full: true, placeholder: 'Ex. Ajout des exigences MFA, mise à jour des rôles' }, { key: 'version', label: 'Nouvelle version', value: bump(d.version) }], submit: 'Archiver et créer', validate: (v) => (v.version ? null : 'Indique le numéro de version') });
    if (!o) return;
    (d.versions = d.versions || []).push({ id: nid('docver'), version: d.version, date: fmtDate(todayISO()), note: o.note || '', html: d.html });
    if (d.versions.length > 30) { const gone = d.versions.shift(); void gone; }
    d.version = o.version; if (d.statut === 'Approuvé') d.statut = 'En relecture'; d.modifieLe = todayISO(); commit(); toast('Version archivée'); ctx.rerender();
  };
  const doHistory = async () => {
    await save(); const vs = (d.versions || []).slice().reverse();
    const body = vs.length ? h('div.stack', { style: { gap: '8px' } }, vs.map((v) => h('div.row', { style: { padding: '10px 14px', borderRadius: '14px', background: 'var(--field)', border: '1px solid var(--hair)' } }, h('b', 'v' + v.version), h('span.muted', v.date), h('div.grow', v.note || h('span.muted', 'Sans note')),
      btn('Voir', { sm: true, onClick: () => modal({ title: `${d.titre} — version ${v.version}`, sub: v.date, wide: true, body: [docViewer(v.html)], actions: [{ label: 'Fermer', onClick: () => null }] }) }),
      btn('Restaurer', { sm: true, onClick: async () => { if (!(await confirmBox({ title: 'Restaurer cette version', text: `Le contenu actuel sera archivé puis remplacé par la version ${v.version}.`, ok: 'Restaurer' }))) return; d.versions.push({ id: nid('docver'), version: d.version + ' (avant restauration)', date: fmtDate(todayISO()), note: 'Sauvegarde automatique avant restauration', html: d.html }); d.html = v.html; d.modifieLe = todayISO(); commit(); hist.close(); ctx.rerender(); toast('Version restaurée'); } })))) : empty('clock', 'Aucune version archivée', 'Utilise « Nouvelle version » pour figer l’état du document.');
    const hist = modal({ title: 'Historique des versions', sub: `Version en cours : ${d.version}`, wide: true, body: [body], actions: [{ label: 'Fermer', onClick: () => null }] });
  };
  const back = async () => { await save(); openId = null; ctx.rerender(); };
  const bar = h('div.doc-head', h('div.row', { style: { gap: '10px', flexWrap: 'wrap' } }, ibtn('chevl', 'Retour au registre', back), titleIn, status),
    h('div.row', { style: { gap: '8px', flexWrap: 'wrap' } }, btn('Nouvelle version', { icon: 'plus', sm: true, onClick: doVersion }), btn('Historique', { icon: 'clock', sm: true, onClick: doHistory }), btn('Word', { icon: 'download', sm: true, onClick: doWord }), btn('PDF', { icon: 'download', sm: true, onClick: doPdf }), btn('Supprimer', { icon: 'trash', sm: true, onClick: async () => { dirty = false; clearTimeout(timer); if (await deleteDoc(d)) { openId = null; ctx.rerender(); } } })));
  const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } };
  document.addEventListener('keydown', onKey);
  status.textContent = 'Enregistré';
  const el = h('div.stack.doc-wrap', h('div.card.glass.doc-top', bar, metaGrid), ed.el);
  const cleanup = () => {
    document.removeEventListener('keydown', onKey); clearTimeout(timer);
    if (dirty) { d.html = ed.get(); d.modifieLe = todayISO(); commit(true); flush(); dirty = false; }
    ed.destroy();
    purgeFiles(new Set([...ed.uploaded].filter((f) => !docFiles(d).has(f))), d);
  };
  return { el, cleanup };
}

// ---------- PDF ----------
const PDF_CSS = `
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font:10pt/1.55 "Segoe UI",Calibri,Arial,sans-serif;color:#14203a}
.hd{display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #0a84ff;padding-bottom:4mm;margin-bottom:5mm}.hd img{height:12mm}.hd small{color:#6b7893;font-size:8.5pt;text-align:right}
h1.title{font-size:22pt;color:#0f2748;margin:0 0 2mm;letter-spacing:-.4px}
table.meta{border-collapse:collapse;width:100%;margin:3mm 0 6mm;font-size:9pt}table.meta td{padding:1.8mm 3mm;border:1px solid #cfd8e8}table.meta td:nth-child(odd){background:#eef3fb;font-weight:700;color:#44526f;width:22%}
.c h1{font-size:15pt;color:#0f2748;margin:7mm 0 2mm;break-after:avoid}.c h2{font-size:12.5pt;color:#0a6fd6;margin:5mm 0 2mm;break-after:avoid}.c h3{font-size:11pt;color:#0f2748;margin:4mm 0 1.5mm;break-after:avoid}.c h4{font-size:10pt;color:#44526f;margin:3mm 0 1mm}
.c p{margin:0 0 2.4mm}.c ul,.c ol{margin:0 0 3mm;padding-left:7mm}.c li{margin-bottom:1mm}
.c table{border-collapse:collapse;width:100%;margin:2mm 0 4mm;font-size:9pt}.c td,.c th{border:1px solid #bfc8d8;padding:1.8mm 2.6mm;vertical-align:top}.c th{background:#e3ecf8;text-align:left}.c tr{break-inside:avoid}
.c blockquote{margin:3mm 0;padding:3mm 4mm;border-left:3px solid #0a84ff;background:#f1f6fd;color:#44526f;border-radius:0 3mm 3mm 0}
.c pre{background:#f2f4f8;padding:3mm;border-radius:2mm;font:8.6pt Consolas,monospace;white-space:pre-wrap}.c code{font-family:Consolas,monospace;background:#f2f4f8;padding:0 1mm;border-radius:1mm}
.c mark{background:#fff2a8}.c a{color:#0a6fd6}.c hr{border:0;border-top:1px solid #bfc8d8;margin:4mm 0}.c hr[data-pb]{break-after:page;border:0;margin:0}
.c img{max-width:100%;height:auto;border-radius:1.5mm}.c img[data-w="25"]{width:25%}.c img[data-w="50"]{width:50%}.c img[data-w="75"]{width:75%}.c img[data-w="100"]{width:100%}.c img[data-al=center]{display:block;margin:2mm auto}.c img[data-al=right]{display:block;margin:2mm 0 2mm auto}
.c [data-ref]{color:#0a6fd6;font-weight:600}
.c [data-toc]{border:1px solid #dde6f3;border-radius:3mm;padding:3mm 5mm;margin:3mm 0 5mm;background:#f8fafd;break-inside:avoid}.c [data-toc] div:first-child{font-weight:700;margin-bottom:1.5mm}.c [data-toc] div{font-size:9.5pt;line-height:1.7}
.c [data-toc] div[data-lvl="1"]{padding-left:5mm}.c [data-toc] div[data-lvl="2"]{padding-left:10mm}
h2.vh{font-size:13pt;color:#0f2748;margin:8mm 0 2mm;break-after:avoid}
table.vh{border-collapse:collapse;width:100%;font-size:9pt}table.vh th{background:#e3ecf8;text-align:left}table.vh td,table.vh th{border:1px solid #bfc8d8;padding:1.8mm 2.6mm}
`;
async function pdfHTML(d, m) {
  const logo = await logoDataURL();
  const root = new DOMParser().parseFromString('<body>' + sanitizeDoc(d.html) + '</body>', 'text/html').body;
  root.querySelectorAll('[data-toc]').forEach((t) => { t.innerHTML = buildToc(root); });
  for (const im of [...root.querySelectorAll('img[data-file]')]) {
    try { const b = await api.getProof(im.getAttribute('data-file'), im.getAttribute('data-sha'), 'image'); const url = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); im.setAttribute('src', url); } catch { im.remove(); }
  }
  const rows = [['Référence', m.ref], ['Version', m.version], ['Statut', m.statut], ['Classification', m.classification], ['Propriétaire', m.proprietaire], ['Approbateur', m.approbateur], ['Date d’approbation', m.dateApprobation], ['Prochaine revue', m.prochaineRevue]].filter(([, v]) => v);
  const pairs = []; for (let i = 0; i < rows.length; i += 2) pairs.push(`<tr>${[rows[i], rows[i + 1] || ['', '']].map(([a, b]) => `<td>${esc(a)}</td><td>${esc(b)}</td>`).join('')}</tr>`);
  const hist = m.versions.length > 1 ? `<h2 class="vh">Historique des versions</h2><table class="vh"><thead><tr><th>Version</th><th>Date</th><th>Modification</th></tr></thead><tbody>${m.versions.slice().reverse().map((v) => `<tr><td>${esc(v.version)}</td><td>${esc(v.date)}</td><td>${esc(v.note)}</td></tr>`).join('')}</tbody></table>` : '';
  const foot = `${(m.classification || '').toUpperCase()}${m.org ? ' — ' + m.org : ''}${m.version ? ' — v' + m.version : ''}`.replace(/"/g, '');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(m.titre)}</title><style>@page{size:A4;margin:17mm 16mm 18mm;@bottom-left{content:"${foot}";font:8pt "Segoe UI",Arial;color:#6b7893}@bottom-right{content:"Page " counter(page) " / " counter(pages);font:8pt "Segoe UI",Arial;color:#6b7893}}${PDF_CSS}</style></head><body><div class="hd"><img src="${logo}"><small>${esc(m.org)}<br>${esc(m.ref)}</small></div><h1 class="title">${esc(m.titre)}</h1><table class="meta">${pairs.join('')}</table><div class="c">${root.innerHTML}</div>${hist}</body></html>`;
}

// ---------- Autres documents (espace de fichiers) ----------
const fldOf = () => S.db.dfolders.filter((f) => f.clientId === S.clientId);
const fileOf = () => S.db.dfiles.filter((f) => f.clientId === S.clientId);
const nameCmp = (a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true, sensitivity: 'base' });
const descendants = (id) => { const out = []; const walk = (p) => fldOf().filter((f) => f.parent === p).forEach((f) => { out.push(f.id); walk(f.id); }); walk(id); return out; };
const pathOf = (id) => { const p = []; let c = fldOf().find((f) => f.id === id); while (c) { p.unshift(c); c = fldOf().find((f) => f.id === c.parent); } return p; };
function ensureFolder(names, parent) { let cur = parent; for (const n of names) { let f = fldOf().find((x) => x.parent === cur && x.nom.toLowerCase() === n.toLowerCase()); if (!f) { f = { id: nid('dfolder'), clientId: S.clientId, nom: n, parent: cur }; S.db.dfolders.push(f); } cur = f.id; } return cur; }
async function readEntry(en, path, out) {
  if (en.isFile) { const f = await new Promise((r, j) => en.file(r, j)); out.push({ file: f, path }); }
  else if (en.isDirectory) { const rd = en.createReader(); for (;;) { const batch = await new Promise((r, j) => rd.readEntries(r, j)); if (!batch.length) break; for (const c of batch) await readEntry(c, [...path, en.name], out); } }
}
async function addFiles(items, parent) {
  let n = 0;
  for (const { file, path } of items) {
    try { if (file.size > LIMIT) throw new Error('supérieur à 20 Mo'); const r = await api.addProof(file); S.db.dfiles.push({ id: nid('dfile'), clientId: S.clientId, folder: path.length ? ensureFolder(path, parent) : parent, nom: file.name, fichier: r.file, taille: r.size, sha256: r.sha256, type: file.type || '', ajouteLe: fmtDate(todayISO()) }); n++; }
    catch (e) { toast(`${file.name} : ${e.message}`, 'err', 5000); }
  }
  if (n) { commit(); toast(`${n} fichier(s) ajouté(s) et chiffré(s)`); }
  return n;
}
const extOf = (n) => (/\.([a-z0-9]{1,5})$/i.exec(n) || [, ''])[1].toUpperCase();
const isImg = (f) => /^image\/(png|jpe?g|gif|webp)$/.test(f.type) || /\.(png|jpe?g|gif|webp)$/i.test(f.nom);

function filesPanel(ctx) {
  if (folder && !fldOf().some((f) => f.id === folder)) folder = null;
  const rer = () => ctx.rerender();
  const searching = !!fq.trim();
  const fl = fldOf().filter((f) => f.parent === folder).sort(nameCmp);
  const files = (searching ? fileOf().filter((f) => (f.nom + ' ' + (pathOf(f.folder).map((x) => x.nom).join('/'))).toLowerCase().includes(fq.toLowerCase())) : fileOf().filter((f) => f.folder === folder)).sort(nameCmp);
  const rename = async (kind, it) => { const o = await formModal({ title: 'Renommer', fields: [{ key: 'nom', label: 'Nom', value: it.nom, full: true }], validate: (v) => (v.nom ? null : 'Nom requis') }); if (o) { it.nom = o.nom; commit(); rer(); } };
  const moveTo = (kind, it, anchor) => {
    const banned = kind === 'd' ? new Set([it.id, ...descendants(it.id)]) : new Set();
    const label = (f) => pathOf(f.id).map((x) => x.nom).join(' / ');
    const targets = [{ id: null, label: 'Racine' }, ...fldOf().filter((f) => !banned.has(f.id)).map((f) => ({ id: f.id, label: label(f) })).sort((a, b) => a.label.localeCompare(b.label, 'fr'))];
    menu(targets.map((t) => ({ label: t.label, icon: 'folder', onClick: () => doMove(kind, it, t.id) })), anchor);
  };
  const doMove = (kind, it, dest) => { if (kind === 'd') { if (it.id === dest || descendants(it.id).includes(dest)) return toast('Déplacement impossible', 'err'); it.parent = dest; } else it.folder = dest; commit(); rer(); };
  const del = async (kind, it) => {
    const ids = kind === 'd' ? [it.id, ...descendants(it.id)] : []; const fs = kind === 'd' ? fileOf().filter((f) => ids.includes(f.folder)) : [it];
    if (!(await confirmBox({ title: kind === 'd' ? 'Supprimer le dossier' : 'Supprimer le fichier', text: kind === 'd' ? `Supprimer « ${it.nom} » et ${fs.length} fichier(s) qu’il contient ? Action définitive.` : `Supprimer « ${it.nom} » ? Action définitive.`, danger: true, ok: 'Supprimer' }))) return;
    await Promise.all(fs.map((f) => api.delProof(f.fichier).catch(() => {})));
    S.db.dfiles = S.db.dfiles.filter((f) => !fs.includes(f)); if (kind === 'd') S.db.dfolders = S.db.dfolders.filter((f) => !ids.includes(f.id)); commit(); rer();
  };
  const download = async (f) => { if (!(await confirmBox({ title: 'Export non chiffré', text: 'La copie exportée ne sera PAS chiffrée et devra être protégée.', ok: 'Exporter' }))) return; try { const n = await saveFile(await api.getProof(f.fichier, f.sha256, f.nom), f.nom); if (n) toast('Fichier exporté'); } catch (e) { toast(e.message, 'err'); } };
  const preview = async (f) => { try { const b = await api.getProof(f.fichier, f.sha256, f.nom); const url = URL.createObjectURL(b); modal({ title: f.nom, sub: kb(f.taille), wide: true, body: [h('img', { src: url, style: { maxWidth: '100%', maxHeight: '65vh', display: 'block', margin: '0 auto', borderRadius: '12px' } })], onClose: () => URL.revokeObjectURL(url), actions: [{ label: 'Fermer', onClick: () => null }] }); } catch (e) { toast(e.message, 'err'); } };
  const openFile = (f) => { if (Date.now() - navAt < 450) return; isImg(f) ? preview(f) : download(f); };
  const openFolder = (id) => { folder = id; fq = ''; navAt = Date.now(); rer(); };
  const dropOn = (dest) => ({
    ondragover: (e) => { if ([...e.dataTransfer.types].includes('text/x-elisa-item')) { e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.add('drop-on'); } },
    ondragleave: (e) => e.currentTarget.classList.remove('drop-on'),
    ondrop: (e) => { const v = e.dataTransfer.getData('text/x-elisa-item'); e.currentTarget.classList.remove('drop-on'); if (!v) return; e.preventDefault(); e.stopPropagation(); const [k, id] = v.split(':'); const it = k === 'd' ? fldOf().find((x) => x.id === +id) : fileOf().find((x) => x.id === +id); if (it) doMove(k, it, dest); },
  });
  const crumbs = h('div.row.crumbs', { style: { gap: '4px', flexWrap: 'wrap' } }, h('button.crumb', { type: 'button', ...dropOn(null), onclick: () => openFolder(null) }, h('span', { html: icon('folder') }), 'Documents'), ...pathOf(folder).flatMap((f) => [h('span.muted', '/'), h('button.crumb', { type: 'button', ...dropOn(f.id), onclick: () => openFolder(f.id) }, f.nom)]));
  const row = (kind, it) => {
    const isD = kind === 'd';
    const acts = [ibtn('edit', 'Renommer', () => rename(kind, it)), ibtn('chevr', 'Déplacer vers…', (e) => moveTo(kind, it, e.currentTarget)), ...(!isD ? [ibtn('download', 'Exporter une copie déchiffrée', () => download(it))] : []), ibtn('trash', 'Supprimer', () => del(kind, it))];
    return h('div.frow', { draggable: 'true', ondragstart: (e) => { e.dataTransfer.setData('text/x-elisa-item', kind + ':' + it.id); e.dataTransfer.effectAllowed = 'move'; }, ...(isD ? dropOn(it.id) : {}), oncontextmenu: (e) => { e.preventDefault(); menu([{ label: 'Ouvrir', icon: isD ? 'folder' : 'file', onClick: () => (isD ? openFolder(it.id) : openFile(it)) }, { label: 'Renommer…', icon: 'edit', onClick: () => rename(kind, it) }, { label: 'Déplacer vers…', icon: 'chevr', onClick: () => moveTo(kind, it, { x: e.clientX, y: e.clientY }) }, ...(!isD ? [{ label: 'Exporter une copie…', icon: 'download', onClick: () => download(it) }] : []), { label: 'Supprimer…', icon: 'trash', danger: true, onClick: () => del(kind, it) }], { x: e.clientX, y: e.clientY }); } },
      h('span.fic', { class: isD ? 'is-dir' : '', html: icon(isD ? 'folder' : 'file') }),
      h('div.grow', { style: { minWidth: 0, cursor: 'pointer' }, onclick: () => (isD ? (Date.now() - navAt > 450 && openFolder(it.id)) : openFile(it)) }, h('div.fname', it.nom), h('div.muted', { style: { fontSize: '12px' } }, isD ? `${fileOf().filter((f) => f.folder === it.id).length + fldOf().filter((f) => f.parent === it.id).length} élément(s)` : `${extOf(it.nom) || 'Fichier'} · ${kb(it.taille)} · ajouté le ${it.ajouteLe}${searching ? ' · ' + (pathOf(it.folder).map((x) => x.nom).join(' / ') || 'Racine') : ''}`)),
      h('div.row.facts', { style: { gap: '2px' } }, acts));
  };
  const addBtn = async () => { const fs = await pickFiles(true); if (fs.length) { await addFiles(fs.map((file) => ({ file, path: [] })), folder); rer(); } };
  const newFolder = async () => { const o = await formModal({ title: 'Nouveau dossier', fields: [{ key: 'nom', label: 'Nom du dossier', full: true }], submit: 'Créer', validate: (v) => (v.nom ? null : 'Nom requis') }); if (o) { ensureFolder([o.nom], folder); commit(); rer(); } };
  const zone = h('div.dropzone', { html: icon('upload') }, h('span', 'Dépose tes fichiers ou dossiers ici'));
  const panel = h('div.card.glass.files', {
    ondragenter: (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); panel.classList.add('dragging'); } },
    ondragover: (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } },
    ondragleave: (e) => { if (!panel.contains(e.relatedTarget)) panel.classList.remove('dragging'); },
    ondrop: async (e) => {
      if (![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); panel.classList.remove('dragging');
      const ents = [...e.dataTransfer.items].filter((i) => i.kind === 'file').map((i) => ({ en: i.webkitGetAsEntry && i.webkitGetAsEntry(), f: i.getAsFile() }));
      const items = [];
      for (const { en, f } of ents) { try { if (en) await readEntry(en, [], items); else if (f) items.push({ file: f, path: [] }); } catch { if (f) items.push({ file: f, path: [] }); } }
      if (items.length) { toast(`Chiffrement de ${items.length} fichier(s)…`, 'info', 2000); await addFiles(items, folder); rer(); }
    } },
    section('Autres documents', 'Dépose ici tous les documents utiles (contrats, schémas, rapports d’audit, procédures externes…), comme dans un canal Teams ou un SharePoint. Chaque fichier est chiffré avant d’être stocké.', h('div.row', btn('Nouveau dossier', { icon: 'folder', onClick: newFolder }), btn('Ajouter des fichiers', { kind: 'primary', icon: 'upload', onClick: addBtn }))),
    h('div.toolbar', crumbs, h('div.grow'), h('div.search', { style: { minWidth: '220px' } }, h('span', { html: icon('search') }), h('input.input', { placeholder: 'Rechercher un fichier…', value: fq, oninput: (e) => { fq = e.target.value; clearTimeout(panel._t); panel._t = setTimeout(() => { rer(); const i = document.querySelector('.files .search .input'); if (i) { i.focus(); i.setSelectionRange(fq.length, fq.length); } }, 250); } }))),
    (searching ? files.length : fl.length + files.length) ? h('div.flist', ...(searching ? [] : fl.map((f) => row('d', f))), ...files.map((f) => row('f', f))) : empty(searching ? 'search' : 'folder', searching ? 'Aucun fichier trouvé' : 'Dossier vide', searching ? 'Essaie un autre terme.' : 'Glisse-dépose des fichiers ou des dossiers entiers dans cette zone.'),
    zone);
  return panel;
}
