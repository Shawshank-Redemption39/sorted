-- One Zepto account serves one home.
--
-- The real cart lives on the Zepto account (the phone number used to sign in), not on the Sorted
-- home. Two homes on one Zepto account share that cart: what one home's evening fill adds, the
-- other home is billed for. So when a home connects a Zepto account that another home already
-- uses, the newer home keeps it and the older home is disconnected, with a note in its feed.
--
-- Zepto gives no account id, so the account is known by its saved addresses: two connections
-- that share a saved address are the same account.

alter table private.zepto_connections add column if not exists account_addresses text[] not null default '{}';
update private.zepto_connections set account_addresses = array[address_id] where address_id is not null and account_addresses = '{}';

-- Disconnect a home because its Zepto account now belongs to another home. Nothing about the other home is said.
create or replace function public.zepto_srv_release(p_household uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  delete from private.zepto_connections where household_id = p_household;
  delete from private.zepto_signins where household_id = p_household;
  update public.zepto_cart_lines set removed_at = now() where household_id = p_household and order_id is null and removed_at is null;
  perform private.add_event(p_household, 'zepto', 'Zepto disconnected here',
    'This Zepto account was connected to another Sorted home, and one Zepto account can serve only one home. Connect a different Zepto account to order from this home.');
end;
$$;

-- This home says which Zepto account it is on (by the account's saved addresses). Every other home
-- on the same account is disconnected. Returns how many homes that was, and the cart lines they had open, so the
-- server can take them out of the shared Zepto cart.
create or replace function public.zepto_srv_claim(p_household uuid, p_addresses text[])
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_lines jsonb;
  v_homes int := 0;
  r record;
begin
  update private.zepto_connections set account_addresses = p_addresses where household_id = p_household;
  select coalesce(jsonb_agg(jsonb_build_object('variant_id', l.variant_id, 'store_product_id', l.store_product_id, 'product_name', l.product_name,
           'pack', l.pack, 'price_paise', l.price_paise, 'image', l.image, 'quantity', l.quantity)), '[]'::jsonb)
    into v_lines
  from public.zepto_cart_lines l
  join private.zepto_connections c on c.household_id = l.household_id
  where c.household_id <> p_household and c.account_addresses && p_addresses and l.order_id is null and l.removed_at is null;
  for r in select c.household_id from private.zepto_connections c where c.household_id <> p_household and c.account_addresses && p_addresses loop
    perform public.zepto_srv_release(r.household_id);
    v_homes := v_homes + 1;
  end loop;
  return jsonb_build_object('homes', v_homes, 'lines', v_lines);
end;
$$;

revoke execute on function public.zepto_srv_release(uuid), public.zepto_srv_claim(uuid, text[]) from public, anon, authenticated;
grant execute on function public.zepto_srv_release(uuid), public.zepto_srv_claim(uuid, text[]) to service_role;

-- Homes already sharing an account today: the one connected last keeps it.
do $$
declare r record;
begin
  for r in
    select c.household_id from private.zepto_connections c
    where exists (select 1 from private.zepto_connections n
                  where n.household_id <> c.household_id and n.account_addresses && c.account_addresses and n.connected_at > c.connected_at)
  loop
    perform public.zepto_srv_release(r.household_id);
  end loop;
end $$;
