# ELISA — Pilotage RSSI

**ELISA** (*Enterprise Leadership, Intelligence, Security & Assurance*) est une application Windows portable pour piloter la sécurité des systèmes d'information d'une ou plusieurs organisations : évaluation de conformité, correspondance entre référentiels, déclaration d'applicabilité ISO 27001, risques, plan d'action, cartographie du SI, registre documentaire, preuves, notes, veille sécurité et livrables d'audit.

Elle tient en un seul exécutable, sans installation ni dépendance. Les données restent chiffrées sur le poste ou sur une clé USB.

> ### ⬇️ Télécharger la version portable : [**cliquer ici**](https://github.com/HYZO-ai/elisa-rssi/releases/latest/download/ELISA_Portable.zip)
> Dernière version (`ELISA_Portable.zip`, Windows 10/11). Décompresser puis lancer `ELISA.exe`. Toutes les versions : [Releases](https://github.com/HYZO-ai/elisa-rssi/releases).

![Accueil](docs/captures/accueil.jpg)

---

## Sommaire

- [Points forts](#points-forts)
- [Démarrage rapide](#démarrage-rapide)
- [Fonctionnalités](#fonctionnalités)
- [Fonctionnement](#fonctionnement)
- [Sécurité](#sécurité)
- [Données, mode portable et sauvegardes](#données-mode-portable-et-sauvegardes)
- [Compilation et tests](#compilation-et-tests)
- [Structure du dépôt](#structure-du-dépôt)
- [Limites connues](#limites-connues)
- [Licence](#licence)

---

## Points forts

| | |
|---|---|
| **Portable** | Un seul `ELISA.exe`. Les données sont créées à côté, dans `ELISA_donnees`. Le dossier se copie sur une clé USB ou un autre PC. |
| **Chiffré** | Base, preuves et documents chiffrés en AES-256-GCM. La clé est protégée par le mot de passe et effacée de la mémoire au verrouillage. |
| **Multi-référentiels** | Un contrôle évalué une fois alimente ISO 27001:2022, NIS2, DORA, ANSSI, CIS Controls v8 et EBIOS RM. |
| **Traçable** | Journal d'audit chaîné par SHA-256, vérifié par l'application et par le serveur local. Toute réécriture est refusée. |
| **Prêt à présenter** | Un client d'exemple complet est chargé au premier lancement. Le pack d'audit sort en un seul PDF au logo du client. |
| **Veille intégrée** | Alertes CERT-FR, CERT Santé, CCB, CERT-EU et CISA KEV regroupées sans doublon, notées sur 10 et rapprochées de la cartographie du client : concerné, à vérifier ou non concerné. |
| **Local d'abord** | Aucun compte en ligne, aucune télémétrie. Seules sorties réseau : la veille (sites publics, liste fermée, aucune donnée client envoyée) et l'assistant optionnel de la page Conseils (contexte anonymisé). |

---

## Démarrage rapide

1. Télécharger [`ELISA_Portable.zip`](https://github.com/HYZO-ai/elisa-rssi/releases/latest/download/ELISA_Portable.zip) (dernière version), ou une version précise depuis la page **Releases**.
2. *(Recommandé)* Clic droit sur le zip ▸ **Propriétés** ▸ cocher **Débloquer** ▸ OK. Sinon, Windows SmartScreen peut afficher « Windows a protégé votre ordinateur », car l'exécutable n'est pas signé : choisir **Informations complémentaires** ▸ **Exécuter quand même**.
3. Décompresser le dossier `ELISA` où vous voulez (Bureau, Documents, clé USB). Ne pas lancer depuis l'aperçu du zip.
4. Double-cliquer sur `ELISA.exe`. L'interface s'ouvre dans une fenêtre Microsoft Edge (ou Google Chrome) sans barre d'adresse.
5. Se connecter avec l'identifiant `admin` et le mot de passe `admin`. Un nouveau mot de passe est exigé immédiatement : 12 caractères minimum, une majuscule, un chiffre, un caractère spécial, sans mot courant.
6. Le client d'exemple **Atelier Delmas Industries** (fictif) est déjà chargé. Il se supprime depuis la page Clients, et le bouton **Client de démonstration** le recrée à la demande.

> ⚠️ Le mot de passe protège la clé de chiffrement. **S'il est perdu, les données sont irrécupérables.** Conservez-le dans un gestionnaire de mots de passe, avec une sauvegarde portable.

**Prérequis** : Windows 10 ou 11, avec Microsoft Edge (présent par défaut) ou Google Chrome.

---

## Fonctionnalités

### Pilotage

- **Accueil** : maturité indicative sur 100, couverture évaluée, risques critiques, actions en retard, maîtrise par domaine, radar des domaines, état des contrôles, risques prioritaires et prochaines échéances.
- **Synthèse** : vue condensée pour la direction (indicateurs, points à arbitrer, suivi réglementaire NIS2 et DORA selon l'applicabilité déclarée).
- **Graphiques** : barres, anneau, radar et courbe d'évolution sur 12 mois.
- **Notes** :
  - **Note rapide** : saisie puis Ctrl+Entrée. La première ligne sert de titre, renommable d'un clic.
  - **Liste** : recherche, épinglage, filtre client actif ou toutes les notes.
  - **Classement automatique**, calculé sur le poste : points clés, actions à mener (avec responsable, priorité et date repérés), décisions, questions ouvertes, échéances, réunions, points d'attention, budget, idées, déjà fait.
  - **Repères compris** : `- [ ]`, `->`, `@nom`, `Nom :`, `Décidé :`, `?`, `!!`, des dates comme 15/12, jeudi, fin janvier ou T1, et les abréviations courantes (pb, rdv, asap, tbc, maj…).
  - **Plan d'action** : une action détectée s'y ajoute d'un clic.
  - **Export** : bouton **Exporter** ▸ « Exporter en » **PDF** (document mis en page) ou **fichier texte**, pour la note ouverte ou la liste affichée, avec ou sans le classement automatique.

![Notes](docs/captures/notes.jpg)

### Client

- **Clients** : fiches entreprise (secteur, effectif, DSI), applicabilité NIS2 et DORA, logo chiffré. Le logo apparaît dans la liste, dans le sélecteur et dans tous les exports.
- **Personnes** : interlocuteurs et rôles.
- **Profil** : questionnaire de contexte (métier, organisation, pratiques).

### Conformité

- **Audit** : 112 contrôles organisés par domaine, plus des contrôles NIS2 et DORA selon l'applicabilité.
  - **Évaluation** : statut, commentaire, historique et preuves pour chaque contrôle.
  - **Preuves** : fichiers ajoutés depuis le disque, ou collés depuis le presse-papiers (Ctrl+V). Une capture d'écran est enregistrée en image. Du texte ou un extrait de configuration ouvre une zone de texte, avec détection automatique du code.
  - **Références croisées** : chaque contrôle indique ses équivalents dans les autres référentiels.
- **Référentiels** : correspondance croisée entre les contrôles ELISA et ISO/IEC 27001:2022 Annexe A (93 mesures), NIS2 (articles 20, 21, 23), DORA, le guide d'hygiène de l'ANSSI (42 mesures), CIS Controls v8 (18 contrôles) et EBIOS RM.
  - Le taux de conformité est calculé par exigence : conforme 100 %, partiel 50 %, non conforme 0 %. Les contrôles non évalués et non applicables sont exclus.
  - Les exigences sans contrôle lié apparaissent « Hors questionnaire ».
- **Déclaration d'applicabilité (SoA) ISO 27001** : applicabilité et justification de chaque mesure, périmètre, version, approbateur. L'état de mise en œuvre est déduit des contrôles liés. Export PDF ou CSV, avec une alerte pour toute exclusion non justifiée.
- **Conseils** : plan priorisé à 30, 90 et 180 jours à partir du profil, des risques, de la cartographie et du plan d'action. Un assistant optionnel répond aux questions avec un contexte anonymisé.
- **Registre documentaire** :
  - **Éditeur intégré** de type traitement de texte : titres, listes, tableaux, images, liens, sommaire automatique, sauts de page, références à d'autres documents ou contrôles, collage depuis Word.
  - **Métadonnées** : référence, version, statut, propriétaire, approbateur, prochaine revue, classification. Les versions sont archivées et restaurables.
  - **Export** Word (.docx) et PDF, au logo du client.
  - **Générateur** de 21 politiques et procédures ciblées (PSSI, accès, MFA, télétravail, IA générative, sauvegarde, incidents, vulnérabilités, cryptographie, fournisseurs, continuité, journalisation, etc.). Elles sont pré-remplies avec la fiche client, et les champs à compléter sont surlignés.
  - **Autres documents** : espace de fichiers avec dossiers et glisser-déposer, chiffré.
- **Preuves** : bibliothèque de toutes les preuves (catégorie, version, responsable, statut, empreinte SHA-256), chiffrées.

![Référentiels](docs/captures/referentiels.jpg)

### Risques et actions

- **Risques** : registre des scénarios avec impact, vraisemblance, score, propriétaire et traitement, présenté en matrice 5×5.
- **Actions** : plan d'action (priorité, pilote, échéance, statut, référence), descriptions riches avec images.
- **Kanban** : suivi visuel des actions par statut.

![Risques](docs/captures/risques.jpg)

### Système d'information

- **Cartographie** : plusieurs cartes par client, en pleine fenêtre ou en plein écran. Équipements typés (pare-feu, serveurs, hyperviseurs avec leurs machines virtuelles, cloud, AD, sauvegarde, OT…) avec IP, rôle, OS et version ; panneau danger rouge pour un équipement non à jour ou un système plus supporté (liste des OS modifiable). Conteneurs (sites, VLAN) et équipements redimensionnables, couleurs libres, description interne invisible sur la carte, flux annotés, zoom, copier-coller, annulation, bibliothèque d'icônes. Export SVG et PNG public ou en diffusion restreinte, avec floutage optionnel des adresses IP (IPv4, IPv6, réseaux), et intégration dans le rapport.

![Cartographie](docs/captures/cartographie.jpg)

- **Veille sécurité** : les alertes de sécurité publiques, mises à jour toutes les heures et confrontées au SI du client.
  - **Sources** (6) : CERT-FR alertes et avis, CERT Santé (ANS), CCB / CERT.be, CERT-EU, catalogue CISA KEV des failles activement exploitées. Scores CVSS récupérés auprès de la NVD (NIST).
  - **Sans doublon** : une faille publiée par plusieurs sources (même CVE, ou alerte CERT-FR liée à son avis) forme une seule entrée qui liste toutes ses sources.
  - **Classement** : date, type (alerte, avis, vulnérabilité), produit et technologie concernés (« F5 NGINX — serveur web / reverse proxy », « OpenSSH — accès distant SSH »…) et catégorie : réseau et périmètre, systèmes, protocoles et accès distant, serveurs web, applications métier, virtualisation et cloud, messagerie, postes, bases de données, identité, sécurité et sauvegarde, CI/CD, industriel et IoT.
  - **Note sur 10** : CVSS le plus élevé des CVE de l'alerte, +1 si exploitation active (KEV ou source officielle), +0,5 si rançongiciel, plancher 8 pour une alerte CERT-FR en cours. Tant que le CVSS n'est pas publié, la note est estimée d'après le type de risque et signalée comme telle.
  - **Concerné / À vérifier / Non concerné** : calculé sur le poste à partir des équipements, fabricants, flux et expositions de la cartographie, des réponses du profil et des technologies déclarées présentes ou absentes. Un équipement exposé à Internet est signalé. En cas de doute, l'alerte reste « À vérifier », jamais « Non concerné ».
  - **Suivi** : statut manuel (Concerné, Non concerné, Traité) avec justification inscrite au journal, ajout au plan d'action en un clic avec priorité et échéance proposées, filtres (statut, catégorie, période, note, alertes CERT-FR, failles exploitées), recherche par produit, CVE ou référence.

![Veille sécurité](docs/captures/veille.jpg)

### Livrables

- **Rapport complet PDF** : couverture, sommaire, profil, cartographie, synthèse, contrôles et preuves, risques, plan d'action, recommandations, historique.
- **Synthèse comité** : une page.
- **SoA ISO 27001** en PDF et CSV.
- **Pack d'audit** : un seul PDF au logo du client, en 7 parties à cocher : synthèse de direction, périmètre, conformité et couverture par référentiel, SoA, risques et plan d'action, preuves et registre documentaire, traçabilité et journal.
- **Exports CSV** (protégés contre l'injection de formules), texte, et **Vue Direction** plein écran animée.

![Exports](docs/captures/exports.jpg)

### Compte

Ce menu s'ouvre avec le bouton en bas à gauche.

- **Sécurité** : changement de mot de passe, verrouillage manuel, verrouillage automatique après inactivité (5 à 60 min, 15 par défaut), réinitialisation complète.
- **Sauvegarde** : sauvegarde manuelle (standard, ou portable avec un mot de passe d'archive dédié), import, et sauvegarde récurrente vers un dossier local ou un partage réseau (fréquence, première échéance, nombre d'archives conservées).
- **Journal** : piste d'audit infalsifiable, vérification de l'intégrité par l'application et par le serveur, ancre exportable pour une preuve opposable, export CSV.
- **Crédits** : version et date.

![Journal](docs/captures/journal.jpg)

---

## Fonctionnement

```mermaid
flowchart LR
    U[Utilisateur] --> W[Fenêtre Edge / Chrome<br/>mode application]
    W -- HTTP 127.0.0.1<br/>jeton + cookie de session --> S[ELISA.exe<br/>serveur local Go]
    S --> K[Clé maître<br/>déverrouillée par le mot de passe]
    K --> D[(ELISA_donnees<br/>base, preuves, état<br/>chiffrés AES-256-GCM)]
    S --> P[Moteur PDF isolé<br/>Edge / Chrome headless]
    S -- HTTPS, liste fermée --> V[Veille : CERT-FR, CERT Santé,<br/>CCB, CERT-EU, CISA KEV, NVD]
```

1. **Lancement** : `ELISA.exe` démarre un serveur HTTP local sur `127.0.0.1`, sur un port aléatoire, avec un jeton de lancement aléatoire. Il ouvre ensuite l'interface dans une fenêtre Edge ou Chrome en mode application. Une seule instance tourne à la fois : un second lancement rouvre simplement la fenêtre.
2. **Connexion** : le mot de passe est vérifié (PBKDF2-SHA256) puis déverrouille la clé maître. La base n'est déchiffrée qu'à ce moment-là.
3. **Travail** : l'interface (JavaScript embarqué dans l'exécutable) manipule la base en mémoire et l'enregistre automatiquement. Le serveur chiffre chaque enregistrement, vérifie la chaîne du journal d'audit et refuse toute réécriture de l'historique.
4. **Verrouillage** : en manuel, après inactivité ou à expiration de la session, la clé est effacée de la mémoire du serveur et le mot de passe est redemandé.
5. **Fermeture** : à la fermeture de la fenêtre, ELISA crée une sauvegarde chiffrée (les 20 dernières sont conservées) puis s'arrête.
6. **Exports PDF** : ils sont produits par le moteur du navigateur en mode headless. Une politique de sécurité injectée y interdit scripts, fichiers locaux et accès réseau.
7. **Veille** : toutes les heures, le serveur local interroge les flux publics des CERT, regroupe les publications par CVE, puis complète progressivement les scores CVSS auprès de la NVD (5 requêtes par 30 s). Le résultat est mis en cache dans `veille_cache.json` (informations publiques uniquement). Le rapprochement avec l'inventaire du client se fait dans l'interface : aucune donnée client ne sort du poste.

**Technologies** : Go (bibliothèque standard uniquement, aucune dépendance tierce) pour le serveur, le chiffrement et les sauvegardes. JavaScript natif (modules ES, sans framework) pour l'interface. Windows DPAPI en mode installé.

---

## Sécurité

| Domaine | Mesures |
|---|---|
| **Chiffrement** | AES-256-GCM avec nonce aléatoire. Une sous-clé par usage (base, preuves, état), dérivée par HKDF-SHA256. Données associées liées à l'usage, pour qu'un fichier chiffré ne puisse pas être substitué à un autre. |
| **Clé maître** | 256 bits aléatoires, enveloppés par une clé dérivée du mot de passe (PBKDF2-SHA256, 600 000 itérations, sel dédié). En mode installé, Windows DPAPI s'ajoute par-dessus. Effacée de la mémoire quand aucune session n'est ouverte. |
| **Mots de passe** | Hachage PBKDF2-SHA256 à 600 000 itérations, sel aléatoire de 24 octets, comparaison à temps constant. Mise à niveau automatique des anciens hachages. 12 caractères minimum, mots courants et répétitions refusés. |
| **Connexion** | Mot de passe initial à changer obligatoirement, imposé par le serveur. Verrouillage progressif après 5 échecs (1 min, 5 min, 15 min, 1 h). Tentatives échouées signalées à la connexion suivante. |
| **Sessions** | Cookie HttpOnly et SameSite=Strict, nouvel identifiant à chaque connexion, expiration après inactivité et durée maximale de 12 h, fermeture des autres sessions au changement de mot de passe. |
| **Service local** | Écoute sur 127.0.0.1 uniquement, jeton de lancement, contrôle de l'hôte (anti DNS rebinding), de l'origine (au port près) et d'un en-tête dédié. CSP stricte sans script en ligne, X-Frame-Options, COOP, CORP, Permissions-Policy. |
| **Intégrité** | Journal d'audit chaîné par SHA-256, vérifié côté client et serveur. Un fichier d'état chiffré détecte une base remplacée par une version plus ancienne. |
| **Entrées et sorties** | Assainissement HTML des éditeurs, neutralisation des formules dans les CSV, limites sur les archives restaurées (anti « bombe zip »), journal technique protégé contre l'injection de lignes, réglages en liste blanche. |
| **PDF** | Rendu isolé : ni script, ni fichier local, ni réseau. |
| **Veille** | Requêtes HTTPS sortantes vers une liste fermée de domaines, redirections hors liste refusées, TLS 1.2 minimum, tailles et délais bornés, liens affichés filtrés. Aucune donnée client transmise. Désactivable. Proxy : variables d'environnement ou proxy système Windows. |
| **Assistant (optionnel)** | Https obligatoire, adresses internes et de métadonnées refusées, contexte anonymisé (jamais le nom du client, des personnes ni des équipements). |

Références utilisées : OWASP ASVS 4.0.3, OWASP Top 10, NIST SP 800-63B et 800-132, guide d'hygiène informatique de l'ANSSI.

---

## Données, mode portable et sauvegardes

### Emplacement des données

| Situation | Dossier | Protection de la clé |
|---|---|---|
| Dossier de l'exécutable modifiable (cas normal) | `ELISA_donnees`, à côté de `ELISA.exe` | Mot de passe (PBKDF2). Le dossier se déplace sur un autre PC ou une clé USB. |
| Dossier non modifiable (ex. `C:\Program Files`) | `%APPDATA%\ELISA` | Mot de passe + Windows DPAPI (lié au compte Windows) |
| Variable `ELISA_DATA` définie | Dossier indiqué | Selon `ELISA_PORTABLE=1` |

Contenu du dossier :
- **Données** : base chiffrée, preuves chiffrées, clé maître enveloppée, état d'intégrité.
- **Sauvegardes de fermeture** : les 20 dernières.
- **Journal technique** : `ELISA_erreurs.log`.

### Sauvegardes

- **Standard** (`.zip`) : restaurable avec le mot de passe ELISA en vigueur au moment de la sauvegarde.
- **Portable** (`.elbk`) : chiffrée par un mot de passe d'archive dédié, restaurable sur n'importe quel PC.
- **Récurrente** : vers un dossier local ou un partage réseau. Elle s'exécute quand ELISA est ouvert, et une échéance manquée est rattrapée au lancement suivant.
- Après une restauration, ELISA demande de se reconnecter avec le mot de passe de la sauvegarde.

### Réinitialisation

**Compte ▸ Sécurité ▸ Réinitialiser…** efface toutes les données du poste. Il faut saisir le mot de passe actuel et taper « EFFACER ». ELISA redémarre comme au premier lancement.

---

## Compilation et tests

**Prérequis** : Go 1.24.12 ou plus récent (correctifs de sécurité de la bibliothèque standard), et Python 3 pour générer les ressources de l'exécutable (icône, manifeste, version).

```bash
# Linux / macOS (compilation croisée vers Windows)
./build.sh

# Windows
build.bat
```

Le résultat est `ELISA.exe` (Windows 64 bits, interface graphique, aucune dépendance).

```bash
./test.sh
```

Les tests comprennent :
- **Go** : sessions, verrouillage, contrôles d'accès, en-têtes, chiffrement, clé maître, migration, retour arrière, journal d'audit, sauvegardes, archives portables, vecteur officiel PBKDF2, et fuzzing du journal et des archives.
- **Node** : correspondances des référentiels, chaîne SHA-256, classement des notes, CSV.

---

## Structure du dépôt

```
├── main.go, server.go, session.go        Serveur local, routes, garde HTTP, sessions
├── store.go, keyring.go, proofs.go        Base, mots de passe, clé maître, chiffrement, preuves
├── backup.go, autobackup.go, portable.go  Sauvegardes, restauration, sauvegarde récurrente, archives portables
├── audit.go                               Vérification serveur du journal chaîné
├── browser.go, portablemode.go            Fenêtre Edge/Chrome, rendu PDF isolé, mode portable
├── veille.go, veillekb.go                 Veille : collecte, dédoublonnage, notation, base de classement des produits
├── dpapi_*.go, platform_*.go              Spécificités Windows (DPAPI, dialogue de dossier)
├── web/                                   Interface (HTML, CSS, modules JavaScript, catalogue des contrôles)
│   └── js/views/                          Un module par écran
├── tests/                                 Tests Node
├── tools/mksyso.py                        Ressources Windows de l'exécutable
├── assets/                                Icône
└── docs/captures/                         Captures d'écran
```

---

## Limites connues

- **Exécutable non signé** : Windows SmartScreen peut afficher un avertissement au premier lancement (voir [Démarrage rapide](#démarrage-rapide)).
- **Correspondances et modèles indicatifs** : les correspondances entre référentiels et les modèles de documents sont des bases de travail, à valider par le RSSI. Les libellés des exigences sont des résumés, pas le texte des normes.
- **Un seul compte local** : pas de multi-utilisateur ni de double authentification.
- **Veille** : nécessite un accès Internet en HTTPS vers les sites des CERT. Les scripts de configuration automatique de proxy (PAC) ne sont pas pris en charge. Le statut « concerné » est une aide à la décision : la version réellement déployée reste à vérifier.
- **Assistant de la page Conseils** : il dépend d'un service externe gratuit. S'il est injoignable, ELISA répond avec son analyse locale.

---

## Licence

© 2026 ELISA. Tous droits réservés. Voir [LICENSE](LICENSE).
