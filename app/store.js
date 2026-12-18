// Browser storage that never throws, plus checks on everything read back from it.
import { appeal } from './appeals.js';
import { cleanAppeal, STAGES } from './appealcheck.js';

export const store = { saves: true };
/** Demo pages live under /demo/ and keep their own copy of everything saved, so the demo never mixes with real use. */
export const DEMO = typeof location !== 'undefined' && location.pathname.startsWith('/demo/');
const k = (key) => (DEMO ? `demo:${key}` : key);
export function get(key, fallback) {
  try { const v = localStorage.getItem(k(key)); return v == null ? fallback : JSON.parse(v); }
  catch (e) { if (!(e instanceof SyntaxError)) store.saves = false; return fallback; }
}
export function set(key, value) {
  try { localStorage.setItem(k(key), JSON.stringify(value)); return true; }
  catch (e) { if (e?.name !== 'QuotaExceededError') store.saves = false; return false; }
}
export function remove(key) { try { localStorage.removeItem(k(key)); } catch { store.saves = false; } }

/** A rescuer's own appeal, made on this phone when there is no server. Null if missing or damaged. */
export const mine = () => cleanAppeal(get('appeal-mine', null));
export const load = (id) => (id === 'mine' ? mine() : appeal(id));

/** Example news plus news the rescuer posted on this phone, newest first. */
export function news(a) {
  const ids = new Set(a.lines.map((l) => l.id));
  const posted = (get(`updates-${a.id}`, []) ?? []);
  const short = (x, n) => typeof x === 'string' && x.trim().length > 0 && x.length <= n;
  const ok = (Array.isArray(posted) ? posted : []).filter((u) => u && typeof u.id === 'string' && STAGES.includes(u.stage)
    && (u.line === '' || ids.has(u.line)) && short(u.text, 300) && Number.isFinite(u.at)
    && (u.photo == null || (typeof u.photo === 'string' && u.photo.startsWith('data:image/jpeg;base64,') && u.photo.length < 1_500_000)));
  return [...ok.sort((x, y) => y.at - x.at), ...a.updates];
}
export const stages = STAGES;

/** Shrink a photo to a JPEG data URL, so it fits in browser storage. */
export async function shrink(file, max = 640) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}
