import { h } from '../util.js';
import { api } from '../api.js';
import { modal, field, toast, btn, seg, Select, formModal } from '../ui.js';
import { setIdleMinutes } from '../idle.js';
import trail from './trail.js';
import { backupPane } from './backup.js';

const PROTECT_PORTABLE = 'Mode portable : les données sont dans le dossier « ELISA_donnees » à côté d’ELISA.exe. Base et preuves chiffrées en AES-256-GCM, une sous-clé par usage. La clé maître est protégée par ton mot de passe ELISA (PBKDF2, 600 000 itérations) : le dossier peut être copié sur un autre PC ou une clé USB, il reste illisible sans le mot de passe. La clé est effacée de la mémoire quand ELISA est verrouillé. Les exports (PDF, CSV, sauvegardes) quittent ce périmètre : stocke-les en lieu sûr.';
const PROTECT = 'Base et preuves chiffrées en AES-256-GCM, une sous-clé par usage. La clé maître est protégée deux fois : par ton mot de passe ELISA (PBKDF2, 600 000 itérations) et par Windows (DPAPI). Sans le mot de passe, les fichiers restent illisibles, même depuis ta session Windows ; la clé est effacée de la mémoire quand ELISA est verrouillé. Les exports (PDF, CSV, sauvegardes) quittent ce périmètre : stocke-les en lieu sûr.';

export async function openSecurity({ lockApp }) {
  const st = await api.status().catch(() => ({}));
  const o = h('input.input', { type: 'password', autocomplete: 'current-password' });
  const n1 = h('input.input', { type: 'password', autocomplete: 'new-password' });
  const n2 = h('input.input', { type: 'password', autocomplete: 'new-password' });
  const err = h('div.err-line');
  const bar = h('i');
  n1.oninput = () => { const p = n1.value; let s = 0; if (p.length >= 12) s++; if (/[A-Z]/.test(p)) s++; if (/\d/.test(p)) s++; if (/[^A-Za-z0-9\s]/.test(p)) s++; if (p.length >= 16) s++; bar.style.width = s * 20 + '%'; bar.style.background = s < 3 ? 'var(--red)' : s < 5 ? 'var(--amber)' : 'var(--green)'; };
  const pane = h('div');
  const LOCKS = [{ value: '0', label: 'Désactivé (déconseillé)' }, { value: '5', label: 'Après 5 min' }, { value: '10', label: 'Après 10 min' }, { value: '15', label: 'Après 15 min (recommandé)' }, { value: '30', label: 'Après 30 min' }, { value: '60', label: 'Après 1 h' }];
  const curLock = String((st.settings && st.settings.lockMinutes != null) ? st.settings.lockMinutes : 15);
  const lockSel = Select({ options: LOCKS, value: curLock, onChange: async (val) => {
    const m = Number(val);
    try { await api.settings({ lockMinutes: m }); setIdleMinutes(m); window.dispatchEvent(new CustomEvent('elisa:settings', { detail: { lockMinutes: m } })); toast(m ? `Verrouillage automatique après ${m} min d’inactivité` : 'Verrouillage automatique désactivé', m ? 'ok' : 'err'); } catch (e) { toast(e.message, 'err'); }
  } });
  const secure = h('div.stack', { style: { gap: '14px' } },
    h('div.card.inset', h('b', 'Verrouillage automatique'), h('p.hint', { style: { margin: '6px 0 10px' } }, 'Sans activité, ELISA enregistre puis se verrouille : le mot de passe est redemandé. La session serveur expire aussi (2 min plus tard) et dure 12 h au maximum.'), lockSel),
    field('Mot de passe actuel', o), field('Nouveau mot de passe', n1), h('div.pw-meter', bar),
    h('div.hint', st.policy || '12 caractères minimum, une majuscule, un chiffre, un caractère spécial.'),
    field('Confirmer le nouveau mot de passe', n2), err,
    h('div.card.inset', h('b', 'Protection des données'), h('p.hint', { style: { margin: '6px 0 0' } }, st.portable ? PROTECT_PORTABLE : PROTECT)),
    h('div.row', btn('Changer le mot de passe', { kind: 'primary', onClick: async () => {
      if (n1.value !== n2.value) { err.textContent = 'Les deux mots de passe ne correspondent pas.'; return; }
      try { await api.password(o.value, n1.value); toast('Mot de passe modifié'); M.close(true); } catch (e) { err.textContent = e.message; M.el.classList.remove('shake'); void M.el.offsetWidth; M.el.classList.add('shake'); }
    } }), btn('Verrouiller maintenant', { icon: 'lock', onClick: () => lockApp() })),
    h('div.card.inset', { style: { borderColor: '#ff453a66' } }, h('b', 'Réinitialiser ELISA'),
      h('p.hint', { style: { margin: '6px 0 10px' } }, 'Efface définitivement toutes les données de ce poste : clients, contrôles, preuves, documents, notes, journal, sauvegardes de fermeture, réglages et sauvegarde récurrente. ELISA redevient vierge (admin / admin), avec le client de démonstration disponible. Les archives déjà exportées ou déposées dans un dossier ne sont pas touchées.'),
      btn('Réinitialiser…', { kind: 'danger', icon: 'trash', onClick: async () => {
        const o = await formModal({ title: 'Réinitialiser ELISA ?', sub: 'Toutes les données de ce poste seront effacées, sans retour possible. Fais d’abord une sauvegarde si tu veux les garder.', submit: 'Tout effacer',
          fields: [{ key: 'pw', label: 'Mot de passe actuel', type: 'password', trim: false, full: true }, { key: 'cf', label: 'Tape EFFACER pour confirmer', full: true }],
          validate: (x) => (!x.pw ? 'Mot de passe requis' : x.cf !== 'EFFACER' ? 'Tape EFFACER en majuscules' : null) });
        if (!o) return;
        try { await api.reset(o.pw, o.cf); M.close(); toast('ELISA a été réinitialisé.'); setTimeout(() => location.reload(), 1200); } catch (e) { toast(e.message, 'err', 6000); }
      } })));
  const fd = (d) => { const [y, m, j] = String(d || '').split('-'); return j ? `${j}-${m}-${y}` : (d || ''); };
  const credits = h('div.card.inset', { style: { textAlign: 'center', padding: '28px 20px' } },
    h('img', { src: '/assets/logo.png', alt: 'ELISA', style: { height: '84px', marginBottom: '10px' } }),
    h('h2', { style: { margin: '0 0 4px' } }, 'ELISA'),
    h('div.muted', { style: { marginBottom: '18px' } }, 'Enterprise Leadership, Intelligence, Security & Assurance'),
    h('div', { style: { fontSize: '15px', lineHeight: 1.7 } }, 'Logiciel de pilotage de la sécurité des systèmes d’information'),
    h('div.hint', { style: { marginTop: '14px' } }, `Version ${st.version || '—'} — ${fd(st.released)}`),
    h('div.hint', { style: { marginTop: '4px' } }, '© 2026 ELISA. Tous droits réservés.'));
  let tab = 'sec';
  const draw = () => {
    if (tab === 'sec') pane.replaceChildren(secure);
    else if (tab === 'bak') pane.replaceChildren(backupPane());
    else if (tab === 'cred') pane.replaceChildren(credits);
    else pane.replaceChildren(trail.render({ rerender: draw }));
    M.el.classList.toggle('xwide', tab === 'log');
  };
  const tabs = seg([{ value: 'sec', label: 'Sécurité' }, { value: 'bak', label: 'Sauvegarde' }, { value: 'log', label: 'Journal' }, { value: 'cred', label: 'Crédits' }], tab, (v) => { tab = v; draw(); });
  const M = modal({
    title: 'Compte', sub: 'Sécurité du compte et journal d’audit infalsifiable',
    body: h('div.stack', { style: { gap: '14px' } }, h('div.row', tabs), pane),
    actions: [{ label: 'Fermer', onClick: () => null }],
  });
  draw();
}
