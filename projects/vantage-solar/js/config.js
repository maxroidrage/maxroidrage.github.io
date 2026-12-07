// Public Supabase URL and publishable key for this portfolio demo.
// The publishable/anon key is safe in the browser; it is limited by RLS.
export const SUPABASE_URL = "https://fhlfejnaclfqegfpmnlm.supabase.co";
export const SUPABASE_KEY = "sb_publishable_-5vn9WJwKoWPa2L-dcLeoA_4hoTrXJB";

// Supabase Edge Function that calls Gemini (the key stays in server-side secrets).
export const CALLQA_FUNCTION_URL = SUPABASE_URL + "/functions/v1/callqa";
