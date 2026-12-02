import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY;

/** False until the two public env vars are set. The lock screen then explains what's missing. */
export const supabaseConfigured = Boolean(url && key);

// Only the PUBLIC (anon/publishable) key ever reaches the browser. The service-role key lives
// exclusively inside Edge Functions.
export const supabase = createClient(url ?? "http://localhost:54321", key ?? "not-configured", {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: "private-homescreen.session",
  },
});

export const functionsUrl = `${url ?? ""}/functions/v1`;

/** Headers for calling our own Edge Functions. */
export async function functionHeaders(withSession = true): Promise<Record<string, string>> {
  const headers: Record<string, string> = { "Content-Type": "application/json", apikey: key ?? "" };
  if (withSession) {
    const { data } = await supabase.auth.getSession();
    if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`;
  }
  return headers;
}
