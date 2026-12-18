import type { Assignment, Id, Paise, Person } from '../domain/types.ts';
import { largestRemainder } from './largestRemainder.ts';
import {
  SplitError,
  type PersonItemShare,
  type PersonSplit,
  type SplitInput,
  type SplitResult,
} from './types.ts';

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

/**
 * Item lines that nobody has been given yet. The results screen stays blocked
 * until this is empty.
 */
export function unassignedItemIds(input: SplitInput): Id[] {
  const peopleIds = new Set(input.people.map((p) => p.id));
  const assigned = new Set(
    input.assignments.filter((a) => a.shares > 0 && peopleIds.has(a.personId)).map((a) => a.lineId),
  );
  return input.lines.filter((l) => l.kind === 'item' && !assigned.has(l.id)).map((l) => l.id);
}

/** Assignments that share one line equally between everyone: the "split with everyone" shortcut. */
export function everyoneAssignments(
  lineId: Id,
  people: readonly Pick<Person, 'id'>[],
): Assignment[] {
  return people.map((p) => ({ lineId, personId: p.id, shares: 1 }));
}

/**
 * Works out what each person owes, to the paisa.
 *
 * 1. Each item is divided between the people it is assigned to, by their shares.
 * 2. Every other line (tax, service charge, other charges, discount, round-off)
 *    is added into one amount and spread in proportion to each person's item
 *    total. If nobody has any item total, it is spread equally.
 * 3. Every division uses the largest remainder method, so nothing is lost or
 *    invented, and the totals are checked to add up to the bill.
 *
 * @throws {SplitError} for invalid input, unassigned items, a bill whose total is
 * below zero, or (never expected) totals that don't add up.
 */
export function splitBill(input: SplitInput): SplitResult {
  const { people, lines, assignments } = input;

  if (people.length === 0) throw new SplitError('no_people', 'Add at least one person.');

  const personIndex = new Map<Id, number>();
  people.forEach((p, i) => {
    if (personIndex.has(p.id)) {
      throw new SplitError('duplicate_person', `Person ${p.id} is in the split twice.`);
    }
    personIndex.set(p.id, i);
  });

  const lineIds = new Set<Id>();
  for (const line of lines) {
    if (lineIds.has(line.id)) {
      throw new SplitError('unknown_line', `Line ${line.id} appears twice.`, [line.id]);
    }
    lineIds.add(line.id);
    if (!Number.isSafeInteger(line.amountPaise)) {
      throw new SplitError('bad_amount', `“${line.name}” is not a whole number of paise.`, [
        line.id,
      ]);
    }
    if (line.kind === 'item' && line.amountPaise < 0) {
      throw new SplitError('bad_amount', `Item “${line.name}” has a negative amount.`, [line.id]);
    }
  }

  // Shares per item line, per person (people order).
  const itemLines = lines.filter((l) => l.kind === 'item');
  const itemLineIds = new Set(itemLines.map((l) => l.id));
  const sharesByLine = new Map<Id, number[]>(
    itemLines.map((l) => [l.id, Array<number>(people.length).fill(0)]),
  );
  for (const a of assignments) {
    if (!Number.isSafeInteger(a.shares) || a.shares < 0) {
      throw new SplitError('bad_shares', 'Shares must be whole numbers.', [a.lineId]);
    }
    const index = personIndex.get(a.personId);
    if (index === undefined) {
      throw new SplitError('unknown_person', `Person ${a.personId} is not in the split.`, [
        a.lineId,
      ]);
    }
    const shares = sharesByLine.get(a.lineId);
    if (!shares) {
      const reason = lineIds.has(a.lineId) ? 'is not an item' : 'does not exist';
      throw new SplitError('unknown_line', `Line ${a.lineId} ${reason}.`, [a.lineId]);
    }
    shares[index] = (shares[index] ?? 0) + a.shares;
  }

  const unassigned = itemLines
    .filter((l) => sum(sharesByLine.get(l.id) ?? []) === 0)
    .map((l) => l.id);
  if (unassigned.length > 0) {
    throw new SplitError(
      'unassigned_items',
      'Some items aren’t assigned to anyone yet.',
      unassigned,
    );
  }

  // 1. Items.
  const items: PersonItemShare[][] = people.map(() => []);
  const itemsPaise = Array<number>(people.length).fill(0);
  for (const line of itemLines) {
    const shares = sharesByLine.get(line.id) ?? [];
    const totalShares = sum(shares);
    const parts = largestRemainder(line.amountPaise, shares);
    parts.forEach((paise, i) => {
      const personShares = shares[i] ?? 0;
      if (personShares === 0) return;
      items[i]?.push({
        lineId: line.id,
        name: line.name,
        shares: personShares,
        totalShares,
        paise,
      });
      itemsPaise[i] = (itemsPaise[i] ?? 0) + paise;
    });
  }

  // 2. Everything else, as one amount.
  const chargesTotal = sum(lines.filter((l) => !itemLineIds.has(l.id)).map((l) => l.amountPaise));
  // Totals come straight from the bill's lines, never from the divided parts,
  // so the final check below really compares the split with the bill.
  const itemsTotal = sum(itemLines.map((l) => l.amountPaise));
  const billTotal = sum(lines.map((l) => l.amountPaise));
  if (billTotal < 0) {
    throw new SplitError('negative_total', 'The discount is bigger than the bill.');
  }
  const chargeWeights = itemsTotal > 0 ? itemsPaise : Array<number>(people.length).fill(1);
  const chargesPaise = largestRemainder(chargesTotal, chargeWeights);

  const result: PersonSplit[] = people.map((p, i) => {
    const own = itemsPaise[i] ?? 0;
    const charges = chargesPaise[i] ?? 0;
    return {
      personId: p.id,
      items: items[i] ?? [],
      itemsPaise: own,
      chargesPaise: charges,
      totalPaise: own + charges,
    };
  });

  // 3. The invariant: everyone together pays exactly the bill.
  const paid: Paise = sum(result.map((r) => r.totalPaise));
  if (paid !== billTotal) {
    throw new SplitError(
      'sum_mismatch',
      `Shares add up to ${String(paid)} paise, but the bill is ${String(billTotal)} paise.`,
    );
  }

  return {
    people: result,
    itemsPaise: itemsTotal,
    chargesPaise: chargesTotal,
    totalPaise: billTotal,
  };
}
