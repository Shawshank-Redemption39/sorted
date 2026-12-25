-- A new phone number for the same cook keeps what the home knows about them: the salary, the days
-- worked and off, what was paid, and the thanks. Before, a changed (or emptied) number quietly made a
-- new cook who started from zero.
--
-- The same cook means the same name in this home. A new name with a new number is a new cook, who
-- starts fresh as before.
--
-- The home's link moves to the new number instead of the old cook's number being changed: another
-- home may still use the old one, and whoever has the old phone must stop seeing this home. The new
-- number says Haan for itself before the bot tells it anything about the home (a number that
-- already said it for this home needn't again).
create or replace function private.same_name(a text, b text)
returns boolean language sql immutable set search_path = ''
as $$ select coalesce(lower(regexp_replace(trim(a), '\s+', ' ', 'g')) = lower(regexp_replace(trim(b), '\s+', ' ', 'g')), false) $$;
revoke execute on function private.same_name(text, text) from public, anon, authenticated;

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
  v_was public.links;   -- this home's link today
  v_before public.links; -- an older link of this home to the number being saved
  v_link public.links;
  v_new boolean := false;
begin
  perform private.require_admin(p_household);
  if v_has_phone and v_phone is null then
    raise exception 'That phone number doesn''t look right. Use her 10-digit mobile number' using errcode = 'check_violation';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'Add her name' using errcode = 'check_violation';
  end if;

  -- This home's cook today, if any.
  select * into v_was from public.links where household_id = p_household and status = 'active' for update;
  select * into v_current from public.cooks where id = v_was.cook_id;

  if v_phone is not null then
    select * into v_cook from public.cooks where phone = v_phone;
    if v_cook.id is null and v_current.id is not null and v_current.phone is null then
      -- Her number, added later.
      update public.cooks set phone = v_phone where id = v_current.id returning * into v_cook;
    elsif v_cook.id is null then
      insert into public.cooks (phone) values (v_phone) returning * into v_cook;
      v_new := true;
    end if;
  elsif v_current.id is not null and v_current.phone is null then
    v_cook := v_current;
  else
    -- No number yet: a cook only this home knows about.
    insert into public.cooks (phone) values (null) returning * into v_cook;
    v_new := true;
  end if;

  if v_was.cook_id <> v_cook.id and private.same_name(v_was.cook_name, p_name) then
    select * into v_before from public.links where household_id = p_household and cook_id = v_cook.id for update;
    if v_before.id is null or private.same_name(v_before.cook_name, p_name) then
      if v_before.id is not null then
        -- Back to a number this home had for the same cook: the two records become one.
        update public.links set
          monthly_pay_inr = coalesce(monthly_pay_inr, v_before.monthly_pay_inr),
          leave_dates = array(select distinct d from unnest(leave_dates || v_before.leave_dates) d order by d),
          created_at = least(created_at, v_before.created_at)
        where id = v_was.id;
        delete from public.links where id = v_before.id;
      end if;
      update public.links set cook_id = v_cook.id, consent_at = v_before.consent_at, consent_version = v_before.consent_version where id = v_was.id;
      if v_was.consent_at is not null then
        -- Remember only that the old number said Haan, in case a mistyped number is put right.
        insert into public.links (household_id, cook_id, cook_name, status, consent_at, consent_version)
        values (p_household, v_was.cook_id, v_was.cook_name, 'removed', v_was.consent_at, v_was.consent_version);
      end if;
      -- A month or a thank-you both records have stays as the newer record has it.
      delete from public.cook_payments o using public.cook_payments n
      where o.household_id = p_household and o.cook_id = v_cook.id
        and n.household_id = p_household and n.cook_id = v_was.cook_id and n.month = o.month;
      update public.cook_payments set cook_id = v_cook.id where household_id = p_household and cook_id = v_was.cook_id;
      delete from public.cook_thanks o using public.cook_thanks n
      where o.household_id = p_household and o.cook_id = v_cook.id
        and n.household_id = p_household and n.cook_id = v_was.cook_id and n.member_id = o.member_id and n.day = o.day;
      update public.cook_thanks set cook_id = v_cook.id where household_id = p_household and cook_id = v_was.cook_id;
      if v_new then
        -- The language the home set, and the cook's own STOP, still hold.
        update public.cooks set language = v_current.language, no_asking_at = v_current.no_asking_at where id = v_cook.id;
      end if;
    end if;
  end if;

  -- One cook per home in the pilot: any other cook stops getting this home.
  update public.links set status = 'removed' where household_id = p_household and cook_id <> v_cook.id and status = 'active';

  -- The name is this home's own word for her. It never changes what other homes call her.
  insert into public.links (household_id, cook_id, cook_name, status, arrives_at, days_off, meals, added_by)
  values (p_household, v_cook.id, trim(p_name), 'active', coalesce(p_arrives_at, '10:30'), coalesce(p_days_off, '{}'), coalesce(p_meals, '{lunch,dinner}'), private.my_member_id(p_household))
  on conflict (household_id, cook_id) do update
    set status = 'active', cook_name = excluded.cook_name, arrives_at = excluded.arrives_at, days_off = excluded.days_off, meals = excluded.meals
  returning * into v_link;

  update public.households set setup_step = 3 where id = p_household;
  return jsonb_build_object('cook_id', v_cook.id, 'phone', v_cook.phone, 'link_id', v_link.id);
end;
$$;
