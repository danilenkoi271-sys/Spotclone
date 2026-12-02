-- Core: single-owner model + brute-force protection for the unlock Edge Function.
-- Every table has Row Level Security enabled. Tables with NO policies are reachable only
-- with the service-role key (i.e. from our Edge Functions), never from the browser.

-- ───────────────────────── owner ─────────────────────────
-- Exactly one row: which auth user is "me". Created by the `unlock` function on first unlock.
create table if not exists public.app_owner (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
-- Enforce "exactly one owner" at the database level.
create unique index if not exists app_owner_single_row on public.app_owner ((true));
alter table public.app_owner enable row level security;
-- (no policies: service role only)

-- True only for the owner AND only while their unlock window (30 days from the last password
-- entry) is still open. `unlocked_until` is stamped into the user's app_metadata by the
-- `unlock` function; clients cannot edit app_metadata, so the 30 days can't be extended.
create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.app_owner o where o.user_id = auth.uid())
     and coalesce((auth.jwt() -> 'app_metadata' ->> 'unlocked_until')::bigint, 0)
         > extract(epoch from now())::bigint;
$$;
revoke all on function public.is_owner() from public;
grant execute on function public.is_owner() to authenticated;

-- ───────────────────── unlock rate limiting ─────────────────────
create table if not exists public.unlock_attempts (
  key text primary key,                 -- "ip:<addr>" or "global"
  fails integer not null default 0,
  window_start timestamptz not null default now(),
  locked_until timestamptz
);
alter table public.unlock_attempts enable row level security;
-- (no policies: service role only)

-- Atomically record one failed attempt. After p_max failures inside the window the key is
-- locked for p_lock_seconds. Returns the new failure count and the lock expiry (if any).
create or replace function public.record_unlock_failure(p_key text, p_max integer, p_lock_seconds integer)
returns table (fails integer, locked_until timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.unlock_attempts;
begin
  insert into public.unlock_attempts (key, fails, window_start) values (p_key, 0, now())
  on conflict (key) do nothing;

  select * into r from public.unlock_attempts u where u.key = p_key for update;

  -- Still locked: report, don't extend.
  if r.locked_until is not null and r.locked_until > now() then
    return query select r.fails, r.locked_until;
    return;
  end if;

  -- Lock expired, or the counting window is stale: start fresh.
  if r.locked_until is not null or r.window_start < now() - make_interval(secs => p_lock_seconds) then
    r.fails := 0;
    r.window_start := now();
    r.locked_until := null;
  end if;

  r.fails := r.fails + 1;
  if r.fails >= p_max then
    r.locked_until := now() + make_interval(secs => p_lock_seconds);
  end if;

  update public.unlock_attempts u
     set fails = r.fails, window_start = r.window_start, locked_until = r.locked_until
   where u.key = p_key;

  return query select r.fails, r.locked_until;
end;
$$;

-- Only the service role may call these (they are not for browsers).
revoke all on function public.record_unlock_failure(text, integer, integer) from public, anon, authenticated;
grant execute on function public.record_unlock_failure(text, integer, integer) to service_role;
