# Private Home Screen

A private, single-user website that looks and feels like an iPhone home screen and works in any phone or
tablet browser. React 18 + Vite + TypeScript on the front, Supabase (Auth, Postgres, Storage, Edge Functions)
behind it.

> **Build status:** lock screen ✅ · home screen ⏳ · Mail ⏳ · Photos ⏳ · Notes ⏳
> This README grows with each part. Sections marked ⏳ are added when that part is built.

## How the lock works (and why it isn't a cookie)

1. You type your password. The browser sends it over HTTPS to the `unlock` Edge Function.
2. The function checks it against an **argon2id hash** held in the `PASSWORD_HASH` secret. The password itself
   is never stored, logged or returned, and the hash never reaches the browser.
3. **5 wrong tries from one address → locked for 15 minutes** (counted in Postgres; a looser global limit
   backs it up against address-rotation). While locked, even the correct password is refused.
4. On success the function issues a real **Supabase Auth session** for the one owner account, valid for
   **30 days**. The 30-day limit is stamped into the account's server-controlled `app_metadata`, and every
   database policy checks it, so it can't be extended from the browser.
5. **Lock** (Settings, added in the home-screen step) revokes the session on every device.

**Why not an httpOnly cookie?** The site (e.g. `your-app.lovable.app`) and the Supabase functions
(`xyz.supabase.co`) are different sites. iPhone Safari blocks cross-site cookies, so a cookie set by the
function would silently not stick on a phone. A Supabase session token works everywhere. It also means
Row Level Security can use `auth.uid()` directly, as you asked.

## Setup

### 1. Create the Supabase project
Create a project at [supabase.com](https://supabase.com) (the free plan is fine). Note the **Project URL**
and the **anon / publishable key** (Project Settings → API).

If you're using Lovable: connect Supabase from Lovable's *Integrations* panel. It sets the two `VITE_` variables
for you.

### 2. Turn off public sign-ups
Authentication → Sign In / Providers → **disable "Allow new users to sign up"**. The only account is the owner,
which the `unlock` function creates for you; nobody else needs to register.

### 3. Run the database migrations
Run every file in `supabase/migrations/` in order (SQL Editor → paste → Run), or `supabase db push` if you use
the CLI. Lovable applies them from its Supabase panel.

### 4. Deploy the Edge Function
`supabase functions deploy unlock --no-verify-jwt` (or ask Lovable: *"deploy the functions in
`supabase/functions`"*). `supabase/config.toml` already marks it as not requiring a JWT, since you have no
session before you unlock.

### 5. Set your password (the hash secret)
**Do this on your own computer, in a terminal. Don't paste your password into a chat or a file.**

```bash
npm install
npm run set-password
```

It asks for the password twice with hidden input and prints an argon2id hash. Nothing is written to disk.
Copy the hash into Supabase → Edge Functions → **Secrets** → `PASSWORD_HASH`.

Also add the secret `ALLOWED_ORIGIN` = your site's URL (e.g. `https://your-app.lovable.app`) so only your site
can call the function from a browser.

> **Tip for phones:** the lock screen has a numeric keypad, so choose a **numeric PIN of 8+ digits** if you
> want to unlock from a phone. Letters can only be typed on a hardware keyboard.

### 6. Environment variables
See `.env.example`. Frontend: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`. Everything else is an
Edge Function secret and must never go in the frontend or in git. The service-role key is injected into Edge
Functions by Supabase and is never used in the browser.

### 7. Run locally
```bash
cp .env.example .env.local   # fill in the two VITE_ values
npm run dev                  # http://localhost:8080
npm test                     # unlock / rate-limit logic
```

### 8. Deploy
- **Lovable:** give it this repo and tell it to publish. Security headers can't be configured on Lovable, so
  the production build embeds a strict Content-Security-Policy `<meta>` tag (HTTPS-only, no third-party
  scripts, connections only to Supabase).
- **Vercel / Netlify:** import the GitHub repo; build command `npm run build`, output `dist`. `vercel.json` and
  `public/_headers` add HSTS, a strict CSP, `X-Frame-Options: DENY`, `no-referrer`, and more.

## Security notes
- Row Level Security is enabled on every table. Tables with no policy (`app_owner`, `unlock_attempts`) are
  reachable only from Edge Functions.
- Only the public anon key is in the browser.
- The password and hash are never in git, logs, or responses (a unit test asserts the responses).
- The site sends `noindex` and `no-referrer`.
