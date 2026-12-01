import { h, fmtDate, isOverdue, initials } from '../util.js';
import { S, commit, actionsOf, KANBAN_STATES, KANBAN_COLOR } from '../store.js';
import { badge, menu } from '../ui.js';
import { PRIO_BADGE, editAction } from './actions.js';

export default {
  id: 'kanban', title: 'Kanban', icon: 'columns',
  render(ctx) {
    const cols = {}; KANBAN_STATES.forEach((s) => (cols[s] = []));
    actionsOf().sort((a, b) => b.id - a.id).forEach((a) => { let s = KANBAN_STATES.includes(a.statut) ? a.statut : 'À faire'; if ((s === 'À faire' || s === 'En cours') && isOverdue(a.echeance)) s = 'En retard'; cols[s].push(a); });
    let dragging = null;
    const board = h('div.kanban');
    KANBAN_STATES.forEach((s) => {
      const body = h('div');
      const col = h('div.kcol', h('div.kcol-h', h('i', { style: { width: '10px', height: '10px', borderRadius: '50%', background: KANBAN_COLOR[s] } }), s, h('span.n', cols[s].length)), body);
      col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('over'); });
      col.addEventListener('dragleave', (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); });
      col.addEventListener('drop', (e) => { e.preventDefault(); col.classList.remove('over'); if (dragging && dragging.statut !== s) { dragging.statut = s; commit(); ctx.rerender(); } });
      cols[s].forEach((a) => {
        const card = h('div.kcard', { draggable: 'true', onclick: () => editAction(a, ctx.rerender) },
          h('div.t', a.action),
          h('div.m', badge(a.priorite, PRIO_BADGE[a.priorite]), a.responsable ? h('span.row', { style: { gap: '6px' } }, h('span.avatar', initials(a.responsable)), a.responsable.split(' ')[0]) : h('span', 'Non attribuée')),
          h('div.m', { style: { marginTop: '8px', color: isOverdue(a.echeance) && s !== 'Terminée' ? 'var(--red)' : '' } }, a.echeance ? `Échéance : ${fmtDate(a.echeance)}` : 'Échéance non fixée'));
        card.addEventListener('dragstart', (e) => { dragging = a; card.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(a.id)); });
        card.addEventListener('dragend', () => card.classList.remove('drag'));
        body.append(card);
      });
      if (!cols[s].length) body.append(h('div.hint', { style: { textAlign: 'center', padding: '22px 8px' } }, 'Dépose une carte ici'));
      board.append(col);
    });
    return h('div.stack', h('div.card.glass', h('p.hint', 'Glisse-dépose les cartes entre les colonnes pour changer leur statut, ou clique sur une carte pour l’éditer. Les actions en retard (À faire / En cours avec échéance dépassée) sont regroupées dans « En retard ».')), board);
  },
};
