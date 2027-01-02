# Tests locaux : personnel et invitations coursier

Exécution sur PostgreSQL local (jamais sur production) :

    /tmp/pgenv/bin/python supabase/tests/staff_sync/pgtest_roster.py
    /tmp/pgenv/bin/python supabase/tests/staff_sync/pgtest_invite.py

Le script démarre sur `/tmp/pgdata` (socket Unix). Il recrée le schéma `public`,
puis applique le stub de base, les tables minimales, et les migrations
`20270102200000_employee_roster_sync` et `20270102210000_courier_invitation_accept`.
