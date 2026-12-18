import { afterEach, describe, expect, it, vi } from 'vitest';
import { newId } from './ids.ts';

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('newId', () => {
  it('returns a v4 UUID', () => {
    expect(newId()).toMatch(uuidV4);
  });

  it('still returns a v4 UUID outside a secure context', () => {
    vi.stubGlobal('isSecureContext', false);
    const ids = new Set(Array.from({ length: 1000 }, newId));
    expect(ids.size).toBe(1000);
    for (const id of ids) expect(id).toMatch(uuidV4);
  });
});
