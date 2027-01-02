import os
HERE = os.path.dirname(os.path.abspath(__file__))
import psycopg2, json, datetime
from psycopg2.extras import DictCursor
c = psycopg2.connect(host="/tmp/pgdata", dbname="postgres", user="postgres"); c.autocommit = True
cur = c.cursor(cursor_factory=DictCursor)
cur.execute(open('/tmp/pgrun_reset.sql').read() if False else "drop schema if exists public cascade; create schema public; grant usage on schema public to public;")
cur.execute(open(os.path.join(HERE, 'stub_base.sql')).read())
cur.execute(open('/home/user/GOOGLEPRESS/supabase/migrations/20270101200000_pickup_acceptance_atomic.sql').read())
print("MIGRATION APPLIED LOCALLY")

def q(sql, args=()):
    cur.execute(sql, args); 
    try: return cur.fetchall()
    except psycopg2.ProgrammingError: return None

org1, org2 = q("insert into organizations default values returning id")[0][0], q("insert into organizations default values returning id")[0][0]
shop1 = q("insert into shops(organization_id) values (%s) returning id", (org1,))[0][0]
shop2 = q("insert into shops(organization_id) values (%s) returning id", (org2,))[0][0]
cust1 = q("insert into customers(organization_id) values (%s) returning id", (org1,))[0][0]
owner1 = q("insert into auth.users(email) values ('owner1@t') returning id")[0][0]
owner2 = q("insert into auth.users(email) values ('owner2@t') returning id")[0][0]
q("insert into memberships(user_id, organization_id, shop_id, role) values (%s,%s,%s,'organization_owner')", (owner1, org1, None))
q("insert into memberships(user_id, organization_id, shop_id, role) values (%s,%s,%s,'organization_owner')", (owner2, org2, None))

today = datetime.date.today()
def new_req(date=None, slot='10:00-12:00', shop=shop1, org=org1):
    d = date or (today + datetime.timedelta(days=3))
    return q("""insert into pickup_requests(organization_id, shop_id, customer_id, contact_name, contact_phone_display, address, requested_date, requested_time_slot, estimated_bags, status, source, idempotency_key)
      values (%s,%s,%s,'Awa','+2250700000000','Cocody',%s,%s,2,'pending','customer_portal',%s) returning id""", (org, shop, cust1, d, slot, str(uuid.uuid4())))[0][0]
import uuid

def as_user(uid):
    cur.execute("select set_config('request.jwt.claims', %s, false)", (json.dumps({"sub": str(uid), "role": "authenticated"}),))
    cur.execute("set role authenticated")
def anon():
    cur.execute("reset role"); cur.execute("select set_config('request.jwt.claims', '{}', false)")

def attempt(label, fn):
    try:
        out = fn(); print(f"OK   {label}: {out}")
        return out
    except psycopg2.Error as e:
        print(f"ERR  {label}: {e.pgcode} {str(e).strip().splitlines()[0][:90]}")
        c.rollback() if False else None
        return None

r1 = new_req()
as_user(owner1)
attempt("review(confirmed) doit être refusé", lambda: q("select status from review_pickup_request(%s,'confirmed',null)", (r1,)))
attempt("accept #1", lambda: q("select status, converted_task_id is not null from accept_pickup_request(%s,'ok')", (r1,)))
attempt("accept #2 (idempotent)", lambda: q("select status from accept_pickup_request(%s,null)", (r1,)))
anon()
print("tasks for r1:", q("select count(*) from logistics_tasks where id=(select converted_task_id from pickup_requests where id=%s)", (r1,))[0][0])
print("notif probe rows for r1 (confirmed):", q("select count(*) from notif_probe where request_id=%s and status='confirmed'", (r1,))[0][0])
print("audit rows:", q("select count(*) from audit_log where resource_id=%s and action='pickup_request.confirmed'", (r1,))[0][0])

# capacité : 8 places au total sur le créneau
ids = [new_req() for _ in range(7)]
as_user(owner1)
for i in ids: attempt("accept (remplissage)", lambda i=i: q("select status from accept_pickup_request(%s,null)", (i,)))
r9 = new_req()
attempt("accept 9e sur créneau plein (attendu 23514)", lambda: q("select status from accept_pickup_request(%s,null)", (r9,)))

# isolation : owner2 ne peut pas accepter une demande de shop1
as_user(owner2)
r_iso = new_req(slot='14:00-16:00')
attempt("owner2 accepte demande shop1 (attendu 42501)", lambda: q("select status from accept_pickup_request(%s,null)", (r_iso,)))
anon()
# date passée
as_user(owner1)
r_past = new_req(date=today - datetime.timedelta(days=1), slot='08:00-10:00')
attempt("date passée (attendu 22023)", lambda: q("select status from accept_pickup_request(%s,null)", (r_past,)))
# needs_info sans note
attempt("needs_info sans note (attendu 22023)", lambda: q("select status from review_pickup_request(%s,'needs_info',null)", (r_past,)))
r_info = new_req(slot='14:00-16:00')
attempt("needs_info avec note", lambda: q("select status from review_pickup_request(%s,'needs_info','Photo du sac ?')", (r_info,)))
# needs_info puis accept : possible
attempt("accept après needs_info (créneau plein attendu 23514, sinon OK)", lambda: q("select status from accept_pickup_request(%s,null)", (r_info,)))
# refus
r_rej = new_req(slot='16:00-18:00')
attempt("rejected", lambda: q("select status from review_pickup_request(%s,'rejected','Zone non desservie')", (r_rej,)))
attempt("accept après rejet (attendu 23514)", lambda: q("select status from accept_pickup_request(%s,null)", (r_rej,)))
anon()
attempt("sans session (attendu 42501)", lambda: q("select status from accept_pickup_request(%s,null)", (new_req(slot='18:00-20:00'),)))
print("tasks on 10:00-12:00 for shop1 (attendu 8):", q("select count(*) from logistics_tasks where shop_id=%s and time_slot='10:00-12:00' and kind='pickup'", (shop1,))[0][0])
