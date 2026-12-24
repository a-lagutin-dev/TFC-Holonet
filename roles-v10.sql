do $migration$
declare f record; definition text; updated_count integer:=0;
begin
 for f in select oid from pg_proc where pronamespace='public'::regnamespace and proname in ('holo','ai_start','cover_task','ai_limit','cover_limit') and prokind='f' loop
 definition:=pg_get_functiondef(f.oid);
 definition:=replace(definition,$old$ or (r='editor' and s=0) or (r='cis_editor' and s=1)$old$,$new$$new$);
 definition:=replace(definition,$old$ or r='editor' and x->>'side'='0' or r='cis_editor' and x->>'side'='1'$old$,$new$$new$);
 definition:=replace(definition,$old$,'editor','cis_editor'$old$,$new$$new$);
 definition:=replace(definition,$old$,case when faction=1 then 'cis_editor' else 'editor' end$old$,$new$$new$);
 definition:=replace(definition,$old$,case when side_id=1 then 'cis_editor' else 'editor' end$old$,$new$$new$);
 definition:=replace(definition,$old$Только для владельца$old$,$new$Только для супер администратора$new$);
 if position('cis_editor' in definition)>0 or position('''editor''' in definition)>0 then raise exception 'Unexpected legacy role'; end if;
 if definition<>pg_get_functiondef(f.oid) then
 execute definition;
 updated_count:=updated_count+1;
 end if;
 end loop;
 if updated_count<>5 then raise exception 'Unexpected function versions'; end if;
 alter table public.staff add constraint staff_rank_check check(rank in ('member','moderator','full_editor','deputy'));
end $migration$;
