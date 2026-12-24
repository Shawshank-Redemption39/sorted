-- The every-minute bot run used to be cut off after 5 seconds, and a run that was only slow was
-- reported as "answered with an error". The run now gets 30 seconds (deploy-bot.yml), and the hourly
-- check says which it was: an error the bot returned, or no answer in time.

create or replace function private.bot_health(p_minutes int default 65)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_since timestamptz := now() - make_interval(mins => p_minutes);
  v_problems text[] := '{}';
  n int;
  v_err text;
begin
  select count(*), max(error) into n, v_err from public.messages
  where direction = 'in' and status = 'failed' and created_at > v_since;
  if n > 0 then
    v_problems := v_problems || format('%s message(s) from a cook could not be understood or answered. Last error: %s', n, coalesce(v_err, 'none given'));
  end if;

  select count(*), max(error) into n, v_err from public.messages
  where direction = 'out' and status = 'failed' and created_at > v_since;
  if n > 0 then
    v_problems := v_problems || format('%s reply(ies) could not be sent on WhatsApp. Last error: %s', n, coalesce(v_err, 'none given'));
  end if;

  select count(*) into n from public.messages
  where status in ('queued', 'processing') and created_at < now() - interval '10 minutes' and attempts < 5;
  if n > 0 then
    v_problems := v_problems || format('%s message(s) have been waiting more than 10 minutes. The every-minute bot run may have stopped.', n);
  end if;

  -- The every-minute wake-up, where the scheduler is installed (it is on Supabase, not in tests).
  if to_regclass('cron.job_run_details') is not null then
    execute $q$select count(*) from cron.job_run_details d join cron.job j on j.jobid = d.jobid
               where j.jobname = 'bot-worker' and d.status = 'failed' and d.start_time > $1$q$ into n using v_since;
    if n > 0 then
      v_problems := v_problems || format('The every-minute bot run failed %s time(s).', n);
    end if;
    execute $q$select count(*) from cron.job_run_details d join cron.job j on j.jobid = d.jobid
               where j.jobname = 'bot-worker' and d.start_time > now() - interval '10 minutes'$q$ into n;
    if n = 0 then
      v_problems := v_problems || 'The every-minute bot run has not run in the last 10 minutes.'::text;
    end if;
  end if;
  if to_regclass('net._http_response') is not null then
    execute $q$select count(*) from net._http_response where created > $1 and status_code <> 200$q$ into n using v_since;
    if n > 0 then
      v_problems := v_problems || format('The bot worker answered with an error %s time(s).', n);
    end if;
    execute $q$select count(*) from net._http_response where created > $1 and status_code is null$q$ into n using v_since;
    if n > 0 then
      v_problems := v_problems || format('The every-minute bot run gave no answer %s time(s). Cooks'' messages are answered separately, so this alone does not mean a reply was missed.', n);
    end if;
  end if;

  return jsonb_build_object('ok', cardinality(v_problems) = 0, 'problems', to_jsonb(v_problems), 'checked_at', now());
end;
$$;
revoke execute on function private.bot_health(int) from public, authenticated;
