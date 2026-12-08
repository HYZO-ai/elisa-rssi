// Conseiller RSSI : moteur d'expertise local (hors ligne) + modèle de langage optionnel (API compatible OpenAI : Ollama, LM Studio…)
import { S, client, metrics, domainStats, risksOf, actionsOf, controlsOf, nodesOf, edgesOf, riskScore, ST, isNA, findIPs } from './store.js';
import { isOverdue } from './util.js';
import { api } from './api.js';

const has = (re, s) => re.test(String(s || ''));

// ---------- contexte client ----------
const band = (n) => (n == null ? 'inconnue' : n < 50 ? 'TPE' : n < 250 ? 'PME' : n < 5000 ? 'ETI' : 'grande entreprise');
export function gather() {
  const c = client(), cid = c.id, m = metrics(), ds = domainStats();
  const prof = S.db.profile[cid] || {};
  const pf = (re) => { const k = Object.keys(prof).find((q) => re.test(q)); return k ? { q: k, a: String(prof[k] || '').trim() } : null; };
  let size = parseInt(String(c.taille || '').replace(/\s/g, '').match(/\d+/)?.[0] || '', 10);
  if (!(size > 0)) { const f = pf(/collaborateurs/i); size = f && parseInt((f.a.replace(/\s/g, '').match(/\d+/) || [])[0], 10); }
  size = size > 0 ? size : null;
  const risks = [...risksOf(cid)].sort((a, b) => riskScore(b) - riskScore(a));
  const acts = actionsOf(cid), late = acts.filter((a) => a.statut !== 'Terminée' && isOverdue(a.echeance)), open = acts.filter((a) => a.statut !== 'Terminée');
  const nodes = nodesOf(cid), edges = edgesOf(cid);
  const t = (n) => [n.kind, n.label, n.vendor, n.zone].join(' ');
  const zones = new Set(nodes.map((n) => (n.zone || '').trim()).filter(Boolean));
  const map = {
    count: nodes.length, links: edges.length, zones: zones.size,
    internet: nodes.filter((n) => /internet|public|externe/i.test(n.exposure || '')),
    vendors: nodes.filter((n) => /prestataire|tiers/i.test(n.exposure || '')),
    unknownExp: nodes.filter((n) => /inconnu/i.test(n.exposure || '')),
    fw: nodes.some((n) => n.kind === 'Pare-feu' || has(/firewall|fortigate|palo|pfsense|stormshield|checkpoint/i, t(n))),
    backup: nodes.some((n) => n.kind === 'Sauvegarde' || has(/veeam|backup|sauvegarde|acronis|commvault|rubrik|cohesity/i, t(n))),
    ot: nodes.filter((n) => n.kind === 'OT / industriel'), ad: nodes.some((n) => n.kind === 'AD / IAM' || has(/active directory|entra|azure ad|ldap/i, t(n))),
    cloud: nodes.filter((n) => n.kind === 'Cloud'), servers: nodes.filter((n) => /serveur|hyperviseur|datacenter|base de donn/i.test(n.kind)), vendorsNames: [...new Set(nodes.map((n) => n.vendor).filter(Boolean))].slice(0, 8),
  };
  const ans = { mfa: pf(/mfa/i), edr: pf(/edr|antivirus/i), offline: pf(/hors ligne|immuable/i), restore: pf(/test de restauration/i), rssi: pf(/rssi est-il/i), correctifs: pf(/correctifs/i), scans: pf(/scans de vuln/i), host: pf(/hébergement/i) };
  const neg = (x) => x && /^(non|aucun|jamais|pas |partiel)/i.test(x.a);
  const answered = Object.values(prof).filter((v) => String(v || '').trim()).length;
  const ko = controlsOf(cid).filter((k) => k.statut === ST.KO), notEval = m.applicable.length - m.assessed.length;
  const missing = [];
  if (!risks.length) missing.push(['Aucun risque enregistré', 'Renseigne les scénarios dans l’onglet Risques : les conseils seront alors ciblés.']);
  if (!nodes.length) missing.push(['Cartographie vide', 'Ajoute les équipements et leur exposition dans « Cartographie du SI ».']);
  if (!size) missing.push(['Effectif inconnu', 'Renseigne l’effectif dans Clients ou Profil pour dimensionner les mesures.']);
  if (answered < 6) missing.push(['Profil peu renseigné', 'Réponds aux questions de l’onglet Profil (MFA, EDR, sauvegardes…).']);
  if (!acts.length) missing.push(['Aucune action au plan', 'Le plan d’action est vide : les conseils proposent des actions à créer.']);
  if (m.applicable.length && notEval / m.applicable.length > .5) missing.push([`${notEval} contrôles non évalués`, 'Évalue les contrôles dans l’onglet Audit pour affiner le diagnostic.']);
  return { c, cid, m, ds, risks, acts, late, open, nodes, map, prof, ans, neg, size, sz: band(size), ko, missing, weak: ds.filter((d) => d.applicable && d.maturity < .4).sort((a, b) => a.maturity - b.maturity), generic: !risks.length && !nodes.length };
}

// ---------- bibliothèque de savoir-faire ----------
const ls = (x, n = 4) => x.slice(0, n).map((v) => v.label || v).join(', ');
const per = (X, a, b, c) => (X.sz === 'TPE' ? a : X.sz === 'PME' || X.sz === 'inconnue' ? b : c);
export const PB = {
  ransomware: { keys: /ransom|rançon|chiffr|crypto-?verrou|malware|logiciel malveillant/i, title: 'Se prémunir du ransomware et savoir restaurer', prio: 1, effort: 'Rapide à moyen', refs: 'ISO 27002 8.13 / 8.7 · NIS2 art. 21(2)(c)',
    why: (X) => `Le ransomware est le scénario qui arrête le plus d’organisations. ${X.map.backup ? 'Une solution de sauvegarde est cartographiée, mais sans copie isolée et testée elle ne protège pas.' : 'Aucune solution de sauvegarde n’apparaît dans la cartographie.'}${X.ans.offline && X.neg(X.ans.offline) ? ' Le profil indique l’absence de copie hors ligne ou immuable.' : ''}${X.map.internet.length ? ` ${X.map.internet.length} équipement(s) exposé(s) à Internet augmentent la surface d’entrée.` : ''}`,
    steps: (X) => ['Appliquer la règle 3-2-1-1-0 : 3 copies, 2 supports, 1 hors site, 1 hors ligne ou immuable, 0 erreur après test de restauration.', 'Isoler la console et les dépôts de sauvegarde : compte dédié avec MFA, hors domaine Active Directory de production.', 'Réaliser un test de restauration complet d’une application critique et mesurer le temps réel (RTO) ; consigner la preuve.', per(X, 'Déployer un EDR managé (MDR) : inutile de bâtir un SOC interne à cette taille.', 'Déployer un EDR sur 100 % des postes et serveurs, avec supervision 24/7 externalisée si possible.', 'Couvrir tout le parc par un EDR/XDR relié à un SOC ou MDR 24/7 ; automatiser l’isolement des postes.'), 'Fermer les accès RDP/SMB exposés, corriger en priorité les équipements d’accès (VPN, pare-feu, messagerie) sous 7 jours pour les failles activement exploitées.', 'Rédiger et tester une fiche réflexe « ransomware » : qui décide, comment isoler, qui appeler (assurance, ANSSI/CERT, prestataire), contacts imprimés hors SI.'] },
  phishing: { keys: /phishing|hame[cç]on|fraude|usurp|arnaque|président|virement|ingénierie sociale|social engineering/i, title: 'Réduire le risque d’hameçonnage et de fraude', prio: 2, effort: 'Rapide', refs: 'ISO 27002 6.3 / 8.23 · NIS2 art. 21(2)(g)',
    why: (X) => `Le facteur humain reste le vecteur d’entrée principal.${X.ans.mfa && X.neg(X.ans.mfa) ? ' Le MFA n’étant pas généralisé, un mot de passe volé suffit à entrer.' : ''}`,
    steps: (X) => ['Activer le MFA résistant au phishing (clé FIDO2 ou passkeys) au moins pour les comptes à privilèges, la direction et la comptabilité.', 'Configurer SPF, DKIM et DMARC en mode rejet sur les domaines du client ; activer la protection avancée de la messagerie (liens, pièces jointes).', 'Imposer une double validation hors canal pour tout changement de RIB et virement exceptionnel.', per(X, 'Sensibiliser en 30 min, 2 fois par an, avec campagnes de simulation légères.', 'Programme de sensibilisation trimestriel avec simulations et suivi du taux de signalement.', 'Programme continu par population (direction, finance, IT), indicateurs de signalement, remédiation ciblée.'), 'Mettre un bouton « signaler un e-mail suspect » et une procédure de réponse en moins de 1 h.'] },
  admin: { keys: /admin|privil[eè]g|compte|identit|mot de passe|credential|iam|annuaire|active directory|usurpation de compte|accès/i, title: 'Protéger les comptes à privilèges et les identités', prio: 1, effort: 'Moyen', refs: 'ISO 27002 5.15–5.18 / 8.2 · NIS2 art. 21(2)(i)',
    why: (X) => `La compromission d’un compte administrateur donne la main sur tout le SI.${X.map.ad ? ' Un annuaire (AD / Entra) figure dans la cartographie : c’est la cible n°1.' : ''}${X.ans.mfa && X.neg(X.ans.mfa) ? ' Le MFA n’est pas généralisé.' : ''}`,
    steps: (X) => ['Séparer les comptes : un compte nominatif standard et un compte d’administration distinct, jamais utilisé pour la messagerie ou le web.', 'MFA obligatoire sur tous les accès d’administration, VPN, messagerie et applications exposées.', 'Inventorier et réduire les comptes à privilèges (Domain Admins, admins cloud) ; supprimer les comptes dormants et partagés.', per(X, 'Stocker les secrets administrateur dans un gestionnaire de mots de passe d’équipe avec journalisation.', 'Mettre en place un coffre à secrets, et le modèle d’administration par niveaux (tiering) pour l’AD.', 'Déployer une solution PAM (sessions enregistrées, élévation à la demande) et revoir les droits chaque trimestre.'), 'Surveiller et alerter sur les créations de comptes privilégiés et les connexions admin hors horaires.'] },
  data: { keys: /fuite|donn[eé]es? (personnel|sensible|client|rh|sant)|rgpd|exfiltr|confidential|divulg|vol de donn/i, title: 'Maîtriser les données sensibles et prévenir les fuites', prio: 2, effort: 'Moyen', refs: 'ISO 27002 5.12 / 8.11 / 8.12 · RGPD art. 32-33',
    why: (X) => `Une fuite de données engage la responsabilité légale (RGPD : notification à l’autorité sous 72 h).${X.ans.host ? ` Hébergement déclaré : ${X.ans.host.a || 'non précisé'}.` : ''}`,
    steps: (X) => ['Identifier où se trouvent les données sensibles (RH, clients, santé, financières) et leur propriétaire métier ; alimenter le registre des traitements.', 'Classifier en 3 niveaux simples (public, interne, confidentiel) et appliquer le chiffrement aux supports et partages confidentiels.', 'Restreindre les droits au besoin d’en connaître et revoir les accès semestriellement ; activer la journalisation des accès aux données critiques.', 'Contrôler les sorties : partage externe limité, filtrage web, alertes sur les exports massifs.', 'Préparer la procédure de notification de violation (72 h) avec le DPO et la direction.'] },
  vendor: { keys: /prestataire|fournisseur|tiers|sous-?trait|supply|chaîne d.approvisionnement|maintenance|infogér|\btic\b|exposé? prestataire/i, title: 'Encadrer les prestataires et les accès tiers', prio: 2, effort: 'Moyen', refs: 'ISO 27002 5.19–5.22 · NIS2 art. 21(2)(d) · DORA art. 28-30',
    why: (X) => `${X.map.vendors.length ? `${X.map.vendors.length} équipement(s) sont accessibles par des prestataires (${ls(X.map.vendors, 3)}).` : 'Les prestataires disposent souvent d’accès privilégiés mal suivis.'} Un tiers compromis est une porte d’entrée classique.`,
    steps: (X) => ['Dresser le registre des prestataires critiques : service rendu, données accédées, type d’accès, contact sécurité, date de contrat.', 'Passer les accès de maintenance par un point unique (bastion ou VPN dédié), MFA, comptes nominatifs, ouverture limitée dans le temps et journalisée.', 'Introduire des clauses de sécurité : niveau de service, notification d’incident sous 24 h, droit d’audit, réversibilité, sous-traitance en cascade.', 'Évaluer chaque prestataire critique (questionnaire ou certification ISO 27001/SOC 2) et planifier une revue annuelle.', X.c.dora ? 'DORA : alimenter le registre d’information des prestataires TIC et vérifier les clauses contractuelles obligatoires.' : 'Prévoir une sortie : sauvegarde indépendante des données confiées et plan de reprise sans le prestataire.'] },
  continuity: { keys: /indisponib|panne|continuit|sinistre|incendie|inondation|datacenter|data center|pca|pra|reprise|arrêt de production|disponibilit/i, title: 'Garantir la continuité d’activité et la reprise', prio: 2, effort: 'Structurant', refs: 'ISO 22301 · ISO 27002 5.29-5.30 · NIS2 art. 21(2)(c)',
    why: (X) => `Une indisponibilité prolongée coûte directement en activité.${X.map.servers.length ? ` ${X.map.servers.length} serveur(s) / plateforme(s) sont cartographiés : sont-ils redondés et sauvegardés ?` : ''}${X.ans.restore ? ` Dernier test de restauration déclaré : ${X.ans.restore.a || 'non précisé'}.` : ''}`,
    steps: (X) => ['Réaliser un bilan d’impact (BIA) léger : processus critiques, durée d’arrêt tolérable (RTO) et perte de données tolérable (RPO).', 'Aligner l’architecture sur ces objectifs : redondance des composants uniques (pare-feu, cœur de réseau, stockage), site de repli ou cloud de secours.', 'Documenter le plan de reprise application par application, avec l’ordre de redémarrage et les dépendances (AD, DNS, réseau).', 'Tester au moins une fois par an (exercice de bascule ou de restauration) et corriger le plan avec les écarts constatés.', 'Prévoir les modes dégradés métier (procédures papier, communication de crise hors SI).'] },
  ot: { keys: /\bot\b|industriel|automate|scada|usine|production|ics|plc/i, title: 'Sécuriser l’environnement industriel (OT)', prio: 1, effort: 'Structurant', refs: 'IEC 62443 · ANSSI guide cybersécurité industrielle · NIS2',
    why: (X) => `${X.map.ot.length ? `${X.map.ot.length} équipement(s) industriel(s) sont cartographiés (${ls(X.map.ot, 3)}).` : 'Un environnement industriel est mentionné.'} Ces équipements sont rarement patchables et très sensibles aux interruptions.`,
    steps: (X) => ['Inventorier tous les équipements OT (modèle, firmware, protocole, criticité process) et identifier les flux avec l’IT.', 'Séparer l’OT de l’IT par pare-feu avec règles strictes (flux autorisés explicitement, rien d’Internet vers l’OT).', 'Remplacer les accès distants de maintenance par un accès sécurisé unique (MFA, enregistrement de session, validation par l’exploitant).', 'Sauvegarder hors ligne les programmes d’automates et configurations ; tester leur restauration.', 'Surveillance passive du réseau OT si la criticité le justifie ; compenser l’absence de patch par l’isolement.'] },
  vuln: { keys: /vuln[eé]rab|patch|correctif|obsol[eè]t|zero.?day|0.?day|cve|mise à jour|end of life|eol/i, title: 'Gérer les vulnérabilités et les correctifs', prio: 2, effort: 'Moyen', refs: 'ISO 27002 8.8 · NIS2 art. 21(2)(e)',
    why: (X) => `${X.map.internet.length ? `${X.map.internet.length} équipement(s) exposés à Internet doivent être corrigés en premier.` : 'Les équipements exposés doivent être corrigés en premier.'}${X.ans.correctifs && X.neg(X.ans.correctifs) ? ' Le profil indique que les correctifs ne sont pas centralisés.' : ''}`,
    steps: (X) => ['Tenir l’inventaire des actifs avec versions : on ne corrige que ce qu’on connaît.', 'Fixer des délais selon la criticité : vulnérabilité exploitée activement ≤ 7 jours, critique ≤ 15 jours, haute ≤ 30 jours.', 'Prioriser les équipements en bordure (VPN, pare-feu, messagerie, accès distant) et suivre le catalogue CISA KEV / alertes CERT-FR.', 'Lancer un scan de vulnérabilités mensuel interne et trimestriel externe ; suivre le taux de correction.', 'Lister les systèmes obsolètes non patchables et décider : remplacer, isoler ou accepter formellement le risque.'] },
  cloud: { keys: /cloud|saas|microsoft 365|m365|office 365|azure|aws|google workspace|entra/i, title: 'Durcir les services cloud et SaaS', prio: 2, effort: 'Moyen', refs: 'ISO 27017 · ISO 27002 5.23 · NIS2 art. 21(2)(d)',
    why: (X) => `${X.map.cloud.length ? `Services cloud cartographiés : ${ls(X.map.cloud, 4)}.` : 'Des services cloud sont utilisés.'} La configuration relève du client, pas du fournisseur.`,
    steps: (X) => ['Appliquer les règles d’accès conditionnel : MFA, blocage des protocoles hérités, appareils conformes pour les accès sensibles.', 'Limiter les administrateurs globaux (2 à 4), comptes dédiés, alertes sur les changements de rôle.', 'Activer et conserver les journaux (au moins 12 mois si la licence le permet) et revoir les consentements d’applications tierces.', 'Sauvegarder les données SaaS avec un outil indépendant : la corbeille du fournisseur n’est pas une sauvegarde.', 'Évaluer régulièrement le score de sécurité du tenant et traiter les écarts les plus impactants.'] },
  mfa: { keys: /\bmfa\b|double authentification|authentification forte|2fa/i, title: 'Généraliser l’authentification multifacteur', prio: 1, effort: 'Rapide', refs: 'ISO 27002 8.5 · NIS2 art. 21(2)(j)',
    why: (X) => `${X.ans.mfa ? `Profil : « ${X.ans.mfa.a || 'non renseigné'} ».` : 'Le MFA est la mesure au meilleur rapport efficacité/coût.'} La majorité des intrusions utilisent des identifiants volés.`,
    steps: (X) => ['Phase 1 (immédiat) : administrateurs, accès distants (VPN, bureau à distance), messagerie, outils d’administration cloud.', 'Phase 2 (30 jours) : tous les utilisateurs sur la messagerie et les applications métier exposées.', 'Préférer l’application d’authentification ou la clé FIDO2 au SMS ; prévoir une procédure de secours contrôlée.', 'Mesurer le taux de couverture et traiter les exceptions une à une avec une échéance.'] },
  backup: { keys: /sauvegard|backup|restaur|rpo|rto|immuable/i, title: 'Fiabiliser les sauvegardes', prio: 1, effort: 'Rapide', refs: 'ISO 27002 8.13 · NIS2 art. 21(2)(c)',
    why: (X) => `${X.map.backup ? 'Une solution de sauvegarde existe dans la cartographie.' : 'Aucune sauvegarde n’est cartographiée.'}${X.ans.offline ? ` Copie hors ligne/immuable : « ${X.ans.offline.a || 'non renseigné'} ».` : ''}${X.ans.restore ? ` Test de restauration : « ${X.ans.restore.a || 'non renseigné'} ».` : ''}`,
    steps: (X) => ['Vérifier que chaque système critique est sauvegardé et que les échecs génèrent une alerte suivie.', 'Ajouter une copie immuable ou hors ligne, hors du domaine de production.', 'Tester la restauration chaque trimestre (fichier, serveur, application complète) et tracer le résultat.', 'Définir RPO/RTO avec les métiers et vérifier que la sauvegarde les tient.'] },
  edr: { keys: /\bedr\b|antivirus|détection|supervision|\bsoc\b|siem|journal|log|surveillance|détecter/i, title: 'Détecter et répondre : EDR, journaux, supervision', prio: 2, effort: 'Moyen', refs: 'ISO 27002 8.15-8.16 · NIS2 art. 21(2)(b)',
    why: (X) => `${X.ans.edr ? `Profil : « ${X.ans.edr.a || 'non renseigné'} ».` : 'La capacité à détecter conditionne le temps de réaction.'} Sans détection, une intrusion dure en moyenne plusieurs semaines.`,
    steps: (X) => [per(X, 'Souscrire un service EDR managé (MDR) avec astreinte 24/7 ; ne pas monter un SOC interne.', 'Déployer un EDR sur tous les postes et serveurs avec supervision externalisée ou interne en heures ouvrées + astreinte.', 'Centraliser les journaux (SIEM ou XDR), corréler et disposer d’un SOC/MDR 24/7 avec playbooks.'), 'Centraliser au minimum : annuaire, pare-feu, VPN, messagerie, EDR ; conserver 12 mois.', 'Définir 10 cas d’alerte prioritaires (compte admin créé, désactivation EDR, connexion impossible, volume de chiffrement).', 'Écrire la procédure de gestion d’incident et la tester avec un exercice sur table annuel.'] },
  segmentation: { keys: /segment|cloison|réseau plat|latéral|vlan|dmz|rebond|pare-?feu/i, title: 'Segmenter le réseau et filtrer les flux', prio: 2, effort: 'Structurant', refs: 'ISO 27002 8.22 · NIS2 art. 21(2)(a)',
    why: (X) => `${X.map.zones ? `${X.map.zones} zone(s) / VLAN renseigné(s) pour ${X.map.count} équipement(s).` : 'Aucune zone réseau renseignée dans la cartographie.'} Un réseau plat permet à une intrusion de se propager sans entrave.`,
    steps: (X) => ['Définir les zones : utilisateurs, serveurs, administration, sauvegarde, invités, DMZ, OT le cas échéant.', 'Appliquer le « tout interdit sauf besoin » entre zones, en commençant par isoler l’administration et la sauvegarde.', 'Supprimer les règles « any-any » et revoir les règles pare-feu au moins une fois par an.', 'Limiter les protocoles d’administration (RDP, SMB, WinRM) aux postes d’administration.'] },
  nis2: { keys: /nis ?2|directive|réglementation|conformité réglementaire|anssi/i, title: 'Atteindre la conformité NIS2', prio: 2, effort: 'Structurant', refs: 'Directive (UE) 2022/2555 art. 20-21-23',
    why: (X) => X.c.nis2 ? 'Le client est déclaré concerné par NIS2 : la direction est directement responsable et les sanctions sont significatives.' : 'NIS2 n’est pas cochée pour ce client ; vérifier l’applicabilité (secteur, taille) avant de conclure — qualification juridique à confirmer.',
    steps: (X) => ['Faire valider l’applicabilité (entité essentielle ou importante) et désigner le référent.', 'Faire approuver la gouvernance par la direction : politique, budget, formation des dirigeants.', 'Couvrir les 10 mesures de l’art. 21 : risques, incidents, continuité, chaîne d’approvisionnement, vulnérabilités, cryptographie, accès, MFA, formation, évaluation.', 'Mettre en place la notification d’incident : alerte précoce 24 h, notification 72 h, rapport final 1 mois.', 'Constituer un dossier de preuves par exigence (onglet Preuves) pour répondre à un contrôle.'] },
  dora: { keys: /\bdora\b|résilience opérationnelle|secteur financier|banque|assurance/i, title: 'Atteindre la conformité DORA', prio: 2, effort: 'Structurant', refs: 'Règlement (UE) 2022/2554',
    why: (X) => X.c.dora ? 'Le client est déclaré concerné par DORA (applicable depuis janvier 2025) : gestion du risque TIC, incidents, tests, tiers.' : 'DORA n’est pas cochée ; à confirmer selon le statut d’entité financière ou de prestataire TIC.',
    steps: (X) => ['Cadre de gestion du risque TIC approuvé par l’organe de direction.', 'Registre d’information de tous les accords avec des prestataires TIC, mis à jour et transmissible.', 'Processus de classification et de déclaration des incidents majeurs aux autorités.', 'Programme de tests de résilience (tests de pénétration, scénarios) adapté à la criticité.', 'Plan de sortie pour les prestataires TIC critiques.'] },
  incident: { keys: /incident|crise|réaction|réponse à incident|gestion de crise|csirt|cert/i, title: 'Se préparer à gérer un incident et une crise', prio: 2, effort: 'Rapide à moyen', refs: 'ISO 27035 · NIS2 art. 23',
    why: () => 'Le temps de réaction dans les premières heures détermine l’ampleur des dégâts ; un plan non testé échoue.',
    steps: () => ['Écrire un plan de réponse : rôles (décideur, technique, communication, juridique), seuils d’activation, arbres de décision.', 'Établir une liste de contacts d’urgence hors SI : prestataire de réponse à incident, assurance cyber, juridique, autorités.', 'Prévoir un outil de communication de crise indépendant du SI.', 'Faire un exercice sur table de 2 h avec la direction ; consigner les écarts et les corriger.'] },
  governance: { keys: /gouvernance|pssi|politique|rssi|direction|budget|pilotage|smsi|iso 27001/i, title: 'Poser la gouvernance et la politique de sécurité', prio: 3, effort: 'Structurant', refs: 'ISO 27001 §5-6 · NIS2 art. 20',
    why: (X) => `${X.ans.rssi ? `Profil : « ${X.ans.rssi.a || 'non renseigné'} » pour le RSSI.` : 'La sécurité sans mandat de la direction ne tient pas dans la durée.'} Un cadre simple vaut mieux qu’un référentiel lourd inappliqué.`,
    steps: (X) => ['Faire valider une PSSI courte (10 pages) par la direction, avec périmètre, rôles et principes.', 'Instituer un comité sécurité trimestriel (indicateurs, risques, décisions, arbitrages budgétaires).', 'Tenir un registre de risques unique avec propriétaire, traitement et échéance.', per(X, 'Viser un socle de bonnes pratiques (guide d’hygiène ANSSI, MonServiceSécurisé) avant toute certification.', 'S’appuyer sur ISO 27001 comme cadre cible, avec un périmètre initial restreint.', 'Piloter via un SMSI certifié ISO 27001 et des indicateurs suivis en comité de direction.')] },
  awareness: { keys: /sensibilis|formation|utilisateur|collaborateur|culture|facteur humain/i, title: 'Faire monter en compétence les utilisateurs', prio: 3, effort: 'Rapide', refs: 'ISO 27002 6.3 · NIS2 art. 21(2)(g)',
    why: () => 'Les utilisateurs sont à la fois le maillon faible et le premier capteur de détection.',
    steps: () => ['Sensibilisation d’accueil obligatoire pour tout nouvel arrivant.', 'Modules courts (10 min) 2 à 4 fois par an et campagnes de simulation, sans stigmatiser.', 'Formations ciblées : direction (crise, fraude), administrateurs (durcissement), finance (virements).', 'Suivre des indicateurs : taux de participation, de clic, de signalement.'] },
  inventory: { keys: /inventaire|cartograph|actif|shadow it|parc|asset/i, title: 'Compléter l’inventaire et la cartographie', prio: 3, effort: 'Rapide', refs: 'ISO 27002 5.9 · NIS2 art. 21(2)(a)',
    why: (X) => `${X.map.count ? `${X.map.count} équipement(s) cartographié(s).` : 'La cartographie est vide.'} On ne protège que ce qu’on connaît : actifs, flux, propriétaires, criticité.`,
    steps: () => ['Lister les 10 applications les plus critiques avec propriétaire métier, hébergement et dépendances.', 'Compléter, pour chaque équipement : exposition, VLAN, fabricant, version.', 'Représenter les flux entrants/sortants vers Internet et les prestataires.', 'Mettre à jour la cartographie à chaque projet ou changement majeur.'] },
};
const DOMAIN_ADV = {
  'Gouvernance': 'governance', 'Actifs et données': 'inventory', 'Identités et accès': 'admin', 'Protection technique': 'segmentation',
  'Détection et incidents': 'edr', 'Continuité': 'continuity', 'Fournisseurs': 'vendor', 'Personnel': 'awareness',
};
const BASELINE = ['mfa', 'backup', 'vuln', 'edr', 'admin', 'incident', 'awareness', 'inventory', 'governance'];

// ---------- plan de conseils ----------
const horizon = (p) => (p <= 1 ? '0 – 30 jours' : p === 2 ? '30 – 90 jours' : '90 – 180 jours');
export function buildPlan(X = gather()) {
  const items = new Map(); const add = (id, o) => { const ex = items.get(id); if (ex) { ex.score = Math.max(ex.score, o.score || 0); ex.prio = Math.min(ex.prio, o.prio); ex.why += (o.why ? ' ' + o.why : ''); ex.links.push(...(o.links || [])); if (o.basis === 'contextuel') ex.basis = 'contextuel'; return; } const pb = PB[id]; items.set(id, { id, title: o.title || pb.title, prio: o.prio ?? pb.prio, score: o.score || 0, why: [o.lead, pb.why(X), o.why].filter(Boolean).join(' '), steps: pb.steps(X), effort: pb.effort, refs: pb.refs, basis: o.basis || 'contextuel', links: o.links || [] }); };
  // 1. risques
  X.risks.filter((r) => riskScore(r) >= 8).slice(0, 8).forEach((r) => {
    const sc = riskScore(r); const id = Object.keys(PB).find((k) => PB[k].keys.test(r.scenario + ' ' + (r.traitement || ''))) || null;
    const linked = X.acts.filter((a) => (a.reference || '').includes('#' + r.id) || String(a.action).toLowerCase().includes(String(r.scenario).toLowerCase().slice(0, 25)));
    let lead = `Risque « ${r.scenario} » coté ${sc}/25 (${r.proprietaire ? 'propriétaire : ' + r.proprietaire : 'sans propriétaire désigné'}). `;
    lead += r.traitement ? `Traitement envisagé : ${r.traitement}. ` : 'Aucun traitement défini. ';
    lead += linked.length ? `${linked.length} action(s) liée(s) au plan${linked.some((a) => a.statut !== 'Terminée' && isOverdue(a.echeance)) ? ', dont une en retard' : ''}.` : 'Aucune action du plan n’y est rattachée.';
    add(id || 'governance', { prio: sc >= 20 ? 1 : sc >= 15 ? 1 : 2, score: sc, lead, links: [r.id] });
  });
  // 2. signaux de contexte
  const M = X.map;
  if (M.internet.length) add('vuln', { prio: 1, score: 14, why: `Équipements exposés à Internet : ${ls(M.internet, 4)}. À corriger et surveiller en priorité.` });
  if (M.count && !M.fw) add('segmentation', { prio: 1, score: 15, why: 'Aucun pare-feu n’est identifié dans la cartographie : à vérifier immédiatement (oubli de saisie ou absence réelle).' });
  if (M.count && !M.backup) add('backup', { prio: 1, score: 16, why: 'Aucune solution de sauvegarde n’est cartographiée.' });
  if (M.count >= 6 && M.zones <= 1) add('segmentation', { prio: 2, score: 12, why: 'Le réseau paraît peu segmenté (une seule zone renseignée pour plusieurs équipements).' });
  if (M.vendors.length) add('vendor', { prio: 2, score: 11, why: `${M.vendors.length} équipement(s) accessibles par des prestataires.` });
  if (M.ot.length) add('ot', { prio: 1, score: 15 });
  if (M.unknownExp.length) add('inventory', { prio: 3, score: 6, why: `${M.unknownExp.length} équipement(s) à l’exposition inconnue : à qualifier.` });
  const A = X.ans;
  if (A.mfa && X.neg(A.mfa)) add('mfa', { prio: 1, score: 17 });
  if (A.edr && X.neg(A.edr)) add('edr', { prio: 1, score: 15 });
  if (A.offline && X.neg(A.offline)) add('backup', { prio: 1, score: 16 });
  if (A.restore && /jamais|aucun|non/i.test(A.restore.a)) add('backup', { prio: 1, score: 14 });
  if (A.correctifs && X.neg(A.correctifs)) add('vuln', { prio: 2, score: 12 });
  if (A.rssi && /^non/i.test(A.rssi.a)) add('governance', { prio: 2, score: 10 });
  if (X.c.nis2) add('nis2', { prio: 2, score: 12 });
  if (X.c.dora) add('dora', { prio: 2, score: 12 });
  // 3. plan d'action
  if (X.late.length) items.set('late', { id: 'late', title: `Rattraper ${X.late.length} action(s) en retard`, prio: 1, score: 13, basis: 'contextuel', effort: 'Immédiat', refs: 'Pilotage', links: [], why: `Actions en retard : ${X.late.slice(0, 3).map((a) => `« ${String(a.action).slice(0, 60)} » (${a.responsable || 'sans pilote'})`).join(' ; ')}. Un plan qui dérape perd sa crédibilité auprès de la direction.`, steps: ['Contacter chaque pilote : cause du retard, blocage, nouvelle date réaliste.', 'Arbitrer en comité : replanifier, réaffecter, abandonner ou escalader les actions bloquées.', 'Limiter le nombre d’actions simultanées par pilote (3 maximum) pour tenir les échéances.'] });
  const unowned = X.acts.filter((a) => a.statut !== 'Terminée' && !(a.responsable || '').trim());
  if (unowned.length) items.set('unowned', { id: 'unowned', title: `Désigner un pilote pour ${unowned.length} action(s)`, prio: 2, score: 9, basis: 'contextuel', effort: 'Immédiat', refs: 'Pilotage', links: [], why: 'Une action sans responsable ne sera pas réalisée.', steps: ['Affecter un pilote nominatif et une échéance à chaque action ouverte.', 'Valider les charges avec les pilotes pour éviter les engagements irréalistes.'] });
  // 4. domaines faibles
  X.weak.slice(0, 3).forEach((d) => add(DOMAIN_ADV[d.domain] || 'governance', { prio: d.maturity < .2 ? 2 : 3, score: 8 - d.maturity * 5, why: `Domaine « ${d.domain} » faible : ${Math.round(d.maturity * 100)} % de maîtrise (${d.ok} conformes sur ${d.applicable} contrôles applicables).` }));
  // 5. socle générique quand les informations manquent
  let generic = false;
  if (items.size < 5) { generic = true; for (const id of BASELINE) { if (items.size >= 7) break; if (!items.has(id)) add(id, { prio: PB[id].prio, score: 1, basis: 'générique' }); } }
  const list = [...items.values()].sort((a, b) => a.prio - b.prio || b.score - a.score);
  list.forEach((i) => { i.horizon = horizon(i.prio); i.links = [...new Set(i.links)]; });
  return { items: list, generic, ctx: X };
}

// ---------- synthèse en langage naturel ----------
export function summary(X, plan) {
  const m = X.m, c = X.c; const p = [];
  const id = [c.nom, [X.size ? `${X.sz}, environ ${X.size} personnes` : 'effectif non renseigné', c.secteur].filter(Boolean).join(', ')].join(' — ');
  p.push(`${id}${c.nis2 ? ' · NIS2' : ''}${c.dora ? ' · DORA' : ''}.`);
  p.push(`Maturité indicative ${m.score}/100, ${m.assessed.length} contrôle(s) évalué(s) sur ${m.applicable.length}, ${m.risks} risque(s) dont ${m.critical} critique(s), ${m.actions} action(s) (${m.done} terminée(s), ${X.late.length} en retard).`);
  const top = X.risks[0]; if (top) p.push(`Risque dominant : « ${top.scenario} » (${riskScore(top)}/25).`);
  if (X.map.count) p.push(`Cartographie : ${X.map.count} équipement(s)${X.map.internet.length ? `, ${X.map.internet.length} exposé(s) à Internet` : ''}${X.map.vendors.length ? `, ${X.map.vendors.length} accessible(s) par des prestataires` : ''}.`);
  const head = plan.items.slice(0, 3).map((i) => i.title.toLowerCase()); if (head.length) p.push(`Priorités : ${head.join(' ; ')}.`);
  if (plan.generic) p.push('Les informations disponibles sont limitées : les conseils ci-dessous reposent sur le socle minimal recommandé pour toute organisation et seront affinés au fil de la saisie.');
  return p;
}

// ---------- questions libres (moteur local) ----------
export function answerLocal(q, X = gather()) {
  const plan = buildPlan(X); const ids = [];
  const topics = Object.keys(PB).filter((k) => PB[k].keys.test(q));
  topics.slice(0, 2).forEach((k) => ids.push(k));
  const parts = [];
  if (/par o[uù] commenc|priorit|d.abord|quoi faire|plan|que faire|conseil|recommand|urgent|première/i.test(q) || !ids.length) {
    const top = plan.items.slice(0, 3);
    parts.push(`**Priorités pour ${X.c.nom}** (${plan.generic ? 'socle générique, informations limitées' : 'selon vos risques, votre cartographie et vos actions'}) :`);
    top.forEach((i, n) => parts.push(`${n + 1}. **${i.title}** — ${i.steps[0]}`));
    if (!topics.length && !/par o|priorit|quoi faire|plan|que faire|conseil|recommand|urgent|première|d.abord/i.test(q)) parts.push('_Je n’ai pas identifié de thème précis dans ta question ; reformule avec un sujet (MFA, sauvegarde, prestataires, NIS2, ransomware, segmentation…) pour une réponse ciblée._');
  }
  ids.forEach((k) => { const pb = PB[k]; parts.push(`**${pb.title}**`, pb.why(X), ...pb.steps(X).map((s) => '- ' + s), `_Références : ${pb.refs} · Effort : ${pb.effort}_`); });
  if (X.missing.length) parts.push(`_Pour affiner : ${X.missing.slice(0, 3).map((x) => x[0].toLowerCase()).join(', ')}._`);
  return parts.join('\n\n');
}

// ---------- assistant : IA open source gratuite, sans aucune donnée client ----------
// Service gratuit sans compte exposant des modèles ouverts (Mistral, Llama) via une API compatible OpenAI.
export const ENDPOINT = 'https://text.pollinations.ai/openai';
export const MODELS = ['mistral', 'llama'];
const SYSTEM = `Tu es un RSSI senior (15 ans d'expérience : ISO 27001/27002, NIS2, DORA, EBIOS RM, RGPD, IEC 62443). Tu réponds à la question d'un RSSI. Réponds en français, de façon directe, concrète et priorisée (quoi, pourquoi, comment, délai, effort), sans jargon inutile ni flatterie.
Règles : 1) le contexte fourni est volontairement anonymisé et partiel : n'invente aucun nom, aucun produit, aucun chiffre ; 2) adapte les mesures à la taille indiquée (une TPE n'a pas de SOC interne : préfère des services managés) ; 3) si les informations manquent, donne des conseils génériques en rapport avec les risques à traiter et dis qu'ils sont génériques ; 4) n'invente aucune référence réglementaire ; en matière juridique, rappelle que la qualification est à confirmer ; 5) réponse courte : listes à puces ou étapes numérotées, 250 mots maximum.`;
const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Masque tout ce qui identifie le client (nom, équipements, fabricants, personnes, scénarios, actions)
export function scrub(text, X) {
  const names = [[X.c.nom, '[CLIENT]'], [X.c.ville, '[VILLE]'], [X.c.dsi, '[PERSONNE]']];
  X.nodes.forEach((n) => { names.push([n.label, '[ÉQUIPEMENT]'], [n.vendor, '[FABRICANT]'], [n.zone, '[ZONE]'], [n.role, '[RÔLE]']); (n.vms || []).forEach((v) => names.push([v.nom, '[VM]'])); });
  S.db.personas.filter((p) => p.clientId === X.cid).forEach((p) => names.push([p.nom, '[PERSONNE]']));
  X.risks.forEach((r) => names.push([r.scenario, '[RISQUE]']));
  X.acts.forEach((a) => names.push([a.action, '[ACTION]']));
  let out = String(text || '');
  names.filter(([n]) => n && String(n).trim().length >= 3).sort((a, b) => String(b[0]).length - String(a[0]).length).forEach(([n, ph]) => { out = out.replace(new RegExp(reEsc(String(n).trim()), 'gi'), ph); });
  // Aucune adresse IP ne quitte le poste
  findIPs(out).reverse().forEach(([a, b]) => { out = out.slice(0, a) + '[IP]' + out.slice(b); });
  return out;
}
const lvl = (sc) => (sc >= 20 ? 'critique' : sc >= 15 ? 'élevé' : sc >= 8 ? 'moyen' : 'faible');
export function abstractContext(X) {
  const themes = [...new Set(X.risks.slice(0, 8).map((r) => { const k = Object.keys(PB).find((k) => PB[k].keys.test(r.scenario)); return k ? PB[k].title + ' (' + lvl(riskScore(r)) + ')' : null; }).filter(Boolean))];
  const A = X.ans, st = (x) => (!x ? 'inconnu' : X.neg(x) ? 'non ou partiel' : 'oui');
  return {
    organisation: { taille: X.sz, secteur: X.c.secteur || 'inconnu', nis2: !!X.c.nis2, dora: !!X.c.dora },
    maturite_sur_100: X.m.score, risques_critiques: X.m.critical, actions_en_retard: X.late.length,
    themes_de_risque: themes,
    si: { equipements_exposes_internet: X.map.internet.length, acces_prestataires: X.map.vendors.length, environnement_industriel: X.map.ot.length > 0, pare_feu_present: X.map.count ? X.map.fw : 'inconnu', sauvegarde_presente: X.map.count ? X.map.backup : 'inconnu', zones_reseau: X.map.zones },
    pratiques: { mfa_generalise: st(A.mfa), edr: st(A.edr), copies_hors_ligne: st(A.offline), correctifs_centralises: st(A.correctifs) },
    domaines_faibles: X.weak.map((d) => d.domain),
  };
}
// Réponse finale : synthèse de l'IA (générique) + analyse locale avec le vrai contexte du client
export async function askAssistant(q, hist, X = gather()) {
  const safe = scrub(q, X);
  const msgs = [{ role: 'system', content: SYSTEM }, ...hist.slice(-7, -1).map((m) => ({ role: m.role, content: scrub(m.content, X).slice(0, 1500) })), { role: 'user', content: `Contexte anonymisé (JSON) :\n${JSON.stringify(abstractContext(X))}\n\nQuestion : ${safe}` }];
  let text = '';
  for (const model of MODELS) {
    try { const r = await api.llm(ENDPOINT, '', { model, temperature: 0.3, messages: msgs }); text = String(r?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim(); if (text) break; } catch { /* modèle suivant */ }
  }
  if (!text) throw new Error('indisponible');
  const topics = Object.keys(PB).filter((k) => PB[k].keys.test(q)).slice(0, 2);
  const plan = buildPlan(X); const focus = topics.length ? topics.map((k) => ({ title: PB[k].title, why: PB[k].why(X), step: PB[k].steps(X)[0] })) : plan.items.slice(0, 2).map((i) => ({ title: i.title, why: i.why, step: i.steps[0] }));
  const local = focus.map((f) => `- **${f.title}** — ${String(f.why).split(/(?<=\.)\s/).slice(0, 3).join(' ')} Première action : ${f.step}`).join('\n');
  return `${text}\n\n**Dans le contexte de ${X.c.nom}**\n\n${local}`;
}
