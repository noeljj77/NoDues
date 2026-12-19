/** Where this copy of NoDues keeps accounts. Null when it's built without one: no sign-in. */
export interface SyncConfig {
  url: string;
  anonKey: string;
}

/** The role claimed by a Supabase JWT key, if `key` is one. */
function jwtRole(key: string): string | null {
  const payload = key.split('.')[1];
  if (!payload) return null;
  try {
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    const role = (JSON.parse(json) as { role?: unknown }).role;
    return typeof role === 'string' ? role : null;
  } catch {
    return null;
  }
}

/** True for a Supabase key that bypasses row-level security, which must never reach a browser. */
export function isSecretKey(key: string): boolean {
  return key.startsWith('sb_secret_') || jwtRole(key) === 'service_role';
}

export class SecretKeyError extends Error {
  constructor(name: string) {
    super(
      `${name} holds a Supabase secret (service-role) key. NoDues only ever uses the public anon key; remove the secret key from the environment.`,
    );
    this.name = 'SecretKeyError';
  }
}

/**
 * Reads the account settings from the build's environment. Throws if any variable holds a
 * secret key, so the app refuses to start with one.
 */
export function readSyncConfig(env: Record<string, unknown>): SyncConfig | null {
  for (const [name, value] of Object.entries(env)) {
    if (typeof value === 'string' && isSecretKey(value)) throw new SecretKeyError(name);
  }
  const url = env.VITE_SUPABASE_URL;
  const anonKey = env.VITE_SUPABASE_ANON_KEY;
  if (typeof url !== 'string' || typeof anonKey !== 'string' || !url || !anonKey) return null;
  return { url: url.replace(/\/+$/, ''), anonKey };
}
