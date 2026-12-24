create table if not exists public.desk(id int primary key check(id=1),owner_id uuid,rev int default 0,posts jsonb default '[]',settings jsonb default '{}');
insert into public.desk(id) values(1) on conflict do nothing;
create table if not exists public.staff(uid uuid primary key,login text unique,rank text default 'member' check (rank in ('member','moderator','full_editor','deputy')),ban text);
create table if not exists public.mail(id bigint generated always as identity primary key,uid uuid,side int,kind text,msg text,sent timestamptz default now());
create table if not exists public.history(id bigint generated always as identity primary key,post jsonb,changed timestamptz default now());
alter table public.desk enable row level security;
alter table public.staff enable row level security;
alter table public.mail enable row level security;
alter table public.history enable row level security;
revoke all on public.desk,public.staff,public.mail,public.history from anon,authenticated;
create or replace function public.holo_discord(account_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'display',left(nullif(trim(identity_data#>>'{custom_claims,global_name}'),''),64),
 'username',left(coalesce(nullif(identity_data->>'full_name',''),regexp_replace(identity_data->>'name','#0$','')),64),
 'avatar',case when identity_data->>'avatar_url' ~ '^https://cdn[.]discordapp[.]com/(embed/)?avatars/[a-zA-Z0-9_./?=&-]+$' then identity_data->>'avatar_url' end)
 from auth.identities where provider='discord' and user_id=account_id limit 1
$$;
revoke all on function public.holo_discord(uuid) from public,anon,authenticated;
create or replace function public.discord_session() returns uuid
language sql stable security definer set search_path='' as $$
 select auth.uid() where auth.uid() is not null
 and auth.jwt()->'amr' @> '[{"method":"oauth"}]'::jsonb
 and exists(select from auth.identities where user_id=auth.uid() and provider='discord')
$$;
revoke all on function public.discord_session() from public,anon;
grant execute on function public.discord_session() to authenticated;
create or replace function public.holo(action text, data jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); d public.desk; r text:='guest'; s int:=(data->>'side')::int; p jsonb:=data->'post'; oldpost jsonb; target uuid; name text; manager boolean; editor boolean; blocked text;
begin
select * into d from public.desk where id=1 for update;
if u is not null then
if public.discord_session() is distinct from u then raise exception 'Войдите через Discord'; end if;
select coalesce((select login from public.staff where uid=u),'discord:'||left(md5(u::text),16)) into name;
insert into public.staff(uid,login) values(u,name) on conflict(uid) do nothing;
select rank,ban into r,blocked from public.staff where uid=u;
if d.owner_id=u then r:='owner'; elsif blocked is not null then raise exception 'Блокировка: %',blocked; end if;
end if;
manager:=r in ('owner','deputy');
editor:=manager or r='full_editor';
if action='read' then
return jsonb_build_object('role',r,'login',name,'profile',public.holo_discord(u),'discord',exists(select 1 from auth.identities where user_id=u and provider='discord'),'rev',d.rev,'settings',d.settings,'posts',coalesce((select jsonb_agg(x) from jsonb_array_elements(d.posts) x where x->>'status'='live' or manager or r='full_editor'),'[]'));
end if;
if u is null or s is null or s not in(0,1) then raise exception 'Нет доступа'; end if;
if action='mail' then
if (select count(*) from public.mail where uid=u and sent>now()-interval '10 minutes')>=3 then raise exception 'Не более 3 обращений за 10 минут'; end if;
if coalesce(length(trim(data->>'msg')),0) not between 1 and 3000 or coalesce(data->>'kind','') not in ('contact','suggest') then raise exception 'Проверьте текст'; end if;
insert into public.mail(uid,side,kind,msg) values(u,s,data->>'kind',data->>'msg');
elsif action='people' and manager then
return (select jsonb_agg(jsonb_build_object('login',login,'rank',rank,'ban',ban,'profile',public.holo_discord(uid)) order by login) from public.staff where uid is distinct from d.owner_id);
elsif action='role' and manager then
select uid into target from public.staff where login=data->>'login';
if target is null or target=u or target=d.owner_id or coalesce(data->>'rank','') not in ('member','full_editor','moderator','deputy') or (r='deputy' and (data->>'rank'='deputy' or exists(select from public.staff where uid=target and rank='deputy'))) then raise exception 'Нет доступа'; end if;
update public.staff set rank=data->>'rank',ban=nullif(trim(left(data->>'ban',250)),'') where uid=target;
elsif action='inbox' and (editor or r='moderator') then
return (select jsonb_agg(jsonb_build_object('kind',kind,'msg',msg,'login',login) order by sent desc) from public.mail join public.staff using(uid) where side=s);
elsif action='history' and editor then
return (select jsonb_agg(post order by id desc) from public.history where post->>'id'=data->>'id' and (post->>'side')::int=s);
elsif action='save' and editor then
if d.rev is distinct from (data->>'rev')::int then raise exception 'Конфликт версий. Скопируйте текст и обновите страницу'; end if;
if not coalesce(jsonb_typeof(p)='object' and jsonb_typeof(p->'side')='number' and p->>'side'=s::text and p->>'id' ~ '^[0-9a-f-]{36}$' and jsonb_typeof(p->'cat')='number' and p->>'cat' ~ '^[0-5]$' and p->>'status' in ('draft','live','scheduled') and length(trim(p->>'title')) between 1 and 125 and length(p->>'body') between 1 and 40000 and length(p->>'lead') between 1 and 280 and length(p->>'stamp') between 1 and 30 and (p->>'img'='' or p->>'img' ~ '^img/[0-5][.]webp[?]v=[23]$' or p->>'img' like 'https://%') and (p->>'link'='' or p->>'link' like 'https://%') and length(p::text)<100000,false) then raise exception 'Проверьте поля и HTTPS-ссылки'; end if;
if p->>'status'='scheduled' and coalesce((p->>'due')::timestamptz,now())<=now() then raise exception 'Укажите будущее время'; end if;
select x into oldpost from jsonb_array_elements(d.posts) x where x->>'id'=p->>'id';
if oldpost is not null then
if oldpost->>'side'<>s::text then raise exception 'Нет доступа'; end if;
insert into public.history(post) values(oldpost);
end if;
update public.desk set posts=jsonb_build_array(p)||coalesce((select jsonb_agg(x) from jsonb_array_elements(posts) x where x->>'id'<>p->>'id'),'[]'),rev=rev+1 where id=1;
else raise exception 'Нет доступа'; end if;
return 'true'::jsonb;
end $$;
revoke all on function public.holo(text,jsonb) from public;
grant execute on function public.holo(text,jsonb) to anon,authenticated;
create or replace function public.release_due() returns void language sql security definer set search_path='' as $$
update public.desk set posts=(select jsonb_agg(case when x->>'status'='scheduled' then case when (x->>'due')::timestamptz<=now() then x||'{"status":"live"}' else x end else x end) from jsonb_array_elements(posts) x),rev=rev+1 where exists(select from jsonb_array_elements(posts) x where case when x->>'status'='scheduled' then (x->>'due')::timestamptz<=now() else false end);
$$;
revoke all on function public.release_due() from public,anon,authenticated;
