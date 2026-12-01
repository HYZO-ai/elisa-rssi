// Client d'exemple complet (présentation) : questionnaire, personnes, risques, plan d'action, cartographie,
// profil, documents du registre, preuves, déclaration d'applicabilité et notes.
import { S, nid, commit, seedDemo, setClient, controlsOf, setControlComment } from './store.js';
import { generate } from './docgen.js';
import { newDoc } from './views/docs.js';
import { setSoa, setMeta } from './soa.js';
import { storeProof } from './views/proofkit.js';
import { pad, todayISO } from './util.js';

const inDays = (n) => { const t = new Date(); t.setDate(t.getDate() + n); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
const stampNow = () => { const d = new Date(); return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };

export async function seedDemoFull() {
  const id = seedDemo();
  setClient(id);
  const c = S.db.clients.find((x) => x.id === id);
  const ctx = { nom: c.nom, secteur: c.secteur, taille: c.taille, dsi: c.dsi, ville: c.ville, nis2: c.nis2, dora: c.dora };

  // Registre documentaire : documents à différents stades de cycle de vie
  const docs = [
    ['pssi', 'politique', { statut: 'Approuvé', version: '1.0', approbateur: 'Julien Moreau', dateApprobation: inDays(-40), prochaineRevue: inDays(325) }],
    ['mfa', 'politique', { statut: 'Approuvé', version: '1.1', approbateur: 'Julien Moreau', dateApprobation: inDays(-12), prochaineRevue: inDays(353) }],
    ['sauvegarde', 'procedure', { statut: 'En relecture', version: '0.3', prochaineRevue: inDays(20) }],
    ['incident', 'procedure', { statut: 'En relecture', version: '0.2', prochaineRevue: inDays(10) }],
    ['teletravail', 'politique', { statut: 'Brouillon', version: '0.1' }],
    ['charte', 'politique', { statut: 'Approuvé', version: '2.0', approbateur: 'Julien Moreau', dateApprobation: inDays(-400), prochaineRevue: inDays(-35) }],
  ];
  for (const [theme, kind, meta] of docs) {
    const g = generate(theme, kind, ctx);
    if (g) newDoc({ type: g.type, theme: g.theme, titre: g.titre, html: g.html, proprietaire: c.dsi, ...meta });
  }

  // Commentaires d'audit et preuves (fichiers texte chiffrés) sur des contrôles conformes
  const ok = controlsOf(id).filter((k) => /^Conforme/.test(k.statut));
  const comments = ['Constat vérifié sur place avec le DSI : dispositif en place et documenté.', 'Preuve fournie : export de configuration daté, revue trimestrielle effectuée.', 'Conforme : procédure appliquée, contrôle par échantillonnage sur 10 dossiers.', 'Validé lors de l’entretien avec le responsable infrastructure.'];
  ok.slice(0, 8).forEach((k, i) => setControlComment(k.id, comments[i % comments.length]));
  const proofs = [
    ['Export_regles_pare-feu.txt', 'FortiGate 100F — extrait de la politique de filtrage (exemple)\nRègle 12  ALLOW  LAN -> DMZ  tcp/443  journalisation activée\nRègle 13  ALLOW  WAN -> DMZ  tcp/443  journalisation activée\nRègle 99  DENY   any -> any  journalisation activée\n'],
    ['Rapport_sauvegarde_Veeam.txt', 'Veeam Backup — rapport hebdomadaire (exemple)\nTâches réussies : 42 / 42\nCopie hors ligne : OK (bande, rotation hebdomadaire)\nDernier test de restauration : réussi, durée 47 min\n'],
    ['Liste_comptes_administrateurs.txt', 'Revue des comptes à privilèges (exemple)\n6 comptes administrateurs nominatifs, 0 compte générique actif\nMFA activé : 6 / 6\nDernière revue : trimestre en cours\n'],
    ['PV_sensibilisation.txt', 'Campagne de sensibilisation (exemple)\nParticipants : 388 / 420 (92 %)\nTaux de clic à la simulation d’hameçonnage : 7 %\n'],
  ];
  for (let i = 0; i < proofs.length && i < ok.length; i++) {
    try { await storeProof(ok[i].id, new Blob([proofs[i][1]], { type: 'text/plain;charset=utf-8' }), proofs[i][0]); } catch { /* preuve facultative */ }
  }
  const pr = S.db.proofs.filter((p) => p.clientId === id);
  pr.forEach((p, i) => { p.statut = i < 3 ? 'Valide' : 'À vérifier'; p.categorie = ['Réseau', 'Continuité', 'Accès', 'Gouvernance'][i] || p.categorie; });

  // Déclaration d'applicabilité : périmètre, approbation, exclusions justifiées
  setMeta({ version: '1.0', perimetre: 'Site principal : production, SI de gestion et automates de la ligne 2', approbateur: 'Julien Moreau (directeur des opérations)' });
  setSoa('8.25', { app: false, just: 'Aucun développement logiciel interne : les applications sont des progiciels du marché.' });
  setSoa('8.28', { app: false, just: 'Pas de codage interne ; exigences de sécurité portées par les contrats éditeurs (voir 5.20).' });
  setSoa('8.30', { app: false, just: 'Aucun développement externalisé à ce jour ; mesure à réévaluer si un projet spécifique est lancé.' });

  // Notes du RSSI
  const notes = [
    ['Comité sécurité du mois', 'Comité sécurité du mois\nDécidé : MFA obligatoire pour tous les accès distants avant fin janvier.\n- [ ] @Camille diffuser la politique MFA aux équipes avant le 15/12 !!\n- [ ] Mehdi : isoler le réseau de sauvegarde (VLAN dédié)\n-> relancer l’intégrateur pour le devis du SOC managé asap\nRisque : automates de la ligne 2 accessibles par le prestataire sans MFA, critique !\nDevis SOC managé : 18 k€/an, à confirmer avec la direction financière ?\nIdée : simulation d’hameçonnage au T1 pour mesurer les progrès\n- [x] inventaire des comptes administrateurs\nProchain comité jeudi 14h'],
    ['Entretien DPO', 'Entretien DPO\nSophie Lambert : registre des traitements à jour, 2 traitements RH à revoir.\nQui valide les durées de conservation des journaux ?\nRefusé : pas de budget pour un outil de DLP cette année.\nPenser à ajouter la clause de notification d’incident dans le contrat de l’infogérant.'],
  ];
  notes.forEach(([titre, texte], i) => (S.db.notes ||= []).push({ id: nid('note'), clientId: id, titre, texte, epingle: i === 0, creeLe: stampNow(), modifieLe: stampNow(), modifieIso: new Date(Date.now() - i * 3600e3).toISOString() }));

  S.db.ui = S.db.ui || {}; S.db.ui.demoInit = todayISO();
  // Veille sécurité : technologies déclarées pour le rapprochement avec les alertes
  (S.db.veille ||= {})[id] = { tech: ['Windows Server 2022', 'Microsoft Exchange', 'OpenSSH', 'Java (applications métier)', 'nginx (portail fournisseurs)'], absent: ['Citrix', 'Ivanti', 'SonicWall'], marks: {} };
  commit();
  return id;
}
