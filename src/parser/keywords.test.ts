import { describe, expect, it } from 'vitest';
import { hasDate, nearlyEqual, roleOf } from './keywords.ts';

const role = (text: string) => roleOf(text.split(' '));

describe('roleOf', () => {
  it('knows the summary lines, in any case', () => {
    expect(role('Sub Total')).toBe('subtotal');
    expect(role('SUBTOTAL')).toBe('subtotal');
    expect(role('Item Total')).toBe('subtotal');
    expect(role('CGST 2.5%')).toBe('tax');
    expect(role('sgst @ 2.5%')).toBe('tax');
    expect(role('IGST 5%')).toBe('tax');
    expect(role('GST 5%')).toBe('tax');
    expect(role('VAT 20% on Liquor')).toBe('tax');
    expect(role('Service Charge 10%')).toBe('service');
    expect(role('S.C. 5%')).toBe('service');
    expect(role('SC')).toBe('service');
    expect(role('Discount 10%')).toBe('discount');
    expect(role('Disc (FLAT100)')).toBe('discount');
    expect(role('Round Off')).toBe('roundoff');
    expect(role('R/O')).toBe('roundoff');
    expect(role('Grand Total')).toBe('total');
    expect(role('Net Amount')).toBe('total');
    expect(role('Bill Amount')).toBe('total');
    expect(role('TOTAL')).toBe('total');
    expect(role('Packing Charges')).toBe('other');
  });

  it('tolerates one misread letter in longer keywords', () => {
    expect(role('Sub Totel')).toBe('subtotal');
    expect(role('Grand T0tal')).toBe('total');
    expect(role('Rond Off')).toBe('roundoff');
    expect(role('Dicsount')).toBe('discount');
    expect(role('Servise Charge')).toBe('service');
  });

  it('treats header and footer text as noise', () => {
    for (const text of [
      'GSTIN: 29ABCDE1234F1Z5',
      'GST No 29ABCDE1234F1Z5',
      'FSSAI Lic No 10819004000123',
      'Bill No: 4521 Table: 7',
      'Cashier: Rhea',
      'Total Qty: 7',
      'Items: 11',
      'Thank you! Visit again',
      'Ph: 080 4123 5566',
    ]) {
      expect(role(text), text).toBe('noise');
    }
  });

  it('spots the row of column names', () => {
    expect(role('Item Qty Rate Amount')).toBe('columns');
    expect(role('Qty Item Amt')).toBe('columns');
  });

  it('leaves dishes alone', () => {
    for (const text of [
      'Paneer Tikka',
      'Mineral Water',
      'Boneless Chicken',
      'Filter Coffee',
      'Ground Nut Chutney',
      'Cashew Curry',
    ]) {
      expect(role(text), text).toBeNull();
    }
  });
});

describe('nearlyEqual', () => {
  it('allows one change', () => {
    expect(nearlyEqual('total', 'totl')).toBe(true);
    expect(nearlyEqual('total', 'totals')).toBe(true);
    expect(nearlyEqual('total', 'tatal')).toBe(true);
    expect(nearlyEqual('total', 'otal')).toBe(true);
    expect(nearlyEqual('total', 'ttoal')).toBe(true);
    expect(nearlyEqual('total', 'tl')).toBe(false);
    expect(nearlyEqual('total', 'tatul')).toBe(false);
  });
});

describe('hasDate', () => {
  it('finds dates and times', () => {
    expect(hasDate('Date: 18/12/2026')).toBe(true);
    expect(hasDate('18-12-2026 16:05')).toBe(true);
    expect(hasDate('18 Dec 2026  13:48')).toBe(true);
    expect(hasDate('Paneer Tikka 2 220.00 440.00')).toBe(false);
  });
});
