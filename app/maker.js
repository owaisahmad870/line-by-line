// Rescuer flow: bill photo -> read in the browser -> rescuer checks every line -> publish an example appeal.
import { text } from './text.js';
import { toSen, rm, setCurrency, currencyLabel } from './bill.js';
import { CURRENCIES } from './appealcheck.js';
import { get, set, remove, shrink } from './store.js';
import { server, post, ensureHuman, passHeaders } from './remote.js';
const online = await server();

const t = text.rescuer, $ = (id) => document.getElementById(id), MAX_LINES = 40;
let started = 0, billRx = null, billRead = null, photoFp = null, busy = false, reviewed = false, cutoutUrl = null, cutFn = null;
const tools = () => import('./photo.js');
const reuse = () => import('./reuse.js');

function lineRow(l = { name: '', sen: 0, sure: 1, conf: 100 }) {
  const li = document.createElement('li');
  const doubt = l.sure < 0.8 || l.conf < 70;
  li.className = `edit-line${doubt ? ' doubtful' : ''}`;
  const id = `ln-${Math.random().toString(36).slice(2, 8)}`;
  li.innerHTML = `<label class="sr" for="${id}-n"></label><input id="${id}-n" class="text name" maxlength="60">
    <div class="field small-field"><span aria-hidden="true" class="cur-sym">${currencyLabel()}</span><input id="${id}-p" class="price" inputmode="decimal" aria-label=""></div>
    <label class="check"><input class="ok" type="checkbox"> <span></span></label><button class="quiet rm-line" type="button"></button>${doubt ? '<p class="doubt"></p>' : ''}`;
  li.querySelector('label.sr').textContent = t.item;
  li.querySelector('.name').value = l.name;
  li.querySelector('.price').value = l.sen ? rm(l.sen).slice(2).replaceAll(',', '') : '';
  li.querySelector('.price').setAttribute('aria-label', t.price);
  li.querySelector('.rm-line').textContent = t.removeLine;
  li.querySelector('.check span').textContent = t.right;
  if (doubt) li.querySelector('.doubt').textContent = t.doubt;
  li.querySelector('.rm-line').onclick = () => { li.remove(); status(); };
  // changing a line means it has to be confirmed again
  for (const i of li.querySelectorAll('.name, .price')) i.oninput = () => { li.querySelector('.ok').checked = false; status(); };
  li.querySelector('.ok').onchange = status;
  return li;
}

function lines() {
  return [...$('bill-lines').children].map((li) => ({ name: li.querySelector('.name').value.trim(), sen: toSen(li.querySelector('.price').value), ok: li.querySelector('.ok').checked }));
}

/** What still stops publishing, in plain words. Empty when ready. */
function status() {
  const ls = lines(), total = toSen($('bill-total').value), sum = ls.reduce((s, l) => s + (l.sen ?? 0), 0);
  const bad = ls.some((l) => !l.sen || !l.name);
  $('sum-status').textContent = !ls.length ? '' : bad || !total ? t.badPrice : sum === total ? t.addsUp(rm(sum)) : t.notAddUp(rm(sum), rm(total));
  $('sum-status').className = `sum-status ${!bad && total && sum === total ? 'good' : 'bad'}`;
  const left = ls.filter((l) => !l.ok).length;
  const who = ['r-name', 'r-town', 'c-name', 'c-town'].every((id) => $(id).value.trim());
  const why = !$('a-name').value.trim() || !$('a-kind').value.trim() ? t.needName : online && !who ? t.needWho : !ls.length ? t.needLines : bad || !total ? t.badPrice
    : sum !== total ? t.notAddUp(rm(sum), rm(total)) : left ? t.confirmMore(left) : '';
  $('publish-why').textContent = why;
  $('publish').setAttribute('aria-disabled', String(Boolean(why)));
  return why;
}

function showSeen(box, { body, mine, old, score }, onGoOn) {
  box.replaceChildren();
  const h = Object.assign(document.createElement('h3'), { textContent: t.seenTitle });
  const p = Object.assign(document.createElement('p'), { textContent: body });
  const pics = document.createElement('div'); pics.className = 'pair';
  for (const [src, cap] of [[mine, t.seenNew], [old, t.seenOld]].filter(([src]) => src)) {
    const f = document.createElement('figure'), img = new Image(); img.src = src; img.alt = cap;
    f.append(img, Object.assign(document.createElement('figcaption'), { textContent: cap })); pics.append(f);
  }
  box.append(h, p, pics, Object.assign(document.createElement('p'), { className: 'small', textContent: score }));
  if (onGoOn) {
    const go = Object.assign(document.createElement('button'), { type: 'button', className: 'small-btn', textContent: t.seenGoOn });
    const other = Object.assign(document.createElement('button'), { type: 'button', className: 'quiet', textContent: t.seenOther });
    go.onclick = () => { box.hidden = true; onGoOn(); };
    other.onclick = () => { box.hidden = true; onGoOn(true); };
    box.append(go, ' ', other);
  }
  box.hidden = false;
}

const where = (w, name) => t.seenWhere[w] ?? (name ? t.seenNamed(name) : t.seenWhere.mine);
/** Bill content check: same prices and total as a bill used before (on the server: by every phone; else on this phone). */
async function billCheck(prices, total, mine, box, onGoOn) {
  let r;
  if (online) {
    const s = await post('seen-bill', { prices, total });
    if (s.best) s.best = { ...s.best, g: { where: s.best.where, name: s.best.name, src: ['milo', 'comel'].includes(s.best.where) ? `examples/${s.best.where}-bill.jpg` : null } };
    if (s.status === 200) r = s;
  }
  r ??= (await reuse()).checkBill(prices, total);
  const b = r.best;
  if (r.seen) showSeen(box, { body: t.seenBill(where(b.g.where, b.g.name), b.same, b.of), mine, old: b.g.src, score: t.billScore(b.same, b.of, b.total) }, onGoOn);
  return r;
}

async function readFrom(src) {
  if (busy) return;
  busy = true; started = performance.now();
  $('read-status').textContent = t.loading; $('editor').hidden = true; $('seen').hidden = true;
  try {
    const P = await tools(), canvas = await P.toCanvas(src);
    $('bill-thumb').src = canvas.toDataURL('image/jpeg', 0.6); $('bill-thumb').hidden = false;
    const r = await P.readPhoto(canvas, (pct) => { $('read-status').textContent = t.reading(pct); });
    const notes = [r.byModel ? t.byModel : t.rulesOnly, t.readIn(r.seconds.toFixed(1))];
    if (!r.lines.length) notes.unshift(t.noText);
    else if (r.confidence < 55) notes.unshift(t.blurry);
    if (r.lines.length > MAX_LINES) notes.push(t.tooLong(MAX_LINES));
    $('read-status').textContent = notes.join(' ');
    $('bill-lines').replaceChildren(...r.lines.slice(0, MAX_LINES).map(lineRow));
    $('bill-total').value = r.bill.total ? r.bill.total.toFixed(2) : '';
    $('editor').hidden = false;
    status();
    $('read-status').dataset.model = r.byModel ? 'model' : 'rules';
    $('read-status').dataset.seconds = r.seconds.toFixed(2);
    reviewed = false;
    billRead = { prices: r.lines.map((l) => l.sen), total: Math.round(r.bill.total * 100), thumb: $('bill-thumb').src };
    billRx = await redactor($('redact-canvas'), canvas, r.words, (n) => { $('redact-count').textContent = t.redactCount(n); });
    $('redact-area').hidden = false;
    if (!$('c-name').value.trim()) $('c-name').value = clinicGuess(r.words);
    const seen = await billCheck(billRead.prices, billRead.total, $('bill-thumb').src, $('seen'), (other) => { if (other) { $('bill-photo').value = ''; $('bill-photo').focus(); } });
    if (!seen.seen) notes.push(t.notSeenBill);
    $('read-status').textContent = notes.join(' ');
  } catch (e) {
    console.warn(e);
    $('read-status').textContent = t.noText;
    $('editor').hidden = false;
    status();
  } finally { busy = false; }
}

for (const el of document.querySelectorAll('#make [data-r], [data-r]')) el.textContent = t[el.dataset.r];
// a bill for an animal already posted from this phone continues that animal's health card
function fillWhich() {
  const mine = get('my-appeals', []), list = Array.isArray(mine) ? mine.filter((m) => m?.id && m?.key) : [];
  const seen = new Set(), uniq = list.filter((m) => !seen.has(m.name) && seen.add(m.name));
  $('a-which').replaceChildren(new Option(t.animalNew, ''), ...uniq.map((m) => new Option(t.animalSame(m.name), m.id)));
}
fillWhich();
addEventListener('my-appeals', fillWhich);
$('a-which').onchange = async () => {
  const id = $('a-which').value;
  if (!id) return;
  const a = (await (await fetch(`api/appeal/${id}`)).json()).appeal;
  if (a) { $('a-name').value = a.name; $('a-kind').value = a.kind; status(); }
};
$('currency').replaceChildren(...Object.keys(CURRENCIES).map((c) => new Option(c, c)));
$('currency').onchange = () => { setCurrency($('currency').value); for (const x of document.querySelectorAll('#make .cur-sym')) x.textContent = currencyLabel(); status(); };
$('bill-photo').onchange = () => $('bill-photo').files[0] && readFrom($('bill-photo').files[0]);
$('try-bobo').onclick = () => readFrom('examples/bobo-bill.jpg');
$('add-line').onclick = () => { $('bill-lines').append(lineRow()); $('editor').hidden = false; $('bill-lines').lastChild.querySelector('.name').focus(); status(); };
for (const id of ['a-name', 'a-kind', 'bill-total', 'r-name', 'r-town', 'c-name', 'c-town']) $(id).oninput = status;
$('animal-photo').onchange = async () => {
  photoFp = null; $('seen-photo').hidden = true; cutoutUrl = null; cutFn = null; $('cut-options').replaceChildren(); $('cut-dot').hidden = true;
  const f = $('animal-photo').files[0];
  $('cut-area').hidden = !f;
  if (!f) return;
  const url = URL.createObjectURL(f); $('cut-img').src = url; $('cut-img').alt = t.animalPhoto; $('cut-status').textContent = '';
  $('photo-status').textContent = t.checking;
  try {
    const P = await tools(), R = await reuse(), c = await P.toCanvas(f, 900), thumb = c.toDataURL('image/jpeg', 0.6);
    let r = null;
    if (online) {
      const fp = await R.fingerprint(c), s = await post('seen-photo', fp);
      if (s.status === 200) r = { f: fp, seen: s.seen, best: s.best && { ...s.best, g: { where: s.best.where, name: s.best.name, src: null } } };
    }
    r ??= await R.checkPhoto(c);
    photoFp = { f: r.f, thumb };
    $('photo-status').textContent = r.seen ? '' : t.notSeen;
    if (r.seen) showSeen($('seen-photo'), { body: t.seenBody(where(r.best.g.where, r.best.g.name)), mine: thumb, old: r.best.g.src,
      score: t.scores(r.best.e.toFixed(2), R.LIMITS.embed, r.best.h.toFixed(2), R.LIMITS.hash) }, (other) => { if (other) { $('animal-photo').value = ''; photoFp = null; } });
  } catch (e) { console.warn(e); $('photo-status').textContent = t.checkFailed; }
};
function sameAnimal() {
  const id = $('a-which').value, m = (get('my-appeals', []) ?? []).find?.((x) => x.id === id);
  return m ? { appeal: m.id, key: m.key } : null;
}

/** Show a photo with personal details covered; tapping a word covers or uncovers it. */
async function redactor(target, src, words, changed) {
  const R = await import('./redact.js'), hidden = R.autoHide(words);
  const paint = () => { R.draw(src, words, hidden, target); changed?.(hidden.size); };
  target.onclick = (ev) => {
    const r = target.getBoundingClientRect(), i = R.wordAt(words, ((ev.clientX - r.left) / r.width) * src.width, ((ev.clientY - r.top) / r.height) * src.height);
    if (i < 0) return;
    if (hidden.has(i)) hidden.delete(i); else hidden.add(i);
    paint();
  };
  paint();
  return { canvas: () => R.draw(src, words, hidden) };
}
/** First line of text on the bill that looks like a name (the clinic's header), in plain capitals. */
function clinicGuess(words) {
  const top = [...words].sort((a, b) => a.y - b.y).slice(0, 8).map((w) => w.t).join(' ');
  const m = /([A-Za-z][A-Za-z&'. -]{3,58}(clinic|klinik|hospital|vet|veterinar)[a-z]*)/i.exec(top);
  return m ? m[1].trim().toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : '';
}
/** Upload one evidence photo (shrunk) and record it on the appeal. */
async function addEvidence(appeal, key, kind, canvas, readTotal) {
  const M = await import('./media.js');
  const blob = await M.shrinkImage(await new Promise((ok) => canvas.toBlob(ok, 'image/png')));
  const q = new URLSearchParams({ appeal });
  try {
    await ensureHuman();
    const up = await (await fetch(`api/media?${q}`, { method: 'POST', body: blob, headers: { 'content-type': blob.type, 'x-key': key, ...passHeaders() } })).json();
    if (!up.media) return false;
    const r = await post('evidence', { appeal, key, kind, media: [up.media], readTotal: readTotal || undefined });
    return Boolean(r.ok);
  } catch { return false; }
}

// The clinic's paid receipt: read it, compare its total with the bill, cover personal details, add as evidence.
let rcRx = null, rcTotal = null;
function fillReceiptWho() {
  const mine = get('my-appeals', []), list = Array.isArray(mine) ? mine.filter((m) => m?.id && m?.key) : [];
  $('rc-who').replaceChildren(...list.map((m) => new Option(m.name, m.id)));
  $('receipt-form').querySelector('button[type=submit]').disabled = !list.length;
  $('rc-status').textContent = list.length ? '' : t.receiptOnlyMine;
}
$('rc-photo').onchange = async () => {
  rcRx = null; rcTotal = null; $('rc-error').textContent = ''; $('rc-done').textContent = '';
  const f = $('rc-photo').files[0];
  if (!f) return;
  $('rc-status').textContent = t.loading;
  try {
    const P = await tools(), canvas = await P.toCanvas(f), r = await P.readPhoto(canvas, (p) => { $('rc-status').textContent = t.reading(p); });
    rcTotal = r.bill.total ? Math.round(r.bill.total * 100) : null;
    const pick = get('my-appeals', []).find?.((m) => m.id === $('rc-who').value);
    const a = pick && (await (await fetch(`api/appeal/${pick.id}`)).json()).appeal;
    $('rc-status').textContent = !rcTotal ? t.receiptNoTotal : a && rcTotal === a.total ? t.receiptMatch(rm(rcTotal), rm(a.total)) : t.receiptNoMatch(rm(rcTotal), rm(a?.total ?? 0));
    $('rc-status').className = rcTotal && a && rcTotal === a.total ? 'sum-status good' : 'sum-status bad';
    rcRx = await redactor($('rc-canvas'), canvas, r.words); $('rc-redact').hidden = false;
  } catch (e) { console.warn(e); $('rc-status').textContent = t.receiptNoTotal; }
};
$('rc-who').onchange = () => { if ($('rc-photo').files[0]) $('rc-photo').onchange(); };
$('receipt-form').onsubmit = async (e) => {
  e.preventDefault();
  const pick = (get('my-appeals', []) ?? []).find?.((m) => m.id === $('rc-who').value);
  if (!pick || !rcRx) { $('rc-error').textContent = !pick ? t.receiptOnlyMine : $('rc-photo').files[0] ? t.receiptWait : t.receiptNeedPhoto; return; }
  const btn = $('receipt-form').querySelector('button[type=submit]'), rx = rcRx;
  btn.disabled = true; rcRx = null; // one tap adds one receipt
  const ok = await addEvidence(pick.id, pick.key, 'receipt', rx.canvas(), rcTotal);
  btn.disabled = false;
  if (!ok) { rcRx = rx; $('rc-error').textContent = text.media.uploadFailed; return; }
  $('rc-photo').value = ''; $('rc-redact').hidden = true;
  $('rc-done').replaceChildren(t.receiptDone(pick.name) + ' ', Object.assign(document.createElement('a'), { href: `appeal.html?a=${pick.id}`, textContent: t.openAppeal }));
};
fillReceiptWho();

// Tap-to-cut: the rescuer taps the animal, SlimSAM offers three cut-outs, the rescuer picks one.
$('cut-img').onclick = async (ev) => {
  const img = $('cut-img'), r = img.getBoundingClientRect();
  const x = ((ev.clientX - r.left) / r.width) * img.naturalWidth, y = ((ev.clientY - r.top) / r.height) * img.naturalHeight;
  Object.assign($('cut-dot').style, { left: `${((ev.clientX - r.left) / r.width) * 100}%`, top: `${((ev.clientY - r.top) / r.height) * 100}%` }); $('cut-dot').hidden = false;
  try {
    const S = await import('./sam.js');
    if (!cutFn) { $('cut-status').textContent = t.cutLoading; cutFn = await S.prepare(img); }
    $('cut-status').textContent = t.cutWorking;
    const options = (await cut3(S, x, y)).filter((o) => o.canvas);
    const choose = (url, btn) => { cutoutUrl = url; for (const b of $('cut-options').children) b.setAttribute('aria-checked', String(b === btn)); };
    const btns = options.map((o, i) => {
      const url = S.toWebp(o.canvas), b = document.createElement('button');
      b.type = 'button'; b.className = 'cut-option'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', 'false');
      b.append(Object.assign(new Image(), { src: url, alt: t.cutOption(i + 1) }));
      b.onclick = () => choose(url, b);
      return { b, url };
    });
    const none = document.createElement('button');
    none.type = 'button'; none.className = 'cut-option none'; none.setAttribute('role', 'radio'); none.textContent = t.cutNone;
    none.onclick = () => choose(null, none);
    $('cut-options').replaceChildren(...btns.map((x) => x.b), none);
    if (btns[0]) choose(btns[0].url, btns[0].b);
    $('cut-status').textContent = t.cutPick;
  } catch (e) { console.warn(e); $('cut-status').textContent = t.cutFailed; cutoutUrl = null; }
};
async function cut3(S, x, y) {
  const order = (await cutFn([[x, y]])).map((o, i) => ({ ...o, i }));
  return order.sort((a, b) => b.score - a.score); // best guess first
}

$('make').onsubmit = async (e) => {
  e.preventDefault();
  if (status()) return $('publish-why').focus?.();
  const R = await reuse(), final = lines().map((l) => l.sen), total = toSen($('bill-total').value);
  // Check again on the lines the rescuer confirmed: catches a copy even if its photo could not be read and the lines were typed.
  if (!reviewed) {
    const r = await billCheck(final, total, billRead?.thumb ?? '', $('seen-publish'), (other) => { if (!other) { reviewed = true; $('make').requestSubmit(); } });
    if (r.seen) return;
  }
  let photo = null;
  const f = $('animal-photo').files[0];
  if (f) { try { photo = await shrink(f, 640); } catch { /* skip a photo that cannot be read */ } }
  const appeal = { name: $('a-name').value.trim(), kind: $('a-kind').value.trim(), story: $('a-story').value.trim(),
    lines: lines().map(({ name, sen }) => ({ name, sen })), photo, ...(cutoutUrl && { cutout: cutoutUrl }) };
  const took = started ? ((performance.now() - started) / 1000).toFixed(0) : null;
  const done = (href) => {
    $('publish-done').replaceChildren(t.published + ' ' + (took ? t.took(took) + ' ' : ''), Object.assign(document.createElement('a'), { href, textContent: t.openAppeal }));
    $('publish-done').dataset.seconds = took ?? '';
    reviewed = false;
  };
  if (online) {
    const r = await post('appeal', { ...appeal, fingerprint: photoFp && { hash: photoFp.f.hash, emb: photoFp.f.emb },
      clinic: { name: $('c-name').value, town: $('c-town').value, phone: $('c-phone').value }, rescuer: { name: $('r-name').value, town: $('r-town').value }, currency: $('currency').value,
      ...(sameAnimal() && { sameAnimal: sameAnimal() }) });
    if (!r.id) { $('publish-done').textContent = r.error === 'offline' ? text.errors.offline : t.badPublish; return; }
    const mine = get('my-appeals', []);
    set('my-appeals', [...(Array.isArray(mine) ? mine : []), { id: r.id, key: r.key, name: appeal.name }]);
    fillReceiptWho(); dispatchEvent(new Event('my-appeals'));
    // the bill photo, with personal details covered, becomes the first piece of evidence
    if (billRx) {
      $('publish-done').textContent = t.evidenceSaving;
      const ok = await addEvidence(r.id, r.key, 'bill', billRx.canvas(), billRead?.total);
      if (!ok) { done(`appeal.html?a=${r.id}`); $('publish-done').prepend(t.evidenceFailed + ' '); return; }
    }
    done(`appeal.html?a=${r.id}`);
    return;
  }
  if (!set('appeal-mine', appeal) && !set('appeal-mine', { ...appeal, photo: null })) { $('publish-done').textContent = t.noSave; return; }
  for (const k of ['gifts-mine', 'friends-mine', 'updates-mine']) remove(k);
  R.rememberBill(final, total, billRead?.thumb ?? '');
  if (photoFp) R.rememberPhoto(photoFp.f, photoFp.thumb);
  done('appeal.html?a=mine');
};

// Edit demo: change Milo's example bill photo and try to use it again.
const base = new Image(); base.src = 'examples/milo-bill.jpg';
function edited() {
  const crop = $('e-crop').value / 100, turn = ($('e-turn').value * Math.PI) / 180, light = $('e-light').value / 100;
  const sw = base.width * crop, sh = base.height * crop, sx = (base.width - sw) / 2, sy = (base.height - sh) / 2;
  const k = Math.min(1, 900 / Math.max(sw, sh)), w = Math.round(sw * k), h = Math.round(sh * k);
  const c = $('edit-canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = '#5a4e42'; x.fillRect(0, 0, w, h);
  x.save(); x.translate(w / 2, h / 2); x.rotate(turn); if ($('e-mirror').checked) x.scale(-1, 1);
  x.filter = `brightness(${light})`;
  x.drawImage(base, sx, sy, sw, sh, -w / 2, -h / 2, w, h); x.restore();
  $('o-crop').textContent = `${Math.round(crop * 100)}%`; $('o-turn').textContent = `${$('e-turn').value}°`; $('o-light').textContent = `${Math.round(light * 100)}%`;
}
async function squashed() {
  const c = $('edit-canvas');
  if (!$('e-squash').checked) return c;
  const small = document.createElement('canvas'); small.width = Math.round(c.width / 3); small.height = Math.round(c.height / 3);
  small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
  const blob = await new Promise((ok) => small.toBlob(ok, 'image/jpeg', 0.3));
  return createImageBitmap(blob);
}
base.decode().then(edited);
for (const id of ['e-crop', 'e-turn', 'e-light', 'e-mirror', 'e-squash']) $(id).oninput = () => { edited(); $('e-seen').hidden = true; $('e-status').textContent = ''; };
$('e-go').onclick = async () => {
  $('e-status').textContent = t.checkingBill; $('e-seen').hidden = true;
  try {
    const P = await tools(), src = await squashed(), c = src instanceof HTMLCanvasElement ? src : await P.toCanvas(await new Promise((ok) => { const k = document.createElement('canvas'); k.width = src.width; k.height = src.height; k.getContext('2d').drawImage(src, 0, 0); k.toBlob(ok, 'image/jpeg', 0.9); }));
    const r = await P.readPhoto(c), prices = r.lines.map((l) => l.sen), total = Math.round(r.bill.total * 100);
    const seen = await billCheck(prices, total, $('edit-canvas').toDataURL('image/jpeg', 0.7), $('e-seen'), null);
    const b = seen.best;
    $('e-status').textContent = seen.seen ? '' : prices.length < 3 ? t.unreadable : `${t.notSeenBill} ${b ? t.billScore(b.same, b.of, b.total) : ''}`;
    $('e-status').dataset.same = b ? `${b.same}/${b.of}/${b.total}` : '';
  } catch (e) { console.warn(e); $('e-status').textContent = t.checkFailed; }
};
