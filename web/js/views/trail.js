// Piste d’audit infalsifiable : journal chaîné par hachage (SHA-256), vérifié côté application et côté serveur.
import { h, saveFile, esc, stamp, csvCell } from '../util.js';
import { api } from '../api.js';
import { S } from '../store.js';
import { verifyChain } from '../trail.js';
import { toast, btn, badge, section, seg, empty } from '../ui.js';

let cur = 'all', q = '', srv = null, anchorMsg = null;
const when = (ts) => { const d = new Date(ts); return isNaN(d) ? ts : d.toLocaleString('fr-BE'); };
const cname = (id) => { if (id === '' || id == null) return '—'; const c = S.db.clients.find((x) => String(x.id) === String(id)); return c ? c.nom : `#${id} (supprimé)`; };

function csv() {
  const qq = csvCell;
  return '﻿' + ['N°;Date (UTC);Utilisateur;Client;Action;Détail;Empreinte;Empreinte précédente', ...(S.db.audit || []).map((e) => [e.n, e.ts, e.user, cname(e.client), e.action, e.detail, e.hash, e.prev].map(qq).join(';'))].join('\r\n');
}
export const headAnchor = () => { const a = S.db.audit || []; const e = a[a.length - 1]; return e ? `${e.n}:${e.hash}` : ''; };

export default {
  id: 'trail', title: 'Journal', icon: 'shield', noClient: true,
  render(ctx) {
    const a = S.db.audit || []; const local = verifyChain(a);
    const head = headAnchor();
    const verifySrv = async () => { try { srv = await api.audit(); } catch (e) { srv = { ok: false, reason: e.message }; } ctx.rerender(); };
    const anchorIn = h('input.input', { placeholder: 'Ancre enregistrée ailleurs, ex. 128:3fa9…', style: { flex: 1, minWidth: '260px' } });
    const checkAnchor = () => {
      const [n, hash] = anchorIn.value.trim().split(':'); const e = a[Number(n) - 1];
      anchorMsg = !n || !hash ? { ok: false, t: 'Format attendu : numéro:empreinte' } : e && e.hash === hash.toLowerCase() ? { ok: true, t: `Entrée n°${n} retrouvée à l’identique : le journal n’a pas été réécrit avant ce point.` } : { ok: false, t: `Entrée n°${n} absente ou différente : le journal a été modifié ou tronqué depuis la création de l’ancre.` };
      ctx.rerender();
    };
    const input = h('input.input', { class: 'tfilter', placeholder: 'Filtrer…', value: q, style: { maxWidth: '240px' } });
    input.oninput = () => { q = input.value; ctx.rerender(); setTimeout(() => { const i = document.querySelector('.tfilter'); i && (i.focus(), i.setSelectionRange(q.length, q.length)); }, 0); };
    const rows = [...a].reverse().filter((e) => (cur === 'all' || String(e.client) === String(S.clientId) || (e.client === '' && false)) && (!q || (e.action + ' ' + e.detail + ' ' + e.user).toLowerCase().includes(q.toLowerCase())));
    const shown = rows.slice(0, 400);
    return h('div.stack',
      h('div.card.glass', section('Intégrité du journal', 'Chaque entrée contient l’empreinte SHA-256 de la précédente : modifier, supprimer ou insérer une entrée casse la chaîne. Le serveur local refuse toute sauvegarde qui réécrit l’historique.'),
        h('div.grid.g3',
          h('div.card', h('b', 'Vérification dans l’application'), h('div', { style: { margin: '8px 0' } }, local.ok ? badge(`Intègre — ${local.count} entrée(s)`, 'b-green') : badge(`Rompue à l’entrée ${local.brokenAt}`, 'b-red')), !local.ok && h('div.hint', local.reason)),
          h('div.card', h('b', 'Vérification serveur (indépendante)'), h('div', { style: { margin: '8px 0' } }, srv ? (srv.ok ? badge(`Intègre — ${srv.count} entrée(s)`, 'b-green') : badge(`Rompue${srv.brokenAt ? ' à l’entrée ' + srv.brokenAt : ''}`, 'b-red')) : badge('Non vérifiée', 'b-gray')), srv && !srv.ok && srv.reason && h('div.hint', srv.reason), btn('Vérifier maintenant', { sm: true, onClick: verifySrv })),
          h('div.card', h('b', 'Empreinte de tête (ancre)'), h('div', { style: { fontFamily: 'ui-monospace,Consolas,monospace', fontSize: '11.5px', wordBreak: 'break-all', margin: '8px 0' } }, head || '—'), btn('Copier', { sm: true, onClick: () => { navigator.clipboard && navigator.clipboard.writeText(head).then(() => toast('Ancre copiée')); } }))),
        h('div.card', { style: { marginTop: '12px' } }, h('b', 'Limite à connaître'), h('div.hint', { style: { marginTop: '4px' } }, 'Une personne qui contrôle à la fois ta session Windows et les fichiers ELISA pourrait reconstruire tout le journal. Pour une preuve opposable, conserve l’ancre ci-dessus hors de cet ordinateur (e-mail à toi-même, ticket, coffre) après chaque audit ou clôture, puis revérifie-la ici.'),
          h('div.row', { style: { marginTop: '10px', gap: '8px' } }, anchorIn, btn('Comparer à l’ancre', { onClick: checkAnchor })),
          anchorMsg && h('div', { style: { marginTop: '8px' } }, badge(anchorMsg.t, anchorMsg.ok ? 'b-green' : 'b-red')))),
      h('div.card.glass', section('Journal', `${a.length} entrée(s)${rows.length > shown.length ? ` — ${shown.length} plus récentes affichées` : ''}`,
        h('div.row', input, seg([{ value: 'all', label: 'Tous les clients' }, { value: 'cur', label: 'Client actif' }], cur === 'all' ? 'all' : 'cur', (v) => { cur = v === 'all' ? 'all' : 'cur'; ctx.rerender(); }), btn('Exporter (CSV)', { icon: 'download', onClick: async () => { const n = await saveFile(new Blob([csv()], { type: 'text/csv;charset=utf-8' }), `Piste_audit_${stamp().replace(/[^0-9]/g, '')}.csv`); if (n) toast('Journal exporté'); } }))),
        shown.length ? h('div.tbl-wrap', h('table.tbl', h('thead', h('tr', ['N°', 'Date', 'Utilisateur', 'Client', 'Action', 'Détail', 'Empreinte'].map((x) => h('th', x)))),
          h('tbody', shown.map((e) => h('tr', h('td.muted', e.n), h('td', { style: { whiteSpace: 'nowrap', fontSize: '12.5px' } }, when(e.ts)), h('td', e.user), h('td', cname(e.client)), h('td.muted', { style: { fontSize: '12px' } }, e.action), h('td', e.detail), h('td.muted', { title: e.hash, style: { fontFamily: 'ui-monospace,Consolas,monospace', fontSize: '11px' } }, e.hash.slice(0, 10) + '…')))))) : empty('shield', 'Aucune entrée', 'Aucune entrée ne correspond au filtre.')));
  },
};
