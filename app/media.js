// Photos and videos for news and messages: checked, compressed on the phone, uploaded, then shown.
import { text } from './text.js';
import { LIMITS, VIDEO_MAX, IMAGE_MAX, VIDEO_SECONDS } from './appealcheck.js';
import { ensureHuman, passHeaders } from './remote.js';

const t = text.media;
const VIDEO_SIDE = 480, VIDEO_FPS = 24, VIDEO_BPS = 650_000, IMAGE_SIDE = 1280;

/** Check a picked set of files against the limits: 1 video, 5 photos. Returns an error text or ''. */
export function checkFiles(files) {
  const list = [...files], videos = list.filter((f) => f.type.startsWith('video/')), photos = list.filter((f) => f.type.startsWith('image/'));
  if (videos.length + photos.length !== list.length) return t.onlyMedia;
  if (videos.length > LIMITS.videos) return t.oneVideo;
  if (photos.length > LIMITS.photos) return t.fivePhotos(LIMITS.photos);
  return '';
}

const pickType = () => ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4;codecs=avc1', 'video/mp4']
  .find((m) => window.MediaRecorder?.isTypeSupported?.(m));

/**
 * Re-encode a video on the phone: at most 12 seconds, 480 px on the long side, 24 fps, no sound, about 0.65 Mbit/s.
 * The result plays like a GIF on the page (silent, looping). Runs in real time, so a 12-second clip takes about 12 seconds.
 */
export function compressVideo(file, progress) {
  const type = pickType();
  if (!type || !HTMLCanvasElement.prototype.captureStream) return Promise.reject(new Error('no-recorder'));
  return new Promise((ok, fail) => {
    const v = document.createElement('video'), url = URL.createObjectURL(file);
    Object.assign(v, { muted: true, playsInline: true, preload: 'auto', src: url });
    v.onerror = () => { URL.revokeObjectURL(url); fail(new Error('unreadable')); };
    v.onloadedmetadata = async () => {
      const k = Math.min(1, VIDEO_SIDE / Math.max(v.videoWidth, v.videoHeight));
      const c = document.createElement('canvas'); c.width = Math.round((v.videoWidth * k) / 2) * 2; c.height = Math.round((v.videoHeight * k) / 2) * 2;
      const x = c.getContext('2d'), end = Math.min(v.duration || VIDEO_SECONDS, VIDEO_SECONDS);
      const rec = new MediaRecorder(c.captureStream(VIDEO_FPS), { mimeType: type, videoBitsPerSecond: VIDEO_BPS }), parts = [];
      rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
      rec.onstop = () => { URL.revokeObjectURL(url); ok(new Blob(parts, { type: type.split(';')[0] })); };
      let done = false;
      const stop = () => { if (!done) { done = true; v.pause(); rec.stop(); } };
      const draw = () => {
        if (done) return;
        x.drawImage(v, 0, 0, c.width, c.height);
        progress?.(Math.min(100, Math.round((v.currentTime / end) * 100)));
        if (v.currentTime >= end || v.ended) stop(); else requestAnimationFrame(draw);
      };
      v.onended = stop;
      rec.start(250);
      try { await v.play(); } catch { stop(); return; }
      draw();
    };
  });
}

/** Shrink a photo to 1280 px on the long side, as WebP (or JPEG where WebP can't be made), under 600 KB. */
export async function shrinkImage(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, IMAGE_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  for (const q of [0.82, 0.7, 0.55]) {
    let b = await new Promise((r) => c.toBlob(r, 'image/webp', q));
    if (!b || b.type !== 'image/webp') b = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
    if (b && b.size <= IMAGE_MAX) return b;
  }
  throw new Error('too-big');
}

async function upload(appeal, blob, who) {
  const q = new URLSearchParams({ appeal, ...(who.gift && { gift: who.gift }) });
  try {
    await ensureHuman();
    const r = await fetch(`api/media?${q}`, { method: 'POST', body: blob, headers: { 'content-type': blob.type, ...passHeaders(), ...(who.secret && { 'x-secret': who.secret }), ...(who.key && { 'x-key': who.key }) } });
    return await r.json();
  } catch { return { error: 'offline' }; }
}

/** Check, compress and upload the picked files. Returns { media: [keys] } or { error }. status(text) reports progress. */
export async function attachAll(files, appeal, who, videoOn, status) {
  const list = [...(files ?? [])];
  if (!list.length) return { media: [] };
  const bad = checkFiles(list);
  if (bad) return { error: bad };
  if (!videoOn) return { error: t.off };
  const keys = [];
  for (const [i, f] of list.entries()) {
    let blob;
    try {
      if (f.type.startsWith('video/')) blob = await compressVideo(f, (p) => status?.(t.compressing(p)));
      else { status?.(t.preparing(i + 1, list.length)); blob = await shrinkImage(f); }
    } catch (e) { return { error: e.message === 'no-recorder' ? t.noRecorder : f.type.startsWith('video/') ? t.videoBad : t.photoBad }; }
    if (f.type.startsWith('video/') && blob.size > VIDEO_MAX) return { error: t.videoBig };
    status?.(t.uploading(i + 1, list.length));
    const r = await upload(appeal, blob, who);
    if (!r.media) return { error: r.error === 'pay-first' ? text.messages.payFirst : r.error === 'offline' ? text.errors.offline : t.uploadFailed };
    keys.push(r.media);
  }
  status?.('');
  return { media: keys };
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let seen = null;
/** Videos play like GIFs (silent, looping) only while on screen; with reduced motion they wait for a tap instead. */
function watch(v) {
  if (reduced()) { v.controls = true; return; }
  seen ??= new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? e.target.play().catch(() => {}) : e.target.pause())), { threshold: 0.3 });
  seen.observe(v);
}

/** The photos (a grid) and video of one post. media: [{ key, type }]. photo: an older single embedded photo. */
export function mediaEl(media = [], photo = null, alt = '') {
  const box = document.createElement('div');
  const pics = media.filter((m) => m.type.startsWith('image/')), vids = media.filter((m) => m.type.startsWith('video/'));
  for (const m of vids) {
    const v = Object.assign(document.createElement('video'), { src: `api/media/${m.key}`, muted: true, loop: true, playsInline: true, autoplay: false, preload: 'metadata', className: 'clip' });
    v.setAttribute('muted', ''); v.setAttribute('aria-label', t.videoAlt);
    box.append(v); watch(v);
  }
  const all = [...(photo ? [photo] : []), ...pics.map((m) => `api/media/${m.key}`)];
  if (all.length) {
    const g = document.createElement('div'); g.className = `pics n${Math.min(all.length, 5)}`;
    g.append(...all.map((src) => Object.assign(document.createElement('img'), { src, alt, loading: 'lazy' })));
    box.append(g);
  }
  return box;
}
