import { h, $, pickFiles } from '../util.js';
import { icon } from '../icons.js';
import * as store from '../store.js';
import { S, client, createClient, deleteClient, updateClient } from '../store.js';
import { toast, menu, confirmBox, formModal, btn, ibtn, badge, toggle, field, empty, Select, section } from '../ui.js';
import { api } from '../api.js';
import { clientAvatar } from '../avatar.js';
import { seedDemoFull } from '../demo.js';

export default {
  id: 'clients', title: 'Clients', icon: 'building', noClient: true,
  render(ctx) {
    const el = h('div.stack');
    const f = { nom: h('input.input', { placeholder: 'Nom de la société' }), ville: h('input.input', { placeholder: 'Ville' }), secteur: h('input.input', { placeholder: 'Secteur d’activité' }), taille: h('input.input', { placeholder: 'Effectif' }), dsi: h('input.input', { placeholder: 'Nom du DSI' }) };
    const nis2 = toggle(false), dora = toggle(false);
    const create = () => {
      if (!f.nom.value.trim()) { f.nom.focus(); return toast('Indique le nom de la société.', 'err'); }
      const id = createClient({ nom: f.nom.value, ville: f.ville.value, secteur: f.secteur.value, taille: f.taille.value, dsi: f.dsi.value, nis2: nis2.checked, dora: dora.checked });
      toast('Client créé avec son questionnaire initial'); ctx.selectClient(id);
    };
    el.append(h('div.card.glass', section('Nouvelle fiche entreprise', 'Le questionnaire initial (112 contrôles) est créé avec le client.'),
      h('div.form-grid', field('Société', f.nom), field('Ville', f.ville), field('Secteur', f.secteur), field('Effectif', f.taille), field('DSI', f.dsi)),
      h('div.row.wrap', { style: { marginTop: '16px' } },
        h('div.toggle-row', nis2, h('b', 'NIS2')), h('div.toggle-row', dora, h('b', 'DORA')),
        h('span.hint', 'Applicabilité déclarée — la qualification juridique reste à confirmer.'), h('div.grow'), btn('Créer le client et son questionnaire', { kind: 'primary', icon: 'plus', onClick: create }))));
    const rows = [...S.db.clients].sort((a, b) => b.id - a.id);
    const tbody = h('tbody');
    const edit = async (c, field) => {
      const label = { nom: 'Société', ville: 'Ville', secteur: 'Secteur', taille: 'Effectif', dsi: 'Nom du DSI' }[field];
      const r = await formModal({ title: 'Modifier — ' + label, fields: [{ key: 'v', label, value: c[field] || '' }], validate: (o) => (field === 'nom' && !o.v ? 'Le nom de société ne peut pas être vide.' : null) });
      if (r) { updateClient(c.id, { [field]: r.v }); ctx.rerender(); }
    };
    const editFull = async (c) => {
      let logo = c.logo ? { ...c.logo } : null; const uploaded = []; let url = null;
      const prev = h('div', { style: { width: '150px', height: '76px', borderRadius: '14px', border: '1px dashed var(--hair)', background: '#fff', display: 'grid', placeItems: 'center', overflow: 'hidden', flex: 'none' } });
      const paint = async () => {
        if (url) { URL.revokeObjectURL(url); url = null; }
        if (!logo) { prev.replaceChildren(h('span.muted', { style: { fontSize: '12px' } }, 'Aucun logo')); return; }
        try { url = URL.createObjectURL(await api.getProof(logo.file, logo.sha256, 'logo')); prev.replaceChildren(h('img', { src: url, style: { maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' } })); } catch { prev.replaceChildren(h('span.muted', 'Logo illisible')); }
      };
      const pick = async () => {
        const [f] = await pickFiles(false, 'image/png,image/jpeg,image/webp,image/gif'); if (!f) return;
        try {
          const bmp = await createImageBitmap(f); const k = Math.min(1, 600 / bmp.width, 300 / bmp.height);
          const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k)); cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
          const blob = await new Promise((r) => cv.toBlob(r, 'image/png')); const r = await api.addProof(blob);
          uploaded.push(r.file); logo = { file: r.file, sha256: r.sha256 }; paint();
        } catch (e) { toast('Logo illisible : utilise un fichier PNG, JPEG, WebP ou GIF.', 'err', 5000); }
      };
      const extra = h('div.field', { style: { marginTop: '14px' } }, h('label', 'Logo du client'), h('div.row', { style: { gap: '14px', alignItems: 'center' } }, prev, h('div.stack', { style: { gap: '8px' } }, h('div.row', btn('Choisir un logo…', { icon: 'upload', sm: true, onClick: pick }), btn('Retirer', { sm: true, onClick: () => { logo = null; paint(); } })), h('span.hint', { style: { fontSize: '12px' } }, 'Stocké chiffré. Il remplace le logo ELISA dans les documents exportés (PDF, Word, rapports).'))));
      paint();
      const r = await formModal({ title: 'Modifier le client', sub: c.nom, wide: true, extra, fields: [
        { key: 'nom', label: 'Société', value: c.nom, full: true }, { key: 'ville', label: 'Ville', value: c.ville || '' }, { key: 'secteur', label: 'Secteur', value: c.secteur || '' },
        { key: 'taille', label: 'Effectif', value: c.taille || '' }, { key: 'dsi', label: 'Nom du DSI', value: c.dsi || '' },
        { key: 'nis2', label: 'NIS2 applicable', type: 'toggle', value: !!c.nis2 }, { key: 'dora', label: 'DORA applicable', type: 'toggle', value: !!c.dora }],
        validate: (o) => (!o.nom ? 'Le nom de société ne peut pas être vide.' : null) });
      if (url) URL.revokeObjectURL(url);
      const keep = r && logo ? logo.file : null; const old = c.logo && c.logo.file;
      const drop = [...uploaded.filter((f) => f !== keep), ...(r && old && old !== keep ? [old] : [])];
      if (r) { updateClient(c.id, { ...r, logo }); toast('Client modifié'); ctx.rerender(); }
      drop.forEach((f) => api.delProof(f).catch(() => {}));
    };
    const del = async (c) => {
      if (!(await confirmBox({ title: `Supprimer « ${c.nom} » ?`, text: 'Toutes les données du client (audits, risques, actions, cartographie, preuves) seront définitivement supprimées. Cette action est irréversible : pense à faire une sauvegarde avant.', ok: 'Supprimer définitivement', danger: true }))) return;
      const files = deleteClient(c.id);
      await Promise.all(files.map((f) => api.delProof(f).catch(() => {})));
      toast('Client supprimé'); ctx.selectClient(S.clientId);
    };
    rows.forEach((c) => {
      const flag = (k) => { const b = h('button.cell-btn', { title: 'Basculer', onclick: () => { updateClient(c.id, { [k]: !c[k] }); ctx.rerender(); } }, badge(c[k] ? 'Oui' : 'Non', c[k] ? 'b-blue' : 'b-gray', true)); return b; };
      const cell = (k, cls) => h('td', { class: cls, ondblclick: () => edit(c, k), title: 'Double-clic pour modifier' }, c[k] || h('span.muted', '—'));
      tbody.append(h('tr', { class: c.id === S.clientId ? 'sel' : '', oncontextmenu: (e) => { e.preventDefault(); menu([{ label: 'Ouvrir ce client', icon: 'eye', onClick: () => ctx.selectClient(c.id) }, { sep: true }, ...['nom', 'ville', 'secteur', 'taille', 'dsi'].map((k) => ({ label: 'Modifier ' + { nom: 'la société', ville: 'la ville', secteur: 'le secteur', taille: 'l’effectif', dsi: 'le DSI' }[k] + '…', icon: 'edit', onClick: () => edit(c, k) })), { sep: true }, { label: 'Supprimer cette entreprise…', icon: 'trash', danger: true, onClick: () => del(c) }], { x: e.clientX, y: e.clientY }); } },
        h('td.muted', '#' + c.id), h('td', { ondblclick: () => edit(c, 'nom') }, h('div.row', clientAvatar(c, 'avatar', 30), h('b', c.nom), c.id === S.clientId && badge('Actif', 'b-green', false))),
        cell('ville'), cell('secteur'), cell('taille'), cell('dsi'), h('td', flag('nis2')), h('td', flag('dora')),
        h('td', h('div.row', { style: { justifyContent: 'flex-end', gap: '2px' } }, ibtn('edit', 'Modifier le client', () => editFull(c)), ibtn('trash', 'Supprimer', () => del(c))))));
    });
    el.append(h('div.card.glass', section('Fiches entreprises', `${rows.length} client(s) · double-clic ou clic droit pour modifier`, btn('Client de démonstration', { icon: 'sparkle', sm: true, onClick: async () => { await seedDemoFull(); toast('Client de démonstration créé'); ctx.selectClient(S.clientId); } })),
      rows.length ? h('div.tbl-wrap', h('table.tbl', h('thead', h('tr', ['ID', 'Société', 'Ville', 'Secteur', 'Effectif', 'DSI', 'NIS2', 'DORA', ''].map((t) => h('th', t)))), tbody)) : empty('building', 'Aucun client', 'Crée ta première fiche entreprise ci-dessus.')));
    return el;
  },
};
