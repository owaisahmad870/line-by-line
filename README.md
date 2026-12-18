# Line by Line

Pay a rescued animal's vet bill, one line at a time. Built for the PetFinder.my "AI Fur Good" hackathon.

- **Live demo:** https://vet-bill.furgood.workers.dev (payments are pretend: no real money moves)
- **Notebook:** `notebook/bill_reader.ipynb` (also on Kaggle as "Line by Line vet bill reader")

A rescuer photographs the clinic bill. The phone reads each line and price; the rescuer checks every line before the appeal goes up. Donors pick a line to pay (a bandage, an X-ray), watch it get crossed out, and follow the recovery. The clinic can confirm the bill through a link, and the paid receipt closes the appeal.

## What is in here

| Folder | What |
|---|---|
| `app/` | The web app (plain HTML, CSS and JavaScript, no build step) and its Cloudflare Worker. Run and deploy notes: `app/README.md`. |
| `notebook/` | The bill reader's evaluation: baselines, look-alike-grouped validation, error analysis, and a parity check against the model file the live demo serves. Results of the Kaggle run: `notebook/kaggle_out/results.json`. |

## The model, in one paragraph

A LightGBM tagger (200 trees, about 1.5 MB as JSON) labels each number on a bill as an item price, the total, tax, service, a discount or "other". It runs in the browser, so reading a bill costs nothing to serve. On 100 held-out CORD v2 receipt photos it finds item prices at F1 0.903 [0.845, 0.945], against 0.752 for hand-written rules. The demo reads photos with the same PP-OCRv4 models in the browser (`app/ppocr.js`); run that exact code on the same photos and it scores F1 0.935 [0.903, 0.962] (the earlier Tesseract.js reader scored 0.438, see `notebook/tesseract/PREREG.md`). These are shop receipts, not vet bills; that is why the rescuer checks every line. Details and all pass marks: the notebook.

## Run the tests

```
cd app
npm install
npm test
```

## Licence

MIT for this project's code (`LICENSE`). Bundled models, fonts and photos keep their own licences: `THIRD_PARTY.md`.
