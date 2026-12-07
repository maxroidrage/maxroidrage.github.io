-- Apply ONLY after the existing Apps Script web app has been updated
-- as a New version (same URL) to accept type = 'special'.
-- Until then, leaving this trigger off prevents published specials from
-- landing on the Wren & Watt Repair Log sheet.

drop trigger if exists daily_specials_notify_published on public.daily_specials;

create trigger daily_specials_notify_published
  after insert or update of status on public.daily_specials
  for each row
  execute function private.notify_published_special();
