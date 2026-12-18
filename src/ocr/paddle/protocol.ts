import type { GrayImage, OcrProgress, OcrResult } from '../types.ts';

/** Page → worker: read this photo (RGBA pixels, already shrunk to fit). */
export interface ReadRequest {
  id: number;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Worker → page. */
export type WorkerReply =
  | { id: number; type: 'progress'; progress: OcrProgress }
  /** The straightened greyscale photo, sent before the models load so a fallback can use it. */
  | { id: number; type: 'prepared'; image: GrayImage; angle: number }
  | { id: number; type: 'done'; result: OcrResult }
  | { id: number; type: 'error'; code: PaddleErrorCode; message: string };

/**
 * `download`: the models couldn't be fetched (usually offline before the first scan).
 * `load`: they couldn't start on this phone (memory, old browser). `read`: reading itself failed.
 */
export type PaddleErrorCode = 'download' | 'load' | 'read';
