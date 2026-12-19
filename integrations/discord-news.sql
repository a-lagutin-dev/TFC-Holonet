-- Fresh installations only, after schema.sql and schedule.sql.
-- Provision tfc_discord_webhook separately in Supabase Vault.
-- The live installation already has this schema. Do not replay on production.
-- Pause with cron.alter_job for tfc-discord. Inspect tfc_delivery.outbox for status.
create schema tfc_delivery;
revoke all on schema tfc_delivery from public,anon,authenticated;
create table tfc_delivery.outbox(
 post_id text primary key,
 state text not null default 'pending',
 created timestamptz not null default now(), due timestamptz not null default now(),
 attempts integer not null default 0, http_status int, message_id text
);
alter table tfc_delivery.outbox enable row level security;
revoke all on tfc_delivery.outbox from public,anon,authenticated;

create function tfc_delivery.capture() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into tfc_delivery.outbox(post_id,state)
 select x->>'id',case when x->>'side'='1' and x->>'cat'='5' then 'excluded' else 'pending' end
 from jsonb_array_elements(new.posts) x where x->>'status'='live' and x->>'id' is not null
 on conflict do nothing;
 return new;
end $$;
create trigger tfc_first_publication after update of posts on public.desk
for each row when (old.posts is distinct from new.posts) execute function tfc_delivery.capture();
insert into tfc_delivery.outbox(post_id,state)
select x->>'id','archive' from public.desk,jsonb_array_elements(posts) x where x->>'status'='live'
union select post->>'id','archive' from public.history where post->>'status'='live'
on conflict do nothing;

create function tfc_delivery.card(p jsonb) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('allowed_mentions',jsonb_build_object('parse','[]'::jsonb),'embeds',
 jsonb_build_array(jsonb_build_object(
 'author',jsonb_build_object('name',case when p->>'side'='1' then 'Вестник Независимых Систем' else 'Голос Корусанта' end),
 'title',left(p->>'title',125),'description',left(p->>'lead',280),
 'url','https://tfc-holonet.github.io/#'||case when p->>'side'='1' then 'cis' else 'rep' end||'/post/'||(p->>'id'),
 'color',case when p->>'side'='1' then 14430535 else 3644399 end,
 'footer',jsonb_build_object('text','TFC HoloNet • '||coalesce(p->>'stamp','')||' CRS')
 )||case when p->>'img' ~ '^img/[0-5][.]webp([?]v=[0-9]+)?$' then
 jsonb_build_object('image',jsonb_build_object('url','https://tfc-holonet.github.io/'||(p->>'img')))
 when p->>'img' ~ '^https://[a-zA-Z0-9.-]+/[^[:space:]<>]+$' and length(p->>'img')<=1024 then
 jsonb_build_object('image',jsonb_build_object('url',p->>'img')) else '{}'::jsonb end))
$$;

create schema tfc_transport;
revoke all on schema tfc_transport from public,anon,authenticated;
create extension http schema tfc_transport;
revoke all on all functions in schema tfc_transport from public,anon,authenticated;
create function tfc_delivery.send_card(payload jsonb) returns jsonb language plpgsql security definer set search_path='tfc_transport','pg_catalog' as $$
declare hook text; reply record;
begin
 select decrypted_secret into strict hook from vault.decrypted_secrets where name='tfc_discord_webhook';
 if hook !~ '^https://discord[.]com/api/webhooks/[0-9]+/[a-zA-Z0-9_-]+$' then raise exception 'Invalid webhook';end if;
 perform set_config('http.curlopt_timeout_ms','10000',true);
 select status,content into reply from tfc_transport.http_post((hook||'?wait=true')::varchar,payload::text::varchar,'application/json'::varchar);
 return jsonb_build_object('status',reply.status,'message',case when reply.status=200 then reply.content::jsonb->>'id' end);
exception when others then return '{}'::jsonb;
end $$;

create or replace function tfc_delivery.dispatch() returns void language plpgsql security definer set search_path='' as $$
declare q record; p jsonb; result jsonb; code int;
begin
 if not pg_try_advisory_xact_lock(304421658) then return; end if;
 for q in select * from tfc_delivery.outbox where state='pending' and due<=now() order by created,post_id limit 3 for update loop
 select x into p from public.desk,jsonb_array_elements(posts) x where x->>'id'=q.post_id and x->>'status'='live'
 and not (x->>'side'='1' and x->>'cat'='5');
 if p is null then
 delete from tfc_delivery.outbox where post_id=q.post_id;
 continue;
 end if;
 result:=tfc_delivery.send_card(tfc_delivery.card(p));
 code:=(result->>'status')::int;
 update tfc_delivery.outbox set
 state=case when code between 200 and 299 then 'sent'
 when (code=429 or code between 500 and 599) and attempts<3 then 'pending'
 when code is null then 'unknown' else 'failed' end,
 attempts=attempts+1,due=now()+interval '1 minute'*(attempts+1),
 http_status=code,message_id=result->>'message' where post_id=q.post_id;
 end loop;
end $$;
revoke all on all functions in schema tfc_delivery from public,anon,authenticated;
select cron.schedule('tfc-discord','* * * * *','select tfc_delivery.dispatch()');
