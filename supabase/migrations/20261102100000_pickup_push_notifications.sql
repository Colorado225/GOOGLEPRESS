-- Notifications push du gérant dès qu'une demande de ramassage en ligne arrive,
-- même application fermée.
--
-- NE PAS APPLIQUER sans validation explicite de l'opérateur. Prérequis côté
-- projet (voir docs/CLIENT-LINK-DEPLOYMENT.md, section « Alertes push ») :
--   - secrets Vault « pickup_push_url » (URL de la fonction pickup-push) et
--     « pickup_push_secret » (secret partagé, vérifié par la fonction) ;
--   - la fonction pickup-push déployée avec les mêmes secrets et les clés VAPID.
-- Tant que les secrets Vault n'existent pas, le trigger ne fait rien.

create extension if not exists pg_net with schema extensions;

create or replace function public.notify_pickup_request_push()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, vault
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url
  from vault.decrypted_secrets where name = 'pickup_push_url';
  select decrypted_secret into v_secret
  from vault.decrypted_secrets where name = 'pickup_push_secret';

  if v_url is null or v_secret is null then
    return new;
  end if;

  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-push-secret', v_secret
    ),
    body := jsonb_build_object('request_id', new.id, 'shop_id', new.shop_id)
  );
  return new;
exception when others then
  -- Une panne d'alerte ne doit jamais bloquer l'enregistrement de la demande.
  return new;
end;
$$;

revoke all on function public.notify_pickup_request_push() from public, anon, authenticated;

drop trigger if exists pickup_requests_push_notify on public.pickup_requests;
create trigger pickup_requests_push_notify
after insert on public.pickup_requests
for each row execute function public.notify_pickup_request_push();
