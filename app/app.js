import { toSen, rm, gap, view, give, replay, replayList, encode, decode, matchFor, setCurrency, currencyLabel, checkout, quote } from './bill.js';
import { text as t, your, yourMany, langButton, listOf } from './text.js';
import { get, set, remove, store, load, news } from './store.js';
import { exampleIds } from './appeals.js';
import { server, get as fetchJson, post } from './remote.js';
import { thread } from './messages.js';
import { mediaEl } from './media.js';
import { reportButton } from './report.js';
import { firstBroken } from './ledger.js';
import './demo.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const notices = [];
// Shared mode: gifts live on the server and every phone sees them. Local mode (no server): gifts stay on this phone.
const online = await server();
let shared = null; // { gifts, news } from the server, when this appeal lives there
let a = null;
const wanted = q.get('a') ?? 'milo';
if (online && !exampleIds.includes(wanted)) {
  const r = await fetchJson(`appeal/${encodeURIComponent(wanted)}`);
  if (r.status === 200) { a = r.appeal; shared = fromServer(r); }
  if (r.status === 410) notices.push(t.removed);
}
if (!a) a = load(online && !exampleIds.includes(wanted) ? 'none' : wanted);
if (!a) { a = load('milo'); if (!notices.length) notices.push(t.unknownAppeal); }
// the API still calls messages "comments" (GLOSSARY: Message)
function fromServer(r) { return { gifts: r.gifts, news: r.news ?? [], messages: r.comments ?? [], evidence: r.evidence ?? [], health: r.health ?? [], otherAppeals: r.otherAppeals ?? [], confirmation: r.confirmation ?? null, created: r.created ?? null, video: Boolean(r.video) }; }
setCurrency(a.currency ?? 'MYR');
const MINE = 'my-gifts'; // ids of gifts made on this phone, with the pet name if any. Never sent anywhere.
const mineIds = () => { const m = get(MINE, {}); return m && typeof m === 'object' ? m : {}; };
const K = { gifts: `gifts-${a.id}`, friends: `friends-${a.id}` };
const memory = { mine: [], friends: [] };
let sheetLine = null, giftId = null, paidAt = -1000, petPhoto = null, cardUrl = null;

// A share link carries friends' gifts (line and amount only). It is checked before use.
if (q.has('s')) {
  const f = decode(a, q.get('s'));
  if (f === null) notices.push(t.badLink);
  else {
    // Your own gifts come back in your own link: don't count them twice as a friend's.
    const mine = [...(get(K.gifts, []) ?? [])];
    const others = f.filter((g) => { const i = mine.findIndex((m) => m?.line === g.line && m?.sen === g.sen); if (i < 0) return true; mine.splice(i, 1); return false; });
    memory.friends = others; set(K.friends, others);
  }
}
let asked = a.lines.some((l) => l.id === q.get('line')) ? q.get('line') : null;

function state() {
  if (shared) {
    const m = mineIds();
    return replayList(a, a.start, shared.gifts.map((g) => ({ ...g, by: g.id in m ? 'you' : 'friend', pet: (typeof m[g.id] === 'string' ? m[g.id] : m[g.id]?.pet) || undefined })));
  }
  const mine = store.saves ? get(K.gifts, []) : memory.mine;
  const friends = store.saves ? get(K.friends, memory.friends) : memory.friends;
  return replay(a, a.start, friends, mine);
}
function save(gifts) {
  memory.mine = gifts.filter((g) => g.by === 'you').map(({ id, line, sen, pet }) => ({ id, line, sen, pet }));
  set(K.gifts, memory.mine);
}
const nameOf = (id) => your(a.name, a.lines.find((l) => l.id === id).name);

function partsText(line, friendNo) {
  const out = [], ex = line.parts.filter((p) => p.by === 'example'), sp = line.parts.filter((p) => p.by === 'sponsor');
  if (ex.length && line.parts.length > ex.length) out.push(t.from.example(rm(ex.reduce((s, p) => s + p.sen, 0))));
  for (const p of line.parts) {
    if (p.by === 'friend') out.push(t.from.friend(rm(p.sen), friendNo.get(p.id)));
    if (p.by === 'you') out.push(p.pet ? t.from.youPet(rm(p.sen), p.pet) : t.from.you(rm(p.sen)));
  }
  if (sp.length) out.push(t.from.sponsor(rm(sp.reduce((s, p) => s + p.sen, 0))));
  return out.length > 1 || (out.length && !ex.length) ? out.join(', ') : '';
}

function lineItem(line, friendNo, struckNow) {
  const li = document.createElement('li');
  const row = document.createElement(line.left ? 'button' : 'div');
  if (line.left) { row.type = 'button'; row.onclick = () => openSheet(line.id); }
  row.className = `row ${line.state}${line.id === asked && line.left ? ' asked' : ''}`;
  const status = line.state === 'paid' ? t.paid : line.state === 'part' ? t.part(rm(line.paid), rm(line.left)) : t.open;
  const parts = partsText(line, friendNo);
  for (const [cls, words] of [['name', line.name], ['price', rm(line.sen)], ['status', status], ['parts', parts]]) {
    if (!words) continue;
    const span = document.createElement('span');
    span.className = cls; span.textContent = words; row.append(span, ' ');
  }
  if (!line.left) {
    row.insertAdjacentHTML('beforeend', '<svg class="strike" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M0 6C18 2 30 8 47 5S82 3 100 6"/></svg>');
    if (struckNow) row.classList.add('now');
  }
  li.append(row);
  return li;
}

function renderNews(gifts) {
  const mineLines = new Set(gifts.filter((g) => g.by === 'you').map((g) => g.line));
  const list = shared ? shared.news : news(a);
  // news on your own lines counts as seen once shown here (the home page marks the rest as new)
  if (shared) { const seen = get('seen-news', []); set('seen-news', [...new Set([...(Array.isArray(seen) ? seen : []), ...list.filter((u) => mineLines.has(u.line)).map((u) => u.id)])].slice(-300)); }
  $('news-title').textContent = t.news(a.name);
  $('news').replaceChildren(...(list.length ? list : [null]).map((u) => {
    const li = document.createElement('li');
    if (!u) { li.className = 'empty'; li.textContent = t.noNews; return li; }
    li.className = `news-item ${u.stage}${mineLines.has(u.line) ? ' yours' : ''}`;
    const head = document.createElement('p'); head.className = 'news-head';
    const st = document.createElement('strong'); st.textContent = t.stages[u.stage];
    const when = document.createElement('span'); when.textContent = u.at ? t.ago((Date.now() - u.at) / 864e5) : t.exampleNews;
    head.append(st, ' ', when);
    const body = document.createElement('p'); body.textContent = u.text;
    const about = document.createElement('p'); about.className = 'about';
    about.textContent = mineLines.has(u.line) ? t.yourLine : u.line ? t.aboutLine(a.lines.find((l) => l.id === u.line).name) : t.aboutWhole;
    li.append(head, body, about);
    if (u.photo || u.media?.length) li.append(mediaEl(u.media, u.photo));
    if (shared && u.at && u.id) li.append(reportButton(a.id, 'news', u.id));
    if (shared) li.append(thread(u.id, talk()));
    return li;
  }));
  $('messages').hidden = !shared;
  if (shared) { $('msg-title').textContent = t.messages.title; $('msg-thread').replaceChildren(thread('', talk())); }
}

const dateOf = (ms) => new Date(ms).toLocaleDateString('en-MY', { day: 'numeric', month: 'long', year: 'numeric' });

/** Who the rescuer and clinic are, so donors can check the bill themselves. */
function renderTrust() {
  const c = a.clinicInfo, r = a.rescuer;
  $('trust').hidden = !c && !r;
  if (!c && !r) return;
  const T = t.trust, rows = [];
  if (r) rows.push([T.rescuer, `${r.name}, ${r.town}`]);
  if (c) rows.push([T.clinic, `${c.name}, ${c.town}`]);
  $('trust-h').textContent = T.title;
  $('trust-list').replaceChildren(...rows.flatMap(([k, v]) => [Object.assign(document.createElement('dt'), { textContent: k }), Object.assign(document.createElement('dd'), { textContent: v })]));
  if (c?.phone) {
    const dd = document.createElement('dd'), call = Object.assign(document.createElement('a'), { href: `tel:${c.phone.replace(/[^0-9+]/g, '')}`, textContent: c.phone });
    dd.append(call);
    $('trust-list').append(Object.assign(document.createElement('dt'), { textContent: T.phone }), dd);
  }
  if (c && !exampleIds.includes(a.id) && !/^x/.test(a.id)) {
    const dd = document.createElement('dd');
    dd.append(Object.assign(document.createElement('a'), { href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${c.name} ${c.town}`)}`, target: '_blank', rel: 'noopener noreferrer', textContent: T.map }));
    $('trust-list').append(document.createElement('dt'), dd);
  }
  const example = Boolean(a.start?.length) || exampleIds.includes(a.id) || /^x/.test(a.id);
  const cf = shared?.confirmation;
  $('trust-confirm').hidden = !cf;
  if (cf) {
    $('trust-confirm').textContent = cf.state === 'yes' ? t.confirm.yes(dateOf(cf.at), cf.name) : cf.state === 'no' ? t.confirm.no : t.confirm.pending;
    $('trust-confirm').className = `small confirm ${cf.state}`;
  }
  $('trust-call').textContent = example ? T.callExample : T.call;
  $('trust-money').textContent = T.money;
}

/** "On this page" chips for the sections that are showing. */
function renderJump() {
  const J = t.jump, links = [['clinic', J.bill], ['trust', J.trust], ['evidence', J.evidence], ['ledger-sec', J.ledger], ['health', J.health], ['news-sec', J.news], ['messages', J.messages]]
    .filter(([id]) => { const el = $(id); return el && !el.closest('[hidden]'); });
  $('jump').replaceChildren(...links.map(([id, label]) => Object.assign(document.createElement('a'), { href: `#${id}`, textContent: label })));
}

/** The money log (ledger.js): shown for appeals that live on the server; checked here, on this phone. */
async function renderLedger() {
  if (!shared) return;
  const L = t.ledger, r = await fetchJson(`ledger?a=${encodeURIComponent(a.id)}`), entries = r.entries ?? [];
  $('ledger-sec').hidden = !entries.length; renderJump();
  if (!entries.length) return;
  $('ledger-h').textContent = L.title; $('ledger-note').textContent = L.note;
  const what = (e) => {
    const d = JSON.parse(e.data);
    if (e.kind === 'gift') return `${d.name}: ${rm(d.sen)}`;
    if (e.kind === 'bill') return `${d.lines.length} lines, ${rm(d.total)}`;
    if (e.kind === 'clinic') return L.clinic[d.answer] ?? d.answer;
    return d.readTotal ? `${d.kind}, ${rm(d.readTotal)}` : d.kind;
  };
  $('ledger-list').replaceChildren(...entries.map((e) => {
    const li = document.createElement('li'), seal = Object.assign(document.createElement('code'), { textContent: e.hash.slice(0, 12) });
    li.append(Object.assign(document.createElement('span'), { className: 'ledger-when', textContent: dateOf(e.at) }), ' ',
      Object.assign(document.createElement('strong'), { textContent: L.kinds[e.kind] ?? e.kind }), ' ', what(e), ' ', seal);
    return li;
  }));
  const show = (bad, text) => { $('ledger-result').textContent = text; $('ledger-result').className = `ledger-result ${bad ? 'bad' : 'good'}`;
    [...$('ledger-list').children].forEach((li, i) => li.classList.toggle('broken', bad && i >= bad.from)); };
  $('ledger-check').textContent = L.check; $('ledger-try').textContent = L.tryIt;
  $('ledger-check').onclick = async () => { $('ledger-result').textContent = L.checking; const i = await firstBroken(entries); show(i >= 0 && { from: i }, i < 0 ? L.ok(entries.length) : L.broken(i + 1)); };
  const g = entries.findIndex((e) => e.kind === 'gift');
  $('ledger-try').hidden = g < 0;
  $('ledger-try').onclick = async () => {
    const copy = entries.map((e) => ({ ...e })), d = JSON.parse(copy[g].data), from = rm(d.sen);
    d.sen += 100; copy[g].data = JSON.stringify(d);
    const i = await firstBroken(copy); show({ from: i }, L.tried(g + 1, from, rm(d.sen)));
  };
}

/** The pet's health card, like the clinic's own pet card: newest first. */
function renderHealth() {
  const H = t.health, list = shared?.health?.length ? shared.health : a.health ?? [];
  $('health').hidden = !list.length && !shared;
  $('hc-title').textContent = H.title(a.name);
  $('hc-note').textContent = !shared && list.length ? H.exampleNote : '';
  $('hc-entries').replaceChildren(...(list.length ? list : [null]).map((h) => {
    const li = document.createElement('li');
    if (!h) { li.textContent = H.none; return li; }
    li.className = `step ${h.kind}`;
    const head = Object.assign(document.createElement('p'), { className: 'news-head' });
    head.append(Object.assign(document.createElement('strong'), { textContent: H.kinds[h.kind] }), ' ', Object.assign(document.createElement('span'), { textContent: dateOf(`${h.date}T12:00:00`) }));
    const said = `${h.what}${h.clinic ? `, ${H.at(h.clinic)}` : ''}.`, kg = h.weight_g ? ` ${H.weight((h.weight_g / 1000).toLocaleString('en-MY', { maximumFractionDigits: 2 }))}.` : '';
    li.append(head, Object.assign(document.createElement('p'), { textContent: said + kg }));
    if (h.media?.length) li.append(mediaEl(h.media, null, H.title(a.name)));
    if (shared?.health?.length && h.id) li.append(reportButton(a.id, 'health', h.id));
    return li;
  }));
  $('hc-print').textContent = H.print;
  $('hc-print').hidden = !list.length;
  const others = shared?.otherAppeals ?? [];
  $('hc-others').hidden = !others.length;
  if (others.length) $('hc-others').replaceChildren(`${H.others(a.name)}: `, ...others.flatMap((id, i) => [i ? ', ' : '', Object.assign(document.createElement('a'), { href: `appeal.html?a=${id}`, textContent: `#${i + 1}` })]));
}

/** What backs this appeal up, in order: published, the bill, the clinic's paid receipt, paid in full. */
function renderEvidence(v) {
  const E = t.evidence, items = [], list = shared?.evidence?.length ? shared.evidence : a.evidence ?? [];
  const img = (src, alt) => Object.assign(document.createElement('img'), { src, alt, loading: 'lazy' });
  const item = (cls, words, extra) => { const li = document.createElement('li'); li.className = cls; li.append(Object.assign(document.createElement('p'), { textContent: words })); if (extra) li.append(...[extra].flat()); items.push(li); };
  if (shared?.created) item('step', E.published(dateOf(shared.created)));
  const reportIt = (e) => (e.src ? [] : [reportButton(a.id, 'evidence', e.id)]);
  for (const e of list.filter((x) => x.kind === 'bill')) item('step', e.src ? E.billExample : E.bill, [img(e.src ?? `api/media/${e.media}`, E.bill), ...reportIt(e)]);
  const receipts = list.filter((x) => x.kind === 'receipt');
  for (const e of receipts) {
    const check = e.read_total == null ? E.noRead : e.read_total === a.total ? E.match(rm(e.read_total)) : E.noMatch(rm(e.read_total), rm(a.total));
    const p = Object.assign(document.createElement('p'), { className: `check ${e.read_total === a.total ? 'good' : 'warn'}`, textContent: `${check} ${E.readNote}` });
    item('step', `${E.receipt} ${dateOf(e.at)}`, [img(`api/media/${e.media}`, E.receipt), p, ...reportIt(e)]);
  }
  if (v.done) item('step done', receipts.length ? E.paid : `${E.paid} ${E.waiting}`);
  $('evidence').hidden = !items.length;
  $('ev-h').textContent = E.title;
  $('ev-list').replaceChildren(...items);
}

/** Who may comment here: a donor with a standing gift made on this phone, or the rescuer holding the appeal's key. */
function talk() {
  const m = mineIds(), mine = shared.gifts.find((g) => m[g.id]?.secret);
  const appeals = get('my-appeals', []), key = (Array.isArray(appeals) ? appeals : []).find((x) => x?.id === a.id)?.key ?? null;
  return { appeal: a.id, lines: a.lines, messages: shared.messages, video: shared.video, key,
    me: mine ? { gift: mine.id, secret: m[mine.id].secret } : null, changed: async () => { const r = await fetchJson(`appeal/${a.id}`); if (r.status === 200) { shared = fromServer(r); render(); } } };
}

function render(struckLines) {
  const struck = new Set([struckLines].flat().filter(Boolean));
  const { gifts } = state(), v = view(a, gifts), ok = gap(a) === 0;
  const paid = v.lines.filter((l) => !l.left);
  let n = 0; const friendNo = new Map(gifts.filter((g) => g.by === 'friend').map((g) => [g.id, ++n]));
  document.title = t.headline(a.name);
  $('headline').textContent = v.done ? t.headlineDone(a.name) : t.headline(a.name);
  $('story').textContent = `${a.story} ${v.done ? t.storyDone : t.linesPaid(paid.length, v.lines.length)}`.trim();
  $('clinic').textContent = a.clinic || t.billHead;
  $('patient').textContent = t.patient(a.name, a.kind);
  $('lines').replaceChildren(...v.lines.map((l) => lineItem(l, friendNo, struck.has(l.id))));
  $('total').textContent = rm(a.total);
  $('left').textContent = rm(v.left);
  document.body.classList.toggle('done', v.done);
  document.body.classList.toggle('struck', struck.size > 0);

  const care = paid.map((l) => l.care).filter(Boolean);
  for (const g of document.querySelectorAll('[data-care]')) {
    g.classList.toggle('on', care.includes(g.dataset.care));
    g.classList.toggle('now', a.lines.some((l) => struck.has(l.id) && l.care === g.dataset.care));
  }
  $('cat').classList.toggle('wrapped', care.includes('bandage'));
  $('cat').classList.toggle('nocut', !a.cut);
  $('cat-label').textContent = [t.cat.base(a.name, a.kind), a.cut && !care.includes('bandage') ? t.cat.cut : '', ...care.map((c) => t.cat[c])].filter(Boolean).join(' ');

  if (a.match) {
    $('match').hidden = false;
    $('pool').textContent = v.pool ? t.match.left(rm(v.pool), rm(a.match.sen)) : t.match.empty;
    $('meter').style.width = `${(100 * v.pool) / a.match.sen}%`;
  }

  if (asked && !v.lines.find((l) => l.id === asked).left) asked = null;
  const target = asked ? v.lines.find((l) => l.id === asked) : v.next;
  $('asked').hidden = !asked || document.body.classList.contains('gave');
  if (asked) $('asked').textContent = t.asked(nameOf(asked));
  const paused = a.status === 'review';
  $('main').hidden = $('or').hidden = v.done || !ok || paused;
  $('paused').hidden = !paused;
  if (target) {
    const m = matchFor(target.finish, target.left, v.pool);
    $('main').textContent = t.finish(rm(target.finish), nameOf(target.id));
    $('main').onclick = () => openSheet(target.id);
    $('or').textContent = (m ? t.withMatch(rm(m), rm(target.finish + m)) + ' ' : '') + t.orTap;
  }

  renderNews(gifts);
  if (shared && !$('report-slot').childElementCount) $('report-slot').append(reportButton(a.id, 'appeal', a.id, t.report.appeal));
  renderTrust();
  renderEvidence(v);
  renderLedger();
  renderHealth();
  renderJump();
  const gave = gifts.some((g) => g.by === 'you');
  const next = a.next && load(a.next);
  $('invite').hidden = !(next && (gave || v.done));
  if (next) {
    $('invite-title').textContent = t.invite(next.name);
    $('invite-story').textContent = next.story;
    $('invite-go').textContent = t.inviteGo(next.name);
    $('invite-go').href = `?a=${next.id}`;
  }
  $('note').textContent = ok ? t.notSaved : t.billWrong;
  $('note').hidden = ok && store.saves;
  return { v, gifts };
}

/** Lines ticked in the sheet, in bill order. */
const ticked = () => [...document.querySelectorAll('#pick input:checked')].map((x) => x.value);

/** Several lines ticked: each is paid in full; show the donor's total and the sponsor's share first (GLOSSARY: Checkout). */
function sheetMatch() {
  const lines = ticked(), multi = lines.length > 1;
  $('amount-box').hidden = multi;
  if (multi) {
    $('sheet-name').textContent = t.pickHeading(a.name); $('sheet-info').textContent = '';
    const q = quote(a, state().gifts, lines);
    $('pay').textContent = q ? t.pay(rm(q.you)) : t.payNone;
    $('sheet-match').textContent = !q ? '' : q.sponsor ? t.checkoutMatch(rm(q.you), rm(q.sponsor), lines.length) : t.checkoutSingle(rm(q.you), lines.length);
    showFee(q?.you);
    return;
  }
  if (lines[0]) { sheetLine = lines[0]; fillOne(); }
  const sen = toSen($('amount').value), { gifts } = state(), v = view(a, gifts), line = v.lines.find((l) => l.id === sheetLine);
  $('pay').textContent = sen ? t.pay(rm(sen)) : t.payNone;
  const m = sen && sen <= line.left ? matchFor(sen, line.left, v.pool) : 0;
  $('sheet-match').textContent = !sen || sen > line.left ? '' : m ? t.doubled(rm(sen), rm(sen + m)) : t.single(rm(sen));
  showFee(sen && sen <= line.left ? sen : 0);
}
/** What a real payment would cost on top (one FPX fee per payment, ringgit appeals only: the one rate we have a source for). */
const FPX_FEE = 125;
function showFee(sen) { $('sheet-fee').textContent = sen && currencyLabel() === 'RM' ? t.fee(rm(sen), rm(FPX_FEE), rm(sen + FPX_FEE)) : ''; }
function openSheet(id) {
  if (a.status === 'review') return; // gifts paused while a person reviews reports
  if (performance.now() - paidAt < 700) return; // second half of a double tap on Pay
  const { gifts } = state(), v = view(a, gifts), line = v.lines.find((l) => l.id === id);
  if (!line.left) return render();
  sheetLine = id;
  giftId = `g-${Date.now()}-${Math.random().toString(36).slice(2)}`; // one id per open sheet, so a repeated tap counts once
  // the open lines, as ticks; the tapped line starts ticked
  const open = v.lines.filter((l) => l.left);
  $('pick-list').replaceChildren(...open.map((l) => {
    const lab = document.createElement('label'), box = Object.assign(document.createElement('input'), { type: 'checkbox', value: l.id, checked: l.id === id });
    box.onchange = () => { showError(''); sheetMatch(); };
    lab.append(box, ' ', Object.assign(document.createElement('span'), { textContent: l.name }), Object.assign(document.createElement('span'), { className: 'pick-left', textContent: rm(l.left) }));
    return lab;
  }));
  $('pick').hidden = open.length < 2;
  fillOne();
  showError('');
  sheetMatch();
  $('sheet').showModal();
  $('pay').focus(); // not the input: that would open the phone keyboard over the sheet
}
/** The single-line part of the sheet: title, what is left, the suggested amount. */
function fillOne() {
  const line = view(a, state().gifts).lines.find((l) => l.id === sheetLine), name = nameOf(sheetLine);
  $('sheet-name').textContent = name[0].toUpperCase() + name.slice(1);
  $('sheet-info').textContent = [line.paid ? t.sheetPart(rm(line.paid), rm(line.left)) : t.sheetOpen(rm(line.left)),
    line.finish < line.left ? t.sheetFinish(rm(line.finish)) : ''].join(' ');
  $('amount').value = rm(line.finish).replace(/^\D+/, '').replace(/,/g, '');
}
function showError(words) {
  $('error').textContent = words;
  $('amount').toggleAttribute('aria-invalid', Boolean(words));
}

async function pay() {
  if (ticked().length > 1) return payMany(ticked());
  const sen = toSen($('amount').value);
  if (!sen) { showError(t.errors.amount); return $('amount').focus(); }
  const before = state().gifts; // read again: another tab may have paid since the sheet opened
  const pet = $('pet-name').value.trim();
  let r = give(a, before, { id: giftId, line: sheetLine, sen, by: 'you', pet });
  if (!r.error && online) r = await sendGift(sen, pet);
  if (r.error === 'repeat') return;
  if (r.error) {
    const words = t.errors[r.error] ?? (r.error === 'bill-wrong' ? t.billWrong : t.errors.server);
    render();
    const left = view(a, state().gifts).lines.find((l) => l.id === sheetLine).left;
    return showError(typeof words === 'function' ? words(rm(left)) : words);
  }
  if (!shared) save(r.gifts);
  paidAt = performance.now();
  $('sheet').close();
  const v0 = view(a, r.gifts), line = v0.lines.find((l) => l.id === sheetLine), name = nameOf(sheetLine);
  asked = null;
  document.body.classList.add('gave');
  const { v, gifts } = render(line.left ? null : line.id);
  const said = line.left
    ? (r.match ? t.helpedMatch(rm(sen), rm(r.match), name, rm(line.left)) : t.helped(rm(sen), name, rm(line.left)))
    : (r.match ? t.finishedMatch(rm(sen), rm(r.match), name) : t.finished(name));
  const words = [said, v.done ? t.allDone(a.name) : t.toGo(rm(v.left)), `${t.pretend}. ${t.newsSoon}`];
  $('result').replaceChildren(...words.map((w) => Object.assign(document.createElement('p'), { textContent: w })));
  share(line, gifts, v, sen);
  $('after').hidden = false; $('done').hidden = false;
  $('result').focus({ preventScroll: true });
  $('cat').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  if (pet) card(pet, line);
}

// A clear finish after paying: the summary folds into one line and the page is done for today.
$('done').onclick = () => {
  $('done').hidden = $('after').hidden = true;
  $('result').replaceChildren(Object.assign(document.createElement('p'), { className: 'done-note', textContent: t.doneNote }));
  $('result').focus({ preventScroll: true });
};

/** Shared mode: send one gift (starting a practice appeal first if this is an example). */
/** A donor's first gift on an example appeal starts their Practice appeal (GLOSSARY); the API calls it a "copy". */
async function startPractice() {
  if (shared) return null;
  const c = await post('copy', { from: a.id });
  if (!c.id) return c.error ?? 'offline';
  a = { ...a, id: c.id }; shared = { gifts: [], news: [], messages: [], video: Boolean(c.video) };
  history.replaceState(null, '', `?a=${c.id}`);
  return null;
}
async function sendGift(sen, pet) {
  const failed = await startPractice();
  if (failed) return { error: failed };
  const secret = [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(16).padStart(2, '0')).join(''); // lets this phone comment later
  const r = await post('gift', { appeal: a.id, id: giftId, line: sheetLine, sen, secret });
  if (Array.isArray(r.gifts)) shared.gifts = r.gifts;
  if (!r.ok) return { error: r.error ?? 'offline' };
  set(MINE, { ...mineIds(), [giftId]: { pet, secret, a: a.id, line: sheetLine } });
  const gifts = state().gifts;
  return { gifts, error: null, match: gifts.find((g) => g.id === `${giftId}:match`)?.sen ?? 0 };
}

/** Pay several lines in one tap: one gift per line, all or nothing. */
async function payMany(lines) {
  const before = state().gifts, q = quote(a, before, lines), pet = $('pet-name').value.trim();
  if (!q) { render(); return showError(t.errors.checkoutChanged); }
  const items = q.parts.map((p, i) => ({ id: `${giftId}-${i}`, line: p.line, sen: p.sen, by: 'you', pet }));
  let r = checkout(a, before, items);
  if (!r.error && online) r = await sendCheckout(items, pet);
  if (r.error === 'repeat') return;
  if (r.error) {
    render();
    return showError(r.line ? t.errors.lineTaken(nameOf(r.line)) : t.errors[r.error] ?? t.errors.server);
  }
  if (!shared) save(r.gifts);
  paidAt = performance.now();
  $('sheet').close();
  asked = null;
  document.body.classList.add('gave');
  const { v, gifts } = render(lines), did = yourMany(a.name, lines.map((id) => a.lines.find((l) => l.id === id).name));
  const said = r.match ? t.finishedManyMatch(rm(q.you), rm(r.match), did) : t.finishedMany(did);
  $('result').replaceChildren(...[said, v.done ? t.allDone(a.name) : t.toGo(rm(v.left)), `${t.pretend}. ${t.newsSoon}`].map((w) => Object.assign(document.createElement('p'), { textContent: w })));
  share(v.lines.find((l) => l.id === lines.at(-1)), gifts, v, q.you, did);
  $('after').hidden = false; $('done').hidden = false;
  $('result').focus({ preventScroll: true });
  (a.cutout ? $('cutout') : $('cat')).scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  if (pet) card(pet, v.lines.find((l) => l.id === lines[0]));
}
async function sendCheckout(items, pet) {
  const failed = await startPractice();
  if (failed) return { error: failed };
  const secret = [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const r = await post('checkout', { appeal: a.id, items: items.map(({ id, line, sen }) => ({ id, line, sen })), secret });
  if (Array.isArray(r.gifts)) shared.gifts = r.gifts;
  if (!r.ok) return { error: r.error ?? 'offline', line: r.line };
  set(MINE, { ...mineIds(), ...Object.fromEntries(items.map((x) => [x.id, { pet, secret, a: a.id, line: x.line }])) });
  const gifts = state().gifts;
  return { gifts, error: null, match: items.reduce((s, x) => s + (gifts.find((g) => g.id === `${x.id}:match`)?.sen ?? 0), 0) };
}

/** Shared mode: fetch friends' gifts and news again (real activity only, no made-up updates). */
async function refresh() {
  // Don't redraw under someone who is writing a comment.
  if (!shared || document.hidden || $('sheet').open || document.querySelector('.comment-form')) return;
  const r = await fetchJson(`appeal/${a.id}`);
  if (r.status === 200) { shared = fromServer(r); render(); }
}

/** WhatsApp message and link: the same appeal, with the line to help on selected. */
function share(line, gifts, v, sen, names) {
  const ask = line.left ? line : v.next, did = names ?? nameOf(line.id);
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('a', a.id);
  if (ask) url.searchParams.set('line', ask.id);
  const s = encode(gifts); if (s && !shared) url.searchParams.set('s', s); // shared mode: the server has the gifts
  const msg = line.left ? t.sharePart(rm(sen), nameOf(line.id), rm(line.left))
    : ask ? t.shareFinished(did, nameOf(ask.id), rm(ask.left)) : t.allDone(a.name);
  $('wa').href = `https://wa.me/?text=${encodeURIComponent(`${msg} ${t.shareDemo}\n${url}`)}`;
  $('copy').textContent = t.copyLink;
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText(url.href); $('copy').textContent = t.copied; } catch { prompt(t.copyLink, url.href); } };
}

async function card(pet, line) {
  const { makeCard } = await import('./card.js');
  const blob = await makeCard({ pet, photo: petPhoto, name: a.name, line: line.name, sen: line.sen, svg: $('cat'), cutout: a.cutout ? $('cutout').src : null });
  if (!blob) return;
  if (cardUrl) URL.revokeObjectURL(cardUrl);
  cardUrl = URL.createObjectURL(blob);
  $('card').src = cardUrl;
  $('card').alt = t.cardAlt(pet, a.name, line.name);
  $('card-save').href = cardUrl;
  const file = new File([blob], 'pet-card.png', { type: 'image/png' });
  $('card-share').hidden = !navigator.canShare?.({ files: [file] });
  $('card-share').onclick = () => navigator.share({ files: [file], text: t.card(pet, a.name) }).catch(() => {});
  $('card-box').hidden = false;
}

for (const el of document.querySelectorAll('[data-t]')) el.textContent = t[el.dataset.t];
document.body.classList.add(`fur-${a.fur}`);
$('paused').textContent = t.underReview;
$('amount-label').textContent = t.amountIn(currencyLabel());
$('cur-sym').textContent = currencyLabel();
$('hc-print').onclick = () => { document.body.classList.add('print-health'); print(); document.body.classList.remove('print-health'); };
if (a.cutout) {
  // a real photo of the animal, cut out, lying on the bill; care shows as small stickers beside it
  $('cutout').src = a.cutout.startsWith('data:') || a.cutout.startsWith('examples/') ? a.cutout : '';
  $('cutout').alt = t.cat.photo(a.name, a.kind); $('cutout').hidden = false; $('stickers').hidden = false;
  $('cat').setAttribute('hidden', ''); document.body.classList.add('has-cutout');
} else if (!a.photo && !/\bcat\b/i.test(a.kind)) $('cat').setAttribute('hidden', ''); // the drawing is a cat; show no picture rather than the wrong animal
if (a.credit) $('credit').textContent = a.credit;
if (a.photo && !a.cutout) { $('photo').src = a.photo; $('photo').alt = t.cat.base(a.name, a.kind).replace('Drawing', 'Photo'); $('photo').hidden = false; $('cat').setAttribute('hidden', ''); }
if (a.match) { $('sponsor').textContent = t.match.who; $('sponsor-label').textContent = t.match.label; $('sponsor-how').textContent = t.match.how; }
$('amount').oninput = () => { showError(''); sheetMatch(); };
$('pet-photo').onchange = async () => { petPhoto = null; const f = $('pet-photo').files[0]; try { if (f) petPhoto = await createImageBitmap(f); } catch { $('pet-photo').value = ''; } };
$('form').onsubmit = (e) => { e.preventDefault(); pay(); };
$('pick-all').onclick = () => { for (const x of document.querySelectorAll('#pick input')) x.checked = true; showError(''); sheetMatch(); };
$('close').onclick = () => $('sheet').close();
$('sheet').onclick = (e) => { if (e.target === $('sheet')) $('sheet').close(); };
$('reset').onclick = () => {
  if (shared || online) { location.href = `?a=${exampleIds.find((x) => a.id === x || a.id.startsWith(`x${x}-`)) ?? 'milo'}`; return; }
  for (const k of Object.values(K)) remove(k);
  memory.mine = []; memory.friends = [];
  history.replaceState(null, '', `?a=${a.id}`);
  location.reload();
};
addEventListener('storage', () => render());
addEventListener('focus', refresh);
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 30000);
$('mode').textContent = online ? t.sharedMode : t.localMode;
// the "made up" note is for examples; demo animals and real appeals get their own
if (a.demo) { document.querySelector('[data-t="about"]').textContent = t.demoMode.aboutAnimal; $('mode').textContent = ''; }
else if (!exampleIds.includes(a.id) && !a.id.startsWith('x')) { document.querySelector('[data-t="about"]').textContent = t.aboutReal; $('mode').textContent = ''; }
const { dropped } = state();
if (dropped) notices.push(t.dropped(dropped));
$('notice').textContent = notices.join(' ');
$('notice').hidden = !notices.length;
render();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {}); // offline use
langButton();
