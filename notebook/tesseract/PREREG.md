# Tesseract.js on CORD photos: pre-registered (written 2026-12-18, before any run)

Question: how well does the demo's real photo path (Tesseract.js 5.1.1, English LSTM, page mode 11, longest side 1600 px, then the shipped bill_model.json) find item prices on CORD v2 receipt photos?

- Data: CORD v2 validation (100) and test (100) photos. Gold prices from CORD's typed labels, scored exactly as in bill_reader.py.
- Arms on the same Tesseract words: every number, rules, shipped model.
- Prediction: model F1 about 0.75 (Tesseract reads small receipt print worse than RapidOCR, which gave 0.903).
- Pass mark: test model F1 >= 0.85 AND model beats rules with paired 95% CI above 0. Below 0.85, the demo's photo path is reported as weaker than the notebook's headline, and the writeup quotes the Tesseract number for the product.
- No settings are tuned on test. If validation shows a setting problem (e.g. scale), it is reported, not fixed silently, and any change is re-run on validation only before one test look.

## Result (shipped Tesseract path)
Validation F1 0.555 [0.456, 0.653]; TEST F1 0.438 [0.355, 0.527], rules 0.441, model minus rules -0.002 [-0.044, +0.039]. Tesseract read 52% of gold item prices on test. FAILED. User chose: switch the app to PP-OCR (2026-12-18).

# PP-OCR in the browser: pre-registered (written 2026-12-18, before any run)
Path: app/ppocr.js (PP-OCRv4 det + rec ONNX from rapidocr_onnxruntime 1.4.4, run with the app's onnxruntime-web 1.20.1), BGR input, photos scaled to longest side 1600 as the app does, words built as the notebook's ocr(), then the shipped bill_model.json.
- Shortcuts (no 180-degree classifier, axis-aligned boxes, one crop per recognizer call) are chosen on validation only. Reading check first: share of gold item prices read at all, port vs the cached RapidOCR words (0.88 expected).
- Pass mark (unchanged): TEST model F1 >= 0.85 AND beats rules with paired 95% CI above 0. Test looked at once.
- Time budget: report seconds per photo in Node (wasm) and in the browser; a phone budget of 10 s per bill is the target, reported, not a pass mark.
- Prediction: F1 about 0.87 (a little under the notebook's 0.903, from the 1600-px scaling and the shortcuts).

## Result (PP-OCR browser path, app/ppocr.js, Node 26 + onnxruntime-web 1.20.1, one thread)
- Reading check, validation: gold item prices read at all 0.958 (cached RapidOCR on full-size photos: 0.970).
- Validation F1 0.952 [0.924, 0.975]; rules 0.863.
- TEST (one look) F1 0.935 [0.903, 0.962]; rules 0.790; model minus rules +0.145 [+0.095, +0.198]; every price right 77.6%; total right 89.5%; adds up 76, of those every price right 71 (93.4%, under the notebook's separate 95% mark).
- PASSED the pass mark. Seconds per photo (Node, one wasm thread): median 6.4 test, 5.8 validation, max 13.3. In the in-app browser the example bill read in 10.2 s plus about 5 s to load the models once. Phone timing not measured.
- No setting was changed after the first validation run.
