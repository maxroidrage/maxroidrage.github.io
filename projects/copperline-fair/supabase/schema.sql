-- Copperline Makers Fair — registrations, tickets, check-in, and stats.
-- The notify function is created here, but the trigger is NOT armed.
-- Apply supabase/enable-notify-trigger.sql only after the existing
-- Apps Script web app is updated as a New version (same URL) to accept
-- type = 'registration'. Until then, leaving the trigger off prevents
-- new registrations from hitting the live script with an unknown type.

create table if not exists public.event_registrations (
  id uuid primary key default gen_random_uuid(),
  ticket_number text not null unique,
  ticket_token text not null unique,
  display_name text not null,
  ticket_type text not null check (ticket_type in ('general', 'vip', 'volunteer')),
  interest text,
  status text not null default 'registered'
    check (status in ('registered', 'checked_in', 'cancelled')),
  checked_in_at timestamptz,
  is_seed boolean not null default false,
  session_id text,
  notify_status text,
  sheet_logged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists event_registrations_status_idx
  on public.event_registrations (status);
create index if not exists event_registrations_type_status_idx
  on public.event_registrations (ticket_type, status);

create table if not exists public.event_stats (
  event_id text primary key,
  event_name text not null,
  event_date date not null,
  general_capacity integer not null,
  vip_capacity integer not null,
  volunteer_capacity integer not null,
  general_sold integer not null default 0,
  vip_sold integer not null default 0,
  volunteer_sold integer not null default 0,
  checked_in integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists private.event_registration_rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hit_count integer not null
);

create table if not exists private.event_registration_sheet_sends (
  registration_id uuid primary key,
  status text not null,
  sent_at timestamptz,
  request_id bigint,
  updated_at timestamptz not null default now()
);

insert into public.event_stats (
  event_id, event_name, event_date,
  general_capacity, vip_capacity, volunteer_capacity
) values (
  'copperline-2027',
  'Copperline Makers Fair',
  '2027-04-17',
  40, 12, 8
)
on conflict (event_id) do nothing;

create or replace function private.touch_event_registration_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists event_registrations_touch_updated_at on public.event_registrations;
create trigger event_registrations_touch_updated_at
  before update on public.event_registrations
  for each row
  execute function private.touch_event_registration_updated_at();

create or replace function private.refresh_event_stats()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.event_stats s
  set
    general_sold = (
      select count(*) from public.event_registrations r
      where r.ticket_type = 'general' and r.status in ('registered', 'checked_in')
    ),
    vip_sold = (
      select count(*) from public.event_registrations r
      where r.ticket_type = 'vip' and r.status in ('registered', 'checked_in')
    ),
    volunteer_sold = (
      select count(*) from public.event_registrations r
      where r.ticket_type = 'volunteer' and r.status in ('registered', 'checked_in')
    ),
    checked_in = (
      select count(*) from public.event_registrations r
      where r.status = 'checked_in'
    ),
    updated_at = now()
  where s.event_id = 'copperline-2027';
  return null;
end;
$$;

drop trigger if exists event_registrations_refresh_stats on public.event_registrations;
create trigger event_registrations_refresh_stats
  after insert or update of status, ticket_type or delete on public.event_registrations
  for each statement
  execute function private.refresh_event_stats();

create or replace function private.looks_like_contact(value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    coalesce(value, '') ~ '@'
    or length(regexp_replace(coalesce(value, ''), '\D', '', 'g')) >= 10;
$$;

create or replace function private.clean_text(value text, max_len integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(
    trim(both from regexp_replace(regexp_replace(coalesce(value, ''), '[[:cntrl:]]', ' ', 'g'), '<[^>]*>', '', 'g')),
    max_len
  );
$$;

create or replace function public.register_for_event(
  p_display_name text,
  p_ticket_type text,
  p_interest text,
  p_session_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  display_name text;
  ticket_type text;
  interest text;
  session_key text;
  rec private.event_registration_rate_limits%rowtype;
  cap integer;
  sold integer;
  ticket_no text;
  token text;
  new_row public.event_registrations%rowtype;
  max_per_session integer := 5;
  max_global integer := 40;
begin
  display_name := private.clean_text(p_display_name, 40);
  ticket_type := lower(btrim(coalesce(p_ticket_type, '')));
  interest := nullif(private.clean_text(p_interest, 80), '');

  if display_name is null or char_length(display_name) < 2 then
    raise exception 'Please enter a first name or nickname (at least 2 characters).'
      using errcode = 'P0001';
  end if;
  if private.looks_like_contact(display_name) or private.looks_like_contact(interest) then
    raise exception 'Please do not enter an email address or phone number. This is a portfolio demo.'
      using errcode = 'P0001';
  end if;
  if ticket_type not in ('general', 'vip', 'volunteer') then
    raise exception 'Choose a ticket type: general, VIP, or volunteer.'
      using errcode = 'P0001';
  end if;
  if p_session_id is null or char_length(btrim(p_session_id)) < 8 then
    raise exception 'Missing session. Refresh the page and try again.'
      using errcode = 'P0001';
  end if;

  session_key := 'session:' || btrim(p_session_id);

  insert into private.event_registration_rate_limits as r (key, window_start, hit_count)
  values (session_key, now(), 1)
  on conflict (key) do update
    set window_start = case
          when r.window_start > now() - interval '1 hour' then r.window_start
          else now()
        end,
        hit_count = case
          when r.window_start > now() - interval '1 hour' then r.hit_count + 1
          else 1
        end
  returning * into rec;

  if rec.hit_count > max_per_session then
    raise exception 'Too many registrations from this browser in the last hour. Please try again later.'
      using errcode = 'P0001';
  end if;

  insert into private.event_registration_rate_limits as r (key, window_start, hit_count)
  values ('global', now(), 1)
  on conflict (key) do update
    set window_start = case
          when r.window_start > now() - interval '1 hour' then r.window_start
          else now()
        end,
        hit_count = case
          when r.window_start > now() - interval '1 hour' then r.hit_count + 1
          else 1
        end
  returning * into rec;

  if rec.hit_count > max_global then
    raise exception 'The demo event is at its hourly registration limit. Please try again later.'
      using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext('copperline-fair-register'));

  select
    case ticket_type
      when 'general' then s.general_capacity
      when 'vip' then s.vip_capacity
      else s.volunteer_capacity
    end,
    case ticket_type
      when 'general' then s.general_sold
      when 'vip' then s.vip_sold
      else s.volunteer_sold
    end
  into cap, sold
  from public.event_stats s
  where s.event_id = 'copperline-2027'
  for update;

  if cap is null then
    raise exception 'Event configuration is missing.'
      using errcode = 'P0001';
  end if;
  if sold >= cap then
    raise exception 'That ticket type is sold out.'
      using errcode = 'P0001';
  end if;

  loop
    ticket_no := 'CLF-' || upper(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 8));
    exit when not exists (
      select 1 from public.event_registrations r where r.ticket_number = ticket_no
    );
  end loop;

  loop
    token := 'clf_' || rtrim(translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/', '-_'), '=');
    exit when not exists (
      select 1 from public.event_registrations r where r.ticket_token = token
    );
  end loop;

  insert into public.event_registrations (
    ticket_number, ticket_token, display_name, ticket_type, interest,
    status, is_seed, session_id
  ) values (
    ticket_no, token, display_name, ticket_type, interest,
    'registered', false, btrim(p_session_id)
  )
  returning * into new_row;

  return jsonb_build_object(
    'ok', true,
    'ticket_number', new_row.ticket_number,
    'ticket_token', new_row.ticket_token,
    'display_name', new_row.display_name,
    'ticket_type', new_row.ticket_type,
    'interest', coalesce(new_row.interest, ''),
    'status', new_row.status
  );
end;
$$;

create or replace function public.get_event_ticket(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.event_registrations%rowtype;
  code text;
begin
  code := btrim(coalesce(p_token, ''));
  if code = '' then
    raise exception 'Missing ticket token.'
      using errcode = 'P0001';
  end if;

  select * into rec
  from public.event_registrations r
  where r.ticket_token = code
    and r.status in ('registered', 'checked_in');

  if rec.id is null then
    raise exception 'That ticket could not be found.'
      using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'ok', true,
    'ticket_number', rec.ticket_number,
    'ticket_token', rec.ticket_token,
    'display_name', rec.display_name,
    'ticket_type', rec.ticket_type,
    'interest', coalesce(rec.interest, ''),
    'status', rec.status,
    'checked_in_at', rec.checked_in_at
  );
end;
$$;

create or replace function public.check_in_ticket(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.event_registrations%rowtype;
  code text;
  when_label text;
begin
  code := btrim(coalesce(p_code, ''));
  if code = '' then
    raise exception 'Enter or scan a ticket code.'
      using errcode = 'P0001';
  end if;

  select * into rec
  from public.event_registrations r
  where r.ticket_token = code
     or upper(r.ticket_number) = upper(code)
  for update;

  if rec.id is null or rec.status = 'cancelled' then
    return jsonb_build_object(
      'ok', false,
      'error', 'invalid',
      'message', 'That code is not a valid Copperline ticket.'
    );
  end if;

  if rec.status = 'checked_in' then
    when_label := to_char((rec.checked_in_at at time zone 'America/Chicago'), 'FMDay, Mon FMDD at FMHH12:MI AM') || ' CT';
    return jsonb_build_object(
      'ok', false,
      'error', 'already_checked_in',
      'message', 'Already checked in at ' || when_label || '.',
      'ticket_number', rec.ticket_number,
      'display_name', rec.display_name,
      'ticket_type', rec.ticket_type,
      'checked_in_at', rec.checked_in_at
    );
  end if;

  update public.event_registrations
  set status = 'checked_in',
      checked_in_at = now()
  where id = rec.id
  returning * into rec;

  return jsonb_build_object(
    'ok', true,
    'ticket_number', rec.ticket_number,
    'display_name', rec.display_name,
    'ticket_type', rec.ticket_type,
    'status', rec.status,
    'checked_in_at', rec.checked_in_at
  );
end;
$$;

create or replace function public.list_event_checkins()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Minimum for the demo staff list: no attendee names.
  return coalesce((
    select jsonb_agg(row_to_json(t))
    from (
      select r.ticket_number, r.ticket_type, r.checked_in_at
      from public.event_registrations r
      where r.status = 'checked_in'
      order by r.checked_in_at desc
      limit 40
    ) t
  ), '[]'::jsonb);
end;
$$;

-- Notify function is ready, but no trigger is attached yet.
create or replace function private.notify_event_registration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  already private.event_registration_sheet_sends%rowtype;
  sent_last_hour integer;
  hook_url text;
  hook_secret text;
  req_id bigint;
  logged_at text;
  ticket_url text;
begin
  if new.is_seed then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    return new;
  end if;
  if new.status is distinct from 'registered' then
    return new;
  end if;

  select * into already
  from private.event_registration_sheet_sends
  where registration_id = new.id;

  if already.registration_id is not null and already.status = 'sent' then
    return new;
  end if;

  if new.notify_status is not distinct from 'sent' and new.sheet_logged_at is not null then
    return new;
  end if;

  select count(*)::integer into sent_last_hour
  from private.event_registration_sheet_sends
  where status = 'sent'
    and sent_at > now() - interval '1 hour';

  if sent_last_hour >= 5 then
    insert into private.event_registration_sheet_sends (registration_id, status, sent_at, request_id, updated_at)
    values (new.id, 'skipped_rate_limit', null, null, now())
    on conflict (registration_id) do update
      set status = 'skipped_rate_limit',
          sent_at = null,
          request_id = null,
          updated_at = now();

    update public.event_registrations
      set notify_status = 'skipped_rate_limit',
          sheet_logged_at = null
    where id = new.id;

    return new;
  end if;

  select decrypted_secret into hook_url
  from vault.decrypted_secrets
  where name = 'repair_log_apps_script_url';

  select decrypted_secret into hook_secret
  from vault.decrypted_secrets
  where name = 'repair_log_apps_script_secret';

  if hook_url is null or hook_url = '' or hook_secret is null or hook_secret = '' then
    raise log 'Apps Script vault secrets are missing';
    return new;
  end if;

  logged_at := to_char((now() at time zone 'America/Chicago'), 'YYYY-MM-DD FMHH12:MI AM') || ' CT';
  ticket_url := 'https://maxroidrage.github.io/projects/copperline-fair/ticket.html?t=' || new.ticket_token;

  select net.http_post(
    url := hook_url,
    body := jsonb_build_object(
      'secret', hook_secret,
      'type', 'registration',
      'logged_at', logged_at,
      'registration_id', new.id::text,
      'ticket_number', coalesce(new.ticket_number, ''),
      'display_name', coalesce(new.display_name, ''),
      'ticket_type', coalesce(new.ticket_type, ''),
      'interest', coalesce(new.interest, ''),
      'ticket_url', ticket_url,
      'status', coalesce(new.status, 'registered')
    ),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 10000
  ) into req_id;

  insert into private.event_registration_sheet_sends (registration_id, status, sent_at, request_id, updated_at)
  values (new.id, 'sent', now(), req_id, now())
  on conflict (registration_id) do update
    set status = 'sent',
        sent_at = now(),
        request_id = excluded.request_id,
        updated_at = now();

  update public.event_registrations
    set notify_status = 'sent',
        sheet_logged_at = now()
  where id = new.id;

  return new;
end;
$$;

-- RLS and grants
alter table private.event_registration_rate_limits enable row level security;
alter table private.event_registration_sheet_sends enable row level security;
alter table public.event_registrations enable row level security;
alter table public.event_stats enable row level security;

revoke all on table public.event_registrations from public, anon, authenticated;
revoke all on table public.event_stats from public;
grant select on table public.event_stats to anon, authenticated;

drop policy if exists event_stats_public_read on public.event_stats;
create policy event_stats_public_read
  on public.event_stats
  for select
  to anon, authenticated
  using (true);

-- No select/insert/update/delete policies on event_registrations for anon.
-- All writes go through security-definer RPCs.

revoke all on function public.register_for_event(text, text, text, text) from public;
revoke all on function public.get_event_ticket(text) from public;
revoke all on function public.check_in_ticket(text) from public;
revoke all on function public.list_event_checkins() from public;
grant execute on function public.register_for_event(text, text, text, text) to anon, authenticated;
grant execute on function public.get_event_ticket(text) to anon, authenticated;
grant execute on function public.check_in_ticket(text) to anon, authenticated;
grant execute on function public.list_event_checkins() to anon, authenticated;

alter table public.event_stats replica identity full;
do $$
begin
  begin
    alter publication supabase_realtime add table public.event_stats;
  exception
    when duplicate_object then
      null;
  end;
end;
$$;

-- Seed registrations so the counters are not zero. Tokens are unguessable;
-- these rows never appear as a public attendee list.
insert into public.event_registrations (
  ticket_number, ticket_token, display_name, ticket_type, interest, status, is_seed, checked_in_at
) values
  ('CLF-A1B2C3D4', 'clf_seed_01_' || encode(extensions.gen_random_bytes(16), 'hex'), 'Mina', 'general', 'Ceramics', 'checked_in', true, now() - interval '85 minutes'),
  ('CLF-E5F60718', 'clf_seed_02_' || encode(extensions.gen_random_bytes(16), 'hex'), 'Jules', 'general', 'Letterpress', 'registered', true, null),
  ('CLF-29AB3C4D', 'clf_seed_03_' || encode(extensions.gen_random_bytes(16), 'hex'), 'Priya', 'vip', 'Small-batch tools', 'registered', true, null),
  ('CLF-5E6F7081', 'clf_seed_04_' || encode(extensions.gen_random_bytes(16), 'hex'), 'Owen', 'general', 'Repair cafe', 'checked_in', true, now() - interval '40 minutes'),
  ('CLF-92A0B1C2', 'clf_seed_05_' || encode(extensions.gen_random_bytes(16), 'hex'), 'Sage', 'volunteer', 'Door shift', 'registered', true, null),
  ('CLF-D3E4F506', 'clf_seed_06_' || encode(extensions.gen_random_bytes(16), 'hex'), 'Lane', 'general', 'Prints', 'registered', true, null),
  ('CLF-1728394A', 'clf_seed_07_' || encode(extensions.gen_random_bytes(16), 'hex'), 'Noor', 'vip', 'Studio visits', 'registered', true, null),
  ('CLF-B5C6D7E8', 'clf_seed_08_' || encode(extensions.gen_random_bytes(16), 'hex'), 'Theo', 'general', 'Woodwork', 'registered', true, null),
  ('CLF-F0A1B2C3', 'clf_seed_09_' || encode(extensions.gen_random_bytes(16), 'hex'), 'Rae', 'general', 'Jewelry', 'registered', true, null)
on conflict (ticket_number) do nothing;

-- Real per-ticket send status for the automation log (added 2026-12-07).
-- Security definer; keyed by the visitor's own unguessable ticket token.
-- Returns only sheet_status (queued, sent, skipped, failed, not_recorded, not_sent)
-- and, when sent, the time the Apps Script response was recorded. No names, no other tickets.
create or replace function public.get_registration_send_status(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.event_registrations%rowtype;
  send_row private.event_registration_sheet_sends%rowtype;
  resp net._http_response%rowtype;
  code text;
  sheet_status text;
  logged_at timestamptz;
  body_ok boolean := false;
begin
  code := btrim(coalesce(p_token, ''));
  if code = '' or char_length(code) < 12 then
    return jsonb_build_object('ok', false, 'error', 'missing_token');
  end if;

  select * into rec
  from public.event_registrations r
  where r.ticket_token = code;

  if rec.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select * into send_row
  from private.event_registration_sheet_sends s
  where s.registration_id = rec.id;

  if send_row.request_id is not null then
    select * into resp
    from net._http_response h
    where h.id = send_row.request_id;
  end if;

  if rec.is_seed then
    sheet_status := 'not_sent';
  elsif coalesce(send_row.status, rec.notify_status) = 'skipped_rate_limit' then
    sheet_status := 'skipped';
  elsif send_row.registration_id is null and rec.notify_status is null then
    sheet_status := 'not_recorded';
  elsif send_row.request_id is null then
    sheet_status := 'queued';
  elsif resp.id is null then
    sheet_status := 'queued';
  elsif coalesce(resp.timed_out, false) or resp.error_msg is not null or coalesce(resp.status_code, 0) >= 400 then
    sheet_status := 'failed';
  else
    begin
      body_ok := coalesce((resp.content::jsonb ->> 'ok')::boolean, false)
        and coalesce(resp.content::jsonb ->> 'type', '') = 'registration';
    exception when others then
      body_ok := false;
    end;
    if resp.status_code = 200 and body_ok then
      sheet_status := 'sent';
    else
      sheet_status := 'failed';
    end if;
  end if;

  logged_at := coalesce(resp.created, rec.sheet_logged_at, send_row.sent_at);

  return jsonb_build_object(
    'ok', true,
    'sheet_status', sheet_status,
    'sheet_logged_at', case when sheet_status = 'sent' then logged_at else null end,
    'email_status', case
      when sheet_status = 'sent' then 'handed_to_zapier'
      when sheet_status = 'queued' then 'waiting'
      else 'not_sent'
    end
  );
end;
$$;

revoke all on function public.get_registration_send_status(text) from public;
grant execute on function public.get_registration_send_status(text) to anon, authenticated;
