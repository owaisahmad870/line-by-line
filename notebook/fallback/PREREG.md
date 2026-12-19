# Pre-registration: fall back to the simple rules when the model's reading does not add up

Written 2026-12-19, before any number below was computed. USER 2026-12-19 chose this, "tested on shop receipts only".

## Why
On 9 real Malaysian vet bills (private, already seen, so not usable as a test) the rules read item prices better than the model (F1 0.758 vs 0.606). The sum check already decides whether a reading can be trusted. Policy E uses it to choose between the two readers.

## Policies (browser PP-OCR words + served model, CORD validation and test, same code as `notebook/money/money_errors.py`)
- **D (today):** model reading; posted if it adds up (`sums_up`), else held for the rescuer.
- **E (fallback):** if the model reading adds up, post it. Else if the rules reading (`by_rules`, with its tax, service and discount) adds up, post the rules reading. Else hold the model reading.

## Measures, per 100 bills, test split (validation reported too)
Bills posted with a wrong amount; bills held; wrong item lines posted; item-price F1 of the reading shown to the rescuer (posted or held). Paired bootstrap over receipts (2000, rng 0), 95% CI, for E minus D on "bills held" and on "bills posted wrong".

## Pass mark (TEST)
- E holds fewer bills than D, with the 95% CI of E minus D on bills held entirely below 0, AND
- E posts a wrong amount on at most 10 of 100 bills and at most 2 more per 100 than D.
Pass: the app ships E. Fail: the app keeps D, and the writeup states the vet-bill limit.

Prediction: a small gain on shop receipts (2-6 fewer bills held per 100), at most 1 more posted wrong. CORD is the model's home ground, so this test can show that E is safe; it cannot show that E helps on vet bills.

## Caveats known now
- CORD test has been scored many times; nothing is tuned here.
- The real reason for E (vet bills) cannot be tested fairly with the 9 bills already seen.

## Result (run once 2026-12-19, `fallback_results.json`)
| Test, per 100 bills | D (today) | E (fallback) |
|---|---|---|
| Posted with a wrong amount | 5 | 8 |
| Held for the rescuer | 24 | 21 |
| Wrong item lines posted | 7 | 11 |
| Item-price F1 of reading shown | 0.935 | 0.931 |

E minus D: held −3 [−7, 0]; posted wrong +3 [0, +7]. Validation: held −1, posted wrong +1.

**Verdict: FAIL** (held CI touches 0; E posts 3 more wrong per 100 than D, above the +2 limit). Every bill the fallback released was wrong in the test: when the rules' reading "adds up", it is often wrong anyway (why was not inspected; a coincidental sum is a guess, unverified). The app keeps D. The writeup states the vet-bill limit: on 9 real vet bills the rules read better than the model, and the sum check plus the rescuer's line check carry the safety.
