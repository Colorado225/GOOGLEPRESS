# Jonction ramassage → réception article par article → commande et ticket officiel

Cette note décrit l'implémentation de la jonction recommandée dans
`docs/WORKFLOW-RAMASSAGE-AUDIT.md` (étapes 1, 2, 4 et 5 de l'algorithme cible).
Elle s'appuie sur les migrations déjà appliquées (`20270101200000` à
`20270102400000`) sans les réécrire.

## Migration appliquée

`supabase/migrations/20270102500000_pickup_intake_article_control.sql`
— **appliquée en production** sur `waalxvtncxcpbyozhhhp` (registre
`supabase_migrations.schema_migrations`, 35 migrations au total) avant le
déploiement du frontend qui appelle les nouvelles RPC.

### Objets ajoutés

| Objet | Rôle |
|---|---|
| `pickup_requests.declared_estimate` | Estimation serveur figée à la déclaration (`known_total_xof`, `has_to_weigh`, lignes avec `price_certain`). Un poste au kilo est marqué « à peser au pressing », jamais chiffré artificiellement. |
| `pickup_requests.converted_order_id` | Lien vers la commande définitive. |
| `pickup_intakes.status` | `received` → `verifying`/`verified` ou `quote_pending` → `converted` ; `cancelled` si le client refuse le devis corrigé. |
| `pickup_intakes.order_id` | **Contrainte unique** : une seule commande par réception. |
| `pickup_intake_lines` | Détail article par article : déclaration vs réalité, quantité reçue (décimale au kilo), prix catalogue, type d'écart (`none`, `quantity_diff`, `item_missing`, `item_added`, `treatment_changed`), note. |
| `order_ticket_documents` | Document de ticket officiel émis, consultable en lecture seule par le client lié (RLS) et le personnel de la boutique. |

### Fonctions serveur (transactionnelles, verrouillées, RLS)

1. `record_pickup_intake_lines(p_intake_id, p_lines)` — personnel de la boutique
   (propriétaire, gérant, caissier, atelier). Exige **une ligne pour chaque
   article déclaré**, même avec quantité reçue `0` (article manquant signalé).
   Recalcule tous les prix depuis `service_catalog_items` : aucun prix du
   navigateur n'est accepté. Décide si un devis corrigé est nécessaire (écart,
   kilo ou variation de tarif).
2. `approve_pickup_quote(p_intake_id, p_accept)` — client lié à la demande.
   Accepte (`verified`) ou refuse (`cancelled`) le devis corrigé.
3. `create_order_from_pickup_intake(p_intake_id)` — propriétaire, gérant,
   caissier. Verrouille la réception, refuse tout état non `verified`, relit
   les lignes validées, appelle `private.create_order_internal` (moteur de prix
   existant, clé d'idempotence dérivée de la réception), relie demande,
   mission et réception, passe la demande à `converted`, émet le document de
   ticket et enfile la notification « Votre reçu est disponible » dans
   `notification_outbox`. Un second appel renvoie la même commande.

## Interface branchée

- `OnlinePickupRequestsPanel` : affiche l'estimation serveur figée et les postes
  « à peser » ; **ne envoie plus de reçu texte à l'acceptation**. Le bouton
  « Demander une précision » est disponible pour le statut `needs_info`.
- `LogisticsTaskCard` → `PickupIntakeModal` : comptage des sacs puis écran à
  deux colonnes « Déclaration du client » / « Contrôle du pressing », avec
  correction de quantité, changement de traitement, ajout d'un article réellement
  remis et note d'écart. Les données saisies sont conservées en cas d'erreur.
  Le bouton local « Compter & créer la commande » ne reste actif que pour les
  missions locales (identifiant non UUID).
- `PickupQuoteAndReceiptPanel` (espace client) : présentation du devis corrigé
  avec Acceptation / Refus, puis liste des reçus officiels avec téléchargement
  PDF. Le PDF réutilise `ReceiptTicket` et `generateTicketPDF` via
  `remoteOrderToTicketOrder` : aucun second modèle de reçu.

## Garanties vérifiées par les tests

`npm run test:pickup-intake` applique **les 35 migrations réelles** dans PGlite
(avec les minima `auth`/`vault` simulés) et vérifie 75 assertions, dont :

- une demande de 3 vêtements ne peut pas être convertie avec 2 vêtements sans
  signaler explicitement l'écart (`item_missing`) ;
- une réception ne produit jamais deux commandes ni deux tickets (double appel) ;
- les prix sont recalculés depuis le catalogue, même si le navigateur en envoie
  de faux ;
- un écart bloque la création jusqu'à l'acceptation du devis par le client ;
- une commande au kilo est chiffrée depuis le poids réel relevé au comptoir ;
- les rôles et l'isolation par boutique sont respectés (RLS + RPC : coursier,
  client, autre boutique).

`npm run test:unit` couvre en plus les helpers de comparaison et l'adaptateur de
ticket (`tests/unit/pickupIntake.test.ts`).

## Reste ouvert (hors périmètre de cette jonction)

- Suivi de production par ligne (`order_line_operations`) et statut global
  dérivé des lignes (étape 6).
- Demande de livraison depuis l'espace client une fois la commande « Prête »
  (étape 7).
- Retour du client sur une demande `needs_info` (réponse en ligne).
- Test de bout en bout avec de vrais comptes client / gérant / coursier en
  production (aucun projet de préproduction disponible).
