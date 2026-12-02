/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  /** Older Lovable projects name the public key this way; both are accepted. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
}
