-- Feedback about the app now goes to a private Notion page, where the Sorted team reads it.
-- send_app_feedback() still saves each note here first, so nothing is lost if Notion is down;
-- the every-minute worker then copies waiting notes across, including the ones sent before today.

alter table public.app_feedback
  add column tried_at timestamptz,      -- when the worker last took this note to send
  add column forwarded_at timestamptz;  -- when it reached Notion; empty means still waiting
create index app_feedback_waiting on public.app_feedback (created_at) where forwarded_at is null;

-- Hands the worker the oldest waiting notes and holds them for five minutes, so two runs that
-- overlap never send the same note twice and a failed one is tried again later.
create or replace function public.feedback_srv_take(p_limit int default 10)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_notes jsonb;
begin
  with waiting as (
    select f.id from public.app_feedback f
    where f.forwarded_at is null and (f.tried_at is null or f.tried_at < now() - interval '5 minutes')
    order by f.tried_at nulls first, f.created_at
    limit p_limit
    for update skip locked
  ), taken as (
    update public.app_feedback f set tried_at = now() from waiting w where f.id = w.id
    returning f.id, f.household_id, f.member_id, f.screen, f.message, f.created_at
  )
  select jsonb_agg(jsonb_build_object('id', t.id, 'home', h.name, 'person', m.username, 'screen', t.screen,
                                      'message', t.message, 'sent_at', t.created_at) order by t.created_at)
  into v_notes
  from taken t
  join public.households h on h.id = t.household_id
  left join public.members m on m.id = t.member_id;
  return coalesce(v_notes, '[]'::jsonb);
end;
$$;

create or replace function public.feedback_srv_sent(p_id uuid)
returns void language sql volatile security definer set search_path = ''
as $$
  update public.app_feedback set forwarded_at = now() where id = p_id;
$$;

revoke execute on function public.feedback_srv_take(int) from public, anon, authenticated;
revoke execute on function public.feedback_srv_sent(uuid) from public, anon, authenticated;
grant execute on function public.feedback_srv_take(int) to service_role;
grant execute on function public.feedback_srv_sent(uuid) to service_role;
