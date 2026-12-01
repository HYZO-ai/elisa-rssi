// Notes du RSSI : liste et prise de notes rapide (gauche), note ouverte (centre), résumé et points clés (droite).
import { h, debounce, stamp } from '../util.js';
import { icon } from '../icons.js';
import { S, nid, commit, client } from '../store.js';
import { toast, btn, ibtn, seg, empty, confirmBox, modal, toggle } from '../ui.js';
import { localSummary } from '../notesum.js';
import { notesText, notesHTML, notesFilename } from '../notesexport.js';
import { exportPDF, exportText, logoDataURL } from '../reports.js';

let selId = null, scope = 'client', q = '', sumScope = 'note';
const folded = new Set(); // rubriques repliées

const all = () => (S.db.notes || (S.db.notes = []));
const cid = () => (S.clientId ?? null);
const mine = () => all().filter((n) => (scope === 'all' ? true : (n.clientId ?? null) === cid()));
const titleOf = (t) => (String(t || '').split(/\r?\n/).find((l) => l.trim()) || 'Note sans titre').replace(/^#+\s*/, '').slice(0, 80);
const excerpt = (t) => String(t || '').split(/\r?\n/).filter((l) => l.trim()).slice(1).join(' ').slice(0, 110);
const sorted = (l) => [...l].sort((a, b) => (b.epingle ? 1 : 0) - (a.epingle ? 1 : 0) || String(b.modifieIso || '').localeCompare(String(a.modifieIso || '')));

function addNote(texte) {
  const now = new Date();
  const n = { id: nid('note'), clientId: cid(), titre: titleOf(texte), texte, epingle: false, creeLe: stamp(), modifieLe: stamp(), modifieIso: now.toISOString() };
  all().push(n); commit(); return n;
}

// Popup d'export : « Exporter en » → PDF ou fichier texte
function openExport(cur, shown, label) {
  let what = cur ? 'note' : 'list', withSum = true;
  const pick = () => (what === 'note' && cur ? [cur] : shown);
  const clientName = (n) => (n.clientId != null ? ((S.db.clients.find((x) => x.id === n.clientId) || {}).nom || '') : '');
  const opts = () => { const ns = pick(); return { ns, title: ns.length === 1 ? ns[0].titre || 'Note' : `Notes — ${label}`, file: ns.length === 1 ? ns[0].titre : label }; };
  const big = (ic, t, sub, onClick) => h('button.xbig', { type: 'button', onclick: onClick }, h('span', { html: icon(ic) }), h('b', t), h('small', sub));
  let m;
  const run = async (kind) => {
    const { ns, title, file } = opts();
    if (!ns.length) return toast('Aucune note à exporter', 'err');
    m.close();
    if (kind === 'pdf') await exportPDF(async () => notesHTML(ns, { title, clientName, summary: withSum, logo: await logoDataURL().catch(() => '') }), notesFilename(file, 'pdf'));
    else await exportText(notesText(ns, { title, clientName, summary: withSum }), notesFilename(file, 'txt'));
  };
  const filtre = [label === 'Toutes' ? 'notes de tous les clients' : `notes du client « ${label} »`, q.trim() && `correspondant à la recherche « ${q.trim()} »`].filter(Boolean).join(', ');
  const helpText = () => (what === 'note' && cur ? `Uniquement « ${cur.titre} », la note ouverte au centre.` : `Les ${shown.length} note(s) visibles à gauche : ${filtre}.`);
  const help = h('div.hint', { style: { marginTop: '6px', fontSize: '12px' } }, helpText());
  const sumT = toggle(true, (v) => { withSum = v; });
  const body = h('div.stack', { style: { gap: '14px' } },
    h('div.field', h('label', 'Notes à exporter'), seg([...(cur ? [{ value: 'note', label: 'Cette note' }] : []), { value: 'list', label: `Toutes les notes de la liste (${shown.length})` }], what, (v) => { what = v; help.textContent = helpText(); }), help),
    h('div.toggle-row', sumT, h('b', 'Ajouter le classement automatique (actions, décisions, échéances…)')),
    h('div.field', h('label', 'Exporter en'), h('div.xbig-row',
      big('file', 'PDF', 'Document mis en page', () => run('pdf')),
      big('list', 'Fichier texte', '.txt lisible partout', () => run('txt')))));
  m = modal({ title: 'Exporter les notes', body, actions: [{ label: 'Annuler', onClick: () => null }] });
}

export default {
  id: 'notes', title: 'Notes', icon: 'edit', noClient: true,
  render(ctx) {
    const notes = sorted(mine());
    if (selId && !all().some((n) => n.id === selId)) selId = null;
    if (!selId && notes.length) selId = notes[0].id;
    const cur = all().find((n) => n.id === selId) || null;
    const c = client();

    // ---------- gauche : note rapide + liste ----------
    const quick = h('textarea.textarea', { rows: 3, placeholder: 'Note rapide… (Ctrl+Entrée pour enregistrer)' });
    const saveQuick = () => { const t = quick.value.trim(); if (!t) return; const n = addNote(t); selId = n.id; quick.value = ''; toast('Note enregistrée'); ctx.rerender(); };
    quick.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveQuick(); } };
    const search = h('input.input', { class: 'nsearch', placeholder: 'Rechercher…', value: q });
    search.oninput = () => { q = search.value; ctx.rerender(); setTimeout(() => { const i = document.querySelector('.nsearch'); i && (i.focus(), i.setSelectionRange(q.length, q.length)); }, 0); };
    const shown = notes.filter((n) => !q || (n.titre + ' ' + n.texte).toLowerCase().includes(q.toLowerCase()));
    const list = h('div.nlist', ...(shown.length ? shown.map((n) => h('button.nitem', { type: 'button', class: n.id === selId ? 'on' : '', title: 'Double-clic pour renommer', onclick: () => { selId = n.id; ctx.rerender(); }, ondblclick: () => { selId = n.id; ctx.rerender(); setTimeout(() => { const t = document.querySelector('.ntitle'); t && t.click(); }, 30); } },
      h('div.row', { style: { gap: '6px', alignItems: 'center' } }, n.epingle && h('span.npin', { html: icon('star') }), h('b', n.titre)),
      excerpt(n.texte) && h('span.nex', excerpt(n.texte)),
      h('small', n.modifieLe + (scope === 'all' && n.clientId != null ? ' · ' + ((S.db.clients.find((x) => x.id === n.clientId) || {}).nom || '—') : '')))) : [h('div.muted', { style: { padding: '14px 4px', fontSize: '13px' } }, q ? 'Aucune note ne correspond.' : 'Aucune note pour l’instant.')]));
    const left = h('div.card.glass.ncol',
      h('div.row', { style: { justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' } }, h('b', 'Note rapide'), btn('Ajouter', { sm: true, kind: 'primary', icon: 'plus', onClick: saveQuick })),
      quick,
      h('div.row', { style: { gap: '8px', margin: '14px 0 8px', alignItems: 'center' } }, search, btn('', { sm: true, icon: 'plus', title: 'Nouvelle note vide', onClick: () => { const n = addNote(''); selId = n.id; ctx.rerender(); setTimeout(() => { const t = document.querySelector('.nedit'); t && t.focus(); }, 50); } })),
      c ? seg([{ value: 'client', label: c.nom.length > 18 ? c.nom.slice(0, 17) + '…' : c.nom }, { value: 'all', label: 'Toutes' }], scope, (v) => { scope = v; selId = null; ctx.rerender(); }) : h('div.hint', 'Notes générales (aucun client sélectionné)'),
      h('div.row', { style: { justifyContent: 'space-between', alignItems: 'center', margin: '8px 2px 6px' } }, h('span.hint', `${shown.length} note(s)`), btn('Exporter', { sm: true, icon: 'download', title: 'Exporter en PDF ou en fichier texte', onClick: () => openExport(cur, shown, scope === 'all' || !c ? 'Toutes' : c.nom) })), list);

    // ---------- centre : note ouverte ----------
    let center;
    if (!cur) center = h('div.card.glass.ncol', empty('edit', 'Aucune note', 'Tape une note rapide à gauche : la première ligne sert de titre.'));
    else {
      const ta = h('textarea.textarea.nedit', { placeholder: 'Première ligne = titre. Astuces : « - [ ] » pour une tâche, « Décidé : … », dates (15/12, fin janvier).' }, cur.texte);
      const info = h('span.hint', `Modifiée le ${cur.modifieLe}`);
      const persist = debounce(() => { cur.texte = ta.value; if (!cur.titreManuel) cur.titre = titleOf(ta.value); cur.modifieLe = stamp(); cur.modifieIso = new Date().toISOString(); commit(); info.textContent = 'Enregistré ✓'; const it = document.querySelector('.nitem.on b'); if (it) it.textContent = cur.titre; if (!cur.titreManuel && titleEl.isConnected) titleEl.firstChild.textContent = cur.titre; refreshSummary(); }, 500);
      ta.oninput = () => { info.textContent = 'Enregistrement…'; persist(); };
      // Titre : clic pour le modifier (Entrée valide, Échap annule ; vide = retour au titre automatique)
      const titleEl = h('button.ntitle', { type: 'button', title: 'Cliquer pour renommer la note' }, cur.titre, h('span', { html: icon('edit') }));
      titleEl.onclick = () => {
        const inp = h('input.input.ntitle-in', { value: cur.titre, maxLength: 120, placeholder: 'Titre de la note (vide = première ligne)' });
        let done = false;
        const finish = (ok) => {
          if (done) return; done = true;
          if (ok) { const v = inp.value.trim(); cur.titreManuel = !!v; cur.titre = v || titleOf(cur.texte); cur.modifieLe = stamp(); cur.modifieIso = new Date().toISOString(); commit(); toast('Titre modifié'); }
          ctx.rerender();
        };
        inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } };
        inp.onblur = () => finish(true);
        titleEl.replaceWith(inp); inp.focus(); inp.select();
      };
      center = h('div.card.glass.ncol',
        h('div.row', { style: { justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' } },
          h('div.grow', { style: { minWidth: 0 } }, titleEl, h('div', info)),
          h('div.row', { style: { gap: '2px' } },
            ibtn('star', cur.epingle ? 'Désépingler' : 'Épingler en haut de la liste', () => { cur.epingle = !cur.epingle; commit(); ctx.rerender(); }),
            ibtn('trash', 'Supprimer la note', async () => { if (await confirmBox({ title: 'Supprimer la note ?', text: `« ${cur.titre} » sera supprimée définitivement.`, danger: true, ok: 'Supprimer' })) { S.db.notes = all().filter((n) => n.id !== cur.id); selId = null; commit(); ctx.rerender(); } }))),
        ta);
    }

    // ---------- droite : classement ----------
    const out = h('div.nsum');
    const scopeNotes = () => (sumScope === 'note' && cur ? [cur] : notes);
    const addAction = (it) => {
      const due = /^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(it.date) ? it.date.replace(/\//g, '-') : '';
      S.db.actions.push({ id: nid('action'), clientId: S.clientId, action: it.text.slice(0, 200), priorite: it.prio === 'Urgent' ? 'Critique' : it.prio === 'Important' ? 'Haute' : 'Moyenne', responsable: it.who || '', echeance: due, statut: 'À faire', reference: 'Note' });
      commit(); toast('Ajouté au plan d’action');
    };
    const SECTIONS = [
      ['key', 'Points clés', 'sparkle', true], ['actions', 'Actions à mener', 'checksq', true], ['decisions', 'Décisions', 'check', true],
      ['questions', 'Questions ouvertes', 'info'], ['deadlines', 'Échéances et dates', 'clock'], ['meetings', 'Réunions et rendez-vous', 'users'],
      ['attention', 'Points d’attention', 'alert', true], ['budget', 'Budget et chiffres', 'trend'], ['ideas', 'Idées à creuser', 'bulb'], ['done', 'Déjà fait', 'flag'],
    ];
    const chip = (cls, txt) => h('span.nchip', { class: cls }, txt);
    function drawLocal() {
      const ns = scopeNotes();
      if (!ns.length || !ns.some((n) => n.texte.trim())) { out.replaceChildren(h('div.muted', { style: { fontSize: '13px' } }, 'Rien à classer pour l’instant.')); return; }
      const s = localSummary(ns);
      const blocks = SECTIONS.filter(([k, , , always]) => always || s[k].length).map(([k, title, ic]) => {
        const items = s[k]; const isF = folded.has(k);
        const head = h('button.nsec-h', { type: 'button', onclick: () => { isF ? folded.delete(k) : folded.add(k); drawLocal(); } }, h('span', { html: icon(ic) }), h('b', title), h('small', String(items.length)), h('i.nfold', { html: icon(isF ? 'chevr' : 'chevd') }));
        const body = isF ? null : (items.length ? h('ul', ...items.map((it) => h('li', h('div.grow',
          h('span', it.text),
          (it.prio || it.who || it.date) && h('div.nchips', it.prio && chip(it.prio === 'Urgent' ? 'u' : 'i', it.prio), it.who && chip('w', '@' + it.who), it.date && k !== 'deadlines' && chip('d', it.date), k === 'deadlines' && it.date && chip('d', it.date))),
          k === 'actions' && S.clientId != null && h('button.nadd', { type: 'button', title: 'Ajouter au plan d’action', onclick: () => addAction(it), html: icon('plus') })))) : h('div.muted', { style: { fontSize: '12.5px', padding: '2px 0 4px 26px' } }, 'Aucun'));
        return h('div.nsec', head, body);
      });
      out.replaceChildren(...blocks, h('div.hint', { style: { marginTop: '8px', fontSize: '11.5px' } }, `Classement automatique de ${s.stats.notes} note(s), calculé sur ce poste. Repères : « - [ ] » ou « -> » (action), « @nom » ou « Nom : » (responsable), « Décidé : », « ? », « !! » (urgent), dates (15/12, jeudi, fin janvier, T1), abréviations (pb, rdv, asap, tbc, maj…).`));
    }
    const refreshSummary = debounce(() => drawLocal(), 300);
    const right = h('div.card.glass.ncol',
      h('div.row', { style: { justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' } }, h('b', 'Classement et points clés')),
      seg([{ value: 'note', label: 'Cette note' }, { value: 'all', label: `Toutes (${notes.length})` }], sumScope, (v) => { sumScope = v; drawLocal(); }),
      h('div', { style: { marginTop: '12px' } }, out));
    drawLocal();
    return h('div.notes-grid', left, center, right);
  },
};
