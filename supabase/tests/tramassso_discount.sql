do $test$
declare
 owner_id uuid:=gen_random_uuid(); client_id uuid:=gen_random_uuid(); employee uuid:=gen_random_uuid();
 b uuid:=gen_random_uuid(); b2 uuid:=gen_random_uuid(); token uuid; version int; nonce uuid; link uuid; ext text:=gen_random_uuid()::text;
begin
 begin
  insert into auth.users(id,email,raw_user_meta_data)
  select u,u::text||'@qa.invalid','{"display_name":"QA test"}'::jsonb from unnest(array[owner_id,client_id,employee]) u;
  insert into public.businesses(id,name,slug,status,onboarding_completed_at)
  values(b,'QA temporary','qa-'||b::text,'active',now()),(b2,'QA other','qa-'||b2::text,'active',now());
  insert into public.business_members(business_id,user_id,role) values(b,owner_id,'owner'),(b2,owner_id,'owner'),(b,employee,'staff');
  select public_token,qr_version into strict token,version from public.wallets where user_id=client_id;
  perform set_config('request.jwt.claim.sub',client_id::text,true);
  execute 'set local role authenticated';
  perform public.join_public_business('qa-'||b::text);
  begin
   perform public.stage_tramassso_link(client_id,ext,'qa');
   raise exception 'FAIL forged link';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  if public.tramassso_discount(b,token,version)->>'status' is distinct from 'unlinked' then raise exception 'FAIL membership'; end if;
  execute 'reset role';
  nonce:=public.stage_tramassso_link(client_id,ext,'qa');
  perform set_config('request.jwt.claim.sub',client_id::text,true);
  execute 'set local role authenticated';
  perform public.my_tramassso_link('confirm',nonce);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  if public.tramassso_discount(b,token,version)->>'status' is distinct from 'pending' then raise exception 'FAIL autoapproval'; end if;
  link:=(public.tramassso_discount(b,token,version)->>'link')::uuid;
  perform set_config('request.jwt.claim.sub',employee::text,true);
  begin
   perform public.tramassso_discount(b,token,version,true,link);
   raise exception 'FAIL staff approval';
  exception when raise_exception then if sqlerrm<>'not_authorized' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  if public.tramassso_discount(b,token,version,true,link)->>'status' is distinct from 'approved' then raise exception 'FAIL approval'; end if;
  if public.tramassso_discount(b2,token,version)->>'status' is distinct from 'pending' then raise exception 'FAIL isolation'; end if;
  perform public.tramassso_approvals(b,link);
  if public.tramassso_discount(b,token,version)->>'status' is distinct from 'pending' then raise exception 'FAIL revoke'; end if;
  perform public.tramassso_discount(b,token,version,true,link);
  perform set_config('request.jwt.claim.sub',client_id::text,true);
  perform public.my_tramassso_link('unlink');
  execute 'reset role';
  if exists(select from private.tramassso_discounts where link_id=link) then raise exception 'FAIL unlink'; end if;
  raise exception using errcode='ZX001',message='rollback_test_fixtures';
 exception when sqlstate 'ZX001' then null;
 end;
end;
$test$;
select 'PASS rolled back' result;
