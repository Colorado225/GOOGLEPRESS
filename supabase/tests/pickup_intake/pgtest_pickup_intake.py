"""Tests locaux (PostgreSQL, jamais production) de la remise physique au pressing."""
import json, os
import psycopg2
from psycopg2.extras import DictCursor

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.join(HERE, '..')
MIG = os.path.join(HERE, '..', '..', 'migrations')

c = psycopg2.connect(host="/tmp/pgdata", dbname="postgres", user="postgres"); c.autocommit = True
cur = c.cursor(cursor_factory=DictCursor)
cur.execute("drop schema if exists public cascade; create schema public; grant usage on schema public to public;")
cur.execute(open(os.path.join(TESTS, 'staff_sync', 'stub_base.sql')).read())
cur.execute(open(os.path.join(TESTS, 'pickup_acceptance', 'stub_courier.sql')).read())
cur.execute(open(os.path.join(MIG, '20270102400000_pickup_intake.sql')).read())
print("MIGRATION APPLIED LOCALLY")

def q(sql, args=()):
    cur.execute(sql, args)
    try: return cur.fetchall()
    except psycopg2.ProgrammingError: return None
def one(sql, args=()): return q(sql, args)[0][0]
def as_user(uid):
    cur.execute("reset role"); cur.execute("select set_config('request.jwt.claims', %s, false)", (json.dumps({"sub": str(uid), "role": "authenticated"}),)); cur.execute("set role authenticated")
def admin(): cur.execute("reset role")
def attempt(label, fn):
    try:
        out = fn(); print(f"OK   {label}: {out}"); return out
    except psycopg2.Error as e:
        print(f"ERR  {label}: {e.pgcode} {str(e).strip().splitlines()[0][:90]}"); return None

admin()
org = one("insert into organizations default values returning id")
shop = one("insert into shops(organization_id) values (%s) returning id", (org,))
org_b = one("insert into organizations default values returning id")
shop_b = one("insert into shops(organization_id) values (%s) returning id", (org_b,))
cust = one("insert into customers(organization_id) values (%s) returning id", (org,))
cust_b = one("insert into customers(organization_id) values (%s) returning id", (org_b,))
owner_b = one("insert into auth.users(email) values ('ob@t') returning id")
q("insert into memberships(user_id, organization_id, shop_id, role) values (%s,%s,NULL,'organization_owner')", (owner_b, org_b))
workshop = one("insert into auth.users(email) values ('w@t') returning id")
courier = one("insert into auth.users(email) values ('k@t') returning id")
emp = one("insert into employees(organization_id, shop_id, full_name) values (%s,%s,'Koffi') returning id", (org, shop))
q("insert into memberships(user_id, organization_id, shop_id, role) values (%s,%s,%s,'workshop')", (workshop, org, shop))
q("insert into memberships(user_id, organization_id, shop_id, role, employee_id) values (%s,%s,%s,'courier',%s)", (courier, org, shop, emp))

def task(status='completed', collected=3):
    return one("""insert into logistics_tasks(organization_id, shop_id, kind, status, customer_id, customer_name_snapshot,
        customer_phone_snapshot, address, scheduled_date, time_slot, collected_bags, completed_at)
        values (%s,%s,'pickup',%s,%s,'Awa','+2250700000002','Cocody',current_date,'10:00-12:00',%s,
        case when %s='completed' then now() else null end) returning id""", (org, shop, status, cust, collected, status))
REC = "select public.record_pickup_intake(%s,%s,%s)"
t_ok = task(collected=3)

as_user(workshop)
first = attempt("atelier réceptionne 3 sacs comptés (ok)", lambda: q(REC, (t_ok, 3, None))[0][0])
again = attempt("même comptage rejoué (idempotent)", lambda: q(REC, (t_ok, 3, None))[0][0])
print("   même ligne:", first is not None and again is not None and first[0] == again[0] if first and again else False)
attempt("autre comptage sur réception existante (attendu 23505)", lambda: q(REC, (t_ok, 2, 'ecart'))
)
t_gap = task(collected=3)
attempt("écart sans note (attendu 22023)", lambda: q(REC, (t_gap, 2, None)))
attempt("écart avec note (ok)", lambda: q(REC, (t_gap, 2, 'Un sac mouillé'))[0][0] is not None)
t_sched = task(status='scheduled', collected=None)
attempt("tournée non collectée refusée (attendu 23514)", lambda: q(REC, (t_sched, 1, None)))
attempt("comptage négatif (attendu 22023)", lambda: q(REC, (task(collected=3), -1, None)))
t_nocollect = task(collected=None)
attempt("collecte sans nombre de sacs : comptage accepté sans anomalie (ok)", lambda: q(REC, (t_nocollect, 4, None))[0][0] is not None)

attempt("écriture directe refusée (attendu 42501)", lambda: q("insert into pickup_intakes(organization_id, shop_id, task_id, counted_bags, received_by) values (%s,%s,%s,1,%s)", (org, shop, task(collected=None), workshop)))

as_user(courier)
attempt("coursier ne réceptionne pas (attendu 42501)", lambda: q(REC, (task(collected=3), 3, None)))
as_user(owner_b)
attempt("autre organisation refusée (attendu 42501)", lambda: q(REC, (t_ok, 3, None)))
admin()
print("lignes de réception:", one("select count(*) from pickup_intakes"), "| audit:", [r[0] for r in q("select action from audit_log where left(action, 13) = 'pickup.intake' order by created_at")])
