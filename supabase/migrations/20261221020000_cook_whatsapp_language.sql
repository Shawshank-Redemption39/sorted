-- The cook's WhatsApp language.
--
-- The cook's language already lives on public.cooks (she sets it in the cook app). WhatsApp now
-- writes in it too: English, or Hinglish for every other choice until those words are written.
-- It can be set three ways: by her in the app, by her on WhatsApp ("English" / "Hinglish"), and
-- by a member of a home she works in. It is her own setting, so it is the same in every home.
--
-- home_facts() gains cook.language so the bot and the family's Settings can read it.
-- No new table: nothing new to protect with row level security.

create or replace function public.home_facts(p_household uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case
    when jsonb_typeof(x.f -> 'cook') = 'object' then
      jsonb_set(
        jsonb_set(x.f, '{cook,gender}', coalesce(
          (select to_jsonb(l.cook_gender) from public.links l where l.household_id = p_household and l.status = 'active' limit 1),
          'null'::jsonb)),
        '{cook,language}', coalesce(
          (select to_jsonb(c.language) from public.cooks c where c.id = (x.f -> 'cook' ->> 'id')::uuid),
          '"hinglish"'::jsonb))
    else x.f
  end
  from (select private.home_facts_core(p_household) as f) x;
$$;
revoke execute on function public.home_facts(uuid) from public, anon;
grant execute on function public.home_facts(uuid) to authenticated, service_role;

-- A member of the home picks the language the cook reads. Only the cook working in that home.
create or replace function public.set_cook_language(p_household uuid, p_language text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_cook uuid;
begin
  perform private.require_member(p_household);
  if p_language is null or p_language not in ('hinglish', 'hi', 'kn', 'te', 'ne', 'bho', 'en') then
    raise exception 'Choose a language from the list' using errcode = 'check_violation';
  end if;
  select l.cook_id into v_cook from public.links l where l.household_id = p_household and l.status = 'active' limit 1;
  if v_cook is null then
    raise exception 'Add your cook first' using errcode = 'check_violation';
  end if;
  update public.cooks set language = p_language where id = v_cook;
end;
$$;
revoke execute on function public.set_cook_language(uuid, text) from public, anon;
grant execute on function public.set_cook_language(uuid, text) to authenticated, service_role;

-- The cook said "English" or "Hinglish" on WhatsApp. Only the bot calls this.
create or replace function public.bot_set_language(p_cook uuid, p_language text)
returns void language sql volatile security definer set search_path = ''
as $$
  update public.cooks set language = p_language where id = p_cook and p_language in ('hinglish', 'en');
$$;
revoke execute on function public.bot_set_language(uuid, text) from public, anon, authenticated;
grant execute on function public.bot_set_language(uuid, text) to service_role;
