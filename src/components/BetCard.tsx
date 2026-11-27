import { useState } from "react";
import type { Estimate } from "../lib/estimate";
import {
  HOUSE_EDGE,
  MIN_BET_CENTS,
  clampProb,
  formatMoney,
  formatMultiplier,
  multipliers,
  parseDollarsToCents,
  payoutCents,
  type Side,
} from "../lib/odds";

export interface PlacedBet {
  id: number;
  question: string;
  side: Side;
  stakeCents: number;
  multiplier: number;
}

interface Props {
  estimate: Estimate;
  balanceCents: number;
  onConfirm: (bet: Omit<PlacedBet, "id">) => void;
}

const CONF_STYLE = {
  high: "text-emerald-400 bg-emerald-400/10 border-emerald-400/30",
  medium: "text-amber-400 bg-amber-400/10 border-amber-400/30",
  low: "text-rose-400 bg-rose-400/10 border-rose-400/30",
} as const;

export default function BetCard({ estimate, balanceCents, onConfirm }: Props) {
  const [side, setSide] = useState<Side | null>(null);
  const [amount, setAmount] = useState("");
  const [placed, setPlaced] = useState<string | null>(null);

  const pYes = clampProb(estimate.probability);
  const mult = multipliers(pYes);
  const stake = parseDollarsToCents(amount);

  let error: string | null = null;
  if (side && amount !== "") {
    if (stake === null) error = "Enter a valid amount, like 2 or 2.50.";
    else if (stake < MIN_BET_CENTS) error = `Minimum bet is ${formatMoney(MIN_BET_CENTS)}.`;
    else if (stake > balanceCents) error = "That's more than your balance.";
  }
  const canConfirm = side !== null && stake !== null && !error && stake >= MIN_BET_CENTS;
  const chosenMult = side ? mult[side] : null;
  const payout = canConfirm && chosenMult ? payoutCents(stake!, chosenMult) : null;

  function confirm() {
    if (!canConfirm || !side || !chosenMult || stake === null) return;
    onConfirm({ question: estimate.question, side, stakeCents: stake, multiplier: chosenMult });
    setPlaced(`Bet placed: ${formatMoney(stake)} on ${side.toUpperCase()} at ${formatMultiplier(chosenMult)}`);
    setAmount("");
  }

  function pickAmount(cents: number) {
    setAmount((Math.min(cents, balanceCents) / 100).toFixed(2).replace(/\.00$/, ""));
    setPlaced(null);
  }

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 sm:p-6 shadow-xl backdrop-blur">
      {estimate.source === "fallback" && (
        <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
          <b>Demo mode:</b> the AI backend isn't connected, so this is a crude placeholder estimate, not a real
          forecast. See the README to connect it.
        </div>
      )}

      <h2 className="text-xl font-semibold leading-snug">{estimate.question}</h2>
      {(estimate.resolves_by || estimate.resolution_criteria) && estimate.source === "ai" && (
        <p className="mt-2 text-sm text-zinc-400">
          {estimate.resolution_criteria}
          {estimate.resolves_by && <> Resolves by <b className="text-zinc-300">{estimate.resolves_by}</b>.</>}
        </p>
      )}

      {/* Probability */}
      <div className="mt-5">
        <div className="flex items-end justify-between">
          <div>
            <div className="text-xs uppercase tracking-wide text-zinc-500">AI-estimated chance of YES</div>
            <div className="text-4xl font-extrabold tabular-nums">{Math.round(pYes * 100)}%</div>
          </div>
          <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${CONF_STYLE[estimate.confidence]}`}>
            {estimate.confidence} confidence
          </span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-rose-500/30">
          <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pYes * 100}%` }} />
        </div>
      </div>

      {/* Yes / No */}
      <div className="mt-5 grid grid-cols-2 gap-3">
        {(["yes", "no"] as const).map((s) => {
          const active = side === s;
          const isYes = s === "yes";
          return (
            <button
              key={s}
              onClick={() => {
                setSide(s);
                setPlaced(null);
              }}
              className={`rounded-xl border-2 px-4 py-4 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                active
                  ? isYes
                    ? "border-emerald-400 bg-emerald-500/20"
                    : "border-rose-400 bg-rose-500/20"
                  : "border-zinc-700 bg-zinc-800/60 hover:border-zinc-500"
              }`}
            >
              <div className={`text-sm font-bold ${isYes ? "text-emerald-400" : "text-rose-400"}`}>
                {isYes ? "YES" : "NO"}
              </div>
              <div className="text-2xl font-extrabold tabular-nums">{formatMultiplier(mult[s])}</div>
              <div className="text-xs text-zinc-400">
                $1 pays {formatMoney(payoutCents(100, mult[s]))}
              </div>
            </button>
          );
        })}
      </div>

      {/* Amount */}
      <div className={`mt-5 transition ${side ? "opacity-100" : "pointer-events-none opacity-40"}`}>
        <label htmlFor="amount" className="mb-1.5 block text-sm font-medium text-zinc-300">
          Amount <span className="text-zinc-500">· balance {formatMoney(balanceCents)}</span>
        </label>
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500">$</span>
            <input
              id="amount"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setPlaced(null);
              }}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 py-2.5 pl-7 pr-3 text-lg tabular-nums outline-none focus:border-indigo-400"
            />
          </div>
          {[100, 200, 500].map((c) => (
            <button
              key={c}
              onClick={() => pickAmount(c)}
              className="rounded-lg border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300 hover:bg-zinc-800"
            >
              ${c / 100}
            </button>
          ))}
          <button
            onClick={() => pickAmount(balanceCents)}
            className="rounded-lg border border-zinc-700 px-3 py-2.5 text-sm text-zinc-300 hover:bg-zinc-800"
          >
            Max
          </button>
        </div>
        {error && <p className="mt-2 text-sm text-rose-400">{error}</p>}
        {chosenMult !== null && chosenMult < 1 && (
          <p className="mt-2 text-sm text-amber-400">
            Heads up: this side is so likely that, after the house edge, even a win pays back less than you stake.
          </p>
        )}
      </div>

      {/* Summary + confirm */}
      <div className="mt-5 flex items-center justify-between rounded-lg bg-zinc-950/60 px-4 py-3 text-sm">
        <span className="text-zinc-400">Payout if you win</span>
        <span className="text-lg font-bold tabular-nums">{payout !== null ? formatMoney(payout) : "—"}</span>
      </div>
      <button
        onClick={confirm}
        disabled={!canConfirm}
        className="mt-3 w-full rounded-xl bg-indigo-500 py-3.5 text-base font-bold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
      >
        {side ? `Confirm ${side.toUpperCase()} bet` : "Pick YES or NO"}
      </button>
      {placed && <p className="mt-3 text-center text-sm text-emerald-400">✓ {placed}</p>}

      {/* Reasoning */}
      {(estimate.reasoning.length > 0 || estimate.sources.length > 0) && (
        <details className="mt-5 text-sm text-zinc-400">
          <summary className="cursor-pointer select-none text-zinc-300">Why this estimate?</summary>
          <div className="mt-2 space-y-2">
            {estimate.reasoning.map((r, i) => (
              <p key={i}>{r}</p>
            ))}
            {estimate.key_factors.length > 0 && (
              <ul className="list-disc pl-5">
                {estimate.key_factors.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            )}
            {estimate.forecasts.length > 0 && (
              <p className="text-xs text-zinc-500">
                {estimate.forecasts.length} independent forecasts:{" "}
                {estimate.forecasts.map((f) => `${Math.round(f * 100)}%`).join(", ")}
              </p>
            )}
            {estimate.sources.length > 0 && (
              <ul className="space-y-1 text-xs">
                {estimate.sources.map((s) => (
                  <li key={s.url}>
                    <a className="text-indigo-300 hover:underline" href={s.url} target="_blank" rel="noreferrer">
                      {s.title}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>
      )}

      <p className="mt-5 text-xs text-zinc-500">
        A {Math.round(HOUSE_EDGE * 100)}% house edge is built into these multipliers (a perfectly calibrated
        bettor gets back about {Math.round((1 - HOUSE_EDGE) * 100)}¢ per $1). Play money only.
      </p>
    </div>
  );
}
