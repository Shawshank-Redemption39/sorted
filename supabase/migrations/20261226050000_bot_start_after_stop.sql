-- "Start" after Stop: the bot has to know she stopped it, and be able to undo it. Before this,
-- "start" was read as "cooking has begun" and locked today's menu.
create or replace function public.bot_cook(p_phone text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'cook', (select jsonb_build_object('id', c.id, 'stopped', c.no_asking_at is not null) from public.cooks c where c.phone = p_phone),
    'open_question', (select c.open_question from public.cooks c where c.phone = p_phone),
    'last_home', (select case when c.last_household_id is null then null else jsonb_build_object('household_id', c.last_household_id, 'at', c.last_household_at) end
                  from public.cooks c where c.phone = p_phone),
    'household_ids', coalesce((select jsonb_agg(l.household_id order by l.arrives_at)
                               from public.cooks c join public.links l on l.cook_id = c.id
                               where c.phone = p_phone and l.status = 'active'), '[]')
  );
$$;

create function public.bot_asking_ok(p_cook uuid)
returns void language sql volatile security definer set search_path = ''
as $$ update public.cooks set no_asking_at = null where id = p_cook; $$;
revoke execute on function public.bot_asking_ok(uuid) from public, anon, authenticated;
grant execute on function public.bot_asking_ok(uuid) to service_role;

-- "Moong dal" on its own is the yellow one.
update public.items set names = array['moong dal', 'peeli moong dal'] || names where id = 'moong_dal' and not ('moong dal' = any (names));
