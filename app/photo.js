// Reads a bill photo in the browser. Loaded only when a rescuer picks a photo.
import { readBill, rules } from './billread.js';

let worker = null, model;
const here = (p) => new URL(p, location.href).href;

/** A photo file or URL as a canvas, longest side at most max pixels. */
export async function toCanvas(src, max = 1600) {
  const bmp = await createImageBitmap(src instanceof Blob ? src : await (await fetch(src)).blob());
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

async function loadModel() {
  if (model === undefined) {
    try { model = await (await fetch(here('vendor/bill/bill_model.json'))).json(); } catch { model = null; }
  }
  return model;
}

/** Words with boxes from the photo, then prices by the trained model (or the simple rules if it is missing). */
export async function readPhoto(canvas, progress) {
  if (!worker) {
    const T = (await import('./vendor/tesseract/tesseract.esm.min.js')).default;
    worker = await T.createWorker('eng', 1, {
      workerPath: here('vendor/tesseract/worker.min.js'), corePath: here('vendor/tesseract/core/'), langPath: here('vendor/tesseract/lang'),
      gzip: true, workerBlobURL: false, logger: (m) => m.status === 'recognizing text' && progress?.(Math.round(m.progress * 100)),
    });
    // Sparse text (11) finds every text piece wherever it sits, like the research text reader. Chosen on our 3 example bills only.
    await worker.setParameters({ tessedit_pageseg_mode: '11' });
  }
  const t0 = performance.now();
  const { data } = await worker.recognize(canvas);
  const words = (data.words ?? []).filter((w) => w.text.trim()).map((w) => ({
    t: w.text.trim(), x0: w.bbox.x0, x1: w.bbox.x1, y: (w.bbox.y0 + w.bbox.y1) / 2, h: Math.max(1, w.bbox.y1 - w.bbox.y0), conf: w.confidence }));
  const m = await loadModel();
  let out;
  if (m) out = { ...readBill(m, words), byModel: true };
  else {
    const r = rules(words);
    out = { bill: { items: r.items, total: r.total }, lines: r.items.map((v) => ({ name: '', sen: Math.round(v * 100), sure: 0, conf: 100 })), byModel: false };
  }
  return { ...out, words, confidence: data.confidence, seconds: (performance.now() - t0) / 1000 };
}
