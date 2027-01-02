"""Tests locaux (PostgreSQL, jamais production) des actions personnel sur un ramassage."""
import datetime, json, os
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
cur.execute(open(os.path.join(MIG, '20270102100000_courier_pickup_transitions.sql')).read())
cur.execute(open(os.path.join(MIG, '20270102300000_pickup_staff_actions.sql')).read())
print("MIGRATIONS APPLIED LOCALLY")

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
shop_b = one("insert into shops(organization_id) values (%s) returning id", (org,))
cust = one("insert into customers(organization_id) values (%s) returning id", (org,))
owner = one("insert into auth.users(email) values ('o@t') returning id")
cashier = one("insert into auth.users(email) values ('c@t') returning id")
courier = one("insert into auth.users(email) values ('k@t') returning id")
emp = one("insert into employees(organization_id, shop_id, full_name) values (%s,%s,'Koffi') returning id", (org, shop))
emp_off = one("insert into employees(organization_id, shop_id, full_name, status) values (%s,%s,'Parti','inactive') returning id", (org, shop))
q("insert into memberships(user_id, organization_id, shop_id, role) values (%s,%s,NULL,'organization_owner')", (owner, org))
q("insert into memberships(user_id, organization_id, shop_id, role) values (%s,%s,%s,'cashier')", (cashier, org, shop))
q("insert into memberships(user_id, organization_id, shop_id, role, employee_id) values (%s,%s,%s,'courier',%s)", (courier, org, shop, emp))
today = datetime.date.today()
def new_task(status='scheduled', bags=2):
    return one("""insert into logistics_tasks(organization_id, shop_id, kind, status, customer_id, customer_name_snapshot,
        customer_phone_snapshot, address, scheduled_date, time_slot, estimated_bags, assigned_employee_id, assigned_employee_name_snapshot)
        values (%s,%s,'pickup',%s,%s,'Awa','+2250700000002','Cocody',%s,'10:00-12:00',%s,%s,'Koffi') returning id""",
        (org, shop, status, cust, today + datetime.timedelta(days=2), bags, emp))
RESCHED = "select public.reschedule_pickup_task(%s,%s,%s,%s,%s,%s,%s,%s)"
CANCEL = "select public.cancel_pickup_task(%s,%s,%s)"
future = today + datetime.timedelta(days=5)

# --- reprogrammation
t1 = new_task()
as_user(owner)
attempt("propriétaire reprogramme (ok)", lambda: q(RESCHED, (t1, 'Cocody Riviera 3', 'Villa bleue', future, '14:00-16:00', 3, 'Sonner deux fois', None))[0][0] and q("select status, time_slot, estimated_bags from logistics_tasks where id=%s", (t1,))[0])
attempt("date passée (attendu 22023)", lambda: q(RESCHED, (t1, 'Cocody', None, today - datetime.timedelta(days=1), '14:00-16:00', 3, None, None)))
attempt("créneau inconnu (attendu 22023)", lambda: q(RESCHED, (t1, 'Cocody', None, future, '23:00-01:00', 3, None, None)))
attempt("adresse vide (attendu 22023)", lambda: q(RESCHED, (t1, '   ', None, future, '14:00-16:00', 3, None, None)))
attempt("sacs hors bornes (attendu 22023)", lambda: q(RESCHED, (t1, 'Cocody', None, future, '14:00-16:00', 0, None, None)))
attempt("coursier inactif (attendu 23514)", lambda: q(RESCHED, (t1, 'Cocody', None, future, '14:00-16:00', 3, None, emp_off)))
attempt("coursier assigné remplacé par un autre (ok)", lambda: q(RESCHED, (t1, 'Cocody', None, future, '14:00-16:00', 3, None, emp))[0][0] is not None)
t_route = new_task(status='en_route')
attempt("tournée en route refusée (attendu 23514)", lambda: q(RESCHED, (t_route, 'Cocody', None, future, '14:00-16:00', 3, None, None)))
t_fail = new_task(status='failed')
attempt("échec reprogrammé repasse programmé (ok)", lambda: q(RESCHED, (t_fail, 'Cocody', None, future, '16:00-18:00', 2, None, None))[0][0] is not None)
print("   statut après reprogrammation:", one("select status from logistics_tasks where id=%s", (t_fail,)))
as_user(cashier)
attempt("caissier reprogramme (ok)", lambda: q(RESCHED, (t1, 'Cocody Riviera 3', None, future, '10:00-12:00', 2, None, None))[0][0] is not None)
as_user(courier)
attempt("coursier ne peut pas reprogrammer (attendu 42501)", lambda: q(RESCHED, (t1, 'Cocody', None, future, '10:00-12:00', 2, None, None)))
anon_uid = None
admin()
org_b = one("insert into organizations default values returning id")
shop_c = one("insert into shops(organization_id) values (%s) returning id", (org_b,))
cust_b = one("insert into customers(organization_id) values (%s) returning id", (org_b,))
t_other = one("insert into logistics_tasks(organization_id, shop_id, kind, status, customer_id, customer_name_snapshot, customer_phone_snapshot, address, scheduled_date, time_slot) values (%s,%s,'pickup','scheduled',%s,'X','+2250700000009','Plateau',%s,'10:00-12:00') returning id", (org_b, shop_c, cust_b, future))
as_user(owner)
attempt("autre organisation refusée (attendu 42501)", lambda: q(RESCHED, (t_other, 'Plateau', None, future, '10:00-12:00', 2, None, None)))
attempt("autre organisation annulation refusée (attendu 42501)", lambda: q(CANCEL, (t_other, 'other', None)))
print("   tâche de l'autre organisation inchangée:", one("select status from logistics_tasks where id=%s", (t_other,)))

# --- annulation
t2 = new_task()
as_user(cashier)
attempt("annulation tournée programmée (ok)", lambda: q(CANCEL, (t2, 'customer_absent', '  sonné sans réponse  '))[0][0] is not None)
print("   statut:", one("select status||' / '||issue_reason||' / '||issue_notes from logistics_tasks where id=%s", (t2,)))
attempt("annulation tournée déjà annulée (attendu 23514)", lambda: q(CANCEL, (t2, 'other', None)))
attempt("motif inconnu (attendu 22023)", lambda: q(CANCEL, (new_task(), 'teleport', None)))
t3 = new_task(status='en_route')
attempt("annulation tournée en route refusée (attendu 23514)", lambda: q(CANCEL, (t3, 'other', None)))
as_user(courier)
attempt("coursier ne peut pas annuler (attendu 42501)", lambda: q(CANCEL, (new_task(), 'other', None)))
admin()
print("audit:", [r[0] for r in q("select action from audit_log where resource_id in (%s,%s,%s) order by created_at", (t1, t2, t_fail))])
