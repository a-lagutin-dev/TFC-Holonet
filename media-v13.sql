-- Private gateway for the existing delivery queue. No credentials in client code.
do $$ begin
 if not exists(select from vault.secrets where name='holonet_media_internal') then
 perform vault.create_secret(gen_random_uuid()::text||gen_random_uuid()::text,'holonet_media_internal');
 end if;
end $$;

create or replace function public.media_access(actor uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select actor is not null and (exists(select from public.desk where owner_id=actor)
 or exists(select from public.staff where uid=actor and ban is null and rank in ('full_editor','deputy')))
$$;
revoke all on function public.media_access(uuid) from public,anon,authenticated;
grant execute on function public.media_access(uuid) to service_role;

create or replace function public.media_internal(proof text, delivery boolean) returns text
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select from vault.decrypted_secrets where name='holonet_media_internal' and decrypted_secret=proof) then return null; end if;
 if not delivery then return 'ok'; end if;
 return (select decrypted_secret from vault.decrypted_secrets where name='tfc_discord_webhook');
end $$;
revoke all on function public.media_internal(text,boolean) from public,anon,authenticated;
grant execute on function public.media_internal(text,boolean) to service_role;

create or replace function tfc_delivery.media_request(data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare token text; reply record;
begin
 select decrypted_secret into strict token from vault.decrypted_secrets where name='holonet_media_internal';
 perform set_config('http.curlopt_timeout_ms','20000',true);
 select status,content into reply from tfc_transport.http_post(
 'https://brhzpbrkaruyykxecibu.supabase.co/functions/v1/holonet-media'::varchar,
 (data||jsonb_build_object('proof',token))::text::varchar,'application/json'::varchar);
 if reply.status<>200 then return jsonb_build_object('gateway',reply.status); end if;
 return reply.content::jsonb;
end $$;
revoke all on function tfc_delivery.media_request(jsonb) from public,anon,authenticated;
