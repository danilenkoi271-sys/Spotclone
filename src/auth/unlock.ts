import { functionHeaders, functionsUrl, supabase, supabaseConfigured } from "../lib/supabase";

export type UnlockResult =
  | { ok: true }
  | { ok: false; kind: "wrong"; remaining: number }
  | { ok: false; kind: "locked"; retryAfterSec: number }
  | { ok: false; kind: "error"; message: string };

/** Sends the password to the `unlock` Edge Function. On success, installs the returned session. */
export async function requestUnlock(password: string): Promise<UnlockResult> {
  if (!supabaseConfigured) {
    return { ok: false, kind: "error", message: "Supabase isn't connected yet." };
  }
  let res: Response;
  try {
    res = await fetch(`${functionsUrl}/unlock`, {
      method: "POST",
      headers: await functionHeaders(false),
      body: JSON.stringify({ password }),
    });
  } catch {
    return { ok: false, kind: "error", message: "Can't reach the server. Check your connection." };
  }

  const data = await res.json().catch(() => ({}));

  if (res.ok && data.session) {
    const { error } = await supabase.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });
    return error ? { ok: false, kind: "error", message: "Couldn't start your session." } : { ok: true };
  }
  if (res.status === 401) return { ok: false, kind: "wrong", remaining: Number(data.remaining ?? 0) };
  if (res.status === 429) return { ok: false, kind: "locked", retryAfterSec: Number(data.retry_after ?? 900) };
  if (data.error === "not_configured") {
    return { ok: false, kind: "error", message: "The password hasn't been set up on the server yet." };
  }
  return { ok: false, kind: "error", message: "Something went wrong. Try again." };
}
