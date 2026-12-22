import { formatDayMonth } from '../lib/dates.ts';
import { formatInr } from '../lib/money.ts';
import type { Paise } from '../domain/types.ts';
import type { PersonSplit } from '../split/types.ts';

export interface ShareTextInput {
  friendName: string;
  payerName: string;
  payerUpiId: string;
  restaurant: string | null;
  billedAt: Date;
  split: Pick<PersonSplit, 'items' | 'chargesPaise' | 'totalPaise'>;
  /** What's left to pay, when they have already paid part of it. */
  duePaise?: Paise;
}

/**
 * The WhatsApp message for one friend: who paid, where, their items, their
 * amount and the payer's UPI ID. Plain text, because WhatsApp doesn't make
 * `upi://` links tappable, so the message never relies on one.
 */
export function buildShareText({
  friendName,
  payerName,
  payerUpiId,
  restaurant,
  billedAt,
  split,
  duePaise = split.totalPaise,
}: ShareTextInput): string {
  const place = restaurant?.trim() ? ` at ${restaurant.trim()}` : '';
  const lines = [
    `Hi ${friendName.trim()}, here’s your share of the bill${place} on ${formatDayMonth(billedAt)}. ${payerName.trim()} paid.`,
    '',
  ];

  for (const item of split.items) {
    const part =
      item.shares === item.totalShares
        ? ''
        : ` (${String(item.shares)}/${String(item.totalShares)})`;
    lines.push(`• ${item.name}${part}: ${formatInr(item.paise)}`);
  }
  if (split.chargesPaise !== 0) {
    const label = split.chargesPaise > 0 ? 'Tax and charges' : 'Discount, after tax and charges';
    lines.push(`• ${label}: ${formatInr(split.chargesPaise)}`);
  }

  lines.push('', `Your share: ${formatInr(split.totalPaise)}`);
  if (duePaise !== split.totalPaise) {
    lines.push(
      `Already paid: ${formatInr(split.totalPaise - duePaise)}`,
      `Left to pay: ${formatInr(duePaise)}`,
    );
  }
  lines.push(`Pay ${payerName.trim()} on UPI: ${payerUpiId}`);
  return lines.join('\n');
}
