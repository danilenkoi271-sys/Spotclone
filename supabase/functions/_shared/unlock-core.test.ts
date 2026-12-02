import { argon2id, argon2Verify } from "hash-wasm";
import { beforeAll, describe, expect, it } from "vitest";
import { attemptKeys, handleUnlock, LOCK_SECONDS, MAX_FAILS, type AttemptStore, type UnlockDeps } from "./unlock-core";

// A throwaway random password, generated at test time (never a real one, never written to disk).
const GOOD = `pw-${crypto.randomUUID()}`;
let hash = "";

beforeAll(async () => {
  hash = await argon2id({
    password: GOOD,
    salt: crypto.getRandomValues(new Uint8Array(16)),
    parallelism: 1,
    iterations: 2,
    memorySize: 1024, // tiny: test speed only
    hashLength: 32,
    outputType: "encoded",
  });
});

/** In-memory AttemptStore mirroring the SQL function's behaviour. */
function memoryStore(clock: { t: number }): AttemptStore & { rows: Map<string, { fails: number; until: number | null }> } {
  const rows = new Map<string, { fails: number; until: number | null }>();
  return {
    rows,
    async lockedUntil(keys) {
      const ts = keys.map((k) => rows.get(k)?.until ?? 0).filter((t) => t > clock.t);
      return ts.length ? Math.max(...ts) : null;
    },
    async fail(keys) {
      let first = 0;
      let lock: number | null = null;
      keys.forEach((k, i) => {
        const max = k === "global" ? MAX_FAILS * 10 : MAX_FAILS;
        let r = rows.get(k) ?? { fails: 0, until: null };
        if (r.until !== null && r.until <= clock.t) r = { fails: 0, until: null };
        r.fails += 1;
        if (r.fails >= max) r.until = clock.t + LOCK_SECONDS * 1000;
        rows.set(k, r);
        if (i === 0) first = r.fails;
        if (r.until && r.until > clock.t) lock = Math.max(lock ?? 0, r.until);
      });
      return { fails: first, lockedUntil: lock };
    },
    async clear(key) {
      rows.delete(key);
    },
  };
}

function setup() {
  const clock = { t: 1_000_000 };
  const store = memoryStore(clock);
  let minted = 0;
  const deps: UnlockDeps = {
    passwordHash: hash,
    verify: (pw, h) => argon2Verify({ password: pw, hash: h }),
    attempts: store,
    mintSession: async () => {
      minted++;
      return { access_token: "a", refresh_token: "r", expires_in: 3600, token_type: "bearer" };
    },
    now: () => clock.t,
  };
  return { clock, store, deps, minted: () => minted };
}
const KEYS = ["ip:1.2.3.4", "global"];

describe("handleUnlock", () => {
  it("returns a session for the right password", async () => {
    const { deps, minted } = setup();
    const r = await handleUnlock(GOOD, KEYS, deps);
    expect(r.status).toBe(200);
    expect(minted()).toBe(1);
  });

  it("rejects a wrong password and counts down the remaining tries", async () => {
    const { deps, minted } = setup();
    const r = await handleUnlock("nope", KEYS, deps);
    expect(r).toEqual({ status: 401, body: { error: "wrong_password", remaining: 4 } });
    expect(minted()).toBe(0);
  });

  it("locks for 15 minutes after 5 wrong tries, even if the 6th is correct", async () => {
    const { deps, clock } = setup();
    for (let i = 0; i < 4; i++) expect((await handleUnlock("bad", KEYS, deps)).status).toBe(401);
    const fifth = await handleUnlock("bad", KEYS, deps);
    expect(fifth.status).toBe(429);
    expect((fifth.body as { retry_after: number }).retry_after).toBe(900);

    const during = await handleUnlock(GOOD, KEYS, deps); // correct password, but locked
    expect(during.status).toBe(429);

    clock.t += 15 * 60 * 1000 + 1;
    expect((await handleUnlock(GOOD, KEYS, deps)).status).toBe(200);
  });

  it("a successful unlock clears the failure counter", async () => {
    const { deps, store } = setup();
    await handleUnlock("bad", KEYS, deps);
    await handleUnlock(GOOD, KEYS, deps);
    expect(store.rows.has("ip:1.2.3.4")).toBe(false);
  });

  it("a different IP isn't locked by someone else's failures", async () => {
    const { deps } = setup();
    for (let i = 0; i < 5; i++) await handleUnlock("bad", ["ip:6.6.6.6", "global"], deps);
    expect((await handleUnlock(GOOD, ["ip:7.7.7.7", "global"], deps)).status).toBe(200);
  });

  it("validates input and configuration", async () => {
    const { deps } = setup();
    expect((await handleUnlock(undefined, KEYS, deps)).status).toBe(400);
    expect((await handleUnlock("", KEYS, deps)).status).toBe(400);
    expect((await handleUnlock("x".repeat(500), KEYS, deps)).status).toBe(400);
    expect((await handleUnlock(GOOD, KEYS, { ...deps, passwordHash: undefined })).status).toBe(500);
    expect((await handleUnlock(GOOD, KEYS, { ...deps, passwordHash: "not-a-hash" })).status).toBe(500);
  });

  it("never echoes the password or hash in a response", async () => {
    const { deps } = setup();
    const bodies = [await handleUnlock("bad-guess-123", KEYS, deps), await handleUnlock(GOOD, KEYS, deps)];
    for (const b of bodies) {
      const s = JSON.stringify(b);
      expect(s).not.toContain(GOOD);
      expect(s).not.toContain("bad-guess-123");
      expect(s).not.toContain(hash);
    }
  });
});

describe("attemptKeys", () => {
  const h = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });
  it("prefers the Cloudflare header over a spoofable x-forwarded-for", () => {
    expect(attemptKeys(h({ "cf-connecting-ip": "9.9.9.9", "x-forwarded-for": "1.1.1.1, 2.2.2.2" }))[0]).toBe("ip:9.9.9.9");
    expect(attemptKeys(h({ "x-forwarded-for": "1.1.1.1, 2.2.2.2" }))[0]).toBe("ip:2.2.2.2");
    expect(attemptKeys(h({}))).toEqual(["ip:unknown", "global"]);
  });
});
