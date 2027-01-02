# Audit phase 0 — chaîne ramassage → réception → devis → commande → restitution

Date de l'audit : 2027-01-01. Base : `main` à `8d3a99b`. Audit en lecture seule :
aucune migration appliquée, aucune donnée modifiée.

## 1. Migrations : état réel

Comparaison entre `supabase_migrations.schema_migrations` (production, projet
`waalxvtncxcpbyozhhhp`) et `supabase/migrations/` du dépôt.

- Production : 28 migrations enregistrées, dernière `pickup_push_notifications`
  (20270101191913), jusqu'à `pickup_declaration_photos`, `pickup_with_garments`,
  `pickup_location_gps`, `customer_link_*`, `customer_services_and_pos_bridge`.
- Le guide `docs/CLIENT-LINK-DEPLOYMENT.md` indique que `pickup_with_garments`
  (`20261030200000`) n'est **pas** appliquée. **L'historique de production dit
  qu'elle l'est** (`20270101124938 pickup_with_garments`). Le guide est à corriger.
- Les versions de production ne sont pas celles du dépôt (horodatage de
  l'application, pas de création). Le nom suffit à réconcilier, mais une
  nouvelle migration doit être écrite avec un horodatage postérieur à
  `20270101191913`.
- Migrations présentes en production sans fichier du même nom dans le dépôt
  (à vérifier avant toute nouvelle migration) : `customer_link_agency_scope`,
  `customer_link_snapshot_crm_sync`.

## 2. Tables existantes

| Table | Rôle actuel | Écarts avec le cahier des charges |
|---|---|---|
| `pickup_requests` | Demande client. Statuts `pending`, `confirmed`, `converted`, `cancelled`, `rejected`. Colonnes GPS, `declared_items` (jsonb), `declared_order_id`, `converted_task_id`. | Pas de statut `needs_info` ni de créneau proposé. `converted_task_id` existe mais n'est jamais renseigné par la validation. |
| `logistics_tasks` | Missions `pickup`/`delivery`. Statuts `scheduled`, `en_route`, `completed`, `failed`, `cancelled`. `collected_bags`, `collected_amount_xof`, `issue_reason`. | Pas d'état « arrivé », « collecté » ni « remis au pressing ». La collecte et la réception physique sont confondues. |
| `employees` | Fiche employé (`organization_id`, `shop_id`, `status`). | Pas de `user_id`, mais le lien compte ↔ employé existe dans `memberships.employee_id` (rôle `courier`). La RLS de `logistics_tasks` (`is_assigned_employee`) restreint déjà le coursier à ses missions. **Correction de la version précédente de cet audit.** La clé composite `(organization_id, shop_id, assigned_employee_id)` empêche d'assigner une mission à un employé d'une autre boutique. |
| `orders`, `order_events` | Commande, événements de statut. | Pas de lignes de production par vêtement (à auditer en phase 7). |
| `notification_outbox` | File d'envoi avec `event_key`, `aggregate_type/id`, `recipient_user_id`, canaux demandés. | Bon socle pour l'idempotence. Pas de table `notification_deliveries` côté production à confirmer. |
| `pickup_intakes`, `service_quotes`, `order_line_operations`, `delivery_requests` | **N'existent pas.** | À créer. |

## 3. RPC et signatures réelles

- `public.create_my_pickup_declaration` : création client sans prix (production).
- `public.review_pickup_request(p_request_id uuid, p_target_status text, p_staff_notes text)` :
  décision `confirmed` / `rejected` / `cancelled`, réservée à `organization_owner`,
  `shop_manager`, `cashier`. **Ne crée aucune mission de ramassage.**
  Une demande peut donc être « confirmée » sans tournée : écart majeur avec le
  principe 4 du cahier des charges.
- `public.create_my_pickup_with_order` : ancienne voie (commande + demande),
  remplacée côté frontend par `create_my_pickup_declaration`.
- `public.mark_order_delivered(p_order_id uuid)` : existe ; à étendre avec preuve
  et solde (phase 9).
- `public.transition_order_status`, `public.record_order_payment`,
  `private.create_order_internal` : moteur de commande existant, à réutiliser.

## 4. Frontend

- `src/components/logistics/OnlinePickupRequestsPanel.tsx` : boîte de réception
  des demandes. **Confirmer appelle `review_pickup_request` puis
  `createPickupTask` (magasin local, `genId('log')`)**. La mission de
  ramassage n'est donc **pas écrite dans `logistics_tasks`** : elle vit dans le
  magasin local (snapshot de l'espace de travail). Le serveur ne lit
  `logistics_tasks` que pour le suivi des commandes (`supabaseOrders.ts`).
  C'est la double source de vérité interdite par le cahier des charges, et le
  vrai point bloquant de la phase 2.
- `src/components/customer/CustomerPickupPanel.tsx` : formulaire client.
- `src/lib/pickupRequestTotals.ts`, `src/lib/pickupReceipt.ts` : calculs d'affichage.
- `src/lib/deliveryRoute.ts`, `src/lib/deliveryProof.ts`, `src/lib/courierTour.ts` :
  tournée et preuve côté coursier.
- `src/components/courier/CourierPage.tsx` : écran coursier (identité non
  vérifiée côté serveur, voir §2 `employees`).

## 5. Conséquences pour la suite

1. **Décision d'architecture requise avant la phase 2** : la mission de
   ramassage doit-elle être créée dans `logistics_tasks` (serveur, source de
   vérité) et le magasin local ne garder qu'un miroir ? Une RPC
   `accept_pickup_request` qui crée la ligne serveur ne peut pas être branchée
   tant que le pressing crée sa mission en local : il y aurait deux missions.
   Cette décision touche le coursier (`/tournée`, qui lit le magasin local) et
   la synchronisation des snapshots.
2. **Phase 3 : largement déjà en place** (lien `memberships.employee_id`, RLS,
   FK composite). Reste à décider si un employé sans compte peut recevoir une
   mission (aujourd'hui oui) et à tester `/tournée` sur un compte coursier.
3. Dans `review_pickup_request`, `confirmed` n'est pas contrôlé côté serveur :
   n'importe quel appelant de la RPC peut confirmer sans mission. À corriger
   avec la phase 2.
3. Phase 4 : ajouter les états de mission et la table `pickup_intakes`.
4. Le guide de déploiement doit être corrigé (§1) avant toute nouvelle migration.

## 6. Limites de cet audit

- Le détail des tables `order_line_operations`, `notification_deliveries` et
  des politiques RLS de `logistics_tasks` n'a pas été relu en entier.
- Aucun test bout en bout n'a été exécuté ; les parcours décrits sont ceux du code.
- Aucune migration n'a été écrite ni appliquée.

## 7. Phase 2 — état de la mise en œuvre (branche `arena/ed90111c-googlepress`)

- Migration `supabase/migrations/20270101200000_pickup_acceptance_atomic.sql` :
  **non appliquée en production**. Contenu : statut `needs_info` ;
  `accept_pickup_request(p_request_id, p_staff_notes)` qui verrouille la demande,
  contrôle la fiche client, la date et la capacité (8 missions par boutique/date/créneau,
  sérialisée par verrou consultatif), crée la mission `logistics_tasks`, confirme la demande,
  relie les deux et trace l'action ; `review_pickup_request` refuse désormais `confirmed`.
- Testé sur PostgreSQL local (`supabase/tests/pickup_acceptance/`) : 16 cas. Un défaut
  a été trouvé et corrigé pendant les tests (demande d'information non acceptable).
- Écran pressing : « Confirmer » appelle `acceptShopPickupRequest`, puis reprend la mission
  dans le magasin local **avec le même identifiant serveur**.

### Reste ouvert

- Les transitions du coursier (`en_route`, `arrivé`, `collecté`) restent dans le magasin local :
  la ligne serveur reste `scheduled` tant que la synchronisation n'existe pas (phases 3-4).
- Aucune vérification de zone : il n'existe pas de référentiel de zones validé.
- « Proposer un autre créneau » n'est pas implémenté ; le statut `needs_info` n'a pas encore de bouton.
- Le client local créé en cas de correspondance absente reste un doublon du client serveur
  (comportement antérieur, non modifié).

## 8. Phases 3-4 — transitions du coursier (branche `arena/3df364bf-googlepress`)

- Migration `supabase/migrations/20270102100000_courier_pickup_transitions.sql` : **non appliquée**.
  Ajoute `logistics_tasks.arrived_at` et les RPC `assign_pickup_task`, `courier_start_pickup`,
  `courier_mark_pickup_arrived`, `courier_complete_pickup`, `courier_fail_pickup`.
  Chaque RPC verrouille la mission, vérifie l'autorisation (personnel de la boutique, ou coursier
  assigné via `memberships.employee_id`), contrôle la transition, et trace dans `audit_log`.
- Testé sur PostgreSQL local : `supabase/tests/pickup_acceptance/run_courier_local.py`.
  Tous les cas attendus passent (voir les résultats de la session).

### Blocage constaté : aucun personnel côté serveur

- Production au 2027-01-02 : `employees` = 0 ligne, `memberships` avec rôle `courier` = 0,
  `logistics_tasks` = 0.
- Le frontend n'écrit jamais dans `employees` (le personnel vit dans le magasin local).
- Conséquence : `assign_pickup_task` refuserait tout coursier, et les RPC de départ, de collecte et
  d'incident seraient inutilisables. **Brancher le frontend maintenant casserait les actions
  coursier actuelles.** Le frontend n'a donc pas été modifié.

### Prérequis avant de brancher le frontend

1. Synchronisation du personnel local vers `employees` (identifiants serveur stables, pas seulement
   locaux), avec statut actif/inactif.
2. Création ou invitation des comptes coursiers, liés à leur fiche via `memberships.employee_id`.
3. Ensuite seulement : rendre `startLogisticsTask`, `markLogisticsTaskArrived`, `completePickupTask`,
   `failLogisticsTask` et `assignLogisticsTask` asynchrones pour les missions serveur
   (identifiant uuid), et conserver le magasin local pour les missions créées à la main.

## 9. Prérequis de la section 8 — état (branche `arena/3df364bf-googlepress`)

| Prérequis | État | Preuve |
|---|---|---|
| 1. Synchronisation du personnel (`sync_employee_roster`) | **Appliquée en production** (`20270102045346 staff_roster_sync`). Frontend prêt, non fusionné | `supabase/tests/staff_sync/pgtest_roster.py` (9 cas, PostgreSQL local) |
| 2. Invitation coursier (`create_staff_invitation`, `accept_staff_invitation`) | **Appliquée en production** (`20270102045359 courier_invitation_accept`). Envoi de l'e-mail : non décidé | `supabase/tests/staff_sync/pgtest_invite.py` (14 cas, PostgreSQL local) |
| 3. Transitions coursier (`assign_pickup_task`, `courier_*`) | **Appliquée en production** (`20270102045415 courier_pickup_transitions`) | `supabase/tests/pickup_acceptance/run_courier_local.py` |
| 4. Branchement frontend coursier (RPC asynchrones) | **Fait sur la branche, non fusionné** : lecture serveur (RLS), temps réel, départ/arrivée/collecte/incident/affectation via RPC ; annulation et reprogrammation des ramassages serveur refusées tant qu'elles n'ont pas de RPC | `tests/unit/logisticsServerActions.test.ts`, `tests/unit/supabaseLogisticsActions.test.ts` |

Vérifications en production après application (projet `waalxvtncxcpbyozhhhp`) : 32 migrations
enregistrées ; les 9 fonctions présentes ; aucune exécution par `anon` ; `employees` = 0,
`logistics_tasks` = 0, `invitations` = 0 (aucune donnée écrite).

### Point ouvert : envoi de l'e-mail d'invitation

- Le dépôt ne contient aucun service d'envoi d'e-mails pour les invitations. L'inscription passe par la
  confirmation de Supabase Auth ; aucun fournisseur transactionnel n'est configuré.
- `create_staff_invitation` reçoit seulement l'empreinte du jeton. Le lien complet doit donc être envoyé par
  un canal choisi : fonction Edge avec la clé de service (`auth.admin.inviteUserByEmail` ou e-mail direct),
  ou copie manuelle du lien par le gérant. **Décision requise avant d'inviter un coursier.**

### Reste avant fusion

- Test de bout en bout avec un vrai compte coursier et un vrai compte gérant sur une boutique réelle (non réalisé : aucun compte de test disponible dans l'environnement).
- Migration `20270102300000_pickup_staff_actions` (reprogrammation et annulation par le personnel) : **écrite et testée localement, NON appliquée en production**. Tests : `supabase/tests/pickup_staff_actions/pgtest_pickup_staff.py`. Elle doit être appliquée après `20270102100000` (production) avant de fusionner le frontend.
- Envoi de l'e-mail d'invitation (décision ouverte).

### Ancienne prochaine étape (réalisée sur la branche)

Brancher le frontend coursier (prérequis 4) : rendre `startLogisticsTask`, `markLogisticsTaskArrived`,
`completePickupTask`, `failLogisticsTask` et `assignLogisticsTask` asynchrones pour les missions serveur.
Tant que la production n'a ni personnel ni coursier liés, ce branchement ne change rien pour les utilisateurs
actuels ; il doit néanmoins être fusionné seulement après le premier test de bout en bout sur une boutique réelle.
