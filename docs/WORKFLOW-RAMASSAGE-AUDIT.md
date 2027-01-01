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
| `employees` | Fiche employé (`organization_id`, `shop_id`, `status`). | **Aucun `user_id`.** Un coursier ne peut pas être lié à son compte : `/tournée` ne peut donc pas être restreint à ses missions. |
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
  des demandes (réception du pressing). Affiche le reçu et la commande liée.
- `src/components/customer/CustomerPickupPanel.tsx` : formulaire client.
- `src/lib/pickupRequestTotals.ts`, `src/lib/pickupReceipt.ts` : calculs d'affichage.
- `src/lib/deliveryRoute.ts`, `src/lib/deliveryProof.ts`, `src/lib/courierTour.ts` :
  tournée et preuve côté coursier.
- `src/components/courier/CourierPage.tsx` : écran coursier (identité non
  vérifiée côté serveur, voir §2 `employees`).

## 5. Conséquences pour la suite

1. **Phase 2 en priorité** : `review_pickup_request` doit être remplacé par une
   RPC `accept_pickup_request` qui crée la mission dans la même transaction.
   Aucun autre changement de statut ne doit se faire en dehors de cette RPC.
2. **Phase 3 bloquante** : ajouter `employees.user_id` (nullable, unique par
   organisation) avant de restreindre `/tournée`.
3. Phase 4 : ajouter les états de mission et la table `pickup_intakes`.
4. Le guide de déploiement doit être corrigé (§1) avant toute nouvelle migration.

## 6. Limites de cet audit

- Le détail des tables `order_line_operations`, `notification_deliveries` et
  des politiques RLS de `logistics_tasks` n'a pas été relu en entier.
- Aucun test bout en bout n'a été exécuté ; les parcours décrits sont ceux du code.
- Aucune migration n'a été écrite ni appliquée.
