/**
 * Reads a bill photo on the phone: PaddleOCR in a worker, falling back to Tesseract when this
 * phone can't run it. The photo never leaves the device.
 */
import { fitWithin, prepareBill, toGray } from './imagePrep.ts';
import { modelsCached } from './modelStore.ts';
import { paddleFileUrls } from './paddle/files.ts';
import type { ReadRequest, WorkerReply } from './paddle/protocol.ts';
import type { GrayImage, OcrProgress, OcrResult } from './types.ts';

export type OcrErrorCode = 'unreadable' | 'offline' | 'cancelled' | 'failed';

export class OcrError extends Error {
  constructor(
    readonly code: OcrErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'OcrError';
  }
}

export interface ReadOptions {
  signal?: AbortSignal;
  onProgress?: (progress: OcrProgress) => void;
}

/** True when the reading models are already on the phone, so scanning needs no download. */
export function readerReady(): Promise<boolean> {
  return modelsCached(paddleFileUrls(location.href));
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('The image could not be decoded.'));
    };
    img.src = url;
  });
}

/** Decodes the photo (upright, as the camera held it) and shrinks it to at most 1600 px. */
async function decodePhoto(blob: Blob) {
  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await createImageBitmap(blob);
  } catch {
    source = await loadImage(blob);
  }
  const { width, height } = fitWithin(source.width, source.height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No canvas.');
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  if ('close' in source) source.close();
  return { rgba: context.getImageData(0, 0, width, height).data, width, height };
}

let worker: Worker | null = null;
let nextId = 1;

function getWorker(): Worker {
  worker ??= new Worker(new URL('./paddle/paddle.worker.ts', import.meta.url), {
    type: 'module',
  });
  return worker;
}

function stopWorker() {
  worker?.terminate();
  worker = null;
}

type PaddleOutcome =
  | { ok: true; result: OcrResult }
  | { ok: false; code: 'download' | 'load' | 'read' | 'crash'; prepared: Prepared | null };

interface Prepared {
  image: GrayImage;
  angle: number;
}

function readWithPaddle(
  photo: { rgba: Uint8ClampedArray; width: number; height: number },
  onProgress: (p: OcrProgress) => void,
  signal: AbortSignal | undefined,
): Promise<PaddleOutcome> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const w = getWorker();
    let prepared: Prepared | null = null;

    const finish = () => {
      w.removeEventListener('message', onMessage);
      w.removeEventListener('error', onCrash);
      signal?.removeEventListener('abort', onAbort);
    };
    const onMessage = (event: MessageEvent<WorkerReply>) => {
      const reply = event.data;
      if (reply.id !== id) return;
      switch (reply.type) {
        case 'progress':
          onProgress(reply.progress);
          break;
        case 'prepared':
          prepared = { image: reply.image, angle: reply.angle };
          break;
        case 'done':
          finish();
          resolve({ ok: true, result: reply.result });
          break;
        case 'error':
          finish();
          // A worker that failed to load the models might be in a bad state; start afresh.
          if (reply.code !== 'download') stopWorker();
          resolve({ ok: false, code: reply.code, prepared });
      }
    };
    // The worker couldn't start at all, or ran out of memory.
    const onCrash = (event: Event) => {
      event.preventDefault();
      finish();
      stopWorker();
      resolve({ ok: false, code: 'crash', prepared });
    };
    const onAbort = () => {
      finish();
      stopWorker();
      reject(new OcrError('cancelled', 'Reading was cancelled.'));
    };

    w.addEventListener('message', onMessage);
    w.addEventListener('error', onCrash);
    signal?.addEventListener('abort', onAbort);
    // Copied rather than transferred, so the pixels are still here if Tesseract has to take over.
    const request: ReadRequest = { id, ...photo };
    w.postMessage(request);
  });
}

/**
 * Reads the bill in `photo`. Throws an `OcrError`: `unreadable` when the file isn't an image,
 * `offline` when the first scan can't download the reader, `cancelled` when `signal` aborts,
 * `failed` when neither reader could read it.
 */
export async function readBillPhoto(photo: Blob, { signal, onProgress }: ReadOptions = {}) {
  const progress = (p: OcrProgress) => {
    if (!signal?.aborted) onProgress?.(p);
  };
  progress({ stage: 'preparing' });

  let decoded;
  try {
    decoded = await decodePhoto(photo);
  } catch {
    throw new OcrError('unreadable', 'This file couldn’t be opened as a photo.');
  }
  if (signal?.aborted) throw new OcrError('cancelled', 'Reading was cancelled.');

  const outcome = await readWithPaddle(decoded, progress, signal);
  if (outcome.ok) return outcome.result;
  console.warn(`PaddleOCR couldn’t read this bill (${outcome.code}); using the backup reader.`);
  if (outcome.code === 'download') {
    throw new OcrError(
      'offline',
      'NoDues needs the internet once to download its bill reader (about 27 MB). After that it reads bills offline.',
    );
  }

  // This phone can't run PaddleOCR: read with Tesseract instead, loaded only when needed.
  const { readWithTesseract, stopTesseract } = await import('./tesseract.ts');
  const { image, angle } =
    outcome.prepared ?? prepareBill(toGray(decoded.rgba, decoded.width, decoded.height));
  const onAbort = () => void stopTesseract();
  signal?.addEventListener('abort', onAbort);
  try {
    const result = await readWithTesseract(image, angle, progress);
    if (signal?.aborted) throw new OcrError('cancelled', 'Reading was cancelled.');
    return result;
  } catch (error) {
    if (error instanceof OcrError) throw error;
    console.error('The backup reader failed:', error);
    if (signal?.aborted) throw new OcrError('cancelled', 'Reading was cancelled.');
    throw new OcrError(
      navigator.onLine ? 'failed' : 'offline',
      navigator.onLine
        ? 'NoDues couldn’t read this bill on this phone.'
        : 'NoDues needs the internet once to download its bill reader. After that it reads bills offline.',
    );
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}
