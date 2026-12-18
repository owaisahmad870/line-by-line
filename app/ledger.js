// Money log: the bill, every gift, the clinic's answer and the evidence, each entry chained to the one before by SHA-256.
// Change one amount anywhere and every hash after it stops matching. The server writes it; any browser can check it.

export const GENESIS = (appeal) => `line-by-line:${appeal}`;
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
/** The exact text an entry's hash covers. data is the stored JSON string, so key order never matters. */
const text = (e) => JSON.stringify([e.appeal, e.seq, e.at, e.kind, e.data]);
export const hashOf = async (prev, e) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${prev}\n${text(e)}`)));

/** Entries in order -> the first one that does not check out (its index), or -1 when the whole log holds. */
export async function firstBroken(entries) {
  let prev = entries[0] ? GENESIS(entries[0].appeal) : '';
  for (const [i, e] of entries.entries()) {
    if (e.seq !== i + 1 || e.prev !== prev || (await hashOf(prev, e)) !== e.hash) return i;
    prev = e.hash;
  }
  return -1;
}

/** Build the entries for one appeal from {at, kind, data} items (data: an object), in order. */
export async function chain(appeal, items) {
  const out = []; let prev = GENESIS(appeal);
  for (const [i, it] of items.entries()) {
    const e = { appeal, seq: i + 1, at: it.at, kind: it.kind, data: JSON.stringify(it.data), prev };
    e.hash = await hashOf(prev, e); out.push(e); prev = e.hash;
  }
  return out;
}
