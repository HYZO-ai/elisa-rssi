# ELISA 5.12 — Pilotage RSSI

**ELISA** — Enterprise Leadership, Intelligence, Security & Assurance.
© 2026 ELISA. Tous droits réservés.

Application Windows **portable** : un seul fichier, `ELISA.exe`, sans installation. Décompresser le dossier, puis double-clic sur `ELISA.exe`.

## Prérequis
Windows 10 ou 11 avec Microsoft Edge (présent par défaut) ou Google Chrome. Aucune installation.

## Premier lancement
- Identifiant `admin`, mot de passe `admin`. Un nouveau mot de passe est exigé immédiatement : 12 caractères minimum, une majuscule, un chiffre, un caractère spécial, sans mot courant (admin, elisa, azerty, motdepasse…).
- Tant que le mot de passe initial n'est pas changé, aucune donnée n'est accessible.
- Un **client d'exemple complet** (« Atelier Delmas Industries ») est créé au premier lancement, pour les présentations : questionnaire évalué et commenté, personnes, profil, risques, plan d'action, cartographie, 6 documents du registre, preuves, déclaration d'applicabilité avec exclusions justifiées et notes. Il se supprime comme un client normal (page Clients) et ne revient pas ; le bouton « Client de démonstration » le recrée à la demande.
- **Le mot de passe protège la clé de chiffrement : s'il est perdu, les données sont irrécupérables.** Conserver une sauvegarde portable (voir Sauvegardes) et son mot de passe dans un gestionnaire de mots de passe.

## Fonctions
- **Pilotage** : accueil, synthèse, graphiques, notes (prise de notes rapide, titre modifiable d'un clic, classement automatique : points clés, actions avec responsable / priorité / date, décisions, questions ouvertes, échéances, réunions, points d'attention, budget, idées, déjà fait ; compréhension des abréviations courantes).
- **Client** : fiches clients (NIS2, DORA, logo), personnes, profil.
- **Conformité** : audit (états, commentaires, preuves, collage de captures et d'extraits de configuration), référentiels avec correspondance croisée (ISO 27001:2022 Annexe A, NIS2, DORA, ANSSI, CIS Controls v8, EBIOS RM), déclaration d'applicabilité (SoA), conseils, registre documentaire (éditeur, générateur de politiques et procédures, export Word et PDF, espace de fichiers), bibliothèque de preuves.
- **Risques et actions** : registre des risques (matrice 5×5), plan d'action, Kanban.
- **Système d'information** : cartographie (zoom, conteneurs, flux, bibliothèque d'équipements, export SVG et PNG).
- **Livrables** : rapport complet PDF, synthèse comité, SoA PDF et CSV, pack d'audit (un seul PDF au logo du client), exports CSV et texte, vue Direction plein écran.
- **Compte** (bouton en bas à gauche) : sécurité (mot de passe, verrouillage automatique, réinitialisation complète), sauvegarde, journal infalsifiable, crédits.

Les correspondances entre référentiels et les modèles de documents sont des bases de travail : à valider par le RSSI. Les points juridiques sont signalés « à valider ».

## Sécurité
- **Chiffrement** : base, preuves et documents chiffrés en AES-256-GCM, une sous-clé par usage (HKDF-SHA256), données associées liées à l'usage.
- **Clé maître** protégée par le mot de passe ELISA (PBKDF2-SHA256, 600 000 itérations, sel dédié), et en plus par Windows DPAPI en mode installé. Les fichiers sont illisibles sans le mot de passe, y compris depuis la session Windows. La clé est effacée de la mémoire dès qu'aucune session n'est ouverte.
- **Mots de passe** : hachage PBKDF2-SHA256 (600 000 itérations, sel aléatoire de 24 octets, comparaison à temps constant), mise à niveau automatique des anciens hachages, mots courants refusés.
- **Connexion** : après 5 échecs, blocage de 1 min, puis 5 min, 15 min, 1 h ; les tentatives échouées sont signalées à la connexion suivante.
- **Sessions** : verrouillage automatique après inactivité (15 min par défaut, réglable), durée maximale de 12 h, nouvelle session à chaque connexion, autres sessions fermées au changement de mot de passe.
- **Intégrité** : journal chaîné par SHA-256, vérifié par l'application et par le serveur local, qui refuse toute réécriture. Un fichier d'état chiffré détecte une base remplacée par une version plus ancienne. Pour une preuve opposable, conserver l'« ancre » du journal hors du poste.
- **Service local** : écoute uniquement sur 127.0.0.1, jeton de lancement, contrôle de l'hôte et de l'origine, politique de sécurité du contenu stricte, en-têtes de sécurité.
- **Exports** : PDF générés dans un moteur isolé (ni fichiers locaux, ni scripts, ni réseau), CSV protégés contre l'injection de formules. Les exports (PDF, CSV, Word, copies de preuves) ne sont plus chiffrés : les stocker en lieu sûr.
- **Assistant de la page Conseils** (optionnel) : le service externe (pollinations.ai) ne reçoit qu'un contexte anonymisé (jamais le nom du client, des personnes ni des équipements). Les notes et leur classement ne quittent jamais le poste.

## Données (mode portable)
Au premier lancement, ELISA crée le dossier `ELISA_donnees` à côté de `ELISA.exe` : base chiffrée, preuves chiffrées, clé maître protégée, sauvegardes de fermeture (20 dernières), journal technique `ELISA_erreurs.log`.
- Le dossier `ELISA` entier (exécutable + `ELISA_donnees`) peut être déplacé ou copié sur une clé USB ou un autre PC : il s'ouvre avec le mot de passe ELISA.
- En mode portable, la clé maître est protégée par le mot de passe seul (pas de lien au compte Windows) : choisir un mot de passe long.
- Si le dossier de l'exécutable n'est pas modifiable (ex. `C:\Program Files`), ELISA bascule en mode installé : données dans `%APPDATA%\ELISA`, clé protégée en plus par Windows DPAPI.
- Ne pas lancer ELISA depuis l'aperçu d'un zip : décompresser d'abord.

## Sauvegardes
Compte ▸ Sauvegarde :
- **Standard** (`.zip`) : restaurable avec le mot de passe ELISA en vigueur au moment de la sauvegarde (en mode installé, sur ce PC et ce compte Windows uniquement).
- **Portable** (`.elbk`) : chiffrée par un mot de passe d'archive dédié, restaurable sur n'importe quel PC. Recommandée en cas de changement de poste.
- **Récurrente** : date, fréquence, dossier local ou partage réseau, nombre d'archives conservées. Elle s'exécute quand ELISA est ouvert ; une échéance manquée est rattrapée au lancement suivant.
- Après une restauration, ELISA demande de se reconnecter avec le mot de passe de la sauvegarde.

## Réinitialisation
Compte ▸ Sécurité ▸ « Réinitialiser… » : efface toutes les données du poste (mot de passe actuel et confirmation « EFFACER » demandés). ELISA redémarre comme au premier lancement (admin / admin, client d'exemple recréé). Les archives exportées ou déposées dans un dossier ne sont pas touchées.

## Compilation
`build.bat` (Windows) ou `./build.sh` — Go 1.24.12 ou plus récent (correctifs de sécurité de la bibliothèque standard), Python 3 pour les ressources de l'exécutable. Aucune dépendance externe. Interface : dossier `web/`. Tests : `./test.sh`.

En cas de problème au démarrage : `ELISA_donnees\ELISA_erreurs.log` (mode portable) ou `%APPDATA%\ELISA\ELISA_erreurs.log` (mode installé). Au premier lancement, Windows SmartScreen peut afficher « Windows a protégé votre ordinateur » (exécutable non signé) : « Informations complémentaires » ▸ « Exécuter quand même », ou débloquer le zip avant de le décompresser (Propriétés ▸ Débloquer).

## Versions
- **5.12** : client d'exemple complet pré-chargé au premier lancement.
- **5.11** : version portable (données à côté de l'exécutable, dossier déplaçable).
- **5.10** : notes : classement enrichi (abréviations, responsables, priorités, nouvelles rubriques), titre modifiable ; réinitialisation complète.
- **5.9** : clé de chiffrement liée au mot de passe, sous-clés par usage, effacement de la clé au verrouillage, détection de retour arrière, renforcement de la politique de mots de passe.
- **5.8** : notes et résumé.
- **5.7** : verrouillage automatique, durcissement des sessions, de la connexion, du moteur PDF et des exports.
- **5.6** : collage de preuves (captures, extraits de configuration).
- **5.5** : sauvegarde portable chiffrée par mot de passe.
- **5.4** : sauvegarde récurrente, pack d'audit.
- **5.3** : crédits.
- **5.2** : référentiels et correspondance croisée, SoA, journal infalsifiable, logo client dans l'interface.
- **5.1** : registre documentaire, logo client dans les exports.
