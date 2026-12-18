import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { assertPaise, formatInr, paiseToDecimal, parseRupees } from './money.ts';

describe('formatInr', () => {
  it.each([
    [0, '₹0.00'],
    [5, '₹0.05'],
    [24550, '₹245.50'],
    [111300, '₹1,113.00'],
    [10000000, '₹1,00,000.00'],
    [12345600, '₹1,23,456.00'],
    [123456789012, '₹1,23,45,67,890.12'],
    [-500, '-₹5.00'],
  ])('formats %i paise as %s', (paise, expected) => {
    expect(formatInr(paise)).toBe(expected);
  });

  it('rejects fractions of a paisa', () => {
    expect(() => formatInr(10.5)).toThrow(RangeError);
    expect(() => formatInr(Number.NaN)).toThrow(RangeError);
  });

  it('round-trips through its digits for any amount', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: -1e13, max: 1e13 }), (paise) => {
        const digits = formatInr(paise).replace(/[^\d-]/g, '');
        expect(Number(digits)).toBe(paise);
      }),
    );
  });
});

describe('paiseToDecimal', () => {
  it.each([
    [0, '0.00'],
    [7, '0.07'],
    [54251, '542.51'],
    [10000000, '100000.00'],
    [-1, '-0.01'],
  ])('formats %i paise as %s', (paise, expected) => {
    expect(paiseToDecimal(paise)).toBe(expected);
  });
});

describe('assertPaise', () => {
  it('accepts whole numbers and rejects everything else', () => {
    expect(() => {
      assertPaise(100);
    }).not.toThrow();
    expect(() => {
      assertPaise(0.1 + 0.2);
    }).toThrow(/whole number of paise/);
    expect(() => {
      assertPaise(Number.MAX_SAFE_INTEGER + 1);
    }).toThrow();
  });
});

describe('parseRupees', () => {
  it.each<[string, number]>([
    ['60', 6000],
    ['245.5', 24550],
    ['245.50', 24550],
    ['₹1,113', 111300],
    ['1,23,456.00', 12345600],
    [' 60 ', 6000],
    ['Rs. 90', 9000],
    ['.5', 50],
    ['7.', 700],
    ['0', 0],
  ])('reads %j as %i paise', (input, paise) => {
    expect(parseRupees(input)).toBe(paise);
  });

  it.each(['', '.', 'abc', '12.345', '1.2.3', '-5', '1e3', '₹'])('rejects %j', (input) => {
    expect(parseRupees(input)).toBeNull();
  });

  it('reads negatives only when allowed', () => {
    expect(parseRupees('-0.25', { allowNegative: true })).toBe(-25);
    expect(parseRupees('−1', { allowNegative: true })).toBe(-100);
    expect(parseRupees('-0', { allowNegative: true })).toBe(0);
  });

  it('round-trips with paiseToDecimal', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: -1e12, max: 1e12 }), (paise) => {
        expect(parseRupees(paiseToDecimal(paise), { allowNegative: true })).toBe(paise);
      }),
    );
  });
});
