// The app's PP-OCR reader (app/ppocr.js) on the scaled CORD photos, in Node with the app's onnxruntime-web.
// Run from D:/Pet/app:  node ../notebook/tesseract/ppocr_test.mjs D:/Pet/data/cord_photos validation
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const ort = createRequire(resolve('package.json'))('onnxruntime-web');
ort.env.wasm.numThreads = 1;
const { createReader } = await import(pathToFileURL(resolve('ppocr.js')));
const dir = resolve('vendor/ppocr');
const reader = await createReader(ort, async (f, kind) => (kind === 'json' ? JSON.parse(readFileSync(join(dir, f), 'utf8')) : new Uint8Array(readFileSync(join(dir, f)))));
const [root, ...splits] = process.argv.slice(2);
const PNG = 'import sys;from PIL import Image;im=Image.open(sys.argv[1]).convert("RGBA");sys.stdout.buffer.write(im.width.to_bytes(4,"little")+im.height.to_bytes(4,"little")+im.tobytes())';
for (const s of splits) {
  const files = readdirSync(join(root, s)).filter((f) => f.endsWith('.png')).sort().slice(0, Number(process.env.LIMIT) || undefined), out = [], times = [];
  for (const f of files) {
    const b = execFileSync('python', ['-I', '-c', PNG, join(root, s, f)], { maxBuffer: 1 << 28 });
    const img = { width: b.readUInt32LE(0), height: b.readUInt32LE(4), data: new Uint8Array(b.buffer, b.byteOffset + 8) };
    const t0 = performance.now(); out.push(await reader.read(img)); times.push((performance.now() - t0) / 1000);
  }
  writeFileSync(join(root, `ppocr_${s}.json`), JSON.stringify(out));
  times.sort((a, b) => a - b);
  console.log(s, out.length, 'photos | seconds per photo: median', times[times.length >> 1].toFixed(1), 'max', times.at(-1).toFixed(1), '| words in first:', out[0].length, out[0].slice(0, 8).map((w) => w.t).join(' '));
}
