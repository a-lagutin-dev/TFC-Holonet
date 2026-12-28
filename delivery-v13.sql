create or replace function tfc_delivery.send_card(payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 result:=tfc_delivery.media_request(jsonb_build_object('card',payload));
 if result ? 'gateway' then return '{"status":503}'::jsonb;end if;
 return result;
exception when others then return '{}'::jsonb;
end $$;
revoke all on function tfc_delivery.send_card(jsonb) from public,anon,authenticated;
