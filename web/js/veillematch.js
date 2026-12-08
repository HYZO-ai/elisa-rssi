// Rapprochement des alertes de sécurité avec l'inventaire du client (calculé sur ce poste, rien n'est transmis).
// Sources : équipements et flux de la cartographie, réponses du profil, technologies déclarées dans l'onglet Veille.

export const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cache = new Map();
export function wordRe(k) {
  const key = norm(k).trim();
  if (!cache.has(key)) cache.set(key, new RegExp('(^|[^a-z0-9])' + reEsc(key) + '($|[^a-z0-9])'));
  return cache.get(key);
}
const NEG = /^\s*(non|no|aucun|aucune|pas d|pas de|neant|n\/a|na|nc|-)\b/;

export const STATUS = {
  c: { label: 'Concerné', cls: 'b-red' },
  v: { label: 'À vérifier', cls: 'b-amber' },
  n: { label: 'Non concerné', cls: 'b-green' },
  d: { label: 'Traité', cls: 'b-blue' },
};

// inventaire normalisé d'un client
export function buildInventory({ nodes = [], edges = [], profile = {}, tech = [], absent = [] } = {}) {
  const entries = [];
  nodes.forEach((n) => {
    const label = [n.label, n.vendor && n.vendor !== n.label ? n.vendor : ''].filter(Boolean).join(' · ');
    entries.push({ text: norm([n.label, n.vendor, n.kind, n.osVersion].join(' ')), label: label || n.kind || 'Équipement', src: 'Cartographie', exposure: n.exposure || '', kind: n.kind || '' });
  });
  edges.forEach((e) => { if (e.label && e.label.trim()) entries.push({ text: norm(e.label), label: 'Flux « ' + e.label.trim() + ' »', src: 'Cartographie (flux)', exposure: '', kind: '' }); });
  Object.entries(profile || {}).forEach(([q, a]) => {
    const t = String(a || '').trim();
    if (!t || NEG.test(norm(t)) || /^\d+([.,]\d+)?$/.test(t) || /^(oui|yes)$/i.test(t)) return;
    entries.push({ text: norm(t), label: `« ${t.length > 60 ? t.slice(0, 59) + '…' : t} » (${q.length > 50 ? q.slice(0, 49) + '…' : q})`, src: 'Profil', exposure: '', kind: '' });
  });
  tech.forEach((t) => { if (String(t).trim()) entries.push({ text: norm(t), label: String(t).trim(), src: 'Technologies déclarées', exposure: '', kind: '' }); });
  const kinds = new Map();
  nodes.forEach((n) => { if (n.kind) { if (!kinds.has(n.kind)) kinds.set(n.kind, []); kinds.get(n.kind).push(n.label || n.kind); } });
  return { entries, absent: absent.map(norm).filter(Boolean), kinds, size: nodes.length + tech.filter((t) => String(t).trim()).length };
}

const hits = (words, inv) => {
  const out = [];
  for (const w of words || []) {
    if (!w) continue;
    const re = wordRe(w);
    for (const e of inv.entries) if (re.test(e.text) && !out.includes(e)) out.push(e);
  }
  return out;
};
const ev = (e) => `${e.label} — ${e.src}${e.exposure === 'Internet' ? ' (exposé Internet)' : ''}`;

// statut d'une alerte pour un client ; mark = statut posé à la main par le RSSI ({ st, note, at })
export function assess(item, inv, mark) {
  const product = item.product || 'ce produit';
  const auto = autoAssess(item, inv, product);
  if (mark && STATUS[mark.st]) return { ...auto, st: mark.st, manual: true, auto: auto.st, why: [`Statut posé manuellement${mark.at ? ' le ' + mark.at : ''}${mark.note ? ' : ' + mark.note : ''}`, ...auto.why] };
  return auto;
}

function autoAssess(item, inv, product) {
  const prod = hits(item.match, inv);
  if (prod.length) return { st: 'c', exposed: prod.some((e) => e.exposure === 'Internet'), why: prod.slice(0, 4).map(ev).map((s) => 'Présent : ' + s) };
  const abs = (item.match || []).concat(item.vmatch || []).filter((w) => inv.absent.some((a) => wordRe(a).test(norm(w)) || wordRe(norm(w)).test(a)));
  if (abs.length) return { st: 'n', exposed: false, why: [`Déclaré absent du SI : ${abs[0]}`] };
  const ven = hits(item.vmatch, inv);
  if (ven.length) return { st: 'v', exposed: ven.some((e) => e.exposure === 'Internet'), why: [`Même éditeur (${item.vendor || item.vmatch[0]}) présent, produit exact non confirmé :`, ...ven.slice(0, 3).map(ev)] };
  const kinds = (item.kinds || []).filter((k) => inv.kinds.has(k));
  if (kinds.length) return { st: 'v', exposed: false, why: [`Équipement(s) de type ${kinds.join(', ')} recensé(s) (${kinds.flatMap((k) => inv.kinds.get(k)).slice(0, 3).join(', ')}) : vérifier si ${product} y est utilisé.`] };
  if (item.ubiq) return { st: 'v', exposed: false, why: [`${product} est très répandu et peut être embarqué sans être cartographié : vérifier sa présence, ou le déclarer absent.`] };
  if (inv.size < 3) return { st: 'v', exposed: false, why: ['Inventaire trop succinct (moins de 3 équipements ou technologies) : compléter la cartographie ou les technologies déclarées pour conclure.'] };
  return { st: 'n', exposed: false, why: [`Aucun équipement ni technologie correspondant à ${product}${item.vendor ? ' (' + item.vendor + ')' : ''} dans la cartographie, le profil ou les technologies déclarées.`] };
}

// filtres et tri de la liste
export function filterItems(items, { q = '', status = 'all', cat = '', days = 30, min = 0, level = '', assessOf = () => null, now = new Date() } = {}) {
  const lim = days ? new Date(now.getTime() - days * 864e5).toISOString().slice(0, 10) : '';
  const nq = norm(q).trim();
  return items.filter((it) => {
    if (lim && it.upd < lim) return false;
    if (cat && it.cat !== cat) return false;
    if (min && it.score < min) return false;
    if (level === 'alerte' && it.level !== 'alerte') return false;
    if (level === 'kev' && !it.kev && !it.exploited) return false;
    if (status !== 'all') { const a = assessOf(it); if (!a || a.st !== status) return false; }
    if (nq) { const hay = norm([it.title, it.product, it.vendor, it.cat, it.tech, ...(it.cves || []).map((c) => c.id), ...(it.sources || []).map((s) => s.ref + ' ' + s.name)].join(' ')); if (!nq.split(/\s+/).every((w) => hay.includes(w))) return false; }
    return true;
  });
}

const ORDER = { c: 0, v: 1, d: 2, n: 3 };
export function sortItems(items, by, assessOf = () => null) {
  const l = [...items];
  if (by === 'score') l.sort((a, b) => b.score - a.score || b.upd.localeCompare(a.upd));
  else if (by === 'status') l.sort((a, b) => (ORDER[(assessOf(a) || {}).st] ?? 9) - (ORDER[(assessOf(b) || {}).st] ?? 9) || b.score - a.score);
  else l.sort((a, b) => b.upd.localeCompare(a.upd) || b.score - a.score);
  return l;
}

// texte suggéré pour le plan d'action
export function actionFor(item, a) {
  const prio = item.score >= 9 || (a && a.exposed) ? 'Critique' : item.score >= 7 ? 'Haute' : item.score >= 4 ? 'Moyenne' : 'Basse';
  const ref = (item.sources.find((s) => s.ref) || {}).ref || (item.cves[0] || {}).id || '';
  return { action: `Corriger : ${item.title}`.slice(0, 200), priorite: prio, reference: ref ? 'Veille ' + ref : 'Veille sécurité', jours: prio === 'Critique' ? 7 : prio === 'Haute' ? 15 : 30 };
}
