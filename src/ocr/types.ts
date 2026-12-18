import type { BBox } from '../domain/types.ts';

export type OcrEngineName = 'paddle' | 'tesseract';

/** A greyscale image, one byte per pixel, row by row. */
export interface GrayImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** A piece of text the reader found, with where it sits on the prepared photo. */
export interface OcrWord {
  text: string;
  /** 0–1. */
  confidence: number;
  bbox: BBox;
}

/** One printed line of the bill, left to right. */
export interface OcrLine {
  text: string;
  /** 0–1: the lowest of its words, so one doubtful number marks the whole line. */
  confidence: number;
  bbox: BBox;
  words: OcrWord[];
}

export interface OcrResult {
  engine: OcrEngineName;
  lines: OcrLine[];
  /**
   * How far the photo was turned to straighten it, in degrees, clockwise. Boxes are fractions of
   * the straightened photo, so a screen showing the original turns it by this much first.
   */
  angle: number;
  /** Size of the prepared photo the boxes refer to. */
  width: number;
  height: number;
  /** How long reading took, in milliseconds. */
  ms: number;
}

export type OcrStage = 'preparing' | 'downloading' | 'finding' | 'reading';

export interface OcrProgress {
  stage: OcrStage;
  /** How far along, when known: `done` out of `total`, counted in `unit`. */
  done?: number;
  total?: number;
  unit?: 'bytes' | 'lines' | 'percent';
}
