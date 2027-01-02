# Déploiement et recette — Rattachement client & notifications

Ce guide couvre la mise en service sur un environnement **staging** (puis production après validation explicite) des migrations et parcours issus de `Client.md`.

## 1. Migrations SQL à appliquer (dans cet ordre strict)

Ne modifier aucune migration déjà appliquée (`20261028*`, `20261029*`). Appliquer uniquement les sept migrations additives suivantes :

1. `supabase/migrations/20261030120000_customer_link_requests.sql`
   - Table `public.customer_link_requests`, contraintes E.164, unicité d'une demande `pending` par `(organization_id, user_id)`, index et clés étrangères composites.
   - Politiques RLS (`SELECT` limité au demandeur, à l'admin plateforme ou à `organization_owner` / `shop_manager` de l'agence).
   - RPC `SECURITY DEFINER` : `lookup_pressing_by_public_slug`, `submit_customer_link_request`, `cancel_customer_link_request`, `list_my_customer_link_requests`, `list_customer_link_candidates`, `approve_customer_link_request`, `reject_customer_link_request`, `list_active_customer_links`, `revoke_customer_link`.
2. `supabase/migrations/20261030130000_customer_link_in_app_notifications.sql`
   - Déclencheur `AFTER INSERT` sur `public.notification_outbox` (portée `aggregate_type = 'customer_link_request'`) qui alimente de façon idempotente `public.notification_deliveries` sur le canal `in_app`.
   - Si le canal `push` est demandé, il reste honnêtement à l'état `pending` avec `error_code = 'external_worker_not_configured'` tant qu'aucun worker externe n'est branché.
   - RPC client : `list_my_customer_notifications`, `mark_customer_notification_read`, `mark_all_customer_notifications_read`.
3. `supabase/migrations/20261030140000_customer_link_snapshot_crm_sync.sql`
   - Miroir serveur des fiches clients du POS : l'ERP persiste ses clients dans `workspace_snapshots.data -> 'customers'` (identifiant local, téléphone affiché), alors que la vérification lit la table normalisée `public.customers`. Un déclencheur `AFTER INSERT/UPDATE` sur `workspace_snapshots` (actif uniquement quand la section `customers` change) projette chaque fiche dans `public.customers` avec le numéro normalisé E.164 **calculé côté serveur** (`private.normalize_snapshot_phone_e164`, réplique de `normalizePhoneToE164`). Clé stable `(organization_id, legacy_id)` ; une fiche inexploitable est ignorée sans jamais bloquer la sauvegarde métier. Rattrapage unique des instantanés existants à l'application de la migration.
4. `supabase/migrations/20261030150000_customer_link_agency_scope.sql`
   - `list_active_customer_links` et `revoke_customer_link` bornés par agence pour les gérants : un `shop_manager` ne voit/révoque que les liaisons dont la demande approuvée correspondante relève de son agence ; le propriétaire conserve le périmètre organisation complet ; une liaison héritée sans demande approuvée retrouvée reste réservée au propriétaire.
5. `supabase/migrations/20261030170000_customer_services_and_pos_bridge.sql`
   - **Pont comptoir ↔ base normalisée.** `private.create_order_internal` extrait la logique de `create_order` ; `public.create_order` (comptoir) et `public.create_customer_order` (espace client lié, origine `customer_portal` forcée, remise et frais lus côté serveur) partagent le même moteur. Aucun prix n'est accepté du navigateur.
   - `sync_service_catalog` / `list_my_service_catalog` : les Paramètres du pressing alimentent `service_catalog_items` (clés `pressing:…` / `bf:…`), lus par l'espace client.
   - `create_my_pickup_request` / `cancel_my_pickup_request` / `review_pickup_request` : demandes de ramassage en ligne, confirmées par l'agence avant programmation d'une tournée.
   - Notifications `in_app` généralisées aux commandes et aux demandes de ramassage ; `mark_order_delivered` n'accepte qu'une commande prête **et soldée**.
   - En espace réel, le POS crée désormais la commande sur le serveur avant l'enregistrement local (échec distant = panier conservé, aucun succès simulé) et exige la référence vérifiée pour tout acompte ou solde mobile money.
6. `supabase/migrations/20261030180000_customer_link_invitations.sql`
   - **Lien de rattachement unique par client.** Le pressing génère, depuis la fiche client (**Clients → Lien unique**), un lien nominatif (`/client/inscription?invitation=<jeton>`) à transmettre au client par un canal de confiance (WhatsApp au numéro de la fiche, e-mail, remise en main propre). Jeton de 256 bits généré dans le navigateur du pressing ; seul son SHA-256 est stocké (`public.customer_link_invitations`, RLS forcée, aucune écriture directe). Validité 72 h, usage unique, révocable, supplanté par toute nouvelle émission pour la même fiche.
   - `create_customer_link_invitation` (propriétaire/gérant uniquement, fiche avec numéro E.164 requis), `accept_customer_link_invitation` (session client requise, activation refusée à l'émetteur lui-même, notification in-app), `revoke_customer_link_invitation`, `list_customer_link_invitations`.
   - **Limite de 2 pressings reliés par compte client** : compteur centralisé dans `private.customer_link_pressing_limit(uuid)` — un futur mécanisme d'abonnement client pourra l'élever par utilisateur sans toucher ni aux RPC ni au déclencheur, qui l'appellent tous. Le déclencheur sur `customer_account_links` protège aussi le parcours classique d'approbation manuelle contre tout contournement.
7. `supabase/migrations/20261030190000_pickup_location_gps.sql`
   - **Position GPS structurée des ramassages.** Colonnes dédiées sur `public.pickup_requests` (`location_latitude`, `location_longitude`, `location_accuracy_m`, `location_source`, `location_recorded_at`), nullables pour les anciennes demandes et les demandes sans GPS ; contraintes de paire, de bornes, de rejet du couple 0,0, de source (`device`/`manual`) et de cohérence. Surcharge à 14 paramètres de `create_my_pickup_request` validant les coordonnées côté serveur (session, rattachement, formule portail, idempotence incluant les coordonnées) ; l'ancienne signature à 9 paramètres délègue à la nouvelle avec des coordonnées nulles.
   - **Ordre de déploiement** : cette migration peut être appliquée avant ou après le frontend correspondant. Avant son application, le frontend retombe proprement sur l'ancien format (coordonnées collées à l'adresse texte) dès que la RPC étendue est introuvable ; après, les coordonnées sont stockées en champs dédiés, transmises à la tournée créée à la confirmation, et utilisées en priorité pour l'itinéraire Google Maps. Migration appliquée en production le 2027-01-01 avec validation explicite de l'exploitant.
8. `supabase/migrations/20261030200000_pickup_with_garments.sql`
   - **Ramassage avec vêtements déclarés et montant exact.** `create_my_pickup_with_order` crée, dans une seule transaction, la commande chiffrée serveur (cœur `private.create_order_internal`, origine `customer_portal`, collecte et livraison complètes, grille du catalogue synchronisé, frais de ramassage/livraison de l'agence, remise fidélité — aucun prix accepté du navigateur) puis la demande de ramassage liée, avec les mêmes règles de session, rattachement, formule portail et GPS que la surcharge à 14 paramètres de la migration 7. Échec d'une étape = transaction annulée, aucun orphelin commande ou demande.
   - `pickup_requests.declared_order_id` (FK `orders`, index partiel) et instantanés figés `declared_total_xof` / `declared_ticket_label` / `declared_lines_count` (cohérence complète ou rien ; les demandes historiques restent nulles). L'idempotence est double et déterministe : clé de demande rejouée à l'identique, clé de commande dérivée de celle de la demande.
   - **Ordre de déploiement** : appliquer cette migration **avant** de compter sur le parcours « vêtements + montant » en production. Avant son application, le frontend affiche un message clair et conserve la sélection du client — **aucun repli** vers une demande sans commande. Après application : l'espace client guide le client en 4 étapes (vêtements → adresse & lieu/GPS → date & créneau + retour souhaité → récapitulatif), affiche le total serveur exact dès l'envoi réussi et suit l'avancement (frise demande + commande liée) ; la boîte de réception du pressing affiche articles, frais, remise et total de la commande liée, et sa confirmation programme toujours la tournée (client CRM résolu par identifiant distant, puis par téléphone, sinon fiche créée depuis le contact de la demande). **Appliquée en production** (version `20270101124938`, vérifiée le 2027-01-01 : colonnes `declared_order_id`, `declared_total_xof`, `declared_ticket_label`, `declared_lines_count` présentes).

> **Ramassage sans prix (`20261101100000_pickup_declaration_photos.sql`)** : appliquée en production (projet `GOOGLEPRESS`) le 2027-01-01 avec validation explicite de l'exploitant. Vérifiée : RPC `set_service_catalog_images` et `create_my_pickup_declaration`, colonne `pickup_requests.declared_items`, contrainte `service_catalog_items_image_chk`. Le frontend n'utilise plus `create_my_pickup_with_order`.

> **État vérifié le 2027-01-01** sur le projet Supabase `GOOGLEPRESS` (production) : les six premières migrations `20261030*` sont appliquées (historique complet jusqu'à `20261030180000`), PRESSINGCOCO a son identifiant public `pressingcoco`, et le miroir CRM a projeté les fiches de l'instantané d'agence dans la table normalisée. La septième migration (`20261030190000`, GPS structuré des ramassages) a été appliquée en production le 2027-01-01 avec validation explicite de l'exploitant : les 25 fichiers de `supabase/migrations/` sont intégralement en base (colonnes `location_*` vérifiées, surcharges 9 et 14 paramètres de `create_my_pickup_request` présentes). La huitième migration (`20261030200000`, ramassage avec vêtements déclarés) est **appliquée en production** (version `20270101124938`), vérifiée le 2027-01-01.

```bash
# Exemple avec Supabase CLI sur un projet staging lié :
supabase db push --dry-run
supabase db push
```

## 2. Prérequis applicatifs et identifiant public

1. Vérifier que les variables `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` (ou `VITE_SUPABASE_PUBLISHABLE_KEY`) pointent vers l'environnement staging. Ne jamais exposer `service_role` côté navigateur.
2. Pour chaque agence active, définir son identifiant public (`shops.public_slug`, ex. `harmonie-cocody`) depuis l'ERP : **Clients → Demandes de liaison → Lien d'invitation & QR code comptoir → Configurer**.
3. Télécharger l'affiche PNG (`qr-<slug>.png`) générée localement dans le navigateur et vérifier que son lien mène vers `/client/inscription?pressing=<slug>`.
4. Pour un client précis, générer son lien unique depuis sa carte (**Clients → Lien unique**) : le copier ou l'envoyer sur WhatsApp au numéro de la fiche. Le client ouvre le lien dans son navigateur, crée son compte si nécessaire, et son espace est automatiquement rattaché à sa fiche (72 h, usage unique, révocable depuis la même fenêtre). Ne jamais afficher ce lien publiquement : il est nominatif.
5. Vérifier que `public.customer_link_requests` est bien présent dans la publication `supabase_realtime` si la mise à jour temps réel est souhaitée.

## 3. Contrôles techniques automatisés

| Commande | Prérequis | Rôle |
| --- | --- | --- |
| `npm run gen:supabase-types` | Local | Régénère `src/lib/database.types.ts` depuis les migrations |
| `npm run test:phase0` | Local (PGlite) | Valide schéma, RLS, isolation multi-tenant, E.164 exact, notifications `in_app`, miroir CRM depuis l'instantané, périmètre agence des gérants, pont POS/catalogue et demandes de ramassage en ligne (204 contrôles, dont liens uniques, limite de 2 pressings et GPS structuré des ramassages) |
| `npm run test:unit` | Local (Vitest) | Valide helpers, normalisation E.164, slug, URL d'invitation et libellés |
| `npm run lint` | Local (`tsc --noEmit`) | Contrôle TypeScript strict |
| `npm run build` | Local (Vite) | Build de production |
| `npm run test:supabase-rest` | Projet Supabase staging + variables `.env` | Vérifie la connectivité REST réelle |
| `npm run test:e2e` | Navigateurs Playwright installés | Exécute `tests/e2e/smoke.spec.ts` et `tests/e2e/customer-link-requests.spec.ts` |

## 4. Procédure de validation manuelle (staging)

1. **Parcours QR client** : scanner ou ouvrir `/client/inscription?pressing=<slug>`, créer un compte client avec un numéro ivoirien connu du CRM (fiche créée dans l'ERP POS : elle doit apparaître dans `public.customers` avec son `phone_e164` normalisé après la sauvegarde de la section Clients), puis confirmer qu'aucune liaison active ni commande n'apparaît avant validation humaine.
2. **Demande explicite & idempotence** : soumettre une demande dans `/client`, cliquer deux fois rapidement ; vérifier qu'une seule ligne `pending` existe dans `customer_link_requests`.
3. **Isolation multi-agences & rôles** :
   - Propriétaire (`organization_owner`) : voit les demandes de toutes les agences de son organisation et peut configurer le `public_slug`.
   - Gérant (`shop_manager`) : voit et traite uniquement les demandes de son agence affectée.
   - Caissier (`cashier`) / atelier / livreur : accès refusé côté interface **et** côté RPC SQL.
   - Client d'une autre organisation / même client essayant d'approuver sa propre demande : refusé par le serveur.
4. **Validation téléphonique stricte** : vérifier que l'approbation est bloquée si le téléphone CRM est absent, différent en E.164, ou si la confirmation humaine (`in_person` / `phone_call` + case cochée) manque.
5. **Refus & historique** : refuser une demande avec un motif structuré ; vérifier qu'elle reste visible dans l'historique (jamais supprimée), que la notification `in_app` est reçue dans `/client`, et qu'une nouvelle demande peut être soumise ensuite.
6. **Notifications & lecture** : ouvrir **Mes notifications** côté client, cliquer sur *Marquer comme lue* puis *Tout marquer comme lu* ; contrôler que le compteur de non-lues passe à 0 et persiste après rechargement.
7. **Multi-pressings** : vérifier qu'un même compte client peut détenir une liaison active vers le pressing A et une demande indépendante vers le pressing B sans mélange de commandes.

## 5. Limite connue : canaux externes (Push / E-mail / WhatsApp)

Le dépôt ne contient pas de worker externe configuré pour envoyer des notifications **Web Push**, **e-mail** ou **WhatsApp**. Les notifications transactionnelles confirmées fonctionnent donc sur le canal **`in_app`**. Toute extension vers un fournisseur externe nécessite un worker serveur (ex. Supabase Edge Function) consommant les lignes `pending` de `public.notification_deliveries`, avec secrets configurés côté serveur uniquement.

## Alertes push du pressing (demandes de ramassage)

Statut (2027-01-01) :
- migration `20261102100000_pickup_push_notifications` **appliquée** en production ;
- fonction `pickup-push` **déployée** (ACTIVE, `verify_jwt` désactivé : appel par secret partagé) ;
- secrets Supabase (`PICKUP_PUSH_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
  `VAPID_SUBJECT`) et Vault (`pickup_push_url`, `pickup_push_secret`) **créés** ;
- **reste à faire** : `VITE_VAPID_PUBLIC_KEY` dans Vercel (puis redéploiement),
  ce qui affiche le bouton d'activation côté personnel ; remplacer `VAPID_SUBJECT`
  par une adresse de contact réelle.

1. **Clés VAPID** : générer une paire (`npx web-push generate-vapid-keys`).
   La clé publique va dans `VITE_VAPID_PUBLIC_KEY` (build Vercel). La clé privée
   ne quitte jamais les secrets Supabase.
2. **Secrets de la fonction** (Supabase > Edge Functions > Secrets) :
   `PICKUP_PUSH_SECRET` (chaîne aléatoire), `VAPID_PUBLIC_KEY`,
   `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (ex. `mailto:contact@…`).
3. **Déployer** la fonction `supabase/functions/pickup-push`.
4. **Appliquer** la migration `20261102100000_pickup_push_notifications.sql`,
   puis créer dans Vault les secrets `pickup_push_url`
   (`https://<projet>.supabase.co/functions/v1/pickup-push`) et
   `pickup_push_secret` (même valeur que `PICKUP_PUSH_SECRET`).

Tant que les secrets Vault n'existent pas, le trigger ne fait rien : une
demande de ramassage s'enregistre normalement, sans alerte push.

Côté personnel : chaque gérant ou propriétaire clique une fois sur
« Recevoir les alertes, même appli fermée » dans la bannière. Sur iPhone, ce
n'est possible que si l'application est installée sur l'écran d'accueil.
Le texte du push est volontairement générique : aucun nom de client n'apparaît
sur l'écran verrouillé.
