/**
 * Unlock logic, with all I/O injected so it can be unit-tested without Supabase.
 * No imports on purpose: runs in Deno (Edge Function) and Node (Vitest).
 */

export const MAX_FAILS = 5;
export const LOCK_SECONDS = 15 * 60;
export const MAX_PASSWORD_LENGTH = 200;

export interface SessionPayload {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  expires_at?: number;
  token_type: string;
}

export interface AttemptStore {
  /** Epoch ms until which ANY of the keys is locked, or null if none are. */
  lockedUntil(keys: string[]): Promise<number | null>;
  /** Record a failure on every key; returns the first key's failure count and any resulting lock. */
  fail(keys: string[]): Promise<{ fails: number; lockedUntil: number | null }>;
  clear(key: string): Promise<void>;
}

export interface UnlockDeps {
  passwordHash: string | undefined;
  verify(password: string, hash: string): Promise<boolean>;
  attempts: AttemptStore;
  mintSession(): Promise<SessionPayload>;
  now(): number;
}

export type UnlockResult =
  | { status: 200; body: { session: SessionPayload } }
  | { status: 400; body: { error: "bad_request" } }
  | { status: 401; body: { error: "wrong_password"; remaining: number } }
  | { status: 429; body: { error: "locked"; retry_after: number } }
  | { status: 500; body: { error: "not_configured" | "server_error" } };

export async function handleUnlock(
  password: unknown,
  keys: string[],
  deps: UnlockDeps,
): Promise<UnlockResult> {
  if (typeof password !== "string" || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    return { status: 400, body: { error: "bad_request" } };
  }
  if (!deps.passwordHash) return { status: 500, body: { error: "not_configured" } };

  // Locked? Refuse BEFORE checking the password, so a locked-out attacker learns nothing.
  const lockedUntil = await deps.attempts.lockedUntil(keys);
  if (lockedUntil && lockedUntil > deps.now()) {
    return { status: 429, body: { error: "locked", retry_after: Math.ceil((lockedUntil - deps.now()) / 1000) } };
  }

  let ok = false;
  try {
    ok = await deps.verify(password, deps.passwordHash);
  } catch {
    // A malformed hash secret is a configuration problem, not a wrong password.
    return { status: 500, body: { error: "not_configured" } };
  }

  if (!ok) {
    const f = await deps.attempts.fail(keys);
    if (f.lockedUntil && f.lockedUntil > deps.now()) {
      return { status: 429, body: { error: "locked", retry_after: Math.ceil((f.lockedUntil - deps.now()) / 1000) } };
    }
    return { status: 401, body: { error: "wrong_password", remaining: Math.max(0, MAX_FAILS - f.fails) } };
  }

  await deps.attempts.clear(keys[0]);
  try {
    return { status: 200, body: { session: await deps.mintSession() } };
  } catch {
    return { status: 500, body: { error: "server_error" } };
  }
}

/**
 * Rate-limit keys for a request. Prefers Cloudflare's header (set by the edge, not spoofable by the
 * client); the "global" key is a backstop in case someone rotates IPs.
 */
export function attemptKeys(headers: { get(name: string): string | null }): string[] {
  const ip =
    headers.get("cf-connecting-ip") ??
    headers.get("x-real-ip") ??
    headers.get("x-forwarded-for")?.split(",").pop()?.trim() ??
    "unknown";
  return [`ip:${ip.slice(0, 64)}`, "global"];
}
