// Tesseract.js exactly as app/photo.js runs it (5.1.1, eng LSTM from app/vendor, page mode 11) on the scaled CORD photos.
// Kept as the record of the Tesseract result; tesseract.js was removed from the app on 2026-12-18, so reinstall it (npm i tesseract.js@5.1.1) to rerun.
// Run from D:/Pet/app (for node_modules):  node ../notebook/tesseract/ocr.mjs D:/Pet/data/cord_photos
import { createRequire } from 'node:module';
import { readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const { createScheduler, createWorker } = createRequire(resolve('package.json'))('tesseract.js'); // the app's own copy
const root = process.argv[2], langPath = resolve('vendor/tesseract/lang');
const sched = createScheduler();
for (let i = 0; i < 4; i++) {
  const w = await createWorker('eng', 1, { langPath, gzip: true, cachePath: join(root, '.tess-cache') });
  await w.setParameters({ tessedit_pageseg_mode: '11' }); sched.addWorker(w);
}
for (const s of ['validation', 'test']) {
  const files = readdirSync(join(root, s)).filter((f) => f.endsWith('.png')).sort(), t0 = Date.now();
  const out = await Promise.all(files.map(async (f) => {
    const { data } = await sched.addJob('recognize', join(root, s, f));
    return (data.words ?? []).filter((w) => w.text.trim()).map((w) => ({ t: w.text.trim(), x0: w.bbox.x0, x1: w.bbox.x1, y: (w.bbox.y0 + w.bbox.y1) / 2, h: Math.max(1, w.bbox.y1 - w.bbox.y0), conf: w.confidence }));
  }));
  writeFileSync(join(root, `tess_${s}.json`), JSON.stringify(out));
  console.log(s, out.length, 'photos', ((Date.now() - t0) / 1000 / out.length).toFixed(1), 's per photo (4 workers)', 'words in first:', out[0].length);
}
await sched.terminate();
