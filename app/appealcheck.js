// Checks a rescuer's appeal (from this phone's storage or sent to the server). Null if anything is wrong.
const short = (s, n) => typeof s === 'string' && s.trim().length > 0 && s.length <= n;
export const PHOTO_MAX = 250_000; // characters of a JPEG data URL, about 180 KB

export function cleanAppeal(a, id = 'mine') {
  if (!a || !short(a.name, 30) || !short(a.kind, 40) || !Array.isArray(a.lines) || !a.lines.length || a.lines.length > 40) return null;
  const lines = a.lines.map((l, i) => ({ id: `l${i + 1}`, name: typeof l?.name === 'string' ? l.name.trim() : '', sen: l?.sen }));
  if (!lines.every((l) => short(l.name, 60) && Number.isSafeInteger(l.sen) && l.sen > 0 && l.sen <= 1e12)) return null;
  const photo = typeof a.photo === 'string' && a.photo.startsWith('data:image/jpeg;base64,') && a.photo.length <= PHOTO_MAX ? a.photo : null;
  const clinic = cleanClinic(a.clinic), rescuer = cleanRescuer(a.rescuer);
  const cutout = typeof a.cutout === 'string' && a.cutout.startsWith('data:image/webp;base64,') && a.cutout.length <= PHOTO_MAX ? a.cutout : null;
  return { id, example: true, mine: true, name: a.name.trim(), kind: a.kind.trim(), story: short(a.story, 200) ? a.story.trim() : '',
    clinic: clinic?.name ?? '', clinicInfo: clinic, rescuer, lines, total: lines.reduce((s, l) => s + l.sen, 0), photo, cutout, start: [], updates: [], fur: 'grey' };
}

const opt = (s, n) => (typeof s === 'string' && s.trim() && s.length <= n ? s.trim() : '');
/** Clinic details typed by the rescuer: name and town needed; phone optional (digits, spaces, + and -). */
export function cleanClinic(c) {
  const name = opt(c?.name, 60), town = opt(c?.town, 40);
  if (!name || !town) return null;
  const phone = typeof c.phone === 'string' && /^\+?[0-9][0-9 -]{6,18}$/.test(c.phone.trim()) ? c.phone.trim() : '';
  return { name, town, phone };
}
/** The rescuer as donors see them: a display name and a town. Never a home address. */
export function cleanRescuer(r) {
  const name = opt(r?.name, 40), town = opt(r?.town, 40);
  return name && town ? { name, town } : null;
}
export const EVIDENCE = ['bill', 'receipt'];
/** Currencies an appeal can use, with the locale used to show amounts. Amounts are stored in the currency's smallest unit. */
export const CURRENCIES = { MYR: 'en-MY', SGD: 'en-SG', IDR: 'id-ID', THB: 'th-TH', PHP: 'en-PH', VND: 'vi-VN', INR: 'en-IN', USD: 'en-US', EUR: 'en-IE', GBP: 'en-GB', AUD: 'en-AU', JPY: 'ja-JP' };
/** Why someone reports an appeal, news post or message. Three reports from different people trigger a review. */
export const REPORT_REASONS = ['fake', 'personal', 'offensive', 'spam', 'other'];
export const REPORTS_TO_REVIEW = 3;

/** Kinds of entry on a pet's health card. */
export const HEALTH_KINDS = ['visit', 'vaccine', 'medicine', 'surgery', 'test', 'weight', 'note'];
/** One health card entry, or null. Date is YYYY-MM-DD and not in the future; weight in kg, stored as grams. */
export function cleanHealth(h, today = new Date().toISOString().slice(0, 10)) {
  if (!h || !HEALTH_KINDS.includes(h.kind) || typeof h.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(h.date) || h.date > today || h.date < '1990-01-01') return null;
  const what = opt(h.what, 200);
  if (!what) return null;
  const kg = h.weightKg == null || h.weightKg === '' ? null : Number(h.weightKg);
  if (kg != null && !(kg > 0 && kg < 200)) return null;
  const media = mediaOf(h.media);
  if (!media || media.length > 1) return null;
  return { date: h.date, kind: h.kind, what, clinic: opt(h.clinic, 60) || null, weight_g: kg == null ? null : Math.round(kg * 1000), media };
}

export const STAGES = ['treated', 'recovering', 'home', 'sad'];
// Uploads per news post or message: at most 1 video and 5 photos. The phone compresses both before upload.
export const LIMITS = { photos: 5, videos: 1 };
export const VIDEO_TYPES = ['video/webm', 'video/mp4']; // what the phone's compressor produces
export const IMAGE_TYPES = ['image/webp', 'image/jpeg'];
export const VIDEO_MAX = 3_000_000; // bytes after compression: 12 s at 480 px is about 1 MB
export const IMAGE_MAX = 600_000; // bytes after shrinking to 1280 px
export const VIDEO_SECONDS = 12; // longer videos are trimmed to their first 12 seconds
const photoOf = (x) => (typeof x === 'string' && x.startsWith('data:image/jpeg;base64,') && x.length <= PHOTO_MAX ? x : null);
const KEY = /^[a-z0-9-]{1,40}\/[a-z0-9]{12}$/;
/** A list of uploaded file keys (an older single key is accepted too), or undefined if malformed. */
const mediaOf = (x) => {
  if (x == null) return [];
  const list = typeof x === 'string' ? [x] : x;
  if (!Array.isArray(list) || list.length > LIMITS.photos + LIMITS.videos || !list.every((k) => typeof k === 'string' && KEY.test(k)) || new Set(list).size !== list.length) return undefined;
  return list;
};

/** One piece of news, or null. */
export function cleanNews(u, lineIds) {
  if (!u || !STAGES.includes(u.stage) || !(u.line === '' || lineIds.has(u.line)) || !short(u.text, 300)) return null;
  const media = mediaOf(u.media);
  if (!media) return null;
  return { stage: u.stage, line: u.line, text: u.text.trim(), photo: photoOf(u.photo), media };
}

/** One comment, or null. parent is '' (the whole appeal) or the id of a news post. */
export function cleanComment(c, newsIds) {
  if (!c || !(c.parent === '' || newsIds.has(c.parent)) || !short(c.text, 300)) return null;
  if (c.name != null && c.name !== '' && !short(c.name, 30)) return null;
  const media = mediaOf(c.media);
  if (!media) return null;
  return { parent: c.parent, name: typeof c.name === 'string' && c.name.trim() ? c.name.trim() : null, text: c.text.trim(), photo: photoOf(c.photo), media };
}
