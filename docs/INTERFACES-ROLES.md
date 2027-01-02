# Interfaces par rôle : coursier, gérant, caisse, atelier et propriétaire

L'application du personnel adapte l'accueil et les écrans proposés au(x)
rôle(s) actif(s) du compte connecté (`src/lib/roleAccess.ts`). C'est une
frontière d'interface : la RLS et les RPC PostgreSQL restent l'autorité pour
chaque donnée et chaque action. Un écran masqué n'accorde ni ne retire
aucun droit serveur.

## Matrice des écrans

| Écran | Propriétaire | Gérant | Caisse | Atelier | Coursier |
|---|---|---|---|---|---|
| Accueil (pilotage) | ✔ | ✔ | — | — | — |
| Nouvelle commande (caisse) | ✔ | — | ✔ | — | — |
| Atelier (production, rangement, tournées, remises) | ✔ | ✔ | ✔ | ✔ | — |
| Livraisons (« Ma tournée ») | ✔ | — | — | — | ✔ |
| Commandes | ✔ | ✔ | ✔ | ✔ | — |
| Clients | ✔ | ✔ | ✔ | — | — |
| Messagerie | ✔ | ✔ | ✔ | ✔ | ✔ |
| Équipe | ✔ | ✔ | — | — | — |
| Stock | ✔ | ✔ | — | — | — |
| Dépenses | ✔ | ✔ | — | — | — |
| Rapports | ✔ | ✔ | — | — | — |
| Réglages | ✔ | ✔ | — | — | — |

Écran d'arrivée après connexion : tableau de bord pour le propriétaire et
le gérant, caisse pour la caisse, atelier pour l'atelier, tournée pour le
coursier. Un lien profond vers un écran hors rôle est remplacé par cet
écran d'accueil (sans entrée supplémentaire dans l'historique), et les
barres de navigation (latérale et mobile) ne proposent que les écrans
autorisés. Un compte cumulant plusieurs rôles voit l'union de ses écrans.
La démonstration locale explicite reste entièrement ouverte.

## Le propriétaire joue tous les rôles

Un compte `organization_owner` garde l'accès à **tous** les écrans, même si
le pressing n'embauche aucun employé. En bas de la barre latérale, le
sélecteur **« Jouer le rôle de »** lui permet de travailler dans la vue d'un
rôle absent — Gérant, Caisse / réception, Atelier ou Coursier — sans perdre
ses droits réels de propriétaire côté serveur. Le choix est mémorisé par
organisation sur l'appareil et ne peut pas être utilisé par un autre compte
(la demande de vue est ignorée hors rôle propriétaire).

Cas concret du pressing sans employé : le propriétaire crée les commandes à
la caisse, valide la production à l'atelier et part en tournée depuis
« Ma tournée ». Pour se faire assigner une mission, le serveur exige un
employé actif destinataire : le propriétaire s'ajoute alors lui-même comme
employé (poste Livraison) dans **Équipe**, puis s'assigne la mission depuis
**Atelier → Tournées**. Côté serveur, les RPC de chaque rôle incluent déjà
`organization_owner` dans leurs contrôles (réception article par article,
production par ligne, cycle de livraison avec encaissement).

## Coursier rattaché à sa fiche

Quand le rattachement du compte (`memberships.employee_id`) pointe vers une
fiche employé, l'écran coursier s'ouvre directement sur la tournée de cette
personne et le sélecteur d'identité disparaît : sur un appareil partagé, un
coursier ne bascule plus par erreur sur la tournée d'un collègue. Sans
rattachement, l'ancien choix local reste disponible (appareil partagé,
propriétaire jouant le rôle).
