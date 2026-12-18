import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';

/** Everything PaddleOCR downloads on the first scan: the runtime, both models and the alphabet. */
export function paddleFileUrls(base: string): string[] {
  const model = (file: string) =>
    new URL(`${import.meta.env.BASE_URL}models/paddle/${file}`, base).href;
  return [
    new URL(ortWasmUrl, base).href,
    model('PP-OCRv5_mobile_det_infer.onnx'),
    model('en_PP-OCRv5_mobile_rec_infer.onnx'),
    model('ppocrv5_en_dict.txt'),
  ];
}
