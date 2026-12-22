import type { BBox, LineKind, Paise } from '../domain/types.ts';

/** A piece of text the reader found on a line. */
export interface ReadWord {
  text: string;
  /** 0–1. */
  confidence: number;
  bbox?: BBox;
}

/** One line of text as the bill reader returned it. Matches the reader's OcrLine. */
export interface ReadLine {
  text: string;
  confidence: number;
  bbox: BBox | null;
  /** The pieces of the line with their own confidence, when the reader gives them. */
  words?: readonly ReadWord[];
}

/** Why a parsed line needs a second look. */
export type LineFlag =
  /** Quantity × rate is not the printed amount, or the quantity doesn't divide the amount. */
  | 'math'
  /** A number on the line was hard to read or had a letter in it. */
  | 'number'
  /** The words on the line were hard to read. */
  | 'text'
  /** Only numbers were found, with no name. */
  | 'name';

export interface ParsedLine {
  kind: LineKind;
  name: string;
  qty: number;
  /** Price per unit, when the bill prints it or the quantity divides the amount. */
  unitPaise: Paise | null;
  /** Signed: a discount is negative. */
  amountPaise: Paise;
  /** 0–1: how sure the parser is that the line is right as it stands. */
  confidence: number;
  /** Where the line is on the photo. */
  bbox: BBox | null;
  flags: LineFlag[];
}

export interface ParsedBill {
  /** The name at the top of the bill, if there was one. */
  restaurant: string | null;
  lines: ParsedLine[];
  /** The date printed on the bill, as yyyy-mm-dd. */
  billedOn: string | null;
  printedSubtotalPaise: Paise | null;
  /** The grand total printed on the bill, to check the lines against. */
  printedTotalPaise: Paise | null;
}
