-- Apply ONLY after the existing Apps Script web app has been updated
-- as a New version (same URL) to accept type = 'registration'.
-- Until then, leaving this trigger off prevents new registrations from
-- posting an unknown type to the live script.

drop trigger if exists event_registrations_notify_insert on public.event_registrations;

create trigger event_registrations_notify_insert
  after insert on public.event_registrations
  for each row
  execute function private.notify_event_registration();
