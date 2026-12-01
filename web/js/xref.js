// Référentiels et correspondance croisée : un contrôle ELISA = plusieurs exigences (ISO 27001, NIS2, DORA, ANSSI, CIS, EBIOS RM).
// Les intitulés sont des libellés courts rédigés pour ELISA (pas le texte des normes). Correspondance indicative : à valider par le RSSI.
import { S, CAT, ST, controlsOf } from './store.js';

const iso = (g, l) => l.split('\n').filter(Boolean).map((x) => { const i = x.indexOf(' '); return [x.slice(0, i), x.slice(i + 1), g]; });
const ISO = [
  ...iso('Mesures organisationnelles (5)', `5.1 Politiques de sécurité de l’information
5.2 Fonctions et responsabilités
5.3 Séparation des tâches
5.4 Responsabilités de la direction
5.5 Contacts avec les autorités
5.6 Contacts avec des groupes de spécialistes
5.7 Renseignement sur les menaces
5.8 Sécurité dans la gestion de projet
5.9 Inventaire des informations et actifs associés
5.10 Utilisation correcte des actifs
5.11 Restitution des actifs
5.12 Classification de l’information
5.13 Marquage de l’information
5.14 Transfert de l’information
5.15 Contrôle d’accès
5.16 Gestion des identités
5.17 Informations d’authentification
5.18 Droits d’accès
5.19 Sécurité dans les relations avec les fournisseurs
5.20 Sécurité dans les accords fournisseurs
5.21 Sécurité de la chaîne d’approvisionnement TIC
5.22 Suivi et revue des services fournisseurs
5.23 Sécurité des services en nuage
5.24 Planification de la gestion des incidents
5.25 Évaluation et décision sur les événements
5.26 Réponse aux incidents
5.27 Enseignements tirés des incidents
5.28 Collecte de preuves
5.29 Sécurité pendant une perturbation
5.30 Préparation des TIC pour la continuité
5.31 Exigences légales, réglementaires et contractuelles
5.32 Droits de propriété intellectuelle
5.33 Protection des enregistrements
5.34 Vie privée et protection des données personnelles
5.35 Revue indépendante de la sécurité
5.36 Conformité aux politiques et normes
5.37 Procédures d’exploitation documentées`),
  ...iso('Mesures liées aux personnes (6)', `6.1 Vérification des candidats
6.2 Conditions d’embauche
6.3 Sensibilisation, enseignement et formation
6.4 Processus disciplinaire
6.5 Responsabilités après la fin ou le changement de poste
6.6 Accords de confidentialité
6.7 Travail à distance
6.8 Signalement des événements de sécurité`),
  ...iso('Mesures physiques (7)', `7.1 Périmètres de sécurité physique
7.2 Contrôle d’accès physique
7.3 Sécurisation des bureaux, salles et équipements
7.4 Surveillance de la sécurité physique
7.5 Protection contre les menaces physiques et environnementales
7.6 Travail dans les zones sécurisées
7.7 Bureau propre et écran vide
7.8 Emplacement et protection du matériel
7.9 Sécurité des actifs hors des locaux
7.10 Supports de stockage
7.11 Services généraux (énergie, climatisation)
7.12 Sécurité du câblage
7.13 Maintenance du matériel
7.14 Mise au rebut ou réutilisation sécurisée du matériel`),
  ...iso('Mesures technologiques (8)', `8.1 Terminaux des utilisateurs
8.2 Droits d’accès privilégiés
8.3 Restriction d’accès à l’information
8.4 Accès au code source
8.5 Authentification sécurisée
8.6 Dimensionnement des ressources
8.7 Protection contre les logiciels malveillants
8.8 Gestion des vulnérabilités techniques
8.9 Gestion de la configuration
8.10 Suppression d’informations
8.11 Masquage des données
8.12 Prévention des fuites de données
8.13 Sauvegarde des informations
8.14 Redondance des moyens de traitement
8.15 Journalisation
8.16 Activités de surveillance
8.17 Synchronisation des horloges
8.18 Programmes utilitaires à privilèges
8.19 Installation de logiciels sur les systèmes en exploitation
8.20 Sécurité des réseaux
8.21 Sécurité des services réseau
8.22 Cloisonnement des réseaux
8.23 Filtrage web
8.24 Utilisation de la cryptographie
8.25 Cycle de développement sécurisé
8.26 Exigences de sécurité des applications
8.27 Architecture sécurisée et principes d’ingénierie
8.28 Codage sécurisé
8.29 Tests de sécurité en développement et à la réception
8.30 Développement externalisé
8.31 Séparation des environnements
8.32 Gestion des changements
8.33 Informations de test
8.34 Protection des systèmes pendant les audits`),
];

const ids = (g, rows) => rows.map(([i, t]) => [i, t, g]);
export const FW = [
  { id: 'iso', nom: 'ISO/IEC 27001:2022 — Annexe A', court: 'ISO 27001', reqs: ISO },
  { id: 'nis2', nom: 'NIS2 — directive (UE) 2022/2555', court: 'NIS2', reqs: ids('Articles 20, 21 et 23', [['20', 'Gouvernance : approbation et supervision par la direction'], ['21a', 'Art. 21(2)(a) Analyse des risques et politiques de sécurité des SI'], ['21b', 'Art. 21(2)(b) Gestion des incidents'], ['21c', 'Art. 21(2)(c) Continuité, sauvegardes, gestion de crise'], ['21d', 'Art. 21(2)(d) Sécurité de la chaîne d’approvisionnement'], ['21e', 'Art. 21(2)(e) Acquisition, développement, maintenance, vulnérabilités'], ['21f', 'Art. 21(2)(f) Évaluation de l’efficacité des mesures'], ['21g', 'Art. 21(2)(g) Hygiène informatique et formation'], ['21h', 'Art. 21(2)(h) Cryptographie et chiffrement'], ['21i', 'Art. 21(2)(i) RH, contrôle d’accès, gestion des actifs'], ['21j', 'Art. 21(2)(j) Authentification multifacteur, communications sécurisées'], ['23', 'Art. 23 Notification des incidents importants (24 h / 72 h / 1 mois)']]) },
  { id: 'dora', nom: 'DORA — règlement (UE) 2022/2554', court: 'DORA', reqs: ids('Chapitres II à V', [['5-6', 'Art. 5-6 Gouvernance et cadre de gestion du risque TIC'], ['8', 'Art. 8 Identification des fonctions, actifs et dépendances'], ['9', 'Art. 9 Protection et prévention'], ['10', 'Art. 10 Détection des activités anormales'], ['11', 'Art. 11 Réponse et rétablissement, continuité'], ['12', 'Art. 12 Politiques de sauvegarde et de restauration'], ['13', 'Art. 13 Apprentissage et évolution'], ['14', 'Art. 14 Communication de crise'], ['17-18', 'Art. 17-18 Gestion et classification des incidents liés aux TIC'], ['19-20', 'Art. 19-20 Notification des incidents majeurs'], ['24-25', 'Art. 24-25 Tests de résilience opérationnelle numérique'], ['26-27', 'Art. 26-27 Tests d’intrusion fondés sur la menace (TLPT)'], ['28-29', 'Art. 28-29 Risque lié aux prestataires tiers TIC, registre, concentration'], ['30', 'Art. 30 Clauses contractuelles clés']]) },
  { id: 'anssi', nom: 'ANSSI — Guide d’hygiène informatique (42 mesures)', court: 'ANSSI', reqs: ids('Guide d’hygiène informatique', [['1', 'Former les équipes opérationnelles à la sécurité des SI'], ['2', 'Sensibiliser les utilisateurs aux bonnes pratiques'], ['3', 'Maîtriser les risques de l’infogérance'], ['4', 'Identifier les informations et serveurs sensibles, maintenir un schéma du réseau'], ['5', 'Inventorier les comptes privilégiés'], ['6', 'Organiser arrivées, départs et changements de fonction'], ['7', 'N’autoriser que les équipements maîtrisés sur le réseau'], ['8', 'Identifier nommément chaque accès et distinguer les rôles'], ['9', 'Attribuer les bons droits sur les ressources sensibles'], ['10', 'Définir des règles de choix et de dimensionnement des mots de passe'], ['11', 'Protéger les mots de passe stockés'], ['12', 'Changer les éléments d’authentification par défaut'], ['13', 'Privilégier une authentification forte'], ['14', 'Niveau de sécurité minimal sur l’ensemble du parc'], ['15', 'Se protéger des menaces liées aux supports amovibles'], ['16', 'Gestion centralisée des politiques de sécurité'], ['17', 'Pare-feu local des postes'], ['18', 'Chiffrer les données sensibles transmises par Internet'], ['19', 'Segmenter et cloisonner le réseau'], ['20', 'Sécuriser les accès Wi-Fi'], ['21', 'Protocoles réseau sécurisés'], ['22', 'Passerelle d’accès sécurisé à Internet'], ['23', 'Cloisonner les services visibles depuis Internet'], ['24', 'Protéger la messagerie professionnelle'], ['25', 'Sécuriser les interconnexions avec les partenaires'], ['26', 'Protéger l’accès aux salles serveurs et locaux techniques'], ['27', 'Pas d’accès à Internet depuis les comptes d’administration'], ['28', 'Réseau dédié et cloisonné pour l’administration'], ['29', 'Limiter les droits d’administration sur les postes'], ['30', 'Sécuriser physiquement les terminaux nomades'], ['31', 'Chiffrer les données sur postes nomades et supports amovibles'], ['32', 'Sécuriser la connexion réseau des postes nomades'], ['33', 'Politique de sécurité des terminaux mobiles'], ['34', 'Politique de mise à jour des composants'], ['35', 'Anticiper la fin de maintenance des composants'], ['36', 'Activer et configurer les journaux'], ['37', 'Politique de sauvegarde des composants critiques'], ['38', 'Contrôles et audits de sécurité réguliers'], ['39', 'Désigner un référent sécurité'], ['40', 'Procédure de gestion des incidents'], ['41', 'Mener une analyse de risques formelle'], ['42', 'Privilégier les produits et services qualifiés']]) },
  { id: 'cis', nom: 'CIS Controls v8 (18 contrôles)', court: 'CIS', reqs: ids('CIS Controls v8', [['1', 'Inventaire et contrôle des actifs matériels'], ['2', 'Inventaire et contrôle des actifs logiciels'], ['3', 'Protection des données'], ['4', 'Configuration sécurisée des actifs et logiciels'], ['5', 'Gestion des comptes'], ['6', 'Gestion du contrôle d’accès'], ['7', 'Gestion continue des vulnérabilités'], ['8', 'Gestion des journaux d’audit'], ['9', 'Protection de la messagerie et du navigateur'], ['10', 'Défenses contre les logiciels malveillants'], ['11', 'Récupération des données'], ['12', 'Gestion de l’infrastructure réseau'], ['13', 'Surveillance et défense du réseau'], ['14', 'Sensibilisation et formation'], ['15', 'Gestion des fournisseurs de services'], ['16', 'Sécurité des applications'], ['17', 'Gestion de la réponse aux incidents'], ['18', 'Tests d’intrusion']]) },
  { id: 'ebios', nom: 'EBIOS Risk Manager (ANSSI)', court: 'EBIOS RM', reqs: [['A1', 'Atelier 1 — Cadrage et socle de sécurité', 'Ateliers'], ['A3', 'Atelier 3 — Scénarios stratégiques (parties prenantes)', 'Ateliers'], ['A5', 'Atelier 5 — Traitement du risque', 'Ateliers'], ['G', 'Mesures de gouvernance', 'Familles de mesures'], ['P', 'Mesures de protection', 'Familles de mesures'], ['D', 'Mesures de défense', 'Familles de mesures'], ['R', 'Mesures de résilience', 'Familles de mesures']] },
];
const IDX = { iso: 0, nis2: 1, dora: 2, anssi: 3, cis: 4, ebios: 5 };

// correspondance : clé du contrôle (c = catalogue, n = NIS2, d = DORA) → [ISO, NIS2, DORA, ANSSI, CIS, EBIOS]
const MAP = {"c0":[["5.1"],["20","21a"],["5-6"],["39"],[],["G","A1"]],"c1":[[],["21a"],["8"],["4"],["1"],["A1","G"]],"c2":[[],["21a"],["5-6"],["41"],[],["A5","G"]],"c3":[["5.2","5.4"],["20","21a"],["5-6"],["39"],[],["G"]],"c4":[["5.9"],["21i"],["8"],["4","7"],["1","2"],["A1","G"]],"c5":[["5.12","5.13"],["21i"],["8"],["4"],["3"],["P"]],"c6":[["5.14"],["21i"],["9"],["18"],["3"],["P"]],"c7":[["8.10","7.14"],["21i"],["9"],[],["3"],["P"]],"c8":[["5.18","6.5","5.11"],["21i"],["9"],["6"],["5"],["G"]],"c9":[["8.5"],["21j"],["9"],["13"],["6"],["P"]],"c10":[["8.2","5.15"],["21i"],["9"],["5","8","29"],["5","6"],["P"]],"c11":[["5.18"],["21i"],["9"],["9"],["5","6"],["P"]],"c12":[["8.8"],["21e"],["9"],["34"],["7"],["P"]],"c13":[["8.9"],["21e"],["9"],["14"],["4"],["P"]],"c14":[["8.20","8.21","8.22"],["21e"],["9"],["19","23"],["12"],["P"]],"c15":[["8.7"],["21g"],["9"],["14"],["10"],["D"]],"c16":[["8.15"],["21b"],["10"],["36"],["8"],["D"]],"c17":[["8.16"],["21b"],["10"],["36"],["13"],["D"]],"c18":[["5.24","5.25","5.26","5.27","6.8"],["21b","23"],["17-18"],["40"],["17"],["R"]],"c19":[["5.29"],["21c"],["11","24-25"],["40"],["17"],["R"]],"c20":[["8.13"],["21c"],["12"],["37"],["11"],["R"]],"c21":[["8.13"],["21c","21f"],["12","24-25"],["37"],["11"],["R"]],"c22":[["5.30"],["21c"],["11","12"],["37"],["11"],["R"]],"c23":[["5.29","5.30"],["21c"],["11"],["40"],[],["R"]],"c24":[["5.19"],["21d"],["28-29"],["3"],["15"],["A3"]],"c25":[["5.21","5.22"],["21d"],["28-29"],["3"],["15"],["A3"]],"c26":[["5.20"],["21d"],["30"],["3"],["15"],["A3"]],"c27":[["5.19","5.15"],["21d","21i"],["28-29"],["3","9"],["6","15"],["A3"]],"c28":[["5.10","6.2","6.4"],["21g"],["13"],["2"],["14"],["G"]],"c29":[["6.3"],["21g"],["13"],["1","2"],["14"],["G"]],"c30":[["6.7","7.9"],["21g","21j"],["9"],["30","32"],[],["P"]],"c31":[["5.10","5.23","8.12"],["21d","21g"],["9","28-29"],[],["3"],["G"]],"c32":[["5.4","5.1"],["20"],["5-6"],["39"],[],["G"]],"c33":[["5.4"],["20"],["5-6"],["39"],[],["G"]],"c34":[["5.4","5.2"],["20","21a"],["5-6"],["39"],[],["G"]],"c35":[["5.4"],["20","21a"],["5-6"],["41"],[],["A5","G"]],"c36":[["5.31","5.34","5.36"],["21a"],["5-6"],[],[],["G"]],"c37":[["5.35","5.36"],["21f"],["24-25"],["38"],["18"],["G"]],"c38":[["5.35","5.36"],["21f"],["13"],["38"],[],["G"]],"c39":[["5.4"],["21f"],["5-6"],["38"],[],["G"]],"c40":[["5.8","8.25","8.26"],["21e"],["9"],["41"],["16"],["G"]],"c41":[["5.36","5.1"],["21a"],["5-6"],[],[],["G"]],"c42":[["5.9","5.2"],["21i"],["8"],["4"],["2"],["G"]],"c43":[["5.34","5.9"],["21i"],["8"],["4"],["3"],["P"]],"c44":[["5.9","5.23"],["21i"],["8"],["4"],["1","2"],["A1"]],"c45":[["5.9"],["21i"],["8"],["4","7"],["1","12"],["A1"]],"c46":[["5.14","8.20"],["21i"],["8"],["4","25"],["3","12"],["A1"]],"c47":[["5.9","5.30"],["21c","21i"],["8"],["4"],["1"],["A1"]],"c48":[["7.10"],["21g"],["9"],["15"],["10"],["P"]],"c49":[["8.10","7.14"],["21i"],["9"],[],["3"],["P"]],"c50":[["5.14","8.12"],["21i"],["9"],[],["3"],["D"]],"c51":[["5.34","6.6","5.12"],["21i"],[],[],["3"],["P"]],"c52":[["5.18"],["21i"],["9"],["5"],["5"],["P"]],"c53":[["5.16","5.18"],["21i"],["9"],["5"],["5"],["P"]],"c54":[["5.16","8.2"],["21i"],["9"],["8"],["5"],["P"]],"c55":[["5.18","5.19"],["21d","21i"],["28-29"],["3","9"],["5","6"],["A3"]],"c56":[["8.5"],["21j"],["9"],["13","24"],["6"],["P"]],"c57":[["8.5"],["21j"],["9"],["13","32"],["6","12"],["P"]],"c58":[["5.18","6.5"],["21i"],["9"],["6"],["5","6"],["P"]],"c59":[["5.18","5.15"],["21i"],["9"],["9"],["6"],["P"]],"c60":[["5.17"],["21j"],["9"],["10","11","12"],["5"],["P"]],"c61":[["8.16","8.15"],["21b"],["10"],["36"],["8","13"],["D"]],"c62":[["8.8"],["21e"],["8","9"],["35"],["2","7"],["P"]],"c63":[["8.8"],["21e"],["9"],["34"],["7"],["P"]],"c64":[["8.7","8.1"],["21g"],["9","10"],["14"],["10","13"],["D"]],"c65":[["8.9","8.13"],["21e"],["9","12"],["37"],["4","12"],["P"]],"c66":[["8.20","8.9"],["21e"],["9"],["19"],["12"],["P"]],"c67":[["8.24","8.1","7.9"],["21h"],["9"],["31"],["3"],["P"]],"c68":[["5.9","8.20"],["21e"],["8"],["23"],["1","12"],["P"]],"c69":[["8.2","8.22"],["21e","21i"],["9"],["28"],["12"],["P"]],"c70":[["8.8"],["21e"],["9"],["34"],["7"],["P"]],"c71":[["8.31","8.33"],["21e"],["9"],[],["16"],["P"]],"c72":[["6.8","5.24"],["21b"],["17-18"],["40"],["17"],["R"]],"c73":[["5.25","5.26","5.28"],["21b"],["17-18"],["40"],["17"],["R"]],"c74":[["8.15"],["21b"],["10"],["36"],["8"],["D"]],"c75":[["8.17"],["21b"],["10"],["36"],["8"],["D"]],"c76":[["8.16","5.2"],["21b"],["10"],["36","39"],["13"],["D"]],"c77":[["5.27"],["21b","21f"],["13"],["40"],["17"],["R"]],"c78":[["5.29","5.24"],["21c"],["24-25"],["40"],["17"],["R"]],"c79":[["5.5","5.24"],["21b","21c"],["14"],["40"],["17"],["R"]],"c80":[["5.28"],["21b"],["17-18"],["40"],["17"],["R"]],"c81":[["5.5","5.26","5.31"],["23"],["19-20"],["40"],["17"],["R"]],"c82":[["5.29","5.30"],["21c"],["8","11"],["4","41"],[],["R"]],"c83":[["5.30"],["21c"],["11"],["37"],["11"],["R"]],"c84":[["5.30","8.13"],["21c"],["12"],["37"],["11"],["R"]],"c85":[["8.13"],["21c"],["12"],["37"],["11"],["R"]],"c86":[["8.13"],["21c"],["12"],["37"],["11"],["R"]],"c87":[["8.13","5.30"],["21c","21f"],["12","24-25"],["37"],["11"],["R"]],"c88":[["5.5","5.29"],["21c"],["14"],["40"],["17"],["R"]],"c89":[["5.29","5.30","8.14"],["21c"],["11"],[],[],["R"]],"c90":[["5.29","5.22"],["21c","21d"],["11","28-29"],["3"],["15"],["R"]],"c91":[["5.30","8.32"],["21c"],["11","13"],[],[],["R"]],"c92":[["5.19"],["21d"],["28-29"],["3"],["15"],["A3"]],"c93":[["5.21","5.19"],["21d"],["28-29"],["3"],["15"],["A3"]],"c94":[["5.20"],["21d"],["30"],["3"],["15"],["A3"]],"c95":[["5.22","8.15"],["21d"],["28-29"],["3","36"],["8","15"],["A3"]],"c96":[["5.23","5.20"],["21d"],["28-29","30"],["3"],["15"],["A3"]],"c97":[["5.21"],["21d"],["28-29"],["3"],["15"],["A3"]],"c98":[["5.22","5.19"],["21d"],["28-29"],["3","42"],["15"],["A3"]],"c99":[["5.34","5.14"],["21d"],["28-29"],[],["3","15"],["A3"]],"c100":[["5.18","5.19"],["21d","21i"],["28-29"],["3","9"],["5","15"],["A3"]],"c101":[["5.22","5.30"],["21c","21d"],["28-29"],["3"],["15"],["A3"]],"c102":[["6.3"],["21g"],["13"],["2"],["14"],["G"]],"c103":[["5.10","6.2"],["21g"],["13"],["2"],["14"],["G"]],"c104":[["6.8","6.3"],["21g"],["13"],["2","24"],["9","14"],["G"]],"c105":[["6.3"],["21g"],["13"],["1"],["14"],["G"]],"c106":[["6.7"],["21g"],["9"],["32"],[],["P"]],"c107":[["8.1","6.7"],["21g","21i"],["9"],["33"],["4"],["P"]],"c108":[["5.10","5.23"],["21g"],["9","28-29"],[],["3"],["G"]],"c109":[["8.12","5.12"],["21g"],["9"],[],["3"],["G"]],"c110":[["5.11","6.5","5.18"],["21i"],["9"],["6"],["5"],["G"]],"c111":[["6.7","7.9"],["21g"],["9"],["30","32"],[],["P"]],"n0":[["5.4"],["20"],["5-6"],["39"],[],["G"]],"n1":[["5.1"],["21a"],["5-6"],["41"],[],["A5","G"]],"n2":[["5.24","5.26"],["21b"],["17-18"],["40"],["17"],["R"]],"n3":[["5.29","5.30","8.13"],["21c"],["11","12"],["37"],["11"],["R"]],"n4":[["5.19","5.21"],["21d"],["28-29"],["3"],["15"],["A3"]],"n5":[["8.25","8.8","5.8"],["21e"],["9"],["34"],["7","16"],["P"]],"n6":[["5.35","5.36"],["21f"],["24-25"],["38"],["18"],["G"]],"n7":[["6.3"],["21g"],["13"],["2"],["14"],["G"]],"n8":[["8.24"],["21h"],["9"],["18","31"],["3"],["P"]],"n9":[["5.15","5.18","6.5","5.9","8.5"],["21i","21j"],["9"],["9","13"],["5","6"],["P"]],"n10":[["5.26","6.8"],["23"],["19-20"],["40"],["17"],["R"]],"n11":[["5.27"],["23"],["19-20"],["40"],["17"],["R"]],"d0":[["5.1","5.4"],["20","21a"],["5-6"],["39","41"],[],["G"]],"d1":[["5.9"],["21i"],["8"],["4"],["1","2"],["A1"]],"d2":[["8.15","8.16","8.8"],["21b","21e"],["9","10"],["36","34"],["7","8","13"],["D"]],"d3":[["5.29","5.30"],["21c"],["11","12"],["37","40"],["11","17"],["R"]],"d4":[["8.13"],["21c"],["12"],["37"],["11"],["R"]],"d5":[["5.24","5.25","5.26"],["21b"],["17-18"],["40"],["17"],["R"]],"d6":[["5.26"],["23"],["19-20"],["40"],["17"],["R"]],"d7":[["5.35","8.29"],["21f"],["24-25"],["38"],["18"],["G"]],"d8":[["5.35"],["21f"],["26-27"],["38"],["18"],["G"]],"d9":[["5.19","5.22"],["21d"],["28-29"],["3"],["15"],["A3"]],"d10":[["5.21","5.19"],["21d"],["28-29"],["3"],["15"],["A3"]],"d11":[["5.20"],["21d"],["30"],["3"],["15"],["A3"]]};

let keyOf = null;
function buildKeys() {
  keyOf = new Map();
  CAT.CATALOG.forEach((x, i) => keyOf.set(x[1], 'c' + i));
  CAT.REGULATORY_CATALOG.nis2.forEach((x, i) => keyOf.set(x[1], 'n' + i));
  CAT.REGULATORY_CATALOG.dora.forEach((x, i) => keyOf.set(x[1], 'd' + i));
}
// Correspondance d’un contrôle (objet de la base) : { iso:[], nis2:[], dora:[], anssi:[], cis:[], ebios:[] }
export function mappingOf(control) {
  if (!keyOf) buildKeys();
  const v = MAP[keyOf.get(control.intitule)];
  if (!v) return null;
  return Object.fromEntries(Object.entries(IDX).map(([k, i]) => [k, v[i]]));
}
const SCORE = { [ST.OK]: 1, [ST.PA]: 0.5, [ST.KO]: 0 };
// Pour un référentiel : par exigence, les contrôles liés, le taux de conformité (hors non évalués / non applicables)
export function coverage(fwId, controls = controlsOf()) {
  const fw = FW.find((f) => f.id === fwId);
  const by = new Map(fw.reqs.map((r) => [r[0], []]));
  for (const c of controls) { const m = mappingOf(c); if (!m) continue; for (const id of m[fwId]) by.get(id) && by.get(id).push(c); }
  return fw.reqs.map(([id, titre, groupe]) => {
    const cs = by.get(id); const scored = cs.filter((c) => c.statut in SCORE);
    const pct = scored.length ? Math.round(100 * scored.reduce((a, c) => a + SCORE[c.statut], 0) / scored.length) : null;
    return { id, titre, groupe, controls: cs, scored: scored.length, na: cs.filter((c) => c.statut === ST.NA).length, ne: cs.filter((c) => c.statut === ST.NE).length, pct };
  });
}
export function fwSummary(fwId, controls) {
  const cov = coverage(fwId, controls); const linked = cov.filter((r) => r.controls.length); const assessed = cov.filter((r) => r.pct !== null);
  return { total: cov.length, linked: linked.length, assessed: assessed.length, pct: assessed.length ? Math.round(assessed.reduce((a, r) => a + r.pct, 0) / assessed.length) : null };
}
// Statut de mise en œuvre d’une exigence à partir de ses contrôles liés
export function implStatus(row) {
  if (!row.controls.length) return 'Hors questionnaire';
  if (row.scored === 0) return row.na === row.controls.length ? 'Non applicable' : 'Non évalué';
  if (row.pct === 100) return 'Mis en œuvre';
  if (row.pct === 0) return 'Non mis en œuvre';
  return 'Partiellement mis en œuvre';
}
