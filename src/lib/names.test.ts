import { describe, expect, it } from 'vitest';
import { displayName, initials } from './names.ts';

describe('initials', () => {
  it.each([
    ['Arjun Kumar', 'AK'],
    ['bea', 'B'],
    ['  Chetan  R  Shah ', 'CS'],
    ['', ''],
    ['ശ്രീ', 'ശ്രീ'],
    ['E\u0301mile Zola', 'E\u0301Z'],
  ])('%j → %j', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});

describe('displayName', () => {
  it('calls the phone owner "You"', () => {
    expect(displayName({ name: 'Arjun', isSelf: true })).toBe('You');
    expect(displayName({ name: 'Bea', isSelf: false })).toBe('Bea');
  });
});
