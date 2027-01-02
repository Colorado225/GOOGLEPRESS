import os
HERE = os.path.dirname(os.path.abspath(__file__))
import psycopg2, json, datetime, uuid
from psycopg2.extras import DictCursor
c = psycopg2.connect(host="/tmp/pgdata", dbname="postgres", user="postgres"); c.autocommit = True
cur = c.cursor(cursor_factory=DictCursor)
cur.execute("drop schema if exists public cascade; create schema public; grant usage on schema public to public;")
cur.execute(open(os.path.join(HERE, 'stub_base.sql')).read())
cur.execute(open(os.path.join(HERE, 'stub_courier.sql')).read())
cur.execute(open('/home/user/GOOGLEPRESS/supabase/migrations/20270101200000_pickup_acceptance_atomic.sql').read())
cur.execute(open('/home/user/GOOGLEPRESS/supabase/migrations/20270102100000_courier_pickup_transitions.sql').read())
print("MIGRATIONS APPLIED LOCALLY")

def q(sql, args=()):
    cur.execute(sql, args)
    try: return cur.fetchall()
    except psycopg2.ProgrammingError: return None
def one(sql,args=()): return q(sql,args)[0][0]
org = one("insert into organizations default values returning id")
shop = one("insert into shops(organization_id) values (%s) returning id", (org,))
shop_b = one("insert into shops(organization_id) values (%s) returning id", (org,))
cust = one("insert into customers(organization_id) values (%s) returning id", (org,))
owner = one("insert into auth.users(email) values ('owner@t') returning id")
cashier = one("insert into auth.users(email) values ('cash@t') returning id")
courier_u = one("insert into auth.users(email) values ('courier@t') returning id")
other_c = one("insert into auth.users(email) values ('other@t') returning id")
emp = one("insert into employees(organization_id, shop_id, full_name) values (%s,%s,'Koffi') returning id", (org, shop))
emp_b = one("insert into employees(organization_id, shop_id, full_name) values (%s,%s,'Autre') returning id", (org, shop_b))
emp_inactive = one("insert into employees(organization_id, shop_id, full_name, status) values (%s,%s,'Parti','inactive') returning id", (org, shop))
q("insert into memberships(user_id, organization_id, shop_id, role) values (%s,%s,%s,'organization_owner')", (owner, org, None))
q("insert into memberships(user_id, organization_id, shop_id, role) values (%s,%s,%s,'cashier')", (cashier, org, shop))
q("insert into memberships(user_id, organization_id, shop_id, role, employee_id) values (%s,%s,%s,'courier',%s)", (courier_u, org, shop, emp))
q("insert into memberships(user_id, organization_id, shop_id, role, employee_id) values (%s,%s,%s,'courier',%s)", (other_c, org, shop, emp_b))
today = datetime.date.today()
def new_task(assigned=None):
    return one("""insert into logistics_tasks(organization_id, shop_id, kind, status, customer_id, customer_name_snapshot, customer_phone_snapshot, address, scheduled_date, time_slot, estimated_bags)
      values (%s,%s,'pickup','scheduled',%s,'Awa','+225','Cocody',%s,'10:00-12:00',2) returning id""", (org, shop, cust, today + datetime.timedelta(days=2)))
def as_user(uid):
    cur.execute("select set_config('request.jwt.claims', %s, false)", (json.dumps({"sub": str(uid), "role": "authenticated"}),))
    cur.execute("set role authenticated")
def anon():
    cur.execute("reset role"); cur.execute("select set_config('request.jwt.claims', '{}', false)")
def attempt(label, fn):
    try:
        out = fn(); print(f"OK   {label}: {out}"); return out
    except psycopg2.Error as e:
        print(f"ERR  {label}: {e.pgcode} {str(e).strip().splitlines()[0][:80]}"); return None
def status(t): return one("select status from logistics_tasks where id=%s", (t,))

t = new_task()
as_user(courier_u)
attempt("courier démarre sans assignation (attendu 23514)", lambda: q("select status from courier_start_pickup(%s)", (t,)))
as_user(cashier)
attempt("caissier assigne employé inactif (attendu 23514)", lambda: q("select status from assign_pickup_task(%s,%s)", (t, emp_inactive)))
attempt("caissier assigne employé d'une autre boutique (attendu 23514)", lambda: q("select status from assign_pickup_task(%s,%s)", (t, emp_b)))
attempt("caissier assigne Koffi", lambda: q("select assigned_employee_name_snapshot from assign_pickup_task(%s,%s)", (t, emp)))
as_user(other_c)
attempt("mauvais coursier démarre (attendu 42501)", lambda: q("select status from courier_start_pickup(%s)", (t,)))
as_user(courier_u)
attempt("coursier arrivée avant départ (attendu 23514)", lambda: q("select arrived_at is not null from courier_mark_pickup_arrived(%s)", (t,)))
attempt("coursier démarre", lambda: q("select status from courier_start_pickup(%s)", (t,)))
attempt("coursier démarre 2e fois (idempotent)", lambda: q("select status from courier_start_pickup(%s)", (t,)))
attempt("coursier signale arrivée", lambda: q("select arrived_at is not null from courier_mark_pickup_arrived(%s)", (t,)))
attempt("coursier arrivée 2e fois (idempotent)", lambda: q("select arrived_at is not null from courier_mark_pickup_arrived(%s)", (t,)))
attempt("collecte sac invalide (attendu 22023)", lambda: q("select status from courier_complete_pickup(%s,-1)", (t,)))
attempt("collecte 3 sacs", lambda: q("select status, collected_bags from courier_complete_pickup(%s,3)", (t,)))
attempt("collecte 2e fois (idempotent)", lambda: q("select status, collected_bags from courier_complete_pickup(%s,3)", (t,)))
attempt("incident sur tournée terminée (attendu 23514)", lambda: q("select status from courier_fail_pickup(%s,'other',null)", (t,)))
# incident
t2 = new_task(); as_user(cashier)
attempt("assigne t2", lambda: q("select 1 from assign_pickup_task(%s,%s)", (t2, emp)))
as_user(courier_u)
attempt("incident client absent", lambda: q("select status, issue_reason from courier_fail_pickup(%s,'customer_absent','Sonne sans réponse')", (t2,)))
attempt("incident motif inconnu (attendu 22023)", lambda: q("select status from courier_fail_pickup(%s,'foo',null)", (new_task(),)))
# authz sans session
anon()
attempt("sans session (attendu 42501)", lambda: q("select status from courier_start_pickup(%s)", (t2,)))
# isolation : caissier d'une autre boutique n'a pas accès -> on teste owner de l'autre org ? ici cashier de shop only
print("task1 final:", status(t), "| task2 final:", status(t2))
print("audit events:", [r[0] for r in q("select action from audit_log where resource_id in (%s,%s) order by created_at", (t,t2))])
