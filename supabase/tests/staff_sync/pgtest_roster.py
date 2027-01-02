import psycopg2, json, os
HERE=os.path.dirname(os.path.abspath(__file__))
from psycopg2.extras import DictCursor
c = psycopg2.connect(host="/tmp/pgdata", dbname="postgres", user="postgres"); c.autocommit = True
cur = c.cursor(cursor_factory=DictCursor)
cur.execute("drop schema if exists public cascade; create schema public; grant usage on schema public to public;")
cur.execute(open(HERE+'/stub_base.sql').read())
cur.execute(open(HERE+'/stub_roster.sql').read())
cur.execute(open(HERE+'/../../migrations/20270102200000_employee_roster_sync.sql').read())
print("ROSTER MIGRATION APPLIED LOCALLY")
def q(sql,args=()):
    cur.execute(sql,args)
    try: return cur.fetchall()
    except psycopg2.ProgrammingError: return None
def one(sql,args=()): return q(sql,args)[0][0]
org=one("insert into organizations default values returning id")
shop=one("insert into shops(organization_id) values (%s) returning id",(org,))
shop_b=one("insert into shops(organization_id) values (%s) returning id",(org,))
owner=one("insert into auth.users(email) values ('o@t') returning id")
cashier=one("insert into auth.users(email) values ('c@t') returning id")
q("insert into memberships(user_id, organization_id, shop_id, role) values (%s,%s,%s,'organization_owner')",(owner,org,None))
q("insert into memberships(user_id, organization_id, shop_id, role) values (%s,%s,%s,'cashier')",(cashier,org,shop))
def as_user(uid):
    cur.execute("select set_config('request.jwt.claims', %s, false)",(json.dumps({"sub":str(uid),"role":"authenticated"}),))
    cur.execute("set role authenticated")
def anon():
    cur.execute("reset role"); cur.execute("select set_config('request.jwt.claims','{}',false)")
def attempt(label,fn):
    try:
        out=fn(); print(f"OK   {label}: {out}"); return out
    except psycopg2.Error as e:
        print(f"ERR  {label}: {e.pgcode} {str(e).strip().splitlines()[0][:80]}"); return None
SYNC="select public.sync_employee_roster(%s,%s,%s,%s,%s,%s,%s,%s)"
as_user(owner)
id1=attempt("création Koffi", lambda: q(SYNC,(shop,'emp-1','Koffi','+2250700000001','Coursier','active',None,None))[0][0])
id1b=attempt("rejeu même emp-1 (idempotent, même id)", lambda: q(SYNC,(shop,'emp-1','Koffi N.','+2250700000001','Coursier','active',None,None))[0][0])
cur.execute("reset role")
print("  même identifiant serveur:", id1==id1b, "| nombre de fiches:", one("select count(*) from employees where legacy_id='emp-1'"))
attempt("statut leave", lambda: q(SYNC,(shop,'emp-1','Koffi N.',None,'Coursier','leave',None,None))[0][0])
attempt("poste vide (attendu 22023)", lambda: q(SYNC,(shop,'emp-2','Awa',None,' ','active',None,None)))
attempt("statut inconnu (attendu 22023)", lambda: q(SYNC,(shop,'emp-2','Awa',None,'Coursier','fired',None,None)))
attempt("nom vide (attendu 22023)", lambda: q(SYNC,(shop,'emp-2','  ',None,'Coursier','active',None,None)))
attempt("autre boutique par propriétaire (ok, même org)", lambda: q(SYNC,(shop_b,'emp-1','Koffi','','Coursier','active',None,None))[0][0])
as_user(cashier)
attempt("caissier refusé (attendu 42501)", lambda: q(SYNC,(shop,'emp-3','Yao',None,'Coursier','active',None,None)))
anon()
attempt("sans session (attendu 42501)", lambda: q(SYNC,(shop,'emp-4','Yao',None,'Coursier','active',None,None)))
cur.execute("reset role")
print("fiches boutique A:", one("select count(*) from employees where shop_id=%s",(shop,)), "| boutique B:", one("select count(*) from employees where shop_id=%s",(shop_b,)))
