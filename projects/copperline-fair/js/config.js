// Public Supabase URL and publishable key for this portfolio demo.
// The publishable/anon key is safe in the browser; it is limited by RLS.
export const SUPABASE_URL = "https://fhlfejnaclfqegfpmnlm.supabase.co";
export const SUPABASE_KEY = "sb_publishable_-5vn9WJwKoWPa2L-dcLeoA_4hoTrXJB";

export const EVENT = {
  id: "copperline-2027",
  name: "Copperline Makers Fair",
  dateISO: "2027-04-17",
  startLocal: "10:00",
  endLocal: "18:00",
  timezone: "America/New_York",
  // 10:00–18:00 EDT on 2027-04-17
  startUtc: "20270417T140000Z",
  endUtc: "20270417T220000Z",
  venue: "The Freight Shed",
  address: "88 Copperline Way, Durham, NC 27701",
  email: "hello@copperlinefair.example",
  ticketPage: "https://maxroidrage.github.io/projects/copperline-fair/ticket.html",
};

export const TICKET_TYPES = [
  { value: "general", label: "General", blurb: "Full-day floor access. Complimentary for this demo — no payment is collected." },
  { value: "vip", label: "VIP", blurb: "Early entry at 9:30am and a reserved bench at the afternoon talks." },
  { value: "volunteer", label: "Volunteer", blurb: "A shift ticket. Volunteers get lunch and a closing-table credit." },
];
