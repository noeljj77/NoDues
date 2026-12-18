/**
 * UPI IDs (VPAs) look like `name@handle`: `arjun.k@okicici`, `9876543210@ybl`.
 * Validation is deliberately simple and never guesses or completes a handle.
 */

export type UpiIdProblem = 'empty' | 'missing_at' | 'bad_name' | 'bad_handle' | 'too_long';

export type UpiIdCheck = { ok: true; value: string } | { ok: false; reason: UpiIdProblem };

const MAX_LENGTH = 255;
const NAME = /^[a-z0-9][a-z0-9._-]*$/;
const HANDLE = /^[a-z][a-z0-9]{1,63}$/;

/** Checks a UPI ID typed by the user. On success, `value` is trimmed and lower-cased. */
export function validateUpiId(input: string): UpiIdCheck {
  const value = input.trim().toLowerCase();
  if (value === '') return { ok: false, reason: 'empty' };
  if (value.length > MAX_LENGTH) return { ok: false, reason: 'too_long' };

  const at = value.lastIndexOf('@');
  if (at === -1) return { ok: false, reason: 'missing_at' };

  const name = value.slice(0, at);
  const handle = value.slice(at + 1);
  if (name.length < 2 || !NAME.test(name)) return { ok: false, reason: 'bad_name' };
  if (!HANDLE.test(handle)) return { ok: false, reason: 'bad_handle' };
  return { ok: true, value };
}

export function isValidUpiId(input: string): boolean {
  return validateUpiId(input).ok;
}

/** A friendly sentence for each problem, for showing under the input. */
export function upiIdProblemMessage(reason: UpiIdProblem): string {
  switch (reason) {
    case 'empty':
      return 'Enter a UPI ID, like name@okicici.';
    case 'missing_at':
      return 'A UPI ID has an @ in it, like name@okicici.';
    case 'bad_name':
      return 'The part before the @ can only use letters, numbers, dots, dashes and underscores.';
    case 'bad_handle':
      return 'The part after the @ should be your bank or app’s handle, like okicici or ybl.';
    case 'too_long':
      return 'That UPI ID is too long. Check it and try again.';
  }
}
