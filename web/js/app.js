import { $, h, sleep, debounce } from './util.js';
import { icon } from './icons.js';
import { api } from './api.js';
import { clientAvatar } from './avatar.js';
import * as store from './store.js';
import { S, client, loadCatalog, loadDB, setClient, flush, metrics, emit } from './store.js';
import { toast, popover, closePop, modal, confirmBox, formModal, field, btn, empty } from './ui.js';
import { openSecurity } from './views/security.js';
import { startIdle, setIdleMinutes } from './idle.js';
import { seedDemoFull } from './demo.js';
import home from './views/home.js';
import clients from './views/clients.js';
import people from './views/people.js';
import profile from './views/profile.js';
import audit from './views/audit.js';
import graphs from './views/graphs.js';
import risks from './views/risks.js';
import actions from './views/actions.js';
import kanban from './views/kanban.js';
import map from './views/map.js';
import advice from './views/advice.js';
import summary from './views/summary.js';
import proofs from './views/proofs.js';
import exportsView from './views/exports.js';
import docs from './views/docs.js';
import xref from './views/xref.js';
import notes from './views/notes.js';
import veille from './views/veille.js';

const VIEWS = [
  { g: 'Pilotage', v: [home, summary, graphs, notes] },
  { g: 'Client', v: [clients, people, profile] },
  { g: 'Conformité', v: [audit, xref, advice, docs, proofs] },
  { g: 'Risques & actions', v: [risks, actions, kanban] },
  { g: 'Système d’information', v: [map, veille] },
  { g: 'Livrables', v: [exportsView] },
];
const ALL = VIEWS.flatMap((x) => x.v);
let settings = { theme: 'auto', sidebar: 'full' };
let current = null, cleanup = null, shell = {}, booted = false;

// ---------- thème ----------
const mq = matchMedia('(prefers-color-scheme: dark)');
export function applyTheme() {
  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && mq.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = dark ? '#0d1018' : '#eef2fa';
  shell.themeBtn && (shell.themeBtn.innerHTML = icon(dark ? 'sun' : 'moon'));
}
export function toggleTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  settings.theme = dark ? 'light' : 'dark'; applyTheme(); api.settings({ theme: settings.theme });
  document.documentElement.classList.add('theming'); // les vues se redessinent pour les couleurs des graphiques
  rerender(true);
}
mq.addEventListener('change', () => { if (settings.theme === 'auto') { applyTheme(); booted && rerender(true); } });

// ---------- connexion ----------
function pwStrength(p) { let s = 0; if (p.length >= 12) s++; if (/[A-Z]/.test(p)) s++; if (/\d/.test(p)) s++; if (/[^A-Za-z0-9\s]/.test(p)) s++; if (p.length >= 16) s++; return s; }
async function loginScreen(st) {
  return new Promise((resolve) => {
    const root = h('div.login');
    document.body.append(root);
    const err = h('div.err-line');
    const user = h('input.input', { value: 'admin', autocomplete: 'username' });
    const pw = h('input.input', { type: 'password', autocomplete: 'current-password', placeholder: 'Mot de passe' });
    let card, timer;
    const show = (c) => { card && card.remove(); card = c; root.append(c); setTimeout(() => (c.querySelector('input[type=password]') || c.querySelector('input')).focus(), 60); };
    const shake = () => { card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake'); };
    let info = null;
    const finish = () => { root.style.transition = 'opacity .4s'; root.style.opacity = 0; setTimeout(() => { root.remove(); resolve(info); }, 380); };
    const countdown = (secs) => { clearInterval(timer); let s = secs; const tick = () => { err.textContent = s > 0 ? `Trop de tentatives. Nouvel essai dans ${s} s.` : ''; if (s-- <= 0) clearInterval(timer); }; tick(); timer = setInterval(tick, 1000); };
    const head = (title, sub) => [h('img', { src: '/assets/logo.png', alt: 'ELISA' }), h('h1', title), h('div.tag', sub)];
    const loginCard = () => {
      const go = async () => {
        if (!pw.value) return;
        const r = await api.login(user.value, pw.value).catch(() => ({ ok: false }));
        if (r.ok) { info = r; if (r.firstLogin) return firstCard(pw.value); return finish(); }
        pw.value = ''; shake(); pw.focus();
        if (r.wait) countdown(r.wait); else err.textContent = 'Identifiant ou mot de passe incorrect.';
      };
      pw.onkeydown = (e) => { if (e.key === 'Enter') go(); };
      return h('div.login-card', head('ELISA', 'Enterprise Leadership, Intelligence, Security & Assurance'),
        field('Identifiant', user), field('Mot de passe', pw), err, h('button.btn.primary', { onclick: go }, 'Se connecter'));
    };
    const firstCard = (old) => {
      const n1 = h('input.input', { type: 'password', autocomplete: 'new-password' }), n2 = h('input.input', { type: 'password', autocomplete: 'new-password' });
      const bar = h('i'); const e2 = h('div.err-line');
      n1.oninput = () => { const s = pwStrength(n1.value); bar.style.width = s * 20 + '%'; bar.style.background = s < 3 ? 'var(--red)' : s < 5 ? 'var(--amber)' : 'var(--green)'; };
      const go = async () => {
        if (n1.value !== n2.value) { e2.textContent = 'Les deux mots de passe ne correspondent pas.'; return shake(); }
        try { await api.password(old, n1.value); finish(); } catch (e) { e2.textContent = e.message; shake(); }
      };
      n2.onkeydown = (e) => { if (e.key === 'Enter') go(); };
      show(h('div.login-card', head('Première connexion', 'Définis le mot de passe administrateur'),
        field('Nouveau mot de passe', n1), h('div.pw-meter', bar), h('div.hint', { style: { textAlign: 'left', fontSize: '12px', color: 'var(--fg-3)', margin: '6px 0 12px' } }, st.policy),
        field('Confirmer le mot de passe', n2), e2, h('button.btn.primary', { onclick: go }, 'Valider le mot de passe')));
    };
    show(loginCard());
    if (st.wait) countdown(st.wait);
  });
}

// ---------- coque ----------
function buildShell() {
  const nav = h('nav.nav');
  const items = new Map();
  VIEWS.forEach(({ g, v }) => {
    nav.append(h('div.nav-group', g));
    v.forEach((view) => {
      const it = h('button.nav-item', { title: view.title, onclick: () => go(view.id) }, h('span', { html: icon(view.icon), style: { display: 'contents' } }), h('span', view.title));
      items.set(view.id, it); nav.append(it);
    });
  });
  shell.items = items;
  shell.themeBtn = h('button.ibtn', { title: 'Changer de thème', 'aria-label': 'Changer de thème', onclick: toggleTheme });
  const side = h('aside.sidebar.glass', { class: settings.sidebar === 'mini' ? 'mini' : '' },
    h('div.brand', h('img', { src: '/assets/logo.png', alt: '' }), h('div.brand-t', 'ELISA', h('small', 'Pilotage RSSI'))),
    nav,
    h('div.side-foot', shell.themeBtn,
      h('button.ibtn', { title: 'Compte : sécurité et journal', 'aria-label': 'Compte : sécurité et journal', html: icon('user'), onclick: () => openSecurity({ lockApp }) }),
      h('button.ibtn', { title: 'Réduire le menu', 'aria-label': 'Réduire le menu', html: icon('chevl'), onclick: () => { side.classList.toggle('mini'); settings.sidebar = side.classList.contains('mini') ? 'mini' : 'full'; api.settings({ sidebar: settings.sidebar }); } }),
      h('button.ibtn', { title: 'Enregistrer et quitter', 'aria-label': 'Quitter', html: icon('power'), onclick: quit })));
  shell.title = h('h1'); shell.sub = h('div.sub');
  shell.pill = h('button.client-pill', { onclick: () => clientMenu(shell.pill) });
  shell.save = h('span.badge.plain.b-gray', { style: { transition: 'opacity .4s', opacity: 0 } });
  shell.content = h('main.content');
  const top = h('header.topbar.glass', h('div', shell.title, shell.sub), h('div.spacer'), shell.save, shell.pill);
  const app = h('div.app', side, h('div.main', top, shell.content));
  const bg = h('div.bg', h('i'), h('i'), h('i'));
  document.body.append(bg, app);
  shell.app = app; shell.bg = bg;
  let hideT;
  S.onSave = (s) => {
    const el = shell.save; clearTimeout(hideT);
    el.className = 'badge plain ' + (s === 'error' ? 'b-red' : s === 'saved' ? 'b-green' : 'b-gray'); el.style.opacity = 1;
    el.textContent = s === 'error' ? 'Échec de l’enregistrement' : s === 'saved' ? 'Enregistré ✓' : 'Enregistrement…';
    if (s === 'saved') hideT = setTimeout(() => (el.style.opacity = 0), 1600);
  };
  S.onError = async (e) => {
    if (e.status === 409) { await modal({ title: 'Données modifiées ailleurs', body: 'Les données ont été modifiées dans une autre fenêtre ELISA. Recharge l’application pour repartir de la version à jour.', dismiss: false, actions: [{ label: 'Recharger', kind: 'primary', onClick: () => location.reload() }] }); }
    else toast(e.message || 'Impossible d’enregistrer', 'err', 6000);
  };
}
function paintClient() {
  const c = client();
  shell.pill.replaceChildren(clientAvatar(c, 'av'), h('b', c ? c.nom : 'Aucun client'), h('span', { html: icon('chevd'), style: { display: 'contents' } }));
}
function clientMenu(anchor) {
  const list = h('div'); const q = h('input.input', { placeholder: 'Rechercher un client…' });
  const draw = () => {
    const v = q.value.toLowerCase();
    list.replaceChildren(...S.db.clients.filter((c) => c.nom.toLowerCase().includes(v)).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')).map((c) => h('button.pop-item', { class: c.id === S.clientId ? 'sel-on' : '', onclick: () => { closePop(); selectClient(c.id); } }, clientAvatar(c, 'avatar'), h('span', c.nom))));
    if (!list.children.length) list.append(h('div.muted', { style: { padding: '10px 12px' } }, 'Aucun client'));
  };
  q.oninput = draw; draw();
  popover([h('div.pop-search', q), list, h('div.pop-sep'), h('button.pop-item', { onclick: () => { closePop(); go('clients'); } }, h('span', { html: icon('plus'), style: { display: 'contents' } }), 'Nouveau client…')], anchor, { width: 320 });
  q.focus();
}
export function selectClient(id) { setClient(id); paintClient(); rerender(); }

// ---------- navigation ----------
export function go(id, replace) { if (location.hash !== '#/' + id) { if (replace) location.replace('#/' + id); else location.hash = '#/' + id; } else render(); }
export function rerender(soft) { render(soft); }
async function render(soft) {
  const id = location.hash.replace('#/', '') || 'home';
  const view = ALL.find((v) => v.id === id) || home;
  closePop();
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  const prevScroll = soft && current === view ? shell.content.scrollTop : 0;
  current = view;
  shell.items.forEach((it, k) => it.classList.toggle('on', k === view.id));
  const c = client();
  shell.title.textContent = view.title; shell.sub.textContent = view.sub || '';
  paintClient(); updateBadges();
  const ctx = { go, rerender: () => rerender(true), selectClient, needClient: () => !c && !view.noClient };
  let el;
  try {
    if (!c && !view.noClient) el = h('div.view', h('div.card.glass', empty('building', 'Aucun client sélectionné', 'Crée une fiche client pour commencer le pilotage, ou explore ELISA avec un client de démonstration.', h('div.row', btn('Créer un client', { kind: 'primary', icon: 'plus', onClick: () => go('clients') }), btn('Client de démonstration', { icon: 'sparkle', onClick: async () => { await seedDemoFull(); paintClient(); go('home'); rerender(); toast('Client de démonstration créé'); } })))));
    else { const r = await view.render(ctx); el = r.el || r; cleanup = r.cleanup || null; }
  } catch (e) { console.error(e); api.log(String(e && e.stack || e)); el = h('div.view', h('div.card.glass', empty('alert', 'Une erreur est survenue', String(e.message || e)))); }
  el.classList.add('view'); if (!soft) el.classList.add('enter');
  [...el.children].forEach((ch, i) => ch.style.setProperty('--i', i));
  shell.content.replaceChildren(el);
  shell.content.scrollTop = prevScroll;
}
function updateBadges() {
  const it = shell.items.get('actions'); if (!it) return;
  it.querySelector('.count')?.remove();
  if (client()) { const m = metrics(); if (m.overdue) it.append(h('span.count', m.overdue)); }
}
window.addEventListener('hashchange', () => render());
window.addEventListener('elisa:settings', (e) => Object.assign(settings, e.detail || {}));
store.subscribe(() => updateBadges());

// ---------- verrouillage / sortie ----------
async function lockApp(reason = 'Verrouillage manuel') { try { store.audit('session.lock', reason, null); } catch { /* base non chargée */ } await flush(); await api.lock().catch(() => {}); location.reload(); }
// Session expirée côté serveur (veille du PC, délai dépassé) : reconnexion sur place, sans perdre les modifications en attente
let reauthing = false;
window.addEventListener('elisa:locked', async () => {
  if (!booted || reauthing) return; reauthing = true;
  try {
    const st = await api.status();
    const r = await loginScreen(st);
    store.audit('session.open', 'Reconnexion après expiration de la session' + (r && r.failedSince ? ` — ${r.failedSince} tentative(s) échouée(s) entre-temps` : ''), null);
    setIdleMinutes(settings.lockMinutes ?? 15);
    await flush();
  } finally { reauthing = false; }
});
async function quit() {
  if (!(await confirmBox({ title: 'Quitter ELISA ?', text: 'Les données sont enregistrées et chiffrées, puis une sauvegarde de fermeture est créée. L’application se ferme.', ok: 'Enregistrer et quitter' }))) return;
  await flush();
  try { await api.quit(); } catch {}
  document.body.innerHTML = '';
  document.body.append(h('div.bg', h('i'), h('i'), h('i')), h('div.login', h('div.login-card', h('img', { src: '/assets/logo.png' }), h('h1', 'À bientôt'), h('div.tag', 'Données enregistrées et chiffrées. Tu peux fermer cette fenêtre.'))));
  setTimeout(() => window.close(), 600);
}
window.addEventListener('keydown', (e) => {
  if (!booted) return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); clientMenu(shell.pill); }
});
window.addEventListener('error', (e) => api.log('window.error: ' + e.message + ' @' + e.filename + ':' + e.lineno));
window.addEventListener('unhandledrejection', (e) => api.log('rejection: ' + (e.reason && e.reason.stack || e.reason)));

// ---------- démarrage ----------
(async function boot() {
  const st = await api.status();
  settings = Object.assign(settings, st.settings || {});
  document.body.append(h('div.bg', h('i'), h('i'), h('i')));
  applyTheme();
  let loginInfo = null;
  if (!st.unlocked || st.firstLogin) loginInfo = await loginScreen(st);
  document.querySelectorAll('body > .bg').forEach((n) => n.remove());
  await loadCatalog(); await loadDB();
  try { const r = sessionStorage.getItem('elisa_restored'); if (r) { sessionStorage.removeItem('elisa_restored'); store.audit('backup.restore', `Base restaurée depuis l’archive « ${r} »`, null); } } catch { /* sans incidence */ }
  // Installation neuve : un client d'exemple complet est créé une seule fois (présentation)
  if (!S.db.clients.length && !(S.db.ui && S.db.ui.demoInit)) { try { await seedDemoFull(); } catch (e) { api.log('demo: ' + e.message); } }
  if (loginInfo && loginInfo.alert) {
    store.audit('integrity.alert', 'Alerte d’intégrité à l’ouverture : ' + loginInfo.alert, null);
    await modal({ title: 'Alerte d’intégrité de la base', body: loginInfo.alert + ' Si ce n’est pas toi (restauration manuelle de fichiers, copie d’un ancien dossier), considère le poste comme compromis : vérifie le journal et l’ancre conservée hors du PC.', dismiss: false, actions: [{ label: 'J’ai compris', kind: 'primary' }] });
  }
  if (loginInfo) {
    const f = loginInfo.failedSince || 0;
    store.audit('session.open', 'Ouverture de session' + (f ? ` — ${f} tentative(s) de connexion échouée(s) depuis la précédente` : ''), null);
  }
  buildShell(); applyTheme(); booted = true;
  if (loginInfo && loginInfo.failedSince) toast(`${loginInfo.failedSince} tentative(s) de connexion échouée(s) depuis ta dernière connexion. Si ce n’était pas toi, change ton mot de passe.`, 'err', 9000);
  startIdle({ minutes: settings.lockMinutes ?? 15, lock: (m) => lockApp(`Verrouillage automatique après ${m} min d’inactivité`), touch: () => api.touch() });
  if (!location.hash) location.hash = '#/home';
  await render();
  setInterval(() => api.ping(), 20000); api.ping();
  window.addEventListener('pagehide', () => navigator.sendBeacon('/api/bye'));
  window.addEventListener('beforeunload', () => { if (S.dirty) flush(); });
})();
