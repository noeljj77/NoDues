/** App version from package.json, injected at build time. */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** The Supabase project URL. Unset: no accounts, everything stays on the phone. */
  readonly VITE_SUPABASE_URL?: string;
  /** The project's public anon key. Never the service-role key. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
}
