create table public.login_windows (
  bucket text primary key, attempts timestamptz[] not null, touched timestamptz not null
);
create index login_windows_expiry on public.login_windows(touched);
create table public.approved_logins (
  sid uuid primary key, account uuid not null, approved_at timestamptz not null default now()
);
alter table public.login_windows enable row level security;
alter table public.approved_logins enable row level security;
revoke all on public.login_windows,public.approved_logins from public,anon,authenticated;
create function public.login_reserve(handle text, network text) returns integer
language plpgsql security definer set search_path='' as $$
declare k text; stamps timestamptz[]; moment timestamptz; window_size interval:=interval '15 minutes';
begin
 if handle is null or handle !~ '^[a-z0-9_]{3,24}$' or network is null or length(network) not between 1 and 150 then raise exception 'Invalid input'; end if;
 delete from public.login_windows where touched < now()-window_size;
 foreach k in array array['ip:'||network,'user:'||handle] loop
   insert into public.login_windows values(k,'{}',clock_timestamp()) on conflict do nothing;
   select attempts into stamps from public.login_windows where bucket=k for update;
   moment:=clock_timestamp();
   stamps:=array(select t from unnest(stamps) t where t>moment-window_size order by t);
   if cardinality(stamps)>=(case when k like 'ip:%' then 25 else 5 end) then
     return greatest(1,ceil(extract(epoch from stamps[1]+window_size-moment))::integer);
   end if;
   update public.login_windows set attempts=array_append(stamps,moment),touched=moment where bucket=k;
 end loop;
 return 0;
end $$;
create function public.login_approve(handle text, account_id uuid, session_key uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.staff s join auth.sessions a on a.user_id=s.uid
 where s.uid=account_id and s.login=handle and s.ban is null and a.id=session_key and handle ~ '^[a-z0-9_]{3,24}$') then return false;end if;
 delete from public.approved_logins where approved_at<now()-interval '30 days';
 insert into public.approved_logins(sid,account) values(session_key,account_id);
 delete from public.login_windows where bucket='user:'||handle;
 return true;
end $$;
revoke all on function public.login_reserve(text,text),public.login_approve(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.login_reserve(text,text),public.login_approve(text,uuid,uuid) to service_role;
create or replace function public.discord_session() returns uuid
language sql stable security definer set search_path='' as $$
 select auth.uid() where auth.uid() is not null and (
 (auth.jwt()->'amr' @> '[{"method":"oauth"}]'::jsonb
 and exists(select from auth.identities where user_id=auth.uid() and provider='discord'))
 or (auth.jwt()->'amr' @> '[{"method":"password"}]'::jsonb and exists(
 select from public.approved_logins l join auth.sessions a on a.id=l.sid and a.user_id=l.account
 where l.account=auth.uid() and l.sid=(auth.jwt()->>'session_id')::uuid and l.approved_at>now()-interval '30 days'))
 )
$$;
revoke all on function public.discord_session() from public,anon;
grant execute on function public.discord_session() to authenticated;
