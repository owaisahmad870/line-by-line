// Browser port of research/billread.py: words with positions -> tagged prices -> a bill. Checked by tools/parity.test.js.
const CUR = '(?:rp\\.?|idr|rm|myr|us\\$|s\\$|usd|sgd|eur|gbp|[$€£])';
const MONEY = new RegExp(`^(${CUR})?\\s*[:(\\-]*\\s*(\\d[\\d.,]*?)[.,]?\\s*\\)?\\s*(${CUR})?-?$`);

/** Value of a price, or null. Two digits after the last separator are cents; three are thousands. */
export function money(t) {
  const m = MONEY.exec(String(t).toLowerCase().trim());
  if (!m) return null;
  const n = m[2], cur = m[1] || m[3];
  const c = /^(\d{1,3}(?:[.,]\d{3})*|\d+)[.,](\d{2})$/.exec(n);
  if (c) return Number(c[1].replace(/\D/g, '')) + Number(c[2]) / 100;
  const d = n.replace(/\D/g, '');
  return d.length <= 9 && (d.length >= 3 || cur) ? Number(d) : null; // bare one or two digit numbers are quantities
}
export const KEY = { total: /\btotal|jumlah|amount due|balance due/, sub: /sub/, tax: /tax|pajak|ppn|pb1|cukai|\bsst\b|\bgst\b|\bvat\b/, cash: /cash|tunai|bayar|card|kad\b|debit|visa|paid|master/,
  change: /change|kembali|\bbaki\b/, disc: /disc|diskon|diskaun|potongan/, serv: /serv|perkhidmatan/ };
export const TAGS = ['other', 'menu.price', 'total.total_price', 'sub_total.tax_price', 'sub_total.service_price', 'sub_total.discount_price', 'sub_total.subtotal_price', 'menu.discountprice', 'menu.sub.price'];
const median = (a) => { const s = [...a].sort((x, y) => x - y), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };

/** Words {t, x0, x1, y, h} to lines, using position only. */
export function rows(words) {
  const o = words.map((w) => ({ ...w })).sort((a, b) => a.y - b.y);
  const mh = median(o.map((w) => w.h)) * 0.6;
  let row = 0;
  o.forEach((w, i) => { if (i && w.y - o[i - 1].y > mh) row++; w.row = row; });
  o.sort((a, b) => a.row - b.row || a.x0 - b.x0);
  const text = new Map();
  for (const w of o) text.set(w.row, (text.has(w.row) ? text.get(w.row) + ' ' : '') + String(w.t).toLowerCase());
  for (const w of o) {
    w.row_t = text.get(w.row); w.v = money(w.t); w.num = w.v !== null;
    for (const [k, p] of Object.entries(KEY)) w['k_' + k] = p.test(w.row_t) ? 1 : 0;
  }
  return o;
}

/** Features hold no absolute amounts, so a bill in ringgit looks like one in rupiah. Same order as the model. */
export function feat(o) {
  const n = o.filter((w) => w.num);
  if (!n.length) return { n, f: [] };
  const ys = o.map((w) => w.y), H = Math.max(Math.max(...ys) - Math.min(...ys), 1);
  const W = Math.max(Math.max(...o.map((w) => w.x1)) - Math.min(...o.map((w) => w.x0)), 1), x0min = Math.min(...o.map((w) => w.x0)), ymin = Math.min(...ys);
  const totals = o.filter((w) => w.k_total === 1).map((w) => w.y), tr = totals.length ? Math.min(...totals) : Math.max(...ys);
  const vmax = Math.max(...n.map((w) => w.v)), mh = median(o.map((w) => w.h));
  const by = (list, key) => list.reduce((m, w) => m.set(w.row, [...(m.get(w.row) ?? []), key(w)]), new Map());
  const rowX1 = by(n, (w) => w.x1), rowWords = by(o, () => 1), rowKey = {};
  for (const k of Object.keys(KEY)) rowKey[k] = by(o, (w) => w['k_' + k]);
  const f = n.map((w) => {
    const above = n.filter((x) => x.y < w.y);
    const rest = above.reduce((s, x) => s + x.v, 0);
    const out = [(w.y - ymin) / H, (w.x1 - x0min) / W, (w.x0 - x0min) / W, w.v / Math.max(vmax, 0.01),
      1 + n.filter((x) => x.v > w.v).length, n.filter((x) => x.v === w.v).length,
      w.x1 >= Math.max(...rowX1.get(w.row)) ? 1 : 0, rowX1.get(w.row).length, rowWords.get(w.row).length,
      (w.row_t.match(/[a-z]/g) ?? []).length, (w.y - tr) / H, w.h / mh, Math.abs(rest - w.v) < 0.02 * (1 + above.length) ? 1 : 0];
    for (const d of [-1, 0, 1]) for (const k of Object.keys(KEY)) out.push(Math.max(0, ...(rowKey[k].get(w.row + d) ?? [0])));
    return out;
  });
  return { n, f };
}

/** LightGBM multiclass trees to class probabilities. */
export function predict(model, x) {
  const raw = new Array(model.classes).fill(0);
  model.trees.forEach((t, i) => {
    let at = t.root;
    while (at >= 0) {
      const [k, thr, l, r, defLeft, missing] = t.nodes[at];
      let v = x[k];
      if (Number.isNaN(v) && missing !== 2) v = 0;
      const toDefault = (missing === 1 && Math.abs(v) <= 1e-35) || (missing === 2 && Number.isNaN(v));
      at = toDefault ? (defLeft ? l : r) : v <= thr ? l : r;
    }
    raw[i % model.classes] += t.leaves[~at];
  });
  const top = Math.max(...raw), e = raw.map((s) => Math.exp(s - top)), z = e.reduce((a, b) => a + b, 0);
  return e.map((s) => s / z);
}

const r2 = (v) => Math.round(v * 100) / 100;
/** Tagged prices to a bill, as research read(): total = the number most likely to be the total. */
export function read(n, tag, total) {
  const get = (k) => n.filter((_, i) => tag[i] === k).map((w) => r2(w.v)), first = (k) => get(k)[0] ?? 0;
  return { items: get(1), total, tax: first(3), service: first(4), discount: first(5), subtotal: first(6), item_discounts: get(7), extras: get(8) };
}

/** Do the item lines explain the printed subtotal or total? */
export function sumsUp(b) {
  if (!b.items.length || !b.total) return false;
  const tol = 0.01 * (b.items.length + 2), near = (x, y) => Math.abs(x - y) <= tol, s = (a) => a.reduce((p, q) => p + q, 0);
  for (const e of [0, 1]) for (const d of [0, 1]) {
    const v = s(b.items) + e * s(b.extras) - d * s(b.item_discounts);
    if (b.subtotal && near(v, b.subtotal)) return true;
    for (const t of [0, 1]) for (const sv of [0, 1]) for (const c of [0, 1]) if (near(v + t * b.tax + sv * b.service - c * b.discount, b.total)) return true;
  }
  return false;
}

/** Whole pipeline. Returns the bill plus each item line with its name and how sure the model was. */
export function readBill(model, words) {
  const { n, f } = feat(rows(words));
  if (!n.length) return { n, prob: [], tag: [], bill: { items: [], total: 0, tax: 0, service: 0, discount: 0, subtotal: 0, item_discounts: [], extras: [] }, lines: [] };
  const prob = f.map((x) => predict(model, x)), tag = prob.map((p) => p.indexOf(Math.max(...p)));
  const best = prob.reduce((b, p, i) => (p[2] > prob[b][2] ? i : b), 0);
  const bill = read(n, tag, r2(n[best].v));
  const all = rows(words), byRow = (r) => all.filter((w) => w.row === r && !w.num).map((w) => w.t).join(' ').trim();
  const lines = n.map((w, i) => ({ w, i })).filter(({ i }) => tag[i] === 1).map(({ w, i }) => ({
    name: byRow(w.row) || byRow(w.row - 1), sen: Math.round(w.v * 100), sure: prob[i][1], conf: w.conf ?? 100 }));
  return { n, prob, tag, bill, lines, totalSure: prob[best][2] };
}

/** The simple rules from the research: the last number on each line above the first total/tax line is an item price. */
export function rules(words) {
  const o = rows(words), n = o.filter((w) => w.num);
  if (!n.length) return { items: [], total: 0 };
  const last = [...new Map(n.map((w) => [w.row, w])).values()].filter((w) => w.x1 >= Math.max(...n.filter((x) => x.row === w.row).map((x) => x.x1)));
  const stops = n.filter((w) => w.k_total || w.k_sub || w.k_tax || w.k_serv).map((w) => w.row), stop = stops.length ? Math.min(...stops) : Infinity;
  const tot = last.filter((w) => w.k_total && !w.k_sub && !w.k_disc).sort((a, b) => a.row - b.row);
  return { items: last.filter((w) => w.row < stop).map((w) => r2(w.v)), total: tot.length ? r2(tot[0].v) : r2(Math.max(...n.map((w) => w.v))) };
}
