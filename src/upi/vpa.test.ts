import { describe, expect, it } from 'vitest';
import { isValidUpiId, upiIdProblemMessage, validateUpiId, type UpiIdProblem } from './vpa.ts';

describe('validateUpiId', () => {
  it.each([
    'arjun@okicici',
    'arjun.k@okhdfcbank',
    '9876543210@ybl',
    'bea_r-22@paytm',
    'meera@upi',
    'chetan@axl',
  ])('accepts %s', (id) => {
    expect(validateUpiId(id)).toEqual({ ok: true, value: id });
  });

  it('trims spaces and lower-cases', () => {
    expect(validateUpiId('  Arjun.K@OKICICI ')).toEqual({ ok: true, value: 'arjun.k@okicici' });
  });

  it.each<[string, UpiIdProblem]>([
    ['', 'empty'],
    ['   ', 'empty'],
    ['arjun', 'missing_at'],
    ['arjun.okicici', 'missing_at'],
    ['@okicici', 'bad_name'],
    ['a@okicici', 'bad_name'],
    ['arjun k@okicici', 'bad_name'],
    ['.arjun@okicici', 'bad_name'],
    ['arjun@', 'bad_handle'],
    ['arjun@ok icici', 'bad_handle'],
    ['arjun@1bank', 'bad_handle'],
    ['arjun@okicici.com', 'bad_handle'],
    ['arjun@@okicici', 'bad_name'],
    [`${'a'.repeat(260)}@okicici`, 'too_long'],
  ])('rejects %j as %s', (id, reason) => {
    expect(validateUpiId(id)).toEqual({ ok: false, reason });
    expect(isValidUpiId(id)).toBe(false);
  });

  it('never changes the handle the user typed', () => {
    const result = validateUpiId('arjun@okicic');
    expect(result).toEqual({ ok: true, value: 'arjun@okicic' });
  });

  it('has a message for every problem', () => {
    const reasons: UpiIdProblem[] = ['empty', 'missing_at', 'bad_name', 'bad_handle', 'too_long'];
    for (const reason of reasons) expect(upiIdProblemMessage(reason)).toMatch(/\.$/);
  });
});
