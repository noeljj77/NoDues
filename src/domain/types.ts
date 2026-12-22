/**
 * Shapes shared by the database, the parser, the split engine and the screens.
 * All money is integer paise: ₹245.50 is 24550. Never store or add rupees as floats.
 */

/** An amount of money in paise. Always a safe integer. */
export type Paise = number;

/** A random UUID. */
export type Id = string;

export type LineKind = 'item' | 'tax' | 'service' | 'discount' | 'roundoff' | 'other';

export type LineSource = 'ocr' | 'manual';

/** A box on the prepared bill photo, as fractions (0–1) of its width and height. */
export interface BBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BillLine {
  id: Id;
  billId: Id;
  /** Order on the bill, from 0. */
  position: number;
  kind: LineKind;
  name: string;
  /** Whole number, at least 1. Charges use 1. */
  qty: number;
  unitPaise: Paise | null;
  /** Signed: a discount is negative, a round-off can be either. */
  amountPaise: Paise;
  /** 0–1. Manual lines are 1. */
  confidence: number;
  bbox: BBox | null;
  source: LineSource;
}

/**
 * A line as the editor holds it, with the price exactly as typed. For an item the
 * price is per unit; for a charge it's the amount. A discount is typed without a
 * minus and always subtracts; a round-off subtracts when `negative` is set.
 */
export interface EditorLine {
  id: Id;
  kind: LineKind;
  name: string;
  qty: number;
  price: string;
  negative: boolean;
  /** Kept from a scanned line so editing doesn't lose where it came from. */
  origin?: Pick<BillLine, 'confidence' | 'bbox' | 'source'>;
}

export interface Person {
  id: Id;
  ownerId: Id;
  name: string;
  upiId: string | null;
  /** The phone's owner, who usually paid. */
  isSelf: boolean;
  lastUsedAt: string | null;
  /** Taken off the Friends list. Kept so past bills still show their name. */
  forgotten?: boolean;
}

/** Who shared an item line. Shares are whole numbers: 1 each for an equal split, units for a quantity split. */
export interface Assignment {
  lineId: Id;
  personId: Id;
  shares: number;
}
