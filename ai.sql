create table public.ai_usage(
 ticket uuid primary key default gen_random_uuid(),
 editor uuid not null, created timestamptz not null default now(),
 claimed boolean not null default false, success boolean);
create table public.ai_config(id int primary key check(id=1), active boolean not null default false, daily int not null default 40 check(daily between 0 and 40));
insert into public.ai_config(id) values(1);
alter table public.ai_usage enable row level security;
alter table public.ai_config enable row level security;
revoke all on public.ai_usage,public.ai_config from public,anon,authenticated;
create function public.ai_limit(amount int) returns void language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.desk where owner_id=auth.uid()) then
 update public.ai_config set daily=amount;
 else raise exception 'Только для владельца'; end if;
end $$;
revoke all on function public.ai_limit from public,anon;
grant execute on function public.ai_limit to authenticated;

create function public.ai_start(actor uuid, faction int, source_id text) returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg public.ai_config; item jsonb; token uuid;
begin
 if faction is null or faction not in(0,1) or not (
 exists(select from public.desk where owner_id=actor) or
 exists(select from public.staff where uid=actor and ban is null and rank in ('deputy','full_editor',case when faction=1 then 'cis_editor' else 'editor' end))
 ) then raise exception 'Нет доступа'; end if;
 select * into strict cfg from public.ai_config where id=1 for update;
 if not cfg.active or cfg.daily=0 then raise exception 'ИИ пока выключен'; end if;
 if source_id is not null then
 select x into item from public.desk d,jsonb_array_elements(d.posts) x where x->>'id'=source_id and x->>'status'='live' and x->>'side'='0' and faction=1;
 if item is null then raise exception 'Недоступный источник'; end if;
 end if;
 delete from public.ai_usage where created<now()-interval '2 days';
 if exists(select from public.ai_usage where editor=actor and created>now()-interval '20 seconds') then raise exception 'Подождите 20 секунд'; end if;
 if (select count(*) from public.ai_usage where created>=date_trunc('day',now(),'UTC') and (success or (success is null and created>now()-interval '2 minutes')))>=cfg.daily or
 (select count(*) from public.ai_usage where created>=date_trunc('day',now(),'UTC'))>=60 then raise exception 'Дневной лимит исчерпан'; end if;
 insert into public.ai_usage(editor) values(actor) returning ticket into token;
 return jsonb_build_object('ticket',token,'source',left(concat_ws(E'\n',item->>'title',item->>'lead',item->>'body'),4000));
end $$;
create function public.ai_claim(token uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update public.ai_usage set claimed=true where ticket=token and not claimed and success is null and created>now()-interval '30 seconds';
 return found;
end $$;
create function public.ai_finish(token uuid,ok boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update public.ai_usage set success=ok where ticket=token and success is null and (not ok or claimed) and created>now()-interval '2 minutes';
 return found;
end $$;
revoke all on function public.ai_start,public.ai_finish,public.ai_claim from public,anon,authenticated;
grant execute on function public.ai_start,public.ai_finish to service_role;
grant execute on function public.ai_claim to anon;
