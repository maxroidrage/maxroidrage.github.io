-- Vantage Home Solar — call questionnaire QA (reference copy of the live schema
-- in Supabase project fhlfejnaclfqegfpmnlm). Seeded transcripts and reports were
-- generated with Gemini (gemini-3.5-flash-lite); see the About this build section.

-- Public tables (RLS: select for anon/authenticated only; writes only through the
-- callqa edge function using the service role).
--   public.callqa_reps            (rep_code, display_name, territory, habit_label, habit_detail, skip_weights jsonb, sort_order)
--   public.callqa_questions       (question_code, sort_order, question_text, intent, is_disclosure)
--   public.callqa_transcripts     (call_code, rep_id, customer_label, customer_persona, called_at, turns jsonb,
--                                  source in seeded|simulated|roleplay, status in ready|grading|graded|failed, session_id)
--   public.callqa_reports         (transcript_id unique, overall_score, asked/partial/missed counts, missed_questions text[],
--                                  coaching_note, summary, model, generated_by in llm|hand_written, created_at)
--   public.callqa_report_items    (report_id, question_code, status in asked|partial|missed, evidence_quote, evidence_turn, note)
-- Realtime publication: callqa_transcripts, callqa_reports.

-- Private tables (no anon access):
--   private.callqa_roleplay_sessions  role-play state incl. hidden customer objections
--   private.callqa_rate_events        per-action rate-limit log
--   private.callqa_manager_alerts     one row per report (unique report_id = dedupe)
--   private.callqa_settings           alerts_enabled (default false), apps_script_type (default 'call_report')

-- Helper RPCs callable only by the service role:
--   public.callqa_rate_check(action, session_id)
--     hourly caps: simulate 3/session, 12 global; roleplay_start 4/20; roleplay_turn 30/150; grade 6/25
--   public.callqa_next_call_code()          -> 'VS-2001', ...
--   public.callqa_roleplay_create / _get / _save_turns / _end

-- Manager alert:
--   trigger callqa_report_manager_alert (after insert on callqa_reports)
--     -> private.callqa_send_manager_alert(report_id): skips seeded history, dedupes per report,
--        caps at 5 sent per hour, and only posts (pg_net) to the shared Apps Script when
--        private.callqa_settings.alerts_enabled is true. It is false until the Apps Script
--        deployment understands type "call_report"; otherwise unknown types land in the
--        Wren & Watt repair log and trigger that Zap.
--   public.get_callqa_alert_status(call_code)  public read-only status for the report page.
