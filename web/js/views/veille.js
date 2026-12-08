// Veille sécurité : alertes publiques (CERT-FR, CERT Santé, CCB, CERT-EU, CISA KEV), notées sur 10,
// classées par technologie et rapprochées de l'inventaire du client (cartographie, profil, technologies déclarées).
import { h, debounce, stamp, pad } from '../util.js';
import { icon } from '../icons.js';
import { api } from '../api.js';
import { S, nid, commit, client, nodesOf, audit } from '../store.js';
import { toast, btn, seg, empty, modal, popover, Select, section, toggle, badge } from '../ui.js';
import { buildInventory, assess, filterItems, sortItems, actionFor, STATUS } from '../veillematch.js';

let st = null, err = null, loading = null;
let f = { q: '', status: 'all', cat: '', days: 30, min: 0, level: '', sort: 'date' };
const open = new Set();

const LEVEL = { alerte: 'Alerte de sécurité', avis: 'Avis de sécurité', vuln: 'Vulnérabilité' };
const scoreColor = (s) => (s >= 9 ? '#ff453a' : s >= 7 ? '#ff9f0a' : s >= 4 ? '#ffcc00' : '#30d158');
const frDate = (iso) => (iso && iso.length >= 10 ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const ago = (t) => { if (!t || t.startsWith('0001')) return 'jamais'; const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.floor(m / 60)} h ${pad(m % 60)}` : `le ${new Date(t).toLocaleDateString('fr-FR')}`; };
const inMin = (t) => { const m = Math.round((new Date(t) - Date.now()) / 60000); return m <= 0 ? 'imminente' : `dans ${m} min`; };
const ext = (href, label) => h('a.vlink', { href, target: '_blank', rel: 'noopener noreferrer' }, label, h('span', { html: icon('arrow') }));

function vdata(cid = S.clientId) {
  S.db.veille ||= {};
  if (cid == null) return { tech: [], absent: [], marks: {} };
  const d = (S.db.veille[cid] ||= { tech: [], absent: [], marks: {} });
  d.tech ||= []; d.absent ||= []; d.marks ||= {};
  return d;
}
function inventory() {
  const cid = S.clientId; if (cid == null) return null;
  const d = vdata();
  return buildInventory({ nodes: nodesOf(cid).flatMap((n) => [n, ...(n.kind === 'Hyperviseur' ? (n.vms || []).filter((v) => v.nom || v.os).map((v) => ({ label: v.nom || 'VM', vendor: '', osVersion: v.os || '', kind: 'Machine virtuelle', exposure: n.exposure })) : [])]), edges: S.db.edges.filter((e) => e.clientId === cid), profile: S.db.profile[cid] || {}, tech: d.tech, absent: d.absent });
}
async function load() {
  if (!loading) loading = api.veille().then((r) => { st = r; err = null; }).catch((e) => { err = e.message; }).finally(() => { loading = null; });
  return loading;
}

// ---------- technologies déclarées ----------
function techModal(onDone) {
  const d = vdata(); const c = client();
  const chipList = (arr, cls) => {
    const box = h('div.chips', { style: { minHeight: '34px' } });
    const draw = () => box.replaceChildren(...(arr.length ? arr.map((t) => h('span.chip', { class: cls }, t, h('button', { type: 'button', 'aria-label': 'Retirer', html: icon('x'), onclick: () => { arr.splice(arr.indexOf(t), 1); commit(); draw(); } }))) : [h('span.hint', 'Aucune')]));
    draw(); return { box, draw };
  };
  const adder = (arr, list, ph) => {
    const inp = h('input.input', { placeholder: ph });
    const add = () => { inp.value.split(/[;,\n]/).map((x) => x.trim()).filter(Boolean).forEach((x) => { if (!arr.some((y) => y.toLowerCase() === x.toLowerCase())) arr.push(x); }); inp.value = ''; commit(); list.draw(); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    return h('div.row', { 'data-noenter': '' }, inp, btn('Ajouter', { sm: true, icon: 'plus', onClick: add }));
  };
  const pres = chipList(d.tech, 'on'), abs = chipList(d.absent, '');
  const inv = inventory();
  const nodes = inv.entries.filter((e) => e.src === 'Cartographie');
  const body = h('div.stack', { style: { gap: '14px' } },
    h('p.hint', 'Le statut « Concerné / À vérifier / Non concerné » est calculé sur ce poste à partir de la cartographie (équipements, fabricants, flux), des réponses du profil et des listes ci-dessous. Rien n’est envoyé sur Internet.'),
    h('div.field', h('label', 'Technologies présentes (logiciels, versions, protocoles)'), pres.box, adder(d.tech, pres, 'Ex. : nginx, Windows Server 2022, OpenSSH, PHP 8, Exchange… (virgules acceptées)')),
    h('div.field', h('label', 'Technologies absentes du SI (pour conclure « Non concerné »)'), abs.box, adder(d.absent, abs, 'Ex. : Citrix, Ivanti, SharePoint')),
    h('div.field', h('label', `Équipements repris de la cartographie (${nodes.length})`), nodes.length ? h('div.chips', ...nodes.slice(0, 40).map((e) => h('span.chip', e.label + (e.exposure === 'Internet' ? ' · Internet' : '')))) : h('span.hint', 'Aucun équipement cartographié : complète l’onglet Cartographie pour un rapprochement fiable.')));
  modal({ title: 'Technologies du SI', sub: c ? c.nom : '', body, wide: true, actions: [{ label: 'Fermer', kind: 'primary', onClick: () => { onDone(); } }], onClose: onDone });
}

// ---------- sources ----------
function sourcesPop(anchor, rerender) {
  const tg = toggle(st.enabled, async (on) => { try { await api.veilleConfig(on); toast(on ? 'Veille activée : collecte en cours' : 'Veille désactivée : plus aucune requête sortante'); await load(); rerender(); } catch (e) { toast(e.message, 'err'); } });
  popover(h('div.vsrc',
    h('div.toggle-row', tg, h('b', 'Veille automatique (toutes les heures)')),
    h('div.hint', { style: { margin: '6px 0 10px' } }, 'Requêtes en HTTPS vers ces sites uniquement ; aucune donnée client n’est transmise.'),
    ...st.sources.map((s) => h('div.vsrc-row', h('span.dot', { style: { background: !s.at || s.at.startsWith('0001') ? 'var(--gray)' : s.ok ? 'var(--green)' : 'var(--red)' } }),
      h('div.grow', ext(s.home, s.name), h('small', !s.at || s.at.startsWith('0001') ? 'pas encore interrogée' : s.ok ? `${s.count} élément(s) · ${ago(s.at)}` : `Erreur : ${s.err} · ${ago(s.at)}`)))),
    h('div.vsrc-row', h('span.dot', { style: { background: 'var(--accent)' } }), h('div.grow', ext('https://nvd.nist.gov/', 'NVD (NIST) · scores CVSS'), h('small', st.nvdPending ? `${st.nvdPending} CVE en attente de note (5 requêtes / 30 s)` : 'notes à jour')))), anchor, { align: 'right', width: 380 });
}

// ---------- ligne d'alerte ----------
function row(it, a, ctx, redraw) {
  const isOpen = open.has(it.id);
  const ring = h('div.vscore', { style: { '--c': scoreColor(it.score) }, title: `Note ${String(it.score).replace('.', ',')}/10 — ${it.basis}` }, h('b', String(it.score.toFixed(1)).replace('.', ',')), h('small', '/10'));
  const srcs = [...new Map(it.sources.map((s) => [s.name.split(' · ')[0], s])).values()];
  const head = h('button.vrow-h', { type: 'button', 'aria-expanded': String(isOpen), onclick: () => { isOpen ? open.delete(it.id) : open.add(it.id); el.replaceWith(row(it, a, ctx, redraw)); } },
    h('div.vdate', h('b', frDate(it.date)), it.upd !== it.date && h('small', 'màj ' + frDate(it.upd))),
    ring,
    h('div.vmain',
      h('div.vkick', h('span', { class: 'lv-' + it.level }, LEVEL[it.level]), it.updated && h('span.vtag', 'Mise à jour'), it.closed && h('span.vtag', 'Clôturée'), (it.kev || it.exploited) && h('span.vtag.kev', 'Exploitée'), it.ransom && h('span.vtag.kev', 'Rançongiciel')),
      h('div.vtitle', it.title),
      h('div.vchips', h('span.vchip.p', { title: it.tech }, h('b', it.product), ' — ', it.tech), h('span.vchip', it.cat), it.ncve > 0 && h('span.vchip', `${it.ncve} CVE`), h('span.vchip.s', srcs.map((s) => s.name.split(' · ')[0].replace(' (ANS)', '').replace(' (CERT.be)', '').replace(' (failles exploitées)', '')).join(' · ')))),
    a ? h('div.vst', badge(STATUS[a.st].label + (a.manual ? ' ✎' : ''), STATUS[a.st].cls, true), a.exposed && a.st !== 'n' && a.st !== 'd' && h('small.vexp', 'Exposé Internet')) : h('div.vst'),
    h('i.vfold', { html: icon(isOpen ? 'chevd' : 'chevr') }));
  const el = h('div.vrow', { class: a ? 'st-' + a.st : '' }, head);
  if (isOpen) el.append(detail(it, a, ctx, redraw));
  return el;
}

function detail(it, a, ctx, redraw) {
  const left = h('div.vcol');
  if (it.summary) left.append(h('h4', 'Résumé'), h('p', it.summary));
  if (it.risks && it.risks.length) left.append(h('h4', 'Risques'), h('div.chips', ...it.risks.map((r) => h('span.chip', r))));
  if (it.affected && it.affected.length) left.append(h('h4', 'Systèmes affectés'), h('ul.vul', ...it.affected.slice(0, 12).map((x) => h('li', x)), it.affected.length > 12 && h('li.muted', `… et ${it.affected.length - 12} autre(s)`)));
  else if (it.prods && it.prods.length) left.append(h('h4', 'Produits'), h('div.chips', ...it.prods.map((p) => h('span.chip', p))));
  if (it.cves && it.cves.length) {
    left.append(h('h4', `CVE (${it.ncve})${it.cvssKnown < it.ncve ? ` · ${it.cvssKnown} notée(s) à ce jour` : ''}`),
      h('div.vcves', ...it.cves.slice(0, 40).map((c) => h('span.vcve', { title: c.vector || 'Score CVSS non encore publié' }, ext('https://nvd.nist.gov/vuln/detail/' + c.id, c.id), c.score ? h('b', { style: { color: scoreColor(c.score) } }, String(c.score).replace('.', ',')) : h('small', 'n.c.'), c.kev && h('em', 'KEV'))), it.ncve > 40 && h('span.hint', `… ${it.ncve - 40} de plus`)));
  }
  left.append(h('h4', 'Note sur 10'), h('p.hint', `${String(it.score).replace('.', ',')}/10 (${it.sev}) : ${it.basis}.`));
  const right = h('div.vcol.vside');
  if (a) {
    right.append(h('h4', 'Mon SI est-il concerné ?'), h('div', badge(STATUS[a.st].label + (a.manual ? ' (manuel)' : ''), STATUS[a.st].cls, true)), h('ul.vul', ...a.why.map((w) => h('li', w))));
    const d = vdata(); const mark = d.marks[it.id];
    const set = (stv) => {
      if (stv) d.marks[it.id] = { st: stv, at: stamp(), note: (mark && mark.note) || '' }; else delete d.marks[it.id];
      audit('veille.statut', `${it.title} : ${stv ? STATUS[stv].label : 'statut automatique'}`);
      redraw();
    };
    right.append(h('div.vbtns', ...['c', 'n', 'd'].map((k) => h('button.chip', { type: 'button', class: mark && mark.st === k ? 'on' : '', onclick: () => set(mark && mark.st === k ? null : k) }, STATUS[k].label)), mark && h('button.chip', { type: 'button', onclick: () => set(null) }, 'Automatique')));
    if (mark) { const note = h('input.input', { value: mark.note || '', placeholder: 'Justification (version, correctif appliqué, ticket…)' }); note.oninput = debounce(() => { mark.note = note.value.trim(); commit(true); }, 400); right.append(note); }
    right.append(btn('Ajouter au plan d’action', { sm: true, icon: 'plus', kind: 'primary', onClick: () => {
      const s = actionFor(it, a); const due = new Date(); due.setDate(due.getDate() + s.jours);
      if (S.db.actions.some((x) => x.clientId === S.clientId && x.action === s.action)) return toast('Déjà présente dans le plan d’action', 'info');
      S.db.actions.push({ id: nid('action'), clientId: S.clientId, action: s.action, priorite: s.priorite, responsable: '', echeance: `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}`, statut: 'À faire', reference: s.reference, description: `${it.product} — ${it.cves.slice(0, 8).map((c) => c.id).join(', ')}${it.ncve > 8 ? '…' : ''}` });
      commit(); toast(`Action ajoutée (priorité ${s.priorite}, échéance ${s.jours} j)`);
    } }));
  } else right.append(h('p.hint', 'Sélectionne un client pour savoir s’il est concerné.'));
  right.append(h('h4', 'Sources'), h('ul.vul', ...it.sources.map((s) => h('li', s.url ? ext(s.url, s.name) : s.name, ` · ${s.ref ? s.ref + ' · ' : ''}${frDate(s.date)}`))));
  return h('div.vdetail', left, right);
}

// ---------- vue ----------
export default {
  id: 'veille', title: 'Veille sécurité', icon: 'satellite', noClient: true,
  async render(ctx) {
    if (!st && !err) await load();
    const root = h('div.stack');
    let timer = null;
    const paint = () => {
      if (err && !st) { root.replaceChildren(h('div.card.glass', empty('satellite', 'Veille indisponible', err, btn('Réessayer', { icon: 'refresh', onClick: async () => { await load(); paint(); } })))); return; }
      const c = client(); const inv = inventory(); const d = vdata();
      const memo = new Map();
      const assessOf = (it) => { if (!inv) return null; if (!memo.has(it.id)) memo.set(it.id, assess(it, inv, d.marks[it.id])); return memo.get(it.id); };
      const items = st.items || [];
      const period = filterItems(items, { days: f.days });
      const count = (k) => period.filter((it) => (assessOf(it) || {}).st === k).length;
      const crit = period.filter((it) => it.score >= 9).length, kev = period.filter((it) => it.kev || it.exploited).length;
      const cats = [...new Set(items.map((it) => it.cat))].sort();

      const status = st.running ? h('span.badge.b-blue', 'Actualisation en cours…') : !st.enabled ? h('span.badge.b-gray', 'Veille désactivée') : h('span.hint', `Mise à jour ${ago(st.lastRun)}${st.nextRun && !st.nextRun.startsWith('0001') ? ' · prochaine ' + inMin(st.nextRun) : ''}`);
      const srcErr = st.sources.filter((s) => s.at && !s.at.startsWith('0001') && !s.ok).length;
      const srcBtn = btn(`Sources ${st.sources.filter((s) => s.ok).length}/${st.sources.length}`, { sm: true, icon: srcErr ? 'alert' : 'globe', onClick: () => sourcesPop(srcBtn, paint) });
      const head = h('div.card.glass', section('Veille sécurité — alertes et vulnérabilités', 'CERT-FR, CERT Santé, CCB Belgique, CERT-EU et CISA KEV regroupés sans doublon · notes CVSS (NVD) · actualisation toutes les heures',
        h('div.row', { style: { gap: '8px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' } }, status, srcBtn,
          c && btn('Technologies du SI', { sm: true, icon: 'layers', onClick: () => techModal(() => paint()) }),
          btn('Actualiser', { sm: true, kind: 'primary', icon: 'refresh', onClick: async () => { try { await api.veilleRefresh(); toast('Actualisation lancée'); setTimeout(async () => { await load(); paint(); }, 1500); } catch (e) { toast(e.message, 'err', 5000); } } }))));

      const kpi = (label, n, color, ic, note, onClick) => h('button.card.glass.kpi.vkpi', { type: 'button', style: { '--kc': color }, onclick: onClick }, h('div.lbl', h('span.dot', { style: { background: color }, html: icon(ic) }), label), h('div.val', String(n)), h('div.note', note));
      const per = f.days ? `sur ${f.days} jours` : 'toutes périodes';
      const mkKpis = () => h('div.grid.g4',
        kpi('Me concernent', inv ? count('c') : '—', '#ff453a', 'target', inv ? per : 'sélectionne un client', () => { f.status = 'c'; paint(); }),
        kpi('À vérifier', inv ? count('v') : '—', '#ff9f0a', 'search', inv ? 'présence non confirmée' : '—', () => { f.status = 'v'; paint(); }),
        kpi('Critiques (≥ 9/10)', crit, '#bf5af2', 'alert', `${period.length} alerte(s) ${per}`, () => { f.min = 9; f.status = 'all'; paint(); }),
        kpi('Exploitées activement', kev, '#0a84ff', 'zap', 'CISA KEV ou source officielle', () => { f.level = 'kev'; f.status = 'all'; paint(); }));
      let kpis = mkKpis();

      const search = h('input.input.vsearch', { placeholder: 'Rechercher (produit, CVE, référence…)', value: f.q });
      search.oninput = debounce(() => { f.q = search.value; drawList(); }, 200);
      const mk = (key, options, ph) => Select({ options, value: f[key], placeholder: ph, compact: true, onChange: (v) => { f[key] = v; drawList(); } });
      const bar = h('div.card.glass.vbar',
        search,
        inv ? seg([{ value: 'all', label: 'Tous' }, { value: 'c', label: 'Concerné' }, { value: 'v', label: 'À vérifier' }, { value: 'n', label: 'Non concerné' }, { value: 'd', label: 'Traité' }], f.status, (v) => { f.status = v; drawList(); }) : null,
        mk('cat', [{ value: '', label: 'Toutes catégories' }, ...cats.map((x) => ({ value: x, label: x }))]),
        mk('days', [{ value: 7, label: '7 jours' }, { value: 30, label: '30 jours' }, { value: 90, label: '90 jours' }, { value: 0, label: 'Tout l’historique' }]),
        mk('min', [{ value: 0, label: 'Toutes notes' }, { value: 4, label: 'Note ≥ 4' }, { value: 7, label: 'Note ≥ 7' }, { value: 9, label: 'Note ≥ 9' }]),
        mk('level', [{ value: '', label: 'Tous types' }, { value: 'alerte', label: 'Alertes CERT-FR' }, { value: 'kev', label: 'Exploitées activement' }]),
        mk('sort', [{ value: 'date', label: 'Tri : date' }, { value: 'score', label: 'Tri : note' }, { value: 'status', label: 'Tri : statut' }]));

      const listBox = h('div.vlist'); const countEl = h('span.hint');
      const drawList = () => {
        const l = sortItems(filterItems(items, { ...f, assessOf: inv ? assessOf : () => null, status: inv ? f.status : 'all' }), f.sort, assessOf);
        countEl.textContent = `${l.length} élément(s) affiché(s) sur ${items.length}`;
        const redraw = () => { memo.clear(); const k2 = mkKpis(); kpis.replaceWith(k2); kpis = k2; drawList(); };
        if (!items.length) listBox.replaceChildren(empty('satellite', st.running ? 'Collecte en cours…' : 'Aucune alerte pour l’instant', st.enabled ? (st.running ? 'Les premières alertes arrivent dans quelques secondes.' : 'Clique sur « Actualiser ». Vérifie l’accès Internet (proxy) si les sources restent en erreur.') : 'La veille est désactivée (bouton Sources).'));
        else if (!l.length) listBox.replaceChildren(h('div.muted', { style: { padding: '20px', textAlign: 'center' } }, 'Aucune alerte ne correspond aux filtres.'));
        else listBox.replaceChildren(...l.slice(0, 300).map((it) => row(it, assessOf(it), ctx, redraw)), l.length > 300 && h('div.hint', { style: { textAlign: 'center', padding: '10px' } }, `${l.length - 300} élément(s) supplémentaires : affine les filtres.`));
      };
      drawList();
      const inc = inv && inv.size < 3 ? h('div.vwarn', h('span', { html: icon('info') }), h('span', 'Inventaire du client succinct : beaucoup d’alertes resteront « À vérifier ». Complète la cartographie ou déclare les technologies du SI.'), btn('Technologies du SI', { sm: true, onClick: () => techModal(() => paint()) })) : null;
      root.replaceChildren(...[head, kpis, inc, bar].filter(Boolean), h('div.card.glass', { style: { padding: '10px 12px' } }, h('div.row', { style: { justifyContent: 'space-between', padding: '2px 6px 8px' } }, h('b', c ? `Rapprochement avec ${c.nom}` : 'Alertes (aucun client sélectionné)'), countEl), listBox),
        h('div.hint', { style: { fontSize: '11.5px', padding: '0 4px' } }, 'Note sur 10 : CVSS le plus élevé des CVE de l’alerte (NVD), +1 si exploitation active (CISA KEV), +0,5 si rançongiciel, plancher 8 pour une alerte CERT-FR en cours ; estimée d’après le type de risque tant que le CVSS n’est pas publié. Le statut « concerné » est une aide à la décision : à confirmer par le RSSI (versions, configuration).'));
    };
    paint();
    const sig = () => (st ? [st.lastRun, st.running, st.nvdPending, st.enabled, (st.items || []).length, st.sources.map((s) => s.ok + s.at).join()].join('|') : '');
    const tick = async () => { if (document.querySelector('.modal') || (document.activeElement && document.activeElement.classList.contains('input'))) return; const before = sig(); await load(); if (root.isConnected && sig() !== before) paint(); };
    const every = () => (st && (st.running || st.nvdPending) ? 20000 : 60000);
    const loop = () => { timer = setTimeout(async () => { await tick(); loop(); }, every()); };
    loop();
    return { el: h('div', root), cleanup: () => clearTimeout(timer) };
  },
};
