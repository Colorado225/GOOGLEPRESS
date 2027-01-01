# Déploiement et recette — Rattachement client & notifications

Ce guide couvre la mise en service sur un environnement **staging** (puis production après validation explicite) des migrations et parcours issus de `Client.md`.

## 1. Migrations SQL à appliquer (dans cet ordre strict)

Ne modifier aucune migration déjà appliquée (`20261028*`, `20261029*`). Appliquer uniquement les cinq migrations additives suivantes :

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

> **État vérifié en lecture seule le 2027-01-01** sur le projet Supabase `GOOGLEPRESS` : les migrations `20261030*` n'y sont **pas encore appliquées** (historique arrêté à `20261029210000`), aucune agence n'a de `public_slug` configuré et la table `public.customers` est vide (les clients réels vivent dans l'instantané d'agence, donc couverts par le rattrapage de la migration 3). Aucune migration n'a été déployée en production dans le cadre de cette implémentation : l'application reste conditionnée à une autorisation explicite.

```bash
# Exemple avec Supabase CLI sur un projet staging lié :
supabase db push --dry-run
supabase db push
```

## 2. Prérequis applicatifs et identifiant public

1. Vérifier que les variables `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` (ou `VITE_SUPABASE_PUBLISHABLE_KEY`) pointent vers l'environnement staging. Ne jamais exposer `service_role` côté navigateur.
2. Pour chaque agence active, définir son identifiant public (`shops.public_slug`, ex. `harmonie-cocody`) depuis l'ERP : **Clients → Demandes de liaison → Lien d'invitation & QR code comptoir → Configurer**.
3. Télécharger l'affiche PNG (`qr-<slug>.png`) générée localement dans le navigateur et vérifier que son lien mène vers `/client/inscription?pressing=<slug>`.
4. Vérifier que `public.customer_link_requests` est bien présent dans la publication `supabase_realtime` si la mise à jour temps réel est souhaitée.

## 3. Contrôles techniques automatisés

| Commande | Prérequis | Rôle |
| --- | --- | --- |
| `npm run gen:supabase-types` | Local | Régénère `src/lib/database.types.ts` depuis les migrations |
| `npm run test:phase0` | Local (PGlite) | Valide schéma, RLS, isolation multi-tenant, E.164 exact, notifications `in_app`, miroir CRM depuis l'instantané, périmètre agence des gérants, pont POS/catalogue et demandes de ramassage en ligne (169 contrôles) |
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
