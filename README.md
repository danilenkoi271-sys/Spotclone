# Spotclone

Type any event → AI estimates the odds → a 35% house edge is applied → you get a YES/NO bet card.
Fake $10 balance that resets on every refresh. No accounts yet.

## How the odds work

1. **Resolve** – the text is rewritten into a precise YES/NO question with a deadline and resolution source
   (harmful / unsettleable bets are refused).
2. **Forecast** – 5 independent Claude forecasters, each with live web search and a different lens
   (base rates, current news, devil's advocate, status quo, market check).
3. **Aggregate** – trimmed log-odds mean; shrinks toward 50% when forecasters disagree; clamped to 2–98%
   (`supabase/functions/_shared/aggregate.ts`).
4. **House edge** – `multiplier = 0.65 / P(side)`, floored to 2 decimals (`src/lib/odds.ts`).
   A perfectly calibrated bettor gets back ~65¢ per $1. Change `HOUSE_EDGE` to tune it.

> No forecaster can promise accuracy on arbitrary questions. This design (search + ensembling + base rates +
> shrinkage) is the best-practice recipe, but measure it: log each estimate, resolve it later, and compute the
> Brier score before trusting it with anything real.

## Run on Lovable

1. Import this GitHub repo into Lovable.
2. Connect Supabase (Lovable → Integrations). It sets `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. Add the secret `ANTHROPIC_API_KEY` (Supabase → Edge Functions → Secrets). Optional: `ANTHROPIC_MODEL`, `FORECASTERS`.
4. Deploy the `estimate-odds` edge function (Lovable does this automatically from `supabase/functions/`).

Without steps 2–4 the site still runs in **demo mode** with a crude placeholder estimator and a visible warning.

## Local dev

```
npm install
npm run dev        # http://localhost:8080
npm test           # odds math + aggregation
```

## Cost note

Each search = 1 resolver call + 5 forecaster calls with web search. The function is public (no accounts yet), so
anyone with the URL can spend your API credits. Add rate limiting / accounts before sharing widely.
