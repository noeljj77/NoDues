import type { Assignment, BillLine, Id, Paise, Person } from '../domain/types.ts';

export type SplitLine = Pick<BillLine, 'id' | 'kind' | 'name' | 'amountPaise'>;

export interface SplitInput {
  /** Everyone in the split, in the order they were added. Ties go to earlier people. */
  people: readonly Pick<Person, 'id'>[];
  lines: readonly SplitLine[];
  assignments: readonly Assignment[];
}

export interface PersonItemShare {
  lineId: Id;
  name: string;
  /** This person's shares of the item. */
  shares: number;
  /** Everyone's shares of the item together. */
  totalShares: number;
  paise: Paise;
}

export interface PersonSplit {
  personId: Id;
  /** Items this person shares, in bill order. */
  items: PersonItemShare[];
  itemsPaise: Paise;
  /** Their part of tax, service charge, other charges, discount and round-off together. */
  chargesPaise: Paise;
  totalPaise: Paise;
}

export interface SplitResult {
  /** One entry per person, in the same order as the input. */
  people: PersonSplit[];
  itemsPaise: Paise;
  chargesPaise: Paise;
  totalPaise: Paise;
}

export type SplitErrorCode =
  | 'no_people'
  | 'duplicate_person'
  | 'unknown_person'
  | 'unknown_line'
  | 'bad_amount'
  | 'bad_shares'
  | 'unassigned_items'
  | 'negative_total'
  | 'sum_mismatch';

export class SplitError extends Error {
  override readonly name = 'SplitError';

  constructor(
    readonly code: SplitErrorCode,
    message: string,
    readonly lineIds: readonly Id[] = [],
  ) {
    super(message);
  }
}
