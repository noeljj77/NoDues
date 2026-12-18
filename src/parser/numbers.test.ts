import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isQuantity, readNumber } from './numbers.ts';

const paise = (token: string) => readNumber(token)?.paise ?? null;

describe('readNumber', () => {
  it('reads plain amounts and quantities', () => {
    expect(paise('240.00')).toBe(24000);
    expect(paise('240')).toBe(24000);
    expect(paise('240.5')).toBe(24050);
    expect(paise('0.50')).toBe(50);
    expect(paise('2')).toBe(200);
  });

  it('reads grouped amounts, Indian and Western', () => {
    expect(paise('1,280.00')).toBe(128000);
    expect(paise('1,23,456.00')).toBe(12345600);
    expect(paise('1,280')).toBe(128000);
    expect(readNumber('1,280.00')?.grouped).toBe(true);
  });

  it('reads a comma as the decimal point', () => {
    expect(paise('1501,00')).toBe(150100);
    expect(paise('41,25')).toBe(4125);
  });

  it('reads signs before or after, and currency marks', () => {
    expect(paise('-0.50')).toBe(-50);
    expect(paise('−125.00')).toBe(-12500);
    expect(paise('125.00-')).toBe(-12500);
    expect(paise('Rs.240')).toBe(24000);
    expect(paise('₹1,113.00')).toBe(111300);
    expect(paise('-Rs.100')).toBe(-10000);
  });

  it('fixes letters misread as digits, and says so', () => {
    expect(readNumber('1O0.00')).toMatchObject({ paise: 10000, fixed: true });
    expect(readNumber('l20.00')).toMatchObject({ paise: 12000, fixed: true });
    expect(readNumber('2S0.00')).toMatchObject({ paise: 25000, fixed: true });
    expect(readNumber('240.00')?.fixed).toBe(false);
  });

  it('is not fooled by words, percentages, dates and codes', () => {
    for (const token of [
      'Total',
      '2.5%',
      '5%',
      '18/12/2026',
      '20:41',
      '12in',
      '500ml',
      '(FLAT100)',
      'S.C.',
      'Sl',
      '',
    ]) {
      expect(readNumber(token), token).toBeNull();
    }
  });

  it('turns any whole number of paise printed with two decimals back into the same paise', () => {
    void fc.assert(
      fc.property(fc.integer({ min: -99_999_999, max: 99_999_999 }), (value) => {
        const abs = Math.abs(value);
        const text = `${value < 0 ? '-' : ''}${String(Math.trunc(abs / 100))}.${String(abs % 100).padStart(2, '0')}`;
        expect(paise(text)).toBe(value);
      }),
    );
  });
});

describe('isQuantity', () => {
  it('accepts small whole numbers only', () => {
    const quantity = (token: string) => {
      const n = readNumber(token);
      return n !== null && isQuantity(n);
    };
    expect(quantity('2')).toBe(true);
    expect(quantity('12')).toBe(true);
    expect(quantity('2.00')).toBe(false);
    expect(quantity('1,000')).toBe(false);
    expect(quantity('0')).toBe(false);
  });
});
