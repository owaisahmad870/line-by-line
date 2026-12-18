// Hide personal details on a bill or receipt photo before it is published: owner names, phone numbers, IC numbers,
// emails and addresses. The text reader finds the words; simple rules pick the ones to cover; the rescuer taps to fix.
import { rows } from './billread.js';

const PHONE = /^(\+?6?0)?\d{1,3}[- ]?\d{3,4}[- ]?\d{3,4}$/, IC = /^\d{6}-?\d{2}-?\d{4}$/, EMAIL = /@/;
const LABEL = /\b(name|nama|owner|pemilik|client|customer|pelanggan|tel|phone|telefon|hp|mobile|ic|mykad|address|alamat|email|e-mail)\b/i;

/** Indexes of words to cover by default. */
export function autoHide(words) {
  const o = rows(words.map((w, i) => ({ ...w, i })));
  const hide = new Set();
  for (const w of o) {
    const s = String(w.t).replace(/[(),.:;]/g, '');
    if (EMAIL.test(s) || IC.test(s) || (PHONE.test(s) && s.replace(/\D/g, '').length >= 9)) hide.add(w.i);
  }
  // on a line that starts with a personal label ("Owner: ...", "Tel ..."), cover everything after the label
  const byRow = new Map();
  for (const w of o) byRow.set(w.row, [...(byRow.get(w.row) ?? []), w]);
  for (const line of byRow.values()) {
    const at = line.findIndex((w) => LABEL.test(String(w.t)));
    if (at >= 0 && at < 3) for (const w of line.slice(at + 1)) hide.add(w.i);
  }
  return hide;
}

/** Draw the photo with black boxes over hidden words. */
export function draw(src, words, hidden, target) {
  const c = target ?? document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const x = c.getContext('2d'); x.drawImage(src, 0, 0);
  x.fillStyle = '#111';
  for (const i of hidden) { const w = words[i]; const pad = w.h * 0.25; x.fillRect(w.x0 - pad, w.y - w.h / 2 - pad, w.x1 - w.x0 + pad * 2, w.h + pad * 2); }
  return c;
}

/** Which word is at this point of the photo (photo pixels), or -1. */
export function wordAt(words, px, py) {
  return words.findIndex((w) => px >= w.x0 - 4 && px <= w.x1 + 4 && Math.abs(py - w.y) <= w.h / 2 + 4);
}
