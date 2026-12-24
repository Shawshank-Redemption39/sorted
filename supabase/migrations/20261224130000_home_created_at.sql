-- home_facts(): the home's own start time, so Today knows a home's first plan (two cooking days,
-- as setup says) for every member on every phone. It was remembered per phone before.
create or replace function public.home_facts(p_household uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare f jsonb := private.home_facts_core(p_household);
begin
  if jsonb_typeof(f -> 'household') = 'object' then
    f := jsonb_set(f, '{household,created_at}', coalesce(
      (select to_jsonb(h.created_at) from public.households h where h.id = p_household), 'null'::jsonb));
  end if;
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
