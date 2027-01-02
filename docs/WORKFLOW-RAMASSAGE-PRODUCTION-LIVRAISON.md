# Ramassage : production par article → contrôle qualité → « Prêt » → restitution → livraison

Document de référence des étapes 6 et 7 de la chaîne de ramassage. La migration
`supabase/migrations/20270102600000_order_line_operations_and_delivery_request.sql` est
**appliquée en production** sur `waalxvtncxcpbyozhhhp` (registre
`supabase_migrations.schema_migrations`, 36 migrations au total) après validation
locale en PGlite (181 assertions). Les jonctions amont
(déclaration → collecte → réception article par article → devis corrigé → commande et reçu
officiel) sont décrites dans `docs/WORKFLOW-RAMASSAGE-JONCTION.md`.

## 1. Propriété serveur et invariants

- Le circuit de traitement est configurable par prestation du catalogue
  (`service_catalog_items.operations`, RPC `configure_catalog_operations`, propriétaire/gérant).
  Sans configuration explicite, un circuit par défaut est dérivé de la prestation :
  lavage au kilo → `washing, finishing, quality_control` ; nettoyage à sec →
  `dry_cleaning, finishing, quality_control` ; repassage seul →
  `ironing, quality_control` ; lavage + repassage → `washing, ironing, quality_control`.
- `order_line_operations` est initialisé par trigger à la création de chaque commande :
  une ligne par opération requise sur chaque article, dans l'ordre `step_order`.
- `complete_order_line_operation(order_id, line_index, operation)` valide **une seule**
  opération, dans l'ordre, en verrouillant la commande. Elle est idempotente si l'opération
  est déjà `done`, et refuse de sauter une étape (`23514`) ou d'inventer une opération
  absente du circuit (`22023`).
- `private.sync_order_status_from_lines` dérive le statut global de la commande. Le statut
  `ready` et la notification idempotente `order-ready:<order_id>` ne sont émis que lorsque
  **toutes** les opérations de **toutes** les lignes, y compris chaque `quality_control`,
  sont terminées (et l'emplacement de rangement renseigné si la boutique l'exige).
- Dès que `order_line_operations` existe, `transition_order_status` refuse toute transition
  globale (`23514`) : aucun écran ne peut court-circuiter le contrôle qualité par article.
- Le navigateur n'envoie jamais de statut global, de montant ni de confirmation de remise :
  il ne présente un succès qu'après retour de la RPC.

## 2. Choix de restitution après « Prête »

| RPC | Acteur | Effet serveur |
|---|---|---|
| `choose_counter_pickup(order_id)` | client lié, commande `ready` | `fulfillment_method = 'counter_pickup'`, événement `order.counter_pickup_chosen`, notification au pressing |
| `request_order_delivery(order_id, address, address_details, date, time_slot, note)` | client lié, commande `ready` | crée atomiquement `delivery_requests` + `logistics_tasks` (`kind = 'delivery'`, frais de la boutique), met à jour la commande, écrit événement + audit + notification idempotente |

- Une seule demande par commande (`delivery_requests_order_uq`). Un retry réseau renvoie la
  même demande sans créer de seconde mission.
- Une commande non prête ne peut pas être livrée (`23514`).
- Choisir le retrait au comptoir est refusé si une livraison est déjà programmée.

## 3. Cycle de la mission de livraison

```mermaid
stateDiagram-v2
  [*] --> scheduled: request_order_delivery
  scheduled --> scheduled: assign_delivery_task
  scheduled --> en_route: start_order_delivery
  scheduled --> failed: fail_order_delivery
  en_route --> failed: fail_order_delivery
  en_route --> completed: complete_order_delivery
```

- `complete_order_delivery` exige une preuve : nom du réceptionnaire (≥ 2 caractères) et
  code de remise (≥ 4 caractères), enregistrés dans `delivery_requests.proof_*` avec
  `proof_recorded_at`.
- Le solde est encaissé par `record_order_payment` avec une clé d'idempotence dédiée
  `order-delivery:<order_id>` et des métadonnées autorisées, puis la commande passe en
  `delivered` par `mark_order_delivered`. Aucun double encaissement n'est possible sur retry.
- L'encaissement d'un solde positif requiert un rôle comptoir (`organization_owner`,
  `shop_manager`, `cashier`) ; un coursier seul reçoit un refus explicite (`42501`) et la
  remise n'est pas confirmée. Si la commande est déjà soldée, le coursier assigné peut
  confirmer la remise avec preuve.
- Une livraison `en_route` bloque tout retour en production tant qu'elle n'est pas terminée
  ou signalée en échec. Un incident laisse la commande `ready` et n'encaisse rien.

## 4. Interface branchée

- **Atelier** (`WorkshopLineOperationsPanel` dans `RemoteOrderTrackingPanel`) : circuit par
  article, bouton « Valider » pour la prochaine étape, mise en évidence du contrôle qualité,
  transitions globales masquées quand le suivi par ligne est actif.
- **Espace client** (`OrderFulfillmentPanel` dans `CustomerAccountPage`) : bandeau « Vos
  vêtements sont prêts », choix retrait comptoir / demande de livraison, suivi de la demande
  et de la preuve de remise.
- **Tournées** : `useServerPickupTasks` charge désormais les missions `pickup` et `delivery`
  (`listRemoteLogisticsTasks`) ; `assignLogisticsTask`, `startLogisticsTask`,
  `failLogisticsTask` et `completeDeliveryTask` passent par les RPC ci-dessus pour les
  missions serveur, avec référence fournisseur pour les paiements non espèces. La preuve
  serveur est relue et affichée dans `DeliveryProofPanel`.
- **Temps réel** : `order_line_operations` et `delivery_requests` ajoutés à
  `supabase_realtime`.

## 5. Validation locale

`npm run test:pickup-intake` applique les **36 migrations réelles** dans PGlite et exécute
**181 assertions** : circuit configurable et circuits par défaut, ordre des étapes,
impossibilité d'atteindre « Prête » avant le contrôle qualité de toutes les lignes,
notification « Prêt » idempotente, refus de livraison avant « Prête », demande de livraison
et retry idempotent, affectation et départ du coursier, incident puis commande restée prête,
preuve et encaissement unique (y compris sur retry), retrait au comptoir, et isolation RLS/RPC
entre boutiques et entre clients.

`npm run lint`, `npm run build` et `npm run test:unit` passent (hors 4 échecs préexistants
de `tests/unit/subscriptionCard.test.ts`).

## 6. Tests à réaliser avec comptes réels (production)

À exécuter sur une boutique de test avec un vrai compte gérant, un vrai compte coursier et
un vrai compte client, avant d'ouvrir la chaîne à tous les pressings :

1. Déclarer 3 articles, collecter, réceptionner 2 sans écart : la conversion est refusée ;
   enregistrer l'écart, accepter le devis corrigé, vérifier le ticket officiel unique.
2. Double-cliquer sur la conversion et sur la confirmation de livraison (simulation de retry
   réseau) : une seule commande, une seule mission, un seul paiement, une seule notification.
3. Tenter de demander la livraison d'une commande non prête : refus explicite.
4. Valider les opérations de production article par article jusqu'au contrôle qualité :
   « Prête » et notification client n'apparaissent qu'à la dernière validation.
5. Coursier de la boutique A : vérifier qu'il ne voit ni ne modifie aucune mission de la
   boutique B (RLS + RPC).
6. Livraison complète avec gérant/caissier pour l'encaissement et coursier assigné pour le
   départ : preuve enregistrée, solde soldé une fois, commande `delivered`.
