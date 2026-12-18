import { describe, expect, it } from 'vitest';
import { buildShareText } from './share.ts';

const bea = {
  items: [
    { lineId: 'paneer', name: 'Paneer Tikka', shares: 1, totalShares: 2, paise: 22000 },
    { lineId: 'dal', name: 'Dal Makhani', shares: 1, totalShares: 3, paise: 8667 },
    { lineId: 'soup', name: 'Tomato Soup', shares: 1, totalShares: 1, paise: 0 },
  ],
  chargesPaise: 1533,
  totalPaise: 32200,
};

describe('buildShareText', () => {
  it('lists who paid, where, the items, the amount and the UPI ID', () => {
    expect(
      buildShareText({
        friendName: 'Bea',
        payerName: 'Arjun',
        payerUpiId: 'arjun@okicici',
        restaurant: 'Barbeque Nation',
        billedAt: new Date(2026, 11, 18, 21, 30),
        split: bea,
      }),
    ).toBe(
      [
        'Hi Bea, here’s your share of the bill at Barbeque Nation on 18 Dec. Arjun paid.',
        '',
        '• Paneer Tikka (1/2): ₹220.00',
        '• Dal Makhani (1/3): ₹86.67',
        '• Tomato Soup: ₹0.00',
        '• Tax and charges: ₹15.33',
        '',
        'Your share: ₹322.00',
        'Pay Arjun on UPI: arjun@okicici',
      ].join('\n'),
    );
  });

  it('leaves out the restaurant when there is none and a zero charges line', () => {
    const text = buildShareText({
      friendName: 'Chetan',
      payerName: 'Arjun',
      payerUpiId: 'arjun@okicici',
      restaurant: '  ',
      billedAt: new Date(2026, 0, 5),
      split: { items: [], chargesPaise: 0, totalPaise: 0 },
    });
    expect(text.split('\n')[0]).toBe(
      'Hi Chetan, here’s your share of the bill on 5 Jan. Arjun paid.',
    );
    expect(text).not.toContain('charges');
  });

  it('labels a net discount', () => {
    const text = buildShareText({
      friendName: 'Bea',
      payerName: 'Arjun',
      payerUpiId: 'arjun@okicici',
      restaurant: null,
      billedAt: new Date(2026, 11, 18),
      split: { items: [], chargesPaise: -1200, totalPaise: 10000 },
    });
    expect(text).toContain('• Discount, after tax and charges: -₹12.00');
  });

  it('has no upi:// link, since WhatsApp would not make it tappable', () => {
    const text = buildShareText({
      friendName: 'Bea',
      payerName: 'Arjun',
      payerUpiId: 'arjun@okicici',
      restaurant: null,
      billedAt: new Date(2026, 11, 18),
      split: bea,
    });
    expect(text).not.toContain('upi://');
  });
});
