# Spotclone

Type any event → AI estimates the odds → a 35% house edge is applied → you get a YES/NO bet card.
Fake $10 balance that resets on every refresh. No accounts yet.

## How the odds work

1. **Resolve** – Gemini rewrites the text into a precise YES/NO question with a deadline and resolution source
   (harmful / unsettleable bets are refused).
2. **Retrieve** – free, keyless evidence: Google News RSS + Wikipedia (`supabase/functions/_shared/retrieve.ts`).
   (Gemini's built-in Google Search grounding is paid-only, so we fetch the evidence ourselves.)
3. **Forecast** – 3 independent Gemini forecasters see the same evidence but use different lenses
   (base rates, current evidence, devil's advocate, status quo, pre-mortem).
4. **Aggregate** – trimmed log-odds mean; shrinks toward 50% when forecasters disagree; clamped to 2-98%
   (`supabase/functions/_shared/aggregate.ts`).
5. **House edge** – `multiplier = 0.65 / P(side)`, floored to 2 decimals (`src/lib/odds.ts`).
   A perfectly calibrated bettor gets back ~65c per $1. Change `HOUSE_EDGE` to tune it.

> No forecaster can promise accuracy on arbitrary questions. Headline-level evidence plus a free model is
> weaker than a paid model with real search. Measure it: log each estimate, resolve it later, and compute the
> Brier score before trusting it with anything real.

## Run on Lovable (free)

1. Get a free key at https://aistudio.google.com/apikey (Google account, no card).
2. Import this GitHub repo into Lovable and connect Supabase (or Lovable Cloud). That sets
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. Tell Lovable: "Deploy the `estimate-odds` edge function in `supabase/functions` and add a secret named
   `GEMINI_API_KEY`", then paste the key when asked.
4. Refresh the site. The yellow "Demo mode" banner disappears once the backend is connected.

Without steps 2-4 the site still runs in **demo mode** with a crude placeholder estimator and a visible warning.

Free-tier limits: ~10 requests/min, and each search uses 4 (1 resolver + 3 forecasters), so about 2 searches a
minute. If you hit it the site says so. Note that Google may use free-tier prompts to improve its products, so
don't send anything private.

## Local dev

```
npm install
npm run dev        # http://localhost:8080
npm test           # odds math + aggregation
```

## Abuse note

The function is public (no accounts yet), so anyone with the URL can burn your free quota. Add rate limiting /
accounts before sharing widely.
