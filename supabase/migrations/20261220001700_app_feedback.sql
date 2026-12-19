-- Feedback about the app itself: a family member holds a blank part of any screen for three
-- seconds and writes what is on their mind. Each note is saved with the home, the person and
-- the screen they were on. The person who sent it can read it back; no other home can, and the
-- cook never sees it (cook_facts() is not touched). The owner reads all of it in Supabase.

create table public.app_feedback (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid references public.members (id) on delete set null,
  screen text not null check (char_length(screen) between 1 and 200),
  message text not null check (char_length(message) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index app_feedback_home on public.app_feedback (household_id, created_at desc);
comment on table public.app_feedback is 'What family members say about the app, sent from the hold-to-give-feedback pop-up.';

alter table public.app_feedback enable row level security;
revoke all on public.app_feedback from anon, authenticated;
grant select on public.app_feedback to authenticated;
grant all on public.app_feedback to service_role;
create policy "people read the feedback they sent" on public.app_feedback
  for select to authenticated using (member_id = private.my_member_id(household_id));

create or replace function public.send_app_feedback(p_household uuid, p_screen text, p_message text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_member uuid;
  v_text text := btrim(coalesce(p_message, ''));
begin
  perform private.require_member(p_household);
  v_member := private.my_member_id(p_household);
  if v_text = '' then
    raise exception 'Write a few words first' using errcode = 'check_violation';
  end if;
  if char_length(v_text) > 2000 then
    raise exception 'That is too long. Keep it under 2,000 letters' using errcode = 'check_violation';
  end if;
  -- A stuck finger or a script cannot fill the table.
  if (select count(*) from public.app_feedback f where f.member_id = v_member and f.created_at > now() - interval '1 day') >= 30 then
    raise exception 'That is a lot of feedback for one day. Try again tomorrow' using errcode = 'check_violation';
  end if;
  insert into public.app_feedback (household_id, member_id, screen, message)
  values (p_household, v_member, left(coalesce(nullif(btrim(p_screen), ''), '/'), 200), v_text);
end;
$$;
revoke execute on function public.send_app_feedback(uuid, text, text) from public, anon;
grant execute on function public.send_app_feedback(uuid, text, text) to authenticated, service_role;
