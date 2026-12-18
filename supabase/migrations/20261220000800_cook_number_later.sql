-- The family can set up their cook before she has agreed to use WhatsApp with Sorted:
-- her number can be added later, from Settings. A cook with no number gets no messages.

alter table public.cooks alter column phone drop not null;

create or replace function public.set_cook(
  p_household uuid, p_name text, p_phone text, p_arrives_at time, p_days_off text[], p_meals text[]
)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_has_phone boolean := nullif(trim(coalesce(p_phone, '')), '') is not null;
  v_phone text := private.normalize_phone(p_phone);
  v_current public.cooks;
  v_cook public.cooks;
  v_link public.links;
begin
  perform private.require_admin(p_household);
  if v_has_phone and v_phone is null then
    raise exception 'That phone number doesn''t look right. Use her 10-digit mobile number' using errcode = 'check_violation';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'Add her name' using errcode = 'check_violation';
  end if;

  -- This home's cook today, if any.
  select c.* into v_current
  from public.links l join public.cooks c on c.id = l.cook_id
  where l.household_id = p_household and l.status = 'active'
  limit 1;

  if v_phone is not null then
    select * into v_cook from public.cooks where phone = v_phone;
    if v_cook.id is not null then
      update public.cooks set name = trim(p_name) where id = v_cook.id returning * into v_cook;
    elsif v_current.id is not null and v_current.phone is null then
      -- Her number, added later.
      update public.cooks set name = trim(p_name), phone = v_phone where id = v_current.id returning * into v_cook;
    else
      insert into public.cooks (name, phone) values (trim(p_name), v_phone) returning * into v_cook;
    end if;
  elsif v_current.id is not null and v_current.phone is null then
    update public.cooks set name = trim(p_name) where id = v_current.id returning * into v_cook;
  else
    -- No number yet: a cook only this home knows about.
    insert into public.cooks (name, phone) values (trim(p_name), null) returning * into v_cook;
  end if;

  -- One cook per home in the pilot: any other cook stops getting this home.
  update public.links set status = 'removed' where household_id = p_household and cook_id <> v_cook.id and status = 'active';

  insert into public.links (household_id, cook_id, status, arrives_at, days_off, meals, added_by)
  values (p_household, v_cook.id, 'active', coalesce(p_arrives_at, '10:30'), coalesce(p_days_off, '{}'), coalesce(p_meals, '{lunch,dinner}'), private.my_member_id(p_household))
  on conflict (household_id, cook_id) do update
    set status = 'active', arrives_at = excluded.arrives_at, days_off = excluded.days_off, meals = excluded.meals
  returning * into v_link;

  update public.households set setup_step = 3 where id = p_household;
  return jsonb_build_object('cook_id', v_cook.id, 'phone', v_cook.phone, 'link_id', v_link.id);
end;
$$;
