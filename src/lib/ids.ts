import type { Id } from '../domain/types.ts';

/**
 * A random v4 UUID. Falls back to getRandomValues because randomUUID only exists
 * in secure contexts, and testing on a phone over the local network is plain http.
 */
export function newId(): Id {
  const secure = (globalThis as { isSecureContext?: boolean }).isSecureContext ?? true;
  if (secure) {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
