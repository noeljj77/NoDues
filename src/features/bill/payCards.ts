import { stillOwes, toSplitInput, type BillPerson, type LoadedBill } from '../../db/bills.ts';
import { splitBill } from '../../split/splitBill.ts';
import { SplitError, type PersonSplit } from '../../split/types.ts';
import { buildShareText } from '../../upi/share.ts';
import { buildUpiNote, buildUpiUri } from '../../upi/uri.ts';
import { validateUpiId } from '../../upi/vpa.ts';

export interface PayCard {
  person: BillPerson;
  /** Position on the bill, for the avatar colour. */
  index: number;
  isPayer: boolean;
  split: PersonSplit;
  /** What they still have to pay. Zero for the payer and anyone who has paid it all. */
  duePaise: number;
  /** The UPI link for this person to pay the payer. Null for the payer, nothing left to pay, or no payer UPI ID yet. */
  upiUri: string | null;
  /** The WhatsApp message. Null for the payer, nothing left to pay, or no payer details yet. */
  shareText: string | null;
}

export type PayCards =
  | {
      ok: true;
      cards: PayCard[];
      totalPaise: number;
      /** The payer, whose name and UPI ID every request uses. */
      payer: BillPerson;
      /** The payer's checked UPI ID, or null until they add a valid one. */
      payerUpiId: string | null;
    }
  /** A line has no name or a price that can't be read, so any amounts would be out of date. */
  | { ok: false; unfinished: true }
  | { ok: false; unfinished: false; error: SplitError };

/**
 * Splits a stored bill and builds one card per person, highest amount first
 * (ties keep the order people were added). The payer's card has no request.
 */
export function buildPayCards(loaded: LoadedBill): PayCards {
  if (loaded.unfinished?.length) return { ok: false, unfinished: true };
  const payer = loaded.people.find((p) => p.id === loaded.bill.payerPersonId);
  if (!payer)
    return {
      ok: false,
      unfinished: false,
      error: new SplitError('unknown_person', 'The payer is missing.'),
    };

  let result;
  try {
    result = splitBill(toSplitInput(loaded));
  } catch (error) {
    if (error instanceof SplitError) return { ok: false, unfinished: false, error };
    throw error;
  }

  const vpa = validateUpiId(payer.upiId ?? '');
  const payerUpiId = vpa.ok ? vpa.value : null;
  const payerName = payer.name.trim();
  const billedAt = new Date(loaded.bill.billedAt);
  const note = buildUpiNote(loaded.bill.restaurant, billedAt);

  const cards = result.people.map((split, index): PayCard => {
    const person = loaded.people[index];
    if (!person) throw new Error('Split and people are out of step.');
    const isPayer = person.id === payer.id;
    const duePaise = isPayer ? 0 : stillOwes(split.totalPaise, person);
    const canRequest = duePaise > 0 && payerUpiId !== null && payerName !== '';
    return {
      person,
      index,
      isPayer,
      split,
      duePaise,
      upiUri: canRequest
        ? buildUpiUri({
            payeeVpa: payerUpiId,
            payeeName: payerName,
            amountPaise: duePaise,
            note,
          })
        : null,
      shareText: canRequest
        ? buildShareText({
            friendName: person.name,
            payerName,
            payerUpiId,
            restaurant: loaded.bill.restaurant,
            billedAt,
            split,
            duePaise,
          })
        : null,
    };
  });

  cards.sort((a, b) => b.split.totalPaise - a.split.totalPaise || a.index - b.index);
  return { ok: true, cards, totalPaise: result.totalPaise, payer, payerUpiId };
}
