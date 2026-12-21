-- Only the trusted code exchange can stage a link. No matching by email.
create table private.tramassso_pending (
 user_id uuid primary key references auth.users on delete cascade,
 challenge uuid not null default gen_random_uuid(),
 external_id text not null, username text not null,
 expires_at timestamptz not null default now() + interval '5 minutes'
);
create table private.tramassso_links (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null unique references auth.users on delete cascade,
 external_id text not null unique, username text not null,
 linked_at timestamptz not null default now()
);
create table private.tramassso_discounts (
 business_id uuid not null references public.businesses on delete cascade,
 link_id uuid not null references private.tramassso_links on delete cascade,
 approved_by uuid references auth.users on delete set null,
 approved_at timestamptz not null default now(),
 primary key (business_id,link_id)
);
create index tramassso_discounts_link on private.tramassso_discounts(link_id);
revoke all on private.tramassso_pending, private.tramassso_links, private.tramassso_discounts from public, anon, authenticated;

create function public.stage_tramassso_link(account uuid, identity_id text, handle text)
returns uuid language plpgsql security definer set search_path='' as $$
declare nonce uuid;
begin
 if nullif(trim(identity_id),'') is null or nullif(trim(handle),'') is null then raise exception 'missing_identity'; end if;
 delete from private.tramassso_pending where expires_at<=now();
 insert into private.tramassso_pending(user_id,external_id,username) values(account,identity_id,handle)
 on conflict (user_id) do update set external_id=excluded.external_id,username=excluded.username,
 challenge=excluded.challenge,expires_at=excluded.expires_at returning challenge into nonce;
 return nonce;
end $$;
revoke all on function public.stage_tramassso_link(uuid,text,text) from public,anon,authenticated;
grant execute on function public.stage_tramassso_link(uuid,text,text) to service_role;

create function public.my_tramassso_link(action text default 'read', nonce uuid default null)
returns text language plpgsql security definer set search_path='' as $$
declare me uuid := auth.uid(); pending private.tramassso_pending%rowtype;
begin
 if me is null then raise exception 'authentication_required'; end if;
 if action='confirm' then
  delete from private.tramassso_pending where user_id=me and challenge=nonce and expires_at>now() returning * into pending;
  if not found then raise exception 'link_expired'; end if;
  insert into private.tramassso_links(user_id,external_id,username) values(me,pending.external_id,pending.username);
 elsif action='unlink' then
  delete from private.tramassso_pending where user_id=me;
  delete from private.tramassso_links where user_id=me;
 elsif action is distinct from 'read' then raise exception 'invalid_action';
 end if;
 return (select username from private.tramassso_links where user_id=me);
end $$;

-- A decision is bound to the exact link scanned. Re-linking cannot inherit it.
create function public.tramassso_discount(shop uuid, token uuid, version integer,
 decision boolean default null, expected_link uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account uuid; link uuid; manager boolean; approved boolean;
begin
 if auth.uid() is null or not private.is_business_member(shop)
 or not exists(select 1 from public.businesses where id=shop and status='active') then raise exception 'not_authorized'; end if;
 select w.user_id into account from public.wallets w where w.public_token=token and w.qr_version=version for share;
 if account is null then raise exception 'invalid_wallet'; end if;
 manager := private.is_business_manager(shop) and account<>auth.uid();
 select l.id into link from private.tramassso_links l where l.user_id=account for update;
 if decision is not null then
  if not manager or link is null or link is distinct from expected_link then raise exception 'not_authorized'; end if;
  if decision then
   insert into private.tramassso_discounts(business_id,link_id,approved_by) values(shop,link,auth.uid()) on conflict do nothing;
  else
   delete from private.tramassso_discounts where business_id=shop and link_id=link;
  end if;
 end if;
 approved := exists(select 1 from private.tramassso_discounts where business_id=shop and link_id=link);
 return jsonb_build_object('status',case when link is null then 'unlinked' when approved then 'approved' else 'pending' end,
 'link',case when manager then link end);
end $$;

-- Managers can withdraw a grant even when the customer is no longer present.
create function public.tramassso_approvals(shop uuid, withdraw uuid default null)
returns table(link uuid, customer text, since timestamptz) language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_business_manager(shop) then raise exception 'not_authorized'; end if;
 if withdraw is not null then
  delete from private.tramassso_discounts d where d.business_id=shop and d.link_id=withdraw;
 end if;
 return query select d.link_id, 'BN-'||upper(left(w.public_token::text,4))||'-'||upper(right(w.public_token::text,4)), d.approved_at
 from private.tramassso_discounts d join private.tramassso_links l on l.id=d.link_id
 join public.wallets w on w.user_id=l.user_id where d.business_id=shop order by d.approved_at desc;
end $$;
revoke all on function public.my_tramassso_link(text,uuid),public.tramassso_discount(uuid,uuid,integer,boolean,uuid),public.tramassso_approvals(uuid,uuid) from public,anon;
grant execute on function public.my_tramassso_link(text,uuid),public.tramassso_discount(uuid,uuid,integer,boolean,uuid),public.tramassso_approvals(uuid,uuid) to authenticated;
