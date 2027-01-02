import psycopg2, json, hashlib, os
HERE=os.path.dirname(os.path.abspath(__file__))
from psycopg2.extras import DictCursor
c = psycopg2.connect(host="/tmp/pgdata", dbname="postgres", user="postgres"); c.autocommit = True
cur = c.cursor(cursor_factory=DictCursor)
cur.execute("drop schema if exists public cascade; create schema public; grant usage on schema public to public;")
cur.execute(open(HERE+'/stub_base.sql').read())
cur.execute(open(HERE+'/stub_roster.sql').read())
cur.execute(open(HERE+'/stub_invite.sql').read())
cur.execute(open(HERE+'/../../migrations/20270102200000_employee_roster_sync.sql').read())
cur.execute(open(HERE+'/../../migrations/20270102210000_courier_invitation_accept.sql').read())
print("INVITE MIGRATION APPLIED LOCALLY")
def q(sql,args=()):
    cur.execute(sql,args)
    try: return cur.fetchall()
    except psycopg2.ProgrammingError: return None
def one(sql,args=()): return q(sql,args)[0][0]
def as_user(uid):
    cur.execute("reset role"); cur.execute("select set_config('request.jwt.claims', %s, false)",(json.dumps({"sub":str(uid),"role":"authenticated"}),)); cur.execute("set role authenticated")
def admin(): cur.execute("reset role")
def attempt(label,fn):
    try:
        out=fn(); print(f"OK   {label}: {out}"); return out
    except psycopg2.Error as e:
        print(f"ERR  {label}: {e.pgcode} {str(e).strip().splitlines()[0][:90]}"); return None
h=lambda t: hashlib.sha256(t.encode()).hexdigest()
admin()
org=one("insert into organizations default values returning id")
shop=one("insert into shops(organization_id) values (%s) returning id",(org,))
shop_b=one("insert into shops(organization_id) values (%s) returning id",(org,))
owner=one("insert into auth.users(email) values ('o@t') returning id")
manager=one("insert into auth.users(email) values ('m@t') returning id")
courier=one("insert into auth.users(email) values ('Koffi@Pressing.ci') returning id")
other=one("insert into auth.users(email) values ('autre@t') returning id")
q("insert into memberships(user_id, organization_id, shop_id, role) values (%s,%s,NULL,'organization_owner')",(owner,org))
q("insert into memberships(user_id, organization_id, shop_id, role) values (%s,%s,%s,'shop_manager')",(manager,org,shop))
emp=one("insert into employees(organization_id, shop_id, legacy_id, full_name, position, status) values (%s,%s,'emp-k','Koffi','Coursier','active') returning id",(org,shop))
emp_off=one("insert into employees(organization_id, shop_id, legacy_id, full_name, position, status) values (%s,%s,'emp-x','Absent','Coursier','leave') returning id",(org,shop))
T1="tok-courier-1"; T2="tok-courier-2"; T3="tok-other"; T4="tok-expire"
CREATE="select public.create_staff_invitation(%s,%s,%s,%s)"
ACCEPT="select public.accept_staff_invitation(%s)"
as_user(owner)
attempt("owner crée invitation Koffi", lambda: q(CREATE,(shop,emp,'Koffi@Pressing.ci',h(T1)))[0][0])
attempt("renvoi: nouvelle invitation remplace la précédente (ok)", lambda: q(CREATE,(shop,emp,'koffi@pressing.ci',h(T2)))[0][0])
attempt("fiche en congé (attendu 23514)", lambda: q(CREATE,(shop,emp_off,'x@t.ci',h(T3))))
attempt("fiche d'une autre boutique (attendu 22023)", lambda: q(CREATE,(shop_b,emp,'x@t.ci',h(T3))))
attempt("e-mail invalide (attendu 22023)", lambda: q(CREATE,(shop,emp,'pas-un-mail',h(T3))))
attempt("empreinte invalide (attendu 22023)", lambda: q(CREATE,(shop,emp,'x@t.ci','ABC')))
as_user(manager)
attempt("gérant ne peut pas inviter autre boutique (attendu 42501)", lambda: q(CREATE,(shop_b,emp,'x@t.ci',h(T3))))
as_user(other)
attempt("mauvais e-mail accepte (attendu 42501)", lambda: q(ACCEPT,(h(T2),)))
as_user(courier)
attempt("ancien jeton après renvoi (attendu 22023 révoquée)", lambda: q(ACCEPT,(h(T1),)))
as_user(courier)
attempt("courier accepte le nouveau jeton (ok)", lambda: q(ACCEPT,(h(T2),))[0][0])
attempt("rejeu même jeton (attendu 22023 déjà utilisée)", lambda: q(ACCEPT,(h(T2),)))
admin()
print("  membership:", q("select role, status, employee_id = %s as linked from memberships where user_id=%s",(emp,courier)))
as_user(courier)
attempt("acceptation sans jeton connu (attendu 22023)", lambda: q(ACCEPT,(h("nope"),)))
admin()
# expired invitation
inv=one("insert into invitations(organization_id,shop_id,email,role,token_hash,expires_at,employee_id) values (%s,%s,'exp@t.ci','courier',%s,now()-interval '1 hour',%s) returning id",(org,shop,h(T4),emp))
exp_user=one("insert into auth.users(email) values ('exp@t.ci') returning id")
as_user(exp_user)
attempt("invitation expirée (attendu 22023)", lambda: q(ACCEPT,(h(T4),)))
admin()
# employee deactivated after invite
q("update employees set status='inactive' where id=%s",(emp_off,))
inv2=one("insert into invitations(organization_id,shop_id,email,role,token_hash,expires_at,employee_id) values (%s,%s,'off@t.ci','courier',%s,now()+interval '1 day',%s) returning id",(org,shop,h("tok-off"),emp_off))
off_user=one("insert into auth.users(email) values ('off@t.ci') returning id")
as_user(off_user)
attempt("fiche désactivée après invitation (attendu 23514)", lambda: q(ACCEPT,(h("tok-off"),)))
# second user trying to take the already linked employee
admin()

admin()
q("update invitations set revoked_at=now() where token_hash=%s",(h(T4),))
q("insert into invitations(organization_id,shop_id,email,role,token_hash,expires_at,employee_id) values (%s,%s,'dup2@t.ci','courier',%s,now()+interval '1 day',%s)",(org,shop,h("tok-dup2"),emp))
dup2=one("insert into auth.users(email) values ('dup2@t.ci') returning id")
as_user(dup2)
attempt("fiche déjà liée à un autre compte (attendu 23505)", lambda: q(ACCEPT,(h("tok-dup2"),)))
admin()
print("liens actifs sur la fiche:", one("select count(*) from memberships where employee_id=%s and status<>'disabled'",(emp,)))
