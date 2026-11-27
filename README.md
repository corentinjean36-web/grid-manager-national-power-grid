# GRID MANAGER – National Power Grid

Application web progressive installable, en français. La simulation avance par tranches de 10 minutes et continue à fonctionner hors connexion. Les sauvegardes locales sont toujours conservées ; l’application est préconfigurée pour le projet Supabase GRID MANAGER.

## Lancer

Ouvrez le dossier par un serveur web local ou publiez-le sur un hébergement statique en HTTPS. Le service worker ne peut pas être installé depuis une ouverture `file://`. La première visite doit charger les fichiers en ligne une fois pour les mettre en cache.

Sur iPhone ou iPad, ouvrez l’adresse dans Safari, touchez **Partager**, puis **Sur l’écran d’accueil**. Sur ordinateur, utilisez l’action d’installation proposée par le navigateur lorsqu’elle apparaît. L’application s’ouvre sans les commandes habituelles du navigateur.

Adresse HTTPS : https://corentinjean36-web.github.io/grid-manager-national-power-grid/ . Le dossier contient un workflow GitHub Pages qui publie automatiquement chaque mise à jour de `main`. Les fichiers de l’application sont publics ; les parties enregistrées restent privées par compte Supabase.

## Simulation

- 7 zones de conduite, 12 lignes internes, météo, charge, production et échange européen.
- Réglage de la fréquence par AGC avec limites de rampe par groupe, redispatch de congestion et flux calculés par un modèle DC de réseau.
- Délestage sous tension, indisponibilités, incidents, réparations avec compte à rebours, décisions, score, défis et campagne.
- Parc de production, finances, projets financés, capacité mise en service à la fin du chantier, batteries chargées/déchargées dans le modèle simplifié.
- La vitesse initiale est réglée à 4× (40 minutes simulées par seconde) ; elle reste réglable jusqu’à 8× dans les options. Les arbitrages de crise arrivent plus souvent et expirent après trois heures de jeu. Une série de deux heures sans délestage et avec la fréquence maîtrisée donne un bonus de points, d’expérience et de trésorerie.
- Si l’application était en cours de simulation quand elle a été fermée, le retour simule au maximum 24 heures de rattrapage.

Le synoptique et les puissances sont des données de simulation pédagogique. Ce ne sont pas des mesures du réseau électrique réel ni un outil de conduite industrielle.

## Données et sauvegardes

Les sauvegardes sont conservées dans IndexedDB et en copies JSON locales sur l’appareil, avec plusieurs points de restauration. La demande du navigateur de préserver le stockage est faite lorsqu’elle est prise en charge. L’application synchronise une partie avec le projet GRID MANAGER : les sauvegardes sont privées par compte et un choix est demandé si deux appareils ont avancé séparément. Utilisez **Exporter** et **Importer** pour transférer une partie manuellement.

## Synchronisation cloud

Le projet Supabase GRID MANAGER est créé en région West EU (Paris), sur le forfait gratuit. La table `grid_saves` est configurée avec RLS : chaque compte ne peut lire ou modifier que sa propre sauvegarde. L’application contient son URL et sa clé publique ; aucun mot de passe de base de données ni clé secrète n’est embarqué.

Dans GRID MANAGER, ouvrez **Cloud** et créez un compte avec votre e-mail. Si Supabase demande une confirmation, validez le message reçu, puis connectez-vous. Sur chaque appareil, ouvrez la même version de l’application et connectez-vous avec ce compte. Les sauvegardes locales continuent hors connexion et la synchronisation repart à la reconnexion.

La clé embarquée est une clé publique destinée à un client web ; l’accès aux sauvegardes est limité par les règles RLS du projet. L’authentification et la synchronisation nécessitent Internet. Le forfait gratuit peut mettre le projet en pause après une semaine d’inactivité ; son tableau de bord permet alors de le réactiver.

La configuration du projet et la session sont enregistrées séparément sur chaque appareil. Chaque compte possède une sauvegarde de campagne. Si deux appareils l’ont modifiée, l’application affiche les deux versions avant de remplacer la progression cloud.

Le code ne charge pas de bibliothèque, police ou donnée depuis un serveur tiers. Après installation et premier chargement, les fichiers de l’application sont servis par le cache local pour permettre le jeu hors connexion.
