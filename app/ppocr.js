// Reads text on a bill photo with PP-OCRv4 (detection + recognition ONNX from RapidOCR 1.4.4, Apache-2.0), ported from its Python.
// No DOM here: pixels in, words out, so the same code runs in the browser and in the Node test (notebook/tesseract/ppocr_test.mjs).
// Settings follow RapidOCR's config.yaml; the shortcuts (axis-aligned boxes, no 180-degree classifier) were checked on CORD validation only.

const DET = { limit: 736, thresh: 0.3, boxThresh: 0.5, unclip: 1.6, maxBoxes: 1000 };
const REC = { h: 48, minW: 320, textScore: 0.5 };

/** ort: an onnxruntime-web module. load(name): the bytes or URL of det.onnx, rec.onnx or keys.json. */
export async function createReader(ort, load) {
  const opt = { executionProviders: ['wasm'] };
  const [det, rec, keys] = await Promise.all([ort.InferenceSession.create(await load('det.onnx'), opt), ort.InferenceSession.create(await load('rec.onnx'), opt), load('keys.json', 'json')]);
  return { read: (img, progress) => read(ort, det, rec, keys, img, progress) };
}

/** Bilinear sample of channel c at (x, y), pixel centres at .5, edges clamped (cv2.INTER_LINEAR). */
function sample(d, W, H, x, y, c) {
  x = Math.min(Math.max(x, 0), W - 1); y = Math.min(Math.max(y, 0), H - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(x0 + 1, W - 1), y1 = Math.min(y0 + 1, H - 1), fx = x - x0, fy = y - y0;
  const p = (xx, yy) => d[(yy * W + xx) * 4 + c];
  return (p(x0, y0) * (1 - fx) + p(x1, y0) * fx) * (1 - fy) + (p(x0, y1) * (1 - fx) + p(x1, y1) * fx) * fy;
}

/** Region (sx, sy, sw, sh) of the RGBA image resized to w x h, as normalised BGR planes ((v/255 - 0.5) / 0.5) at offset in a w2-wide tensor. */
function fill(out, img, sx, sy, sw, sh, w, h, w2 = w) {
  const { data, width: W, height: H } = img, kx = sw / w, ky = sh / h;
  for (let c = 0; c < 3; c++) {
    const plane = c * h * w2, ch = 2 - c; // BGR, as RapidOCR is fed in the notebook
    for (let y = 0; y < h; y++) {
      const fy = sy + (y + 0.5) * ky - 0.5;
      for (let x = 0; x < w; x++) out[plane + y * w2 + x] = sample(data, W, H, sx + (x + 0.5) * kx - 0.5, fy, ch) / 127.5 - 1;
    }
  }
}

async function detect(ort, det, img) {
  const { width: W, height: H } = img, r = Math.min(W, H) < DET.limit ? DET.limit / Math.min(W, H) : 1;
  const w = Math.max(32, Math.round(Math.trunc(W * r) / 32) * 32), h = Math.max(32, Math.round(Math.trunc(H * r) / 32) * 32);
  const x = new Float32Array(3 * w * h); fill(x, img, 0, 0, W, H, w, h);
  const out = await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, h, w]) }), prob = out[det.outputNames[0]].data;
  // threshold, then a 2x2 dilation (cv2 anchor: each pixel takes the max of itself, left, up and up-left)
  const bin = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (prob[i] > DET.thresh) { bin[i] = 1; if (i % w < w - 1) bin[i + 1] = 1; if (i + w < w * h) { bin[i + w] = 1; if (i % w < w - 1) bin[i + w + 1] = 1; } }
  // connected pieces (8 neighbours), each one a box
  const seen = new Uint8Array(w * h), boxes = [], stack = new Int32Array(w * h);
  for (let s = 0; s < w * h && boxes.length < DET.maxBoxes; s++) {
    if (!bin[s] || seen[s]) continue;
    let n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0; stack[n++] = s; seen[s] = 1;
    while (n) {
      const p = stack[--n], px = p % w, py = (p - px) / w;
      if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const qx = px + dx, qy = py + dy, q = qy * w + qx;
        if (qx >= 0 && qx < w && qy >= 0 && qy < h && bin[q] && !seen[q]) { seen[q] = 1; stack[n++] = q; }
      }
    }
    const bw = x1 - x0, bh = y1 - y0;
    if (Math.min(bw, bh) < 3) continue;
    let sum = 0;
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) sum += prob[yy * w + xx];
    if (sum / ((bw + 1) * (bh + 1)) < DET.boxThresh) continue;
    const d = (bw * bh * DET.unclip) / (2 * (bw + bh)); // pyclipper's offset of a rectangle, as a rectangle
    if (Math.min(bw, bh) + 2 * d < 5) continue;
    const cx = (v) => Math.min(Math.max(Math.round((v / w) * W), 0), W), cy = (v) => Math.min(Math.max(Math.round((v / h) * H), 0), H);
    boxes.push([cx(x0 - d), cy(y0 - d), cx(x1 + d), cy(y1 + d)]);
  }
  return boxes;
}

async function recognize(ort, rec, keys, img, [x0, y0, x1, y1]) {
  const bw = x1 - x0, bh = y1 - y0;
  if (bw < 1 || bh < 1 || bh / bw >= 1.5) return null; // RapidOCR turns tall crops sideways; on bills those are noise
  const w = Math.ceil((REC.h * bw) / bh), w2 = Math.max(REC.minW, w), x = new Float32Array(3 * REC.h * w2);
  fill(x, img, x0, y0, bw, bh, w, REC.h, w2);
  const out = (await rec.run({ [rec.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, REC.h, w2]) }))[rec.outputNames[0]], [, T, K] = out.dims, p = out.data;
  let text = '', sum = 0, n = 0, last = -1;
  for (let t = 0; t < T; t++) {
    let best = 0, bp = -1;
    for (let k = 0; k < K; k++) if (p[t * K + k] > bp) { bp = p[t * K + k]; best = k; }
    if (best !== 0 && best !== last) { text += keys[best]; sum += bp; n++; }
    last = best;
  }
  const score = n ? sum / n : 0;
  return text.trim() && score >= REC.textScore ? { text, score } : null;
}

/** img: {data: RGBA bytes, width, height}. Words {t, x0, x1, y, h, conf}, split from each line as the research notebook does. */
async function read(ort, det, rec, keys, img, progress) {
  const words = [], boxes = await detect(ort, det, img);
  for (const [k, b] of boxes.entries()) {
    progress?.(Math.round((100 * k) / boxes.length));
    const r = await recognize(ort, rec, keys, img, b);
    if (!r) continue;
    const [x0, y0, x1, y1] = b, L = r.text.length; let pos = 0;
    for (const t of r.text.split(/\s+/).filter(Boolean)) {
      const i = r.text.indexOf(t, pos); pos = i + t.length;
      words.push({ t, x0: x0 + ((x1 - x0) * i) / L, x1: x0 + ((x1 - x0) * pos) / L, y: (y0 + y1) / 2, h: Math.max(1, y1 - y0), conf: r.score * 100 });
    }
  }
  return words;
}
