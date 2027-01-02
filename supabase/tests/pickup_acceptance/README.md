# Test local de `accept_pickup_request`

Exécute la migration `supabase/migrations/20270101200000_pickup_acceptance_atomic.sql`
telle quelle sur un PostgreSQL local, avec un schéma de substitution
(`stub_schema.sql`) qui reproduit les tables, contraintes et droits utiles.

Prérequis : Python 3 avec `pgserver` et `psycopg2-binary` (PyPI), serveur
démarré sur `/tmp/pgdata` (chemins codés dans `run_local.py`).

```
python run_local.py
```

Résultats attendus : confirmation ; relance idempotente (une seule mission) ;
capacité de 8 par créneau ; isolation entre boutiques ; dates passées refusées ;
demande d'information puis acceptation ; refus définitif ; accès sans session refusé.

Limite : le schéma de substitution ne reproduit pas la RLS de production ni le
trigger de notification réel (remplacé par une table de contrôle).
