# Apps Script append hook

This web app is the missing server-side hop between the demo admin board and the live Sheet → Gmail Zap.

Do not put the web app URL, or `SHARED_SECRET`, in the static site or in a public GitHub Pages file.

See `Code.gs` for deploy steps. After the deployment URL is stored in Supabase Vault, a `repair_jobs` trigger can POST completed jobs (de-duplicated by job id, rate-limited to a few per hour). Each successful append is what fires the already-on Zap.
