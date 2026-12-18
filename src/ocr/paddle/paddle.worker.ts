/**
 * Reads bill photos with PaddleOCR in a worker, so the screen never freezes. Loads the models on
 * the first scan and keeps them for the next.
 */
import * as ort from 'onnxruntime-web/wasm';
import { prepareBill, toGray } from '../imagePrep.ts';
import { groupIntoLines } from '../lines.ts';
import { loadModels } from '../modelStore.ts';
import type { OcrProgress, OcrWord } from '../types.ts';
import { boxesFromProbMap, detInput, detInputSize } from './detect.ts';
import { paddleFileUrls } from './files.ts';
import type { PaddleErrorCode, ReadRequest, WorkerReply } from './protocol.ts';
import { classLabels, ctcDecode, parseDictionary, recInput, REC_HEIGHT } from './recognize.ts';

interface WorkerScope {
  postMessage(message: WorkerReply, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<ReadRequest>) => void) | null;
  location: { href: string };
}
const scope = self as unknown as WorkerScope;

const PADDLE_FILES = paddleFileUrls(scope.location.href);

class PaddleError extends Error {
  constructor(
    readonly code: PaddleErrorCode,
    message: string,
  ) {
    super(message);
  }
}

interface Models {
  det: ort.InferenceSession;
  rec: ort.InferenceSession;
  dictionary: string[];
}
let models: Promise<Models> | null = null;

async function loadPaddle(onProgress: (p: OcrProgress) => void): Promise<Models> {
  let files: Uint8Array[];
  try {
    files = await loadModels(PADDLE_FILES, (done, total) => {
      onProgress({ stage: 'downloading', done, total, unit: 'bytes' });
    });
  } catch (error) {
    throw new PaddleError('download', String(error));
  }
  const [wasm, det, rec, dict] = files;
  if (!wasm || !det || !rec || !dict) throw new PaddleError('download', 'A model file is missing.');
  try {
    ort.env.wasm.wasmBinary = wasm;
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    const options: ort.InferenceSession.SessionOptions = {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    };
    const [detSession, recSession] = await Promise.all([
      ort.InferenceSession.create(det, options),
      ort.InferenceSession.create(rec, options),
    ]);
    return {
      det: detSession,
      rec: recSession,
      dictionary: parseDictionary(new TextDecoder().decode(dict)),
    };
  } catch (error) {
    throw new PaddleError('load', String(error));
  }
}

function firstOutput(
  results: ort.InferenceSession.OnnxValueMapType,
  session: ort.InferenceSession,
) {
  const name = session.outputNames[0] ?? '';
  const tensor = results[name];
  if (!tensor) throw new PaddleError('read', 'The reader gave no output.');
  return { data: tensor.data as Float32Array, dims: tensor.dims };
}

async function read(
  request: ReadRequest,
  post: (reply: WorkerReply, transfer?: Transferable[]) => void,
) {
  const start = performance.now();
  const progress = (p: OcrProgress) => {
    post({ id: request.id, type: 'progress', progress: p });
  };

  progress({ stage: 'preparing' });
  const { image, angle } = prepareBill(toGray(request.rgba, request.width, request.height));
  post({ id: request.id, type: 'prepared', image: { ...image, data: image.data.slice() }, angle });

  models ??= loadPaddle(progress).catch((error: unknown) => {
    models = null;
    throw error;
  });
  const { det, rec, dictionary } = await models;

  progress({ stage: 'finding' });
  const size = detInputSize(image.width, image.height);
  const detResults = await det.run({
    [det.inputNames[0] ?? 'x']: new ort.Tensor(
      'float32',
      detInput(image, size.width, size.height),
      [1, 3, size.height, size.width],
    ),
  });
  const probMap = firstOutput(detResults, det);
  const mapHeight = probMap.dims[2] ?? size.height;
  const mapWidth = probMap.dims[3] ?? size.width;
  const sx = image.width / mapWidth;
  const sy = image.height / mapHeight;
  const boxes = boxesFromProbMap(probMap.data, mapWidth, mapHeight).map((b) => ({
    x: b.x * sx,
    y: b.y * sy,
    w: b.w * sx,
    h: b.h * sy,
  }));

  const words: OcrWord[] = [];
  let labels: string[] | null = null;
  for (const [i, box] of boxes.entries()) {
    progress({ stage: 'reading', done: i, total: boxes.length, unit: 'lines' });
    const input = recInput(image, box);
    const results = await rec.run({
      [rec.inputNames[0] ?? 'x']: new ort.Tensor('float32', input.data, [
        1,
        3,
        REC_HEIGHT,
        input.width,
      ]),
    });
    const out = firstOutput(results, rec);
    const steps = out.dims[1] ?? 0;
    const classes = out.dims[2] ?? 0;
    labels ??= classLabels(dictionary, classes);
    const { text, confidence } = ctcDecode(out.data, steps, classes, labels);
    if (text === '') continue;
    words.push({
      text,
      confidence,
      bbox: {
        x: box.x / image.width,
        y: box.y / image.height,
        w: box.w / image.width,
        h: box.h / image.height,
      },
    });
  }

  post({
    id: request.id,
    type: 'done',
    result: {
      engine: 'paddle',
      lines: groupIntoLines(words),
      angle,
      width: image.width,
      height: image.height,
      ms: Math.round(performance.now() - start),
    },
  });
}

// One photo at a time: a new request waits for the one before it.
let queue = Promise.resolve();

scope.onmessage = (event) => {
  const request = event.data;
  const post = (reply: WorkerReply, transfer?: Transferable[]) => {
    scope.postMessage(reply, transfer);
  };
  queue = queue.then(() =>
    read(request, post).catch((error: unknown) => {
      console.error('PaddleOCR failed:', error);
      post({
        id: request.id,
        type: 'error',
        code: error instanceof PaddleError ? error.code : 'read',
        message: error instanceof Error ? error.message : String(error),
      });
    }),
  );
};
