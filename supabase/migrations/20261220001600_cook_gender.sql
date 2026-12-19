-- The cook is gender neutral unless a home says otherwise.
--
-- A home's admin can say whether its cook is a woman or a man; left empty, the app says
-- "they". Like the cook's name, this is the home's own word, kept on that home's link:
-- another home never sees it, and it is not shown to the cook.

alter table public.links
  add column cook_gender text check (cook_gender in ('female', 'male'));
comment on column public.links.cook_gender is 'What this home said about the cook: female, male, or empty for not said. Only this home sees it.';

create or replace function public.set_cook_gender(p_household uuid, p_gender text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_admin(p_household);
  if p_gender is not null and p_gender not in ('female', 'male') then
    raise exception 'Choose woman, man, or leave it not said' using errcode = 'check_violation';
  end if;
  update public.links set cook_gender = p_gender where household_id = p_household and status = 'active';
  if not found then
    raise exception 'Add your cook first' using errcode = 'check_violation';
  end if;
end;
$$;
revoke execute on function public.set_cook_gender(uuid, text) from public, anon;
grant execute on function public.set_cook_gender(uuid, text) to authenticated, service_role;

-- home_facts() gains cook.gender. The long function itself is kept as it is, under a new
-- name; the public one adds the one field. A later migration that rewrites home_facts must
-- rewrite private.home_facts_core instead (tests/db/cook-gender.test.ts fails otherwise).
alter function public.home_facts(uuid) set schema private;
alter function private.home_facts(uuid) rename to home_facts_core;
revoke execute on function private.home_facts_core(uuid) from public, anon, authenticated;

create function public.home_facts(p_household uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case
    when jsonb_typeof(x.f -> 'cook') = 'object' then
      jsonb_set(x.f, '{cook,gender}', coalesce(
        (select to_jsonb(l.cook_gender) from public.links l where l.household_id = p_household and l.status = 'active' limit 1),
        'null'::jsonb))
    else x.f
  end
  from (select private.home_facts_core(p_household) as f) x;
$$;
revoke execute on function public.home_facts(uuid) from public, anon;
grant execute on function public.home_facts(uuid) to authenticated, service_role;
