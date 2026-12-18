// Tap the animal, get it cut out of the photo (SlimSAM-77, Apache-2.0, about 14 MB, loaded only when needed).
const here = (p) => new URL(p, location.href).href;
let ort = null, enc = null, dec = null;
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

async function load() {
  if (enc) return;
  ort = await import('./vendor/ort/ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths = here('vendor/ort/'); ort.env.wasm.numThreads = 1;
  [enc, dec] = await Promise.all(['vendor/sam/encoder.onnx', 'vendor/sam/decoder.onnx'].map((p) => ort.InferenceSession.create(here(p), { executionProviders: ['wasm'] })));
}

/** Look at a photo once. Returns a function that cuts out what is at the tapped point(s): three candidate cutouts. */
export async function prepare(img) {
  await load();
  const W = img.naturalWidth ?? img.width, H = img.naturalHeight ?? img.height, k = 1024 / Math.max(W, H), w = Math.round(W * k), h = Math.round(H * k);
  const c = canvasOf(1024, 1024), x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h);
  const d = x.getImageData(0, 0, 1024, 1024).data, px = new Float32Array(3 * 1024 * 1024);
  const mean = [0.485, 0.456, 0.406], sd = [0.229, 0.224, 0.225];
  for (let i = 0; i < 1024 * 1024; i++) {
    const inside = i % 1024 < w && Math.floor(i / 1024) < h; // padding stays 0, as in the research pipeline
    for (let ch = 0; ch < 3; ch++) px[ch * 1048576 + i] = inside ? (d[i * 4 + ch] / 255 - mean[ch]) / sd[ch] : 0;
  }
  const e = await enc.run({ pixel_values: new ort.Tensor('float32', px, [1, 3, 1024, 1024]) });

  /** points: [[x, y], ...] in photo pixels. Returns three { canvas, score }. */
  return async function cut(points) {
    const r = await dec.run({
      input_points: new ort.Tensor('float32', Float32Array.from(points.flatMap(([a, b]) => [a * k, b * k])), [1, 1, points.length, 2]),
      input_labels: new ort.Tensor('int64', BigInt64Array.from(points.map(() => 1n)), [1, 1, points.length]),
      image_embeddings: e.image_embeddings, image_positional_embeddings: e.image_positional_embeddings });
    const m = r.pred_masks.data, scores = r.iou_scores.data, out = [];
    for (let j = 0; j < 3; j++) {
      const a = canvasOf(256, 256), ax = a.getContext('2d'), ad = ax.createImageData(256, 256);
      for (let i = 0; i < 65536; i++) ad.data[i * 4 + 3] = Math.round(255 * Math.min(1, Math.max(0, m[j * 65536 + i] * 1.5 + 0.5)));
      ax.putImageData(ad, 0, 0);
      // 256 mask -> 1024 square -> the real photo area -> photo size, smoothed for soft fur edges
      const big = canvasOf(W, H), bx = big.getContext('2d', { willReadFrequently: true });
      bx.imageSmoothingQuality = 'high'; bx.filter = 'blur(0.8px)';
      bx.drawImage(a, 0, 0, 256 * (w / 1024), 256 * (h / 1024), 0, 0, W, H);
      bx.filter = 'contrast(1.06) saturate(1.08)'; bx.globalCompositeOperation = 'source-in'; bx.drawImage(img, 0, 0, W, H);
      out.push({ canvas: trim(big), score: scores[j] });
    }
    return out;
  };
}

/** Crop to the visible animal. */
function trim(c) {
  const W = c.width, H = c.height, p = c.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (p[(y * W + x) * 4 + 3] > 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const t = canvasOf(x1 - x0 + 1, y1 - y0 + 1); t.getContext('2d').drawImage(c, x0, y0, t.width, t.height, 0, 0, t.width, t.height);
  return t;
}

/** The cutout as a WebP data URL with transparency, at most 700 px wide (about 40-120 KB). */
export function toWebp(canvas, max = 700) {
  const k = Math.min(1, max / canvas.width), c = canvasOf(Math.round(canvas.width * k), Math.round(canvas.height * k));
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(canvas, 0, 0, c.width, c.height);
  for (const q of [0.86, 0.75, 0.6]) { const u = c.toDataURL('image/webp', q); if (u.length < 240_000) return u; }
  return null;
}
