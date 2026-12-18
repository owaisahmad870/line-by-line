// Bill logic only, no page code. All money is whole sen.
// A gift: { id, line, sen, by } where by is 'example', 'friend', 'you' or 'sponsor' (the simulated match).

// Amounts are whole numbers in the currency's smallest unit: sen for ringgit, cents for dollars, rupiah for rupiah.
// "sen" in names below means that smallest unit. The currency is set once per page with setCurrency().
let CUR = 'MYR', DIGITS = 2, FMT = null;
const LOCALE = { MYR: 'en-MY', SGD: 'en-SG', IDR: 'id-ID', THB: 'th-TH', PHP: 'en-PH', VND: 'vi-VN', INR: 'en-IN', USD: 'en-US', EUR: 'en-IE', GBP: 'en-GB', AUD: 'en-AU', JPY: 'ja-JP' };
export function setCurrency(code = 'MYR') {
  CUR = LOCALE[code] ? code : 'MYR';
  FMT = CUR === 'MYR' ? null : new Intl.NumberFormat(LOCALE[CUR], { style: 'currency', currency: CUR, currencyDisplay: 'narrowSymbol' });
  DIGITS = FMT ? FMT.resolvedOptions().maximumFractionDigits : 2;
  return CUR;
}
export const currency = () => CUR;
/** Short label for amount fields: "RM" for ringgit, else the currency code ("SGD"). */
export const currencyLabel = () => (CUR === 'MYR' ? 'RM' : CUR);

/** "RM1,250.50" to 125050 (ringgit). Null unless it is a clear amount above zero, with no more decimals than the currency has. */
export function toSen(text) {
  const m = /^(?:rm|[a-z]{3}|[$€£¥₹฿₱₫]|rp)?\s*(\d{1,3}(?:,\d{3})+|\d{1,12})(?:\.(\d{1,3}))?$/i.exec(String(text).trim());
  if (!m || (m[2] ?? '').length > DIGITS) return null;
  const v = Number(m[1].replaceAll(',', '')) * 10 ** DIGITS + Number((m[2] ?? '').padEnd(DIGITS, '0') || 0);
  return Number.isSafeInteger(v) && v > 0 ? v : null;
}

/** 1500 to "RM15", 1550 to "RM15.50"; other currencies in their local style, without ".00" on whole amounts. */
export function rm(sen) {
  if (!FMT) {
    const ringgit = Math.floor(sen / 100).toLocaleString('en-MY'), rest = sen % 100;
    return `RM${ringgit}${rest ? '.' + String(rest).padStart(2, '0') : ''}`;
  }
  const v = sen / 10 ** DIGITS;
  return FMT.format(v).replace(new RegExp(`[.,]0{${DIGITS}}(?=\\D*$)`), DIGITS && Number.isInteger(v) ? '' : '$&');
}

const sum = (list) => list.reduce((s, x) => s + x.sen, 0);

/** How far the lines are from the printed total. 0 means the bill adds up. */
export const gap = (bill) => sum(bill.lines) - bill.total;

/** The sponsor adds as much as the donor (1:1), never more than is left in the pool or on the line. */
export const matchFor = (sen, left, pool) => Math.max(0, Math.min(sen, pool, left - sen));

/** Smallest gift that finishes a line once the match is added. */
export const finishFor = (left, pool) => (left ? Math.max(Math.ceil(left / 2), left - pool) : 0);

/** Everything the page shows, worked out from the list of gifts. */
export function view(bill, gifts) {
  const pool = (bill.match?.sen ?? 0) - sum(gifts.filter((g) => g.by === 'sponsor'));
  const lines = bill.lines.map((line) => {
    const parts = gifts.filter((g) => g.line === line.id), paid = sum(parts), left = line.sen - paid;
    return { ...line, parts, paid, left, finish: finishFor(left, pool), state: paid === 0 ? 'open' : left ? 'part' : 'paid' };
  });
  const open = lines.filter((l) => l.left > 0);
  // The smallest gift that finishes a line. On a tie, the first line on the bill.
  const next = open.reduce((best, l) => (best && best.finish <= l.finish ? best : l), null);
  return { lines, next, pool, left: sum(open.map((l) => ({ sen: l.left }))), done: open.length === 0 };
}

/** Add one gift (and its match), or say why not. A refused gift changes nothing; no amount is altered quietly. */
export function give(bill, gifts, gift, { match = true } = {}) {
  const no = (error) => ({ gifts, error, match: 0 });
  if (gap(bill) !== 0) return no('bill-wrong');
  if (typeof gift?.id !== 'string' || !Number.isSafeInteger(gift.sen) || gift.sen <= 0) return no('bad-gift');
  if (!['example', 'friend', 'you'].includes(gift.by)) return no('bad-gift');
  if (gifts.some((g) => g.id === gift.id)) return no('repeat');
  const v = view(bill, gifts), line = v.lines.find((l) => l.id === gift.line);
  if (!line) return no('bad-gift');
  if (line.left === 0) return no('line-done');
  if (gift.sen > line.left) return no('too-much');
  const add = { id: gift.id, line: line.id, sen: gift.sen, by: gift.by };
  if (gift.by === 'you' && typeof gift.pet === 'string' && gift.pet.trim()) add.pet = gift.pet.trim().slice(0, 30);
  const m = match ? matchFor(gift.sen, line.left, v.pool) : 0;
  const more = m ? [{ id: gift.id + ':match', line: line.id, sen: m, by: 'sponsor' }] : [];
  return { gifts: [...gifts, add, ...more], error: null, match: m };
}

/**
 * A checkout: one gift per line, applied in order (so the sponsor's pool is used line by line).
 * All or nothing: if any line can't take its gift, nothing changes and the error names that line.
 */
export function checkout(bill, gifts, items, opts) {
  if (!Array.isArray(items) || !items.length || items.length > bill.lines.length) return { gifts, error: 'bad-gift', match: 0 };
  if (new Set(items.map((x) => x?.line)).size !== items.length) return { gifts, error: 'bad-gift', match: 0 };
  let now = gifts, match = 0;
  for (const it of items) {
    const r = give(bill, now, it, opts);
    if (r.error) return { gifts, error: r.error, line: it?.line, match: 0 };
    now = r.gifts; match += r.match;
  }
  return { gifts: now, error: null, match };
}

/** What a checkout of these lines, each paid in full, would cost the donor and add from the sponsor. */
export function quote(bill, gifts, lineIds) {
  let now = gifts, you = 0, sponsor = 0;
  const parts = [];
  for (const id of lineIds) {
    const v = view(bill, now), line = v.lines.find((l) => l.id === id);
    if (!line || !line.left) return null;
    const sen = line.finish, r = give(bill, now, { id: `quote-${id}`, line: id, sen, by: 'you' });
    if (r.error) return null;
    parts.push({ line: id, sen, match: r.match }); you += sen; sponsor += r.match; now = r.gifts;
  }
  return { parts, you, sponsor };
}

/**
 * Rebuild the bill: example gifts (made before the match began), then later gifts in the order they were made.
 * Each gift is checked again and matches are worked out again, so bad or stale data cannot overpay a line.
 * `list` items carry by: 'friend' or 'you'. Returns the gifts and how many of 'you' gifts no longer fit.
 */
export function replayList(bill, start, list) {
  let gifts = start.reduce((g, x) => give(bill, g, { ...x, by: 'example' }, { match: false }).gifts, []);
  let dropped = 0;
  for (const x of Array.isArray(list) ? list : []) {
    const by = x?.by === 'you' ? 'you' : 'friend';
    const r = give(bill, gifts, { id: x?.id, line: x?.line, sen: x?.sen, pet: x?.pet, by });
    if (r.error && r.error !== 'repeat') dropped += by === 'you';
    gifts = r.gifts;
  }
  return { gifts, dropped };
}

/** Friends' gifts from a share link first, then this visitor's own. */
export const replay = (bill, start, friends, mine) => replayList(bill, start, [
  ...(Array.isArray(friends) ? friends : []).map((x) => ({ ...x, by: 'friend' })),
  ...(Array.isArray(mine) ? mine : []).map((x) => ({ ...x, by: 'you' })),
]);

/** Share-link snapshot: line and amount of each friend's or own gift. No names, pets or photos. */
export const encode = (gifts) => gifts.filter((g) => g.by === 'friend' || g.by === 'you').map((g) => `${g.line}.${g.sen}`).join('_');

/** Read a snapshot from a link. Null if anything in it looks wrong, so the page can say the link was damaged. */
export function decode(bill, s) {
  if (s == null || s === '') return [];
  if (typeof s !== 'string' || s.length > 1500) return null;
  const parts = s.split('_'), ids = new Set(bill.lines.map((l) => l.id));
  if (parts.length > 60) return null;
  const out = [];
  for (const [i, p] of parts.entries()) {
    const m = /^([a-z0-9]{1,20})\.(\d{1,7})$/.exec(p);
    if (!m || !ids.has(m[1]) || Number(m[2]) <= 0) return null;
    out.push({ id: `friend-${i}`, line: m[1], sen: Number(m[2]) });
  }
  return out;
}
