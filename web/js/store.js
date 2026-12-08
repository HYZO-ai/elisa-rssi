import { api } from './api.js';
import { stamp, parseDate, isOverdue, todayISO, pad } from './util.js';
import { trailInit, trailSync, append as trailAppend } from './trail.js';

export let CAT = null;
export async function loadCatalog() { CAT = await (await fetch('/catalog.json')).json(); return CAT; }

export const DOMAINS_NR = ['NIS2', 'DORA'];
export const ST = { NE: 'Non évalué', OK: 'Conforme (preuve)', PA: 'Partiel', KO: 'Non conforme', NA: 'Non applicable (justifié)' };
export const STATUSES = [ST.NE, ST.OK, ST.PA, ST.KO, ST.NA];
export const AUDIT_LABELS = ['Conforme', 'En cours', 'Non conforme', 'Autre', 'Non évalué'];
export const AUDIT_INTERNAL = { 'Conforme': ST.OK, 'En cours': ST.PA, 'Non conforme': ST.KO, 'Autre': ST.NA, 'Non évalué': ST.NE };
export const AUDIT_DISPLAY = Object.fromEntries(Object.entries(AUDIT_INTERNAL).map(([k, v]) => [v, k]));
export const STATUS_COLOR = { [ST.OK]: '#30d158', [ST.PA]: '#ff9f0a', [ST.KO]: '#ff453a', [ST.NE]: '#8e8e93', [ST.NA]: '#5e5ce6' };
export const STATUS_BADGE = { [ST.OK]: 'b-green', [ST.PA]: 'b-amber', [ST.KO]: 'b-red', [ST.NE]: 'b-gray', [ST.NA]: 'b-violet' };
export const IMPACT_LEVELS = ['Mineur', 'Faible', 'Moyen', 'Fort', 'Majeur'];
export const LIKELIHOOD_LEVELS = ['Rare', 'Faible', 'Possible', 'Probable', 'Quasi Inévitable'];
export const PRIORITIES = ['Critique', 'Haute', 'Moyenne', 'Basse'];
export const KANBAN_STATES = ['À faire', 'En cours', 'En retard', 'Bloquée', 'Terminée'];
export const KANBAN_COLOR = { 'À faire': '#8e8e93', 'En cours': '#0a84ff', 'En retard': '#ff453a', 'Bloquée': '#ff9f0a', 'Terminée': '#30d158' };
export const PROOF_CATS = ['Gouvernance', 'Accès', 'Réseau', 'Continuité', 'Conformité', 'Général'];
export const PROOF_STATES = ['À vérifier', 'Valide', 'Expirée'];
export const EXPOSURES = ['Interne', 'Internet', 'VPN', 'Prestataire', 'Inconnue'];
export const EDGE_STYLES = ['Simple', 'Double', 'Pointillé', 'Gras'];
export const EDGE_ARROWS = ['Aucune', 'Fin', 'Début', 'Deux sens'];
export const GROUP_KINDS = ['VLAN', 'Site', 'Datacenter', 'Zone de confiance', 'Autre'];
export const NODE_PALETTE = { 'Hyperviseur': '#dfe9ff', 'Pare-feu': '#ffdfb0', 'Cloud': '#d4e6ff', 'AD / IAM': '#f4d4ff', 'Sauvegarde': '#d2f0d2', 'Datacenter': '#d8e4e9', 'Serveur': '#e3e7f4', 'OT / industriel': '#f7d3d3' };
export const KIND_ICON = { 'Site': 'building', 'Datacenter': 'server', 'Cloud': 'cloud', 'Réseau': 'network', 'Pare-feu': 'firewall', 'Routeur': 'router', 'Switch': 'switch', 'Serveur': 'server', 'AD / IAM': 'key', 'Poste': 'laptop', 'Application': 'app', 'Base de données': 'cylinder', 'Sauvegarde': 'harddrive', 'Fournisseur': 'truck', 'OT / industriel': 'cpu', 'Hyperviseur': 'hypervisor', 'Autre': 'box' };

// ---------- état global ----------
export const S = { db: null, rev: 0, clientId: null, saving: false, dirty: false, onSave: () => {}, onError: () => {} };
const subs = new Set();
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
export const emit = () => subs.forEach((f) => f());

export function emptyDB() {
  return { v: 2, seq: {}, clients: [], controls: [], history: [], proofs: [], attach: [], risks: [], actions: [], personas: [], profile: {}, nodes: [], edges: [], groups: [], maps: [], catalog: [], docs: [], dfiles: [], dfolders: [], soa: {}, audit: [], notes: [], veille: {}, ui: {} };
}
export async function loadDB() {
  const { data, rev } = await api.loadDB();
  S.rev = rev;
  S.db = Object.assign(emptyDB(), data || {});
  if (trailInit(S.db)) S.dirty = true;
  const last = S.db.ui && S.db.ui.lastClient;
  S.clientId = S.db.clients.find((c) => c.id === last) ? last : (S.db.clients[0] ? S.db.clients[0].id : null);
  if (!data) await flush();
}
// Ajoute une entrée à la piste d’audit chaînée (événements hors données : exports, etc.)
export const audit = (action, detail, cid = S.clientId) => { trailAppend(S.db, action, detail, cid, S.user || 'admin'); commit(true); };
export const nid = (key) => { const q = S.db.seq; q[key] = (q[key] || 0) + 1; return q[key]; };

let timer = null, chain = Promise.resolve();
export function commit(quiet) {
  S.dirty = true;
  clearTimeout(timer);
  timer = setTimeout(() => { flush(); }, 140);
  if (!quiet) S.onSave('pending');
}
export function flush() {
  clearTimeout(timer);
  chain = chain.then(async () => {
    if (!S.dirty) return;
    S.dirty = false; S.saving = true; S.onSave('saving');
    trailSync(S.db, S.user || 'admin');
    try {
      const r = await api.saveDB(S.db, S.rev);
      S.rev = r.rev; S.onSave('saved');
    } catch (e) { S.dirty = true; S.onError(e); S.onSave('error'); }
    S.saving = false;
  });
  return chain;
}

// ---------- accès ----------
export const client = (id = S.clientId) => S.db.clients.find((c) => c.id === id) || null;
export const setClient = (id) => { S.clientId = id; S.db.ui.lastClient = id; commit(true); };
export const flagsOf = (cid) => { const c = client(cid); return c ? { nis2: !!c.nis2, dora: !!c.dora } : { nis2: false, dora: false }; };
export function controlsOf(cid = S.clientId) {
  const c = client(cid); if (!c) return [];
  return S.db.controls.filter((k) => k.clientId === cid && (!DOMAINS_NR.includes(k.domaine) || (k.domaine === 'NIS2' && c.nis2) || (k.domaine === 'DORA' && c.dora)));
}
export const risksOf = (cid = S.clientId) => S.db.risks.filter((r) => r.clientId === cid);
export const actionsOf = (cid = S.clientId) => S.db.actions.filter((a) => a.clientId === cid);
export const peopleOf = (cid = S.clientId) => S.db.personas.filter((p) => p.clientId === cid).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
export const proofsOf = (cid = S.clientId) => S.db.proofs.filter((p) => p.clientId === cid);
export const nodesOf = (cid = S.clientId) => S.db.nodes.filter((n) => n.clientId === cid);
export const edgesOf = (cid = S.clientId) => S.db.edges.filter((n) => n.clientId === cid);
export const groupsOf = (cid = S.clientId) => S.db.groups.filter((n) => n.clientId === cid);
export const riskScore = (r) => r.impact * r.vraisemblance;
export const isNA = (s) => s === ST.NA;

// ---------- clients ----------
export function syncRegulatory(cid) {
  const c = client(cid); if (!c) return;
  for (const key of ['nis2', 'dora']) {
    if (!c[key]) continue;
    for (const [domaine, intitule, ref] of CAT.REGULATORY_CATALOG[key]) {
      if (!S.db.controls.some((k) => k.clientId === cid && k.intitule === intitule)) S.db.controls.push({ id: nid('control'), clientId: cid, domaine, intitule, ref, statut: ST.NE, commentaire: '', modifieLe: '' });
    }
  }
}
export function createClient(f) {
  const id = nid('client');
  S.db.clients.push({ id, nom: f.nom.trim(), ville: (f.ville || '').trim(), secteur: (f.secteur || '').trim(), taille: (f.taille || '').trim(), dsi: (f.dsi || '').trim(), nis2: !!f.nis2, dora: !!f.dora });
  for (const [domaine, intitule, ref] of CAT.CATALOG) S.db.controls.push({ id: nid('control'), clientId: id, domaine, intitule, ref, statut: ST.NE, commentaire: '', modifieLe: '' });
  syncRegulatory(id);
  setClient(id); commit();
  return id;
}
export function deleteClient(id) {
  const d = S.db;
  const lg = (client(id) || {}).logo;
  const files = [...d.proofs, ...d.attach, ...(d.dfiles || [])].filter((p) => p.clientId === id).map((p) => p.fichier);
  (d.docs || []).filter((x) => x.clientId === id).forEach((x) => [x.html, ...(x.versions || []).map((v) => v.html)].forEach((t) => (String(t || '').match(/data-file="([a-f0-9]{32}\.elp)"/g) || []).forEach((m) => files.push(m.slice(11, -1)))));
  d.actions.filter((a) => a.clientId === id).forEach((a) => (String(a.description || '').match(/data-file="([a-f0-9]{32}\.elp)"/g) || []).forEach((m) => files.push(m.slice(11, -1))));
  for (const k of ['controls', 'history', 'proofs', 'attach', 'risks', 'actions', 'personas', 'nodes', 'edges', 'groups', 'maps', 'catalog', 'docs', 'dfiles', 'dfolders', 'notes']) d[k] = (d[k] || []).filter((x) => x.clientId !== id);
  delete d.profile[id];
  if (d.veille) delete d.veille[id];
  d.clients = d.clients.filter((c) => c.id !== id);
  setClient(d.clients[0] ? d.clients[0].id : null);
  commit();
  if (lg) files.push(lg.file);
  return files;
}
export function updateClient(id, patch) {
  const c = client(id); Object.assign(c, patch);
  if ('nis2' in patch || 'dora' in patch) syncRegulatory(id);
  commit();
}

// ---------- audit ----------
function log(cid, controlId, champ, oldV, newV, extra) {
  if (oldV === newV) return;
  const at = stamp();
  S.db.history.push({ id: nid('history'), clientId: cid, controlId, at, ts: Date.now(), champ, old: oldV || '', new: newV || '', ...extra });
  const k = S.db.controls.find((x) => x.id === controlId); if (k) k.modifieLe = at;
}
export function setControlStatus(controlId, label) {
  const k = S.db.controls.find((x) => x.id === controlId); if (!k) return;
  const ns = AUDIT_INTERNAL[label];
  if (k.statut === ns) return;
  log(k.clientId, controlId, 'État', AUDIT_DISPLAY[k.statut] || 'Non évalué', label, { oldS: k.statut, newS: ns });
  k.statut = ns; commit();
}
export function setControlComment(controlId, text) {
  const k = S.db.controls.find((x) => x.id === controlId); if (!k || (k.commentaire || '') === text) return;
  log(k.clientId, controlId, 'Commentaire', k.commentaire || '', text);
  k.commentaire = text; commit();
}
export function shortRef(ref = '', domain = '') {
  const raw = String(ref).toUpperCase(); const f = [];
  if (domain === 'NIS2' || raw.includes('NIS2') || raw.includes('2022/2555')) f.push('NIS2');
  if (domain === 'DORA' || raw.includes('DORA') || raw.includes('2022/2554')) f.push('DORA');
  if (raw.includes('ISO')) f.push('ISO 27001');
  if (raw.includes('EBIOS')) f.push('EBIOS RM');
  if (raw.includes('ANSSI')) f.push('ANSSI');
  if (!f.length) f.push('ISO 27001');
  return [...new Set(f)].join(', ');
}

// ---------- indicateurs ----------
export function metrics(cid = S.clientId) {
  const ctrls = controlsOf(cid);
  const applicable = ctrls.filter((k) => !isNA(k.statut));
  const assessed = applicable.filter((k) => k.statut !== ST.NE);
  const conform = assessed.filter((k) => k.statut === ST.OK).length;
  const partial = assessed.filter((k) => k.statut === ST.PA).length;
  const risks = risksOf(cid), acts = actionsOf(cid);
  return {
    ctrls, applicable, assessed, conform, partial,
    ko: assessed.filter((k) => k.statut === ST.KO).length,
    notEval: applicable.length - assessed.length,
    score: applicable.length ? Math.round(100 * (conform + .5 * partial) / applicable.length) : 0,
    coverage: applicable.length ? Math.round(100 * assessed.length / applicable.length) : 0,
    verified: assessed.length ? Math.round(100 * conform / assessed.length) : 0,
    risks: risks.length, critical: risks.filter((r) => riskScore(r) >= 15).length,
    actions: acts.length, done: acts.filter((a) => a.statut === 'Terminée').length,
    overdue: acts.filter((a) => a.statut !== 'Terminée' && isOverdue(a.echeance)).length,
  };
}
export function domainStats(cid = S.clientId) {
  const ctrls = controlsOf(cid);
  return CAT.DOMAINS.map((d) => {
    const all = ctrls.filter((k) => k.domaine === d);
    const app = all.filter((k) => !isNA(k.statut));
    const ok = app.filter((k) => k.statut === ST.OK).length, pa = app.filter((k) => k.statut === ST.PA).length;
    return { domain: d, total: all.length, applicable: app.length, ok, partial: pa, ko: app.filter((k) => k.statut === ST.KO).length, unevaluated: app.filter((k) => k.statut === ST.NE).length, conformPct: app.length ? 100 * ok / app.length : 0, maturity: app.length ? (ok + .5 * pa) / app.length : 0 };
  });
}
export function statusCounts(cid = S.clientId) {
  const c = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  controlsOf(cid).forEach((k) => c[k.statut]++);
  return c;
}
// Tendance sur 12 mois, reconstituée à rebours depuis l'historique des états
export function trend12(cid = S.clientId) {
  const ctrls = controlsOf(cid);
  const hist = S.db.history.filter((x) => x.clientId === cid && x.champ === 'État' && x.oldS).map((x) => ({ ...x, d: parseDate(x.at) })).filter((x) => x.d).sort((a, b) => b.ts - a.ts);
  const now = new Date(); const out = [];
  for (let off = 11; off >= 0; off--) {
    const cut = off === 0 ? new Date(now) : new Date(now.getFullYear(), now.getMonth() - off + 1, 0, 23, 59, 59);
    const snap = new Map(ctrls.map((k) => [k.id, k.statut]));
    for (const x of hist) if (x.ts > cut.getTime() && snap.has(x.controlId)) snap.set(x.controlId, x.oldS);
    const app = [...snap.values()].filter((v) => v !== ST.NA);
    out.push({ date: cut, rate: app.length ? 100 * app.filter((v) => v === ST.OK).length / app.length : 0 });
  }
  return { series: out, hasHistory: hist.length > 0 };
}

// ---------- recommandations ----------
export function recommendations(cid = S.clientId) {
  const res = []; if (!cid) return res;
  const assets = nodesOf(cid), risks = risksOf(cid);
  const todo = controlsOf(cid).filter((k) => k.statut === ST.KO || k.statut === ST.PA);
  [...risks].sort((a, b) => riskScore(b) - riskScore(a)).slice(0, 8).forEach((r) => {
    const sc = riskScore(r); if (sc < 12) return;
    let adv = `Risque coté ${sc}/25 : ${r.scenario}. Vérifier les mesures existantes, le propriétaire, les preuves et le traitement.`;
    if (r.traitement) adv += ` Traitement déclaré : ${r.traitement}.`;
    res.push({ id: 'r' + r.id, dom: 'Risques prioritaires', title: 'Traiter : ' + String(r.scenario).slice(0, 90), advice: adv, ref: 'EBIOS RM' });
  });
  assets.forEach((n) => {
    if (/internet|public|externe/i.test(n.exposure || '')) res.push({ id: 'a' + n.id, dom: 'Exposition des actifs', title: 'Sécuriser : ' + String(n.label).slice(0, 90), advice: `Équipement ${n.label} (${n.kind}, ${n.vendor || 'fabricant non renseigné'}) exposé : vérifier filtrage, mises à jour, authentification, supervision et sauvegarde. VLAN : ${n.zone || 'non défini'}.`, ref: 'ANSSI' });
  });
  const stop = new Set(['gestion', 'sécurité', 'définies', 'documentés', 'appliquée', 'réalisé']);
  const sorted = [...risks].sort((a, b) => riskScore(b) - riskScore(a));
  for (const k of todo) {
    let adv = CAT.CONTROL_ADVICE[k.intitule] || 'Identifier la cause de l’écart, vérifier les preuves, désigner un responsable et définir une action mesurable.';
    const kinds = new Set(CAT.DOMAIN_KINDS[k.domaine] || []);
    let relevant = assets.filter((n) => kinds.has(n.kind));
    const blob = (k.intitule + ' ' + adv).toLowerCase();
    if (/sauvegard|backup|restaur|rto|rpo|continuité|reprise/.test(blob)) {
      const bk = assets.filter((n) => /sauvegard|backup|veeam|acronis|commvault|rubrik|cohesity|nakivo|synology|repository|restaur/i.test([n.kind, n.label, n.vendor, n.zone].join(' ')));
      if (bk.length) {
        const m = new Map([...bk, ...relevant].map((n) => [n.id, n])); relevant = [...m.values()];
        adv += ' Solutions de sauvegarde recensées dans la cartographie : ' + bk.slice(0, 5).map((n) => n.label).join(', ') + '. Vérifier leur périmètre, leur isolation et les tests de restauration ; leur présence ne suffit pas à prouver la conformité.';
      }
    }
    if (relevant.length) {
      adv += ' Actifs à examiner : ' + relevant.slice(0, 5).map((n) => `${n.label} (${n.vendor || n.kind}, ${n.zone})`).join(', ') + '.';
      if (relevant.some((n) => /fortinet/i.test(n.vendor || '') || /fortigate/i.test(n.label || '')) && ['Protection technique', 'Détection et incidents', 'Identités et accès'].includes(k.domaine)) adv += ' Pour les pare-feu Fortinet déclarés, vérifier avec le réseau les politiques, VPN, logs et accès administrateur.';
    } else if (assets.length) adv += ' Aucun équipement directement associé à ce contrôle n’a été identifié ; vérifier le lien avec les actifs cartographiés.';
    else adv += ' Aucun équipement cartographié : compléter les actifs et leurs zones.';
    const kw = new Set((k.intitule.toLowerCase().match(/[a-zà-ÿ]{5,}/g) || []).filter((w) => !stop.has(w)));
    const rel = sorted.filter((r) => [...kw].some((w) => r.scenario.toLowerCase().includes(w)));
    if (rel.length) adv += ` Risque associé à vérifier : ${rel[0].scenario} (score indicatif ${riskScore(rel[0])}/25).`;
    else if (sorted.length) adv += ` ${sorted.length} risque(s) enregistré(s), sans correspondance textuelle confirmée avec ce contrôle : rapprocher manuellement.`;
    if (k.domaine === 'NIS2') adv += ' Pour ce point NIS2, documenter la procédure correspondante, son responsable, son test et la preuve de mise en œuvre.';
    else if (k.domaine === 'DORA') adv += ' Pour ce point DORA, identifier la fonction TIC concernée, son responsable, le contrôle et les preuves de test.';
    else if (k.statut === ST.KO) adv += ' Écart non conforme : définir une mesure corrective, une échéance et un test de clôture.';
    else adv += ' Contrôle partiel : compléter la mesure déjà engagée et fournir la preuve manquante.';
    res.push({ id: 'k' + k.id, dom: k.domaine, title: k.intitule, advice: adv, ref: shortRef(k.ref, k.domaine), state: k.statut });
  }
  return res;
}

// ---------- synthèse / revue rapide ----------
export function regulatorySummary(cid = S.clientId) {
  const c = client(cid); const lines = []; if (!c) return lines;
  for (const [name, on] of [['NIS2', c.nis2], ['DORA', c.dora]]) {
    if (!on) continue;
    const rows = controlsOf(cid).filter((k) => k.domaine === name);
    const n = (s) => rows.filter((k) => k.statut === s).length;
    lines.push({ t: 'text', text: `${name} — ${rows.length} contrôles : ${n(ST.OK)} conformes avec preuve, ${n(ST.PA)} partiels, ${n(ST.KO)} non conformes, ${n(ST.NE)} non évalués.` });
    rows.filter((k) => k.statut === ST.PA || k.statut === ST.KO).forEach((k) => lines.push({ t: 'warn', text: `À traiter [${k.statut}] : ${k.intitule}`, sub: true }));
    lines.push({ t: 'muted', text: 'Applicabilité déclarée par le client ; évaluation juridique et conformité à confirmer.', sub: true });
  }
  return lines;
}
export function quickReport(cid = S.clientId) {
  const c = client(cid); if (!c) return [];
  const m = metrics(cid), ds = domainStats(cid);
  const L = []; const p = (t, text, extra) => L.push({ t, text, ...extra });
  const total = m.ctrls.length, na = total - m.applicable.length;
  p('title', `Revue rapide — ${c.nom}`);
  p('muted', `Mise à jour : ${new Date().toLocaleString('fr-FR')}`);
  p('text', `Diagnostic : ${m.assessed.length}/${total} contrôles évalués (${total ? Math.round(100 * m.assessed.length / total) : 0} %). ${m.notEval} non évalués ; ${na} non applicables déclarés.`);
  p('text', m.assessed.length ? `Parmi les contrôles évalués : ${m.conform}/${m.assessed.length} conformes avec preuve (${m.verified} %), ${m.partial} partiels et ${m.ko} non conformes.` : 'Aucun contrôle évalué : impossible de conclure sur le niveau de maîtrise.');
  p('text', m.actions ? `Plan d’action : ${m.done}/${m.actions} actions terminées ; ${m.actions - m.done} restent ouvertes, dont ${m.overdue} en retard.` : 'Plan d’action : aucune action enregistrée.');
  p('text', m.risks ? `Risques : ${m.risks} scénarios enregistrés, dont ${m.critical} avec un score brut élevé (≥ 15/25).` : 'Risques : aucun scénario enregistré ; le diagnostic des risques reste à réaliser.');
  p('h', 'SYNTHÈSE PAR DOMAINE');
  ds.forEach((d) => {
    const sub = m.ctrls.filter((k) => k.domaine === d.domain);
    const ev = sub.filter((k) => !isNA(k.statut) && k.statut !== ST.NE);
    const un = sub.filter((k) => k.statut === ST.NE);
    const bad = ev.filter((k) => k.statut === ST.KO || k.statut === ST.PA);
    if (!ev.length) { p('dom', `${d.domain} : non évalué (${un.length} contrôles à examiner).`, { domain: d.domain, pct: null }); return; }
    const pct = Math.round(100 * d.ok / ev.length);
    let msg = `${pct} % des contrôles évalués sont conformes avec preuve (${d.ok}/${ev.length}).`;
    if (bad.length) msg += ` ${bad.length} point(s) à corriger, notamment : ${bad.slice(0, 2).map((k) => k.intitule).join(', ')}.`;
    else if (!un.length) msg += ' Aucun écart relevé sur les contrôles retenus.';
    if (un.length) msg += ` ${un.length} contrôle(s) restent à évaluer.`;
    p('dom', msg, { domain: d.domain, pct });
  });
  p('h', 'POINTS D’ATTENTION');
  if (m.overdue) p('warn', `Prioriser les ${m.overdue} actions en retard.`);
  if (m.critical) p('warn', `Arbitrer les ${m.critical} scénarios de risque à score élevé.`);
  if (m.notEval) p('text', `Finaliser les ${m.notEval} évaluations restantes avant de conclure.`);
  if (!(m.overdue || m.critical || m.notEval || m.ko || m.partial)) p('good', 'Poursuivre la surveillance et vérifier périodiquement les preuves.');
  const reg = regulatorySummary(cid);
  if (reg.length) { p('h', 'SUIVI NIS2 / DORA'); L.push(...reg); }
  p('muted', 'Limite : les indicateurs sont fondés sur les saisies et preuves déclarées. Ils ne certifient ni ISO 27001, ni NIS2, ni DORA. Un pourcentage de contrôles conformes ne mesure pas le pourcentage de travail effectué.');
  return L;
}
export const linesToText = (L) => L.map((l) => (l.t === 'h' ? '\n' + l.text : (l.sub ? '  ' : '') + l.text)).join('\n');

// ---------- cartographie : utilitaires ----------
export const OS_FAMILIES = ['Windows', 'Linux', 'Hyperviseur', 'Autre'];
// Systèmes proposés par défaut ; eol = plus supporté par l'éditeur (état décembre 2026, modifiable dans la bibliothèque)
export const OS_DEFAULTS = {
  Windows: [['Windows Server 2025'], ['Windows Server 2022'], ['Windows Server 2019'], ['Windows Server 2016'], ['Windows Server 2012 R2', 1], ['Windows Server 2012', 1], ['Windows Server 2008 R2', 1], ['Windows Server 2008', 1], ['Windows Server 2003', 1], ['Windows 11'], ['Windows 10 LTSC 2021'], ['Windows 10 LTSC 2019'], ['Windows 10 (22H2)', 1], ['Windows 8.1', 1], ['Windows 7', 1], ['Windows XP', 1]],
  Linux: [['Debian 13'], ['Debian 12'], ['Debian 11', 1], ['Debian 10', 1], ['Ubuntu 24.04 LTS'], ['Ubuntu 22.04 LTS'], ['Ubuntu 20.04 LTS', 1], ['Ubuntu 18.04 LTS', 1], ['Red Hat Enterprise Linux 9'], ['Red Hat Enterprise Linux 8'], ['Red Hat Enterprise Linux 7', 1], ['Rocky Linux 9'], ['Rocky Linux 8'], ['AlmaLinux 9'], ['AlmaLinux 8'], ['CentOS Stream 9'], ['CentOS 8', 1], ['CentOS 7', 1], ['SUSE Linux Enterprise 15'], ['openSUSE Leap 15.6'], ['Oracle Linux 9'], ['Oracle Linux 8'], ['Amazon Linux 2023'], ['Amazon Linux 2', 1], ['Alpine Linux'], ['Fedora'], ['Kali Linux']],
  Hyperviseur: [['VMware ESXi 8.0'], ['VMware ESXi 7.0', 1], ['VMware ESXi 6.7', 1], ['VMware ESXi 6.5', 1], ['Proxmox VE 9'], ['Proxmox VE 8'], ['Proxmox VE 7', 1], ['Microsoft Hyper-V (Windows Server 2022)'], ['Microsoft Hyper-V (Windows Server 2019)'], ['XCP-ng 8.3'], ['Nutanix AHV']],
  Autre: [['macOS'], ['FreeBSD'], ['pfSense'], ['OPNsense'], ['FortiOS'], ['Cisco IOS / IOS XE'], ['Android'], ['iOS'], ['Autre']],
};
// Bibliothèque des systèmes (commune à tous les clients) : { famille: [{ name, eol }] }
export function osLib() {
  if (!S.db.oslib || typeof S.db.oslib !== 'object') S.db.oslib = Object.fromEntries(OS_FAMILIES.map((f) => [f, OS_DEFAULTS[f].map(([name, eol]) => ({ name, eol: !!eol }))]));
  OS_FAMILIES.forEach((f) => { if (!Array.isArray(S.db.oslib[f])) S.db.oslib[f] = []; });
  return S.db.oslib;
}
export const osNames = (family) => (osLib()[family] || []).map((o) => o.name);
export function osIsEOL(name) {
  const v = String(name || '').trim().toLowerCase(); if (!v) return false;
  return OS_FAMILIES.some((f) => (osLib()[f] || []).some((o) => o.eol && o.name.toLowerCase() === v));
}
export const OS_KINDS = ['Serveur', 'Poste', 'Hyperviseur'];
export const VM_FIELDS = [{ k: 'nom', l: 'Nom' }, { k: 'ip', l: 'IP' }, { k: 'os', l: 'OS' }];
export const vmFieldsOf = (n) => (Array.isArray(n.vmFields) && n.vmFields.length ? n.vmFields : VM_FIELDS);
export const vmOutdated = (vm) => !!(vm && (vm.outdated || osIsEOL(vm.os)));
export const nodeOutdated = (n) => !!(n && (n.outdated || osIsEOL(n.osVersion)));

// ---------- cartographies multiples ----------
export const mapsOf = (cid = S.clientId) => (S.db.maps || []).filter((x) => x.clientId === cid);
// Garantit au moins une cartographie et rattache les éléments existants à la première
export function ensureMaps(cid = S.clientId) {
  if (!Array.isArray(S.db.maps)) S.db.maps = [];
  let list = mapsOf(cid); let changed = false;
  if (!list.length) { S.db.maps.push({ id: nid('map'), clientId: cid, name: 'Cartographie principale' }); list = mapsOf(cid); changed = true; }
  const def = list[0].id; const ids = new Set(list.map((x) => x.id));
  for (const k of ['nodes', 'edges', 'groups']) S.db[k].forEach((x) => { if (x.clientId === cid && !ids.has(x.mapId)) { x.mapId = def; changed = true; } });
  return { list, changed };
}
export function currentMapId(cid = S.clientId) {
  const { list } = ensureMaps(cid); S.db.ui.maps = S.db.ui.maps || {};
  const cur = S.db.ui.maps[cid]; return list.some((x) => x.id === cur) ? cur : list[0].id;
}
export const setCurrentMap = (mid, cid = S.clientId) => { S.db.ui.maps = S.db.ui.maps || {}; S.db.ui.maps[cid] = mid; commit(true); };

// ---------- adresses IP (IPv4, IPv6, CIDR, ports, jokers) ----------
const V4 = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|0?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|0?\d?\d|[x*])(?:\/(?:3[0-2]|[12]?\d))?(?::\d{1,5})?(?!\d|\.\d)/gi;
const V6C = /(?<![0-9A-Za-z:.])(?:[0-9A-Fa-f]{0,4}:){2,7}(?:(?:\d{1,3}\.){3}\d{1,3}|[0-9A-Fa-f]{0,4})(?:%[\w.-]+)?(?:\/\d{1,3})?(?![0-9A-Za-z:.])/g;
export function isIPv6(s) {
  let a = String(s).replace(/\/\d{1,3}$/, '').replace(/%[\w.-]+$/, '');
  if (!/[0-9A-Fa-f]/.test(a) || (a.match(/::/g) || []).length > 1) return false;
  let tail = 0; const m4 = a.match(/:((?:\d{1,3}\.){3}\d{1,3})$/);
  if (m4) { if (m4[1].split('.').some((o) => +o > 255)) return false; a = a.slice(0, -m4[1].length) + '0'; tail = 1; }
  const parts = a.split('::');
  const grp = (x) => (x === '' ? [] : x.split(':'));
  const g = parts.flatMap(grp); if (g.some((x) => !/^[0-9A-Fa-f]{1,4}$/.test(x))) return false;
  const n = g.length + tail;
  return parts.length === 2 ? n <= 7 : n === 8;
}
// Renvoie les plages [début, fin] des adresses IP trouvées dans un texte
export function findIPs(text) {
  const t = String(text || ''), out = [];
  for (const m of t.matchAll(V6C)) if (isIPv6(m[0])) out.push([m.index, m.index + m[0].length]);
  for (const m of t.matchAll(V4)) { if (!out.some(([a, b]) => m.index < b && m.index + m[0].length > a)) out.push([m.index, m.index + m[0].length]); }
  return out.sort((a, b) => a[0] - b[0]);
}
export const hasIP = (text) => findIPs(text).length > 0;

export function nodeRows(n) {
  const r = [String(n.label)];
  const os = n.osVersion || n.osFamily;
  [['Type', n.kind], ['Rôle', n.role], [OS_KINDS.includes(n.kind) ? 'Modèle' : 'Fabricant / Techno', n.vendor], ['OS', os], ['IP', n.ip], ['VLAN', n.zone], ['Exposition', n.exposure]].forEach(([t, v]) => { if (String(v || '').trim()) r.push(`${t} : ${v}`); });
  return r;
}
export const vmRow = (n, vm) => vmFieldsOf(n).map((f) => String(vm?.[f.k] || '').trim()).filter(Boolean).join('  ·  ') || '—';
export const isHyper = (n) => n && n.kind === 'Hyperviseur';
// Taille naturelle (contenu) d'un équipement
export function nodeNatural(n) {
  const rows = nodeRows(n);
  let w = Math.max(220, Math.min(450, Math.max(...rows.map((r) => r.length)) * 7.5 + 30));
  let hh = Math.max(65, 28 + rows.length * 22);
  if (isHyper(n)) { const vms = n.vms || []; w = Math.max(w, Math.min(520, Math.max(0, ...vms.map((v) => vmRow(n, v).length)) * 7 + 70)); hh += 14 + vms.length * 34 + 34; }
  return [w, hh];
}
export function nodeDims(n) {
  const [w, hh] = nodeNatural(n);
  return [n.w > 0 ? n.w : w, n.h > 0 ? n.h : hh];
}

// ---------- données de démonstration ----------
export function seedDemo() {
  const id = createClient({ nom: 'Atelier Delmas Industries', ville: 'Lyon', secteur: 'Industrie manufacturière', taille: '420', dsi: 'Camille Renard', nis2: true, dora: false });
  const cs = controlsOf(id); let seed = 7;
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  const labels = ['Conforme', 'Conforme', 'Conforme', 'En cours', 'En cours', 'Non conforme', 'Non évalué', 'Autre'];
  cs.forEach((k, i) => { if (i % 4 === 3 && rnd() < .5) return; const l = labels[Math.floor(rnd() * labels.length)]; if (l !== 'Non évalué') setControlStatus(k.id, l); });
  const people = [['Camille Renard', 'DSI'], ['Mehdi Haddad', 'Responsable infrastructure'], ['Sophie Lambert', 'DPO'], ['Julien Moreau', 'Directeur des opérations']];
  people.forEach(([nom, role]) => S.db.personas.push({ id: nid('persona'), clientId: id, nom, role }));
  const risks = [['Ransomware chiffrant les serveurs de production', 5, 4, 'Segmenter et isoler les sauvegardes', 'Mehdi Haddad'], ['Compromission d’un compte administrateur', 5, 3, 'Déployer le MFA et un coffre à secrets', 'Camille Renard'], ['Indisponibilité du site principal', 4, 2, 'Finaliser le PCA et tester la bascule', 'Julien Moreau'], ['Fuite de données personnelles RH', 4, 3, 'Chiffrer et revoir les accès RH', 'Sophie Lambert'], ['Intrusion via un prestataire de maintenance OT', 4, 4, 'Contrôler les accès tiers', 'Mehdi Haddad'], ['Perte d’un poste nomade non chiffré', 2, 4, 'Chiffrer les postes', 'Camille Renard'], ['Phishing ciblant la direction financière', 3, 5, 'Sensibilisation et filtrage', 'Camille Renard']];
  risks.forEach(([scenario, impact, vr, traitement, proprietaire]) => S.db.risks.push({ id: nid('risk'), clientId: id, scenario, impact, vraisemblance: vr, traitement, proprietaire }));
  const d = (n) => { const t = new Date(); t.setDate(t.getDate() + n); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
  const acts = [['Déployer le MFA sur les accès VPN et la messagerie', 'Critique', 'Camille Renard', d(-6), 'En cours', 'Risque #2'], ['Isoler les sauvegardes de la production', 'Haute', 'Mehdi Haddad', d(12), 'En cours', 'Risque #1'], ['Rédiger et valider la PSSI', 'Haute', 'Camille Renard', d(30), 'À faire', ''], ['Réaliser un test de restauration complet', 'Haute', 'Mehdi Haddad', d(-14), 'À faire', 'Risque #1'], ['Cartographier les flux OT', 'Moyenne', 'Julien Moreau', d(45), 'Bloquée', 'Risque #5'], ['Campagne de sensibilisation phishing', 'Moyenne', 'Sophie Lambert', d(-30), 'Terminée', 'Risque #7'], ['Inventaire des prestataires critiques', 'Basse', 'Sophie Lambert', d(-3), 'Terminée', '']];
  acts.forEach(([action, priorite, responsable, echeance, statut, reference]) => S.db.actions.push({ id: nid('action'), clientId: id, action, priorite, responsable, echeance, statut, reference }));
  const N = (kind, label, vendor, zone, exposure, x, y) => { const o = { id: nid('node'), clientId: id, kind, label, vendor, zone, exposure, x, y, color: '', icon: '' }; S.db.nodes.push(o); return o; };
  const g = { id: nid('group'), clientId: id, label: 'Site principal', kind: 'Site', x: 40, y: 30, w: 980, h: 790, color: '#dcebf6', icon: 'building' }; S.db.groups.push(g);
  const g2 = { id: nid('group'), clientId: id, label: 'VLAN Production OT', kind: 'VLAN', x: 1100, y: 330, w: 420, h: 260, color: '#f9e3e1', icon: '' }; S.db.groups.push(g2);
  const cloud = N('Cloud', 'Microsoft 365', 'Microsoft', 'SaaS', 'Internet', 1120, 60);
  const fw = N('Pare-feu', 'FortiGate 100F', 'Fortinet', 'DMZ', 'Internet', 400, 70);
  const sw = N('Switch', 'Cœur de réseau', 'HPE Aruba', 'VLAN 10', 'Interne', 430, 250);
  const ad = N('AD / IAM', 'Active Directory', 'Microsoft', 'VLAN 20', 'Interne', 90, 250);
  const srv = N('Hyperviseur', 'Cluster VMware', 'Dell PowerEdge R750', 'VLAN 20', 'Interne', 90, 430);
  Object.assign(srv, { ip: '10.0.20.5', role: 'Virtualisation des serveurs', osFamily: 'Hyperviseur', osVersion: 'VMware ESXi 7.0', vmFields: VM_FIELDS.map((f) => ({ ...f })), vms: [{ nom: 'SRV-ERP01', ip: '10.0.20.21', os: 'Windows Server 2019' }, { nom: 'SRV-FIC01', ip: '10.0.20.22', os: 'Windows Server 2012 R2' }, { nom: 'SRV-WEB01', ip: '10.0.20.30', os: 'Debian 12' }] });
  Object.assign(fw, { ip: '10.0.0.1' }); Object.assign(ad, { ip: '10.0.20.10', kind: 'AD / IAM' });
  const bk = N('Sauvegarde', 'Veeam Backup', 'Veeam', 'VLAN 30', 'Interne', 560, 470);
  const ot = N('OT / industriel', 'Automates ligne 2', 'Siemens', 'VLAN 90', 'Prestataire', 1150, 440);
  [[cloud, fw, 'VPN / HTTPS'], [fw, sw, ''], [sw, ad, ''], [sw, srv, ''], [sw, bk, 'Sauvegarde'], [sw, ot, 'Filtré']].forEach(([a, b, label]) => S.db.edges.push({ id: nid('edge'), clientId: id, source: 'n' + a.id, target: 'n' + b.id, label, color: '#667c91', style: label === 'Filtré' ? 'Pointillé' : 'Simple', arrow: label ? 'Fin' : 'Aucune' }));
  const pr = S.db.profile[id] = {};
  pr['Quel est le métier principal ?'] = 'Fabrication de pièces mécaniques de précision';
  pr['Combien de collaborateurs ?'] = '420'; pr['Un RSSI est-il nommé ?'] = 'Non, rôle porté par le DSI'; pr['Le MFA est-il activé pour tous ?'] = 'Partiellement (administrateurs uniquement)';
  commit();
  return id;
}
