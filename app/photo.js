// Reads a bill photo in the browser (PP-OCR, about 15 MB, loaded only when a rescuer picks a photo).
import { readBill, rules } from './billread.js';

let reader = null, model;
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

/** Words with boxes from the photo (PP-OCR, ppocr.js), then prices by the trained model (or the simple rules if it is missing). */
export async function readPhoto(canvas, progress) {
  if (!reader) {
    const ort = await import('./vendor/ort/ort.wasm.min.mjs');
    ort.env.wasm.wasmPaths = here('vendor/ort/'); ort.env.wasm.numThreads = 1;
    const { createReader } = await import('./ppocr.js');
    reader = await createReader(ort, async (f, kind) => (kind === 'json' ? (await fetch(here(`vendor/ppocr/${f}`))).json() : here(`vendor/ppocr/${f}`)));
  }
  const t0 = performance.now(), { width, height } = canvas;
  const words = await reader.read({ width, height, data: canvas.getContext('2d').getImageData(0, 0, width, height).data }, progress);
  const data = { confidence: words.length ? words.reduce((s, w) => s + w.conf, 0) / words.length : 0 };
  const m = await loadModel();
  let out;
  if (m) out = { ...readBill(m, words), byModel: true };
  else {
    const r = rules(words);
    out = { bill: { items: r.items, total: r.total }, lines: r.items.map((v) => ({ name: '', sen: Math.round(v * 100), sure: 0, conf: 100 })), byModel: false };
  }
  return { ...out, words, confidence: data.confidence, seconds: (performance.now() - t0) / 1000 };
}
