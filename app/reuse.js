// "Seen before, please review". Never blocks anything; a person decides.
// Bills: compared by what they say (the prices and the total read from the photo), because bills from one clinic
// look alike as pictures. Animal photos: same two signals as the research check (research/k_reuse2), a 64-bit outline
// hash and a DINOv2-small embedding, each also against the mirrored photo. Photo limits are NOT calibrated in the browser.
import { get, set } from './store.js';
import { appeal } from './appeals.js';

export const LIMITS = { embed: 0.85, hash: 0.86 };
const here = (p) => new URL(p, location.href).href;
let session = null, ort = null;

/** Resize in halving steps (a single big step skips pixels and makes the result jumpy), optionally mirrored. */
function draw(src, w, h, mirror = false) {
  let cur = src, cw = src.width, ch = src.height;
  while (cw > w * 2 || ch > h * 2) {
    const n = document.createElement('canvas'); n.width = Math.max(w, Math.ceil(cw / 2)); n.height = Math.max(h, Math.ceil(ch / 2));
    const x = n.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, n.width, n.height);
    cur = n; cw = n.width; ch = n.height;
  }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  if (mirror) { x.translate(w, 0); x.scale(-1, 1); }
  x.drawImage(cur, 0, 0, w, h);
  return x.getImageData(0, 0, w, h).data;
}

/** 9x8 grey picture: is each pixel brighter than the one to its right? As +1/-1. */
function hash(src, mirror) {
  const d = draw(src, 9, 8, mirror), g = [];
  for (let i = 0; i < 72; i++) g.push(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
  const out = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out.push(g[y * 9 + x + 1] > g[y * 9 + x] ? 1 : -1);
  return out;
}

async function embed(src, mirror) {
  if (!session) {
    ort = await import('./vendor/ort/ort.wasm.min.mjs');
    ort.env.wasm.wasmPaths = here('vendor/ort/');
    ort.env.wasm.numThreads = 1;
    session = await ort.InferenceSession.create(here('vendor/dino/model_quantized.onnx'), { executionProviders: ['wasm'] });
  }
  const d = draw(src, 224, 224, mirror), x = new Float32Array(3 * 224 * 224);
  const mean = [0.485, 0.456, 0.406], sd = [0.229, 0.224, 0.225];
  for (let i = 0; i < 224 * 224; i++) for (let c = 0; c < 3; c++) x[c * 50176 + i] = (d[i * 4 + c] / 255 - mean[c]) / sd[c];
  const out = await session.run({ pixel_values: new ort.Tensor('float32', x, [1, 3, 224, 224]) });
  const cls = Array.from(out.last_hidden_state.data.slice(0, 384)), n = Math.hypot(...cls);
  return cls.map((v) => v / n);
}

const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
export async function fingerprint(src) {
  return { hash: hash(src, false), hashM: hash(src, true), emb: await embed(src, false), embM: await embed(src, true) };
}

function stored(key, ok) { const v = get(key, []); return Array.isArray(v) ? v.filter(ok) : []; }

/** Best match among animal photos used before, and whether it passes either limit. */
export async function checkPhoto(src) {
  const f = await fingerprint(src);
  let best = null;
  for (const g of stored('reuse-photos', (s) => Array.isArray(s?.hash) && s.hash.length === 64 && Array.isArray(s?.emb) && s.emb.length === 384)) {
    const e = Math.max(dot(f.emb, g.emb), dot(f.embM, g.emb)), h = Math.max(dot(f.hash, g.hash), dot(f.hashM, g.hash)) / 64;
    if (!best || Math.max(e - LIMITS.embed, h - LIMITS.hash) > Math.max(best.e - LIMITS.embed, best.h - LIMITS.hash)) best = { g, e, h };
  }
  return { f, best, seen: Boolean(best && (best.e >= LIMITS.embed || best.h >= LIMITS.hash)) };
}

/** Bills already used: the example appeals' bills, plus bills published in this browser. */
function bills() {
  const ex = ['milo', 'comel'].map((id) => { const a = appeal(id); return { where: id, src: `examples/${id}-bill.jpg`, prices: a.lines.map((l) => l.sen), total: a.total }; });
  return [...ex, ...stored('reuse-bills', (b) => Array.isArray(b?.prices) && b.prices.every(Number.isSafeInteger) && Number.isSafeInteger(b.total))];
}

/** Same prices and the same total as a bill used before? At least 3 prices and 80% of them must match. */
export function checkBill(prices, total) {
  let best = null;
  for (const b of bills()) {
    const left = [...b.prices]; let same = 0;
    for (const p of prices) { const i = left.indexOf(p); if (i >= 0) { same++; left.splice(i, 1); } }
    const share = same / Math.max(prices.length, b.prices.length, 1);
    if (!best || share > best.share) best = { g: b, same, of: Math.max(prices.length, b.prices.length), share, total: total === b.total };
  }
  return { best, seen: Boolean(best && best.same >= 3 && best.share >= 0.8 && best.total) };
}

export function rememberBill(prices, total, thumb) {
  return set('reuse-bills', [...stored('reuse-bills', () => true).slice(-30), { where: 'mine', src: thumb, prices, total }]);
}
export function rememberPhoto(f, thumb) {
  const r = (n) => Math.round(n * 1e4) / 1e4;
  return set('reuse-photos', [...stored('reuse-photos', () => true).slice(-30), { where: 'mine', src: thumb, hash: f.hash, emb: f.emb.map(r) }]);
}
