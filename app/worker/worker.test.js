// Server tests: the real Worker code against an in-memory SQLite stand-in for Cloudflare D1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { api } from './index.js';

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => { db.exec('BEGIN'); try { for (const s of list) await s.run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
function fakeR2() {
  const m = new Map();
  return {
    put: async (k, data, o) => { m.set(k, { data: new Uint8Array(data), type: o?.httpMetadata?.contentType }); },
    delete: async (keys) => { for (const k of [keys].flat()) m.delete(k); },
    head: async (k) => (m.has(k) ? { size: m.get(k).data.length, httpMetadata: { contentType: m.get(k).type } } : null),
    get: async (k, o) => { const x = m.get(k); if (!x) return null; const r = o?.range; return { body: r ? x.data.slice(r.offset, r.offset + r.length) : x.data }; },
  };
}
const env = (media = true) => ({ DB: fakeD1(), ...(media && { MEDIA: fakeR2() }) });
const call = async (e, path, body, ip = '1.1.1.1') => {
  const r = await api(new Request(`http://x/api/${path}`, body === undefined ? {} : { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'CF-Connecting-IP': ip } }), e);
  return { status: r.status, ...(await r.json()) };
};
const upload = async (e, appeal, bytes, { type = 'video/mp4', gift, secret, key } = {}) => {
  const q = new URLSearchParams({ appeal, ...(gift && { gift }) });
  const r = await api(new Request(`http://x/api/media?${q}`, { method: 'POST', body: bytes, headers: { 'content-type': type, ...(secret && { 'x-secret': secret }), ...(key && { 'x-key': key }) } }), e);
  return { status: r.status, ...(await r.json()) };
};
const SECRET = 'a-long-donor-secret-0001';
const sha256 = async (x) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const WHO = { clinic: { name: 'Example Vet', town: 'Petaling Jaya', phone: '03-1234 5678' }, rescuer: { name: 'Aina', town: 'Petaling Jaya' } };
const leftOf = async (e, id, line) => {
  const { appeal, gifts } = await call(e, `appeal/${id}`);
  const { view, replayList } = await import('../bill.js');
  return view(appeal, replayList(appeal, appeal.start, gifts).gifts).lines.find((l) => l.id === line).left;
};

test('example appeals are read-only; gifts go to a copy, and every phone sees them', async () => {
  const e = env();
  assert.equal((await call(e, 'gift', { appeal: 'milo', id: 'gift-0001', line: 'bandage', sen: 750 })).error, 'copy-first');
  const { id, video } = await call(e, 'copy', { from: 'milo' });
  assert.equal(video, true); // the page needs this to offer video uploads right after the first gift
  const r = await call(e, 'gift', { appeal: id, id: 'gift-0001', line: 'bandage', sen: 750 });
  assert.equal(r.ok, true);
  assert.equal(await leftOf(e, id, 'bandage'), 0); // RM7.50 plus the RM7.50 match finishes RM15
});

test('overpayment and a repeated tap are refused', async () => {
  const e = env(), { id } = await call(e, 'copy', { from: 'milo' });
  assert.equal((await call(e, 'gift', { appeal: id, id: 'gift-0001', line: 'bandage', sen: 1501 })).error, 'too-much');
  await call(e, 'gift', { appeal: id, id: 'gift-0002', line: 'medicine', sen: 500 });
  assert.equal((await call(e, 'gift', { appeal: id, id: 'gift-0002', line: 'medicine', sen: 500 })).error, 'repeat');
  assert.equal(await leftOf(e, id, 'medicine'), 3500);
});

test('two people finishing one line at the same moment: one is kept, the other is told', async () => {
  const e = env(), { id } = await call(e, 'copy', { from: 'comel' });
  const [a, b] = await Promise.all([
    call(e, 'gift', { appeal: id, id: 'phone-a-1', line: 'fleas', sen: 2500 }, '2.2.2.2'),
    call(e, 'gift', { appeal: id, id: 'phone-b-1', line: 'fleas', sen: 2500 }, '3.3.3.3')]);
  assert.deepEqual([a.ok, b.ok].filter(Boolean).length, 1);
  assert.match(String(a.error ?? b.error), /line-done|too-much/);
  assert.equal(await leftOf(e, id, 'fleas'), 0);
  const { gifts } = await call(e, `appeal/${id}`);
  assert.equal(gifts.length, 1);
});

test('a rescuer appeal must add up; only its key can post news', async () => {
  const e = env();
  assert.equal((await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [] })).error, 'bad-appeal');
  assert.equal((await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: -5 }] })).error, 'bad-appeal');
  const { id, key } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'black and white cat', lines: [{ name: 'X-ray', sen: 18000 }, { name: 'Drip', sen: 12000 }] });
  assert.equal((await call(e, 'news', { appeal: id, key: 'wrong', stage: 'treated', line: 'l1', text: 'Done' })).error, 'not-yours');
  assert.equal((await call(e, 'news', { appeal: id, key, stage: 'party', line: 'l1', text: 'Done' })).error, 'bad-news');
  assert.equal((await call(e, 'news', { appeal: id, key, stage: 'treated', line: 'l1', text: 'X-ray done.' })).ok, true);
  const got = await call(e, `appeal/${id}`);
  assert.equal(got.appeal.name, 'Bobo');
  assert.equal(got.news[0].text, 'X-ray done.');
  assert.equal(JSON.stringify(got).includes(key), false);
});

test('seen-before: a published bill is found again by its prices and total', async () => {
  const e = env();
  const milo = await call(e, 'seen-bill', { prices: [5000, 8500, 18000, 3500, 4500, 6000], total: 45500 });
  assert.equal(milo.seen, true); assert.equal(milo.best.where, 'milo');
  await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [6000, 9500, 18000, 12000, 3850].map((sen, i) => ({ name: `Item ${i}`, sen })) });
  assert.equal((await call(e, 'seen-bill', { prices: [6000, 9500, 18000, 12000, 3850], total: 49350 })).best.name, 'Bobo');
  assert.equal((await call(e, 'seen-bill', { prices: [100, 200, 300], total: 600 })).seen, false);
});

test('bad input, unknown appeals, big bodies and too many requests', async () => {
  const e = env();
  assert.equal((await call(e, 'appeal/zzz')).status, 404);
  assert.equal((await call(e, 'appeal/<script>')).status, 404);
  assert.equal((await call(e, 'gift', '{nope')).status, 400);
  assert.equal((await call(e, 'gift', 'x'.repeat(400_001))).status, 413);
  let last;
  for (let i = 0; i < 31; i++) last = await call(e, 'copy', { from: 'milo' }, '9.9.9.9');
  assert.equal(last.status, 429);
  assert.equal((await call(e, 'copy', { from: 'milo' }, '8.8.8.8')).status, 200);
});

test('only donors whose gift stands (and the rescuer) can comment; each removes only what they may', async () => {
  const e = env(), { id: appeal, key } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }, { name: 'Drip', sen: 12000 }] });
  assert.equal((await call(e, 'comment', { appeal, parent: '', text: 'Get well!' })).error, 'pay-first');
  await call(e, 'gift', { appeal, id: 'gift-0001', line: 'l1', sen: 5000, secret: SECRET });
  assert.equal((await call(e, 'comment', { appeal, parent: '', text: 'Hi', gift: 'gift-0001', secret: 'wrong-secret-xxxxxxxx' })).error, 'pay-first');
  const refused = await call(e, 'gift', { appeal, id: 'gift-0002', line: 'l1', sen: 999999, secret: 'second-secret-000000001' });
  assert.equal(refused.error, 'too-much');
  assert.equal((await call(e, 'comment', { appeal, parent: '', text: 'Hi', gift: 'gift-0002', secret: 'second-secret-000000001' })).error, 'pay-first');
  const mine = await call(e, 'comment', { appeal, parent: '', text: 'Get well, Bobo!', name: 'Aina', gift: 'gift-0001', secret: SECRET });
  assert.equal(mine.author, 'donor'); assert.equal(mine.line, 'l1');
  assert.equal((await call(e, 'comment', { appeal, parent: 'u-nope', text: 'x', gift: 'gift-0001', secret: SECRET })).error, 'bad-comment');
  const reply = await call(e, 'comment', { appeal, parent: '', text: 'Thank you!', key });
  assert.equal(reply.author, 'rescuer');
  await call(e, 'gift', { appeal, id: 'gift-0003', line: 'l2', sen: 100, secret: 'other-donor-secret-0003' });
  assert.equal((await call(e, 'comment-remove', { appeal, id: mine.id, gift: 'gift-0003', secret: 'other-donor-secret-0003' })).error, 'not-yours');
  assert.equal((await call(e, 'comment-remove', { appeal, id: mine.id, gift: 'gift-0001', secret: SECRET })).ok, true);
  assert.equal((await call(e, 'comment-remove', { appeal, id: reply.id, key })).ok, true);
  const got = await call(e, `appeal/${appeal}`);
  assert.equal(got.comments.length, 0);
  assert.equal(JSON.stringify(got).includes(SECRET), false);
});

test('comments work on an example copy, including on its example news', async () => {
  const e = env(), { id } = await call(e, 'copy', { from: 'milo' });
  await call(e, 'gift', { appeal: id, id: 'gift-0001', line: 'bandage', sen: 750, secret: SECRET });
  const c = await call(e, 'comment', { appeal: id, parent: 'example-u1', text: 'So brave!', gift: 'gift-0001', secret: SECRET });
  assert.equal(c.ok, true);
  assert.equal((await call(e, `appeal/${id}`)).comments[0].parent, 'example-u1');
  assert.equal((await call(e, 'comment', { appeal: 'milo', parent: '', text: 'x', gift: 'gift-0001', secret: SECRET })).status, 404);
});

test('videos: only payers or the rescuer upload; type and size checked; phones can seek; never cross appeals', async () => {
  const e = env(), { id: appeal, key } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }] });
  const bytes = new Uint8Array(1000).map((_, i) => i % 256);
  assert.equal((await upload(e, appeal, bytes)).status, 403);
  assert.equal((await upload(e, appeal, bytes, { key, type: 'text/html' })).status, 415);
  assert.equal((await upload(e, appeal, new Uint8Array(3_000_001), { key })).status, 413);
  assert.equal((await upload(e, appeal, new Uint8Array(600_001), { key, type: 'image/webp' })).status, 413);
  const v = await upload(e, appeal, bytes, { key, type: 'video/webm' });
  assert.equal(v.ok, true);
  const full = await api(new Request(`http://x/api/media/${v.media}`), e);
  assert.equal(full.status, 200); assert.equal(full.headers.get('content-type'), 'video/webm');
  const part = await api(new Request(`http://x/api/media/${v.media}`, { headers: { range: 'bytes=10-19' } }), e);
  assert.equal(part.status, 206); assert.equal(part.headers.get('content-range'), 'bytes 10-19/1000');
  assert.deepEqual([...new Uint8Array(await part.arrayBuffer())], [...bytes.slice(10, 20)]);
  assert.equal((await call(e, 'news', { appeal, key, stage: 'treated', line: 'l1', text: 'Video of the X-ray day', media: v.media })).ok, true);
  const other = await call(e, 'appeal', { ...WHO, name: 'Tom', kind: 'cat', lines: [{ name: 'Check', sen: 5000 }] });
  assert.equal((await call(e, 'news', { appeal: other.id, key: other.key, stage: 'treated', line: '', text: 'x', media: v.media })).error, 'bad-news');
  await call(e, 'gift', { appeal, id: 'gift-0001', line: 'l1', sen: 1000, secret: SECRET });
  assert.equal((await upload(e, appeal, bytes, { gift: 'gift-0001', secret: SECRET, type: 'video/webm' })).ok, true);
  assert.equal((await upload(env(false), appeal, bytes, { key })).status, 501);
});

test('the home page list shows published appeals with what is left, and their photos; example copies stay private', async () => {
  const e = env();
  const photo = 'data:image/jpeg;base64,' + btoa(String.fromCharCode(255, 216, 255, 217));
  const { id } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', story: 'Found near a market.', photo, lines: [{ name: 'X-ray', sen: 18000 }, { name: 'Drip', sen: 12000 }] });
  await call(e, 'gift', { appeal: id, id: 'gift-0001', line: 'l1', sen: 18000 });
  await call(e, 'copy', { from: 'milo' });
  const { appeals } = await call(e, 'appeals');
  assert.equal(appeals.length, 1);
  assert.deepEqual([appeals[0].name, appeals[0].left, appeals[0].total, appeals[0].photo], ['Bobo', 12000, 30000, true]);
  const img = await api(new Request(`http://x/api/photo/${id}`), e);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  assert.equal((await img.arrayBuffer()).byteLength, 4);
});

test('each post takes at most 1 video and 5 photos, all uploaded to that appeal', async () => {
  const e = env(), { id: appeal, key } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }] });
  const up = async (type) => (await upload(e, appeal, new Uint8Array(100), { key, type })).media;
  const pics = []; for (let i = 0; i < 6; i++) pics.push(await up('image/webp'));
  const vids = [await up('video/webm'), await up('video/mp4')];
  const post = (media) => call(e, 'news', { appeal, key, stage: 'treated', line: '', text: 'Update', media });
  assert.equal((await post([...pics.slice(0, 5), vids[0]])).ok, true);
  assert.equal((await post(pics)).error, 'bad-news'); // 6 photos
  assert.equal((await post([pics[0], ...vids])).error, 'bad-news'); // 2 videos
  assert.equal((await post([pics[0], pics[0]])).error, 'bad-news'); // the same photo twice
  const got = await call(e, `appeal/${appeal}`);
  assert.deepEqual(got.news[0].media.map((m) => m.type), ['image/webp', 'image/webp', 'image/webp', 'image/webp', 'image/webp', 'video/webm']);
});

test('a published appeal needs clinic and rescuer details; only its rescuer adds evidence', async () => {
  const e = env();
  assert.equal((await call(e, 'appeal', { name: 'Tom', kind: 'cat', lines: [{ name: 'X', sen: 100 }] })).error, 'bad-appeal');
  assert.equal((await call(e, 'appeal', { ...WHO, clinic: { name: 'Vet' }, name: 'Tom', kind: 'cat', lines: [{ name: 'X', sen: 100 }] })).error, 'bad-appeal');
  const { id: appeal, key } = await call(e, 'appeal', { ...WHO, clinic: { ...WHO.clinic, phone: 'call me <b>' }, name: 'Tom', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }] });
  const got = await call(e, `appeal/${appeal}`);
  assert.deepEqual(got.appeal.clinicInfo, { name: 'Example Vet', town: 'Petaling Jaya', phone: '' });
  assert.deepEqual(got.appeal.rescuer, { name: 'Aina', town: 'Petaling Jaya' });
  const pic = (await upload(e, appeal, new Uint8Array(100), { key, type: 'image/webp' })).media;
  const vid = (await upload(e, appeal, new Uint8Array(100), { key, type: 'video/webm' })).media;
  assert.equal((await call(e, 'evidence', { appeal, key: 'wrong', kind: 'bill', media: [pic] })).error, 'not-yours');
  assert.equal((await call(e, 'evidence', { appeal, key, kind: 'selfie', media: [pic] })).error, 'bad-evidence');
  assert.equal((await call(e, 'evidence', { appeal, key, kind: 'receipt', media: [vid] })).error, 'bad-evidence');
  assert.equal((await call(e, 'evidence', { appeal, key, kind: 'receipt', media: [pic], readTotal: 18000 })).ok, true);
  const ev = (await call(e, `appeal/${appeal}`)).evidence;
  assert.deepEqual([ev[0].kind, ev[0].read_total], ['receipt', 18000]);
});

test('three reports from different people put an appeal under review: gifts pause, it leaves the home list; an admin decides', async () => {
  const e = { ...env(), ADMIN_KEY_HASH: await sha256('admin-key-123') };
  const { id: appeal } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }] });
  const report = (ip) => call(e, 'report', { appeal, type: 'appeal', id: appeal, reason: 'fake' }, ip);
  assert.equal((await call(e, 'report', { appeal, type: 'appeal', id: appeal, reason: 'because' })).error, 'bad-report');
  await report('1.1.1.1'); await report('1.1.1.1'); await report('2.2.2.2'); // the same person twice counts once
  assert.equal((await call(e, `appeal/${appeal}`)).appeal.status, 'ok');
  await report('3.3.3.3');
  assert.equal((await call(e, `appeal/${appeal}`)).appeal.status, 'review');
  assert.equal((await call(e, 'gift', { appeal, id: 'gift-0001', line: 'l1', sen: 100 })).error, 'under-review');
  assert.equal((await call(e, 'appeals')).appeals.length, 0);
  const admin = (path, body, key = 'admin-key-123') => api(new Request(`http://x/api/${path}`, body ? { method: 'POST', body: JSON.stringify(body), headers: { 'x-admin': key } } : { headers: { 'x-admin': key } }), e).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  assert.equal((await admin('reports', null, 'wrong')).status, 403);
  const open = await admin('reports');
  assert.deepEqual([open.reports.length, open.reports[0].reasons.fake, open.reports[0].appealName], [1, 3, 'Bobo']);
  assert.equal((await admin('review', { type: 'appeal', id: appeal, appeal, action: 'dismiss' })).ok, true);
  assert.equal((await call(e, `appeal/${appeal}`)).appeal.status, 'ok');
  assert.equal((await admin('reports')).reports.length, 0);
  await admin('review', { type: 'appeal', id: appeal, appeal, action: 'remove' });
  assert.equal((await call(e, `appeal/${appeal}`)).status, 410);
});

test('a reported message is hidden after three reports and can be restored or removed', async () => {
  const e = { ...env(), ADMIN_KEY_HASH: await sha256('k') };
  const { id: appeal, key } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }] });
  const c = await call(e, 'comment', { appeal, parent: '', text: 'Spam spam', key });
  for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3']) await call(e, 'report', { appeal, type: 'comment', id: c.id, reason: 'spam' }, ip);
  assert.equal((await call(e, `appeal/${appeal}`)).comments.length, 0);
  await api(new Request('http://x/api/review', { method: 'POST', body: JSON.stringify({ type: 'comment', id: c.id, appeal, action: 'dismiss' }), headers: { 'x-admin': 'k' } }), e);
  assert.equal((await call(e, `appeal/${appeal}`)).comments.length, 1);
});

test('with the bot check on, writes need a pass from a solved Turnstile; forged or expired passes fail', async () => {
  const e = { ...env(), TURNSTILE_SECRET: 'test-secret', TURNSTILE_SITEKEY: 'site-123' };
  const real = globalThis.fetch;
  globalThis.fetch = async (url, o) => new Response(JSON.stringify({ success: url.includes('siteverify') && o.body.get('response') === 'good-token' }));
  try {
    assert.equal((await call(e, 'config')).sitekey, 'site-123');
    assert.equal((await call(e, 'copy', { from: 'milo' })).error, 'human-check');
    assert.equal((await call(e, 'human', { token: 'bad-token' })).error, 'human-check');
    const { pass } = await call(e, 'human', { token: 'good-token' });
    const withPass = (p, body, ps = pass) => api(new Request(`http://x/api/${p}`, { method: 'POST', body: JSON.stringify(body), headers: { 'x-pass': ps } }), e).then((r) => r.json());
    assert.ok((await withPass('copy', { from: 'milo' })).id);
    const [exp] = pass.split('.');
    assert.equal((await withPass('copy', { from: 'milo' }, `${exp}.forged`)).error, 'human-check');
    assert.equal((await withPass('copy', { from: 'milo' }, `${Date.now() - 1}.${pass.split('.')[1]}`)).error, 'human-check');
  } finally { globalThis.fetch = real; }
});

test('health card: only the rescuer writes; dates, kinds and weights are checked; newest first', async () => {
  const e = env(), { id: appeal, key } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }] });
  const add = (h, k = key) => call(e, 'health', { appeal, key: k, ...h });
  assert.equal((await add({ date: '2026-12-01', kind: 'vaccine', what: 'Tricat' }, 'nope')).error, 'not-yours');
  assert.equal((await add({ date: '2999-01-01', kind: 'vaccine', what: 'Tricat' })).error, 'bad-health');
  assert.equal((await add({ date: '2026-12-01', kind: 'party', what: 'x' })).error, 'bad-health');
  assert.equal((await add({ date: '2026-12-01', kind: 'weight', what: 'Weighed', weightKg: 900 })).error, 'bad-health');
  await add({ date: '2026-11-20', kind: 'visit', what: 'First check: thin, dehydrated', clinic: 'Example Vet', weightKg: 2.4 });
  await add({ date: '2026-12-01', kind: 'vaccine', what: 'Tricat, first dose' });
  const h = (await call(e, `appeal/${appeal}`)).health;
  assert.deepEqual(h.map((x) => [x.date, x.kind, x.weight_g]), [['2026-12-01', 'vaccine', null], ['2026-11-20', 'visit', 2400]]);
});

test('clinic confirmation link: only the link answers, once; "not our bill" pauses the appeal for review', async () => {
  const e = env(), { id: appeal, key } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }] });
  assert.equal((await call(e, `appeal/${appeal}`)).confirmation, null);
  const { token } = await call(e, 'confirm-link', { appeal, key });
  assert.equal((await call(e, `appeal/${appeal}`)).confirmation.state, 'pending');
  assert.equal((await call(e, 'confirm', { appeal, token: 'guess', answer: 'yes' })).error, 'bad-link');
  assert.equal((await call(e, 'confirm', { appeal, token, answer: 'no', name: 'Front desk' })).state, 'no');
  assert.equal((await call(e, 'confirm', { appeal, token, answer: 'yes' })).error, 'already');
  const got = await call(e, `appeal/${appeal}`);
  assert.deepEqual([got.confirmation.state, got.confirmation.name, got.appeal.status], ['no', 'Front desk', 'review']);
});

test('a rescuer can delete their appeal and everything attached to it; currency is kept', async () => {
  const e = env(), { id: appeal, key } = await call(e, 'appeal', { ...WHO, currency: 'SGD', name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }] });
  assert.equal((await call(e, `appeal/${appeal}`)).appeal.currency, 'SGD');
  const pic = (await upload(e, appeal, new Uint8Array(10), { key, type: 'image/webp' })).media;
  await call(e, 'news', { appeal, key, stage: 'treated', line: '', text: 'Done', media: [pic] });
  assert.equal((await call(e, 'appeal-delete', { appeal, key: 'nope' })).error, 'not-yours');
  assert.equal((await call(e, 'appeal-delete', { appeal, key })).ok, true);
  assert.equal((await call(e, `appeal/${appeal}`)).status, 404);
  assert.equal((await api(new Request(`http://x/api/media/${pic}`), e)).status, 404);
});

test('checkout: several lines in one request, all or nothing, safe when two phones overlap', async () => {
  const e = env(), { id } = await call(e, 'copy', { from: 'comel' });
  const items = [{ id: 'co-1-vacc', line: 'vaccines', sen: 5000 }, { id: 'co-1-flea', line: 'fleas', sen: 2500 }];
  const r = await call(e, 'checkout', { appeal: id, items, secret: SECRET });
  assert.equal(r.ok, true); assert.equal(r.gifts.length, 2);
  assert.equal((await call(e, 'checkout', { appeal: id, items })).error, 'repeat');
  assert.equal((await call(e, 'checkout', { appeal: id, items: [{ id: 'co-2-a', line: 'spay', sen: 12000 }, { id: 'co-2-b', line: 'fleas', sen: 100 }] })).line, 'fleas');
  assert.equal(await leftOf(e, id, 'spay'), 12000); // nothing from the refused checkout stays
  const [x, y] = await Promise.all([
    call(e, 'checkout', { appeal: id, items: [{ id: 'phone-a-spay', line: 'spay', sen: 12000 }] }, '5.5.5.5'),
    call(e, 'checkout', { appeal: id, items: [{ id: 'phone-b-spay', line: 'spay', sen: 12000 }] }, '6.6.6.6')]);
  assert.equal([x.ok, y.ok].filter(Boolean).length, 1);
  assert.equal(await leftOf(e, id, 'spay'), 0);
  assert.equal((await call(e, 'comment', { appeal: id, parent: '', text: 'Hi', gift: 'co-1-flea', secret: SECRET })).ok, true);
});

test('the health card follows the animal: a second appeal for the same animal continues it', async () => {
  const e = env(), first = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }] });
  await call(e, 'health', { appeal: first.id, key: first.key, date: '2026-11-20', kind: 'visit', what: 'First check' });
  assert.equal((await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'Stitches out', sen: 5000 }], sameAnimal: { appeal: first.id, key: 'wrong' } })).error, 'not-yours');
  const second = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'Stitches out', sen: 5000 }], sameAnimal: { appeal: first.id, key: first.key } });
  await call(e, 'health', { appeal: second.id, key: second.key, date: '2026-12-05', kind: 'surgery', what: 'Stitches removed' });
  const got = await call(e, `appeal/${second.id}`);
  assert.deepEqual(got.health.map((h) => h.what), ['Stitches removed', 'First check']);
  assert.deepEqual(got.otherAppeals, [first.id]);
  await call(e, 'appeal-delete', { appeal: first.id, key: first.key });
  assert.deepEqual((await call(e, `appeal/${second.id}`)).health.map((h) => h.what), ['Stitches removed', 'First check']);
  const other = await call(e, 'appeal', { ...WHO, name: 'Tom', kind: 'cat', lines: [{ name: 'Check', sen: 5000 }] });
  assert.equal((await call(e, `appeal/${other.id}`)).health.length, 0);
});

const reportAs = (e, body, ip, reporter) => call(e, 'report', { ...body, reporter }, ip);
const adminCall = (e, key, path, body) => api(new Request(`http://x/api/${path}`, body ? { method: 'POST', body: JSON.stringify(body), headers: { 'x-admin': key } } : { headers: { 'x-admin': key } }), e).then(async (r) => ({ status: r.status, ...(await r.json()) }));

test('fair counting: people on one Wi-Fi count (up to two per address); one person on two networks counts once', async () => {
  const e = env(), { id: appeal } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }] });
  const body = { appeal, type: 'appeal', id: appeal, reason: 'fake' };
  for (const r of ['aaaaaaaaaaaaaaaa1', 'bbbbbbbbbbbbbbbb2', 'cccccccccccccccc3']) await reportAs(e, body, '7.7.7.7', r); // three browsers, one address
  assert.equal((await call(e, `appeal/${appeal}`)).appeal.status, 'ok'); // counts as two
  await reportAs(e, body, '8.8.8.8', 'aaaaaaaaaaaaaaaa1'); // the same browser on another network: still one person
  assert.equal((await call(e, `appeal/${appeal}`)).appeal.status, 'ok');
  await reportAs(e, body, '8.8.8.8', 'dddddddddddddddd4');
  assert.equal((await call(e, `appeal/${appeal}`)).appeal.status, 'review');
});

test('health entries and evidence photos can be reported, hidden after three people, and restored or removed', async () => {
  const e = { ...env(), ADMIN_KEY_HASH: await sha256('owner-key') };
  const { id: appeal, key } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }] });
  const h = await call(e, 'health', { appeal, key, date: '2026-12-01', kind: 'note', what: 'Something odd' });
  const pic = (await upload(e, appeal, new Uint8Array(10), { key, type: 'image/webp' })).media;
  const ev = await call(e, 'evidence', { appeal, key, kind: 'bill', media: [pic] });
  for (const [type, id] of [['health', h.id], ['evidence', ev.id]]) for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3']) await call(e, 'report', { appeal, type, id, reason: 'personal' }, ip);
  const got = await call(e, `appeal/${appeal}`);
  assert.deepEqual([got.health.length, got.evidence.length], [0, 0]);
  const open = await adminCall(e, 'owner-key', 'reports');
  assert.deepEqual(open.reports.map((r) => [r.type, r.people, r.hidden]).sort(), [['evidence', 3, true], ['health', 3, true]]);
  await adminCall(e, 'owner-key', 'review', { type: 'health', id: h.id, appeal, action: 'dismiss' });
  await adminCall(e, 'owner-key', 'review', { type: 'evidence', id: ev.id, appeal, action: 'remove' });
  const after = await call(e, `appeal/${appeal}`);
  assert.deepEqual([after.health.length, after.evidence.length], [1, 0]);
});

test('named reviewers: the owner adds and removes them; each decision is logged with who made it', async () => {
  const e = { ...env(), ADMIN_KEY_HASH: await sha256('owner-key') };
  const added = await adminCall(e, 'owner-key', 'reviewer-add', { name: 'Siti' });
  assert.ok(added.key);
  assert.equal((await adminCall(e, added.key, 'reviewer-add', { name: 'Eve' })).error, 'owner-only');
  assert.equal((await adminCall(e, added.key, 'reviewers')).error, 'owner-only');
  const { id: appeal } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }] });
  for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3']) await call(e, 'report', { appeal, type: 'appeal', id: appeal, reason: 'spam' }, ip);
  assert.equal((await adminCall(e, added.key, 'reports')).reviewer, 'Siti');
  assert.equal((await adminCall(e, added.key, 'review', { type: 'appeal', id: appeal, appeal, action: 'dismiss' })).ok, true);
  await adminCall(e, 'owner-key', 'reviewer-remove', { id: added.id });
  assert.equal((await adminCall(e, added.key, 'reports')).status, 403);
  const log = (await adminCall(e, 'owner-key', 'review-log')).log.map((l) => [l.reviewer, l.action]);
  assert.deepEqual(log, [['Owner', 'reviewer-removed'], ['Siti', 'dismissed'], ['Owner', 'reviewer-added']]);
  assert.equal(JSON.stringify(await adminCall(e, 'owner-key', 'reviewers')).includes(added.key), false);
});

test('alerts go to the team when something goes under review or a clinic says "not ours", once, with no personal details', async () => {
  const e = { ...env(), NOTIFY_URL: 'https://ntfy.example/secret-topic' }, sent = [], real = globalThis.fetch;
  globalThis.fetch = async (url, o) => { sent.push([String(url), o.body]); return new Response('ok'); };
  try {
    const { id: appeal, key } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }] });
    for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3', '4.4.4.4']) await call(e, 'report', { appeal, type: 'appeal', id: appeal, reason: 'fake', note: 'my phone is 0123' }, ip);
    assert.equal(sent.length, 1); // the fourth report does not send again
    assert.match(sent[0][1], /Bobo.*under review/); assert.doesNotMatch(sent[0][1], /0123/);
    const other = await call(e, 'appeal', { ...WHO, name: 'Tom', kind: 'cat', lines: [{ name: 'X', sen: 100 }] });
    const { token } = await call(e, 'confirm-link', { appeal: other.id, key: other.key });
    await call(e, 'confirm', { appeal: other.id, token, answer: 'no' });
    assert.equal(sent.length, 2); assert.match(sent[1][1], /clinic said Tom/);
  } finally { globalThis.fetch = real; }
});

test('the demo space has its own seeded database, public demo keys, a rate-limited reset, and never touches real data', async () => {
  const real = env(), demo = fakeD1();
  // a database without the demo mark is never wiped or used as the demo
  assert.equal((await (await worker.fetch(new Request('http://x/demo/api/appeals'), { ...real, DB_DEMO: real.DB, ASSETS: {} })).json()).error, 'demo-off');
  await assert.rejects((await import('./seed.js')).seedDemo(real.DB, null, sha256), /no demo mark/);
  await demo.prepare("INSERT INTO hits (k, n) VALUES ('demo-space', 1)").run();
  const files = { '/demo-media/clip-milo.mp4': ['video/mp4', 'CLIP'] };
  const ASSETS = { fetch: async (req) => { const p = new URL(req.url ?? req).pathname, f = files[p]; return f ? new Response(f[1], { headers: { 'content-type': f[0] } }) : new Response('page', { status: 200 }); } };
  const e = { ...real, DB_DEMO: demo, ASSETS };
  const go = async (path, body, h = {}) => (await worker.fetch(new Request(`http://x${path}`, body === undefined ? { headers: h } : { method: 'POST', body: JSON.stringify(body), headers: { 'CF-Connecting-IP': '9.9.9.9', ...h } }), e)).json();
  // the first demo request seeds the demo animals; the real list stays empty
  const names = (await go('/demo/api/appeals')).appeals.map((x) => x.name).sort();
  assert.deepEqual(names, ['Bobo', 'Comel', 'Kopi', 'Milo']);
  assert.deepEqual((await go('/api/appeals')).appeals, []);
  const milo = await go('/demo/api/appeal/demo-milo');
  assert.ok(milo.news.length >= 2 && milo.comments.length >= 4 && milo.health.length >= 3 && milo.appeal.match);
  assert.equal(milo.appeal.photo === null || typeof milo.appeal.photo === 'string', true);
  const clip = await worker.fetch(new Request('http://x/demo/api/media/seed/clipmilo0001'), e);
  assert.equal(clip.headers.get('content-type'), 'video/mp4');
  // the public demo keys work only in the demo
  const news = { appeal: 'demo-kopi', key: 'demo-rescuer-2027', stage: 'recovering', line: '', text: 'ok', media: [] };
  assert.equal((await go('/demo/api/news', news)).ok, true);
  assert.equal((await go('/api/news', news)).error, 'not-found');
  assert.equal((await go('/demo/api/reports', undefined, { 'x-admin': 'demo-reviewer-2027' })).reviewer, 'Owner');
  assert.equal((await go('/api/reports', undefined, { 'x-admin': 'demo-reviewer-2027' })).error, 'not-yours');
  // the real space has no reset; the demo reset puts things back and waits 5 minutes before the next one
  assert.equal((await go('/api/demo-reset', {})).error, 'not-found');
  assert.equal((await go('/demo/api/demo-reset', {})).ok, true);
  assert.equal((await go('/demo/api/appeal/demo-kopi')).news.length, 1);
  assert.equal((await go('/demo/api/demo-reset', {})).error, 'slow-down');
  // the nightly job reseeds the demo only
  await go('/demo/api/news', news);
  await worker.scheduled({}, e);
  assert.equal((await go('/demo/api/appeal/demo-kopi')).news.length, 1);
  assert.deepEqual((await go('/api/appeals')).appeals, []);
});

test('money log: the bill, gifts and the clinic answer are chained; any browser can check it; one changed amount breaks it', async () => {
  const { firstBroken } = await import('../ledger.js');
  const e = env(), { id: appeal, key } = await call(e, 'appeal', { ...WHO, name: 'Bobo', kind: 'cat', lines: [{ name: 'X-ray', sen: 18000 }, { name: 'Drip', sen: 12000 }] });
  assert.equal((await call(e, 'gift', { appeal, id: 'gift-0001', line: 'l1', sen: 5000 })).ok, true);
  assert.equal((await call(e, 'checkout', { appeal, items: [{ id: 'gift-0002', line: 'l1', sen: 13000 }, { id: 'gift-0003', line: 'l2', sen: 2000 }] })).ok, true);
  assert.equal((await call(e, 'gift', { appeal, id: 'gift-0004', line: 'l1', sen: 100 })).error, 'line-done'); // refused gifts are never logged
  const { token } = await call(e, 'confirm-link', { appeal, key });
  await call(e, 'confirm', { appeal, token, answer: 'yes', name: 'Front desk' });
  const { entries } = await call(e, `ledger?a=${appeal}`);
  assert.deepEqual(entries.map((x) => x.kind), ['bill', 'gift', 'gift', 'gift', 'clinic']);
  assert.deepEqual(JSON.parse(entries[1].data), { line: 'l1', name: 'X-ray', sen: 5000 });
  assert.equal(await firstBroken(entries), -1);
  const forged = entries.map((x) => ({ ...x })); forged[2].data = forged[2].data.replace('13000', '1300');
  assert.equal(await firstBroken(forged), 2);
  const dropped = entries.filter((_, i) => i !== 1); // a removed gift breaks the chain too
  assert.equal(await firstBroken(dropped), 1);
});
