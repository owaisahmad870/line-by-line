# Pre-registration: money errors that reach donors

Written 2026-12-18, before any number below was computed.

## Question
Per 100 bills, how many wrong amounts would reach donors under each policy? A donor pays individual lines, so a wrong amount on a posted line means donors pay the wrong money.

## Policies (same receipts for all)
- **A. Every number**: every price-like number is an item.
- **B. Rules**: the notebook's hand-written rules (`by_rules`).
- **C. Model**: the LightGBM tagger, posted as read.
- **D. Model + sum-check gate**: a bill whose read lines add up (`sums_up` true) is posted as read; a bill that does not add up is held for the rescuer to fix line by line. A held bill posts 0 errors but costs rescuer work.

By construction D can never post more wrong bills than C (held bills post nothing). Its cost is the held count and the line edits, reported beside it every time.

## Definitions
- Per bill: missing = Counter(gold items) - Counter(read items); extra = Counter(read items) - Counter(gold items). Gold items are CORD `menu.price` values (the notebook's `gold`).
- **Wrong bill**: missing or extra is non-empty. A bill with no gold items is wrong if any item is read (all read items are extra); it is right if none is read.
- **Bills posted with a wrong amount** per 100: wrong bills that are posted / all bills in the split x 100 (held bills stay in the denominator).
- **Wrong item lines posted** per 100: sum of (missing + extra line counts) over posted bills / all bills x 100.
- **Wrong money share**: sum over posted bills of (sum of missing amounts + sum of extra amounts) / sum of true item amounts over all bills in the split (same denominator for every policy).
- **Bills held** per 100 (D only).
- **Line edits on held bills** per 100 bills (D only): missing + extra lines on held bills.
- Bootstrap: 2000 paired resamples of receipts, `numpy.random.default_rng(0)`, 95% percentile intervals for D minus C and D minus B on "bills posted with a wrong amount" (per 100).

## Readers and splits
1. RapidOCR photo words (`data/bill_outputs/cord_ocr_words.json`) with a model trained exactly as `bill_reader.py` trains `m_photo`.
2. The app's browser PP-OCR words (`data/cord_photos/ppocr_*.json`) with the served model `app/vendor/bill/bill_model.json`, via the `walk` tree evaluator.
Validation and test for both.

## Pass mark (stated per reader, judged on the TEST split)
For each reader separately: **D posts a wrong amount on at most 10 of 100 test bills AND fewer than rules (B), with the paired 95% CI of D minus B entirely below 0 (upper bound < 0).**
The headline verdict is the browser PP-OCR reader (what the app ships); the RapidOCR verdict is reported too. If they disagree, both are reported as they fall.

Prediction: D about 5 wrong bills posted per 100.

## Caveats known now
- The CORD test split has already been scored several times while the reader was built. This is a new measure on it; nothing is tuned on it, and the pass mark will not change after seeing numbers.
- CORD is Indonesian shop receipts, not vet bills.
