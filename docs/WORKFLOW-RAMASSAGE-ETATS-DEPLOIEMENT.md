# Ramassage : états, rôles, RPC et procédure de déploiement

Ce document décrit l'état **réel** du dépôt (branche courante, après la chaîne réception → production → restitution).
Les éléments marqués « non appliqué » existent dans le dépôt mais pas encore en production
(projet `waalxvtncxcpbyozhhhp`). Audit détaillé : `docs/WORKFLOW-RAMASSAGE-AUDIT.md`.

## 1. États de la demande de ramassage (`pickup_requests.status`)

```mermaid
stateDiagram-v2
  [*] --> pending: demande client
  pending --> needs_info: information demandée (note obligatoire)
  needs_info --> pending: client répond (non implémenté)
  pending --> confirmed: accept_pickup_request (mission créée)
  needs_info --> confirmed: accept_pickup_request (mission créée)
  pending --> rejected: refus motivé
  needs_info --> rejected: refus motivé
  pending --> cancelled
  confirmed --> converted: create_order_from_pickup_intake (commande + ticket officiel)
  rejected --> [*]
  cancelled --> [*]
  converted --> [*]
```

- `confirmed` ne peut pas être posé par `review_pickup_request` : seule `accept_pickup_request`
  le fait, dans la même transaction que la création de la mission, l'événement d'audit et la notification.
- Une demande `confirmed` ou `rejected` ne peut pas être acceptée à nouveau (refus `23514`).

## 2. États de la mission (`logistics_tasks.status`, type `pickup`)

```mermaid
stateDiagram-v2
  [*] --> scheduled: accept_pickup_request / création locale
  scheduled --> scheduled: assign_pickup_task (coursier choisi)
  scheduled --> en_route: courier_start_pickup
  en_route --> en_route: courier_mark_pickup_arrived (arrived_at, statut inchangé)
  en_route --> completed: courier_complete_pickup (sacs collectés)
  scheduled --> failed: courier_fail_pickup (motif)
  en_route --> failed: courier_fail_pickup (motif)
  scheduled --> cancelled: cancel_pickup_task (motif)
  failed --> cancelled: cancel_pickup_task (motif)
  failed --> scheduled: reschedule_pickup_task
  cancelled --> scheduled: reschedule_pickup_task
  completed --> [*]
```

- Collecte et réception au pressing sont distinctes : `completed` signifie « linge collecté chez le
  client ». La remise physique au pressing est modélisée par `pickup_intakes` / `pickup_intake_lines`
  (voir `docs/WORKFLOW-RAMASSAGE-JONCTION.md`).
- Les missions `kind = 'delivery'` créées par `request_order_delivery` suivent le cycle
  `scheduled → en_route → completed | failed`, avec affectation `assign_delivery_task`, départ
  `start_order_delivery`, incident `fail_order_delivery` et remise `complete_order_delivery`.
- `completed` exige `completed_at` (contrainte de table).

## 3. Séquence nominale

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Serveur (RPC)
  participant P as Personnel
  participant K as Coursier
  C->>S: demande de ramassage (pending)
  P->>S: accept_pickup_request (confirmed + mission scheduled + audit + notification)
  P->>S: assign_pickup_task (coursier actif de la boutique)
  K->>S: courier_start_pickup (en_route)
  K->>S: courier_mark_pickup_arrived (arrived_at)
  K->>S: courier_complete_pickup (completed, sacs)
  Note over S: chaque RPC verrouille la ligne, vérifie le rôle, trace audit_log
```

## 4. Matrice des rôles (RPC)

| Action | Propriétaire | Gérant | Caissier | Coursier (assigné) | Atelier | Client |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `accept_pickup_request` / `review_pickup_request` | oui | oui | oui | non | non | non |
| `sync_employee_roster` | oui | oui | non | non | non | non |
| `create_staff_invitation` | oui | oui (sa boutique) | non | non | non | non |
| `accept_staff_invitation` | — | — | — | oui (e-mail exact de l'invitation) | — | — |
| `assign_pickup_task` | oui | oui | oui | non | non | non |
| `courier_start_pickup` / `arrived` / `complete` / `fail` | oui | oui | oui | oui (si assigné) | non | non |
| `reschedule_pickup_task` | oui | oui | oui | non | non | non |
| `cancel_pickup_task` | oui | oui | oui | non | non | non |
| `record_pickup_intake` (remise au pressing) | oui | oui | oui | non | oui | non |
| `record_pickup_intake_lines` (contrôle article par article) | oui | oui | oui | non | oui | non |
| `create_order_from_pickup_intake` (commande + ticket) | oui | oui | oui | non | non | non |
| `approve_pickup_quote` (devis corrigé) | — | — | — | — | — | oui (client lié) |
| `configure_catalog_operations` (circuit par prestation) | oui | oui | non | non | non | non |
| `complete_order_line_operation` (production + contrôle qualité) | oui | oui | oui | non | oui | non |
| `choose_counter_pickup` / `request_order_delivery` | — | — | — | — | — | oui (client lié, commande prête) |
| `assign_delivery_task` / `start_order_delivery` / `fail_order_delivery` | oui | oui | oui | oui (si assigné) | non | non |
| `complete_order_delivery` (preuve + solde) | oui | oui | oui | oui (si soldée) | non | non |

Toutes les RPC vérifient `auth.uid()` (refus `42501` sans session) et l'isolation par boutique
(`private.has_shop_access`). Un propriétaire d'organisation a accès à toutes les boutiques de son
organisation ; aucune action n'est possible entre organisations.

## 5. Migrations et état

| Migration | Contenu | Production |
|---|---|---|
| `20270101200000_pickup_acceptance_atomic` | acceptation atomique | appliquée (`20270102042301`) |
| `20270102200000_employee_roster_sync` | synchronisation du personnel | appliquée (`20270102045346 staff_roster_sync`) |
| `20270102210000_courier_invitation_accept` | invitations coursier | appliquée (`20270102045359`) |
| `20270102100000_courier_pickup_transitions` | transitions coursier, `arrived_at` | appliquée (`20270102045415`) |
| `20270102300000_pickup_staff_actions` | reprogrammation et annulation | appliquée (`20270102052929`) |
| `20270102400000_pickup_intake` | réception et comptage au pressing (`pickup_intakes`) | appliquée (`20270102052941`) |
| `20270102500000_pickup_intake_article_control` | estimation serveur figée, `pickup_intake_lines`, devis corrigé, création atomique de la commande et du ticket officiel | **appliquée** (`20270102500000_pickup_intake_article_control`) |
| `20270102600000_order_line_operations_and_delivery_request` | circuit configurable par prestation, `order_line_operations`, contrôle qualité par article, notification « Prêt », `delivery_requests`, retrait comptoir / demande de livraison, cycle de livraison avec preuve et encaissement idempotent | **appliquée** (`20270102600000_order_line_operations_and_delivery_request`) |

Les huit migrations du ramassage sont appliquées en production dans l'ordre du tableau,
avant le déploiement des interfaces correspondantes (contrôle article par article,
production par ligne, restitution et livraison). Ordre de déploiement pour toute nouvelle
migration : d'abord la base, ensuite le frontend.

## 6. Procédure de déploiement

Les tests se font en local (PostgreSQL, harnais `supabase/tests/`), puis en production
après validation explicite. Une branche d'aperçu Supabase existe, mais le connecteur ne
permet pas encore d'y exécuter des requêtes.

1. **Validation** : accord explicite de l'exploitant pour chaque migration appliquée en production.
2. **Tests locaux** : exécuter les harnais concernés. Tous doivent passer.
   - `supabase/tests/staff_sync/pgtest_roster.py`, `pgtest_invite.py`
   - `supabase/tests/pickup_acceptance/run_local.py`, `run_courier_local.py`
   - `supabase/tests/pickup_staff_actions/pgtest_pickup_staff.py`
   - `supabase/tests/pickup_intake/pgtest_pickup_intake.py`
   - `npm run test:pickup-intake` (PGlite, 36 migrations réelles, 181 assertions)
   - `npm run lint` et `npm run build`
   - `npm run test:unit` (hors 4 échecs préexistants de `subscriptionCard.test.ts`)
3. **Sauvegarde** : vérifier la sauvegarde du projet avant toute migration.
4. **Application** d'une migration à la fois, dans l'ordre du tableau §5, avec vérification
   immédiate : registre `supabase_migrations.schema_migrations`, présence des fonctions,
   privilèges (`anon` ne doit pas pouvoir exécuter), et compte des lignes des tables touchées.
5. **Fusion du frontend** seulement après les migrations correspondantes, et après un test de bout
   en bout sur une boutique de test (gérant et coursier).
6. **Retour arrière** : les migrations ajoutent des colonnes, des fonctions et des index ; aucune ne
   supprime de données. Un retour arrière consiste à retirer la fonction ou l'index concerné, après
   accord. Le frontend peut être retiré de la production sans toucher à la base.

État vérifié sur `waalxvtncxcpbyozhhhp` : 36 migrations au registre, 4 tables ajoutées
(`pickup_intake_lines`, `order_ticket_documents`, `order_line_operations`,
`delivery_requests`), 11 RPC publiques, triggers, RLS forcée, privilèges `authenticated`
et publication `supabase_realtime` en place.

## 7. Limites connues

- Une branche d'aperçu Supabase a été créée pour les tests, mais le connecteur ne permet pas
  encore d'y exécuter des requêtes ; les tests de bout en bout avec comptes réels restent à
  réaliser sur une boutique de test en production.
- Interfaces par rôle : l'accueil et les écrans proposés suivent le rôle du compte
  (coursier → tournée seule, gérant → pilotage, caisse, atelier) ; le propriétaire garde
  tous les écrans et peut jouer un rôle absent depuis « Jouer le rôle de » dans la barre
  latérale. Voir `docs/INTERFACES-ROLES.md`.
- Invitations coursier : l'envoi de l'e-mail n'est pas décidé (fonction Edge ou copie manuelle du lien).
- Remise physique au pressing : **implémentée en base et testée localement** (`pickup_intakes`, `pickup_intake_lines`, `record_pickup_intake`, `record_pickup_intake_lines`). Interface : `PickupIntakeModal` ouvert depuis `LogisticsTaskCard` sur les collectes serveur uniquement : comptage des sacs puis comparaison « Déclaration du client » / « Contrôle du pressing » article par article, avec correction de quantité, changement de traitement, ajout d'un article et notes d'écart. La réception est relue au chargement (`fetchPickupIntakeDetailRemote`) ; les données saisies sont conservées en cas d'erreur. La commande définitive et le ticket officiel sont créés par `create_order_from_pickup_intake` (migration `20270102500000`, appliquée en production) ; le bouton local « Compter & créer la commande » ne reste actif que pour les missions locales.
- Transition `confirmed → converted` côté serveur : implémentée dans `20270102500000` (appliquée en production). Voir `docs/WORKFLOW-RAMASSAGE-JONCTION.md`.
- Retour du client sur une demande `needs_info` : non implémenté.
- Temps réel : les publications `supabase_realtime` incluent désormais `order_line_operations` et `delivery_requests`, et vérifiées contre la base réelle.
- Production par article / livraison : implémentées en base et testées en PGlite (`20270102600000`, appliquée en production) et branchées dans l'interface (`WorkshopLineOperationsPanel`, `OrderFulfillmentPanel`, actions tournées). Voir `docs/WORKFLOW-RAMASSAGE-PRODUCTION-LIVRAISON.md`.
