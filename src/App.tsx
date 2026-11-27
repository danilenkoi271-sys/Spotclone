import { useEffect, useState } from "react";
import BetCard, { type PlacedBet } from "./components/BetCard";
import { RefusedError, aiConfigured, estimateOdds, type Estimate } from "./lib/estimate";
import { STARTING_BALANCE_CENTS, formatMoney, formatMultiplier } from "./lib/odds";

const EXAMPLES = [
  "Bitcoin above $150k by end of 2026",
  "GTA 6 releases before 2027",
  "It snows in Paris on Christmas Day",
  "Lakers make the playoffs this season",
];

const STAGES = [
  "Understanding your bet…",
  "Searching the latest news and data…",
  "Running independent forecasts…",
  "Combining forecasts and applying the house edge…",
];

type Phase = { name: "idle" } | { name: "loading" } | { name: "result"; estimate: Estimate } | { name: "error"; message: string };

export default function App() {
  // Fake money lives only in React state, so a page refresh resets it to $10.
  const [balance, setBalance] = useState(STARTING_BALANCE_CENTS);
  const [bets, setBets] = useState<PlacedBet[]>([]);
  const [query, setQuery] = useState("");
  const [phase, setPhase] = useState<Phase>({ name: "idle" });
  const [stage, setStage] = useState(0);

  useEffect(() => {
    if (phase.name !== "loading") return;
    setStage(0);
    const t = setInterval(() => setStage((s) => Math.min(s + 1, STAGES.length - 1)), 4000);
    return () => clearInterval(t);
  }, [phase.name]);

  async function search(q: string) {
    const text = q.trim();
    if (text.length < 5 || phase.name === "loading") return;
    setQuery(text);
    setPhase({ name: "loading" });
    try {
      setPhase({ name: "result", estimate: await estimateOdds(text) });
    } catch (e) {
      setPhase({
        name: "error",
        message: e instanceof RefusedError || e instanceof Error ? e.message : "Something went wrong.",
      });
    }
  }

  function placeBet(bet: Omit<PlacedBet, "id">) {
    setBalance((b) => b - bet.stakeCents);
    setBets((prev) => [{ ...bet, id: Date.now() + prev.length }, ...prev]);
  }

  return (
    <div className="mx-auto min-h-screen max-w-2xl px-4 pb-16">
      <header className="flex items-center justify-between py-5">
        <div className="text-lg font-extrabold tracking-tight">
          Spot<span className="text-indigo-400">clone</span>
        </div>
        <div className="rounded-full border border-zinc-700 bg-zinc-900 px-4 py-1.5 text-sm">
          <span className="text-zinc-400">Balance </span>
          <b className="tabular-nums">{formatMoney(balance)}</b>
        </div>
      </header>

      <main>
        <h1 className="mt-6 text-center text-3xl font-extrabold tracking-tight sm:text-4xl">
          Bet on <span className="text-indigo-400">anything</span>.
        </h1>
        <p className="mt-2 text-center text-zinc-400">
          Describe an event. AI works out the odds. You pick a side.
        </p>

        <form
          className="mt-6 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            search(query);
          }}
        >
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={300}
            placeholder="e.g. Will it rain in London this Saturday?"
            aria-label="What do you want to bet on?"
            className="min-w-0 flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3.5 text-base outline-none focus:border-indigo-400"
          />
          <button
            type="submit"
            disabled={phase.name === "loading" || query.trim().length < 5}
            className="rounded-xl bg-indigo-500 px-5 font-semibold text-white hover:bg-indigo-400 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
          >
            Get odds
          </button>
        </form>

        {phase.name === "idle" && (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                onClick={() => search(ex)}
                className="rounded-full border border-zinc-700 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800"
              >
                {ex}
              </button>
            ))}
          </div>
        )}

        {!aiConfigured && phase.name === "idle" && (
          <p className="mt-6 text-center text-xs text-zinc-500">
            Running in demo mode: connect the AI backend (see README) for real forecasts.
          </p>
        )}

        <div className="mt-6">
          {phase.name === "loading" && (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-8 text-center" role="status">
              <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-indigo-400" />
              <p className="mt-4 text-zinc-300">{STAGES[stage]}</p>
              <p className="mt-1 text-xs text-zinc-500">Real forecasts take 15–40 seconds.</p>
            </div>
          )}
          {phase.name === "error" && (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-rose-200" role="alert">
              {phase.message}
            </div>
          )}
          {phase.name === "result" && (
            <BetCard key={phase.estimate.question + phase.estimate.probability} estimate={phase.estimate} balanceCents={balance} onConfirm={placeBet} />
          )}
        </div>

        {bets.length > 0 && (
          <section className="mt-10">
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">Your open bets</h3>
            <ul className="space-y-2">
              {bets.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3 text-sm">
                  <span className="min-w-0 flex-1 truncate text-zinc-300">{b.question}</span>
                  <span className={`font-bold ${b.side === "yes" ? "text-emerald-400" : "text-rose-400"}`}>{b.side.toUpperCase()}</span>
                  <span className="tabular-nums text-zinc-400">
                    {formatMoney(b.stakeCents)} @ {formatMultiplier(b.multiplier)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
