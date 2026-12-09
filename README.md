# Missa Paro

### Plateforme de gestion paroissiale — Application web et API REST

Missa Paro est une plateforme web de gestion paroissiale multi-tenant destinée aux paroisses de Côte d’Ivoire.

Elle permet aux fidèles de consulter l’annuaire paroissial, de déposer et suivre des intentions de messe, ainsi que de simuler des paiements Mobile Money. Elle met également à disposition des équipes paroissiales et de la Super Administration un espace de gestion adapté à leurs responsabilités.

Le projet repose sur une architecture Node.js, Express, TypeScript et EJS, avec Firestore comme base de données principale.

---

## Sommaire

- [Fonctionnalités principales](#fonctionnalités-principales)
- [Technologies utilisées](#technologies-utilisées)
- [Architecture du projet](#architecture-du-projet)
- [Installation et démarrage](#installation-et-démarrage)
- [Configuration des variables d’environnement](#configuration-des-variables-denvironnement)
- [Scripts disponibles](#scripts-disponibles)
- [Architecture de la base de données](#architecture-de-la-base-de-données)
- [Authentification et gestion des rôles](#authentification-et-gestion-des-rôles)
- [Pages de l’application](#pages-de-lapplication)
- [Documentation de l’API REST](#documentation-de-lapi-rest)
- [Sécurité](#sécurité)
- [Interface et design system](#interface-et-design-system)
- [Paiements](#paiements)
- [Stockage des fichiers](#stockage-des-fichiers)
- [Déploiement](#déploiement)
- [Contribution](#contribution)
- [Points à compléter](#points-à-compléter)

---

## Fonctionnalités principales

### Espace public et fidèles

- Consultation de l’annuaire des provinces, diocèses et paroisses.
- Consultation des informations publiques d’une paroisse.
- Consultation des messes et annonces publiées.
- Inscription d’un compte fidèle.
- Sélection d’une paroisse parmi les paroisses actives et enregistrées.
- Dépôt d’une intention de messe.
- Suivi d’une intention à partir d’une référence.
- Consultation des intentions du fidèle connecté.
- Paiement simulé par Mobile Money.
- Consultation d’un reçu et possibilité de relancer un paiement non abouti.

### Espace paroissial

- Gestion des membres et de leurs rôles.
- Gestion des messes.
- Gestion des annonces paroissiales.
- Approbation ou refus des intentions selon les permissions.
- Suivi des paiements.
- Consultation des notifications.
- Consultation des journaux d’audit.
- Gestion des paramètres paroissiaux.

### Super Administration

- Vue globale de la plateforme.
- Gestion des paroisses.
- Gestion des administrateurs paroissiaux.
- Gestion des demandes de création ou de signalement de paroisses absentes.
- Gestion du catalogue des tarifs et types d’intentions.
- Gestion des paramètres globaux.
- Consultation des paiements et statistiques.
- Corrections exceptionnelles de paiements.
- Consultation des journaux d’audit.

---

## Technologies utilisées

| Technologie | Utilisation |
|---|---|
| Node.js | Environnement d’exécution serveur |
| Express 5 | Serveur web et gestion des routes |
| TypeScript | Typage et structuration du code serveur |
| EJS | Rendu des pages web côté serveur |
| JavaScript natif | Interactions côté navigateur |
| React | Montage de composants client ciblés |
| esbuild | Compilation des bundles client |
| Firebase Admin | Accès serveur à Firebase |
| Cloud Firestore | Base de données principale |
| Firebase Storage | Stockage des images |
| Border Beam | Effet visuel sur certaines cartes de l’interface |

### Architecture de rendu

L’application utilise principalement le rendu côté serveur (SSR) avec EJS.

Les pages sont générées à partir des fichiers présents dans `views/`. Les interactions côté navigateur sont gérées par des scripts JavaScript natifs situés dans `public/js/`.

Certains composants visuels utilisent React et sont compilés en bundles client avec esbuild.

---

## Architecture du projet

L’application est organisée par domaines fonctionnels afin de séparer les routes, la logique métier, l’accès aux données et l’interface utilisateur.

### Principaux dossiers et fichiers

```text
.
├── server.ts
├── tsconfig.json
├── package.json
├── .env.example
│
├── src/
│   ├── config/
│   │   └── firebaseAdmin.ts
│   │
│   ├── modules/
│   │   ├── announcements/
│   │   ├── audit/
│   │   ├── auth/
│   │   ├── ecclesiastical/
│   │   ├── intentions/
│   │   ├── masses/
│   │   ├── notifications/
│   │   ├── parishes/
│   │   ├── payments/
│   │   ├── platform/
│   │   ├── roles/
│   │   └── users/
│   │
│   ├── repositories/
│   │   ├── collections.ts
│   │   ├── users.repository.ts
│   │   ├── parishes.repository.ts
│   │   ├── intentions.repository.ts
│   │   ├── massesAnnouncements.repository.ts
│   │   ├── payments.repository.ts
│   │   ├── auditNotifications.repository.ts
│   │   ├── system.repository.ts
│   │   └── secondary.repository.ts
│   │
│   ├── routes/
│   │   ├── pageRoutes.ts
│   │   ├── refreshRoutes.ts
│   │   └── apiRoutes.ts
│   │
│   └── client/
│       ├── borderBeamMounts.tsx
│       └── components/
│           └── BeamCard.tsx
│
├── views/
│   ├── pagepart/
│   ├── partials/
│   └── ...
│
├── public/
│   ├── css/
│   └── js/
│
├── scripts/
│   ├── migrate-to-firestore.ts
│   ├── seed-demo.ts
│   ├── test-firestore-migration.ts
│   └── test-health-and-admin.ts
│
├── firebase-blueprint.json
└── firestore.rules
```

> Cette arborescence présente les principaux dossiers et fichiers documentés. Elle ne remplace pas l’arborescence complète du dépôt.

### Rôle des principaux dossiers

#### `src/modules/`

Contient la logique métier organisée par domaine : authentification, intentions, paiements, paroisses, annonces, rôles, notifications et autres fonctionnalités.

#### `src/repositories/`

Contient la couche d’accès aux données Firestore. Les repositories centralisent les opérations de lecture et d’écriture des collections.

#### `src/routes/`

Contient les routeurs principaux de l’application :

- `pageRoutes.ts` : routes des pages web.
- `refreshRoutes.ts` : routes de rafraîchissement dynamique des sections.
- `apiRoutes.ts` : routes de l’API REST.

#### `src/config/`

Contient la configuration des services externes. `firebaseAdmin.ts` initialise notamment Firebase Admin pour les opérations serveur.

#### `views/`

Contient les pages EJS et les fragments d’interface.

- `pagepart/` : fragments utilisés dans les pages, notamment le tableau de bord.
- `partials/` : éléments d’interface réutilisables.

#### `public/`

Contient les ressources accessibles depuis le navigateur :

- `css/` : feuilles de style.
- `js/` : scripts client et bundles compilés.

#### `scripts/`

Contient les scripts d’administration, de migration et de vérification.

---

## Installation et démarrage

### Prérequis

Avant de démarrer le projet, installer :

- Node.js ;
- npm ;
- un projet Firebase configuré ;
- une base Cloud Firestore ;
- un bucket Firebase Storage.

La version exacte de Node.js recommandée doit être précisée dans le dépôt.

### 1. Cloner le dépôt

```bash
git clone <URL_DU_DEPOT>
cd <NOM_DU_PROJET>
```

### 2. Installer les dépendances

```bash
npm install
```

### 3. Configurer les variables d’environnement

Créer un fichier `.env` à partir de `.env.example`, puis renseigner les valeurs correspondant à l’environnement local.

Ne jamais publier le fichier `.env` sur GitHub.

### 4. Démarrer en développement

```bash
npm run dev
```

Le serveur démarre sur le port 3000 par défaut, sauf configuration différente dans les variables d’environnement.

### 5. Construire le projet

```bash
npm run build
```

Cette commande compile TypeScript et génère les bundles client nécessaires.

### 6. Démarrer en production

```bash
npm start
```

Le démarrage en production utilise la version compilée située dans `dist/`.

---

## Configuration des variables d’environnement

Les variables suivantes sont documentées dans `.env.example`.

| Variable | Description |
|---|---|
| `PORT` | Port HTTP du serveur. Généralement 3000 en développement et 10000 en production sur Render. |
| `NODE_ENV` | Environnement d’exécution : `development` ou `production`. |
| `SESSION_SECRET` | Secret utilisé pour signer les sessions Express. Minimum de 32 caractères en production. |
| `FIREBASE_PROJECT_ID` | Identifiant du projet Firebase. |
| `EXPECTED_FIREBASE_PROJECT_ID` | Identifiant Firebase attendu pour vérifier le projet cible. |
| `FIRESTORE_DATABASE_ID` | Identifiant de la base Firestore. `(default)` par défaut. |
| `FIREBASE_STORAGE_BUCKET` | Nom du bucket Firebase Storage. |
| `FIREBASE_SERVICE_ACCOUNT` | JSON du compte de service Firebase Admin, utilisé uniquement côté serveur. |
| `SUPER_ADMIN_EMAIL` | Adresse email utilisée pour initialiser le compte Super Admin. |
| `SUPER_ADMIN_PASSWORD` | Mot de passe initial du Super Admin, si nécessaire lors de l’initialisation. |

### Sécurité des variables

- Ne jamais versionner `.env`.
- Ne jamais exposer `FIREBASE_SERVICE_ACCOUNT` dans le navigateur.
- Ne jamais afficher le contenu du compte de service dans les logs.
- Utiliser des secrets propres à chaque environnement.
- Ne pas réutiliser les identifiants de production en développement.

---

## Scripts disponibles

| Commande | Description |
|---|---|
| `npm run dev` | Lance le serveur en développement avec `tsx server.ts`. |
| `npm run build` | Compile TypeScript et génère les bundles client avec esbuild. |
| `npm start` | Lance le serveur compilé avec `node dist/server.js`. |
| `npm run lint` | Vérifie les types TypeScript et les règles Firestore selon la configuration du projet. |
| `npm run migrate:firestore` | Lance le script de migration des données vers Firestore. |
| `npm run seed:demo` | Insère des données de démonstration dans Firestore. |

---

## Architecture de la base de données

La structure des collections est décrite dans `firebase-blueprint.json`.

La base Firestore comprend 19 collections principales.

### Gouvernance et configuration

- `systemMetadata`
- `platformSettings`
- `parishRequests`
- `auditLogs`

### Utilisateurs et organisation multi-tenant

- `users`
- `parishes`
- `parishMemberships`
- `membershipRoles`

### Vie paroissiale

- `masses`
- `announcements`
- `intentions`

### Paiements

- `payments`
- `paymentEvents`

### Système et données secondaires

- `notifications`
- `sessions`
- `loginAttempts`
- `contacts`
- `reviews`
- `pushTokens`

### États principaux

#### Messes

- `A venir`
- `Passée`
- `Annulée`

#### Annonces

- `PUBLISHED`
- `PENDING_APPROVAL`
- `ARCHIVED`

#### Intentions

- `PENDING`
- `PROCESSING`
- `ACCEPTED`
- `SCHEDULED`
- `CELEBRATED`
- `REJECTED`
- `CANCELLED`

#### Paiements

- `PENDING`
- `SUCCESS`
- `FAILED`
- `CANCELLED`
- `EXPIRED`

Les événements de paiement sont conservés dans `paymentEvents` afin de disposer d’un historique immuable des transactions.

---

## Authentification et gestion des rôles

Missa Paro utilise un système de contrôle d’accès basé sur les rôles (RBAC).

### Types de comptes

#### `SUPER_ADMIN`

Super Administrateur de la plateforme.

Accès principal :

- `/super-admin`
- `/api/super-admin/*`

Il gère la plateforme dans son ensemble et les différentes paroisses.

#### `PARISH_STAFF`

Personnel paroissial rattaché à une ou plusieurs paroisses.

Les appartenances sont gérées via :

- `parishMemberships`
- `membershipRoles`

Le personnel peut changer de paroisse active via :

```http
POST /page/switch-parish
```

#### `FIDELE`

Compte d’un fidèle rattaché à une paroisse active enregistrée.

Le fidèle peut notamment déposer et suivre ses intentions.

### Rôles paroissiaux

Les rôles paroissiaux sont définis dans :

```text
src/modules/roles/rbac.catalog.ts
```

Les rôles sont cumulables selon les permissions attribuées.

| Rôle | Responsabilités principales |
|---|---|
| `PARISH_ADMIN` | Gestion des utilisateurs, rôles, paramètres, paiements et consultation globale/audit. |
| `CURE` | Supervision pastorale, approbation ou refus des intentions, célébration, approbation des annonces, rapports et audit. |
| `VICAIRE` | Consultation des messes, annonces et intentions, marquage des célébrations et rapports. |
| `SECRETAIRE` | Gestion des messes, traitement des intentions, publication des annonces, paramètres pratiques et suivi des paiements. |
| `RESPONSABLE_LITURGIQUE` | Gestion du calendrier des messes, programmation et suivi des célébrations d’intentions. |

---

## Pages de l’application

### Parcours public et fidèles

| Route | Page | Description |
|---|---|---|
| `GET /` | `compte.ejs` | Page de connexion et accès aux principales fonctionnalités publiques. |
| `GET /login` | `login.ejs` | Page de connexion dédiée. |
| `GET /page/inscription` | `inscription.ejs` | Inscription d’un fidèle. |
| `GET /annuaire` | `annuaire.ejs` | Annuaire des provinces, diocèses et paroisses actives. |
| `GET /demande-intention` | `demande_intention.ejs` | Formulaire public de dépôt d’intention. |
| `GET /paiement` | `paiement_intention.ejs` | Recherche d’une intention et accès au paiement simulé. |
| `GET /paiement/:trackingRef` | `paiement_intention.ejs` | Parcours de paiement associé à une référence. |
| `GET/POST /activer-compte` | `activer_compte.ejs` | Activation d’un compte staff à l’aide d’un jeton. |
| `GET/POST /setup-super-admin` | `setup_super_admin.ejs` | Initialisation du mot de passe Super Admin. |

Lors de l’inscription, le sélecteur de paroisse fonctionne selon une sélection en cascade :

**Province → Diocèse → Paroisse**

Seules les paroisses actives et enregistrées par la Super Administration sont proposées.

### Espace paroissial

Accessible au personnel paroissial authentifié.

| Route | Description |
|---|---|
| `GET /page/tableau_bords` | Tableau de bord paroissial dynamique selon les permissions. |
| `GET /page/messes` | Page de gestion des messes. |
| `POST /page/ajoute_messe` | Création d’une messe. |
| `GET /page/annonces` | Page de gestion des annonces. |
| `POST /page/ajoute_annonce` | Publication d’une annonce avec image. |
| `GET/POST /page/changer-mot-de-passe` | Changement obligatoire ou volontaire de mot de passe. |
| `GET /page/logout` | Déconnexion et suppression du cookie de session. |

Le tableau de bord charge des sections et données dynamiques via les routes de rafraîchissement.

### Super Administration

| Route | Description |
|---|---|
| `GET /super-admin` | Tableau de bord global de la plateforme. |

La page Super Admin regroupe notamment les statistiques, la gestion des paroisses, des administrateurs, des demandes, du catalogue, des paramètres, des paiements et des journaux d’audit.

---

## Documentation de l’API REST

Les endpoints ci-dessous sont regroupés par domaine fonctionnel.

### Santé et session

| Méthode | Endpoint | Description |
|---|---|---|
| `GET` | `/health` | Vérifie l’état du service. |
| `GET` | `/health/ready` | Vérifie la connectivité Firestore. |
| `GET` | `/api/auth/session-status` | Retourne l’état de session : `authenticated` et `isSuperAdmin`. |

### Authentification, fidèles et paroisses publiques

| Méthode | Endpoint | Description |
|---|---|---|
| `POST` | `/api/login` | Connexion avec email et mot de passe. |
| `POST` | `/api/fideles` | Création d’un compte fidèle sur une paroisse active enregistrée. |
| `GET` | `/api/ecclesiastical/provinces?scope=registered` | Liste des provinces enregistrées. |
| `GET` | `/api/ecclesiastical/dioceses?provinceId=...&scope=registered` | Liste des diocèses d’une province. |
| `GET` | `/api/ecclesiastical/parishes?dioceseId=...&q=...&scope=registered` | Recherche de paroisses d’un diocèse. |
| `POST` | `/api/ecclesiastical/parish-requests` | Signalement d’une paroisse absente. |
| `GET` | `/api/paroisse/:id` | Consultation de la fiche publique d’une paroisse. |
| `GET` | `/api/messes?parishId=...` | Liste des messes d’une paroisse. |
| `GET` | `/api/annonces?parishId=...` | Liste des annonces publiées d’une paroisse. |

### Intentions de messe

| Méthode | Endpoint | Description |
|---|---|---|
| `POST` | `/api/intentions/public` | Dépôt public d’une intention. Retourne notamment `trackingRef`, `amount`, `currency` et `paymentUrl`. |
| `POST` | `/api/intentions` | Endpoint compatible mobile ou legacy. Accepte des champs plats ou un objet `data`. |
| `GET` | `/api/intentions/suivi/:ref` | Suivi public d’une intention et de son paiement. |
| `GET` | `/api/intentions/mes` | Liste les intentions du fidèle connecté. |
| `GET` | `/api/intentions/validees?parishId=...` | Liste les intentions validées ou programmées. |
| `GET` | `/api/parish/intentions` | Liste des intentions côté paroisse, selon les permissions. |
| `GET` | `/api/parish/intentions/:id` | Détail d’une intention côté paroisse. |
| `PATCH` | `/api/parish/intentions/:id` | Mise à jour d’une intention selon les permissions. |
| `PATCH` | `/api/parish/intentions/:id/status` | Mise à jour du statut d’une intention. |
| `PUT` | `/api/intentions/:id` | Endpoint de mise à jour compatible, réservé au staff autorisé. |

### Paiements Mobile Money simulés

| Méthode | Endpoint | Description |
|---|---|---|
| `GET` | `/api/payments/providers` | Liste les opérateurs, la devise, les tarifs et les scénarios de simulation. |
| `POST` | `/api/payments/simulate` | Exécute une transaction simulée. |
| `POST` | `/api/payments/:id/retry` | Relance un paiement non abouti. |
| `GET` | `/api/payments/reference/:reference` | Consulte un reçu par référence de transaction ou d’intention. |
| `GET` | `/api/payments` | Liste les paiements selon les permissions. |
| `GET` | `/api/payments/statistics` | Statistiques de paiement. |
| `GET` | `/api/payments/:id` | Détail d’un paiement. |
| `PATCH` | `/api/payments/:id/status` | Endpoint de changement de statut. Le changement direct renvoie `403` ; les corrections passent par la Super Administration. |

Opérateurs simulés :

- `WAVE`
- `ORANGE_MONEY`
- `MTN_MONEY`
- `MOOV_MONEY`

Devise : `XOF`.

### Administration paroissiale

Ces endpoints nécessitent une authentification et les permissions paroissiales appropriées.

#### Membres et rôles

- `GET /api/parish/members`
- `POST /api/parish/members`
- `GET /api/parish/memberships/:membershipId`
- `PATCH /api/parish/memberships/:membershipId`
- `PATCH /api/parish/memberships/:membershipId/status`
- `POST /api/parish/memberships/:membershipId/roles`
- `DELETE /api/parish/memberships/:membershipId/roles/:roleCode`
- `PATCH /api/parish/users/:userId/status`

#### Paramètres

- `POST /api/parish/settings`

#### Messes

- `GET /api/parish/masses`
- `POST /api/parish/masses`
- `GET /api/parish/masses/:id`
- `PATCH /api/parish/masses/:id`
- `DELETE /api/parish/masses/:id`
- `PATCH /api/parish/masses/:id/status`

#### Annonces

- `GET /api/parish/announcements`
- `POST /api/parish/announcements`
- `GET /api/parish/announcements/:id`
- `PATCH /api/parish/announcements/:id`
- `DELETE /api/parish/announcements/:id`
- `PATCH /api/parish/announcements/:id/approve`
- `PATCH /api/parish/announcements/:id/archive`

#### Audit et notifications

- `GET /api/parish/audit`
- `GET /api/parish/notifications`
- `PATCH /api/parish/notifications/:id/read`

### Super Administration

Ces endpoints sont réservés au rôle `SUPER_ADMIN`.

#### Vue globale

- `GET /api/super-admin/overview`

#### Paroisses

- `POST /api/super-admin/parishes`
- `GET /api/super-admin/parishes/:id`
- `PATCH /api/super-admin/parishes/:id`
- `PATCH /api/super-admin/parishes/:id/status`

#### Administrateurs paroissiaux

- `POST /api/super-admin/admins`
- `GET /api/super-admin/admins/:userId`
- `PATCH /api/super-admin/admins/:userId`
- `PATCH /api/super-admin/admins/:userId/status`
- `POST /api/super-admin/admins/:userId/reset-access`

#### Demandes de paroisses

- `GET /api/ecclesiastical/parish-requests`
- `PATCH /api/ecclesiastical/parish-requests/:id`
- `PATCH /api/super-admin/parish-requests/:id`

#### Paramètres et catalogue

- `POST /api/super-admin/settings`
- `GET /api/super-admin/catalog`
- `POST /api/super-admin/catalog/:category`
- `PATCH /api/super-admin/catalog/:category/:itemId`
- `DELETE /api/super-admin/catalog/:category/:itemId`

#### Paiements

- `GET /api/super-admin/payments`
- `GET /api/super-admin/payments/statistics`
- `GET /api/super-admin/payments/:id`
- `POST /api/super-admin/payments/:id/correction`

### Endpoints secondaires

| Méthode | Endpoint | Description |
|---|---|---|
| `POST` | `/api/notifications/registerPush` | Enregistre un token de notification push. |
| `POST` | `/api/contact` | Enregistre un message de contact. |
| `POST` | `/api/avis` | Enregistre une note et un commentaire. |

> Les paramètres, corps de requête, schémas de réponse et exemples détaillés doivent être consultés dans les contrôleurs et modules correspondants. Cette documentation répertorie les endpoints et leurs fonctions principales.

---

## Sécurité

### Sessions

Les sessions Express sont stockées dans Firestore via `FirestoreSessionStore`.

- Collection : `sessions`.
- Durée de session : 12 heures.
- Cookie : `connect.sid`.
- Cookie configuré avec `httpOnly`.
- En HTTPS, configuration `secure`, `sameSite: 'none'` et `partitioned`.

### Protection contre les attaques par force brute

Les tentatives de connexion sont limitées sur :

- `/api/login`
- `/page/verification`

Les tentatives sont enregistrées dans `loginAttempts/{keyHash}`.

### Protection CSRF

La fonction `verifyCsrfForSessionMutation` protège les mutations authentifiées :

- `POST`
- `PUT`
- `PATCH`
- `DELETE`

La validation utilise le jeton `x-csrf-token` ou `_csrf`, ainsi que les contrôles d’origine configurés par l’application.

### Activation des comptes

Les administrateurs et membres créés peuvent recevoir :

- un mot de passe temporaire ;
- un lien d’activation `/activer-compte?token=...`.

Lorsque `mustChangePassword` est activé, l’utilisateur est redirigé vers :

```text
/page/changer-mot-de-passe
```

### Contrôle des permissions

Les opérations d’administration doivent être autorisées par les rôles et permissions associés à l’utilisateur et à sa paroisse active.

---

## Interface et design system

### Thème

L’application utilise un thème sombre exclusif (**Dark Mode Only**).

Les principales feuilles de style sont :

- `public/css/design-system.css`
- `public/css/app.css`
- `public/css/auth.css`
- `public/css/components.css`
- `public/css/dashboard.css`
- `public/css/forms.css`
- `public/css/payments.css`
- `public/css/tables.css`
- `public/css/responsive.css`

### Border Beam

Border Beam est utilisé comme effet visuel sur certaines cartes principales, notamment :

- connexion ;
- inscription ;
- vérification ;
- demande d’intention ;
- suivi d’intention ;
- résumé, étapes et reçu de paiement ;
- tableaux de bord paroissial et Super Admin.

Le montage des composants client est géré par le bundle :

```text
public/js/border-beam.js
```

Il est compilé depuis :

```text
src/client/borderBeamMounts.tsx
src/client/components/BeamCard.tsx
```

L’intégration utilise l’attribut `data-border-beam` et le composant `DomBorderBeam`.

### Navigation et transitions

Les navigations et soumissions de formulaires s’exécutent directement, sans overlay ni animation de transition bloquante.

---

## Paiements

Les paiements Mobile Money de Missa Paro sont actuellement décrits comme des **paiements simulés**.

Les opérateurs disponibles dans le simulateur sont :

- Wave ;
- Orange Money ;
- MTN MoMo ;
- Moov Money.

Le simulateur prend en charge différents scénarios :

- `SUCCESS`
- `FAILED`
- `CANCELLED`
- `PENDING`

Les transactions utilisent la devise XOF et une référence de transaction de type :

```text
TXN-YYYYMMDD-XXXXXXXX
```

Les paiements et leurs événements sont enregistrés dans Firestore.

Les corrections exceptionnelles de paiement sont réservées à la Super Administration.

---

## Stockage des fichiers

Les images des annonces paroissiales sont stockées dans Firebase Storage.

L’intégration utilise :

```text
src/utils/storageHelper.ts
```

L’upload des images utilise `multer`, avec une limite documentée de **2 Mo**.

---

## Déploiement

Le projet peut être exécuté en environnement de développement ou en production.

### Environnement de développement

```bash
npm run dev
```

### Build de production

```bash
npm run build
```

### Démarrage de production

```bash
npm start
```

En production, le serveur peut utiliser le port `10000`, notamment sur Render, selon la configuration de `PORT`.

Avant le déploiement :

1. Configurer les variables d’environnement.
2. Vérifier l’accès au projet Firebase attendu.
3. Vérifier la connexion Firestore.
4. Vérifier la configuration du bucket Storage.
5. Exécuter le build.
6. Vérifier les routes de santé du service.

Routes de vérification :

```http
GET /health
GET /health/ready
```

---

## Contribution

Les contributions sont les bienvenues.

Avant de proposer une modification :

1. Créer une branche dédiée.
2. Respecter l’organisation actuelle par modules et repositories.
3. Éviter de placer la logique métier directement dans les fichiers de routes ou les vues.
4. Vérifier les permissions pour toute nouvelle fonctionnalité protégée.
5. Ne jamais ajouter de secrets ou de fichiers `.env` au dépôt.
6. Lancer les vérifications disponibles avant de soumettre une Pull Request.

Exemple de création de branche :

```bash
git checkout -b feature/nom-de-la-fonctionnalite
```

---

## Points à compléter

Pour rendre la documentation encore plus utile aux développeurs qui rejoignent le projet, les éléments suivants peuvent être ajoutés au dépôt :

- Version exacte de Node.js recommandée.
- Procédure détaillée de configuration Firebase pour un nouvel environnement.
- Exemples de requêtes et réponses JSON pour les endpoints principaux.
- Schémas détaillés des documents Firestore.
- Procédure de création du premier compte Super Admin.
- Procédure de déploiement étape par étape sur Render.
- Stratégie de tests automatisés et commandes de test.
- Captures d’écran des principales pages de l’application.

---

## Licence

La licence du projet doit être ajoutée ici avant toute distribution publique.

