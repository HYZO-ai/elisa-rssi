import { h, esc } from '../util.js';
import { gather, buildPlan, summary, answerLocal, askAssistant } from '../advisor.js';
import { icon } from '../icons.js';
import { S, nid, commit } from '../store.js';
import { toast, btn, badge, section } from '../ui.js';

// ---------- rendu Markdown minimal (échappé) ----------
export function md(text) {
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])_(.+?)_(?=[\s).,;:]|$)/g, '$1<i>$2</i>').replace(/`(.+?)`/g, '<code>$1</code>');
  const out = []; let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  String(text).split('\n').forEach((raw) => {
    const l = raw.trimEnd(); let m;
    if (!l.trim()) { close(); return; }
    if ((m = l.match(/^\s*[-*•]\s+(.*)/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push('<li>' + inline(m[1]) + '</li>'); }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push('<li>' + inline(m[1]) + '</li>'); }
    else if ((m = l.match(/^#{1,4}\s+(.*)/))) { close(); out.push('<h4>' + inline(m[1]) + '</h4>'); }
    else { close(); out.push('<p>' + inline(l) + '</p>'); }
  });
  close(); return out.join('');
}


// ---------- conseiller ----------
// ---------- conseiller ----------
function conseiller(ctx) {
  const X = gather(); const plan = buildPlan(X); const sum = summary(X, plan);
  const PR = { 1: ['Critique', 'b-red'], 2: ['Important', 'b-amber'], 3: ['À planifier', 'b-blue'] };
  const sync = () => {};
  const head = h('div.card.glass', h('div.row.wrap', h('div.grow', h('h2', 'Conseiller RSSI'), h('div.hint', 'Analyse du client : taille, risques, cartographie, profil et plan d’action.')),
    btn('Actualiser', { icon: 'refresh', onClick: ctx.rerender })),
    h('div.stack', { style: { gap: '6px', marginTop: '12px' } }, sum.map((t) => h('p', { style: { margin: 0, lineHeight: 1.6, color: 'var(--fg-2)' } }, t))));
  const missing = X.missing.length ? h('div.card.glass', section('Informations manquantes', 'Les renseigner rend les conseils plus précis.'), h('div.stack', { style: { gap: '8px' } }, X.missing.map(([t, s]) => h('div.row', h('span', { html: icon('info'), style: { width: '18px', color: 'var(--amber)', flex: 'none' } }), h('div', h('b', { style: { fontSize: '13px' } }, t), h('div.hint', s)))))) : null;
  const groups = {}; plan.items.forEach((i) => (groups[i.horizon] ||= []).push(i));
  const card = (i) => {
    const [pl, pc] = PR[i.prio] || PR[3]; const open = { v: false };
    const body = h('div.stack', { style: { gap: '10px', marginTop: '10px', display: 'none' } }, h('p', { style: { margin: 0, color: 'var(--fg-2)', lineHeight: 1.6 } }, i.why), h('ol', { style: { margin: 0, paddingLeft: '20px', lineHeight: 1.65 } }, i.steps.map((s) => h('li', s))), h('div.hint', `Effort : ${i.effort} · Références : ${i.refs}`));
    const add = btn('Ajouter au plan d’action', { icon: 'checksq', sm: true, onClick: () => {
      if (S.db.actions.some((a) => a.clientId === S.clientId && a.action === i.title)) return toast('Déjà au plan d’action', 'info');
      S.db.actions.push({ id: nid('action'), clientId: S.clientId, action: i.title + ' — ' + i.steps[0], priorite: i.prio <= 1 ? 'Critique' : i.prio === 2 ? 'Haute' : 'Moyenne', responsable: '', echeance: '', statut: 'À faire', reference: i.links.length ? 'Risque #' + i.links[0] : 'Conseiller' }); commit(); toast('Action ajoutée — à valider et affecter'); } });
    const head = h('button.cell-btn', { style: { width: '100%', textAlign: 'left', display: 'flex', gap: '10px', alignItems: 'center' }, onclick: () => { open.v = !open.v; body.style.display = open.v ? 'flex' : 'none'; arrow.style.transform = open.v ? 'rotate(180deg)' : ''; } },
      badge(pl, pc, true), h('b.grow', { style: { fontSize: '14.5px', lineHeight: 1.35 } }, i.title), i.basis === 'générique' && badge('Générique', 'b-gray', true));
    const arrow = h('span', { html: icon('chevd'), style: { width: '16px', transition: 'transform .3s', flex: 'none' } }); head.append(arrow);
    body.append(h('div.row', add)); return h('div.card.glass', { style: { padding: '14px 16px' } }, head, body);
  };
  const planEl = h('div.stack', Object.entries(groups).map(([hz, list]) => h('div.stack', { style: { gap: '10px' } }, h('div', { style: { fontWeight: 700, letterSpacing: '.6px', fontSize: '12px', textTransform: 'uppercase', color: 'var(--fg-3)', margin: '6px 4px 0' } }, hz + ' · ' + list.length), ...list.map(card))));

  // assistant
  const log = h('div.chat-log'); const hist = [];
  const bubble = (who, html) => { const b = h('div.bub', { class: who }); b.innerHTML = html; log.append(b); log.scrollTop = log.scrollHeight; return b; };
  bubble('bot', md('Pose ta question de sécurité : je réponds en tenant compte du contexte de ce client.'));
  const input = h('input.input', { placeholder: 'Ta question de sécurité…', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } } });
  let busy = false;
  async function send(t) {
    const q = (t || input.value).trim(); if (!q || busy) return; input.value = ''; busy = true; bubble('me', esc(q)); hist.push({ role: 'user', content: q });
    const wait = bubble('bot', '<span class="dots"><i></i><i></i><i></i></span>');
    let out; try { out = await askAssistant(q, hist, gather()); } catch { out = answerLocal(q, gather()); }
    hist.push({ role: 'assistant', content: out }); wait.innerHTML = md(out); log.scrollTop = log.scrollHeight; busy = false;
  }
  const chat = h('div.card.glass.chat', section('Assistant', 'Aucune donnée client n’est transmise : noms, équipements et personnes restent sur ce poste.'), log, h('div.row', { style: { marginTop: '10px' } }, h('div.grow', input), btn('Envoyer', { kind: 'primary', icon: 'arrow', onClick: () => send() })));
  return h('div.grid', { style: { gridTemplateColumns: 'minmax(0,1.5fr) minmax(300px,1fr)', alignItems: 'start' }, class: 'advice-grid' }, h('div.stack', head, missing, planEl), chat);
}


export default {
  id: 'advice', title: 'Conseils', icon: 'bulb',
  render(ctx) { return conseiller(ctx); },
};
