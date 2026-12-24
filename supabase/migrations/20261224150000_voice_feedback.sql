-- Feedback about the app can now be a voice note. The recording waits in a private table that the
-- app cannot read, until the every-minute worker has put it (and its words) in the team's Notion
-- table. Then the recording is deleted here, so voices are not kept in two places.

alter table public.app_feedback
  add column voice_seconds int check (voice_seconds between 1 and 60), -- empty for a typed note
  drop constraint app_feedback_message_check,
  add constraint app_feedback_message_check
    check (char_length(message) <= 2000 and (voice_seconds is not null or char_length(message) >= 1));

create table private.app_feedback_voice (
  feedback_id uuid primary key references public.app_feedback (id) on delete cascade,
  wav bytea not null
);
comment on table private.app_feedback_voice is 'Voice notes about the app, only until they reach Notion.';
alter table private.app_feedback_voice enable row level security;
revoke all on private.app_feedback_voice from public, anon, authenticated;

-- p_wav: base64 of a WAV file, 16,000 samples a second, one channel, 16 bits (32,000 bytes a second).
create or replace function public.send_voice_feedback(p_household uuid, p_screen text, p_wav text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_member uuid;
  v_wav bytea;
  v_id uuid;
begin
  perform private.require_member(p_household);
  v_member := private.my_member_id(p_household);
  -- 61 seconds at most: the app stops at 60, give or take a moment.
  if char_length(coalesce(p_wav, '')) > 2700000 then
    raise exception 'That voice note is too long. Keep it under a minute' using errcode = 'check_violation';
  end if;
  begin
    v_wav := decode(coalesce(p_wav, ''), 'base64');
  exception when others then
    v_wav := ''::bytea;
  end;
  if octet_length(v_wav) <= 44 or substring(v_wav from 1 for 4) <> 'RIFF'::bytea or substring(v_wav from 9 for 4) <> 'WAVE'::bytea then
    raise exception 'That recording did not work. Please record it again' using errcode = 'check_violation';
  end if;
  if octet_length(v_wav) > 44 + 61 * 32000 then
    raise exception 'That voice note is too long. Keep it under a minute' using errcode = 'check_violation';
  end if;
  -- The same daily limit as typed notes, and fewer voice notes, because they are big.
  if (select count(*) >= 30 or count(f.voice_seconds) >= 15 from public.app_feedback f
      where f.member_id = v_member and f.created_at > now() - interval '1 day') then
    raise exception 'That is a lot of feedback for one day. Try again tomorrow' using errcode = 'check_violation';
  end if;
  insert into public.app_feedback (household_id, member_id, screen, message, voice_seconds)
  values (p_household, v_member, left(coalesce(nullif(btrim(p_screen), ''), '/'), 200), '',
          least(60, greatest(1, round((octet_length(v_wav) - 44) / 32000.0)::int)))
  returning id into v_id;
  insert into private.app_feedback_voice (feedback_id, wav) values (v_id, v_wav);
end;
$$;
revoke execute on function public.send_voice_feedback(uuid, text, text) from public, anon;
grant execute on function public.send_voice_feedback(uuid, text, text) to authenticated, service_role;

-- As before, and says which notes are voice notes.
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
    returning f.id, f.household_id, f.member_id, f.screen, f.message, f.voice_seconds, f.created_at
  )
  select jsonb_agg(jsonb_build_object('id', t.id, 'home', h.name, 'person', m.username, 'screen', t.screen,
                                      'message', t.message, 'voice_seconds', t.voice_seconds,
                                      'sent_at', t.created_at) order by t.created_at)
  into v_notes
  from taken t
  join public.households h on h.id = t.household_id
  left join public.members m on m.id = t.member_id;
  return coalesce(v_notes, '[]'::jsonb);
end;
$$;

-- One recording at a time, so ten waiting voice notes never fill the worker's memory.
create or replace function public.feedback_srv_voice(p_id uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select encode(v.wav, 'base64') from private.app_feedback_voice v where v.feedback_id = p_id;
$$;

create or replace function public.feedback_srv_sent(p_id uuid)
returns void language sql volatile security definer set search_path = ''
as $$
  update public.app_feedback set forwarded_at = now() where id = p_id;
  delete from private.app_feedback_voice where feedback_id = p_id;
$$;

revoke execute on function public.feedback_srv_voice(uuid) from public, anon, authenticated;
grant execute on function public.feedback_srv_voice(uuid) to service_role;
