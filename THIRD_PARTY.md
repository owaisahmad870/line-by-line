# Third-party parts

The MIT licence in `LICENSE` covers this project's own code. These parts keep their own licences.

| Part | Where | Licence |
|---|---|---|
| Tesseract.js and tesseract.js-core (photo text reading) | `app/vendor/tesseract/` | Apache-2.0 (`LICENSE-tesseract.js.md`) |
| Tesseract English model | `app/vendor/tesseract/lang/` | Apache-2.0 |
| ONNX Runtime Web | `app/vendor/ort/` | MIT |
| DINOv2-small, ONNX export (seen-before photo check) | `app/vendor/dino/` | Apache-2.0 |
| SlimSAM-77, ONNX (animal cut-out) | `app/vendor/sam/` | Apache-2.0 |
| Schibsted Grotesk, Instrument Sans, DM Mono | `app/fonts/` | SIL Open Font License 1.1 (`app/fonts/LICENSE.txt`) |
| Animal photos and clips | `app/demo-media/`, `app/examples/photos/` | CC BY 2.0 and CC0, credited in `app/demo-media/CREDITS.txt` and on each page |
| CORD v2 receipts (used by the notebook, not shipped here) | downloaded at run time | CC BY 4.0 |
| Bill tagger model | `app/vendor/bill/bill_model.json` | This project (MIT); trained on CORD v2 (CC BY 4.0) |

Example vet bills in `app/examples/*.jpg` are made up and drawn by `app/tools/make_example_bills.py`. No PetFinder.my competition data is in this repository.
