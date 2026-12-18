# Third-party notices

NoDues ships these files so bills can be read on the phone, with nothing uploaded.

## PaddleOCR models

`public/models/paddle/` holds PaddleOCR's PP-OCRv5 mobile text detection model, its English
recognition model and that model's character list, converted to ONNX.

- Source: PaddleOCR by PaddlePaddle (Baidu), <https://github.com/PaddlePaddle/PaddleOCR>
- ONNX conversion: <https://huggingface.co/snowfluke/ppu-paddle-ocr-models>
- Licence: Apache License 2.0

| File                                | Bytes     | SHA-256                                                            |
| ----------------------------------- | --------- | ------------------------------------------------------------------ |
| `PP-OCRv5_mobile_det_infer.onnx`    | 4,748,769 | `d7fe3ea74652890722c0f4d02458b7261d9f5ae6c92904d05707c9eb155c7924` |
| `en_PP-OCRv5_mobile_rec_infer.onnx` | 7,855,803 | `1081b104a3c44d103511f150763d997a846994431c5775a800c802254c1124bf` |
| `ppocrv5_en_dict.txt`               | 1,417     | `c60d46e9e01d500ed6388fe8681051eac9cf6692e0d57238315be171927a0a1b` |

## Tesseract English data

`public/models/tesseract/eng.traineddata` is the fast English model, used only when a phone
can't run the PaddleOCR models.

- Source: <https://github.com/tesseract-ocr/tessdata_fast>
- Licence: Apache License 2.0

| File              | Bytes     | SHA-256                                                            |
| ----------------- | --------- | ------------------------------------------------------------------ |
| `eng.traineddata` | 4,113,088 | `7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2` |

## Libraries

ONNX Runtime Web (MIT, Microsoft) and Tesseract.js (Apache License 2.0) are npm dependencies;
their licences are in their packages.
