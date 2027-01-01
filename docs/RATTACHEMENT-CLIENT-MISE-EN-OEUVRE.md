# Rattachement client — mise en œuvre de `Client.md` (phases 0 → 7)

Compte rendu d'implémentation du système de demandes de rattachement et de
validation des comptes clients (mission `Client.md`, dépôt
`Colorado225/GOOGLEPRESS`). Chaque phase est suivie dans l'ordre demandé,
avec l'écart entre le code livré dans le dépôt et les critères d'acceptation.

## 1. État de réalisation

**Partiellement terminé — code terminé et testé localement, déploiement en attente d'autorisation explicite.**

- Phases 0 à 6 : terminées sur le dépôt (audit, modèle de données, backend
  sécurisé, espace client, interface métier, notifications in-app, tests
  multi-tenant).
- Phase 7 (recette) : contrôles locaux verts (voir §6). La recette sur
  environnement Supabase réel après application des migrations reste à
  exécuter : conformément à `Client.md`, **aucune migration n'a été appliquée
  sur le projet de production** dans cette session (vérification en lecture
  seule uniquement) et aucun déploiement Vercel n'a été effectué.

## 2. Phase 0 — audit (état réel avant modification)

Le dépôt contenait déjà l'essentiel du mécanisme (commit de base
`dc0972b`) : table `customer_link_requests`, RPC de soumission/approbation/
refus/annulation, consommation `in_app` des notifications, interface
« Demandes de liaison » dans Clients et section « Mes rattachements » côté
client. Tests de base verts : 432 unitaires, 156 vérifications PGlite,
`tsc` propre, build Vite OK, types régénérés sans écart.

Défauts confirmés à l'audit et corrigés dans cette session :

1. **Fiches CRM introuvables en production réelle.** L'ERP persiste ses
   clients dans `workspace_snapshots.data->'customers'` (identifiants locaux,
   téléphone affiché), alors que la recherche de candidats lit la table
   normalisée `public.customers`, alimentée par aucun parcours applicatif.
   Vérifié en lecture seule sur le projet Supabase `GOOGLEPRESS`
   (2027-01-01) : historiques de migrations arrêtés à `20261029210000`,
   2 agences sans `public_slug`, 0 ligne dans `customers`, 1 instantané
   d'agence. Sans pont, aucune approbation n'était possible sur les fiches
   réellement saisies au comptoir.
2. **Périmètre gérant trop large sur les liaisons actives.**
   `list_active_customer_links` / `revoke_customer_link` autorisaient un
   `shop_manager` sur toute l'organisation (`has_organization_access`),
   contrairement à la règle « le gérant ne traite que son agence ».
3. **Sélection automatique d'un candidat** dans la fenêtre de vérification
   (pré-sélection du candidat exact unique) : interdite par la Partie 6.1
   (« le personnel recherche et sélectionne manuellement »).
4. **Liste des demandes non bornée par l'organisation de travail** côté
   propriétaire (seul le filtre agence des gérants était appliqué) : un
   compte membre de plusieurs organisations voyait les demandes des autres.
5. **Contexte pressing perdu après retour de session** lorsque le slug
   provenait du stockage local (formulaire de demande non rouvert si un
   pressing était déjà rattaché).

Éléments préservés tels quels : CRM/KPI/onglets/fidélité/WhatsApp/pagination
de `ClientsPage`, parcours d'inscription client, modèle à trois niveaux
(`profiles` / `customer_link_requests` / `customer_account_links`), branche
de démonstration locale (aucune demande fictive affichée).

## 3. Fichiers modifiés dans cette session

| Fichier | Modification |
| --- | --- |
| `supabase/migrations/20261030140000_customer_link_snapshot_crm_sync.sql` | **Créé.** Miroir serveur instantané POS → `public.customers` (normalisation E.164 côté serveur, déclencheur borné à la section `customers`, rattrapage des instantanés existants). |
| `supabase/migrations/20261030150000_customer_link_agency_scope.sql` | **Créé.** `list_active_customer_links` et `revoke_customer_link` bornés par agence pour les gérants, organisation complète pour le propriétaire. |
| `supabase/tests/phase0/run-isolation-pglite.mjs` | 4 vérifications ajoutées : périmètre gérant sur liste/révocation (x3) et parcours complet fiche mirorisée → demande → candidat exact → approbation → révocation par le gérant de l'agence. |
| `src/lib/customerLinkVerification.ts` | Option `organizationId` ajoutée à `listCustomerLinkRequests` / `countPendingCustomerLinkRequests` (filtre de portée, la RLS reste l'autorité). |
| `src/components/clients/ClientsPage.tsx` | Passe la portée organisation du contexte d'espace de travail à la liste et au compteur de demandes. |
| `src/components/clients/CustomerLinkVerificationModal.tsx` | Suppression de la pré-sélection automatique du candidat : sélection manuelle obligatoire avant toute validation. |
| `src/components/customer/CustomerAccountPage.tsx` | Le slug pressing restauré depuis le stockage rouvre aussi le formulaire de demande explicite. |
| `docs/CLIENT-LINK-DEPLOYMENT.md` | Migrations 14/15 documentées, état réel vérifié du projet, procédure de recette alignée. |
| `docs/RATTACHEMENT-CLIENT-MISE-EN-OEUVRE.md` | Ce compte rendu. |
| `README.md` | Mention du mécanisme de rattachement explicite dans « Espace client distant ». |

Le reste de la fonctionnalité (migrations `20261030120000` et
`20261030130000`, service `customerLinkVerification`, modale, carte
d'invitation QR, espace client, tests unitaires et E2E de rattachement)
existait déjà dans le dépôt et a été audité, pas réécrit.

## 4. Base de données

Migrations additives appliquées dans l'ordre (aucune migration existante
modifiée) :

1. `20261030120000_customer_link_requests.sql` (préexistante) — table
   `customer_link_requests` (FK composites organisation/agence et
   organisation/fiche CRM, contrôles E.164 et de cohérence par statut,
   index unique partiel « une demande `pending` par organisation et par
   compte », index de recherche), RLS activée et forcée (lecture limitée au
   demandeur, au propriétaire et au gérant de l'agence concernée ; aucun
   `INSERT/UPDATE/DELETE` direct pour `anon`/`authenticated`), RPC
   `SECURITY DEFINER` à `search_path` restreint : `lookup_pressing_by_public_slug`,
   `submit_customer_link_request` (résolution serveur par slug, idempotente),
   `cancel_customer_link_request`, `list_my_customer_link_requests`,
   `list_customer_link_candidates` (égalité E.164 exacte uniquement, aucun
   score), `approve_customer_link_request` (atomique : liaison + demande +
   notification + audit dans une transaction, verrou de ligne,
   auto-approbation interdite), `reject_customer_link_request` (motifs
   structurés), `list_active_customer_links`, `revoke_customer_link`,
   publication Realtime.
2. `20261030130000_customer_link_in_app_notifications.sql` (préexistante) —
   consommateur `in_app` idempotent des événements
   `customer_link_request.approved/rejected` dans `notification_outbox` /
   `notification_deliveries` existantes ; canal `push` honnêtement laissé
   `pending` (`external_worker_not_configured`) sans worker externe ; RPC
   de lecture et de marquage « lue » isolées par destinataire.
3. `20261030140000_customer_link_snapshot_crm_sync.sql` (**nouvelle**) —
   `private.normalize_snapshot_phone_e164` (réplique serveur de
   `normalizePhoneToE164`), `private.mirror_snapshot_customers` (projection
   best-effort par fiche, clé `(organization_id, legacy_id)`, unicité du
   numéro par organisation respectée sans doublon ni échec de sauvegarde),
   déclencheur sur `workspace_snapshots` limité aux changements réels de la
   section `customers`, rattrapage des instantanés existants. Aucun droit
   `authenticated` nouveau : exécution uniquement via le déclencheur
   `SECURITY DEFINER` et la migration elle-même.
4. `20261030150000_customer_link_agency_scope.sql` (**nouvelle**) —
   remplacement à signatures identiques de `list_active_customer_links` et
   `revoke_customer_link` : propriétaire = organisation complète ; gérant =
   uniquement les liaisons dont la demande approuvée correspondante relève
   de son agence ; liaison héritée sans demande retrouvée = propriétaire seul.

Types TypeScript : `npm run gen:supabase-types` régénère
`src/lib/database.types.ts` sans écart (57 tables, 711 colonnes,
33 fonctions) — les signatures publiques restent inchangées.

## 5. Règles métier et sécurité

- Inscription seule = profil uniquement ; aucune demande, aucune liaison,
  aucune commande accessible. La demande est explicite, adressée à une
  agence résolue côté serveur depuis `shops.public_slug`
  (`/client/inscription?pressing=<slug>`), avec conservation du contexte
  pendant inscription, confirmation e-mail, connexion, actualisation et
  retour de session.
- Soumission idempotente (verrou consultatif + index unique partiel) ;
  identité figée au moment de la demande (nom du profil, e-mail des claims
  Auth, téléphone déclaré du profil). Aucun paramètre navigateur ne définit
  `user_id`, `organization_id`, `customer_id` ou `verified_phone_e164`.
- Vérification : comparaison **exacte** des valeurs E.164 normalisées,
  aucun score de similarité, aucune correspondance approximative ; le
  numéro vérifié provient de la fiche CRM lue côté serveur ; confirmation
  humaine explicite obligatoire (`in_person` ou `phone_call`, pas d'OTP
  fictif) ; sélection manuelle de la fiche par le personnel.
- Approbation/refus atomiques avec journal d'audit ; refus avec motif
  structuré conservé dans l'historique ; nouvelle demande possible après
  refus ; annulation réservée au demandeur ; auto-approbation interdite ;
  un client ne peut ni insérer de liaison, ni approuver, ni révoquer.
- Rôles : propriétaire voit/traite les demandes de son organisation ;
  gérant uniquement celles de son agence (vérification d'appartenance
  effective à l'agence dans chaque RPC et dans la RLS) ; caissier, atelier
  et coursier sans accès aux demandes ; administrateur plateforme en
  lecture seule sur la table des demandes, sans approbation métier implicite.
- Notifications : événements `customer-link-approved:<request_id>` /
  `customer-link-rejected:<request_id>` idempotents créés dans la même
  transaction que la décision ; distribution `in_app` réelle et testée ;
  aucun statut d'envoi externe annoncé sans worker configuré.

## 6. Tests exécutés

| Commande | Résultat |
| --- | --- |
| `npm run lint` (`tsc --noEmit`) | ✅ aucune erreur |
| `npm run test:unit` (Vitest) | ✅ 39 fichiers, 432 tests |
| `npm run test:phase0` (PGlite) | ✅ **160 vérifications** (156 initiales + périmètre gérant x3 + parcours miroir CRM bout-en-bout) |
| `npm run gen:supabase-types` | ✅ régénération sans écart avec `database.types.ts` |
| `npm run build` | ✅ build de production Vite réussi |
| `npm run test:e2e` (Playwright) | ⚠️ **Non exécuté** : le téléchargement du navigateur Chromium est bloqué dans l'environnement d'exécution (hôte `cdn.playwright.dev` non autorisé). À lancer en CI ou sur un poste disposant des navigateurs ; le fichier `tests/e2e/customer-link-requests.spec.ts` couvre la conservation de `?pressing=` et l'honnêteté du mode démo. |
| `npm run test:supabase-rest` | ⚠️ **Non exécuté** : exige les variables d'un projet réel (`.env`) et des comptes de test ; voir `docs/CLIENT-LINK-DEPLOYMENT.md` §3 pour les prérequis. Ne pas confondre avec la vérification en lecture seule effectuée via le connecteur Supabase (historique de migrations et comptages globaux, aucune donnée client lue). |

Couverture Phase 6 de `Client.md` : parcours client (inscription, QR,
double soumission, multi-organisations, refus puis nouvelle demande,
approbation, révocation), validation téléphonique (égalité exacte, numéros
réordonnés, numéro CRM absent, confirmation humaine manquante, méthode
`otp` rejetée, fiche d'une autre organisation rejetée), autorisations
(client tiers, gérant autre agence, caissier, admin plateforme, anon,
insertion directe refusée) et intégrité (unicité des liaisons actives,
absence de doublon de notification, historique conservé). Le parcours
complet sur fiche réellement créée dans l'ERP (instantané POS) est couvert
par le test de miroir ajouté à la Phase 0 PGlite.

## 7. Risques restants et limites assumées

1. **Déploiement non effectué.** Les migrations `20261030*` ne sont pas
   appliquées sur le projet `GOOGLEPRESS` et aucun `public_slug` n'est
   configuré : la fonctionnalité est donc inactive en production tant que
   la procédure de `docs/CLIENT-LINK-DEPLOYMENT.md` n'est pas exécutée
   (staging d'abord, production après autorisation explicite).
2. **Canaux externes non branchés.** Seul `in_app` est distribué ; `push`
   reste `pending` avec `external_worker_not_configured`, et aucun e-mail/
   WhatsApp transactionnel n'est envoyé. L'interface client l'affiche
   honnêtement.
3. **Commandes du portail.** L'espace client lit les commandes normalisées
   des fiches liées (socle « suivi distant ») ; les commandes saisies au POS
   vivent encore dans l'instantané d'agence (chantier de bascule POS déjà
   connu du dépôt). Le miroir CRM corrige l'identification des fiches, pas
   la synchronisation des commandes POS.
4. **Écriture du `public_slug`** par mise à jour directe de `shops` (RLS
   propriétaire/gérant de l'agence, inchangée) plutôt que par RPC dédiée ;
   l'unicité globale du slug est garantie par la colonne `unique`.
5. **Miroir best-effort.** Une fiche POS au numéro inexploitable ou en
   collision de numéro normalisé n'est pas mirorisée (la sauvegarde métier
   n'est jamais bloquée) ; elle restera donc non approuvable tant que son
   numéro CRM n'est pas corrigé — comportement volontaire et journalisé par
   avertissement serveur.

## 8. Prochaine étape

1. Relire et valider ce diff, puis autoriser explicitement l'application
   des migrations sur un **staging** Supabase (ordre strict du guide de
   déploiement), y configurer un `public_slug`, et exécuter la procédure de
   validation manuelle du guide (7 scénarios) + `test:supabase-rest` +
   `test:e2e` avec navigateurs disponibles.
2. Après recette staging : appliquer en production, générer les QR codes
   comptoir depuis Clients → Demandes de liaison, et former le personnel à
   la vérification (présence ou appel sortant).
3. Chantiers ultérieurs séparés : worker externe de notifications
   (push/e-mail/WhatsApp) sur `notification_deliveries`, bascule POS →
   commandes normalisées.
