import { AnimatePresence, motion, useAnimationControls } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { requestUnlock } from "../auth/unlock";
import StatusBar from "../components/StatusBar";
import { formatClock, useNow } from "../lib/useNow";
import "../styles/lock.css";

type Phase = "idle" | "checking" | "wrong" | "locked" | "success";

const DIGITS: Array<[string, string]> = [
  ["1", ""], ["2", "ABC"], ["3", "DEF"],
  ["4", "GHI"], ["5", "JKL"], ["6", "MNO"],
  ["7", "PQRS"], ["8", "TUV"], ["9", "WXYZ"],
];

const spring = { type: "spring", stiffness: 520, damping: 24, mass: 0.7 } as const;

function LockIcon({ open }: { open: boolean }) {
  return (
    <svg className="lock-icon" width="30" height="38" viewBox="0 0 24 30" fill="none" aria-hidden="true">
      <motion.path
        d="M6 13V8.5a6 6 0 0 1 12 0V13"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
        style={{ transformBox: "fill-box", transformOrigin: "0% 100%" }}
        animate={open ? { rotate: -32, y: -2.5 } : { rotate: 0, y: 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 15 }}
      />
      <rect x="3" y="13" width="18" height="14" rx="3.6" fill="#fff" />
      <circle cx="12" cy="20" r="1.9" fill="#0b1030" />
    </svg>
  );
}

function Key({ label, sub, onPress, disabled }: { label: string; sub?: string; onPress: () => void; disabled: boolean }) {
  return (
    <motion.button
      type="button"
      className="key"
      disabled={disabled}
      onClick={onPress}
      whileTap={{ scale: 0.9, backgroundColor: "rgba(255,255,255,0.42)" }}
      transition={spring}
      aria-label={label}
    >
      <span className="key-num">{label}</span>
      {sub ? <span className="key-sub">{sub}</span> : null}
    </motion.button>
  );
}

export default function LockScreen({ unconfigured = false }: { unconfigured?: boolean }) {
  const [value, setValue] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const now = useNow(1000);
  const shake = useAnimationControls();
  const inputRef = useRef<HTMLInputElement>(null);

  // On touch screens we use our own numeric keypad, so keep the OS keyboard from popping up as well.
  const coarse = useMemo(() => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches, []);

  const busy = phase === "checking" || phase === "locked" || phase === "success" || unconfigured;

  const remainingSec = lockedUntil ? Math.max(0, Math.ceil((lockedUntil - now) / 1000)) : 0;
  useEffect(() => {
    if (phase === "locked" && lockedUntil && now >= lockedUntil) {
      setPhase("idle");
      setLockedUntil(null);
      setMessage(null);
    }
  }, [now, phase, lockedUntil]);

  const submit = useCallback(async () => {
    if (!value || busy) return;
    setPhase("checking");
    setMessage(null);
    const result = await requestUnlock(value);

    if (result.ok) {
      setPhase("success");
      return;
    }
    setValue("");
    if (result.kind === "locked") {
      setLockedUntil(Date.now() + result.retryAfterSec * 1000);
      setPhase("locked");
      setMessage("Too many attempts");
      navigator.vibrate?.([30, 40, 30]);
      return;
    }
    if (result.kind === "wrong") {
      setPhase("wrong");
      setMessage(`Incorrect password · ${result.remaining} ${result.remaining === 1 ? "try" : "tries"} left`);
      navigator.vibrate?.(60);
      await shake.start({ x: [0, -14, 12, -9, 7, -4, 2, 0], transition: { duration: 0.55, ease: "easeOut" } });
      setPhase("idle");
      return;
    }
    setPhase("idle");
    setMessage(result.message);
  }, [value, busy, shake]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit();
  };

  const press = (d: string) => {
    if (busy) return;
    setValue((v) => (v.length < 64 ? v + d : v));
    setMessage(null);
    navigator.vibrate?.(8);
  };
  const backspace = () => {
    if (busy) return;
    setValue((v) => v.slice(0, -1));
  };

  const date = new Date(now).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  const mm = String(Math.floor(remainingSec / 60));
  const ss = String(remainingSec % 60).padStart(2, "0");

  return (
    <motion.main
      className="layer lock"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.12, filter: "blur(16px)", transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] } }}
      transition={{ duration: 0.45 }}
    >
      <StatusBar showTime={false} />

      <motion.header
        className="lock-head"
        initial={{ opacity: 0, y: -18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.08, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      >
        <LockIcon open={phase === "success"} />
        <div className="lock-date">{date}</div>
        <div className="lock-time">{formatClock(now)}</div>
      </motion.header>

      <form className="lock-form" onSubmit={onSubmit} autoComplete="off">
        <motion.div
          className="pw-wrap"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.2, ...spring }}
        >
        <motion.div
          className={`pw-field ${phase === "wrong" ? "is-wrong" : ""}`}
          animate={shake}
          onClick={() => !coarse && inputRef.current?.focus()}
        >
          <AnimatePresence initial={false} mode="popLayout">
            {value.length === 0 ? (
              <motion.span
                key="ph"
                className="pw-placeholder"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
              >
                {phase === "locked" ? `Try again in ${mm}:${ss}` : "Enter Password"}
              </motion.span>
            ) : (
              <span key="dots" className="pw-dots" aria-hidden="true">
                <AnimatePresence initial={false}>
                  {Array.from({ length: Math.min(value.length, 18) }).map((_, i) => (
                    <motion.i
                      key={i}
                      className="pw-dot"
                      initial={{ scale: 0, opacity: 0 }}
                      animate={phase === "checking" ? { scale: 1, opacity: 1, y: [0, -7, 0] } : { scale: 1, opacity: 1, y: 0 }}
                      exit={{ scale: 0, opacity: 0 }}
                      transition={
                        phase === "checking"
                          ? { y: { repeat: Infinity, duration: 0.7, delay: i * 0.07 }, scale: spring }
                          : spring
                      }
                    />
                  ))}
                </AnimatePresence>
              </span>
            )}
          </AnimatePresence>

          {/* The real input: accessible, works with password managers and hardware keyboards. */}
          <input
            ref={inputRef}
            className="pw-input"
            type="password"
            name="password"
            value={value}
            onChange={(e) => {
              if (!busy) {
                setValue(e.target.value.slice(0, 64));
                setMessage(null);
              }
            }}
            inputMode={coarse ? "none" : "text"}
            readOnly={coarse}
            autoComplete="current-password"
            enterKeyHint="go"
            aria-label="Password"
            disabled={unconfigured}
            autoFocus={!coarse}
          />
        </motion.div>
        </motion.div>

        <div className="lock-msg" role="status" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            {unconfigured ? (
              <motion.span key="unc" className="msg-error" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                Supabase isn’t connected. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.
              </motion.span>
            ) : message ? (
              <motion.span key={message} className="msg-error" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                {message}
              </motion.span>
            ) : null}
          </AnimatePresence>
        </div>

        <div className={`keypad ${busy ? "is-busy" : ""}`}>
          {DIGITS.map(([d, sub], i) => (
            <motion.div
              key={d}
              initial={{ opacity: 0, scale: 0.6, y: 24 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ delay: 0.22 + i * 0.035, ...spring }}
            >
              <Key label={d} sub={sub} onPress={() => press(d)} disabled={busy} />
            </motion.div>
          ))}

          <motion.div initial={{ opacity: 0, scale: 0.6, y: 24 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ delay: 0.55, ...spring }}>
            <motion.button
              type="submit"
              className="key key-go"
              disabled={busy || value.length === 0}
              whileTap={{ scale: 0.9 }}
              transition={spring}
              aria-label="Unlock"
            >
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </motion.button>
          </motion.div>

          <motion.div initial={{ opacity: 0, scale: 0.6, y: 24 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ delay: 0.585, ...spring }}>
            <Key label="0" onPress={() => press("0")} disabled={busy} />
          </motion.div>

          <motion.div initial={{ opacity: 0, scale: 0.6, y: 24 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ delay: 0.62, ...spring }}>
            <motion.button
              type="button"
              className="key key-ghost"
              onClick={backspace}
              disabled={busy || value.length === 0}
              whileTap={{ scale: 0.88 }}
              transition={spring}
              aria-label="Delete"
            >
              <svg width="30" height="24" viewBox="0 0 30 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
                <path d="M10 2h15a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H10L2 12 10 2Z" />
                <path d="m15 8 8 8m0-8-8 8" />
              </svg>
            </motion.button>
          </motion.div>
        </div>
      </form>
    </motion.main>
  );
}
