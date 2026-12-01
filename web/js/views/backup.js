// Sauvegarde et restauration : actions manuelles + panneau « Sauvegarde » de la fenêtre Compte (sauvegarde récurrente).
import { h, saveFile, pickFiles, pad } from '../util.js';
import { api } from '../api.js';
import { flush, audit } from '../store.js';
import { toast, confirmBox, formModal, modal, btn, field, toggle, seg, Select, badge } from '../ui.js';

const stamp = () => { const d = new Date(); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`; };

export async function backup(kind, password) {
  try {
    await flush();
    const blob = await api.backup(kind, password);
    const ext = password ? 'elbk' : 'zip';
    const n = await saveFile(blob, `ELISA_${password ? 'sauvegarde_portable' : kind === 'full' ? 'sauvegarde_complete' : 'base'}_${stamp()}.${ext}`, [{ description: password ? 'Archive ELISA portable' : 'Archive ZIP', accept: { [password ? 'application/octet-stream' : 'application/zip']: ['.' + ext] } }]);
    if (n) { audit('backup.create', `Sauvegarde ${password ? 'portable (mot de passe) ' : ''}${kind === 'full' ? 'complète' : 'de la base'} exportée`, null); toast('Sauvegarde créée : ' + n); }
  } catch (e) { toast(e.message, 'err', 6000); }
}
const PW_HELP = 'Au moins 12 caractères, une majuscule, un chiffre, un caractère spécial. Il n’existe aucun moyen de récupérer ce mot de passe : sans lui, l’archive est définitivement illisible. Conserve-le dans un gestionnaire de mots de passe.';
const pwRule = (o) => (o.p1 !== o.p2 ? 'Les deux mots de passe ne correspondent pas.' : o.p1.length < 12 || !/[A-Z]/.test(o.p1) || !/\d/.test(o.p1) || !/[^A-Za-z0-9\s]/.test(o.p1) ? 'Mot de passe trop faible (12 caractères, une majuscule, un chiffre, un caractère spécial).' : null);
// Sauvegarde manuelle : liée à ce PC (par défaut) ou portable (chiffrée par mot de passe, restaurable sur un autre PC)
export async function manualBackup() {
  const P = await api.status().then((s) => !!s.portable).catch(() => false);
  const LOCAL_NOTE = P ? 'Chiffrée avec ton mot de passe ELISA actuel : se restaure sur n’importe quel PC avec ELISA et ce mot de passe.' : 'Chiffrée avec la clé de ton compte Windows et ton mot de passe ELISA actuel : se restaure sur ce PC, avec ce compte et ce mot de passe.';
  let mode = 'local';
  const seg1 = seg([{ value: 'local', label: P ? 'Standard (mot de passe ELISA)' : 'Liée à ce PC' }, { value: 'portable', label: 'Portable (mot de passe)' }], mode, (v) => { mode = v; box.style.display = v === 'portable' ? '' : 'none'; note.textContent = v === 'portable' ? 'Chiffrée par mot de passe : se restaure sur n’importe quel PC, avec ELISA.' : LOCAL_NOTE; });
  const note = h('div.hint', { style: { margin: '8px 0' } }, LOCAL_NOTE);
  const p1 = h('input.input', { type: 'password', autocomplete: 'new-password' }), p2 = h('input.input', { type: 'password', autocomplete: 'new-password' }), err = h('div.err-line');
  const box = h('div.stack', { style: { gap: '10px', display: 'none' } }, field('Mot de passe de l’archive', p1), field('Confirmer', p2), h('div.hint', PW_HELP), err);
  
  modal({ title: 'Sauvegarde complète', sub: 'Base et preuves', body: h('div', seg1, note, box),
    actions: [{ label: 'Annuler', onClick: () => null }, { label: 'Sauvegarder', kind: 'primary', keep: true, onClick: async (m, close) => {
      if (mode === 'portable') { const msg = pwRule({ p1: p1.value, p2: p2.value }); if (msg) { err.textContent = msg; return false; } }
      const pw = mode === 'portable' ? p1.value : undefined; close(true); await backup('full', pw); return false; } }] });
}
export async function restore() {
  if (!(await confirmBox({ title: 'Restaurer une sauvegarde ?', text: 'Les données actuelles seront remplacées par celles de l’archive. Une copie de sécurité de l’état actuel est conservée avant remplacement.', ok: 'Choisir une archive', danger: true }))) return;
  const [f] = await pickFiles(false, '.zip,.elbk'); if (!f) return;
  let pw;
  if ((await f.slice(0, 5).text()) === 'ELBK1') {
    const o = await formModal({ title: 'Archive protégée', sub: 'Saisis le mot de passe choisi lors de la sauvegarde.', submit: 'Importer', fields: [{ key: 'pw', label: 'Mot de passe de l’archive', type: 'password', trim: false, full: true }], validate: (o) => (o.pw ? null : 'Mot de passe requis') });
    if (!o) return; pw = o.pw;
  }
  const run = async (p) => {
    await flush(); await api.restore(f, p);
    try { sessionStorage.setItem('elisa_restored', f.name || 'archive'); } catch { /* sans incidence */ }
    toast('Restauration terminée : reconnecte-toi avec le mot de passe ELISA de la sauvegarde.', 'ok', 4000); setTimeout(() => location.reload(), 1400);
  };
  try { await run(pw); } catch (e) {
    if (e.data && e.data.needLoginPw) {
      const o = await formModal({ title: 'Sauvegarde protégée par mot de passe', sub: 'La clé de cette sauvegarde est liée au mot de passe ELISA en vigueur au moment où elle a été faite.', submit: 'Importer', fields: [{ key: 'pw', label: 'Mot de passe ELISA de la sauvegarde', type: 'password', trim: false, full: true }], validate: (x) => (x.pw ? null : 'Mot de passe requis') });
      if (!o) return;
      try { await run(o.pw); } catch (e2) { toast(e2.message, 'err', 7000); }
    } else toast(e.message, 'err', 7000);
  }
}

const PRESETS = [
  { value: 'd1', label: 'Tous les jours', n: 1, u: 'days' }, { value: 'w1', label: 'Toutes les semaines', n: 1, u: 'weeks' }, { value: 'w2', label: 'Toutes les 2 semaines', n: 2, u: 'weeks' },
  { value: 'm1', label: 'Tous les mois', n: 1, u: 'months' }, { value: 'm3', label: 'Tous les 3 mois', n: 3, u: 'months' }, { value: 'c', label: 'Personnalisé…' },
];
const UNITS = [{ value: 'days', label: 'jour(s)' }, { value: 'weeks', label: 'semaine(s)' }, { value: 'months', label: 'mois' }];
const when = (iso) => { const d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleString('fr-BE', { dateStyle: 'long', timeStyle: 'short' }); };
const every = (c) => { const p = PRESETS.find((x) => x.n === c.every && x.u === c.unit); return p ? p.label.toLowerCase() : `tous les ${c.every} ${UNITS.find((u) => u.value === c.unit).label}`; };

// proposition par défaut : ce soir 20 h, ou demain 20 h si l'heure est passée
function defStart(now) {
  const d = new Date(now.slice(0, 10) + 'T20:00:00');
  if (now.slice(0, 16) >= now.slice(0, 10) + 'T20:00') d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T20:00`;
}

export function backupPane() {
  const root = h('div.stack', { style: { gap: '14px' } });
  let st = null, editing = false;
  const load = async () => { try { st = await api.autobackup(); } catch (e) { toast(e.message, 'err'); } draw(); };

  function form() {
    const c = st.cfg;
    const preset = PRESETS.find((x) => x.n === c.every && x.u === c.unit);
    let sel = preset ? preset.value : 'c';
    const custN = h('input.input', { type: 'number', min: 1, max: 365, value: c.every || 1, style: { width: '80px' } });
    let unit = c.unit || 'weeks';
    const custom = h('div.row', { style: { gap: '8px', alignItems: 'center' } }, 'Tous les', custN, Select({ options: UNITS, value: unit, compact: true, onChange: (v) => (unit = v) }));
    custom.style.display = sel === 'c' ? '' : 'none';
    const freq = Select({ options: PRESETS.map((p) => ({ value: p.value, label: p.label })), value: sel, onChange: (v) => { sel = v; custom.style.display = v === 'c' ? '' : 'none'; } });
    const start = h('input.input', { type: 'datetime-local', min: st.now, value: (c.start && c.start >= st.now) ? c.start : defStart(st.now) });
    const folder = h('input.input', { value: c.folder || '', placeholder: 'D:\\Sauvegardes\\ELISA  ou  \\\\serveur\\partage\\elisa', style: { flex: 1 } });
    const keep = h('input.input', { type: 'number', min: 1, max: 365, value: c.keep || 10, style: { width: '80px' } });
    let full = c.full !== false;
    let portable = !!c.portable;
    const q1 = h('input.input', { type: 'password', autocomplete: 'new-password', placeholder: c.portable ? 'Laisser vide pour conserver le mot de passe actuel' : 'Mot de passe de l’archive' }), q2 = h('input.input', { type: 'password', autocomplete: 'new-password', placeholder: 'Confirmer' });
    const pwBox = h('div.stack', { style: { gap: '8px', display: portable ? '' : 'none' } }, q1, q2, h('div.hint', PW_HELP + ' Il est conservé sur ce PC, protégé par ton compte Windows, pour les sauvegardes automatiques.'));
    const pt = h('div.toggle-row', toggle(portable, (v) => { portable = v; pwBox.style.display = v ? '' : 'none'; }), h('b', 'Archive portable (chiffrée par mot de passe, restaurable sur un autre PC)'));
    let on = c.enabled;
    const pick = async () => { try { const r = await api.autobackupPick(); folder.value = r.path; } catch (e) { toast(e.message, 'err', 5000); } };
    const save = async (enabled) => {
      const p = PRESETS.find((x) => x.value === sel);
      const body = { enabled, folder: folder.value.trim(), start: start.value, every: p && p.n ? p.n : Number(custN.value), unit: p && p.u ? p.u : unit, keep: Number(keep.value), full, portable, password: portable ? q1.value : '' };
      if (enabled && portable && (q1.value || q2.value)) { const msg = pwRule({ p1: q1.value, p2: q2.value }); if (msg) return toast(msg, 'err', 6000); }
      try { st = await api.autobackupSet(body); editing = false; toast(enabled ? 'Sauvegarde récurrente enregistrée' : 'Sauvegarde récurrente désactivée'); draw(); } catch (e) { toast(e.message, 'err', 7000); }
    };
    return h('div.stack', { style: { gap: '12px', marginTop: '12px' } },
      field('Première sauvegarde (date et heure)', start), field('Fréquence', freq), custom,
      field('Dossier de destination (ordinateur ou lecteur réseau)', h('div.row', { style: { gap: '8px' } }, folder, st.canPick && btn('Parcourir…', { onClick: pick }))),
      h('div.row', { style: { gap: '20px', alignItems: 'flex-end', flexWrap: 'wrap' } }, field('Archives conservées', keep),
        h('div.field', h('label', 'Contenu'), seg([{ value: 'full', label: 'Base + preuves' }, { value: 'db', label: 'Base seule' }], full ? 'full' : 'db', (v) => (full = v === 'full')))),
      !st.portableMode && pt, !st.portableMode && pwBox, st.portableMode && h('div.hint', 'Mode portable : les archives sont déjà restaurables sur un autre PC avec le mot de passe ELISA.'),
      h('div.hint', 'Le dossier est vérifié à l’enregistrement (écriture de test). Seules les archives « ELISA_sauvegarde_auto_… » (.zip ou .elbk) sont supprimées au-delà du nombre conservé.'),
      h('div.row', { style: { gap: '8px' } }, btn('Enregistrer et activer', { kind: 'primary', onClick: () => save(true) }), c.enabled && btn('Désactiver', { onClick: () => save(false) }), btn('Annuler', { onClick: () => { editing = false; draw(); } })));
  }

  function draw() {
    if (!st) { root.replaceChildren(h('div.muted', 'Chargement…')); return; }
    const c = st.cfg;
    const status = c.enabled
      ? h('div.stack', { style: { gap: '4px' } }, h('div.row', badge('Active', 'b-green'), c.portable && badge('Portable', 'b-blue'), h('span', `${every(c)} · prochaine : ${when(c.next)}`)), h('div.hint', `Dossier : ${c.folder}`))
      : h('div.row', badge('Inactive', 'b-gray'), h('span.muted', 'Aucune sauvegarde automatique configurée'));
    const last = c.lastRun && h('div.hint', { style: { marginTop: '6px', color: c.lastOk ? undefined : '#ff453a' } }, c.lastOk ? `Dernière sauvegarde : ${when(c.lastRun)} — ${c.lastMsg}` : `Échec le ${when(c.lastRun)} : ${c.lastMsg}`);
    root.replaceChildren(
      h('div.card.inset', h('b', 'Sauvegarde manuelle'), h('p.hint', { style: { margin: '6px 0 10px' } }, 'Toute la base et les preuves, chiffrées. Au choix : liée à ce PC (clé Windows + mot de passe ELISA) ou portable, protégée par mot de passe pour changer de PC.'),
        h('div.row', btn('Sauvegarder maintenant', { kind: 'primary', icon: 'download', onClick: () => manualBackup() }), btn('Importer une sauvegarde…', { icon: 'upload', onClick: restore }))),
      h('div.card.inset', h('b', 'Sauvegarde récurrente'), h('div', { style: { marginTop: '8px' } }, status), last,
        !editing && h('div.row', { style: { marginTop: '12px', gap: '8px', flexWrap: 'wrap' } }, btn(c.enabled ? 'Modifier la configuration…' : 'Configurer une sauvegarde récurrente…', { onClick: () => { editing = true; draw(); } }),
          c.enabled && btn('Sauvegarder maintenant dans ce dossier', { onClick: async () => { try { st = await api.autobackupRun(); toast('Sauvegarde déposée dans le dossier'); } catch (e) { toast(e.message, 'err', 7000); await load(); return; } draw(); } })),
        editing && form(),
        h('div.hint', { style: { marginTop: '12px' } }, 'Elle ne s’exécute que si ELISA est ouvert. Une échéance manquée est rattrapée au prochain lancement (ou à la fermeture si elle est échue). Pour une vraie protection, choisis un dossier sur un autre disque ou un partage réseau.')));
  }
  load();
  return root;
}
