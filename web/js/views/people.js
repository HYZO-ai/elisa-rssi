import { h } from '../util.js';
import { S, nid, commit, peopleOf } from '../store.js';
import { toast, menu, confirmBox, formModal, btn, ibtn, field, empty, section } from '../ui.js';

export default {
  id: 'people', title: 'Personnes', icon: 'users',
  render(ctx) {
    const nom = h('input.input', { placeholder: 'Nom de la personne' }), role = h('input.input', { placeholder: 'Rôle / fonction' });
    const add = () => {
      if (!nom.value.trim() || !role.value.trim()) return toast('Indique le nom et le rôle.', 'err');
      if (peopleOf().some((p) => p.nom.toLowerCase() === nom.value.trim().toLowerCase())) return toast('Ce nom existe déjà pour ce client.', 'err');
      S.db.personas.push({ id: nid('persona'), clientId: S.clientId, nom: nom.value.trim(), role: role.value.trim() }); commit(); toast('Personne ajoutée'); ctx.rerender();
    };
    const edit = async (p) => {
      const r = await formModal({ title: 'Modifier une personne', fields: [{ key: 'nom', label: 'Nom', value: p.nom }, { key: 'role', label: 'Rôle', value: p.role }], validate: (o) => (!o.nom || !o.role ? 'Nom et rôle obligatoires.' : peopleOf().some((x) => x.id !== p.id && x.nom.toLowerCase() === o.nom.toLowerCase()) ? 'Nom déjà utilisé.' : null) });
      if (!r) return;
      S.db.actions.forEach((a) => { if (a.clientId === p.clientId && a.responsable === p.nom) a.responsable = r.nom; });
      S.db.risks.forEach((a) => { if (a.clientId === p.clientId && a.proprietaire === p.nom) a.proprietaire = r.nom; });
      Object.assign(p, r); commit(); ctx.rerender();
    };
    const del = async (p) => { if (await confirmBox({ title: `Supprimer ${p.nom} ?`, text: 'Les actions et risques qui lui sont attribués conservent son nom.', danger: true, ok: 'Supprimer' })) { S.db.personas = S.db.personas.filter((x) => x.id !== p.id); commit(); ctx.rerender(); } };
    const ppl = peopleOf();
    return h('div.stack',
      h('div.card.glass', section('Annuaire des personnes et rôles', 'Partagé entre le plan d’action, les risques et les preuves'), h('div.row.wrap', h('div.grow', { style: { minWidth: '200px' } }, field('Nom', nom)), h('div.grow', { style: { minWidth: '200px' } }, field('Rôle / fonction', role)), h('div', { style: { alignSelf: 'flex-end' } }, btn('Créer la personne', { kind: 'primary', icon: 'plus', onClick: add })))),
      h('div.card.glass', ppl.length ? h('div.tbl-wrap', h('table.tbl', h('thead', h('tr', ['Nom', 'Rôle', ''].map((t) => h('th', t)))), h('tbody', ppl.map((p) => h('tr', { oncontextmenu: (e) => { e.preventDefault(); menu([{ label: 'Modifier…', icon: 'edit', onClick: () => edit(p) }, { label: 'Supprimer…', icon: 'trash', danger: true, onClick: () => del(p) }], { x: e.clientX, y: e.clientY }); } },
        h('td', h('div.row', h('span.avatar', { style: { width: '30px', height: '30px' } }, p.nom.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()), h('b', p.nom))), h('td', p.role), h('td', h('div.row', { style: { justifyContent: 'flex-end', gap: '2px' } }, ibtn('edit', 'Modifier', () => edit(p)), ibtn('trash', 'Supprimer', () => del(p))))))))) : empty('users', 'Aucune personne', 'Ajoute les interlocuteurs du client pour leur attribuer des actions et des risques.')));
  },
};
