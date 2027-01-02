# Ramassage : états, rôles, RPC et procédure de déploiement

Ce document décrit l'état **réel** du dépôt (branche `arena/3df364bf-googlepress`).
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
  confirmed --> converted: commande créée (schéma prévu, transition serveur non implémentée)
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
  client ». La remise physique au pressing (comptage, anomalies) n'est pas encore modélisée.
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

Ordre de déploiement pour toute nouvelle migration : d'abord la base, ensuite le frontend.
Les cinq migrations du ramassage sont désormais appliquées en production ; le frontend
coursier peut être fusionné après le test de bout en bout (§6, étape 5).

## 6. Procédure de déploiement

Pas de projet de préproduction disponible à ce jour : les tests se font en local
(PostgreSQL, harnais `supabase/tests/`), puis en production après validation explicite.

1. **Validation** : accord explicite de l'exploitant pour chaque migration appliquée en production.
2. **Tests locaux** : exécuter les harnais concernés. Tous doivent passer.
   - `supabase/tests/staff_sync/pgtest_roster.py`, `pgtest_invite.py`
   - `supabase/tests/pickup_acceptance/run_local.py`, `run_courier_local.py`
   - `supabase/tests/pickup_staff_actions/pgtest_pickup_staff.py`
   - `supabase/tests/pickup_intake/pgtest_pickup_intake.py`
3. **Sauvegarde** : vérifier la sauvegarde du projet avant toute migration.
4. **Application** d'une migration à la fois, dans l'ordre du tableau §5, avec vérification
   immédiate : registre `supabase_migrations.schema_migrations`, présence des fonctions,
   privilèges (`anon` ne doit pas pouvoir exécuter), et compte des lignes des tables touchées.
5. **Fusion du frontend** seulement après les migrations correspondantes, et après un test de bout
   en bout sur une boutique de test (gérant et coursier).
6. **Retour arrière** : les migrations ajoutent des colonnes, des fonctions et des index ; aucune ne
   supprime de données. Un retour arrière consiste à retirer la fonction ou l'index concerné, après
   accord. Le frontend peut être retiré de la production sans toucher à la base.

## 7. Limites connues

- Pas de projet de préproduction : les tests de bout en bout avec comptes réels ne sont pas réalisés.
- Invitations coursier : l'envoi de l'e-mail n'est pas décidé (fonction Edge ou copie manuelle du lien).
- Remise physique au pressing : **implémentée en base et testée localement** (`pickup_intakes`, `record_pickup_intake`, 9 cas). Interface : bouton « Réceptionner au pressing » sur les collectes serveur uniquement (`LogisticsTaskCard`). La réception est relue au chargement (`fetchPickupIntakeRemote`) ; si la lecture échoue, le bouton reste disponible et le serveur refuse un comptage incohérent. La migration `20270102400000` est appliquée en production : la relecture fonctionne. La commande n'est pas créée à partir de la réception ; le bouton « Compter & créer la commande » existant reste local.
- Transition `confirmed → converted` côté serveur : non implémentée.
- Retour du client sur une demande `needs_info` : non implémenté.
- Temps réel : l'abonnement est écrit mais non vérifié contre la base réelle.
