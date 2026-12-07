-- Greenline Landscape Co. — weather-aware scheduling
-- Tables, policies, and scheduled jobs. Function bodies follow at the end of this file.

create table if not exists public.greenline_jobs (
  id uuid primary key default gen_random_uuid(),
  job_code text not null unique,
  customer_label text not null,
  service text not null,
  wind_sensitive boolean not null default false,
  slot_offset integer not null check (slot_offset between 0 and 6),
  slot_time text not null default '9:00am',
  sort_order integer not null default 0,
  baseline_date date,
  scheduled_date date,
  badge text not null default 'pending' check (badge in ('pending','go','watch','reschedule')),
  rain_probability integer,
  wind_mph numeric(5,1),
  temp_high_f numeric(5,1),
  temp_low_f numeric(5,1),
  weather_code integer,
  forecast_summary text,
  forecast_checked_at timestamptz,
  proposed_new_date date,
  proposed_summary text,
  dispatch_status text not null default 'scheduled' check (dispatch_status in ('scheduled','flagged','approved')),
  approved_at timestamptz,
  approved_original_date date,
  approved_new_date date,
  notify_status text,
  sheet_logged_at timestamptz,
  last_reset_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.greenline_forecast_days (
  forecast_date date primary key,
  rain_probability integer,
  precip_in numeric(6,3),
  wind_mph numeric(5,1),
  gust_mph numeric(5,1),
  temp_high_f numeric(5,1),
  temp_low_f numeric(5,1),
  weather_code integer,
  fetched_at timestamptz not null default now()
);

create table if not exists private.greenline_forecast_fetches (
  id bigserial primary key,
  request_id bigint,
  source text not null default 'cron',
  status text not null default 'requested',
  requested_at timestamptz not null default now(),
  applied_at timestamptz,
  note text
);

-- One send per job per original scheduled date. The daily reset removes
-- send records from earlier days so the demo can be approved again.
create table if not exists private.greenline_reschedule_sends (
  id bigserial primary key,
  job_id uuid not null references public.greenline_jobs(id) on delete cascade,
  original_date date not null,
  status text not null,
  sent_at timestamptz,
  request_id bigint,
  created_at timestamptz not null default now(),
  unique (job_id, original_date)
);

alter table public.greenline_jobs enable row level security;
alter table public.greenline_forecast_days enable row level security;
alter table private.greenline_forecast_fetches enable row level security;
alter table private.greenline_reschedule_sends enable row level security;

-- Public read only. All writes go through security-definer functions.
create policy greenline_jobs_public_read on public.greenline_jobs for select to anon, authenticated using (true);
create policy greenline_forecast_days_public_read on public.greenline_forecast_days for select to anon, authenticated using (true);
grant select on public.greenline_jobs to anon, authenticated;
grant select on public.greenline_forecast_days to anon, authenticated;

alter publication supabase_realtime add table public.greenline_jobs;
alter publication supabase_realtime add table public.greenline_forecast_days;

-- pg_cron (UTC): daily reset + forecast request at 10:00 UTC (4:00 AM CST);
-- apply completed forecast responses every 5 minutes. Neither sends notices.
select cron.schedule('greenline-daily-reset-and-forecast', '0 10 * * *', $$select private.greenline_daily_reset(); select private.greenline_request_forecast('cron-daily');$$);
select cron.schedule('greenline-apply-forecasts', '*/5 * * * *', $$select private.greenline_apply_forecasts();$$);

CREATE OR REPLACE FUNCTION private.greenline_apply_forecasts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  fr private.greenline_forecast_fetches%rowtype;
  resp net._http_response%rowtype;
  d jsonb;
  n integer;
  applied integer := 0;
  i integer;
begin
  for fr in
    select * from private.greenline_forecast_fetches
    where status = 'requested'
    order by requested_at
  loop
    select * into resp from net._http_response where id = fr.request_id;
    if resp.id is null then
      if fr.requested_at < now() - interval '15 minutes' then
        update private.greenline_forecast_fetches set status = 'failed', note = 'no response after 15 minutes' where id = fr.id;
      end if;
      continue;
    end if;

    if coalesce(resp.timed_out, false) or resp.error_msg is not null or coalesce(resp.status_code, 0) <> 200 then
      update private.greenline_forecast_fetches
        set status = 'failed', note = left(coalesce(resp.error_msg, 'http ' || coalesce(resp.status_code::text, '?')), 200)
      where id = fr.id;
      continue;
    end if;

    begin
      d := (resp.content::jsonb) -> 'daily';
    exception when others then
      d := null;
    end;

    if d is null or jsonb_typeof(d -> 'time') <> 'array' then
      update private.greenline_forecast_fetches set status = 'failed', note = 'unexpected forecast payload' where id = fr.id;
      continue;
    end if;

    n := jsonb_array_length(d -> 'time');
    for i in 0..n - 1 loop
      insert into public.greenline_forecast_days as t
        (forecast_date, rain_probability, precip_in, wind_mph, gust_mph, temp_high_f, temp_low_f, weather_code, fetched_at)
      values (
        (d -> 'time' ->> i)::date,
        (d -> 'precipitation_probability_max' ->> i)::integer,
        (d -> 'precipitation_sum' ->> i)::numeric,
        (d -> 'wind_speed_10m_max' ->> i)::numeric,
        (d -> 'wind_gusts_10m_max' ->> i)::numeric,
        (d -> 'temperature_2m_max' ->> i)::numeric,
        (d -> 'temperature_2m_min' ->> i)::numeric,
        (d -> 'weather_code' ->> i)::integer,
        resp.created
      )
      on conflict (forecast_date) do update set
        rain_probability = excluded.rain_probability,
        precip_in = excluded.precip_in,
        wind_mph = excluded.wind_mph,
        gust_mph = excluded.gust_mph,
        temp_high_f = excluded.temp_high_f,
        temp_low_f = excluded.temp_low_f,
        weather_code = excluded.weather_code,
        fetched_at = excluded.fetched_at;
    end loop;

    delete from public.greenline_forecast_days where forecast_date < private.greenline_today() - 1;

    update private.greenline_forecast_fetches set status = 'applied', applied_at = now() where id = fr.id;
    applied := applied + 1;
  end loop;

  perform private.greenline_recompute_jobs();
  return applied;
end;
$function$


CREATE OR REPLACE FUNCTION private.greenline_badge(p_rain integer, p_wind numeric, p_wind_sensitive boolean)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_rain is null and p_wind is null then 'pending'
    when coalesce(p_rain, 0) >= 60 then 'reschedule'
    when coalesce(p_wind_sensitive, false) and coalesce(p_wind, 0) > 25 then 'reschedule'
    when coalesce(p_rain, 0) >= 40 then 'watch'
    when coalesce(p_wind_sensitive, false) and coalesce(p_wind, 0) >= 20 then 'watch'
    else 'go'
  end;
$function$


CREATE OR REPLACE FUNCTION private.greenline_daily_reset()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  today date := private.greenline_today();
begin
  delete from private.greenline_reschedule_sends s
  using public.greenline_jobs j
  where s.job_id = j.id
    and (j.last_reset_on is distinct from today)
    and (s.created_at at time zone 'America/New_York')::date < today;

  update public.greenline_jobs set last_reset_on = today where last_reset_on is distinct from today;
  perform private.greenline_recompute_jobs();
end;
$function$


CREATE OR REPLACE FUNCTION private.greenline_recompute_jobs()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  today date := private.greenline_today();
  j public.greenline_jobs%rowtype;
  f public.greenline_forecast_days%rowtype;
  eff date;
  is_approved boolean;
  new_badge text;
  proposed date;
  v_proposed_summary text;
  cand public.greenline_forecast_days%rowtype;
  i integer;
begin
  for j in select * from public.greenline_jobs order by sort_order loop
    is_approved := j.dispatch_status = 'approved'
      and j.approved_at is not null
      and (j.approved_at at time zone 'America/New_York')::date = today
      and j.approved_new_date is not null;

    if is_approved then
      eff := j.approved_new_date;
    else
      eff := today + j.slot_offset;
    end if;

    select * into f from public.greenline_forecast_days where forecast_date = eff;

    new_badge := private.greenline_badge(f.rain_probability, f.wind_mph, j.wind_sensitive);

    proposed := null;
    v_proposed_summary := null;
    if new_badge = 'reschedule' and not is_approved then
      for i in 1..7 loop
        select * into cand from public.greenline_forecast_days where forecast_date = eff + i;
        if cand.forecast_date is not null
           and private.greenline_badge(cand.rain_probability, cand.wind_mph, j.wind_sensitive) = 'go' then
          proposed := cand.forecast_date;
          v_proposed_summary := private.greenline_weather_text(cand.weather_code)
            || ', ' || coalesce(cand.rain_probability::text, '?') || '% rain, wind up to '
            || coalesce(round(cand.wind_mph)::text, '?') || ' mph';
          exit;
        end if;
      end loop;
    end if;

    update public.greenline_jobs g set
      baseline_date = today + g.slot_offset,
      scheduled_date = eff,
      badge = case when is_approved then private.greenline_badge(f.rain_probability, f.wind_mph, g.wind_sensitive) else new_badge end,
      rain_probability = f.rain_probability,
      wind_mph = f.wind_mph,
      temp_high_f = f.temp_high_f,
      temp_low_f = f.temp_low_f,
      weather_code = f.weather_code,
      forecast_summary = case when f.forecast_date is null then null else
        private.greenline_weather_text(f.weather_code)
        || ', ' || coalesce(f.rain_probability::text, '?') || '% rain, wind up to '
        || coalesce(round(f.wind_mph)::text, '?') || ' mph, high '
        || coalesce(round(f.temp_high_f)::text, '?') || '°F' end,
      forecast_checked_at = coalesce(f.fetched_at, g.forecast_checked_at),
      proposed_new_date = proposed,
      proposed_summary = v_proposed_summary,
      dispatch_status = case
        when is_approved then 'approved'
        when new_badge = 'reschedule' then 'flagged'
        else 'scheduled' end,
      approved_at = case when is_approved then g.approved_at else null end,
      approved_original_date = case when is_approved then g.approved_original_date else null end,
      approved_new_date = case when is_approved then g.approved_new_date else null end,
      notify_status = case when is_approved then g.notify_status else null end,
      sheet_logged_at = case when is_approved then g.sheet_logged_at else null end,
      updated_at = now()
    where g.id = j.id;
  end loop;
end;
$function$


CREATE OR REPLACE FUNCTION private.greenline_request_forecast(p_source text DEFAULT 'cron'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  req bigint;
begin
  select net.http_get(
    url := 'https://api.open-meteo.com/v1/forecast',
    params := jsonb_build_object(
      'latitude', '35.9940',
      'longitude', '-78.8986',
      'daily', 'weather_code,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max,temperature_2m_max,temperature_2m_min',
      'temperature_unit', 'fahrenheit',
      'wind_speed_unit', 'mph',
      'precipitation_unit', 'inch',
      'timezone', 'America/New_York',
      'forecast_days', '16'
    ),
    headers := jsonb_build_object('Accept', 'application/json'),
    timeout_milliseconds := 15000
  ) into req;

  insert into private.greenline_forecast_fetches (request_id, source, status)
  values (req, coalesce(p_source, 'cron'), 'requested');
  return req;
end;
$function$


CREATE OR REPLACE FUNCTION private.greenline_send_reschedule(p_job_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  j public.greenline_jobs%rowtype;
  already private.greenline_reschedule_sends%rowtype;
  sent_last_hour integer;
  hook_url text;
  hook_secret text;
  req_id bigint;
begin
  select * into j from public.greenline_jobs where id = p_job_id;
  if j.id is null or j.dispatch_status <> 'approved' then
    return 'not_approved';
  end if;

  select * into already from private.greenline_reschedule_sends
  where job_id = j.id and original_date = j.approved_original_date;

  if already.id is not null and already.status in ('sent', 'skipped_duplicate') then
    return 'duplicate';
  end if;

  select count(*)::integer into sent_last_hour
  from private.greenline_reschedule_sends
  where status = 'sent' and sent_at > now() - interval '1 hour';

  if sent_last_hour >= 5 then
    insert into private.greenline_reschedule_sends (job_id, original_date, status)
    values (j.id, j.approved_original_date, 'skipped_rate_limit')
    on conflict (job_id, original_date) do update set status = 'skipped_rate_limit', sent_at = null, request_id = null;
    update public.greenline_jobs set notify_status = 'skipped_rate_limit', sheet_logged_at = null, updated_at = now() where id = j.id;
    return 'skipped_rate_limit';
  end if;

  select decrypted_secret into hook_url from vault.decrypted_secrets where name = 'repair_log_apps_script_url';
  select decrypted_secret into hook_secret from vault.decrypted_secrets where name = 'repair_log_apps_script_secret';
  if hook_url is null or hook_url = '' or hook_secret is null or hook_secret = '' then
    update public.greenline_jobs set notify_status = 'failed', updated_at = now() where id = j.id;
    return 'missing_hook';
  end if;

  select net.http_post(
    url := hook_url,
    body := jsonb_build_object(
      'secret', hook_secret,
      'type', 'reschedule',
      'logged_at', to_char((now() at time zone 'America/Chicago'), 'YYYY-MM-DD FMHH12:MI AM') || ' CT',
      'job_id', j.job_code,
      'customer', j.customer_label,
      'service', j.service,
      'original_date', to_char(j.approved_original_date, 'Dy, Mon FMDD, YYYY'),
      'forecast_summary', coalesce(j.forecast_summary, ''),
      'rain_probability', coalesce(j.rain_probability::text, '') || '%',
      'proposed_new_date', to_char(j.approved_new_date, 'Dy, Mon FMDD, YYYY'),
      'status', 'approved'
    ),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 10000
  ) into req_id;

  insert into private.greenline_reschedule_sends (job_id, original_date, status, sent_at, request_id)
  values (j.id, j.approved_original_date, 'sent', now(), req_id)
  on conflict (job_id, original_date) do update
    set status = 'sent', sent_at = now(), request_id = excluded.request_id;

  update public.greenline_jobs set notify_status = 'queued', sheet_logged_at = null, updated_at = now() where id = j.id;
  return 'queued';
end;
$function$


CREATE OR REPLACE FUNCTION private.greenline_today()
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select (now() at time zone 'America/New_York')::date;
$function$


CREATE OR REPLACE FUNCTION private.greenline_weather_text(code integer)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when code is null then 'Forecast'
    when code = 0 then 'Clear'
    when code = 1 then 'Mostly clear'
    when code = 2 then 'Partly cloudy'
    when code = 3 then 'Overcast'
    when code in (45, 48) then 'Fog'
    when code in (51, 53, 55) then 'Drizzle'
    when code in (56, 57) then 'Freezing drizzle'
    when code in (61, 63) then 'Rain'
    when code = 65 then 'Heavy rain'
    when code in (66, 67) then 'Freezing rain'
    when code in (71, 73, 75, 77) then 'Snow'
    when code in (80, 81) then 'Rain showers'
    when code = 82 then 'Heavy rain showers'
    when code in (85, 86) then 'Snow showers'
    when code = 95 then 'Thunderstorms'
    when code in (96, 99) then 'Thunderstorms with hail'
    else 'Mixed conditions'
  end;
$function$


CREATE OR REPLACE FUNCTION public.approve_greenline_reschedule(p_job_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  j public.greenline_jobs%rowtype;
  code text := upper(btrim(coalesce(p_job_code, '')));
  approvals_last_hour integer;
  send_result text;
begin
  perform private.greenline_apply_forecasts();

  select * into j from public.greenline_jobs where job_code = code for update;
  if j.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if j.dispatch_status = 'approved' then
    return jsonb_build_object('ok', false, 'error', 'already_approved', 'new_date', j.approved_new_date);
  end if;
  if j.dispatch_status <> 'flagged' or j.badge <> 'reschedule' then
    return jsonb_build_object('ok', false, 'error', 'not_flagged');
  end if;
  if j.proposed_new_date is null then
    return jsonb_build_object('ok', false, 'error', 'no_proposed_date');
  end if;

  select count(*)::integer into approvals_last_hour
  from public.greenline_jobs
  where approved_at > now() - interval '1 hour';
  if approvals_last_hour >= 10 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  update public.greenline_jobs set
    dispatch_status = 'approved',
    approved_at = now(),
    approved_original_date = j.scheduled_date,
    approved_new_date = j.proposed_new_date,
    scheduled_date = j.proposed_new_date,
    updated_at = now()
  where id = j.id;

  send_result := private.greenline_send_reschedule(j.id);
  perform private.greenline_recompute_jobs();

  select * into j from public.greenline_jobs where id = j.id;
  return jsonb_build_object(
    'ok', true,
    'job_code', j.job_code,
    'original_date', j.approved_original_date,
    'new_date', j.approved_new_date,
    'send_result', send_result
  );
end;
$function$


CREATE OR REPLACE FUNCTION public.get_greenline_notice_status(p_job_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  j public.greenline_jobs%rowtype;
  s private.greenline_reschedule_sends%rowtype;
  resp net._http_response%rowtype;
  sheet_status text;
  body_ok boolean := false;
  code text := upper(btrim(coalesce(p_job_code, '')));
begin
  select * into j from public.greenline_jobs where job_code = code;
  if j.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if j.dispatch_status <> 'approved' then
    return jsonb_build_object(
      'ok', true,
      'job_code', j.job_code,
      'dispatch_status', j.dispatch_status,
      'sheet_status', 'not_approved',
      'sheet_logged_at', null,
      'email_status', 'not_sent'
    );
  end if;

  select * into s from private.greenline_reschedule_sends
  where job_id = j.id and original_date = j.approved_original_date;

  if s.request_id is not null then
    select * into resp from net._http_response where id = s.request_id;
  end if;

  if s.id is null then
    sheet_status := 'not_recorded';
  elsif s.status = 'skipped_rate_limit' then
    sheet_status := 'skipped';
  elsif s.request_id is null then
    sheet_status := 'queued';
  elsif resp.id is null then
    sheet_status := 'queued';
  elsif coalesce(resp.timed_out, false) or resp.error_msg is not null or coalesce(resp.status_code, 0) >= 400 then
    sheet_status := 'failed';
  else
    begin
      body_ok := coalesce((resp.content::jsonb ->> 'ok')::boolean, false)
        and coalesce(resp.content::jsonb ->> 'type', '') = 'reschedule';
    exception when others then
      body_ok := false;
    end;
    sheet_status := case when resp.status_code = 200 and body_ok then 'sent' else 'failed' end;
  end if;

  return jsonb_build_object(
    'ok', true,
    'job_code', j.job_code,
    'dispatch_status', j.dispatch_status,
    'original_date', j.approved_original_date,
    'new_date', j.approved_new_date,
    'approved_at', j.approved_at,
    'sheet_status', sheet_status,
    'sheet_logged_at', case when sheet_status = 'sent' then resp.created else null end,
    'email_status', case when sheet_status = 'sent' then 'handed_to_zapier' when sheet_status = 'queued' then 'waiting' else 'not_sent' end
  );
end;
$function$
