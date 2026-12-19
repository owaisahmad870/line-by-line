# Pre-registration: does the "reader was not sure" flag point at the wrong lines?

Written 2026-12-18, before any number below was computed.

## Question
When the rescuer checks the read bill, lines the reader was not sure about are highlighted. Today the flag is hand-set: `sure < 0.8 || conf < 70` (`app/maker.js:16`), where `sure` is the served model's probability that the number is an item price and `conf` is PP-OCR's word confidence (0-100). Does a flag on few lines catch most of the wrong ones?

## Data and reader
The app's own path: browser PP-OCR words (`data/cord_photos/ppocr_{validation,test}.json`) with the served model (`app/vendor/bill/bill_model.json`, `walk` evaluator), CORD validation (100 receipts) and test (100). Nothing is retrained.

## Definitions
- Unit: a read item line (tag = item price). Lines the reader missed cannot be flagged; they are the sum check's job and are reported as a count only.
- Wrong line: per receipt, read item values are matched to gold `menu.price` values as multisets (rounded to 0.01); read lines left unmatched are wrong. With duplicate values, which copy is "wrong" does not matter (same value).
- Score for a line (lower = less sure): S_model = `sure`; baseline S_ocr = `conf / 100`; combined S_min = min(`sure`, `conf/100`) (the shape of today's rule).
- Flag rate = flagged lines / all read item lines. Catch rate = flagged wrong lines / all wrong lines.
- Risk-coverage: flag the lowest-scoring lines at flag rates 5%, 10%, ..., 50%; report catch rates.

## Procedure
1. On VALIDATION, for each score, pick the threshold giving the largest flag rate not above 30%.
2. Apply those thresholds unchanged to TEST.
3. Report today's hand rule (`sure < 0.8 || conf < 70`) on both splits as it is.
4. Paired bootstrap over receipts (2000 resamples, `numpy.random.default_rng(0)`), 95% percentile CI, of catch(S_best) minus catch(S_ocr) on test.

## Pass mark (TEST split)
The best of S_model and S_min (chosen on VALIDATION, not test) at its validation threshold:
- flags at most 30% of test item lines, AND
- catches at least 80% of wrong test lines, AND
- catches more than the OCR-confidence baseline at its own validation threshold, with the paired 95% CI of the difference above 0.

Pass: the app keeps or replaces the hand rule with the validated threshold and the writeup may say "the flag catches X% of wrong lines while flagging Y%". Fail: the app keeps "check every line" as the instruction and makes no claim about the flag.

Prediction: wrong lines are few (about 20-40 on test), so the CI will be wide; S_model catches about 70-85% at 30%.

## Caveats known now
- CORD test has been scored before while the reader was built; this is a new measure, nothing is tuned on test, and the pass mark will not change after seeing numbers.
- CORD is Indonesian shop receipts, not vet bills.

## Result (run 2026-12-18, `flag_results.json`)
First run had a measurement bug: `walk` returns raw tree scores and the app applies softmax (`app/billread.js` predict); the bug run also printed FAIL; the fix follows the definition above (`sure` is a probability), not the result, and the corrected run is the one reported.

- Read item lines: 211 val, 226 test. Wrong read lines: 11 val, 11 test. Gold lines the reader missed (not flaggable): 9 val, 19 test.
- Hand rule `sure<0.8 || conf<70`: flags 3.3% / catches 27% (val); flags 5.3% / catches 45% (test).
- Chosen on validation: S_model (val: catch 82% at its threshold 0.9973). On test that threshold flagged 50.4% of lines (catch 82%): it did not transfer, because many lines sit at sure ≈ 0.997.
- OCR-confidence baseline on test: flags 31.9%, catches 55%. Difference best − OCR: +0.27, 95% CI [0.00, 0.56].
- Test risk-coverage, catch at 10% / 30% flagged: S_model 64% / 73%; S_ocr 27% / 55%; S_min 64% / 64%.

**Verdict: FAIL** (flag rate 50% > 30%; CI touches 0). Per the plan: the app keeps "check every line" and makes no claim about the flag. The hand rule is left unchanged (not re-tuned on these numbers). Note for the writeup: on this data more errors are missed lines (19) than wrong read lines (11); the sum check, not the flag, is the guard for those.
