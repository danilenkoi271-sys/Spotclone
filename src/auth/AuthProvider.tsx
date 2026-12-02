import type { Session } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase, supabaseConfigured } from "../lib/supabase";

type Status = "loading" | "locked" | "unlocked" | "unconfigured";

interface AuthValue {
  status: Status;
  /** Clears the session everywhere (all devices) and returns to the lock screen. */
  lock: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

/** The 30-day unlock window is stamped into app_metadata by the server; the database enforces it too. */
function isUnlocked(session: Session | null): boolean {
  if (!session) return false;
  const until = Number((session.user.app_metadata as { unlocked_until?: number } | undefined)?.unlocked_until ?? 0);
  return until * 1000 > Date.now();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>(supabaseConfigured ? "loading" : "unconfigured");

  useEffect(() => {
    if (!supabaseConfigured) return;
    let alive = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      if (data.session && !isUnlocked(data.session)) void supabase.auth.signOut({ scope: "local" });
      setStatus(isUnlocked(data.session) ? "unlocked" : "locked");
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setStatus(isUnlocked(session) ? "unlocked" : "locked");
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const lock = useCallback(async () => {
    // "global" revokes the refresh token on the server, so no other tab/device stays signed in.
    await supabase.auth.signOut({ scope: "global" }).catch(() => supabase.auth.signOut({ scope: "local" }));
    setStatus("locked");
  }, []);

  const value = useMemo(() => ({ status, lock }), [status, lock]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
