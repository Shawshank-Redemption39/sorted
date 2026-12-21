-- What the cook says is needed waits for the family's OK before it is ordered.
--
-- The cook tells Sorted on WhatsApp (a tap, a typed line or a voice note) what is missing for
-- today or the next day. It goes on the home's list at once, marked as waiting. The family sees it
-- on Home and taps Approve (or removes a thing). Only approved things go into the 7 pm Zepto cart.
-- Things the family adds themselves need no OK. Everything already on a list stays as it was.
-- No new table: shopping_items already has row level security and its grants.

alter table public.shopping_items
  add column approved_at timestamptz,
  add column approved_by uuid references public.members (id) on delete set null;
comment on column public.shopping_items.approved_at is 'When the family said yes to a thing the cook asked for. Family rows are approved when added.';

update public.shopping_items set approved_at = created_at where approved_at is null;

create or replace function private.approve_family_rows()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.source = 'family' and new.approved_at is null then
    new.approved_at := now();
  end if;
  return new;
end;
$$;
create trigger shopping_items_family_approved before insert or update of source on public.shopping_items
  for each row execute function private.approve_family_rows();

-- A member says yes to the cook's things (all of them, or the ones named).
create or replace function public.approve_cook_items(p_household uuid, p_rows uuid[] default null)
returns int language plpgsql volatile security definer set search_path = ''
as $$
declare n int;
begin
  perform private.require_member(p_household);
  update public.shopping_items
     set approved_at = now(), approved_by = private.my_member_id(p_household)
   where household_id = p_household and approved_at is null and removed_at is null and bought_at is null
     and (p_rows is null or id = any (p_rows));
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.approve_cook_items(uuid, uuid[]) from public, anon;
grant execute on function public.approve_cook_items(uuid, uuid[]) to authenticated, service_role;

-- The 7 pm fill: tomorrow's open, approved list rows that have no cart line yet.
create or replace function public.zepto_srv_list_due(p_household uuid, p_all boolean default false)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'item_id', s.item_id, 'name', s.name, 'for_date', s.for_date,
           'names', coalesce(to_jsonb(i.names), '[]'::jsonb), 'price_per', i.price_per) order by s.needed_by nulls last, s.created_at), '[]'::jsonb)
  from public.shopping_items s left join public.items i on i.id = s.item_id
  where s.household_id = p_household and s.bought_at is null and s.removed_at is null and s.approved_at is not null
    and (p_all or s.for_date is null or s.for_date <= private.today_ist() + 1)
    and not exists (select 1 from public.zepto_cart_lines l where l.list_row = s.id and l.order_id is null and l.removed_at is null);
$$;
revoke execute on function public.zepto_srv_list_due(uuid, boolean) from public, anon, authenticated;
grant execute on function public.zepto_srv_list_due(uuid, boolean) to service_role;

-- home_facts(): each list row says whether it waits for the family's OK ("waiting").
create or replace function public.home_facts(p_household uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare f jsonb := private.home_facts_core(p_household);
begin
  if jsonb_typeof(f -> 'cook') = 'object' then
    f := jsonb_set(f, '{cook,gender}', coalesce(
      (select to_jsonb(l.cook_gender) from public.links l where l.household_id = p_household and l.status = 'active' limit 1), 'null'::jsonb));
    f := jsonb_set(f, '{cook,language}', coalesce(
      (select to_jsonb(c.language) from public.cooks c where c.id = (f -> 'cook' ->> 'id')::uuid), '"hinglish"'::jsonb));
  end if;
  if jsonb_typeof(f -> 'list') = 'array' then
    f := jsonb_set(f, '{list}', coalesce((
      select jsonb_agg(e || jsonb_build_object('waiting', s.id is not null and s.approved_at is null) order by t.ord)
      from jsonb_array_elements(f -> 'list') with ordinality as t(e, ord)
      left join public.shopping_items s on s.id = (e ->> 'id')::uuid), '[]'::jsonb));
  end if;
  return f;
end;
$$;
revoke execute on function public.home_facts(uuid) from public, anon;
grant execute on function public.home_facts(uuid) to authenticated, service_role;
