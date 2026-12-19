import { describe, expect, it } from 'vitest';
import { isSecretKey, readSyncConfig, SecretKeyError } from './config.ts';

const jwt = (role: string) =>
  `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ iss: 'supabase', role })).replace(/=+$/, '')}.sig`;

describe('account settings', () => {
  it('are off when the build has none', () => {
    expect(readSyncConfig({})).toBeNull();
    expect(readSyncConfig({ VITE_SUPABASE_URL: 'https://x.supabase.co' })).toBeNull();
  });

  it('read the project URL and public key', () => {
    expect(
      readSyncConfig({
        VITE_SUPABASE_URL: 'https://x.supabase.co/',
        VITE_SUPABASE_ANON_KEY: jwt('anon'),
      }),
    ).toEqual({ url: 'https://x.supabase.co', anonKey: jwt('anon') });
    expect(isSecretKey('sb_publishable_abc')).toBe(false);
  });

  it('refuse to start with a secret key anywhere in the environment', () => {
    expect(isSecretKey(jwt('service_role'))).toBe(true);
    expect(isSecretKey('sb_secret_abc')).toBe(true);
    expect(() =>
      readSyncConfig({
        VITE_SUPABASE_URL: 'https://x.supabase.co',
        VITE_SUPABASE_ANON_KEY: jwt('service_role'),
      }),
    ).toThrow(SecretKeyError);
    expect(() => readSyncConfig({ VITE_OTHER: 'sb_secret_abc' })).toThrow(SecretKeyError);
  });
});
