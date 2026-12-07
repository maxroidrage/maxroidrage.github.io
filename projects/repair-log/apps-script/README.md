# Apps Script append hook

This web app is the server-side hop between the demo admin board and the live Sheet → Gmail Zap.

The URL and shared secret are stored in Supabase Vault (not in this repo, and not in the static site). A database trigger posts completed jobs here, de-duplicated by job id and capped at five successful sends per hour.

If you need to redeploy: open the Repair Log sheet, Extensions → Apps Script, then Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone). After a new URL is created, store the new URL and secret in Vault and do not put them in a public file.
