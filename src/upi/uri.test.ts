import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { buildUpiNote, buildUpiUri, cleanUpiText, formatUpiAmount } from './uri.ts';

describe('formatUpiAmount', () => {
  it.each([
    [1, '0.01'],
    [100, '1.00'],
    [54251, '542.51'],
    [32200, '322.00'],
    [12345678, '123456.78'],
  ])('formats %i paise as %s', (paise, expected) => {
    expect(formatUpiAmount(paise)).toBe(expected);
  });

  it('refuses zero, negative and fractional amounts', () => {
    expect(() => formatUpiAmount(0)).toThrow(RangeError);
    expect(() => formatUpiAmount(-100)).toThrow(RangeError);
    expect(() => formatUpiAmount(10.5)).toThrow(RangeError);
  });

  it('always has exactly two decimals and the same value', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 1e12 }), (paise) => {
        const am = formatUpiAmount(paise);
        expect(am).toMatch(/^\d+\.\d{2}$/);
        expect(Number(am.replace('.', ''))).toBe(paise);
      }),
    );
  });
});

describe('buildUpiNote', () => {
  it('names the restaurant and date', () => {
    expect(buildUpiNote('Barbeque Nation', new Date(2026, 11, 18, 21, 30))).toBe(
      'NoDues: Barbeque Nation 18 Dec',
    );
  });

  it('uses "bill" when there is no restaurant name', () => {
    expect(buildUpiNote(null, new Date(2026, 0, 5))).toBe('NoDues: bill 5 Jan');
    expect(buildUpiNote('   ', new Date(2026, 8, 30))).toBe('NoDues: bill 30 Sep');
  });

  it('stays at 50 characters or fewer', () => {
    const note = buildUpiNote(
      'The Very Long Name Of A Rooftop Restaurant And Bar',
      new Date(2026, 11, 18),
    );
    expect(note.length).toBeLessThanOrEqual(50);
    expect(note).toMatch(/^NoDues: The Very Long .* 18 Dec$/);
  });

  it('drops characters UPI apps may reject', () => {
    expect(buildUpiNote('Café 🍕 Delhi\n6', new Date(2026, 11, 18))).toBe(
      'NoDues: Cafe Delhi 6 18 Dec',
    );
  });
});

describe('cleanUpiText', () => {
  it('keeps printable ASCII, collapses spaces and caps length', () => {
    expect(cleanUpiText('  Arjun\t Kumar  ')).toBe('Arjun Kumar');
    expect(cleanUpiText('x'.repeat(80))).toHaveLength(50);
  });
});

describe('buildUpiUri', () => {
  const request = {
    payeeVpa: 'arjun@okicici',
    payeeName: 'Arjun',
    amountPaise: 32200,
    note: 'NoDues: Barbeque Nation 18 Dec',
  };

  it('builds a person-to-person UPI link', () => {
    expect(buildUpiUri(request)).toBe(
      'upi://pay?pa=arjun@okicici&pn=Arjun&am=322.00&cu=INR&tn=NoDues%3A%20Barbeque%20Nation%2018%20Dec',
    );
  });

  it('has no merchant fields', () => {
    const params = new URLSearchParams(buildUpiUri(request).split('?')[1]);
    expect([...params.keys()]).toEqual(['pa', 'pn', 'am', 'cu', 'tn']);
    for (const merchant of ['mc', 'tr', 'mode']) expect(params.has(merchant)).toBe(false);
  });

  it('encodes every value so a name or note cannot add parameters', () => {
    const uri = buildUpiUri({ ...request, payeeName: 'A&B=C', note: 'x&am=1.00' });
    const params = new URLSearchParams(uri.split('?')[1]);
    expect(params.get('pn')).toBe('A&B=C');
    expect(params.get('tn')).toBe('x&am=1.00');
    expect(params.getAll('am')).toEqual(['322.00']);
  });

  it('normalises the UPI ID and keeps its @ readable', () => {
    expect(buildUpiUri({ ...request, payeeVpa: ' Arjun.K@OKICICI ' })).toMatch(
      /^upi:\/\/pay\?pa=arjun\.k@okicici&/,
    );
  });

  it('falls back to the UPI ID name when the payer name has no usable characters', () => {
    const params = new URLSearchParams(
      buildUpiUri({ ...request, payeeName: 'अर्जुन' }).split('?')[1],
    );
    expect(params.get('pn')).toBe('arjun');
  });

  it('refuses an invalid UPI ID or a zero amount', () => {
    expect(() => buildUpiUri({ ...request, payeeVpa: 'arjun' })).toThrow(/Invalid UPI ID/);
    expect(() => buildUpiUri({ ...request, amountPaise: 0 })).toThrow(RangeError);
  });
});
