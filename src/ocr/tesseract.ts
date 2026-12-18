/**
 * The backup reader, for phones that can't run PaddleOCR. Tesseract.js runs in its own worker;
 * every file it needs is served by NoDues, so nothing leaves the phone.
 */
import { createWorker, OEM, PSM, type Worker as TesseractWorker } from 'tesseract.js';
import tesseractWorkerUrl from 'tesseract.js/dist/worker.min.js?url';
import tesseractCoreUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import { toRgba } from './imagePrep.ts';
import { groupIntoLines } from './lines.ts';
import type { GrayImage, OcrProgress, OcrResult, OcrWord } from './types.ts';

let worker: Promise<TesseractWorker> | null = null;

function getWorker(onProgress: (p: OcrProgress) => void): Promise<TesseractWorker> {
  worker ??= createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: new URL(tesseractWorkerUrl, location.href).href,
    corePath: new URL(tesseractCoreUrl, location.href).href,
    langPath: new URL(`${import.meta.env.BASE_URL}models/tesseract`, location.href).href,
    gzip: false,
    logger: (message) => {
      if (message.status.includes('loading')) {
        onProgress({
          stage: 'downloading',
          done: Math.round(message.progress * 100),
          total: 100,
          unit: 'percent',
        });
      } else if (message.status === 'recognizing text') {
        onProgress({
          stage: 'reading',
          done: Math.round(message.progress * 100),
          total: 100,
          unit: 'percent',
        });
      }
    },
  }).then(async (w) => {
    // Read the bill as one block of text: the column modes split the prices off as a column
    // of their own and lose them.
    await w.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      preserve_interword_spaces: '1',
    });
    return w;
  });
  worker.catch(() => {
    worker = null;
  });
  return worker;
}

/** Stops the backup reader and frees its memory. */
export async function stopTesseract(): Promise<void> {
  const current = worker;
  worker = null;
  if (current) await (await current).terminate();
}

/** Reads an already prepared (greyscale, straightened) photo. */
export async function readWithTesseract(
  image: GrayImage,
  angle: number,
  onProgress: (p: OcrProgress) => void,
): Promise<OcrResult> {
  const start = performance.now();
  const tesseract = await getWorker(onProgress);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas
    .getContext('2d')
    ?.putImageData(new ImageData(toRgba(image), image.width, image.height), 0, 0);

  onProgress({ stage: 'reading', done: 0, total: 100, unit: 'percent' });
  const { data } = await tesseract.recognize(canvas, {}, { blocks: true });
  const words: OcrWord[] = [];
  for (const block of data.blocks ?? []) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        for (const word of line.words) {
          const { x0, y0, x1, y1 } = word.bbox;
          words.push({
            text: word.text,
            confidence: word.confidence / 100,
            bbox: {
              x: x0 / image.width,
              y: y0 / image.height,
              w: (x1 - x0) / image.width,
              h: (y1 - y0) / image.height,
            },
          });
        }
      }
    }
  }

  return {
    engine: 'tesseract',
    lines: groupIntoLines(words),
    angle,
    width: image.width,
    height: image.height,
    ms: Math.round(performance.now() - start),
  };
}
