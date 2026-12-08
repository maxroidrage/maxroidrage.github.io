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

-- =====================================================================
-- Customer booking page (/projects/greenline-landscape/book.html)
-- Reference copy of migrations greenline_booking_tables,
-- greenline_booking_recompute_and_reset, greenline_booking_rpcs and the
-- booking_token column-privilege change. Functions below reflect the live DB.
-- =====================================================================

-- Jobs: visitor bookings live in the same table as the demo jobs.
alter table public.greenline_jobs
  add column if not exists source text not null default 'demo' check (source in ('demo', 'booking')),
  add column if not exists anchor_date date,      -- the date a visitor booked (bookings don't roll forward)
  add column if not exists area_label text,       -- general area / neighborhood only
  add column if not exists booking_token uuid;    -- secret handle for the confirmation page's status poll
create unique index if not exists greenline_jobs_booking_token_key
  on public.greenline_jobs (booking_token) where booking_token is not null;

-- Public readers can see the schedule, but never the booking token.
revoke select on public.greenline_jobs from anon, authenticated;
grant select (id, job_code, customer_label, service, wind_sensitive, slot_offset, slot_time, sort_order,
  baseline_date, scheduled_date, badge, rain_probability, wind_mph, temp_high_f, temp_low_f, weather_code,
  forecast_summary, forecast_checked_at, proposed_new_date, proposed_summary, dispatch_status,
  approved_at, approved_original_date, approved_new_date, notify_status, sheet_logged_at,
  last_reset_on, created_at, updated_at, source, anchor_date, area_label)
  on public.greenline_jobs to anon, authenticated;

create table if not exists public.greenline_services (
  service text primary key,
  wind_sensitive boolean not null default false,
  sort_order integer not null default 0
);
alter table public.greenline_services enable row level security;
-- policy: public read. Seed: Lawn mowing, Hedge trimming*, Mulch installation,
-- Seasonal planting, Irrigation check, Leaf cleanup*, Sod installation,
-- Tree and shrub pruning* (* = wind-sensitive).

create sequence if not exists private.greenline_booking_seq start 3001;  -- references GB-3001, GB-3002, ...

create table if not exists private.greenline_booking_rate_events (
  id bigint generated always as identity primary key,
  session_id text not null,
  created_at timestamptz not null default now()
);

create table if not exists private.greenline_booking_settings (
  id boolean primary key default true check (id),
  confirmations_enabled boolean not null default false,  -- now true: enabled Dec 7, 2026 after the Apps Script "booking" type was deployed
  apps_script_type text not null default 'booking',
  day_capacity integer not null default 4,               -- online bookings per day
  session_hourly_cap integer not null default 3,
  global_hourly_cap integer not null default 20,
  email_hourly_cap integer not null default 5,           -- separate from the reschedule-notice cap
  updated_at timestamptz not null default now()
);

-- One confirmation record per booking (unique job_id = dedupe).
create table if not exists private.greenline_booking_sends (
  id bigint generated always as identity primary key,
  job_id uuid not null unique references public.greenline_jobs (id) on delete cascade,
  status text not null default 'waiting_for_apps_script_type'
    check (status in ('waiting_for_apps_script_type', 'queued', 'sent', 'skipped_rate_limit', 'failed')),
  request_id bigint,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

-- Daily reset policy for visitor bookings (private.greenline_daily_reset, 10:00 UTC):
--   * Demo jobs keep rolling forward by slot_offset, and an approved demo
--     reschedule lasts only for the day it was approved.
--   * Visitor bookings (source = 'booking') stay on the date the visitor
--     booked (anchor_date), or on a dispatcher-approved new date, which is
--     kept across days. The daily reset deletes a visitor booking only when
--     its visit date is before today, i.e. the day after the visit.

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
  is_booking boolean;
  new_badge text;
  proposed date;
  v_proposed_summary text;
  cand public.greenline_forecast_days%rowtype;
  i integer;
begin
  for j in select * from public.greenline_jobs order by sort_order loop
    is_booking := j.source = 'booking';

    -- Demo jobs: an approval only lasts for the day it was made, then the demo
    -- rolls forward. Visitor bookings: an approved new date is kept.
    is_approved := j.dispatch_status = 'approved'
      and j.approved_at is not null
      and j.approved_new_date is not null
      and (is_booking or (j.approved_at at time zone 'America/New_York')::date = today);

    if is_approved then
      eff := j.approved_new_date;
    elsif is_booking then
      eff := coalesce(j.anchor_date, j.scheduled_date, today + j.slot_offset);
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
      baseline_date = case when is_booking then coalesce(g.anchor_date, g.baseline_date) else today + g.slot_offset end,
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
;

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

  -- Visitor bookings stay on the calendar until the day after their visit;
  -- then they are removed (their send records cascade).
  delete from public.greenline_jobs
  where source = 'booking'
    and coalesce(scheduled_date, anchor_date) < today;

  update public.greenline_jobs set last_reset_on = today where last_reset_on is distinct from today;
  perform private.greenline_recompute_jobs();
end;
$function$
;

CREATE OR REPLACE FUNCTION private.greenline_send_booking_confirmation(p_job_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  j public.greenline_jobs%rowtype;
  s private.greenline_booking_settings%rowtype;
  already private.greenline_booking_sends%rowtype;
  sent_last_hour integer;
  hook_url text;
  hook_secret text;
  req_id bigint;
begin
  select * into j from public.greenline_jobs where id = p_job_id and source = 'booking';
  if j.id is null then return 'not_booking'; end if;

  insert into private.greenline_booking_sends (job_id) values (j.id) on conflict (job_id) do nothing;
  select * into already from private.greenline_booking_sends where job_id = j.id;
  if already.status in ('sent', 'queued') then return 'duplicate'; end if;

  select * into s from private.greenline_booking_settings where id;
  if not coalesce(s.confirmations_enabled, false) then
    update private.greenline_booking_sends set status = 'waiting_for_apps_script_type' where job_id = j.id;
    return 'waiting_for_apps_script_type';
  end if;

  select count(*)::integer into sent_last_hour from private.greenline_booking_sends
  where status in ('sent', 'queued') and sent_at > now() - interval '1 hour';
  if sent_last_hour >= coalesce(s.email_hourly_cap, 5) then
    update private.greenline_booking_sends set status = 'skipped_rate_limit' where job_id = j.id;
    return 'skipped_rate_limit';
  end if;

  select decrypted_secret into hook_url from vault.decrypted_secrets where name = 'repair_log_apps_script_url';
  select decrypted_secret into hook_secret from vault.decrypted_secrets where name = 'repair_log_apps_script_secret';
  if hook_url is null or hook_url = '' or hook_secret is null or hook_secret = '' then
    update private.greenline_booking_sends set status = 'failed' where job_id = j.id;
    return 'missing_hook';
  end if;

  select net.http_post(
    url := hook_url,
    body := jsonb_build_object(
      'secret', hook_secret,
      'type', s.apps_script_type,
      'logged_at', to_char((now() at time zone 'America/Chicago'), 'YYYY-MM-DD FMHH12:MI AM') || ' CT',
      'booking_ref', j.job_code,
      'first_name', j.customer_label,
      'area', coalesce(j.area_label, ''),
      'service', j.service,
      'booking_date', to_char(j.scheduled_date, 'Dy, Mon FMDD, YYYY'),
      'time_window', j.slot_time,
      'forecast_badge', initcap(j.badge),
      'forecast_summary', coalesce(j.forecast_summary, '')
    ),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 10000
  ) into req_id;

  update private.greenline_booking_sends set status = 'queued', sent_at = now(), request_id = req_id where job_id = j.id;
  return 'queued';
end;
$function$
;

CREATE OR REPLACE FUNCTION public.get_greenline_booking_options()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  today date := private.greenline_today();
  last_day date;
  s private.greenline_booking_settings%rowtype;
begin
  select * into s from private.greenline_booking_settings where id;
  select max(forecast_date) into last_day from public.greenline_forecast_days;
  return jsonb_build_object(
    'ok', true,
    'today', today,
    'first_date', today + 1,
    'last_date', least(coalesce(last_day, today + 15), today + 15),
    'day_capacity', s.day_capacity,
    'services', (select coalesce(jsonb_agg(jsonb_build_object('service', service, 'wind_sensitive', wind_sensitive) order by sort_order), '[]'::jsonb) from public.greenline_services),
    'days', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'date', f.forecast_date,
        'rain_probability', f.rain_probability,
        'wind_mph', f.wind_mph,
        'gust_mph', f.gust_mph,
        'temp_high_f', f.temp_high_f,
        'weather_code', f.weather_code,
        'booked', (select count(*) from public.greenline_jobs j where j.source = 'booking' and j.scheduled_date = f.forecast_date),
        'fetched_at', f.fetched_at
      ) order by f.forecast_date), '[]'::jsonb)
      from public.greenline_forecast_days f
      where f.forecast_date >= today
    )
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.create_greenline_booking(p_session_id text, p_first_name text, p_area text, p_service text, p_date date, p_time_window text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  today date := private.greenline_today();
  last_day date;
  s private.greenline_booking_settings%rowtype;
  svc public.greenline_services%rowtype;
  f public.greenline_forecast_days%rowtype;
  v_first text := btrim(regexp_replace(coalesce(p_first_name, ''), '\s+', ' ', 'g'));
  v_area text := btrim(regexp_replace(coalesce(p_area, ''), '\s+', ' ', 'g'));
  v_window text := btrim(coalesce(p_time_window, ''));
  n integer;
  code text;
  new_id uuid;
  tok uuid := gen_random_uuid();
  v_badge text;
begin
  select * into s from private.greenline_booking_settings where id;

  if p_session_id is null or p_session_id !~ '^[A-Za-z0-9_-]{8,80}$' then
    return jsonb_build_object('ok', false, 'error', 'bad_session');
  end if;
  if v_first !~ '^[A-Za-z][A-Za-z ''-]{0,29}$' then
    return jsonb_build_object('ok', false, 'error', 'bad_first_name');
  end if;
  if length(v_area) < 2 or length(v_area) > 40 or v_area !~ '^[A-Za-z0-9 .''-]+$' or v_area ~ '[0-9]{3,}' then
    return jsonb_build_object('ok', false, 'error', 'bad_area');
  end if;
  select * into svc from public.greenline_services where service = p_service;
  if svc.service is null then
    return jsonb_build_object('ok', false, 'error', 'bad_service');
  end if;
  if v_window not in ('Morning (8am–12pm)', 'Afternoon (12pm–4pm)') then
    return jsonb_build_object('ok', false, 'error', 'bad_time_window');
  end if;

  select max(forecast_date) into last_day from public.greenline_forecast_days;
  if p_date is null or p_date < today + 1 or p_date > least(coalesce(last_day, today + 15), today + 15) then
    return jsonb_build_object('ok', false, 'error', 'bad_date');
  end if;

  -- Rate limits: per browser session and site-wide, per hour.
  select count(*) into n from private.greenline_booking_rate_events
  where created_at > now() - interval '1 hour';
  if n >= s.global_hourly_cap then
    return jsonb_build_object('ok', false, 'error', 'rate_limited_global');
  end if;
  select count(*) into n from private.greenline_booking_rate_events
  where session_id = p_session_id and created_at > now() - interval '1 hour';
  if n >= s.session_hourly_cap then
    return jsonb_build_object('ok', false, 'error', 'rate_limited_session');
  end if;

  -- Per-day capacity for visitor bookings (lock the day to avoid races).
  perform pg_advisory_xact_lock(hashtext('greenline_booking_' || p_date::text));
  select count(*) into n from public.greenline_jobs where source = 'booking' and scheduled_date = p_date;
  if n >= s.day_capacity then
    return jsonb_build_object('ok', false, 'error', 'day_full');
  end if;

  insert into private.greenline_booking_rate_events (session_id) values (p_session_id);
  delete from private.greenline_booking_rate_events where created_at < now() - interval '2 days';

  code := 'GB-' || nextval('private.greenline_booking_seq')::text;
  insert into public.greenline_jobs (
    job_code, customer_label, service, wind_sensitive, slot_offset, slot_time, sort_order,
    source, anchor_date, area_label, booking_token, scheduled_date, baseline_date
  ) values (
    code, v_first, svc.service, svc.wind_sensitive, 0, v_window, 100,
    'booking', p_date, v_area, tok, p_date, p_date
  ) returning id into new_id;

  perform private.greenline_recompute_jobs();
  perform private.greenline_send_booking_confirmation(new_id);

  return public.get_greenline_booking_status(tok) || jsonb_build_object('booking_token', tok);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.get_greenline_booking_status(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  j public.greenline_jobs%rowtype;
  b private.greenline_booking_sends%rowtype;
  resp net._http_response%rowtype;
  sheet_status text;
  body_ok boolean := false;
begin
  select * into j from public.greenline_jobs where booking_token = p_token and source = 'booking';
  if j.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select * into b from private.greenline_booking_sends where job_id = j.id;
  if b.request_id is not null then select * into resp from net._http_response where id = b.request_id; end if;

  if b.id is null then sheet_status := 'not_recorded';
  elsif b.status = 'waiting_for_apps_script_type' then sheet_status := 'waiting_for_apps_script_type';
  elsif b.status = 'skipped_rate_limit' then sheet_status := 'skipped';
  elsif b.status = 'failed' then sheet_status := 'failed';
  elsif resp.id is null then sheet_status := 'queued';
  elsif coalesce(resp.timed_out, false) or resp.error_msg is not null or coalesce(resp.status_code, 0) >= 400 then sheet_status := 'failed';
  else
    begin
      body_ok := coalesce((resp.content::jsonb ->> 'ok')::boolean, false)
        and coalesce(resp.content::jsonb ->> 'type', '') = 'booking';
    exception when others then body_ok := false;
    end;
    sheet_status := case when resp.status_code = 200 and body_ok then 'sent' else 'failed' end;
  end if;

  return jsonb_build_object(
    'ok', true,
    'booking_ref', j.job_code,
    'first_name', j.customer_label,
    'area', j.area_label,
    'service', j.service,
    'wind_sensitive', j.wind_sensitive,
    'time_window', j.slot_time,
    'booked_date', j.anchor_date,
    'scheduled_date', j.scheduled_date,
    'badge', j.badge,
    'dispatch_status', j.dispatch_status,
    'rain_probability', j.rain_probability,
    'wind_mph', j.wind_mph,
    'temp_high_f', j.temp_high_f,
    'weather_code', j.weather_code,
    'forecast_summary', j.forecast_summary,
    'forecast_checked_at', j.forecast_checked_at,
    'proposed_new_date', j.proposed_new_date,
    'approved_original_date', j.approved_original_date,
    'approved_new_date', j.approved_new_date,
    'created_at', j.created_at,
    'sheet_status', sheet_status,
    'sheet_logged_at', case when sheet_status = 'sent' then resp.created else null end
  );
end;
$function$
;

-- =====================================================================
-- v2 (Dec 7, 2026): date picker up to 12 months ahead, dispatcher custom
-- reschedule date, and a private confirmation email address.
-- =====================================================================
-- Booking horizon: tomorrow .. today + max_booking_months (12).
alter table private.greenline_booking_settings
  add column if not exists max_booking_months integer not null default 12,
  add column if not exists per_email_daily_cap integer not null default 5,  -- confirmations per email address per rolling 24h (raised from 1 to 5 on Dec 7, 2026)
  add column if not exists min_submit_ms integer not null default 3000;     -- minimum time on the form
-- private.greenline_max_booking_date() = today + max_booking_months.
-- create_greenline_booking(...) and approve_greenline_reschedule(p_job_code, p_new_date default null)
--   reject dates before tomorrow or after greenline_max_booking_date(); the approval also rejects the
--   current date and a day that already has day_capacity online bookings.
-- Dates beyond the 16-day Open-Meteo forecast get badge 'pending' ("Pending forecast") until the
--   daily forecast check brings them into the forecast window; then they get go/watch/reschedule.
-- Daily reset: visitor bookings are deleted only when their visit date is before today, so
--   far-future bookings are kept.

-- Booker's email: private table, no grants to anon/authenticated, not in Realtime,
-- not read by any public RPC except to return a masked form (b***@example.com)
-- from get_greenline_booking_status for the booker's own confirmation screen.
create table if not exists private.greenline_booking_contacts (
  job_id uuid primary key references public.greenline_jobs (id) on delete cascade,
  email text not null,
  email_norm text not null,
  created_at timestamptz not null default now()
);
revoke all on private.greenline_booking_contacts from public, anon, authenticated;
alter table private.greenline_booking_sends add column if not exists email_result text;

-- create_greenline_booking now takes p_email (validated server-side), p_website (honeypot,
-- must be empty) and p_elapsed_ms (>= min_submit_ms). The old 6-argument version was dropped.
-- private.greenline_send_booking_confirmation passes the email to the Apps Script as "email".
-- The deployed Apps Script booking branch writes columns A-I only; the repo copy adds column J
-- (Email) and needs a redeploy before the sheet (and the Zap) can use the booker's email.

-- Dec 7, 2026 (t117u): per-email confirmation cap raised to 5 per rolling 24h so "Book another visit"
-- works for the same address. The 5/hour global cap, per-booking dedupe, honeypot, and time check are unchanged.
alter table private.greenline_booking_settings alter column per_email_daily_cap set default 5;

-- Dec 7, 2026: fix mojibake (U+00E2 U+0080 U+0099) in the pending-forecast fallback
-- text of private.greenline_send_booking_confirmation; replaced with a plain ASCII apostrophe (We'll).
-- Supabase migration: greenline_fix_pending_forecast_apostrophe. Idempotent.
do $do$
declare d text; fixed text; bad text := chr(226)||chr(128)||chr(153);
begin
  d := pg_get_functiondef('private.greenline_send_booking_confirmation(uuid)'::regprocedure);
  fixed := replace(d, bad, chr(39)||chr(39));
  if fixed <> d then
    execute fixed;
  end if;
end $do$;

-- Dec 7, 2026 (t121u): every booking gets a Greenline Bookings sheet row so the owner-alert Zap fires.
-- When the customer confirmation is capped (5 per address per 24h, or 5 per hour), the row is still
-- logged but payload email is "" so column J (customer To) is blank and the customer Zap skips.
-- The owner copy of the booker email and "confirmation skipped (send limit)" are appended to
-- column I (Forecast summary) after " | Owner copy: booker email " (deployed Apps Script writes A-J only,
-- so no redeploy and no new header). Sheet rows are capped at global_hourly_cap (20) per hour.
-- Honeypot and time-to-submit checks still reject bots before any booking or row is created.
-- Supabase migrations: greenline_log_capped_bookings_to_sheet, greenline_log_capped_bookings_count_by_status.
