# MASTER PROMPT — GOOGLEPRESS / PRESSINGPRO CI
## Implémentation du système de demandes de rattachement et de validation des comptes clients

**Projet GitHub :** `Colorado225/GOOGLEPRESS`

**Branche de référence :** `main` (à revalider avant toute intervention).

**Mission :** Auditer, corriger et implémenter un système complet, sécurisé, multi-tenant et production-ready de demandes de rattachement des comptes clients aux fiches CRM des pressings.

**Stack existante à préserver :**
- React 19
- TypeScript
- Vite
- Tailwind CSS 4
- Supabase Auth
- Supabase PostgreSQL
- Supabase RLS
- Supabase Realtime lorsque pertinent
- Application métier et espace client séparés

---

# PARTIE 1 — MISSION ET OBJECTIFS

Tu interviens en qualité d'ingénieur logiciel senior, architecte React/TypeScript, spécialiste PostgreSQL, Supabase et sécurité des applications SaaS multi-tenant.

Ta mission consiste à faire évoluer le mécanisme de rattachement des comptes clients déjà amorcé dans le dépôt.

Il ne s'agit PAS de reconstruire le projet.

Il faut :
1. Examiner le code réellement présent.
2. Comprendre les flux d'authentification existants.
3. Identifier les défauts du système de rattachement.
4. Corriger les erreurs de logique métier.
5. Concevoir un véritable registre de demandes.
6. Implémenter les opérations serveur sécurisées.
7. Construire l'interface de validation dans Clients.
8. Raccorder les notifications.
9. Implémenter les tests de sécurité et d'intégration.
10. Garantir que le client ne voit que les commandes auxquelles son compte a effectivement été rattaché.

**RÈGLE ABSOLUE :** Ne remplace aucun composant fonctionnel par une nouvelle implémentation générique. Réutilise les composants, conventions, services, contextes et mécanismes de sécurité déjà présents lorsqu'ils sont adaptés.

Aucune modification globale de l'architecture n'est autorisée sans justification technique démontrée.

---

# PARTIE 2 — ÉTAT INITIAL ET FICHIERS À AUDITER

Les fichiers suivants ont été identifiés dans le dépôt. Ils constituent les points d'entrée prioritaires de ton audit.

## 2.1 Gestion des demandes de rattachement

Fichier :

`src/lib/customerLinkVerification.ts`

Le code actuel contient notamment :
- `listPendingCustomerLinks()`
- `listActiveCustomerLinks()`
- `verifyAndLinkCustomer()`
- `revokeCustomerLink()`

Problèmes identifiés dans la version inspectée :

1. Les profils sans liaison active sont considérés comme des demandes en attente, même lorsqu'ils n'ont jamais demandé de rattachement.
2. La fonction utilise `supabase.auth.admin.getUserById()` depuis le frontend.
3. Le rapprochement téléphonique utilise un score de similarité basé sur la présence de chiffres.
4. La création d'une liaison est effectuée directement depuis le navigateur.
5. Le contrôle de l'organisation n'est pas suffisamment fiable.

Ces fonctions doivent être corrigées ou remplacées par des services adaptés au nouveau workflow.

## 2.2 Interface de gestion des clients

Fichier :

`src/components/clients/ClientsPage.tsx`

Une première ébauche existe déjà :
- Onglet « En attente validation ».
- Chargement des profils.
- Affichage des correspondances.
- Ouverture de la fenêtre de validation.

Ne reconstruis pas cette page.

Conserve :
- Le CRM existant.
- Les KPI.
- Les onglets de clientèle.
- Les filtres.
- Les fonctionnalités de fidélité.
- Les relances WhatsApp.
- Les actions de création de commandes.
- La pagination.

Corrige exclusivement le fonctionnement de la partie rattachement et son intégration.

## 2.3 Fenêtre de validation

Fichier :

`src/components/clients/CustomerLinkVerificationModal.tsx`

Défauts identifiés :

- `organizationId` est transmis sous la forme d'une chaîne vide.
- Le numéro déclaré est directement utilisé comme numéro vérifié.
- L'insertion SQL est effectuée depuis le navigateur.
- Le refus n'est pas implémenté.
- La décision n'est pas suffisamment contrôlée.

Remplacer la logique défectueuse tout en conservant l'intégration visuelle de la fenêtre dans Clients.

## 2.4 Espace client

Fichiers :

- `src/components/customer/CustomerRegisterPage.tsx`
- `src/components/customer/CustomerAccountPage.tsx`
- `src/components/customer/CustomerPortalApp.tsx`
- `src/lib/customerAuth.ts`
- `src/lib/supabaseCustomer.ts`

Auditer leur fonctionnement avant intervention.

Le compte client doit conserver :
- Son inscription.
- Sa connexion.
- La récupération de son mot de passe.
- La modification de ses informations personnelles.
- L'affichage des commandes autorisées.
- L'affichage des pressings auxquels il est effectivement rattaché.

L'inscription ne doit jamais créer automatiquement une liaison CRM.

## 2.5 Modèle de données existant

Fichiers SQL :

- `supabase/migrations/20261028090000_phase0_tenancy_identity.sql`
- `supabase/migrations/20261028090300_phase0_rls.sql`
- `supabase/migrations/20261028134000_customer_registration_profile.sql`
- `supabase/migrations/20261028090200_phase0_messaging_helpers.sql`

TypeScript :

`src/lib/database.types.ts`

Éléments existants :

**Table `profiles`**
- `user_id`
- `display_name`
- `phone_e164`

Attention : `profiles.phone_e164` correspond au numéro déclaré par le client. Ce champ ne constitue pas une preuve de vérification.

**Table `customers`**
- `id`
- `organization_id`
- `full_name`
- `phone_display`
- `phone_e164`
- autres informations CRM.

**Table `customer_account_links`**
- `id`
- `organization_id`
- `customer_id`
- `user_id`
- `verified_phone_e164`
- `status`
- `verified_at`
- `revoked_at`

Ses statuts existants sont `active` et `revoked`.

Conserver cette table comme registre des liaisons réellement établies.

Ne pas détourner cette table pour représenter des demandes en attente.

---

# PARTIE 3 — NOUVEAU MODÈLE MÉTIER

## 3.1 Principe fondamental

Séparer strictement les trois niveaux :

| Niveau | Signification |
|---|---|
| `profiles` | Identité du compte créé à l'inscription |
| `customer_link_requests` | Demande de rattachement soumise au pressing |
| `customer_account_links` | Liaison CRM réellement approuvée |

Un profil client peut exister sans demande.

Une demande peut exister sans liaison.

Une liaison active ne peut exister qu'après une décision autorisée et vérifiée.

## 3.2 Identifier le pressing destinataire

Il faut permettre au client d'indiquer le pressing auquel il souhaite rattacher son compte.

Utiliser en priorité le champ existant :

`shops.public_slug`

Ce champ permet d'identifier une agence à partir de son lien public ou de son QR code.

Prévoir un parcours du type :

`/client/inscription?pressing=<public_slug>`

Le mécanisme doit conserver le contexte du pressing :
- Pendant l'inscription.
- Pendant la confirmation du compte.
- Pendant la connexion.
- Après actualisation de la page.
- Après retour de session.

Après authentification, le client doit pouvoir confirmer l'envoi de sa demande de rattachement.

Ne pas imposer une inscription pour un pressing particulier à tous les utilisateurs.

Un même compte peut demander et obtenir un rattachement à plusieurs organisations indépendantes, conformément aux contraintes déjà existantes.

L'organisation doit être résolue côté serveur à partir du `public_slug`.

Ne jamais accepter un `organization_id` arbitraire fourni par le navigateur comme preuve du tenant destinataire.

---

# PARTIE 4 — NOUVELLE TABLE SQL

Créer une nouvelle migration additive Supabase.

Nom suggéré :

`YYYYMMDDHHMMSS_customer_link_requests.sql`

Ne jamais modifier une migration déjà appliquée dans un environnement partagé.

Créer la table :

`public.customer_link_requests`

Champs minimaux attendus :

| Champ | Type | Règle |
|---|---|---|
| id | uuid | PK |
| organization_id | uuid | Organisation destinataire |
| shop_id | uuid | Agence destinataire |
| user_id | uuid | Profil demandeur |
| submitted_name | text | Nom déclaré au moment de la demande |
| submitted_email | text | Email issu de la session Auth |
| submitted_phone_e164 | text | Téléphone déclaré au moment de la demande |
| matched_customer_id | uuid nullable | Fiche CRM sélectionnée |
| status | text | pending, approved, rejected, cancelled |
| verification_method | text nullable | Méthode de vérification |
| verified_phone_e164 | text nullable | Numéro effectivement vérifié |
| reviewed_by | uuid nullable | Employé ayant pris la décision |
| reviewed_at | timestamptz nullable | Date de traitement |
| rejection_reason_code | text nullable | Motif structuré du refus |
| rejection_message | text nullable | Message destiné au client |
| created_at | timestamptz | Création |
| updated_at | timestamptz | Modification |

Ajouter les contraintes :
- Clé étrangère vers `profiles(user_id)`.
- Clé étrangère composite vers `shops(organization_id, id)`.
- Clé étrangère composite vers `customers(organization_id, id)` pour la fiche rapprochée.
- Téléphone au format E.164 lorsqu'il est présent.
- Statuts strictement contrôlés.
- Cohérence des champs de traitement selon le statut.

Ajouter un index partiel garantissant qu'un même compte ne dispose pas de deux demandes `pending` simultanées pour la même organisation.

Exemple de règle :

`UNIQUE (organization_id, user_id) WHERE status = 'pending'`

Ne pas empêcher une nouvelle demande après un refus définitif, tout en conservant l'historique précédent.

Prévoir les index nécessaires pour :
- Recherche des demandes en attente par organisation.
- Recherche par agence.
- Recherche par compte client.
- Filtrage par statut.
- Historique chronologique.

Ne pas ajouter de champs non justifiés.

---

# PARTIE 5 — WORKFLOW DE DEMANDE

## 5.1 Inscription

Lorsqu'un utilisateur s'inscrit :

1. Supabase Auth crée son compte.
2. Le trigger existant crée ou complète `profiles`.
3. Le nom et le téléphone déclaré sont conservés.
4. Aucune fiche CRM n'est créée.
5. Aucune liaison active n'est créée.
6. Aucune commande existante ne devient accessible.

Conserver le comportement actuel de `CustomerRegisterPage.tsx`.

## 5.2 Soumission

Créer une fonction serveur sécurisée :

`submit_customer_link_request(p_public_slug)`

Cette fonction doit :

1. Vérifier que l'utilisateur est authentifié.
2. Récupérer l'identité du demandeur avec `auth.uid()`.
3. Lire le nom et le téléphone depuis son profil.
4. Récupérer l'email depuis les claims Auth.
5. Résoudre l'agence à partir de son `public_slug`.
6. Vérifier que l'agence et son organisation sont actives.
7. Vérifier qu'aucune liaison active n'existe déjà pour cette organisation.
8. Vérifier qu'aucune demande en attente n'existe déjà.
9. Enregistrer une demande avec son identité au moment de la soumission.

Ne pas accepter de paramètre navigateur permettant de définir :
- `user_id`
- `organization_id`
- `customer_id`
- `verified_phone_e164`

Ces valeurs doivent être contrôlées ou résolues côté serveur.

La soumission doit être idempotente : plusieurs clics ou appels rapprochés ne doivent pas produire plusieurs demandes en attente.

## 5.3 Liste des demandes

Le pressing doit voir uniquement les demandes relevant de son périmètre autorisé.

Informations affichées :

- Nom déclaré.
- Email.
- Téléphone déclaré.
- Date de demande.
- Agence destinataire.
- Statut.
- Ancienneté de la demande.

Ne pas récupérer tous les profils `profiles` de la plateforme pour construire artificiellement une liste de demandes.

La source unique de cette liste est désormais `customer_link_requests`.

---

# PARTIE 6 — VÉRIFICATION DE L'IDENTITÉ

C'est la partie la plus sensible du projet.

## 6.1 Interdiction des rapprochements approximatifs

Supprimer la logique qui attribue un pourcentage de correspondance à partir de l'intersection des chiffres de deux numéros.

Ne pas utiliser :
- Similarité de chaînes.
- Score Jaccard.
- Comparaison partielle de chiffres.
- Correspondance approximative.
- Nom identique comme preuve d'identité.
- Simple sélection automatique de la meilleure proposition.

Une correspondance visuelle n'est pas une vérification d'identité.

## 6.2 Procédure normale de vérification

Dans la fenêtre de validation, afficher :

**Compte client**
- Nom déclaré.
- Email.
- Téléphone déclaré.

**Fiches CRM candidates**
- Nom.
- Téléphone affiché.
- Numéro E.164.
- Nombre de dépôts ou autre information métier pertinente, sans exposer des informations non nécessaires.

Le personnel recherche et sélectionne manuellement la fiche CRM correspondante.

La comparaison technique des numéros doit être une comparaison exacte de valeurs E.164 normalisées.

Exemple :

`+2250700000301 === +2250700000301`

Une égalité exacte n'autorise pas automatiquement la validation : le personnel doit également confirmer qu'il a contrôlé l'identité du client et son numéro auprès de la personne concernée.

Le numéro enregistré dans `verified_phone_e164` doit provenir de la fiche CRM vérifiée, et non d'une valeur librement fournie par le navigateur.

## 6.3 Numéros différents

Si les deux numéros ne correspondent pas exactement :

- Bloquer la validation standard.
- Afficher une explication claire.
- Ne pas choisir automatiquement une autre fiche.
- Ne pas modifier silencieusement le numéro CRM.
- Ne pas remplacer le numéro vérifié par le numéro déclaré.

Une procédure exceptionnelle ne pourra être ajoutée que si elle repose sur un véritable contrôle humain documenté ou un mécanisme OTP opérationnel, avec autorisation spécifique et journalisation renforcée.

Ne pas implémenter de contournement par simple case à cocher.

## 6.4 Méthodes de vérification

Pour la V1, supporter les vérifications réellement réalisables par le personnel :

- Vérification en présence du client.
- Vérification par appel téléphonique sortant.

Enregistrer la méthode retenue et l'identité de l'employé.

Ne pas présenter une vérification OTP comme disponible si aucun fournisseur OTP n'est configuré et testé.

---

# PARTIE 7 — APPROBATION SÉCURISÉE

Créer une opération serveur :

`approve_customer_link_request(...)`

Entrées métier minimales :
- Identifiant de la demande.
- Identifiant de la fiche CRM.
- Méthode de vérification.
- Confirmation explicite de la vérification humaine.

La fonction serveur doit :

1. Vérifier `auth.uid()`.
2. Charger la demande.
3. Verrouiller la ligne pendant le traitement.
4. Vérifier que son statut est `pending`.
5. Vérifier l'autorisation du demandeur.
6. Vérifier que la fiche CRM appartient exactement à l'organisation de la demande.
7. Vérifier que le numéro E.164 de la fiche correspond exactement au numéro déclaré.
8. Vérifier que la confirmation de contrôle humain est vraie.
9. Vérifier qu'aucune liaison contradictoire n'existe déjà.
10. Insérer la liaison dans `customer_account_links`.
11. Renseigner `verified_phone_e164` depuis la fiche CRM.
12. Renseigner `verified_at`.
13. Passer la demande à `approved`.
14. Enregistrer `reviewed_by` et `reviewed_at`.
15. Générer l'événement de notification.

**IMPORTANT :** Les opérations 10 à 15 doivent être atomiques.

Si l'une échoue, toute la transaction doit être annulée.

Conserver les index d'unicité déjà présents sur `customer_account_links`.

Ne pas créer une seconde liaison active pour un même client CRM ou pour un même compte dans une organisation.

---

# PARTIE 8 — REFUS DES DEMANDES

Créer une opération serveur :

`reject_customer_link_request(...)`

Prévoir les motifs structurés suivants :

- `no_matching_customer` : aucune fiche correspondante.
- `phone_mismatch` : numéro différent.
- `identity_not_confirmed` : identité non confirmée.
- `duplicate_request` : demande déjà traitée ou doublon.
- `other` : autre motif.

Le refus doit :
- Vérifier l'autorisation de l'employé.
- Vérifier le statut `pending`.
- Enregistrer le motif.
- Enregistrer l'employé.
- Enregistrer la date.
- Passer la demande à `rejected`.
- Déclencher une notification au client.
- Conserver la demande dans l'historique.

Un refus ne doit jamais supprimer le compte Supabase Auth ni le profil du client.

Une nouvelle demande pourra être effectuée après un refus, sous réserve des règles anti-abus.

---

# PARTIE 9 — SÉCURITÉ SUPABASE ET RLS

Cette partie est obligatoire.

**Il est strictement interdit de contourner les politiques RLS pour accélérer le développement.**

Ne pas :
- Désactiver RLS.
- Utiliser `service_role` dans React.
- Exposer une clé privée dans Vite.
- Donner des droits `INSERT` génériques à tous les utilisateurs authentifiés.
- Accepter un `user_id` provenant du client comme preuve d'identité.
- Faire confiance à un `organization_id` fourni par le navigateur.
- Laisser un client appeler directement les opérations d'approbation.

## 9.1 Accès à `customer_link_requests`

Prévoir les permissions suivantes :

| Acteur | Lire | Créer | Modifier le statut |
|---|---|---|---|
| Client propriétaire de la demande | Oui, ses demandes | RPC sécurisée uniquement | Non |
| Propriétaire du pressing concerné | Oui | Non | RPC sécurisée |
| Gérant de l'agence concernée | Oui | Non | RPC sécurisée |
| Caissier | Non, par défaut | Non | Non |
| Employé atelier | Non | Non | Non |
| Autre pressing | Non | Non | Non |
| Administrateur plateforme | Selon les droits d'administration existants | Non | Pas d'approbation métier implicite |

Pour les gérants, vérifier leur rattachement effectif à l'agence concernée, pas simplement leur appartenance à une organisation.

Le propriétaire peut consulter les demandes de son organisation.

Le gérant ne peut consulter que les demandes de son périmètre.

## 9.2 Fonctions SQL

Les fonctions SECURITY DEFINER doivent respecter :

- `SET search_path` strictement contrôlé.
- Qualification explicite des tables et fonctions.
- Contrôles d'identité et d'organisation.
- Vérification des rôles dans la base.
- Révocation des permissions par défaut.
- Exécution uniquement par les rôles nécessaires.
- Transactions atomiques.

Les RPC doivent être des portes d'accès métier, pas des moyens de supprimer les contrôles RLS.

La sécurité doit être testée par des utilisateurs réels authentifiés, et non seulement par le propriétaire de la base.

## 9.3 Isolation multi-tenant

Tester au minimum :

- Organisation A.
- Organisation B.
- Agence A1.
- Agence A2.
- Client 1.
- Client 2.
- Propriétaire A.
- Gérant A1.
- Gérant A2.
- Caissier A1.

Une demande de l'organisation A ne doit jamais être visible depuis l'organisation B.

Un gérant de A1 ne doit pas pouvoir traiter une demande réservée à A2.

Un client ne peut consulter que ses demandes et ses liaisons.

---

# PARTIE 10 — INTERFACE DE VALIDATION DANS CLIENTS

Fichier principal :

`src/components/clients/ClientsPage.tsx`

Conserver la page actuelle et améliorer son onglet existant.

## 10.1 Onglets

Prévoir :

- Tous les clients.
- VIP et fidélité.
- Prêts à retirer.
- Soldes dus.
- Demandes de liaison.

Afficher un compteur réel des demandes encore en attente.

Ne pas compter les profils non liés comme des demandes.

## 10.2 Liste des demandes

Chaque élément présente :

Nom du client.

Adresse email.

Téléphone déclaré.

Date de soumission.

Agence concernée.

Statut.

Actions :
- Examiner.
- Valider après vérification.
- Refuser.

Prévoir :
- Chargement.
- Erreurs.
- Liste vide.
- Actualisation.
- Pagination si nécessaire.

## 10.3 Fenêtre de vérification

Fichier :

`src/components/clients/CustomerLinkVerificationModal.tsx`

Améliorer le composant existant.

Structure :

**Bloc 1 — Identité du compte**

Informations issues de la demande.

**Bloc 2 — Recherche CRM**

Recherche par nom et téléphone dans la base de l'organisation autorisée.

**Bloc 3 — Contrôle téléphonique**

Afficher les deux numéros E.164.

Mettre clairement en évidence :
- Correspondance exacte.
- Numéro différent.
- Numéro CRM absent.
- Numéro déclaré absent.

**Bloc 4 — Vérification humaine**

Le personnel confirme la vérification en présence ou par appel.

**Bloc 5 — Décision**

Actions :
- Valider et rattacher.
- Refuser.
- Annuler.

Désactiver les boutons pendant les opérations.

Afficher les erreurs de façon compréhensible.

Éviter de fermer automatiquement la fenêtre tant que la décision serveur n'a pas été confirmée.

## 10.4 Historique

Prévoir une consultation des demandes :
- En attente.
- Approuvées.
- Refusées.
- Annulées.

Ne pas supprimer les demandes traitées.

Préserver la traçabilité des décisions.

---

# PARTIE 11 — ESPACE CLIENT

Fichiers :

- `src/components/customer/CustomerAccountPage.tsx`
- `src/components/customer/CustomerPortalApp.tsx`
- `src/lib/supabaseCustomer.ts`
- `src/lib/customerAuth.ts`

Ajouter une section :

**Mes rattachements aux pressings**

Cas 1 : aucun rattachement.

Afficher :
« Votre compte est créé. Pour retrouver vos commandes, vous devez le rattacher à votre pressing. »

Présenter le parcours d'identification du pressing et de soumission de la demande.

Cas 2 : demande en attente.

Afficher :
« Votre demande de rattachement est en cours de vérification par le pressing. »

Cas 3 : demande refusée.

Afficher :
- Le statut.
- Le motif communiqué.
- La possibilité de soumettre une nouvelle demande lorsque cela est autorisé.

Cas 4 : demande approuvée.

Afficher :
- Nom du pressing.
- Statut actif.
- Accès aux commandes autorisées.

Cas 5 : plusieurs pressings.

Afficher les différents rattachements actifs, chacun avec son organisation et ses commandes propres.

La liaison à un pressing ne donne jamais accès aux données d'un autre pressing.

Ne pas confondre :
- Profil Auth.
- Fiche CRM.
- Organisation.
- Agence.
- Commandes du client.

---

# PARTIE 12 — NOTIFICATIONS

Le dépôt contient déjà des fondations :

- `notification_outbox`
- `notification_deliveries`
- `push_subscriptions`

Migration de référence :

`supabase/migrations/20261028090200_phase0_messaging_helpers.sql`

Réutiliser ce mécanisme.

Ne pas construire un système de notification parallèle sans justification.

## 12.1 Notification d'approbation

Exemple :

« Bonjour Jean, votre compte client a été rattaché avec succès à [Nom du pressing]. Vous pouvez maintenant retrouver vos commandes dans votre espace client. »

## 12.2 Notification de refus

Exemple :

« Bonjour Jean, votre demande de rattachement à [Nom du pressing] n'a pas pu être validée. Motif : [Motif]. Vous pouvez contacter le pressing pour obtenir des précisions. »

## 12.3 Exigences techniques

Créer des événements distincts :
- `customer_link_request.approved`
- `customer_link_request.rejected`

Chaque événement doit posséder une clé idempotente.

Exemple :

`customer-link-approved:<request_id>`

Les notifications doivent être créées dans la transaction métier lorsque possible, et traitées par le système serveur existant.

Vérifier réellement qu'un consommateur traite les événements `notification_outbox`.

Une ligne dans l'outbox ne signifie pas qu'une notification a été envoyée.

Ne jamais annoncer au client un envoi réussi avant confirmation du mécanisme de distribution.

Priorité :
1. Notification dans l'application.
2. Push si correctement configuré et autorisé.
3. Email ou WhatsApp selon les intégrations existantes et les consentements applicables.

Ne pas inventer de fournisseur externe ou de configuration inexistante.

---

# PARTIE 13 — INTÉGRATION FRONTEND ET TYPES

Mettre à jour :

`src/lib/customerLinkVerification.ts`

Transformer ce fichier en service propre pour :
- Soumettre une demande.
- Charger les demandes autorisées.
- Charger les candidats CRM.
- Approuver une demande via RPC.
- Refuser une demande via RPC.
- Annuler une demande client.
- Charger l'historique.

Les appels doivent être strictement typés.

Mettre à jour :

`src/lib/database.types.ts`

Utiliser le mécanisme de génération déjà présent :

`npm run gen:supabase-types`

Ne pas laisser des types SQL et TypeScript contradictoires.

Conserver la séparation entre données locales de démonstration et données distantes réelles.

Dans l'espace métier réel, utiliser la portée organisation/agence issue du contexte existant :

- `src/context/WorkspaceScopeContext.tsx`
- `src/lib/workspaceScope.ts`

Ne jamais faire confiance à une valeur locale pour autoriser un accès serveur.

---

# PARTIE 14 — QUALITÉ DE L'INTERFACE

Respecter le système visuel actuel de PressingPro CI.

L'interface doit rester :
- Professionnelle.
- Premium.
- Responsive.
- Mobile-first.
- Compatible avec les thèmes clair et sombre.
- Cohérente avec les composants existants.

Éviter :
- Une nouvelle navigation inutile.
- Une multiplication de paramètres.
- Des modales trop complexes.
- Des KPI artificiels.
- Des données de démonstration dans un compte réel.

Prévoir des états visuels lisibles :
- En attente.
- En cours de vérification.
- Validé.
- Refusé.
- Erreur technique.

Les statuts doivent toujours refléter la réponse réelle du serveur.

---

# PARTIE 15 — PLAN D'EXÉCUTION PAR PHASE

Tu dois suivre cet ordre et produire un compte rendu à chaque jalon.

## PHASE 0 — AUDIT ET PORTE DE SÉCURITÉ

Objectif : revalider la situation réelle du dépôt.

Actions :
1. Vérifier la branche et le commit courant.
2. Lire les fichiers répertoriés dans la partie 2.
3. Rechercher toutes les références à `customer_account_links`.
4. Rechercher toutes les utilisations de `customerLinkVerification`.
5. Examiner les RPC et les fonctions SQL disponibles.
6. Examiner les politiques RLS.
7. Comprendre le fonctionnement du tenant et des agences.
8. Examiner le traitement réel des notifications.
9. Identifier les éventuels tests déjà présents.

Livrable :
- État réel confirmé.
- Liste des défauts.
- Fichiers à modifier.
- Éléments à préserver.
- Risques identifiés.

Ne commence pas une refonte avant d'avoir terminé cet audit.

## PHASE 1 — MODÈLE DE DONNÉES

Objectif : créer le registre des demandes.

Travaux :
- Nouvelle migration.
- Table `customer_link_requests`.
- Contraintes.
- Index.
- Relations.
- RLS.
- Fonctions SQL nécessaires.

Ne modifier aucune migration déjà appliquée.

Critères de sortie :
- Migration exécutable.
- Aucune régression des tables existantes.
- Unicité garantie.
- Relations tenant cohérentes.

## PHASE 2 — BACKEND ET OPÉRATIONS SÉCURISÉES

Objectif : implémenter les opérations métier.

Fonctions attendues :
- `submit_customer_link_request`
- `approve_customer_link_request`
- `reject_customer_link_request`
- `cancel_customer_link_request`

Ajouter les vérifications d'autorisation, les contrôles d'état, les transactions et l'idempotence.

Critères de sortie :
- Aucun insert direct depuis le navigateur dans `customer_account_links`.
- Aucun utilisateur ne peut valider sa propre demande.
- Aucun contournement RLS.
- Aucun rattachement croisé entre organisations.

## PHASE 3 — ESPACE CLIENT

Objectif : permettre au client de demander son rattachement.

Travaux :
- Préserver le contexte `public_slug`.
- Ajouter le parcours de demande.
- Afficher les demandes et leurs statuts.
- Gérer les erreurs et les nouvelles tentatives.
- Actualiser les liaisons après approbation.

Critères de sortie :
- L'inscription seule ne crée pas de demande.
- La demande explicite crée une ligne persistante.
- Le client ne peut pas choisir lui-même sa fiche CRM.
- Un client peut avoir plusieurs rattachements auprès de pressings différents.

## PHASE 4 — INTERFACE MÉTIER

Objectif : rendre la validation utilisable par le pressing.

Travaux :
- Corriger `ClientsPage.tsx`.
- Corriger `CustomerLinkVerificationModal.tsx`.
- Ajouter les filtres de statut.
- Ajouter la recherche CRM.
- Implémenter l'approbation.
- Implémenter le refus.
- Afficher les erreurs serveur.
- Ajouter l'historique.

Critères de sortie :
- Le propriétaire voit ses demandes.
- Le gérant voit uniquement les demandes de son agence.
- Le caissier ne dispose pas de droits de validation.
- Les décisions reflètent l'état réel de la base.

## PHASE 5 — NOTIFICATIONS

Objectif : informer correctement le client.

Travaux :
- Réutiliser `notification_outbox`.
- Ajouter les événements d'approbation et de refus.
- Vérifier le consommateur des événements.
- Traiter les erreurs et les doublons.
- Relier le statut de livraison au système existant.

Critères de sortie :
- Une décision crée une seule notification logique.
- Le client reçoit une information exacte.
- Aucun envoi fictif ou non confirmé.

## PHASE 6 — SÉCURITÉ ET TESTS MULTI-TENANT

Objectif : prouver que le système ne permet aucune fuite.

Tester plusieurs utilisateurs et organisations simultanément.

Exécuter les tests de la partie 16.

Ne considérer aucune phase comme terminée sur la seule base de son interface.

## PHASE 7 — RECETTE ET FINALISATION

Objectif : stabiliser la fonctionnalité.

Travaux :
- Vérification TypeScript.
- Tests unitaires.
- Tests SQL.
- Tests RLS.
- Tests E2E.
- Build de production.
- Contrôle de non-régression CRM.
- Contrôle sur mobile.
- Vérification des notifications.

Livrable final :
- Résumé des fonctionnalités réalisées.
- Liste des fichiers modifiés et créés.
- Migration SQL.
- Résultats de tests.
- Écarts restants.
- Instructions de déploiement.
- Procédure de validation manuelle.

Ne pas déployer la migration sur la base de production sans autorisation explicite.

---

# PARTIE 16 — PLAN DE TESTS OBLIGATOIRE

## 16.1 Tests du parcours client

| Test | Résultat attendu |
|---|---|
| Inscription simple | Profil uniquement |
| Inscription depuis QR du pressing A | Profil avec contexte A |
| Soumission d'une demande | Une ligne pending |
| Double clic sur soumission | Pas de doublon |
| Demande auprès du pressing B | Demande indépendante |
| Connexion ultérieure | Historique des demandes conservé |
| Demande refusée | Refus visible |
| Nouvelle demande après refus | Nouvelle demande autorisée selon les règles |
| Demande approuvée | Liaison active visible |
| Plusieurs pressings | Plusieurs espaces indépendants |

## 16.2 Tests de validation téléphonique

| Test | Résultat attendu |
|---|---|
| Numéros E.164 identiques | Comparaison exacte possible |
| Numéros différents | Approbation standard bloquée |
| Téléphone CRM absent | Validation bloquée |
| Téléphone déclaré absent | Soumission bloquée |
| Noms identiques, numéros différents | Pas de validation automatique |
| Numéros avec chiffres similaires mais ordre différent | Aucune correspondance |
| Validation sans confirmation humaine | Refusée |
| Numéro vérifié transmis par le navigateur | Ignoré ou rejeté |

## 16.3 Tests d'autorisation

| Test | Résultat attendu |
|---|---|
| Client A consulte sa demande | Autorisé |
| Client A consulte la demande B | Refusé |
| Employé du pressing A consulte A | Autorisé selon rôle |
| Employé A consulte B | Refusé |
| Gérant A1 traite une demande A2 | Refusé |
| Caissier approuve une demande | Refusé |
| Client appelle RPC d'approbation | Refusé |
| Client insère directement une liaison | Refusé |
| Client modifie directement le statut | Refusé |
| Session expirée | Opération refusée |

## 16.4 Tests d'intégrité

Vérifier :
- Une seule liaison active par fiche CRM.
- Une seule liaison active par compte et organisation.
- Aucune demande en double.
- Aucune transition après traitement définitif.
- Aucune décision partiellement enregistrée.
- Aucun événement de notification en double.
- Aucun rattachement vers une organisation différente.
- Conservation de l'historique des refus.

## 16.5 Tests de non-régression

Contrôler que :
- La création des clients CRM fonctionne toujours.
- La création des commandes fonctionne toujours.
- L'espace client affiche correctement les commandes autorisées.
- Les paiements ne sont pas modifiés.
- Les statistiques CRM ne sont pas modifiées.
- Le mode démonstration fonctionne toujours.
- Les pressings déjà créés continuent de fonctionner.
- Les autres modules de l'ERP restent opérationnels.

---

# PARTIE 17 — COMMANDES ET VALIDATION TECHNIQUE

Utiliser les scripts réellement définis dans `package.json`.

Exécuter notamment :

```bash
npm run lint
npm run test:unit
npm run test:phase0
npm run test:supabase-rest
npm run test:e2e
npm run build
```

Ne pas déclarer un test réussi s'il n'a pas été exécuté.

Si un test nécessite un environnement Supabase ou des identifiants indisponibles :
- L'indiquer explicitement.
- Ne pas simuler sa réussite.
- Fournir les prérequis nécessaires.
- Continuer les validations locales possibles.

Compléter les tests existants plutôt que supprimer ou affaiblir les tests de sécurité.

---

# PARTIE 18 — RÈGLES DE DÉVELOPPEMENT À RESPECTER

1. Ne pas réécrire l'application.
2. Ne pas modifier les fonctionnalités CRM sans nécessité.
3. Ne pas supprimer les composants existants qui fonctionnent.
4. Ne pas introduire une nouvelle solution d'authentification.
5. Ne pas exposer `service_role`.
6. Ne pas contourner RLS.
7. Ne pas stocker les demandes uniquement dans `localStorage`.
8. Ne pas utiliser les données fictives pour démontrer une liaison réelle.
9. Ne pas créer une liaison dès l'inscription.
10. Ne pas traiter les profils non liés comme des demandes.
11. Ne pas déduire une identité sur la base d'un score de similarité.
12. Ne pas autoriser les décisions depuis un compte client.
13. Ne pas supprimer les demandes refusées.
14. Ne pas modifier les anciennes migrations appliquées.
15. Ne pas déployer en production sans validation.

Avant chaque modification :
- Identifier le fichier.
- Comprendre son rôle.
- Identifier ses dépendances.
- Déterminer le comportement à préserver.
- Implémenter la modification minimale nécessaire.

Privilégier les corrections ciblées et les changements faciles à auditer.

---

# PARTIE 19 — CRITÈRES FINAUX D'ACCEPTATION

La fonctionnalité sera considérée comme terminée seulement lorsque tous les points suivants seront vérifiés :

**Base de données**
- La table des demandes existe.
- Les relations sont correctes.
- Les contraintes d'unicité fonctionnent.
- RLS est active.
- Les opérations métier sont sécurisées.

**Client**
- Il peut créer un compte.
- Il peut identifier son pressing.
- Il peut envoyer une demande.
- Il peut consulter le statut.
- Il peut consulter ses rattachements actifs.

**Pressing**
- Il peut voir les demandes autorisées.
- Il peut rechercher la fiche CRM correspondante.
- Il peut contrôler le numéro.
- Il peut accepter une demande valide.
- Il peut refuser une demande.
- Il peut consulter l'historique.

**Sécurité**
- Aucun accès croisé entre tenants.
- Aucun accès aux demandes d'autres clients.
- Aucun contournement des RPC.
- Aucun privilège excessif.
- Aucun téléphone déclaré automatiquement considéré comme vérifié.

**Notifications**
- Événements persistés.
- Absence de doublons.
- Distribution réellement testée ou limites explicitement documentées.

**Qualité**
- Build réussi.
- TypeScript réussi.
- Tests métier réussis.
- Tests RLS réussis.
- Recette E2E réussie dans l'environnement disponible.
- Interface adaptée aux ordinateurs et téléphones.

---

# PARTIE 20 — FORMAT DU COMPTE RENDU FINAL DE L'AGENT

À la fin de chaque phase, fournir :

### 1. État de réalisation
Terminé / Partiellement terminé / Bloqué.

### 2. Fichiers modifiés
Chemins exacts et justification.

### 3. Base de données
Migration, tables, fonctions, index et politiques RLS ajoutés.

### 4. Règles métier
Fonctionnalités réellement implémentées.

### 5. Sécurité
Tests de permissions et d'isolation exécutés.

### 6. Tests
Commandes exécutées, résultats et erreurs.

### 7. Risques restants
Problèmes connus et éléments nécessitant une décision.

### 8. Prochaine phase
Travaux pouvant commencer sans introduire de régression.

Ne pas annoncer une phase terminée lorsqu'un élément critique est encore manquant.

---

# DIRECTIVE FINALE

Commence exclusivement par la PHASE 0.

Inspecte le dépôt GitHub actuel, puis établis un audit technique précis avant toute modification.

Tu dois travailler sur les fichiers réels du projet et conserver son architecture existante.

L'objectif final n'est pas de produire une belle interface de validation, mais un véritable mécanisme métier dans lequel :

- Un client possède un compte.
- Il formule une demande auprès d'un pressing identifié.
- Le pressing retrouve sa fiche CRM.
- Un employé autorisé vérifie réellement son identité.
- Le serveur accepte ou refuse la demande.
- Une liaison active est créée uniquement après approbation.
- Le client reçoit le résultat.
- Les commandes deviennent accessibles uniquement dans le périmètre autorisé.

**La priorité absolue est la cohérence métier, la protection des données clients et l'isolation multi-tenant. La simplicité de développement ne doit jamais justifier une diminution de la sécurité.**