# Vet bill, one line at a time (demo)

Live: https://vet-bill.furgood.workers.dev (rescuer tools: /rescuer). Cloudflare free plan; database in Western Europe (Cloudflare's default pick).

Donors pay off a rescued animal's vet bill line by line. A rescuer photographs the bill, the browser reads it, the rescuer checks every line, and the appeal goes up. Each gift crosses out a line; the appeal stops at the total; donors follow news tied to the line they paid.

Pages and models run in the browser. A small Cloudflare Worker with a D1 database (free plan) shares appeals, gifts and news between phones. Without it (offline, or any plain static host), the pages keep everything on the phone and say so.

## Demo space (`/demo/`)
A separate copy of the product for judges and testers, with its own database (`vet-bill-sandbox`), so made-up animals never mix with real appeals.
- Four made-up animals (Milo, Comel, Bobo, Kopi) with news, looping clips, photos, health cards, donor messages, evidence and a clinic check. Clips are slow pans made from CC photos (`demo-media/CREDITS.txt`).
- Every demo page shows a yellow banner. The demo keeps its own browser storage (`demo:` keys), and a visitor owns the four demo appeals, so the rescuer tools work at once.
- Public demo keys (they open only the demo): rescuer `demo-rescuer-2027`, reviewer `demo-reviewer-2027`.
- `demo/check.html` runs 20 end-to-end checks (loading, clips, paying one or several lines, refusals, messages, rescuer posts, clinic answer, report and review).
- Resets: "Start the demo over" (at most once every 5 minutes) and every night at 03:00 Malaysia time (cron). Uploads made in the demo are deleted on reset.

## Run it
Shared mode, with Cloudflare's local simulator (no account needed):
```
cd app
npx wrangler d1 migrations apply vet-bill-demo --local
npx wrangler dev --port 8787
```
Open http://localhost:8787 (donor page) and http://localhost:8787/rescuer (rescuer tools).

Phone-only mode: `python -m http.server 8765 --directory app` from the project folder.

## Shared mode, in short
- The server runs the same `bill.js` as the page, so overpayment, double taps and two phones finishing one line are refused for everyone. Two gifts arriving at once are replayed in the order they were stored; the one that no longer fits is removed and its donor is told.
- A donor's first gift on an example (Milo, Comel) makes their own copy of it, so visitors' tests never mix. Friends who open the share link join that copy.
- A share link holds only the appeal and the line. Gifts live on the server, so a link edited by hand changes nothing.
- A published appeal gets a secret key that stays on the rescuer's phone; only that key can post news to it. News for the example animals stays on the phone.
- Seen-before checks compare with every bill and animal photo published to the server.
- Stored: appeal text and lines, an optional shrunk animal photo, gift ids, lines and amounts, news. Not stored: donor names, pet names, pet photos, bill photos. Requests are limited to 30 a minute per connection.

Tests (Node 20+): `cd app && npm test`
- `bill.test.js`: money logic (overpayment, two people finishing a line, empty match pool, RM0.01 left, bill that does not add up, broken share link, repeated tap on Pay, damaged saved data, pet names kept out of links).
- `tools/parity.test.js`: the browser bill reader against `research/billread.py` on 60 CORD receipts: same features, probabilities, tags and bill (357 numbers, 60 bills, identical).
- `worker/worker.test.js`: the server against an in-memory database: copies, overpayment, repeated taps, two phones finishing one line at the same moment, appeals that don't add up, news only with the appeal's key, seen-before, bad input, big requests, rate limit.
- Rebuild the model and fixtures: `python -X utf8 app/tools/export_bill_model.py` (from the project folder).

## Files
| File | What it does |
|---|---|
| `bill.js` | Gifts, 1:1 match, share-link snapshot, all in whole sen. No page code. |
| `appeals.js`, `text.js` | Example appeals; every word on both pages (copy `text.js` to add Malay). |
| `app.js`, `card.js` | Donor page; "Paid for by Luna, for Milo" card drawn in the browser. |
| `rescuer.js`, `maker.js` | Post news; bill photo to appeal; seen-before demo. |
| `photo.js`, `ppocr.js`, `billread.js` | Text reading (PP-OCRv4 in ONNX, run with ONNX Runtime Web) and the trained price tagger (port of the notebook's reader). |
| `reuse.js` | Seen-before check. |
| `sw.js` | Offline use after the first visit (never keeps server data). |
| `remote.js` | Talks to the server; falls back to phone-only mode. |
| `appealcheck.js` | Checks a rescuer's appeal and news, on the phone and on the server. |
| `worker/index.js`, `migrations/`, `wrangler.toml` | Cloudflare Worker, database tables, settings. |

## What is simulated
- Payments: nothing is charged. No QR codes, bank or card details anywhere.
- The sponsor ("Example Pet Food Co.") and its RM50 match pool.
- Milo, Comel, Bobo, the clinic, all prices, earlier gifts and the example news.
- Sharing works through the server, but only with pretend money. In phone-only mode a share link carries a snapshot of gifts (line and amount), which can be edited by hand.

## What is not proven
- That itemised lines, finishing a line, the match or the pet card raise more money. The design follows observational evidence (Kiva: doubling a loan target went with a 13-point lower chance of funding within 7 days) and one US experiment (50,083 donors: a 1:1 match raised revenue 19%; 2:1 and 3:1 did no better). Neither was tested here.
- That the bill reader reads real vet bills. It was trained and tested on CORD shop receipts (CC BY 4.0). In the browser it was tried on our 3 made-up example bills only: text read in full on all 3; on Bobo's bill all 5 prices and the total were tagged right, on Milo's 5 of 6 prices. The text-reader setting (sparse text) was chosen on those same 3 bills, so this is not an accuracy result.
- That the seen-before check finds reposts. Bills are compared by content (same prices and total; at least 3 prices, 80% matching). Measured on edited copies of Milo's bill: unedited and darker copies caught; crop 85%, turns of 3-12 degrees, squashed or mirrored copies mostly missed because the text was not read well enough. Lines typed by hand are checked again at publishing (a typed copy of Milo's bill was caught). Animal photos use the research's hash plus DINOv2 check, but its browser limits (picture 0.85, outline 0.86) are NOT calibrated, and no real animal photos were tested in the browser. It never blocks and never accuses: it says "Seen before, please review".
- Fraud detection. Not claimed.

## Measured (this PC: Intel Core i7-8650U laptop, 16 GB, Chrome in the Claude app; NOT a phone)
- Donor page: 0.06 MB. Path from opening the page to a crossed-out line: 2 taps.
- Bill reader download: 8.6 MB, first use only (saved for offline). Reading a bill photo: 1.2–1.8 s (0.8 s when warm).
- Animal-photo check download: 35.8 MB, only when an animal photo is added. Check: 1.9 s including model load.
- Photo to published appeal: 3.4-15 s scripted (two runs). A person typing the name and ticking 5 lines: not timed.

## Deploy
Deployed 2026-12-17 to https://vet-bill.furgood.workers.dev. To update: `cd app && npx wrangler deploy`. Database changes: add a file to `migrations/`, then `npx wrangler d1 migrations apply vet-bill-demo --remote`.

## Not tested
- Live site: one gift and one bill read checked in Chrome on this PC (2026-12-17). Not yet tested from a phone or from Malaysia (the database sits in Western Europe, so each server call travels further).
- A real phone (only a 375 px and 320 px window on a laptop), iOS Safari, slow networks.
- A real person: the 5-second test, the 2-minute rescuer test.
- Screen readers beyond the accessibility tree; reduced motion by eye.
- Real vet bills, Malay or handwritten bills, real animal photos.

## Pages
- `/` home: hero, how it works, ongoing appeals (examples plus appeals rescuers published).
- `/appeal.html?a=<id>`: one appeal's bill, gifts, news and messages.
- `/rescuer.html`: post news (photo or video), turn a bill photo into an appeal, seen-before demo.

## Photos, videos and comments
- Rescuers tap the animal in their photo; SlimSAM-77 (Apache-2.0, about 14 MB, in the browser) offers three cut-outs and the rescuer picks one. The cut-out lies on the bill. Measured: 10.7 s for the first cut on this laptop, including the download.
- Each news post or message takes up to 5 photos and 1 video. The phone shrinks photos to 1280 px (WebP, under 600 KB) and re-encodes videos to their first 12 seconds at 480 px, 24 fps, no sound (about 0.65 Mbit/s; server cap 3 MB). Videos play like GIFs: silent, looping, only while on screen; with reduced motion they wait for a tap. Measured: a 14 s 1080p clip became 11.7 s at 480x270 in 12.8 s. Files are stored in Cloudflare R2.
- Only people whose gift on that appeal still stands can write messages (checked by the server with a secret kept on their phone), plus the rescuer. Donors remove their own messages; the rescuer can remove any.
- Rejected cutout models: ORMBG (kept the vase and tablecloth; 11-22 s), BiRefNet-lite (ran out of memory at 1024 px on a 16 GB laptop), ISNet (AGPL).

## Trust: who, where and evidence
- Publishing needs the rescuer's display name and town, and the clinic's name and town (phone optional). The appeal shows them with a call link and a map search, and says the details were typed by the rescuer. No home addresses.
- The bill photo is published with personal details covered: the reader finds names, phone numbers, IC numbers, emails and address lines (rules in `redact.js`, test in `tools/redact.test.js`); the rescuer taps words to cover or uncover more.
- After payment the rescuer adds the clinic's paid receipt; the reader compares its total with the bill and the appeal shows the result ("read on the rescuer's phone").
- An evidence timeline shows: published (date), the bill, receipts with their total check, fully paid / waiting for the receipt.
- "Gifts go straight to the clinic's account" is simulated. Nothing here verifies that a clinic or rescuer is real: that needs a person at PetFinder.my or a partner. Not claimed as fraud detection.

## Pay several lines (Checkout)
- In the pay sheet the donor ticks lines or taps "Pay everything left". Each ticked line is paid in full as its own gift; a custom amount is only for a single line.
- The sponsor's share is worked out line by line in the order shown and displayed before paying ("You pay RM70 for 3 lines, and the simulated sponsor adds RM50").
- All or nothing: if another phone pays one of the lines first, nothing is paid and the donor is told which line. The server re-checks the whole checkout after saving and takes it back if two phones overlapped.
- Words used in the product are defined in `GLOSSARY.md`.

## Health card, clinic confirmation, currencies, languages, privacy
- **Health card:** belongs to the animal, not to one appeal. When publishing, a rescuer can pick an animal they already posted from this phone; the new appeal continues its health card and links to its other appeals. The rescuer adds vet visits, vaccines, medicines, surgery, tests and weights (date checked, not in the future), optionally with a photo of the vet's own pet card with personal details covered. The appeal shows it newest first, and it prints on its own for a future adopter.
- **Clinic confirmation:** the rescuer makes a one-time link and sends it to the clinic (a WhatsApp button uses the clinic's typed number). The clinic answers yes or no without an account; the appeal shows the answer. "Not our bill" pauses gifts and opens a review. The link proves who opened it no more than the phone it was sent to.
- **Currencies:** each appeal has a currency (MYR, SGD, IDR, THB, PHP, VND, INR, USD, EUR, GBP, AUD, JPY); amounts are stored in the currency's smallest unit and shown in local style.
- **Languages:** English and Bahasa Melayu (switch in the top bar). Malay covers the donor pages; the rescuer tools fall back to English in places. Not yet checked by a native speaker.
- **Privacy and terms:** `privacy.html`, `terms.html` (drafts, not legal advice). Rescuers can delete an appeal and everything attached to it.
- **Safeguards:** report button on appeals, news posts, messages, health card entries and evidence photos. Three different people pause an appeal or hide the item; people are counted per browser, and one internet address counts at most twice. Alerts go to `NOTIFY_URL` (a Worker secret: an ntfy topic, a Discord webhook or any address that accepts a POST) when something goes under review or a clinic says "not ours". Named reviewers, each with their own key, are added by the owner on `review.html`, and every decision is logged with the reviewer's name.
- **Earlier safeguards:** Cloudflare Turnstile bot check before posting (a 30-minute pass), `review.html` for the admin (key in the project's `.env` as VET_BILL_ADMIN_KEY).

## Credits and licences
- CORD v2 receipts, Clova AI: CC BY 4.0 (training data for the price tagger).
- PP-OCRv4 detection and recognition models (from RapidOCR 1.4.4, PaddleOCR): Apache-2.0.
- onnxruntime-web: MIT.
- DINOv2-small (facebook/dinov2-small): Apache-2.0. ONNX copy from Xenova/dinov2-small (the copy states no separate licence).
- LightGBM (training only): MIT.
- SlimSAM-77 (Xenova/slimsam-77-uniform): Apache-2.0.
- Milo's photo: "Halloween at home" by Ani Carrington (Flickr 4062478054), CC BY 2.0, cut out and colour-adjusted. Comel's photo: KevinMena, WordPress Photo Directory (7156ae426b), CC0. Found through Openverse.
- Cat drawing, example bills and all text: made for this demo.
