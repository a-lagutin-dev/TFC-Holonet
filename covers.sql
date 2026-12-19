create table public.cover_jobs(
 ticket uuid primary key default gen_random_uuid(), actor uuid not null, article uuid not null,
 faction int not null, created timestamptz not null default now(), claimed boolean not null default false,
 state text not null default 'waiting', preview text, image_url text
);
create index cover_daily on public.cover_jobs(created);
create index cover_article on public.cover_jobs(article);
alter table public.cover_jobs enable row level security;
revoke all on public.cover_jobs from public,anon,authenticated;
alter table public.ai_config add column cover_daily integer not null default 10 check(cover_daily between 0 and 10);

create function public.cover_limit(amount int) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.desk where owner_id=auth.uid()) then raise exception 'Только для владельца'; end if;
 update public.ai_config set cover_daily=amount where id=1;
end $$;
revoke all on function public.cover_limit from public,anon;
grant execute on function public.cover_limit to authenticated;

create function public.cover_claim(token uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update public.cover_jobs set claimed=true where ticket=token and not claimed and state='waiting' and created>now()-interval '30 seconds';
 return found;
end $$;
revoke all on function public.cover_claim from public,authenticated;
grant execute on function public.cover_claim to anon;

create function public.cover_task(who uuid, side_id int, post_id uuid, op text, job_id uuid default null, payload text default null)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare r text; personal int; cfg public.ai_config; mine int; total int; used int; available jsonb; token uuid; today timestamptz:=date_trunc('day',now(),'UTC');
begin
 if who is null or side_id is null or side_id not in (0,1) or post_id is null then raise exception 'Нет доступа'; end if;
 select rank into r from public.staff where uid=who and ban is null;
 if exists(select from public.desk where owner_id=who) then r:='owner'; end if;
 if r is null or r not in ('owner','deputy','full_editor',case when side_id=1 then 'cis_editor' else 'editor' end) or exists(select from public.desk,jsonb_array_elements(posts) p where p->>'id'=post_id::text and p->>'side'<>side_id::text) then raise exception 'Нет доступа';end if;
 personal:=case when r in ('owner','deputy') then 4 else 2 end;
 select * into strict cfg from public.ai_config where id=1 for update;
 if op='finish' then
 update public.cover_jobs set state='ready',preview=payload where ticket=job_id and actor=who and article=post_id and faction=side_id and state='waiting' and claimed and created>now()-interval '2 minutes' and length(payload) between 100 and 4000000;
 if not found then raise exception 'Не удалось сохранить вариант';end if;
 elsif op='fail' then
 update public.cover_jobs set state='failed' where ticket=job_id and actor=who and state='waiting';
 elsif op='fetch' then
 return (select jsonb_build_object('image',preview,'url',image_url) from public.cover_jobs where ticket=job_id and actor=who and article=post_id and faction=side_id and state='ready');
 elsif op='store' then
 update public.cover_jobs set image_url=payload,preview=null where ticket=job_id and actor=who and article=post_id and faction=side_id and state='ready';
 if not found then raise exception 'Нет доступа'; end if;
 end if;
 select count(*),count(*) filter(where actor=who) into total,mine from public.cover_jobs where created>=today and (state='ready' or state='waiting' and created>now()-interval '2 minutes');
 select count(*) into used from public.cover_jobs where article=post_id and (state='ready' or state='waiting' and created>now()-interval '2 minutes');
 if op='generate' then
 update public.cover_jobs set preview=null where created<now()-interval '7 days' and preview is not null and image_url is null;
 if not cfg.active or cfg.cover_daily=0 then raise exception 'Генерация обложек выключена'; end if;
 if mine>=personal then raise exception 'Личный лимит на сегодня исчерпан';end if;
 if used>=2 then raise exception 'У статьи уже есть два варианта';end if;
 if total>=cfg.cover_daily or (select count(*) from public.cover_jobs where created>=today)>=15 then raise exception 'Лимит сайта на сегодня исчерпан';end if;
 if exists(select from public.cover_jobs where actor=who and state='waiting' and created>now()-interval '2 minutes') then raise exception 'Дождитесь предыдущей обложки';end if;
 insert into public.cover_jobs(actor,article,faction) values(who,post_id,side_id) returning ticket into token;
 return jsonb_build_object('ticket',token);
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',ticket,'url',image_url,'image',preview) order by created),'[]') into available from public.cover_jobs where article=post_id and actor=who and faction=side_id and state='ready' and (image_url is not null or preview is not null);
 return jsonb_build_object('mine',greatest(personal-mine,0),'cap',personal,'site',greatest(cfg.cover_daily-total,0),'daily',cfg.cover_daily,'article',greatest(2-used,0),'variants',available,'active',cfg.active);
end $$;
revoke all on function public.cover_task from public,anon,authenticated;
grant execute on function public.cover_task to service_role;
