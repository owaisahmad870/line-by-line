// End-to-end check of the demo space: each step uses the same server calls as the pages and shows what passed.
import { text } from './text.js';
import { DEMO } from './store.js';
import { post, ensureHuman, passHeaders } from './remote.js';
import { DEMO_IDS, DEMO_REVIEWER_KEY } from './demodata.js';
import './demo.js';

const t = text.demoMode, $ = (id) => document.getElementById(id);
$('title').textContent = t.checkTitle; $('intro').textContent = t.checkIntro; $('run').textContent = t.checkRun;
const rnd = () => [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(16).padStart(2, '0')).join('');
const getJ = (p, h = {}) => fetch(`api/${p}`, { cache: 'no-store', headers: h }).then((r) => r.json());
const ok = (cond, why) => { if (!cond) throw new Error(why); };
const appeal = (id) => getJ(`appeal/${id}`);
const left = (r) => { const paid = {}; for (const g of r.gifts) paid[g.line] = (paid[g.line] ?? 0) + g.sen; return r.appeal.lines.map((l) => ({ ...l, left: l.sen - (paid[l.id] ?? 0) })); };
const s = {}; // shared between steps

const steps = [
  ['The demo server answers', async () => { ok((await getJ('health')).ok, 'no answer'); return 'up'; }],
  ['Four demo animals are listed', async () => {
    const names = (await getJ('appeals')).appeals.map((x) => x.name);
    ok(Object.values(DEMO_IDS).every((n) => names.includes(n)), `listed: ${names.join(', ')}`); return names.join(', ');
  }],
  ['Milo has news, messages, a health card, evidence and a sponsor match', async () => {
    const r = await appeal('demo-milo');
    ok(r.news.length >= 2 && r.comments.length >= 4 && r.health.length >= 3 && r.evidence.length >= 1 && r.appeal.match, 'something is missing');
    return `${r.news.length} news, ${r.comments.length} messages, ${r.health.length} health entries, ${r.evidence.length} evidence`;
  }],
  ['Every clip and photo loads', async () => {
    const keys = new Set();
    for (const id of Object.keys(DEMO_IDS)) {
      const r = await appeal(id);
      for (const x of [...r.news, ...r.comments, ...r.health]) for (const m of x.media ?? []) keys.add(m.key);
      for (const e of r.evidence) keys.add(e.media);
    }
    let clips = 0;
    for (const k of keys) {
      const res = await fetch(`api/media/${k}`), type = res.headers.get('content-type') ?? '';
      ok(res.ok && /^(image|video)\//.test(type), `${k}: ${res.status} ${type}`);
      if (type.startsWith('video/')) clips++;
      await res.body?.cancel();
    }
    ok(clips >= 4, `only ${clips} clips`); return `${keys.size} files, ${clips} clips`;
  }],
  ['Milo\'s 1:1 sponsor match has money left', async () => {
    const r = await appeal('demo-milo'), given = r.gifts.reduce((n, g) => n + g.sen, 0);
    ok(r.appeal.match?.sen > 0 && r.gifts.length >= 5, `${r.gifts.length} gifts`); return `${r.gifts.length} gifts kept, pool ${r.appeal.match.sen / 100}, given ${given / 100}`;
  }],
  ['A rescuer publishes a new appeal', async () => {
    const x = await post('appeal', { name: 'Check', kind: 'cat', story: 'Made by the automatic demo check.', lines: [{ name: 'Check-up', sen: 5000 }, { name: 'X-ray', sen: 18000 }, { name: 'Medicine', sen: 2500 }],
      clinic: { name: 'Example Animal Clinic', town: 'Petaling Jaya', phone: '' }, rescuer: { name: 'Demo Rescue Team', town: 'Petaling Jaya' }, currency: 'MYR' });
    ok(x.id && x.key, x.error ?? 'refused'); s.id = x.id; s.key = x.key; return x.id;
  }],
  ['Pay one line (pretend)', async () => {
    s.secret = rnd(); s.gift = `chk-${rnd().slice(0, 8)}`;
    const x = await post('gift', { appeal: s.id, id: s.gift, line: 'l1', sen: 5000, secret: s.secret });
    ok(!x.error, x.error); return 'Check-up paid in full';
  }],
  ['Pay several lines at once', async () => {
    const x = await post('checkout', { appeal: s.id, items: [{ id: `chk-${rnd().slice(0, 8)}`, line: 'l2', sen: 1000 }, { id: `chk-${rnd().slice(0, 8)}`, line: 'l3', sen: 2500 }], secret: rnd() });
    ok(!x.error, x.error); const l = left(await appeal(s.id)); ok(l[2].left === 0 && l[1].left === 17000, 'amounts left are wrong'); return 'X-ray part + Medicine in full';
  }],
  ['Paying more than a line needs is refused', async () => {
    const x = await post('gift', { appeal: s.id, id: `chk-${rnd().slice(0, 8)}`, line: 'l2', sen: 17100 });
    ok(x.error, 'it was accepted'); return `refused: ${x.error}`;
  }],
  ['Upload a clip and a photo (the server stores and serves them)', async () => {
    await ensureHuman(); s.media = [];
    for (const f of ['demo-media/clip-kitten.mp4', 'demo-media/photo-nap.webp']) {
      const blob = await (await fetch(f)).blob();
      const x = await fetch(`api/media?appeal=${s.id}`, { method: 'POST', body: blob, headers: { 'content-type': blob.type, ...passHeaders(), 'x-key': s.key } }).then((r) => r.json());
      ok(x.media, `${f}: ${x.error ?? 'refused'}`); s.media.push(x.media);
    }
    const part = await fetch(`api/media/${s.media[0]}`, { headers: { range: 'bytes=0-99' } });
    ok(part.status === 206 && (await part.arrayBuffer()).byteLength === 100, `range answer ${part.status}`); return 'stored; clip streams in parts (206)';
  }],
  ['The rescuer posts news with the clip and photo', async () => {
    const x = await post('news', { appeal: s.id, key: s.key, stage: 'treated', line: 'l1', text: 'Automatic demo check: treated today.', media: s.media });
    ok(x.ok, x.error ?? 'refused');
    const n = (await appeal(s.id)).news[0]; ok(n.media.length === 2 && n.media.some((m) => m.type.startsWith('video/')), 'media missing'); return 'posted with 1 clip, 1 photo';
  }],
  ['A donor leaves a message', async () => {
    const x = await post('comment', { appeal: s.id, gift: s.gift, secret: s.secret, parent: '', name: 'Check', text: 'Automatic demo check: get well soon.', media: [] });
    ok(x.ok && x.author === 'donor', x.error ?? 'refused'); s.comment = x.id; return 'posted';
  }],
  ['Without a gift, a message is refused', async () => {
    const x = await post('comment', { appeal: s.id, parent: '', text: 'no gift', media: [] });
    ok(x.error, 'it was accepted'); return `refused: ${x.error}`;
  }],
  ['The rescuer adds a health card entry', async () => {
    const x = await post('health', { appeal: s.id, key: s.key, date: new Date().toISOString().slice(0, 10), kind: 'weight', what: 'Weighed (demo check)', weightKg: 3.2, media: [] });
    ok(x.ok, x.error ?? 'refused'); ok((await appeal(s.id)).health.length === 1, 'not on the card'); return 'added';
  }],
  ['A stranger cannot post as the rescuer', async () => {
    const x = await post('news', { appeal: s.id, key: 'wrong-key-123', stage: 'recovering', line: '', text: 'x', media: [] });
    ok(x.error, 'it was accepted'); return `refused: ${x.error}`;
  }],
  ['The clinic answers its check', async () => {
    const link = await post('confirm-link', { appeal: s.id, key: s.key }); ok(link.token, link.error ?? 'no link');
    const x = await post('confirm', { appeal: s.id, token: link.token, answer: 'yes', name: 'Demo check' });
    const c = (await appeal(s.id)).confirmation; ok(c?.state === 'yes', x.error ?? `state ${c?.state}`); return 'confirmed';
  }],
  ['Someone reports the message', async () => {
    const x = await post('report', { appeal: s.id, type: 'comment', id: s.comment, reporter: rnd(), reason: 'spam', note: 'demo check' });
    ok(x.ok, x.error ?? 'refused'); return 'reported';
  }],
  ['A reviewer sees it and keeps it; the log records it', async () => {
    const h = { 'x-admin': DEMO_REVIEWER_KEY }, list = (await getJ('reports', h)).reports ?? [];
    ok(list.some((x) => x.type === 'comment' && x.id === s.comment), 'report not in the list');
    const x = await fetch('api/review', { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify({ type: 'comment', id: s.comment, appeal: s.id, action: 'dismiss' }) }).then((r) => r.json());
    ok(x.ok, x.error ?? 'refused');
    const log = (await getJ('review-log', h)).log ?? [];
    ok(log.some((l) => l.target_id === s.comment && l.action === 'dismissed'), 'not in the log'); return 'kept and logged';
  }],
  ['A wrong reviewer key is refused', async () => {
    const r = await getJ('reports', { 'x-admin': 'wrong' }); ok(r.error, 'it was accepted'); return `refused: ${r.error}`;
  }],
  ['The rescuer deletes the check appeal and everything on it', async () => {
    const x = await post('appeal-delete', { appeal: s.id, key: s.key }); ok(x.ok, x.error ?? 'refused');
    const gone = await fetch(`api/media/${s.media[0]}`); ok(gone.status === 404, `clip still served (${gone.status})`);
    ok((await getJ(`appeal/${s.id}`)).error, 'appeal still there'); return 'deleted, clip gone';
  }],
];

const row = (name) => { const li = Object.assign(document.createElement('li'), { className: 'wait', textContent: name }); $('list').append(li); return li; };
$('run').onclick = async () => {
  $('run').disabled = true; $('list').replaceChildren(); $('sum').textContent = '';
  if (!DEMO) { $('sum').textContent = 'This check only runs in the demo (/demo/check.html).'; return; }
  let passed = 0;
  for (const [name, fn] of steps) {
    const li = row(name);
    try { const d = await fn(); li.className = 'pass'; li.textContent = `${name}. ${d}`; passed++; }
    catch (e) { li.className = 'fail'; li.textContent = `${name}. ${e.message}`; }
  }
  $('sum').textContent = t.checkPass(passed, steps.length); $('run').disabled = false;
};
