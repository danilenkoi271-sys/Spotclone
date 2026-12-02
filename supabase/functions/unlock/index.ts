// Edge Function: unlock
// POST { password } -> verifies against the argon2id hash in the PASSWORD_HASH secret, rate-limits
// failures, and on success returns a Supabase Auth session for the single owner account.
//
// The password is never logged, stored, or echoed back.

import { createClient } from "npm:@supabase/supabase-js@2";
import { argon2Verify } from "npm:hash-wasm@4";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import {
  LOCK_SECONDS,
  MAX_FAILS,
  attemptKeys,
  handleUnlock,
  type AttemptStore,
  type SessionPayload,
} from "../_shared/unlock-core.ts";

// deno-lint-ignore no-explicit-any
const Deno_: any = (globalThis as any).Deno;
const env = (k: string) => Deno_.env.get(k) as string | undefined;

const OWNER_EMAIL = "owner@private-homescreen.invalid";
const SESSION_DAYS = 30;

function admin() {
  return createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const attempts: AttemptStore = {
  async lockedUntil(keys) {
    const { data, error } = await admin().from("unlock_attempts").select("locked_until").in("key", keys);
    if (error) throw error;
    const times = (data ?? []).map((r) => (r.locked_until ? Date.parse(r.locked_until) : 0)).filter((t) => t > Date.now());
    return times.length ? Math.max(...times) : null;
  },
  async fail(keys) {
    const db = admin();
    let first = { fails: 0, lockedUntil: null as number | null };
    let lockedUntil: number | null = null;
    for (let i = 0; i < keys.length; i++) {
      // The global key allows more failures than a single IP, so one stranger can't lock you out quickly.
      const max = keys[i] === "global" ? MAX_FAILS * 10 : MAX_FAILS;
      const { data, error } = await db.rpc("record_unlock_failure", { p_key: keys[i], p_max: max, p_lock_seconds: LOCK_SECONDS });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      const until = row?.locked_until ? Date.parse(row.locked_until) : null;
      if (i === 0) first = { fails: row?.fails ?? 1, lockedUntil: until };
      if (until && until > Date.now()) lockedUntil = Math.max(lockedUntil ?? 0, until);
    }
    return { fails: first.fails, lockedUntil };
  },
  async clear(key) {
    await admin().from("unlock_attempts").delete().eq("key", key);
  },
};

/** Find or create the one owner account, stamp a 30-day unlock window, and mint a session for it. */
async function mintSession(): Promise<SessionPayload> {
  const db = admin();
  let ownerId: string | undefined = (await db.from("app_owner").select("user_id").maybeSingle()).data?.user_id;

  if (!ownerId) {
    const created = await db.auth.admin.createUser({
      email: OWNER_EMAIL,
      email_confirm: true,
      password: crypto.randomUUID() + crypto.randomUUID(), // random; nobody ever logs in with it
    });
    ownerId = created.data.user?.id;
    if (!ownerId) {
      // Lost a race with a concurrent first unlock: look the account up instead.
      const list = await db.auth.admin.listUsers({ perPage: 1000 });
      ownerId = list.data.users.find((u) => u.email === OWNER_EMAIL)?.id;
    }
    if (!ownerId) throw new Error("could not create owner");
    await db.from("app_owner").upsert({ user_id: ownerId });
  }

  const unlockedUntil = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  await db.auth.admin.updateUserById(ownerId, { app_metadata: { unlocked_until: unlockedUntil } });

  const link = await db.auth.admin.generateLink({ type: "magiclink", email: OWNER_EMAIL });
  const tokenHash = link.data.properties?.hashed_token;
  if (!tokenHash) throw new Error("no token hash");

  const anon = createClient(env("SUPABASE_URL")!, env("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
  const { data, error } = await anon.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (error || !data.session) throw error ?? new Error("no session");
  const s = data.session;
  return { access_token: s.access_token, refresh_token: s.refresh_token, expires_in: s.expires_in, expires_at: s.expires_at, token_type: s.token_type };
}

Deno_.serve(async (req: Request) => {
  const cors = corsHeaders(req, env("ALLOWED_ORIGIN"));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return jsonResponse({ error: "bad_request" }, 405, cors);

  let password: unknown;
  try {
    password = (await req.json()).password;
  } catch {
    return jsonResponse({ error: "bad_request" }, 400, cors);
  }

  try {
    const result = await handleUnlock(password, attemptKeys(req.headers), {
      passwordHash: env("PASSWORD_HASH"),
      verify: (pw, hash) => argon2Verify({ password: pw, hash }),
      attempts,
      mintSession,
      now: () => Date.now(),
    });
    const extra: Record<string, string> = result.status === 429 ? { "Retry-After": String((result.body as { retry_after: number }).retry_after) } : {};
    return jsonResponse(result.body, result.status, cors, extra);
  } catch (e) {
    console.error("unlock failed:", e instanceof Error ? e.message : "unknown"); // never log the password
    return jsonResponse({ error: "server_error" }, 500, cors);
  }
});
